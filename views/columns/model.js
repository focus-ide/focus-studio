// Columns view: the change graph (views/change-map-3d/FORMAT.md) turned into facets.
// Every facet is a list of entries; an entry is a set of changes (indices into model.changes).
// Two entries of different columns are connected by the changes they share - that is the whole "link" model.

export const COLS = ['groups', 'modules', 'classes', 'methods', 'marks', 'state', 'links', 'changes'];
export const NONE = '\u0000none';

export const EDGE_COLOR = { calls: '#9b8cff', field: '#3fd6ea', event: '#ffb547', inspector: '#ff74b8' };
const NEUTRAL = '#8b93b8';
// Colors from the data go into style attributes: only plain color syntax passes.
const safeColor = (c) => (typeof c === 'string' && /^(#[0-9a-f]{3,8}|[a-z]{3,20}|(rgb|hsl)a?\([\d.,\s%]+\))$/i.test(c.trim()) ? c.trim() : NEUTRAL);
export const STATE_COLOR = {
  modified: 'var(--view-st-mod,#f2c230)', added: 'var(--view-st-new,#3fcf6e)', untracked: 'var(--view-st-new,#3fcf6e)',
  deleted: 'var(--view-st-del,#f2554f)', code: 'var(--view-sub,#8b93b8)', proposed: 'var(--view-icon,#a596ff)', past: 'var(--view-sub,#8b93b8)',
};
const STATE_ORDER = ['modified', 'added', 'untracked', 'deleted', 'proposed', 'past', 'code'];
const LINK_ORDER = ['calls', 'field', 'event', 'inspector'];

const NAT = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });
export const natCmp = (a, b) => NAT.compare(a, b);

const norm = (p) => String(p || '').replace(/\\/g, '/');
const dirOf = (f) => { const p = norm(f), i = p.lastIndexOf('/'); return i > 0 ? p.slice(0, i) : '.'; };
const nameOf = (f) => { const p = norm(f); return p.slice(p.lastIndexOf('/') + 1); };
const stemOf = (f) => nameOf(f).replace(/\.[^.]+$/, '');
/** "app/src/panels" -> ["app/src/", "panels"]. */
export function splitPath(p) {
  const s = norm(p).replace(/\/+$/, ''), i = s.lastIndexOf('/');
  return i < 0 ? ['', s] : [s.slice(0, i + 1), s.slice(i + 1)];
}

function hunksOf(d) {
  if (Array.isArray(d.hunks) && d.hunks.length) return d.hunks;
  const D = d.diffs || {};
  for (const s of ['unstaged', 'staged', 'branch']) if (D[s] && Array.isArray(D[s].hunks)) return D[s].hunks;
  return [];
}
function lineCounts(d) {
  let add = 0, del = 0;
  for (const h of hunksOf(d)) {
    add += Math.max(0, Number(h.add) || 0);
    if (h.del) del += String(h.del).split('\n').length;
  }
  if (!add && !del && Array.isArray(d.snippet)) for (const r of d.snippet) { if (r.op === '+') add++; else if (r.op === '-') del++; }
  return [add, del];
}
/** File state as one key: card kind (status) first, then git state; without fileState - guessed from the diff like the map. */
function stateOf(d) {
  if (d.status === 'code' || d.status === 'proposed' || d.status === 'past') return d.status;
  const fs = d.fileState;
  if (fs === 'added' || fs === 'new') return 'added';
  if (fs === 'untracked' || fs === 'modified' || fs === 'deleted') return fs;
  const h = hunksOf(d);
  if (h.length === 1 && h[0].at === 1 && (h[0].add || 0) > 0 && !(h[0].del && h[0].del.length)) return 'added';
  if (!h.length && Array.isArray(d.snippet) && d.snippet.length && d.snippet.every((r) => r.op === '+')) return 'added';
  return 'modified';
}

class Facet {
  constructor(col) { this.col = col; this.entries = []; this.byKey = new Map(); this.memberOf = null; }
  get(key, make) {
    let e = this.byKey.get(key);
    if (!e) { e = { key, idx: this.entries.length, members: [], ...make() }; this.entries.push(e); this.byKey.set(key, e); }
    return e;
  }
  add(key, i, make) { const e = this.get(key, make); if (e.members[e.members.length - 1] !== i) e.members.push(i); return e; }
}

/**
 * graph -> { changes, facets: { col: Facet }, nbr, n }.
 * opts.files: the "modules" column lists files instead of folders. opts.t: UI strings.
 * Entry: { key, idx, label, sub, color, none, members[], text (lowercase, for search), rank (fixed order or 0) }.
 */
export function buildModel(graph, opts) {
  const t = opts.t;
  const nodes = graph && Array.isArray(graph.nodes) ? graph.nodes : [];
  const edges = graph && Array.isArray(graph.edges) ? graph.edges : [];
  const N = new Map();
  for (const d of nodes) if (d && d.id != null) N.set(String(d.id), d);
  const src = nodes.filter((d) => d && d.kind === 'change' && d.id != null);
  const n = src.length;
  const cidx = new Map();
  src.forEach((d, i) => cidx.set(String(d.id), i));

  // Ancestors of every change (parent chain): the first class / method / module on the way up.
  const under = new Map(); // node id -> change indices below it
  const anc = src.map((d, i) => {
    const out = { cls: null, meth: null, mod: null };
    let p = d.parent, guard = 0;
    while (p != null && guard++ < 24) {
      const x = N.get(String(p));
      if (!x) break;
      if (x.kind === 'class' && !out.cls) out.cls = x;
      else if (x.kind === 'method' && !out.meth) out.meth = x;
      else if (x.kind === 'module' && !out.mod) out.mod = x;
      if (x.kind !== 'group') { let u = under.get(String(x.id)); if (!u) under.set(String(x.id), u = []); u.push(i); }
      p = x.parent;
    }
    return out;
  });

  // Changes.
  const changes = src.map((d, i) => {
    const [add, del] = lineCounts(d);
    const file = norm(d.file || '');
    const label = String(d.label || stemOf(file) || d.id);
    const st = stateOf(d);
    const line = Number(d.line) || (hunksOf(d)[0] && hunksOf(d)[0].at) || (Array.isArray(d.range) ? d.range[0] : 0) || 0;
    return {
      i, id: String(d.id), node: d, label, file, line, why: String(d.why || ''), marks: Array.isArray(d.marks) ? d.marks.map(String) : [],
      st, add, del, deg: 0,
    };
  });

  const F = {};
  for (const c of COLS) F[c] = new Facet(c);

  // --- groups: children resolve to changes (class / method ids = all their changes), outer groups hold their nested ones.
  const groups = nodes.filter((d) => d && d.kind === 'group' && d.id != null);
  const resolve = (id, seen) => {
    const k = String(id);
    if (cidx.has(k)) return [cidx.get(k)];
    const g = N.get(k);
    if (g && g.kind === 'group') return groupSet(g, seen);
    return under.get(k) || [];
  };
  const memo = new Map();
  function groupSet(g, seen = new Set()) {
    const k = String(g.id);
    if (memo.has(k)) return memo.get(k);
    if (seen.has(k)) return [];
    seen.add(k);
    const s = new Set();
    for (const c of Array.isArray(g.children) ? g.children : []) for (const i of resolve(c, seen)) s.add(i);
    for (const h of groups) if (h.parent != null && String(h.parent) === k) for (const i of groupSet(h, seen)) s.add(i);
    const out = [...s].sort((a, b) => a - b);
    memo.set(k, out);
    return out;
  }
  const inGroup = new Uint8Array(n);
  groups.forEach((g, gi) => {
    const set = groupSet(g);
    if (!set.length) return;
    const outer = g.parent != null ? N.get(String(g.parent)) : null;
    const ty = g.type ? t('col.ty.' + g.type) : '';
    const tyText = ty && ty !== 'col.ty.' + g.type ? ty : (g.type || '');
    const sub = [tyText, g.note || '', outer && outer.kind === 'group' ? '⊂ ' + (outer.label || outer.id) : ''].filter(Boolean).join(' · ');
    const e = F.groups.get('g:' + g.id, () => ({ label: String(g.label || g.id), sub, color: g.color ? safeColor(g.color) : '', rank: gi + 1 }));
    for (const i of set) { e.members.push(i); inGroup[i] = 1; }
  });
  for (let i = 0; i < n; i++) if (!inGroup[i]) F.groups.add(NONE, i, () => ({ label: t('col.noGroup'), sub: '', none: true }));

  // --- modules (folders) or files.
  for (const c of changes) {
    if (opts.files) {
      const key = 'f:' + (c.file || c.id).toLowerCase();
      F.modules.add(key, c.i, () => ({ label: nameOf(c.file) || c.label, sub: c.file ? dirOf(c.file) : '', full: c.file }));
    } else {
      const m = anc[c.i].mod;
      const path = m ? String(m.label || m.id) : (c.file ? dirOf(c.file) : '.');
      const key = m ? 'm:' + m.id : 'd:' + path.toLowerCase();
      const [par, last] = splitPath(path);
      F.modules.add(key, c.i, () => ({ label: last || path, pre: par, sub: '', full: path }));
    }
  }

  // --- classes and methods: from the parent chain, else from "Class.Method" labels.
  for (const c of changes) {
    const a = anc[c.i];
    const dot = c.label.lastIndexOf('.');
    const left = dot > 0 ? c.label.slice(0, dot) : '', right = dot > 0 ? c.label.slice(dot + 1) : '';
    if (a.cls) {
      const k = a.cls;
      F.classes.add('k:' + k.id, c.i, () => ({ label: String(k.label || k.id), sub: k.file && stemOf(k.file) !== String(k.label) ? nameOf(k.file) : '', full: norm(k.file || '') }));
    } else if (left) {
      F.classes.add('x:' + c.file.toLowerCase() + ':' + left, c.i, () => ({ label: left, sub: nameOf(c.file), full: c.file }));
    } else {
      F.classes.add(NONE, c.i, () => ({ label: t('col.noClass'), sub: '', none: true }));
    }
    if (a.meth) {
      const m = a.meth, ml = String(m.label || m.id), md = ml.lastIndexOf('.');
      F.methods.add('M:' + m.id, c.i, () => ({ label: md > 0 ? ml.slice(md + 1) : ml, pre: md > 0 ? ml.slice(0, md + 1) : (a.cls ? String(a.cls.label || '') + '.' : ''), sub: '', full: c.file, sortKey: md > 0 ? ml.slice(md + 1) : ml }));
    } else if (right) {
      F.methods.add('y:' + c.file.toLowerCase() + ':' + c.label, c.i, () => ({ label: right, pre: left + '.', sub: '', full: c.file, sortKey: right }));
    } else if (c.label && c.label !== nameOf(c.file) && c.label !== stemOf(c.file)) {
      F.methods.add('y:' + c.file.toLowerCase() + ':' + c.label, c.i, () => ({ label: c.label, sub: nameOf(c.file), full: c.file, sortKey: c.label }));
    } else {
      F.methods.add(NONE, c.i, () => ({ label: t('col.noMethod'), sub: '', none: true }));
    }
  }

  // --- marks: in the order of graph.marks, unknown names after them.
  const markList = graph && Array.isArray(graph.marks) ? graph.marks : [];
  markList.forEach((m, mi) => {
    if (!m || m.name == null) return;
    F.marks.get('k:' + m.name, () => ({ label: String(m.name), sub: String(m.title || ''), color: safeColor(m.color), rank: mi + 1 }));
  });
  for (const c of changes) {
    if (!c.marks.length) { F.marks.add(NONE, c.i, () => ({ label: t('col.noMark'), sub: '', none: true })); continue; }
    for (const name of c.marks) F.marks.add('k:' + name, c.i, () => ({ label: name, sub: '', color: NEUTRAL, rank: 999 }));
  }
  const markColor = new Map(F.marks.entries.filter((e) => !e.none).map((e) => [e.label, e.color]));

  // --- file state.
  for (const c of changes) {
    F.state.add(c.st, c.i, () => ({ label: t('col.st.' + c.st), sub: '', color: STATE_COLOR[c.st] || NEUTRAL, rank: STATE_ORDER.indexOf(c.st) + 1 }));
  }

  // --- link kinds; edge neighbours of every change (for "linked by an edge" in the Changes column).
  const nbr = changes.map(() => new Set());
  const via = new Map();
  for (const e of edges) {
    if (!e || e.from == null || e.to == null) continue;
    const a = resolve(e.from, new Set()), b = resolve(e.to, new Set());
    if (!a.length || !b.length) continue;
    const kind = String(e.kind || 'calls');
    const ent = F.links.get('l:' + kind, () => ({
      label: t('col.lk.' + kind) === 'col.lk.' + kind ? kind : t('col.lk.' + kind), sub: '', color: EDGE_COLOR[kind] || NEUTRAL,
      rank: LINK_ORDER.includes(kind) ? LINK_ORDER.indexOf(kind) + 1 : 99, edges: 0,
    }));
    ent.edges++;
    const s = new Set(ent.members);
    for (const i of a) s.add(i);
    for (const i of b) s.add(i);
    ent.members = [...s];
    if (e.via) { let v = via.get(kind); if (!v) via.set(kind, v = new Map()); v.set(e.via, (v.get(e.via) || 0) + 1); }
    const touched = new Set([...a, ...b]);
    for (const i of touched) changes[i].deg++;
    if (a.length * b.length <= 40000) for (const x of a) for (const y of b) if (x !== y) { nbr[x].add(y); nbr[y].add(x); }
  }
  for (const ent of F.links.entries) {
    ent.members.sort((x, y) => x - y);
    const v = via.get(ent.key.slice(2));
    if (v) ent.sub = [...v.entries()].sort((p, q) => q[1] - p[1]).slice(0, 3).map((p) => p[0]).join(', ');
  }
  for (const c of changes) if (!c.deg) F.links.add(NONE, c.i, () => ({ label: t('col.noLinks'), sub: '', none: true }));

  // --- changes themselves: one entry per change.
  for (const c of changes) {
    const e = F.changes.add('c:' + c.id, c.i, () => ({ label: c.label, sub: c.file, color: STATE_COLOR[c.st] || NEUTRAL, change: c }));
    e.marks = c.marks.map((m) => markColor.get(m) || NEUTRAL);
  }

  // Search text, member-of tables (for the link lines), totals.
  for (const col of COLS) {
    const f = F[col];
    f.memberOf = Array.from({ length: n }, () => []);
    let max = 0;
    for (const e of f.entries) {
      e.text = ((e.pre || '') + e.label + ' ' + (e.sub || '') + ' ' + (e.full || '') + (e.change ? ' ' + e.change.why + ' ' + e.change.file : '')).toLowerCase();
      for (const i of e.members) f.memberOf[i].push(e.idx);
      if (e.members.length > max) max = e.members.length;
    }
    f.max = max;
  }
  let maxLines = 0;
  for (const c of changes) maxLines = Math.max(maxLines, c.add + c.del);
  return { n, changes, facets: F, nbr: nbr.map((s) => [...s]), maxLines, byId: cidx };
}

/** Base order of a column: "count" (most changes first), "name", and for changes "file" / "size" / "links". "None" entries last. */
export function baseOrder(facet, mode) {
  const E = facet.entries;
  const idx = E.map((e) => e.idx);
  const fixed = facet.col === 'state' || facet.col === 'links';
  const cmp = {
    count: (a, b) => b.members.length - a.members.length || (fixed ? (a.rank || 0) - (b.rank || 0) : 0) || natCmp(a.label, b.label),
    name: (a, b) => natCmp(a.sortKey || a.full || a.label, b.sortKey || b.full || b.label) || natCmp(a.pre || a.sub || '', b.pre || b.sub || ''),
    file: (a, b) => natCmp(a.change.file, b.change.file) || a.change.line - b.change.line || natCmp(a.label, b.label),
    size: (a, b) => (b.change.add + b.change.del) - (a.change.add + a.change.del) || natCmp(a.change.file, b.change.file),
    links: (a, b) => b.change.deg - a.change.deg || natCmp(a.change.file, b.change.file),
    data: (a, b) => (a.rank || 0) - (b.rank || 0) || natCmp(a.label, b.label),
  }[mode] || ((a, b) => b.members.length - a.members.length || natCmp(a.label, b.label));
  idx.sort((x, y) => (E[x].none ? 1 : 0) - (E[y].none ? 1 : 0) || cmp(E[x], E[y]));
  return idx;
}
