// The hidden copies of the result's page: each AI's eyes and hands work on its own.
import { BrowserWindow, nativeImage, session } from "electron";
import type { DuoAgent } from "../chat/chatState";
import { sleep } from "../core/processes";
import { duoCopyRelease } from "./resultInput";
import {
  DUO_COPY_CLOSE, DUO_COPY_PAUSE, DUO_DEVICES, DUO_LOG_MAX, type DuoCopy, type DuoDevice, type DuoResult, duoResults,
} from "./resultPage";

export function duoCopyLog(c: DuoCopy, line: string) {
  c.log.push(line.length > 600 ? line.slice(0, 600) + "…" : line);
  c.logged++;
  if (c.log.length > DUO_LOG_MAX) c.log.splice(0, c.log.length - DUO_LOG_MAX);
}

export function duoCopyLoad(c: DuoCopy, url: string, note?: string) {
  if (c.win.isDestroyed()) return;
  if (note) duoCopyLog(c, note);
  if (c.paused) { c.pending = url; return; }
  c.pending = undefined;
  c.touches.clear(); // a new page: no finger is held on it
  const gen = ++c.gen;
  c.loaded = Promise.race([
    c.win.loadURL(url).catch((e: Error & { code?: string; errno?: number }) => {
      const msg = String(e?.message ?? e);
      if (gen !== c.gen || e?.errno === -3 || e?.code === "ERR_ABORTED" || /ERR_ABORTED|\(-3\)/.test(msg)) {
        if (gen !== c.gen) duoCopyLog(c, "--- reload interrupted by a newer one ---");
        return;
      }
      duoCopyLog(c, `error: page not loaded: ${msg}`);
    }),
    sleep(15_000),
  ]).then(() => sleep(400)); // its first frames
}

/** The copy's touch (phones) and focus: through the page's debugger, which also lets it pause and take keys unfocused. */
async function duoCopyEmulate(c: DuoCopy) {
  if (!c.dbg || c.win.isDestroyed()) return;
  const mobile = DUO_DEVICES[c.device].mobile, dbg = c.win.webContents.debugger;
  // both sent at once: before the first load neither is answered until the page is made, and touch must be on by then
  await Promise.all([
    dbg.sendCommand("Emulation.setFocusEmulationEnabled", { enabled: true }).catch(() => undefined),
    dbg.sendCommand("Emulation.setTouchEmulationEnabled", { enabled: mobile, maxTouchPoints: mobile ? 5 : 1 }).catch(() => undefined),
  ]);
}

/** The copy's pointer lock, played: an offscreen page cannot lock a real mouse (it answers pointerlockerror), so
 *  requestPointerLock only marks the element locked and says so (pointerlockchange); exitPointerLock and Escape undo
 *  it. A game's "click to look around" logic then runs as it does for the user; the mouse moves as the tools move it. */
const DUO_COPY_POINTER_LOCK = `(() => {
  if (window.__focusPointerLock) return;
  Object.defineProperty(window, "__focusPointerLock", { value: true });
  let held = null;
  const say = () => setTimeout(() => document.dispatchEvent(new Event("pointerlockchange", { bubbles: true })), 0);
  Object.defineProperty(Document.prototype, "pointerLockElement", { configurable: true,
    get() { return this === document && held && held.isConnected ? held : null; } });
  Element.prototype.requestPointerLock = function () {
    if (held !== this) { held = this; say(); }
    return new Promise((ok) => setTimeout(ok, 0));
  };
  Document.prototype.exitPointerLock = function () { if (held) { held = null; say(); } };
  addEventListener("keydown", (e) => { if (e.key === "Escape" && held) document.exitPointerLock(); }, true);
})();`;

/** Scripts every page of the copy gets before its own (each frame, each load). */
async function duoCopyScripts(c: DuoCopy) {
  if (!c.dbg || c.win.isDestroyed()) return;
  await c.win.webContents.debugger.sendCommand("Page.addScriptToEvaluateOnNewDocument", { source: DUO_COPY_POINTER_LOCK })
    .catch(() => undefined);
}

export function duoCopySize(c: DuoCopy, device: DuoDevice) {
  if (c.device === device || c.win.isDestroyed()) return;
  const d = DUO_DEVICES[device];
  void duoCopyRelease(c); // a finger held at the old size: cancelled (before the size, and touch or mouse, change)
  c.device = device;
  c.win.setContentSize(d.w, d.h);
  void duoCopyEmulate(c);
  c.loaded = c.loaded.then(() => sleep(300)); // the page lays itself out anew
}

export function duoCopyClose(r: DuoResult, agent: DuoAgent) {
  const c = r.copies.get(agent);
  if (!c) return;
  r.copies.delete(agent);
  clearTimeout(c.idle);
  clearTimeout(c.close);
  try { if (!c.win.isDestroyed()) c.win.destroy(); } catch { /* gone */ }
}

/** The agent's copy, made on its first use, at the asked size (else the agent's own, else the shared); awake and
 *  loaded. clean: made anew with new empty storage. */
export async function duoCopyReady(id: string, agent: DuoAgent, device?: DuoDevice, clean = false): Promise<DuoCopy | string> {
  const r = duoResults.get(id);
  if (!r?.url) return "No page is open in the result yet: open it with result_open(path) first.";
  const want = device ?? r.own.get(agent) ?? r.device;
  let c = r.copies.get(agent);
  if (c && (c.win.isDestroyed() || clean)) { duoCopyClose(r, agent); c = undefined; }
  const base = `duo-result-${id.replace(/[^\w-]/g, "_")}-${agent}`;
  if (clean) {
    // the old storage is of this copy only: emptied to free it; the user's pane and the others' copies keep theirs
    void session.fromPartition(r.parts.get(agent) ?? base).clearStorageData().catch(() => undefined);
    r.parts.set(agent, `${base}-clean${++r.cleanN}`);
  }
  if (!c) {
    const d = DUO_DEVICES[want];
    const w = new BrowserWindow({
      show: false, width: d.w, height: d.h, useContentSize: true, frame: false, skipTaskbar: true, focusable: false,
      webPreferences: { offscreen: true, sandbox: true, contextIsolation: true, nodeIntegration: false, backgroundThrottling: false,
        partition: r.parts.get(agent) ?? base },
    });
    const copy: DuoCopy = { win: w, device: want, log: [], loaded: Promise.resolve(), dbg: false, paused: false, logged: 0, gen: 0,
      touches: new Map() };
    c = copy;
    r.copies.set(agent, copy);
    r.pins.get(agent)?.clear(); // it opens the current version
    w.webContents.setAudioMuted(true);
    w.webContents.setFrameRate(30);
    w.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
    w.webContents.on("console-message", (e) => {
      const m = e as unknown as { level?: string; message?: string; lineNumber?: number; sourceId?: string };
      const lvl = m.level === "warning" ? "warn" : m.level ?? "info";
      const src = m.sourceId ? ` (${String(m.sourceId).split(/[\\/]/).pop()}:${m.lineNumber ?? 0})` : "";
      duoCopyLog(copy, `${lvl}: ${m.message ?? ""}${src}`);
    });
    w.webContents.on("render-process-gone", (_e, d2) => duoCopyLog(copy, `error: the page crashed (${d2.reason})`));
    w.webContents.on("unresponsive", () => duoCopyLog(copy, "error: the page hangs (not responding)"));
    try { w.webContents.debugger.attach("1.3"); copy.dbg = true; } catch { /* plain mouse and keys then */ }
    // the pointer lock played (the debugger's script runs before the page's own; this one catches a copy without it)
    w.webContents.on("dom-ready", () => void w.webContents.executeJavaScript(DUO_COPY_POINTER_LOCK).catch(() => undefined));
    // Not awaited before the load: a copy that has loaded nothing has no page to answer the debugger, so awaiting it
    // first hung the first result_open and left the copy blank (eval and shots failed) until a reload loaded it. Sent
    // first, the commands wait and reach the page as it is made.
    const set = Promise.all([duoCopyEmulate(copy), duoCopyScripts(copy)]);
    duoCopyLoad(copy, r.url, `--- opened ${r.url}${clean ? " (empty storage)" : ""} ---`);
    copy.loaded = Promise.all([copy.loaded, Promise.race([set, sleep(3000)])]);
  }
  duoCopySize(c, want);
  duoCopyWake(r, agent, c);
  if (c.pending) duoCopyLoad(c, c.pending);
  await c.loaded;
  return c;
}

/** Each use keeps the copy running a minute more; then it pauses (frozen, not painted), after ten minutes it closes. */
function duoCopyWake(r: DuoResult, agent: DuoAgent, c: DuoCopy) {
  clearTimeout(c.idle);
  clearTimeout(c.close);
  const wc = c.win.webContents;
  if (c.paused) {
    c.paused = false;
    wc.startPainting();
    if (c.dbg) void wc.debugger.sendCommand("Page.setWebLifecycleState", { state: "active" }).catch(() => undefined);
  }
  c.idle = setTimeout(() => {
    if (c.win.isDestroyed()) return;
    c.paused = true;
    if (c.dbg) void wc.debugger.sendCommand("Page.setWebLifecycleState", { state: "frozen" }).catch(() => undefined);
    wc.stopPainting();
  }, DUO_COPY_PAUSE);
  c.close = setTimeout(() => duoCopyClose(r, agent), DUO_COPY_CLOSE);
}

/** The copy's frame at its device's size in CSS pixels (so a point on the shot is the point to tap). */
export async function duoCopyFrame(c: DuoCopy): Promise<Electron.NativeImage> {
  const wc = c.win.webContents;
  let img = await wc.capturePage().catch(() => undefined);
  if ((!img || img.isEmpty()) && c.dbg) {
    const res = await wc.debugger.sendCommand("Page.captureScreenshot", { format: "png" }).catch(() => undefined) as { data?: string } | undefined;
    if (res?.data) img = nativeImage.createFromBuffer(Buffer.from(res.data, "base64"));
  }
  if (!img || img.isEmpty()) throw new Error("the copy gave no frame");
  const d = DUO_DEVICES[c.device], s = img.getSize();
  return s.width === d.w && s.height === d.h ? img : img.resize({ width: d.w, height: d.h, quality: "best" });
}
