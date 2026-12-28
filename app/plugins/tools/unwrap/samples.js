// Models made by code: what the tool has to cut, what it has to say it cannot, and what must not be lost on the way.
import fs from "node:fs";
import { glb, box } from "../_lib/glb.js";
import { png } from "../_lib/png.js";
import { readGLB } from "../_lib/vertices.js";
import { gather } from "../uv/layout.js";
import { readModel } from "../uv/gltf.js";
import { whole } from "./open.js";
import { figures } from "./figures.js";
import { flatten } from "./surface.js";

/** A bumpy ball of n rows, slivers at its poles. */
export function ball(n, bumps = 0.2, at = [0, 0, 0]) {
  const positions = [], normals = [], uvs = [], indices = [];
  for (let j = 0; j <= n; j++) for (let i = 0; i <= n * 2; i++) {
    const a = (i / n) * Math.PI, b = (j / n) * Math.PI, d = [Math.sin(b) * Math.cos(a), Math.cos(b), Math.sin(b) * Math.sin(a)], r = 1 + bumps * Math.sin(3 * a) * Math.sin(b) ** 2;
    positions.push(...d.map((v, k) => v * r + at[k])); normals.push(...d); uvs.push(i / n / 2, j / n);
    const k = j * (n * 2 + 1) + i;
    if (i < n * 2 && j < n) indices.push(k, k + 1, k + n * 2 + 1, k + 1, k + n * 2 + 2, k + n * 2 + 1);
  }
  return { name: "ball", positions, normals, uvs, indices };
}

/** A .glb taken apart, changed and put together again; put(data, type): numbers of its own. */
function altered(bytes, change) {
  const v = new DataView(bytes.buffer, bytes.byteOffset), n = v.getUint32(12, true), doc = JSON.parse(new TextDecoder().decode(bytes.subarray(20, 20 + n))), bin = [bytes.subarray(28 + n)];
  let size = bin[0].length;
  const view = (b) => { const pad = (4 - (b.length % 4)) % 4, at = size; bin.push(b, new Uint8Array(pad)); size += b.length + pad; return doc.bufferViews.push({ buffer: 0, byteOffset: at, byteLength: b.length }) - 1; };
  const raw = (data) => view(new Uint8Array(data.buffer, data.byteOffset, data.byteLength));
  change(doc, raw, (data, type, more) => doc.accessors.push({ bufferView: raw(data), componentType: data instanceof Float32Array ? 5126 : data instanceof Uint8Array ? 5121 : 5123, count: data.length / { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 }[type], type, ...more }) - 1);
  doc.buffers[0].byteLength = size;
  const words = Buffer.from(JSON.stringify(doc)), text = Buffer.concat([words, Buffer.alloc((4 - (words.length % 4)) % 4, 32)]), head = Buffer.alloc(20), mid = Buffer.alloc(8);
  [0x46546c67, 2, 28 + text.length + size, text.length, 0x4e4f534a].forEach((x, i) => head.writeUInt32LE(x, i * 4));
  mid.writeUInt32LE(size, 0); mid.writeUInt32LE(0x004e4942, 4);
  return Buffer.concat([head, text, mid, ...bin]);
}
/** With a skin, a morph target of which only some numbers are written, colours, tangents, a second UV set and a movement. */
function rich() {
  const m = ball(12), n = m.positions.length / 3, joints = [], weights = [];
  for (let i = 0; i < n; i++) { const w = (m.positions[i * 3 + 1] + 1.3) / 2.6; joints.push(0, 1, 0, 0); weights.push(1 - w, w, 0, 0); }
  return altered(glb([{ ...m, joints, weights }], [{ name: "base", at: [0, -1, 0] }, { name: "tip", at: [0, 0, 0], parent: 0 }]), (doc, raw, put) => {
    const p = doc.meshes[0].primitives[0], some = Uint16Array.from({ length: 20 }, (_v, i) => i * 7);
    p.attributes.COLOR_0 = put(Uint8Array.from({ length: n * 4 }, (_v, i) => (i * 37) % 256), "VEC4", { normalized: true });
    p.attributes.TANGENT = put(Float32Array.from({ length: n * 4 }, (_v, i) => (i % 4 === 0 || i % 4 === 3 ? 1 : 0)), "VEC4");
    p.attributes.TEXCOORD_1 = put(Float32Array.from({ length: n * 2 }, (_v, i) => i / n / 2), "VEC2");
    doc.accessors.push({ componentType: 5126, count: n, type: "VEC3", min: [0, 0, 0], max: [1, 1, 1], sparse: { count: 20, indices: { bufferView: raw(some), componentType: 5123 }, values: { bufferView: raw(Float32Array.from({ length: 60 }, (_v, i) => i / 60)) } } });
    p.targets = [{ POSITION: doc.accessors.length - 1 }];
    doc.meshes[0].weights = [0.5]; doc.meshes[0].extras = { targetNames: ["wide"] };
    doc.animations = [{ name: "nod", channels: [{ sampler: 0, target: { node: 1, path: "rotation" } }], samplers: [{ input: put(Float32Array.of(0, 1), "SCALAR", { min: [0], max: [1] }), output: put(Float32Array.of(0, 0, 0, 1, 0.3, 0, 0, 0.95), "VEC4") }] }];
  });
}
/** With a picture on it; name: the texture transform it is shown through, if any. */
const pictured = (bytes, move) => altered(bytes, (doc, raw) => {
  doc.images = [{ name: "paint", mimeType: "image/png", bufferView: raw(new Uint8Array(png(16, 16, (x, y) => [x * 16, y * 16, 90]))) }];
  doc.textures = [{ source: 0 }];
  doc.materials[0].pbrMetallicRoughness.baseColorTexture = { index: 0, ...(move ? { extensions: { KHR_texture_transform: move } } : {}) };
  if (move) doc.extensionsUsed = ["KHR_texture_transform"];
});
/** Two halves over each other exactly in the layout, small and far from the rest of the square. */
function halves() {
  const a = box([1, 1, 1], [-1, 0, 0]), b = box([1, 1, 1], [1, 0, 0]), small = (m) => ({ ...m, uvs: m.uvs.map((v, i) => { const side = Math.floor(i / 8), k = i % 2; return 0.05 + (k ? Math.floor(side / 3) : side % 3) * 0.11 + v * 0.1; }) });
  return glb([{ name: "left", ...small(a) }, { name: "right", ...small(b) }]);
}
const good = { verdict: "clean" }, need = (ok, what) => { if (!ok) throw new Error(what); };

/** The tool's own steps on a model that has everything: nothing but the layout may change. */
async function kept(k) {
  const { run } = await import("./main.js"), { Job } = await import("../_lib/job.js"), made = {}, file = await k.file("rich.glb", rich()), io = { read: async (p) => new Uint8Array(await fs.promises.readFile(p)), text: (p) => fs.promises.readFile(p, "utf8"), toGlb: async (p) => p, write: async (n, b) => { made[n] = b; return n; } };
  const job = new Job({ files: { model: [file] }, dir: new URL(".", import.meta.url).pathname.replace(/^\/(?=[A-Za-z]:)/, ""), out: k.dir, lang: "en", settings: { checks: Object.fromEntries(Object.entries({ stretch: { mean: 1.1, skew: 2, least: 0.5 }, overlap: { least: 4 }, padding: { px: 4 }, textures: {} }).map(([id, set]) => [id, { on: true, set }])), set: { mode: "new", size: 512, atlas: "material", channel: 0, sharp: 60, stack: "none", meshes: [], materials: [], shots: false } } }, io);
  await run(job);
  const [a, b] = [readGLB((await whole(io, file)).bytes), readGLB(made["unwrapped.glb"])], [p, q] = [a.parts[0], b.parts[0]];
  need(p.indices.length === q.indices.length, "triangles were lost");
  const same = (s, t, n) => { for (let i = 0; i < p.indices.length; i++) for (let c = 0; c < s.n; c++) need(s.get(p.indices[i], c) === t.get(q.indices[i], c), `${n} changed`); };
  for (const [n, s] of Object.entries(p.attrs)) if (!["TEXCOORD_0", "TANGENT"].includes(n)) same(s, q.attrs[n], n);
  need(!q.attrs.TANGENT && job.got.facts.some((f) => f.key === "tangents"), "tangents of the old layout stay");
  same(p.targets[0].POSITION, q.targets[0].POSITION, "the morph target");
  for (const n of ["nodes", "skins", "animations", "materials"]) need(a.doc[n].length === b.doc[n].length && a.doc[n].every((x, i) => x.name === b.doc[n][i].name), `${n} changed`);
  need(b.doc.meshes[0].extras.targetNames[0] === "wide" && b.doc.meshes[0].weights[0] === 0.5, "names of the morphs were lost");
  // a quarter of a tube is laid flat without any stretch
  const P = [], T = [], U = [];
  for (let i = 0; i <= 8; i++) { const w = (i / 16) * Math.PI; P.push(Math.cos(w), Math.sin(w), 0, Math.cos(w), Math.sin(w), 2); U.push(i * i, 0, i * i, 1); if (i < 8) T.push(i * 2, i * 2 + 2, i * 2 + 1, i * 2 + 1, i * 2 + 2, i * 2 + 3); }
  const flat = Float64Array.from(U);
  flatten({ P: Float64Array.from(P), tris: Uint32Array.from(T), uv: flat }, 40);
  const wide = Math.hypot(flat[32] - flat[0], flat[33] - flat[1]);
  need(Math.abs(wide - 16 * Math.sin(Math.PI / 32)) < 0.02, `a tube's quarter came out ${wide} wide`);
  return [file];
}
/** The tool's answer after a repack is measured by "uv": here only that the two halves still share one place. */
export async function shared(bytes) { const m = await readModel({ read: async () => bytes }, "a.glb"); return figures(gather(m.parts, (p) => p.uvs[0]), 1024).over.length; }

export default [
  { name: "a crate is cut into its sides, nothing over anything", make: async (k) => [await k.file("crate.glb", glb([{ name: "crate", ...box([1, 0.6, 0.4]) }]))], expect: good },
  { name: "a bumpy ball with slivers at its poles comes out even", make: async (k) => [await k.file("ball.glb", glb([ball(24)]))], expect: good },
  { name: "bones, morphs, colours, the second set and the movement stay", make: kept, expect: good },
  { name: "so little stretch cannot be had of a ball in three tries", make: async (k) => [await k.file("ball.glb", glb([ball(8, 0)]))], set: { stretch: { skew: 1.05, least: 0 } }, expect: { verdict: "fault", finds: { stretch: true } } },
  { name: "a picture of the old layout is named", make: async (k) => [await k.file("painted.glb", pictured(glb([ball(12)]), { scale: [2, 2] }))], expect: { verdict: "look", finds: { textures: 1 } } },
  { name: "a second set leaves the first and its picture alone", make: async (k) => [await k.file("painted.glb", pictured(glb([ball(12)])))], set: { channel: 1 }, expect: good },
  { name: "islands are put closer, halves over each other stay so", make: async (k) => [await k.file("halves.glb", halves())], set: { mode: "pack", atlas: "one" }, expect: good },
  { name: "nothing to put closer: there is no layout yet", make: async (k) => [await k.file("bare.glb", glb([{ name: "bare", ...box([1, 1, 1]), uvs: undefined }]))], set: { mode: "pack" }, expect: { verdict: "partly", unchecked: ["stretch", "overlap", "padding", "textures"] } },
  { name: "a repeated texture is not put closer", make: async (k) => { const b = box([1, 1, 1]); return [await k.file("tiled.glb", glb([{ name: "wall", ...b, uvs: b.uvs.map((v) => v * 4) }]))]; }, set: { mode: "pack" }, expect: { verdict: "partly", unchecked: ["stretch", "overlap", "padding", "textures"] } },
  { name: "a .gltf with its numbers beside it", make: async (k) => { const b = glb([{ name: "crate", ...box([1, 1, 1]) }]), n = b.readUInt32LE(12), doc = JSON.parse(b.subarray(20, 20 + n)); doc.buffers[0].uri = "crate.bin"; await k.file("crate.bin", b.subarray(28 + n)); return [await k.file("crate.gltf", Buffer.from(JSON.stringify(doc)))]; }, expect: good },
  { name: "not a model at all", make: async (k) => [await k.file("words.glb", Buffer.from("no model"))], expect: { verdict: "partly", unchecked: ["stretch", "overlap", "padding", "textures"] } },
  { name: "a mesh that is not there is not passed over", make: async (k) => [await k.file("crate.glb", glb([{ name: "crate", ...box([1, 1, 1]) }]))], set: { meshes: ["lid"] }, expect: { wrong: "there is no \"lid\"" } },
];
