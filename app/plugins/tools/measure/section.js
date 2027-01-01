// The model cut by planes: the contours where it is cut, with their width, depth, length and area. Heights cut across Y; a plane is a point
// and a normal. Millimetres, Y up.

const mm = (x) => Math.round(x * 1e4) / 10;

/** set: { heights: [mm], planes: [{ point: [x, y, z] mm, normal: [x, y, z] }] }. */
export function section(job, model, regions, set, welded) {
  const ru = job.lang === "ru", cuts = [...set.heights.map((y) => ({ point: [0, y, 0], normal: [0, 1, 0], height: y })), ...set.planes.map((p) => ({ ...p }))];
  const sheet = cuts.length ? sheetsOf(model.T, welded.id) : null;
  const out = cuts.map((c) => {
    const three = (v) => Array.isArray(v) && v.length === 3 && v.every(Number.isFinite), l = three(c.normal) ? Math.hypot(...c.normal) : 0;
    if (!(l > 0) || !three(c.point)) throw new Error("section: a plane needs point: [x, y, z] in mm and normal: [x, y, z] that is not zero");
    return { ...(c.height !== undefined ? { height: c.height } : { point: c.point, normal: c.normal }), ...cut(model, regions, welded.id, sheet, c.point.map((x) => x / 1000), c.normal.map((x) => x / l)) };
  });
  for (const c of out) {
    const what = c.height !== undefined ? (ru ? `на высоте ${c.height} мм` : `at height ${c.height} mm`) : `${ru ? "плоскостью через" : "by the plane through"} (${c.point.join(", ")}), ${ru ? "нормаль" : "normal"} (${c.normal.join(", ")})`;
    job.fact("said.section", undefined, undefined, { what, n: c.contours.length, width: c.width, depth: c.depth,
      list: c.contours.slice(0, 8).map((k) => `${k.regions.join(" + ")}: ${k.width} × ${k.depth}, ${ru ? "длина" : "length"} ${k.length}${k.closed ? `, ${ru ? "площадь" : "area"} ${k.areaCm2} ${ru ? "см²" : "cm²"}` : ru ? ", не замкнут" : ", open"}`).join("; ") + (c.contours.length > 8 ? " …" : "") || "-" });
  }
  return out;
}

/** Sheets of the surface: faces held together through edges of exactly two faces. Where outlines meet at an edge of more faces (two cubes
 *  touching along an edge), each walks on over its own sheet. */
function sheetsOf(T, wid) {
  const nt = T.length / 3, up = new Int32Array(nt), first = new Map(), second = new Map(), many = new Set();
  let W = 1;
  for (let i = 0; i < wid.length; i++) if (wid[i] >= W) W = wid[i] + 1;
  for (let t = 0; t < nt; t++) {
    up[t] = t;
    for (let k = 0; k < 3; k++) {
      const a = wid[T[t * 3 + k]], b = wid[T[t * 3 + ((k + 1) % 3)]];
      if (a === b) continue;
      const key = Math.min(a, b) * W + Math.max(a, b);
      if (!first.has(key)) first.set(key, t);
      else if (!second.has(key) && !many.has(key)) second.set(key, t);
      else { many.add(key); second.delete(key); }
    }
  }
  const find = (x) => { while (up[x] !== x) x = up[x] = up[up[x]]; return x; };
  for (const [key, t] of second) { const a = find(first.get(key)), b = find(t); if (a !== b) up[a] = b; }
  return Int32Array.from({ length: nt }, (_x, t) => find(t));
}

function cut(m, regions, wid, sheet, o, n) {
  // two axes in the plane, at right angles: across, the axis of the model least along the normal put into the plane (for a level cut X), and
  // the normal × it (for a level cut -Z); seen from the normal's side, turning from the first to the second is to the left
  const k = [0, 1, 2].reduce((m, i) => (Math.abs(n[i]) < Math.abs(n[m]) ? i : m), 0), e = [0, 0, 0];
  e[k] = 1;
  if (Math.abs(n[1]) > 0.9) { e[k] = 0; e[0] = 1; }
  const u = norm(e.map((x, i) => x - dot(e, n) * n[i])), w = crossOf(n, u);
  // on the plane is within what the file can hold: a .glb keeps 32-bit numbers, so a face at 350 mm is at 349.99999 mm in it
  // along the normal only, and of the file's numbers only: not of the point the plane was given by
  const far = [0, 1, 2].reduce((x, k) => x + Math.abs(n[k]) * Math.max(Math.abs(m.box.min[k]), Math.abs(m.box.max[k])), 0), eps = Math.max(m.size * 1e-7, far * 2 ** -22);
  const P = m.P, T = m.T, at = (i) => [P[i * 3], P[i * 3 + 1], P[i * 3 + 2]], side = (i) => dot(sub(at(i), o), n), sign = (x) => (x > eps ? 1 : x < -eps ? -1 : 0);
  // a place on the plane is known by what it lies on: a vertex on the plane, or an edge (its two welded vertices), never by rounding
  const vertex = (i) => ({ at: `v${wid[i]}`, p: at(i) });
  // each piece runs with the inside on its left as seen from the normal's side (along n × the face's normal): where outlines touch, the
  // walk keeps to its own; a face of no size gives no way and joins either way
  const segs = new Map(), add = (a, b, r, d, t, tag = "") => {
    if (a.at === b.at) return;
    const free = !(Math.hypot(...d) > 0), [x, y] = free || dot(sub(b.p, a.p), d) >= 0 ? [a, b] : [b, a], key = (free ? [x.at, y.at].sort().join("|") : `${x.at}|${y.at}`) + tag;
    // faces lying on each other the same way give it once
    const had = segs.get(key);
    if (had) for (const z of r) had.r.add(z);
    else segs.set(key, { a: x, b: y, r: new Set(r), free, sheet: sheet[t] });
  };
  // edges that lie in the plane, with the faces that have them: which side of the plane each face is on (0: in it)
  // (0: in it), and for a face in it, on which side of the edge it lies
  const flat = new Map(), lying = (a, b, s, N, r, t, c) => {
    if (wid[a] === wid[b]) return;
    const key = `${Math.min(wid[a], wid[b])},${Math.max(wid[a], wid[b])}`, [A, B] = wid[a] < wid[b] ? [a, b] : [b, a];
    (flat.get(key) ?? flat.set(key, []).get(key)).push({ a, b, s, N, r, t, on: c === undefined ? 0 : Math.sign(dot(crossOf(sub(at(B), at(A)), sub(at(c), at(A))), n)) });
  };
  for (let t = 0; t < T.length / 3; t++) {
    const id = [T[t * 3], T[t * 3 + 1], T[t * 3 + 2]], g = id.map((i) => sign(side(i))), r = regions.of[t];
    const N = crossOf(sub(at(id[1]), at(id[0])), sub(at(id[2]), at(id[0]))), zero = g.filter((x) => x === 0).length;
    if (g.includes(1) && g.includes(-1)) {
      const pts = [];
      for (let k = 0; k < 3; k++) {
        const a = id[k], b = id[(k + 1) % 3], sa = side(a), sb = side(b);
        if (g[k] === 0) pts.push(vertex(a));
        else if (g[k] * g[(k + 1) % 3] < 0) { const f = sa / (sa - sb); pts.push({ at: `e${Math.min(wid[a], wid[b])},${Math.max(wid[a], wid[b])}`, p: [0, 1, 2].map((j) => P[a * 3 + j] + (P[b * 3 + j] - P[a * 3 + j]) * f) }); }
      }
      if (pts.length === 2) add(pts[0], pts[1], [r], crossOf(n, N), t);
    } else if (zero === 2) { const k = g.findIndex((x) => x !== 0); lying(id[(k + 1) % 3], id[(k + 2) % 3], g[k], N, r, t); }
    else if (zero === 3) for (let k = 0; k < 3; k++) lying(id[k], id[(k + 1) % 3], 0, N, r, t, id[(k + 2) % 3]);
  }
  // an edge in the plane is cut when the plane goes through there: between faces on its two sides, or round faces lying in it; not inside
  // a flat part lying in it, and not along a fold that only touches it from one side. The same plane given the other way round gives the same.
  for (const faces of flat.values()) {
    const s = faces.map((f) => f.s), f = faces.find((x) => x.s !== 0), r = faces.map((x) => x.r);
    if (!f && faces.some((x) => x.on > 0) && faces.some((x) => x.on < 0)) continue;
    if (faces.length > 1 && !s.includes(0) && s.every((x) => x === s[0])) continue;
    if (f) { add(vertex(f.a), vertex(f.b), r, crossOf(n, f.N), f.t); continue; }
    // the rim of faces lying in it; faces lying on each other the other way round make it twice, as across a sheet drawn from both sides
    for (const up of [true, false]) {
      const g = faces.find((x) => dot(x.N, n) > 0 === up), d = g && sub(at(g.b), at(g.a));
      if (g) add(vertex(g.a), vertex(g.b), r, up ? d : d.map((x) => -x), g.t, up ? "+" : "-");
    }
  }
  const list = [...segs.values()], ends = new Map();
  for (const s of list) for (const p of [s.a, s.b]) p.f = [dot(p.p, u), dot(p.p, w)];
  list.forEach((s, i) => { for (const p of [s.a, s.b]) (ends.get(p.at) ?? ends.set(p.at, []).get(p.at)).push(i); });
  const used = new Uint8Array(list.length), contours = [];
  /** Walks on from the end of path until it comes to stop, or there is nothing more; true when it came to stop. Of several ways it keeps to
   *  the sheet it is on; then forward goes the way the pieces run and turns as far to the left as it can, back goes against them and turns
   *  to the right: outlines that touch at a place stay apart, turned inside out too. It never goes back along the piece it came by (a face
   *  lying on it the other way). */
  const walk = (path, forward, stop, rs, on) => {
    for (;;) {
      const tip = path.at(-1), prev = path.at(-2), came = [tip.f[0] - prev.f[0], tip.f[1] - prev.f[1]];
      let best = -1, score = -Infinity;
      for (const j of ends.get(tip.at)) {
        if (used[j]) continue;
        const s = list[j], far = s.a.at === tip.at ? s.b : s.a;
        if (far.at === prev.at) continue;
        const go = [far.f[0] - tip.f[0], far.f[1] - tip.f[1]], turn = Math.atan2(came[0] * go[1] - came[1] * go[0], came[0] * go[0] + came[1] * go[1]) * (forward ? 1 : -1);
        const v = (s.sheet === on ? 20 : 0) + (s.free || (s.a.at === tip.at) === forward ? 10 : 0) + turn;
        if (v > score) { score = v; best = j; }
      }
      if (best < 0) return false;
      used[best] = 1;
      const s = list[best], far = s.a.at === tip.at ? s.b : s.a;
      on = s.sheet;
      for (const x of s.r) rs.add(x);
      path.push(far);
      if (far.at === stop) return true;
    }
  };
  const seen = new Map();
  for (let i = 0; i < list.length; i++) {
    if (used[i]) continue;
    used[i] = 1;
    const s = list[i], rs = new Set(s.r), ahead = [s.a, s.b];
    let closed = walk(ahead, true, s.a.at, rs, s.sheet), line = ahead;
    if (!closed) {
      const back = [s.b, s.a];
      closed = walk(back, false, ahead.at(-1).at, rs, s.sheet);
      line = [...back.slice(1).reverse(), ...ahead.slice(1)];
    }
    // the same outline twice: two faces lying on each other the other way round (a sheet drawn from both sides) - said once
    const key = [...new Set(line.map((p) => p.at))].sort().join(" "), twin = seen.get(key);
    if (twin) { twin.twice = true; for (const x of rs) if (!twin.regions.includes(regions.names[x])) twin.regions.push(regions.names[x]); continue; }
    let length = 0, area = 0, lo = [Infinity, Infinity], hi = [-Infinity, -Infinity];
    for (let k = 0; k < line.length; k++) {
      const f = line[k].f;
      for (const j of [0, 1]) { if (f[j] < lo[j]) lo[j] = f[j]; if (f[j] > hi[j]) hi[j] = f[j]; }
      if (k) { length += Math.hypot(...sub(line[k].p, line[k - 1].p)); if (closed) area += line[k - 1].f[0] * f[1] - f[0] * line[k - 1].f[1]; }
    }
    const c = { regions: [...rs].map((x) => regions.names[x]), closed, points: line.length, width: mm(hi[0] - lo[0]), depth: mm(hi[1] - lo[1]), length: mm(length), areaCm2: closed ? Math.round(Math.abs(area / 2) * 1e5) / 10 : null,
      min: lo.map(mm), max: hi.map(mm), lo, hi };
    seen.set(key, c);
    contours.push(c);
  }
  contours.sort((a, b) => b.length - a.length);
  const lo = [Infinity, Infinity], hi = [-Infinity, -Infinity];
  for (const c of contours) { for (const j of [0, 1]) { lo[j] = Math.min(lo[j], c.lo[j]); hi[j] = Math.max(hi[j], c.hi[j]); } delete c.lo; delete c.hi; }
  return { width: contours.length ? mm(hi[0] - lo[0]) : 0, depth: contours.length ? mm(hi[1] - lo[1]) : 0, axes: { width: u.map((x) => Math.round(x * 1000) / 1000), depth: w.map((x) => Math.round(x * 1000) / 1000) }, contours };
}

const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const crossOf = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norm = (a) => { const l = Math.hypot(...a); return a.map((x) => x / l); };
