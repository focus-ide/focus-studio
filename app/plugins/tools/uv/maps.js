// Checks of one texture by itself: empty channels, the green of a normal map, its colour space, the colour under transparency,
// the seam where it repeats, detail it does not really have.
import { spread, lab, apart, luma, half } from "./pixels.js";

const NAMES = ["R", "G", "B", "A"];

/** Channels a slot uses and what each means; for a texture of no known slot, its colour and alpha. */
export const USES = {
  base: [[0, "color"], [1, "color"], [2, "color"], [3, "alpha"]],
  orm: [[1, "roughness"], [2, "metal"]],
  occlusion: [[0, "occlusion"]],
  normal: [[0, "normal"], [1, "normal"], [2, "normal"]],
  emissive: [[0, "glow"], [1, "glow"], [2, "glow"]],
  loose: [[0, "color"], [1, "color"], [2, "color"]],
};

/** Channels that are one flat level although the material reads them: { name, means, level }. */
export function flatChannels(img, slot, flat, alphaUsed) {
  const out = [], uses = USES[slot] ?? USES.loose;
  const rgb = uses.filter(([k]) => k < 3);
  const levels = rgb.map(([k]) => ({ k, s: spread(img, k) }));
  if (rgb.length === 3 && levels.every((x) => x.s.range <= flat)) out.push({ name: "RGB", means: rgb[0][1], level: levels.map((x) => x.s.lo).join(",") });
  else if (rgb.length < 3) for (const { k, s } of levels) if (s.range <= flat) out.push({ name: NAMES[k], means: uses.find(([c]) => c === k)[1], level: s.lo });
  if (alphaUsed && uses.some(([k]) => k === 3)) { const s = spread(img, 3); if (s.range <= flat) out.push({ name: "A", means: "alpha", level: s.lo }); }
  return out;
}

/** Does the picture look like a tangent-space normal map: red and green round the middle, blue high where it is flat,
 *  and its vectors one long point by point, read as they are or through sRGB either way (a blue sky is bluish too, but not that). */
export function looksNormal(img) {
  const n = img.width * img.height, d = img.data, step = Math.max(1, Math.floor(n / 20000)), blue = [];
  let r = 0, g = 0, k = 0, unit = [0, 0, 0];
  for (let i = 0; i < n; i += step) {
    const c = [d[i * 4] / 255, d[i * 4 + 1] / 255, d[i * 4 + 2] / 255];
    r += c[0]; g += c[1]; blue.push(c[2]); k++;
    READINGS.forEach((f, j) => { if (Math.abs(Math.hypot(...c.map((v) => f(v) * 2 - 1)) - 1) < 0.1) unit[j]++; });
  }
  blue.sort((a, b) => a - b);
  return blue[blue.length >> 1] > 0.86 && Math.abs(r / k - 0.5) < 0.12 && Math.abs(g / k - 0.5) < 0.12 && Math.max(...unit) > 0.8 * k;
}

const toLin = (c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4), toSrgb = (c) => (c <= 0.0031308 ? c * 12.92 : 1.055 * c ** (1 / 2.4) - 0.055);
const READINGS = [(c) => c, toLin, toSrgb];

/** How much the slopes read from a normal map fail to be the slopes of one surface, with green read up and read down.
 *  A real relief has none (its slopes curl nowhere); green read the wrong way makes them curl. */
export function curl(img) {
  const n = img.width * img.height, nx = new Float32Array(n), ny = new Float32Array(n), ok = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const x = img.data[i * 4] / 127.5 - 1, y = img.data[i * 4 + 1] / 127.5 - 1, z = img.data[i * 4 + 2] / 127.5 - 1;
    if (z > 0.3) { nx[i] = -x / z; ny[i] = y / z; ok[i] = 1; }
  }
  let P = { v: nx, w: img.width, h: img.height }, Q = { v: ny, w: img.width, h: img.height }, O = { v: ok, w: img.width, h: img.height };
  while (P.w * P.h > 1 << 20) { P = half(P.v, P.w, P.h); Q = half(Q.v, Q.w, Q.h); O = half(O.v, O.w, O.h); }  // the mask goes down with them
  const { w, h } = P, fine = (i) => O.v[i] > 0.999;
  let up = 0, down = 0, relief = 0;
  for (let y = 0; y + 1 < h; y++) for (let x = 0; x + 1 < w; x++) {
    const i = y * w + x;
    if (!(fine(i) && fine(i + 1) && fine(i + w) && fine(i + w + 1))) continue;  // outside the islands: no relief there
    const pr = (P.v[i + w] + P.v[i + w + 1] - P.v[i] - P.v[i + 1]) / 2, qx = (Q.v[i + 1] + Q.v[i + w + 1] - Q.v[i] - Q.v[i + w]) / 2;
    up += Math.abs(pr - qx); down += Math.abs(pr + qx); relief += Math.abs(pr) + Math.abs(qx);
  }
  return { up, down, relief, cells: (w - 1) * (h - 1) };
}

/** The middle length of the vectors of a normal map as stored, and as they would be if its levels went through sRGB either way.
 *  Only points that face out are counted: a grey or black fill outside the islands is no vector. */
export function lengths(img) {
  const n = img.width * img.height, d = img.data, step = Math.max(1, Math.floor(n / 50000)), got = [[], [], []];
  for (let i = 0; i < n; i += step) {
    if (d[i * 4 + 2] < 160) continue;
    const c = [d[i * 4] / 255, d[i * 4 + 1] / 255, d[i * 4 + 2] / 255];
    READINGS.forEach((f, j) => got[j].push(Math.hypot(...c.map((v) => f(v) * 2 - 1))));
  }
  const mid = (a) => (a.length ? a.sort((x, y) => x - y)[a.length >> 1] : 1);
  const [stored, decoded, encoded] = got.map(mid);
  return { stored, decoded, encoded };
}

/** Transparent points near visible ones whose hidden colour is far from the visible colour next to them:
 *  filtering and mip levels bring that colour out as a fringe. { rim, dirty, worst: [x, y] }. */
export function hiddenEdge(img, reach, far, cut) {
  const { width: w, height: h, data } = img, seen = new Int32Array(w * h).fill(-1);
  const queue = [];
  for (let i = 0; i < w * h; i++) if (data[i * 4 + 3] >= cut) { seen[i] = i; queue.push(i); }
  if (!queue.length || queue.length === w * h) return null;
  const dist = new Uint16Array(w * h);
  for (let q = 0; q < queue.length; q++) {
    const i = queue[q], x = i % w, y = (i / w) | 0;
    if (dist[i] >= reach) continue;
    for (const j of [x > 0 ? i - 1 : -1, x + 1 < w ? i + 1 : -1, y > 0 ? i - w : -1, y + 1 < h ? i + w : -1]) {
      if (j < 0 || seen[j] >= 0) continue;
      seen[j] = seen[i]; dist[j] = dist[i] + 1; queue.push(j);
    }
  }
  let rim = 0, dirty = 0, worst = null, most = 0;
  const cache = new Map(), labOf = (i) => { const key = (data[i * 4] << 16) | (data[i * 4 + 1] << 8) | data[i * 4 + 2]; let v = cache.get(key); if (!v) { v = lab(data[i * 4], data[i * 4 + 1], data[i * 4 + 2]); cache.set(key, v); } return v; };
  for (let i = 0; i < w * h; i++) {
    if (dist[i] === 0 || data[i * 4 + 3] > 8) continue;
    rim++;
    const gap = apart(labOf(i), labOf(seen[i]));
    if (gap > far) { dirty++; if (gap > most) { most = gap; worst = [i % w, (i / w) | 0]; } }
  }
  return { rim, dirty, worst };
}

/** The jump across the edge where the texture repeats, against the jumps between neighbouring columns (rows) inside it. */
export function wrapJump(img) {
  const { width: w, height: h, data } = img, L = new Float32Array(w * h * 3);
  for (let i = 0; i < w * h; i++) L.set(lab(data[i * 4], data[i * 4 + 1], data[i * 4 + 2]), i * 3);
  const between = (a, b) => Math.hypot(L[a * 3] - L[b * 3], L[a * 3 + 1] - L[b * 3 + 1], L[a * 3 + 2] - L[b * 3 + 2]);
  const columns = (x0, x1) => { let s = 0; for (let y = 0; y < h; y++) s += between(y * w + x0, y * w + x1); return s / h; };
  const rows = (y0, y1) => { let s = 0; for (let x = 0; x < w; x++) s += between(y0 * w + x, y1 * w + x); return s / w; };
  const side = (n, f) => {
    const inner = [];
    for (let k = 0; k + 1 < n; k += Math.max(1, Math.floor(n / 256))) inner.push(f(k, k + 1));
    inner.sort((a, b) => a - b);
    return { edge: f(n - 1, 0), usual: inner[Math.floor(inner.length / 2)], high: inner[Math.floor(inner.length * 0.95)] };
  };
  return { across: side(w, columns), down: side(h, rows) };
}

const K = [1, 4, 6, 4, 1];
/** A binomial blur, the filter of a Laplacian pyramid; gain 2 a side refills the points an upsampling left empty. */
function blur(v, w, h, gain = 1) {
  const t = new Float32Array(w * h), o = new Float32Array(w * h), cx = (x) => Math.max(0, Math.min(w - 1, x)), cy = (y) => Math.max(0, Math.min(h - 1, y));
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { let s = 0; for (let k = 0; k < 5; k++) s += K[k] * v[y * w + cx(x + k - 2)]; t[y * w + x] = (s / 16) * gain; }
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { let s = 0; for (let k = 0; k < 5; k++) s += K[k] * t[cy(y + k - 2) * w + x]; o[y * w + x] = (s / 16) * gain; }
  return o;
}

/** Energy of each octave of detail, the finest first: a Laplacian pyramid, its borders left out. */
function octaves(v, w, h) {
  const out = [];
  while (out.length < 5 && w >= 32 && h >= 32) {
    const b = blur(v, w, h), W = w >> 1, H = h >> 1, d = new Float32Array(W * H), up = new Float32Array(w * h);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { d[y * W + x] = b[2 * y * w + 2 * x]; up[2 * y * w + 2 * x] = d[y * W + x]; }
    const back = blur(up, w, h, 2);
    let e = 0, n = 0;
    for (let y = 4; y < h - 4; y++) for (let x = 4; x < w - 4; x++) { e += (v[y * w + x] - back[y * w + x]) ** 2; n++; }
    out.push(e / Math.max(1, n));
    v = d; w = W; h = H;
  }
  return out;
}

/** By how much the texture seems blown up from a smaller one: 1, 2, 4 or 8; and whether by repeating points (blocks).
 *  Blown up smoothly, its finest octaves hold next to nothing beside the first octave that has detail. */
export function blowup(img, drop) {
  const blocks = [8, 4, 2].find((k) => isBlocky(img, k));
  if (blocks) return { factor: blocks, blocks: true };
  let v = luma(img), w = img.width, h = img.height;
  while (w * h > 1 << 24) { const d = half(v, w, h); v = d.v; w = d.w; h = d.h; }
  const band = octaves(v, w, h), shrunk = img.width / w;
  for (const m of [3, 2, 1]) {
    if (band.length <= m || band[m] < 2e-5) continue;  // below the noise of 8-bit levels: no detail at that octave to compare with
    if (band.slice(0, m).every((b) => b < drop * band[m])) return { factor: 2 ** m * shrunk, blocks: false };
  }
  return { factor: 1, blocks: false };
}

function isBlocky(img, k) {
  const { width: w, height: h, data } = img;
  if (w % k || h % k || w < k * 4 || h < k * 4) return false;
  let same = 0, all = 0, flat = true;
  for (let y = 0; y < h; y += k) for (let x = 0; x < w; x += k) {
    const a = (y * w + x) * 4;
    let one = true;
    for (let dy = 0; dy < k && one; dy++) for (let dx = 0; dx < k; dx++) {
      const b = ((y + dy) * w + x + dx) * 4;
      if (data[a] !== data[b] || data[a + 1] !== data[b + 1] || data[a + 2] !== data[b + 2] || data[a + 3] !== data[b + 3]) { one = false; break; }
    }
    if (one) same++;
    if (flat && (data[a] !== data[0] || data[a + 1] !== data[1] || data[a + 2] !== data[2])) flat = false;
    all++;
  }
  return !flat && same >= all * 0.98;
}
