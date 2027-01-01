// Images of a chat: copies kept in the tab's folder, their thumbnails and sizes.
import { clipboard, ClipboardItem, ipcMain, nativeImage } from "electron";
import { createHash } from "crypto";
import * as fs from "fs";
import * as path from "path";
import { inFolder } from "../core/folders";
import { SCRATCH } from "../tabs/tabScratch";
import { tabFolderOf, tabDataDir, homesRoot, tabShotsDir } from "../tabs/tabFolders";
import { tabs } from "../tabs/tabs";
import { tabState, type TabState } from "./chatState";

/** Images of a tab's chat: copies in its own .duo folder (its AIs read there without asking). */
export const chatImageDir = (id: string) => path.join(tabDataDir(tabFolderOf(id) ?? homesRoot()), "chat");
const IMAGE_FILE = /\.(png|jpe?g|gif|webp|bmp)$/i;
const MAX_IMAGES = 6;

/** A picture that lies in the tab's folder to stay there: the user's link to it (window/pictureMenu.ts) is enough, no copy is made. */
function staysThere(id: string, home: string, file: string): boolean {
  if (inFolder(chatImageDir(id), file)) return true;
  return inFolder(home, file) && ![tabDataDir(home), path.join(home, SCRATCH)].some((d) => inFolder(d, file));
}
/** Copies of the message's images in the chat's folder; links: the user's own message, in which a picture of the tab's folder stays where it lies. A path is the AI's (relative to the tab's
 *  folder, else to the project it works in), a pasted file, or '#54/2' (the 2nd image of message #54). Returns the copies and what was left out. */
export function keepImages(id: string, n: number, files: string[], links = false): { kept: string[]; skipped: string[] } {
  const kept: string[] = [], skipped: string[] = [], tab = tabs.get(id)!;
  for (const f of files.slice(0, MAX_IMAGES)) {
    const ref = /^#?(\d+)\/(\d+)$/.exec(String(f).trim());
    const src = ref ? tabState(id).msgs.find((x) => x.n === Number(ref[1]))?.images?.[Number(ref[2]) - 1] ?? "?"
      : [tab.home, tab.project].map((d) => path.resolve(d, String(f).trim())).find((x) => fs.existsSync(x)) ?? "?";
    try {
      if (!IMAGE_FILE.test(src) || !fs.statSync(src).isFile() || fs.statSync(src).size > 25 * 1024 * 1024) throw new Error("not an image");
      if (links && staysThere(id, tab.home, src)) { kept.push(src); continue; }
      const dir = chatImageDir(id);
      fs.mkdirSync(dir, { recursive: true });
      const file = keepImage(src, path.join(dir, `${n}-${kept.length + 1}`));
      kept.push(file);
      try { makeThumb(file); } catch { /* made when the window asks */ }
    } catch { skipped.push(String(f)); }
  }
  skipped.push(...files.slice(MAX_IMAGES).map(String));
  return { kept, skipped };
}

/** The long side of a chat image as it is kept (it is never enlarged). */
const IMAGE_SIDE = 1600;
/** A chat image as the chat keeps it (for good: it is the tab's history): the long side at most IMAGE_SIDE, as JPEG
 *  85, or PNG when it has real transparency. A GIF (it may move), a file the decoder here does not read (WebP, BMP) and
 *  an image that would not get smaller stay as they are. `base` is the copy's path without its extension. */
function keepImage(src: string, base: string): string {
  return lockFile(keepImageAs(src, base));
}

/** It lies in the folder of a chat's own files. */
export const ofChat = (file: string) => path.basename(path.dirname(file)) === "chat" && path.basename(path.dirname(path.dirname(file))) === ".duo";
/** A chat file (image, clip) is the record of what was discussed under it: read-only on disk, so an agent that redraws
 *  a picture cannot write over the one the talk was about (it saves a new file). Locked as kept and when a chat loads. */
export function lockFile(file: string): string {
  try { if (fs.statSync(file).mode & 0o222) fs.chmodSync(file, 0o444); } catch { /* gone: shown as it is */ }
  return file;
}

function keepImageAs(src: string, base: string): string {
  const ext = path.extname(src).toLowerCase();
  const copy = () => { fs.copyFileSync(src, base + ext); return base + ext; };
  if (ext === ".gif") return copy();
  if (/^\.jpe?g$/.test(ext) && fs.statSync(src).size < 1024 * 1024) { // small enough already ("Frame to chat" makes it so)
    const side = Math.max(...imageSize(src));
    if (side > 0 && side <= IMAGE_SIDE) return copy();
  }
  let img = nativeImage.createFromPath(src);
  if (img.isEmpty()) return copy();
  const { width: w, height: hh } = img.getSize(), k = Math.min(1, IMAGE_SIDE / Math.max(w, hh, 1));
  if (k < 1) img = img.resize({ width: Math.max(1, Math.round(w * k)), height: Math.max(1, Math.round(hh * k)), quality: "best" });
  const alpha = hasAlpha(img);
  const out = alpha ? img.toPNG() : img.toJPEG(85);
  if (k === 1 && out.length >= fs.statSync(src).size) return copy();
  const dst = base + (alpha ? ".png" : ".jpg");
  fs.writeFileSync(dst, out);
  return dst;
}

/** Transparency that matters: more than half a percent of the pixels see-through (a sprite, a cut-out), not a stray edge. */
function hasAlpha(img: Electron.NativeImage): boolean {
  const bmp = img.toBitmap();
  let clear = 0;
  for (let i = 3; i < bmp.length; i += 4) if (bmp[i] < 250) clear++;
  return clear > (bmp.length / 4) * 0.005;
}

/** A chat thumbnail fits this box: twice the largest the chat shows a picture (.chat-imgs img: 180×130 CSS px), so it
 *  stays sharp on HiDPI screens. */
const THUMB_W = 360, THUMB_H = 260;

/** The thumbnail of a chat image, made when missing, in .duo/chat/thumbs (regenerable: never locked, made again when
 *  deleted): JPEG, or PNG when it has real transparency. A GIF (it moves), a file the decoder here does not read and an
 *  image already that small are shown as they are: their own path comes back. */
function makeThumb(file: string, base = path.join(path.dirname(file), "thumbs", path.basename(file))): string {
  for (const e of [".jpg", ".png"]) if (fs.existsSync(base + e)) return base + e;
  if (/\.gif$/i.test(file)) return file;
  const [w, hh] = imageSize(file);
  if (w && hh && w <= THUMB_W && hh <= THUMB_H) return file;
  let img = nativeImage.createFromPath(file);
  if (img.isEmpty()) return file;
  const s = img.getSize(), k = Math.min(1, THUMB_W / Math.max(1, s.width), THUMB_H / Math.max(1, s.height));
  if (k === 1) return file;
  img = img.resize({ width: Math.max(1, Math.round(s.width * k)), height: Math.max(1, Math.round(s.height * k)), quality: "good" });
  const alpha = hasAlpha(img), dst = base + (alpha ? ".png" : ".jpg");
  fs.mkdirSync(path.dirname(base), { recursive: true });
  fs.writeFileSync(dst + ".part", alpha ? img.toPNG() : img.toJPEG(82));
  fs.renameSync(dst + ".part", dst); // whole or not there: the window never gets half a file
  return dst;
}

const thumbJobs = new Map<string, Promise<string>>();
let thumbChain: Promise<unknown> = Promise.resolve();
/** A chat image's thumbnail for the window. One already made comes at once; the rest are made one at a time, each after
 *  a turn of the event loop, so the first look at an old chat full of pictures does not hold the app up. Only images
 *  of a chat (.duo/chat) get one, and those of the tab's folder a chat shows by a link (id: whose chat); any other path comes back as it is. */
function thumbOf(file: string, id = ""): Promise<string> {
  const f = path.resolve(file), home = tabFolderOf(id);
  let base = path.join(path.dirname(f), "thumbs", path.basename(f));
  if (!IMAGE_FILE.test(f)) return Promise.resolve(f);
  if (!ofChat(f)) try {
    if (!home || !inFolder(home, f)) return Promise.resolve(f);
    const { size, mtimeMs } = fs.statSync(f); // (it may be drawn anew under its name)
    base = path.join(chatImageDir(id), "thumbs", `at-${createHash("sha1").update(`${f}|${size}|${mtimeMs}`).digest("hex").slice(0, 16)}`);
  } catch { return Promise.resolve(f); }
  for (const e of [".jpg", ".png"]) if (fs.existsSync(base + e)) return Promise.resolve(base + e);
  let job = thumbJobs.get(f);
  if (!job) {
    job = thumbChain.then(() => new Promise<string>((ok) => setImmediate(() => {
      try { ok(makeThumb(f, base)); } catch { ok(f); }
      thumbJobs.delete(f);
    })));
    thumbChain = job;
    thumbJobs.set(f, job);
  }
  return job;
}

/** A picture as an AI is handed it with chat_media: one shown by a link is as large as it was made, too large for that; a smaller one is made, for the moment. */
export function forAi(id: string, file: string): string {
  try {
    if (ofChat(file)) return file;
    const { size, mtimeMs } = fs.statSync(file), base = path.join(tabShotsDir(id), `seen-${createHash("sha1").update(`${file}|${size}|${mtimeMs}`).digest("hex").slice(0, 16)}`);
    const has = [".jpg", ".png", path.extname(file).toLowerCase()].map((e) => base + e).find((f) => fs.existsSync(f));
    if (has) return has;
    return keepImageAs(file, base);
  } catch { return file; }
}

/** Messages kept before the sizes were recorded get them from their files' headers (nothing decoded). */
export function fillSizes(st: TabState): boolean {
  let changed = false;
  for (const m of st.msgs) {
    if (m.images?.length && m.dims?.length !== m.images.length) { m.dims = m.images.map(imageSize); changed = true; }
    for (const x of m.media ?? []) {
      if (x.kind !== "video" || x.w != null || !x.frames?.[0]) continue;
      [x.w, x.h] = imageSize(x.frames[0]); // its frames are the video's own shape
      changed = true;
    }
  }
  return changed;
}

/** An image's width and height as it shows, from its header alone (PNG, JPEG with its EXIF turn, GIF, WebP, BMP);
 *  [0, 0] when unknown. */
export function imageSize(file: string): [number, number] {
  let fd: number | undefined;
  try {
    fd = fs.openSync(file, "r");
    const at = (pos: number, len: number) => { const b = Buffer.alloc(len); return b.subarray(0, fs.readSync(fd!, b, 0, len, pos)); };
    const h = at(0, 32), sig = h.toString("latin1", 0, 4);
    if (h.length >= 24 && h.readUInt32BE(0) === 0x89504e47) return [h.readUInt32BE(16), h.readUInt32BE(20)];
    if (h.length >= 10 && sig.startsWith("GIF")) return [h.readUInt16LE(6), h.readUInt16LE(8)];
    if (h.length >= 26 && sig.startsWith("BM")) return [Math.abs(h.readInt32LE(18)), Math.abs(h.readInt32LE(22))];
    if (h.length >= 30 && sig === "RIFF" && h.toString("latin1", 8, 12) === "WEBP") {
      const c = h.toString("latin1", 12, 16);
      if (c === "VP8 ") return [h.readUInt16LE(26) & 0x3fff, h.readUInt16LE(28) & 0x3fff];
      if (c === "VP8L") { const v = h.readUInt32LE(21); return [(v & 0x3fff) + 1, ((v >>> 14) & 0x3fff) + 1]; }
      if (c === "VP8X") return [h.readUIntLE(24, 3) + 1, h.readUIntLE(27, 3) + 1];
    }
    if (h[0] === 0xff && h[1] === 0xd8) { // JPEG: walk the segments to the frame header (SOFn)
      let pos = 2, turned = false;
      for (let i = 0; i < 1000; i++) {
        const s = at(pos, 9);
        if (s.length < 4 || s[0] !== 0xff) break;
        const mk = s[1];
        if (mk === 0xff) { pos++; continue; } // a fill byte
        const len = s.readUInt16BE(2);
        if (mk >= 0xc0 && mk <= 0xcf && mk !== 0xc4 && mk !== 0xc8 && mk !== 0xcc) {
          if (s.length < 9) break;
          const w = s.readUInt16BE(7), hh = s.readUInt16BE(5);
          return turned ? [hh, w] : [w, hh];
        }
        if (mk === 0xe1) turned ||= exifTurned(at(pos + 4, Math.min(len - 2, 64 * 1024)));
        pos += 2 + len;
      }
    }
  } catch { /* unreadable: unknown */ } finally { if (fd != null) try { fs.closeSync(fd); } catch { /* closed */ } }
  return [0, 0];
}

/** A JPEG's EXIF orientation 5-8: shown turned a quarter, its width and height swap (Chromium shows it so). */
function exifTurned(x: Buffer): boolean {
  try {
    if (x.toString("latin1", 0, 4) !== "Exif") return false;
    const t = x.subarray(6), le = t.toString("latin1", 0, 2) === "II";
    const u16 = (o: number) => (le ? t.readUInt16LE(o) : t.readUInt16BE(o));
    const ifd = le ? t.readUInt32LE(4) : t.readUInt32BE(4), n = u16(ifd);
    for (let i = 0; i < n; i++) { const e = ifd + 2 + i * 12; if (u16(e) === 0x0112) return u16(e + 8) >= 5; }
  } catch { /* a broken EXIF: as it is */ }
  return false;
}

export function registerChatImageIpc() {
  // a chat image onto the clipboard as an image (the copy icon on it)
  ipcMain.handle("chat-copy-image", async (_e, file: string) => {
    const img = nativeImage.createFromPath(String(file ?? ""));
    if (img.isEmpty()) return false;
    const png = new Blob([new Uint8Array(img.toPNG())], { type: "image/png" });
    return clipboard.write([new ClipboardItem({ "image/png": png })]).then(() => true, () => false);
  });
  ipcMain.handle("chat-thumb", (_e, file: string, id?: string) => thumbOf(String(file ?? ""), String(id ?? "")));
}
