/* Focus - the change map's clouds: the outline of a group of cards, as a curve. A classic script (globalThis.FocusClouds).
   The cards' rectangles are put on a coarse world grid, blurred, and the line where the blur falls to THR is the
   outline: rectangles that come close flow into one, exactly as a drop of liquid would. It is plain arithmetic on a few thousand
   cells (about a millisecond a cloud), so the outline is made anew on every frame its cards move; the grid is fixed in the world,
   so a part of the cloud whose cards stand still stands still. The curve is drawn at any scale without being made again. */
(function (global) {
'use strict';
const SIGMA = 24, THR = 0.3675;                        // world units; THR swells a straight edge outwards by ~8 units
const BIG = 5e6;                                       // a cloud with a bigger frame (world units squared) is counted on a coarser grid
const grid = (cell) => {
  const r = Math.ceil(SIGMA * 2.6 / cell), k = [];
  let s = 0;
  for (let i = -r; i <= r; i++) s += k[i + r] = Math.exp(-((i * cell) ** 2) / (2 * SIGMA * SIGMA));
  return { CELL: cell, KR: r, K: k.map(v => v / s) };
};
const FINE = grid(12), COARSE = grid(24);
let A = new Float32Array(0), B = A;

/** rects: [x0, y0, x1, y1, opacity] in the world -> a closed smooth Path2D around them (several loops when they are apart). */
function outline(rects) {
  const path = new Path2D();
  if (!rects.length) return path;
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const r of rects) { x0 = Math.min(x0, r[0]); y0 = Math.min(y0, r[1]); x1 = Math.max(x1, r[2]); y1 = Math.max(y1, r[3]); }
  const { CELL, KR, K } = (x1 - x0) * (y1 - y0) > BIG ? COARSE : FINE;
  const gx = Math.floor(x0 / CELL) - KR - 2, gy = Math.floor(y0 / CELL) - KR - 2;
  const W = Math.ceil(x1 / CELL) + KR + 2 - gx, H = Math.ceil(y1 / CELL) + KR + 2 - gy, n = W * H;
  if (A.length < n) { A = new Float32Array(n); B = new Float32Array(n); } else A.fill(0, 0, n);
  // how much of every cell the cards cover (edges are exact, so the outline follows a card by fractions of a cell)
  for (const [a, b, c, d, o] of rects) {
    const u0 = a / CELL - gx, v0 = b / CELL - gy, u1 = c / CELL - gx, v1 = d / CELL - gy;
    for (let j = Math.floor(v0); j < v1; j++) {
      const cy = Math.min(j + 1, v1) - Math.max(j, v0), row = j * W;
      for (let i = Math.floor(u0); i < u1; i++) {
        const v = cy * (Math.min(i + 1, u1) - Math.max(i, u0)) * o;
        if (v > A[row + i]) A[row + i] = v;
      }
    }
  }
  for (let j = 0; j < H; j++) for (let i = 0, p = j * W; i < W; i++) {
    let s = 0;
    for (let k = Math.max(-KR, -i), e = Math.min(KR, W - 1 - i); k <= e; k++) s += A[p + i + k] * K[k + KR];
    B[p + i] = s;
  }
  for (let j = 0; j < H; j++) for (let i = 0, p = j * W; i < W; i++) {
    let s = 0;
    for (let k = Math.max(-KR, -j), e = Math.min(KR, H - 1 - j); k <= e; k++) s += B[p + i + k * W] * K[k + KR];
    A[p + i] = s - THR;
  }
  // marching squares: every border cell gives a piece from one of its edges to another; the pieces are strung into loops.
  // An edge's number: 2p - from the point p to the right, 2p + 1 - down.
  const next = new Map();
  for (let j = 0; j < H - 1; j++) for (let i = 0; i < W - 1; i++) {
    const p = j * W + i, a = A[p] > 0, b = A[p + 1] > 0, c = A[p + W + 1] > 0, d = A[p + W] > 0;
    const m = a | b << 1 | c << 2 | d << 3;
    if (m === 0 || m === 15) continue;
    const T = 2 * p, R = 2 * (p + 1) + 1, Bt = 2 * (p + W), L = 2 * p + 1;
    switch (m) {                                       // the inside is on the right of the way
      case 1: next.set(L, T); break;
      case 2: next.set(T, R); break;
      case 3: next.set(L, R); break;
      case 4: next.set(R, Bt); break;
      case 6: next.set(T, Bt); break;
      case 7: next.set(L, Bt); break;
      case 8: next.set(Bt, L); break;
      case 9: next.set(Bt, T); break;
      case 11: next.set(Bt, R); break;
      case 12: next.set(R, L); break;
      case 13: next.set(R, T); break;
      case 14: next.set(T, L); break;
      default: {
        const mid = A[p] + A[p + 1] + A[p + W] + A[p + W + 1] > 0;
        if (m === 5) { if (mid) { next.set(L, Bt); next.set(R, T); } else { next.set(L, T); next.set(R, Bt); } }
        else if (mid) { next.set(T, L); next.set(Bt, R); } else { next.set(T, R); next.set(Bt, L); }
      }
    }
  }
  // Where the line crosses an edge, and its direction there. The crossing is found on a cubic through four neighbours, the direction is
  // across the slope of the field: both are exact enough for the curve to be smooth at any zoom and not to depend on how the grid cuts it.
  const at = (e) => {
    const p = e >> 1, i = p % W, j = (p - i) / W, s = e & 1 ? W : 1;
    const a = A[p - s], b = A[p], c = A[p + s], d = A[p + 2 * s], k1 = (c - a) / 2, k2 = a - 2.5 * b + 2 * c - d / 2, k3 = (3 * (b - c) + d - a) / 2;
    let t = b / (b - c);
    for (let n = 0; n < 2; n++) t = Math.min(1, Math.max(0, t - (b + t * (k1 + t * (k2 + t * k3))) / ((k1 + t * (2 * k2 + t * 3 * k3)) || 1)));
    const u = (q) => (1 - t) * (A[p + q] - A[p - q]) + t * (A[p + s + q] - A[p + s - q]);
    const x = -u(W), y = u(1), l = Math.hypot(x, y) || 1;
    return [(gx + i + .5 + (e & 1 ? 0 : t)) * CELL, (gy + j + .5 + (e & 1 ? t : 0)) * CELL, x / l, y / l];
  };
  while (next.size) {
    const first = next.keys().next().value, pts = [];
    for (let e = first; next.has(e);) {
      const f = next.get(e), q = at(e), o = pts[pts.length - 1];
      next.delete(e); e = f;
      if (!o || Math.hypot(q[0] - o[0], q[1] - o[1]) > CELL / 2) pts.push(q);
    }
    if (pts.length < 3) continue;
    // cubic pieces from point to point; points on one straight line (within 0.03) give one line instead of many pieces
    const straight = (a, b) => {
      const dx = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(dx, dy) || 1;
      return Math.abs(dx * a[3] - dy * a[2]) < 0.03 && Math.abs(dx * b[3] - dy * b[2]) < 0.03 && l > 0;
    };
    let a = pts[0], end = null;
    path.moveTo(a[0], a[1]);
    for (let i = 1; i <= pts.length; i++) {
      const b = pts[i % pts.length];
      if (straight(a, b)) { end = b; continue; }
      if (end) { path.lineTo(end[0], end[1]); a = end; end = null; }
      const l = Math.hypot(b[0] - a[0], b[1] - a[1]) / 3;
      path.bezierCurveTo(a[0] + a[2] * l, a[1] + a[3] * l, b[0] - b[2] * l, b[1] - b[3] * l, b[0], b[1]);
      a = b;
    }
    path.closePath();
  }
  return path;
}
global.FocusClouds = { outline };
})(typeof globalThis !== 'undefined' ? globalThis : window);
