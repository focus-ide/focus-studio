// A model gets a new UV layout without Blender: it is cut into pieces that lie flat with little stretch, or its islands are kept and put closer. The rest of the model stays as it is.
import { readGLB, rewriteGLB } from "../_lib/vertices.js";
import { png } from "../_lib/png.js";
import { readModel } from "../uv/gltf.js";
import { gather, middle } from "../uv/layout.js";
import createXAtlas from "./vendor/index.mjs";
import { cut } from "./charts.js";
import { eyes } from "./eyes.js";
import { figures } from "./figures.js";
import { islands } from "./move.js";
import { whole } from "./open.js";
import { pack } from "./pack.js";
import { apart, known, plain, squares, stale, tangents } from "./scene.js";
import { angle, mesh } from "./surface.js";

const CHECKS = ["stretch", "overlap", "padding", "small", "textures"], KNOWN = ["no-open", "glb.packed", "no-mesh", "external", "format", "invalid", "empty", "sparse", "no-pack", "no-cut"];
/** So many triangles at a time: that takes a minute and a half and a gigabyte, more is refused before the work begins. */
const MOST = 1.1e6;
const round = (v, k = 1) => Number(v.toFixed(k));

/** Nothing was made of it: why. Checks that are off do not hide that. */
function refuse(job, why) {
  if (!CHECKS.some((id) => job.on(id))) throw new Error(`No layout was made (${why})`);
  for (const id of CHECKS) job.unchecked(id, why);
}

/** What work() made, or { why } it could not: a key of the texts. Anything else that goes wrong is a mistake of the tool and is not hidden. */
function tried(work) {
  try { return work(); } catch (e) { if (KNOWN.includes(e.message)) return { why: e.message }; throw e; }
}
/** What is asked of a layout. */
function asked(job) {
  const { size, sharp, hard, stack } = job.set, { mean, skew, least } = job.of("stretch");
  return { size, stack, mean, skew, least, sharp: angle(sharp), hard: angle(hard), px: job.of("padding").px };
}

/** A new layout of one group: { made: for each of its primitives { used, ids, uvs } }, and what lies over what. */
function anew(x, group, shapes, how) {
  const parts = group.list.map((g) => { const as = group.list.findIndex((o) => o.i === g.as); return { ...shapes[g.i], ...(as >= 0 ? { as } : {}) }; });
  if (!parts.some((p) => mesh(p).area > 0)) return { why: "empty" };
  const { made, copies, folded } = cut(parts, how), { uvs } = pack(x, made, how.size, how.px);
  return { made: made.map((g, n) => ({ used: g.corners, ids: g.ids, uvs: Float32Array.from(uvs[n]) })), copies, folded };
}

/** The islands of a group put closer: { made }. */
function closer(x, group, shapes, { size, px }, channel) {
  const list = group.list.map((g) => ({ ...shapes[g.i], name: g.name })), first = [];
  if (list.some((p) => !p.uvs?.[channel])) return { why: "no-uv" };
  const S = gather(list, (p) => p.uvs[channel]);
  let at = 0;
  const corners = list.flatMap((p) => { first.push(at); const l = Array.from(p.index, (v) => v + at); at += p.pos.length / 3; return l; }), old = islands(S, corners);
  if (!old) return { why: "tiled" };
  if (!old.list[0].ids.length) return { why: "empty" };
  const all = old.back(pack(x, old.list, size, px).moves[0]), made = list.map(() => ({ used: [], uvs: [], ids: [] })), own = new Map(), partOf = (c) => first.findLastIndex((f) => f <= c);
  for (const v of all.ids) { const c = all.used[v], n = partOf(c), m = made[n]; if (!own.has(v)) { own.set(v, m.used.length); m.used.push(c - first[n]); m.uvs.push(all.uvs[v * 2], all.uvs[v * 2 + 1]); } m.ids.push(own.get(v)); }
  return { made: made.map((m) => ({ used: Uint32Array.from(m.used), ids: Uint32Array.from(m.ids), uvs: Float32Array.from(m.uvs) })), was: figures(S, size, { px }).taken };
}

const HUES = 11;
/** The layout as a picture: each piece in a colour of its own, what lies over another in red. */
function picture(f) {
  const n = Math.min(1024, f.side), k = f.side / n, colour = (s) => { const h = ((s * 5) % HUES) / HUES * 6, c = (o) => Math.round(70 + 130 * Math.max(0, Math.min(1, Math.abs(((h + o) % 6) - 3) - 1))); return [c(0), c(4), c(2)]; };
  const order = new Map();
  return png(n, n, (x, y) => { const i = Math.floor(y * k) * f.side + Math.floor(x * k), o = f.C.owner[i]; if (o < 0) return [27, 31, 39]; if (f.bad[i]) return [255, 48, 48]; const isl = o >> 1; if (!order.has(isl)) order.set(isl, order.size); return colour(order.get(isl)); });
}

/** What each square came to, read back from the file that was written. */
async function report(job, bytes, groups) {
  const { channel, size } = job.set, model = await readModel({ read: async () => bytes }, "made.glb"), { px, skew, least } = asked(job), number = new Map();
  readGLB(bytes, true).doc.meshes.flatMap((m, i) => m.primitives.map((_p, k) => `${i}/${k}`)).forEach((of, i) => number.set(of, i));
  for (const [n, group] of groups.entries()) {
    const on = new Set(group.list.map((g) => g.i)), places = model.parts.filter((p) => on.has(number.get(p.of))), met = new Set(), parts = places.filter((p) => !met.has(p.of) && met.add(p.of)), S = gather(parts, (p) => p.uvs[channel]);
    if (!S.n) continue;
    const f = figures(S, size, { skew, px }), shot = job.set.shots ? `layout-${n + 1}.png` : undefined, name = group.name || job.set.atlas, vars = { name };
    f.bad = new Uint8Array(f.side * f.side);
    for (const b of f.over) for (const c of b.cells) f.bad[c] = 1;
    if (shot) await job.image(shot, picture(f));
    const place = (t) => `${name}: ${S.whose(t)}`, near = (g) => ({ where: { point: g.at, uv: g.uv }, place: place(g.tris[0]), shot }), least2 = job.of("overlap").least;
    job.fact("layout", undefined, undefined, { name, n: f.islands, taken: round(f.taken), dense: round(middle(f.F.dens, f.F.area)) });
    job.fact("even", round(f.stretch, 3), undefined, vars);
    job.fact("cuts", round(f.seams, 3), "m", vars);
    if (group.was !== undefined) job.fact("before", round(group.was), "%", { name, now: round(f.taken) });
    if (group.copies) job.fact("copies", group.copies, undefined, vars);
    for (const axis of new Set(group.folded)) job.fact("folded", group.folded.filter((a) => a === axis).length, undefined, { name, axis: "XYZ"[axis] });
    for (const g of f.gone) job.find("stretch", { say: "stretch.gone", vars: { share: Number(g.share.toPrecision(2)) }, ...near(g) });
    for (const g of f.stretched.filter((g) => g.share >= least)) { const much = middle(Float64Array.from(g.tris, (t) => f.F.skew[t]), Float64Array.from(g.tris, (t) => f.F.area[t])); job.find("stretch", { measured: Math.min(999, round(much)), limit: skew, vars: { share: round(g.share, 2) }, ...near(g) }); }
    for (const b of f.over.filter((b) => b.cells.length >= least2 * f.scale ** 2)) job.find("overlap", { measured: Math.round(b.cells.length / f.scale ** 2), limit: least2, unit: "px²", where: { uv: b.at.map((v) => round(v / f.side, 4)) }, place: place(f.C.tri[b.cells[0]]), shot });
    for (const g of f.close) job.find("padding", { measured: round(g.gap), limit: px, unit: "px", where: { uv: g.at.map((v) => round(v / f.side, 4)) }, place: place(g.a), shot });
    outside(job, S, place, shot);
    small(job, f, S, name, shot);
    drawn(job, places, channel, skew);
  }
}
/** A corner beyond the square its island stands in would take paint from the other side. */
function outside(job, S, place, shot) {
  let worst = 0, at = 0;
  for (let t = 0; t < S.n; t++) for (const d of [0, 1]) { const v = [0, 2, 4].map((c) => S.U[t * 6 + c + d]), square = Math.floor((Math.min(...v) + Math.max(...v)) / 2), off = Math.max(square - Math.min(...v), Math.max(...v) - square - 1); if (off > worst) { worst = off; at = t; } }
  if (worst * job.set.size > 0.5) job.find("padding", { say: "padding.outside", measured: round(-worst * job.set.size), limit: job.of("padding").px, unit: "px", place: place(at), shot });
}
/** Pieces the texture has no point for at this size: one word for each mesh. */
function small(job, f, S, name, shot) {
  const by = new Map();
  for (const o of f.narrow.filter((o) => o.short < job.of("small").px)) { const who = S.whose(o.t), l = by.get(who); if (l) l.n++; else by.set(who, { n: 1, short: o.short }); }
  for (const [who, { n, short }] of by) job.find("small", { measured: Number(short.toPrecision(2)), limit: job.of("small").px, unit: "px", vars: { count: n, size: 2 ** Math.ceil(Math.log2(job.set.size / Math.max(short, 1e-3))) }, place: `${name}: ${who}`, shot });
}
/** One mesh in several places has one layout: where it is drawn out there, that shows. */
function drawn(job, places, channel, skew) {
  const first = new Map();
  for (const p of places) {
    const was = first.get(p.of);
    if (!was) { first.set(p.of, p); continue; }
    const f = figures(gather([p], (q) => q.uvs[channel]), 64, { skew }), share = f.stretched.reduce((s, g) => s + g.share, 0);
    if (share >= job.of("stretch").least) job.find("stretch", { say: "stretch.place", measured: Math.min(999, round(f.stretch)), limit: skew, vars: { name: p.name, first: was.name }, place: p.name });
  }
}

export async function run(job) {
  const { channel, mode, instances } = job.set, how = asked(job);
  if (how.px * 8 > how.size) throw new Error("padding.px leaves no room at this size");
  if (instances === "own" && how.stack !== "none") throw new Error("instances: \"own\" gives every place its own piece of the texture, stack puts them over each other: take one of the two");
  let source, model, missing, from;
  try {
    const got = await whole(job.io, await job.io.toGlb(job.files.model[0]), (doc) => { known(doc, job.set); from = instances === "own" ? apart(doc, job.set) : doc.meshes.map((_m, i) => i); });
    missing = got.missing;
    source = readGLB(got.bytes, true);
    model = await readModel({ read: async () => got.bytes }, "whole.glb");
  } catch (e) { if (e.asked) throw e; return refuse(job, KNOWN.includes(e.message) ? e.message : e.missing !== undefined || !e.stack?.includes("vertices.js") ? e.message : "invalid"); }
  const { doc, parts } = source, groups = squares(doc, job.set, from).filter((g) => (g.list = g.list.filter(({ i }) => parts[i].indices?.length)).length);
  if (!groups.length) return refuse(job, "nothing");
  if (groups.flatMap((g) => g.list).reduce((s, g) => s + parts[g.i].indices.length / 3, 0) > MOST) return refuse(job, "too-many");
  const shapes = shapesOf(source, model), number = new Map(), change = [], done = new Set();
  groups.flatMap((g) => g.list).forEach((g) => { const key = `${from[g.mesh]}/${doc.meshes[g.mesh].primitives.indexOf(g.p)}`; if (number.has(key)) g.as = number.get(key); else number.set(key, g.i); });
  const x = await createXAtlas({ wasmBinary: await job.io.read(`${job.dir}/vendor/xatlas.wasm`), print() {}, printErr() {} }), W = JSON.parse(await job.io.text(`${job.dir}/texts.json`)), words = W[job.lang] ?? W.en;
  how.seen = eyes(shapes.filter(Boolean));
  let faces = 0, laid = 0;
  for (const group of groups) {
    const n = group.list.reduce((s, g) => s + shapes[g.i].index.length / 3, 0), got = tried(() => (mode === "pack" ? closer(x, group, shapes, how, channel) : anew(x, group, shapes, how)));
    faces += n;
    if (!got.made) { group.why = got.why; job.fact("left", undefined, undefined, { name: group.name || job.set.atlas, why: words[got.why] }); continue; }
    laid += n;
    Object.assign(group, { ...got, done: true });
    group.list.forEach((g, k) => { change[g.i] = got.made[k]; done.add(g.i); });
  }
  const good = groups.filter((g) => g.done);
  if (!good.length) return refuse(job, groups[0].why);
  for (const id of CHECKS) job.seen(id, laid, faces);
  told(job, good, missing, parts);
  let gone = false, copied;
  const rewritten = doc.meshes.flatMap((m) => m.primitives).map((p, i) => {
    const c = change[i], add = {};
    if (!c) return undefined;
    for (let k = 0; k <= channel; k++) if (k === channel || p.attributes[`TEXCOORD_${k}`] === undefined) add[`TEXCOORD_${k}`] = c.uvs; // (sets are numbered without gaps)
    const drop = tangents(doc, p, channel) ? ["TANGENT"] : [];
    gone ||= drop.length > 0 && p.attributes.TANGENT !== undefined;
    return { used: c.used, ids: c.ids, add, drop };
  }), out = rewriteGLB(source, rewritten, (d) => { copied = plain(d, done, channel); });
  if (gone) job.fact("tangents");
  if (copied.length) job.fact("copied", undefined, undefined, { names: copied.join(", ") });
  if (!(await job.file("unwrapped.glb", out))) return;
  if (job.on("textures")) for (const { material, files } of stale(doc, good, channel)) job.find("textures", { vars: { name: material, files }, where: { material }, key: material });
  await report(job, out, good);
}

/** For each primitive of the model where its triangles stand: { pos, uvs, index, normals? }; one that stands in several places by the first of them, one that stands nowhere as it is written. */
function shapesOf({ doc, parts }, model) {
  const by = new Map();
  for (const p of model.parts) if (!by.has(p.of)) by.set(p.of, p);
  return doc.meshes.flatMap((m, i) => m.primitives.map((_p, k) => `${i}/${k}`)).map((of, i) => {
    if (parts[i].other) return undefined;
    const at = by.get(of) ?? { pos: Float64Array.from(parts[i].positions), index: parts[i].indices }, N = parts[i].attrs.NORMAL;
    return { ...at, ...(N ? { normals: Float32Array.from({ length: at.pos.length }, (_v, k) => N.value((k / 3) | 0, k % 3)) } : {}) };
  });
}

/** What was done otherwise than somebody might think. */
function told(job, groups, missing, parts) {
  for (const { name, why, others, along } of groups) {
    if (why.length) job.fact("together", undefined, undefined, { name, why: why.join(", ") });
    if (along.length) job.fact("along", undefined, undefined, { name: name || job.set.atlas, others: along.slice(0, 8).join(", ") });
    if (others.length) job.fact("others", undefined, undefined, { name: name || job.set.atlas, others: others.slice(0, 8).join(", ") });
  }
  if (missing.length) job.fact("missing", undefined, undefined, { files: missing.join(", ") });
  if (parts.some((p) => p.other)) job.fact("lines", parts.filter((p) => p.other).length);
}
