// Pieces that lie flat together as well as apart become one: the cuts that are seen most go first, a sharp edge stays cut.
import { pieces, taken } from "./charts.js";
import { box, onto } from "./plane.js";
import { flatten, folds, laid, mesh, spot, strain } from "./surface.js";

/** So many triangles are laid flat in tries for each triangle of a body at most: a dense one is not tried for ever. A count and not a time, so that the same model always comes out the same. */
const TRIES = 30;

/** A joined piece fills this much of its box at least: one with arms on all sides leaves the square empty around it. */
const SPREAD = 0.45;

/** m: the body, L: its layout (charts.js), it comes back changed. */
export function join(m, L, how) {
  const cuts = laid(m, L, how.sharp).filter((e) => !e.whole && !e.sharp).map((e) => ({ ...e, worth: e.long * (0.15 + how.seen(...spot(m, e))) })), of = pieces(L), refused = new Set(), age = new Uint32Array(L.n), { N } = mesh(m);
  const area = of.map((faces) => faces.reduce((s, f) => s + Math.hypot(N[f * 3], N[f * 3 + 1], N[f * 3 + 2]) / 2, 0)), name = (c) => `${c.a};${age[c.a]};${c.b};${age[c.b]};${c.key}`, worth = (c) => c.worth / Math.sqrt(Math.min(area[c.a], area[c.b])); // (a crumb goes to a neighbour before that one is as large as it can be)
  let work = L.piece.length * TRIES + 20000;
  for (;;) {
    const best = runs(cuts, L).filter((c) => c.a !== c.b && !refused.has(name(c))).reduce((a, b) => (a && worth(a) >= worth(b) ? a : b), undefined);
    if (!best) break;
    const { a, b } = best;
    work -= of[a].length + of[b].length;
    if (work < 0) break;
    if (!together(m, L, how, of, best)) { refused.add(name(best)); continue; }
    age[a]++; age[b]++; area[a] += area[b];
  }
  counted(L);
}
/** A piece less than a point of the texture wide goes with a neighbour, over a sharp edge too: by itself it would get no paint, and a gap around it. */
export function crumbs(m, L, how) {
  const of = pieces(L), width = (faces) => box(taken(m, L.vert, faces, (v) => [L.uv[v * 2], L.uv[v * 2 + 1]]).uv).short, thin = [...of.keys()].filter((p) => width(of[p]) < how.fine);
  for (const p of thin) {
    if (!of[p].length || width(of[p]) >= how.fine) continue; // (it went with another one, or one with it)
    const list = runs(laid(m, L, how.sharp).filter((e) => !e.whole && (L.piece[e.f] === p || L.piece[e.g] === p)).map((e) => ({ ...e, worth: e.long })), L).filter((c) => c.a !== c.b).sort((a, b) => b.worth - a.worth || a.key - b.key);
    list.some((c) => together(m, L, how, of, c));
  }
  if (thin.length) counted(L);
}
/** The numbers of the pieces without gaps again. */
export function counted(L) {
  const names = new Map();
  L.piece.forEach((p, f) => { if (p < 0) return; if (!names.has(p)) names.set(p, names.size); L.piece[f] = names.get(p); });
  L.n = names.size;
}

/** Ragged cuts are straightened: a triangle that hangs on its own piece by less than on another one goes over to it. Comes back: the pieces that changed. */
export function trim(m, L, sharp) {
  const changed = new Set();
  for (let round = 0, any = true; any && round < 8; round++) {
    const own = new Float64Array(L.piece.length), held = new Uint8Array(L.piece.length), by = new Map(), moved = new Set();
    for (const e of laid(m, L, sharp)) {
      if (e.whole) { for (const f of [e.f, e.g]) { own[f] += e.long; held[f]++; } continue; }
      if (e.sharp || L.piece[e.f] === L.piece[e.g]) continue;
      for (const [f, g, corners] of [[e.f, e.g, [[e.k, e.q], [e.k2, e.q2]]], [e.g, e.f, [[e.q, e.k], [e.q2, e.k2]]]]) { const l = by.get(f), one = { g, corners, long: e.long }; if (l) l.push(one); else by.set(f, [one]); }
    }
    any = false;
    for (const [f, edges] of by) {
      if (held[f] > 1 || m.bound?.[f] >= 0) continue; // (it holds its piece together, or belongs to another triangle)
      const to = new Map();
      for (const e of edges) to.set(L.piece[e.g], (to.get(L.piece[e.g]) ?? 0) + e.long);
      const [piece, long] = [...to].reduce((a, b) => (b[1] > a[1] ? b : a)), there = edges.filter((e) => L.piece[e.g] === piece);
      if (long <= own[f] * 1.001 || moved.has(f) || there.some((e) => moved.has(e.g))) continue;
      const vert = new Map(there.flatMap((e) => e.corners.map(([k, q]) => [k, L.vert[q]])));
      if (there.some((e) => e.corners.some(([k, q]) => vert.get(k) !== L.vert[q]))) continue; // (the other piece is cut there itself)
      const at = (v) => [L.uv[v * 2], L.uv[v * 2 + 1]], move = onto([...vert].map(([k, v]) => [...at(L.vert[k]), ...at(v)]));
      for (let k = f * 3; k < f * 3 + 3; k++) if (vert.has(k)) L.vert[k] = vert.get(k); else { const [x, y] = move(...at(L.vert[k])); L.vert[k] = L.uv.length / 2; L.uv.push(x, y); }
      changed.add(L.piece[f]).add(piece);
      L.piece[f] = piece;
      for (const e of [{ g: f }, ...there]) moved.add(e.g);
      any = true;
    }
  }
  if (changed.size) counted(L);
  return changed.size > 0;
}

/** The cuts between two pieces, or of one piece with itself, each run of edges by itself: only one run at a time can be closed, or a tube would close. Comes back: [{ a, b: the pieces, edges, key, worth: how long it is and how much it
 *  is seen (if the edges say so) }]. */
export function runs(cuts, L) {
  const by = new Map(), out = [];
  for (const e of cuts) {
    const a = Math.min(L.piece[e.f], L.piece[e.g]), b = Math.max(L.piece[e.f], L.piece[e.g]), key = a * L.piece.length + b, l = by.get(key);
    if (l) l.edges.push(e); else by.set(key, { a, b, edges: [e] });
  }
  for (const { a, b, edges } of by.values()) {
    const up = edges.map((_e, i) => i), find = (i) => { while (up[i] !== i) i = up[i] = up[up[i]]; return i; }, at = new Map(), n = L.uv.length / 2, list = new Map();
    // two edges are of one run when they meet in one corner on both sides
    edges.forEach((e, i) => { for (const [p, q] of ends(e, L, a)) { const k = a === b && p > q ? q * n + p : p * n + q, was = at.get(k); if (was === undefined) at.set(k, i); else up[find(i)] = find(was); } });
    edges.forEach((e, i) => { const r = find(i), l = list.get(r); if (l) l.push(e); else list.set(r, [e]); });
    for (const run of list.values()) out.push({ a, b, edges: run, key: run[0].k, worth: run.reduce((s, e) => s + (e.worth ?? 0), 0) });
  }
  return out;
}
/** The two ends of a cut edge, each as [corner on the side of piece a, corner on the other side]. */
export function ends(e, L, a) {
  const f = [L.vert[e.k], L.vert[e.k2]], g = [L.vert[e.q], L.vert[e.q2]];
  return L.piece[e.f] === a ? [[f[0], g[0]], [f[1], g[1]]] : [[g[0], f[0]], [g[1], f[1]]];
}

/** Lays two pieces flat as one; false: they do not lie well so, all stays as it was. */
function together(m, L, how, of, { a, b, edges }) {
  const one = new Map(), root = (v) => { while (one.has(v)) v = one.get(v); return v; }, links = edges.flatMap((e) => ends(e, L, a));
  for (const [p, q] of links) if (root(p) !== root(q)) one.set(root(q), root(p));
  // the second piece is moved to where it meets the first
  const move = onto(links.map(([p, q]) => [L.uv[q * 2], L.uv[q * 2 + 1], L.uv[p * 2], L.uv[p * 2 + 1]])), vert = Uint32Array.from(L.vert), uv = new Map(), faces = [...of[a], ...of[b]];
  for (const [n, list] of [of[a], of[b]].entries()) for (const f of list) for (let k = f * 3; k < f * 3 + 3; k++) {
    const v = L.vert[k], r = root(v);
    vert[k] = r;
    if (!uv.has(r) || (n === 0 && v === r)) uv.set(r, n ? move(L.uv[v * 2], L.uv[v * 2 + 1]) : [L.uv[v * 2], L.uv[v * 2 + 1]]);
  }
  const p = taken(m, vert, faces, (v) => uv.get(v));
  const area = [...of[a], ...of[b]].reduce((s, f) => s + Math.hypot(...[0, 1, 2].map((c) => mesh(m).N[f * 3 + c])) / 2, 0), sprawls = (slack) => { const { long, short } = box(p.uv); return area < SPREAD * long * short / slack || long > how.side * slack; };
  if (sprawls(1.15)) return false;
  const lies = (slack) => { const { mean, bad } = strain(p); return mean - 1 <= (how.mean - 1) * slack && bad <= 0.02 * slack; };
  flatten(p, 2);
  if (!lies(2.5)) return false; // (far from it: more turns would not help)
  if (!lies(1)) flatten(p, 6);
  if (!lies(1) || sprawls(1) || folds(p, how.fine, 512) || folds(p, how.fine)) return false;
  for (const f of faces) { L.piece[f] = a; for (let k = f * 3; k < f * 3 + 3; k++) L.vert[k] = vert[k]; }
  p.corners.forEach((v, k) => { L.uv[v * 2] = p.uv[k * 2]; L.uv[v * 2 + 1] = p.uv[k * 2 + 1]; });
  of[a] = faces; of[b] = [];
  return true;
}
