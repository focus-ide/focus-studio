// Points in the plane of a layout: the box a piece needs, and the move that brings points onto others.

/** The smallest box, turned as it likes, that holds these points (x, y, x, y, …): { long, short }. */
export function box(uv) {
  const list = Array.from({ length: uv.length / 2 }, (_v, i) => [uv[i * 2], uv[i * 2 + 1]]).sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const side = (points) => { const h = []; for (const p of points) { while (h.length > 1 && turn(h.at(-2), h.at(-1), p) <= 0) h.pop(); h.push(p); } h.pop(); return h; }, hull = [...side(list), ...side([...list].reverse())];
  let best = { long: 0, short: 0 }, least = Infinity;
  for (let i = 0; i < hull.length; i++) {
    const [a, b] = [hull[i], hull[(i + 1) % hull.length]], l = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (!(l > 0)) continue;
    const c = (b[0] - a[0]) / l, s = (b[1] - a[1]) / l, x = hull.map((p) => p[0] * c + p[1] * s), y = hull.map((p) => p[1] * c - p[0] * s), w = Math.max(...x) - Math.min(...x), h = Math.max(...y) - Math.min(...y);
    if (w * h < least) { least = w * h; best = { long: Math.max(w, h), short: Math.min(w, h) }; }
  }
  return best;
}
const turn = (a, b, p) => (b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]);

/** The turn, the move and, if asked for, the scale and a mirroring that bring points onto others best. list: [x, y, to x, to y]. Comes back: move(x, y), off: how far they are from meeting (squared). */
export function onto(list, { scaled = false, mirrored = false } = {}) {
  const mean = [0, 1, 2, 3].map((d) => list.reduce((s, p) => s + p[d], 0) / list.length);
  const tries = (mirrored ? [1, -1] : [1]).map((flip) => {
    let a = 0, b = 0, all = 0;
    for (const p of list) { const x = p[0] - mean[0], y = (p[1] - mean[1]) * flip, u = p[2] - mean[2], v = p[3] - mean[3]; a += x * u + y * v; b += x * v - y * u; all += x * x + y * y; }
    const l = (scaled ? all : Math.hypot(a, b)) || 1, c = a / l, s = b / l;
    const move = (x, y) => { const u = x - mean[0], v = (y - mean[1]) * flip; return [c * u - s * v + mean[2], s * u + c * v + mean[3]]; };
    return { move, off: list.reduce((sum, p) => { const [u, v] = move(p[0], p[1]); return sum + (u - p[2]) ** 2 + (v - p[3]) ** 2; }, 0) };
  });
  return tries.reduce((p, q) => (q.off < p.off ? q : p));
}
