// Cuts drawn anew: a cut that wanders from triangle to triangle is replaced by the shortest way between its ends, along edges and straight on where it can.
import { taken } from "./charts.js";
import { counted, runs } from "./join.js";
import { box, onto, SLACK } from "./plane.js";
import { queue } from "./queue.js";
import { flatten, folds, KEEP, laid, mesh, next, runs as pattern, spot, strain } from "./surface.js";

/** What a full right angle in a cut costs, in edges like the one that comes after it, and what an edge costs that nobody sees, beside one that all see: 1.5. */
const TURN = 2, HIDDEN = 0.5;
/** A new cut costs so much of the old one at most, or it is not worth it. */
const GAIN = 0.98;
/** So many triangles are laid flat in tries for each triangle of a body at most (as in join.js: a count, no time). */
const TRIES = 8;
/** As in join.js: on so much of a piece its pattern may run askew. */
const ASKEW = 0.05;

/** m: the body, L: its layout (charts.js), it comes back changed. */
export function redraw(m, L, how) {
  const tried = new Set(), { id } = mesh(m), name = (run) => run.edges.map((e) => Math.min(e.k, e.q2)).sort((a, b) => a - b).join();
  let work = L.piece.length * TRIES + 20000;
  for (let any = true; any; ) {
    const edges = laid(m, L, how.sharp), list = runs(edges.filter((e) => !e.whole && !e.sharp), L).flatMap((r) => opened(r, m)).map((r) => ({ ...r, long: r.edges.reduce((s, e) => s + e.long, 0) })).filter((r) => r.edges.length > 1).sort((a, b) => b.long - a.long), moved = new Set();
    any = false;
    for (const run of list) {
      if (moved.has(run.a) || moved.has(run.b) || tried.has(name(run))) continue; // (beside another cut that was just drawn anew it comes again in the next round)
      tried.add(name(run));
      const pair = (e) => [e.f, e.g].every((f) => L.piece[f] === run.a || L.piece[f] === run.b), old = new Set(run.edges), inside = edges.filter((e) => pair(e) && (e.whole || old.has(e))), path = shorter(m, L, how, run, inside, id);
      if (!path) continue;
      const got = relaid(m, L, how, run, path, inside);
      if (!got) continue;
      work -= got.reduce((s, p) => s + p.faces.length, 0);
      if (work < 0) { any = false; break; }
      if (!got.every((p) => lies(p, how))) continue;
      for (const p of got) {
        const first = L.uv.length / 2;
        for (const v of p.uv) L.uv.push(v);
        p.faces.forEach((f, i) => { L.piece[f] = p.piece; for (let k = 0; k < 3; k++) L.vert[f * 3 + k] = first + p.tris[i * 3 + k]; });
        moved.add(p.piece);
      }
      any = true;
    }
  }
  counted(L);
}
/** A cut that closes on itself as two halves: each has two ends then. */
function opened(run, m) {
  const { id } = mesh(m), at = new Map(), list = [];
  for (const e of run.edges) for (const v of [id[m.index[e.k]], id[m.index[e.k2]]]) { const l = at.get(v); if (l) l.push(e); else at.set(v, [e]); }
  if ([...at.values()].some((l) => l.length !== 2)) return [run];
  for (let e = run.edges[0], v = id[m.index[e.k]]; !list.includes(e); e = at.get(v).find((x) => x !== e)) { list.push(e); v = id[m.index[e.k]] === v ? id[m.index[e.k2]] : id[m.index[e.k]]; }
  const half = list.length >> 1;
  return [{ ...run, edges: list.slice(0, half) }, { ...run, edges: list.slice(half) }];
}
function lies(p, how) {
  flatten(p, 3);
  if (strain(p).mean - 1 > (how.mean - 1) * 2.5) return false; // (far from it: more turns would not help)
  flatten(p, 9);
  const { mean, bad } = strain(p);
  return mean - 1 <= (how.mean - 1) * SLACK && bad <= 0.02 * SLACK && box(p.uv).long <= how.side && !(pattern(p)?.off > ASKEW) && !folds(p, how.fine);
}

/** The edges of a better way for a cut; undefined: there is none, or it branches. */
function shorter(m, L, how, { a, b, edges: run }, inside, id) {
  const ends = [...tally(run.flatMap((e) => [id[m.index[e.k]], id[m.index[e.k2]]]))].filter(([, n]) => n % 2).map(([v]) => v);
  if (ends.length !== 2) return undefined;
  // a new cut may begin and end at the border of the two pieces and not touch it on its way
  const held = new Uint8Array(L.vert.length), shut = new Uint8Array(mesh(m).n);
  for (const e of inside) held[e.k] = held[e.q2] = 1;
  L.piece.forEach((p, f) => { if (p === a || p === b) for (let k = f * 3; k < f * 3 + 3; k++) if (!held[k]) shut[id[m.index[k]]] = shut[id[m.index[next(k)]]] = 1; });
  const now = cheapest(m, how, run, new Uint8Array(shut.length), ends, id), way = cheapest(m, how, inside.filter((e) => e.mark !== KEEP), shut, ends, id, now && now.cost * GAIN);
  return now && way ? new Set(way.edges) : undefined;
}
const tally = (list) => { const out = new Map(); for (const v of list) out.set(v, (out.get(v) ?? 0) + 1); return out; };
/** The cheapest way from one place to another along these edges, not by way of the places that are shut: { edges, cost }; undefined: none for less than most. Being seen costs, and so does a turn. */
function cheapest(m, how, edges, shut, [start, goal], id, most = Infinity) {
  const { first, n } = mesh(m), from = new Uint32Array(n + 2), P = m.pos, ends = (e) => [id[m.index[e.k]], id[m.index[e.k2]]];
  m.price ??= new Float64Array(m.index.length);
  for (const e of edges) for (const v of ends(e)) from[v + 2]++;
  for (let v = 2; v < n + 2; v++) from[v] += from[v - 1];
  const beside = new Array(edges.length * 2), done = new Uint8Array(m.index.length * 2), heap = queue();
  for (const e of edges) for (const v of ends(e)) beside[from[v + 1]++] = e;
  const price = (e) => (m.price[e.k] ||= e.long * (HIDDEN + how.seen(...spot(m, e)))), away = (v, w) => { const p = first[v] * 3, q = first[w] * 3; return [P[q] - P[p], P[q + 1] - P[p + 1], P[q + 2] - P[p + 2]]; }, left = (v) => HIDDEN * Math.hypot(...away(v, goal)); // (so much it costs from there at least)
  // a stop on the way is an edge and the end at which it was left: what the next turn costs hangs on both
  heap.push(0, { v: start, cost: 0 });
  for (let top = heap.pop(); top; top = heap.pop()) {
    const at = top.item, { v, e: last, way, cost } = at;
    if (last) { const key = last.k * 2 + (id[m.index[last.k]] === v ? 1 : 0); if (done[key]) continue; done[key] = 1; }
    if (v === goal) { const list = []; for (let s = at; s.e; s = s.up) list.push(s.e); return { edges: list, cost }; }
    for (let i = from[v]; i < from[v + 1]; i++) {
      const e = beside[i], [p, q] = ends(e), w = p === v ? q : p;
      if (e === last || (w !== goal && shut[w]) || done[e.k * 2 + (p === w ? 1 : 0)]) continue;
      const to = away(v, w), bend = way ? Math.min(1, 1 - (to[0] * way[0] + to[1] * way[1] + to[2] * way[2]) / (e.long * last.long || 1)) : 0, far = cost + price(e) * (1 + TURN * bend), all = far + left(w);
      if (all < most) heap.push(all, { v: w, e, way: to, up: at, cost: far });
    }
  }
  return undefined;
}

/** The two pieces beside a cut (or the one) as they are with the cut along path: [{ P, tris, uv, faces, piece }]. What lay on the other side of the old cut is moved over to where it hangs on now. Undefined: they fall apart otherwise. */
function relaid(m, L, how, { a, b, edges: run }, path, inside) {
  // one side of the old cut: corners of the layout that follow each other
  const first = new Set([L.vert[run[0].k], L.vert[run[0].k2]]), here = new Map(), link = [], open = [...run];
  for (let any = true; any && open.length; ) {
    any = false;
    for (let i = open.length - 1; i >= 0; i--) {
      const e = open[i], f = [L.vert[e.k], L.vert[e.k2]], g = [L.vert[e.q], L.vert[e.q2]], on = f.some((v) => first.has(v)) ? e.f : g.some((v) => first.has(v)) ? e.g : -1;
      if (on < 0) continue;
      const [p, q] = on === e.f ? [f, g] : [g, f];
      here.set(e, on); p.forEach((v, k) => { first.add(v); link.push([L.uv[q[k] * 2], L.uv[q[k] * 2 + 1], L.uv[v * 2], L.uv[v * 2 + 1]]); });
      open.splice(i, 1); any = true;
    }
  }
  if (open.length) return undefined;
  const over = onto(link), back = onto(link.map(([x, y, u, v]) => [u, v, x, y])), beside = new Map(), vert = Uint32Array.from(L.vert, (_v, k) => k), find = (k) => { while (vert[k] !== k) k = vert[k] = vert[vert[k]]; return k; };
  for (const e of inside) {
    if (path.has(e)) continue;
    const step = here.has(e) ? (here.get(e) === e.f ? 1 : -1) : 0;
    for (const [f, g, s] of [[e.f, e.g, step], [e.g, e.f, -step]]) { const l = beside.get(f); if (l) l.push([g, s]); else beside.set(f, [[g, s]]); }
    vert[find(e.k)] = find(e.q); vert[find(e.k2)] = find(e.q2); // (one place in a piece is one corner, but along its cuts)
  }
  // what hangs together now, and how often each triangle has crossed the old cut on the way there
  const crossed = new Map(), list = [];
  L.piece.forEach((p, f) => {
    if ((p !== a && p !== b) || crossed.has(f)) return;
    const faces = [f];
    crossed.set(f, 0);
    for (const g of faces) for (const [h, s] of beside.get(g) ?? []) if (!crossed.has(h)) { crossed.set(h, crossed.get(g) + s); faces.push(h); }
    list.push(faces);
  });
  if (list.length !== (a === b ? 1 : 2)) return undefined;
  const share = (faces) => faces.filter((f) => L.piece[f] === a).length / faces.length, names = a === b || share(list[0]) >= share(list[1]) ? [a, b] : [b, a];
  const place = (k) => { let at = [L.uv[L.vert[k] * 2], L.uv[L.vert[k] * 2 + 1]]; const n = crossed.get((k / 3) | 0); for (let i = 0; i < Math.abs(n); i++) at = n > 0 ? over(...at) : back(...at); return at; };
  return list.map((faces, i) => { for (const f of faces) for (let k = f * 3; k < f * 3 + 3; k++) vert[k] = find(k); return { ...taken(m, vert, faces, place), faces, piece: names[i] }; });
}
