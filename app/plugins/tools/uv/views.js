// The thing itself with its layout on it: squares, stripes, each piece in one colour at the real size of the texture. Drawn point by point without a graphics card or Blender, from the same places each time, so that two layouts can be
// held against each other.
import { raster } from "./layout.js";

/** The sides a thing is seen from, in the order in which they lie in a picture: two rows of four. */
export const SIDES = ["front", "quarter", "left", "top", "back", "quarter back", "right", "bottom"];
/** Which way to each of them, for a thing that looks there (+Z in a .glb, its left is +X then) and stands upright. */
export function frame(front) {
  const [x, , z] = front, left = [z, 0, -x], mix = (a, b, up) => { const v = front.map((f, c) => f * a + left[c] * b + (c === 1 ? up : 0)), l = Math.hypot(...v); return v.map((n) => n / l); };
  return { front, quarter: mix(1, 1, 0.55), left, top: [0, 1, 0], back: mix(-1, 0, 0), "quarter back": mix(-1, -1, 0.55), right: mix(0, -1, 0), bottom: [0, -1, 0] };
}

const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], unit = (v) => { const l = Math.hypot(...v) || 1; return v.map((x) => x / l); };
/** Each point of a picture is the mean of so many by so many. */
const FINE = 3;
const GROUND = [58, 63, 73], BARE = [128, 128, 128], DARK = [20, 22, 27], INK = [255, 226, 90], GAP = 6;

/** What pieces are coloured with: as many as there are beside each other differ. */
export const colour = (n) => (COLOURS[n] ??= colourOf(n));
const COLOURS = [];
function colourOf(n) {
  const h = ((n * 5) % 11) / 11 * 6, dark = [1, 0.62, 1.22][Math.floor(n / 11) % 3], c = (o) => Math.min(255, Math.round((70 + 130 * Math.max(0, Math.min(1, Math.abs(((h + o) % 6) - 3) - 1))) * dark));
  return [c(0), c(4), c(2)];
}

/** Which piece each point of the texture belongs to, as a program would read it that takes the nearest point: 0: none, else its number + 1. S: the triangles (layout.js, gather), island: the piece of each, number(piece), w, h: the texture. */
export function points(S, island, number, w, h) {
  const at = new Uint16Array(w * h);
  for (let t = 0; t < S.n; t++) {
    const u = S.U.subarray(t * 6, t * 6 + 6), x = Math.floor((u[0] + u[2] + u[4]) / 3), y = Math.floor((u[1] + u[3] + u[5]) / 3), own = number(island[t]) + 1;
    raster((u[0] - x) * w, (u[1] - y) * h, (u[2] - x) * w, (u[3] - y) * h, (u[4] - x) * w, (u[5] - y) * h, w, h, (i, j) => { at[j * w + i] ||= own; });
  }
  return at;
}

/** What is on a place of the texture. U, V: there, in points of it (V down); one: so many points a square is wide; map, w, h: what points() gave. */
const SKINS = {
  /** Squares, every other one with an arrow to the top of the texture. */
  checker: (U, V, { one }) => {
    const x = U / one, y = V / one, i = Math.floor(x), j = Math.floor(y), a = x - i, b = 1 - (y - j);
    if ((i + j) & 1) return [74, 86, 104];
    return b > 0.22 && b < 0.78 && Math.abs(a - 0.5) < (0.78 - b) * 0.6 ? [196, 52, 40] : [222, 226, 232];
  },
  /** Lines that run up the texture: white, blue, white, orange, so that a step to the side and a mirrored piece show. */
  stripes: (U, _V, { one }) => [[238, 240, 244], [26, 52, 150], [238, 240, 244], [232, 116, 22]][((Math.floor((U / one) * 2) % 4) + 4) % 4],
  /** The piece the nearest point belongs to; dark where the point lies in the gap: so a border that does not run along the points shows its steps. */
  pieces: (U, V, { map, w, h }) => { const n = map[((Math.floor(V) % h) + h) % h * w + ((Math.floor(U) % w) + w) % w]; return n ? colour(n - 1) : [14, 16, 20]; },
};
export const KINDS = Object.keys(SKINS);

/** parts: [{ pos, index, normals?, uv?, on: { w, h: the size of its texture, map } }]; front: the way the thing looks; dense: points of the texture a metre. sheet(kind): the thing from all SIDES, close(kind, places, wide): a picture for each
 *  { point, up }, wide: metres across. Both come back as [picture], each { side, data: rgb }, to be put together by board(). */
export function studio(parts, front, dense, side) {
  const sides = frame(front), lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (const p of parts) for (const v of p.index) for (let c = 0; c < 3; c++) { const x = p.pos[v * 3 + c]; lo[c] = Math.min(lo[c], x); hi[c] = Math.max(hi[c], x); }
  const mid = lo.map((v, c) => (v + hi[c]) / 2), size = Math.hypot(...hi.map((v, c) => v - lo[c])) || 1, seen = SIDES.map((name) => eye(sides[name], front, mid));
  // one measure for all sides: as wide as the widest of them needs
  let half = 0;
  for (const e of seen) for (const p of parts) for (const v of p.index) { const at = [0, 1, 2].map((c) => p.pos[v * 3 + c] - mid[c]); half = Math.max(half, Math.abs(dot(at, e.x)), Math.abs(dot(at, e.y))); }
  const wide = half * 2.08 || 1, kept = new Map(), view = (e, span, near) => { const key = [...e.z, ...e.at, span].join(); if (!kept.has(key)) { if (kept.size > SIDES.length) kept.clear(); kept.set(key, shot(parts, e, span, near, side * FINE)); } return kept.get(key); };
  return {
    size,
    sheet: (kind) => seen.map((e) => develop(view(e, wide, Infinity), parts, kind, Math.max(2, (size / 24) * dense), side)),
    close: (kind, places, span) => places.map((p) => { const w = span(p); return develop(view(eye(p.up, front, p.point), w, w * 0.6), parts, kind, Math.max(2, (w / 9) * dense), side); }),
  };
}
/** A camera that looks at a place from there: x: to the right, y: up, z: to the eye. */
function eye(to, front, at) {
  const z = unit(to), x = unit(Math.abs(z[1]) > 0.95 ? cross(front.map((v) => (z[1] > 0 ? -v : v)), z) : cross([0, 1, 0], z));
  return { x, y: cross(z, x), z, at };
}

/** What the camera meets in each point: the place in the texture, the light, which part. near: what stands nearer to the eye than so far before the place is left out. */
function shot(parts, { x, y, z, at }, span, near, n) {
  const deep = new Float32Array(n * n).fill(-Infinity), U = new Float32Array(n * n), V = new Float32Array(n * n), light = new Float32Array(n * n), of = new Int32Array(n * n).fill(-1), lamp = unit([-0.45, 0.55, 0.75]), k = n / span;
  parts.forEach((p, who) => {
    const many = p.pos.length / 3, X = new Float64Array(many), Y = new Float64Array(many), Z = new Float64Array(many), { w, h } = p.on ?? { w: 1, h: 1 };
    for (let v = 0; v < many; v++) { const d = [0, 1, 2].map((c) => p.pos[v * 3 + c] - at[c]); X[v] = n / 2 + dot(d, x) * k; Y[v] = n / 2 - dot(d, y) * k; Z[v] = dot(d, z); }
    for (let t = 0; t < p.index.length; t += 3) {
      const [a, b, c] = [p.index[t], p.index[t + 1], p.index[t + 2]], bx = X[b] - X[a], by = Y[b] - Y[a], cx = X[c] - X[a], cy = Y[c] - Y[a], area = bx * cy - by * cx;
      if (!area || Math.max(X[a], X[b], X[c]) < 0 || Math.min(X[a], X[b], X[c]) > n || Math.max(Y[a], Y[b], Y[c]) < 0 || Math.min(Y[a], Y[b], Y[c]) > n) continue;
      const flat = unit(cross([0, 1, 2].map((d) => p.pos[b * 3 + d] - p.pos[a * 3 + d]), [0, 1, 2].map((d) => p.pos[c * 3 + d] - p.pos[a * 3 + d]))), back = dot(flat, z) < 0 ? -1 : 1;
      const shine = (v) => { const N = p.normals ? [p.normals[v * 3], p.normals[v * 3 + 1], p.normals[v * 3 + 2]] : flat; return 0.42 + 0.62 * Math.max(0, back * (dot(N, x) * lamp[0] + dot(N, y) * lamp[1] + dot(N, z) * lamp[2])); };
      // each number is a plane over the picture
      const plane = (A, B, C) => { const r = ((B - A) * cy - (C - A) * by) / area, s = ((C - A) * bx - (B - A) * cx) / area; return (i, j) => A + r * (i + 0.5 - X[a]) + s * (j + 0.5 - Y[a]); };
      const far = plane(Z[a], Z[b], Z[c]), u = p.uv && plane(p.uv[a * 2] * w, p.uv[b * 2] * w, p.uv[c * 2] * w), v = p.uv && plane(p.uv[a * 2 + 1] * h, p.uv[b * 2 + 1] * h, p.uv[c * 2 + 1] * h), l = plane(shine(a), shine(b), shine(c));
      raster(X[a], Y[a], X[b], Y[b], X[c], Y[c], n, n, (i, j) => {
        const o = j * n + i, d = far(i, j);
        if (d <= deep[o] || d > near) return;
        deep[o] = d; of[o] = who; light[o] = l(i, j);
        if (u) { U[o] = u(i, j); V[o] = v(i, j); }
      });
    }
  });
  return { n, U, V, light, of };
}
/** The picture of what the camera met, in one of the SKINS. */
function develop({ n, U, V, light, of }, parts, kind, one, side) {
  const data = new Uint8ClampedArray(side * side * 3), on = parts.map((p) => ({ one, ...p.on })), skin = SKINS[kind], flat = kind === "pieces", all = FINE * FINE;
  for (let j = 0, at = 0; j < side; j++) for (let i = 0; i < side; i++, at += 3) {
    let r = 0, g = 0, b = 0;
    for (let s = 0; s < FINE; s++) for (let t = 0; t < FINE; t++) {
      const o = (j * FINE + s) * n + i * FINE + t, p = of[o], c = p < 0 ? GROUND : parts[p].uv ? skin(U[o], V[o], on[p]) : BARE, l = p < 0 ? 1 : flat ? 0.55 + light[o] * 0.5 : light[o];
      r += c[0] * l; g += c[1] * l; b += c[2] * l;
    }
    data[at] = r / all; data[at + 1] = g / all; data[at + 2] = b / all;
  }
  return { side, data };
}

/** Pictures in rows as one: { width, height, at(x, y): [r, g, b] }. named: each has its number in the corner, counted along the rows; else that of its column. */
export function board(rows, columns = false) {
  const { side } = rows[0][0], many = Math.max(...rows.map((r) => r.length)), step = side + GAP, k = Math.max(2, Math.round(side / 110));
  let n = 0;
  const all = rows.map((r) => r.map((p, i) => ({ ...p, number: columns ? i + 1 : ++n })));
  return { width: many * step - GAP, height: rows.length * step - GAP, at: (x, y) => {
    const p = all[Math.floor(y / step)][Math.floor(x / step)], [i, j] = [x % step, y % step];
    if (!p || i >= side || j >= side) return DARK;
    const ink = i < 14 * k && j < 8 * k ? digit(p.number, Math.floor(i / k) - 1, Math.floor(j / k) - 1) : undefined, o = (j * side + i) * 3;
    return ink === undefined ? [p.data[o], p.data[o + 1], p.data[o + 2]] : ink ? INK : DARK;
  } };
}
/** The figures, three points wide and five high, a line of points as a number. */
const FIGURES = [[7, 5, 5, 5, 7], [2, 6, 2, 2, 7], [7, 1, 7, 4, 7], [7, 1, 7, 1, 7], [5, 5, 7, 1, 1], [7, 4, 7, 1, 7], [7, 4, 7, 5, 7], [7, 1, 1, 1, 1], [7, 5, 7, 5, 7], [7, 5, 7, 1, 7]];
/** Is this point of a number ink? undefined: it lies beside its plate. */
function digit(n, x, y) {
  const text = String(n);
  if (x < -1 || y < -1 || x > text.length * 4 - 1 || y > 5) return undefined;
  const line = FIGURES[text[x >> 2]]?.[y];
  return x >= 0 && (x & 3) < 3 && line !== undefined && ((line >> (2 - (x & 3))) & 1) === 1;
}
