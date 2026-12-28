// The surface under a layout: which corners are one place, where its edges are sharp, a calmer copy of it for cutting, and a piece laid flat with the least stretch.
import { cover, shape, stray } from "../uv/layout.js";

const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const unit = (v) => { const l = Math.hypot(...v) || 1; return v.map((x) => x / l); };
const next = (k) => (k % 3 === 2 ? k - 2 : k + 1);

/** Corners in one place get one number, whatever cuts their normals or an older layout have there. */
export function weld(pos) {
  let lo = Infinity, hi = -Infinity;
  for (const v of pos) { lo = Math.min(lo, v); hi = Math.max(hi, v); }
  const q = (hi - lo) * 1e-6 || 1e-9, seen = new Map(), id = new Uint32Array(pos.length / 3);
  for (let i = 0; i < id.length; i++) {
    const key = `${Math.round(pos[i * 3] / q)},${Math.round(pos[i * 3 + 1] / q)},${Math.round(pos[i * 3 + 2] / q)}`;
    let n = seen.get(key);
    if (n === undefined) seen.set(key, n = seen.size);
    id[i] = n;
  }
  return { id, n: seen.size };
}

/** What hangs together in a body { pos, index, normals? }: id, n: its places (weld); N: the normal of each triangle, as long as twice its area; edges: every edge with exactly two triangles that lie the same way round, as { k, q }: the
 *  corner it begins at in the one and the corner of the same place in the other, bend: the cosine between the two, long: its length, split: its normals part there. rim: the places of all other edges; area: of all of it. */
export function mesh(m) {
  if (m.mesh) return m.mesh;
  const { id, n } = weld(m.pos), F = m.index.length / 3, N = new Float64Array(F * 3), by = new Map(), edges = [], rim = new Set(), at = (k, c) => m.pos[m.index[k] * 3 + c];
  for (let f = 0; f < F; f++) {
    const k = f * 3, e = [0, 1, 2].map((c) => at(k + 1, c) - at(k, c)), g = [0, 1, 2].map((c) => at(k + 2, c) - at(k, c));
    N.set(cross(e, g), k);
    for (let i = k; i < k + 3; i++) {
      const a = id[m.index[i]], b = id[m.index[next(i)]], key = Math.min(a, b) * n + Math.max(a, b), l = by.get(key);
      if (a === b) continue;
      if (l) l.push(i); else by.set(key, [i]);
    }
  }
  const same = (i, j) => { const [a, b] = [m.index[i] * 3, m.index[j] * 3]; return a === b || Math.abs(m.normals[a] - m.normals[b]) + Math.abs(m.normals[a + 1] - m.normals[b + 1]) + Math.abs(m.normals[a + 2] - m.normals[b + 2]) < 0.02; };
  for (const l of by.values()) {
    const [k, o] = l, a = id[m.index[k]], b = id[m.index[next(k)]];
    if (l.length !== 2 || id[m.index[o]] === a) { rim.add(a).add(b); continue; }
    const [f, g] = [(k / 3) | 0, (o / 3) | 0], u = [0, 1, 2].map((c) => N[f * 3 + c]), v = [0, 1, 2].map((c) => N[g * 3 + c]), both = Math.hypot(...u) * Math.hypot(...v);
    edges.push({ k, q: next(o), bend: both > 0 ? dot(u, v) / both : 1, long: Math.hypot(...[0, 1, 2].map((c) => at(k, c) - at(next(k), c))), split: !m.normals || !same(k, next(o)) || !same(next(k), o) });
  }
  let area = 0;
  for (let f = 0; f < F; f++) area += Math.hypot(N[f * 3], N[f * 3 + 1], N[f * 3 + 2]) / 2;
  return m.mesh = { id, n, N, edges, rim, area };
}
/** The corner at the other end of an edge, on the side of its second triangle: that one runs the edge the other way. */
const before = (q) => (q % 3 === 0 ? q + 2 : q - 1);
/** A sharp edge: the surface turns there by more than the angle, and its normals part. */
const isSharp = (e, sharp) => e.split && e.bend < sharp;

/** A body for xatlas: its normals part at the sharp edges and nowhere else. { pos, normals, index }. */
export function creases(m, sharp) {
  const { N, edges } = mesh(m), up = Int32Array.from({ length: m.index.length }, (_v, i) => i), find = (a) => { while (up[a] !== a) a = up[a] = up[up[a]]; return a; };
  for (const e of edges) if (!isSharp(e, sharp)) { up[find(e.k)] = find(e.q); up[find(next(e.k))] = find(before(e.q)); }
  const own = new Map(), index = Uint32Array.from(m.index, (_v, k) => { const r = find(k); if (!own.has(r)) own.set(r, own.size); return own.get(r); }), pos = new Float64Array(own.size * 3), sum = new Float64Array(own.size * 3);
  index.forEach((v, k) => { for (let c = 0; c < 3; c++) { pos[v * 3 + c] = m.pos[m.index[k] * 3 + c]; sum[v * 3 + c] += N[((k / 3) | 0) * 3 + c]; } });
  const normals = new Float32Array(sum.length);
  for (let v = 0; v < own.size; v++) normals.set(unit([sum[v * 3], sum[v * 3 + 1], sum[v * 3 + 2]]), v * 3);
  return { pos, normals, index };
}

/** Edges bent more than that (35 degrees) are kept while the rest is calmed. */
const CALM = Math.cos((35 * Math.PI) / 180);
/** The same surface with its corners slid along it towards their neighbours: slivers, on which a layout breaks into scraps, become ordinary triangles. Bent edges and borders stay where they are. Only the cutting looks at
 *  it: a piece is laid flat by its real shape. */
export function calm(m, times = 2) {
  const { id, n, N, edges, rim } = mesh(m), P = new Float64Array(n * 3), near = Array.from({ length: n }, () => new Set()), fixed = new Uint8Array(n);
  m.index.forEach((v) => { for (let c = 0; c < 3; c++) P[id[v] * 3 + c] = m.pos[v * 3 + c]; });
  const place = (k) => id[m.index[k]], flat = (k) => { const f = (k / 3) | 0; return Math.hypot(N[f * 3], N[f * 3 + 1], N[f * 3 + 2]) < 1e-18; };
  for (const v of rim) fixed[v] = 1;
  for (const e of edges) {
    const a = place(e.k), b = place(next(e.k));
    near[a].add(b); near[b].add(a);
    if (e.bend < CALM && !flat(e.k) && !flat(e.q)) fixed[a] = fixed[b] = 1;
  }
  for (let t = 0; t < times; t++) {
    const up = new Float64Array(n * 3), Q = P.slice(), at = (v) => [P[v * 3], P[v * 3 + 1], P[v * 3 + 2]];
    for (let k = 0; k < m.index.length; k += 3) {
      const [a, b, c] = [k, k + 1, k + 2].map((i) => at(place(i))), v = cross(b.map((x, i) => x - a[i]), c.map((x, i) => x - a[i]));
      for (let i = k; i < k + 3; i++) for (let d = 0; d < 3; d++) up[place(i) * 3 + d] += v[d];
    }
    for (let v = 0; v < n; v++) {
      if (fixed[v] || !near[v].size) continue;
      const mid = [0, 0, 0], u = unit([up[v * 3], up[v * 3 + 1], up[v * 3 + 2]]);
      for (const j of near[v]) for (let c = 0; c < 3; c++) mid[c] += P[j * 3 + c] / near[v].size;
      const d = mid.map((x, c) => x - P[v * 3 + c]), h = dot(d, u);
      for (let c = 0; c < 3; c++) Q[v * 3 + c] += 0.7 * (d[c] - h * u[c]);
    }
    P.set(Q);
  }
  const pos = new Float64Array(m.pos.length);
  for (let v = 0; v < id.length; v++) for (let c = 0; c < 3; c++) pos[v * 3 + c] = P[id[v] * 3 + c];
  return pos;
}

/** The edges of a body as they lie in a layout L (charts.js): k, k2: the two corners on one side, q, q2: on the other, f, g: the triangles, long, sharp: it is to stay cut, whole: it is not cut. */
export function laid(m, L, sharp) {
  return mesh(m).edges.flatMap((e) => {
    const { k, q } = e, k2 = next(k), q2 = before(q), f = (k / 3) | 0, g = (q / 3) | 0;
    if (L.piece[f] < 0 || L.piece[g] < 0) return [];
    return [{ k, k2, q, q2, f, g, long: e.long, sharp: isSharp(e, sharp), whole: L.vert[k] === L.vert[q] && L.vert[k2] === L.vert[q2] }];
  });
}
/** Where the middle of an edge is, and which way the surface looks there: [at, up]. */
export function spot(m, { k, k2, f, g }) {
  const { N } = mesh(m), a = m.index[k] * 3, b = m.index[k2] * 3;
  return [[0, 1, 2].map((c) => (m.pos[a + c] + m.pos[b + c]) / 2), unit([0, 1, 2].map((c) => N[f * 3 + c] + N[g * 3 + c]))];
}

/** How well a piece { P, tris, uv } keeps its shape and size: mean: how much the texture is drawn out or in on the average over it (1 is not at all), worst: the share of it where that is more than half. */
export function strain({ P, tris, uv }) {
  let all = 0, sum = 0, bad = 0;
  for (let k = 0; k < tris.length; k += 3) {
    const [i, j, l] = [tris[k], tris[k + 1], tris[k + 2]], at = (a) => [P[a * 3], P[a * 3 + 1], P[a * 3 + 2]], o = at(i), e = at(j).map((v, c) => v - o[c]), g = at(l).map((v, c) => v - o[c]), long = Math.hypot(...e), high = Math.hypot(...cross(e, g)) / (long || 1), area = (long * high) / 2;
    if (!(area > 0)) continue;
    const x = dot(e, g) / long, d1 = [(uv[j * 2] - uv[i * 2]) / long, (uv[j * 2 + 1] - uv[i * 2 + 1]) / long], d2 = [0, 1].map((c) => (uv[l * 2 + c] - uv[i * 2 + c] - x * d1[c]) / high);
    const p = Math.hypot((d1[0] + d2[1]) / 2, (d2[0] - d1[1]) / 2), q = Math.hypot((d1[0] - d2[1]) / 2, (d2[0] + d1[1]) / 2), s = Math.max(p + q, 1 / Math.max(1e-6, p - q));
    all += area; sum += area * Math.min(s, 10);
    if (s > 1.5) bad += area;
  }
  return { mean: all ? sum / all : 1, worst: all ? bad / all : 0 };
}

/** Does a piece cover itself? fine: the size of a point of the texture on the surface; most: so many of them along a side are looked at. */
export function folds({ P, tris, uv }, fine, most = 2048) {
  const lo = [Infinity, Infinity], hi = [-Infinity, -Infinity], n = tris.length / 3;
  for (let k = 0; k < uv.length; k++) { lo[k % 2] = Math.min(lo[k % 2], uv[k]); hi[k % 2] = Math.max(hi[k % 2], uv[k]); }
  const wide = [0, 1].map((d) => hi[d] - lo[d] || 1), cell = Math.max(fine, ...wide.map((w) => w / most)), [w, h] = wide.map((v) => Math.max(1, Math.ceil(v / cell)));
  const S = { n, P: Float64Array.from({ length: n * 9 }, (_v, k) => P[tris[(k / 3) | 0] * 3 + (k % 3)]), U: Float64Array.from({ length: n * 6 }, (_v, k) => (uv[tris[k >> 1] * 2 + (k % 2)] - lo[k % 2]) / wide[k % 2]) };
  let cells = 0;
  for (const v of stray(cover(S, new Int32Array(n), shape(S, w, h).side, new Set(), w, h), 100)) cells += v;
  return cells >= 4;
}

/** Solves for one coordinate of a piece: each corner stands by its neighbours as the triangles want it (conjugate gradients; the piece as a whole may drift, that is no matter). Between corners A[i] and B[i] there is a spring of the
 *  strength W[i], sum: of all of them at a corner. */
function settle({ A, B, W, sum }, want, x, rounds) {
  const n = x.length, r = new Float64Array(n), p = new Float64Array(n), q = new Float64Array(n);
  const pull = (v) => { for (let i = 0; i < n; i++) q[i] = sum[i] * v[i]; for (let i = 0; i < W.length; i++) { const a = A[i], b = B[i], w = W[i]; q[a] -= w * v[b]; q[b] -= w * v[a]; } };
  let left = 0, whole = 0;
  pull(x);
  for (let i = 0; i < n; i++) { r[i] = want[i] - q[i]; p[i] = r[i] / sum[i]; left += r[i] * p[i]; whole += (want[i] * want[i]) / sum[i]; }
  for (let k = 0; k < rounds && left > whole * 1e-9; k++) {
    pull(p);
    let along = 0, was = left;
    for (let i = 0; i < n; i++) along += p[i] * q[i];
    if (!(along > 0)) return; // (it stands where it should)
    const step = left / along;
    left = 0;
    for (let i = 0; i < n; i++) { x[i] += step * p[i]; r[i] -= step * q[i]; left += (r[i] * r[i]) / sum[i]; }
    for (let i = 0; i < n; i++) p[i] = r[i] / sum[i] + (left / was) * p[i];
  }
}

/** What flatten() needs of a piece { P, tris, uv }: side: each edge of each triangle as it lies when that is flat by itself, hold: how strongly it is held, springs: the same put together. uv comes to the size of P, its right side up. */
function made({ P, tris, uv }) {
  const n = uv.length / 2, F = tris.length / 3, side = new Float64Array(F * 6), hold = new Float64Array(F * 3), sum = new Float64Array(n), by = new Map(), up = [0, 0, 0];
  let area = 0, laid = 0, spread = 0;
  for (let f = 0; f < F; f++) {
    const at = [0, 1, 2].map((k) => tris[f * 3 + k]), o = at[0] * 3, e = [0, 1, 2].map((c) => P[at[1] * 3 + c] - P[o + c]), g = [0, 1, 2].map((c) => P[at[2] * 3 + c] - P[o + c]), z = cross(e, g), l = Math.hypot(...e) || 1e-12, x = dot(e, g) / l, y = Math.hypot(...z) / l, X = [0, l, x], Y = [0, 0, y];
    const own = ((uv[at[1] * 2] - uv[at[0] * 2]) * (uv[at[2] * 2 + 1] - uv[at[0] * 2 + 1]) - (uv[at[1] * 2 + 1] - uv[at[0] * 2 + 1]) * (uv[at[2] * 2] - uv[at[0] * 2])) / 2;
    area += (l * y) / 2; laid += own; spread += Math.abs(own);
    for (let c = 0; c < 3; c++) {
      const d = (c + 1) % 3, q = (c + 2) % 3, u = [X[c] - X[q], Y[c] - Y[q]], v = [X[d] - X[q], Y[d] - Y[q]], p = at[c], r = at[d], key = Math.min(p, r) * n + Math.max(p, r);
      // the weight of an edge: the cotangent of the angle over it, held within bounds so that slivers do not rule
      const w = Math.min(10, Math.max(0.05, (u[0] * v[0] + u[1] * v[1]) / (Math.abs(u[0] * v[1] - u[1] * v[0]) || 1e-12)));
      up[c] += z[c];
      hold[f * 3 + c] = w; side[f * 6 + c * 2] = X[c] - X[d]; side[f * 6 + c * 2 + 1] = Y[c] - Y[d];
      sum[p] += w; sum[r] += w;
      by.set(key, (by.get(key) ?? 0) + w);
    }
  }
  for (let i = 0; i < n; i++) sum[i] ||= 1;
  const keys = [...by.keys()], springs = { A: Uint32Array.from(keys, (k) => Math.floor(k / n)), B: Uint32Array.from(keys, (k) => k % n), W: Float64Array.from(by.values()), sum };
  if (Math.abs(laid) > spread / 2 && area / spread < 1e12) {
    const grow = Math.sqrt(area / spread), flip = Math.sign(laid);
    for (let i = 0; i < n; i++) { uv[i * 2] *= grow; uv[i * 2 + 1] *= grow * flip; }
  } else { // the first layout is no layout: the piece as it is seen from straight above
    const z = unit(up), x = unit(cross(Math.abs(z[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0], z)), y = cross(z, x);
    for (let i = 0; i < n; i++) { const at = [P[i * 3], P[i * 3 + 1], P[i * 3 + 2]]; uv[i * 2] = dot(at, x); uv[i * 2 + 1] = dot(at, y); }
  }
  return { side, hold, springs };
}

/** Lays a piece flat so that each triangle keeps its shape and size as well as it can (as rigid as possible: in turn each triangle picks how it lies, then the corners settle). Its uv is a first layout and comes back changed; a second
 *  call goes on from there. */
export function flatten(piece, rounds) {
  const { tris, uv } = piece, { side, hold, springs } = piece.made ??= made(piece), n = uv.length / 2, F = tris.length / 3, X = Float64Array.from({ length: n }, (_v, i) => uv[i * 2]), Y = Float64Array.from({ length: n }, (_v, i) => uv[i * 2 + 1]);
  for (let t = 0; t < rounds; t++) {
    const wantX = new Float64Array(n), wantY = new Float64Array(n);
    for (let f = 0; f < F; f++) {
      let a = 0, b = 0;
      for (let c = 0; c < 3; c++) {
        const i = f * 3 + c, p = tris[i], q = tris[c === 2 ? f * 3 : i + 1], x = side[i * 2], y = side[i * 2 + 1], u = X[p] - X[q], v = Y[p] - Y[q];
        a += hold[i] * (u * x + v * y); b += hold[i] * (v * x - u * y);
      }
      const l = Math.sqrt(a * a + b * b) || 1, cos = a / l, sin = b / l;
      for (let c = 0; c < 3; c++) {
        const i = f * 3 + c, p = tris[i], q = tris[c === 2 ? f * 3 : i + 1], x = side[i * 2], y = side[i * 2 + 1], u = hold[i] * (cos * x - sin * y), v = hold[i] * (sin * x + cos * y);
        wantX[p] += u; wantX[q] -= u; wantY[p] += v; wantY[q] -= v;
      }
    }
    settle(springs, wantX, X, 40);
    settle(springs, wantY, Y, 40);
  }
  for (let i = 0; i < n; i++) { uv[i * 2] = X[i]; uv[i * 2 + 1] = Y[i]; }
}
