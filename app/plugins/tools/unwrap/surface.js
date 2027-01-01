// The surface under a layout: which corners are one place, where its edges are sharp, how well a piece lies, and a piece laid flat with the least stretch.
import { raster } from "../uv/layout.js";

const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const unit = (v) => { const l = Math.hypot(...v) || 1; return v.map((x) => x / l); };
/** The corner after this one in its triangle, and the one before it. */
export const next = (k) => (k % 3 === 2 ? k - 2 : k + 1), before = (k) => (k % 3 === 0 ? k + 2 : k - 1);
/** Things that belong together, by number: one(a, b) puts two together, find(a): the number all of them go by. */
export function union(n) {
  const up = Int32Array.from({ length: n }, (_v, i) => i), find = (a) => { while (up[a] !== a) a = up[a] = up[up[a]]; return a; };
  return { find, one: (a, b) => { up[find(a)] = find(b); } };
}

/** Two directions square to this one and to each other: what lies along it is seen by them from straight above. */
export function plane(up) { const z = unit(up), x = unit(cross(Math.abs(z[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0], z)); return [x, cross(z, x)]; }

/** The box of a mesh: { mid, long: from corner to corner }. */
export function extent(pos) {
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (let k = 0; k < pos.length; k++) { const v = pos[k], c = k % 3; if (v < lo[c]) lo[c] = v; if (v > hi[c]) hi[c] = v; }
  return { mid: lo.map((v, c) => (v + hi[c]) / 2), long: Math.hypot(...lo.map((v, c) => Math.max(0, hi[c] - v))) };
}
/** Corners in one place get one number, whatever cuts their normals or an older layout have there: { id, n: so many places, first: a corner at each of them, long: the size of all }. */
export function weld(pos) {
  const { mid, long } = extent(pos), near = long * 1e-7 || 1e-9, cell = near * 4, id = new Uint32Array(pos.length / 3), first = [], more = [], rows = new Map(), key = (x, y, z) => (Math.imul(x, 73856093) ^ Math.imul(y, 19349663) ^ Math.imul(z, 83492791)) >>> 0;
  // the cells in which a corner may have its like: its own, and one beside it where it lies near a wall
  const sides = (t) => { const i = Math.floor(t), rest = t - i; return rest < 0.25 ? [i, i - 1] : rest > 0.75 ? [i, i + 1] : [i]; };
  for (let v = 0; v < id.length; v++) {
    const at = [0, 1, 2].map((c) => (pos[v * 3 + c] - mid[c]) / cell), [xs, ys, zs] = at.map(sides);
    let found = -1;
    for (const x of xs) for (const y of ys) for (const z of zs) for (let n = rows.get(key(x, y, z)) ?? -1; n >= 0 && found < 0; n = more[n]) { const o = first[n] * 3; if (Math.abs(pos[o] - pos[v * 3]) <= near && Math.abs(pos[o + 1] - pos[v * 3 + 1]) <= near && Math.abs(pos[o + 2] - pos[v * 3 + 2]) <= near) found = n; }
    if (found < 0) { const k = key(xs[0], ys[0], zs[0]); found = first.length; first.push(v); more.push(rows.get(k) ?? -1); rows.set(k, found); }
    id[v] = found;
  }
  return { id, n: first.length, first, long };
}

/** What hangs together in a body { pos, index, normals? }: id, n, first: its places (weld); N: the normal of each triangle, as long as twice its area; edges: every edge with exactly two triangles that lie the same way round, as { k, q }: the
 *  corner it begins at in the one and the corner of the same place in the other, which runs it the other way, bend: the cosine between the two, long: its length, split: its normals part there (a model without normals says nothing of it). mark: what somebody said of the edge (m.mark, by the corner it begins at): CUT, KEEP or 0. area: of all of it. */
export function mesh(m) {
  if (m.mesh) return m.mesh;
  const { id, n, first, long: size } = weld(m.pos), F = m.index.length / 3, N = facing(m.pos, m.index), by = new Map(), edges = [], at = (k, c) => m.pos[m.index[k] * 3 + c];
  for (let f = 0; f < F; f++) {
    const [p, q, r] = [id[m.index[f * 3]], id[m.index[f * 3 + 1]], id[m.index[f * 3 + 2]]];
    if (p === q || q === r || r === p || Math.hypot(N[f * 3], N[f * 3 + 1], N[f * 3 + 2]) < size * size * 1e-14) N.fill(0, f * 3, f * 3 + 3); // (a line or a point: its area is the rounding of its numbers)
    for (let i = f * 3; i < f * 3 + 3; i++) {
      const a = id[m.index[i]], b = id[m.index[next(i)]], key = Math.min(a, b) * n + Math.max(a, b), l = by.get(key);
      if (a === b) continue;
      if (l) l.push(i); else by.set(key, [i]);
    }
  }
  const same = (i, j) => { const [a, b] = [m.index[i] * 3, m.index[j] * 3]; return a === b || Math.abs(m.normals[a] - m.normals[b]) + Math.abs(m.normals[a + 1] - m.normals[b + 1]) + Math.abs(m.normals[a + 2] - m.normals[b + 2]) < 0.02; };
  for (const l of by.values()) {
    const [k, o] = l, a = id[m.index[k]];
    if (l.length !== 2 || id[m.index[o]] === a) continue;
    const [f, g] = [(k / 3) | 0, (o / 3) | 0], u = [0, 1, 2].map((c) => N[f * 3 + c]), v = [0, 1, 2].map((c) => N[g * 3 + c]), both = Math.hypot(...u) * Math.hypot(...v);
    edges.push({ k, q: next(o), bend: both > 0 ? dot(u, v) / both : 1, long: Math.hypot(...[0, 1, 2].map((c) => at(k, c) - at(next(k), c))), split: !!m.normals && !(same(k, next(o)) && same(next(k), o)), mark: m.mark ? m.mark[k] || m.mark[o] : 0 });
  }
  let area = 0;
  for (let f = 0; f < F; f++) area += Math.hypot(N[f * 3], N[f * 3 + 1], N[f * 3 + 2]) / 2;
  return m.mesh = { id, n, first, N, edges, area };
}
/** What can be said of an edge: it is to be cut, it is not to be. */
export const CUT = 1, KEEP = 2;
/** The normal of each triangle, as long as twice its area. */
function facing(pos, index) {
  const N = new Float64Array(index.length);
  for (let k = 0; k < index.length; k += 3) {
    const [a, b, c] = [index[k] * 3, index[k + 1] * 3, index[k + 2] * 3], ex = pos[b] - pos[a], ey = pos[b + 1] - pos[a + 1], ez = pos[b + 2] - pos[a + 2], gx = pos[c] - pos[a], gy = pos[c + 1] - pos[a + 1], gz = pos[c + 2] - pos[a + 2];
    N[k] = ey * gz - ez * gy; N[k + 1] = ez * gx - ex * gz; N[k + 2] = ex * gy - ey * gx;
  }
  return N;
}
/** The cosine two faces have to be under to be bent by more than so many degrees; a hair more, or a column of twelve sides is cut by how its numbers were rounded. */
export const angle = (degrees) => Math.cos((degrees * Math.PI) / 180) - 1e-4;
/** Is an edge always cut? { sharp, hard }: cosines: where the surface turns by more than sharp, and where it turns by more than hard and its normals part as well: baked detail needs a cut there. Where normals part at hundreds of
 *  small faces that then would all stand alone, that is a round thing shaded flat, and says nothing. What somebody said of an edge goes before all that. */
export function sharpness(m, { sharp, hard }) {
  const { edges } = mesh(m), said = (by) => (e) => (e.mark ? e.mark === CUT : by(e)), cuts = (e) => e.bend < sharp || (e.split && e.bend < hard), F = m.index.length / 3, { find, one } = union(F), size = new Uint32Array(F);
  for (const e of edges) if (!cuts(e)) one((e.k / 3) | 0, (e.q / 3) | 0);
  for (let f = 0; f < F; f++) size[find(f)]++;
  let alone = 0;
  for (let f = 0; f < F; f++) if (size[find(f)] <= 2) alone++;
  return said(alone > F / 2 && alone > FACETS ? (e) => e.bend < sharp : cuts);
}
/** (A few dozen such faces are a built thing with its bevels.) */
const FACETS = 128;

/** The edges of a body as they lie in a layout L (charts.js): k, k2: the two corners on one side, q, q2: on the other, f, g: the triangles, long, sharp: it is to stay cut, mark: as in mesh(), whole: it is not cut. */
export function laid(m, L, isSharp) {
  return mesh(m).edges.flatMap((e) => {
    const { k, q } = e, k2 = next(k), q2 = before(q), f = (k / 3) | 0, g = (q / 3) | 0;
    if (L.piece[f] < 0 || L.piece[g] < 0) return [];
    return [{ k, k2, q, q2, f, g, long: e.long, sharp: isSharp(e), mark: e.mark, whole: L.vert[k] === L.vert[q] && L.vert[k2] === L.vert[q2] }];
  });
}
/** Where the middle of an edge is, and which way the surface looks there: [at, up]. */
export function spot(m, { k, k2, f, g }) {
  const { N } = mesh(m), a = m.index[k] * 3, b = m.index[k2] * 3;
  return [[0, 1, 2].map((c) => (m.pos[a + c] + m.pos[b + c]) / 2), unit([0, 1, 2].map((c) => N[f * 3 + c] + N[g * 3 + c]))];
}

/** How well a piece { P, tris, uv } keeps its shape and size: mean: how much the texture is drawn out or in on the average over it (1 is not at all), bad: the share of it where that is more than half, worst: how much of its
 *  surface has the texture drawn out one way more than skew, each place as often as it is over that: a small one that is drawn out sixty times is no small thing. */
export function strain({ P, tris, uv }, skew = Infinity) {
  let all = 0, sum = 0, bad = 0, worst = 0;
  for (let k = 0; k < tris.length; k += 3) {
    const i = tris[k], j = tris[k + 1], l = tris[k + 2], ex = P[j * 3] - P[i * 3], ey = P[j * 3 + 1] - P[i * 3 + 1], ez = P[j * 3 + 2] - P[i * 3 + 2], gx = P[l * 3] - P[i * 3], gy = P[l * 3 + 1] - P[i * 3 + 1], gz = P[l * 3 + 2] - P[i * 3 + 2];
    const long = Math.sqrt(ex * ex + ey * ey + ez * ez), nx = ey * gz - ez * gy, ny = ez * gx - ex * gz, nz = ex * gy - ey * gx, twice = Math.sqrt(nx * nx + ny * ny + nz * nz);
    if (!(twice > 0)) continue;
    // the triangle lies with its first edge along x: how that is brought to its place in the layout
    const high = twice / long, x = (ex * gx + ey * gy + ez * gz) / long, a = (uv[j * 2] - uv[i * 2]) / long, b = (uv[j * 2 + 1] - uv[i * 2 + 1]) / long, c = (uv[l * 2] - uv[i * 2] - x * a) / high, d = (uv[l * 2 + 1] - uv[i * 2 + 1] - x * b) / high;
    const p = Math.sqrt((a + d) ** 2 + (c - b) ** 2) / 2, q = Math.sqrt((a - d) ** 2 + (c + b) ** 2) / 2, s = Math.max(p + q, 1 / Math.max(1e-6, p - q)), area = twice / 2;
    all += area; sum += area * Math.min(s, 10);
    if (s > 1.5) bad += area;
    if (!(p + q < skew * Math.abs(p - q))) worst += area * Math.min((p + q) / Math.abs(p - q) / skew || MANY, MANY);
  }
  return { mean: all ? sum / all : 1, bad: all ? bad / all : 0, worst };
}

/** No place counts more often than that. */
export const MANY = 1000;

/** Does a piece cover itself? fine: the size of a point of the texture on the surface; most: so many of them along a side are looked at. */
export function folds({ tris, uv }, fine, most = 2048) {
  const lo = [Infinity, Infinity], hi = [-Infinity, -Infinity];
  for (let k = 0; k < uv.length; k++) { const d = k % 2; if (uv[k] < lo[d]) lo[d] = uv[k]; if (uv[k] > hi[d]) hi[d] = uv[k]; }
  const cell = Math.max(fine, (hi[0] - lo[0]) / most, (hi[1] - lo[1]) / most), [w, h] = [0, 1].map((d) => Math.max(1, Math.ceil((hi[d] - lo[d]) / cell))), met = new Uint8Array(w * h), x = (v) => (uv[v * 2] - lo[0]) / cell, y = (v) => (uv[v * 2 + 1] - lo[1]) / cell;
  let twice = 0;
  const hit = (a, b) => { if (met[b * w + a]) twice++; else met[b * w + a] = 1; };
  for (let k = 0; k < tris.length; k += 3) { const a = tris[k], b = tris[k + 1], c = tris[k + 2]; raster(x(a), y(a), x(b), y(b), x(c), y(c), w, h, hit); }
  return twice >= 4;
}

/** Solves for both coordinates of a piece at once (x, y, x, y, …): each corner stands by its neighbours as the triangles want it (conjugate gradients; the piece as a whole may drift, that is no matter). Between corners A[i] and
 *  B[i] there is a spring of the strength W[i], sum: of all of them at a corner. */
export function settle({ A, B, W, sum }, want, uv, rounds) {
  const n = uv.length, r = new Float64Array(n), p = new Float64Array(n), q = new Float64Array(n);
  const pull = (v) => {
    for (let i = 0; i < n; i += 2) { const s = sum[i >> 1]; q[i] = s * v[i]; q[i + 1] = s * v[i + 1]; }
    for (let i = 0; i < W.length; i++) { const a = A[i], b = B[i], w = W[i]; q[a] -= w * v[b]; q[a + 1] -= w * v[b + 1]; q[b] -= w * v[a]; q[b + 1] -= w * v[a + 1]; }
  };
  let left = 0, whole = 0;
  pull(uv);
  for (let i = 0; i < n; i++) { const s = sum[i >> 1]; r[i] = want[i] - q[i]; p[i] = r[i] / s; left += r[i] * p[i]; whole += (want[i] * want[i]) / s; }
  for (let k = 0; k < rounds && left > whole * NEAR; k++) {
    pull(p);
    let along = 0;
    const was = left;
    for (let i = 0; i < n; i++) along += p[i] * q[i];
    if (!(along > 0)) return; // (it stands where it should)
    const step = left / along;
    left = 0;
    for (let i = 0; i < n; i++) { uv[i] += step * p[i]; r[i] -= step * q[i]; left += (r[i] * r[i]) / sum[i >> 1]; }
    for (let i = 0; i < n; i++) p[i] = r[i] / sum[i >> 1] + (left / was) * p[i];
  }
}
/** So near is near enough, squared. */
const NEAR = 1e-9;

/** What flatten() needs of a piece { P, tris, uv, way? }: side: each edge of each triangle as it lies when that is flat by itself, hold: how strongly it is held, springs: the same put together, turn: how the direction of the pattern lies to that (none: NaN), area: of each triangle. uv comes to the size of P, its right side up. */
function made({ P, tris, uv, way }) {
  const n = uv.length / 2, F = tris.length / 3, side = new Float64Array(F * 6), hold = new Float64Array(F * 3), sum = new Float64Array(n), up = [0, 0, 0], pairs = pairing(n, F * 3), A = new Uint32Array(F * 3), B = new Uint32Array(F * 3), W = new Float64Array(F * 3), turn = way && new Float64Array(F).fill(NaN), size = way && new Float64Array(F);
  let area = 0, laid = 0, spread = 0, springs = 0;
  for (let f = 0; f < F; f++) {
    const at = [tris[f * 3], tris[f * 3 + 1], tris[f * 3 + 2]], o = at[0] * 3, j = at[1] * 3, l = at[2] * 3, ex = P[j] - P[o], ey = P[j + 1] - P[o + 1], ez = P[j + 2] - P[o + 2], gx = P[l] - P[o], gy = P[l + 1] - P[o + 1], gz = P[l + 2] - P[o + 2];
    const nx = ey * gz - ez * gy, ny = ez * gx - ex * gz, nz = ex * gy - ey * gx, long = Math.sqrt(ex * ex + ey * ey + ez * ez) || 1e-12, x = (ex * gx + ey * gy + ez * gz) / long, y = Math.sqrt(nx * nx + ny * ny + nz * nz) / long, X = [0, long, x], Y = [0, 0, y];
    const own = ((uv[at[1] * 2] - uv[at[0] * 2]) * (uv[at[2] * 2 + 1] - uv[at[0] * 2 + 1]) - (uv[at[1] * 2 + 1] - uv[at[0] * 2 + 1]) * (uv[at[2] * 2] - uv[at[0] * 2])) / 2;
    if (way && (way[f * 3] || way[f * 3 + 1] || way[f * 3 + 2])) { // (the way along the first edge, and square to that)
      const n = long * y || 1e-12, x3 = [(ny * ez - nz * ey) / long / n, (nz * ex - nx * ez) / long / n, (nx * ey - ny * ex) / long / n];
      turn[f] = Math.atan2(way[f * 3] * x3[0] + way[f * 3 + 1] * x3[1] + way[f * 3 + 2] * x3[2], (way[f * 3] * ex + way[f * 3 + 1] * ey + way[f * 3 + 2] * ez) / long); size[f] = (long * y) / 2;
    }
    area += (long * y) / 2; laid += own; spread += Math.abs(own); up[0] += nx; up[1] += ny; up[2] += nz;
    for (let c = 0; c < 3; c++) {
      const d = c === 2 ? 0 : c + 1, q = c === 0 ? 2 : c - 1, ux = X[c] - X[q], uy = Y[c] - Y[q], vx = X[d] - X[q], vy = Y[d] - Y[q];
      // the weight of an edge: the cotangent of the angle over it, held within bounds so that slivers do not rule
      const w = Math.min(10, Math.max(0.05, (ux * vx + uy * vy) / (Math.abs(ux * vy - uy * vx) || 1e-12))), k = pairs(at[c], at[d]);
      hold[f * 3 + c] = w; side[f * 6 + c * 2] = X[c] - X[d]; side[f * 6 + c * 2 + 1] = Y[c] - Y[d];
      sum[at[c]] += w; sum[at[d]] += w;
      if (k === springs) { A[k] = at[c] * 2; B[k] = at[d] * 2; springs++; }
      W[k] += w;
    }
  }
  for (let i = 0; i < n; i++) sum[i] ||= 1;
  if (Math.abs(laid) > spread / 2 && area / spread < 1e12) {
    const grow = Math.sqrt(area / spread), flip = Math.sign(laid);
    for (let i = 0; i < n; i++) { uv[i * 2] *= grow; uv[i * 2 + 1] *= grow * flip; }
  } else { // the first layout is no layout: the piece as it is seen from straight above
    const [x, y] = plane(up);
    for (let i = 0; i < n; i++) { const at = [P[i * 3], P[i * 3 + 1], P[i * 3 + 2]]; uv[i * 2] = dot(at, x); uv[i * 2 + 1] = dot(at, y); }
  }
  return { side, hold, turn, size, springs: { A: A.subarray(0, springs), B: B.subarray(0, springs), W: W.subarray(0, springs), sum } };
}
/** Gives every pair of corners a number, the same pair the same one again, in the order they are first met. n: so many corners, most: so many pairs at most. */
function pairing(n, most) {
  let size = 8, met = 0;
  while (size < most * 2) size *= 2;
  const keys = new Float64Array(size).fill(-1), ids = new Uint32Array(size);
  return (a, b) => {
    const key = a < b ? a * n + b : b * n + a;
    let i = Math.imul(a < b ? a : b, 0x9e3779b1) + Math.imul(a < b ? b : a, 0x85ebca6b);
    i = (i ^ (i >>> 15)) & (size - 1);
    while (keys[i] !== key && keys[i] >= 0) i = (i + 1) & (size - 1);
    if (keys[i] < 0) { keys[i] = key; ids[i] = met++; }
    return ids[i];
  };
}

/** The pattern may lean so far (in radians: 6 degrees) from the way it is to run over a piece: at a cut between two that lean apart it turns by twice as much at most. */
const LEAN = (6 * Math.PI) / 180, DRAWN = 1.4, BACK = 0.1;
const wrap = (a) => a - 2 * Math.PI * Math.round(a / (2 * Math.PI));
/** Lays a piece flat so that each triangle keeps its shape and size as well as it can (as rigid as possible: in turn each triangle picks how it lies, then the corners settle). Its uv is a first layout and comes back changed; a second
 *  call goes on from there. With way (the direction of the pattern on each triangle) a triangle picks among those in which that runs one way over the whole piece: then a cone comes out as a straight band, a little drawn out. */
export function flatten(piece, rounds) {
  const { tris, uv } = piece, { side, hold, springs, turn, size } = piece.made ??= made(piece), F = tris.length / 3, how = new Float64Array(F);
  for (let t = 0; t < rounds; t++) {
    const want = new Float64Array(uv.length);
    let x0 = 0, y0 = 0;
    for (let f = 0; f < F; f++) {
      const k = f * 3;
      let a = 0, b = 0;
      for (let i = k; i < k + 3; i++) {
        const p = tris[i] * 2, q = tris[i === k + 2 ? k : i + 1] * 2, x = side[i * 2], y = side[i * 2 + 1], u = uv[p] - uv[q], v = uv[p + 1] - uv[q + 1];
        a += hold[i] * (u * x + v * y); b += hold[i] * (v * x - u * y);
      }
      how[f] = Math.atan2(b, a);
      if (turn && turn[f] === turn[f]) { x0 += size[f] * Math.cos(how[f] + turn[f]); y0 += size[f] * Math.sin(how[f] + turn[f]); }
    }
    const main = Math.atan2(y0, x0);
    for (let f = 0; f < F; f++) {
      const k = f * 3, off = turn && turn[f] === turn[f] ? wrap(how[f] + turn[f] - main) : 0, at = how[f] - off + Math.max(-LEAN, Math.min(LEAN, off)), cos = Math.cos(at), sin = Math.sin(at);
      // (square to its direction a pattern gives way: it is taken as it is by now, a little nearer to its own size each time)
      let grow = 1, gx = 0, gy = 0;
      if (off || (turn && turn[f] === turn[f])) {
        gx = Math.cos(at + turn[f]); gy = Math.sin(at + turn[f]);
        let is = 0, was = 0;
        for (let i = k; i < k + 3; i++) { const p = tris[i] * 2, q = tris[i === k + 2 ? k : i + 1] * 2, x = side[i * 2], y = side[i * 2 + 1], w = (sin * x + cos * y) * gx - (cos * x - sin * y) * gy; is += hold[i] * w * ((uv[p + 1] - uv[q + 1]) * gx - (uv[p] - uv[q]) * gy); was += hold[i] * w * w; }
        grow = was > 0 ? Math.min(DRAWN, Math.max(1 / DRAWN, is / was)) * (1 - BACK) + BACK : 1;
      }
      for (let i = k; i < k + 3; i++) {
        const p = tris[i] * 2, q = tris[i === k + 2 ? k : i + 1] * 2, x = side[i * 2], y = side[i * 2 + 1];
        let u = cos * x - sin * y, v = sin * x + cos * y;
        if (grow !== 1) { const w = (v * gx - u * gy) * (grow - 1); u -= w * gy; v += w * gx; }
        u *= hold[i]; v *= hold[i];
        want[p] += u; want[q] -= u; want[p + 1] += v; want[q + 1] -= v;
      }
    }
    settle(springs, want, uv, 40);
  }
}
/** Which way the pattern runs over a flat piece: { turn: its angle in the layout, off: the share of the surface on which it leans from that by more than twice what it may }; undefined: no direction was asked of any of its triangles. */
export function runs(piece) {
  if (!piece.way) return undefined;
  const { P, tris, uv, way } = piece, all = [];
  let x = 0, y = 0, sum = 0, off = 0;
  for (let k = 0; k < tris.length; k += 3) {
    const [i, j, l] = [tris[k], tris[k + 1], tris[k + 2]], e = [0, 1, 2].map((c) => P[j * 3 + c] - P[i * 3 + c]), g = [0, 1, 2].map((c) => P[l * 3 + c] - P[i * 3 + c]), w = [way[k], way[k + 1], way[k + 2]];
    if (!w.some(Boolean)) continue;
    // the direction as so much of the one edge and so much of the other
    const ee = dot(e, e), eg = dot(e, g), gg = dot(g, g), we = dot(w, e), wg = dot(w, g), det = ee * gg - eg * eg;
    if (!(det > 0)) continue;
    const s = (we * gg - wg * eg) / det, t = (wg * ee - we * eg) / det, u = s * (uv[j * 2] - uv[i * 2]) + t * (uv[l * 2] - uv[i * 2]), v = s * (uv[j * 2 + 1] - uv[i * 2 + 1]) + t * (uv[l * 2 + 1] - uv[i * 2 + 1]), long = Math.hypot(u, v), area = Math.sqrt(det) / 2;
    if (!(long > 0)) continue;
    x += (u / long) * area; y += (v / long) * area; sum += area; all.push([Math.atan2(v, u), area]);
  }
  const turn = Math.atan2(y, x);
  for (const [a, area] of all) if (Math.abs(wrap(a - turn)) > LEAN * 2) off += area;
  return sum ? { turn, off: off / sum } : undefined;
}
