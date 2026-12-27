// A tree of boxes over triangles: the nearest point of a surface, the first triangle a ray meets, the pairs of triangles that cross.
// Plain arrays, metres; nothing of three.js. For a tool: import { tree, nearest, ray, pairs, cross } from "../_lib/bvh.js".

const LEAF = 4;

/** P: positions, T: three vertices a triangle, ids: which triangles (all when not given). */
export function tree(P, T, ids) {
  const list = ids ? Uint32Array.from(ids) : Uint32Array.from({ length: T.length / 3 }, (_x, i) => i), n = list.length;
  const c = new Float64Array(n * 3), lo = new Float64Array(n * 3), hi = new Float64Array(n * 3);
  for (let j = 0; j < n; j++) {
    const t = list[j];
    for (let k = 0; k < 3; k++) {
      const a = P[T[t * 3] * 3 + k], b = P[T[t * 3 + 1] * 3 + k], d = P[T[t * 3 + 2] * 3 + k];
      lo[j * 3 + k] = Math.min(a, b, d); hi[j * 3 + k] = Math.max(a, b, d); c[j * 3 + k] = (a + b + d) / 3;
    }
  }
  const order = Uint32Array.from({ length: n }, (_x, i) => i), box = [], kids = [], span = [];
  const make = (from, to) => {
    const me = kids.length / 2, b = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity], cb = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity];
    for (let i = from; i < to; i++) {
      const j = order[i];
      for (let k = 0; k < 3; k++) {
        b[k] = Math.min(b[k], lo[j * 3 + k]); b[k + 3] = Math.max(b[k + 3], hi[j * 3 + k]);
        cb[k] = Math.min(cb[k], c[j * 3 + k]); cb[k + 3] = Math.max(cb[k + 3], c[j * 3 + k]);
      }
    }
    box.push(...b);
    kids.push(-1, -1);
    span.push(from, to);
    if (to - from <= LEAF) return me;
    const axis = [0, 1, 2].reduce((a, k) => (cb[k + 3] - cb[k] > cb[a + 3] - cb[a] ? k : a), 0), mid = (from + to) >> 1;
    // the middle by centres along the longest side
    const part = order.subarray(from, to), sorted = Array.from(part).sort((x, y) => c[x * 3 + axis] - c[y * 3 + axis]);
    part.set(sorted);
    const l = make(from, mid), r = make(mid, to);
    kids[me * 2] = l; kids[me * 2 + 1] = r;
    return me;
  };
  if (n) make(0, n);
  return { P, T, list, order, box: Float64Array.from(box), kids: Int32Array.from(kids), span: Int32Array.from(span), n };
}

const boxDist2 = (B, i, x, y, z) => {
  const o = i * 6, a = Math.max(B[o] - x, 0, x - B[o + 3]), b = Math.max(B[o + 1] - y, 0, y - B[o + 4]), c = Math.max(B[o + 2] - z, 0, z - B[o + 5]);
  return a * a + b * b + c * c;
};

/** Nearest point of triangle abc to p (Ericson): { x, y, z, d2, u, v, w, f }. f: 0 inside, 1-3 a vertex (a, b, c), 4-6 an edge (ab, bc, ca). */
export function nearOnTriangle(P, a, b, c, px, py, pz) {
  const ax = P[a * 3], ay = P[a * 3 + 1], az = P[a * 3 + 2];
  const abx = P[b * 3] - ax, aby = P[b * 3 + 1] - ay, abz = P[b * 3 + 2] - az, acx = P[c * 3] - ax, acy = P[c * 3 + 1] - ay, acz = P[c * 3 + 2] - az;
  const apx = px - ax, apy = py - ay, apz = pz - az;
  const out = (u, v, w, f) => { const x = ax + abx * v + acx * w, y = ay + aby * v + acy * w, z = az + abz * v + acz * w; return { x, y, z, d2: (x - px) ** 2 + (y - py) ** 2 + (z - pz) ** 2, u, v, w, f }; };
  const d1 = abx * apx + aby * apy + abz * apz, d2 = acx * apx + acy * apy + acz * apz;
  if (d1 <= 0 && d2 <= 0) return out(1, 0, 0, 1);
  const bpx = px - P[b * 3], bpy = py - P[b * 3 + 1], bpz = pz - P[b * 3 + 2];
  const d3 = abx * bpx + aby * bpy + abz * bpz, d4 = acx * bpx + acy * bpy + acz * bpz;
  if (d3 >= 0 && d4 <= d3) return out(0, 1, 0, 2);
  const vc = d1 * d4 - d3 * d2;
  if (vc <= 0 && d1 >= 0 && d3 <= 0) { const v = d1 / (d1 - d3); return out(1 - v, v, 0, 4); }
  const cpx = px - P[c * 3], cpy = py - P[c * 3 + 1], cpz = pz - P[c * 3 + 2];
  const d5 = abx * cpx + aby * cpy + abz * cpz, d6 = acx * cpx + acy * cpy + acz * cpz;
  if (d6 >= 0 && d5 <= d6) return out(0, 0, 1, 3);
  const vb = d5 * d2 - d1 * d6;
  if (vb <= 0 && d2 >= 0 && d6 <= 0) { const w = d2 / (d2 - d6); return out(1 - w, 0, w, 6); }
  const va = d3 * d6 - d5 * d4;
  if (va <= 0 && d4 - d3 >= 0 && d5 - d6 >= 0) { const w = (d4 - d3) / (d4 - d3 + (d5 - d6)); return out(0, 1 - w, w, 5); }
  const den = 1 / (va + vb + vc), v = vb * den, w = vc * den;
  return out(1 - v - w, v, w, 0);
}

/** The nearest point of the surface to p, not farther than max: { tri, x, y, z, d, f, u, v, w } or null. */
export function nearest(tr, px, py, pz, max = Infinity) {
  if (!tr.n) return null;
  let best = null, bd = max * max;
  const stack = [0];
  while (stack.length) {
    const i = stack.pop();
    if (boxDist2(tr.box, i, px, py, pz) > bd) continue;
    const l = tr.kids[i * 2];
    if (l < 0) {
      for (let j = tr.span[i * 2]; j < tr.span[i * 2 + 1]; j++) {
        const t = tr.list[tr.order[j]], q = nearOnTriangle(tr.P, tr.T[t * 3], tr.T[t * 3 + 1], tr.T[t * 3 + 2], px, py, pz);
        if (q.d2 < bd) { bd = q.d2; best = { ...q, tri: t }; }
      }
      continue;
    }
    const r = tr.kids[i * 2 + 1], dl = boxDist2(tr.box, l, px, py, pz), dr = boxDist2(tr.box, r, px, py, pz);
    // the nearer box last, so that it is looked at first
    if (dl < dr) stack.push(r, l); else stack.push(l, r);
  }
  if (best) best.d = Math.sqrt(best.d2);
  return best;
}

/** The first triangle a ray meets (Möller–Trumbore), from o along d (need not be of length 1), between near and far times |d|:
 *  { tri, t, u, v } or null. skip(tri) leaves a triangle out (the one the ray starts on). */
export function ray(tr, o, d, near = 0, far = Infinity, skip) {
  if (!tr.n) return null;
  const inv = d.map((x) => 1 / x), P = tr.P, T = tr.T;
  let best = null, bt = far;
  const stack = [0];
  while (stack.length) {
    const i = stack.pop();
    let t0 = near, t1 = bt;
    for (let k = 0; k < 3 && t0 <= t1; k++) {
      const lo = tr.box[i * 6 + k], hi = tr.box[i * 6 + 3 + k];
      // a ray along the box's face: it is in the box along this axis or never
      if (d[k] === 0) { if (o[k] < lo || o[k] > hi) t0 = Infinity; continue; }
      let a = (lo - o[k]) * inv[k], b = (hi - o[k]) * inv[k];
      if (a > b) [a, b] = [b, a];
      t0 = Math.max(t0, a); t1 = Math.min(t1, b);
    }
    if (t0 > t1) continue;
    const l = tr.kids[i * 2];
    if (l >= 0) { stack.push(l, tr.kids[i * 2 + 1]); continue; }
    for (let j = tr.span[i * 2]; j < tr.span[i * 2 + 1]; j++) {
      const t = tr.list[tr.order[j]];
      if (skip && skip(t)) continue;
      const a = T[t * 3], b = T[t * 3 + 1], c = T[t * 3 + 2];
      const e1 = [0, 1, 2].map((k) => P[b * 3 + k] - P[a * 3 + k]), e2 = [0, 1, 2].map((k) => P[c * 3 + k] - P[a * 3 + k]);
      const p = [d[1] * e2[2] - d[2] * e2[1], d[2] * e2[0] - d[0] * e2[2], d[0] * e2[1] - d[1] * e2[0]], det = e1[0] * p[0] + e1[1] * p[1] + e1[2] * p[2];
      if (Math.abs(det) < 1e-30) continue;
      const s = [0, 1, 2].map((k) => o[k] - P[a * 3 + k]), u = (s[0] * p[0] + s[1] * p[1] + s[2] * p[2]) / det;
      if (u < 0 || u > 1) continue;
      const q = [s[1] * e1[2] - s[2] * e1[1], s[2] * e1[0] - s[0] * e1[2], s[0] * e1[1] - s[1] * e1[0]], v = (d[0] * q[0] + d[1] * q[1] + d[2] * q[2]) / det;
      if (v < 0 || u + v > 1) continue;
      const tt = (e2[0] * q[0] + e2[1] * q[1] + e2[2] * q[2]) / det;
      if (tt >= near && tt < bt) { bt = tt; best = { tri: t, t: tt, u, v }; }
    }
  }
  return best;
}

/** Pairs of triangles of two trees whose boxes overlap; each pair goes to visit(ta, tb), which may return true to stop. */
export function pairs(A, B, visit) {
  if (!A.n || !B.n) return;
  const over = (i, j) => { for (let k = 0; k < 3; k++) if (A.box[i * 6 + k] > B.box[j * 6 + 3 + k] || B.box[j * 6 + k] > A.box[i * 6 + 3 + k]) return false; return true; };
  const stack = [0, 0];
  while (stack.length) {
    const j = stack.pop(), i = stack.pop();
    if (!over(i, j)) continue;
    const la = A.kids[i * 2], lb = B.kids[j * 2];
    if (la < 0 && lb < 0) {
      for (let x = A.span[i * 2]; x < A.span[i * 2 + 1]; x++) for (let y = B.span[j * 2]; y < B.span[j * 2 + 1]; y++) if (visit(A.list[A.order[x]], B.list[B.order[y]])) return;
    } else if (lb < 0 || (la >= 0 && A.span[i * 2 + 1] - A.span[i * 2] >= B.span[j * 2 + 1] - B.span[j * 2])) stack.push(la, j, A.kids[i * 2 + 1], j);
    else stack.push(i, lb, i, B.kids[j * 2 + 1]);
  }
}

/** Where two triangles cut each other: the middle of the piece of line they share, or null. Each is cut by the other's plane into a piece of
 *  the line where the two planes meet; they cross when those pieces overlap by more than eps. Touching at a point is not crossing; two
 *  triangles in one plane are not seen. A triangle that lies on one side and touches the other's plane along an edge goes through it when
 *  its neighbour beyond that edge is on the other side: acrossA(t, i, j) / acrossB give the far corner of that neighbour, or null. */
export function cross(P, T, ta, Q, U, tb, eps = 1e-9, acrossA = null, acrossB = null) {
  const tri = (S, I, t) => [0, 1, 2].map((k) => [S[I[t * 3 + k] * 3], S[I[t * 3 + k] * 3 + 1], S[I[t * 3 + k] * 3 + 2]]);
  const a = tri(P, T, ta), b = tri(Q, U, tb);
  const plane = (v) => { const u = sub(v[1], v[0]), w = sub(v[2], v[0]), n = crossV(u, w), l = Math.hypot(...n); return l > 0 ? { n: n.map((x) => x / l), d: -dotV(n, v[0]) / l } : null; };
  const pa = plane(a), pb = plane(b);
  if (!pa || !pb) return null;
  const size = Math.max(...[...a, ...b].map((p) => Math.max(...p.map(Math.abs))), 1e-12), tol = eps * size;
  // the piece of a triangle on the other's plane: the points where its edges go through it
  const piece = (v, p, I, t, across) => {
    const s = v.map((x) => dotV(p.n, x) + p.d).map((x) => (Math.abs(x) <= tol ? 0 : x));
    if (s.every((x) => x === 0)) return "flat";
    if (s.every((x) => x >= 0) || s.every((x) => x <= 0)) {
      // on one side of the plane: touching it at a corner is no cut; along an edge it is one when the surface goes on beyond the edge
      const z = [0, 1, 2].filter((k) => s[k] === 0);
      if (z.length !== 2 || !across) return null;
      const far = across(t, I[t * 3 + z[0]], I[t * 3 + z[1]]), side = s.find((x) => x !== 0);
      if (!far) return null;
      const sf = dotV(p.n, far) + p.d;
      if (!(Math.abs(sf) > tol && Math.sign(sf) !== Math.sign(side))) return null;
    }
    const pts = [];
    for (let k = 0; k < 3; k++) {
      const x = v[k], y = v[(k + 1) % 3], sx = s[k], sy = s[(k + 1) % 3];
      if (sx === 0) pts.push(x);
      if ((sx < 0 && sy > 0) || (sx > 0 && sy < 0)) { const f = sx / (sx - sy); pts.push(x.map((c, i) => c + (y[i] - c) * f)); }
    }
    return pts;
  };
  const xa = piece(a, pb, T, ta, acrossA), xb = piece(b, pa, U, tb, acrossB);
  if (!xa || !xb || xa === "flat" || xb === "flat") return null;
  const dir = crossV(pa.n, pb.n), l = Math.hypot(...dir);
  if (!(l > 1e-12)) return null;
  const along = (p) => dotV(dir, p) / l, span = (pts) => { const t = pts.map(along); return [Math.min(...t), Math.max(...t)]; };
  const [a0, a1] = span(xa), [b0, b1] = span(xb), lo = Math.max(a0, b0), hi = Math.min(a1, b1);
  if (hi - lo <= tol) return null;
  // the middle of the shared piece, on a's piece of the line
  const ends = xa.map((p) => ({ p, t: along(p) })).sort((x, y) => x.t - y.t), p0 = ends[0], p1 = ends[ends.length - 1], mid = (lo + hi) / 2;
  const f = p1.t > p0.t ? (mid - p0.t) / (p1.t - p0.t) : 0;
  return p0.p.map((c, i) => c + (p1.p[i] - c) * f);
}
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dotV = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const crossV = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
