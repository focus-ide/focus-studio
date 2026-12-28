// Where a surface is cut: xatlas proposes pieces, those that fit together are joined again (join.js), each lies flat by its real shape (surface.js).
import { twins } from "./twins.js";
import { calm, creases, flatten, folds, mesh, strain } from "./surface.js";
import { join, trim } from "./join.js";

/** A layout in the making. Of a body { pos, index } it holds vert: the corner of the layout under each corner of each triangle, uv: where the corners of the layout lie, piece: which piece a triangle belongs to (-1: it has no area
 *  and lies nowhere), n: so many pieces. Corners of the body that are one place in one piece are one corner here, however many normals meet there. */
const layoutOf = (faces) => ({ vert: new Uint32Array(faces * 3), uv: [], piece: new Int32Array(faces).fill(-1), n: 0 });

/** Parts of a mesh that hang together, each by itself, with faces: which triangles of the mesh they are. */
export function bodies(m) {
  const { index } = m, { id, n } = mesh(m), up = Int32Array.from({ length: n }, (_v, i) => i), find = (a) => { while (up[a] !== a) a = up[a] = up[up[a]]; return a; }, by = new Map();
  for (let k = 0; k < index.length; k += 3) { const a = find(id[index[k]]); up[find(id[index[k + 1]])] = a; up[find(id[index[k + 2]])] = a; }
  for (let f = 0; f < index.length / 3; f++) { const key = find(id[index[f * 3]]), l = by.get(key); if (l) l.push(f); else by.set(key, [f]); }
  return [...by.values()].map((faces) => some(m, faces));
}
/** Some triangles of a mesh as a mesh of their own. */
export function some({ pos, index, normals }, faces) {
  const own = new Map(), ids = new Uint32Array(faces.length * 3);
  faces.forEach((f, i) => { for (let k = 0; k < 3; k++) { const v = index[f * 3 + k]; let o = own.get(v); if (o === undefined) own.set(v, o = own.size); ids[i * 3 + k] = o; } });
  const of = (all) => { const out = new all.constructor(own.size * 3); for (const [v, o] of own) for (let c = 0; c < 3; c++) out[o * 3 + c] = all[v * 3 + c]; return out; };
  return { pos: of(pos), index: ids, faces, ...(normals ? { normals: of(normals) } : {}) };
}

/** What xatlas makes of many bodies at once. sharp: over an edge sharper than that (its cosine) no piece goes. */
function proposed(x, list, sharp, cost) {
  const a = x.createAtlas();
  try {
    const smooth = list.map((m) => creases(m, sharp));
    for (const m of smooth) if (a.addMesh({ positions: Float32Array.from(m.pos), normals: m.normals, indices: m.index })) throw new Error("no-cut");
    // the time a piece takes grows faster than the piece: on a dense surface they are kept small, join() makes them large
    const faces = list.reduce((s, m) => s + m.index.length / 3, 0), area = list.reduce((s, m) => s + mesh(m).area, 0);
    a.computeCharts({ maxCost: cost, maxIterations: 1, normalSeamWeight: 1001, maxChartArea: faces > DENSE ? (area * PIECE) / faces : 0 });
    a.packCharts();
    return list.map((m, i) => {
      const got = a.getMesh(i), L = layoutOf(m.index.length / 3), corner = new Map(), names = new Map();
      for (let f = 0; f < L.piece.length; f++) {
        const c = got.vertices[got.indices[f * 3]].chartIndex;
        if (c < 0) continue;
        if (!names.has(c)) names.set(c, L.n++);
        L.piece[f] = names.get(c);
        for (let k = 0; k < 3; k++) {
          const v = got.vertices[got.indices[f * 3 + k]], key = `${c};${v.uv[0]};${v.uv[1]}`;
          if (!corner.has(key)) { corner.set(key, L.uv.length / 2); L.uv.push(...v.uv); }
          L.vert[f * 3 + k] = corner.get(key);
        }
      }
      return L;
    });
  } finally { a.destroy(); }
}
/** From so many triangles on a model is dense, and a piece of it holds about so many to begin with. */
const DENSE = 20000, PIECE = 1500;
/** Slivers of a grown shape break up what is cut as it is, thin faces of a built one what was calmed: of each body the layout with the shorter cuts is taken. */
function shorter(x, list, sharp, cost) {
  const soft = proposed(x, list.map((m) => ({ pos: calm(m), index: m.index, normals: m.normals })), sharp, cost);
  if (list.some((m) => m.index.length / 3 > 2 * DENSE)) return soft; // (nobody builds so many triangles by hand)
  const plain = proposed(x, list, sharp, cost);
  return list.map((m, i) => (border(m, soft[i]) <= border(m, plain[i]) ? soft[i] : plain[i]));
}
/** How long the cuts are: the edges of the layout that only one triangle has. */
function border(m, L) {
  const met = new Map(), n = L.uv.length / 2;
  for (let k = 0; k < L.vert.length; k++) if (L.piece[(k / 3) | 0] >= 0) { const e = k % 3 === 2 ? k - 2 : k + 1, a = L.vert[k], b = L.vert[e], key = Math.min(a, b) * n + Math.max(a, b); met.set(key, met.has(key) ? -1 : k); }
  let long = 0;
  for (const k of met.values()) if (k >= 0) { const a = m.index[k] * 3, b = m.index[k % 3 === 2 ? k - 2 : k + 1] * 3; long += Math.hypot(m.pos[a] - m.pos[b], m.pos[a + 1] - m.pos[b + 1], m.pos[a + 2] - m.pos[b + 2]); }
  return long;
}

/** The triangles of each piece. */
export function pieces(L) {
  const out = Array.from({ length: L.n }, () => []);
  L.piece.forEach((p, f) => { if (p >= 0) out[p].push(f); });
  return out;
}
/** A piece by itself: P: places of its corners, tris: its triangles in them, uv: where they lie, corners: which corners of the layout they are. vert: the corner of the layout under each corner of each triangle, at(v): where it lies. */
export function taken(m, vert, faces, at) {
  const own = new Map(), tris = new Uint32Array(faces.length * 3), P = [], uv = [];
  faces.forEach((f, i) => { for (let k = 0; k < 3; k++) {
    const v = vert[f * 3 + k];
    let o = own.get(v);
    if (o === undefined) { own.set(v, o = own.size); const c = m.index[f * 3 + k] * 3; P.push(m.pos[c], m.pos[c + 1], m.pos[c + 2]); uv.push(...at(v)); }
    tris[i * 3 + k] = o;
  } });
  return { P: Float64Array.from(P), tris, uv: Float64Array.from(uv), corners: [...own.keys()] };
}

/** Every piece of a body is laid flat; one that folds over itself is cut again, smaller. */
function lay(x, m, L, how, cost, deep = 0) {
  for (const faces of pieces(L)) {
    const p = taken(m, L.vert, faces, (v) => [L.uv[v * 2], L.uv[v * 2 + 1]]);
    flatten(p, 12);
    if (deep >= 5 || !folds(p, how.fine)) { p.corners.forEach((v, k) => { L.uv[v * 2] = p.uv[k * 2]; L.uv[v * 2 + 1] = p.uv[k * 2 + 1]; }); continue; }
    const part = some(m, faces), [again] = shorter(x, [part], how.sharp, cost / 2), first = L.uv.length / 2, old = L.piece[faces[0]];
    lay(x, part, again, how, cost / 2, deep + 1);
    for (const v of again.uv) L.uv.push(v);
    faces.forEach((f, i) => { const q = again.piece[i]; L.piece[f] = q < 0 ? -1 : q === 0 ? old : L.n + q - 1; for (let k = 0; k < 3; k++) L.vert[f * 3 + k] = first + again.vert[i * 3 + k]; });
    L.n += Math.max(0, again.n - 1);
  }
}

/** The cuts that are left are straightened, if the pieces lie as well after it. */
function straight(m, L, how) {
  const was = { vert: Uint32Array.from(L.vert), uv: [...L.uv], piece: Int32Array.from(L.piece), n: L.n };
  if (!trim(m, L, how.sharp)) return;
  for (const faces of pieces(L)) {
    const p = taken(m, L.vert, faces, (v) => [L.uv[v * 2], L.uv[v * 2 + 1]]);
    flatten(p, 12);
    if (folds(p, how.fine) || strain(p).mean > how.mean * 1.02) { Object.assign(L, was); return; }
    p.corners.forEach((v, k) => { L.uv[v * 2] = p.uv[k * 2]; L.uv[v * 2 + 1] = p.uv[k * 2 + 1]; });
  }
}

/** x: xatlas; parts: [{ pos, index, normals? }] in metres; how: { sharp: the cosine of the angle from which on an edge is always cut, mean: how much a piece may be stretched on the average, size: the side of the texture in points,
 *  seen(at, up): how well the surface is seen at a place, 0..1, stack: "none", or what may lie over each other: "copies", "halves" }. For each part { corners: its corner behind each corner
 *  of the new layout, ids: its triangles in the new corners, uvs: these laid flat, in metres, group: the piece of each triangle, 0: none, like: for a corner that shares the place of another one [part, corner] }. */
export function cut(x, parts, o) {
  const list = parts.flatMap((p, part) => bodies(p).map((m) => Object.assign(m, { part }))), { lead, as } = twins(list, o.stack), first = shorter(x, lead, o.sharp, COST);
  // side: about as large the square will be on the surface; fine: a point of the texture there, were it full
  const area = lead.reduce((s, m) => s + mesh(m).area, 0), how = { ...o, side: Math.sqrt(area / 0.6), fine: Math.sqrt(area) / o.size };
  const out = parts.map((p) => ({ ids: new Uint32Array(p.index.length), group: new Uint32Array(p.index.length / 3), corners: [], uvs: [], like: new Map(), met: new Map() }));
  let next = 0;
  lead.forEach((m, n) => {
    const L = first[n], home = new Map();
    trim(m, L, how.sharp);
    lay(x, m, L, how, COST);
    join(m, L, how);
    straight(m, L, how);
    as[n].forEach(({ body, face, of, corners }, i) => {
      const { part, faces } = list[body], to = out[part], f = faces[face], none = L.piece[of] < 0, own = i < L.piece.length; // (its own triangles come first, copies after them)
      if (own && !none) to.group[f] = next + L.piece[of] + 1;
      for (let k = 0; k < 3; k++) { // (a corner of the part comes once for every place it has in the layout)
        const v = parts[part].index[f * 3 + k], w = L.vert[of * 3 + corners[k]], key = none ? `${v}` : `${v};${n};${w}`;
        let c = to.met.get(key);
        if (c === undefined) { to.met.set(key, c = to.corners.length); to.corners.push(v); to.uvs.push(...(none ? [0, 0] : [L.uv[w * 2], L.uv[w * 2 + 1]])); }
        to.ids[f * 3 + k] = c;
        if (none) continue;
        if (own) { if (!home.has(w)) home.set(w, [part, c]); continue; }
        const at = home.get(w);
        if (at[0] !== part || at[1] !== c) to.like.set(c, at);
      }
    });
    next += L.n;
  });
  return out.map(({ ids, group, corners, uvs, like }) => ({ ids, group, corners: Uint32Array.from(corners), uvs: Float32Array.from(uvs), like }));
}
/** How much a piece of xatlas may bend: small ones to begin with, what fits together is joined after. */
const COST = 0.7;
