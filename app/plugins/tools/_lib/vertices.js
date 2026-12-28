// The vertices of a self-contained, uncompressed .glb, rewritten with nothing lost: normalized integers, further UVs, tangents, morph deltas and joint order stay byte for byte.
const JSON_TAG = 0x4e4f534a, BIN_TAG = 0x004e4942, MAGIC = 0x46546c67;
const classes = { 5120: Int8Array, 5121: Uint8Array, 5122: Int16Array, 5123: Uint16Array, 5125: Uint32Array, 5126: Float32Array };
const dims = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 };
const align = n => Math.ceil(n / 4) * 4;
export function requireData(ok, reason = "invalid") {
  if (!ok) throw new Error(reason);
}

function chunks(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.length);
  const u = i => view.getUint32(i, true);
  requireData(bytes.length >= 28 && u(0) === MAGIC && u(4) === 2 && u(8) === bytes.length && u(16) === JSON_TAG);
  const next = 20 + u(12);
  requireData(next % 4 === 0 && next + 8 <= bytes.length && u(next + 4) === BIN_TAG && next + 8 + u(next) === bytes.length);
  const doc = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes.subarray(20, next)));
  const bin = bytes.subarray(next + 8);
  requireData(doc.asset?.version === "2.0" && doc.meshes?.length > 0);
  requireData(doc.buffers?.length === 1 && !doc.buffers[0].uri && !doc.images?.some(x => x.uri && !x.uri.startsWith("data:")), "external");
  requireData(doc.buffers[0].byteLength <= bin.length);
  for (const v of doc.bufferViews) {
    requireData(v.buffer === 0 && Number.isSafeInteger(v.byteOffset ?? 0) && (v.byteOffset ?? 0) >= 0 &&
      Number.isSafeInteger(v.byteLength) && v.byteLength > 0 && (v.byteOffset ?? 0) + v.byteLength <= doc.buffers[0].byteLength);
  }
  return { doc, bin };
}

// A strided view. Raw copies and decoded measurements use the same offsets.
function stream(source, id) {
  const { doc, bin } = source, a = doc.accessors[id];
  requireData(a && !a.sparse && a.bufferView != null, "sparse");
  const View = classes[a.componentType], n = dims[a.type], v = doc.bufferViews[a.bufferView];
  requireData(View && n && v && Number.isSafeInteger(a.count) && a.count > 0);
  const bytes = View.BYTES_PER_ELEMENT, width = bytes * n, step = v.byteStride ?? width, start = a.byteOffset ?? 0;
  requireData(Number.isSafeInteger(step) && step >= width && step % bytes === 0 && Number.isSafeInteger(start) &&
    start >= 0 && start + (a.count - 1) * step + width <= v.byteLength);
  const offset = (v.byteOffset ?? 0) + start;
  const raw = new View(bin.buffer, bin.byteOffset + offset, (a.count - 1) * step / bytes + n);
  const get = (i, k) => raw[i * (step / bytes) + k];
  const scale = a.normalized ? ({5120:127, 5121:255, 5122:32767, 5123:65535})[a.componentType] : 1;
  requireData(scale);
  if (a.componentType === 5126) for (let i = 0; i < a.count; i++) {
    for (let k = 0; k < n; k++) requireData(Number.isFinite(get(i, k)));
  }
  const value = scale === 1 ? get : (i, k) => Math.max(-1, get(i, k) / scale);
  return { a, n, width, offset, step, get, value };
}

function primitive(source, p, mesh, loose) {
  if (loose && (p.mode ?? 4) !== 4) return { mesh, other: true };
  requireData((p.mode ?? 4) === 4 && !p.extensions?.KHR_draco_mesh_compression, "format");
  const attrs = Object.fromEntries(Object.entries(p.attributes).map(([key, id]) => [key, stream(source, id)]));
  const pos = attrs.POSITION;
  requireData(pos?.n === 3);
  const count = pos.a.count, positions = new Float32Array(count * 3);
  for (let i = 0; i < positions.length; i++) positions[i] = pos.value(Math.floor(i / 3), i % 3);
  const idx = p.indices == null ? null : stream(source, p.indices);
  requireData(!idx || (idx.n === 1 && [5121,5123,5125].includes(idx.a.componentType) && !idx.a.normalized));
  const indices = new Uint32Array(idx ? idx.a.count : count), used = new Uint8Array(count);
  requireData(indices.length % 3 === 0);
  for (let i = 0; i < indices.length; i++) {
    indices[i] = idx ? idx.get(i, 0) : i;
    requireData(indices[i] < count);
    used[indices[i]] = 1;
  }
  const targets = (p.targets ?? []).map(t => Object.fromEntries(Object.entries(t).map(([key, id]) => [key, stream(source, id)])));
  for (const attr of [attrs, ...targets]) for (const s of Object.values(attr)) requireData(s.a.count === count && s.n <= 4);
  const weights = Object.keys(attrs).filter(k => k.startsWith("WEIGHTS_")).map(k => [attrs[k], attrs[k.replace("WEIGHTS_", "JOINTS_")]]);
  for (const [w, j] of weights) requireData(w.n === 4 && j?.n === 4);
  const double = !!source.doc.materials?.[p.material]?.doubleSided;
  return { mesh, positions, indices, attrs, targets, weights, count, used, double };
}

/** loose: lines and points are no fault, they are marked as other and stay as they are. */
export function readGLB(bytes, loose = false) {
  const source = chunks(bytes), { doc } = source;
  // Unknown extensions can contain accessor IDs. Do not silently renumber them.
  const allowed = /^(KHR_materials_\w+|KHR_texture_\w+|KHR_mesh_quantization|KHR_lights_punctual|EXT_texture_webp|EXT_texture_avif|EXT_mesh_features)$/;
  requireData(!(doc.extensionsUsed ?? []).some(x => !allowed.test(x)), "format");
  source.parts = doc.meshes.flatMap((m, i) => m.primitives.map(p => primitive(source, p, i, loose)));
  requireData(source.parts.length > 0);
  source.accessor = id => stream(source, id);
  return source;
}

function assemble(doc, blocks) {
  const chars = new TextEncoder().encode(JSON.stringify(doc)), size = align(chars.length);
  const out = new Uint8Array(28 + size + doc.buffers[0].byteLength);
  const data = new DataView(out.buffer);
  const word = (i, x) => data.setUint32(i, x, true);
  word(0, MAGIC); word(4, 2); word(8, out.length);
  word(12, size); word(16, JSON_TAG);
  out.fill(32, 20, 20 + size);
  out.set(chars, 20);
  word(20 + size, doc.buffers[0].byteLength); word(24 + size, BIN_TAG);
  for (const { offset, bytes } of blocks) out.set(bytes, 28 + size + offset);
  return out;
}

function writer(source) {
  const doc = structuredClone(source.doc), blocks = [], views = new Map(), acc = new Map();
  doc.accessors = [];
  doc.bufferViews = [];
  let size = 0;
  function put(bytes, info) {
    blocks.push({ bytes, offset: size });
    const id = doc.bufferViews.push({ ...info, buffer: 0, byteOffset: size, byteLength: bytes.length }) - 1;
    size += align(bytes.length);
    return id;
  }
  function keep(id) {
    if (!views.has(id)) {
      const v = source.doc.bufferViews[id], at = v.byteOffset ?? 0;
      views.set(id, put(source.bin.subarray(at, at + v.byteLength), v));
    }
    return views.get(id);
  }
  function retain(id) {
    if (!acc.has(id)) {
      const a = { ...source.doc.accessors[id] };
      if (a.bufferView != null) a.bufferView = keep(a.bufferView);
      acc.set(id, doc.accessors.push(a) - 1);
    }
    return acc.get(id);
  }
  for (const image of doc.images ?? []) if (image.bufferView != null) image.bufferView = keep(image.bufferView);
  for (const skin of doc.skins ?? []) if (skin.inverseBindMatrices != null) skin.inverseBindMatrices = retain(skin.inverseBindMatrices);
  for (const clip of doc.animations ?? []) for (const s of clip.samplers) {
    s.input = retain(s.input);
    s.output = retain(s.output);
  }
  const copies = new Map();
  /** What was written for these numbers with this key before (two meshes with one set of vertices and the same cuts share them), or what make() writes now. */
  function once(key, numbers, make) {
    const list = copies.get(key) ?? [], was = list.find(x => x.numbers.length === numbers.length && x.numbers.every((v, i) => v === numbers[i]));
    if (was) return was.id;
    const id = make();
    copies.set(key, [...list, { numbers, id }]);
    return id;
  }
  const finish = () => { doc.buffers[0].byteLength = size; return assemble(doc, blocks); };
  return { doc, put, retain, once, finish };
}

function copyVertices(w, bin, s, used) {
  const stride = align(s.width), data = new Uint8Array(used.length * stride);
  const min = Array(s.n).fill(Infinity), max = Array(s.n).fill(-Infinity);
  for (let i = 0; i < used.length; i++) {
    const start = s.offset + used[i] * s.step;
    data.set(bin.subarray(start, start + s.width), i * stride);
    if (s.a.min || s.a.max) for (let k = 0; k < s.n; k++) {
      const x = s.get(used[i], k);
      min[k] = Math.min(x, min[k]);
      max[k] = Math.max(x, max[k]);
    }
  }
  const bufferView = w.put(data, { target: 34962, ...(stride === s.width ? {} : { byteStride: stride }) });
  return w.doc.accessors.push({ ...s.a, bufferView, count: used.length, byteOffset: 0,
    ...(s.a.min ? { min } : {}), ...(s.a.max ? { max } : {}) }) - 1;
}

/** parts: for each primitive { used: the old vertex behind each new one, ids: the triangles in new ones, add: { TEXCOORD_0: Float32Array, … } what is put in place of the old or beside it, drop: names of what goes },
 *  or nothing: it stays as it is. change: what else is to be otherwise in the document. */
export function rewriteGLB(source, parts, change) {
  const w = writer(source), primitives = w.doc.meshes.flatMap(m => m.primitives);
  for (const [i, p] of primitives.entries()) {
    const part = source.parts[i], now = parts[i];
    if (!now) {
      for (const list of [p.attributes, ...(p.targets ?? [])]) for (const k of Object.keys(list)) list[k] = w.retain(list[k]);
      if (p.indices != null) p.indices = w.retain(p.indices);
      continue;
    }
    const { used, ids, add = {}, drop = [] } = now, Index = used.length < 65536 ? Uint16Array : Uint32Array;
    p.indices = w.once(Index, ids, () => {
      const bufferView = w.put(new Uint8Array(Index.from(ids).buffer), { target: 34963 });
      return w.doc.accessors.push({ bufferView, type: "SCALAR", count: ids.length, componentType: Index === Uint16Array ? 5123 : 5125 }) - 1;
    });
    const replace = (to, from) => { // (what a morph target adds to numbers that are gone goes with them)
      for (const k of Object.keys(to)) if (drop.includes(k) || add[k]) delete to[k]; else to[k] = w.once(from[k].a, used, () => copyVertices(w, source.bin, from[k], used));
    };
    replace(p.attributes, part.attrs);
    for (const [k, data] of Object.entries(add)) {
      const n = data.length / used.length, view = w.put(new Uint8Array(data.buffer, data.byteOffset, data.byteLength), { target: 34962 });
      p.attributes[k] = w.doc.accessors.push({ bufferView: view, type: `VEC${n}`, count: used.length, componentType: 5126 }) - 1;
    }
    part.targets.forEach((t, j) => replace(p.targets[j], t));
  }
  change?.(w.doc);
  return w.finish();
}

/** levels: for each primitive the triangles that stay, in old vertices; vertices nobody needs go. */
export function writeGLB(source, levels) {
  return rewriteGLB(source, levels.map((old, i) => {
    const used = [], map = new Int32Array(source.parts[i].count).fill(-1);
    for (const j of old) if (map[j] < 0) map[j] = used.push(j) - 1;
    return { used, ids: Uint32Array.from(old, j => map[j]) };
  }));
}
