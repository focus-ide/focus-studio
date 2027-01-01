// How far a thing is from a body, or one region of a model from another, with a side: below zero is inside. The side comes from the
// pseudo-normal of the nearest element of the surface (face, edge or vertex, angle-weighted), so it holds at corners and on thin walls;
// by an open edge it is not known and said so.
import { weld } from "./scene.js";
import { tree, nearest, pairs, cross } from "../_lib/bvh.js";
import { placeWords } from "./regions.js";

const mm = (x) => Math.round(x * 1e5) / 100;

/** Normals for the side of a point: of faces, of the places of vertices and of edges; open edges and their vertices marked. */
function sides(P, T, ids, wid) {
  const fn = new Float64Array(T.length), vn = new Map(), en = new Map(), open = new Set(), rim = new Set(), count = new Map(), good = [], around = new Map(), edges = new Map();
  const most = wid.reduce((a, b) => Math.max(a, b), 0) + 1, key = (a, b) => (a < b ? a * most + b : b * most + a);
  for (const t of ids) {
    const i = [T[t * 3], T[t * 3 + 1], T[t * 3 + 2]], p = i.map((v) => [P[v * 3], P[v * 3 + 1], P[v * 3 + 2]]);
    const u = p[1].map((x, k) => x - p[0][k]), v = p[2].map((x, k) => x - p[0][k]), n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]], l = Math.hypot(...n);
    // a flat triangle has no side: it is left out of the surface
    if (!(l > 1e-12 * (u[0] ** 2 + u[1] ** 2 + u[2] ** 2 + v[0] ** 2 + v[1] ** 2 + v[2] ** 2))) continue;
    good.push(t);
    for (let k = 0; k < 3; k++) fn[t * 3 + k] = n[k] / l;
    for (const x of new Set(i.map((y) => wid[y]))) (around.get(x) ?? around.set(x, []).get(x)).push(t);
    for (let k = 0; k < 3; k++) {
      const a = p[k], b = p[(k + 1) % 3], c = p[(k + 2) % 3], e1 = b.map((x, j) => x - a[j]), e2 = c.map((x, j) => x - a[j]);
      const ang = Math.acos(Math.max(-1, Math.min(1, (e1[0] * e2[0] + e1[1] * e2[1] + e1[2] * e2[2]) / ((Math.hypot(...e1) * Math.hypot(...e2)) || 1))));
      const w = wid[i[k]], s = vn.get(w) ?? [0, 0, 0];
      for (let j = 0; j < 3; j++) s[j] += ang * fn[t * 3 + j];
      vn.set(w, s);
      if (wid[i[k]] === wid[i[(k + 1) % 3]]) continue;
      const e = key(wid[i[k]], wid[i[(k + 1) % 3]]), se = en.get(e) ?? [0, 0, 0];
      for (let j = 0; j < 3; j++) se[j] += fn[t * 3 + j];
      en.set(e, se);
      count.set(e, (count.get(e) ?? 0) + 1);
      (edges.get(e) ?? edges.set(e, []).get(e)).push(t);
    }
  }
  // by an edge of one face (open) or of three and more (not a plain wall) the side is not known
  for (const [e, c] of count) if (c !== 2) { open.add(e); rim.add(Math.floor(e / most)); rim.add(e % most); }
  return { fn, vn, en, open, rim, key, good, around, edges };
}

/** The far corner of the face beyond the edge (i, j) of triangle t, or null where the edge has not just two faces. */
function across(P, T, wid, S) {
  return (t, i, j) => {
    const list = S.edges.get(S.key(wid[i], wid[j]));
    if (!list || list.length !== 2) return null;
    const o = list[0] === t ? list[1] : list[0];
    for (let k = 0; k < 3; k++) { const v = T[o * 3 + k]; if (wid[v] !== wid[i] && wid[v] !== wid[j]) return [P[v * 3], P[v * 3 + 1], P[v * 3 + 2]]; }
    return null;
  };
}

/** Distance from p to the surface with a side: { d, unsure, q, tri } (d in metres, below zero inside). */
function signed(tr, S, wid, p, max) {
  const h = nearest(tr, p[0], p[1], p[2], max);
  if (!h) return null;
  const T = tr.T, a = T[h.tri * 3], b = T[h.tri * 3 + 1], c = T[h.tri * 3 + 2];
  let n, unsure = false, faces = [h.tri];
  if (h.f === 0) n = [S.fn[h.tri * 3], S.fn[h.tri * 3 + 1], S.fn[h.tri * 3 + 2]];
  else if (h.f <= 3) { const w = wid[[a, b, c][h.f - 1]]; n = S.vn.get(w); unsure = S.rim.has(w); faces = S.around.get(w) ?? faces; }
  else { const [x, y] = [[a, b], [b, c], [c, a]][h.f - 4], e = S.key(wid[x], wid[y]); n = S.en.get(e); unsure = S.open.has(e); faces = S.edges.get(e) ?? faces; }
  const l = n ? Math.hypot(...n) : 0;
  // faces folded onto each other give no normal there
  if (!(l > 1e-9)) return { d: h.d, unsure: true, q: [h.x, h.y, h.z], tri: h.tri, n: [0, 0, 0] };
  const s = (p[0] - h.x) * n[0] + (p[1] - h.y) * n[1] + (p[2] - h.z) * n[2];
  if (s === 0 && h.d > 0) unsure = true;
  // over a face: the point stands straight out from one of the faces at its nearest element (also over an inner edge of a flat face)
  const out = [p[0] - h.x, p[1] - h.y, p[2] - h.z], lo = Math.hypot(...out);
  const over = h.f === 0 || (lo > 0 && faces.some((t) => (out[0] * S.fn[t * 3] + out[1] * S.fn[t * 3 + 1] + out[2] * S.fn[t * 3 + 2]) / lo > 0.999));
  return { d: s < 0 ? -h.d : h.d, unsure, q: [h.x, h.y, h.z], tri: h.tri, over, n: n.map((x) => x / l) };
}

/** set: { below: [mm], deep (mm), places, from, to, skip: [region names] }. */
export function gap(job, model, body, regions, set) {
  const ru = job.lang === "ru", nt = model.T.length / 3, name = (r) => regions.names[r], where = (p, r) => placeWords(model, p, name(r), ru, job.set.front), at = (p) => p.map(mm), named = (x) => { const i = regions.names.indexOf(x); if (i < 0) throw new Error(`gap: no region "${x}"; there are: ${regions.names.join(", ")}`); return i; };
  const skip = new Set((set.skip ?? []).map(named)), from = set.from ? named(set.from) : -1, to = set.to ? named(set.to) : -1;
  if (!body && to < 0) throw new Error(`gap: give a body, or name the region it is measured to ("to")`);
  if (body && to >= 0) throw new Error(`gap: "to" measures between regions of one model; with a body leave it out`);
  const item = [];
  for (let t = 0; t < nt; t++) { const r = regions.of[t]; if (!skip.has(r) && r !== to && (from < 0 || r === from)) item.push(t); }
  if (!item.length) throw new Error("gap: nothing is left to measure from");
  const wm = weld(model.P, model.size * 1e-7).id;
  // the surface measured to: the body, or a region of the same model
  const surf = body ? { P: body.P, T: body.T, ids: Array.from({ length: body.T.length / 3 }, (_x, i) => i), wid: weld(body.P, body.size * 1e-7).id, m: body }
    : { P: model.P, T: model.T, ids: Array.from({ length: nt }, (_x, i) => i).filter((t) => regions.of[t] === to), wid: wm, m: model };
  const S = sides(surf.P, surf.T, surf.ids, surf.wid);
  if (!S.good.length) { const what = body ? body.file : name(to); job.unchecked("gap", ru ? `у «${what}» нет ни одного треугольника с площадью` : `"${what}" has no triangles with an area`); return { to: what, empty: true }; }
  const tr = tree(surf.P, surf.T, S.good), Si = sides(model.P, model.T, item, wm), it = tree(model.P, model.T, Si.good);
  // every place of the thing once
  const seen = new Set(), probes = [];
  for (const t of item) for (let k = 0; k < 3; k++) { const v = model.T[t * 3 + k]; if (!seen.has(wm[v])) { seen.add(wm[v]); probes.push([v, regions.of[t]]); } }
  const below = (set.below ?? []).map((x) => x / 1000), deep = set.deep / 1000, rows = [];
  let unsure = 0, sum = 0, counted = 0;
  for (const [v, r] of probes) {
    const p = [model.P[v * 3], model.P[v * 3 + 1], model.P[v * 3 + 2]], h = signed(tr, S, surf.wid, p);
    if (!h) continue;
    if (h.unsure) { unsure++; continue; }
    rows.push({ p, d: h.d, r });
    sum += h.d; counted++;
  }

  const result = { from: from >= 0 ? name(from) : model.file, to: body ? body.file : name(to), probes: probes.length, unsure, units: "mm; vertices of the thing with a side, and vertices of the other side to the thing's faces" };
  if (!rows.length) job.unchecked("gap", ru ? `все ${probes.length} вершин у открытого края, сторона не известна` : `all ${probes.length} vertices are by an open edge, their side is not known`);

  // triangles of the thing that go through the surface. Parts of one model next to each other along a seam: each side has no face beyond
  // the seam in its own region, so the seam is no cut; where both go on through each other's plane, it is one
  const crossing = new Map(), crossedB = new Set(), overA = across(model.P, model.T, wm, Si), overB = across(surf.P, surf.T, surf.wid, S);
  let crossed = 0, crossAt = null, crossRegion = -1;
  const meetOf = new Map();
  pairs(it, tr, (ta, tb) => {
    const meet = cross(model.P, model.T, ta, surf.P, surf.T, tb, 1e-9, overA, overB);
    if (meet) {
      crossed++;
      const r = regions.of[ta];
      crossing.set(r, (crossing.get(r) ?? 0) + 1);
      crossedB.add(tb);
      if (!meetOf.has(r)) meetOf.set(r, meet);
      if (!crossAt) { crossAt = meet; crossRegion = r; }
    }
    return false;
  });
  result.crossing = { pairs: crossed, regions: [...crossing].map(([r, n]) => ({ region: name(r), pairs: n })), at: crossAt ? at(crossAt) : null, place: crossAt ? where(crossAt, crossRegion) : null };

  // the body coming out through the thing: from the triangles where the body crosses it, over the body's vertices that are outside the thing,
  // over its faces, and look the way its face there does; how far the last of them is
  const beyond = (w, h) => (S.around.get(w) ?? []).some((t) => S.fn[t * 3] * h.n[0] + S.fn[t * 3 + 1] * h.n[1] + S.fn[t * 3 + 2] * h.n[2] > 0.5);
  const outW = new Set();
  if (body) {
    const bw = surf.wid, out = [], seenV = new Set(), box = it.box, guard = model.size * 0.5, queue = [];
    const nextTo = new Map();
    for (const t of S.good) for (let k = 0; k < 3; k++) {
      const x = bw[body.T[t * 3 + k]], y = bw[body.T[t * 3 + (k + 1) % 3]];
      if (x === y) continue;
      (nextTo.get(x) ?? nextTo.set(x, new Set()).get(x)).add(y);
      (nextTo.get(y) ?? nextTo.set(y, new Set()).get(y)).add(x);
    }
    const at0 = new Map();
    for (let v = 0; v < body.P.length / 3; v++) if (!at0.has(bw[v])) at0.set(bw[v], v);
    for (const t of crossedB) for (let k = 0; k < 3; k++) queue.push(bw[body.T[t * 3 + k]]);
    while (queue.length) {
      const w = queue.pop();
      if (seenV.has(w)) continue;
      seenV.add(w);
      const v = at0.get(w), p = [body.P[v * 3], body.P[v * 3 + 1], body.P[v * 3 + 2]];
      if ([0, 1, 2].some((k) => p[k] < box[k] - guard || p[k] > box[3 + k] + guard)) continue;
      const h = signed(it, Si, wm, p);
      // only over a face of the thing: past its rims the body is beside it, not through it
      if (!h || h.unsure || h.d <= 0 || !h.over) continue;
      // a corner of the body has a face for each side: it comes out when one of them looks the way the thing does there
      if (!beyond(w, h)) continue;
      out.push({ p, d: h.d, r: regions.of[h.tri] });
      outW.add(w);
      for (const x of nextTo.get(w) ?? []) if (!seenV.has(x)) queue.push(x);
    }
    out.sort((a, b) => b.d - a.d);
    result.through = { vertices: out.length, most: out.length ? mm(out[0].d) : 0, at: out.length ? at(out[0].p) : null, place: out.length ? where(out[0].p, out[0].r) : null };
  }

  // the other way: vertices of the surface to the faces of the thing, so that two faces near each other are not measured only at corners.
  // The vertices that came out through the thing are said there, not as a gap
  const back = [], seenB = new Set();
  for (const t of S.good) for (let k = 0; k < 3; k++) {
    const v = surf.T[t * 3 + k], w = surf.wid[v];
    if (seenB.has(w)) continue;
    seenB.add(w);
    if (outW.has(w)) continue;
    const p = [surf.P[v * 3], surf.P[v * 3 + 1], surf.P[v * 3 + 2]], h = nearest(it, p[0], p[1], p[2]);
    if (h) back.push({ p, d: h.d, r: regions.of[h.tri], back: true });
  }
  // where the surfaces cross, the nearest they come is nothing: a place of its own at the crossing of each region (a depth inside stays
  // below it)
  for (const [r, p] of meetOf) back.push({ p, d: 0, r, back: true, crossing: true });

  if (rows.length) {
    rows.sort((a, b) => a.d - b.d);
    // the item's vertices inside go first; then the nearest of both ways
    const all = [...rows, ...back].sort((a, b) => a.d - b.d || (b.crossing ? 1 : 0) - (a.crossing ? 1 : 0));
    // the worst places, each apart from the others by a fiftieth of the model
    const apart = model.size / 50, places = [];
    for (const x of all) {
      if (places.length >= set.places) break;
      if (places.every((y) => Math.hypot(...x.p.map((c, k) => c - y.p[k])) > apart)) places.push(x);
    }
    const byRegion = new Map();
    for (const x of all) {
      const g = byRegion.get(x.r) ?? { region: name(x.r), least: Infinity, inside: 0, vertices: 0 };
      g.least = Math.min(g.least, x.d);
      if (!x.back) { g.vertices++; if (x.d < 0) g.inside++; }
      byRegion.set(x.r, g);
    }
    Object.assign(result, {
      least: mm(all[0].d), mean: mm(sum / counted), vertices: rows.length, otherVertices: back.filter((x) => !x.crossing).length,
      inside: rows.filter((x) => x.d < 0).length, deeper: rows.filter((x) => x.d < -deep).length,
      below: below.map((b) => ({ mm: mm(b), vertices: rows.filter((x) => x.d < b).length })),
      places: places.map((x) => ({ mm: mm(x.d), raw: x.d, at: at(x.p), place: where(x.p, x.r), ...(x.crossing ? { crossing: true } : {}) })),
      regions: [...byRegion.values()].map((g) => ({ ...g, least: mm(g.least) })),
    });
  }
  facts(job, result, set, ru);
  return result;
}

function facts(job, r, set, ru) {
  // (a hundredth of a millimetre is the noise of surfaces that lie on each other, not a depth)
  const worth = (x) => x.raw < set.near / 1000 - 5e-6 && !x.crossing, few = (l) => (l.length > 8 ? [...l.slice(0, 8), `… (${l.length})`] : l);
  const xyz = (p) => `(${p.join(", ")})`, point = (p) => (ru ? `точка ${xyz(p)}` : `point ${xyz(p)}`), some = (r.places ?? []).filter((x) => !worth(x) && !x.crossing);
  // what is worth a look, each place on its own: inside (or nearer than asked), the crossing, the body through. A crossing is said once, as a crossing
  const found = (key, what, p, more) => job.find("gap", { key: `${key} ${p.place}`, where: { point: p.at }, place: p.place, vars: { what: `${what}, ${point(p.at)}` }, ...more });
  for (const p of (r.places ?? []).filter(worth)) found(p.mm < 0 ? "inside" : "near", p.mm < 0 ? (ru ? "внутри" : "inside") : ru ? "близко" : "near", p, { measured: p.mm, unit: "mm", worse: "less" });
  const c = r.crossing, by = c.regions.length > 1 ? ` (${few([...c.regions].sort((a, b) => b.pairs - a.pairs).map((g) => `${g.region} ${g.pairs}`)).join(", ")})` : "";
  if (c.pairs) found("crossing", ru ? `пересекаются, пар треугольников ${c.pairs}${by}` : `they cross, ${c.pairs} pairs of triangles${by}`, c, { worse: "more" });
  if (r.through?.vertices) found("through", ru ? `тело выходит наружу сквозь вещь, вершин ${r.through.vertices}, дальше всего` : `the body comes out through it, ${r.through.vertices} vertices, the farthest`, r.through, { measured: r.through.most, unit: "mm", worse: "more" });
  if (r.least !== undefined) {
    const p = r.places[0], below = r.below.filter((b) => b.mm !== 0).map((b) => (ru ? `, ближе ${b.mm} мм: ${b.vertices}` : `, nearer than ${b.mm} mm: ${b.vertices}`)).join("");
    job.fact("said.least", undefined, undefined, { least: r.least, from: r.from, to: r.to, place: p.place, at: xyz(p.at) });
    job.fact("said.count", undefined, undefined, { from: r.from, of: r.vertices, inside: r.inside, deep: set.deep, deeper: r.deeper, mean: r.mean, below });
    if (some.length && !(some.length === 1 && some[0] === p)) job.fact("said.places", undefined, undefined, { list: some.filter((x) => x !== p).map((x) => `${x.mm} ${ru ? "мм" : "mm"} ${x.place} ${xyz(x.at)}`).join("; ") });
    if (r.regions.length > 1) job.fact("said.regions", undefined, undefined, { list: few([...r.regions].sort((a, b) => a.least - b.least).map((g) => `${g.region} ${g.least}${g.inside ? ` (${ru ? "внутри" : "inside"} ${g.inside}/${g.vertices})` : ""}`)).join("; ") });
  }
  if (r.unsure) job.fact("said.unsure", undefined, undefined, { n: r.unsure, of: r.probes });
}
