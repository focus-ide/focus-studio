// Ring of links: the hierarchy (meaning group > sub-group > folder > class > method > change) and its angles.
// Pure functions, no DOM. Angles run clockwise from the top, in radians.

export const TAU = Math.PI * 2;
// The same palette as the change map, in the same order, so a group keeps its color between the views.
export const PALETTE = ['#8b7bff', '#3fd6ea', '#ff9f5a', '#36d97f', '#ff74b8', '#4f8dff', '#ffd25a', '#c9a36b', '#b18cff', '#5ee0c0'];
export const NEUTRAL = '#8f9ac8';

const HEX = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i;
const NAT = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });
const ORDER = { group: 0, sub: 0, module: 1, class: 2, method: 3, leaf: 4 };
// Gaps between neighbours (radians at full size): wider higher in the hierarchy, like the ideograms of a Circos plot.
const GAP = { group: 0.05, sub: 0.03, module: 0.018, class: 0.006, method: 0.004, leaf: 0 };

const dirOf = (f) => { const i = f.lastIndexOf('/'); return i > 0 ? f.slice(0, i) : ''; };
const baseOf = (f) => f.slice(f.lastIndexOf('/') + 1).replace(/\.[^.]+$/, '');

/** File state of a change card: new | mod | del | code | prop (see FORMAT.md, "Статус файла"). */
export function fileStateOf(c) {
  if (c.status === 'code') return 'code';
  if (c.status === 'proposed') return 'prop';
  const s = c.fileState;
  if (s === 'added' || s === 'untracked') return 'new';
  if (s === 'deleted') return 'del';
  if (s === 'modified') return 'mod';
  const h = hunksOf(c);
  return h.length === 1 && h[0].at === 1 && h[0].add > 0 && !(h[0].del && h[0].del.length) ? 'new' : 'mod';
}

/** The card's hunks: its own, else those of the first git section in `diffs` (see FORMAT.md). */
export function hunksOf(c) {
  if (Array.isArray(c.hunks) && c.hunks.length) return c.hunks;
  const D = c.diffs || {};
  for (const s of ['unstaged', 'staged', 'branch']) if (D[s] && Array.isArray(D[s].hunks)) return D[s].hunks;
  return [];
}

/** Lines a change adds and deletes, from its hunks (`del` is the deleted text or an array of lines). */
export function linesOf(c) {
  let add = 0, del = 0;
  for (const h of hunksOf(c)) {
    if (!h) continue;
    add += Math.max(0, Number(h.add) || 0);
    const d = h.del;
    if (Array.isArray(d)) del += d.length;
    else if (typeof d === 'string' && d.length) del += d.replace(/\r?\n$/, '').split('\n').length;
    else if (typeof d === 'number' && d > 0) del += d;
  }
  return { add, del };
}

/**
 * Builds the tree. Node: { key, type, label, ref, color, parent, kids, n (changes inside), add / del (lines inside),
 * a0/a1 (target angles), c0/c1 (shown angles) }. Keys are stable between sheets (a leaf is "L:" + change id), so
 * update() can animate.
 */
export function buildTree(graph, opt = {}) {
  const nodes = (graph && Array.isArray(graph.nodes) ? graph.nodes : []).filter((n) => n && n.id != null);
  const byId = new Map();
  for (const n of nodes) if (!byId.has(n.id)) byId.set(n.id, n);
  const groups = nodes.filter((n) => n.kind === 'group');
  const gIndex = new Map(groups.map((g, i) => [g.id, i]));
  const color = new Map();
  let ci = 0;
  for (const g of groups) color.set(g.id, HEX.test(String(g.color || '')) ? g.color : PALETTE[ci++ % PALETTE.length]);
  const chainOf = (g) => {
    const out = [g], seen = new Set([g.id]);
    let p = byId.get(g.parent);
    while (p && p.kind === 'group' && !seen.has(p.id)) { out.unshift(p); seen.add(p.id); p = byId.get(p.parent); }
    return out;
  };
  const chains = new Map(groups.map((g) => [g.id, chainOf(g)]));
  const members = groups.map((g) => new Set(Array.isArray(g.children) ? g.children : []));

  // Each change: its class / method / folder and its innermost group (a card is in several only when they nest).
  const seen = new Set(), items = [];
  for (const c of nodes) {
    if (c.kind !== 'change' || seen.has(c.id)) continue;
    seen.add(c.id);
    let p = byId.get(c.parent), method = null, cls = null, mod = null;
    if (p && p.kind === 'method') { method = p; p = byId.get(p.parent); }
    if (p && p.kind === 'class') { cls = p; p = byId.get(p.parent); }
    if (p && p.kind === 'module') mod = p;
    const ids = [c.id, c.parent, method && method.id, cls && cls.id].filter((x) => x != null);
    let best = null;
    groups.forEach((g, i) => {
      if (ids.some((id) => members[i].has(id)) && (!best || chains.get(g.id).length > chains.get(best.id).length)) best = g;
    });
    items.push({ c, method, cls, mod, chain: best ? chains.get(best.id) : null });
  }
  const grouped = items.some((it) => it.chain);

  const byKey = new Map();
  const make = (parent, key, type, label, ref, col) => {
    let n = byKey.get(key);
    if (n) return n;
    n = { key, type, label: String(label), ref, color: col || null, parent, kids: [], n: 0, add: 0, del: 0, a0: 0, a1: 0, c0: 0, c1: 0 };
    if (parent) parent.kids.push(n);
    byKey.set(key, n);
    return n;
  };
  const root = make(null, 'root', 'root', '', null);
  for (const { c, method, cls, mod, chain } of items) {
    let at = root;
    if (chain) {
      const top = chain[0];
      at = make(at, 'g:' + top.id, 'group', top.label || top.id, top, color.get(top.id));
      if (chain.length > 1) {
        const s = chain[chain.length - 1];
        at = make(at, at.key + '|s:' + s.id, 'sub', s.label || s.id, s, color.get(s.id));
      }
    } else if (grouped) at = make(at, 'g:~', 'group', opt.ungrouped || '-', null, NEUTRAL);
    const file = String(c.file || (cls && cls.file) || '').replace(/\\/g, '/');
    const d = dirOf(file);
    at = make(at, at.key + '|' + (mod ? 'm:' + mod.id : 'd:' + d), 'module', mod ? mod.label || mod.id : d || '.', mod);
    at = make(at, at.key + '|' + (cls ? 'k:' + cls.id : 'f:' + file), 'class', cls ? cls.label || cls.id : baseOf(file) || c.label || '?', cls);
    if (method) at = make(at, at.key + '|f:' + method.id, 'method', method.label || method.id, method);
    const leaf = make(at, 'L:' + c.id, 'leaf', c.label || baseOf(file) || c.id, c);
    leaf.file = file;
    leaf.line = Number(c.line) || 0;
    leaf.state = fileStateOf(c);
    leaf.mark = Array.isArray(c.marks) && c.marks.length ? String(c.marks[0]) : null;
  }

  // Order, colors, counts; lists per type in angular (pre-order) order; graph id -> first tree node.
  const gi = (n) => (n.ref && gIndex.has(n.ref.id) ? gIndex.get(n.ref.id) : 1e9);
  const cmp = (a, b) => {
    if (ORDER[a.type] !== ORDER[b.type]) return ORDER[a.type] - ORDER[b.type];
    if (a.type === 'group' || a.type === 'sub') return gi(a) - gi(b);
    if (a.type === 'leaf') return NAT.compare(a.file, b.file) || a.line - b.line || NAT.compare(a.label, b.label);
    return NAT.compare(a.label, b.label);
  };
  const lists = { group: [], sub: [], module: [], class: [], method: [], leaf: [] };
  const all = [], ref = new Map();
  const fin = (n, col) => {
    if (n !== root) {
      n.color = n.color || col || NEUTRAL;
      lists[n.type].push(n);
      all.push(n);
      if (n.ref && !ref.has(n.ref.id)) ref.set(n.ref.id, n);
    }
    n.kids.sort(cmp);
    let cnt = 0, add = 0, del = 0;
    for (const k of n.kids) { fin(k, n === root ? null : n.color); cnt += k.n; add += k.add; del += k.del; }
    if (n.type === 'leaf') { const l = linesOf(n.ref); n.n = 1; n.add = l.add; n.del = l.del; }
    else { n.n = cnt; n.add = add; n.del = del; }
  };
  fin(root, null);
  const usedGroups = new Set();
  for (const it of items) if (it.chain) for (const g of it.chain) usedGroups.add(g.id);
  return {
    root, byKey, lists, all, ref, count: root.n, groups: usedGroups.size,
    has: { group: lists.group.length > 0, sub: lists.sub.length > 0, method: lists.method.length > 0 },
  };
}

/** Icicle: x0/x1 of every node on [0, 1], a leaf one unit wide, gaps between siblings wider higher up. */
export function layoutLinear(tree) {
  const root = tree.root;
  root.x0 = 0; root.x1 = 1;
  if (!root.n) return 0;
  let gaps = 0;
  const count = (n) => n.kids.forEach((k, i) => { if (i > 0) gaps += LGAP[k.type]; count(k); });
  count(root);
  const scale = gaps > 0.14 ? 0.14 / gaps : 1;
  const unit = (1 - gaps * scale) / root.n;
  let cur = 0;
  const assign = (n) => {
    n.x0 = cur;
    if (n.type === 'leaf') cur += unit;
    else n.kids.forEach((k, i) => { if (i > 0) cur += LGAP[k.type] * scale; assign(k); });
    n.x1 = cur;
  };
  assign(root);
  return unit;
}
const LGAP = { group: 0.007, sub: 0.004, module: 0.0028, class: 0.0012, method: 0.0008, leaf: 0 };

/** Target angles (a0/a1). focusKey: a segment that is widened to take a bigger share of the circle. */
export function layoutAngles(tree, focusKey) {
  const root = tree.root, W = root.n;
  if (!W) return;
  const F = focusKey ? tree.byKey.get(focusKey) : null;
  let m = 1;
  if (F && F.n < W) {
    const share = F.n / W;
    const s = share >= 0.6 ? Math.min(0.85, share + 0.15) : Math.min(0.6, Math.max(0.25, share * 5));
    m = (s * (W - F.n)) / ((1 - s) * F.n);
  }
  let gaps = 0;
  const count = (n) => n.kids.forEach((k, i) => { if (i > 0) gaps += GAP[k.type]; count(k); });
  count(root);
  const seam = root.kids.length ? GAP[root.kids[0].type] : 0;
  gaps += seam;
  const scale = gaps > 0.22 * TAU ? (0.22 * TAU) / gaps : 1;
  const weight = W + (F ? F.n * (m - 1) : 0);
  const unit = (TAU - gaps * scale) / weight;
  let cur = (seam * scale) / 2;
  const assign = (n, inF) => {
    n.a0 = cur;
    if (n.type === 'leaf') cur += unit * (inF ? m : 1);
    else n.kids.forEach((k, i) => { if (i > 0) cur += GAP[k.type] * scale; assign(k, inF || k === F); });
    n.a1 = cur;
  };
  assign(root, F === root);
}
