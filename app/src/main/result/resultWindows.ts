// Several windows in the result at once: pages and files side by side, or two under a curtain, led together (views/compare). Each has an address
// of its own on the tab's little server, so its page finds its files; a file that is no page is shown by views/compare/view.html.
import * as fs from "fs";
import type { IncomingMessage, ServerResponse } from "http";
import * as path from "path";
import { tr } from "../core/strings";

/** A window as it is asked for and kept: a file (or a local server's address) and the words over it; skins: the pictures of a model's surface that lie beside it. */
export interface WindowAsk { path: string; label: string; skins?: string[] }
type WindowKind = "page" | "url" | "model" | "image" | "video" | "audio" | "text";
/** root: the folder its page may take files from; for a file the one above its own (a model's pictures often lie beside it). */
export interface ResultWindow extends WindowAsk { kind: WindowKind; root: string; rel: string }

const KINDS: [WindowKind, RegExp][] = [["page", /\.html?$/i], ["model", /\.(glb|gltf|fbx|obj|stl)$/i], ["image", /\.(png|jpe?g|webp|gif|bmp|avif|svg|ico)$/i], ["video", /\.(mp4|webm|mov|m4v|mkv)$/i],
  ["audio", /\.(wav|mp3|ogg|m4a|flac|opus)$/i], ["text", /\.(md|markdown|txt|csv|tsv|json|ya?ml|xml|toml|ini|log|srt|vtt|po|diff|patch|ts|tsx|js|jsx|mjs|css|cs|py|cpp|cc|c|h|hpp|java|kt|go|rs|rb|php|swift|lua|gd|shader|hlsl|glsl|sql|sh|ps1)$/i]];
/** What a shown file may ask for besides itself. */
const BESIDE = /\.(png|jpe?g|webp|bmp|gif|bin|mtl|ktx2)$/i;
export const MOST_WINDOWS = 9;

/** root: the folder of the task the file belongs to, if it does. A string: why it cannot be shown. */
export function windowOf(a: WindowAsk, file: string, root?: string): ResultWindow | string {
  if (/^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?(\/|$)/i.test(a.path)) return { ...a, kind: "url", root: "", rel: "" };
  try { if (fs.statSync(file).isDirectory()) file = path.join(file, "index.html"); } catch { /* said below */ }
  if (!fs.existsSync(file) || !fs.statSync(file).isFile()) return `No such file: ${file}`;
  const kind = KINDS.find(([, x]) => x.test(file))?.[0];
  if (!kind) return `Files of this kind cannot be shown: ${file}. Shown are web pages, glb gltf fbx obj stl, pictures, videos, sounds, texts and tables (csv).`;
  const from = kind === "page" ? root ?? path.dirname(file) : path.dirname(path.dirname(file));
  return { path: file, label: a.label, kind, root: from, rel: path.relative(from, file), ...(kind === "model" && a.skins?.length ? { skins: a.skins } : {}) };
}

const address = (rel: string) => rel.split(path.sep).map(encodeURIComponent).join("/");
/** What the page with the windows is told of them (views/compare/compare.js, view.js). */
function told(windows: ResultWindow[]) {
  const T = ["side", "sideTip", "cut", "cutTip", "together", "togetherTip", "sharp", "sharpTip", "big", "wait", "reading", "cannot", "noView", "empty3d", "lookOwn", "lookClay", "lookWire", "anim", "home", "tris", "light", "tint", "ground", "byLeft", "byRight", "byMiddle", "byWheel",
    "fTris", "fVerts", "fParts", "fMats", "fUv", "fColor", "fNormal", "fMetal", "fRough", "fAo", "fGlow", "fAlpha", "fVcol", "fBones", "fClips",
    "moment", "playTip", "hearTip", "cutText"];
  return {
    texts: Object.fromEntries(T.map((k) => [k, tr(`windows.${k}`)])),
    windows: windows.map((w, n) => ({
      label: w.label,
      src: w.kind === "url" ? w.path : w.kind === "page" ? `page/${n}/${address(w.rel)}` : `view.html?n=${n}`,
      ...(w.kind === "page" || w.kind === "url" ? {} : { file: { url: `file/${n}/${address(w.rel)}`, name: path.basename(w.path), kind: w.kind, ...(w.skins?.length ? { skins: w.skins.map((f, i) => ({ url: `skin/${n}/${i}/${encodeURIComponent(path.basename(f))}`, name: path.basename(f) })) } : {}) } }),
    })),
  };
}

/** The address of the windows on the tab's server. */
export const WINDOWS_AT = "/__focus/";
/** ... of files that are looked at outside of the Result frame, one at a time: "/__look/<number>/view.html?n=0", with the same viewer. */
export const LOOK = /^\/__look\/(\d+)\/(.*)$/;
const within = (dir: string, file: string) => file === dir || file.startsWith(dir + path.sep);

/** Answers for an address under WINDOWS_AT. send: gives a file; taken: a file a window's page loaded (its changes reload it). */
export function serveWindows(windows: ResultWindow[], rel: string, res: ServerResponse, o: { send(file: string): void; taken(root: string, rel: string): void; hidden: RegExp; viewsDir: string }) {
  const none = () => { res.writeHead(404, { "Content-Type": "text/plain" }).end("not found"); };
  const at = rel.slice(WINDOWS_AT.length), [what, no, ...rest] = at.split("/"), w = windows[Number(no)];
  if (at === "list.json") { res.writeHead(200, { "Content-Type": "application/json", "Cache-Control": "no-store" }).end(JSON.stringify(told(windows))); return; }
  if (what === "skin") { const f = w?.skins?.[Number(rest[0])]; if (f && BESIDE.test(f)) o.send(f); else none(); return; }
  if (what === "page" || what === "file") {
    const file = w && path.resolve(w.root, rest.join("/")), own = file === w?.path;
    if (!file || !w.root || !within(w.root, file) || o.hidden.test(path.relative(w.root, file)) || (what === "file" && !own && !BESIDE.test(file))) { none(); return; }
    o.taken(w.root, path.relative(w.root, file));
    if (what === "page" && /\.html?$/i.test(file)) { page(file, res, none); return; }
    o.send(file);
    return;
  }
  // the page with the windows itself, the viewer of files and what they share with the other views
  const base = what === "shared" ? path.join(o.viewsDir, "shared") : path.join(o.viewsDir, "compare"), file = path.resolve(base, what === "shared" ? at.slice(7) : at || "index.html");
  if (!within(base, file)) { none(); return; }
  o.send(file);
}
/** A web page of a window: window.js goes in before anything of its own. */
function page(file: string, res: ServerResponse, none: () => void) {
  fs.readFile(file, "utf8", (e, text) => {
    if (e) { none(); return; }
    const first = `<script src="${WINDOWS_AT}window.js"></script>`, head = /<head[^>]*>/i.exec(text) ?? /<html[^>]*>/i.exec(text) ?? /<!doctype[^>]*>/i.exec(text), i = head ? head.index + head[0].length : 0;
    res.writeHead(200, { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" }).end(text.slice(0, i) + first + text.slice(i));
  });
}

/** A file over http, a part of it when the page asks for one (a video is not wound without that). */
export function sendFile(req: IncomingMessage, res: ServerResponse, file: string, type: string, size: number) {
  const m = /^bytes=(\d*)-(\d*)$/.exec(String(req.headers.range ?? "")), from = m ? (m[1] ? Number(m[1]) : Math.max(0, size - Number(m[2]))) : 0, to = m?.[1] && m[2] ? Math.min(size - 1, Number(m[2])) : size - 1;
  if (m && (from > to || from >= size)) { res.writeHead(416, { "Content-Range": `bytes */${size}` }).end(); return; }
  res.writeHead(m ? 206 : 200, { "Content-Type": type, "Content-Length": to - from + 1, "Cache-Control": "no-store", "Accept-Ranges": "bytes", ...(m ? { "Content-Range": `bytes ${from}-${to}/${size}` } : {}) });
  if (req.method === "HEAD" || !size) res.end(); else fs.createReadStream(file, { start: from, end: to }).on("error", () => res.destroy()).pipe(res);
}
