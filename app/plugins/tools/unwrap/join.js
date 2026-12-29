// Pieces that lie flat together as well as apart become one: the cuts that are seen most go first, a sharp edge stays cut.
import { pieces, taken } from "./charts.js";
import { box, onto } from "./plane.js";
import { CUT, flatten, folds, KEEP, laid, mesh, runs as pattern, spot, strain, union } from "./surface.js";

/** So many triangles are laid flat in tries for each triangle of a body at most: a dense one is not tried for ever. A count and not a time, so that the same model always comes out the same. */
const TRIES = 30;

/** A joined piece fills this much of its box at least: one with arms on all sides leaves the square empty around it. */
const SPREAD = 0.45;
/** On so much of a piece its pattern may run askew. */
const ASKEW = 0.05;

/** On a part that is to have no cut in sight in front those that are seen best (eyes.js) are closed by themselves first: a cut that runs from the front over the top to the back goes as a whole or not at all else. */
const CALM = [4.6, 3.2, 1.5];

/** m: the body, L: its layout (charts.js), it comes back changed. */
export function join(m, L, how) {
  const cuts = laid(m, L, how.sharp).filter((e) => !e.whole && !e.sharp).map((e) => { const seen = how.seen(...spot(m, e)); return { ...e, seen, worth: e.long * (0.15 + seen) }; });
  let work = L.piece.length * TRIES + 20000;
  for (const least of m.calm ? CALM : []) work = closed(m, L, how, cuts.filter((e) => e.seen >= least), true, work);
  closed(m, L, how, cuts, false, work);
  counted(L);
}
/** Closes these cuts, what is worth most first; within: also those inside of one piece (a flat ring needs none). Comes back: how much work is left. */
function closed(m, L, how, cuts, within, work) {
  const of = Array.from({ length: L.n }, () => []), refused = new Set(), age = new Uint32Array(L.n), { N } = mesh(m);
  L.piece.forEach((p, f) => { if (p >= 0) of[p].push(f); });
  const area = of.map((faces) => faces.reduce((s, f) => s + Math.hypot(N[f * 3], N[f * 3 + 1], N[f * 3 + 2]) / 2, 0)), name = (c) => `${c.a};${age[c.a]};${c.b};${age[c.b]};${c.key}`, worth = (c) => c.worth / Math.sqrt(Math.min(area[c.a], area[c.b])); // (a crumb goes to a neighbour before that one is as large as it can be)
  for (;;) {
    const best = runs(cuts.filter((e) => L.vert[e.k] !== L.vert[e.q] || L.vert[e.k2] !== L.vert[e.q2]), L).filter((c) => (within || c.a !== c.b) && !refused.has(name(c))).reduce((a, b) => (a && worth(a) >= worth(b) ? a : b), undefined);
    if (!best) break;
    const { a, b } = best;
    work -= of[a].length + of[b].length;
    if (work < 0) break;
    if (!together(m, L, how, of, best)) { refused.add(name(best)); continue; }
    age[a]++; age[b]++; if (a !== b) area[a] += area[b];
  }
  return work;
}
/** Edges that are not to be cut (surface.js, KEEP) come together again before anything else, the longest of them first, whatever it costs in stretch: only a piece that would fold over itself stays cut there. */
export function bind(m, L, how) {
  if (!m.mark?.includes(KEEP)) return;
  const of = pieces(L), refused = new Set(), name = (c) => `${c.key};${of[c.a].length};${of[c.b].length}`;
  for (;;) {
    const best = runs(laid(m, L, how.sharp).filter((e) => !e.whole && e.mark === KEEP).map((e) => ({ ...e, worth: e.long })), L).filter((c) => !refused.has(name(c))).reduce((a, b) => (a && a.worth >= b.worth ? a : b), undefined);
    if (!best) break;
    if (!together(m, L, how, of, best, true)) refused.add(name(best));
  }
  counted(L);
}
/** A piece less than a point of the texture wide goes with a neighbour, over a sharp edge too: by itself it would get no paint, and a gap around it. */
export function crumbs(m, L, how) {
  const of = pieces(L), width = (faces) => box(taken(m, L.vert, faces, (v) => [L.uv[v * 2], L.uv[v * 2 + 1]]).uv).short, thin = [...of.keys()].filter((p) => width(of[p]) < how.fine);
  for (const p of thin) {
    if (!of[p].length || width(of[p]) >= how.fine) continue; // (it went with another one, or one with it)
    const list = runs(laid(m, L, how.sharp).filter((e) => !e.whole && e.mark !== CUT && (L.piece[e.f] === p || L.piece[e.g] === p)).map((e) => ({ ...e, worth: e.long })), L).filter((c) => c.a !== c.b).sort((a, b) => b.worth - a.worth || a.key - b.key);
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
    const own = new Float64Array(L.piece.length), held = new Float64Array(L.piece.length), by = new Map(), moved = new Set();
    for (const e of laid(m, L, sharp)) {
      if (e.whole) { for (const f of [e.f, e.g]) { own[f] += e.long; held[f] += e.mark === KEEP ? 2 : 1; } continue; }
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
    const { find, one } = union(edges.length), at = new Map(), n = L.uv.length / 2, list = new Map();
    // two edges are of one run when they meet in one corner on both sides
    edges.forEach((e, i) => { for (const [p, q] of ends(e, L, a)) { const k = a === b && p > q ? q * n + p : p * n + q, was = at.get(k); if (was === undefined) at.set(k, i); else one(i, was); } });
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

/** Lays two pieces flat as one, or closes a cut inside of one; false: they do not lie well so, all stays as it was. must: well enough is what does not cover itself. */
function together(m, L, how, of, { a, b, edges }, must = false) {
  const one = new Map(), root = (v) => { while (one.has(v)) v = one.get(v); return v; }, links = edges.flatMap((e) => ends(e, L, a));
  for (const [p, q] of links) if (root(p) !== root(q)) one.set(root(q), root(p));
  // the second piece is moved to where it meets the first
  const move = onto(links.map(([p, q]) => [L.uv[q * 2], L.uv[q * 2 + 1], L.uv[p * 2], L.uv[p * 2 + 1]])), vert = Uint32Array.from(L.vert), uv = new Map(), both = a === b ? [of[a]] : [of[a], of[b]], faces = both.flat();
  for (const [n, list] of both.entries()) for (const f of list) for (let k = f * 3; k < f * 3 + 3; k++) {
    const v = L.vert[k], r = root(v);
    vert[k] = r;
    if (!uv.has(r) || (n === 0 && v === r)) uv.set(r, n ? move(L.uv[v * 2], L.uv[v * 2 + 1]) : [L.uv[v * 2], L.uv[v * 2 + 1]]);
  }
  const p = taken(m, vert, faces, (v) => uv.get(v));
  const area = faces.reduce((s, f) => s + Math.hypot(...[0, 1, 2].map((c) => mesh(m).N[f * 3 + c])) / 2, 0), sprawls = (slack) => { const { long, short } = box(p.uv); return area < SPREAD * long * short / slack || long > how.side * slack; };
  if (!must && sprawls(1.15)) return false;
  const lies = (slack) => { const { mean, bad } = strain(p); return mean - 1 <= (how.mean - 1) * slack && bad <= 0.02 * slack && !(pattern(p)?.off > ASKEW * slack); };
  if (must) flatten(p, 40);
  else {
    const turns = p.way ? 4 : 1; // (to bring a pattern into line takes longer)
    flatten(p, 2 * turns);
    if (!lies(2.5)) return false; // (far from it: more turns would not help)
    if (!lies(1)) flatten(p, 6 * turns);
    if (!lies(1) || sprawls(1)) return false;
  }
  if (folds(p, how.fine, 512) || folds(p, how.fine)) return false;
  for (const f of faces) { L.piece[f] = a; for (let k = f * 3; k < f * 3 + 3; k++) L.vert[k] = vert[k]; }
  p.corners.forEach((v, k) => { L.uv[v * 2] = p.uv[k * 2]; L.uv[v * 2 + 1] = p.uv[k * 2 + 1]; });
  if (a !== b) of[b] = [];
  of[a] = faces;
  return true;
}
