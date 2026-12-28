// The first pieces of a surface: patches that all look more or less one way, grown side by side from their middles.
import { mesh } from "./surface.js";

/** What counts against a triangle: 1 for how far it is turned from its patch, this for how far it is from its middle. */
const FAR = 0.3;
/** Rounds in which the patches find their middles, and those in which the way each triangle looks is evened out with its neighbours: a rough surface would fall to crumbs. */
const ROUNDS = 5, EVEN = 3;
/** A patch smaller than this share of the surface does not start again: its neighbours may take it, and if none can it comes back by itself. */
const CRUMB = 0.002;

/** m: a body; isSharp: over which edges no patch goes; cone: a patch goes on while the surface turns less than so many degrees from the way the patch looks. Comes back: the patch of each triangle, -1 for one without an area. */
export function patches(m, isSharp, cone) {
  const least = Math.cos((cone * Math.PI) / 180);
  const { N, edges, area } = mesh(m), F = N.length / 3, size = Math.sqrt(area), look = looks(N, edges, isSharp), { from, to } = beside(edges, isSharp, F), mid = new Float64Array(F * 3), wide = new Float64Array(F);
  for (let f = 0; f < F; f++) {
    wide[f] = Math.hypot(N[f * 3], N[f * 3 + 1], N[f * 3 + 2]) / 2;
    for (let c = 0; c < 3; c++) mid[f * 3 + c] = (m.pos[m.index[f * 3] * 3 + c] + m.pos[m.index[f * 3 + 1] * 3 + c] + m.pos[m.index[f * 3 + 2] * 3 + c]) / 3;
  }
  const order = Uint32Array.from({ length: F }, (_v, f) => f).sort((a, b) => wide[b] - wide[a] || a - b), patch = new Int32Array(F), heap = queue();
  /** Grows patches from these triangles; what none of them reaches starts patches of its own, the largest triangle first. */
  const grow = (seeds, way, centre) => {
    patch.fill(-1);
    const off = (f, p) => { const turn = look[f * 3] * way[p * 3] + look[f * 3 + 1] * way[p * 3 + 1] + look[f * 3 + 2] * way[p * 3 + 2]; return turn < least ? Infinity : 1 - turn + (FAR * Math.hypot(mid[f * 3] - centre[p * 3], mid[f * 3 + 1] - centre[p * 3 + 1], mid[f * 3 + 2] - centre[p * 3 + 2])) / size; };
    const run = () => { for (let e = heap.pop(); e; e = heap.pop()) { const [f, p] = e; if (patch[f] >= 0) continue; patch[f] = p; for (let i = from[f]; i < from[f + 1]; i++) if (patch[to[i]] < 0) { const cost = off(to[i], p); if (cost < Infinity) heap.push(cost, to[i], p); } } };
    seeds.forEach((f, p) => heap.push(0, f, p));
    run();
    let n = seeds.length;
    for (const f of order) if (patch[f] < 0 && wide[f] > 0) { for (let c = 0; c < 3; c++) { way.push(look[f * 3 + c]); centre.push(mid[f * 3 + c]); } heap.push(0, f, n++); run(); }
    return n;
  };
  let n = grow([], [], []);
  for (let round = 0; round < ROUNDS; round++) {
    const way = new Float64Array(n * 3), centre = new Float64Array(n * 3), own = new Float64Array(n);
    for (let f = 0; f < F; f++) { const p = patch[f]; if (p < 0) continue; own[p] += wide[f]; for (let c = 0; c < 3; c++) { way[p * 3 + c] += look[f * 3 + c] * wide[f]; centre[p * 3 + c] += mid[f * 3 + c] * wide[f]; } }
    const best = new Float64Array(n).fill(Infinity), seed = new Int32Array(n).fill(-1);
    for (let p = 0; p < n; p++) { const l = Math.hypot(way[p * 3], way[p * 3 + 1], way[p * 3 + 2]) || 1; for (let c = 0; c < 3; c++) { way[p * 3 + c] /= l; centre[p * 3 + c] /= own[p] || 1; } }
    for (let f = 0; f < F; f++) { const p = patch[f]; if (p < 0) continue; const d = Math.hypot(mid[f * 3] - centre[p * 3], mid[f * 3 + 1] - centre[p * 3 + 1], mid[f * 3 + 2] - centre[p * 3 + 2]) / size + 1 - (look[f * 3] * way[p * 3] + look[f * 3 + 1] * way[p * 3 + 1] + look[f * 3 + 2] * way[p * 3 + 2]); if (d < best[p]) { best[p] = d; seed[p] = f; } }
    const stay = [...seed.keys()].filter((p) => own[p] > area * CRUMB);
    n = grow(stay.map((p) => seed[p]), stay.flatMap((p) => [...way.subarray(p * 3, p * 3 + 3)]), stay.flatMap((p) => [...centre.subarray(p * 3, p * 3 + 3)]));
  }
  if (m.bound) m.bound.forEach((g, f) => { if (g > f) patch[g] = patch[f]; });
  return patch;
}

/** Which way each triangle looks, evened out with its neighbours. */
function looks(N, edges, isSharp) {
  let look = Float64Array.from(N);
  for (let round = 0; round < EVEN; round++) {
    const next = Float64Array.from(look);
    for (const e of edges) if (!isSharp(e)) { const f = ((e.k / 3) | 0) * 3, g = ((e.q / 3) | 0) * 3; for (let c = 0; c < 3; c++) { next[f + c] += look[g + c]; next[g + c] += look[f + c]; } }
    look = next;
  }
  for (let k = 0; k < look.length; k += 3) { const l = Math.hypot(look[k], look[k + 1], look[k + 2]) || 1; for (let c = 0; c < 3; c++) look[k + c] /= l; }
  return look;
}
/** The triangles beside each one: to[from[f] … from[f + 1]]. */
function beside(edges, isSharp, F) {
  const from = new Uint32Array(F + 2), soft = edges.filter((e) => !isSharp(e)).map((e) => [(e.k / 3) | 0, (e.q / 3) | 0]);
  for (const l of soft) for (const f of l) from[f + 2]++;
  for (let f = 2; f < F + 2; f++) from[f] += from[f - 1];
  const to = new Uint32Array(soft.length * 2);
  for (const [f, g] of soft) { to[from[f + 1]++] = g; to[from[g + 1]++] = f; }
  return { from, to };
}
/** What costs least comes first; of what costs the same, what was there first. */
function queue() {
  const heap = [];
  let turn = 0;
  const less = (a, b) => a[0] < b[0] || (a[0] === b[0] && a[3] < b[3]);
  return {
    push(cost, f, p) { const e = [cost, f, p, turn++]; let i = heap.length; for (heap.push(e); i > 0; ) { const up = (i - 1) >> 1; if (!less(e, heap[up])) break; heap[i] = heap[up]; i = up; } heap[i] = e; },
    pop() {
      const top = heap[0], e = heap.pop();
      if (heap.length) { let i = 0; for (;;) { let k = i * 2 + 1; if (k >= heap.length) break; if (k + 1 < heap.length && less(heap[k + 1], heap[k])) k++; if (!less(heap[k], e)) break; heap[i] = heap[k]; i = k; } heap[i] = e; }
      return top && [top[1], top[2]];
    },
  };
}
