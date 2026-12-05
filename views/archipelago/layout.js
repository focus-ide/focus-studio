// Archipelago · model and stable layout.
// The graph becomes islands (top groups; changes outside groups -> islets by folder), clusters (nested groups = regions,
// plus the island's own core), plots (classes) and lights (changes). Positions come from id hashes and a persistent cache:
// what is placed stays where it is, new things take the first free spot on a spiral, i.e. at the edge ("washed ashore").

export function hash(s) { // FNV-1a
  let h = 2166136261;
  s = String(s);
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}
export const h01 = (s) => hash(s) / 4294967296;

const norm = (f) => String(f || '').replace(/\\/g, '/');
export const dirOf = (f) => { const s = norm(f); const i = s.lastIndexOf('/'); return i > 0 ? s.slice(0, i) : '.'; };
export const baseOf = (f) => { const s = norm(f); return s.slice(s.lastIndexOf('/') + 1); };

export const SLOT_C = 6.4;  // sunflower constant of lights inside a plot (neighbour spacing ~ 11 world units)
const GOLD = 2.399963229728653;

/** File state of a change: the given one, else inferred (one hunk from line 1, only additions -> added). */
export function stateOf(c) {
  if (c.fileState) return c.fileState;
  const h = hunksOf(c);
  if (h.length === 1 && h[0].at === 1 && !(h[0].del && h[0].del.length)) return 'added';
  return 'modified';
}

/** The card's hunks: its own, else those of the first git section in `diffs` (see FORMAT.md). */
export function hunksOf(c) {
  if (Array.isArray(c.hunks) && c.hunks.length) return c.hunks;
  const D = c.diffs || {};
  for (const s of ['unstaged', 'staged', 'branch']) if (D[s] && Array.isArray(D[s].hunks)) return D[s].hunks;
  return [];
}

/** graph -> { islands[], changes Map, edges[], marks Map } (no positions). */
export function buildModel(graph) {
  const nodes = Array.isArray(graph && graph.nodes) ? graph.nodes.filter((n) => n && n.id != null) : [];
  const byId = new Map();
  for (const n of nodes) byId.set(String(n.id), n);
  const kids = new Map();
  for (const n of nodes) if (n.parent != null) {
    const p = String(n.parent);
    if (!kids.has(p)) kids.set(p, []);
    kids.get(p).push(String(n.id));
  }
  const changes = nodes.filter((n) => n.kind === 'change');
  const changeIds = new Set(changes.map((c) => String(c.id)));
  const groups = nodes.filter((n) => n.kind === 'group');
  const groupIds = new Set(groups.map((g) => String(g.id)));
  const gParent = (gid) => { const g = byId.get(gid); return g && g.parent != null && groupIds.has(String(g.parent)) && String(g.parent) !== gid ? String(g.parent) : null; };
  const chain = (gid) => { const a = []; let p = gid; for (let k = 0; p && k < 12 && !a.includes(p); k++) { a.push(p); p = gParent(p); } return a; };

  const under = (id, out, depth) => {
    if (changeIds.has(id)) { out.add(id); return; }
    if (depth > 6) return;
    for (const k of kids.get(id) || []) under(k, out, depth + 1);
  };
  const member = new Map();
  for (const g of groups) {
    const s = new Set();
    for (const ch of Array.isArray(g.children) ? g.children : []) { const id = String(ch); if (!groupIds.has(id)) under(id, s, 0); }
    for (const id of s) { if (!member.has(id)) member.set(id, []); member.get(id).push(String(g.id)); }
  }

  const upTo = (id, kinds) => { let p = byId.get(id); for (let k = 0; p && k < 12; k++) { if (kinds.includes(p.kind)) return p; p = p.parent != null ? byId.get(String(p.parent)) : null; } return null; };

  const islands = new Map();
  const island = (id, o) => { if (!islands.has(id)) islands.set(id, { id, clusters: new Map(), count: 0, ...o }); return islands.get(id); };
  const cmap = new Map();
  for (const c of changes) {
    const id = String(c.id);
    const gs = member.get(id) || [];
    let isl, region = '';
    if (gs.length) {
      const c0 = chain(gs[0]);
      const root = c0[c0.length - 1];
      let best = gs[0], bestChain = c0;
      for (const g of gs.slice(1)) {
        const cg = chain(g);
        if (cg[cg.length - 1] !== root) continue;
        if ((cg.includes(best) || bestChain.includes(g)) && cg.length > bestChain.length) { best = g; bestChain = cg; }
      }
      const rg = byId.get(root);
      isl = island(root, { kind: 'group', label: String(rg.label || rg.id), type: rg.type || '', note: rg.note || '', color: rg.color || '' });
      if (bestChain.length > 1) region = bestChain[bestChain.length - 2];
    } else {
      const m = upTo(id, ['module']);
      const key = m ? 'm:' + m.id : 'd:' + dirOf(c.file);
      isl = island('~' + key, { kind: 'islet', label: m ? String(m.label || m.id) : dirOf(c.file), type: '', note: '', color: '' });
    }
    const ckey = isl.id + '|' + region;
    if (!isl.clusters.has(ckey)) {
      const rg = region ? byId.get(region) : null;
      isl.clusters.set(ckey, { key: ckey, island: isl.id, region, label: rg ? String(rg.label || rg.id) : '', type: rg ? rg.type || '' : '', color: rg ? rg.color || '' : '', plots: new Map() });
    }
    const cl = isl.clusters.get(ckey);
    const k = upTo(id, ['class']);
    const pid = k ? 'k:' + k.id : c.file ? 'f:' + norm(c.file) : 'x:' + id;
    const pkey = ckey + '|' + pid;
    if (!cl.plots.has(pkey)) cl.plots.set(pkey, { key: pkey, cls: k ? String(k.id) : '', label: k ? String(k.label || k.id) : baseOf(c.file) || String(c.label || id), file: k ? k.file : c.file, changes: [] });
    cl.plots.get(pkey).changes.push(id);
    isl.count++;
    cmap.set(id, { id, n: c, island: isl.id, cluster: ckey, plot: pkey, state: stateOf(c) });
  }

  const marks = new Map();
  for (const m of Array.isArray(graph && graph.marks) ? graph.marks : []) if (m && m.name) marks.set(String(m.name), m);
  const edges = (Array.isArray(graph && graph.edges) ? graph.edges : []).filter((e) => e && e.from != null && e.to != null);
  return { islands: [...islands.values()], changes: cmap, edges, marks, byId, kids };
}

/** A disc of radius r near the origin, clear of placed discs (gap), on a Vogel spiral turned by seed; y squashed by fy. */
function spiralPlace(r, placed, gap, seed, fy) {
  if (!placed.length) return [0, 0];
  const a0 = seed * Math.PI * 2, step = Math.max(2.5, r * 0.32);
  for (let i = 1; i < 6000; i++) {
    const d = step * Math.sqrt(i), a = a0 + i * GOLD;
    const x = Math.cos(a) * d, y = Math.sin(a) * d * fy;
    let ok = true;
    for (const p of placed) { const dx = x - p.x, dy = y - p.y, m = r + p.r + gap; if (dx * dx + dy * dy < m * m) { ok = false; break; } }
    if (ok) return [x, y];
  }
  let far = 0;
  for (const p of placed) far = Math.max(far, Math.hypot(p.x, p.y) + p.r);
  return [far + r + gap, 0];
}

/** Pushes disc q (moved one) out of the others, along the line from their centres; a few passes. */
function pushOut(q, others, gap) {
  for (let pass = 0; pass < 8; pass++) {
    let moved = false;
    for (const p of others) {
      if (p === q) continue;
      let dx = q.x - p.x, dy = q.y - p.y, d = Math.hypot(dx, dy);
      const m = q.r + p.r + gap;
      if (d < m) {
        if (d < 1e-6) { dx = 1; dy = 0; d = 1; }
        q.x = p.x + dx / d * m; q.y = p.y + dy / d * m;
        moved = true;
      }
    }
    if (!moved) break;
  }
}

export const slotOffset = (k) => {
  const d = SLOT_C * Math.sqrt(k + 0.6), a = k * GOLD;
  return [Math.cos(a) * d, Math.sin(a) * d];
};

/**
 * Positions everything of the model, keeping what the cache L already holds.
 * L = { isl: Map id->{x,y}, cl: Map key->{x,y} (rel. island), pl: Map key->{x,y} (rel. cluster), slot: Map changeId->k }.
 * Fills model.islands[i].{x,y,r}, clusters .{x,y,r} (world), plots .{x,y,r} (world), model.changes[id].{x,y}.
 */
export function layoutModel(model, L, fy = 0.72) {
  const bySize = (a, b, sa, sb) => (sb - sa) || (hash(a) - hash(b));
  for (const isl of model.islands) {
    for (const cl of isl.clusters.values()) {
      // lights in plots: keep slots, new ones take the lowest free slot (hash order)
      for (const p of cl.plots.values()) {
        const used = new Set(), fresh = [];
        for (const id of p.changes) {
          const k = L.slot.get(id);
          if (k != null && !used.has(k) && k < p.changes.length * 2 + 4) used.add(k); else fresh.push(id);
        }
        fresh.sort((a, b) => hash(a) - hash(b));
        let k = 0;
        for (const id of fresh) { while (used.has(k)) k++; used.add(k); L.slot.set(id, k); }
        let cap = 0;
        for (const id of p.changes) cap = Math.max(cap, L.slot.get(id) + 1);
        p.cap = cap;
        p.r = SLOT_C * Math.sqrt(cap + 0.6) + 11;
      }
      // plots in the cluster
      const placed = [], todo = [];
      for (const p of cl.plots.values()) {
        const c = L.pl.get(p.key);
        if (c) { p.lx = c.x; p.ly = c.y; placed.push({ x: p.lx, y: p.ly, r: p.r, p }); } else todo.push(p);
      }
      for (const a of placed) { const q = { x: a.x, y: a.y, r: a.r }; pushOut(q, placed.filter((b) => b !== a), 2); a.p.lx = a.x = q.x; a.p.ly = a.y = q.y; }
      todo.sort((a, b) => bySize(a.key, b.key, a.cap, b.cap));
      for (const p of todo) {
        const [x, y] = spiralPlace(p.r, placed, 3, h01(cl.key), 0.9);
        p.lx = x; p.ly = y;
        placed.push({ x, y, r: p.r, p });
      }
      let cr = 0;
      for (const p of cl.plots.values()) { L.pl.set(p.key, { x: p.lx, y: p.ly }); cr = Math.max(cr, Math.hypot(p.lx, p.ly) + p.r); }
      cl.r = cr + 4;
    }
    // clusters in the island: the core first
    const placed = [], todo = [];
    for (const cl of isl.clusters.values()) {
      const c = L.cl.get(cl.key);
      if (c) { cl.lx = c.x; cl.ly = c.y; placed.push({ x: c.x, y: c.y, r: cl.r, cl }); } else todo.push(cl);
    }
    for (const a of placed) { const q = { x: a.x, y: a.y, r: a.r }; pushOut(q, placed.filter((b) => b !== a), 14); a.cl.lx = a.x = q.x; a.cl.ly = a.y = q.y; }
    todo.sort((a, b) => (a.region ? 1 : 0) - (b.region ? 1 : 0) || bySize(a.key, b.key, a.r, b.r));
    for (const cl of todo) {
      const [x, y] = spiralPlace(cl.r, placed, 15, h01(isl.id), 0.85);
      cl.lx = x; cl.ly = y;
      placed.push({ x, y, r: cl.r, cl });
    }
    let ir = 0;
    for (const cl of isl.clusters.values()) { L.cl.set(cl.key, { x: cl.lx, y: cl.ly }); ir = Math.max(ir, Math.hypot(cl.lx, cl.ly) + cl.r); }
    isl.r = ir + 16;
  }
  // islands in the world
  const placed = [], todo = [];
  for (const isl of model.islands) {
    const c = L.isl.get(isl.id);
    if (c) { isl.x = c.x; isl.y = c.y; placed.push({ x: c.x, y: c.y, r: isl.r, isl }); } else todo.push(isl);
  }
  for (const a of placed) { const q = { x: a.x, y: a.y, r: a.r }; pushOut(q, placed.filter((b) => b !== a), 18); a.isl.x = a.x = q.x; a.isl.y = a.y = q.y; }
  todo.sort((a, b) => (a.kind === 'islet' ? 1 : 0) - (b.kind === 'islet' ? 1 : 0) || bySize(a.id, b.id, a.r, b.r));
  for (const isl of todo) {
    const [x, y] = spiralPlace(isl.r, placed, isl.kind === 'islet' ? 20 : 28, 0.13, fy);
    isl.x = x; isl.y = y;
    placed.push({ x, y, r: isl.r, isl });
  }
  for (const isl of model.islands) {
    L.isl.set(isl.id, { x: isl.x, y: isl.y });
    for (const cl of isl.clusters.values()) {
      cl.x = isl.x + cl.lx; cl.y = isl.y + cl.ly;
      for (const p of cl.plots.values()) {
        p.x = cl.x + p.lx; p.y = cl.y + p.ly;
        for (const id of p.changes) {
          const [dx, dy] = slotOffset(L.slot.get(id));
          const c = model.changes.get(id);
          c.x = p.x + dx; c.y = p.y + dy; c.px = p.x; c.py = p.y;
        }
      }
    }
  }
}

// ---------- shapes: metaball field -> marching squares (fill polygons + iso segments) ----------

const KERNEL = (d2, R2) => { const t = 1 - d2 / R2; return t > 0 ? t * t : 0; };
export const T_COAST = 0.26;

function field(blobs, step) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const b of blobs) { x0 = Math.min(x0, b.x - b.R); y0 = Math.min(y0, b.y - b.R); x1 = Math.max(x1, b.x + b.R); y1 = Math.max(y1, b.y + b.R); }
  x0 -= step; y0 -= step; x1 += step; y1 += step;
  const nx = Math.ceil((x1 - x0) / step) + 1, ny = Math.ceil((y1 - y0) / step) + 1;
  const f = new Float32Array(nx * ny);
  for (const b of blobs) {
    const R2 = b.R * b.R, w = b.w || 1;
    const i0 = Math.max(0, Math.floor((b.x - b.R - x0) / step)), i1 = Math.min(nx - 1, Math.ceil((b.x + b.R - x0) / step));
    const j0 = Math.max(0, Math.floor((b.y - b.R - y0) / step)), j1 = Math.min(ny - 1, Math.ceil((b.y + b.R - y0) / step));
    for (let j = j0; j <= j1; j++) {
      const dy = y0 + j * step - b.y, row = j * nx;
      for (let i = i0; i <= i1; i++) {
        const dx = x0 + i * step - b.x, d2 = dx * dx + dy * dy;
        if (d2 < R2) f[row + i] += w * KERNEL(d2, R2);
      }
    }
  }
  return { f, nx, ny, x0, y0, step };
}

/** Iso-level of a field: { fill: [[x,y,...] polygons], segs: Float32Array x0,y0,x1,y1 } in world coords. */
function contour(F, level) {
  const { f, nx, ny, x0, y0, step } = F;
  const polys = [], segs = [];
  for (let j = 0; j < ny - 1; j++) {
    let run = -1;
    for (let i = 0; i < nx - 1; i++) {
      const a = f[j * nx + i], b = f[j * nx + i + 1], c = f[(j + 1) * nx + i + 1], d = f[(j + 1) * nx + i];
      const ia = a >= level, ib = b >= level, ic = c >= level, id = d >= level;
      const full = ia && ib && ic && id;
      if (full) { if (run < 0) run = i; continue; }
      if (run >= 0) { const X = x0 + run * step, Y = y0 + j * step; polys.push([X, Y, x0 + i * step, Y, x0 + i * step, Y + step, X, Y + step]); run = -1; }
      if (!(ia || ib || ic || id)) continue;
      const X = x0 + i * step, Y = y0 + j * step;
      // walk TL -> TR -> BR -> BL, corners inside and edge crossings
      const P = [], E = [];
      const corner = (inside, x, y) => { if (inside) { P.push(x, y); E.push(0); } };
      const cross = (va, vb, xa, ya, xb, yb) => { const t = (level - va) / (vb - va); P.push(xa + (xb - xa) * t, ya + (yb - ya) * t); E.push(1); };
      corner(ia, X, Y);
      if (ia !== ib) cross(a, b, X, Y, X + step, Y);
      corner(ib, X + step, Y);
      if (ib !== ic) cross(b, c, X + step, Y, X + step, Y + step);
      corner(ic, X + step, Y + step);
      if (ic !== id) cross(c, d, X + step, Y + step, X, Y + step);
      corner(id, X, Y + step);
      if (id !== ia) cross(d, a, X, Y + step, X, Y);
      polys.push(P);
      const n = E.length;
      for (let k = 0; k < n; k++) {
        const k2 = (k + 1) % n;
        if (E[k] && E[k2]) segs.push(P[k * 2], P[k * 2 + 1], P[k2 * 2], P[k2 * 2 + 1]);
      }
    }
    if (run >= 0) { const X = x0 + run * step, Y = y0 + j * step, X1 = x0 + (nx - 1) * step; polys.push([X, Y, X1, Y, X1, Y + step, X, Y + step]); }
  }
  return { polys, segs };
}

function toPath(c) {
  const fill = new Path2D(), line = new Path2D();
  for (const p of c.polys) {
    fill.moveTo(p[0], p[1]);
    for (let k = 2; k < p.length; k += 2) fill.lineTo(p[k], p[k + 1]);
    fill.closePath();
  }
  const s = c.segs;
  for (let k = 0; k < s.length; k += 4) { line.moveTo(s[k], s[k + 1]); line.lineTo(s[k + 2], s[k + 3]); }
  return { fill, line, n: c.polys.length };
}

/** Convex polygon clipped by the half-plane n.x <= c (Sutherland-Hodgman). */
function clip(poly, nx, ny, c) {
  const out = [];
  const n = poly.length / 2;
  for (let k = 0; k < n; k++) {
    const ax = poly[k * 2], ay = poly[k * 2 + 1], bx = poly[((k + 1) % n) * 2], by = poly[((k + 1) % n) * 2 + 1];
    const da = nx * ax + ny * ay - c, db = nx * bx + ny * by - c;
    if (da <= 0) out.push(ax, ay);
    if ((da <= 0) !== (db <= 0)) { const t = da / (da - db); out.push(ax + (bx - ax) * t, ay + (by - ay) * t); }
  }
  return out;
}

/** Rounded closed path through a convex polygon (quadratic curves through edge midpoints). */
function roundPoly(path, p) {
  const n = p.length / 2;
  if (n < 3) return;
  const mx = (k) => (p[(k % n) * 2] + p[((k + 1) % n) * 2]) / 2, my = (k) => (p[(k % n) * 2 + 1] + p[((k + 1) % n) * 2 + 1]) / 2;
  path.moveTo(mx(0), my(0));
  for (let k = 1; k <= n; k++) path.quadraticCurveTo(p[(k % n) * 2], p[(k % n) * 2 + 1], mx(k), my(k));
  path.closePath();
}

/**
 * Shapes of one island (world coords): shelf / coast / hills paths, region borders, plot cells.
 * Pure function of positions: recomputed only when the island's content moved or changed.
 */
export function islandShapes(isl) {
  const plots = [];
  for (const cl of isl.clusters.values()) for (const p of cl.plots.values()) plots.push({ p, cl });
  const blobs = [];
  for (const { p } of plots) {
    blobs.push({ x: p.x, y: p.y, R: p.r * 1.95 });
    // a promontory or two per plot, toward the outside: an organic coast that is the same on every run
    const hs = hash(p.key);
    const out = Math.atan2(p.y - isl.y, p.x - isl.x);
    for (let k = 0; k < 2; k++) {
      const a = out + (((hs >>> (k * 8)) & 255) / 255 - 0.5) * 2.4;
      const d = p.r * (0.75 + ((hs >>> (k * 8 + 4)) & 15) / 38);
      blobs.push({ x: p.x + Math.cos(a) * d, y: p.y + Math.sin(a) * d, R: p.r * (0.6 + ((hs >>> (k * 5)) & 7) / 20), w: 0.8 });
    }
  }
  // isthmuses: the clusters of one island (core + regions) joined by narrow necks along a spanning tree, bays between
  const cls = [...isl.clusters.values()];
  if (cls.length > 1) {
    const inTree = new Set([cls[0]]);
    while (inTree.size < cls.length) {
      let best = null;
      for (const a of inTree) for (const b of cls) {
        if (inTree.has(b)) continue;
        for (const pa of a.plots.values()) for (const pb of b.plots.values()) {
          const d = Math.hypot(pa.x - pb.x, pa.y - pb.y) - pa.r - pb.r;
          if (!best || d < best.d) best = { d, pa, pb, b };
        }
      }
      if (!best) break;
      inTree.add(best.b);
      const { pa, pb } = best;
      const len = Math.hypot(pb.x - pa.x, pb.y - pa.y), R = Math.min(pa.r, pb.r) * 0.95;
      const n = Math.max(2, Math.ceil(len / 7));
      for (let k = 1; k < n; k++) {
        const t = k / n;
        blobs.push({ x: pa.x + (pb.x - pa.x) * t, y: pa.y + (pb.y - pa.y) * t, R, w: 0.75 });
      }
    }
  }
  // offshore rocks: off an outer plot, a little beyond the coast, two lumps each
  const hi = hash(isl.id), rocks = isl.kind === 'islet' ? (hi & 1) : 1 + (hi & 1) + ((hi >>> 1) & 1);
  const rockAt = [];
  for (let k = 0; k < rocks && plots.length; k++) {
    const hk = hash(isl.id + '#' + k);
    const p = plots[hk % plots.length].p;
    let a = Math.atan2(p.y - isl.y, p.x - isl.x);
    if (plots.length === 1) a = (hk >>> 8) / 16777216 * Math.PI * 2;
    a += (((hk >>> 4) & 255) / 255 - 0.5) * 1.6;
    const d = p.r * 1.45 + 13 + ((hk >>> 12) & 15);
    const rx = p.x + Math.cos(a) * d, ry = p.y + Math.sin(a) * d;
    let near = Infinity;
    for (const { p: q } of plots) near = Math.min(near, Math.hypot(q.x - rx, q.y - ry) - q.r * 1.4);
    if (near < 9) continue;
    const R = 5 + ((hk >>> 16) & 3) * 1.2, b = ((hk >>> 20) & 255) / 255 * Math.PI * 2;
    blobs.push({ x: rx, y: ry, R });
    blobs.push({ x: rx + Math.cos(b) * R * 0.7, y: ry + Math.sin(b) * R * 0.7, R: R * 0.7 });
    rockAt.push([rx, ry]);
  }
  let span = 0;
  for (const b of blobs) span = Math.max(span, Math.abs(b.x - isl.x) + b.R, Math.abs(b.y - isl.y) + b.R);
  const step = Math.min(7, Math.max(2.2, span / 75));
  const F = field(blobs, step);
  const T = T_COAST;
  const shapes = {
    shelf2: toPath(contour(F, T * 0.22)),
    shelf: toPath(contour(F, T * 0.5)),
    coast: toPath(contour(F, T)),
    hill: toPath(contour(F, T * 2.3)),
    high: toPath(contour(F, T * 3.8)),
    regions: [],
    cells: new Map(),
    step,
  };
  // regions (nested groups): a border a little inside the coast
  for (const cl of isl.clusters.values()) {
    if (!cl.region || isl.clusters.size < 2) continue;
    const rb = [];
    for (const p of cl.plots.values()) rb.push({ x: p.x, y: p.y, R: p.r * 1.78 });
    const RF = field(rb, step);
    shapes.regions.push({ cl, ...toPath(contour(RF, T)) });
  }
  // plot cells: power diagram of the plots, each bounded by a rounded polygon a bit bigger than the plot
  const ROAD = 2.2;
  for (let a = 0; a < plots.length; a++) {
    const A = plots[a].p, ha = hash(A.key);
    const nv = 11, rot = (ha & 1023) / 1023 * Math.PI, rb = A.r * 1.2 + 3;
    let poly = [];
    for (let k = 0; k < nv; k++) {
      const ang = rot + k / nv * Math.PI * 2, wob = 1 + (((ha >>> (k % 24)) & 3) - 1.5) * 0.035;
      poly.push(A.x + Math.cos(ang) * rb * wob, A.y + Math.sin(ang) * rb * wob);
    }
    for (let b = 0; b < plots.length && poly.length >= 6; b++) {
      if (b === a) continue;
      const B = plots[b].p;
      const dx = B.x - A.x, dy = B.y - A.y, d = Math.hypot(dx, dy);
      if (d > (A.r + B.r) * 1.3 + 10 || d < 1e-6) continue;
      const c = (B.x * B.x + B.y * B.y - A.x * A.x - A.y * A.y + A.r * A.r - B.r * B.r) / 2 - d * ROAD;
      poly = clip(poly, dx, dy, c);
    }
    const path = new Path2D();
    roundPoly(path, poly);
    let top = Infinity;
    for (let k = 1; k < poly.length; k += 2) top = Math.min(top, poly[k]);
    shapes.cells.set(A.key, { path, top, cl: plots[a].cl });
  }
  shapes.rocks = rockAt;
  return shapes;
}

/** Signature of an island's geometry: shapes are rebuilt only when it changes. */
export function islandSig(isl) {
  let s = isl.x.toFixed(1) + ',' + isl.y.toFixed(1) + ';';
  for (const cl of isl.clusters.values()) for (const p of cl.plots.values()) s += p.key + ':' + p.x.toFixed(1) + ',' + p.y.toFixed(1) + ',' + p.r.toFixed(1) + ';';
  return s;
}
