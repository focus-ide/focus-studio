// What a model is: size, triangles, materials, pieces, edges, bones and weights. Everything in millimetres from the origin of the file, Y up.
import { boxOf, partName, ranked } from "./scene.js";

const mm = (x) => Math.round(x * 1e4) / 10;
const area = (P, a, b, c) => {
  const ux = P[b * 3] - P[a * 3], uy = P[b * 3 + 1] - P[a * 3 + 1], uz = P[b * 3 + 2] - P[a * 3 + 2];
  const vx = P[c * 3] - P[a * 3], vy = P[c * 3 + 1] - P[a * 3 + 1], vz = P[c * 3 + 2] - P[a * 3 + 2];
  return Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx) / 2;
};

/** The whole of it for measure.json; the words are made by main.js from it. */
export function summary(m, welded) {
  const { P, T, UV, J, W } = m, nt = T.length / 3, box = m.box, dims = box.max.map((x, k) => mm(x - box.min[k]));
  const { piece, n } = ranked(T, welded.id);
  // edges of places: open ones have one triangle, the ones of three or more go where pieces were stuck through each other
  const edges = new Map(), N = welded.n;
  for (let t = 0; t < nt; t++) for (let k = 0; k < 3; k++) {
    const a = welded.id[T[t * 3 + k]], b = welded.id[T[t * 3 + (k + 1) % 3]];
    if (a === b) continue;
    const e = a < b ? a * N + b : b * N + a;
    edges.set(e, (edges.get(e) ?? 0) + 1);
  }
  let open = 0, many = 0;
  for (const c of edges.values()) { if (c === 1) open++; else if (c > 2) many++; }
  let least = Infinity, flat = 0, noUv = 0;
  const flatAt = m.size * m.size * 1e-12;
  for (let t = 0; t < nt; t++) {
    const s = area(P, T[t * 3], T[t * 3 + 1], T[t * 3 + 2]);
    if (s <= flatAt) flat++; else least = Math.min(least, s);
    if (Number.isNaN(UV[T[t * 3] * 2])) noUv++;
  }
  const parts = Array.from({ length: n }, () => ({ name: "", tris: 0, verts: new Set(), mats: new Set(), meshes: new Set() }));
  for (let t = 0; t < nt; t++) {
    const p = parts[piece[t] - 1];
    if (!p.tris++) p.name = partName(m, t);
    p.mats.add(m.materials[m.mat[t]].name);
    p.meshes.add(m.meshes[m.mesh[t]].name);
    for (let k = 0; k < 3; k++) p.verts.add(T[t * 3 + k]);
  }
  const list = parts.map((p, i) => {
    const b = boxOf(P, [...p.verts]);
    return { piece: i + 1, name: p.name, tris: p.tris, center: b.min.map((x, k) => mm((x + b.max[k]) / 2)), size: b.min.map((x, k) => mm(b.max[k] - x)), materials: [...p.mats], meshes: [...p.meshes] };
  });
  // weights: a vertex counted once for each place it stands
  const skin = { vertices: 0, one: 0, several: 0, none: 0, unsummed: 0, most: 0 };
  if (m.bones.length) {
    const seen = new Set();
    for (let i = 0; i < P.length / 3; i++) {
      const id = welded.id[i];
      if (seen.has(id)) continue;
      seen.add(id);
      let k = 0, sum = 0;
      for (let j = 0; j < 4; j++) if (J[i * 4 + j] >= 0 && W[i * 4 + j] > 1e-6) { k++; sum += W[i * 4 + j]; }
      skin.vertices++;
      if (!k) skin.none++; else if (k === 1) skin.one++; else skin.several++;
      if (k && Math.abs(sum - 1) > 1e-3) skin.unsummed++;
      skin.most = Math.max(skin.most, k);
    }
  }
  return {
    size: dims, min: box.min.map(mm), max: box.max.map(mm), triangles: nt, vertices: welded.n, vertexCopies: P.length / 3, meshes: m.meshes.length, morphs: m.morphs,
    materials: m.materials.map((x) => ({ name: x.name, triangles: x.tris, texture: x.map, alpha: x.alpha, doubleSided: x.double })),
    uv: { trianglesWithout: noUv },
    pieces: { count: n, list },
    edges: { open, ofThreeOrMore: many, degenerateTriangles: flat, smallestTriangle: Number.isFinite(least) ? Math.round(least * 1e8) / 100 : null },
    bones: { count: m.bones.length, list: m.bones.map((b) => ({ name: b.name, at: b.at.map(mm), parent: b.parent === null ? null : m.bones[b.parent].name })) },
    skin: m.bones.length ? skin : null,
  };
}

/** Geometry for whoever wants to count further themselves: millimetres, triangles, the first UV set, normals, bone weights by name. */
export function dump(m) {
  const r = (x) => Math.round(x * 1e6) / 1e3;
  return {
    units: "mm, Y up",
    positions: Array.from(m.P, r),
    triangles: Array.from(m.T),
    material: Array.from(m.mat), materials: m.materials.map((x) => x.name),
    uv: Array.from(m.UV, (x) => (Number.isNaN(x) ? null : Math.round(x * 1e6) / 1e6)),
    normals: m.N ? Array.from(m.N, (x) => Math.round(x * 1e4) / 1e4) : null,
    bones: m.bones.map((b) => b.name),
    joints: m.bones.length ? Array.from(m.J) : null,
    weights: m.bones.length ? Array.from(m.W, (x) => Math.round(x * 1e4) / 1e4) : null,
  };
}
