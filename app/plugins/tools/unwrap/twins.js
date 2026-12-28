// Bodies of a model that are the same thing over again, and bodies that are alike left and right: they may share one place of the texture.
import { some } from "./charts.js";
import { mesh } from "./surface.js";

/** Two places are one when they are this near, as a share of the size of the body. */
const NEAR = 2e-4;
/** So many ways to lay one body on another are tried at most: a ball with a dent has thousands. */
const TRIES = 2000;

/** list: bodies (charts.js); stack: "none", "copies": bodies that are one thing, moved and turned, are taken together, "halves": mirrored ones too, and the two sides of a body that is alike on both; alone: those that are to be
 *  laid by themselves in any case. Comes back { lead: the bodies to lay flat, as: for each of them how the triangles of the list lie on it, its own ones first: [{ body, face, at: the corners of the lead its three lie on, whole?: pairs
 *  of corners that have to be one in the layout for that }], folded: the axis of each body that was folded }. */
export function twins(list, stack, alone = new Set()) {
  const lead = [], as = [], folded = [], seen = new Map();
  const add = (m, body, faces) => { lead.push(m); as.push(faces.map((face, f) => ({ body, face, at: [f * 3, f * 3 + 1, f * 3 + 2] }))); return lead.length - 1; };
  for (const m of list) {
    const key = `${m.index.length};${mesh(m).n}`, alike = stack === "none" || alone.has(m) ? [] : seen.get(key) ?? [];
    const found = alike.reduce((got, { place, whole }) => { const uses = got ? undefined : placed(whole, m, 1) ?? (stack === "halves" ? placed(whole, m, -1) : undefined); return got ?? (uses && { uses, place }); }, undefined);
    if (found) { // (of a leader that is only a half itself both sides go to that half)
      for (const u of found.uses) { const at = u.at.map(found.place); as[at[0].lead].push({ body: m, face: u.face, at: at.map((q) => q.k), ...(u.whole ? { whole: u.whole.map((l) => l.map((k) => found.place(k).k)) } : {}) }); }
      continue;
    }
    if (stack === "halves" && !alone.has(m)) m.half ??= [0, 1, 2].reduce((got, axis) => got ?? halved(m, axis), undefined) ?? { axis: -1 };
    const half = stack === "halves" && !alone.has(m) && m.half.axis >= 0 ? m.half : undefined, at = half ? add(half.body, m, half.body.first) : add(m, m, [...Array(m.index.length / 3).keys()]);
    if (half) { as[at].push(...half.uses.map((u) => ({ body: m, ...u }))); folded.push(half.axis); }
    seen.set(key, [...alike, { place: (k) => ({ lead: at, k: half ? half.to(k) : k }), whole: m }]);
  }
  return { lead, as, folded };
}

/** The places of a body in metres, around their middle, and how far each is from it. */
function places(m) {
  if (m.places) return m.places;
  const { id, n } = mesh(m), P = new Float64Array(n * 3), mid = [0, 0, 0];
  m.pos.forEach((v, k) => { P[id[(k / 3) | 0] * 3 + (k % 3)] = v * m.grow; });
  for (let k = 0; k < P.length; k++) mid[k % 3] += P[k] / n;
  for (let k = 0; k < P.length; k++) P[k] -= mid[k % 3];
  const far = Float64Array.from({ length: n }, (_v, i) => Math.hypot(P[i * 3], P[i * 3 + 1], P[i * 3 + 2])), at = (i) => [P[i * 3], P[i * 3 + 1], P[i * 3 + 2]];
  return m.places = { P, n, far, at, id, long: Math.max(...far), sorted: Float64Array.from(far).sort() };
}
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], unit = (v) => { const l = Math.hypot(...v); return v.map((x) => x / l); };

/** Body b is body a turned and moved, with hand -1 mirrored too: how the triangles of b lie on a, as matched() says it. Every place of b has to come to one of a by one and the same turn. */
function placed(a, b, hand) {
  const A = places(a), B = places(b), near = A.long * NEAR;
  if (A.sorted.some((v, i) => Math.abs(v - B.sorted[i]) > near)) return undefined;
  // two places of a that say how it stands: the farthest one, and the one that with it opens the widest angle
  const widest = (value) => { let best = 0; for (let i = 1; i < A.n; i++) if (value(i) > value(best) * (1 + 1e-9)) best = i; return best; }, p = widest((i) => A.far[i]), q = widest((i) => Math.hypot(...cross(A.at(p), A.at(i))));
  const frame = (u, v, h) => { const x = unit(u), z = unit(cross(u, v)).map((d) => d * h); return [x, cross(z, x).map((d) => d * h), z]; }, own = frame(A.at(p), A.at(q), 1);
  if (own.flat().some((v) => !Number.isFinite(v))) return undefined; // (a line)
  const first = (i) => [i, ...Array(B.n).keys()].filter((v, k) => (k === 0 || v !== i) && Math.abs(B.far[v] - A.far[i]) < near), between = dot(A.at(p), A.at(q)); // (copies mostly come in the same order)
  let left = TRIES;
  for (const i of first(p)) for (const j of first(q)) {
    if (Math.abs(dot(B.at(i), B.at(j)) - between) > 2 * near * A.long) continue;
    if (left-- <= 0) return undefined;
    const to = frame(B.at(i), B.at(j), hand), uses = matched(a, b, (v) => { const at = to.map((e) => dot(e, v)); return [0, 1, 2].map((c) => at[0] * own[0][c] + at[1] * own[1][c] + at[2] * own[2][c]); });
    if (uses) return uses;
  }
  return undefined;
}

/** A body that is alike on both sides of a plane square to an axis: { axis, body: the one side (and what lies across the plane) as a body, first: its triangles, uses: how those of the other side lie on it, to(corner of the whole):
 *  the corner of the half it lies on }. */
function halved(m, axis) {
  const all = matched(m, m, (v) => v.map((x, c) => (c === axis ? -x : x)));
  if (!all) return undefined;
  const { P, id } = places(m), side = (f) => [0, 1, 2].reduce((s, k) => s + P[id[m.index[f * 3 + k]] * 3 + axis], 0), of = (k) => (k / 3) | 0, over = new Map(all.filter((u) => side(u.face) < 0 && u.at.every((k) => side(of(k)) > 0)).map((u) => [u.face, u]));
  if (!over.size) return undefined;
  const first = all.map((u) => u.face).filter((f) => !over.has(f)), where = new Map(first.map((f, i) => [f, i])), own = (k) => where.get(of(k)) * 3 + (k % 3), to = (k) => (where.has(of(k)) ? own(k) : own(over.get(of(k)).at[k % 3]));
  return { axis, body: Object.assign(some(m, first), { first }), uses: [...over.values()].map((u) => ({ face: u.face, at: u.at.map(own), ...(u.whole ? { whole: u.whole.map((l) => l.map(own)) } : {}) })), to };
}

/** Does move bring every place of b to one of a, and every triangle to a triangle? For each of b { face, at: the corners of a its three lie on }. Four corners may be split into two triangles along the other diagonal: then they
 *  lie on two triangles of a, and whole says which corners of these have to be one in the layout. */
function matched(a, b, move) {
  const A = places(a), B = places(b), near = A.long * NEAR, cell = near * 4, key = (x, y, z) => `${x},${y},${z}`;
  if (!A.grid) { A.grid = new Map(); for (let v = 0; v < A.n; v++) { const k = key(...A.at(v).map((x) => Math.round(x / cell))), l = A.grid.get(k); if (l) l.push(v); else A.grid.set(k, [v]); } }
  const to = new Int32Array(B.n).fill(-1);
  for (let v = 0; v < B.n; v++) {
    const p = move(B.at(v)), g = p.map((x) => Math.round(x / cell));
    let least = near;
    for (let i = 0; i < 27; i++) for (const w of A.grid.get(key(g[0] + (i % 3) - 1, g[1] + (((i / 3) | 0) % 3) - 1, g[2] + ((i / 9) | 0) - 1)) ?? []) { const off = Math.hypot(p[0] - A.P[w * 3], p[1] - A.P[w * 3 + 1], p[2] - A.P[w * 3 + 2]); if (off < least) { least = off; to[v] = w; } }
    if (to[v] < 0) return undefined;
  }
  const three = (l) => [...l].sort((x, y) => x - y).join(), two = (p, q) => (p < q ? `${p},${q}` : `${q},${p}`);
  if (!A.faces) { A.faces = new Map(); for (let f = 0; f < a.index.length / 3; f++) A.faces.set(three([0, 1, 2].map((k) => A.id[a.index[f * 3 + k]])), f); }
  const corner = (f, v) => f * 3 + [0, 1, 2].find((k) => A.id[a.index[f * 3 + k]] === v), out = [], left = new Map(), other = [];
  for (let f = 0; f < b.index.length / 3; f++) {
    const own = [0, 1, 2].map((k) => to[B.id[b.index[f * 3 + k]]]), of = A.faces.get(three(own));
    if (of !== undefined) { out.push({ face: f, at: own.map((v) => corner(of, v)) }); continue; }
    other.push([f, own]);
    own.forEach((v, k) => { const e = two(v, own[(k + 1) % 3]), l = left.get(e); if (l) l.push([f, own[(k + 2) % 3]]); else left.set(e, [[f, own[(k + 2) % 3]]]); });
  }
  for (const [f, own] of other) {
    const use = own.reduce((got, p, k) => {
      if (got) return got;
      const q = own[(k + 1) % 3], r = own[(k + 2) % 3], [, s] = left.get(two(p, q)).find(([g]) => g !== f) ?? [], [t, u] = s === undefined ? [] : [A.faces.get(three([r, s, p])), A.faces.get(three([r, s, q]))];
      return t === undefined || u === undefined ? undefined : { face: f, at: own.map((v) => corner(v === q ? u : t, v)), whole: [[corner(t, r), corner(u, r)], [corner(t, s), corner(u, s)]] };
    }, undefined);
    if (!use) return undefined;
    out.push(use);
  }
  return out;
}
