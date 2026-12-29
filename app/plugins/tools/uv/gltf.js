// What the UV checks need from a glTF: triangles in world space with their UVs, materials with their textures, the pictures.
const TYPES = { 5120: Int8Array, 5121: Uint8Array, 5122: Int16Array, 5123: Uint16Array, 5125: Uint32Array, 5126: Float32Array };
const WIDTH = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 };
const NORM = { 5120: 127, 5121: 255, 5122: 32767, 5123: 65535 };
const GET = { 5120: "getInt8", 5121: "getUint8", 5122: "getInt16", 5123: "getUint16", 5125: "getUint32", 5126: "getFloat32" };
const PACKED = ["KHR_draco_mesh_compression", "EXT_meshopt_compression"];
const SLOTS = { base: (m) => m.pbrMetallicRoughness?.baseColorTexture, orm: (m) => m.pbrMetallicRoughness?.metallicRoughnessTexture, normal: (m) => m.normalTexture, occlusion: (m) => m.occlusionTexture, emissive: (m) => m.emissiveTexture };

const u32 = (b, i) => b[i] | (b[i + 1] << 8) | (b[i + 2] << 16) | (b[i + 3] << 24);
const text = (b) => new TextDecoder().decode(b);

async function bytesOf(io, dir, uri) {
  if (uri.startsWith("data:")) return Uint8Array.from(atob(uri.slice(uri.indexOf(",") + 1)), (c) => c.charCodeAt(0));
  return io.read(dir + decodeURIComponent(uri));
}

/** A failure the report names: "glb.packed", "no-mesh" or "no-open". */
export class Unreadable extends Error {}

function accessor(doc, buffers, i) {
  const a = doc.accessors[i], n = WIDTH[a.type], T = TYPES[a.componentType];
  const out = new Float64Array(a.count * n), scale = a.normalized ? NORM[a.componentType] : 1;
  const read = (view, offset, type, count, width, put) => {
    const v = doc.bufferViews[view], buf = buffers[v.buffer], size = TYPES[type].BYTES_PER_ELEMENT, step = v.byteStride || size * width;
    const dv = new DataView(buf.buffer, buf.byteOffset + (v.byteOffset ?? 0) + (offset ?? 0)), get = GET[type];
    for (let k = 0; k < count; k++) for (let c = 0; c < width; c++) put(k, c, dv[get](k * step + c * size, true));
  };
  if (a.bufferView !== undefined) read(a.bufferView, a.byteOffset, a.componentType, a.count, n, (k, c, x) => { out[k * n + c] = x / scale; });
  if (a.sparse) {  // a few values put over the base (or over zeros)
    const at = new Uint32Array(a.sparse.count), sp = a.sparse;
    read(sp.indices.bufferView, sp.indices.byteOffset, sp.indices.componentType, sp.count, 1, (k, _c, x) => { at[k] = x; });
    read(sp.values.bufferView, sp.values.byteOffset, a.componentType, sp.count, n, (k, c, x) => { out[at[k] * n + c] = x / scale; });
  }
  return out;
}

function local(node) {
  if (node.matrix) return node.matrix.slice();
  const [x, y, z, w] = node.rotation ?? [0, 0, 0, 1], [sx, sy, sz] = node.scale ?? [1, 1, 1], [tx, ty, tz] = node.translation ?? [0, 0, 0];
  return [(1 - 2 * (y * y + z * z)) * sx, 2 * (x * y + z * w) * sx, 2 * (x * z - y * w) * sx, 0, 2 * (x * y - z * w) * sy, (1 - 2 * (x * x + z * z)) * sy, 2 * (y * z + x * w) * sy, 0,
    2 * (x * z + y * w) * sz, 2 * (y * z - x * w) * sz, (1 - 2 * (x * x + y * y)) * sz, 0, tx, ty, tz, 1];
}

function times(a, b) {
  const o = new Array(16).fill(0);
  for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) for (let k = 0; k < 4; k++) o[c * 4 + r] += a[k * 4 + r] * b[c * 4 + k];
  return o;
}

/** Normals as they stand in the world: by the matrix that keeps them square to a surface that is drawn out. */
function turned(raw, m) {
  const c = [m[5] * m[10] - m[6] * m[9], m[6] * m[8] - m[4] * m[10], m[4] * m[9] - m[5] * m[8], m[2] * m[9] - m[1] * m[10], m[0] * m[10] - m[2] * m[8], m[1] * m[8] - m[0] * m[9], m[1] * m[6] - m[2] * m[5], m[2] * m[4] - m[0] * m[6], m[0] * m[5] - m[1] * m[4]], out = new Float32Array(raw.length), side = m[0] * c[0] + m[1] * c[1] + m[2] * c[2] < 0 ? -1 : 1;
  for (let k = 0; k < raw.length; k += 3) {
    const v = [0, 1, 2].map((r) => side * (c[r] * raw[k] + c[3 + r] * raw[k + 1] + c[6 + r] * raw[k + 2])), l = Math.hypot(...v) || 1;
    for (let r = 0; r < 3; r++) out[k + r] = v[r] / l;
  }
  return out;
}

function primitive(doc, buffers, p, m, name) {
  if ((p.mode ?? 4) !== 4 || p.attributes.POSITION === undefined) return null;
  const raw = accessor(doc, buffers, p.attributes.POSITION), pos = new Float64Array(raw.length);
  for (let k = 0; k < raw.length; k += 3) for (let r = 0; r < 3; r++) pos[k + r] = m[r] * raw[k] + m[4 + r] * raw[k + 1] + m[8 + r] * raw[k + 2] + m[12 + r];
  const uvs = {};
  for (const key of Object.keys(p.attributes)) if (key.startsWith("TEXCOORD_")) uvs[+key.slice(9)] = accessor(doc, buffers, p.attributes[key]);
  const index = p.indices === undefined ? Float64Array.from({ length: raw.length / 3 }, (_v, k) => k) : accessor(doc, buffers, p.indices);
  return { name, pos, uvs, index: Uint32Array.from(index), material: p.material ?? -1, ...(p.attributes.NORMAL === undefined ? {} : { normals: turned(accessor(doc, buffers, p.attributes.NORMAL), m) }) };
}

function parts(doc, buffers) {
  const out = [], walk = (i, up) => {
    const node = doc.nodes[i], m = times(up, local(node));
    if (node.mesh !== undefined) for (const [k, p] of doc.meshes[node.mesh].primitives.entries()) { const got = primitive(doc, buffers, p, m, node.name ?? doc.meshes[node.mesh].name ?? `mesh ${node.mesh}`); if (got) out.push({ ...got, of: `${node.mesh}/${k}` }); }
    for (const c of node.children ?? []) walk(c, m);
  };
  const roots = doc.scenes?.[doc.scene ?? 0]?.nodes ?? doc.nodes?.map((_n, i) => i) ?? [];
  for (const r of roots) walk(r, [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);
  return out;
}

function slot(doc, info) {
  if (!info) return null;
  const t = doc.textures?.[info.index], s = doc.samplers?.[t?.sampler] ?? {}, x = info.extensions?.KHR_texture_transform;
  const image = t?.source ?? t?.extensions?.EXT_texture_webp?.source;
  if (image === undefined) return null;
  return { image, uv: x?.texCoord ?? info.texCoord ?? 0, wrapS: s.wrapS ?? 10497, wrapT: s.wrapT ?? 10497, move: x ? { at: x.offset ?? [0, 0], turn: x.rotation ?? 0, scale: x.scale ?? [1, 1] } : null };
}

/** UVs of a part as a slot sees them: the texture transform applied. */
export function uvsFor(part, s) {
  const uv = part.uvs[s?.uv ?? 0];
  if (!uv || !s?.move) return uv;
  const { at, turn, scale } = s.move, c = Math.cos(turn), n = Math.sin(turn), out = new Float64Array(uv.length);
  for (let k = 0; k < uv.length; k += 2) {
    const u = uv[k] * scale[0], v = uv[k + 1] * scale[1];
    out[k] = c * u + n * v + at[0];
    out[k + 1] = -n * u + c * v + at[1];
  }
  return out;
}

export async function readModel(io, path) {
  let doc, bin = null;
  try {
    const bytes = await io.read(path);
    if (u32(bytes, 0) === 0x46546c67) {
      const n = u32(bytes, 12), at = 20 + n;
      doc = JSON.parse(text(bytes.subarray(20, at)));
      if (at + 8 <= bytes.length) bin = bytes.subarray(at + 8, at + 8 + u32(bytes, at));
    } else doc = JSON.parse(text(bytes));
  } catch { throw new Unreadable("no-open"); }
  if ((doc.extensionsRequired ?? []).some((x) => PACKED.includes(x))) throw new Unreadable("glb.packed");
  const dir = path.replace(/[^\\/]*$/, "");
  const buffers = await Promise.all((doc.buffers ?? []).map((b) => (b.uri ? bytesOf(io, dir, b.uri) : bin)));
  const list = parts(doc, buffers);
  if (!list.length) throw new Unreadable("no-mesh");
  const materials = (doc.materials ?? []).map((m, i) => ({
    name: m.name ?? `material ${i}`, alpha: m.alphaMode ?? "OPAQUE", cutoff: m.alphaCutoff ?? 0.5,
    slots: Object.fromEntries(Object.entries(SLOTS).map(([k, f]) => [k, slot(doc, f(m))]).filter(([, s]) => s)),
  }));
  const images = (doc.images ?? []).map((im, i) => ({
    name: im.name ?? (im.uri && !im.uri.startsWith("data:") ? decodeURIComponent(im.uri) : null), mime: im.mimeType ?? "",
    bytes: async () => {
      if (im.uri) return bytesOf(io, dir, im.uri);
      const v = doc.bufferViews[im.bufferView], b = buffers[v.buffer];
      return b.subarray(v.byteOffset ?? 0, (v.byteOffset ?? 0) + v.byteLength);
    },
  }));
  return { parts: list, materials, images };
}
