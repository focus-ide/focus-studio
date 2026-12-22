// The result: the task's page next to the chat, served from its folder and reloaded when its files change.
import { BrowserWindow, ipcMain, session } from "electron";
import * as fs from "fs";
import * as http from "http";
import * as net from "net";
import * as path from "path";
import { fileURLToPath } from "url";
import { type DuoAgent, duoSave, duoState } from "../chat/chatState";
import { win } from "../core/appState";
import { duoDirOf, duoRel, homesRoot } from "../tabs/tabFolders";
import { tabs } from "../tabs/tabs";
import { duoCopyClose, duoCopyLoad, duoCopyLog, duoCopyReady, duoCopySize } from "./resultCopies";

export type DuoDevice = "phone" | "phone-land" | "desktop";
export const DUO_DEVICES: Record<DuoDevice, { w: number; h: number; mobile: boolean }> = {
  phone: { w: 390, h: 844, mobile: true },
  "phone-land": { w: 844, h: 390, mobile: true },
  desktop: { w: 1280, h: 800, mobile: false },
};
export function duoDevice(d: unknown): DuoDevice | undefined {
  const s = String(d ?? "").toLowerCase().replace(/[\s_]+/g, "-");
  return s === "phone" || s === "portrait" || s === "phone-portrait" ? "phone"
    : s === "phone-land" || s === "landscape" || s === "phone-landscape" ? "phone-land"
    : s === "desktop" || s === "pc" ? "desktop" : undefined;
}
/** "phone-landscape 844x390": a size as the tools name it. */
export const duoSizeName = (d: DuoDevice) => `${d === "phone-land" ? "phone-landscape" : d} ${DUO_DEVICES[d].w}x${DUO_DEVICES[d].h}`;

/** An agent's own copy of the page: an offscreen window, never shown, muted, with its own storage; it runs while the
 *  agent works with it (paused after a minute of quiet, closed after ten). */
export interface DuoCopy {
  win: BrowserWindow; device: DuoDevice; log: string[]; loaded: Promise<unknown>; dbg: boolean; paused: boolean;
  /** A page to load once it wakes (a frozen page would not load). */
  pending?: string;
  idle?: NodeJS.Timeout; close?: NodeJS.Timeout;
  /** Lines logged so far (result_script's wait_for looks at the ones after its start). */
  logged: number;
  /** Its latest load: a load cut short by a newer one is an interrupted reload, not the page's error. */
  gen: number;
  /** Fingers held down now (result_touch) by id; on desktop the mouse button is finger 0. */
  touches: Map<number, { x: number; y: number }>;
}
export interface DuoResult {
  /** The opened page: a local file served from its task folder (root), or a local dev server's address. */
  file?: string; root?: string; url?: string;
  device: DuoDevice;
  server?: http.Server; port?: number;
  watch?: fs.FSWatcher; timer?: NodeJS.Timeout;
  /** Files of the task folder the page asked for (its HTML, modules, models, data, also missing ones), by duoKey: only
   *  their changes reload it. */
  served: Set<string>;
  /** Changed files waiting for the quiet second after the last write (a burst of writes is one reload). */
  changed: Set<string>;
  copies: Map<DuoAgent, DuoCopy>;
  /** An agent's own size for its copy (result_device); unset: the shared one (the user's pane's). */
  own: Map<DuoAgent, DuoDevice>;
  /** Pinned copies (result_pin) with the files changed since, not loaded yet. */
  pins: Map<DuoAgent, Set<string>>;
  /** A copy's storage partition: clean=true moves it to a new empty one (the user's and the others' stay). */
  parts: Map<DuoAgent, string>; cleanN: number;
  /** Shots and frame series by id (s1, s2...) with the size they were taken at; each agent's latest. */
  shots: Map<string, DuoDevice>; lastShot: Map<DuoAgent, string>; shotN: number;
}
export const duoResults = new Map<string, DuoResult>();
function duoResult(id: string): DuoResult {
  let r = duoResults.get(id);
  if (!r) {
    duoResults.set(id, (r = {
      device: duoState(id).result?.device ?? "phone", served: new Set(), changed: new Set(), copies: new Map(), own: new Map(),
      pins: new Map(), parts: new Map(), cleanN: 0, shots: new Map(), lastShot: new Map(), shotN: 0,
    }));
  }
  return r;
}
export const DUO_COPY_PAUSE = 60_000, DUO_COPY_CLOSE = 10 * 60_000, DUO_LOG_MAX = 300, DUO_RELOAD_QUIET = 1000;
export const DUO_MIME: Record<string, string> = {
  ".html": "text/html; charset=utf-8", ".htm": "text/html; charset=utf-8", ".js": "text/javascript", ".mjs": "text/javascript",
  ".css": "text/css", ".json": "application/json", ".map": "application/json", ".txt": "text/plain; charset=utf-8",
  ".xml": "application/xml", ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".gif": "image/gif",
  ".webp": "image/webp", ".avif": "image/avif", ".svg": "image/svg+xml", ".ico": "image/x-icon", ".ktx2": "image/ktx2",
  ".glb": "model/gltf-binary", ".gltf": "model/gltf+json", ".wasm": "application/wasm", ".mp3": "audio/mpeg",
  ".ogg": "audio/ogg", ".wav": "audio/wav", ".m4a": "audio/mp4", ".mp4": "video/mp4", ".webm": "video/webm",
  ".woff": "font/woff", ".woff2": "font/woff2", ".ttf": "font/ttf", ".otf": "font/otf",
};
/** A task-folder file as the server and the watcher both name it: forward slashes, no leading slash (any case on Windows). */
function duoKey(rel: string): string {
  const k = rel.split(/[\\/]+/).filter((s) => s && s !== ".").join("/");
  return process.platform === "win32" ? k.toLowerCase() : k;
}
/** Files of a task folder no page gets: git's, Focus's, the AI programs' own, secrets of the environment. */
const DUO_PRIVATE = /(^|[\\/])(\.git|\.duo|\.claude|\.codex|\.ssh|\.env[^\\/]*)([\\/]|$)/i;
/** A few files for a line: "a.js, b.css and 3 more". */
export function duoFileList(files: string[]): string {
  return files.length <= 4 ? files.join(", ") : `${files.slice(0, 4).join(", ")} and ${files.length - 4} more`;
}

/** The tab's own little web server for its result: the task folder over http (modules, fetch of models and data work,
 *  as they do not from file:), on this computer only, a port per tab (so each tab's page has its own storage). */
function duoServe(id: string, r: DuoResult): Promise<number> {
  if (r.server && r.port) return Promise.resolve(r.port);
  return new Promise((resolve, reject) => {
    const srv = http.createServer((req, res) => {
      const cur = duoResults.get(id), root = cur?.root;
      let rel = "";
      try { rel = decodeURIComponent(new URL(req.url ?? "/", "http://x").pathname); } catch { /* a bad address: 404 */ }
      let file = root ? path.resolve(root, "." + rel) : "";
      const host = String(req.headers.host ?? "").toLowerCase(), hidden = !!root && DUO_PRIVATE.test(path.relative(root, file));
      if (!cur || !root || !rel || hidden || ![`127.0.0.1:${r.port}`, `localhost:${r.port}`].includes(host) ||
        (file !== root && !file.startsWith(root + path.sep)) || (req.method !== "GET" && req.method !== "HEAD")) {
        res.writeHead(404).end();
        return;
      }
      try { if (fs.statSync(file).isDirectory()) file = path.join(file, "index.html"); } catch { /* missing: 404 below */ }
      cur.served.add(duoKey(path.relative(root, file))); // its changes reload the page (a missing one too: once it appears)
      fs.stat(file, (err, st) => {
        if (err || !st.isFile()) {
          // a missing file is the page's error too: its copies hear of it in result_console
          for (const c of duoResults.get(id)?.copies.values() ?? []) duoCopyLog(c, `error: 404 not found: ${rel}`);
          res.writeHead(404, { "Content-Type": "text/plain" }).end("not found");
          return;
        }
        res.writeHead(200, { "Content-Type": DUO_MIME[path.extname(file).toLowerCase()] ?? "application/octet-stream",
          "Content-Length": st.size, "Cache-Control": "no-store" });
        if (req.method === "HEAD") res.end(); else fs.createReadStream(file).on("error", () => res.destroy()).pipe(res);
      });
    });
    srv.on("error", reject);
    srv.listen(0, "127.0.0.1", () => { r.server = srv; r.port = (srv.address() as net.AddressInfo).port; resolve(r.port); });
  });
}

const duoResultInfo = (r: DuoResult) => ({ url: r.url, file: r.file, device: r.device });

/** Opens a page in the result for everyone: the user's pane and every AI's copy. A file (absolute, or relative to
 *  the tab's folder; a folder means its index.html) or a local dev server's address. The same page again reloads only the
 *  asking agent's copy (by); clean gives that copy new empty storage. */
export async function duoResultOpen(id: string, target: string, device?: DuoDevice, by?: DuoAgent, clean = false): Promise<string> {
  const r = duoResult(id);
  let t = target.trim().replace(/^["']|["']$/g, "");
  if (!t) return "Give the page: a path to an .html file (or its folder), or a local http://127.0.0.1:<port>/ address.";
  const was = r.url;
  if (device) r.device = device;
  if (/^https?:\/\/(127\.0\.0\.1|localhost|\[::1\])(:\d+)?(\/|$)/i.test(t)) {
    if (/^https:|^http:\/\/\[/i.test(t)) return "The user's frame shows plain http pages of 127.0.0.1 or localhost only: serve the page there and give that address.";
    duoUnwatch(r);
    Object.assign(r, { file: undefined, root: undefined, url: t });
  } else {
    if (/^file:/i.test(t)) { try { t = fileURLToPath(t); } catch { /* as a path */ } }
    const here = tabs.get(id)?.project ?? "", own = duoDirOf(id) ?? homesRoot();
    let file = path.resolve(own, t);
    if (!fs.existsSync(file) && here && fs.existsSync(path.resolve(here, t))) file = path.resolve(here, t); // as the project names it
    try { if (fs.statSync(file).isDirectory()) file = path.join(file, "index.html"); } catch { /* checked below */ }
    if (!fs.existsSync(file) || !fs.statSync(file).isFile()) return `No such file: ${file}`;
    if (!/\.html?$/i.test(file)) return `Not a web page (.html): ${file}`;
    // the task folder is served: the project's or the tab's own (the page may sit deeper, in dist/ or build/)
    const root = [here, own].find((d) => d && file.startsWith(d + path.sep)) ?? path.dirname(file);
    const port = await duoServe(id, r);
    const rel = path.relative(root, file).split(path.sep).map(encodeURIComponent).join("/");
    Object.assign(r, { file, root, url: `http://127.0.0.1:${port}/${rel}` });
    if (r.url !== was) r.served = new Set();
    r.served.add(duoKey(path.relative(root, file)));
    duoWatch(id, r);
  }
  const fresh = r.url !== was;
  const st = duoState(id);
  st.result = { target: r.file ?? r.url!, device: r.device };
  duoSave(id);
  win?.webContents.send("duo-result", id, duoResultInfo(r));
  for (const [agent, c] of r.copies) {
    duoCopySize(c, r.own.get(agent) ?? r.device);
    if (agent === by && clean) continue; // made anew below
    if (fresh || agent === by) { r.pins.get(agent)?.clear(); duoCopyLoad(c, r.url!, `--- opened ${r.url} ---`); }
  }
  let mine = "";
  if (by) {
    const c = await duoCopyReady(id, by, undefined, clean);
    if (typeof c !== "string") mine = ` (yours: ${duoSizeName(c.device)}${clean ? ", with empty storage of its own" : ""})`;
  }
  return `Opened ${r.file ? duoRel(id, r.file) : r.url} (${duoSizeName(r.device)}) in the Result pane for the user; your ` +
    `own copy shows it too${mine}. Look at it with result_shot / result_frames.`;
}

/** Changes of the files the page loaded reload it - once, a second after the last write; other files (reports, drafts,
 *  temp files) and dot-folders (.duo, .git, .drafts) never do. */
function duoWatch(id: string, r: DuoResult) {
  duoUnwatch(r);
  if (!r.root) return;
  try {
    r.watch = fs.watch(r.root, { recursive: true }, (_ev, name) => {
      const rel = String(name ?? "").split(/[\\/]+/).filter(Boolean).join("/");
      if (!rel || /(^|\/)(\.[^/]*|node_modules)(\/|$)/.test(rel)) return;
      if (!r.served.has(duoKey(rel))) return; // not part of the page
      r.changed.add(rel);
      clearTimeout(r.timer);
      r.timer = setTimeout(() => {
        const files = [...r.changed];
        r.changed.clear();
        duoResultReload(id, files);
      }, DUO_RELOAD_QUIET);
    });
    r.watch.on("error", () => duoUnwatch(r));
  } catch { /* no watching: the reload button and result_reload still work */ }
}
function duoUnwatch(r: DuoResult) {
  clearTimeout(r.timer);
  r.changed.clear();
  try { r.watch?.close(); } catch { /* closed */ }
  r.watch = undefined;
}

/** A new version of the page: the user's pane (unless "Auto" is off: it shows a badge) and the unpinned copies reload. */
function duoResultReload(id: string, files: string[]) {
  const r = duoResults.get(id);
  if (!r?.url) return;
  const what = duoFileList(files);
  win?.webContents.send("duo-result-reload", id, files);
  for (const [, pin] of r.pins) for (const f of files) pin.add(f);
  for (const [agent, c] of r.copies) {
    if (r.pins.has(agent)) duoCopyLog(c, `--- new version (changed: ${what}); your copy is pinned, not reloaded ---`);
    else duoCopyLoad(c, r.url, `--- reloaded: changed ${what} ---`);
  }
}

/** Esc in the window: the Result pane's page (a local frame, the current page or an old version) lets the mouse go. */
export function duoPaneUnlock() {
  const wc = win?.webContents;
  if (!wc || wc.isDestroyed()) return;
  for (const f of wc.mainFrame.framesInSubtree) {
    if (f === wc.mainFrame || !/^https?:\/\/(127\.0\.0\.1|localhost|\[::1\])(:\d+)?\//i.test(f.url)) continue;
    void f.executeJavaScript("document.pointerLockElement && document.exitPointerLock()").catch(() => undefined);
  }
}

/** A closed tab: its result's server, watcher and copies go. */
export function duoResultStop(id: string) {
  const r = duoResults.get(id);
  if (!r) return;
  duoResults.delete(id);
  duoUnwatch(r);
  for (const a of [...r.copies.keys()]) duoCopyClose(r, a);
  try { r.server?.close(); } catch { /* closed */ }
}

export function registerResultIpc() {
  ipcMain.handle("duo-result-state", async (_e, id: string) => {
    const r = duoResult(String(id)), saved = duoState(String(id)).result;
    if (!r.url && saved?.target && tabs.has(String(id))) await duoResultOpen(String(id), saved.target, saved.device).catch(() => undefined);
    return duoResultInfo(r);
  });
  ipcMain.on("duo-result-device", (_e, id: string, device: string) => {
    const d = duoDevice(device);
    if (!d || !tabs.has(String(id))) return;
    duoResult(String(id)).device = d; // the copies follow at the agents' next look
    const st = duoState(String(id));
    if (st.result) { st.result.device = d; duoSave(String(id)); }
  });
  ipcMain.handle("duo-result-restart", async (_e, id: string) => {
    const r = duoResults.get(String(id));
    if (r?.port) await session.defaultSession.clearStorageData({ origin: `http://127.0.0.1:${r.port}` }).catch(() => undefined);
  });
  ipcMain.handle("duo-result-grab", async (_e, rect: { x: number; y: number; width: number; height: number }) => {
    if (!win || !rect) return "";
    const z = win.webContents.getZoomFactor() || 1;
    const img = await win.webContents.capturePage({ x: Math.round(rect.x * z), y: Math.round(rect.y * z),
      width: Math.max(1, Math.round(rect.width * z)), height: Math.max(1, Math.round(rect.height * z)) }).catch(() => undefined);
    return img && !img.isEmpty() ? img.toDataURL() : "";
  });
}
