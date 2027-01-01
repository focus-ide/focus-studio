// The model as a document: which meshes share a square, places of one mesh, the pictures and materials that hang on a layout.
import { WAYS } from "./grain.js";

const nameOf = (list, i, what) => list?.[i]?.name ?? `${what} ${i}`;
/** The materials of a primitive: its own and those it may be shown with instead. */
const materialsOf = (p) => [...new Set([p.material, ...(p.extensions?.KHR_materials_variants?.mappings ?? []).map((m) => m.material)])].filter((i) => i !== undefined);
/** The set of UVs a picture lies by. */
const channelOf = (slot) => slot.extensions?.KHR_texture_transform?.texCoord ?? slot.texCoord ?? 0;
/** The places of a material that hold a picture. */
function slots(m) {
  const out = [], walk = (v) => { for (const x of Object.values(v ?? {})) if (x && typeof x === "object") { if (Number.isInteger(x.index)) out.push(x); else walk(x); } };
  walk({ ...m, extras: undefined });
  return out;
}
/** The number of the picture behind a texture. */
const imageOf = (doc, i) => { const t = doc.textures?.[i]; return t?.source ?? Object.values(t?.extensions ?? {}).find((x) => Number.isInteger(x?.source))?.source; };

/** The names a mesh goes by: its own (that of the mesh it was made from) and those of the nodes it stands at. */
export const namesOf = (doc, mesh, own = mesh) => [nameOf(doc.meshes, own, "mesh"), ...(doc.nodes ?? []).filter((n) => n.mesh === mesh && n.name).map((n) => n.name)];
/** Is this primitive one of those that were asked for by the names of meshes and materials? */
const wanted = (doc, { meshes, materials }, names, p) => (!meshes.length || names.some((n) => meshes.includes(n))) && (!materials.length || (p.material !== undefined && materials.includes(nameOf(doc.materials, p.material, "material"))));

/** A name that is not in the model is a mistake of who asked. */
export function known(doc, { meshes, materials, calm, grain }) {
  const its = doc.meshes.flatMap((_m, i) => namesOf(doc, i)), paint = (doc.materials ?? []).map((_m, i) => nameOf(doc.materials, i, "material")), wrong = (words) => Object.assign(new Error(words), { asked: true });
  for (const g of grain) if (!WAYS.includes(wayOf(g)[1])) throw wrong(`grain: "${g}" is "<mesh or material>=<way>", or a way alone for all; the ways are ${WAYS.join(", ")}`);
  for (const [what, list, have] of [["meshes", meshes, its], ["materials", materials, paint], ["calm", calm, [...its, ...paint, "*"]], ["grain", grain.map((g) => wayOf(g)[0]), [...its, ...paint, "*"]]])
    for (const n of list) if (!have.includes(n)) throw wrong(`${what}: there is no "${n}"; there are ${[...new Set(have)].filter((x) => x !== "*").slice(0, 20).map((x) => `"${x}"`).join(", ") || "none"}`);
}
const wayOf = (g) => { const at = String(g).lastIndexOf("="); return at < 0 ? ["*", String(g).trim()] : [g.slice(0, at).trim(), g.slice(at + 1).trim()]; };
/** What was said of a primitive by the name of its mesh, of a node that shows it or of its material ("*": of all): { calm, grain }; of several ways the last one said. own: the mesh this one was made from. */
export function wishes(doc, { calm, grain }, mesh, p, own = mesh) {
  const names = ["*", ...namesOf(doc, mesh, own), ...(p.material === undefined ? [] : [nameOf(doc.materials, p.material, "material")])], way = grain.map(wayOf).findLast(([n]) => names.includes(n))?.[1];
  return { ...(calm.some((n) => names.includes(n)) ? { calm: true } : {}), ...(way ? { grain: way } : {}) };
}

/** Every place at which a mesh that was asked for stands gets a mesh of its own, with the same numbers. Comes back: for each mesh the one it was made from. */
export function apart(doc, set) {
  const from = doc.meshes.map((_m, i) => i), met = new Set(), on = doc.meshes.map((m, i) => m.primitives.some((p) => wanted(doc, set, namesOf(doc, i), p)));
  for (const node of doc.nodes ?? []) {
    const i = node.mesh;
    if (i === undefined) continue;
    if (!met.has(i)) { met.add(i); continue; }
    if (!on[i]) continue;
    const own = structuredClone(doc.meshes[i]);
    own.name = [doc.meshes[i].name, node.name].filter(Boolean).join(".") || undefined;
    node.mesh = doc.meshes.push(own) - 1;
    from.push(i);
  }
  return from;
}

/** The primitives by the square they share: [{ name, list: [{ i: its number in the model, mesh, p, name }], why?: the names of the material or the picture for which more than was asked for came together, others: names of meshes that
 *  look at the same pictures and were not asked for, along: names of nodes that show a mesh that was asked for by another name }]. One picture is one square: what is painted with it lies there together, whatever atlas says. */
export function squares(doc, set, from) {
  const all = doc.meshes.flatMap((m, mesh) => m.primitives.map((p) => ({ mesh, p, name: nameOf(doc.meshes, mesh, "mesh") }))).map((g, i) => ({ ...g, i })), on = all.filter((g) => (g.p.mode ?? 4) === 4 && wanted(doc, set, namesOf(doc, g.mesh, from[g.mesh]), g.p));
  const up = new Map(), find = (a) => { while (up.has(a)) a = up.get(a); return a; }, one = (a, b) => { const [r, s] = [find(a), find(b)]; if (r !== s) up.set(s, r); };
  const asked = (g) => (set.atlas === "one" ? "all" : set.atlas === "mesh" ? `mesh ${g.mesh}` : `material ${g.p.material}`), shown = (g) => pictures(doc, g.p, set.channel);
  for (const g of on) for (const what of shown(g)) one(asked(g), what);
  const out = new Map(), title = (g) => (set.atlas === "one" ? "" : set.atlas === "mesh" ? g.name : g.p.material === undefined ? "-" : nameOf(doc.materials, g.p.material, "material"));
  for (const g of on) { const key = find(asked(g)), l = out.get(key); if (l) l.list.push(g); else out.set(key, { list: [g] }); }
  return [...out.values()].map(({ list }) => {
    const names = [...new Set(list.map(title))], looks = new Set(list.flatMap(shown)), others = [...new Set(all.filter((g) => !on.includes(g) && shown(g).some((w) => looks.has(w))).map((g) => g.name))];
    const times = new Map();
    if (names.length > 1) for (const g of list) for (const w of shown(g)) times.set(w, (times.get(w) ?? new Set()).add(title(g)));
    const along = set.meshes.length ? [...new Set(list.map((g) => g.mesh))].filter((m) => !set.meshes.includes(nameOf(doc.meshes, from[m], "mesh"))).flatMap((m) => namesOf(doc, m).slice(1).filter((n) => !set.meshes.includes(n))) : [];
    return { name: names.join(" + "), list, others, along, why: [...times].filter(([, l]) => l.size > 1).map(([w]) => called(doc, w)) };
  });
}
/** What a primitive is painted with by this set of UVs: its materials and their pictures. A material without any will get them by the first set. */
function pictures(doc, p, channel) {
  return materialsOf(p).flatMap((i) => {
    const all = slots(doc.materials[i]), here = all.filter((s) => channelOf(s) === channel);
    return here.length || (!all.length && channel === 0) ? [`is ${i}`, ...here.map((s) => `picture ${imageOf(doc, s.index)}`)] : [];
  });
}
const called = (doc, what) => { const i = +what.split(" ")[1]; return what.startsWith("is") ? nameOf(doc.materials, i, "material") : nameOf(doc.images, i, "picture"); };

/** The pictures that look at a set of UVs of these primitives: [{ material, picture, repeats: does it repeat to both sides }]. */
export function lookers(doc, list, channel) {
  return [...new Set(list.flatMap(({ p }) => materialsOf(p)))].flatMap((i) => slots(doc.materials[i]).filter((s) => channelOf(s) === channel).map((s) => { const wrap = doc.samplers?.[doc.textures?.[s.index]?.sampler]; return { material: nameOf(doc.materials, i, "material"), picture: nameOf(doc.images, imageOf(doc, s.index), "picture"), repeats: (wrap?.wrapS ?? REPEAT) === REPEAT }; }));
}
const REPEAT = 10497;
/** Do the stored tangents of a primitive hang on this set of UVs? They run along the texture of the normal map. */
export const tangents = (doc, p, channel) => (doc.materials?.[p.material]?.normalTexture ? channelOf(doc.materials[p.material].normalTexture) : 0) === channel;

/** A picture that was moved, turned or scaled over the old layout lies plainly on the new one. done: the numbers of the primitives with a new layout. A material that others use too stays as it was for them, the new layout gets a copy.
 *  Comes back: names of the materials that were copied. */
export function plain(doc, done, channel) {
  const all = doc.meshes.flatMap((m) => m.primitives), copied = new Map(), used = new Set(all.flatMap((p, i) => (done.has(i) ? [] : materialsOf(p))));
  const moved = (i) => slots(doc.materials[i]).filter((s) => s.extensions?.KHR_texture_transform && channelOf(s) === channel);
  const own = (i) => {
    if (!moved(i).length) return i;
    let to = copied.get(i);
    if (to === undefined) {
      to = used.has(i) ? doc.materials.push({ ...structuredClone(doc.materials[i]), name: `${nameOf(doc.materials, i, "material")} (unwrapped)` }) - 1 : i;
      if (to !== i) copied.set(i, to);
      for (const s of moved(to)) { const { texCoord } = s.extensions.KHR_texture_transform; if (texCoord !== undefined) s.texCoord = texCoord; delete s.extensions.KHR_texture_transform; if (!Object.keys(s.extensions).length) delete s.extensions; }
    }
    return to;
  };
  for (const i of done) {
    const p = all[i];
    if (p.material !== undefined) p.material = own(p.material);
    for (const m of p.extensions?.KHR_materials_variants?.mappings ?? []) m.material = own(m.material);
  }
  return [...copied.keys()].map((i) => nameOf(doc.materials, i, "material"));
}
