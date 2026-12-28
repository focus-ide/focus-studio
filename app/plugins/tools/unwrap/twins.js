// Parts of a model that are the same thing over again: they may share one place of the texture.
import { some } from "./charts.js";
import { mesh } from "./surface.js";

const FLIPS = [[1, 1, 1], [-1, 1, 1], [1, -1, 1], [1, 1, -1]];
/** Two places are one when they are this near, as a share of the size of the body. */
const NEAR = 2e-4;

/** list: bodies { pos, index }; stack: "none", "copies": bodies that are one thing, turned or mirrored, are taken together, "halves": and the two sides of a body that is alike left and right too. Comes back { lead: the bodies to lay flat, as: for each of them how its triangles stand to the bodies of the
 *  list: [{ body, face: in the list, of: its triangle, corners: which corner of that one each of its three is }] }. */
export function twins(list, stack) {
  const lead = [], as = [], seen = new Map();
  const add = (m, body, faces) => { lead.push(m); as.push(faces.map((face, of) => ({ body, face, of, corners: [0, 1, 2] }))); return lead.length - 1; };
  list.forEach((m, body) => {
    const key = `${m.index.length};${mesh(m).n}`, alike = stack === "none" ? [] : seen.get(key) ?? [];
    for (const { place, whole } of alike) {
      const pairs = sameOrder(whole, m) ?? FLIPS.reduce((got, flip) => got ?? matched(whole, m, flip), undefined);
      if (!pairs) continue;
      // (of a leader that is only a half itself both sides go to that half)
      for (const p of pairs) { const q = place(p.of); as[q.lead].push({ body, face: p.face, of: q.of, corners: p.corners.map((k) => q.corners[k]) }); }
      return;
    }
    const all = [...Array(m.index.length / 3).keys()], half = stack === "halves" && FLIPS.slice(1).reduce((got, flip) => got ?? halved(m, flip), undefined);
    let place;
    if (half) {
      const at = add(some(m, half.first), body, half.first), where = new Map(half.first.map((f, i) => [f, i])), other = new Map(half.second.map((p) => [p.face, p]));
      for (const p of half.second) as[at].push({ body, face: p.face, of: where.get(p.of), corners: p.corners });
      place = (f) => (where.has(f) ? { lead: at, of: where.get(f), corners: [0, 1, 2] } : { lead: at, of: where.get(other.get(f).of), corners: other.get(f).corners });
    } else { const at = add(m, body, all); place = (f) => ({ lead: at, of: f, corners: [0, 1, 2] }); }
    seen.set(key, [...alike, { place, whole: m }]);
  });
  return { lead, as };
}

/** The same numbers in the same order and all edges as long: a copy, however it is turned. */
function sameOrder(a, b) {
  if (!a.index.every((v, k) => v === b.index[k])) return undefined;
  const long = (m, k) => { const [p, q] = [m.index[k] * 3, m.index[k % 3 === 2 ? k - 2 : k + 1] * 3]; return Math.hypot(m.pos[p] - m.pos[q], m.pos[p + 1] - m.pos[q + 1], m.pos[p + 2] - m.pos[q + 2]); }, slack = size(a).long * NEAR;
  for (let k = 0; k < a.index.length; k++) if (Math.abs(long(a, k) - long(b, k)) > slack) return undefined;
  return Array.from({ length: a.index.length / 3 }, (_v, f) => ({ face: f, of: f, corners: [0, 1, 2] }));
}
function size(m) {
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (let k = 0; k < m.pos.length; k++) { lo[k % 3] = Math.min(lo[k % 3], m.pos[k]); hi[k % 3] = Math.max(hi[k % 3], m.pos[k]); }
  return { mid: lo.map((v, c) => (v + hi[c]) / 2), wide: lo.map((v, c) => hi[c] - v), long: Math.hypot(...lo.map((v, c) => hi[c] - v)) };
}

/** Body b is body a moved, and mirrored as flip says: for each triangle of b the one of a, and its corners there. */
function matched(a, b, flip) {
  const [s, t] = [size(a), size(b)], near = s.long * NEAR, cell = near * 4, A = mesh(a), B = mesh(b);
  if (s.wide.some((w, c) => Math.abs(w - t.wide[c]) > near)) return undefined;
  const at = (m, id, n) => { const out = new Float64Array(n * 3); m.pos.forEach((v, k) => { out[id[(k / 3) | 0] * 3 + (k % 3)] = v; }); return out; }, P = at(a, A.id, A.n), Q = at(b, B.id, B.n), grid = new Map(), key = (x, y, z) => `${x},${y},${z}`;
  for (let v = 0; v < A.n; v++) { const k = key(...[0, 1, 2].map((c) => Math.round((P[v * 3 + c] - s.mid[c]) / cell))), l = grid.get(k); if (l) l.push(v); else grid.set(k, [v]); }
  const to = new Int32Array(B.n).fill(-1);
  for (let v = 0; v < B.n; v++) {
    const p = [0, 1, 2].map((c) => (Q[v * 3 + c] - t.mid[c]) * flip[c]), g = p.map((x) => Math.round(x / cell));
    for (let i = 0; i < 27 && to[v] < 0; i++) for (const w of grid.get(key(g[0] + (i % 3) - 1, g[1] + (((i / 3) | 0) % 3) - 1, g[2] + ((i / 9) | 0) - 1)) ?? []) if (Math.hypot(...p.map((x, c) => x - P[w * 3 + c] + s.mid[c])) < near) { to[v] = w; break; }
    if (to[v] < 0) return undefined;
  }
  const faces = new Map(), out = [];
  for (let f = 0; f < a.index.length / 3; f++) faces.set([0, 1, 2].map((k) => A.id[a.index[f * 3 + k]]).sort((x, y) => x - y).join(), f);
  for (let f = 0; f < b.index.length / 3; f++) {
    const own = [0, 1, 2].map((k) => to[B.id[b.index[f * 3 + k]]]), of = faces.get([...own].sort((x, y) => x - y).join());
    if (of === undefined) return undefined;
    out.push({ face: f, of, corners: own.map((v) => [0, 1, 2].find((k) => A.id[a.index[of * 3 + k]] === v)) });
  }
  return out;
}
/** A body that is alike on both sides of a plane: first: the triangles of the one side (and those across the plane), second: how those of the other stand to them. */
function halved(m, flip) {
  const pairs = matched(m, m, flip);
  if (!pairs) return undefined;
  const c = flip.indexOf(-1), { mid } = size(m), side = (f) => [0, 1, 2].reduce((s, k) => s + m.pos[m.index[f * 3 + k] * 3 + c] - mid[c], 0), second = pairs.filter((p) => p.of !== p.face && side(p.face) < 0 && side(p.of) > 0), gone = new Set(second.map((p) => p.face));
  return second.length ? { first: [...Array(pairs.length).keys()].filter((f) => !gone.has(f)), second } : undefined;
}
