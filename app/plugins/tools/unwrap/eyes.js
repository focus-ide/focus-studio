// How well a place of the model can be seen from outside: a cut is best where nobody looks.
import { ray, tree } from "../_lib/bvh.js";

/** Rays over half a ball, evenly by what they count for: those along the normal more than those along the surface. */
const RAYS = Array.from({ length: 16 }, (_v, i) => { const r = Math.sqrt((i + 0.5) / 16), a = i * Math.PI * (3 - Math.sqrt(5)); return [r * Math.cos(a), r * Math.sin(a), Math.sqrt(1 - r * r)]; });

/** How much a place counts by the way it looks: the front of a model looks to +Z and its top to +Y (so glTF has it); a cut is better behind and below. */
const looked = (up) => (0.7 + 0.3 * up[2]) * (up[1] < -0.3 ? 0.6 : 1);

/** shapes: [{ pos, index }], all of the model. Comes back seen(at, up): the share of the rays from there that meet nothing, 0..1, by the way it looks. */
export function eyes(shapes) {
  const n = shapes.reduce((s, p) => s + p.pos.length / 3, 0), P = new Float64Array(n * 3), T = new Uint32Array(shapes.reduce((s, p) => s + p.index.length, 0));
  let at = 0, k = 0, lo = Infinity, hi = -Infinity;
  for (const p of shapes) { P.set(p.pos, at * 3); for (const v of p.index) T[k++] = v + at; at += p.pos.length / 3; }
  for (const v of P) { lo = Math.min(lo, v); hi = Math.max(hi, v); }
  const all = tree(P, T), off = (hi - lo) * 1e-4;
  return (o, up) => {
    const a = Math.abs(up[0]) < 0.9 ? [1, 0, 0] : [0, 1, 0], x = [up[1] * a[2] - up[2] * a[1], up[2] * a[0] - up[0] * a[2], up[0] * a[1] - up[1] * a[0]], l = Math.hypot(...x) || 1, u = x.map((v) => v / l), w = [up[1] * u[2] - up[2] * u[1], up[2] * u[0] - up[0] * u[2], up[0] * u[1] - up[1] * u[0]], from = o.map((v, c) => v + up[c] * off);
    return (RAYS.reduce((s, r) => s + (ray(all, from, [0, 1, 2].map((c) => u[c] * r[0] + w[c] * r[1] + up[c] * r[2])) ? 0 : 1), 0) / RAYS.length) * looked(up);
  };
}
