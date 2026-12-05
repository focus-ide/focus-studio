// Table lens: the change graph (views/change-map-3d/FORMAT.md) as flat table rows, one per `change` node.

export const GROUP_COLORS = ['#8b7bff', '#3fd6ea', '#ff9f5a', '#36d97f', '#ff74b8', '#4f8dff', '#ffd25a', '#c9a36b', '#b18cff', '#5ee0c0'];
export const KINDS = ['calls', 'field', 'event', 'inspector', 'other'];
export const KIND_COLORS = ['#9b8cff', '#3fd6ea', '#ffb547', '#ff74b8', '#8f9ac8'];
const NAT = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });

const norm = (f) => String(f || '').replace(/\\/g, '/');
const dirOf = (f) => { const i = f.lastIndexOf('/'); return i < 0 ? '' : f.slice(0, i); };
const baseOf = (f) => f.slice(f.lastIndexOf('/') + 1);

// Which diff a change shows: its own hunks, else the first git section (as the change map does).
function hunksOf(d) {
  if (Array.isArray(d.hunks) && d.hunks.length) return d.hunks;
  const D = d.diffs || {};
  for (const s of ['unstaged', 'staged', 'branch']) if (D[s] && Array.isArray(D[s].hunks)) return D[s].hunks;
  return [];
}

// new | mod | del | code | proposed | past; raw keeps "untracked" apart from "added".
function stateOf(d, hunks) {
  if (d.status === 'code' || d.status === 'proposed' || d.status === 'past') return [d.status, d.status];
  const fs = d.fileState;
  if (fs === 'untracked') return ['new', 'untracked'];
  if (fs === 'added' || fs === 'new') return ['new', 'new'];
  if (fs === 'deleted') return ['del', 'del'];
  if (fs === 'modified') return ['mod', 'mod'];
  if (hunks.length === 1 && hunks[0].at === 1 && (hunks[0].add || 0) > 0 && !(hunks[0].del && hunks[0].del.length)) return ['new', 'new'];
  if (!hunks.length && Array.isArray(d.snippet) && d.snippet.length && d.snippet.every((r) => r.op === '+')) return ['new', 'new'];
  return ['mod', 'mod'];
}
export const STATE_RANK = { new: 0, mod: 1, del: 2, code: 3, proposed: 4, past: 5 };

function countLines(d, hunks) {
  let add = 0, del = 0;
  for (const h of hunks) {
    add += Math.max(0, h.add | 0);
    if (h.del) del += String(h.del).replace(/\n$/, '').split('\n').length;
  }
  if (!hunks.length && Array.isArray(d.snippet)) for (const r of d.snippet) { if (r.op === '+') add++; else if (r.op === '-') del++; }
  return [add, del];
}

/** Rows and table-wide facts of a graph. Never throws on partial graphs. */
export function buildRows(graph) {
  // one node per id: a later node with the same id replaces the earlier one
  const nodes = [...new Map((graph && Array.isArray(graph.nodes) ? graph.nodes : []).filter((n) => n && n.id != null).map((n) => [n.id, n])).values()];
  const edges = graph && Array.isArray(graph.edges) ? graph.edges : [];
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const changes = nodes.filter((n) => n.kind === 'change');
  const kidsOf = new Map();
  for (const c of changes) { if (!kidsOf.has(c.parent)) kidsOf.set(c.parent, []); kidsOf.get(c.parent).push(c.id); }

  // Groups: nesting through parent (cycles cut), colors in order like the change map, depth-first rank.
  const groups = nodes.filter((n) => n.kind === 'group');
  const gids = new Set(groups.map((g) => g.id)), upOf = new Map();
  for (const g of groups) {
    let p = gids.has(g.parent) && g.parent !== g.id ? g.parent : null;
    for (let q = p, n = 0; q && n < 64; q = gids.has(q) ? byId.get(q).parent : null, n++) if (q === g.id) { p = null; break; }
    upOf.set(g.id, p);
  }
  const isIn = (inner, outer) => { for (let q = upOf.get(inner), n = 0; q && n < 64; q = upOf.get(q), n++) if (q === outer) return true; return false; };
  const ginfo = new Map();
  let ci = 0;
  for (const g of groups) {
    const color = /^#[0-9a-f]{3,8}$/i.test(g.color || '') ? g.color : GROUP_COLORS[ci++ % GROUP_COLORS.length];
    ginfo.set(g.id, { key: 'g:' + g.id, name: String(g.label || g.id), type: g.type || '', note: g.note || '', color, outer: null, rank: 0, folder: false });
  }
  const rank = { n: 0 };
  const visit = (g, depth) => {
    if (depth > 64) return;
    ginfo.get(g.id).rank = rank.n++;
    for (const k of groups) if (upOf.get(k.id) === g.id) visit(k, depth + 1);
  };
  for (const g of groups) if (!upOf.get(g.id)) visit(g, 0);
  for (const g of groups) {
    let top = upOf.get(g.id), n = 0;
    while (top && upOf.get(top) && n++ < 64) top = upOf.get(top);
    if (top) ginfo.get(g.id).outer = ginfo.get(top);
  }
  const layerOf = new Map();
  for (const g of groups) for (const cid of g.children || []) {
    const one = byId.get(cid);
    const ids = one && one.kind === 'change' ? [cid] : kidsOf.get(cid) || [];
    for (const id of ids) if (!layerOf.has(id) || isIn(g.id, layerOf.get(id))) layerOf.set(id, g.id);
  }

  // Marks: the sheet's list first, unknown names after it.
  const marks = [], markIdx = new Map();
  for (const m of (graph && Array.isArray(graph.marks) ? graph.marks : [])) {
    if (!m || m.name == null || markIdx.has(m.name)) continue;
    markIdx.set(m.name, marks.length);
    marks.push({ name: String(m.name), color: /^#[0-9a-f]{3,8}$/i.test(m.color || '') ? m.color : '#8f9ac8', title: m.title || '' });
  }
  for (const c of changes) for (const m of c.marks || []) if (!markIdx.has(m)) { markIdx.set(m, marks.length); marks.push({ name: String(m), color: '#8f9ac8', title: '' }); }

  // Rows.
  const rows = [], rowOf = new Map(), folders = new Set();
  const nG = groups.length;
  for (const d of changes) {
    const file = norm(d.file), hunks = hunksOf(d), [state, stateRaw] = stateOf(d, hunks);
    const [add, del] = d.binary ? [0, 0] : countLines(d, hunks);
    const dir = dirOf(file);
    folders.add(dir);
    const label = String(d.label || baseOf(file) || d.id);
    const r = {
      id: d.id, file, dir, base: baseOf(file), line: d.line || (hunks[0] && hunks[0].at) || 1, label,
      why: d.why ? String(d.why) : '', state, stateRaw, rev: d.rev || '', bin: !!d.binary, add, del, hunks: hunks.length,
      marks: (d.marks || []).map((m) => markIdx.get(m)).filter((i) => i != null),
      gid: layerOf.get(d.id) || null, g: null, lane: 0,
      lin: [0, 0, 0, 0, 0], lout: [0, 0, 0, 0, 0], nin: 0, nout: 0, adj: [], idx: rows.length, di: 0, sig: '',
    };
    rows.push(r);
    rowOf.set(d.id, r);
  }

  // Rows without a group of Claude's: a pseudo-group per folder, ranked after the real groups.
  const dirs = [...folders].sort(NAT.compare), laneOf = new Map(dirs.map((d, i) => [d, i]));
  const folderG = new Map();
  for (const r of rows) {
    r.lane = laneOf.get(r.dir) || 0;
    if (r.gid && ginfo.has(r.gid)) { r.g = ginfo.get(r.gid); continue; }
    if (!folderG.has(r.dir)) {
      const tail = r.dir ? r.dir.split('/').slice(-2).join('/') : '';
      folderG.set(r.dir, { key: 'd:' + r.dir, name: tail, path: r.dir, type: '', note: '', color: null, outer: null, rank: nG + laneOf.get(r.dir), folder: true });
    }
    r.g = folderG.get(r.dir);
  }

  // Links: an end that is a class/method goes to its first change; same-row and repeated links are dropped.
  const endOf = (id) => { if (rowOf.has(id)) return rowOf.get(id); const k = kidsOf.get(id); return k && k.length ? rowOf.get(k[0]) : null; };
  const seen = new Set();
  let nLinks = 0;
  for (const e of edges) {
    if (!e) continue;
    const a = endOf(e.from), b = endOf(e.to);
    if (!a || !b || a === b) continue;
    let k = KINDS.indexOf(e.kind);
    if (k < 0) k = 4;
    const key = a.id + '\u0000' + b.id + '\u0000' + k;
    if (seen.has(key)) continue;
    seen.add(key);
    a.lout[k]++; a.nout++; b.lin[k]++; b.nin++;
    a.adj.push({ r: b, k, out: true });
    b.adj.push({ r: a, k, out: false });
    nLinks++;
  }

  // Default order: group, then file, then line. di = place in it (the tie-break of every sort).
  const byDefault = rows.slice().sort(cmpDefault);
  byDefault.forEach((r, i) => { r.di = i; });

  let maxAdd = 0, maxDel = 0, maxIn = 0, maxOut = 0, sumAdd = 0, sumDel = 0;
  const files = new Set();
  for (const r of rows) {
    maxAdd = Math.max(maxAdd, r.add); maxDel = Math.max(maxDel, r.del);
    maxIn = Math.max(maxIn, r.nin); maxOut = Math.max(maxOut, r.nout);
    sumAdd += r.add; sumDel += r.del; files.add(r.file.toLowerCase());
    r.sig = [r.label, r.file, r.line, r.why, r.state, r.stateRaw, r.rev, r.bin, r.add, r.del, r.hunks, r.marks.join(','), r.g.key, r.g.name,
      r.g.color, r.lin.join(','), r.lout.join(',')].join('\u0001');
  }
  return { rows, marks, nLanes: Math.max(1, dirs.length), maxAdd, maxDel, maxIn, maxOut, sumAdd, sumDel, nFiles: files.size, nLinks };
}

export function cmpDefault(a, b) {
  return a.g.rank - b.g.rank || NAT.compare(a.file, b.file) || a.line - b.line || a.idx - b.idx;
}

// Sort keys: numbers (bigger first on the first click) or strings.
export const SORTS = {
  group: { num: false, cmp: (a, b) => a.di - b.di },
  name: { num: false, cmp: (a, b) => NAT.compare(a.file, b.file) || a.line - b.line || NAT.compare(a.label, b.label) },
  lines: { num: true, cmp: (a, b) => (a.add + a.del + (a.bin ? 0.5 : 0)) - (b.add + b.del + (b.bin ? 0.5 : 0)) },
  state: { num: false, cmp: (a, b) => STATE_RANK[a.state] - STATE_RANK[b.state] || (a.stateRaw === b.stateRaw ? 0 : a.stateRaw < b.stateRaw ? -1 : 1) },
  marks: { num: true, cmp: (a, b) => a.marks.length - b.marks.length || (b.marks[0] ?? 99) - (a.marks[0] ?? 99) },
  links: { num: true, cmp: (a, b) => (a.nin + a.nout) - (b.nin + b.nout) || a.nout - b.nout },
  why: { num: false, cmp: (a, b) => (!a.why - !b.why) || NAT.compare(a.why, b.why) },
};

/** Row indices in the given order; ties keep the default order whatever the direction. */
export function sortRows(rows, key, dir) {
  const s = SORTS[key] || SORTS.group;
  const out = rows.map((r, i) => i);
  out.sort((i, j) => {
    const a = rows[i], b = rows[j];
    if (key === 'why') { const e = !a.why - !b.why; if (e) return e; }   // rows without a why stay at the end
    return (s.cmp(a, b) * dir) || a.di - b.di;
  });
  return out;
}
