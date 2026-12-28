// Where a surface is cut, and its pieces laid flat.
import { cover, join, shape, stray } from "../uv/layout.js";
import { calm, flatten, weld } from "./surface.js";

/** Parts of a mesh that hang together, each by itself: { pos, index, corners: the corner of the mesh behind each of its own, faces: the triangle behind each of its own }. */
function bodies({ pos, index }) {
  const { id, n } = weld(pos), up = Int32Array.from({ length: n }, (_v, i) => i), find = (a) => { while (up[a] !== a) a = up[a] = up[up[a]]; return a; };
  for (let k = 0; k < index.length; k += 3) { const a = find(id[index[k]]); up[find(id[index[k + 1]])] = a; up[find(id[index[k + 2]])] = a; }
  const by = new Map();
  for (let f = 0; f < index.length / 3; f++) { const key = find(id[index[f * 3]]), l = by.get(key); if (l) l.push(f); else by.set(key, [f]); }
  return [...by.values()].map((faces) => only({ pos, index }, faces));
}
/** Some triangles of a mesh as a mesh of their own. */
function only({ pos, index }, faces) {
  const own = new Map(), ids = Uint32Array.from(faces.flatMap((f) => [0, 1, 2].map((k) => { const v = index[f * 3 + k]; if (!own.has(v)) own.set(v, own.size); return own.get(v); }))), corners = [...own.keys()];
  return { pos: Float64Array.from(corners.flatMap((v) => [pos[v * 3], pos[v * 3 + 1], pos[v * 3 + 2]])), index: ids, corners, faces };
}

/** xatlas over many meshes at once. Of each mesh: used - its corner behind each new one, ids - its triangles in new corners, uvs, group - the piece of each triangle (-1: it has no area and lies nowhere), by - the triangles of each
 *  piece, one - the first of the new corners that are one place of one piece: a corner with several normals comes several times. */
function pieces(x, meshes, cost) {
  const a = x.createAtlas();
  try {
    for (const m of meshes) if (a.addMesh({ positions: Float32Array.from(m.pos), indices: m.index })) throw new Error("no-cut");
    a.computeCharts({ maxCost: cost, maxIterations: 2 });
    a.packCharts();
    return meshes.map((_m, i) => {
      const got = a.getMesh(i), used = Uint32Array.from(got.vertices, (v) => v.xref), ids = Uint32Array.from(got.indices), uvs = Float64Array.from(got.vertices.flatMap((v) => v.uv)), by = new Map(), names = new Map(), group = new Int32Array(ids.length / 3);
      for (let f = 0; f < group.length; f++) { const c = got.vertices[ids[f * 3]].chartIndex; if (c < 0) { group[f] = -1; continue; } if (!names.has(c)) { names.set(c, names.size); by.set(names.get(c), []); } group[f] = names.get(c); by.get(group[f]).push(f); }
      const met = new Map(), one = used.map((_u, v) => { const p = got.vertices[v], key = `${p.chartIndex};${p.uv[0]};${p.uv[1]}`; if (!met.has(key)) met.set(key, v); return met.get(key); });
      return { used, ids, uvs, group, by, one };
    });
  } finally { a.destroy(); }
}
/** Slivers of a grown shape break up what is cut as it is, thin faces of a built one what was calmed: of each mesh the one with the shorter cuts is taken. */
function shorter(x, meshes, cost) {
  const soft = pieces(x, meshes.map((m) => ({ ...m, pos: calm(m.pos, m.index) })), cost), plain = pieces(x, meshes, cost);
  return meshes.map((m, i) => (border(m, soft[i]) <= border(m, plain[i]) ? soft[i] : plain[i]));
}
/** How long the cuts are: the edges that only one triangle has. */
function border(m, { used, ids, one }) {
  const met = new Map(), n = used.length, at = (v) => used[v] * 3;
  for (let k = 0; k < ids.length; k++) { const a = one[ids[k]], b = one[ids[k % 3 === 2 ? k - 2 : k + 1]], key = Math.min(a, b) * n + Math.max(a, b); met.set(key, (met.get(key) ?? 0) + 1); }
  let long = 0;
  for (const [key, times] of met) if (times === 1) { const a = at(Math.floor(key / n)), b = at(key % n); long += Math.hypot(m.pos[a] - m.pos[b], m.pos[a + 1] - m.pos[b + 1], m.pos[a + 2] - m.pos[b + 2]); }
  return long;
}

/** Each piece of a mesh by its real shape. Comes back: the pieces that fold over themselves. */
function lay(m, got, fine) {
  const folded = [], places = Float64Array.from({ length: got.used.length * 3 }, (_v, k) => m.pos[got.used[(k / 3) | 0] * 3 + (k % 3)]), tris = got.ids.map((v) => got.one[v]);
  for (const [c, faces] of got.by) {
    const p = only({ pos: places, index: tris }, faces);
    const flat = flatten(p.pos, p.index, Float64Array.from(p.corners.flatMap((v) => [got.uvs[v * 2], got.uvs[v * 2 + 1]])));
    p.corners.forEach((v, k) => { got.uvs[v * 2] = flat[k * 2]; got.uvs[v * 2 + 1] = flat[k * 2 + 1]; });
    if (folds(p, flat, fine)) folded.push(c);
  }
  got.one.forEach((o, v) => { got.uvs[v * 2] = got.uvs[o * 2]; got.uvs[v * 2 + 1] = got.uvs[o * 2 + 1]; });
  return folded;
}
/** Does a piece laid flat cover itself? fine: the size of a point of the texture on the surface. */
function folds(p, uv, fine) {
  const lo = [Infinity, Infinity], hi = [-Infinity, -Infinity], n = p.index.length / 3;
  for (let k = 0; k < uv.length; k++) { lo[k % 2] = Math.min(lo[k % 2], uv[k]); hi[k % 2] = Math.max(hi[k % 2], uv[k]); }
  const [w, h] = [0, 1].map((d) => Math.max(1, Math.min(2048, Math.ceil((hi[d] - lo[d]) / fine))));
  const P = Float64Array.from({ length: n * 9 }, (_v, k) => p.pos[p.index[(k / 3) | 0] * 3 + (k % 3)]), U = Float64Array.from({ length: n * 6 }, (_v, k) => (uv[p.index[k >> 1] * 2 + (k % 2)] - lo[k % 2]) / (hi[k % 2] - lo[k % 2] || 1)), S = { P, U, n };
  let cells = 0;
  for (const v of stray(cover(S, join(S, true), shape(S, w, h).side, new Set(), w, h), 100)) cells += v;
  return cells >= 4;
}

/** x: xatlas; parts: [{ pos, index }] in metres; cost: how much a piece may bend before a new one begins; fine: the size of a point of the texture on the surface. For each part: used - its corner behind each new
 *  one, ids - its triangles in new corners, uvs - the new corners laid flat, in metres; group - the piece of each triangle; bare: triangles without an area, which lie nowhere. */
export function cut(x, parts, cost, fine) {
  const all = parts.map(bodies), best = shorter(x, all.flat(), cost);
  let next = 0, at = 0;
  return all.map((own) => {
    const used = [], uvs = [], ids = new Uint32Array(own.reduce((s, m) => s + m.index.length, 0)), group = new Uint32Array(ids.length / 3), bare = [];
    const put = (m, got) => {
      const first = used.length;
      for (const v of got.used) used.push(m.corners[v]);
      for (const v of got.uvs) uvs.push(v);
      for (let f = 0; f < got.group.length; f++) { const to = m.faces[f]; for (let k = 0; k < 3; k++) ids[to * 3 + k] = first + got.ids[f * 3 + k]; group[to] = got.group[f] < 0 ? 0 : next + 1 + got.group[f]; if (got.group[f] < 0) bare.push(to); }
      next += got.by.size;
    };
    for (const m of own) smooth(x, m, best[at++], cost, fine, put, 0);
    return { used: Uint32Array.from(used), uvs: Float32Array.from(uvs), ids, group, bare };
  });
}
/** Lays a mesh flat; a piece that folds over itself is cut again, smaller. */
function smooth(x, m, got, cost, fine, put, deep) {
  const folded = lay(m, got, fine);
  if (!folded.length || deep >= 5) { put(m, got); return; }
  const again = folded.flatMap((c) => got.by.get(c)), bad = new Set(again), rest = got.ids.length / 3 - again.length;
  const piece = (faces) => { const p = only(m, faces); return { ...p, corners: p.corners.map((v) => m.corners[v]), faces: faces.map((f) => m.faces[f]) }; };
  if (rest) {
    const keep = [...got.group.keys()].filter((f) => !bad.has(f)), p = only({ pos: new Float64Array(got.used.length * 3), index: got.ids }, keep), by = new Map(), group = new Int32Array(keep.length), names = new Map();
    keep.forEach((f, k) => { const c = got.group[f]; if (c < 0) { group[k] = -1; return; } if (!names.has(c)) { names.set(c, names.size); by.set(names.get(c), []); } group[k] = names.get(c); by.get(group[k]).push(k); });
    put({ ...m, faces: keep.map((f) => m.faces[f]) }, { used: p.corners.map((v) => got.used[v]), uvs: p.corners.flatMap((v) => [got.uvs[v * 2], got.uvs[v * 2 + 1]]), ids: p.index, group, by });
  }
  const less = cost / 2;
  for (const c of folded) { const p = piece(got.by.get(c)); smooth(x, p, shorter(x, [p], less)[0], less, fine, put, deep + 1); }
}
