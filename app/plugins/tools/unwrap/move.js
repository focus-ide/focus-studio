// The islands a layout has are kept, only their places change.
import { join } from "../uv/layout.js";

/** Two islands lie on one place when their outlines are nowhere further apart than this, in the size of the texture (half a point of 1024). */
const NEAR = 0.5 / 1024;

/** S: the triangles of the old layout, corners: the number of the corner of each (of all parts, one after another), apart: no two islands may share a place. Comes back: list: what pack() takes, back(moves of its first mesh): the new places by corner and island.
 *  An island goes as a whole, with what lies folded over itself; islands that lie exactly over each other (a mirrored half, a stacked copy) go together, also those one square further. Undefined: islands go beyond the texture
 *  to repeat it, they cannot be moved. */
export function islands(S, corners, apart) {
  const label = join(S, true), all = new Map(), at = (k) => [S.U[k * 2], S.U[k * 2 + 1]];
  for (let t = 0; t < S.n; t++) { const l = all.get(label[t]); if (l) l.tris.push(t); else all.set(label[t], { tris: [t], lo: [Infinity, Infinity], hi: [-Infinity, -Infinity] }); }
  for (const o of all.values()) {
    for (const t of o.tris) for (let k = t * 3; k < t * 3 + 3; k++) at(k).forEach((v, d) => { o.lo[d] = Math.min(o.lo[d], v); o.hi[d] = Math.max(o.hi[d], v); });
    o.square = [0, 1].map((d) => Math.floor((o.lo[d] + o.hi[d]) / 2)); // (one that stands in another square whole shows the same there)
    if (o.lo.some((v, d) => v < o.square[d] - 1e-4) || o.hi.some((v, d) => v > o.square[d] + 1 + 1e-4)) return undefined;
  }
  const leads = [], uvs = [], ids = [], group = [];
  for (const o of all.values()) {
    o.lead = apart ? undefined : leads.find((l) => over(S, l, o));
    if (o.lead) continue;
    leads.push(o); o.lead = o; o.group = leads.length;
    const own = new Map();
    for (const t of o.tris) {
      group.push(o.group);
      for (let k = t * 3; k < t * 3 + 3; k++) {
        const [u, v] = at(k), key = `${Math.round(u * 1e6)};${Math.round(v * 1e6)}`;
        if (!own.has(key)) { own.set(key, uvs.length / 2); uvs.push(u - o.square[0], v - o.square[1]); }
        ids.push(own.get(key));
      }
    }
  }
  // (an island that is moved by itself comes to the first square)
  const back = (moves) => {
    const home = new Map(), used = [], out = [], tris = new Uint32Array(S.n * 3);
    for (let t = 0; t < S.n; t++) {
      const o = all.get(label[t]), move = moves.get(o.lead.group) ?? ((u, v) => [u, v]); // (an island without an area stays)
      for (let k = t * 3; k < t * 3 + 3; k++) {
        const key = `${corners[k]};${label[t]}`;
        if (!home.has(key)) { home.set(key, used.length); used.push(corners[k]); const [u, v] = at(k), to = move(u - o.square[0], v - o.square[1]); out.push(to[0] + (apart ? 0 : o.square[0]), to[1] + (apart ? 0 : o.square[1])); }
        tris[k] = home.get(key);
      }
    }
    return { used, uvs: out, ids: tris };
  };
  return { list: [{ uvs: Float64Array.from(uvs), ids: Uint32Array.from(ids), group: Uint32Array.from(group) }], back };
}

/** Do two islands take the very same place? */
function over(S, a, b) {
  if ([0, 1].some((d) => Math.abs(a.lo[d] - a.square[d] - b.lo[d] + b.square[d]) > NEAR || Math.abs(a.hi[d] - a.square[d] - b.hi[d] + b.square[d]) > NEAR)) return false;
  const [p, q] = [outline(S, a), outline(S, b)], along = (list, edges) => list.every(([x, y]) => edges.some(([u, v, s, t]) => { const dx = s - u, dy = t - v, k = Math.min(1, Math.max(0, ((x - u) * dx + (y - v) * dy) / (dx * dx + dy * dy || 1))); return Math.hypot(u + k * dx - x, v + k * dy - y) <= NEAR; }));
  return along(p, q) && along(q, p);
}
/** The border of an island: edges only one triangle has: [u, v, u, v]. An edge at which it folds back over itself belongs to it too. */
function outline(S, o) {
  if (o.outline) return o.outline;
  const met = new Map(), name = (k) => `${Math.round(S.U[k * 2] * 1e6)},${Math.round(S.U[k * 2 + 1] * 1e6)}`, spread = (t) => { const u = t * 6; return (S.U[u + 2] - S.U[u]) * (S.U[u + 5] - S.U[u + 1]) - (S.U[u + 3] - S.U[u + 1]) * (S.U[u + 4] - S.U[u]); };
  for (const t of o.tris) for (let c = 0; c < 3; c++) {
    const a = t * 3 + c, b = t * 3 + ((c + 1) % 3), key = [name(a), name(b)].sort().join(";"), way = Math.sign(spread(t)), was = met.get(key);
    if (was) { was.n++; was.way += way; } else met.set(key, { n: 1, way, edge: [S.U[a * 2] - o.square[0], S.U[a * 2 + 1] - o.square[1], S.U[b * 2] - o.square[0], S.U[b * 2 + 1] - o.square[1]] });
  }
  return o.outline = [...met.values()].filter(({ n, way }) => n === 1 || way === 0).map(({ edge }) => edge);
}
