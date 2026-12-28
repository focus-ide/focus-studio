// What a layout came to: measured as the tool "uv" measures any layout, by the same code.
import { cover, gaps, groups, inside, join, shape, stray, blobs, touching, wrapped } from "../uv/layout.js";

/** The edges at which the layout is cut, in metres: two faces meet there on the surface and lie apart in the layout. */
function seams(S) {
  const met = new Map();
  let lo = Infinity, hi = -Infinity, long = 0;
  for (const v of S.P) { lo = Math.min(lo, v); hi = Math.max(hi, v); }
  const q = (hi - lo) * 1e-6 || 1e-9, name = (k) => [0, 1, 2].map((c) => Math.round(S.P[k * 3 + c] / q)).join(","), uv = (k) => `${Math.round(S.U[k * 2] * 1e6)},${Math.round(S.U[k * 2 + 1] * 1e6)}`;
  for (let t = 0; t < S.n; t++) for (let c = 0; c < 3; c++) {
    let a = t * 3 + c, b = t * 3 + ((c + 1) % 3);
    if (name(a) > name(b)) [a, b] = [b, a];
    const at = `${name(a)};${name(b)}`, lies = `${uv(a)};${uv(b)}`, was = met.get(at);
    if (was === undefined) met.set(at, lies);
    else if (was !== lies) long += Math.hypot(S.P[a * 3] - S.P[b * 3], S.P[a * 3 + 1] - S.P[b * 3 + 1], S.P[a * 3 + 2] - S.P[b * 3 + 2]);
  }
  return long;
}

/** S: the triangles of one layout (uv/layout.js, gather); size: the side of its texture in points; limit: from which ratio on the texture counts as stretched. */
export function figures(S, size, { skew = 2, same = 90, px = 4 } = {}) {
  const F = shape(S, size, size), island = join(S, true), axes = [true, true], skip = inside(S, island, axes), scale = Math.min(1, 2048 / size), side = Math.round(size * scale);
  const C = cover(S, island, F.side, skip, side, side), all = F.area.reduce((a, v) => a + v, 0) || 1;
  const bad = F.skew.map((k, t) => (F.area[t] > 0 && k > skew ? 1 : 0));
  let taken = 0, even = 0;
  for (const o of C.owner) if (o >= 0) taken++;
  for (let t = 0; t < S.n; t++) even += Math.min(F.skew[t] || 1, 100) * F.area[t];
  const least = 4 * scale * scale;
  return {
    F, C, side, scale,
    taken: (taken / side / side) * 100, islands: new Set(island).size, seams: seams(S), stretch: even / all, area: all,
    stretched: groups(S, bad, F.area), over: blobs(stray(C, same), side, side).filter((b) => b.cells.length >= least),
    close: gaps(C, px * scale, axes, touching(C), wrapped(S, island)).map((g) => ({ ...g, gap: g.gap / scale })).sort((a, b) => a.gap - b.gap),
  };
}
