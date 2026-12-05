// Focus · «Метро»: the change graph -> a schematic transit map (pure data, no DOM).
// Groups are lines, changes of one class/method are stations, shared changes are interchanges.
// Layout: lines joined by shared stations form a block of lanes; stations sit in columns; segments are horizontal
// or 45°. Lines of adjacent lanes that share stations run in parallel through one pill (a corridor); a station shared
// by lanes further apart stands in one column on each, joined by an interchange bar. Blocks and local lines are packed
// into centred shelves toward the panel's aspect; a long single line turns back under itself.

export const GEO = { COL: 58, LANE: 132, TRACK: 9, LW: 6, R: 15, LABEL_MAX: 24 };

export const PALETTE = ['#e5413a', '#2f86e0', '#f2a516', '#21a65b', '#9c5bcf', '#e8618c', '#13a6bd', '#a0703f',
  '#7cb518', '#f06b26', '#5563dc', '#c2367a', '#0f9d8a', '#d4a017'];

const dirOf = (f) => { const s = String(f || ''); const i = s.lastIndexOf('/'); return i > 0 ? s.slice(0, i) : '.'; };
const okColor = (c) => (typeof c === 'string' && /^#[0-9a-f]{3}([0-9a-f]{3})?$/i.test(c) ? c : null);

function fileStateOf(c) {
  if (c.fileState) return c.fileState;
  const h = c.hunks || [];
  return h.length === 1 && h[0].at === 1 && !h[0].del ? 'added' : 'modified';
}

function stateOf(changes) {
  const st = changes.map(fileStateOf);
  if (st.every((s) => s === 'deleted')) return 'deleted';
  if (st.every((s) => s === 'added' || s === 'untracked')) return 'added';
  return 'modified';
}

function labelOf(changes) {
  const ls = [...new Set(changes.map((c) => String(c.label || c.file || c.id)))];
  if (ls.length === 1) return ls[0];
  const pre = ls[0].includes('.') ? ls[0].slice(0, ls[0].indexOf('.') + 1) : '';
  if (pre && ls.every((l) => l.startsWith(pre))) return pre.slice(0, -1) + ': ' + ls.map((l) => l.slice(pre.length)).join(', ');
  return ls.join(', ');
}

/** Builds lines, stations and their positions. Never throws on odd data. */
export function buildMetro(graph, aspect) {
  const { COL, LANE, TRACK } = GEO;
  const nodes = (Array.isArray(graph?.nodes) ? graph.nodes : []).filter((n) => n && n.id != null);
  const edges = Array.isArray(graph?.edges) ? graph.edges : [];
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const order = new Map(nodes.map((n, i) => [n.id, i]));
  const changes = nodes.filter((n) => n.kind === 'change');
  const markColor = new Map((Array.isArray(graph?.marks) ? graph.marks : []).map((m) => [m.name, m.color]));

  // Ancestors (method/class/module) -> their changes; module of every change.
  const under = new Map(), moduleOf = new Map();
  for (const c of changes) {
    let p = c.parent, mod = null;
    for (let guard = 0; p != null && guard < 24; guard++) {
      if (!under.has(p)) under.set(p, []);
      under.get(p).push(c.id);
      const pn = byId.get(p);
      if (!pn) break;
      if (pn.kind === 'module') { mod = pn; break; }
      p = pn.parent;
    }
    moduleOf.set(c.id, mod ? { id: mod.id, label: String(mod.label || mod.id) } : { id: 'dir:' + dirOf(c.file), label: dirOf(c.file) });
  }

  // Lines from groups (only groups with members of their own: an area with nested groups only is no line).
  const lines = [], changeLines = new Map();
  for (const g of nodes) {
    if (g.kind !== 'group') continue;
    const mem = new Set();
    for (const ch of Array.isArray(g.children) ? g.children : []) {
      const n = byId.get(ch);
      if (n && n.kind === 'change') mem.add(ch);
      for (const id of under.get(ch) || []) mem.add(id);
    }
    if (!mem.size) continue;
    const parent = g.parent != null ? byId.get(g.parent) : null;
    const line = {
      id: g.id, local: false, num: lines.length + 1, name: String(g.label || g.id), type: g.type || '', note: g.note || '',
      area: parent && parent.kind === 'group' ? String(parent.label || '') : '',
      color: okColor(g.color) || PALETTE[lines.length % PALETTE.length], stations: [],
    };
    lines.push(line);
    for (const id of mem) { if (!changeLines.has(id)) changeLines.set(id, []); changeLines.get(id).push(line); }
  }

  // Stations: changes of one class/method (same status and revision) on the lines of their groups.
  const stations = new Map();
  for (const c of changes) {
    const pn = c.parent != null ? byId.get(c.parent) : null;
    const host = pn && pn.kind !== 'module' && pn.kind !== 'group' ? c.parent : c.id;
    const key = host + '|' + (c.status || '') + '|' + (c.rev || '');
    let s = stations.get(key);
    if (!s) { s = { key, changes: [], lines: new Set(), order: order.get(c.id), module: moduleOf.get(c.id) }; stations.set(key, s); }
    s.changes.push(c);
    for (const l of changeLines.get(c.id) || []) s.lines.add(l);
  }
  const stList = [...stations.values()].sort((a, b) => a.order - b.order);
  const locals = new Map();
  for (const s of stList) {
    s.id = s.changes[0].id;
    s.file = s.changes[0].file || '';
    s.line = s.changes[0].line || 1;
    s.state = stateOf(s.changes);
    s.status = s.changes[0].status || '';
    s.label = labelOf(s.changes);
    s.mark = markColor.get((s.changes.find((c) => Array.isArray(c.marks) && c.marks.length) || { marks: [] }).marks[0]) || null;
    s.inst = [];
    s.links = [];
    if (!s.lines.size) {
      let l = locals.get(s.module.id);
      if (!l) { l = { id: 'local:' + s.module.id, local: true, num: 0, name: s.module.label, color: null, stations: [] }; locals.set(s.module.id, l); }
      s.lines.add(l);
    }
    for (const l of s.lines) l.stations.push(s);
  }
  const localLines = [...locals.values()].sort((a, b) => b.stations.length - a.stations.length || (a.name < b.name ? -1 : 1));

  // Cross-line links (an edge whose ends sit on no common line); edges within one line are not drawn.
  const stationOf = new Map();
  for (const s of stList) for (const c of s.changes) stationOf.set(c.id, s);
  const endOf = (id) => stationOf.get(id) || (under.get(id) ? stationOf.get(under.get(id)[0]) : null);
  const linkMap = new Map();
  for (const e of edges) {
    const a = endOf(e?.from), b = endOf(e?.to);
    if (!a || !b || a === b) continue;
    if ([...a.lines].some((l) => b.lines.has(l))) continue;
    const kind = ['calls', 'field', 'event', 'inspector'].includes(e.kind) ? e.kind : 'calls';
    const [p, q] = a.order < b.order ? [a, b] : [b, a];
    const k = p.key + '>' + q.key + '>' + kind;
    let L = linkMap.get(k);
    if (!L) { L = { a: p, b: q, kind, n: 0, labels: [] }; linkMap.set(k, L); p.links.push(L); q.links.push(L); }
    L.n++;
    if (e.label || e.via) L.labels.push(String(e.label || e.via));
  }
  const links = [...linkMap.values()];


  // Weights between lines: shared stations count most, links a little.
  const W = new Map(), wk = (a, b) => (a.id < b.id ? a.id + '\n' + b.id : b.id + '\n' + a.id);
  const bump = (a, b, w) => { if (a !== b && !a.local && !b.local) W.set(wk(a, b), (W.get(wk(a, b)) || 0) + w); };
  for (const s of stList) { const ls = [...s.lines]; for (let i = 0; i < ls.length; i++) for (let j = i + 1; j < ls.length; j++) bump(ls[i], ls[j], 4); }
  for (const L of links) for (const la of L.a.lines) for (const lb of L.b.lines) bump(la, lb, 1);

  // Blocks: group lines joined by shared stations keep their lanes together.
  const root = new Map(lines.map((l) => [l, l]));
  const find = (l) => { while (root.get(l) !== l) { root.set(l, root.get(root.get(l))); l = root.get(l); } return l; };
  for (const s of stList) { const ls = [...s.lines].filter((l) => !l.local); for (let i = 1; i < ls.length; i++) root.set(find(ls[i]), find(ls[0])); }
  const blockOf = new Map();
  for (const l of lines) { const r = find(l); if (!blockOf.has(r)) blockOf.set(r, []); blockOf.get(r).push(l); }

  const conns = [];
  const nameW = (l) => (l.local ? Math.min(30, l.name.length) * 6.4
    : Math.max(Math.min(30, l.name.length) * 7.3, [l.type, l.area].filter(Boolean).join(' · ').length * 6.6));
  const labelExt = (s) => Math.min(GEO.LABEL_MAX, s.label.length + (s.changes.length > 1 ? 3 : 0)) * 6.3 * 0.7071 + 12;

  function measure(it) {
    let x0 = Infinity, x1 = -Infinity;
    for (const l of it.lines) {
      for (const p of l.pts) { x0 = Math.min(x0, p.x - 16); x1 = Math.max(x1, p.x + 16); }
      x0 = Math.min(x0, l.start.x - 20 - nameW(l));
    }
    for (const s of it.stations) for (const i of s.inst) x1 = Math.max(x1, i.x + labelExt(s) * 0.8);
    it.x0 = x0;
    it.w = x1 - x0;
    return it;
  }

  // Octilinear polyline of a line through its instances; termini a little beyond the ends.
  function lineGeometry(l) {
    const pts = [], st = l.stations, home = l.y;
    const P = (s) => ({ x: l.at.get(s).inst.x, y: l.at.get(s).y });
    // A line whose end station sits in a corridor comes in from its own lane (and leaves back to it).
    const first = P(st[0]);
    const fy = Math.abs(first.y - home);
    if (fy > 0.5) pts.push({ x: first.x - 16 - fy - 34, y: home }, { x: first.x - 16 - fy, y: home }, { x: first.x - 16, y: first.y });
    else pts.push({ x: first.x - 30, y: first.y });
    pts.push(first);
    for (let i = 1; i < st.length; i++) {
      const a = P(st[i - 1]), b = P(st[i]);
      const ady = Math.abs(b.y - a.y);
      if (ady > 0.5) {
        const free = b.x - a.x - ady;
        const pad = Math.max(0, Math.min(free / 2, 16));
        let xa;
        if (Math.abs(a.y - home) < 0.5 && Math.abs(b.y - home) > 0.5) xa = b.x - pad - ady;
        else if (Math.abs(b.y - home) < 0.5 && Math.abs(a.y - home) > 0.5) xa = a.x + pad;
        else xa = a.x + Math.max(0, free) / 2;
        pts.push({ x: xa, y: a.y }, { x: xa + ady, y: b.y });
      }
      pts.push(b);
    }
    const last = pts[pts.length - 1];
    const ly = Math.abs(last.y - home);
    if (ly > 0.5) pts.push({ x: last.x + 16, y: last.y }, { x: last.x + 16 + ly, y: home }, { x: last.x + 16 + ly + 34, y: home });
    else pts.push({ x: last.x + 30, y: last.y });
    l.pts = pts;
    l.start = pts[0];
    l.end = pts[pts.length - 1];
  }

  function layoutBlock(bl) {
    // Lanes inside the block: the lines that share most stations next to each other.
    const rest = [...bl], order = [];
    while (rest.length) {
      let pick = 0, best = 0;
      const recent = order.slice(-2);
      rest.forEach((l, i) => {
        const w = recent.reduce((sum, r, k) => sum + (W.get(wk(r, l)) || 0) * (k === recent.length - 1 ? 1 : 0.5), 0);
        if (w > best) { best = w; pick = i; }
      });
      order.push(rest.splice(pick, 1)[0]);
    }
    order.forEach((l, i) => { l.sub = i; l.y = i * LANE; l.at = new Map(); l.pos = new Map(l.stations.map((s, k) => [s, k])); });
    const set = new Set();
    for (const l of order) for (const s of l.stations) set.add(s);
    const sts = [...set].sort((a, b) => a.order - b.order);

    // Instances: one per run of adjacent lanes (a corridor pill hosted by the top lane of the run).
    for (const s of sts) {
      s.inst = [];
      const ls = [...s.lines].sort((a, b) => a.sub - b.sub);
      let run = [];
      const flush = () => {
        if (!run.length) return;
        const y0 = run[0].y;
        const inst = { s, lines: run.slice(), y0, y1: y0 + (run.length - 1) * TRACK, x: 0 };
        run.forEach((l, k) => l.at.set(s, { inst, y: y0 + k * TRACK }));
        s.inst.push(inst);
        run = [];
      };
      for (const l of ls) { if (run.length && l.sub !== run[run.length - 1].sub + 1) flush(); run.push(l); }
      flush();
      for (let i = 1; i < s.inst.length; i++) conns.push({ a: s.inst[i - 1], b: s.inst[i], same: true, lines: [...s.inst[i - 1].lines, ...s.inst[i].lines] });
    }

    // A line that leaves a corridor for one to three stations and comes back stays on its parallel track instead
    // (like a local track beside an express): no zigzag. Stations of all lines of that stretch get their own columns.
    const extraPrev = new Map();
    const addPrev = (s, p) => { if (!extraPrev.has(s)) extraPrev.set(s, []); extraPrev.get(s).push(p); };
    for (const l of order) {
      const st = l.stations, ys = st.map((s) => l.at.get(s).y);
      for (let i = 0; i < st.length; i++) {
        if (Math.abs(ys[i] - l.y) < 0.5) continue;
        let j = i + 1;
        while (j < st.length && Math.abs(ys[j] - l.y) < 0.5) j++;
        if (j < st.length && j > i + 1 && j - i - 1 <= 3 && Math.abs(ys[j] - ys[i]) < 0.5) {
          const X = st[i], Y = st[j], pill = l.at.get(X).inst;
          for (let k = i + 1; k < j; k++) {
            const inst = l.at.get(st[k]).inst;
            inst.y0 = inst.y1 = ys[i];
            l.at.get(st[k]).y = ys[i];
            ys[k] = ys[i];
          }
          // The stretch: stations between X and Y of every line of the pill, in station order.
          const span = new Set();
          for (const p of pill.lines) {
            const a = p.pos.get(X), b = p.pos.get(Y);
            if (a == null || b == null) continue;
            for (let k = a + 1; k < b; k++) span.add(p.stations[k]);
          }
          const seq = [X, ...[...span].sort((u, v) => u.order - v.order), Y];
          for (let k = 1; k < seq.length; k++) addPrev(seq[k], seq[k - 1]);
        }
        i = j - 1;
      }
    }

    // Columns: along every line col(next) >= col(prev) + room for its jog; one pass in station order.
    const col = new Map(), minCol = new Map();
    const pass = () => {
      for (const s of sts) {
        let c = minCol.get(s) ?? 0;
        for (const l of s.lines) {
          const i = l.pos.get(s);
          if (i > 0) {
            const p = l.stations[i - 1];
            const dy = Math.abs(l.at.get(s).y - l.at.get(p).y);
            c = Math.max(c, col.get(p) + Math.max(1, Math.ceil((dy + 0.75 * COL) / COL)));
          }
        }
        for (const p of extraPrev.get(s) || []) if (col.has(p)) c = Math.max(c, col.get(p) + 1);
        col.set(s, c);
      }
    };
    pass();
    // Stations joined by a link across lines of the block: one column when that costs little.
    let moved = false;
    for (const s of sts) for (const L of s.links) {
      if (L.a !== s || !col.has(L.b)) continue;
      const ca = col.get(L.a), cb = col.get(L.b);
      if (ca !== cb && Math.abs(ca - cb) <= 2) { minCol.set(ca < cb ? L.a : L.b, Math.max(ca, cb)); moved = true; }
    }
    if (moved) pass();
    for (const s of sts) for (const inst of s.inst) inst.x = col.get(s) * COL;
    for (const l of order) lineGeometry(l);
    return measure({ lines: order, stations: sts, lanes: order.length, group: true });
  }

  function layoutStraight(l, group) {
    l.y = 0; l.at = new Map(); l.snake = false;
    l.stations.forEach((s, k) => { const inst = { s, lines: [l], y0: 0, y1: 0, x: k * COL }; s.inst = [inst]; l.at.set(s, { inst, y: 0 }); });
    lineGeometry(l);
    return measure({ lines: [l], stations: l.stations, lanes: 1, group });
  }

  // A long single line turns back under itself (a hairpin on the right).
  function layoutSnake(l, group) {
    const st = l.stations, n = st.length, a = Math.ceil(n / 2), H = LANE;
    l.y = 0; l.at = new Map(); l.snake = true;
    st.forEach((s, k) => {
      const row = k < a ? 0 : 1, c = row ? a - 1 - (k - a) : k;
      const inst = { s, lines: [l], y0: row * H, y1: row * H, x: c * COL };
      s.inst = [inst];
      l.at.set(s, { inst, y: row * H });
    });
    const xe = (a - 1) * COL;
    const pts = [{ x: -30, y: 0 }];
    for (let k = 0; k < a; k++) pts.push({ x: k * COL, y: 0 });
    pts.push({ x: xe + 18, y: 0 }, { x: xe + 58, y: 40 }, { x: xe + 58, y: H - 40 }, { x: xe + 18, y: H });
    for (let k = a; k < n; k++) pts.push({ x: (a - 1 - (k - a)) * COL, y: H });
    pts.push({ x: (a - 1 - (n - 1 - a)) * COL - 30, y: H });
    l.pts = pts;
    l.start = pts[0];
    l.end = pts[pts.length - 1];
    return measure({ lines: [l], stations: st, lanes: 2, group });
  }

  const groupItems = [...blockOf.values()].map((bl) => (bl.length === 1 ? layoutStraight(bl[0], true) : layoutBlock(bl)));
  const localItems = localLines.map((l) => layoutStraight(l, false));

  // Target width: the panel's aspect over the total area; long single lines snake to fit it.
  const GAPX = 40;
  const all = [...groupItems, ...localItems];
  const area = all.reduce((sum, it) => sum + (it.w + GAPX) * it.lanes * LANE, 0);
  let T = Math.sqrt(Math.max(0.6, Math.min(3, aspect || 1.5)) * area);
  const snake = (list) => list.map((it) => (it.lines.length === 1 && it.stations.length >= 8 && it.w > T * 1.02 ? layoutSnake(it.lines[0], it.group) : it));
  const gItems = snake(groupItems);
  const lItems = snake(localItems).sort((a, b) => b.w * b.lanes - a.w * a.lanes);
  T = Math.max(T, 520, ...gItems.map((it) => it.w), ...lItems.map((it) => it.w));

  // Shelves: first fit, every shelf centred; a lower item sits in the middle of a taller shelf.
  function shift(it, dx, dy) {
    for (const s of it.stations) for (const i of s.inst) { i.x += dx; i.y0 += dy; i.y1 += dy; }
    for (const l of it.lines) { for (const p of l.pts) { p.x += dx; p.y += dy; } l.y += dy; }
  }
  function pack(list, top) {
    const shelves = [];
    for (const it of list) {
      let sh = shelves.find((x) => x.used + GAPX + it.w <= T);
      if (!sh) { sh = { items: [], used: -GAPX, lanes: 0 }; shelves.push(sh); }
      it.sx = sh.used + GAPX;
      sh.used += GAPX + it.w;
      sh.lanes = Math.max(sh.lanes, it.lanes);
      sh.items.push(it);
    }
    let lane = 0;
    for (const sh of shelves) {
      for (const it of sh.items) shift(it, it.sx - sh.used / 2 - it.x0, top + (lane + (sh.lanes - it.lanes) / 2) * LANE);
      lane += sh.lanes;
    }
    return lane;
  }
  const groupLanes = pack(gItems, 0);
  const localTop = groupLanes ? groupLanes * LANE + LANE * 0.55 : 0;
  pack(lItems, localTop);
  gItems.forEach((it, k) => { for (const s of it.stations) s.block = k; });

  // Numbers in reading order: top to bottom, left to right.
  const groupLines = [...lines].sort((a, b) => a.start.y - b.start.y || a.start.x - b.start.x);
  groupLines.forEach((l, i) => { l.num = i + 1; });
  const allLines = [...groupLines, ...localLines];

  // Links: the closest pair of instances; next to each other in one column of a block = an interchange bar.
  for (const L of links) {
    let best = null;
    for (const ia of L.a.inst) for (const ib of L.b.inst) {
      const d = Math.hypot(ia.x - ib.x, (ia.y0 + ia.y1) / 2 - (ib.y0 + ib.y1) / 2);
      if (!best || d < best.d) best = { d, ia, ib };
    }
    L.ia = best.ia; L.ib = best.ib;
    const upper = best.ia.y0 <= best.ib.y0 ? best.ia : best.ib, lower = upper === best.ia ? best.ib : best.ia;
    L.bar = (L.kind === 'calls' || L.kind === 'field') && L.a.block != null && L.a.block === L.b.block &&
      Math.abs(best.ia.x - best.ib.x) < 1 && lower.y0 - upper.y1 <= LANE + 2;
    if (L.bar) conns.push({ a: upper, b: lower, same: false, link: L, lines: [...upper.lines, ...lower.lines] });
  }
  for (const s of stList) {
    s.interchange = s.inst.length > 1 || s.inst.some((i) => i.lines.length > 1) || s.links.some((L) => L.bar);
  }

  // Bounds (with room for the 45° labels above and the names left of the line starts).
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const l of allLines) {
    for (const p of l.pts) { x0 = Math.min(x0, p.x - 20); x1 = Math.max(x1, p.x + 20); y0 = Math.min(y0, p.y - 20); y1 = Math.max(y1, p.y + 34); }
    x0 = Math.min(x0, l.start.x - 22 - nameW(l));
  }
  for (const s of stList) for (const i of s.inst) {
    const len = labelExt(s) + 18;
    x1 = Math.max(x1, i.x + len); y0 = Math.min(y0, i.y0 - len);
  }
  const bbox = isFinite(x0) ? { x: x0, y: y0, w: x1 - x0, h: y1 - y0 } : { x: -100, y: -100, w: 200, h: 200 };

  return { lines: allLines, groupLines, localLines, stations: stList, links, conns, bbox, empty: !stList.length,
    localTop: localLines.length && groupLines.length ? localTop : null };
}

/** SVG path of a polyline with rounded corners. */
export function roundPath(pts, r) {
  if (!pts.length) return '';
  const f = (v) => Math.round(v * 10) / 10;
  let d = `M${f(pts[0].x)} ${f(pts[0].y)}`;
  for (let i = 1; i < pts.length - 1; i++) {
    const p = pts[i], a = pts[i - 1], b = pts[i + 1];
    const ax = a.x - p.x, ay = a.y - p.y, bx = b.x - p.x, by = b.y - p.y;
    const la = Math.hypot(ax, ay), lb = Math.hypot(bx, by);
    if (la < 0.01 || lb < 0.01) continue;
    if (Math.abs(ax * by - ay * bx) < 0.01 * la * lb) { d += ` L${f(p.x)} ${f(p.y)}`; continue; }
    const k = Math.min(r, la / 2, lb / 2);
    d += ` L${f(p.x + ax / la * k)} ${f(p.y + ay / la * k)} Q${f(p.x)} ${f(p.y)} ${f(p.x + bx / lb * k)} ${f(p.y + by / lb * k)}`;
  }
  const z = pts[pts.length - 1];
  return d + ` L${f(z.x)} ${f(z.y)}`;
}

/** Octilinear route of a transfer passage between two points. */
export function linkPts(a, b) {
  const dx = b.x - a.x, dy = b.y - a.y, sx = Math.sign(dx) || 1, sy = Math.sign(dy) || 1;
  const adx = Math.abs(dx), ady = Math.abs(dy);
  if (ady < 1) return [a, { x: a.x + sx * 22, y: a.y + 22 }, { x: b.x - sx * 22, y: b.y + 22 }, b];
  if (adx < 1) return [a, b];
  if (ady >= adx) {
    const v = (ady - adx) / 2;
    return [a, { x: a.x, y: a.y + sy * v }, { x: b.x, y: b.y - sy * v }, b];
  }
  const h = ady / 2;
  return [a, { x: a.x + sx * h, y: a.y + sy * h }, { x: b.x - sx * h, y: b.y - sy * h }, b];
}
