// Rays at the model: where each one meets it first, from which side, or that it misses. A list of rays, a grid along a view, rays round a
// vertical axis, rays that should reach the body through the thing, and the share of the surface seen from outside. Millimetres, Y up.
import { tree, ray } from "../_lib/bvh.js";
import { placeWords } from "./regions.js";

const mm = (x) => Math.round(x * 1e5) / 100;
const MOST = 200000, MOST_SEEN = 10000000;
const VIEWS = { front: [2, 1], back: [2, -1], left: [0, 1], right: [0, -1], top: [1, 1], bottom: [1, -1] };

/** set: { list: [{ from, dir, min, max }], grid: [{ view, step, heights }], around: [{ axis: [x, z], heights, count }], through, visible }. */
export function rays(job, model, body, regions, set) {
  const ru = job.lang === "ru", facing = job.set.front === "-Z" ? -1 : 1, tr = tree(model.P, model.T), result = {};
  const bt = set.through ? (set.through === "body" && body ? tree(body.P, body.T) : null) : null;
  if (set.through && !bt) throw new Error(`rays: through "${set.through}" needs the body`);
  const normal = (t) => {
    const P = model.P, T = model.T, a = T[t * 3], b = T[t * 3 + 1], c = T[t * 3 + 2];
    const u = [0, 1, 2].map((k) => P[b * 3 + k] - P[a * 3 + k]), v = [0, 1, 2].map((k) => P[c * 3 + k] - P[a * 3 + k]);
    return [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
  };
  /** One ray in millimetres; the answer in millimetres. */
  const three = (v) => Array.isArray(v) && v.length === 3 && v.every(Number.isFinite);
  const cast = (from, dir, min = 0, max = Infinity, withBody = true) => {
    const l = three(dir) ? Math.hypot(...dir) : 0;
    if (!(l > 0) || !three(from)) throw new Error("rays: a ray needs from: [x, y, z] and dir: [x, y, z] that is not zero");
    if (!(Number.isFinite(min) && min >= 0 && max > min)) throw new Error("rays: a ray's min and max are millimetres along it, 0 ≤ min < max");
    const o = from.map((x) => x / 1000), d = dir.map((x) => x / l), h = ray(tr, o, d, min / 1000, max / 1000);
    const out = { from, dir };
    if (h) {
      const p = o.map((x, k) => x + d[k] * h.t), n = normal(h.tri), side = n[0] * d[0] + n[1] * d[1] + n[2] * d[2] < 0 ? "front" : "back";
      Object.assign(out, { at: p.map(mm), distance: mm(h.t), region: regions.names[regions.of[h.tri]], side });
    } else out.miss = true;
    if (bt && withBody) {
      const hb = ray(bt, o, d, min / 1000, max / 1000);
      out.body = hb ? mm(hb.t) : null;
      // the body is seen through the thing when the ray meets the body before the thing, or the thing not at all
      out.seen = !!hb && (!h || hb.t < h.t);
    }
    return out;
  };
  const box = { min: model.box.min.map((x) => x * 1000), max: model.box.max.map((x) => x * 1000) }, pad = 10;
  // every grid and every ring is sized and counted before a single ray goes: all of them together are no more than MOST
  const grids = set.grid.map((g) => {
    const v = VIEWS[g.view];
    if (!v) throw new Error(`rays: view is one of ${Object.keys(VIEWS).join(", ")}`);
    if (!(g.step > 0)) throw new Error("rays: a grid needs step in mm");
    const [axis, sign0] = v, sign = axis === 1 ? sign0 : sign0 * facing, [u, w] = axis === 1 ? [0, 2] : [axis === 2 ? 0 : 2, 1];
    const ws = g.heights?.length ? { n: g.heights.length, at: (i) => g.heights[i], show: (i) => g.heights[i] } : steps(box.min[w], box.max[w], g.step), us = steps(box.min[u], box.max[u], g.step);
    return { g, axis, sign, u, w, ws, us, n: ws.n * us.n };
  });
  const rings = set.around.map((g) => {
    const n = g.count ?? 16;
    if (!(Number.isInteger(n) && n >= 1)) throw new Error("rays: around needs a whole count from 1");
    if (!g.heights?.length) throw new Error("rays: around needs heights: [mm]");
    return { g, count: n, n: n * g.heights.length };
  });
  const all = set.list.length + grids.reduce((k, x) => k + x.n, 0) + rings.reduce((k, x) => k + x.n, 0);
  if (all > MOST) throw new Error(`rays: ${all} rays is more than ${MOST}; take a larger step, fewer heights or a smaller count`);
  if (set.visible && (model.T.length / 3) * set.visible > MOST_SEEN) throw new Error(`rays: ${model.T.length / 3} triangles × ${set.visible} directions is more than ${MOST_SEEN}; take fewer directions`);

  if (set.list.length) result.list = set.list.map((r) => cast(r.from, r.dir, r.min, r.max));
  if (grids.length) {
    result.grid = grids.map(({ g, axis, sign, u, w, ws, us }) => {
      const rows = Array.from({ length: ws.n }, (_x, j) => {
        const y = ws.at(j);
        return { [axis === 1 ? "z" : "height"]: ws.show(j), hits: Array.from({ length: us.n }, (_z, i) => {
          const from = [0, 0, 0], dir = [0, 0, 0];
          from[u] = us.at(i); from[w] = y; from[axis] = sign > 0 ? box.max[axis] + pad : box.min[axis] - pad; dir[axis] = -sign;
          const r = cast(from, dir, 0, Infinity, false);
          return r.miss ? null : r.at[axis];
        }) };
      });
      return { view: g.view, along: ["x", "y", "z"][u], across: Array.from({ length: us.n }, (_x, i) => us.show(i)), rows, axis: ["x", "y", "z"][axis] };
    });
  }
  if (rings.length) {
    result.around = rings.map(({ g, count }) => {
      const [cx, cz] = g.axis ?? [0, 0];
      // from beyond the corner of the box farthest from the axis, and no further than the axis: one side of it only
      const reach = Math.max(...[box.min[0], box.max[0]].flatMap((x) => [box.min[2], box.max[2]].map((z) => Math.hypot(x - cx, z - cz)))) + pad;
      return { axis: [cx, cz], rows: g.heights.map((y) => ({ height: y, radius: Array.from({ length: count }, (_x, i) => {
        const a = (2 * Math.PI * i) / count, d = [Math.sin(a) * facing, 0, Math.cos(a) * facing], from = [cx + d[0] * reach, y, cz + d[2] * reach];
        const r = cast(from, d.map((x) => -x), 0, reach * (1 + 1e-9), false);
        return r.miss ? null : Math.round(Math.hypot(r.at[0] - cx, r.at[2] - cz) * 10) / 10;
      }) })), angles: Array.from({ length: count }, (_x, i) => Math.round((360 * i) / count * 10) / 10) };
    });
  }
  if (set.visible) result.visible = seenFromOutside(model, tr, regions, set.visible);
  facts(job, model, regions, result, ru);
  return result;
}

/** The multiples of s from a to b, by a whole index (no sum of steps that drifts), counted before any is made: { n, at(i), show(i) }; at is
 *  where the ray goes, show the same rounded for the answer. When no multiple falls between them (a flat model, a step larger than it), one
 *  in the middle. */
const steps = (a, b, s) => {
  const first = Math.ceil(a / s - 1e-9), n = Math.floor(b / s + 1e-9) - first + 1, at = n > 0 ? (i) => (first + i) * s : () => (a + b) / 2;
  return { n: Math.max(1, n), at, show: (i) => Math.round(at(i) * 1000) / 1000 };
};

/** A triangle is seen from outside when a ray from just above its centre gets away in at least one of n directions spread over the sphere. */
function seenFromOutside(m, tr, regions, n) {
  const dirs = [], golden = Math.PI * (3 - Math.sqrt(5));
  for (let i = 0; i < n; i++) { const y = 1 - (2 * (i + 0.5)) / n, r = Math.sqrt(1 - y * y); dirs.push([Math.cos(golden * i) * r, y, Math.sin(golden * i) * r]); }
  const P = m.P, T = m.T, nt = T.length / 3, by = new Map(), eps = m.size * 1e-6;
  let seen = 0, all = 0;
  for (let t = 0; t < nt; t++) {
    const a = T[t * 3], b = T[t * 3 + 1], c = T[t * 3 + 2], o = [0, 1, 2].map((k) => (P[a * 3 + k] + P[b * 3 + k] + P[c * 3 + k]) / 3);
    const u = [0, 1, 2].map((k) => P[b * 3 + k] - P[a * 3 + k]), v = [0, 1, 2].map((k) => P[c * 3 + k] - P[a * 3 + k]);
    const nn = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]], s = Math.hypot(...nn) / 2;
    if (!(s > 0)) continue;
    // both sides of a face count: a thin sheet is seen from its back too
    const out = dirs.some((d) => !ray(tr, o.map((x, k) => x + d[k] * eps), d, 0, Infinity, (x) => x === t));
    const g = by.get(regions.of[t]) ?? { area: 0, seen: 0 };
    g.area += s; all += s;
    if (out) { g.seen += s; seen += s; }
    by.set(regions.of[t], g);
  }
  return { share: all ? Math.round((1000 * seen) / all) / 10 : 0, directions: n, regions: [...by].map(([r, g]) => ({ region: regions.names[r], share: Math.round((1000 * g.seen) / g.area) / 10, hiddenCm2: Math.round((g.area - g.seen) * 1e5) / 10, ...(g.seen === 0 ? { none: true } : {}) })) };
}

function facts(job, m, regions, r, ru) {
  const few = (l) => (l.length > 8 ? [...l.slice(0, 8), `… (${l.length})`] : l), dash = (x) => (x === null ? "-" : x), sides = { front: "спереди", back: "сзади", left: "слева", right: "справа", top: "сверху", bottom: "снизу" };
  const xyz = (p) => (p ? `(${p.join(", ")})` : ""), pct = (g) => (!g.none && g.share < 0.1 ? "<0.1" : g.share);
  if (r.list) {
    const lines = r.list.map((x, i) => `${i + 1}: ${x.miss ? (ru ? "мимо" : "miss") : `${x.distance} ${ru ? "мм" : "mm"} ${xyz(x.at)} ${x.region}${x.side === "back" ? (ru ? ", изнанкой" : ", its back") : ""}`}${x.body !== undefined ? `; ${x.seen ? (ru ? "тело видно" : "the body is seen") : x.body === null ? (ru ? "тела на луче нет" : "no body on the ray") : ru ? "тело закрыто" : "the body is covered"}` : ""}`);
    job.fact("said.rays", undefined, undefined, { n: r.list.length, list: lines.slice(0, 12).join("; ") + (lines.length > 12 ? " …" : "") });
    const through = r.list.filter((x) => x.seen);
    if (through.length) job.find("rays", { key: "through", measured: through.length, worse: "more", vars: { what: ru ? `тело видно сквозь вещь, лучей из ${r.list.length}` : `the body is seen through it, rays of ${r.list.length}` } });
  }
  for (const g of r.grid ?? []) job.fact("said.grid", undefined, undefined, { view: ru ? sides[g.view] : g.view, n: g.rows.length * g.across.length, along: g.along.toUpperCase(), from: g.across[0], to: g.across.at(-1), axis: g.axis.toUpperCase(), rows: few(g.rows.map((row) => `${row.height !== undefined ? (ru ? "высота" : "height") : "Z"} ${Object.values(row)[0]}: ${row.hits.slice(0, 40).map(dash).join(" ")}${row.hits.length > 40 ? " …" : ""}`)).join("; ") });
  for (const g of r.around ?? []) job.fact("said.around", undefined, undefined, { axis: xyz(g.axis), rows: few(g.rows.map((row) => `${ru ? "высота" : "height"} ${row.height}: ${row.radius.slice(0, 40).map(dash).join(" ")}${row.radius.length > 40 ? " …" : ""}`)).join("; ") });
  if (r.visible) {
    job.fact("said.visible", undefined, undefined, { share: r.visible.share, n: r.visible.directions, list: few([...r.visible.regions].sort((a, b) => a.share - b.share).map((g) => `${g.region} ${pct(g)} %`)).join(", ") });
    // pieces put into one another always hide a little; a part that is not seen at all is worth a look
    for (const g of r.visible.regions.filter((x) => x.share < 1)) job.find("rays", { key: `hidden ${g.region}`, worse: "more", measured: g.hiddenCm2, unit: "cm²", vars: { what: g.none ? (ru ? `${g.region}: снаружи не видно совсем, скрыто` : `${g.region}: not seen from outside at all, hidden`) : ru ? `${g.region}: снаружи видно ${pct(g)} %, скрыто` : `${g.region}: ${pct(g)} % is seen from outside, hidden` } });
  }
}
