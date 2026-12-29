// Models made by code: what the tool has to cut, what it has to say it cannot, and what must not be lost on the way.
import fs from "node:fs";
import { Job } from "../_lib/job.js";
import { glb, box } from "../_lib/glb.js";
import { readGLB } from "../_lib/vertices.js";
import { readModel } from "../uv/gltf.js";
import { gather, shape } from "../uv/layout.js";
import * as made from "./models.js";
import { run } from "./main.js";
import { whole } from "./open.js";
import { flatten } from "./surface.js";

const { ball, pictured, rich } = made, here = new URL(".", import.meta.url).pathname.replace(/^\/(?=[A-Za-z]:)/, "").replace(/\/$/, "");

const clean = { verdict: "clean" }, nothing = { verdict: "partly", unchecked: ["stretch", "edges", "overlap", "padding", "small", "textures"] }, need = (ok, what) => { if (!ok) throw new Error(what); };

/** The checks of what the eye judges and the pictures are left out where a sample is about something else. */
const quiet = { sight: false, turned: false, shots: false };

/** The tool's own steps on a file with these settings: { was: the model, now: what it became, facts, uv(mesh, channel): the corners of its triangles, area(mesh, channel): of its triangles in the layout }. */
async function worked(file, set, marks) {
  const tool = JSON.parse(await fs.promises.readFile(`${here}/tool.json`, "utf8")), given = { ...quiet, ...tool.presets[set?.preset], ...set }, values = (o, own) => Object.fromEntries(Object.entries(o ?? {}).map(([k, v]) => [k, own?.[k] ?? v.value]));
  const io = { read: async (p) => new Uint8Array(await fs.promises.readFile(p)), text: (p) => fs.promises.readFile(p, "utf8"), toGlb: async (p) => p, write: async (n, b) => { wrote[n] = b; return n; } }, wrote = {};
  const job = new Job({ files: { model: [file], marks: marks ? [marks] : [] }, dir: here, out: "", lang: "en", settings: { checks: Object.fromEntries(Object.entries(tool.checks).map(([id, c]) => [id, { on: given[id] !== false, set: values(c.set, given[id]) }])), set: values(tool.set, given) } }, io);
  await run(job);
  const was = readGLB((await whole(io, file)).bytes, true), bytes = wrote["unwrapped.glb"], now = readGLB(bytes, true), model = await readModel({ read: async () => bytes }, "a.glb"), of = (name, channel) => gather(model.parts.filter((p) => p.name === name), (p) => p.uvs[channel]);
  return { was, now, facts: job.got.facts, uv: (name, channel = 0) => [...of(name, channel).U], images: job.got.images, found: job.got.found, area: (name, channel = 0) => { const F = shape(of(name, channel), 1, 1); return F.dens.reduce((s, d, t) => s + d * d * F.area[t] * F.side[t], 0); } };
}
/** A sample whose result is looked into as well, not only at what the tool says of it. look(what worked() gives). */
const looked = (name, bytes, set, expect, look, marks) => ({ name, set, expect, make: async (k) => { const files = [await k.file("model.glb", bytes()), ...(marks ? [await k.file("marks.json", JSON.stringify(marks))] : [])]; await look?.(await worked(files[0], set, files[1])); return files; } });
const fact = (r, key) => r.facts.find((f) => f.key === key);
/** Where the one mesh of a model is cut: the places that lie at more than one place of the texture. */
function cutAt({ now }) {
  const at = new Map(), { POSITION: P, TEXCOORD_0: U } = now.parts[0].attrs;
  for (let v = 0; v < P.a.count; v++) { const p = [0, 1, 2].map((c) => P.value(v, c)), key = p.map((x) => x.toFixed(5)).join(), uv = [0, 1].map((d) => U.value(v, d).toFixed(5)).join(), l = at.get(key); if (l) l.uv.add(uv); else at.set(key, { p, uv: new Set([uv]) }); }
  return [...at.values()].filter((l) => l.uv.size > 1).map((l) => l.p);
}

/** Every number of every corner that is no layout is as it was, and so is all around it. */
function kept({ was, now, facts }) {
  const [p, q] = [was.parts[0], now.parts[0]];
  need(p.indices.length === q.indices.length, "triangles were lost");
  const same = (s, t, n) => { for (let i = 0; i < p.indices.length; i++) for (let c = 0; c < s.n; c++) need(s.get(p.indices[i], c) === t.get(q.indices[i], c), `${n} changed`); };
  for (const [n, s] of Object.entries(p.attrs)) if (!["TEXCOORD_0", "TANGENT"].includes(n)) same(s, q.attrs[n], n);
  need(!q.attrs.TANGENT && facts.some((f) => f.key === "tangents"), "tangents of the old layout stay");
  same(p.targets[0].POSITION, q.targets[0].POSITION, "the morph target");
  need(!q.targets[0].TEXCOORD_0, "what a morph added to the old layout stays");
  for (const n of ["nodes", "skins", "animations", "materials"]) need(was.doc[n].length === now.doc[n].length && was.doc[n].every((x, i) => x.name === now.doc[n][i].name), `${n} changed`);
  need(now.doc.meshes[0].extras.targetNames[0] === "wide" && now.doc.meshes[0].weights[0] === 0.5, "names of the morphs were lost");
}
/** A quarter of a tube is laid flat without any stretch. */
function unrolled() {
  const P = [], T = [], U = [];
  for (let i = 0; i <= 8; i++) { const w = (i / 16) * Math.PI; P.push(Math.cos(w), Math.sin(w), 0, Math.cos(w), Math.sin(w), 2); U.push(i * i, 0, i * i, 1); if (i < 8) T.push(i * 2, i * 2 + 2, i * 2 + 1, i * 2 + 1, i * 2 + 2, i * 2 + 3); }
  const flat = Float64Array.from(U);
  flatten({ P: Float64Array.from(P), tris: Uint32Array.from(T), uv: flat }, 40);
  const wide = Math.hypot(flat[32] - flat[0], flat[33] - flat[1]);
  need(Math.abs(wide - 16 * Math.sin(Math.PI / 32)) < 0.02, `a tube's quarter came out ${wide} wide`);
}
/** Not one triangle lies mirrored: v goes down in a picture, so the area of a face seen from outside is less than nothing. */
async function unmirrored({ now }) {
  for (const p of now.parts) for (let k = 0; k < p.indices.length; k += 3) { const [a, b, c] = [0, 1, 2].map((i) => [0, 1].map((d) => p.attrs.TEXCOORD_0.value(p.indices[k + i], d))); need((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]) < 1e-9, "a piece lies mirrored"); }
}
const sizeOf = (uv) => [0, 1].map((d) => { const l = uv.filter((_v, i) => i % 2 === d); return Math.max(...l) - Math.min(...l); });
const apart = (a, b) => { const lo = (l, d) => Math.min(...l.filter((_v, i) => i % 2 === d)), hi = (l, d) => Math.max(...l.filter((_v, i) => i % 2 === d)); return [0, 1].some((d) => hi(a, d) <= lo(b, d) || hi(b, d) <= lo(a, d)); };
const alike = (a, b, slack = 0.02) => Math.abs(a / b - 1) < slack;

const built = [
  { name: "a crate is cut into its sides, nothing over anything", make: async (k) => [await k.file("crate.glb", glb([{ name: "crate", ...box([1, 0.6, 0.4]) }]))], expect: clean },
  { name: "a bumpy ball with slivers at its poles comes out even", make: async (k) => [await k.file("ball.glb", glb([ball(24)]))], expect: clean },
  looked("bones, morphs, colours, the second set and the movement stay", rich, undefined, clean, (r) => { kept(r); unrolled(); }),
  { name: "less stretch is asked for: the ball falls into more pieces", make: async (k) => [await k.file("ball.glb", glb([ball(24, 0)]))], set: { stretch: { skew: 1.05, least: 0 } }, expect: clean },
  // size and place
  looked("a bead of one centimetre is cut like a ball of a metre", () => glb([ball(24, 0.2, 0.01)]), undefined, clean, async ({ facts }) => need(facts.find((f) => f.key === "layout").vars.n < 9, "the bead fell to pieces")),
  looked("from half a metre to half a millimetre all by one measure", made.plates, { size: 512 }, { verdict: "look", finds: { small: true } }, ({ uv }) => { for (const [i, s] of [0.58, 0.22, 0.102, 0.049, 0.021, 0.009, 0.0045, 0.002, 0.001, 0.00045].entries()) for (const w of sizeOf(uv(`Plate${i}`))) need(alike(w / s, sizeOf(uv("Plate0"))[0] / 0.58), `Plate${i} is ${w} wide`); }),
  looked("a plate 524 km away is as large as the one that is here", made.far, undefined, clean, ({ area }) => need(area("Here") < 0 && alike(area("Here"), area("There")), "the far one came out otherwise")),
  { name: "pieces that have no room are refused, not squeezed", make: async (k) => [await k.file("shield.glb", made.shield())], set: { size: 64, padding: { px: 8 } }, expect: nothing },
  // pictures and materials
  { name: "a picture of the old layout is named", make: async (k) => [await k.file("painted.glb", pictured(glb([ball(12)]), { extensions: { KHR_texture_transform: { scale: [2, 2] } } }))], expect: { verdict: "look", finds: { textures: 1 } } },
  { name: "a second set leaves the first and its picture alone", make: async (k) => [await k.file("painted.glb", pictured(glb([ball(12)])))], set: { channel: 1 }, expect: clean },
  looked("two meshes with one material share one square, whatever atlas says", made.pair, { atlas: "mesh" }, clean, ({ facts, uv }) => { need(facts.some((f) => f.key === "together") && facts.filter((f) => f.key === "layout").length === 1, "they got a square each"); need(apart(uv("A").slice(0, 12), uv("B").slice(0, 12)), "A and B lie over each other"); }),
  looked("a mesh that was not asked for keeps its look, though the material is one", made.scaled, { meshes: ["Edit"] }, { verdict: "look", finds: { textures: 1 } }, ({ now, facts }) => { const [edit, locked] = now.doc.meshes.map((m) => now.doc.materials[m.primitives[0].material].pbrMetallicRoughness.baseColorTexture.extensions); need(!edit?.KHR_texture_transform && locked.KHR_texture_transform.scale[0] === 0.45, "the material of the other one changed"); need(facts.some((f) => f.key === "copied") && facts.some((f) => f.key === "others"), "it was not said"); }),
  looked("tangents of a normal map on the other set stay, those of its morph too", made.sleeve, undefined, clean, ({ now }) => need(now.parts[0].attrs.TANGENT && now.parts[0].targets[0].TANGENT, "tangents were lost")),
  // places of one mesh
  looked("for baked light every place of a mesh has its own", made.banner, { preset: "lightmap" }, clean, ({ now, uv, was }) => { need(apart(uv("Small", 1), uv("Banner", 1)), "two places share one piece"); need(alike(sizeOf(uv("Banner", 1)).reduce((a, b) => Math.max(a, b) / Math.min(a, b)), 9), "Banner is drawn out"); need(now.doc.meshes.length === was.doc.meshes.length + 1 && now.doc.meshes[0].primitives[0].attributes.POSITION === now.doc.meshes.at(-1).primitives[0].attributes.POSITION, "the numbers of the two are not shared"); }),
  { name: "a place that draws the texture out is named", make: async (k) => [await k.file("banner.glb", made.banner())], expect: { verdict: "fault", finds: { stretch: 1 } } },
  { name: "baked light and pieces over each other do not go together", make: async (k) => [await k.file("banner.glb", made.banner())], set: { preset: "lightmap", stack: "halves" }, expect: { wrong: "take one of the two" } },
  looked("a fold that is sharp only where the mesh is stretched is cut there", made.tent, { preset: "lightmap" }, clean, ({ facts }) => need(facts.find((f) => f.key === "layout").vars.n === 3 && facts.some((f) => f.key === "own"), "First was cut, or Steep was not")),
  { name: "one layout for both places leaves a sharp edge uncut: it is named", make: async (k) => [await k.file("tent.glb", made.tent())], expect: { verdict: "fault", finds: { edges: 1 } } },
  looked("islands on one place are taken apart for baked light", made.stacked, { preset: "lightmap", mode: "pack", channel: 0 }, clean, ({ uv }) => need(apart(uv("One"), uv("Two")), "they still share one place")),
  looked("else they stay on one place, and that is said", made.stacked, { mode: "pack" }, clean, ({ facts }) => need(facts.find((f) => f.key === "same")?.value === 1, "it was not said")),
  { name: "a second set that a picture lies by is not taken without a word", make: async (k) => [await k.file("sleeve.glb", made.sleeve())], set: { preset: "lightmap" }, expect: { verdict: "partly", unchecked: ["stretch", "edges", "overlap", "padding", "small"] } },
  // what lies over what
  { name: "copies beside the square need a picture that repeats", make: async (k) => [await k.file("clamped.glb", made.clamped())], set: { stack: "copies" }, expect: nothing },
  looked("a body whose sides are alike but not their normals is not folded", made.tray, { stack: "halves" }, clean, ({ facts }) => need(!facts.some((f) => f.key === "folded" && f.vars.axis === "X"), "the side with the hard edge lies on the smooth one")),
  looked("copies lie over each other however they are turned, one square further", made.shield, { stack: "copies" }, clean, ({ facts, uv }) => { need(facts.find((f) => f.key === "copies")?.value === 17, "sixteen rivets are not one, or the trims are not two"); need(Math.min(...uv("rivet 9").filter((_v, i) => i % 2 === 0)) >= 1, "a copy stands in the square itself"); }),
  looked("a sheet folded at a right angle is no copy of the flat one", made.hinges, { stack: "copies" }, clean, ({ facts }) => need(!facts.some((f) => f.key === "copies") && facts.find((f) => f.key === "layout").vars.n === 3, "the folded one took the place of the flat one")),
  looked("a helmet is folded in half, along which axis is said", made.helmet, { stack: "halves" }, clean, ({ facts, uv }) => { need(facts.find((f) => f.key === "folded")?.vars.axis === "X", "it was not folded along X"); need(Math.max(...uv("helmet").filter((_v, i) => i % 2 === 0)) > 1, "the halves lie in one square"); }),
  ...["crate", "collar", "helmet", "shield", "braid"].map((n) => looked(`nothing is mirrored: ${n}`, made[n], undefined, clean, unmirrored)),
  // where it is cut
  looked("no piece goes over an edge of more than 30 degrees at which the normals part", made.crate, undefined, clean, ({ now }) => { const p = now.parts[0], N = p.attrs.NORMAL, U = p.attrs.TEXCOORD_0, at = new Map(); for (const v of p.indices) { const key = [0, 1].map((d) => U.value(v, d).toFixed(6)).join(), n = [0, 1, 2].map((c) => N.value(v, c)), was = at.get(key); need(!was || n.reduce((s, x, c) => s + x * was[c], 0) > 0.85, "a side and its chamfer hang together"); at.set(key, n); } }),
  looked("a crate with smooth normals is cut at its edges all the same", () => { const b = box([1, 1, 1]); return glb([{ name: "crate", positions: b.positions, normals: b.positions.map((v) => v * 2 / Math.sqrt(3)), indices: b.indices }]); }, undefined, clean, ({ facts }) => need(facts.find((f) => f.key === "layout").vars.n === 6, "its sides hang together")),
  looked("a belt that is half cut by a hard edge is no straight strip", made.pleat, undefined, clean, ({ facts }) => need(facts.find((f) => f.key === "cuts").value > 0.5, "the hard edge was passed over")),
  looked("a tab that narrows keeps its shape", made.tab, undefined, clean, ({ facts }) => need(facts.find((f) => f.key === "even").value < 1.01, "its end was drawn out")),
  looked("a flap that comes back over itself is cut like anything else", made.flap, undefined, clean, ({ now }) => need(now.parts[0].indices.length === 72, "triangles were lost")),
  looked("the collar's rings are opened and lie straight", made.collar, undefined, clean, ({ facts }) => need(facts.find((f) => f.key === "layout").vars.taken > 45, "they lie as rings")),
  // islands put closer
  { name: "islands are put closer, halves over each other stay so", make: async (k) => [await k.file("halves.glb", made.halves())], set: { mode: "pack", atlas: "one" }, expect: clean },
  looked("islands almost over each other are two, and both stay in the square", made.shifted, { mode: "pack" }, clean, ({ uv }) => { need(apart(uv("Front"), uv("Lining")), "Front and Lining lie over each other"); for (const n of ["Front", "Lining", "Rest"]) need(uv(n).every((v) => v >= 0 && v <= 1), `${n} stands outside`); }),
  looked("an island less than a point is named and keeps its shape", made.tabs, { mode: "pack", size: 512 }, { verdict: "look", finds: { small: 1 } }, ({ uv }) => { const [w, h] = sizeOf(uv("Pin")); need(w > 0 && alike(w, h, 0.1), `Pin became ${w} x ${h}`); }),
  { name: "an island that was drawn out stays so and is named", make: async (k) => [await k.file("drawn.glb", glb([made.plate("wide", [0, 0, 1, 1], [0.1, 0.1, 0.8, 0.1])]))], set: { mode: "pack" }, expect: { verdict: "fault", finds: { stretch: 1 } } },
  { name: "nothing to put closer: there is no layout yet", make: async (k) => [await k.file("bare.glb", glb([{ name: "bare", ...box([1, 1, 1]), uvs: undefined }]))], set: { mode: "pack" }, expect: nothing },
  { name: "a repeated texture is not put closer", make: async (k) => { const b = box([1, 1, 1]); return [await k.file("tiled.glb", glb([{ name: "wall", ...b, uvs: b.uvs.map((v) => v * 4) }]))]; }, set: { mode: "pack" }, expect: nothing },
  // files
  looked("strips and fans are cut like any triangles, a line is left and named", made.strips, { atlas: "one", channel: 1 }, clean, ({ now, facts }) => need(now.parts.filter((p) => p.attrs?.TEXCOORD_1 && p.indices.length === 6).length === 2 && facts.find((f) => f.key === "lines")?.value === 1, "one was passed over")),
  { name: "a .gltf with its numbers beside it", make: async (k) => { const b = glb([{ name: "crate", ...box([1, 1, 1]) }]), n = b.readUInt32LE(12), doc = JSON.parse(b.subarray(20, 20 + n)); doc.buffers[0].uri = "crate.bin"; await k.file("crate.bin", b.subarray(28 + n)); return [await k.file("crate.gltf", Buffer.from(JSON.stringify(doc)))]; }, expect: clean },
  { name: "not a model at all", make: async (k) => [await k.file("words.glb", Buffer.from("no model"))], expect: nothing },
  { name: "a mesh that is not there is not passed over", make: async (k) => [await k.file("crate.glb", glb([{ name: "crate", ...box([1, 1, 1]) }]))], set: { meshes: ["lid"] }, expect: { wrong: "there is no \"lid\"" } },
];

const LOOK = (finds) => ({ verdict: "look", finds });
/** Every edge of the first mesh, as both its ends. */
function every(bytes) {
  const { indices: T, attrs: { POSITION: P } } = readGLB(new Uint8Array(bytes)).parts[0];
  return Array.from(T, (v, k) => [v, T[k % 3 === 2 ? k - 2 : k + 1]].flatMap((i) => [0, 1, 2].map((c) => P.value(i, c)))).flat();
}
/** What the eye judges, and what can be said of cuts and patterns beforehand. */
const seen = [
  { name: "a cut down the front is named", make: async (k) => [await k.file("pipe.glb", made.pipe())], set: { mode: "pack" }, expect: LOOK({ sight: 1 }) },
  { name: "the same cut on a thing that looks the other way is not", make: async (k) => [await k.file("pipe.glb", made.pipe())], set: { mode: "pack", front: "-z" }, expect: clean },
  { name: "a cut at a real edge is no fault", make: async (k) => [await k.file("crate.glb", glb([{ name: "crate", ...box([1, 0.6, 0.4]) }]))], expect: clean },
  { name: "a cone laid flat meets in a herringbone at its cut", make: async (k) => [await k.file("cone.glb", made.pipe(0.1))], set: { mode: "pack", front: "-z" }, expect: LOOK({ turned: 1 }) },
  { name: "on felt a herringbone is none", make: async (k) => [await k.file("cone.glb", made.pipe(0.1))], set: { mode: "pack", front: "-z", grain: ["pipe=none"] }, expect: clean },
  looked("half a board that lies across the other half is told from one that lies askew", made.board, { mode: "pack", sight: false, turned: true }, { ...LOOK({ turned: 1 }) }, (r) => need(fact(r, "turns").vars.across === 0.5 && r.found[0].say === "turned.across", "it was not told")),
  looked("the thing is shown in squares, in stripes, in colours, and its cuts close by", made.pipe, { mode: "pack", sight: true, turned: true, shots: true, at: [0, 0.25, -0.1] }, LOOK({ sight: 1 }), (r) => need(["checker.png", "stripes.png", "pieces.png", "cuts.png"].every((n) => r.images.includes(n)) && r.found[0].shot === "cuts.png" && r.found[0].vars.no.includes("2"), "a picture is missing, or the cut has the number of the place that was asked for")),
  // what is said beforehand
  looked("left to itself the hat is cut down its front", made.hat, { sight: true, turned: false }, { verdict: "look", loose: true }, (r) => need(fact(r, "ahead").value > 0.3, `only ${fact(r, "ahead").value} m are in sight`)), // (else what follows says nothing)
  looked("a hat that is to be calm is not cut in front", made.hat, { calm: ["hat"], sight: true }, { loose: true }, (r) => need(!cutAt(r).some(([x, y, z]) => Math.abs(x) < 0.03 && y > 0.01 && y < 0.1 && z > 0), "the forehead is cut")),
  looked("nor is one that looks the other way", made.hat, { calm: ["*"], front: "-z", sight: true }, { loose: true }, (r) => need(!cutAt(r).some(([x, y, z]) => Math.abs(x) < 0.03 && y > 0.01 && y < 0.1 && z < 0), "the forehead is cut")),
  ...["along", "round"].map((way) => looked(`the pattern runs ${way} a hoop`, made.hoop, { grain: [`hoop=${way}`], turned: true }, { loose: true }, (r) => need(fact(r, "turns").vars.long < 0.3, `it turns over ${fact(r, "turns").vars.long} m`))), // (left to itself: 0.9)
  looked("the pattern of a hat goes up all round", made.hat, { grain: ["up"], stretch: { mean: 1.2 } }, { loose: true }, ({ now }) => {
    const { indices: T, attrs: { POSITION: P, TEXCOORD_0: U } } = now.parts[0];
    let all = 0, off = 0;
    for (let k = 0; k < T.length; k++) { const [a, b] = [T[k], T[k % 3 === 2 ? k - 2 : k + 1]], p = [0, 1, 2].map((c) => P.value(b, c) - P.value(a, c)), low = Math.min(P.value(a, 1), P.value(b, 1)), high = Math.max(P.value(a, 1), P.value(b, 1)); if (low < 0.005 || high > 0.1 || high - low < 0.01 || Math.abs(P.value(a, 0) * P.value(b, 2) - P.value(b, 0) * P.value(a, 2)) > 1e-6) continue; const [u, v] = [0, 1].map((d) => U.value(b, d) - U.value(a, d)); all += Math.hypot(...p); if (Math.abs(u) > Math.abs(v) * 0.25) off += Math.hypot(...p); }
    need(all > 1 && off < all * 0.05, `it leans on ${off} of ${all} m`);
  }),
  { name: "a way that is none", make: async (k) => [await k.file("pipe.glb", made.pipe())], set: { grain: ["pipe=down"] }, expect: { wrong: "the ways are up, along, round, none" } },
  // marks
  looked("an edge that is marked is cut, though it lies in front, and is not named for it", made.pipe, { sight: true }, clean, (r) => need(cutAt(r).length === 5 && cutAt(r).every(([, , z]) => z > 0), "it is cut elsewhere"), { pipe: { cut: made.upright(1) } }),
  looked("one that is not to be cut stays whole", made.hat, quiet, clean, (r) => { need(fact(r, "marked").vars.keep === 5, "the marks were not found"); need(!cutAt(r).some(([x, y, z]) => Math.abs(x) < 1e-6 && y > 0.01 && y < 0.11 && z > 0), "the forehead is cut"); }, { hat: { keep: made.forehead } }),
  looked("a pipe that may be cut nowhere is cut all the same, and that is said", made.pipe, quiet, { verdict: "fault", finds: { edges: 1 } }, undefined, { pipe: { keep: every(made.pipe()) } }),
  looked("marks in Blender's axes are refused", made.pipe, undefined, { wrong: "metres with Y up" }, undefined, { pipe: { cut: [0.3, 0.1, 0, 0.3, 0.1, 0.125] } }),
  looked("marks for a mesh that is not there", made.pipe, undefined, { wrong: "there is no \"tube\"" }, undefined, { tube: { cut: [] } }),
];

export default [...built.map((s) => ({ ...s, set: { ...quiet, ...s.set } })), ...seen];
