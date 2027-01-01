// The layout of one atlas: islands, how the texture lies on the surface, where islands cover each other or come too close.

/** Triangles of the parts that use one atlas: P world positions (9 a triangle), U their UVs (6 a triangle), whose: the name of the part a triangle is of, starts: the first triangle of each part. */
export function gather(parts, uvsOf) {
  const P = [], U = [], from = [];
  for (const part of parts) {
    const uv = uvsOf(part);
    if (!uv) continue;
    from.push([P.length / 9, part.name]);
    for (let k = 0; k < part.index.length; k += 3) for (let c = 0; c < 3; c++) {
      const i = part.index[k + c];
      P.push(part.pos[i * 3], part.pos[i * 3 + 1], part.pos[i * 3 + 2]);
      U.push(uv[i * 2], uv[i * 2 + 1]);
    }
  }
  const whose = (t) => from.findLast(([first]) => first <= t)[1];
  return { P: Float64Array.from(P), U: Float64Array.from(U), n: P.length / 9, whose, starts: from.map(([first]) => first) };
}

function find(up, a) { while (up[a] !== a) { up[a] = up[up[a]]; a = up[a]; } return a; }

/** Triangles that touch get one number: through a corner in one place, or with the UV through a whole edge with one place and one UV. A corner alone does not make an
 *  island: each side of a crate that shows the whole picture meets the next one at a corner of it. */
export function join(S, withUv, only) {
  const up = Int32Array.from({ length: S.n }, (_v, i) => i), first = new Map();
  let lo = Infinity, hi = -Infinity;
  for (const v of S.P) { lo = Math.min(lo, v); hi = Math.max(hi, v); }
  const q = (hi - lo) * 1e-6 || 1e-9;
  for (let t = 0; t < S.n; t++) {
    if (only && !only[t]) continue;
    const corners = [0, 1, 2].map((c) => {
      const k = t * 3 + c, p = k * 3, u = k * 2;
      const at = `${Math.round(S.P[p] / q)},${Math.round(S.P[p + 1] / q)},${Math.round(S.P[p + 2] / q)}`;
      return withUv ? `${at}|${Math.round(S.U[u] * 1e6)},${Math.round(S.U[u + 1] * 1e6)}` : at;
    });
    for (let c = 0; c < 3; c++) {
      const a = corners[c], b = corners[(c + 1) % 3], key = !withUv ? a : a < b ? `${a};${b}` : `${b};${a}`, was = first.get(key);
      if (was === undefined) first.set(key, t); else up[find(up, t)] = find(up, was);
    }
  }
  return Int32Array.from({ length: S.n }, (_v, t) => find(up, t));
}

/** For each triangle: its area on the surface, how unevenly the texture is stretched on it (1 = evenly), texels a metre, which way it is laid. */
export function shape(S, tw, th) {
  const area = new Float64Array(S.n), skew = new Float64Array(S.n), dens = new Float64Array(S.n), side = new Int8Array(S.n);
  for (let t = 0; t < S.n; t++) {
    const p = t * 9, u = t * 6;
    const e1 = [S.P[p + 3] - S.P[p], S.P[p + 4] - S.P[p + 1], S.P[p + 5] - S.P[p + 2]], e2 = [S.P[p + 6] - S.P[p], S.P[p + 7] - S.P[p + 1], S.P[p + 8] - S.P[p + 2]];
    const L = Math.hypot(...e1);
    if (L === 0) continue;
    // the height through the cross product: a difference of squares turns a sliver's height into noise
    const bx = (e1[0] * e2[0] + e1[1] * e2[1] + e1[2] * e2[2]) / L, by = Math.hypot(e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]) / L;
    area[t] = (L * by) / 2;
    if (by <= L * 1e-9) continue;
    const d1 = [(S.U[u + 2] - S.U[u]) * tw, (S.U[u + 3] - S.U[u + 1]) * th], d2 = [(S.U[u + 4] - S.U[u]) * tw, (S.U[u + 5] - S.U[u + 1]) * th];
    const a = d1[0] / L, c = d1[1] / L, b = (L * d2[0] - bx * d1[0]) / (L * by), d = (L * d2[1] - bx * d1[1]) / (L * by);
    const Q = Math.hypot((a + d) / 2, (c - b) / 2), R = Math.hypot((a - d) / 2, (c + b) / 2), s1 = Q + R, s2 = Math.abs(Q - R), det = a * d - b * c;
    skew[t] = s2 > s1 * 1e-9 ? s1 / s2 : Infinity;
    dens[t] = Math.sqrt(Math.abs(det));
    side[t] = det > 0 ? 1 : det < 0 ? -1 : 0;
  }
  return { area, skew, dens, side };
}

/** The value half of the surface lies below. */
export function middle(dens, area) {
  const order = [...dens.keys()].filter((t) => dens[t] > 0).sort((x, y) => dens[x] - dens[y]);
  const all = order.reduce((s, t) => s + area[t], 0);
  let sum = 0;
  for (const t of order) { sum += area[t]; if (sum >= all / 2) return dens[t]; }
  return 0;
}

/** Marked triangles that touch, as groups: their triangles, share of the surface, centre on the surface and in UV. */
export function groups(S, marked, area) {
  const label = join(S, false, marked), by = new Map(), total = area.reduce((s, v) => s + v, 0) || 1;
  for (let t = 0; t < S.n; t++) if (marked[t]) { const g = by.get(label[t]) ?? []; g.push(t); by.set(label[t], g); }
  return [...by.values()].map((tris) => {
    let a = 0; const at = [0, 0, 0], uv = [0, 0];
    for (const t of tris) {
      const w = area[t] || 1e-12; a += w;
      for (let c = 0; c < 3; c++) { at[c] += ((S.P[t * 9 + c] + S.P[t * 9 + 3 + c] + S.P[t * 9 + 6 + c]) / 3) * w; }
      for (let c = 0; c < 2; c++) uv[c] += ((S.U[t * 6 + c] + S.U[t * 6 + 2 + c] + S.U[t * 6 + 4 + c]) / 3) * w;
    }
    return { tris, share: (a / total) * 100, at: at.map((v) => v / a), uv: uv.map((v) => v / a) };
  }).sort((x, y) => y.share - x.share);
}

/** Calls hit(x, y) for each cell of a grid whose centre lies in the triangle; an edge two triangles share goes to one of them. */
export function raster(ax, ay, bx, by, cx, cy, W, H, hit) {
  let area = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
  if (!(Math.abs(area) > 0)) return;
  if (area < 0) { [bx, cx] = [cx, bx]; [by, cy] = [cy, by]; }
  const abx = bx - ax, aby = by - ay, bcx = cx - bx, bcy = cy - by, cax = ax - cx, cay = ay - cy;
  const own = (dx, dy) => dy < 0 || (dy === 0 && dx > 0), ab = own(abx, aby), bc = own(bcx, bcy), ca = own(cax, cay);
  const x0 = Math.max(0, Math.floor(Math.min(ax, bx, cx))), x1 = Math.min(W - 1, Math.ceil(Math.max(ax, bx, cx)));
  const y0 = Math.max(0, Math.floor(Math.min(ay, by, cy))), y1 = Math.min(H - 1, Math.ceil(Math.max(ay, by, cy)));
  for (let y = y0; y <= y1; y++) {
    const py = y + 0.5, a = abx * (py - ay), b = bcx * (py - by), c = cax * (py - cy);
    // where on this line the triangle can be at all, a point wider on both sides: a long thin one is not looked for in all of its box
    let from = x0, to = x1;
    for (const [at, down, x] of [[a, aby, ax], [b, bcy, bx], [c, cay, cx]]) if (down < 0) from = Math.max(from, Math.floor(x + at / down - 1.5)); else if (down > 0) to = Math.min(to, Math.ceil(x + at / down + 0.5));
    for (let x = from; x <= to; x++) {
      const px = x + 0.5, e = a - aby * (px - ax);
      if (e < 0 || (e === 0 && !ab)) continue;
      const f = b - bcy * (px - bx);
      if (f < 0 || (f === 0 && !bc)) continue;
      const g = c - cay * (px - cx);
      if (g > 0 || (g === 0 && ca)) hit(x, y);
    }
  }
}

/** Islands that go outside 0..1 along an axis the texture repeats on: they repeat it, and the overlap and the padding leave them out.
 *  axes: [u repeats, v repeats]; outside a clamped axis an island only smears the edge points. */
export function inside(S, island, axes = [true, true]) {
  const out = new Set(), eps = 1e-4;
  for (let t = 0; t < S.n; t++) for (let c = 0; c < 6; c++) { const v = S.U[t * 6 + c]; if (axes[c % 2] && (v < -eps || v > 1 + eps)) out.add(island[t]); }
  return out;
}

/** Edges of the texture an island may touch without a fault, for each island: [left, right, top, bottom].
 *  An edge is safe when the island's corners on it share places with its corners on the opposite edge (laid across the repeat
 *  on purpose, as a sphere's seam), or when they all fold into one place on the surface (a pole). */
export function wrapped(S, island) {
  let lo = Infinity, hi = -Infinity;
  for (const v of S.P) { lo = Math.min(lo, v); hi = Math.max(hi, v); }
  const q = (hi - lo) * 1e-6 || 1e-9, eps = 1e-4, sides = new Map();
  for (let t = 0; t < S.n; t++) for (let c = 0; c < 3; c++) {
    const k = t * 3 + c, u = S.U[k * 2], v = S.U[k * 2 + 1];
    const at = [u < eps, u > 1 - eps, v < eps, v > 1 - eps];
    if (!at.some(Boolean)) continue;
    const key = `${Math.round(S.P[k * 3] / q)},${Math.round(S.P[k * 3 + 1] / q)},${Math.round(S.P[k * 3 + 2] / q)}`;
    if (!sides.has(island[t])) sides.set(island[t], [new Set(), new Set(), new Set(), new Set()]);
    at.forEach((on, e) => on && sides.get(island[t])[e].add(key));
  }
  const out = new Map();
  for (const [isl, s] of sides) {
    const across = (a, b) => [...s[a]].filter((k) => s[b].has(k)).length >= 2;
    out.set(isl, s.map((keys, e) => keys.size === 1 || across(e, e ^ 1)));
  }
  return out;
}

/** Each sheet's triangles on the grid GW×GH: calls hit(cell, sheet, triangle). A sheet is an island and the side its faces lie. */
function sheets(S, island, side, skip, GW, GH, hit) {
  for (let t = 0; t < S.n; t++) {
    if (!side[t] || skip.has(island[t])) continue;
    const sheet = island[t] * 2 + (side[t] > 0 ? 1 : 0), u = t * 6;
    raster(S.U[u] * GW, S.U[u + 1] * GH, S.U[u + 2] * GW, S.U[u + 3] * GH, S.U[u + 4] * GW, S.U[u + 5] * GH, GW, GH, (x, y) => hit(y * GW + x, sheet, t));
  }
}

const FAR = 2 ** 26;  // more than there are sheets: two of them in one number, the smaller first
export const pair = (a, b) => (a < b ? a * FAR + b : b * FAR + a);
export const unpair = (key) => [Math.floor(key / FAR), key % FAR];

/** Islands laid on a grid GW×GH, one cell a point of the texture or a few: who covers each cell first, and where a second one covers it too. */
export function cover(S, island, side, skip, GW, GH) {
  const owner = new Int32Array(GW * GH).fill(-1), tri = new Int32Array(GW * GH).fill(-1), other = new Int32Array(GW * GH).fill(-1);
  const area = new Float64Array(S.n * 2 + 2), pairs = new Map();
  let was = -1, run = 0;  // neighbouring cells are mostly of one pair: counted together
  const count = () => { if (run) pairs.set(was, (pairs.get(was) ?? 0) + run); };
  sheets(S, island, side, skip, GW, GH, (i, sheet, t) => {
      area[sheet]++;
      if (owner[i] < 0) { owner[i] = sheet; tri[i] = t; return; }
      if (owner[i] === sheet) { other[i] = sheet; return; }
      const key = pair(owner[i], sheet);
      if (key === was) run++; else { count(); was = key; run = 1; }
      if (other[i] < 0) other[i] = sheet;
  });
  count();
  return { GW, GH, owner, tri, other, area, pairs, again: (hit) => sheets(S, island, side, skip, GW, GH, hit) };
}

/** Covering that is not meant: two sheets that do not lie exactly over each other (a mirrored half or a stacked copy does). */
export function stray(C, same) {
  const bad = new Set();
  for (const [key, n] of C.pairs) {
    const [a, b] = unpair(key);
    if (n < (same / 100) * Math.max(C.area[a], C.area[b])) bad.add(key);
  }
  const mask = new Uint8Array(C.GW * C.GH);
  for (let i = 0; i < mask.length; i++) if (C.other[i] >= 0 && C.other[i] === C.owner[i]) mask[i] = 1;  // an island folded over itself
  // a second pass, against the first sheet of each cell: a chance island over a mirrored pair is not hidden by the pair
  if (bad.size) C.again((i, sheet) => { const a = C.owner[i]; if (a >= 0 && a !== sheet && bad.has(pair(a, sheet))) { mask[i] = 1; C.other[i] = sheet; } });
  return mask;
}

/** Connected marked cells, the bigger first: { cells, at: [x, y] }. */
export function blobs(mask, GW, GH) {
  const seen = new Uint8Array(mask.length), out = [];
  for (let s = 0; s < mask.length; s++) {
    if (!mask[s] || seen[s]) continue;
    const stack = [s], cells = []; seen[s] = 1;
    while (stack.length) {
      const i = stack.pop(); cells.push(i);
      const x = i % GW, y = (i / GW) | 0;
      for (const [nx, ny] of [[x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]]) {
        const j = ny * GW + nx;
        if (nx >= 0 && ny >= 0 && nx < GW && ny < GH && mask[j] && !seen[j]) { seen[j] = 1; stack.push(j); }
      }
    }
    const at = cells.reduce((a, i) => [a[0] + (i % GW), a[1] + ((i / GW) | 0)], [0, 0]).map((v) => v / cells.length);
    out.push({ cells, at });
  }
  return out.sort((a, b) => b.cells.length - a.cells.length);
}

/** For each cell the nearest covered cell (two passes over the grid): its index, and the distance. */
function nearest(owner, GW, GH) {
  const seed = new Int32Array(GW * GH).fill(-1), dist = new Float64Array(GW * GH).fill(Infinity);
  for (let i = 0; i < owner.length; i++) if (owner[i] >= 0) { seed[i] = i; dist[i] = 0; }
  const pass = (ys, xs, near) => {
    for (const y of ys) for (const x of xs) {
      const i = y * GW + x;
      for (const [dx, dy] of near) {
        const nx = x + dx, ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= GW || ny >= GH) continue;
        const s = seed[ny * GW + nx];
        if (s < 0) continue;
        const d = Math.hypot((s % GW) - x, ((s / GW) | 0) - y);
        if (d < dist[i]) { dist[i] = d; seed[i] = s; }
      }
    }
  };
  const xs = [...Array(GW).keys()], ys = [...Array(GH).keys()];
  pass(ys, xs, [[-1, 0], [-1, -1], [0, -1], [1, -1]]);
  pass([...ys].reverse(), [...xs].reverse(), [[1, 0], [1, 1], [0, 1], [-1, 1]]);
  return { seed, dist };
}

/** Islands closer to each other than px cells (and to an edge the texture repeats across closer than half of it): { a, b, gap, at }, b = -1 is the edge.
 *  border: [repeats across u, repeats across v]. */
export function gaps(C, px, border, together, safe = new Map()) {
  const { GW, GH, owner } = C, isl = (i) => (owner[i] >= 0 ? owner[i] >> 1 : -1), { seed, dist } = nearest(owner, GW, GH), close = new Map();
  const note = (key, gap, i) => { const was = close.get(key); if (!was || gap < was.gap) close.set(key, { gap, at: [i % GW, (i / GW) | 0] }); };
  const far = GW + GH;
  for (let i = 0; i < owner.length; i++) {
    if (seed[i] < 0) continue;
    const x = i % GW, y = (i / GW) | 0, a = isl(seed[i]);
    for (const j of [x + 1 < GW ? i + 1 : -1, y + 1 < GH ? i + GW : -1]) {
      if (j < 0 || seed[j] < 0) continue;
      const b = isl(seed[j]);
      if (a === b) continue;
      const key = pair(a, b), gap = dist[i] + dist[j];
      if (gap < px && !together.has(key)) note(key, gap, i);
    }
    if ((border[0] || border[1]) && owner[i] >= 0) {
      const ok = safe.get(a) ?? [], [u, v] = border;
      const edge = Math.min(ok[0] || !u ? far : x, ok[1] || !u ? far : GW - 1 - x, ok[2] || !v ? far : y, ok[3] || !v ? far : GH - 1 - y);
      if (edge < px / 2) note(-1 - a, edge, i);
    }
  }
  return [...close].map(([key, v]) => { const [a, b] = key < 0 ? [-1 - key, -1] : unpair(key); return { a, b, ...v }; });
}

/** Island pairs that cover each other at all: they are the overlap's, not the padding's. */
export function touching(C) {
  const out = new Set();
  for (const key of C.pairs.keys()) { const [a, b] = unpair(key).map((v) => v >> 1); if (a !== b) out.add(pair(a, b)); }
  return out;
}
