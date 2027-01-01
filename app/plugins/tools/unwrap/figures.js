// What a layout came to, measured on the finished thing and not by how it was made: stretch, overlap and gaps by the same code as in the tool "uv", and what a layout made here must never have: a hard edge without a cut, a piece on its
// back or over the border, a face that got nothing.
import { blobs, cover, gaps, groups, join, shape, stray, touching, unpair, wrapped } from "../uv/layout.js";
import { bodies } from "./charts.js";
import { box } from "./plane.js";
import { before, CUT, MANY, mesh, next, sharpness, weld } from "./surface.js";

/** A triangle of less than this, in points of the texture by points, is nothing: its corners are written as one. */
const NOTHING = 1e-7;
/** Islands that cover each other to this share (percent) lie on one place. */
const SAME = 99;

/** The edges at which the layout is cut, in metres: two faces meet there on the surface and lie apart in the layout. Each mesh by itself: a small thing far away has steps of its own. */
function seams(S) {
  const uv = (k) => `${Math.round(S.U[k * 2] * 1e6)},${Math.round(S.U[k * 2 + 1] * 1e6)}`;
  let long = 0;
  S.starts.forEach((from, i) => {
    const P = S.P.subarray(from * 9, (S.starts[i + 1] ?? S.n) * 9), { id } = weld(P), met = new Map(), n = P.length / 3;
    for (let k = 0; k < n; k++) {
      let a = k, b = next(k);
      if (id[a] > id[b]) [a, b] = [b, a];
      const at = id[a] * n + id[b], lies = `${uv(from * 3 + a)};${uv(from * 3 + b)}`, was = met.get(at);
      if (was === undefined) met.set(at, lies);
      else if (was !== lies) long += Math.hypot(P[a * 3] - P[b * 3], P[a * 3 + 1] - P[b * 3 + 1], P[a * 3 + 2] - P[b * 3 + 2]);
    }
  });
  return long;
}

/** Each island by itself: { t: one of its triangles, short: how wide it is in points, square: the one it stands in, off: how far it reaches over the border of that, in points }. */
function islandsOf(S, island, size, real) {
  const by = new Map();
  for (let t = 0; t < S.n; t++) if (real(t)) { const l = by.get(island[t]) ?? by.set(island[t], []).get(island[t]); for (let k = t * 6; k < t * 6 + 6; k++) l.push(S.U[k]); }
  return new Map([...by].map(([t, uv]) => {
    const lo = [Infinity, Infinity], hi = [-Infinity, -Infinity];
    uv.forEach((v, k) => { const d = k % 2; if (v < lo[d]) lo[d] = v; if (v > hi[d]) hi[d] = v; });
    const square = [0, 1].map((d) => Math.floor((lo[d] + hi[d]) / 2));
    return [t, { t, short: box(uv).short * size, square, off: Math.max(...[0, 1].flatMap((d) => [square[d] - lo[d], hi[d] - square[d] - 1])) * size }];
  }));
}

/** S: the triangles of one layout (uv/layout.js, gather); size: the side of its texture in points; skew: from which ratio on the texture counts as stretched; aside: pieces in the squares beside the first one were laid over others
 *  there on purpose; together: islands that lie on the very same place may (they came so). */
export function figures(S, size, { skew = 2, px = 4, aside = false, together = false } = {}) {
  const F = shape(S, size, size), island = join(S, true), all = F.area.reduce((a, v) => a + v, 0) || 1, real = (t) => F.area[t] > all * 1e-10, list = islandsOf(S, island, size, real);
  // a texture repeats: what stands in another square lies under the first one all the same
  const skip = new Set([...list.values()].filter((o) => aside && (o.square[0] || o.square[1])).map((o) => o.t)), at = (t) => (skip.has(island[t]) ? [0, 0] : list.get(island[t])?.square ?? [0, 0]);
  const flat = { ...S, U: S.U.map((v, k) => v - at((k / 6) | 0)[k % 2]) }, scale = Math.min(1, 2048 / size), side = Math.round(size * scale), C = cover(flat, island, F.side, skip, side, side), least = 4 * scale * scale;
  let taken = 0, even = 0;
  for (const o of C.owner) if (o >= 0) taken++;
  for (let t = 0; t < S.n; t++) even += Math.min(F.skew[t] || 1, 100) * F.area[t];
  // a face with an area on the surface and none in the texture gets no paint, however small it is (one that is nothing but the rounding of its numbers aside)
  const gone = F.area.map((_a, t) => (real(t) && F.dens[t] ** 2 * F.area[t] < NOTHING ? 1 : 0)), marked = (when) => F.skew.map((k, t) => (F.area[t] > 0 && !gone[t] && when(t, k) ? 1 : 0)), sum = (g, f) => g.tris.reduce((s, t) => s + f(t), 0);
  return {
    F, C, side, scale, island, aside: skip.size,
    taken: (taken / side / side) * 100, islands: list.size, seams: seams(S), stretch: even / all, area: all,
    // weight: the share of the surface, each place as often as it is over the limit: a small place that is drawn out sixty times is no small thing
    stretched: groups(S, marked((_t, k) => k > skew), F.area).map((g) => ({ ...g, weight: (sum(g, (t) => F.area[t] * Math.min(F.skew[t] / skew, MANY)) / all) * 100 })),
    gone: groups(S, gone, F.area), back: groups(S, marked((t) => F.side[t] > 0 && !skip.has(island[t])), F.area).map((g) => ({ ...g, points: sum(g, (t) => F.dens[t] ** 2 * F.area[t]) })),
    narrow: [...list.values()].filter((o) => o.short < 1).sort((a, b) => a.short - b.short), beyond: [...list.values()].filter((o) => o.off > 0.5).sort((a, b) => b.off - a.off),
    over: blobs(stray(C, together ? SAME : 101), side, side).filter((b) => b.cells.length >= least), same: together ? [...C.pairs].filter(([key, n]) => { const [a, b] = unpair(key); return n >= (SAME / 100) * Math.max(C.area[a], C.area[b]); }).length : 0,
    close: gaps(C, px * scale, [true, true], touching(C), wrapped(flat, island)).map((g) => ({ ...g, gap: g.gap / scale })).sort((a, b) => a.gap - b.gap),
  };
}

/** What was said of edges (m.mark, surface.js) and did not come so: { cut, keep }: each { n, long, point, uv } or undefined. m as in uncut(). */
export function unheard(m) {
  const out = {};
  for (const b of bodies(m)) for (const e of mesh(b).edges) {
    const corner = (k) => m.index[b.faces[(k / 3) | 0] * 3 + (k % 3)], one = (k, q) => Math.abs(m.uv[corner(k) * 2] - m.uv[corner(q) * 2]) + Math.abs(m.uv[corner(k) * 2 + 1] - m.uv[corner(q) * 2 + 1]) < 1e-6, whole = one(e.k, e.q) && one(next(e.k), before(e.q));
    if (!e.mark || (e.mark === CUT) !== whole) continue;
    const l = out[e.mark === CUT ? "cut" : "keep"] ??= { n: 0, long: 0, point: [0, 1, 2].map((c) => m.pos[corner(e.k) * 3 + c]), uv: [m.uv[corner(e.k) * 2], m.uv[corner(e.k) * 2 + 1]] };
    l.n++; l.long += e.long * b.grow;
  }
  return out;
}

/** Edges of a mesh as it stands that have to be cut (surface.js, sharpness) and run through a piece: { n, long, point, uv }; undefined: there is none. m: { pos, index, normals?, uv }. A triangle less than a point wide aside: there is no
 *  room for a cut. */
export function uncut(m, how, size) {
  let n = 0, long = 0, at;
  for (const b of bodies(m)) {
    const isSharp = sharpness(b, how), corner = (k) => m.index[b.faces[(k / 3) | 0] * 3 + (k % 3)] * 2, one = (k, q) => Math.abs(m.uv[corner(k)] - m.uv[corner(q)]) + Math.abs(m.uv[corner(k) + 1] - m.uv[corner(q) + 1]) < 1e-6;
    const high = (k) => { const [p, q, r] = [k, next(k), before(k)].map((i) => [m.uv[corner(i)] * size, m.uv[corner(i) + 1] * size]); return Math.abs((q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0])) / (Math.hypot(q[0] - p[0], q[1] - p[1]) || 1); };
    for (const e of mesh(b).edges) {
      if (!isSharp(e) || !one(e.k, e.q) || !one(next(e.k), before(e.q)) || Math.min(high(e.k), high(before(e.q))) < 1) continue;
      n++; long += e.long * b.grow;
      at ??= { point: [0, 1, 2].map((c) => m.pos[(corner(e.k) / 2) * 3 + c]), uv: [m.uv[corner(e.k)], m.uv[corner(e.k) + 1]] };
    }
  }
  return n ? { n, long, ...at } : undefined;
}
