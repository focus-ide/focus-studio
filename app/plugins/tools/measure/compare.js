// Several files of one thing (.glb, .fbx, .blend, the generator's own) against the first: what is the same and what is not. A file in
// other units or with another axis up is first turned to stand like the first, and that is said as a fact, not as a change.
import { boxOf, partName, pieces, places, weld } from "./scene.js";
import { tree, nearest } from "../_lib/bvh.js";

const mm = (x) => Math.round(x * 1e5) / 100;
// the units files are written in, as metres of one unit; the first is the first file's own
const SCALES = [1, 0.01, 100, 0.001, 1000, 0.0254, 1 / 0.0254, 0.1, 10];
const UNIT = new Map([[1, ""], [0.01, "cm"], [100, "1/100 m"], [0.001, "mm"], [1000, "km"], [0.0254, "in"], [1 / 0.0254, "1/0.0254 m"], [0.1, "dm"], [10, "10 m"]]);

/** The 24 turns that put axes onto axes: rows of a 3×3 matrix, each row one axis with a sign. */
const TURNS = (() => {
  const out = [];
  for (const p of [[0, 1, 2], [0, 2, 1], [1, 0, 2], [1, 2, 0], [2, 0, 1], [2, 1, 0]]) for (let s = 0; s < 8; s++) {
    const sign = [s & 1 ? -1 : 1, s & 2 ? -1 : 1, s & 4 ? -1 : 1], R = [0, 1, 2].map((r) => [0, 1, 2].map((c) => (c === p[r] ? sign[r] : 0)));
    const det = R[0][0] * (R[1][1] * R[2][2] - R[1][2] * R[2][1]) - R[0][1] * (R[1][0] * R[2][2] - R[1][2] * R[2][0]) + R[0][2] * (R[1][0] * R[2][1] - R[1][1] * R[2][0]);
    if (det > 0) out.push(R);
  }
  // the turn that changes nothing goes first, so that it wins every tie
  return out.sort((a, b) => Number(b[0][0] === 1 && b[1][1] === 1 && b[2][2] === 1) - Number(a[0][0] === 1 && a[1][1] === 1 && a[2][2] === 1));
})();
const AXES = ["X", "Y", "Z"];

const turn = (R, s, t, x, y, z) => [0, 1, 2].map((r) => s * (R[r][0] * x + R[r][1] * y + R[r][2] * z) + t[r]);

/** The nearest place of A within tol of a point, or -1: places are welded exactly, the tolerance is only for looking them up, so two corners
 *  nearer than it stay two. */
function finder(A, tol) {
  const known = places(A.at, tol);
  for (let p = 0; p < A.n; p++) known.put(p);
  return known.near;
}

/** How the other stands against the first: { R, s, t, matched } with the most vertices of the other on vertices of the first. A symmetric
 *  thing stands on itself in several turns: of those, the one where UV and normals agree too. */
function align(a, b, find, tol, corners) {
  const da = a.box.max.map((x, k) => x - a.box.min[k]), db = b.box.max.map((x, k) => x - b.box.min[k]);
  const ca = a.box.min.map((x, k) => (x + a.box.max[k]) / 2), cb = b.box.min.map((x, k) => (x + b.box.max[k]) / 2);
  const step = Math.max(1, Math.floor(b.P.length / 3 / 3000)), tries = [];
  for (const s of SCALES) for (const R of TURNS) {
    const d = [0, 1, 2].map((r) => s * Math.abs(R[r][0] * db[0] + R[r][1] * db[1] + R[r][2] * db[2]));
    if (d.some((x, k) => Math.abs(x - da[k]) > 0.02 * Math.max(da[k], a.size * 0.01))) continue;
    const c = turn(R, s, [0, 0, 0], ...cb);
    tries.push({ R, s, t: [0, 0, 0] }, { R, s, t: ca.map((x, k) => x - c[k]) });
  }
  if (!tries.length) tries.push({ R: TURNS[0], s: 1, t: [0, 0, 0] });
  let best = null;
  for (const x of tries) {
    let hit = 0, all = 0, alike = 0;
    for (let i = 0; i < b.P.length / 3; i += step) {
      all++;
      const p = find(...turn(x.R, x.s, x.t, b.P[i * 3], b.P[i * 3 + 1], b.P[i * 3 + 2]));
      if (p < 0) continue;
      hit++;
      const list = corners.get(p) ?? [], n = b.N ? turn(x.R, 1, [0, 0, 0], b.N[i * 3], b.N[i * 3 + 1], b.N[i * 3 + 2]) : null;
      if (list.some((v) => Math.abs(a.UV[v * 2] - b.UV[i * 2]) < 1e-4 && Math.abs(a.UV[v * 2 + 1] - b.UV[i * 2 + 1]) < 1e-4)) alike++;
      if (n && a.N && list.some((v) => a.N[v * 3] * n[0] + a.N[v * 3 + 1] * n[1] + a.N[v * 3 + 2] * n[2] > 0.999)) alike++;
    }
    x.matched = all ? hit / all : 0;
    x.alike = all ? alike / all : 0;
    // a shift of the whole has to win clearly: else the file stands where it stands
    const lead = Math.hypot(...x.t) > tol ? 0.01 : 0;
    if (!best || x.matched > best.matched + lead + 0.005 || (x.matched >= best.matched - 0.005 + lead && x.alike > best.alike + 1e-9)) best = x;
  }
  return best;
}

/** The pieces of a model: { of: piece of each triangle, list: [{ name, tris, verts, center, size }] }; P: where its points stand. */
function partsOf(m, P, id) {
  const { piece, n } = pieces(m.T, id), list = Array.from({ length: n }, () => ({ name: "", tris: 0, verts: new Set() }));
  for (let t = 0; t < piece.length; t++) { const p = list[piece[t]]; if (!p.tris++) p.name = partName(m, t); for (let k = 0; k < 3; k++) p.verts.add(m.T[t * 3 + k]); }
  for (const p of list) { const b = boxOf(P, [...p.verts]); p.center = b.min.map((x, k) => (x + b.max[k]) / 2); p.size = b.min.map((x, k) => b.max[k] - x); }
  return { of: piece, list };
}

/** Pieces that are the same and stand elsewhere: { moved: [{ name, by (m), n }], a, b: the numbers of these pieces in the first and in the other }. offA, offB: the pieces
 *  with a point off the other file; B: the points of the other, put to stand like the first. */
function movedParts(pa, pb, offA, offB, B, find, tol) {
  const moved = [], a = new Set(), b = new Set();
  for (const j of offB) {
    const q = pb.list[j], like = [...offA].filter((i) => !a.has(i) && pa.list[i].tris === q.tris && pa.list[i].size.every((x, k) => Math.abs(x - q.size[k]) <= 2 * tol));
    const far = (i) => pa.list[i].center.map((x, k) => q.center[k] - x);
    for (const i of like.sort((x, y) => (pb.list[j].name === pa.list[y].name) - (pb.list[j].name === pa.list[x].name) || Math.hypot(...far(x)) - Math.hypot(...far(y)))) {
      const by = far(i);
      if (![...q.verts].every((v) => find(B[v * 3] - by[0], B[v * 3 + 1] - by[1], B[v * 3 + 2] - by[2]) >= 0)) continue;
      a.add(i); b.add(j);
      const same = moved.find((x) => x.name === pa.list[i].name && x.by.every((y, k) => Math.abs(y - by[k]) <= 2 * tol));
      if (same) same.n++; else moved.push({ name: pa.list[i].name, by, n: 1 });
      break;
    }
  }
  return { moved, a, b };
}

/** One other file against the first. set: { move (m) }. Everything of the other is first put into the first's units and axes. */
export function against(a, b, set) {
  const exact = a.size * 1e-7, tol = Math.max(set.move, exact), A = weld(a.P, exact), find = finder(A, tol), na = a.T.length / 3, nbT = b.T.length / 3, nb = b.P.length / 3;
  // the corners of the first that stand at each of its places
  const corners = new Map();
  for (let k = 0; k < a.T.length; k++) { const v = a.T[k], p = A.id[v]; (corners.get(p) ?? corners.set(p, []).get(p)).push(v); }
  const fit = align(a, b, find, tol, corners), { R, s, t } = fit;
  const unit = s === 1 ? null : UNIT.get(s) ?? `×${s}`, turned = !(R[0][0] === 1 && R[1][1] === 1 && R[2][2] === 1);
  const upAxis = R[1].findIndex((x) => x !== 0), up = turned ? `${R[1][upAxis] < 0 ? "-" : "+"}${AXES[upAxis]}` : null;
  const B = new Float64Array(nb * 3), on = new Int32Array(nb);
  for (let i = 0; i < nb; i++) { B.set(turn(R, s, t, b.P[i * 3], b.P[i * 3 + 1], b.P[i * 3 + 2]), i * 3); on[i] = find(B[i * 3], B[i * 3 + 1], B[i * 3 + 2]); }
  const BN = b.N ? new Float64Array(nb * 3).map((_x, j) => { const i = Math.floor(j / 3); return turn(R, 1, [0, 0, 0], b.N[i * 3], b.N[i * 3 + 1], b.N[i * 3 + 2])[j % 3]; }) : null;

  // triangles paired one to one by the places of their corners
  const key = (x, y, z) => [x, y, z].sort((m, n) => m - n).join(","), byPlaces = new Map();
  for (let j = 0; j < na; j++) { const k = key(A.id[a.T[j * 3]], A.id[a.T[j * 3 + 1]], A.id[a.T[j * 3 + 2]]); (byPlaces.get(k) ?? byPlaces.set(k, []).get(k)).push(j); }
  const pairOf = new Int32Array(nbT).fill(-1), aPaired = new Uint8Array(na);
  for (let k = 0; k < nbT; k++) {
    const p = [0, 1, 2].map((c) => on[b.T[k * 3 + c]]);
    if (p.some((x) => x < 0)) continue;
    const j = (byPlaces.get(key(...p)) ?? []).find((x) => !aPaired[x]);
    if (j !== undefined) { pairOf[k] = j; aPaired[j] = 1; }
  }

  // corner by corner: on a pair of triangles the corner at the same place, else (another split of a face) the nearest of those at the place
  // each corner on its own: an attribute is compared where both have it, and counted as lost or added where only one has
  const pixels = (j) => a.materials[a.mat[j]]?.map ?? null, hasN = (N, v) => !!N && N[v * 3] ** 2 + N[v * 3 + 1] ** 2 + N[v * 3 + 2] ** 2 > 0.25;
  const worst = () => ({ raw: 0, at: null });
  const uv = worst(), uvUnits = worst(), normal = worst(), weight = worst(), uvN = { compared: 0, lost: 0, added: 0 }, nN = { compared: 0, lost: 0, added: 0 };
  let paired = 0, byPlace = 0, flipped = 0, otherMat = 0, weighed = 0;
  const weights = (m, i) => { const w = new Map(); for (let k = 0; k < 4; k++) { const j = m.J[i * 4 + k]; if (j >= 0 && m.W[i * 4 + k] > 0) w.set(m.bones[j].name, (w.get(m.bones[j].name) ?? 0) + m.W[i * 4 + k]); } return w; };
  const bonesBoth = a.bones.length && b.bones.length;
  const corner = (vb, cands, j) => {
    const at = B.subarray(vb * 3, vb * 3 + 3);
    if (!cands.length) return;
    const ub = [b.UV[vb * 2], b.UV[vb * 2 + 1]], withUV = cands.filter((va) => !Number.isNaN(a.UV[va * 2]));
    if (Number.isNaN(ub[0])) { if (withUV.length) uvN.lost++; }
    else if (!withUV.length) uvN.added++;
    else {
      uvN.compared++;
      let best = Infinity, px = null;
      for (const va of withUV) {
        const map = pixels(j ?? cornerTri(a, va)), du = Math.abs(a.UV[va * 2] - ub[0]), dv = Math.abs(a.UV[va * 2 + 1] - ub[1]);
        const x = map ? Math.max(du * map[0], dv * map[1]) : Math.max(du, dv);
        if (x < best) { best = x; px = map; }
      }
      const w = px ? uv : uvUnits;
      if (best > w.raw) { w.raw = best; w.at = at; }
    }
    const withN = cands.filter((va) => hasN(a.N, va));
    if (!hasN(BN, vb)) { if (withN.length) nN.lost++; }
    else if (!withN.length) nN.added++;
    else {
      nN.compared++;
      let best = 180;
      // the angle by atan2: acos loses small angles near 1
      for (const va of withN) {
        const p = [a.N[va * 3], a.N[va * 3 + 1], a.N[va * 3 + 2]], q = [BN[vb * 3], BN[vb * 3 + 1], BN[vb * 3 + 2]];
        const x = [p[1] * q[2] - p[2] * q[1], p[2] * q[0] - p[0] * q[2], p[0] * q[1] - p[1] * q[0]];
        best = Math.min(best, (Math.atan2(Math.hypot(...x), p[0] * q[0] + p[1] * q[1] + p[2] * q[2]) * 180) / Math.PI);
      }
      if (best > normal.raw) { normal.raw = best; normal.at = at; }
    }
    const wb = bonesBoth ? weights(b, vb) : null, was = bonesBoth ? cands.map((va) => weights(a, va)) : [];
    // a corner counts as weighed when one side has weights there
    if (bonesBoth && (wb.size || was.some((w) => w.size))) {
      weighed++;
      let best = Infinity;
      for (const wa of was) {
        let d = 0;
        for (const k of new Set([...wa.keys(), ...wb.keys()])) d = Math.max(d, Math.abs((wa.get(k) ?? 0) - (wb.get(k) ?? 0)));
        best = Math.min(best, d);
      }
      if (best > weight.raw) { weight.raw = best; weight.at = at; }
    }
  };
  for (let k = 0; k < nbT; k++) {
    const j = pairOf[k];
    if (j >= 0) {
      paired++;
      const pa = [0, 1, 2].map((c) => A.id[a.T[j * 3 + c]]), pb = [0, 1, 2].map((c) => on[b.T[k * 3 + c]]);
      // the same corners the other way round: the face looks the other way
      const shift = pa.indexOf(pb[0]);
      if (pa[(shift + 1) % 3] !== pb[1]) flipped++;
      if (a.materials[a.mat[j]].name !== b.materials[b.mat[k]].name) otherMat++;
      // corner to corner one to one, also where two corners of a triangle stand at one place
      const free = [true, true, true];
      for (let c = 0; c < 3; c++) { const x = [0, 1, 2].find((q) => free[q] && pa[q] === pb[c]); free[x] = false; corner(b.T[k * 3 + c], [a.T[j * 3 + x]], j); }
    } else {
      for (let c = 0; c < 3; c++) { const vb = b.T[k * 3 + c]; if (on[vb] >= 0) { byPlace++; corner(vb, corners.get(on[vb]) ?? [], undefined); } }
    }
  }

  // how far the surfaces are apart, both ways: at vertices, and at the centres and the middles of the edges of triangles without a pair
  const trA = tree(a.P, a.T), trB = tree(B, b.T), to = [], back = [];
  // each point with the piece it is of
  const partsA = partsOf(a, a.P, A.id), own = weld(b.P, b.size * 1e-7), partsB = partsOf(b, B, own.id);
  const pieceAt = (parts, m, n, place) => { const of = new Int32Array(n).fill(-1); for (let k = 0; k < m.T.length; k++) of[place ? place[m.T[k]] : m.T[k]] = parts.of[Math.floor(k / 3)]; return of; };
  const ofB = pieceAt(partsB, b, nb), ofA = pieceAt(partsA, a, A.n, A.id);
  const far = (list, tr, x, y, z, exact, piece) => { const d = exact ? 0 : nearest(tr, x, y, z)?.d ?? Infinity; list.push({ d, p: [x, y, z], piece }); };
  for (let i = 0; i < nb; i++) far(to, trA, B[i * 3], B[i * 3 + 1], B[i * 3 + 2], on[i] >= 0, ofB[i]);
  for (let p = 0; p < A.n; p++) far(back, trB, A.at[p * 3], A.at[p * 3 + 1], A.at[p * 3 + 2], false, ofA[p]);
  const probes = (P, T, k) => { const v = [0, 1, 2].map((c) => [P[T[k * 3 + c] * 3], P[T[k * 3 + c] * 3 + 1], P[T[k * 3 + c] * 3 + 2]]); return [v[0].map((x, i) => (x + v[1][i] + v[2][i]) / 3), ...[0, 1, 2].map((c) => v[c].map((x, i) => (x + v[(c + 1) % 3][i]) / 2))]; };
  for (let k = 0; k < nbT; k++) if (pairOf[k] < 0) for (const p of probes(B, b.T, k)) far(to, trA, ...p, false, partsB.of[k]);
  for (let j = 0; j < na; j++) if (!aPaired[j]) for (const p of probes(a.P, a.T, j)) far(back, trB, ...p, false, partsA.of[j]);
  // a part that is the same and stands elsewhere is told by its name and its shift, and left out of what is told of the surface
  const offs = (list) => new Set(list.filter((x) => x.d > set.move).map((x) => x.piece)), offA = offs(back), offB = offs(to), went = movedParts(partsA, partsB, offA, offB, B, find, tol);
  const others = (off, known, parts) => [...new Set([...off].filter((i) => !known.has(i)).map((i) => parts.list[i].name))];
  const stats = (all, known, parts) => {
    const list = all.filter((x) => !known.has(x.piece)), off = list.filter((x) => x.d > set.move), worstOne = off.reduce((m, x) => (!m || x.d > m.d ? x : m), null), v = Float64Array.from(list.map((x) => x.d)).sort();
    const q = (f) => (v.length ? v[Math.min(v.length - 1, Math.floor(f * (v.length - 1)))] : 0);
    return { off: off.length, of: list.length, raw: worstOne ? worstOne.d : 0, most: worstOne ? mm(worstOne.d) : 0, at: worstOne ? worstOne.p.map(mm) : null, part: worstOne ? parts.list[worstOne.piece].name : null, p50: mm(q(0.5)), p95: mm(q(0.95)) };
  };

  // bones by name and by whose child they are; materials by name and by how they are drawn
  const parentOf = (m) => new Map(m.bones.map((x) => [x.name, x.parent === null ? null : m.bones[x.parent].name]));
  const pa = parentOf(a), pb = parentOf(b);
  const matB = new Map(b.materials.map((x) => [x.name, x]));
  const drawn = a.poor || b.poor ? [] : a.materials.flatMap((x) => { const y = matB.get(x.name); return y && (y.alpha !== x.alpha || y.double !== x.double) ? [{ name: x.name, alpha: [x.alpha, y.alpha], doubleSided: [x.double, y.double] }] : []; });
  const at = (w) => (w.at ? Array.from(w.at, mm) : null), round = (x, k) => Math.round(x * k) / k;
  const db = b.box.max.map((x, k) => x - b.box.min[k]);
  return {
    stands: { unit, up, shift: Math.hypot(...t) > tol ? t.map(mm) : null, matched: round(fit.matched * 100, 10) },
    // the size along the first's axes
    size: [0, 1, 2].map((r) => mm(s * Math.abs(R[r][0] * db[0] + R[r][1] * db[1] + R[r][2] * db[2]))),
    triangles: nbT, vertices: own.n,
    materials: b.materials.map((x) => x.name), drawn, otherMaterial: otherMat,
    pairs: { triangles: paired, of: nbT, firstWithout: na - aPaired.reduce((n, x) => n + x, 0), byPlace, flipped },
    moved: went.moved.map((x) => ({ name: x.name, by: x.by.map(mm), pieces: x.n })),
    move: { ...stats(to, went.b, partsB), parts: others(offB, went.b, partsB) }, back: { ...stats(back, went.a, partsA), parts: others(offA, went.a, partsA) },
    uv: { ...uvN, raw: uv.raw, most: round(uv.raw, 100), rawUnits: uvUnits.raw, mostUnits: round(uvUnits.raw, 1e5), at: at(uv.raw ? uv : uvUnits) },
    normal: { ...nN, raw: normal.raw, most: round(normal.raw, 10), at: at(normal) },
    bones: b.bones.length, bonesMissing: [...pa.keys()].filter((x) => !pb.has(x)), bonesExtra: [...pb.keys()].filter((x) => !pa.has(x)),
    bonesMoved: [...pa.keys()].filter((x) => pb.has(x) && pa.get(x) !== pb.get(x)),
    weight: bonesBoth && weighed ? { compared: weighed, raw: weight.raw, most: round(weight.raw, 1000), at: at(weight) } : null,
  };
}

// which triangle a corner belongs to: the first that uses it
function cornerTri(m, v) {
  if (!m.cornerOf) { m.cornerOf = new Int32Array(m.P.length / 3).fill(-1); for (let k = 0; k < m.T.length; k++) if (m.cornerOf[m.T[k]] < 0) m.cornerOf[m.T[k]] = Math.floor(k / 3); }
  return m.cornerOf[v];
}
