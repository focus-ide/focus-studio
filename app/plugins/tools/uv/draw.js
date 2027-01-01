// Pictures of the answer: the layout with what was found on it, and a crop of a texture with a ring.
import { canvasOf } from "./pixels.js";

const COLORS = { stretch: "#ff9a1f", density: "#3fa9ff", overlap: "#ff3030", padding: "#ff40ff", edge: "#ffe14d", tiling: "#ffe14d" };
const SIDE = 1024, FOOT = 56;

const LETTERS = "600 20px sans-serif";

function ring(g, x, y, color, r = 22) {
  g.lineWidth = 4; g.strokeStyle = "#000000aa"; g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.stroke();
  g.lineWidth = 2.5; g.strokeStyle = color; g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.stroke();
}

/** The UV layout over its texture: islands pale, faces found coloured, overlap red, rings at each finding. marks: { tris: {check: Set}, mask, GW, GH, rings: [[check, u, v]] }; ratio: width to height of the texture.
 *  Under it, in words, what each colour on it means. */
export function layoutPicture(S, img, marks, ratio, W) {
  const w = Math.max(256, Math.round(SIDE * Math.min(1, ratio))), h = Math.max(256, Math.round(SIDE / Math.max(1, ratio)));
  const used = Object.keys(COLORS).filter((id) => marks.rings.some(([check]) => check === id));
  const words = new OffscreenCanvas(1, 1).getContext("2d");
  words.font = LETTERS;
  let x = 16, y = h + FOOT / 2;
  const legend = used.map((id) => {
    const wide = words.measureText(W[id]).width + 34;
    if (x + wide > w && x > 16) { x = 16; y += 36; }
    const at = { id, x, y };
    x += wide + 28;
    return at;
  });
  const c = new OffscreenCanvas(w, used.length ? y + FOOT / 2 : h), g = c.getContext("2d");
  g.fillStyle = "#1b1f27"; g.fillRect(0, 0, c.width, c.height);
  g.font = LETTERS; g.textBaseline = "middle";
  for (const l of legend) { g.fillStyle = COLORS[l.id]; g.fillRect(l.x, l.y - 11, 22, 22); g.fillStyle = "#e9eef6"; g.fillText(W[l.id], l.x + 32, l.y + 1); }
  g.save(); g.beginPath(); g.rect(0, 0, w, h); g.clip();
  if (img) { g.globalAlpha = 0.45; g.drawImage(canvasOf(img), 0, 0, w, h); g.globalAlpha = 1; }
  const tri = (t) => { const u = t * 6; g.beginPath(); g.moveTo(S.U[u] * w, S.U[u + 1] * h); g.lineTo(S.U[u + 2] * w, S.U[u + 3] * h); g.lineTo(S.U[u + 4] * w, S.U[u + 5] * h); g.closePath(); };
  g.fillStyle = "#ffffff22"; g.strokeStyle = "#ffffff55"; g.lineWidth = 0.5;
  for (let t = 0; t < S.n; t++) { tri(t); g.fill(); g.stroke(); }
  for (const [check, set] of Object.entries(marks.tris)) {
    g.fillStyle = COLORS[check] + "bb";
    for (const t of set) { tri(t); g.fill(); }
  }
  if (marks.mask) {
    const { mask, GW, GH } = marks, px = w / GW, py = h / GH;
    g.fillStyle = COLORS.overlap + "c8";
    for (let i = 0; i < mask.length; i++) if (mask[i]) g.fillRect((i % GW) * px, ((i / GW) | 0) * py, Math.max(1, px), Math.max(1, py));
  }
  g.strokeStyle = "#ffffff88"; g.lineWidth = 1; g.strokeRect(0.5, 0.5, w - 1, h - 1);
  for (const [check, u, v] of marks.rings) ring(g, u * w, v * h, check === "overlap" ? "#ffffff" : COLORS[check]);  // red on red would hide it
  g.restore();
  return c;
}

/** A part of a texture round a point, enlarged so that points are seen, with a ring: on the left its colour with transparency ignored
 *  (what filtering brings out), on the right as it shows; words: what stands over each. */
export function crop(img, x, y, words) {
  const half = Math.min(32, Math.floor(Math.min(img.width, img.height) / 2)), x0 = Math.max(0, Math.min(img.width - 2 * half, x - half)), y0 = Math.max(0, Math.min(img.height - 2 * half, y - half));
  const part = { width: 2 * half, height: 2 * half, data: new Uint8Array(4 * half * half * 4) };
  for (let r = 0; r < 2 * half; r++) {
    const s = ((y0 + r) * img.width + x0) * 4;
    part.data.set(img.data.subarray(s, s + 8 * half), r * 8 * half);
  }
  const bare = { ...part, data: Uint8Array.from(part.data, (v, i) => (i % 4 === 3 ? 255 : v)) };
  const scale = 512 / (2 * half), c = new OffscreenCanvas(1032, 556), g = c.getContext("2d");
  g.fillStyle = "#1b1f27"; g.fillRect(0, 0, 1032, 556);
  g.font = LETTERS; g.textBaseline = "middle"; g.fillStyle = "#e9eef6";
  words.forEach((t, k) => g.fillText(t, k * 520 + 10, 23, 496));
  g.drawImage(canvasOf(bare, scale), 0, 44);
  g.drawImage(canvasOf(part, scale), 520, 44);
  for (const at of [0, 520]) ring(g, at + (x - x0 + 0.5) * scale, 44 + (y - y0 + 0.5) * scale, COLORS.edge, 30);
  return c;
}

/** The texture four times, two by two, the edges where it repeats ringed. */
export function tiles(img, axis) {
  const n = 512 / Math.max(img.width, img.height), w = Math.round(img.width * n), h = Math.round(img.height * n), c = new OffscreenCanvas(w * 2, h * 2), g = c.getContext("2d"), src = canvasOf(img);
  for (const [x, y] of [[0, 0], [w, 0], [0, h], [w, h]]) g.drawImage(src, x, y, w, h);
  if (axis.includes("across")) ring(g, w, h / 2, COLORS.tiling, 40);
  if (axis.includes("down")) ring(g, w / 2, h, COLORS.tiling, 40);
  return c;
}
