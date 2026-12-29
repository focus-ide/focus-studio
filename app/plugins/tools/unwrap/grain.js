// Which way the pattern of a material is to run over a part: up, along it, or round it. A direction for each triangle; surface.js lays the pieces by it, stand.js turns them so that it goes up in the texture.
import { before, mesh, next, settle } from "./surface.js";

export const WAYS = ["up", "along", "round", "none"];
/** A triangle that looks so nearly the way the pattern runs (sine: within 43 degrees of it) has no direction of its own: the top and the brim of a hat have no up. */
const LOST = 0.68;

const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

/** m: a body (charts.js), way: one of WAYS. Comes back: a direction of length 1 for each triangle, 0 where it has none; undefined: none at all is asked for. */
export function field(m, way) {
  if (way === "none") return undefined;
  const { N, id } = mesh(m), F = N.length / 3, out = new Float64Array(N.length), place = (k) => { const v = m.index[k] * 3; return [m.pos[v], m.pos[v + 1], m.pos[v + 2]]; }, mid = (f) => { const [a, b, c] = [0, 1, 2].map((i) => place(f * 3 + i)); return a.map((v, d) => (v + b[d] + c[d]) / 3); };
  const put = (f, d, least) => { // (as it lies on the triangle)
    const n = [N[f * 3], N[f * 3 + 1], N[f * 3 + 2]], l = Math.hypot(...n), on = l > 0 ? dot(d, n) / l / l : 0, v = d.map((x, c) => x - on * n[c]), long = Math.hypot(...v);
    if (l > 0 && long > least) for (let c = 0; c < 3; c++) out[f * 3 + c] = v[c] / long;
  };
  if (way === "up") for (let f = 0; f < F; f++) put(f, [0, 1, 0], LOST);
  if (way === "round") {
    const axis = axisOf(m, mid);
    for (let f = 0; f < F; f++) { const d = cross(axis, mid(f)), l = Math.hypot(...d); if (l > 1e-6) put(f, d.map((v) => v / l), LOST); }
  }
  if (way === "along") {
    const { u, v, ring } = swing(m), slope = (f, at) => { // (how the number grows over the triangle)
      const [a, b, c] = [0, 1, 2].map((i) => place(f * 3 + i)), n = [N[f * 3], N[f * 3 + 1], N[f * 3 + 2]], l = dot(n, n), g = [0, 0, 0];
      if (l > 0) [[a, b, c], [b, c, a], [c, a, b]].forEach(([, q, r], i) => { const e = cross(n, r.map((x, d) => x - q[d])); for (let d = 0; d < 3; d++) g[d] += (at(id[m.index[f * 3 + i]]) * e[d]) / l; });
      return g;
    };
    for (let f = 0; f < F; f++) {
      const [p, q] = [u, v].map((l) => [0, 1, 2].reduce((sum, i) => sum + l[id[m.index[f * 3 + i]]], 0)), g = slope(f, ring ? (w) => p * v[w] - q * u[w] : (w) => u[w]), l = Math.hypot(...g); // (round a ring the two go like the cosine and the sine of the way)
      if (l > 1e-9) put(f, g.map((x) => x / l), LOST);
    }
  }
  return out;
}

/** The axis round which a body was turned: the one of its three main directions in which it is unlike the two others. */
function axisOf(m, mid) {
  const { N } = mesh(m), S = [[0, 0, 0], [0, 0, 0], [0, 0, 0]], at = [0, 0, 0], V = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
  let all = 0;
  for (let f = 0; f < N.length / 3; f++) { const w = Math.hypot(N[f * 3], N[f * 3 + 1], N[f * 3 + 2]), p = mid(f); all += w; for (let c = 0; c < 3; c++) at[c] += p[c] * w; }
  for (let f = 0; f < N.length / 3; f++) { const w = Math.hypot(N[f * 3], N[f * 3 + 1], N[f * 3 + 2]) / (all || 1), p = mid(f).map((v, c) => v - at[c] / (all || 1)); for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) S[i][j] += p[i] * p[j] * w; }
  for (let round = 0; round < 24; round++) for (const [p, q] of [[0, 1], [0, 2], [1, 2]]) { // (Jacobi)
    const a = Math.atan2(2 * S[p][q], S[q][q] - S[p][p]) / 2, c = Math.cos(a), s = Math.sin(a);
    for (let k = 0; k < 3; k++) { const x = S[k][p], y = S[k][q]; S[k][p] = c * x - s * y; S[k][q] = s * x + c * y; }
    for (let k = 0; k < 3; k++) { const x = S[p][k], y = S[q][k]; S[p][k] = c * x - s * y; S[q][k] = s * x + c * y; }
    for (let k = 0; k < 3; k++) { const x = V[k][p], y = V[k][q]; V[k][p] = c * x - s * y; V[k][q] = s * x + c * y; }
  }
  const [a, b, c] = [0, 1, 2].sort((i, j) => S[i][i] - S[j][j]), odd = S[b][b] - S[a][a] > S[c][c] - S[b][b] ? a : c;
  return V.map((row) => row[odd]);
}

/** The two slowest swings of a body, as of a bell: a number for each place (u, v). The slowest goes once from one end of a long part to the other. ring: the two are one swing round a ring, half a hand apart. */
function swing(m) {
  const { id, n } = mesh(m), A = [], B = [], W = [], stiff = new Float64Array(n), mass = new Float64Array(n), met = new Map(), at = (k) => m.pos.subarray(m.index[k] * 3, m.index[k] * 3 + 3);
  for (let k = 0; k < m.index.length; k++) {
    const p = id[m.index[k]], q = id[m.index[next(k)]], key = Math.min(p, q) * n + Math.max(p, q);
    if (p === q) continue;
    // (the cotangent of the angle over an edge: so it is of no matter which way the faces were split into triangles)
    const [a, b, c] = [at(k), at(next(k)), at(before(k))], g = [0, 1, 2].map((d) => a[d] - c[d]), h = [0, 1, 2].map((d) => b[d] - c[d]), twice = Math.hypot(...cross(g, h)), w = Math.min(20, Math.max(0.001, dot(g, h) / (twice || 1e-12))) / 2;
    let i = met.get(key);
    if (i === undefined) { met.set(key, i = W.length); A.push(p * 2); B.push(q * 2); W.push(0); }
    W[i] += w; stiff[p] += w; stiff[q] += w; mass[p] += twice / 6;
  }
  const all = mass.reduce((x, y) => x + y, 0) || 1, sum = stiff.map((w, i) => w + mass[i] * 1e-3 + 1e-12);
  // each round what swings fast grows less; then the two are set square to an even shift and to each other
  let x = new Float64Array(n * 2), [first, second] = [0, 0];
  for (let k = 0; k < m.index.length; k++) { const p = m.index[k] * 3, v = id[m.index[k]] * 2; x[v] = m.pos[p] + 0.31 * m.pos[p + 1] + 0.17 * m.pos[p + 2]; x[v + 1] = m.pos[p + 2] - 0.23 * m.pos[p] + 0.29 * m.pos[p + 1]; }
  const square = () => {
    for (const d of [0, 1]) {
      let mean = 0, both = 0, own = 0;
      for (let i = 0; i < n; i++) mean += (mass[i] * x[i * 2 + d]) / all;
      for (let i = 0; i < n; i++) { x[i * 2 + d] -= mean; if (d) both += mass[i] * x[i * 2] * x[i * 2 + 1]; }
      for (let i = 0; i < n; i++) { if (d) x[i * 2 + 1] -= both * x[i * 2]; own += mass[i] * x[i * 2 + d] ** 2; }
      own = Math.sqrt(own) || 1;
      for (let i = 0; i < n; i++) x[i * 2 + d] /= own;
    }
  };
  square();
  for (let round = 0; round < 14; round++) {
    const want = x.map((v, i) => v * mass[i >> 1]);
    settle({ A, B, W, sum }, want, x, 200);
    square();
    // (which of the two is the slower: they are turned into each other until neither pulls on the other)
    let [p, q, r] = [0, 0, 0];
    W.forEach((w, i) => { const g = x[A[i]] - x[B[i]], h = x[A[i] + 1] - x[B[i] + 1]; p += w * g * g; q += w * g * h; r += w * h * h; });
    const t = Math.atan2(2 * q, p - r) / 2 + Math.PI / 2, c = Math.cos(t), s = Math.sin(t);
    for (let i = 0; i < n; i++) { const [g, h] = [x[i * 2], x[i * 2 + 1]]; x[i * 2] = c * g + s * h; x[i * 2 + 1] = c * h - s * g; }
    [first, second] = [c * c * p + 2 * c * s * q + s * s * r, s * s * p - 2 * c * s * q + c * c * r];
  }
  const u = Float64Array.from({ length: n }, (_v, i) => x[i * 2]), v = Float64Array.from({ length: n }, (_v, i) => x[i * 2 + 1]), wide = u.map((g, i) => (g * g + v[i] * v[i]) * all);
  return { u, v, ring: second < first * SAME && wide.reduce((l, w, i) => (mass[i] > 0 ? Math.min(l, w) : l), Infinity) > HOLE };
}
/** Two swings so near in how fast they are go round a ring, if nowhere both of them are so near to nothing (2 is the mean): a disk stands still in its middle. */
const SAME = 1.6, HOLE = 0.2;
