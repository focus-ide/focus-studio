// Link fabric (BioFabric, Longabaugh 2012): the change graph (views/change-map-3d/FORMAT.md) -> rows and columns.
// Every change is a row, every link a column joining its two rows. Rows sit in bands by meaning group (nested groups
// are indented bands inside), rows outside groups in bands by folder at the bottom. Pure data, O(n log n), no DOM.

export const GAP_ROOT = 1.8;   // band header height (in rows) of a top-level band
export const GAP_NEST = 1.5;  // ... of a nested band
export const ZONE_GAP = 3;     // columns between the "inside groups" and "between groups" zones
export const KINDS = ['calls', 'field', 'event', 'inspector'];
export const GROUP_COLORS = ['#8b7bff', '#3fd6ea', '#ff9f5a', '#36d97f', '#ff74b8', '#4f8dff', '#ffd25a', '#c9a36b', '#b18cff', '#5ee0c0'];
export const FOLDER_COLOR = '#8f9ac8';

const dirOf = (f) => (f && f.includes('/') ? f.slice(0, f.lastIndexOf('/')) : f ? '.' : '');
export const baseOf = (f) => (f ? f.slice(f.lastIndexOf('/') + 1) : '');
const NAT = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });

/** 'new' | 'mod' | 'del' by fileState, else guessed from the hunks (one hunk from line 1, only additions = new). */
function stateOf(c) {
  const s = c.fileState;
  if (s === 'added' || s === 'untracked') return 'new';
  if (s === 'deleted') return 'del';
  if (s === 'modified') return 'mod';
  const h = c.hunks || [];
  if (h.length === 1 && h[0].at === 1 && !h[0].del && h[0].add > 0) return 'new';
  return 'mod';
}

export function buildFabric(graph) {
  const nodes = graph && Array.isArray(graph.nodes) ? graph.nodes.filter(Boolean) : [];
  const edges = graph && Array.isArray(graph.edges) ? graph.edges.filter(Boolean) : [];
  const byId = new Map();
  for (const n of nodes) if (n.id != null) byId.set(n.id, n);
  const markColor = new Map();
  for (const m of (graph && graph.marks) || []) if (m && m.name) markColor.set(m.name, m.color || '#ffffff');
  const ancestor = (n, kind) => {
    for (let p = n, i = 0; p && i < 12; i++, p = byId.get(p.parent)) if (p.kind === kind) return p;
    return null;
  };
  const changes = nodes.filter((n) => n.kind === 'change');

  // ---- groups: the innermost group of every change ----
  const groups = nodes.filter((n) => n.kind === 'group');
  const gById = new Map(groups.map((g) => [g.id, g]));
  const depthOf = (g) => { let d = 0; for (let p = g; p && gById.has(p.parent) && d < 8; p = gById.get(p.parent)) d++; return d; };
  const inner = new Map();
  for (const g of groups) {
    const members = new Set();
    for (const id of g.children || []) {
      const n = byId.get(id);
      if (!n) continue;
      if (n.kind === 'change') members.add(n.id);
      else if (n.kind === 'class' || n.kind === 'method' || n.kind === 'module') for (const c of changes) if (ancestor(c, n.kind) === n) members.add(c.id);
    }
    for (const id of members) { const was = inner.get(id); if (!was || depthOf(g) > depthOf(was)) inner.set(id, g); }
  }

  // ---- bands: groups depth-first in graph order, then folders ----
  const bands = [], bandOf = new Map();
  let ci = 0;
  const kids = new Map();
  for (const g of groups) if (gById.has(g.parent)) { if (!kids.has(g.parent)) kids.set(g.parent, []); kids.get(g.parent).push(g); }
  const addGroupBand = (g, level, color) => {
    const own = /^#[0-9a-f]{3,8}$/i.test(g.color || '') ? g.color : null;
    const col = level === 0 ? (own || GROUP_COLORS[ci++ % GROUP_COLORS.length]) : (own || color);
    const band = { id: g.id, label: g.label || String(g.id), type: g.type || '', note: g.note || '', color: col, level, rows: [], group: true, parent: null };
    bands.push(band); bandOf.set(g.id, band);
    for (const k of kids.get(g.id) || []) { const sub = addGroupBand(k, level + 1, col); sub.parent = band; }
    return band;
  };
  for (const g of groups) if (!gById.has(g.parent)) addGroupBand(g, 0, null);
  const folders = new Map();
  const hasGroups = groups.length > 0;

  // ---- rows ----
  const rows = [], rowOf = new Map();
  for (const c of changes) {
    const g = inner.get(c.id);
    let band = g && bandOf.get(g.id);
    if (!band) {
      const mod = ancestor(c, 'module');
      const key = mod ? (mod.label || String(mod.id)) : dirOf(c.file) || '';
      band = folders.get(key);
      if (!band) {
        band = { id: 'folder:' + key, label: key, type: '', note: '', color: hasGroups ? FOLDER_COLOR : GROUP_COLORS[ci++ % GROUP_COLORS.length], level: 0, rows: [], group: false, parent: null };
        folders.set(key, band);
      }
    }
    const mark = (c.marks || []).find((m) => markColor.has(m));
    const row = {
      id: c.id, node: c, label: c.label || baseOf(c.file) || String(c.id), file: c.file || '', line: c.line || (c.hunks && c.hunks[0] && c.hunks[0].at) || 0,
      why: c.why || '', marks: c.marks || [], mark: mark ? markColor.get(mark) : null, markName: mark || '',
      state: stateOf(c), status: c.status || '', band, deg: 0, edges: [],
    };
    band.rows.push(row);
    rows.push(row); rowOf.set(c.id, row);
  }
  bands.push(...[...folders.values()].sort((p, q) => q.rows.length - p.rows.length || NAT.compare(p.label, q.label)));

  // ---- links: endpoints to rows (a class or method end = its first change), one column per pair and kind ----
  const firstUnder = new Map();
  const endRow = (id) => {
    if (rowOf.has(id)) return rowOf.get(id);
    if (firstUnder.has(id)) return firstUnder.get(id);
    const n = byId.get(id);
    let r = null;
    if (n && (n.kind === 'class' || n.kind === 'method')) {
      for (const c of changes) if (ancestor(c, n.kind) === n) { r = rowOf.get(c.id); break; }
    }
    firstUnder.set(id, r);
    return r;
  };
  const links = [], seen = new Map();
  for (const e of edges) {
    const a = endRow(e.from), b = endRow(e.to);
    if (!a || !b || a === b) continue;
    const kind = KINDS.includes(e.kind) ? e.kind : 'calls';
    const key = a.id + '\u0000' + b.id + '\u0000' + kind;
    const was = seen.get(key);
    if (was) { was.count++; if (e.label && !was.labels.includes(e.label)) was.labels.push(e.label); continue; }
    const l = { from: a, to: b, kind, count: 1, labels: e.label ? [e.label] : [], via: e.via || '' };
    seen.set(key, l); links.push(l);
    a.deg++; b.deg++; a.edges.push(l); b.edges.push(l);
  }

  // ---- order: rows by links inside a band (BioFabric's degree order), bands keep their order ----
  let y = 0, idx = 0;
  const hasRows = (b) => b.rows.length > 0 || bands.some((x) => x.parent === b && hasRows(x));
  const used = bands.filter(hasRows);
  for (const band of used) {
    band.rows.sort((p, q) => q.deg - p.deg || NAT.compare(p.label, q.label) || NAT.compare(p.file, q.file));
    const gap = band.level ? GAP_NEST : GAP_ROOT;
    band.y0 = y; y += gap; band.yRows = y;
    for (const r of band.rows) { r.y = y; r.idx = idx++; y += 1; }
    band.y1 = y;
  }
  // A band's tint covers its nested bands too.
  for (let i = used.length - 1; i >= 0; i--) { const b = used[i]; if (b.parent) b.parent.y1 = Math.max(b.parent.y1, b.y1); }
  const order = used.flatMap((b) => b.rows);

  // ---- columns: inside one band first, then between bands; each by its upper row, then its lower row ----
  for (const l of links) {
    const [top, bot] = l.from.idx < l.to.idx ? [l.from, l.to] : [l.to, l.from];
    l.top = top; l.bot = bot; l.zone = top.band === bot.band ? 0 : 1;
  }
  const kindRank = (k) => KINDS.indexOf(k);
  links.sort((p, q) => p.zone - q.zone || p.top.idx - q.top.idx || p.bot.idx - q.bot.idx || kindRank(p.kind) - kindRank(q.kind));
  let zone0 = 0;
  links.forEach((l, i) => { l.x = i + (l.zone ? (zone0 ? ZONE_GAP : 0) : 0); if (!l.zone) zone0 = i + 1; l.i = i; });
  const zones = [];
  if (zone0) zones.push({ zone: 0, x0: 0, x1: zone0 });
  if (links.length > zone0) { const x0 = links[zone0].x; zones.push({ zone: 1, x0, x1: x0 + links.length - zone0 }); }
  for (const r of order) {
    r.x0 = Infinity; r.x1 = -Infinity;
    for (const l of r.edges) { r.x0 = Math.min(r.x0, l.x); r.x1 = Math.max(r.x1, l.x); }
  }
  const width = links.length ? links[links.length - 1].x + 1 : 0;

  return {
    rows: order, bands: used, links, zones, width, height: y, byId, rowOf,
    counts: { changes: rows.length, links: links.reduce((s, l) => s + l.count, 0), groups: groups.length },
  };
}
