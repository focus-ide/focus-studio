// One model as plain arrays in world space, metres, Y up: what every question of measure reads. A skinned mesh stands as it was
// bound, an instanced one counts every copy, lights and cameras are left out.

/** { P, N, UV, J, W, T, mesh, mat, meshes, materials, bones, morphs, size }. P: positions (3 a vertex); N: normals, (0, 0, 0) where a mesh has none; UV: the first set,
 *  V down as in .glb (up: the file counts it from the bottom, as .fbx and .obj do), NaN where a mesh has none; J/W: four bones (index into bones, -1 none) and weights a vertex; T: three vertices a triangle; mesh/mat: which
 *  mesh and material a triangle is of. */
// (three.js takes dots and spaces out of a name; a mesh of several materials is a group of meshes that bears the name)
const nameOf = (o) => o.userData?.name || (o.isMesh && o.parent?.isGroup && o.parent.userData?.name) || o.name;

export function flatten(T, root, up = false) {
  root.updateMatrixWorld(true);
  const P = [], N = [], UV = [], J = [], W = [], tris = [], mesh = [], mat = [], meshes = [], materials = [], bones = [], boneOf = new Map(), matOf = new Map();
  let normals = true, morphs = 0;
  const v = new T.Vector3(), n = new T.Vector3(), m = new T.Matrix4(), inst = new T.Matrix4(), nm = new T.Matrix3();
  const material = (x) => {
    if (matOf.has(x)) return matOf.get(x);
    const map = x?.map?.image, alpha = x?.transparent ? "blend" : x?.alphaTest > 0 ? "mask" : "opaque";
    materials.push({ name: x?.name || `#${materials.length + 1}`, map: map?.width ? [map.width, map.height] : null, alpha, double: x?.side === T.DoubleSide, tris: 0 });
    matOf.set(x, materials.length - 1);
    return materials.length - 1;
  };
  const bone = (b) => {
    if (boneOf.has(b)) return boneOf.get(b);
    boneOf.set(b, bones.length);
    bones.push({ name: nameOf(b) || `#${bones.length + 1}`, at: b.getWorldPosition(new T.Vector3()).toArray(), parent: null, node: b });
    return bones.length - 1;
  };
  root.traverse((o) => {
    if (!o.isMesh || o.isLight || !o.geometry?.getAttribute("position")) return;
    const g = o.geometry, pos = g.getAttribute("position"), nor = g.getAttribute("normal"), uv = g.getAttribute("uv"), idx = g.index;
    const si = g.getAttribute("skinIndex"), sw = g.getAttribute("skinWeight"), skin = o.isSkinnedMesh && si && sw ? o.skeleton : null;
    const count = Math.floor((idx ? idx.count : pos.count) / 3);
    if (!count) return;
    morphs += Object.values(g.morphAttributes ?? {}).reduce((k, a) => Math.max(k, a.length), 0);
    if (!nor) normals = false;
    const local = skin ? skin.bones.map(bone) : [], mats = Array.isArray(o.material) ? o.material.map(material) : [material(o.material)];
    const byGroup = (i) => { for (const gr of g.groups) if (i * 3 >= gr.start && i * 3 < gr.start + gr.count) return mats[gr.materialIndex] ?? mats[0]; return mats[0]; };
    meshes.push({ name: nameOf(o) || `#${meshes.length + 1}` });
    const copies = o.isInstancedMesh ? o.count : 1;
    for (let c = 0; c < copies; c++) {
      if (o.isInstancedMesh) { o.getMatrixAt(c, inst); m.multiplyMatrices(o.matrixWorld, inst); } else m.copy(o.matrixWorld);
      nm.getNormalMatrix(m);
      // only the vertices that triangles use: a stray point must not change the size or the counts
      const used = new Int32Array(pos.count).fill(-1), at = (k) => (idx ? idx.getX(k) : k);
      let kept = 0;
      for (let k = 0; k < count * 3; k++) { const i = at(k); if (i < pos.count) used[i] = 0; }
      // numbered in the order they are written below
      for (let i = 0; i < pos.count; i++) if (used[i] === 0) used[i] = kept++; else used[i] = -1;
      const first = P.length / 3, mirrored = m.determinant() < 0;
      for (let i = 0; i < pos.count; i++) {
        if (used[i] < 0) continue;
        if (typeof o.getVertexPosition === "function") o.getVertexPosition(i, v); else v.fromBufferAttribute(pos, i);
        v.applyMatrix4(m);
        P.push(v.x, v.y, v.z);
        if (nor && o.isSkinnedMesh) {
          // the normal goes with the pose: the bones turn a point a little off the vertex along it
          const base = new T.Vector3().fromBufferAttribute(pos, i), tip = n.fromBufferAttribute(nor, i).multiplyScalar(1e-3).add(base);
          o.applyBoneTransform(i, base); o.applyBoneTransform(i, tip);
          n.subVectors(tip, base).applyMatrix3(nm).normalize(); N.push(n.x, n.y, n.z);
        } else if (nor) { n.fromBufferAttribute(nor, i).applyMatrix3(nm).normalize(); N.push(n.x, n.y, n.z); } else N.push(0, 0, 0);
        if (uv) UV.push(uv.getX(i), up ? 1 - uv.getY(i) : uv.getY(i)); else UV.push(NaN, NaN);
        for (let k = 0; k < 4; k++) {
          const w = skin ? sw.getComponent(i, k) : 0;
          J.push(skin && w > 0 ? local[si.getComponent(i, k)] ?? -1 : -1);
          W.push(w);
        }
      }
      for (let t = 0; t < count; t++) {
        const c = [at(t * 3), at(t * 3 + 1), at(t * 3 + 2)];
        if (c.some((i) => i >= pos.count)) continue;
        // a mirror turns the order of the corners: put it back, so that the face still looks out
        for (const k of mirrored ? [0, 2, 1] : [0, 1, 2]) tris.push(first + used[c[k]]);
        mesh.push(meshes.length - 1);
        const which = byGroup(t);
        mat.push(which);
        materials[which].tris++;
      }
    }
  });
  for (const b of bones) { let up = b.node.parent; while (up && !boneOf.has(up)) up = up.parent; b.parent = up ? boneOf.get(up) : null; delete b.node; }
  const out = { P: Float64Array.from(P), N: Float32Array.from(N), normals, UV: Float32Array.from(UV), J: Int32Array.from(J), W: Float32Array.from(W),
    T: Uint32Array.from(tris), mesh: Uint32Array.from(mesh), mat: Uint32Array.from(mat), meshes, materials, bones, morphs };
  out.box = boxOf(out.P);
  out.size = Math.hypot(...out.box.max.map((x, k) => x - out.box.min[k])) || 1;
  return out;
}

/** What a part is called: its mesh where there are several, else its material. */
export const partName = (m, t) => (m.meshes.length > 1 ? m.meshes[m.mesh[t]].name : m.materials[m.mat[t]].name);

export function boxOf(P, ids) {
  const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
  const n = ids ? ids.length : P.length / 3;
  for (let j = 0; j < n; j++) {
    const i = ids ? ids[j] : j;
    for (let k = 0; k < 3; k++) { const x = P[i * 3 + k]; if (x < min[k]) min[k] = x; if (x > max[k]) max[k] = x; }
  }
  return { min, max };
}

/** Points to be looked up by place: { put(number), near(x, y, z): the nearest one put within tol, or -1 }; at: the coordinates, three a point. The cells are wider than tol, so
 *  that most points are looked for in one; two cells under one number do no harm, the distance decides. */
export function places(at, tol) {
  const cell = new Map(), side = tol * 4, c = (x) => Math.floor(x / side), key = (a, b, d) => (Math.imul(a, 73856093) ^ Math.imul(b, 19349663) ^ Math.imul(d, 83492791)) | 0;
  return {
    put(p) { const k = key(c(at[p * 3]), c(at[p * 3 + 1]), c(at[p * 3 + 2])), l = cell.get(k); if (l) l.push(p); else cell.set(k, [p]); },
    near(x, y, z) {
      let best = -1, bd = tol * tol;
      for (let i = c(x - tol); i <= c(x + tol); i++) for (let j = c(y - tol); j <= c(y + tol); j++) for (let k = c(z - tol); k <= c(z + tol); k++) {
        const list = cell.get(key(i, j, k));
        if (list) for (const p of list) { const d = (at[p * 3] - x) ** 2 + (at[p * 3 + 1] - y) ** 2 + (at[p * 3 + 2] - z) ** 2; if (d <= bd) { bd = d; best = p; } }
      }
      return best;
    },
  };
}

/** Vertices at one place get one number: glTF cuts a mesh along its seams. tol: how near counts as one place (metres).
 *  { id: number of each vertex, n: how many places, at: their coordinates }. */
export function weld(P, tol) {
  const id = new Int32Array(P.length / 3), at = [], known = places(at, tol);
  for (let i = 0; i < id.length; i++) {
    const x = P[i * 3], y = P[i * 3 + 1], z = P[i * 3 + 2];
    let p = known.near(x, y, z);
    if (p < 0) { p = at.length / 3; at.push(x, y, z); known.put(p); }
    id[i] = p;
  }
  return { id, n: at.length / 3, at };
}

/** Pieces numbered from 1 by size, the largest first (ties: the one that comes first in the file): { piece: number of each triangle, n }. */
export function ranked(T, id) {
  const p = pieces(T, id), size = new Array(p.n).fill(0), first = new Array(p.n).fill(Infinity);
  p.piece.forEach((x, t) => { size[x]++; if (t < first[x]) first[x] = t; });
  const order = size.map((_n, i) => i).sort((a, b) => size[b] - size[a] || first[a] - first[b]), num = new Int32Array(p.n);
  order.forEach((i, k) => { num[i] = k + 1; });
  return { piece: p.piece.map((x) => num[x]), n: p.n };
}

/** Pieces of triangles that hold together through shared places. { piece: of each triangle, n }. */
export function pieces(T, id) {
  const up = new Int32Array(id.reduce((a, b) => Math.max(a, b), -1) + 1).map((_x, i) => i);
  const find = (a) => { while (up[a] !== a) { up[a] = up[up[a]]; a = up[a]; } return a; };
  for (let t = 0; t < T.length; t += 3) {
    const a = find(id[T[t]]), b = find(id[T[t + 1]]), c = find(id[T[t + 2]]);
    up[b] = a; up[find(c)] = a;
  }
  const num = new Map(), piece = new Int32Array(T.length / 3);
  for (let t = 0; t < piece.length; t++) { const r = find(id[T[t * 3]]); if (!num.has(r)) num.set(r, num.size); piece[t] = num.get(r); }
  return { piece, n: num.size };
}
