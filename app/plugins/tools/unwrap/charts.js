// Where a surface is cut: it is taken apart into patches (grow.js), those that lie flat together are joined again (join.js), each lies by its real shape (surface.js) and the right way up (stand.js).
import { twins } from "./twins.js";
import { before, extent, flatten, folds, KEEP, laid, mesh, next, plane, sharpness, strain, union } from "./surface.js";
import { bind, crumbs, join, trim } from "./join.js";
import { field } from "./grain.js";
import { stand } from "./stand.js";
import { redraw } from "./redraw.js";
import { strips } from "./strips.js";
import { patches } from "./grow.js";

/** A layout in the making. Of a body it holds vert: the corner of the layout under each corner of each triangle, uv: where the corners of the layout lie, piece: which piece a triangle belongs to (-1: it has no area
 *  and lies nowhere), n: so many pieces. Corners of the body that are one place in one piece are one corner here, however many normals meet there. */
const layoutOf = (faces) => ({ vert: new Uint32Array(faces * 3), uv: [], piece: new Int32Array(faces).fill(-1), n: 0 });

/** Parts of a mesh that hang together, each by itself: { pos, index, normals?, mark?: what was said of the edges (surface.js), by the corners they begin at, faces: which triangles of the mesh they are, mid, grow }. A body lies around zero and is one long, so that a bead and a tower are cut alike and
 *  no number is lost far from the middle of the world: grow is its real length, mid its real place. */
export function bodies(m) {
  const { index } = m, { id, n } = mesh(m), { find, one } = union(n), by = new Map();
  for (let k = 0; k < index.length; k += 3) { one(id[index[k + 1]], id[index[k]]); one(id[index[k + 2]], id[index[k]]); }
  for (let f = 0; f < index.length / 3; f++) { const key = find(id[index[f * 3]]), l = by.get(key); if (l) l.push(f); else by.set(key, [f]); }
  return [...by.values()].map((faces) => {
    const body = some(m, faces), { mid, long } = extent(body.pos), grow = long || 1;
    return { ...body, pos: body.pos.map((v, k) => (v - mid[k % 3]) / grow), mid, grow };
  });
}
/** Some triangles of a mesh as a mesh of their own. */
export function some({ pos, index, normals, mark, way, calm, mid, grow, bound }, faces) {
  const own = new Map(), ids = new Uint32Array(faces.length * 3);
  faces.forEach((f, i) => { for (let k = 0; k < 3; k++) { const v = index[f * 3 + k]; let o = own.get(v); if (o === undefined) own.set(v, o = own.size); ids[i * 3 + k] = o; } });
  const of = (all) => { const out = new all.constructor(own.size * 3); for (const [v, o] of own) for (let c = 0; c < 3; c++) out[o * 3 + c] = all[v * 3 + c]; return out; };
  const at = bound && new Map(faces.map((f, i) => [f, i])), three = (all) => { const out = new all.constructor(faces.length * 3); faces.forEach((f, i) => { for (let k = 0; k < 3; k++) out[i * 3 + k] = all[f * 3 + k]; }); return out; };
  return { pos: of(pos), index: ids, faces, mid, grow, ...(normals ? { normals: of(normals) } : {}), ...(mark ? { mark: three(mark) } : {}), ...(way ? { way: three(way) } : {}), ...(calm ? { calm } : {}), ...(bound ? { bound: Int32Array.from(faces, (f) => at.get(bound[f]) ?? -1) } : {}) };
}

/** A body in patches (grow.js), each as it is seen from straight above. */
function patched(m, isSharp, cone) {
  // (where a pattern has a way on the one side and none on the other, as at the edge of a lid, a cut is likely)
  const held = m.way && ((f) => m.way[f * 3] !== 0 || m.way[f * 3 + 1] !== 0 || m.way[f * 3 + 2] !== 0), patch = patches(m, held ? (e) => isSharp(e) || held((e.k / 3) | 0) !== held((e.q / 3) | 0) : isSharp, cone), L = layoutOf(patch.length), { N, edges } = mesh(m), of = new Map(), way = [], faces = union(patch.length), corners = union(m.index.length);
  // one place in a patch is one corner, unless a sharp edge runs into the patch there; what hangs together by no edge are pieces of their own
  for (const e of edges) { const f = (e.k / 3) | 0, g = (e.q / 3) | 0; if (isSharp(e) || patch[f] < 0 || patch[f] !== patch[g]) continue; faces.one(f, g); corners.one(e.k, e.q); corners.one(next(e.k), before(e.q)); }
  patch.forEach((p, f) => { if (p < 0) return; const r = faces.find(f); if (!of.has(r)) { of.set(r, L.n++); way.push([0, 0, 0]); } L.piece[f] = of.get(r); for (let c = 0; c < 3; c++) way[L.piece[f]][c] += N[f * 3 + c]; });
  const met = new Map(), axes = way.map(plane);
  for (let k = 0; k < m.index.length; k++) {
    if (L.piece[(k / 3) | 0] < 0) continue;
    const r = corners.find(k), v = m.index[k] * 3;
    if (!met.has(r)) { met.set(r, L.uv.length / 2); for (const u of axes[L.piece[(k / 3) | 0]]) L.uv.push(u[0] * m.pos[v] + u[1] * m.pos[v + 1] + u[2] * m.pos[v + 2]); }
    L.vert[k] = met.get(r);
  }
  return L;
}

/** The triangles of each piece. */
export function pieces(L) {
  const out = Array.from({ length: L.n }, () => []);
  L.piece.forEach((p, f) => { if (p >= 0) out[p].push(f); });
  return out;
}
/** A piece by itself: P: places of its corners, tris: its triangles in them, uv: where they lie, corners: which corners of the layout they are, way: the direction of the pattern on them (grain.js), if one was asked for. vert: the corner of the layout under each corner of each triangle, at(v): where it lies. */
export function taken(m, vert, faces, at) {
  const own = new Map(), tris = new Uint32Array(faces.length * 3), P = [], uv = [], corners = [];
  for (let i = 0; i < tris.length; i++) {
    const k = faces[(i / 3) | 0] * 3 + (i % 3), v = vert[k];
    let o = own.get(v);
    if (o === undefined) { own.set(v, o = corners.length); corners.push(v); const c = m.index[k] * 3, [x, y] = at(v); P.push(m.pos[c], m.pos[c + 1], m.pos[c + 2]); uv.push(x, y); }
    tris[i] = o;
  }
  return { P: Float64Array.from(P), tris, uv: Float64Array.from(uv), corners, ...(m.way ? { way: Float64Array.from(tris, (_v, i) => m.way[faces[(i / 3) | 0] * 3 + (i % 3)]) } : {}) };
}
/** Hands over the pieces of a layout one after another: change(piece, its triangles) lays one otherwise and says true, that is written down. At the first false it is over. */
export function each(m, L, change) {
  for (const faces of pieces(L)) {
    const p = taken(m, L.vert, faces, (v) => [L.uv[v * 2], L.uv[v * 2 + 1]]);
    if (!change(p, faces)) return false;
    p.corners.forEach((v, k) => { L.uv[v * 2] = p.uv[k * 2]; L.uv[v * 2 + 1] = p.uv[k * 2 + 1]; });
  }
  return true;
}

/** Every piece of a body is laid flat; one that folds over itself is cut again, into patches that turn less. */
function lay(m, L, how, cone) {
  each(m, L, (p, faces) => {
    flatten(p, 12);
    if (cone < 5 || !folds(p, how.fine)) return true;
    const part = some(m, faces), again = patched(part, how.sharp, cone * 0.7), first = L.uv.length / 2, old = L.piece[faces[0]];
    lay(part, again, how, cone * 0.7);
    for (const v of again.uv) L.uv.push(v);
    faces.forEach((f, i) => { const q = again.piece[i]; L.piece[f] = q < 0 ? -1 : q === 0 ? old : L.n + q - 1; for (let k = 0; k < 3; k++) L.vert[f * 3 + k] = first + again.vert[i * 3 + k]; });
    L.n += Math.max(0, again.n - 1);
    return true;
  });
}

/** The cuts that are left are straightened, if the pieces lie as well after it. */
function straight(m, L, how) {
  const was = { vert: Uint32Array.from(L.vert), uv: [...L.uv], piece: Int32Array.from(L.piece), n: L.n };
  if (!trim(m, L, how.sharp)) return;
  if (!each(m, L, (p) => { flatten(p, 12); return !folds(p, how.fine) && strain(p).mean <= how.mean * 1.02; })) Object.assign(L, was);
}

/** The layout of one body: belts and tubes as straight strips, the rest cut into pieces that lie flat, each piece turned the right way up. */
function layout(m, o) {
  const how = { ...o, side: o.side / m.grow, fine: o.fine / m.grow, sharp: sharpness(m, o), seen: near((at, up) => o.seen(at.map((v, c) => v * m.grow + m.mid[c]), up, m.calm)) }, { strips: list, rest } = strips(m, how), L = layoutOf(m.index.length / 3);
  const add = (faces, corners, uv, piece) => { const first = L.uv.length / 2; for (const v of uv) L.uv.push(v); faces.forEach((f, i) => { L.piece[f] = piece(i); for (let k = 0; k < 3; k++) L.vert[f * 3 + k] = first + corners[i * 3 + k]; }); };
  for (const s of list) { add(s.faces, s.corners, s.uv, () => L.n); L.n++; }
  if (rest.length) { const part = pieced(list.length ? some(m, rest) : m, how), n = L.n; add(rest, part.vert, part.uv, (i) => (part.piece[i] < 0 ? -1 : n + part.piece[i])); L.n += part.n; }
  each(m, L, upright(m, L));
  return L;
}
/** Turns a piece the right way up and notes whether it has one: a floor may as well be turned by a quarter, and so may all that has no direction; what was given one may not. */
function upright({ grain }, L) {
  L.floor = new Set();
  let n = 0;
  return (p) => { if (stand(p) ? !grain || grain === "none" : grain === "none") L.floor.add(n); n++; return true; };
}
/** seen() asked once for all places of a body that are near each other and look about one way: that changes slowly, and a ray costs. */
function near(seen) {
  const known = new Map();
  return (at, up) => { const key = `${at.map((v) => Math.round(v * 48))};${up.map((v) => Math.round(v * 2))}`; let s = known.get(key); if (s === undefined) known.set(key, s = seen(at, up)); return s; };
}
/** A body cut, joined, laid flat, straightened. Stretched more than it may be it is made again of smaller pieces, at last of small patches with nothing joined. */
function pieced(m, how) {
  let best;
  for (const [mean, cone] of [[how.mean, CONE], [1 + (how.mean - 1) / 3, CONE], ...(m.way ? [] : [[1, CONE / 2]])]) { // (over crumbs no pattern runs)
    const L = patched(m, how.sharp, cone);
    trim(m, L, how.sharp);
    lay(m, L, how, cone);
    bind(m, L, how);
    if (mean > 1) { join(m, L, { ...how, mean }); crumbs(m, L, { ...how, mean }); straight(m, L, { ...how, mean }); redraw(m, L, { ...how, mean }); }
    const bad = stretched(m, L, how);
    if (!best || bad < best.bad) best = { L, bad };
    if (bad <= how.least) break;
  }
  return best.L;
}
/** The share of all the surface, in percent, on which the texture is drawn out one way more than it may be. */
function stretched(m, L, { skew, area }) {
  let bad = 0;
  each(m, L, (p) => { bad += strain(p, skew).worst; return true; });
  return (bad * m.grow ** 2 * 100) / area;
}
/** The same cuts on the same triangles in another place, drawn out otherwise maybe: undefined: they do not do there, or an edge is sharp there that is not cut. */
function again(m, L, o) {
  const it = { ...L, uv: [...L.uv] }, fine = o.fine / m.grow;
  if (laid(m, L, sharpness(m, o)).some((e) => (e.sharp ? e.whole : e.mark === KEEP && !e.whole))) return undefined;
  if (!each(m, it, (p) => { flatten(p, 30); return !folds(p, fine); }) || stretched(m, it, o) > o.least) return undefined;
  each(m, it, upright(m, it));
  return it;
}

/** parts: [{ pos, index, normals?, mark?: what was said of its edges (marks.js), grain?: which way its pattern runs (grain.js), calm?: no cut is to be in sight in front on it, as?: the part before it that has the same triangles in another place }] in metres; o: { sharp, hard: cosines, which edges are always cut (surface.js, sharpness), mean: how much a piece may
 *  be stretched on the average, skew, least: and at one place, on such a share of the surface, size: the side of the texture in points, seen(at, up): how well the surface is seen at a place, 0..1, stack: "none", or what may lie
 *  over each other: "copies", "halves" }. Comes back { made: for each part { corners: its corner behind each corner of the new layout, ids: its triangles in the new corners, uvs: these laid flat, in metres, v down as in a
 *  picture, group: the piece of each triangle, 0: none, like: for a corner that lies over another one [part, corner], loose: the pieces that are floors }, copies: so many bodies that lie over another one, folded: [the axis (0, 1, 2) for each that was folded] }. */
export function cut(parts, o) {
  const all = parts.map((p) => bodies(p).map((m) => Object.assign(m, p.calm ? { calm: true } : {}, p.grain ? { grain: p.grain, way: field(m, p.grain) } : {}))), after = new Map(), list = [];
  all.forEach((l, part) => {
    const first = all[parts[part].as];
    l.forEach((m, k) => {
      m.part = part;
      if (first?.length === l.length && first[k].index.length === m.index.length && first[k].index.every((v, i) => v === m.index[i])) after.set(first[k], [...(after.get(first[k]) ?? []), m]); else list.push(m);
    });
  });
  let { lead, as, folded } = twins(list, o.stack);
  // side: about as large the square will be on the surface; fine: a point of the texture there, were it full
  const area = [...lead, ...[...after.values()].flat()].reduce((s, m) => s + mesh(m).area * m.grow ** 2, 0), how = { ...o, area, side: Math.sqrt(area / 0.6), fine: Math.sqrt(area) / o.size }, layouts = new Map(), alone = new Set();
  for (;;) {
    lead.forEach((m, k) => {
      if (layouts.has(m)) return;
      m.bound = new Int32Array(m.index.length / 3).fill(-1); // (triangles no cut goes between: something lies on the two as if they were one)
      for (const { whole } of as[k]) if (whole) { const [t, u] = whole[0].map((c) => (c / 3) | 0); m.bound[t] = u; m.bound[u] = t; }
      layouts.set(m, layout(m, how));
    });
    // what does not do on its leader is laid by itself: a cut goes between two triangles it takes for one, or it has a sharp edge where the leader has none
    const split = o.stack === "none" ? [] : unlike(list, lead, as, layouts, how);
    if (!split.length) break;
    for (const m of split) alone.add(m);
    ({ lead, as, folded } = twins(list, o.stack, alone));
  }
  const made = parts.map((p) => ({ ids: new Uint32Array(p.index.length), group: new Uint32Array(p.index.length / 3), corners: [], uvs: [], like: new Map(), loose: new Set(), met: new Map() }));
  let count = 0, n = 0;
  /** Writes the layout of a body into its part, and into those of all that lie over it. */
  const put = (m, L, uses) => {
    const home = new Map();
    n++;
    for (const p of L.floor) made[uses[0].body.part].loose.add(count + p + 1);
    uses.forEach(({ body, face, at }, i) => {
      const { part, faces } = body, to = made[part], f = faces[face], none = at.some((c) => L.piece[(c / 3) | 0] < 0), own = i < L.piece.length; // (its own triangles come first, copies after them)
      if (own && !none) to.group[f] = count + L.piece[(at[0] / 3) | 0] + 1;
      for (let k = 0; k < 3; k++) { // (a corner of the part comes once for every place it has in the layout)
        const v = parts[part].index[f * 3 + k], w = L.vert[at[k]], key = none ? `${v}` : `${v};${n};${w};${own}`;
        let c = to.met.get(key);
        if (c === undefined) { to.met.set(key, c = to.corners.length); to.corners.push(v); to.uvs.push(...(none ? [0, 0] : [L.uv[w * 2] * m.grow, -L.uv[w * 2 + 1] * m.grow])); }
        to.ids[f * 3 + k] = c;
        if (none) continue;
        if (!own) to.like.set(c, home.get(w)); else if (!home.has(w)) home.set(w, [part, c]);
      }
    });
    count += L.n;
  };
  const self = (m) => Array.from(m.faces, (_f, k) => ({ body: m, face: k, at: [k * 3, k * 3 + 1, k * 3 + 2] }));
  lead.forEach((m, k) => {
    const L = layouts.get(m);
    put(m, L, as[k]);
    for (const b of after.get(m) ?? []) put(b, again(b, L, how) ?? layout(b, how), self(b));
  });
  return { made: made.map(({ ids, group, corners, uvs, like, loose }) => ({ ids, group, corners: Uint32Array.from(corners), uvs: Float64Array.from(uvs), like, loose })), copies: list.length - lead.length, folded };
}
/** Bodies for which the layout of the body they lie on does not do. */
function unlike(list, lead, as, layouts, how) {
  const lies = new Map(list.map((m) => [m, new Array(m.index.length)])), out = new Set();
  as.forEach((uses, k) => {
    const { vert } = layouts.get(lead[k]);
    uses.forEach((u, i) => { u.at.forEach((c, n) => { lies.get(u.body)[u.face * 3 + n] = `${k};${vert[c]};${i < vert.length / 3}`; }); if (u.whole?.some(([p, q]) => vert[p] !== vert[q])) out.add(u.body); });
  });
  for (const [m, at] of lies) { const isSharp = sharpness(m, how); if (mesh(m).edges.some((e) => { const whole = at[e.k] === at[e.q] && at[next(e.k)] === at[before(e.q)]; return isSharp(e) ? whole : e.mark === KEEP && !whole; })) out.add(m); }
  return [...out].filter((m) => !lead.includes(m)); // (one that is laid by itself is as good as it can be)
}
/** So far a patch may turn, in degrees, to be seen from straight above without folding and laid flat with little stretch. Larger ones are harder to join, smaller ones are many. */
const CONE = 45;
