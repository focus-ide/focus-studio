// Pictures of an AI's copy: shots, contact sheets of frames, and the check that points belong to the last shot.
import { nativeImage } from "electron";
import * as fs from "fs";
import * as path from "path";
import type { DuoAgent } from "../chat/chatState";
import { duoShotsDir } from "../tabs/tabFolders";
import { DUO_DEVICES, type DuoCopy, type DuoDevice, type DuoResult, duoSizeName } from "./resultPage";

export function duoShotName(id: string, agent: DuoAgent | "board", suffix = "", ext = "png"): string {
  const dir = duoShotsDir(id);
  fs.mkdirSync(dir, { recursive: true });
  const n = new Date(), p2 = (x: number, l = 2) => String(x).padStart(l, "0");
  const stamp = `${p2(n.getHours())}${p2(n.getMinutes())}${p2(n.getSeconds())}-${p2(n.getMilliseconds(), 3)}`;
  return path.join(dir, `${agent}-${stamp}${suffix}.${ext}`);
}
/** A shot on disk: JPEG (quality 85) unless PNG is asked. */
export function duoSaveShot(img: Electron.NativeImage, file: string) {
  fs.writeFileSync(file, file.endsWith(".png") ? img.toPNG() : img.toJPEG(85));
}

/** The digits and signs of a contact sheet's labels, 5x7 pixels each (rows of bits, top to bottom). */
const DUO_GLYPHS: Record<string, string> = {
  "0": "01110100011001110101110011000101110", "1": "00100011000010000100001000010001110",
  "2": "01110100010000100010001000100011111", "3": "11110000010000101110000010000111110",
  "4": "00010001100101010010111110001000010", "5": "11111100001111000001000011000101110",
  "6": "00110010001000011110100011000101110", "7": "11111000010001000100010000100001000",
  "8": "01110100011000101110100011000101110", "9": "01110100011000101111000010001001100",
  "+": "00000001000010011111001000010000000", "-": "00000000000000011111000000000000000",
  "#": "01010010101111101010111110101001010", "m": "00000000001101010101101011000110001",
  "s": "00000000000111110000011100000111110", ".": "00000000000000000000000000110001100",
  ":": "00000011000110000000011000110000000", " ": "00000000000000000000000000000000000",
};

/** One picture of many frames in a grid (at most about 1600 px a side), each with its label ("3 +412ms") under it. */
export function duoSheet(pics: { img: Electron.NativeImage; label: string }[]): Electron.NativeImage {
  const LBL = 20, GAP = 4, MAX = 1600, n = pics.length;
  const s0 = pics[0].img.getSize();
  let best = { cols: 1, k: 0 };
  for (let cols = 1; cols <= n; cols++) {
    const rows = Math.ceil(n / cols);
    const k = Math.min(1, (MAX - GAP * (cols + 1)) / (cols * s0.width), (MAX - GAP * (rows + 1) - rows * LBL) / (rows * s0.height));
    if (k > best.k) best = { cols, k };
  }
  const tw = Math.max(16, Math.floor(s0.width * best.k)), th = Math.max(16, Math.floor(s0.height * best.k));
  const cols = best.cols, rows = Math.ceil(n / cols);
  const W = GAP + cols * (tw + GAP), H = GAP + rows * (th + LBL + GAP);
  const buf = Buffer.alloc(W * H * 4, 0x24);
  for (let i = 3; i < buf.length; i += 4) buf[i] = 255;
  pics.forEach((p, i) => {
    const x0 = GAP + (i % cols) * (tw + GAP), y0 = GAP + Math.floor(i / cols) * (th + LBL + GAP);
    const t = p.img.resize({ width: tw, height: th, quality: "good" });
    const sz = t.getSize(), bmp = t.toBitmap();
    const w = Math.min(sz.width, tw), h = Math.min(sz.height, th);
    if (bmp.length >= sz.width * sz.height * 4) {
      for (let y = 0; y < h; y++) bmp.copy(buf, ((y0 + y) * W + x0) * 4, y * sz.width * 4, y * sz.width * 4 + w * 4);
    }
    // the label: white 5x7 glyphs at twice their size
    let cx = x0 + 2;
    for (const ch of p.label) {
      const g = DUO_GLYPHS[ch] ?? DUO_GLYPHS[" "];
      for (let gy = 0; gy < 7; gy++) for (let gx = 0; gx < 5; gx++) {
        if (g[gy * 5 + gx] !== "1") continue;
        for (let dy = 0; dy < 2; dy++) for (let dx = 0; dx < 2; dx++) {
          const px = cx + gx * 2 + dx, py = y0 + th + 3 + gy * 2 + dy;
          if (px < x0 + tw && py < H) buf.fill(255, (py * W + px) * 4, (py * W + px) * 4 + 4);
        }
      }
      cx += 12;
      if (cx > x0 + tw - 10) break;
    }
  });
  return nativeImage.createFromBitmap(buf, { width: W, height: H });
}

/** A new shot id with its size; the agent's latest. */
export function duoShotId(r: DuoResult, agent: DuoAgent, device: DuoDevice): string {
  const sid = `s${++r.shotN}`;
  r.shots.set(sid, device);
  r.lastShot.set(agent, sid);
  if (r.shots.size > 1000) r.shots.delete(r.shots.keys().next().value!);
  return sid;
}

/** Points taken from a shot of another size land elsewhere: refused before anything reaches the page. */
export function duoPointsCheck(r: DuoResult, agent: DuoAgent, c: DuoCopy, shot: unknown, pts: { x: number; y: number }[]): string | undefined {
  const d = DUO_DEVICES[c.device], size = duoSizeName(c.device);
  const asked = shot != null && String(shot).trim() !== "" ? String(shot).trim().replace(/^#/, "") : undefined;
  const sid = asked ?? r.lastShot.get(agent), from = sid ? r.shots.get(sid) : undefined;
  if (asked && !from) return `No shot '${asked}': give the id a result_shot answer named (s7), or none.`;
  if (from && from !== c.device) {
    return `Not sent: the points come from shot ${sid} (${duoSizeName(from)}), but your copy is ${size} now - the same ` +
      `point lands elsewhere. Take result_shot without device and use its points, or set your copy's size with ` +
      `result_device(${from === "phone-land" ? "phone-landscape" : from}).`;
  }
  const out = pts.find((p) => !(p.x >= 0 && p.y >= 0 && p.x < d.w && p.y < d.h));
  if (out) return `Out of the page: (${out.x}, ${out.y}); points are in its pixels, 0..${d.w - 1} x 0..${d.h - 1} (${size}).`;
  return undefined;
}

/** An answer with pictures for the server: the text and the image files (it returns them as images). */
export const duoWithImages = (text: string, images: string[]) => JSON.stringify({ text, images });
