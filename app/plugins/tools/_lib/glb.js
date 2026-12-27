// A GLB of plain numbers, for the samples of the tools. meshes: [{ name, positions: [x, y, z, …], indices, normals?, uvs?, joints?, weights?, at?: [x, y, z] }] in metres, Y up;
// bones: [{ name, at: [x, y, z], parent?: number }], joints and weights (four of each to a vertex) speak of them.
export function glb(meshes, bones = []) {
  const parts = [], views = [], accessors = [];
  let size = 0;
  const put = (data, type, n, target, range) => {
    const bytes = Buffer.from(data.buffer, data.byteOffset, data.byteLength), pad = (4 - (bytes.length % 4)) % 4;
    views.push({ buffer: 0, byteOffset: size, byteLength: bytes.length, ...(target ? { target } : {}) });
    parts.push(bytes, Buffer.alloc(pad));
    size += bytes.length + pad;
    accessors.push({ bufferView: views.length - 1, componentType: data instanceof Float32Array ? 5126 : data instanceof Uint32Array ? 5125 : 5123, count: data.length / n, type, ...(range ? { min: [0, 1, 2].map((k) => data.reduce((a, v, i) => (i % 3 === k ? Math.min(a, v) : a), Infinity)), max: [0, 1, 2].map((k) => data.reduce((a, v, i) => (i % 3 === k ? Math.max(a, v) : a), -Infinity)) } : {}) });
    return accessors.length - 1;
  };
  const json = { asset: { version: "2.0", generator: "Focus samples" }, scene: 0, scenes: [{ nodes: [] }], nodes: [], meshes: [], materials: [{ name: "plain", pbrMetallicRoughness: { baseColorFactor: [0.7, 0.7, 0.72, 1], metallicFactor: 0, roughnessFactor: 0.8 } }] };
  if (bones.length) {
    const first = json.nodes.length;
    bones.forEach((b, i) => {
      const up = b.parent === undefined ? [0, 0, 0] : bones[b.parent].at, kids = bones.flatMap((c, k) => (c.parent === i ? [first + k] : []));
      json.nodes.push({ name: b.name, translation: b.at.map((v, k) => v - up[k]), ...(kids.length ? { children: kids } : {}) });
      if (b.parent === undefined) json.scenes[0].nodes.push(first + i);
    });
    const rest = new Float32Array(bones.flatMap((b) => [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, -b.at[0], -b.at[1], -b.at[2], 1]));
    json.skins = [{ joints: bones.map((_b, i) => first + i), inverseBindMatrices: put(rest, "MAT4", 16) }];
  }
  for (const m of meshes) {
    const attributes = { POSITION: put(new Float32Array(m.positions), "VEC3", 3, 34962, true) };
    if (m.normals) attributes.NORMAL = put(new Float32Array(m.normals), "VEC3", 3, 34962);
    if (m.uvs) attributes.TEXCOORD_0 = put(new Float32Array(m.uvs), "VEC2", 2, 34962);
    if (m.joints) { attributes.JOINTS_0 = put(new Uint16Array(m.joints), "VEC4", 4, 34962); attributes.WEIGHTS_0 = put(new Float32Array(m.weights), "VEC4", 4, 34962); }
    json.meshes.push({ name: m.name, primitives: [{ attributes, indices: put(new Uint32Array(m.indices), "SCALAR", 1, 34963), material: 0 }] });
    json.scenes[0].nodes.push(json.nodes.length);
    json.nodes.push({ name: m.name, mesh: json.meshes.length - 1, ...(m.at ? { translation: m.at } : {}), ...(m.joints ? { skin: 0 } : {}) });
  }
  Object.assign(json, { buffers: [{ byteLength: size }], bufferViews: views, accessors });
  const text = Buffer.from(JSON.stringify(json)), words = Buffer.concat([text, Buffer.alloc((4 - (text.length % 4)) % 4, 32)]), bin = Buffer.concat(parts);
  const head = Buffer.alloc(12), chunk = (type, b) => { const h = Buffer.alloc(8); h.writeUInt32LE(b.length, 0); h.writeUInt32LE(type, 4); return Buffer.concat([h, b]); };
  const body = Buffer.concat([chunk(0x4e4f534a, words), chunk(0x004e4942, bin)]);
  head.writeUInt32LE(0x46546c67, 0); head.writeUInt32LE(2, 4); head.writeUInt32LE(12 + body.length, 8);
  return Buffer.concat([head, body]);
}
/** A box with its corners apart, so that its sides are flat: { positions, normals, uvs, indices }. */
export function box([w, h, d], [x, y, z] = [0, 0, 0]) {
  const positions = [], normals = [], uvs = [], indices = [];
  for (const [n, u, v] of [[[1, 0, 0], [0, 0, -1], [0, 1, 0]], [[-1, 0, 0], [0, 0, 1], [0, 1, 0]], [[0, 1, 0], [1, 0, 0], [0, 0, -1]], [[0, -1, 0], [1, 0, 0], [0, 0, 1]], [[0, 0, 1], [1, 0, 0], [0, 1, 0]], [[0, 0, -1], [-1, 0, 0], [0, 1, 0]]]) {
    const first = positions.length / 3;
    for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
      positions.push(...[w, h, d].map((s, k) => ((n[k] + u[k] * a + v[k] * b) * s) / 2 + [x, y, z][k]));
      normals.push(...n);
      uvs.push((a + 1) / 2, (1 - b) / 2);
    }
    indices.push(first, first + 1, first + 2, first, first + 2, first + 3);
  }
  return { positions, normals, uvs, indices };
}
