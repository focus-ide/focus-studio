// Models and textures with a known fault put into them, and good ones that look like a fault and must pass. All made by code.
import { png } from "../_lib/png.js";

// ---------- pictures ----------

function random(seed) {
  return () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const clamp = (v) => Math.max(0, Math.min(255, Math.round(v)));

/** Noise with detail at every scale: what a real texture has. */
function grain(n, seed = 1) {
  const r = random(seed), v = Float32Array.from({ length: n * n }, () => r());
  return (x, y) => v[((y % n) + n) % n * n + (((x % n) + n) % n)];
}
const noisy = (n, seed = 1, base = [120, 110, 90]) => { const g = grain(n, seed); return (x, y) => base.map((c, k) => clamp(c + (g(x + k * 7, y + k * 3) - 0.5) * 120)); };

/** Soft round spots, nothing finer than about 8 points: what a smooth upscale leaves. grainy: fine real grain on top; toon: the spots flat and sharp. */
function spots(n, { grainy = 0, toon = false } = {}) {
  const r = random(7), list = Array.from({ length: 30 }, () => [r() * n, r() * n, 8 + r() * 24, r() - 0.5]), g = grain(n, 2);
  return (x, y) => {
    const v = toon ? list.reduce((s, [cx, cy, rad, a]) => (Math.hypot(x - cx, y - cy) < rad ? a + 0.5 : s), 0.3)
      : 0.5 + list.reduce((s, [cx, cy, rad, a]) => s + a * Math.exp(-((x - cx) ** 2 + (y - cy) ** 2) / (2 * rad * rad)), 0);
    const c = clamp(v * 200 + (g(x, y) - 0.5) * grainy);
    return [c, clamp(c * 0.8), clamp(c * 0.6)];
  };
}
/** A picture made smaller and blown up again by repeating points. */
const blocky = (n, by) => { const small = noisy(n / by, 5); return (x, y) => small(Math.floor(x / by), Math.floor(y / by)); };

/** A tangent-space normal map of round bumps; green up (OpenGL) or down (DirectX); through sRGB by mistake if asked. */
function bumps(n, down = false, srgb = false) {
  const spots = [[0.3, 0.3], [0.7, 0.35], [0.45, 0.72], [0.8, 0.8], [0.15, 0.75]].map(([x, y]) => [x * n, y * n]), s = n / 12;
  const enc = (c) => (c <= 0.0031308 ? c * 12.92 : 1.055 * c ** (1 / 2.4) - 0.055);
  return (x, y) => {
    let hx = 0, hr = 0;
    for (const [cx, cy] of spots) { const dx = x + 0.5 - cx, dy = y + 0.5 - cy, e = s * Math.exp(-(dx * dx + dy * dy) / (2 * s * s)); hx += (-dx / (s * s)) * e; hr += (-dy / (s * s)) * e; }
    const v = [-hx, down ? -hr : hr, 1], len = Math.hypot(...v);
    return v.map((c) => { const u = (c / len + 1) / 2; return clamp((srgb ? enc(u) : u) * 255); });
  };
}
const stripes = (n) => (x) => { const hx = Math.cos((x / n) * Math.PI * 8) * 0.5, len = Math.hypot(hx, 1); return [clamp((-hx / len + 1) * 127.5), 128, clamp((1 / len + 1) * 127.5)]; };

/** A leaf: a green disc, and under its transparent surroundings the colour given (white is dirt, green is bled). */
const leaf = (n, under) => { const g = grain(n, 3); return (x, y) => (Math.hypot(x + 0.5 - n / 2, y + 0.5 - n / 2) < n * 0.32 ? [clamp(40 + g(x, y) * 16), clamp(140 + g(y, x) * 16), 50, 255] : [...under, 0]); };

// ---------- models ----------

/** A quad facing +Z: corners at x0..x1, y0..y1, depth z; its UVs from the rect [u0, v0, u1, v1] (v down, as glTF). */
function quad([x0, y0, x1, y1], z, [u0, v0, u1, v1]) {
  return { positions: [x0, y0, z, x1, y0, z, x1, y1, z, x0, y1, z], uvs: [u0, v1, u1, v1, u1, v0, u0, v0], indices: [0, 1, 2, 0, 2, 3] };
}

/** Six faces of a cube, each a quad turned to its side; rects: the UV rect of each face. */
function cube(rects) {
  const turn = [(p) => p, (p) => [-p[0], p[1], -p[2]], (p) => [p[2], p[1], -p[0]], (p) => [-p[2], p[1], p[0]], (p) => [p[0], p[2], -p[1]], (p) => [p[0], -p[2], p[1]]];
  return rects.map((r, f) => {
    const q = quad([-0.5, -0.5, 0.5, 0.5], 0.5, r), pos = [];
    for (let k = 0; k < 12; k += 3) pos.push(...turn[f]([q.positions[k], q.positions[k + 1], q.positions[k + 2]]));
    return { ...q, positions: pos, name: `face${f}` };
  });
}
/** The UV rects of a 3×3 grid, a margin round each. */
const cells = (m = 0.04) => [0, 1, 2, 3, 4, 5].map((k) => { const cx = k % 3, cy = Math.floor(k / 3); return [cx / 3 + m, cy / 3 + m, (cx + 1) / 3 - m, (cy + 1) / 3 - m]; });

/** A GLB with parts, materials and their textures inside. material: { alpha, base, normal, orm, wrap } where base... are picture indices. */
export function glbOf(parts, materials = [], pictures = []) {
  const bins = [], views = [], accessors = [];
  let size = 0;
  const put = (bytes, target) => { const pad = (4 - (bytes.length % 4)) % 4; views.push({ buffer: 0, byteOffset: size, byteLength: bytes.length, ...(target ? { target } : {}) }); bins.push(bytes, Buffer.alloc(pad)); size += bytes.length + pad; return views.length - 1; };
  const acc = (arr, type, n, comp, target, range) => {
    const data = comp === 5126 ? new Float32Array(arr) : new Uint32Array(arr);
    accessors.push({ bufferView: put(Buffer.from(data.buffer), target), componentType: comp, count: arr.length / n, type, ...(range ? { min: [0, 1, 2].map((k) => Math.min(...arr.filter((_v, i) => i % 3 === k))), max: [0, 1, 2].map((k) => Math.max(...arr.filter((_v, i) => i % 3 === k))) } : {}) });
    return accessors.length - 1;
  };
  const json = { asset: { version: "2.0", generator: "Focus samples" }, scene: 0, scenes: [{ nodes: [] }], nodes: [], meshes: [], materials: [], textures: [], images: [], samplers: [] };
  pictures.forEach((p) => json.images.push(p.uri ? { uri: p.uri } : { bufferView: put(p), mimeType: "image/png" }));
  const tex = (image, [wrapS, wrapT]) => { json.samplers.push({ wrapS, wrapT }); json.textures.push({ source: image, sampler: json.samplers.length - 1 }); return { index: json.textures.length - 1 }; };
  for (const m of materials) {
    const wrap = [m.wrapS ?? m.wrap ?? 10497, m.wrapT ?? m.wrap ?? 10497], out = { pbrMetallicRoughness: { metallicFactor: 0 }, alphaMode: m.alpha ?? "OPAQUE" };
    if (m.base !== undefined) out.pbrMetallicRoughness.baseColorTexture = tex(m.base, wrap);
    if (m.orm !== undefined) out.pbrMetallicRoughness.metallicRoughnessTexture = tex(m.orm, wrap);
    if (m.normal !== undefined) out.normalTexture = tex(m.normal, wrap);
    json.materials.push(out);
  }
  parts.forEach((p, i) => {
    const attributes = { POSITION: acc(p.positions, "VEC3", 3, 5126, 34962, true) };
    if (p.uvs && p.sparse) {  // every value only through sparse, no base to read: as some exporters write
      const n = p.uvs.length / 2;
      accessors.push({ componentType: 5126, count: n, type: "VEC2", sparse: { count: n, indices: { bufferView: put(Buffer.from(Uint32Array.from({ length: n }, (_v, k) => k).buffer)), componentType: 5125 }, values: { bufferView: put(Buffer.from(new Float32Array(p.uvs).buffer)) } } });
      attributes.TEXCOORD_0 = accessors.length - 1;
    } else if (p.uvs) attributes.TEXCOORD_0 = acc(p.uvs, "VEC2", 2, 5126, 34962);
    json.meshes.push({ primitives: [{ attributes, indices: acc(p.indices, "SCALAR", 1, 5125, 34963), ...(materials.length ? { material: p.material ?? 0 } : {}) }] });
    json.nodes.push({ name: p.name ?? `part${i}`, mesh: i });
    json.scenes[0].nodes.push(i);
  });
  for (const k of ["materials", "textures", "images", "samplers"]) if (!json[k].length) delete json[k];
  Object.assign(json, { buffers: [{ byteLength: size }], bufferViews: views, accessors });
  const text = Buffer.from(JSON.stringify(json)), words = Buffer.concat([text, Buffer.alloc((4 - (text.length % 4)) % 4, 32)]), bin = Buffer.concat(bins);
  const chunk = (type, b) => { const h = Buffer.alloc(8); h.writeUInt32LE(b.length, 0); h.writeUInt32LE(type, 4); return Buffer.concat([h, b]); };
  const body = Buffer.concat([chunk(0x4e4f534a, words), chunk(0x004e4942, bin)]), head = Buffer.alloc(12);
  head.writeUInt32LE(0x46546c67, 0); head.writeUInt32LE(2, 4); head.writeUInt32LE(12 + body.length, 8);
  return Buffer.concat([head, body]);
}

/** A tube round the Y axis, laid once round the whole width of the texture: its seam meets itself across the repeat. */
function tube(around = 48) {
  const positions = [], uvs = [], indices = [], r = 0.5, h = 2.5, v0 = 0.5 - h / (2 * Math.PI * r) / 2;
  for (let j = 0; j < 2; j++) for (let i = 0; i <= around; i++) {
    const a = (i / around) * Math.PI * 2;
    positions.push(r * Math.cos(a), j * h, r * Math.sin(a)); uvs.push(i / around, j ? v0 : 1 - v0);
  }
  for (let i = 0; i < around; i++) { const a = i, b = i + around + 1; indices.push(a, b, a + 1, a + 1, b, b + 1); }
  return [{ positions, uvs, indices, name: "tube" }];
}

const N = 256, clean = () => png(N, N, noisy(N));
const model = (parts, materials, pictures) => async (kit) => [await kit.file("model.glb", glbOf(parts, materials, pictures))];
const textured = (parts, picture = clean, extra = {}) => model(parts, [{ base: 0, ...extra }], [picture()]);
const withRect = (k, r) => cells().map((c, i) => (i === k ? r : c));
const squeezed = (() => { const [u0, v0, u1] = cells()[0]; return [u0, v0, u1, v0 + (u1 - u0) / 4]; })();
const small = (by) => { const [u0, v0, u1, v1] = cells()[0]; return [u0, v0, u0 + (u1 - u0) / by, v0 + (v1 - v0) / by]; };
const shifted = (() => { const [u0, v0, u1, v1] = cells()[0], w = (u1 - u0) / 2; return [u0 + w, v0, u1 + w, v1]; })();
const px = (k) => k / N;
const apart = (gap) => [{ ...quad([-1, -0.5, 0, 0.5], 0, [px(26), px(60), px(128), px(162)]), name: "a" }, { ...quad([0.2, -0.5, 1.2, 0.5], 0, [px(128 + gap), px(60), px(230 + gap), px(162)]), name: "b" }];
const mirrored = () => { const l = quad([-1, -0.5, 0, 0.5], 0, [0.1, 0.1, 0.9, 0.9]), r = quad([0, -0.5, 1, 0.5], 0, [0.1, 0.1, 0.9, 0.9]); r.uvs = [0.9, 0.9, 0.1, 0.9, 0.1, 0.1, 0.9, 0.1]; return [{ ...l, name: "left" }, { ...r, name: "right" }]; };
const stacked = () => [{ ...quad([-1, -0.2, -0.6, 0.2], 0, [0.1, 0.1, 0.5, 0.5]), name: "bolt1" }, { ...quad([0.6, -0.2, 1, 0.2], 0, [0.1, 0.1, 0.5, 0.5]), name: "bolt2" }];
const plank = () => [{ ...quad([-1, -0.25, 1, 0.25], 0, [0.1, 0.4, 0.9, 0.6]), name: "plank" }];
const floor = () => [{ ...quad([-1, -1, 1, 1], 0, [0, 0, 4, 4]), name: "floor" }];
const sheetOf = () => [{ ...quad([-0.5, -0.5, 0.5, 0.5], 0, [0.05, 0.05, 0.95, 0.95]), name: "sheet" }];
const orm = (metal) => () => { const g = grain(N, 9); return png(N, N, (x, y) => [255, clamp(80 + g(x, y) * 150), metal ? clamp(g(y, x) * 255) : 0]); };
const seam = () => { const g = grain(N, 4); return png(N, N, (x, y) => [clamp(40 + (x / N) * 180 + g(x, y) * 20), 90, 90]); };
const seamless = () => { const g = grain(N, 4); return png(N, N, (x, y) => [clamp(120 + 40 * Math.sin((x / N) * Math.PI * 6) + 30 * Math.cos((y / N) * Math.PI * 4) + g(x, y) * 30), 90, 90]); };
const normalModel = (pic) => model(sheetOf(), [{ normal: 0 }], [pic]);
/** Two halves of a board in one mesh, cut apart in the layout; across: the second one lies on its side there. */
const halves = (across) => { const l = quad([-1, 0, 0, 1], 0, [0.05, 0.05, 0.45, 0.45]), r = quad([0, 0, 1, 1], 0, [0.55, 0.05, 0.95, 0.45]); return [{ name: "board", positions: [...l.positions, ...r.positions], uvs: [...l.uvs, ...(across ? [0.95, 0.45, 0.95, 0.05, 0.55, 0.05, 0.55, 0.45] : r.uvs)], indices: [...l.indices, ...r.indices.map((i) => i + 4)] }]; };
/** The same halves, and where the eyes of the one who uses them are. */
const seenBy = (eye) => async (kit) => [...(await textured(halves())(kit)), await kit.file("seen.json", JSON.stringify({ eye, look: [0, 500, 0], side: "left", why: "held in the hand" }))];
const one = (name, make, expect, set) => ({ name, make, ...(set ? { set } : {}), expect });
const CLAMP = 33071;
/** A strip repeated along u only: its texture meets itself left to right (or not), its top and bottom differ. */
const strip = (meets) => () => { const g = grain(N, 6); return png(N, N, (x, y) => [clamp((meets ? 120 + 50 * Math.sin((x / N) * Math.PI * 4) : 40 + (x / N) * 180) + g(x, y) * 20), clamp(40 + (y / N) * 160), 90]); };
const band = () => [{ ...quad([-2, -0.25, 2, 0.25], 0, [0, 0.2, 4, 0.7]), name: "band" }];
/** A normal map that leans more and more across x: its left and right edges do not meet. */
const leaning = () => png(128, 128, (x) => { const nx = (x / 128 - 0.5) * 0.8, len = Math.hypot(nx, 1); return [clamp((-nx / len + 1) * 127.5), 128, clamp((1 / len + 1) * 127.5)]; });
/** Two islands one above the other on a texture four times wider than high, gap texels apart in v. */
const wide = (gap) => { const H = 64, a = [0.1, 0.1, 0.9, 0.45], b = [0.1, 0.45 + gap / H, 0.9, 0.9], h = (r) => 2 * ((r[3] - r[1]) * H) / ((r[2] - r[0]) * 256);
  return [{ ...quad([-1, 0, 1, h(a)], 0, a), name: "a" }, { ...quad([-1, -0.5 - h(b), 1, -0.5], 0, b), name: "b" }]; };
const sky = () => { const g = grain(N, 8); return png(N, N, (x, y) => [clamp(120 + (g(x, y) - 0.5) * 30), clamp(130 + (g(y, x) - 0.5) * 30), clamp(210 - (y / N) * 30)]); };
/** Green-up bumps in the middle of a large map, black round them where no island lies. */
const bigBumps = () => { const n = 1100, inner = bumps(n); return png(n, n, (x, y) => (Math.hypot(x - n / 2, y - n / 2) < n * 0.42 ? inner(x, y) : [0, 0, 0])); };
/** Bumps on 70 % of a map, the rest a neutral grey fill. */
const greyFilled = () => { const inner = bumps(128); return png(128, 128, (x, y) => (x < 90 ? inner(x, y) : [128, 128, 128])); };

export default [
  one("a cube laid out well", textured(cube(cells())), { verdict: "clean" }),
  one("a face drawn out four times one way", textured(cube(withRect(0, squeezed))), { verdict: "fault", finds: { stretch: 1 } }),
  one("a long plank laid out evenly", textured(plank()), { verdict: "clean" }),
  one("a face with eight times fewer texels", textured(cube(withRect(0, small(8)))), { verdict: "look", finds: { density: 1 } }),
  one("a face with half the texels", textured(cube(withRect(0, small(2)))), { verdict: "clean" }),
  one("two faces sharing part of the texture", textured(cube(withRect(1, shifted))), { verdict: "fault", finds: { overlap: 1 } }),
  one("the same overlap, the check off", textured(cube(withRect(1, shifted))), { verdict: "clean" }, { overlap: false }),
  one("two halves mirrored onto one place", textured(mirrored()), { verdict: "clean" }),
  one("a crate whose every side shows the whole picture", textured(cube(Array(6).fill([0.05, 0.05, 0.95, 0.95]))), { verdict: "clean" }),
  one("two bolts stacked on one place", textured(stacked()), { verdict: "clean" }),
  one("a patch laid by chance over two mirrored halves", textured([...mirrored(), { ...quad([-0.5, 0.7, 0.5, 1.2], 0, [0.5, 0.45, 0.95, 0.7]), name: "patch" }]), { verdict: "fault", finds: { overlap: 1 } }),
  one("islands one texel apart in v on a texture four times wider", textured(wide(1), () => png(256, 64, noisy(256))), { verdict: "fault", finds: { padding: 1 } }),
  one("islands eight texels apart in v on the same texture", textured(wide(8), () => png(256, 64, noisy(256))), { verdict: "clean" }),
  one("a part with no UV beside one laid out", model([cube(cells())[0], { ...cube(cells())[1], uvs: undefined }], [{ base: 0 }], [clean()]), { verdict: "partly" }),
  one("UVs given only through sparse values", model(cube(cells()).map((f) => ({ ...f, sparse: true })), [{ base: 0 }], [clean()]), { verdict: "clean" }),
  one("islands one point apart", textured(apart(1)), { verdict: "fault", finds: { padding: 1 } }),
  one("islands eight points apart", textured(apart(8)), { verdict: "clean" }),
  one("a plank touching the edge of a repeating texture", textured([{ ...quad([-1, -0.25, 1, 0.25], 0, [0, 0.4, 0.8, 0.6]), name: "plank" }]), { verdict: "fault", finds: { padding: 1 } }),
  one("a tube laid round the whole width, its seam across the repeat", textured(tube()), { verdict: "clean" }),
  one("the same eight points, shown at 64", textured(apart(8)), { verdict: "fault", finds: { padding: 1 } }, { size: 64 }),
  one("a cut in sight, nobody asked", textured(halves()), { verdict: "clean" }),
  one("a cut in sight", textured(halves()), { verdict: "look", finds: { sight: 1 } }, { preset: "cuts" }),
  one("the same cut on a thing that looks the other way", textured(halves()), { verdict: "clean" }, { preset: "cuts", front: "-z" }),
  one("the same cut on a thing that its user sees from behind", seenBy([300, 900, -2000]), { verdict: "clean" }, { preset: "cuts" }),
  one("... and in front of their eyes, whatever its left", seenBy([-900, 900, 2000]), { verdict: "look", finds: { sight: 1 } }, { preset: "cuts" }),
  one("the side said in the call is stronger than the file", seenBy([300, 900, -2000]), { verdict: "look", finds: { sight: 1 } }, { preset: "cuts", front: "+z" }),
  one("a cut at which the pattern turns by a right angle", textured(halves(true)), { verdict: "look", finds: { sight: 1, turned: 1 } }, { preset: "cuts" }),
  one("metal flat in its channel", model(cube(cells()), [{ base: 0, orm: 1 }], [clean(), orm(false)()]), { verdict: "look", finds: { channels: 1 } }),
  one("roughness and metal both drawn", model(cube(cells()), [{ base: 0, orm: 1 }], [clean(), orm(true)()]), { verdict: "clean" }),
  one("a blending material whose alpha is all opaque", textured(cube(cells()), clean, { alpha: "BLEND" }), { verdict: "look", finds: { channels: 1 } }),
  one("a normal map, green up", normalModel(png(128, 128, bumps(128))), { verdict: "clean" }),
  one("a normal map, green down", normalModel(png(128, 128, bumps(128, true))), { verdict: "fault", finds: { green: 1 } }),
  one("green down, for an engine that reads it so", normalModel(png(128, 128, bumps(128, true))), { verdict: "clean" }, { preset: "unreal" }),
  one("a normal map of stripes only", normalModel(png(128, 128, stripes(128))), { verdict: "partly", unchecked: ["green"] }),
  one("a large normal map, black round the islands", normalModel(bigBumps()), { verdict: "clean" }),
  one("a normal map with a grey fill round the islands", normalModel(greyFilled()), { verdict: "clean" }),
  one("a blue sky picture alone, no normal map", async (kit) => [await kit.file("sky.png", sky())], { verdict: "partly", unchecked: ["stretch"] }),
  one("a normal map gone through sRGB", normalModel(png(128, 128, bumps(128, false, true))), { verdict: "fault", finds: { space: 1 } }, { green: false }),
  one("a leaf, white under its transparency", textured(sheetOf(), () => png(64, 64, leaf(64, [255, 255, 255])), { alpha: "MASK" }), { verdict: "fault", finds: { edge: 1 } }),
  one("a leaf, green bled under its transparency", textured(sheetOf(), () => png(64, 64, leaf(64, [40, 140, 50])), { alpha: "MASK" }), { verdict: "clean" }),
  one("a leaf picture alone, white under it", async (kit) => [await kit.file("leaf.png", png(64, 64, leaf(64, [255, 255, 255])))], { verdict: "fault", finds: { edge: 1 }, unchecked: ["stretch"] }),
  one("a floor repeating a texture that does not meet", textured(floor(), seam), { verdict: "fault", finds: { tiling: 1 } }),
  one("a floor repeating a seamless texture", textured(floor(), seamless), { verdict: "clean" }),
  one("a band repeated along u only, its top and bottom differ", textured(band(), strip(true), { wrapT: CLAMP }), { verdict: "clean" }),
  one("the same band, its texture not meeting left to right", textured(band(), strip(false), { wrapT: CLAMP }), { verdict: "fault", finds: { tiling: 1 } }),
  one("a plank clamped both ways, a little outside 0..1", textured([{ ...quad([-1, -0.25, 1, 0.25], 0, [-0.02, 0.4, 1.02, 0.6]), name: "plank" }], clean, { wrap: CLAMP }), { verdict: "clean" }),
  one("a floor whose normal map does not meet, beside a seamless colour", model(floor(), [{ base: 0, normal: 1 }], [seamless(), leaning()]), { verdict: "fault", finds: { tiling: 1 }, unchecked: ["green"] }),
  one("one picture of the model missing, the other fine", model(cube(cells()), [{ base: 0 }, { base: 1 }], [clean(), { uri: "missing.png" }]), { verdict: "partly" }),
  one("a texture blown up smoothly", textured(cube(cells()), () => png(N, N, spots(N))), { verdict: "look", finds: { upscale: 1 } }),
  one("a soft texture with fine grain of its own", textured(cube(cells()), () => png(N, N, spots(N, { grainy: 10 }))), { verdict: "clean" }),
  one("a flat drawn texture with sharp edges", textured(cube(cells()), () => png(N, N, spots(N, { toon: true }))), { verdict: "clean" }),
  one("a texture blown up four times by points", textured(cube(cells()), () => png(N, N, blocky(N, 4))), { verdict: "look", finds: { upscale: 1 } }),
  one("a model with no UV layout", model([{ ...cube(cells())[0], uvs: undefined }]), { verdict: "partly", unchecked: ["stretch", "overlap", "channels"] }),
  one("a file that is no model", async (kit) => [await kit.file("model.glb", Buffer.from("this is not a model"))], { verdict: "partly", unchecked: ["stretch", "channels"] }),
  one("a word that is none", textured(cube(cells())), { wrong: "leest" }, { overlap: { leest: 3 } }),
];
