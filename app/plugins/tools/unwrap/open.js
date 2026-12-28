// A .glb or .gltf as one .glb in memory: its files brought together, what is stored sparsely written out.
const JSON_TAG = 0x4e4f534a, BIN_TAG = 0x004e4942, MAGIC = 0x46546c67;
const SIZE = { 5120: 1, 5121: 1, 5122: 2, 5123: 2, 5125: 4, 5126: 4 }, WIDTH = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT2: 4, MAT3: 9, MAT4: 16 };
const PACKED = ["KHR_draco_mesh_compression", "EXT_meshopt_compression"];
const MIME = { png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", webp: "image/webp" };
const align = (n) => Math.ceil(n / 4) * 4;

/** Comes back: { bytes, missing: pictures that are named and are not there, brought: so many were files beside it, full: so many lists of numbers were stored sparsely }. change(doc): what is to be otherwise in it beforehand. A failure is a key of the texts: "no-open", "glb.packed". */
export async function whole(io, path, change) {
  const file = await io.read(path), dir = path.replace(/[^\\/]*$/, ""), missing = [], sparse = (a) => a.sparse || a.bufferView === undefined;
  let brought = 0;
  let doc, bin = new Uint8Array(0);
  try {
    const v = new DataView(file.buffer, file.byteOffset, file.byteLength);
    if (v.getUint32(0, true) === MAGIC) {
      const next = 20 + v.getUint32(12, true);
      doc = JSON.parse(new TextDecoder().decode(file.subarray(20, next)));
      if (next + 8 <= file.length) bin = file.subarray(next + 8, next + 8 + v.getUint32(next, true));
    } else doc = JSON.parse(new TextDecoder().decode(file));
  } catch { throw new Error("no-open"); }
  if ((doc.extensionsRequired ?? []).some((x) => PACKED.includes(x))) throw new Error("glb.packed");
  if (!doc.meshes?.length) throw new Error("no-mesh");
  change?.(doc);
  const bring = (uri) => (uri.startsWith("data:") ? new Uint8Array(Buffer.from(uri.slice(uri.indexOf(",") + 1), "base64")) : io.read(dir + decodeURIComponent(uri)));
  const blocks = [];
  let size = 0;
  const put = (bytes) => { const at = size; blocks.push([at, bytes]); size = align(at + bytes.length); return at; };
  let starts;
  try { starts = []; for (const b of doc.buffers ?? []) starts.push(put((b.uri ? await bring(b.uri) : bin).subarray(0, b.byteLength))); } catch { throw new Error("no-open"); }
  for (const v of doc.bufferViews ?? []) { v.byteOffset = starts[v.buffer] + (v.byteOffset ?? 0); v.buffer = 0; }
  const view = (bytes) => (doc.bufferViews ??= []).push({ buffer: 0, byteOffset: put(bytes), byteLength: bytes.length }) - 1;
  for (const im of doc.images ?? []) {
    if (!im.uri || im.uri.startsWith("data:")) continue;
    try { im.bufferView = view(await bring(im.uri)); im.mimeType ??= MIME[im.uri.split(".").pop().toLowerCase()]; im.name ??= decodeURIComponent(im.uri); delete im.uri; brought++; } catch { missing.push(decodeURIComponent(im.uri)); }
  }
  const joined = () => { const out = new Uint8Array(size); for (const [at, bytes] of blocks) out.set(bytes, at); return out; };
  const short = (doc.accessors ?? []).filter(sparse);
  if (short.length) { const all = joined(); for (const a of short) full(doc, all, a, view); }
  if (doc.meshes?.some((m) => m.primitives.some((p) => p.mode === STRIP || p.mode === FAN))) { const all = joined(); for (const m of doc.meshes) for (const p of m.primitives) if (p.mode === STRIP || p.mode === FAN) listed(doc, all, p, view); }
  doc.buffers = [{ byteLength: size }];
  return { bytes: glbOf(doc, joined()), missing, brought, full: short.length };
}

const STRIP = 5, FAN = 6;
/** Triangles that share their corners in a row or around one point, written one by one: a cut goes between them. */
function listed(doc, bin, p, view) {
  const a = p.indices === undefined ? undefined : doc.accessors[p.indices], v = a && doc.bufferViews[a.bufferView], wide = a && SIZE[a.componentType], n = a ? a.count : doc.accessors[p.attributes.POSITION].count, out = [];
  const at = (i) => { if (!a) return i; const from = v.byteOffset + (a.byteOffset ?? 0) + i * (v.byteStride ?? wide); return bin.subarray(from, from + wide).reduce((s, b, k) => s + b * 256 ** k, 0); };
  for (let i = 0; i + 2 < n; i++) {
    const three = p.mode === FAN ? [at(i + 1), at(i + 2), at(0)] : i % 2 ? [at(i), at(i + 2), at(i + 1)] : [at(i), at(i + 1), at(i + 2)];
    if (new Set(three).size === 3) out.push(...three); // (a strip goes on over triangles that are none)
  }
  delete p.mode;
  p.indices = doc.accessors.push({ bufferView: view(new Uint8Array(Uint32Array.from(out).buffer)), componentType: 5125, count: out.length, type: "SCALAR" }) - 1;
}

/** Numbers of which only some are written down (as morph targets are): all of them. */
function full(doc, bin, a, view) {
  const wide = SIZE[a.componentType], one = wide * WIDTH[a.type], out = new Uint8Array(align(one * a.count));
  const row = (id, offset, i, n) => { const v = doc.bufferViews[id], at = v.byteOffset + (offset ?? 0) + i * (v.byteStride ?? n); return bin.subarray(at, at + n); };
  if (a.bufferView !== undefined) for (let i = 0; i < a.count; i++) out.set(row(a.bufferView, a.byteOffset, i, one), i * one);
  if (a.sparse) for (let i = 0; i < a.sparse.count; i++) {
    const { indices: n, values: v } = a.sparse, at = row(n.bufferView, n.byteOffset, i, SIZE[n.componentType]).reduce((s, b, k) => s + b * 256 ** k, 0);
    out.set(row(v.bufferView, v.byteOffset, i, one), at * one);
  }
  a.bufferView = view(out); a.byteOffset = 0;
  delete a.sparse;
}

function glbOf(doc, bin) {
  const words = new TextEncoder().encode(JSON.stringify(doc)), n = align(words.length), out = new Uint8Array(28 + n + bin.length), v = new DataView(out.buffer);
  [MAGIC, 2, out.length, n, JSON_TAG].forEach((x, i) => v.setUint32(i * 4, x, true));
  out.fill(32, 20, 20 + n); out.set(words, 20);
  v.setUint32(20 + n, bin.length, true); v.setUint32(24 + n, BIN_TAG, true);
  out.set(bin, 28 + n);
  return out;
}
