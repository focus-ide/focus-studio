// Models made by code for the samples: each of them has broken a layout in a way of its own.
import { glb, box } from "../_lib/glb.js";
import { png } from "../_lib/png.js";

const add = (a, b) => a.map((v, c) => v + b[c]), less = (a, b) => a.map((v, c) => v - b[c]), times = (a, k) => a.map((v) => v * k);
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], unit = (v) => { const l = Math.hypot(...v) || 1; return v.map((x) => x / l); };

/** A .glb taken apart, changed and put together again. change(doc, raw, put): raw(bytes): a new view, put(data, type, more): numbers of its own. */
export function altered(bytes, change) {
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
/** With a picture on its first material; how: what the texture is told besides, slot: "normal" or the colour. */
export const pictured = (bytes, how = {}, slot) => altered(bytes, (doc, raw) => {
  doc.images = [{ name: "paint", mimeType: "image/png", bufferView: raw(new Uint8Array(png(16, 16, (x, y) => (slot ? [128, 128, 255] : [x * 16, y * 16, 90])))) }];
  doc.textures = [{ source: 0 }];
  const m = doc.materials[0], t = { index: 0, ...how };
  if (slot) m.normalTexture = t; else m.pbrMetallicRoughness.baseColorTexture = t;
  if (how.extensions) doc.extensionsUsed = Object.keys(how.extensions);
});

/** The corners of a flat rectangle. */
const rect = (x, y, w, h) => [[x, y], [x + w, y], [x + w, y + h], [x, y + h]];
/** A flat square plate that looks to +Z; uv: where its corners lie. */
export const plate = (name, [x, y, w, h], uv) => ({ name, positions: rect(x, y, w, h).flatMap(([a, b]) => [a, b, 0]), normals: rect(0, 0, 1, 1).flatMap(() => [0, 0, 1]), ...(uv ? { uvs: rect(...uv).flat() } : {}), indices: [0, 1, 2, 0, 2, 3] });

/** Faces with corners of their own: flat(a, b, c, …) one that is shaded flat. */
function faces(name) {
  const m = { name, positions: [], normals: [], indices: [] };
  const flat = (...p) => { const first = m.positions.length / 3, n = unit(cross(less(p[1], p[0]), less(p[2], p[0]))); for (const v of p) { m.positions.push(...v); m.normals.push(...n); } for (let k = 2; k < p.length; k++) m.indices.push(first, first + k - 1, first + k); };
  return { m, flat };
}
/** A smooth mesh of corners and triangles: its normals are worked out. */
function smooth(name, at, tris) {
  const N = at.map(() => [0, 0, 0]);
  for (const [a, b, c] of tris) { const n = cross(less(at[b], at[a]), less(at[c], at[a])); for (const v of [a, b, c]) N[v] = add(N[v], n); }
  return { name, positions: at.flat(), normals: N.flatMap(unit), indices: tris.flat() };
}
/** What a line of points (r, y) makes when it goes round the axis in n steps, each step of the line with normals of its own. */
function turned(name, line, n) {
  const m = { name, positions: [], normals: [], indices: [] }, at = ([r, y], i) => [Math.sin((i / n) * 2 * Math.PI) * r, y, Math.cos((i / n) * 2 * Math.PI) * r];
  for (let k = 0; k + 1 < line.length; k++) {
    const [p, q] = [line[k], line[k + 1]], [dy, dr] = unit([q[1] - p[1], q[0] - p[0]]), first = m.positions.length / 3;
    for (let i = 0; i <= n; i++) { m.positions.push(...at(p, i % n), ...at(q, i % n)); for (let t = 0; t < 2; t++) m.normals.push(...at([dy, -dr], i % n)); }
    for (let i = 0; i < n; i++) { const a = first + i * 2; m.indices.push(a, a + 2, a + 3, a, a + 3, a + 1); }
  }
  return m;
}

/** A bumpy ball of n rows, slivers at its poles. */
export function ball(n, bumps = 0.2, size = 1) {
  const positions = [], normals = [], uvs = [], indices = [];
  for (let j = 0; j <= n; j++) for (let i = 0; i <= n * 2; i++) {
    const a = (i / n) * Math.PI, b = (j / n) * Math.PI, d = [Math.sin(b) * Math.cos(a), Math.cos(b), Math.sin(b) * Math.sin(a)], r = size * (1 + bumps * Math.sin(3 * a) * Math.sin(b) ** 2);
    positions.push(...times(d, r)); normals.push(...d); uvs.push(i / n / 2, j / n);
    const k = j * (n * 2 + 1) + i;
    if (i < n * 2 && j < n) indices.push(k, k + 1, k + n * 2 + 1, k + 1, k + n * 2 + 2, k + n * 2 + 1);
  }
  return { name: "ball", positions, normals, uvs, indices };
}

/** A smooth thing that a line of points (r, y) makes when it goes round the axis in n steps, wide: so many times wider from front to back; a point with r = 0 is one place. closed: the line ends where it began. */
function lathe(name, line, n, wide = 1, closed = false) {
  const at = [], tris = [], rows = line.map(([r, y]) => { const first = at.length; for (let i = 0; i < (r ? n : 1); i++) { const a = (i / n) * 2 * Math.PI; at.push([r * Math.sin(a), y, r * wide * Math.cos(a)]); } return (i) => first + (r ? i % n : 0); });
  rows.forEach((up, k) => {
    const low = rows[k + 1] ?? (closed ? rows[0] : undefined);
    if (low) for (let i = 0; i < n; i++) { const [a, b, c, d] = [up(i), low(i), low(i + 1), up(i + 1)]; if (b !== c) tris.push([a, b, c]); if (a !== d) tris.push([a, c, d]); }
  });
  return smooth(name, at, tris);
}
/** A hat of one piece of felt with a round crown and a brim. */
export const hat = () => glb([lathe("hat", [[0, 0.125], [0.03, 0.122], [0.055, 0.112], [0.07, 0.092], [0.078, 0.06], [0.082, 0.03], [0.085, 0.006], [0.09, 0.002], [0.115, 0.001], [0.145, 0.003], [0.17, 0.008], [0.171, 0.006], [0.17, 0.004], [0.145, 0], [0.115, -0.002], [0.085, -0.002]], 32, 1.18)]);
/** The edges of the hat's crown that run down its front, as both their ends. */
export const forehead = [[0.03, 0.122], [0.055, 0.112], [0.07, 0.092], [0.078, 0.06], [0.082, 0.03], [0.085, 0.006]].flatMap(([r, y], i, l) => (i ? [0, l[i - 1][1], l[i - 1][0] * 1.18, 0, y, r * 1.18] : []));
/** A ring as thick as a finger, that stands upright. */
export const hoop = () => altered(glb([lathe("hoop", Array.from({ length: 8 }, (_v, i) => { const a = (-i / 8) * 2 * Math.PI; return [0.1 + 0.02 * Math.cos(a), 0.02 * Math.sin(a)]; }), 40, 1, true)]), (doc) => { doc.nodes[0].rotation = [Math.SQRT1_2, 0, 0, Math.SQRT1_2]; });
/** An open pipe, a little narrower above by lean, laid as the flat piece it is, which is cut in front. */
export function pipe(lean = 0, n = 24) {
  const m = { name: "pipe", positions: [], normals: [], uvs: [], indices: [] }, sector = 2 * Math.PI * lean, far = lean ? 0.1 / lean : 0;
  for (let j = 0; j <= 4; j++) for (let i = 0; i <= n; i++) {
    const a = (i / n) * 2 * Math.PI, s = j / 8, r = 0.1 - s * lean, b = (i / n - 0.5) * sector, y = s * Math.sqrt(1 - lean * lean);
    m.positions.push(r * Math.sin(i % n ? a : 0), y, r * Math.cos(i % n ? a : 0)); m.normals.push(Math.sin(i % n ? a : 0), 0, Math.cos(i % n ? a : 0));
    m.uvs.push(...(lean ? [0.5 + (far - s) * Math.sin(b) * 0.7, 0.05 + (far - s) * Math.cos(b) * 0.7 - (far - 0.5) * Math.cos(sector / 2) * 0.7] : [0.05 + (i / n) * 0.2 * Math.PI * 1.3, 0.9 - s * 1.3]));
    const k = j * (n + 1) + i;
    if (i < n && j < 4) m.indices.push(k, k + 1, k + n + 2, k, k + n + 2, k + n + 1);
  }
  return glb([m]);
}
/** The upright edges of the pipe where it was cut (front) or across from there, as both their ends. */
export const upright = (z) => Array.from({ length: 4 }, (_v, j) => [0, j / 8, z * 0.1, 0, (j + 1) / 8, z * 0.1]).flat();
/** Two halves of a board, the grain of the second across that of the first. */
export const board = () => glb([(() => { const [a, b] = [plate("a", [0, 0, 0.5, 0.5], [0.05, 0.05, 0.4, 0.4]), plate("b", [0.5, 0, 0.5, 0.5], [0.55, 0.05, 0.4, 0.4])]; return { name: "board", positions: [...a.positions, ...b.positions], normals: [...a.normals, ...b.normals], uvs: [...a.uvs, 0.95, 0.05, 0.95, 0.45, 0.55, 0.45, 0.55, 0.05], indices: [...a.indices, ...b.indices.map((i) => i + 4)] }; })()]);

/** With a skin, a morph target of which only some numbers are written, colours, tangents, a second UV set and a movement. */
export function rich() {
  const m = ball(12), n = m.positions.length / 3, joints = [], weights = [];
  for (let i = 0; i < n; i++) { const w = (m.positions[i * 3 + 1] + 1.3) / 2.6; joints.push(0, 1, 0, 0); weights.push(1 - w, w, 0, 0); }
  return altered(glb([{ ...m, joints, weights }], [{ name: "base", at: [0, -1, 0] }, { name: "tip", at: [0, 0, 0], parent: 0 }]), (doc, raw, put) => {
    const p = doc.meshes[0].primitives[0], some = Uint16Array.from({ length: 20 }, (_v, i) => i * 7);
    p.attributes.COLOR_0 = put(Uint8Array.from({ length: n * 4 }, (_v, i) => (i * 37) % 256), "VEC4", { normalized: true });
    p.attributes.TANGENT = put(Float32Array.from({ length: n * 4 }, (_v, i) => (i % 4 === 0 || i % 4 === 3 ? 1 : 0)), "VEC4");
    p.attributes.TEXCOORD_1 = put(Float32Array.from({ length: n * 2 }, (_v, i) => i / n / 2), "VEC2");
    doc.accessors.push({ componentType: 5126, count: n, type: "VEC3", min: [0, 0, 0], max: [1, 1, 1], sparse: { count: 20, indices: { bufferView: raw(some), componentType: 5123 }, values: { bufferView: raw(Float32Array.from({ length: 60 }, (_v, i) => i / 60)) } } });
    p.targets = [{ POSITION: doc.accessors.length - 1, TEXCOORD_0: put(new Float32Array(n * 2), "VEC2") }];
    doc.meshes[0].weights = [0.5]; doc.meshes[0].extras = { targetNames: ["wide"] };
    doc.animations = [{ name: "nod", channels: [{ sampler: 0, target: { node: 1, path: "rotation" } }], samplers: [{ input: put(Float32Array.of(0, 1), "SCALAR", { min: [0], max: [1] }), output: put(Float32Array.of(0, 0, 0, 1, 0.3, 0, 0, 0.95), "VEC4") }] }];
  });
}
/** Its normal map lies by the second set, said by the texture transform; tangents and what a morph adds to them belong to that one. */
export function sleeve() {
  return altered(pictured(glb([plate("Sleeve", [0, 0, 1, 1], [0.1, 0.1, 0.6, 0.5]), plate("Rest", [0, 1.3, 0.6, 0.6], [0.67, 0.1, 0.3, 0.3])]), { texCoord: 0, extensions: { KHR_texture_transform: { texCoord: 1 } } }, "normal"), (doc, _raw, put) => {
    for (const m of doc.meshes) { const a = m.primitives[0].attributes; a.TEXCOORD_1 = put(Float32Array.from(rect(0, 0, 1, 1).flat()), "VEC2"); a.TANGENT = put(Float32Array.from({ length: 16 }, (_v, i) => (i % 4 === 0 || i % 4 === 3 ? 1 : 0)), "VEC4"); }
    doc.meshes[0].primitives[0].targets = [{ POSITION: put(Float32Array.of(0, 0, 0, -1, 1, 0, -2, 0, 0, -1, -1, 0), "VEC3", { min: [-2, -1, 0], max: [0, 1, 0] }), TANGENT: put(Float32Array.from({ length: 12 }, (_v, i) => [-1, 1, 0][i % 3]), "VEC3") }];
    doc.meshes[0].weights = [0.7];
  });
}

/** Two halves over each other exactly in the layout, small and far from the rest of the square. */
export function halves() {
  const small = (m) => ({ ...m, uvs: m.uvs.map((v, i) => { const side = Math.floor(i / 8), k = i % 2; return 0.05 + (k ? Math.floor(side / 3) : side % 3) * 0.11 + v * 0.1; }) });
  return glb([{ name: "left", ...small(box([1, 1, 1], [-1, 0, 0])) }, { name: "right", ...small(box([1, 1, 1], [1, 0, 0])) }]);
}
/** Two plates whose islands lie almost over each other, and are not the same place. */
export const shifted = () => glb([plate("Front", [0, 0, 1, 1], [0.1, 0.2, 0.5, 0.5]), plate("Lining", [1.2, 0, 1, 1], [0.14, 0.2, 0.5, 0.5]), plate("Rest", [0, 1.3, 0.6, 0.6], [0.67, 0.1, 0.3, 0.3])]);
/** A full layout and one island of it that is a fraction of a point. */
export const tabs = () => glb([...Array.from({ length: 24 }, (_v, i) => { const x = 0.125 * (i % 8), y = 0.24 * Math.floor(i / 8); return plate(`Band${i}`, [x, y, 0.1, 0.19], [x + 0.01, y + 0.01, 0.1, 0.19]); }), plate("Pin", [0, 0.84, 0.019, 0.019], [0.8, 0.89, 0.000065, 0.000065])]);
/** Plates from over half a metre to under half a millimetre, and a long thin strip. */
export function plates() {
  let y = 0.01;
  return glb([plate("Plate0", [0.01, 0.01, 0.58, 0.58]), ...[0.22, 0.102, 0.049, 0.021, 0.009, 0.0045, 0.002, 0.001, 0.00045].map((s, i) => { const p = plate(`Plate${i + 1}`, [0.6, y, s, s]); y += s + 0.015; return p; }), plate("Strip", [0, 0.75, 0.9, 0.0006])]);
}
/** One plate of 20 mm and the same 524 km away. */
export const far = () => altered(glb([plate("Here", [0, 0, 0.02, 0.02]), plate("There", [0, 0, 0.02, 0.02])]), (doc) => { doc.nodes[1].translation = [524288, 0, 0]; });

/** Two boxes of one material. */
export const pair = () => glb([{ name: "A", ...box([1, 1, 1]) }, { name: "B", ...box([1, 1, 1], [2, 0, 0]) }]);
/** Two plates of one material whose picture is shown at less than half its size. */
export const scaled = () => pictured(glb([plate("Edit", [0, 0, 1, 1], [0.02, 0.02, 0.1, 0.1]), plate("Locked", [1.2, 0, 1, 1], [0.2, 0.2, 0.6, 0.6])]), { extensions: { KHR_texture_transform: { scale: [0.45, 0.45] } } });
/** One mesh in two places, in the second nine times as wide, and one mesh more. */
export const banner = () => altered(glb([plate("Tile", [0, 0, 1, 1], [0.2, 0.2, 0.6, 0.6]), plate("Rest", [0, 1.3, 0.6, 0.6], [0.67, 0.1, 0.3, 0.3])]), (doc) => { doc.nodes[0].name = "Small"; doc.scenes[0].nodes.push(doc.nodes.push({ name: "Banner", mesh: 0, translation: [1.25, 0, 0], scale: [9, 1, 1] }) - 1); });
/** A flat sheet and the same sheet folded by a right angle: every edge as long, and no copy. */
export function hinges() {
  const at = [[0, 0, 0], [1, 0, 0], [1, 1, 0], [0, 1, 0], [2, 0, 0], [2, 1, 0], [3, 0, 0], [4, 0, 0], [4, 1, 0], [3, 1, 0], [4, 0, 1], [4, 1, 1]], one = [0, 1, 2, 0, 2, 3, 1, 4, 5, 1, 5, 2];
  return glb([{ name: "Hinges", positions: at.flat(), indices: [...one, ...one.map((v) => v + 6)] }]);
}
/** Four-cornered faces of these corners, one corner for each place (and normal, if they have one): cells: [[p, p, p, p], …], p: [x, y, z] or [place, normal]. */
function net(name, cells) {
  const at = new Map(), positions = [], normals = [], indices = [];
  for (const cell of cells) { const [a, b, c, d] = cell.map((p) => { const [q, n] = Array.isArray(p[0]) ? p : [p], key = [q, n].join(";"); if (!at.has(key)) { at.set(key, at.size); positions.push(...q); if (n) normals.push(...n); } return at.get(key); }); indices.push(a, b, c, a, c, d); }
  return { name, positions, ...(normals.length ? { normals } : {}), indices };
}
const CELL = [[0, 0], [1, 0], [1, 1], [0, 1]], cells = (w, h, at) => Array.from({ length: w * h }, (_v, k) => CELL.map(([i, j]) => at((k % w) + i, Math.floor(k / w) + j, k % w)));
/** A sheet with a fold of 14 degrees, and the same mesh once more, eight times as deep: there the fold is a right angle. */
export const tent = () => altered(glb([net("tent", cells(2, 1, (x, y) => [x, y, x === 1 ? 0.125 : 0]))]), (doc) => { doc.nodes[0].name = "First"; doc.scenes[0].nodes.push(doc.nodes.push({ name: "Steep", mesh: 0, scale: [1, 1, 8], translation: [3, 0, 0] }) - 1); });
/** A long sheet of two rows bent by 40 degrees: in the upper row its normals part at the bend, in the lower one they do not. */
export function pleat() {
  const t = (40 * Math.PI) / 180;
  return glb([net("pleat", cells(8, 2, (x, y, i) => { const a = x === 2 && y < 2 ? t / 2 : i >= 2 ? t : 0; return [[Math.min(x, 2) + Math.max(0, x - 2) * Math.cos(t), y * 0.55, Math.max(0, x - 2) * Math.sin(t)], [-Math.sin(a), 0, Math.cos(a)]]; }))]);
}
/** A tray alike on both sides, its rims bent up by 40 degrees: on the left the normals part at the bend, on the right they do not. */
export function tray() {
  const t = (40 * Math.PI) / 180;
  return glb([net("tray", cells(8, 2, (x, y, i) => { const u = x - 4, side = Math.sign(u), far = Math.max(0, Math.abs(u) - 2), a = u === 2 ? t / 2 : i < 2 || i > 5 ? t : 0; return [[side * (Math.min(2, Math.abs(u)) + far * Math.cos(t)), y * 0.55, far * Math.sin(t)], [-side * Math.sin(a), 0, Math.cos(a)]]; }))]);
}
/** A flat tab of 160 faces, five metres by one, the last of which narrows to a fifth. */
export const tab = () => glb([net("tab", cells(160, 1, (x, y) => [x / 32, y * (x === 160 ? 0.2 : 1), 0]))]);
/** A panel with a flap bent back over it: as a net two faces of it have one place, and another place is empty. */
export function flap() {
  const t = (35 * Math.PI) / 180, at = (up) => (x, y) => (up ? [2 - (2 - x) * Math.cos(t), y, (2 - x) * Math.sin(t)] : [x, y, 0]);
  return glb([net("flap", [...[[0, 0], [1, 0], [2, 0], [3, 0], [2, 1], [3, 1], [2, 2], [3, 2]].map((c) => [c, false]), ...[[1, 2], [0, 2], [0, 1], [0, 0]].map((c) => [c, true])].map(([[x, y], up]) => CELL.map(([i, j]) => at(up)(x + i, y + j))))]);
}
/** Two plates that take the very same place of the texture. */
export const stacked = () => glb([plate("One", [0, 0, 1, 1], [0, 0, 1, 1]), plate("Two", [1.3, 0, 1, 1], [0, 0, 1, 1])]);
/** The shield with a picture that does not repeat to the sides. */
export const clamped = () => altered(pictured(shield()), (doc) => { doc.samplers = [{ wrapS: 33071, wrapT: 10497 }]; doc.textures[0].sampler = 0; });
/** A closed fluted ring whose tube is twisted twice. */
export function braid(n = 64, k = 16) {
  const at = [], tris = [];
  for (let i = 0; i < n; i++) for (let j = 0; j < k; j++) {
    const a = (i / n) * 2 * Math.PI, b = (j / k) * 2 * Math.PI, x = 0.26 * Math.cos(b) * (1 + 0.15 * Math.sin(8 * a)), y = 0.09 * Math.sin(b), r = 0.8 + x * Math.cos(2 * a) - y * Math.sin(2 * a);
    at.push([r * Math.cos(a), r * Math.sin(a), x * Math.sin(2 * a) + y * Math.cos(2 * a) + 0.11 * Math.sin(4 * a)]);
    const p = i * k, q = ((i + 1) % n) * k, h = (j + 1) % k;
    tris.push([p + j, q + j, q + h], [p + j, q + h, p + h]);
  }
  return glb([smooth("Braid", at, tris)]);
}
/** A plate as a strip of triangles and one as a fan, and a line. */
export const strips = () => altered(glb([plate("Strip", [0, 0, 1, 1]), plate("Fan", [2, 0, 1, 1]), plate("Line", [4, 0, 1, 1])]), (doc, _raw, put) => {
  [[5, [0, 1, 3, 2]], [6, [0, 1, 2, 3]], [3, [0, 1, 2, 3]]].forEach(([mode, order], i) => Object.assign(doc.meshes[i].primitives[0], { mode, indices: put(Uint16Array.from(order), "SCALAR") }));
});

/** A crate with chamfers of 45 degrees, a niche in its front and a handle. */
export function crate() {
  const { m, flat } = faces("crate"), [W, H, D, B] = [0.275, 0.18, 0.19, 0.045], line = [[W - B, D], [W, D - B], [W, B - D], [W - B, -D], [B - W, -D], [-W, B - D], [-W, D - B], [B - W, D]], rings = [[-H, 0.88], [B - H, 1], [H - B, 1], [H, 0.88]].map(([y, s]) => line.map(([x, z]) => [x * s, y, z * s]));
  for (let r = 0; r < 3; r++) for (let i = 0; i < 8; i++) {
    const four = [rings[r][i], rings[r][(i + 1) % 8], rings[r + 1][(i + 1) % 8], rings[r + 1][i]];
    if (r !== 1 || i !== 7) { flat(...four); continue; }
    const rim = four.map(([x, y, z]) => [x * 0.78, y * 0.78, z]), deep = rim.map(([x, y, z]) => [x, y, z - 0.035]);
    for (let k = 0; k < 4; k++) { const n = (k + 1) % 4; flat(four[k], four[n], rim[n], rim[k]); flat(rim[k], rim[n], deep[n], deep[k]); }
    flat(...deep);
  }
  flat(...rings[3]); flat(...[...rings[0]].reverse());
  for (const [size, at] of [[[0.03, 0.055, 0.035], [-0.11, H + 0.025, 0]], [[0.03, 0.055, 0.035], [0.11, H + 0.025, 0]], [[0.25, 0.025, 0.035], [0, H + 0.06, 0]]]) { const b = box(size, at), first = m.positions.length / 3; m.positions.push(...b.positions); m.normals.push(...b.normals); m.indices.push(...b.indices.map((v) => v + first)); }
  return glb([m]);
}
/** A cone-like collar with a raised rim above and below, closed all round. */
export const collar = () => { const line = [[0.215, -0.09], [0.228, -0.085], [0.228, -0.065], [0.212, -0.058], [0.195, 0], [0.18, 0.058], [0.194, 0.065], [0.194, 0.085], [0.178, 0.09], [0.158, 0.085], [0.172, 0], [0.192, -0.085]]; return glb([turned("collar", [...line, line[0]], 48)]); };
/** A helmet alike left and right, with a dent for the face, a crest and an edge turned in. */
export function helmet() {
  const rings = 22, n = 36, at = [[0, 0.207, 0]], tris = [], place = (r, i) => (r === 0 ? 0 : 1 + (r - 1) * n + (i % n));
  for (let r = 1; r <= rings; r++) for (let i = 0; i < n; i++) {
    const t = r / rings, a = t * Math.PI * 0.68, b = (i / n) * 2 * Math.PI, out = 1 + 0.12 * Math.max(0, (t - 0.7) / 0.3) ** 2, front = Math.max(0, Math.cos(b)), dent = t > 0.42 && t < 0.78 && front > 0.65 ? 0.028 * Math.sin(((t - 0.42) / 0.36) * Math.PI) * ((front - 0.65) / 0.35) ** 1.4 : 0, x = Math.sin(a) * Math.sin(b) * 0.145 * out;
    at.push([x, Math.cos(a) * 0.175 + 0.032 * Math.exp(-((x / 0.018) ** 2)) * Math.max(0, 1 - Math.abs(t - 0.32) * 2.2), Math.sin(a) * Math.cos(b) * 0.17 * out - dent]);
  }
  for (let r = 0; r < rings; r++) for (let i = 0; i < n; i++) { const [a, b, c, d] = [place(r, i), place(r + 1, i), place(r + 1, i + 1), place(r, i + 1)]; tris.push([a, b, c]); if (r) tris.push([a, c, d]); }
  const rim = at.slice(-n).flatMap(([x, y, z]) => [[x, y, z], [x * 0.9, y, z * 0.9], [x * 0.9, y + 0.04, z * 0.9]]), turn = [];
  for (let i = 0; i < n; i++) for (const k of [0, 1]) { const a = i * 3 + k, b = ((i + 1) % n) * 3 + k; turn.push([a, a + 1, b + 1], [a, b + 1, b]); }
  return glb([smooth("helmet", at, tris), smooth("edge", rim, turn)]);
}
/** A curved shield with four trims along its sides and sixteen rivets that all look their own way. */
export function shield() {
  const list = [], bend = (x, y, z = 0) => { const a = x / 0.55; return [Math.sin(a) * (0.55 + z), y, Math.cos(a) * (0.55 + z) - 0.55]; };
  const sheet = (name, x0, x1, y0, y1, nx, ny, z) => { const at = [], tris = []; for (let j = 0; j <= ny; j++) for (let i = 0; i <= nx; i++) { at.push(bend(x0 + ((x1 - x0) * i) / nx, y0 + ((y1 - y0) * j) / ny, z)); if (i < nx && j < ny) { const k = j * (nx + 1) + i; tris.push([k, k + 1, k + nx + 2], [k, k + nx + 2, k + nx + 1]); } } list.push(smooth(name, at, tris)); };
  sheet("front", -0.28, 0.28, -0.36, 0.36, 24, 24, 0);
  sheet("trim top", -0.28, 0.28, 0.33, 0.36, 24, 1, 0.01); sheet("trim bottom", -0.28, 0.28, -0.36, -0.33, 24, 1, 0.01); sheet("trim left", -0.28, -0.25, -0.33, 0.33, 2, 24, 0.01); sheet("trim right", 0.25, 0.28, -0.33, 0.33, 2, 24, 0.01);
  for (let k = 0; k < 16; k++) {
    const x = k < 8 ? -0.265 : 0.265, o = bend(x, ((k % 8) / 7 - 0.5) * 0.6, 0.01), at = [], tris = [], c = Math.cos(x / 0.55), s = Math.sin(x / 0.55); // (each stands square to the shield and is turned about itself)
    for (let r = 0; r <= 3; r++) for (let i = 0; i < 8; i++) { const a = (r / 3) * (Math.PI / 2), b = (i / 8) * 2 * Math.PI + k * 0.7, [u, v, w] = [Math.sin(a) * Math.cos(b) * 0.01, Math.sin(a) * Math.sin(b) * 0.01, Math.cos(a) * 0.01]; if (r || !i) at.push(add(o, [c * u + s * w, v, c * w - s * u])); }
    const p = (r, i) => (r === 0 ? 0 : 1 + (r - 1) * 8 + (i % 8));
    for (let r = 0; r < 3; r++) for (let i = 0; i < 8; i++) { tris.push([p(r, i), p(r + 1, i), p(r + 1, i + 1)]); if (r) tris.push([p(r, i), p(r + 1, i + 1), p(r, i + 1)]); }
    list.push(smooth(`rivet ${k + 1}`, at, tris));
  }
  return glb(list);
}
