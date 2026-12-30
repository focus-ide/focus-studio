// What a cut of the layout does to the look of the thing: is it in sight from the front, and does the pattern of the texture turn there. A number for the eye, no judgement: on plain paint neither matters.
import { ray, tree } from "../_lib/bvh.js";
import { bodies } from "../unwrap/charts.js";
import { before, CUT, mesh, next, sharpness } from "../unwrap/surface.js";
import { frame, SIDES } from "./views.js";

/** A cut is in sight from there when one of its two sides looks that way at least so much (a cosine: 78 degrees at most), and nothing stands before it. */
const FACING = 0.2;
/** A long edge is looked at in so many places at most, one for each fiftieth of the thing. */
const STEPS = 16;
/** From so many degrees on a piece lies on its side beside the other one. */
export const ACROSS = 75;

const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], unit = (v) => { const l = Math.hypot(...v) || 1; return v.map((x) => x / l); };
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

/** All of the model as one tree for rays: { all, size: from corner to corner }. shapes: [{ pos, index }]. */
export function solid(shapes) {
  const n = shapes.reduce((s, p) => s + p.pos.length, 0), P = new Float64Array(n), T = new Uint32Array(shapes.reduce((s, p) => s + p.index.length, 0)), lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  let at = 0, k = 0;
  for (const p of shapes) { P.set(p.pos, at); for (const v of p.index) T[k++] = v + at / 3; at += p.pos.length; }
  P.forEach((v, i) => { lo[i % 3] = Math.min(lo[i % 3], v); hi[i % 3] = Math.max(hi[i % 3], v); });
  return { all: tree(P, T), size: Math.hypot(...hi.map((v, c) => v - lo[c])) || 1 };
}

/** parts: [{ pos, index, uv, normals?, mark?: what was said of its edges (../unwrap/marks.js), plain?: its material has no direction }], world: what solid() gives of the whole model, o: { front, eye?: the way to the one who looks, if they do not look level from the front; sharp, hard: cosines: an edge that is bent so much, or
 *  is bent and has its normals parted, is a real edge of the thing where the eye expects a break: such cuts are left out, and so are those somebody asked for; angle: from how many degrees on the pattern counts as turned }.
 *  Comes back { runs: every cut in one go from fork to fork, sight, turned, across: metres of all: in sight from the front; where the pattern turns by more than angle; those of them where it turns by about 90 degrees }.
 *  A run: { part, sight, turned: metres of it, angle: how far the pattern turns there, seen: metres in sight from any side but below, whole: all of it, hard, point: the middle of what counts, uv, up: which way the surface looks there, ends }. */
export function cuts(parts, world, { front, eye = front, sharp, hard, angle = 15 }) {
  const eyes = [eye, unit([front[0], 0.5, front[2]]), ...SIDES.map((name) => frame(front)[name]).filter((d) => d !== front && d[1] >= 0)], out = [];
  for (const [part, m] of parts.entries()) for (const b of bodies(m)) {
    const isSharp = sharpness(b, { sharp, hard }), { N } = mesh(b), corner = (k) => m.index[b.faces[(k / 3) | 0] * 3 + (k % 3)], uv = (k) => [m.uv[corner(k) * 2], m.uv[corner(k) * 2 + 1]], place = (k) => [0, 1, 2].map((c) => m.pos[corner(k) * 3 + c]), list = [];
    const far = (k, q) => { const [a, c] = [uv(k), uv(q)]; return Math.abs(a[0] - c[0]) + Math.abs(a[1] - c[1]) > 1e-6; }, same = (k, q) => { const [a, c] = [uv(k), uv(q)]; return [0, 1].every((d) => { const off = Math.abs(a[d] - c[d]); return Math.abs(off - Math.round(off)) < 1e-6; }); };
    for (const e of mesh(b).edges) {
      const [k, k2, q, q2] = [e.k, next(e.k), e.q, before(e.q)];
      if (!far(k, q) && !far(k2, q2)) continue;
      const f = (k / 3) | 0, g = (q / 3) | 0, [A, B] = [place(k), place(k2)], looks = [f, g].map((t) => unit([N[t * 3], N[t * 3 + 1], N[t * 3 + 2]])), up = unit(looks[0].map((v, c) => v + looks[1][c])), long = e.long * b.grow, n = Math.min(STEPS, Math.ceil((long / world.size) * 50)) || 1, along = unit(B.map((v, c) => v - A[c]));
      let ahead = 0, seen = 0;
      for (let i = 0; i < n; i++) {
        const at = A.map((v, c) => v + (B[c] - v) * ((i + 0.5) / n) + up[c] * world.size * 1e-4), clear = eyes.findIndex((d) => looks.some((l) => dot(l, d) > FACING) && !ray(world.all, at, d));
        if (clear >= 0) { seen += long / n; if (clear < 2) ahead += long / n; }
      }
      const ways = [[f, looks[0]], [g, looks[1]]].map(([t, l]) => lies(place, uv, t, l, along)), turn = m.plain || ways.some((w) => w === undefined) ? 0 : Math.abs(wrap(ways[0] - ways[1]));
      // (a half laid over the other one goes on at the fold in the very same place of the texture: that is no gap in it)
      list.push({ e, k, k2, q, q2, A, B, up, long, seen, ahead: same(k, q) && same(k2, q2) ? 0 : ahead, hard: isSharp(e), meant: e.mark === CUT, turn: Math.min(turn, 180 - turn) });
    }
    for (const run of runsOf(list, uv, mesh(b).id, b)) out.push(told(run, part, uv, angle));
  }
  const sum = (key) => out.reduce((s, r) => s + r[key], 0);
  return { runs: out, sight: sum("sight"), turned: sum("turned"), across: sum("across") };
}
const wrap = (d) => ((((d + 180) % 360) + 360) % 360) - 180;

/** The angle on the surface between an edge and the way that is up in the texture on a triangle, seen from outside; undefined: it lies nowhere in the texture. */
function lies(place, uv, t, normal, along) {
  const [a, b, c] = [0, 1, 2].map((i) => place(t * 3 + i)), [p, q, r] = [0, 1, 2].map((i) => uv(t * 3 + i)), [u1, v1, u2, v2] = [q[0] - p[0], q[1] - p[1], r[0] - p[0], r[1] - p[1]], det = u1 * v2 - u2 * v1;
  if (!(Math.abs(det) > 1e-14)) return undefined;
  const up = [0, 1, 2].map((i) => ((b[i] - a[i]) * u2 - (c[i] - a[i]) * u1) / det);
  return (Math.atan2(dot(up, cross(normal, along)), dot(up, along)) * 180) / Math.PI;
}

/** Cut edges as they go on from one to the next: two that meet in one corner of the layout on both sides. */
function runsOf(list, uv, id, b) {
  const up = list.map((_e, i) => i), find = (i) => { while (up[i] !== i) i = up[i] = up[up[i]]; return i; }, at = new Map(), out = new Map(), name = (k) => uv(k).map((v) => Math.round(v * 1e6)).join();
  list.forEach((e, i) => { for (const [k, q] of [[e.k, e.q], [e.k2, e.q2]]) { const key = `${id[b.index[k]]};${[name(k), name(q)].sort().join(";")}`, was = at.get(key); if (was === undefined) at.set(key, i); else up[find(i)] = find(was); } });
  list.forEach((e, i) => { const r = find(i), l = out.get(r); if (l) l.push(e); else out.set(r, [e]); });
  return [...out.values()];
}
/** A run in numbers. What counts of it for its place: what is in sight from the front, else where the pattern turns and it is seen, else all of it. */
function told(run, part, uv, angle) {
  const sum = (l, f) => l.reduce((s, e) => s + f(e), 0), soft = run.filter((e) => !e.hard), ahead = soft.filter((e) => e.ahead > 0 && !e.meant), turned = soft.filter((e) => e.turn > angle), seen = turned.filter((e) => e.seen > 0), of = [ahead, seen, run.filter((e) => e.seen > 0), run].find((l) => l.length);
  const mid = [0, 1, 2].map((c) => sum(of, (e) => ((e.A[c] + e.B[c]) / 2) * e.long) / sum(of, (e) => e.long)), away = (p, q) => Math.hypot(...p.map((v, c) => v - q[c])), half = (e) => e.A.map((v, c) => (v + e.B[c]) / 2), near = of.reduce((a, e) => (away(half(e), mid) < away(half(a), mid) ? e : a));
  const points = of.flatMap((e) => [e.A, e.B]), one = points.reduce((a, p) => (away(p, mid) > away(a, mid) ? p : a)), two = points.reduce((a, p) => (away(p, one) > away(a, one) ? p : a));
  return { part, sight: sum(ahead, (e) => e.ahead), turned: sum(turned, (e) => e.long), across: sum(turned.filter((e) => e.turn >= ACROSS), (e) => e.long), angle: turned.length ? sum(turned, (e) => e.turn * e.long) / sum(turned, (e) => e.long) : 0, shown: sum(seen, (e) => e.seen), seen: sum(run, (e) => e.seen), whole: sum(run, (e) => e.long), hard: !soft.length, point: half(near), uv: uv(near.k), up: near.up, ends: [one, two] };
}
