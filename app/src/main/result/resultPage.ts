// The result: the task's page next to the chat, served from its folder and reloaded when its files change.
import { BrowserWindow, ipcMain, session } from "electron";
import * as fs from "fs";
import * as http from "http";
import * as net from "net";
import * as path from "path";
import { fileURLToPath } from "url";
import { type MemberId, saveTabState, tabState } from "../chat/chatState";
import { win } from "../core/appState";
import { inFolder, projectKey } from "../core/folders";
import { viewRoots } from "../core/paths";
import { tabFolderOf, relToTab, homesRoot } from "../tabs/tabFolders";
import { tabs } from "../tabs/tabs";
import { keepModelThumb, modelThumb } from "./modelThumbs";
import { closeCopy, loadInCopy, logInCopy, readyCopy, sizeCopy } from "./resultCopies";
import { LOOK, MOST_WINDOWS, type ResultWindow, sendFile, serveWindows, type WindowAsk, windowOf, WINDOWS_AT } from "./resultWindows";

export type Device = "phone" | "phone-land" | "desktop";
export const DEVICES: Record<Device, { w: number; h: number; mobile: boolean }> = {
  phone: { w: 390, h: 844, mobile: true },
  "phone-land": { w: 844, h: 390, mobile: true },
  desktop: { w: 1280, h: 800, mobile: false },
};
export function deviceOf(d: unknown): Device | undefined {
  const s = String(d ?? "").toLowerCase().replace(/[\s_]+/g, "-");
  return s === "phone" || s === "portrait" || s === "phone-portrait" ? "phone"
    : s === "phone-land" || s === "landscape" || s === "phone-landscape" ? "phone-land"
    : s === "desktop" || s === "pc" ? "desktop" : undefined;
}
/** "phone-landscape 844x390": a size as the tools name it. */
export const sizeName = (d: Device) => `${d === "phone-land" ? "phone-landscape" : d} ${DEVICES[d].w}x${DEVICES[d].h}`;

/** An agent's own copy of the page: an offscreen window, never shown, muted, with its own storage; it runs while the
 *  agent works with it (paused after a minute of quiet, closed after ten). */
export interface PageCopy {
  win: BrowserWindow; device: Device; log: string[]; loaded: Promise<unknown>; dbg: boolean; paused: boolean;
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
export interface TabResult {
  /** The opened page: a local file served from its task folder (root), or a local dev server's address. */
  file?: string; root?: string; url?: string;
  /** Several pages and files in windows side by side, instead of one page. */
  windows?: ResultWindow[];
  /** Files shown by themselves outside of the frame, those of one viewer together, by their numbers in the address. */
  looks: ResultWindow[][];
  device: Device;
  server?: http.Server; port?: number;
  /** Its server, from the moment it begins to start: whoever asks meanwhile waits for the same one. */
  serving?: Promise<number>;
  watch: { dir: string; deep: boolean; w: fs.FSWatcher }[]; timer?: NodeJS.Timeout;
  /** Files the page asked for (its HTML, modules, models, data, also missing ones), by projectKey: only their changes reload it. */
  served: Set<string>;
  /** Changed files waiting for the quiet second after the last write (a burst of writes is one reload), as they are named to the user. */
  changed: Map<string, string>;
  copies: Map<MemberId, PageCopy>;
  /** An agent's own size for its copy (result_device); unset: the shared one (the user's pane's). */
  own: Map<MemberId, Device>;
  /** Pinned copies (result_pin) with the files changed since, not loaded yet. */
  pins: Map<MemberId, Set<string>>;
  /** A copy's storage partition: clean=true moves it to a new empty one (the user's and the others' stay). */
  parts: Map<MemberId, string>; cleanN: number;
  /** Shots and frame series by id (s1, s2...) with the size they were taken at; each agent's latest. */
  shots: Map<string, Device>; lastShot: Map<MemberId, string>; shotN: number;
}
export const tabResults = new Map<string, TabResult>();
function resultOf(id: string): TabResult {
  let r = tabResults.get(id);
  if (!r) {
    tabResults.set(id, (r = {
      device: tabState(id).result?.device ?? "phone", looks: [], watch: [], served: new Set(), changed: new Map(), copies: new Map(), own: new Map(),
      pins: new Map(), parts: new Map(), cleanN: 0, shots: new Map(), lastShot: new Map(), shotN: 0,
    }));
  }
  return r;
}
/** So many folders are watched for one result. */
const WATCHED = 40;
export const COPY_PAUSE = 60_000, COPY_CLOSE = 10 * 60_000, COPY_LOG_MAX = 300, RELOAD_QUIET = 1000;
export const MIME: Record<string, string> = {
  ".html": "text/html; charset=utf-8", ".htm": "text/html; charset=utf-8", ".js": "text/javascript", ".mjs": "text/javascript",
  ".css": "text/css", ".json": "application/json", ".map": "application/json", ".txt": "text/plain; charset=utf-8",
  ".xml": "application/xml", ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".gif": "image/gif",
  ".webp": "image/webp", ".avif": "image/avif", ".svg": "image/svg+xml", ".ico": "image/x-icon", ".ktx2": "image/ktx2",
  ".glb": "model/gltf-binary", ".gltf": "model/gltf+json", ".wasm": "application/wasm", ".mp3": "audio/mpeg",
  ".ogg": "audio/ogg", ".wav": "audio/wav", ".m4a": "audio/mp4", ".mp4": "video/mp4", ".webm": "video/webm",
  ".mov": "video/mp4", ".m4v": "video/mp4", ".mkv": "video/x-matroska", ".flac": "audio/flac", ".opus": "audio/ogg", ".md": "text/plain; charset=utf-8", ".csv": "text/plain; charset=utf-8",
  ".bmp": "image/bmp", ".woff": "font/woff", ".woff2": "font/woff2", ".ttf": "font/ttf", ".otf": "font/otf",
};
/** Files of a task folder no page gets: git's, Focus's, the AI programs' own, secrets of the environment. */
const PRIVATE_FILES = /(^|[\\/])(\.git|\.duo|\.claude|\.codex|\.ssh|\.env[^\\/]*)([\\/]|$)/i;
/** A few files for a line: "a.js, b.css and 3 more". */
export function fewFiles(files: string[]): string {
  return files.length <= 4 ? files.join(", ") : `${files.slice(0, 4).join(", ")} and ${files.length - 4} more`;
}

/** The tab's own little web server for its result: the task folder over http (modules, fetch of models and data work,
 *  as they do not from file:), on this computer only, a port per tab (so each tab's page has its own storage). */
function serveResult(id: string, r: TabResult): Promise<number> {
  return r.serving ??= new Promise((resolve, reject) => {
    const srv = http.createServer((req, res) => {
      const cur = tabResults.get(id), root = cur?.root;
      let rel = "";
      try { rel = decodeURIComponent(new URL(req.url ?? "/", "http://x").pathname); } catch { /* a bad address: 404 */ }
      let file = root ? path.resolve(root, "." + rel) : "";
      const host = String(req.headers.host ?? "").toLowerCase(), hidden = !!root && PRIVATE_FILES.test(path.relative(root, file));
      if (!cur || !rel || ![`127.0.0.1:${r.port}`, `localhost:${r.port}`].includes(host) || (req.method !== "GET" && req.method !== "HEAD")) { res.writeHead(404).end(); return; }
      const send = (f: string) => fs.stat(f, (err, st) => {
        if (err || !st.isFile()) {
          // a missing file is the page's error too: its copies hear of it in result_console
          for (const c of tabResults.get(id)?.copies.values() ?? []) logInCopy(c, `error: 404 not found: ${rel}`);
          res.writeHead(404, { "Content-Type": "text/plain" }).end("not found");
          return;
        }
        sendFile(req, res, f, MIME[path.extname(f).toLowerCase()] ?? "application/octet-stream", st.size);
      });
      const look = LOOK.exec(rel), one = look && cur.looks[Number(look[1])];
      if (look) {
        if (one) serveWindows(one, WINDOWS_AT + look[2], res, { send, taken: () => undefined, hidden: PRIVATE_FILES, viewsDir: viewRoots().at(-1)! }); else res.writeHead(404).end();
        return;
      }
      if (cur.windows && rel.startsWith(WINDOWS_AT)) {
        serveWindows(cur.windows, rel, res, { send, taken: (f, page) => { cur.served.add(projectKey(f)); if (!page) watchDir(id, cur, path.dirname(f), false); }, hidden: PRIVATE_FILES, viewsDir: viewRoots().at(-1)! });
        return;
      }
      if (!root || hidden || !inFolder(root, file)) { res.writeHead(404).end(); return; }
      try { if (fs.statSync(file).isDirectory()) file = path.join(file, "index.html"); } catch { /* missing: 404 below */ }
      cur.served.add(projectKey(file)); // its changes reload the page (a missing one too: once it appears)
      send(file);
    });
    srv.on("error", (e) => { if (!r.port) r.serving = undefined; reject(e); });
    srv.listen(0, "127.0.0.1", () => {
      if (tabResults.get(id) !== r) { srv.close(); reject(new Error("the tab is closed")); return; }
      r.server = srv;
      resolve((r.port = (srv.address() as net.AddressInfo).port));
    });
  });
}

const resultInfo = (r: TabResult) => ({ url: r.url, file: r.file, device: r.device, ...(r.windows ? { windows: r.windows.map((w) => w.label) } : {}) });

/** Everyone sees what is open now: the user's pane, and the AIs' copies when it is another page or theirs was asked for (by). */
async function shown(id: string, r: TabResult, was: string | undefined, by?: MemberId, clean = false): Promise<string> {
  const fresh = r.url !== was;
  saveTabState(id);
  win?.webContents.send("result", id, resultInfo(r));
  for (const [agent, c] of r.copies) {
    sizeCopy(c, r.own.get(agent) ?? r.device);
    if (agent === by && clean) continue; // made anew below
    if (fresh || agent === by) { r.pins.get(agent)?.clear(); loadInCopy(c, r.url!, `--- opened ${r.url} ---`); }
  }
  if (!by) return "";
  const c = await readyCopy(id, by, undefined, clean);
  return typeof c === "string" ? "" : ` (yours: ${sizeName(c.device)}${clean ? ", with empty storage of its own" : ""})`;
}

/** A path as the AIs give it: absolute, relative to the tab's folder, or as the project names it. */
function placeOf(id: string, t: string): string {
  if (/^file:/i.test(t)) { try { t = fileURLToPath(t); } catch { /* as a path */ } }
  const here = tabs.get(id)?.project ?? "", own = tabFolderOf(id) ?? homesRoot(), file = path.resolve(own, t);
  return !fs.existsSync(file) && here && fs.existsSync(path.resolve(here, t)) ? path.resolve(here, t) : file;
}
/** The task folder a file is served from: the project's or the tab's own, the nearer one when one lies in the other (the page may sit deeper, in dist/ or build/). */
const taskRoot = (id: string, file: string) => [tabs.get(id)?.project, tabFolderOf(id)].filter((d): d is string => !!d && inFolder(d, file)).sort((a, b) => b.length - a.length)[0];
/** A file for a window of its own. The pictures of a model's surface come along from the folders of the task and from beside the model. */
function shownBy(id: string, a: WindowAsk): ResultWindow | string {
  const file = placeOf(id, a.path), skins = a.skins?.map((f) => placeOf(id, f)).filter((f) => taskRoot(id, f) || inFolder(path.dirname(file), f));
  return windowOf({ ...a, skins }, file, taskRoot(id, file));
}

let windowsNo = 0;
/** Opens pages and files in windows side by side. A string that begins with "No": why not. */
export async function openWindows(id: string, asked: WindowAsk[], by?: MemberId): Promise<string> {
  const list = asked.filter((a) => a.path.trim()).map((a) => { const p = a.path.trim().replace(/^["']|["']$/g, ""); return shownBy(id, { path: p, label: a.label.trim(), skins: a.skins }); });
  if (!list.length || list.length > MOST_WINDOWS) return `Not opened: give 1 to ${MOST_WINDOWS} files.`;
  const wrong = list.filter((w) => typeof w === "string");
  if (wrong.length) return `Not opened. ${wrong.join(" ")}`;
  const r = resultOf(id), was = r.url, port = await serveResult(id, r), windows = list as ResultWindow[];
  // a window without words over it is called by its file, with the folder when there are several of that name
  const base = (w: ResultWindow) => path.basename(w.path) || w.path;
  for (const w of windows) w.label ||= windows.filter((x) => base(x) === base(w)).length > 1 && w.root ? `${path.basename(path.dirname(w.path))}/${base(w)}` : base(w);
  unwatchResult(r);
  Object.assign(r, { file: undefined, root: undefined, windows, device: "desktop", served: new Set(), url: `http://127.0.0.1:${port}${WINDOWS_AT}?${++windowsNo}` });
  for (const w of windows) if (w.root) watchDir(id, r, w.kind === "page" ? w.root : path.dirname(w.path), w.kind === "page");
  tabState(id).result = { target: "", device: r.device, windows: windows.map(({ path: p, label, skins }) => ({ path: p, label, ...(skins ? { skins } : {}) })) };
  const mine = await shown(id, r, was, by);
  return `Opened ${windows.length} window(s) in the Result pane: ${windows.map((w, i) => `${i + 1} "${w.label}"`).join(", ")}. The mouse, the wheel and the keys go to all of them at once; your own copy shows ` +
    `them too${mine}. Look with result_shot / result_frames.`;
}

/** The address of a page that shows one of these files at a time (models, a clip, a sound, a text, a table); "": they cannot be shown so. One of several that is gone keeps its place, the page says so. */
export async function lookAt(id: string, asked: WindowAsk[]): Promise<string> {
  const all: ResultWindow[] = [];
  for (const a of asked) {
    const file = placeOf(id, a.path), w = shownBy(id, { ...a, label: a.label || path.basename(file) });
    if (typeof w !== "string") all.push(w); else if (asked.length > 1) all.push({ path: file, label: "", kind: "model", root: path.dirname(file), rel: path.basename(file) });
  }
  if (!all.some((w) => fs.existsSync(w.path)) || all.some((w) => w.kind === "page" || w.kind === "url")) return "";
  const key = (l: ResultWindow[]) => JSON.stringify(l.map((w) => [w.path, w.skins])), r = resultOf(id), port = await serveResult(id, r), has = r.looks.findIndex((x) => key(x) === key(all));
  return `http://127.0.0.1:${port}/__look/${has < 0 ? r.looks.push(all) - 1 : has}/view.html?n=0`;
}

/** Opens a page in the result for everyone: the user's pane and every AI's copy. A file (absolute, or relative to
 *  the tab's folder; a folder means its index.html) or a local dev server's address. The same page again reloads only the
 *  asking agent's copy (by); clean gives that copy new empty storage. */
export async function openResult(id: string, target: string, device?: Device, by?: MemberId, clean = false): Promise<string> {
  const r = resultOf(id);
  let t = target.trim().replace(/^["']|["']$/g, "");
  if (!t) return "Give the page: a path to an .html file (or its folder), or a local http://127.0.0.1:<port>/ address.";
  const was = r.url;
  if (device) r.device = device;
  if (/^https?:\/\/(127\.0\.0\.1|localhost|\[::1\])(:\d+)?(\/|$)/i.test(t)) {
    if (/^https:|^http:\/\/\[/i.test(t)) return "The user's frame shows plain http pages of 127.0.0.1 or localhost only: serve the page there and give that address.";
    unwatchResult(r);
    Object.assign(r, { file: undefined, root: undefined, windows: undefined, url: t });
  } else {
    let file = placeOf(id, t);
    try { if (fs.statSync(file).isDirectory()) file = path.join(file, "index.html"); } catch { /* checked below */ }
    if (!fs.existsSync(file) || !fs.statSync(file).isFile()) return `No such file: ${file}`;
    if (!/\.html?$/i.test(file)) return `Not a web page (.html): ${file}. A model, a picture, a video, a sound, a text or a table is shown by result_windows.`;
    const root = taskRoot(id, file) ?? path.dirname(file);
    const port = await serveResult(id, r);
    const rel = path.relative(root, file).split(path.sep).map(encodeURIComponent).join("/");
    Object.assign(r, { file, root, windows: undefined, url: `http://127.0.0.1:${port}/${rel}` });
    if (r.url !== was) r.served = new Set();
    r.served.add(projectKey(file));
    unwatchResult(r);
    watchDir(id, r, root, true);
  }
  tabState(id).result = { target: r.file ?? r.url!, device: r.device };
  const mine = await shown(id, r, was, by, clean);
  return `Opened ${r.file ? relToTab(id, r.file) : r.url} (${sizeName(r.device)}) in the Result pane for the user; your ` +
    `own copy shows it too${mine}. Look at it with result_shot / result_frames.`;
}

/** Changes of the files the page loaded reload it - once, a second after the last write; other files (reports, drafts,
 *  temp files) and dot-folders (.duo, .git, .drafts) never do. deep: with all that lies below, as a page takes its files from there;
 *  a file that is no page has only the folders it took something from, its own may be one where everything lies. */
function watchDir(id: string, r: TabResult, root: string, deep: boolean) {
  if (r.watch.length >= WATCHED || r.watch.some((x) => x.deep === deep && projectKey(x.dir) === projectKey(root))) return;
  try {
    const w = fs.watch(root, { recursive: deep }, (_ev, name) => {
      const rel = String(name ?? "").split(/[\\/]+/).filter(Boolean).join("/");
      if (!rel || /(^|\/)(\.[^/]*|node_modules)(\/|$)/.test(rel)) return;
      const key = projectKey(path.join(root, rel));
      if (!r.served.has(key)) return; // not part of the page
      if (!r.changed.has(key)) r.changed.set(key, rel);
      clearTimeout(r.timer);
      r.timer = setTimeout(() => {
        const files = [...r.changed.values()];
        r.changed.clear();
        reloadResult(id, files);
      }, RELOAD_QUIET);
    });
    w.on("error", () => { try { w.close(); } catch { /* closed */ } });
    r.watch.push({ dir: root, deep, w });
  } catch { /* no watching: the reload button and result_reload still work */ }
}
function unwatchResult(r: TabResult) {
  clearTimeout(r.timer);
  r.changed.clear();
  for (const { w } of r.watch.splice(0)) try { w.close(); } catch { /* closed */ }
}

/** A new version of the page: the user's pane (unless "Auto" is off: it shows a badge) and the unpinned copies reload. */
function reloadResult(id: string, files: string[]) {
  const r = tabResults.get(id);
  if (!r?.url) return;
  const what = fewFiles(files);
  win?.webContents.send("result-reload", id, files);
  for (const [, pin] of r.pins) for (const f of files) pin.add(f);
  for (const [agent, c] of r.copies) {
    if (r.pins.has(agent)) logInCopy(c, `--- new version (changed: ${what}); your copy is pinned, not reloaded ---`);
    else loadInCopy(c, r.url, `--- reloaded: changed ${what} ---`);
  }
}

/** Esc in the window: the Result pane's page (a local frame, the current page or an old version) lets the mouse go. */
export function unlockPointer() {
  const wc = win?.webContents;
  if (!wc || wc.isDestroyed()) return;
  for (const f of wc.mainFrame.framesInSubtree) {
    if (f === wc.mainFrame || !/^https?:\/\/(127\.0\.0\.1|localhost|\[::1\])(:\d+)?\//i.test(f.url)) continue;
    void f.executeJavaScript("document.pointerLockElement && document.exitPointerLock()").catch(() => undefined);
  }
}

/** A closed tab: its result's server, watcher and copies go. */
export function stopResult(id: string) {
  const r = tabResults.get(id);
  if (!r) return;
  tabResults.delete(id);
  unwatchResult(r);
  for (const a of [...r.copies.keys()]) closeCopy(r, a);
  try { r.server?.close(); } catch { /* closed */ }
}

export function registerResultIpc() {
  ipcMain.handle("result-state", async (_e, id: string) => {
    const r = resultOf(String(id)), saved = tabState(String(id)).result;
    if (!r.url && saved && tabs.has(String(id))) await (saved.windows ? openWindows(String(id), saved.windows) : saved.target ? openResult(String(id), saved.target, saved.device) : undefined)?.catch(() => undefined);
    return resultInfo(r);
  });
  const asked = (w: WindowAsk): WindowAsk => ({ path: String(w?.path ?? ""), label: String(w?.label ?? ""), ...(Array.isArray(w?.skins) ? { skins: w.skins.map(String) } : {}) });
  // files the user asked to see (the Workflow frame): "" or why not
  ipcMain.handle("result-windows", async (_e, id: string, list: WindowAsk[]) => {
    if (!tabs.has(String(id)) || !Array.isArray(list)) return "";
    const said = await openWindows(String(id), list.map(asked));
    return said.startsWith("Not opened") ? said : "";
  });
  ipcMain.handle("result-look", (_e, id: string, list: WindowAsk[]) => (tabs.has(String(id)) && Array.isArray(list)
    ? lookAt(String(id), list.map(asked)).catch(() => "") : ""));
  ipcMain.handle("model-thumb", (_e, file: string, skins: string[], cut?: boolean) => modelThumb(String(file ?? ""), (Array.isArray(skins) ? skins : []).map(String), !!cut));
  ipcMain.handle("model-thumb-keep", (_e, file: string, skins: string[], bytes: Uint8Array, facts: unknown, cut?: boolean) => keepModelThumb(String(file ?? ""), (Array.isArray(skins) ? skins : []).map(String), bytes, facts, !!cut));
  ipcMain.on("result-device", (_e, id: string, device: string) => {
    const d = deviceOf(device);
    if (!d || !tabs.has(String(id))) return;
    resultOf(String(id)).device = d; // the copies follow at the agents' next look
    const st = tabState(String(id));
    if (st.result) { st.result.device = d; saveTabState(String(id)); }
  });
  ipcMain.handle("result-restart", async (_e, id: string) => {
    const r = tabResults.get(String(id));
    if (r?.port) await session.defaultSession.clearStorageData({ origin: `http://127.0.0.1:${r.port}` }).catch(() => undefined);
  });
  ipcMain.handle("result-grab", async (_e, rect: { x: number; y: number; width: number; height: number }) => {
    if (!win || !rect) return undefined;
    const z = win.webContents.getZoomFactor() || 1;
    const img = await win.webContents.capturePage({ x: Math.round(rect.x * z), y: Math.round(rect.y * z),
      width: Math.max(1, Math.round(rect.width * z)), height: Math.max(1, Math.round(rect.height * z)) }).catch(() => undefined);
    // the pixels as they are: a PNG of a large window holds everything up for a second or two
    return img && !img.isEmpty() ? { ...img.getSize(), bgra: img.toBitmap() } : undefined;
  });
}
