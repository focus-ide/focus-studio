// A tool in a hidden window of Focus (plugins/tools/_lib/page.js): it reads pictures, models, sound and clips as a browser does and has no network; other pages it
// looks at in windows of their own, hidden too.
import { BrowserWindow, session, type WebContents } from "electron";
import * as fs from "fs";
import * as path from "path";
import { pathToFileURL } from "url";
import { glbMaker } from "./toGlb";
import type { Clock, Order } from "./toolHost";

/** disableDialogs: alert() and the like would stand on the user's screen, though the window is hidden. */
const PART = "focus-tools", SAFE = { sandbox: true, contextIsolation: true, nodeIntegration: false, backgroundThrottling: false, disableDialogs: true };
const LOCAL = /^(file|data|blob|devtools):/, WEB = /^https?:\/\//i;
/** Nobody answers there: whatever still finds a way past the rules for requests (a connection opened ahead, a name looked up) ends at this door. */
const NOWHERE = "http://127.0.0.1:1";
/** out/toolPreload.js; this file runs from out/main/tools. */
const PRELOAD = path.join(__dirname, "..", "..", "toolPreload.js");
let looks = 0;

export interface Look { url?: string; file?: string; width?: number; height?: number; /** The person's settings the page can ask for. */ dark?: boolean; lang?: string; still?: boolean; /** Points of the screen to one of the page. */ scale?: number;
  /** The page gets nothing from the network, and nothing of it gets out. What it asked for stands in its log. With an http(s) url: that very server (scheme, host and port)
   *  answers, its web sockets too, and no other: localhost and 127.0.0.1 are two. */ offline?: boolean }
/** Addresses are held against each other parsed, not as they are written: " http://host:80/a " and http://host/b are one server. "": not an address of the web. */
const originOf = (url: unknown): string => { const u = String(url).trim(); try { return WEB.test(u) ? new URL(u).origin : ""; } catch { return ""; } };
/** Is it that server, by http or by its web socket (ws beside http, wss beside https)? */
const sameServer = (url: string, origin: string): boolean => originOf(url.replace(/^ws(s?):/i, "http$1:")) === origin;
/** Every word there is in the settings of a call. */
const wordsIn = (v: unknown): string[] => (typeof v === "string" ? [v] : v && typeof v === "object" ? Object.values(v).flatMap(wordsIn) : []);

/** A page looked at: a window with an empty storage of its own. */
class Looked {
  readonly win: BrowserWindow;
  private readonly said: { level: string; text: string; at?: string; kind?: string }[] = [];
  private view: { width: number; height: number; scale: number };
  /** The one server that may answer a page that is cut off, "": none. It is set when the window opens and does not move with the page. */
  private readonly only: string;
  private constructor(private readonly o: Look) {
    this.view = { width: o.width ?? 1280, height: o.height ?? 800, scale: o.scale ?? 1 };
    this.win = new BrowserWindow({ show: false, width: this.view.width, height: this.view.height, useContentSize: true, frame: false, skipTaskbar: true, focusable: false, webPreferences: { ...SAFE, offscreen: true, partition: `${PART}-look-${++looks}` } });
    const w = this.win.webContents;
    w.setAudioMuted(true);
    w.setWindowOpenHandler(() => ({ action: "deny" }));
    // what a page can bring onto the screen or the disk of the user without a click: none of it here
    w.session.setPermissionRequestHandler((_w, _what, done) => done(false));
    w.session.setPermissionCheckHandler(() => false);
    w.session.on("will-download", (e) => e.preventDefault());
    w.on("console-message", (e) => { const m = e as unknown as { level?: string; message?: string; lineNumber?: number; sourceId?: string }; this.tell(m.level ?? "info", m.message ?? "", m.sourceId ? `${m.sourceId}:${m.lineNumber ?? 0}` : undefined); });
    w.on("render-process-gone", (_e, d) => this.tell("error", `the page crashed (${d.reason})`));
    w.on("did-fail-load", (_e, code, text, url) => { if (code !== -3) this.tell("error", `not loaded (${text}): ${url}`); });
    // everything it asked for, from where, and what for (kind: stylesheet, script, image, font, xhr...)
    const net = w.session.webRequest;
    this.only = o.offline ? originOf(o.url) : "";
    if (o.offline) {
      // (a page of a server has no business with files; each step of a redirect comes by here too)
      net.onBeforeRequest((d, done) => done({ cancel: this.only ? !sameServer(d.url, this.only) && !/^(data|blob|devtools):/.test(d.url) : !LOCAL.test(d.url) }));
      w.setWebRTCIPHandlingPolicy("disable_non_proxied_udp");
    }
    net.onErrorOccurred((d) => { if (d.error !== "net::ERR_ABORTED") this.tell("request", `${d.error} ${d.url}`, undefined, d.resourceType); });
    net.onCompleted((d) => this.tell("request", `${d.statusCode} ${d.url}`, undefined, d.resourceType));
  }
  /** opened: it is there, though its page is still on the way. */
  static async open(o: Look, opened: (me: Looked) => void): Promise<Looked> {
    const me = new Looked(o), d = me.win.webContents.debugger;
    opened(me);
    if (o.offline) {
      const u = me.only ? new URL(me.only) : undefined, at = u && `${u.hostname}:${u.port || (u.protocol === "https:" ? 443 : 80)}`;
      await me.win.webContents.session.setProxy({ mode: "fixed_servers", proxyRules: NOWHERE, proxyBypassRules: ["<-loopback>", ...(u ? [`${u.protocol}//${at}`, `${u.protocol.replace("http", "ws")}//${at}`] : [])].join(";") });
    }
    await me.win.loadURL("about:blank"); // (one that has loaded nothing has no page to answer the debugger)
    d.attach("1.3");
    await me.size(me.view.width, me.view.height);
    await d.sendCommand("Page.enable");
    await d.sendCommand("Page.addScriptToEvaluateOnNewDocument", { source: `window.print = () => {};${o.offline ? "for (const k of ['RTCPeerConnection', 'webkitRTCPeerConnection', 'WebTransport']) delete window[k];" : ""}` });
    await d.sendCommand("Emulation.setEmulatedMedia", { features: [{ name: "prefers-color-scheme", value: o.dark ? "dark" : "light" }, { name: "prefers-reduced-motion", value: o.still ? "reduce" : "no-preference" }] });
    if (o.lang) { await d.sendCommand("Emulation.setLocaleOverride", { locale: o.lang }).catch(() => undefined); await d.sendCommand("Emulation.setUserAgentOverride", { userAgent: me.win.webContents.getUserAgent(), acceptLanguage: o.lang }); }
    await me.go(o.url ?? pathToFileURL(o.file ?? "").href);
    return me;
  }
  private tell(level: string, text: string, at?: string, kind?: string) { if (!/^(%c)?Electron Security Warning/.test(text) && this.said.length < 2000) this.said.push({ level, text, ...(at ? { at } : {}), ...(kind ? { kind } : {}) }); }
  async go(url: string) { await this.win.loadURL(url).catch((e) => this.tell("error", String(e instanceof Error ? e.message : e))); }
  async size(width: number, height: number, scale = this.view.scale) {
    this.view = { width, height, scale };
    this.win.setContentSize(width, height);
    await this.win.webContents.debugger.sendCommand("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: scale, mobile: false });
  }
  eval(code: string) { return this.win.webContents.executeJavaScript(code, true); }
  /** whole: the page to its end, not only what the window holds. */
  async shot(whole = false): Promise<Uint8Array> {
    const r = await this.win.webContents.debugger.sendCommand("Page.captureScreenshot", { format: "png", captureBeyondViewport: whole, ...(whole ? { clip: { x: 0, y: 0, ...(await this.eval("({ width: document.documentElement.scrollWidth, height: Math.min(16000, document.documentElement.scrollHeight) })")), scale: 1 } } : {}) });
    return new Uint8Array(Buffer.from(r.data, "base64"));
  }
  log() { return this.said.slice(); }
  cdp(method: string, params?: object) { return this.win.webContents.debugger.sendCommand(method, params); }
  close() { if (!this.win.isDestroyed()) this.win.destroy(); }
}
const OPS = ["eval", "shot", "log", "size", "go", "cdp", "close"] as const;

/** A tool's own page has no way out: its files and nothing else. */
function closed() {
  const s = session.fromPartition(PART);
  s.webRequest.onBeforeRequest((d, done) => done({ cancel: !LOCAL.test(d.url) }));
}

export async function inPage(m: Order, stop: AbortSignal, clock: Clock): Promise<unknown> {
  closed();
  const glb = glbMaker(m, stop, clock);
  const w = new BrowserWindow({ show: false, width: 1280, height: 800, frame: false, skipTaskbar: true, focusable: false, webPreferences: { ...SAFE, offscreen: true, partition: PART, preload: PRELOAD } }), c: WebContents = w.webContents, open = new Map<number, Looked>();
  let n = 0, said = "", ended = false;
  /** An address of the web comes from the one who calls, never from what a tool has read. */
  const named = (url: unknown) => { if (WEB.test(String(url).trim()) && !wordsIn(m.settings.set).some((x) => originOf(x) === originOf(url))) throw new Error(`${url}: only an address named in the settings of the call is opened`); };
  c.setAudioMuted(true);
  const over = () => { ended = true; for (const x of open.values()) x.close(); if (!w.isDestroyed()) w.destroy(); glb.end(); };
  try {
    return await new Promise((ok, no) => {
      stop.addEventListener("abort", () => no(new Error("stopped")), { once: true });
      c.on("console-message", (e) => { const x = e as unknown as { level?: string; message?: string }; if (x.level === "error") said = (`${said}\n${x.message}`).slice(-3000); });
      c.on("render-process-gone", (_e, d) => no(new Error(`its window crashed (${d.reason})`)));
      c.on("did-fail-load", (_e, _code, text) => no(new Error(`its window did not load: ${text}. ${said}`)));
      c.ipc.handle("job", () => m);
      c.ipc.on("done", (_e, r: { ok?: unknown; error?: string }) => (r.error !== undefined ? no(new Error(r.error)) : ok(r.ok)));
      c.ipc.handle("read", (_e, p: string) => fs.promises.readFile(String(p)));
      c.ipc.handle("exists", (_e, p: string) => fs.existsSync(String(p)));
      c.ipc.handle("list", (_e, p: string) => fs.promises.readdir(String(p)));
      c.ipc.handle("write", async (_e, name: string, bytes: Uint8Array) => { const to = path.join(m.out, path.basename(String(name))); await fs.promises.writeFile(to, bytes); return to; });
      c.ipc.handle("glb", (_e, p: string) => glb.of(String(p)));
      c.ipc.handle("open", async (_e, o: Look) => {
        named(o.url);
        const id = ++n, off = () => { open.get(id)?.close(); open.delete(id); };
        try { await Looked.open(o, (x) => { open.set(id, x); if (ended) { off(); throw new Error("stopped"); } }); return id; } catch (e) { off(); throw e; }
      });
      c.ipc.handle("on", async (_e, id: number, op: string, ...a: unknown[]) => {
        const x = open.get(id);
        if (!x || !(OPS as readonly string[]).includes(op)) throw new Error("that window is closed");
        if (op === "go") named(a[0]);
        if (op === "close") open.delete(id);
        return (x as unknown as Record<string, (...b: unknown[]) => unknown>)[op](...a);
      });
      w.loadFile(path.join(m.lib, "page.html")).catch(no);
    });
  } finally { over(); }
}
