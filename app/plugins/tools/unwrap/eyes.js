// How well a place of the model can be seen from outside: a cut is best where nobody looks.
import { ray, tree } from "../_lib/bvh.js";

/** Rays over half a ball, evenly by what they count for: those along the normal more than those along the surface. */
const RAYS = Array.from({ length: 16 }, (_v, i) => { const r = Math.sqrt((i + 0.5) / 16), a = i * Math.PI * (3 - Math.sqrt(5)); return [r * Math.cos(a), r * Math.sin(a), Math.sqrt(1 - r * r)]; });

/** How much a place counts by the way it looks (ahead: 1 to the front, -1 to the back; the top is +Y, so glTF has it): a cut is better behind and below. calm: on a part that is to have none in sight in front it counts many times as much,
 *  and next to nothing behind: any way round there is better. */
const looked = (up, ahead, calm) => (calm ? CALM * (0.03 + Math.max(0, (ahead + 0.6) / 1.6)) : 0.7 + 0.3 * ahead) * (up[1] < -0.3 ? 0.6 : 1);
const CALM = 6;

/** shapes: [{ pos, index }], all of the model, front: the way it looks. Comes back seen(at, up, calm): the share of the rays from there that meet nothing, 0..1, by the way it looks. */
export function eyes(shapes, front = [0, 0, 1]) {
  const n = shapes.reduce((s, p) => s + p.pos.length / 3, 0), P = new Float64Array(n * 3), T = new Uint32Array(shapes.reduce((s, p) => s + p.index.length, 0));
  let at = 0, k = 0, lo = Infinity, hi = -Infinity;
  for (const p of shapes) { P.set(p.pos, at * 3); for (const v of p.index) T[k++] = v + at; at += p.pos.length / 3; }
  for (const v of P) { lo = Math.min(lo, v); hi = Math.max(hi, v); }
  const all = tree(P, T), off = (hi - lo) * 1e-4;
  return (o, up, calm) => {
    const a = Math.abs(up[0]) < 0.9 ? [1, 0, 0] : [0, 1, 0], x = [up[1] * a[2] - up[2] * a[1], up[2] * a[0] - up[0] * a[2], up[0] * a[1] - up[1] * a[0]], l = Math.hypot(...x) || 1, u = x.map((v) => v / l), w = [up[1] * u[2] - up[2] * u[1], up[2] * u[0] - up[0] * u[2], up[0] * u[1] - up[1] * u[0]], from = o.map((v, c) => v + up[c] * off);
    return (RAYS.reduce((s, r) => s + (ray(all, from, [0, 1, 2].map((c) => u[c] * r[0] + w[c] * r[1] + up[c] * r[2])) ? 0 : 1), 0) / RAYS.length) * looked(up, up[0] * front[0] + up[2] * front[2], calm);
  };
}
