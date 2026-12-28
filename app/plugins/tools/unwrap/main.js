// A model gets a new UV layout without Blender: it is cut into pieces that lie flat with little stretch, or its islands are kept and put closer. The rest of the model stays as it is.
import { readGLB, rewriteGLB } from "../_lib/vertices.js";
import { png } from "../_lib/png.js";
import { readModel } from "../uv/gltf.js";
import { gather, middle } from "../uv/layout.js";
import createXAtlas from "./vendor/index.mjs";
import { cut } from "./charts.js";
import { figures } from "./figures.js";
import { islands } from "./move.js";
import { whole } from "./open.js";
import { eyes } from "./eyes.js";
import { pack } from "./pack.js";
import { mesh } from "./surface.js";

const CHECKS = ["stretch", "overlap", "padding", "textures"], KNOWN = ["no-open", "glb.packed", "no-mesh", "external", "format", "invalid", "empty", "sparse"];
const round = (v, k = 1) => Number(v.toFixed(k));

/** Nothing was made of it: why. Checks that are off do not hide that. */
function refuse(job, why) {
  if (!CHECKS.some((id) => job.on(id))) throw new Error(`No layout was made (${why})`);
  for (const id of CHECKS) job.unchecked(id, why);
}

/** The primitives by the texture they share, those that were asked for. */
function grouped(job, doc, parts) {
  const { meshes, materials, atlas } = job.set, out = new Map(), meshName = (i) => doc.meshes[i].name ?? `mesh ${i}`, matName = (i) => (i === undefined ? "-" : doc.materials?.[i]?.name ?? `material ${i}`);
  const have = { meshes: new Set(doc.meshes.flatMap((_m, i) => [meshName(i), ...(doc.nodes ?? []).filter((n) => n.mesh === i && n.name).map((n) => n.name)])), materials: new Set((doc.materials ?? []).map((_m, i) => matName(i))) };
  for (const [what, list] of [["meshes", meshes], ["materials", materials]]) for (const n of list) if (!have[what].has(n)) throw new Error(`${what}: there is no "${n}"; there are ${[...have[what]].slice(0, 20).map((x) => `"${x}"`).join(", ") || "none"}`);
  const primitives = doc.meshes.flatMap((m, i) => m.primitives.map((p, k) => ({ p, mesh: i, of: `${i}/${k}` })));
  primitives.forEach(({ p, mesh, of }, i) => {
    const names = [meshName(mesh), ...(doc.nodes ?? []).filter((n) => n.mesh === mesh).map((n) => n.name)];
    if (parts[i].other || !parts[i].indices.length || (meshes.length && !meshes.some((n) => names.includes(n))) || (materials.length && !materials.includes(matName(p.material)))) return;
    const key = atlas === "one" ? "" : atlas === "mesh" ? mesh : p.material ?? -1, l = out.get(key) ?? { name: atlas === "one" ? "" : atlas === "mesh" ? meshName(mesh) : matName(p.material), list: [] };
    l.list.push({ i, of, p, name: meshName(mesh) });
    out.set(key, l);
  });
  return [...out.values()];
}

/** A new layout of one group: for each of its primitives { used, ids, uvs }. */
function anew(job, x, group, shapes, seen) {
  const { size, sharp, stack } = job.set, px = job.of("padding").px, parts = group.list.map((g) => shapes[g.i]), limit = job.of("stretch"), how = { sharp: Math.cos((sharp * Math.PI) / 180), stack, seen, size };
  if (!parts.some((p) => mesh(p).area > 0)) return undefined;
  let best;
  // stretched more than it may be: again, in smaller pieces, at last with nothing joined
  for (const mean of [limit.mean, 1 + (limit.mean - 1) / 3, 1]) {
    const got = cut(x, parts, { ...how, mean }), laid = pack(x, got, size, px), made = got.map((g, n) => ({ used: g.corners, ids: g.ids, uvs: laid[n].uvs }));
    const f = figures(trianglesOf(group, made, shapes), size, { skew: limit.skew, px }), bad = f.stretched.filter((g) => g.share >= limit.least).reduce((s, g) => s + g.share, 0) + f.over.length * 100;
    if (!best || bad < best.bad) best = { made, bad };
    if (!bad) break;
  }
  return best.made;
}
/** The triangles of a group as they lie in its new layout. */
const trianglesOf = (group, made, shapes) => gather(group.list.map((g, n) => ({ name: g.name, pos: Float64Array.from({ length: made[n].used.length * 3 }, (_v, k) => shapes[g.i].pos[made[n].used[(k / 3) | 0] * 3 + (k % 3)]), index: made[n].ids, uv: made[n].uvs })), (p) => p.uv);

/** The islands of a group put closer. A string: why not. */
function closer(job, x, group, shapes) {
  const { size, channel } = job.set, px = job.of("padding").px, list = group.list.map((g) => ({ ...shapes[g.i], name: g.name }));
  if (list.some((p) => !p.uvs?.[channel])) return "no-uv";
  const S = gather(list, (p) => p.uvs[channel]), first = [];
  let at = 0;
  const corners = list.flatMap((p) => { first.push(at); const l = Array.from(p.index, (v) => v + at); at += p.pos.length / 3; return l; }), old = islands(S, corners);
  if (!old) return "tiled";
  const all = old.back(pack(x, old.list, size, px)), made = list.map(() => ({ used: [], uvs: [], ids: [] })), own = new Map(), partOf = (c) => first.findLastIndex((f) => f <= c);
  for (const v of all.ids) { const c = all.used[v], n = partOf(c), m = made[n]; if (!own.has(v)) { own.set(v, m.used.length); m.used.push(c - first[n]); m.uvs.push(all.uvs[v * 2], all.uvs[v * 2 + 1]); } m.ids.push(own.get(v)); }
  return { made: made.map((m) => ({ used: Uint32Array.from(m.used), ids: Uint32Array.from(m.ids), uvs: Float32Array.from(m.uvs) })), was: old.taken };
}

const HUES = 11;
/** The layout as a picture: each piece in a colour of its own, what lies over another in red. */
function picture(f) {
  const n = Math.min(1024, f.side), k = f.side / n, colour = (s) => { const h = ((s * 5) % HUES) / HUES * 6, c = (o) => Math.round(70 + 130 * Math.max(0, Math.min(1, Math.abs(((h + o) % 6) - 3) - 1))); return [c(0), c(4), c(2)]; };
  const order = new Map();
  return png(n, n, (x, y) => { const i = Math.floor(y * k) * f.side + Math.floor(x * k), o = f.C.owner[i]; if (o < 0) return [27, 31, 39]; if (f.bad[i]) return [255, 48, 48]; const isl = o >> 1; if (!order.has(isl)) order.set(isl, order.size); return colour(order.get(isl)); });
}

async function report(job, bytes, groups, was) {
  const { channel, size } = job.set, model = await readModel({ read: async () => bytes }, "made.glb"), px = job.of("padding").px, s = job.of("stretch");
  for (const [n, group] of groups.entries()) {
    const seen = new Set(), of = new Set(group.list.map((g) => g.of)), parts = model.parts.filter((p) => of.has(p.of) && !seen.has(p.of) && seen.add(p.of)), S = gather(parts, (p) => p.uvs[channel]);
    if (!S.n) continue;
    const f = figures(S, size, { skew: s.skew, px }), shot = job.set.shots ? `layout-${n + 1}.png` : undefined, name = group.name || job.set.atlas;
    f.bad = new Uint8Array(f.side * f.side);
    for (const b of f.over) for (const c of b.cells) f.bad[c] = 1;
    if (shot) await job.image(shot, picture(f));
    const place = (t) => `${name}: ${S.whose(t)}`, vars = { name };
    job.fact("layout", undefined, undefined, { name, n: f.islands, taken: round(f.taken), dense: round(middle(f.F.dens, f.F.area)) });
    job.fact("even", round(f.stretch, 3), undefined, vars);
    job.fact("cuts", round(f.seams, 3), "m", vars);
    if (was.has(group)) job.fact("before", round(was.get(group)), "%", { name, now: round(f.taken) });
    for (const g of f.stretched.filter((g) => g.share >= s.least)) job.find("stretch", { measured: round(middle(Float64Array.from(g.tris, (t) => f.F.skew[t]), Float64Array.from(g.tris, (t) => f.F.area[t]))), limit: s.skew, vars: { share: round(g.share, 2) }, where: { point: g.at, uv: g.uv }, place: place(g.tris[0]), shot });
    for (const b of f.over.filter((b) => b.cells.length >= job.of("overlap").least * f.scale ** 2)) job.find("overlap", { measured: Math.round(b.cells.length / f.scale ** 2), limit: job.of("overlap").least, unit: "px²", where: { uv: b.at.map((v) => round(v / f.side, 4)) }, place: place(f.C.tri[b.cells[0]]), shot });
    for (const g of f.close) job.find("padding", { measured: round(g.gap), limit: px, unit: "px", where: { uv: g.at.map((v) => round(v / f.side, 4)) }, place: place(g.a), shot });
  }
}

/** Pictures that were made for the layout that is gone. */
function stale(job, doc, groups) {
  const slots = (m) => [m.pbrMetallicRoughness?.baseColorTexture, m.pbrMetallicRoughness?.metallicRoughnessTexture, m.normalTexture, m.occlusionTexture, m.emissiveTexture, ...Object.values(m.extensions ?? {}).flatMap((x) => Object.values(x ?? {}))].filter((t) => t && typeof t === "object" && Number.isInteger(t.index));
  for (const i of new Set(groups.flatMap((g) => g.list.map((x) => x.p.material)))) {
    const m = doc.materials?.[i], list = m ? slots(m).filter((t) => (t.extensions?.KHR_texture_transform?.texCoord ?? t.texCoord ?? 0) === job.set.channel) : [];
    if (!list.length) continue;
    const names = [...new Set(list.map((t) => { const x = doc.textures?.[t.index], im = doc.images?.[x?.source ?? x?.extensions?.EXT_texture_webp?.source]; return im?.name ?? `texture ${t.index}`; }))];
    job.find("textures", { vars: { name: m.name ?? `material ${i}`, files: names.join(", ") }, where: { material: m.name ?? i }, key: m.name ?? `material ${i}` });
  }
}

export async function run(job) {
  const { size, channel, mode } = job.set;
  if (job.of("padding").px * 8 > size) throw new Error("padding.px leaves no room at this size");
  let bytes, source, model, missing;
  try {
    ({ bytes, missing } = await whole(job.io, await job.io.toGlb(job.files.model[0])));
    source = readGLB(bytes, true);
    model = await readModel({ read: async () => bytes }, "whole.glb");
  } catch (e) { return refuse(job, KNOWN.includes(e.message) ? e.message : e.missing !== undefined || !e.stack?.includes("vertices.js") ? e.message : "invalid"); }
  const { doc, parts } = source, groups = grouped(job, doc, parts), by = new Map();
  for (const p of model.parts) if (!by.has(p.of)) by.set(p.of, p); // (a mesh that stands in several places has one layout)
  const shapes = doc.meshes.flatMap((m, i) => m.primitives.map((_p, k) => `${i}/${k}`)).map((of, i) => {
    if (parts[i].other) return undefined;
    const at = by.get(of) ?? { pos: Float64Array.from(parts[i].positions), index: parts[i].indices }, N = parts[i].attrs.NORMAL; // (what stands nowhere in the scene is taken as it is written)
    return { ...at, ...(N ? { normals: Float32Array.from({ length: at.pos.length }, (_v, k) => N.value((k / 3) | 0, k % 3)) } : {}) };
  });
  if (!groups.length) return refuse(job, "nothing");
  const x = await createXAtlas({ wasmBinary: await job.io.read(`${job.dir}/vendor/xatlas.wasm`), print() {}, printErr() {} });
  const W = JSON.parse(await job.io.text(`${job.dir}/texts.json`)), words = W[job.lang] ?? W.en;
  const change = [], was = new Map(), done = [], seen = eyes(shapes.filter(Boolean));
  let faces = 0, laid = 0;
  for (const group of groups) {
    const n = group.list.reduce((s, g) => s + shapes[g.i].index.length / 3, 0);
    faces += n;
    let made;
    if (mode === "pack") { const r = closer(job, x, group, shapes); if (typeof r === "string") { job.fact("left", undefined, undefined, { name: group.name || job.set.atlas, why: words[r] }); group.why = r; } else { made = r.made; was.set(group, r.was); } }
    else { made = anew(job, x, group, shapes, seen); if (!made) group.why = "empty"; }
    if (!made) continue;
    laid += n; done.push(group);
    group.list.forEach((g, k) => { change[g.i] = made[k]; });
  }
  if (!done.length) return refuse(job, groups[0].why);
  for (const id of CHECKS) job.seen(id, laid, faces);
  const named = (p) => doc.materials?.[p.material]?.normalTexture?.texCoord ?? 0;
  const primitives = doc.meshes.flatMap((m) => m.primitives), rewritten = primitives.map((p, i) => {
    const c = change[i];
    if (!c) return undefined;
    const add = { [`TEXCOORD_${channel}`]: c.uvs };
    for (let k = 0; k < channel; k++) if (p.attributes[`TEXCOORD_${k}`] === undefined) add[`TEXCOORD_${k}`] = c.uvs; // (sets are numbered without gaps)
    return { used: c.used, ids: c.ids, add, drop: named(p) === channel ? ["TANGENT"] : [] };
  });
  if (rewritten.some((r, i) => r?.drop.length && primitives[i].attributes.TANGENT !== undefined)) job.fact("tangents");
  const out = rewriteGLB(source, rewritten, (d) => straight(d, done, channel));
  const file = await job.file("unwrapped.glb", out);
  if (!file) return;
  if (missing.length) job.fact("missing", undefined, undefined, { files: missing.join(", ") });
  if (job.on("textures")) stale(job, doc, done);
  await report(job, out, done, was);
}

/** A picture that was moved, turned or scaled over the old layout lies plainly on the new one. */
function straight(doc, groups, channel) {
  const walk = (v) => { if (!v || typeof v !== "object") return; const x = v.extensions?.KHR_texture_transform; if (x && Number.isInteger(v.index) && (x.texCoord ?? v.texCoord ?? 0) === channel) { delete v.extensions.KHR_texture_transform; if (x.texCoord !== undefined) v.texCoord = x.texCoord; } for (const y of Object.values(v)) walk(y); };
  for (const i of new Set(groups.flatMap((g) => g.list.map((x) => x.p.material)))) walk(doc.materials?.[i]);
}
