// The surface under a layout: which corners are one place, a calmer copy of it for cutting, and laying a piece flat with the least stretch.

const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const unit = (v) => { const l = Math.hypot(...v) || 1; return v.map((x) => x / l); };

/** Corners in one place get one number, whatever cuts their normals or an older layout have there. */
export function weld(pos) {
  let lo = Infinity, hi = -Infinity;
  for (const v of pos) { lo = Math.min(lo, v); hi = Math.max(hi, v); }
  const q = (hi - lo) * 1e-6 || 1e-9, seen = new Map(), id = new Uint32Array(pos.length / 3);
  for (let i = 0; i < id.length; i++) {
    const key = `${Math.round(pos[i * 3] / q)},${Math.round(pos[i * 3 + 1] / q)},${Math.round(pos[i * 3 + 2] / q)}`;
    if (!seen.has(key)) seen.set(key, seen.size);
    id[i] = seen.get(key);
  }
  return { id, n: seen.size };
}

/** The same surface with its corners slid along it towards their neighbours: slivers, on which a layout breaks into scraps, become ordinary triangles. Sharp edges and borders stay
 *  where they are. Only the cutting looks at it: a piece is laid flat by its real shape. */
export function calm(pos, index, times = 2, sharp = Math.cos((35 * Math.PI) / 180)) {
  const { id, n } = weld(pos), P = new Float64Array(n * 3), near = Array.from({ length: n }, () => new Set()), edges = new Map(), fixed = new Uint8Array(n), faces = index.length / 3;
  for (let i = 0; i < id.length; i++) for (let c = 0; c < 3; c++) P[id[i] * 3 + c] = pos[i * 3 + c];
  const corner = (f, k) => id[index[f * 3 + k]], at = (i) => [P[i * 3], P[i * 3 + 1], P[i * 3 + 2]];
  const normal = (f) => { const [a, b, c] = [0, 1, 2].map((k) => at(corner(f, k))); return cross(b.map((v, i) => v - a[i]), c.map((v, i) => v - a[i])); };
  const N = Array.from({ length: faces }, (_v, f) => normal(f));
  for (let f = 0; f < faces; f++) for (let k = 0; k < 3; k++) {
    const a = corner(f, k), b = corner(f, (k + 1) % 3), key = Math.min(a, b) * n + Math.max(a, b);
    if (a === b) continue;
    near[a].add(b); near[b].add(a);
    const l = edges.get(key);
    if (l) l.push(f); else edges.set(key, [f]);
  }
  for (const [key, l] of edges) {
    const flat = l.some((f) => Math.hypot(...N[f]) < 1e-18), bend = l.length === 2 && !flat ? dot(unit(N[l[0]]), unit(N[l[1]])) : 1;
    if (l.length !== 2 || bend < sharp) fixed[Math.floor(key / n)] = fixed[key % n] = 1;
  }
  for (let t = 0; t < times; t++) {
    const up = new Float64Array(n * 3), Q = P.slice();
    for (let f = 0; f < faces; f++) { const v = normal(f); for (let k = 0; k < 3; k++) for (let c = 0; c < 3; c++) up[corner(f, k) * 3 + c] += v[c]; }
    for (let i = 0; i < n; i++) {
      if (fixed[i] || !near[i].size) continue;
      const m = [0, 0, 0], u = unit([up[i * 3], up[i * 3 + 1], up[i * 3 + 2]]);
      for (const j of near[i]) for (let c = 0; c < 3; c++) m[c] += P[j * 3 + c] / near[i].size;
      const d = m.map((v, c) => v - P[i * 3 + c]), h = dot(d, u);
      for (let c = 0; c < 3; c++) Q[i * 3 + c] += 0.7 * (d[c] - h * u[c]);
    }
    P.set(Q);
  }
  return Float32Array.from({ length: pos.length }, (_v, k) => P[id[(k / 3) | 0] * 3 + (k % 3)]);
}

/** Solves for one coordinate of a piece: each corner stands by its neighbours as the triangles want it (conjugate gradients; the piece as a whole may drift, that is no matter). */
function settle(links, diag, want, x, rounds) {
  const n = x.length, r = new Float64Array(n), p = new Float64Array(n), q = new Float64Array(n), z = new Float64Array(n);
  const times = (v, out) => { for (let i = 0; i < n; i++) out[i] = diag[i] * v[i]; for (const [i, j, w] of links) { out[i] -= w * v[j]; out[j] -= w * v[i]; } };
  times(x, q);
  let rz = 0, whole = 0;
  for (let i = 0; i < n; i++) { r[i] = want[i] - q[i]; z[i] = r[i] / diag[i]; p[i] = z[i]; rz += r[i] * z[i]; whole += (want[i] * want[i]) / diag[i]; }
  for (let k = 0; k < rounds && rz > whole * 1e-12; k++) {
    times(p, q);
    let pq = 0;
    for (let i = 0; i < n; i++) pq += p[i] * q[i];
    if (!(pq > 0)) return; // (it stands where it should)
    const a = rz / pq, was = rz;
    rz = 0;
    for (let i = 0; i < n; i++) { x[i] += a * p[i]; r[i] -= a * q[i]; z[i] = r[i] / diag[i]; rz += r[i] * z[i]; }
    for (let i = 0; i < n; i++) p[i] = z[i] + (rz / was) * p[i];
  }
}

/** Lays one piece flat so that each triangle keeps its shape and size as well as it can (as rigid as possible: in turn each triangle picks how it lies, then the corners settle).
 *  P: places of its corners, tris: three corners each, uv: a first layout without folds; comes back changed, in the units of P. */
export function flatten(P, tris, uv, rounds = 12) {
  const n = uv.length / 2, faces = tris.length / 3, L = new Float64Array(faces * 6), W = new Float64Array(faces * 3), diag = new Float64Array(n), by = new Map();
  let area = 0, laid = 0, spread = 0;
  const up = [0, 0, 0];
  for (let f = 0; f < faces; f++) {
    const [i, j, k] = [tris[f * 3], tris[f * 3 + 1], tris[f * 3 + 2]], at = (a) => [P[a * 3], P[a * 3 + 1], P[a * 3 + 2]];
    const a = at(i), e = at(j).map((v, c) => v - a[c]), g = at(k).map((v, c) => v - a[c]), l = Math.hypot(...e) || 1e-12, x = dot(e, g) / l, y = Math.hypot(...cross(e, g)) / l;
    L.set([0, 0, l, 0, x, y], f * 6);
    area += (l * y) / 2;
    const own = ((uv[j * 2] - uv[i * 2]) * (uv[k * 2 + 1] - uv[i * 2 + 1]) - (uv[j * 2 + 1] - uv[i * 2 + 1]) * (uv[k * 2] - uv[i * 2])) / 2;
    laid += own; spread += Math.abs(own);
    cross(e, g).forEach((v, c) => { up[c] += v; });
    // the weight of an edge: the cotangent of the angle over it, held within bounds so that slivers do not rule
    for (let c = 0; c < 3; c++) {
      const o = (c + 2) % 3, u = [0, 1].map((d) => L[f * 6 + c * 2 + d] - L[f * 6 + o * 2 + d]), v = [0, 1].map((d) => L[f * 6 + ((c + 1) % 3) * 2 + d] - L[f * 6 + o * 2 + d]);
      const w = Math.min(10, Math.max(0.05, (u[0] * v[0] + u[1] * v[1]) / (Math.abs(u[0] * v[1] - u[1] * v[0]) || 1e-12))), p = tris[f * 3 + c], q = tris[f * 3 + ((c + 1) % 3)], key = Math.min(p, q) * n + Math.max(p, q);
      W[f * 3 + c] = w;
      diag[p] += w; diag[q] += w;
      by.set(key, (by.get(key) ?? 0) + w);
    }
  }
  const X = new Float64Array(n), Y = new Float64Array(n);
  if (Math.abs(laid) > spread / 2 && area / spread < 1e12) {
    const grow = Math.sqrt(area / spread), flip = Math.sign(laid);
    for (let i = 0; i < n; i++) { X[i] = uv[i * 2] * grow; Y[i] = uv[i * 2 + 1] * grow * flip; }
  } else { // the first layout is no layout: the piece as it is seen from straight above
    const z = unit(up), x = unit(cross(Math.abs(z[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0], z)), y = cross(z, x);
    for (let i = 0; i < n; i++) { const at = [P[i * 3], P[i * 3 + 1], P[i * 3 + 2]]; X[i] = dot(at, x); Y[i] = dot(at, y); }
  }
  for (let i = 0; i < n; i++) diag[i] ||= 1;
  const links = [...by].map(([key, w]) => [Math.floor(key / n), key % n, w]);
  for (let t = 0; t < rounds; t++) {
    const bx = new Float64Array(n), bz = new Float64Array(n);
    for (let f = 0; f < faces; f++) {
      let a = 0, b = 0;
      const each = (hit) => { for (let c = 0; c < 3; c++) { const d = (c + 1) % 3; hit(tris[f * 3 + c], tris[f * 3 + d], W[f * 3 + c], L[f * 6 + c * 2] - L[f * 6 + d * 2], L[f * 6 + c * 2 + 1] - L[f * 6 + d * 2 + 1]); } };
      each((p, q, w, x, y) => { const u = X[p] - X[q], v = Y[p] - Y[q]; a += w * (u * x + v * y); b += w * (v * x - u * y); });
      const l = Math.hypot(a, b) || 1, c = a / l, s = b / l;
      each((p, q, w, x, y) => { const u = w * (c * x - s * y), v = w * (s * x + c * y); bx[p] += u; bx[q] -= u; bz[p] += v; bz[q] -= v; });
    }
    settle(links, diag, bx, X, 60);
    settle(links, diag, bz, Y, 60);
  }
  for (let i = 0; i < n; i++) { uv[i * 2] = X[i]; uv[i * 2 + 1] = Y[i]; }
  return uv;
}
