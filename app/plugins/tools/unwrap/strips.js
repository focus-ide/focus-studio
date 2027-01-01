// Belts, trims and tubes: where a surface is a net of four-cornered faces, much longer than wide or closed to a ring, it is laid as a straight strip, a ring opened by one cut.
import { SLACK } from "./plane.js";
import { before, KEEP, mesh, next, runs, spot, strain } from "./surface.js";

const mod = (i, n) => ((i % n) + n) % n;
/** An open net is laid straight when it is so many times longer than wide: a wide one lies better by its own shape. */
const LONG = 4;
/** No place of a straight strip is drawn out one way more than this. */
const DRAWN = 1.5;
/** The steps to the four sides of a face: right, up, left, down. */
const STEP = [[1, 0], [0, 1], [-1, 0], [0, -1]];

/** m: a body; how: as in charts.js. Comes back: strips: [{ faces, corners: which corner of the strip each corner of these triangles is, uv }], rest: the other triangles. */
export function strips(m, how) {
  const { opposite, quad, quads } = four(m, how.sharp), out = [], gone = new Uint8Array(m.index.length / 3), seen = new Uint8Array(quads.length);
  for (let q = 0; q < quads.length; q++) {
    if (seen[q]) continue;
    const net = netOf(q, quads, quad, opposite, seen), strip = net && straight(m, net, quads, how);
    if (!strip || strip.some((s) => torn(m, s, opposite) || askew(m, s))) continue;
    for (const s of strip) { out.push(s); for (const f of s.faces) gone[f] = 1; }
  }
  return { strips: out, rest: [...gone.keys()].filter((f) => !gone[f]) };
}

/** Does a strip part from its neighbours at an edge that is not to be cut? */
function torn(m, { faces }, opposite) {
  if (!m.mark) return false;
  const own = new Set(faces);
  return faces.some((f) => [0, 1, 2].some((c) => m.mark[f * 3 + c] === KEEP && opposite[f * 3 + c] >= 0 && !own.has((opposite[f * 3 + c] / 3) | 0)));
}
/** Does the pattern run otherwise than over a straight strip, where a way was asked of it? */
const askew = (m, s) => !!m.way && runs({ P: placesOf(m, s), tris: s.corners, uv: s.uv, way: Float64Array.from(s.corners, (_v, i) => m.way[s.faces[(i / 3) | 0] * 3 + (i % 3)]) })?.off > 0.05;

/** Pairs of triangles that are one face of four corners. quads: for each its four sides one after another, as the corners they begin at; quad: which one a triangle belongs to, -1: none; opposite: across the edge that begins at a
 *  corner the corner at which the neighbour's edge begins, -1: nothing, or a sharp edge. */
function four(m, isSharp) {
  const { edges, N } = mesh(m), F = m.index.length / 3, opposite = new Int32Array(F * 3).fill(-1), quad = new Int32Array(F).fill(-1), quads = [];
  for (const e of edges) if (!isSharp(e)) { const q = before(e.q); opposite[e.k] = q; opposite[q] = e.k; }
  const long = (k) => { const a = m.index[k] * 3, b = m.index[next(k)] * 3; return Math.hypot(m.pos[a] - m.pos[b], m.pos[a + 1] - m.pos[b + 1], m.pos[a + 2] - m.pos[b + 2]); }, whole = (f) => N[f * 3] !== 0 || N[f * 3 + 1] !== 0 || N[f * 3 + 2] !== 0;
  const pair = (k) => { const q = opposite[k], [f, g] = [(k / 3) | 0, (q / 3) | 0]; if (q < 0 || quad[f] >= 0 || quad[g] >= 0 || !whole(f) || !whole(g)) return; quad[f] = quad[g] = quads.length; quads.push([next(k), before(k), next(q), before(q)]); };
  // the edge between the two is the longest of both; where faces are askew it is not, but they were written one after another
  const most = (f) => [f * 3, f * 3 + 1, f * 3 + 2].reduce((a, b) => (long(b) > long(a) * 1.0001 ? b : a));
  for (let f = 0; f < F; f++) { const k = most(f); if (opposite[k] >= 0 && most((opposite[k] / 3) | 0) === opposite[k]) pair(k); }
  for (let f = 0; f + 1 < F; f++) if (quad[f] < 0 && quad[f + 1] < 0) { const k = [f * 3, f * 3 + 1, f * 3 + 2].find((i) => ((opposite[i] / 3) | 0) === f + 1); if (k !== undefined) pair(k); }
  return { opposite, quad, quads };
}

/** All faces that hang together with this one as a net, each in its column and row. { cells: rows of columns of [face, turn], ring: the columns close to a ring }; undefined: it is no whole net. */
function netOf(start, quads, quad, opposite, seen) {
  const at = new Map([[start, [0, 0, 0]]]), list = [start], loops = [0, 0];
  let good = true;
  seen[start] = 1;
  for (const q of list) {
    const [i, j, turn] = at.get(q);
    for (let d = 0; d < 4; d++) {
      const k = opposite[quads[q][(d + turn) % 4]];
      if (k < 0) continue;
      const to = quad[(k / 3) | 0];
      if (to < 0) continue;
      const here = [i + STEP[d][0], j + STEP[d][1], mod(quads[to].indexOf(k) - d - 2, 4)], was = at.get(to);
      if (!was) { at.set(to, here); seen[to] = 1; list.push(to); continue; }
      if (was[2] !== here[2]) { good = false; continue; }
      [0, 1].forEach((c) => { const off = Math.abs(was[c] - here[c]); if (off) loops[c] = loops[c] ? divisor(loops[c], off) : off; });
    }
  }
  if (!good || list.length < 3 || (loops[0] && loops[1])) return undefined;
  // a ring runs along its columns: rows and columns change places for one that closes the other way
  const flip = loops[1] > 0, n = loops[0] || loops[1], put = [...at].map(([q, [i, j, turn]]) => (flip ? [j, -i, q, (turn + 1) % 4] : [i, j, q, turn])), lo = [0, 1].map((c) => put.reduce((a, p) => Math.min(a, p[c]), Infinity)), hi = [0, 1].map((c) => put.reduce((a, p) => Math.max(a, p[c]), -Infinity));
  const wide = n || hi[0] - lo[0] + 1, high = hi[1] - lo[1] + 1, cells = Array.from({ length: high }, () => new Array(wide).fill(undefined));
  if (wide * high !== list.length) return undefined;
  for (const [i, j, q, turn] of put) cells[j - lo[1]][n ? mod(i, n) : i - lo[0]] = [q, turn];
  // every place of the table holds a face, and what lies side by side in it hangs together on the surface: a net that comes back over itself, or is slit along a sharp edge, is none
  const joins = (cell, d, beside) => { if (!cell || !beside) return false; const k = opposite[quads[cell[0]][(d + cell[1]) % 4]]; return k >= 0 && quad[(k / 3) | 0] === beside[0]; };
  const whole = cells.every((row, j) => row.every((cell, i) => cell && (i + 1 === wide && !n || joins(cell, 0, row[(i + 1) % wide])) && (j + 1 === high || joins(cell, 1, cells[j + 1][i]))));
  return whole ? { cells, ring: n > 0 } : undefined;
}
const divisor = (a, b) => (b ? divisor(b, a % b) : a);

/** A net as straight strips, one, or several where it is longer than the square; undefined: it would be drawn out too much, or is no strip. */
function straight(m, { cells, ring }, quads, how) {
  const long = (k) => { const a = m.index[k] * 3, b = m.index[next(k)] * 3; return Math.hypot(m.pos[a] - m.pos[b], m.pos[a + 1] - m.pos[b + 1], m.pos[a + 2] - m.pos[b + 2]); }, side = ([q, turn], d) => quads[q][(d + turn) % 4], kept = (k) => m.mark?.[k] === KEEP, mean = (l) => l.reduce((a, b) => a + b, 0) / l.length;
  // a column is as wide as its faces are on the average, a row as high; sides 1 and 3 of a face run along the strip, 0 and 2 across it
  let table = cells, wide = columns(table), high = table.map((row) => mean(row.map((c) => (long(side(c, 0)) + long(side(c, 2))) / 2)));
  function columns(t) { return t[0].map((_c, i) => mean(t.map((row) => (long(side(row[i], 1)) + long(side(row[i], 3))) / 2))); }
  const all = (l) => l.reduce((a, b) => a + b, 0);
  if (!ring && all(high) > all(wide)) { table = table[0].map((_c, i) => table.map((row) => [row[i][0], (row[i][1] + 3) % 4]).reverse()); [wide, high] = [[...high].reverse(), wide]; }
  if (!ring && all(wide) < LONG * all(high)) return undefined;
  if (ring) { // it is opened where that is seen least
    const cost = (i) => all(table.map((row) => { const k = side(row[i], 2); return kept(k) ? Infinity : long(k) * (0.15 + how.seen(...spot(m, { k, k2: next(k), f: (k / 3) | 0, g: (k / 3) | 0 }))); })), from = wide.map((_w, i) => cost(i)).reduce((best, c, i, l) => (c < l[best] * 0.999 ? i : best), 0);
    if (cost(from) === Infinity) return undefined;
    table = table.map((row) => [...row.slice(from), ...row.slice(0, from)]); wide = [...wide.slice(from), ...wide.slice(0, from)];
  }
  const parts = Math.ceil(all(wide) / (how.side * 0.95)), out = [];
  for (let part = 0, i = 0, run = 0; part < parts && i < wide.length; part++) {
    const first = i;
    while (i < wide.length && (i === first || part === parts - 1 || table.some((row) => kept(side(row[i], 2))) || run + wide[i] / 2 < (all(wide) * (part + 1)) / parts)) run += wide[i++];
    out.push(piece(m, table.map((row) => row.slice(first, i)), wide.slice(first, i), high, quads, side));
  }
  // straight lines are not worth one place that is drawn out: not a triangle may be, and by its own shape it would lie better there
  const worst = Math.min(how.skew, DRAWN);
  return out.every((s) => { const got = strain({ P: placesOf(m, s), tris: s.corners, uv: s.uv }, worst); return got.mean - 1 <= (how.mean - 1) * SLACK && got.worst === 0; }) ? out : undefined;
}
/** The faces of a table with straight columns and rows as one piece. */
function piece(m, table, wide, high, quads, side) {
  const faces = [], corners = [], x = [0], y = [0], n = wide.length + 1;
  for (const w of wide) x.push(x.at(-1) + w);
  for (const h of high) y.push(y.at(-1) + h);
  table.forEach((row, j) => row.forEach((cell, i) => {
    // side 0 begins below on the right, side 1 above on the right, side 2 above on the left, side 3 below on the left
    const at = new Map([[side(cell, 0), j * n + i + 1], [side(cell, 1), (j + 1) * n + i + 1], [side(cell, 2), (j + 1) * n + i], [side(cell, 3), j * n + i]]);
    for (const f of new Set(quads[cell[0]].map((k) => (k / 3) | 0))) { faces.push(f); for (let k = f * 3; k < f * 3 + 3; k++) corners.push(at.get(k) ?? at.get(shared(m, k, at))); }
  }));
  return { faces, corners: Uint32Array.from(corners), uv: Float64Array.from({ length: n * y.length * 2 }, (_v, k) => (k % 2 ? y[Math.floor((k >> 1) / n)] : x[(k >> 1) % n])) };
}
/** Of two triangles that are one face two corners are there twice: the one that begins a side in place of this one. */
const shared = (m, k, at) => { const { id } = mesh(m); return [...at.keys()].find((s) => id[m.index[s]] === id[m.index[k]]); };
const placesOf = (m, { faces, corners, uv }) => { const P = new Float64Array((uv.length / 2) * 3); corners.forEach((c, i) => { const v = m.index[faces[(i / 3) | 0] * 3 + (i % 3)] * 3; for (let d = 0; d < 3; d++) P[c * 3 + d] = m.pos[v + d]; }); return P; };
