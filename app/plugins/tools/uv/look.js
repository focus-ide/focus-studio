// The layout as it looks on the thing: the cuts that are in sight and those at which the pattern turns, named one by one, the longest first, and the pictures by which somebody judges them. For "uv" and "unwrap" alike.
import { cuts, solid } from "./cuts.js";
import { board, frame, points, studio } from "./views.js";

const FRONTS = { "+z": [0, 0, 1], "-z": [0, 0, -1], "+x": [1, 0, 0], "-x": [-1, 0, 0] };
/** Which way a thing looks, as the setting "front" says it: a name or, level, the way itself. */
export const way = (front) => FRONTS[front] ?? front;
/** The side of a picture from all sides, and of one close by. */
const WIDE = 460, NEAR = 360;
/** Close by a border is shown so near that a point of the texture is about four of the picture; no nearer than a hundredth of the thing. */
const TEXELS = 90;
/** On a part that is to have no cut in sight one so many times shorter is named too. */
const CALM = 0.2;
const round = (v, k = 3) => Number(v.toFixed(k));

/** all: every part of the model { pos, index }, squares: [{ name, S, island (layout.js, gather and join), number: of a piece, w, h: its texture, dense: points a metre, parts: [{ name, pos, index, uv, normals?, mark?, plain?, calm? }] }],
 *  o: { front, eye?, sharp, hard (cuts.js), dressed: the pictures are wanted though neither check is on, close: so many places close by, at: places to be shown close whatever is there: x, y, z, x, …, png(width, height, at(x, y)): the bytes of a picture }, W: the words of the tool. */
export async function look(job, all, squares, o, W) {
  const on = ["sight", "turned"].some((id) => job.on(id)), parts = squares.flatMap((q) => q.parts.map((p) => ({ ...p, square: q })));
  if (!parts.length || (!on && !(o.dressed && job.set.shots))) return;
  const front = way(o.front), world = solid(all), { runs, ...sum } = cuts(parts, world, { front, eye: o.eye, sharp: o.sharp, hard: o.hard, angle: job.of("turned").angle }), place = placer(all, front, W);
  const calm = (r) => !!parts[r.part].calm, least = (id, r) => (job.of(id).least / 100) * world.size * (r && calm(r) ? CALM : 1), met = { sight: runs.filter((r) => r.sight > least("sight", r)), turned: runs.filter((r) => r.shown > 0 && r.turned > least("turned")) };
  met.sight.sort((a, b) => calm(b) - calm(a) || b.sight - a.sight); met.turned.sort((a, b) => b.turned - a.turned);
  // close by: what was asked for, then what counts most: a cut at a real edge least
  const asked = Array.from({ length: Math.floor(o.at.length / 3) }, (_v, i) => ({ point: o.at.slice(i * 3, i * 3 + 3) })).map((p) => ({ ...p, up: facing(all, p.point) })), worth = (r) => r.sight + (r.hard ? 0.1 : 0.5) * r.seen, best = runs.filter((r) => r.seen > 0).map((r) => Object.assign(r, r.sight > 0 ? { up: r.up.map((v, c) => v + front[c] * 0.7) } : {})) // (what is in sight from the front is looked at a little from there)
    .sort((a, b) => calm(b) * (b.sight > 0) - calm(a) * (a.sight > 0) || worth(b) - worth(a)).slice(0, o.close), near = [...asked, ...best], pictured = job.set.shots && near.length > 0;
  for (const id of ["sight", "turned"]) for (const r of met[id]) {
    const p = parts[r.part], no = near.indexOf(r) + 1, across = id === "turned" && r.across > r.turned / 2, key = id === "sight" && p.calm ? "sight.calm" : across ? "turned.across" : `${id}.say`;
    job.find(id, { say: key, measured: id === "sight" ? round(r.sight) : Math.round(r.angle), limit: id === "sight" ? round(least(id, r)) : job.of(id).angle, unit: id === "sight" ? "m" : "°", worse: "more", vars: { long: round(r[id]), no: no && pictured ? (W["cut.no"] ?? "").replace("{no}", no) : "", at: r.point.map((v) => round(v)).join(", ") }, where: { point: r.point.map((v) => round(v, 5)), uv: r.uv.map((v) => round(v, 4)), ends: r.ends.map((e) => e.map((v) => round(v, 5))) }, place: `${p.square.name}: ${p.name}, ${place(r.point)}`, ...(no && pictured ? { shot: "cuts.png" } : {}) });
  }
  if (job.on("sight")) job.fact("ahead", round(sum.sight), "m");
  if (job.on("turned")) job.fact("turns", undefined, undefined, { angle: job.of("turned").angle, long: round(sum.turned), across: round(sum.across) });
  if (!job.set.shots) return;
  for (const q of squares) q.map = points(q.S, q.island, q.number, q.w, q.h);
  const drawn = new Set(parts.map((p) => p.pos)), size = squares.reduce((s, q) => s + q.area, 0), dense = squares.reduce((s, q) => s + q.dense * q.area, 0) / (size || 1);
  const scene = [...parts.map((p) => ({ ...p, on: p.square })), ...all.filter((p) => !drawn.has(p.pos)).map((p) => ({ pos: p.pos, index: p.index }))], save = async (name, rows, columns) => { const { width, height, at } = board(rows, columns); await job.image(name, await o.png(width, height, at)); };
  const far = studio(scene, front, dense, WIDE);
  for (const kind of ["checker", "stripes", "pieces"]) { const l = far.sheet(kind); await save(`${kind}.png`, [l.slice(0, 4), l.slice(4)]); }
  if (!near.length) return;
  const by = studio(scene, front, dense, NEAR), span = (p) => Math.min(0.35, Math.max(0.12, ((p.seen ?? 0) * 1.2) / world.size)) * world.size, fine = (p) => Math.min(span(p), Math.max(TEXELS / (dense || 1), world.size / 100));
  await save("cuts.png", [by.close("stripes", near, span), by.close("checker", near, span), by.close("pieces", near, fine)], true);
}

/** Words for a place: its height, its side and its face, as the thing looks. */
function placer(all, front, W) {
  const { left } = frame(front), axes = [[0, 1, 0], left, front], lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity], along = (p, a) => p[0] * a[0] + p[1] * a[1] + p[2] * a[2];
  for (const { pos } of all) for (let k = 0; k < pos.length; k += 3) axes.forEach((a, c) => { const v = pos[k] * a[0] + pos[k + 1] * a[1] + pos[k + 2] * a[2]; lo[c] = Math.min(lo[c], v); hi[c] = Math.max(hi[c], v); });
  const third = (v, c) => (hi[c] - lo[c] < 1e-9 ? 1 : Math.max(0, Math.min(2, Math.floor(((v - lo[c]) / (hi[c] - lo[c])) * 3))));
  return (p) => [["at.low", "at.mid", "at.high"], ["at.right", "at.center", "at.left"], ["at.back", "at.middle", "at.front"]].map((words, c) => W[words[third(along(p, axes[c]), c)]]).filter(Boolean).join(", ");
}
/** Which way the surface nearest to a place looks. */
function facing(all, [x, y, z]) {
  let best = [0, 0, 1], least = Infinity;
  for (const { pos, index } of all) for (let k = 0; k < index.length; k += 3) {
    const [a, b, c] = [0, 1, 2].map((i) => [0, 1, 2].map((d) => pos[index[k + i] * 3 + d])), away = Math.hypot((a[0] + b[0] + c[0]) / 3 - x, (a[1] + b[1] + c[1]) / 3 - y, (a[2] + b[2] + c[2]) / 3 - z);
    if (away >= least) continue;
    const u = b.map((v, d) => v - a[d]), v = c.map((w, d) => w - a[d]), n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    if (Math.hypot(...n) > 0) { best = n; least = away; }
  }
  return best;
}
