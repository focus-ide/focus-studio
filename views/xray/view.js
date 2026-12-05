// Focus view "X-ray" (Рентген): the whole branch on one screen, SeeSoft style (Eick 1992). See README.md.
// Every changed file is a column of thin stripes, one per source line (indent and length kept); changed lines glow.
// One canvas, drawn only on a change or an interaction: no loop at rest. Files are read lazily through studio.readFile.

const GROUP_COLORS = ['#8b7bff', '#3fd6ea', '#ff9f5a', '#36d97f', '#ff74b8', '#4f8dff', '#ffd25a', '#c9a36b', '#b18cff', '#5ee0c0'];
const FOLDER_COLOR = '#8f9ac8';
const BIN_EXT = new Set(('png jpg jpeg gif webp bmp tga psd tif tiff ico icns exr hdr dds ktx ktx2 fbx blend max wav mp3 ogg flac aif aiff ' +
  'mp4 mov webm avi mkv ttf otf woff woff2 eot zip 7z rar gz tgz bz2 xz dll exe so dylib pdb lib a o obj_ bin dat unitypackage ' +
  'pdf psb sketch fig glb gltf_ jar class pyc wasm').split(' '));

// Geometry (CSS px at zoom 1).
const PAD = 12, HEAD_H = 30, NAME_H = 14, ITEM_GAP = 5, SHELF_GAP = 12, SEC_GAP = 22;
const MIN_BODY = 6, TILE_H = 22, S_MIN = 0.02, S_MAX = 3, MAX_K = 8, CHARS = 96;
const MAX_LINES = 40000, MAX_TEXT = 6e6, READERS = 4, LINE_MAX_PX = 18;
const colWOf = (s) => Math.max(18, Math.min(112, Math.round(16 + 34 * s)));
const colGapOf = (w) => Math.max(5, Math.round(w * 0.22));
// Variations (view.json "variants"): Columns (the whole files), Mosaic (a treemap, each file's lines wrapped into its
// tile), Changed only (columns of the changed places with a few lines around them, the rest folded).
const VARIANTS = ['columns', 'mosaic', 'compact'];
// Changed only: CTX lines around a change; a gap of up to MERGE lines is shown, a longer one folds into a separator of
// SEP_H px (at any zoom); a run longer than SEG_CAP rows keeps its SEG_HEAD first and SEG_TAIL last rows.
const CTX = 4, MERGE = 2, SEG_CAP = 48, SEG_HEAD = 36, SEG_TAIL = 8, SEP_H = 11;
// Mosaic: gap between regions, header bands of a top region / a region inside one, the file name band, the stripe
// proportion aimed at (sub-column width / line height), the tallest line of a short file.
const M_GAP = 4, M_HEAD = 19, M_SUB = 17, M_NAME = 14, M_RATIO = 46, M_LS_CAP = 6;
const TEXT_LZ = 6.5; // Mosaic and Changed only: from this line height (px) on, stripes give way to the code text

let cssDone = false;
const CSS = `
.xr-root{position:absolute;inset:0;isolation:isolate;display:flex;flex-direction:column;overflow:hidden;user-select:none;-webkit-user-select:none;
 color:var(--view-text,#dfe4ff);font:12px/1.35 var(--font-ui,"Segoe UI",system-ui,sans-serif)}
.xr-root::before{content:"";position:absolute;inset:0;z-index:-1;pointer-events:none;opacity:var(--glass-view,1);background:var(--view-bg,#0d1230)}
.xr-head{flex:0 0 auto;height:30px;display:flex;align-items:center;gap:14px;padding:0 12px;white-space:nowrap;overflow:hidden;
 background:var(--view-head-bg,transparent);border-bottom:1px solid var(--view-line,rgba(140,150,255,.14))}
.xr-title{color:var(--view-title,#fff);font-weight:600;font-size:12.5px;overflow:hidden;text-overflow:ellipsis;min-width:40px;max-width:45%;flex:0 0 auto}
.xr-stats{color:var(--view-sub,#9aa3c7);flex:0 0 auto}
.xr-stats .a{color:var(--view-diff-add,#4ddc7c)}.xr-stats .d{color:var(--view-diff-del,#ff6464)}
.xr-read{color:var(--view-sub,#9aa3c7);opacity:.8;flex:0 0 auto}
.xr-legend{margin-left:auto;display:flex;flex-wrap:wrap;column-gap:11px;row-gap:20px;height:16px;align-items:center;align-content:flex-start;
 color:var(--view-sub,#9aa3c7);font-size:11px;flex:0 1 auto;overflow:hidden;min-width:0}
.xr-legend span{display:inline-flex;align-items:center;gap:5px;flex:0 0 auto;height:16px}
.xr-legend i{display:inline-block;width:12px;height:4px;border-radius:2px}
.xr-legend i.t{width:9px;height:2px;border-radius:1px}
.xr-legend i.m{width:3px;height:10px;border-radius:1px}
.xr-legend b.f{font-weight:700;letter-spacing:1px;opacity:.8}
.xr-hint{color:var(--view-sub,#9aa3c7);opacity:.6;font-size:11px;overflow:hidden;text-overflow:ellipsis;flex:0 1000 auto;min-width:0}
.xr-body{position:relative;flex:1 1 auto;min-height:0}
.xr-cv{position:absolute;inset:0;width:100%;height:100%;display:block;touch-action:none}
.xr-body.drag .xr-cv{cursor:grabbing}
.xr-empty{position:absolute;inset:0;display:none;flex-direction:column;align-items:center;justify-content:center;gap:8px;padding:24px;text-align:center}
.xr-empty b{color:var(--view-title,#fff);font-size:15px;font-weight:600}
.xr-empty span{color:var(--view-sub,#9aa3c7);max-width:360px}
.xr-empty .xr-ghost{display:flex;gap:7px;align-items:flex-start;margin-bottom:10px;opacity:.5}
.xr-empty .xr-ghost i{display:block;width:16px;border-radius:2px;background:repeating-linear-gradient(180deg,var(--view-sub,#9aa3c7) 0 1px,transparent 1px 4px);opacity:.55}
.xr-tip{position:absolute;left:0;top:0;display:none;pointer-events:none;z-index:5;min-width:260px;max-width:min(560px,80%);overflow:hidden;
 background:var(--view-pop-bg,rgba(18,22,46,.98));border:1px solid var(--view-line,rgba(140,150,255,.2));border-radius:9px;
 box-shadow:0 12px 34px rgba(0,0,0,.38);color:var(--view-text,#dfe4ff)}
.xr-th{display:flex;align-items:baseline;gap:6px;padding:7px 10px 3px;white-space:nowrap;overflow:hidden}
.xr-th i{flex:0 0 auto;width:7px;height:7px;border-radius:2px;align-self:center}
.xr-th b{color:var(--view-title,#fff);font-weight:600}
.xr-th .dir{color:var(--view-sub,#9aa3c7);overflow:hidden;text-overflow:ellipsis;min-width:0;flex:0 1 auto}
.xr-th .ln{margin-left:auto;padding-left:10px;color:var(--view-sub,#9aa3c7);flex:0 0 auto}
.xr-tl{padding:2px 10px 0;color:var(--view-title,#fff);font-weight:600;display:flex;gap:6px;align-items:center;flex-wrap:wrap}
.xr-tl .bd{font-size:10px;font-weight:600;padding:0 5px;border-radius:4px;border:1px solid var(--view-line,rgba(140,150,255,.3));color:var(--view-sub,#9aa3c7)}
.xr-tl .mk{font-size:10px;font-weight:600;padding:0 5px;border-radius:4px;color:#10131c}
.xr-tw{padding:2px 10px 6px;color:var(--view-card-why,var(--view-sub,#9aa3c7))}
.xr-tn{padding:0 10px 7px;color:var(--view-sub,#9aa3c7);font-size:11px}
.xr-tn .a{color:var(--view-diff-add,#4ddc7c)}.xr-tn .d{color:var(--view-diff-del,#ff6464)}
.xr-code{font:11px/1.55 var(--font-mono,Consolas,monospace);background:var(--view-code-bg,#1e1e1e);border-top:1px solid var(--view-code-border,var(--view-line,rgba(140,150,255,.14)));padding:4px 0;tab-size:4}
.xr-row{display:flex;white-space:pre;color:var(--view-text,#dfe4ff)}
.xr-row .n{flex:0 0 46px;text-align:right;padding-right:6px;color:var(--view-sub,#9aa3c7);opacity:.65}
.xr-row .s{flex:0 0 14px;text-align:center;opacity:.9}
.xr-row .c{flex:1 1 auto;overflow:hidden;text-overflow:ellipsis;padding-right:10px}
.xr-row.add{background:var(--view-diff-add-bg,rgba(46,190,90,.22));box-shadow:inset 3px 0 0 var(--view-diff-add,#4ddc7c)}
.xr-row.add .s{color:var(--view-diff-add,#4ddc7c)}
.xr-row.mod{background:color-mix(in srgb,var(--view-st-mod,#f2c230) 17%,transparent);box-shadow:inset 3px 0 0 var(--view-st-mod,#f2c230)}
.xr-row.mod .s{color:var(--view-st-mod,#f2c230)}
.xr-row.del{background:var(--view-diff-del-bg,rgba(235,64,64,.22));box-shadow:inset 3px 0 0 var(--view-diff-del,#ff6464)}
.xr-row.del .s,.xr-row.del .c{color:var(--view-diff-del,#ff6464)}
.xr-row.cur .n{opacity:1;color:var(--view-title,#fff);font-weight:700}
.xr-row.cur{outline:1px solid color-mix(in srgb,var(--view-title,#fff) 45%,transparent);outline-offset:-1px}
.xr-row.more .c{color:var(--view-sub,#9aa3c7);font-style:italic}
`;

// ---- data helpers (format: views/change-map-3d/FORMAT.md) ----
const norm = (p) => String(p || '').replace(/\\/g, '/').replace(/^\.\//, '').toLowerCase();
const extOf = (p) => ((String(p).match(/\.([a-z0-9]+)$/i) || [])[1] || '').toLowerCase();
const baseOf = (p) => String(p).slice(String(p).replace(/\\/g, '/').lastIndexOf('/') + 1);
const dirOf = (p) => { const s = String(p).replace(/\\/g, '/'); const i = s.lastIndexOf('/'); return i > 0 ? s.slice(0, i) : '.'; };
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

function diffOf(d) {
  const D = d.diffs || {};
  if (d.hunks && d.hunks.length) return { hunks: d.hunks, rev: d.rev };
  for (const s of ['unstaged', 'staged', 'branch']) if (D[s]) return { hunks: D[s].hunks || [], rev: D[s].rev };
  return { hunks: [], rev: d.rev };
}
function fileStateOf(d, df) {
  const fs = d.fileState;
  if (fs === 'added' || fs === 'untracked' || fs === 'new') return 'new';
  if (fs === 'deleted') return 'del';
  if (fs === 'modified') return 'mod';
  const h = df.hunks;
  if (h.length === 1 && h[0].at === 1 && (h[0].add || 0) > 0 && !(h[0].del && h[0].del.length)) return 'new';
  if (!h.length && d.snippet && d.snippet.length && d.snippet.every((r) => r.op === '+')) return 'new';
  return 'mod';
}
const splitLines = (t) => { let s = String(t).replace(/\r\n?/g, '\n'); if (s.endsWith('\n')) s = s.slice(0, -1); return s.split('\n'); };

/** Text → line silhouette: indent and visible length per line (chars, tabs = 4), plus the lines for the magnifier. */
function silhouette(lines) {
  if (lines.length > MAX_LINES) lines = lines.slice(0, MAX_LINES);
  const n = lines.length, ind = new Uint8Array(n), len = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    const L = lines[i];
    let k = 0, col = 0;
    for (; k < L.length; k++) { const c = L.charCodeAt(k); if (c === 32) col++; else if (c === 9) col += 4 - (col % 4); else break; }
    let e = L.length;
    while (e > k && L.charCodeAt(e - 1) <= 32) e--;
    ind[i] = Math.min(col, 255);
    len[i] = e > k ? Math.min(e - k, 255) : 0;
  }
  return { n, ind, len, lines };
}
/** One line's indent and visible length (as in silhouette). */
function indLen(L) {
  let k = 0, col = 0;
  for (; k < L.length; k++) { const c = L.charCodeAt(k); if (c === 32) col++; else if (c === 9) col += 4 - (col % 4); else break; }
  let e = L.length;
  while (e > k && L.charCodeAt(e - 1) <= 32) e--;
  return [Math.min(col, 255), e > k ? Math.min(e - k, 255) : 0];
}

/** Squarified treemap (Bruls, Huizing, van Wijk 2000) in the given order, so the same files land in the same places:
 *  items [{ w: weight }] get r = { x, y, w, h } filling the rectangle. */
function squarify(items, x, y, w, h) {
  let tot = 0;
  for (const it of items) tot += it.w;
  if (!items.length) return;
  if (!(tot > 0) || w <= 0 || h <= 0) { for (const it of items) it.r = { x, y, w: Math.max(0, w), h: 0 }; return; }
  const k = (w * h) / tot;
  let i = 0;
  while (i < items.length) {
    const side = Math.max(1e-6, Math.min(w, h));
    let sum = 0, mx = 0, mn = Infinity, worst = Infinity, j = i;
    while (j < items.length) {
      const a = Math.max(items[j].w * k, 1e-9), s2 = sum + a, mx2 = Math.max(mx, a), mn2 = Math.min(mn, a);
      const wr = Math.max((side * side * mx2) / (s2 * s2), (s2 * s2) / (side * side * mn2));
      if (j > i && wr > worst) break;
      sum = s2; mx = mx2; mn = mn2; worst = wr; j++;
    }
    if (j < items.length && items.length - j <= 3) { // the few items left would fill the rest as a thin strip: join this row?
      let rest = 0, rmx = 0, rmn = Infinity;
      for (let q = j; q < items.length; q++) { const a = Math.max(items[q].w * k, 1e-9); rest += a; rmx = Math.max(rmx, a); rmn = Math.min(rmn, a); }
      const t1 = sum / side, L2 = Math.max(w >= h ? w - t1 : w, w >= h ? h : h - t1, 1e-6);
      const strip = (L2 * L2) / rmn, s2 = sum + rest, mx2 = Math.max(mx, rmx), mn2 = Math.min(mn, rmn);
      const joined = Math.max((side * side * mx2) / (s2 * s2), (s2 * s2) / (side * side * mn2));
      if (joined < Math.max(worst, strip)) { sum = s2; j = items.length; }
    }
    const thick = sum / side;
    if (w >= h) { // a strip down the left side
      let yy = y;
      for (let q = i; q < j; q++) { const hh = Math.max(items[q].w * k, 1e-9) / thick; items[q].r = { x, y: yy, w: thick, h: hh }; yy += hh; }
      x += thick; w -= thick;
    } else { // a strip along the top
      let xx = x;
      for (let q = i; q < j; q++) { const ww = Math.max(items[q].w * k, 1e-9) / thick; items[q].r = { x: xx, y, w: ww, h: thick }; xx += ww; }
      y += thick; h -= thick;
    }
    i = j;
  }
}
/** Ordered split layout: the items cut in two side by side along the longer side, recursively (keeps the order too).
 *  The cut is where both parts can still become square tiles: a part of m items is fine up to an aspect of about m. */
function splitLayout(items, x, y, w, h) {
  const n = items.length;
  if (!n) return;
  if (n === 1) { items[0].r = { x, y, w, h }; return; }
  let tot = 0;
  for (const it of items) tot += it.w;
  const long = Math.max(w, h), short = Math.max(1e-6, Math.min(w, h));
  const pen = (len, m) => { const q = Math.log(Math.max(1, Math.max(len / short, short / Math.max(len, 1e-6)) / m)); return q * q; };
  let acc = 0, k = 1, best = Infinity, a = 0;
  for (let i = 0; i < n - 1; i++) {
    acc += items[i].w;
    const f = tot > 0 ? acc / tot : (i + 1) / n;
    const s = pen(long * f, i + 1) + pen(long * (1 - f), n - i - 1) + 0.15 * Math.abs(f - 0.5);
    if (s < best) { best = s; k = i + 1; a = acc; }
  }
  const f = tot > 0 ? a / tot : k / n;
  if (w >= h) { splitLayout(items.slice(0, k), x, y, w * f, h); splitLayout(items.slice(k), x + w * f, y, w * (1 - f), h); }
  else { splitLayout(items.slice(0, k), x, y, w, h * f); splitLayout(items.slice(k), x, y + h * f, w, h * (1 - f)); }
}
/** Treemap in the given order: squarified, unless the split layout gives squarer tiles (ordered squarify can leave a
 *  thin strip for the last items). Every tile counts the same, thin ones are punished hardest. */
function treemap(items, x, y, w, h) {
  squarify(items, x, y, w, h);
  if (items.length < 3) return;
  const score = () => {
    let s = 0;
    for (const it of items) { const r = it.r, q = Math.log(Math.max(r.w, 1e-3) / Math.max(r.h, 1e-3)); s += q * q; }
    return s;
  };
  const sq = score(), keep = items.map((it) => it.r);
  splitLayout(items, x, y, w, h);
  if (score() >= sq) items.forEach((it, i) => { it.r = keep[i]; });
}
/** Treemap that keeps small items from becoming slivers: with the order fixed, a small item next to a huge one can
 *  only get a thin strip, so a small one (under a tenth of the weight) thinner than 1:4 is given more weight and the
 *  map is laid again (up to three times). Area stays by lines for everything else. */
function fitTreemap(items, x, y, w, h) {
  const tot = items.reduce((t, it) => t + it.w, 0);
  for (let pass = 0; pass < 4; pass++) {
    treemap(items, x, y, w, h);
    if (pass === 3 || items.length < 2) return;
    let bad = false;
    for (const it of items) {
      const a = Math.max(it.r.w, 1e-6), b = Math.max(it.r.h, 1e-6), asp = a > b ? a / b : b / a;
      if (asp > 4 && it.w < tot * 0.1) { it.w *= Math.min(asp / 2.5, 4); bad = true; }
    }
    if (!bad) return;
  }
}
const inset = (r, d) => ({ x: r.x + d, y: r.y + d, w: Math.max(0, r.w - 2 * d), h: Math.max(0, r.h - 2 * d) });

/** Graph → files grouped into sections (meaning groups first, then folders for files outside groups). */
function buildModel(graph, T) {
  const nodes = (graph && Array.isArray(graph.nodes)) ? graph.nodes : [];
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const markColor = new Map(((graph && graph.marks) || []).map((m) => [m.name, m.color]));
  const changes = nodes.filter((n) => n && n.kind === 'change' && n.file);

  // Groups: color as on the change map (own color, else palette by order), depth by parent.
  const G = new Map();
  let ci = 0;
  for (const g of nodes) {
    if (!g || g.kind !== 'group') continue;
    G.set(g.id, { id: g.id, label: g.label || '', type: g.type || '', note: g.note || '', parent: g.parent, children: g.children || [],
      color: /^#[0-9a-f]{3,8}$/i.test(g.color || '') ? g.color : GROUP_COLORS[ci++ % GROUP_COLORS.length], depth: 0, order: G.size, members: new Set() });
  }
  for (const g of G.values()) { let p = g.parent, d = 0; while (p && G.has(p) && d < 8) { d++; p = G.get(p).parent; } g.depth = d; }
  const under = new Map(); // class / method / module id → its change ids
  for (const c of changes) {
    let p = c.parent, guard = 0;
    while (p && guard++ < 16) { if (!under.has(p)) under.set(p, []); under.get(p).push(c.id); p = byId.get(p)?.parent; }
  }
  for (const g of G.values()) for (const id of g.children) {
    const n = byId.get(id);
    if (!n) continue;
    if (n.kind === 'change') g.members.add(id); else for (const cid of under.get(id) || []) g.members.add(cid);
  }

  // Files: one column per path; hunks of all its changes together.
  const files = new Map();
  for (const c of changes) {
    const key = norm(c.file);
    let f = files.get(key);
    if (!f) files.set(key, f = { key, path: String(c.file).replace(/\\/g, '/'), changes: [], hunks: [], ranges: [], snippets: [], state: null, binary: false, rev: undefined, baseRev: undefined, add: 0, del: 0 });
    f.changes.push(c);
    const df = diffOf(c), kind = c.status === 'past' || c.status === 'proposed' ? c.status : '';
    const mark = (c.marks && c.marks.length && markColor.get(c.marks[0])) || null;
    for (const h of df.hunks) {
      const delLines = h.del ? splitLines(h.del) : [];
      const at = Math.max(1, Math.floor(Number(h.at) || 1)), add = Math.max(0, Math.floor(Number(h.add) || 0));
      f.hunks.push({ at, add, delLines, mod: Math.min(add, delLines.length), change: c, kind, mark });
      if (!kind) { f.add += add; f.del += delLines.length; }
    }
    if (Array.isArray(c.range) && c.range.length === 2) f.ranges.push({ from: Math.max(1, c.range[0] | 0), to: Math.max(1, c.range[1] | 0), change: c });
    if (Array.isArray(c.snippet) && c.snippet.length) f.snippets.push({ rows: c.snippet, change: c, kind });
    if (c.binary) f.binary = true;
    if (c.baseRev) f.baseRev = c.baseRev;
    if (f.rev === undefined && c.status !== 'past') f.rev = df.rev;
    if (c.status !== 'code' && c.status !== 'past') {
      const s = fileStateOf(c, df);
      if (s === 'del' || !f.state || (f.state === 'mod' && s === 'new' && f.changes.length === 1)) f.state = s;
    }
  }
  for (const f of files.values()) {
    if (!f.state) f.state = f.changes.some((c) => c.status === 'past') ? 'mod' : 'code';
    if (BIN_EXT.has(extOf(f.path))) f.binary = true;
    f.hunks.sort((a, b) => a.at - b.at);
    // The deepest group that holds one of its changes (nested groups win over their area).
    let best = null;
    for (const c of f.changes) for (const g of G.values()) if (g.members.has(c.id) && (!best || g.depth > best.depth)) best = g;
    f.group = best;
  }

  // Sections: groups in tree order, then folders.
  const secs = [];
  const secOf = new Map();
  const rootOrder = (g) => { let r = g, d = 0; while (r.parent && G.has(r.parent) && d++ < 8) r = G.get(r.parent); return r.order; };
  const gl = [...G.values()].sort((a, b) => rootOrder(a) - rootOrder(b) || a.depth - b.depth || a.order - b.order);
  for (const g of gl) {
    const outer = g.parent && G.has(g.parent) ? G.get(g.parent).label : '';
    let r = g, d = 0; // the root group: Mosaic draws its sections inside one region
    while (r.parent && G.has(r.parent) && d++ < 8) r = G.get(r.parent);
    secOf.set(g.id, { id: 'g:' + g.id, label: g.label, outer, type: [g.type, g.note].filter(Boolean).join(' · '), color: g.color, files: [],
      root: 'g:' + r.id, rootLabel: r.label, rootType: [r.type, r.note].filter(Boolean).join(' · '), rootColor: r.color });
  }
  const dirs = new Map();
  for (const f of files.values()) {
    if (f.group) { secOf.get(f.group.id).files.push(f); continue; }
    const d = dirOf(f.path);
    if (!dirs.has(d)) dirs.set(d, { id: 'd:' + d, label: d, outer: '', type: T('xray.folder'), color: FOLDER_COLOR, files: [], folder: true, root: 'd:' + d });
    dirs.get(d).files.push(f);
  }
  for (const g of gl) { const s = secOf.get(g.id); if (s.files.length) secs.push(s); }
  for (const d of [...dirs.keys()].sort()) secs.push(dirs.get(d));
  for (const s of secs) {
    s.files.sort((a, b) => a.path.localeCompare(b.path));
    s.add = s.files.reduce((t, f) => t + f.add, 0);
    s.del = s.files.reduce((t, f) => t + f.del, 0);
    for (const f of s.files) f.sec = s;
  }
  const all = [...files.values()];
  return { files, secs, all, marks: (graph && graph.marks) || [], title: (graph && graph.title) || '', subtitle: (graph && graph.subtitle) || '',
    add: all.reduce((t, f) => t + f.add, 0), del: all.reduce((t, f) => t + f.del, 0) };
}

export function render(el, graph, studio) {
  // UI strings: studio.t serves our strings.json.
  const T = (k, vars) => (typeof studio.t === 'function' ? studio.t(k, vars) ?? k : k);
  let dead = false;

  if (!cssDone || !document.getElementById('xr-style')) {
    const st = document.createElement('style');
    st.id = 'xr-style';
    st.textContent = CSS;
    document.head.appendChild(st);
    cssDone = true;
  }

  const root = document.createElement('div');
  root.className = 'xr-root';
  root.innerHTML = `<div class="xr-head"><span class="xr-title"></span><span class="xr-stats"></span><span class="xr-read"></span>
    <span class="xr-legend"></span><span class="xr-hint"></span></div>
    <div class="xr-body"><canvas class="xr-cv"></canvas><div class="xr-empty"></div><div class="xr-tip"></div></div>`;
  el.appendChild(root);
  const $ = (s) => root.querySelector(s);
  const body = $('.xr-body'), cv = $('.xr-cv'), tip = $('.xr-tip'), empty = $('.xr-empty');
  const ctx = cv.getContext('2d');

  // ---- state ----
  let model = buildModel(graph, T);
  const cache = new Map(); // file key + rev → { status: pending|ok|fail|binary, sil }
  const queue = [];
  let active = 0, readAll = 0, readDone = 0;
  let L = null; // layout
  let zy = 1, panX = 0, panY = 0;
  let W = 0, H = 0, dpr = 1;
  let raf = 0, relayTimer = 0, holdTimer = 0, hold = true;
  let hover = null, sel = null, flash = null, mouse = null, drag = null;
  let C = {};
  const fitCache = new Map(), charW = new Map();
  const pickMode = (id) => (VARIANTS.includes(id) ? id : 'columns');
  let mode = pickMode(typeof studio.variant === 'function' ? studio.variant() : undefined);
  let zx = 1; // horizontal zoom of the columns layout: 1 in Columns (only the lines zoom), = zy in Changed only

  // ---- theme ----
  const probe = document.createElement('canvas').getContext('2d');
  function rgb(c) {
    probe.fillStyle = '#000'; probe.fillStyle = c;
    const v = probe.fillStyle;
    if (v[0] === '#') return [parseInt(v.slice(1, 3), 16), parseInt(v.slice(3, 5), 16), parseInt(v.slice(5, 7), 16)];
    const m = v.match(/[\d.]+/g) || [0, 0, 0];
    return [+m[0], +m[1], +m[2]];
  }
  function readTheme() {
    const cs = getComputedStyle(root);
    const v = (n, d) => (cs.getPropertyValue(n) || '').trim() || d;
    C = {
      text: v('--view-text', '#dfe4ff'), title: v('--view-title', '#ffffff'), sub: v('--view-sub', '#9aa3c7'), line: v('--view-line', 'rgba(140,150,255,.14)'),
      add: v('--view-diff-add', '#4ddc7c'), mod: v('--view-st-mod', '#f2c230'), del: v('--view-diff-del', '#ff6464'),
      stNew: v('--view-st-new', '#3fcf6e'), stMod: v('--view-st-mod', '#f2c230'), stDel: v('--view-st-del', '#f2554f'),
      accent: v('--accent', '#7c8cff'), font: v('--font-ui', '"Segoe UI", system-ui, sans-serif'), bg: v('--view-bg-solid', '#0d1230'),
      mono: v('--font-mono', 'Consolas, "Cascadia Mono", monospace'),
    };
    charW.clear();
    const [r, g, b] = rgb(C.bg);
    C.light = (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255 > 0.55;
    C.ink = C.light ? 0.30 : 0.23;      // dim stripes
    C.glow = C.light ? 0.13 : 0.17;     // band behind changed lines
    fitCache.clear();
  }
  readTheme();
  const stateColor = (s) => (s === 'new' ? C.stNew : s === 'del' ? C.stDel : s === 'code' ? C.sub : C.stMod);

  // ---- file text: lazy, a few readers at a time, cached by file + rev ----
  function textKey(f) { return f.key + '|' + (f.state === 'del' ? 'del:' + (f.baseRev || 'HEAD') : f.rev || ''); }
  function entryOf(f) { return cache.get(textKey(f)); }
  function ensureText(f) {
    const key = textKey(f);
    if (cache.has(key)) return;
    if (f.binary) { cache.set(key, { status: 'binary' }); return; }
    if (f.state === 'del') { // the deleted text is in the hunks, else at baseRev
      const del = f.hunks.flatMap((h) => h.delLines);
      if (del.length) { cache.set(key, { status: 'ok', sil: silhouette(del) }); return; }
      return enqueue(key, f.path, f.baseRev || 'HEAD');
    }
    if (f.state === 'new' && f.snippets.length) { // a new file whose whole text came with the card: no read
      const rows = f.snippets[0].rows.filter((r) => r.op !== '-');
      const total = f.hunks.reduce((t, h) => t + h.add, 0);
      if (rows.length && rows.length >= total && (rows[0].n || 1) === 1) { cache.set(key, { status: 'ok', sil: silhouette(rows.map((r) => String(r.text ?? ''))) }); return; }
    }
    enqueue(key, f.path, f.rev);
  }
  function enqueue(key, path, rev) {
    if (typeof studio.readFile !== 'function') { cache.set(key, { status: 'fail' }); return; }
    cache.set(key, { status: 'pending' });
    queue.push({ key, path, rev });
    readAll++;
    pump();
  }
  function pump() {
    while (active < READERS && queue.length) {
      const job = queue.shift();
      active++;
      Promise.resolve().then(() => studio.readFile(job.path, job.rev)).then((text) => {
        if (dead) return;
        if (typeof text !== 'string' || text.indexOf('\0') >= 0) cache.set(job.key, { status: 'binary' });
        else if (text.length > MAX_TEXT) cache.set(job.key, { status: 'fail', big: true });
        else cache.set(job.key, { status: 'ok', sil: silhouette(splitLines(text)) });
      }, () => { if (!dead) cache.set(job.key, { status: 'fail' }); }).finally(() => {
        active--; readDone++;
        if (dead) return;
        arrived();
        pump();
      });
    }
  }
  function arrived() {
    head();
    if (active === 0 && !queue.length) { endHold(); return; }
    if (hold) return;
    if (!relayTimer) relayTimer = setTimeout(() => { relayTimer = 0; relayout(); }, 120);
  }
  function endHold() {
    hold = false;
    clearTimeout(holdTimer); holdTimer = 0;
    clearTimeout(relayTimer); relayTimer = 0;
    relayout();
  }

  /** Lines of a file for the layout: from its text, else estimated from the hunks; tile = no lines to show. */
  function refreshDims() {
    for (const f of model.all) {
      ensureText(f);
      const e = entryOf(f);
      f.sil = e && e.status === 'ok' ? e.sil : null;
      if (f.sil) { f.n = Math.max(1, f.sil.n); f.tile = false; f.ghost = false; }
      else if (e && e.status === 'binary') { f.tile = true; f.n = 0; }
      else {
        let est = 0;
        for (const h of f.hunks) est = Math.max(est, h.at + Math.max(h.add, 1) - 1);
        for (const r of f.ranges) est = Math.max(est, r.to);
        for (const s of f.snippets) for (const r of s.rows) est = Math.max(est, r.n || 0);
        f.ghost = true;
        f.tile = est === 0;
        f.n = est ? est + Math.max(6, Math.round(est * 0.06)) : 0;
      }
      if (mode === 'compact' && !f.tile && f.cKey !== (f.sil || f.n)) { f.cKey = f.sil || f.n; compactRows(f); }
    }
  }

  function hunkAt(f, ln) {
    for (const h of f.hunks) if (h.add > 0 && ln >= h.at && ln < h.at + h.add) return h;
    return null;
  }
  /** Changed only: the rows a file shows - changed lines, deleted lines inline before their place, CTX lines around -
   *  and its pieces: runs of rows, each with the number of lines folded before it (a separator); the last piece may be
   *  a bare fold. f.rows[i] = { ln, kind: '' | 'add' | 'mod' | 'del', h (hunk), text, ind, len }. */
  function compactRows(f) {
    const rows = [], pieces = [], sil = f.sil;
    const lineRow = (ln, kind, h) => {
      const i = ln - 1;
      if (sil && i < sil.n) rows.push({ ln, kind, h, text: sil.lines[i], ind: sil.ind[i], len: sil.len[i] });
      else rows.push({ ln, kind, h, text: null, ind: 4, len: kind ? 30 : 0 });
    };
    const textRow = (ln, kind, h, text) => { const [ind, len] = indLen(text); rows.push({ ln, kind, h, text, ind, len }); };
    // a run [r0, end): a long one keeps its head and tail, its middle becomes a fold of changed rows
    const close = (sep, r0) => {
      const n = rows.length - r0;
      if (n > SEG_CAP) {
        const cut = n - SEG_HEAD - SEG_TAIL;
        const hid = rows.splice(r0 + SEG_HEAD, cut);
        pieces.push({ sep, r0, r1: r0 + SEG_HEAD });
        pieces.push({ sep: cut, inner: hid[0].kind || 'ctx', r0: r0 + SEG_HEAD, r1: rows.length });
      } else if (n > 0 || sep > 0) pieces.push({ sep, r0, r1: rows.length });
    };
    if (f.state === 'del') {
      if (sil) { for (let i = 0; i < sil.n; i++) rows.push({ ln: i + 1, kind: 'del', h: f.hunks[0] || null, text: sil.lines[i], ind: sil.ind[i], len: sil.len[i] }); close(0, 0); }
    } else if (sil) {
      const n = sil.n, iv = [];
      for (const h of f.hunks) iv.push([h.at - CTX, (h.add > 0 ? h.at + h.add - 1 : h.at - 1) + CTX]);
      for (const r of f.ranges) iv.push([r.from, r.to]);
      for (const s of f.snippets) {
        if (s.kind !== 'proposed') continue;
        const ns = s.rows.map((r) => r.n).filter((x) => x > 0);
        if (ns.length) iv.push([Math.min(...ns) - CTX, Math.max(...ns) + CTX]);
      }
      const merged = [];
      for (const v of iv.map(([a, b]) => [Math.max(1, a), Math.min(n, b)]).filter(([a, b]) => b >= a).sort((p, q) => p[0] - q[0])) {
        const last = merged[merged.length - 1];
        if (last && v[0] <= last[1] + MERGE + 1) last[1] = Math.max(last[1], v[1]); else merged.push(v.slice());
      }
      const delAt = new Map(); // deleted rows stand right before the line they were at (at n + 1: after the last one)
      for (const h of f.hunks) if (h.delLines.length) { if (!delAt.has(h.at)) delAt.set(h.at, []); delAt.get(h.at).push(h); }
      const dels = (ln) => { for (const h of delAt.get(ln) || []) for (const t of h.delLines) textRow(ln, 'del', h, t); };
      let prev = 0;
      for (const [a, b] of merged) {
        const r0 = rows.length;
        for (let ln = a; ln <= b; ln++) { dels(ln); const h = hunkAt(f, ln); lineRow(ln, h ? (ln - h.at < h.mod ? 'mod' : 'add') : '', h); }
        if (b === n) dels(n + 1);
        close(a - prev - 1, r0);
        prev = b;
      }
      if (n - prev > 0) pieces.push({ sep: n - prev, r0: rows.length, r1: rows.length });
    } else if (f.hunks.length) { // no text: the changed places (deleted text is known), folds by line numbers
      let prev = 0;
      for (const h of f.hunks) {
        const r0 = rows.length;
        for (const t of h.delLines) textRow(h.at, 'del', h, t);
        for (let k = 0; k < h.add; k++) lineRow(h.at + k, k < h.mod ? 'mod' : 'add', h);
        close(Math.max(0, h.at - prev - 1), r0);
        prev = Math.max(prev, h.at + h.add - 1);
      }
    } else for (const s of f.snippets) { // no text, no hunks: the card's own lines
      const r0 = rows.length;
      for (const r of s.rows) textRow(r.n || 0, r.op === '+' ? 'add' : r.op === '-' ? 'del' : '', null, String(r.text ?? ''));
      close(0, r0);
    }
    const ind = new Uint8Array(rows.length), len = new Uint8Array(rows.length);
    for (let i = 0; i < rows.length; i++) { ind[i] = rows[i].ind; len[i] = rows[i].len; }
    f.rows = rows; f.pieces = pieces; f.csil = { ind, len };
  }

  // ---- layout: SeeSoft newspaper flow, fitted to the panel ----
  // A section (group or folder) flows its files down columns of height Hc: small files stack, a file taller than a
  // column starts a fresh one and continues in the next. Sections flow left to right in shelves. The search picks the
  // shelf count and the line height s (px per line; column width follows s) that fill the panel best.
  function flowSection(sec, s, Hc) {
    const cols = [];
    let cur;
    const open = () => { cur = { items: [], c: 0, sc: 0 }; cols.push(cur); };
    open();
    for (const f of sec.files) {
      const gap = cur.items.length ? ITEM_GAP : 0;
      if (f.tile) {
        if (cur.items.length && cur.c + cur.sc + gap + NAME_H + TILE_H > Hc) { open(); }
        const g = cur.items.length ? ITEM_GAP : 0;
        cur.items.push({ f, kind: 'tile', c0: cur.c + g, s0: cur.sc, first: true, col: cur });
        cur.c += g + NAME_H + TILE_H;
        continue;
      }
      const n = f.n, bodyH = Math.max(n * s, MIN_BODY), ls = bodyH / n;
      if (NAME_H + bodyH <= Hc) {
        if (cur.items.length && cur.c + cur.sc + gap + NAME_H + bodyH > Hc) open();
        const g = cur.items.length ? ITEM_GAP : 0;
        cur.items.push({ f, kind: 'lines', l0: 0, l1: n, ls, bodyH, c0: cur.c + g, s0: cur.sc, first: true, col: cur });
        cur.c += g + NAME_H; cur.sc += bodyH;
      } else {
        if (cur.items.length) open();
        const per = Math.max(1, Math.floor((Hc - NAME_H) / ls));
        for (let l = 0; l < n; l += per) {
          if (l > 0) open();
          const l1 = Math.min(n, l + per);
          cur.items.push({ f, kind: 'lines', l0: l, l1, ls, bodyH: (l1 - l) * ls, c0: 0, s0: 0, first: l === 0, col: cur });
          cur.c += NAME_H; cur.sc += (l1 - l) * ls;
        }
      }
    }
    return cols;
  }

  /** Changed only: the same flow over a file's pieces (rows of s px; a fold is SEP_H px, the name NAME_H). A file's name
   *  stands over its first rows in every column it reaches; a piece taller than the column room continues in the next. */
  function flowCompact(sec, s, Hc) {
    const cols = [];
    let cur;
    const open = () => { cur = { items: [], c: 0, sc: 0 }; cols.push(cur); };
    open();
    for (const f of sec.files) {
      if (f.tile || !f.pieces || !f.pieces.length) {
        const gap = cur.items.length ? ITEM_GAP : 0;
        if (cur.items.length && cur.c + cur.sc + gap + NAME_H + TILE_H > Hc) open();
        const g = cur.items.length ? ITEM_GAP : 0;
        cur.items.push({ f, kind: 'tile', c0: cur.c + g, s0: cur.sc, first: true, col: cur });
        cur.c += g + NAME_H + TILE_H;
        continue;
      }
      let fcol = null, first = true;
      for (const p of f.pieces) {
        let r = p.r0, sep = p.sep;
        for (;;) {
          const label = fcol !== cur, gap = label && cur.items.length ? ITEM_GAP : 0;
          const pre = (label ? NAME_H : 0) + (sep ? SEP_H : 0), left = p.r1 - r;
          const room = Hc - cur.c - cur.sc - gap - pre;
          const fits = left ? room >= Math.min(left, first ? 6 : 2) * s - 1e-6 : room >= 0;
          if (!fits && cur.items.length) { if (!left && !first) break; open(); continue; }
          const take = left ? Math.min(left, Math.max(1, Math.floor((room + 1e-6) / s))) : 0;
          cur.items.push({ f, kind: 'seg', label, first: label && first, sep, inner: p.inner || '', r0: r, r1: r + take, ls: s, bodyH: take * s, pre,
            c0: cur.c + gap, s0: cur.sc, col: cur });
          cur.c += gap + pre; cur.sc += take * s;
          fcol = cur; first = false; sep = 0; r += take;
          if (r >= p.r1) break;
          open();
        }
      }
    }
    return cols;
  }
  const preOf = (it) => (it.kind === 'seg' ? it.pre : NAME_H);
  const itemH = (it) => (it.kind === 'tile' ? NAME_H + TILE_H : preOf(it) + it.bodyH * zy);

  /** Places section columns into shelves of width maxW. Returns the shelf count, or the shelves when build is set. */
  function place(flows, colW, gap, maxW, build) {
    let shelf = 0, x = 0;
    const shelves = [{ parts: [] }];
    const next = () => { shelf++; x = 0; if (build) shelves.push({ parts: [] }); };
    for (const { sec, cols } of flows) {
      const wc = cols.length * colW + (cols.length - 1) * gap;
      const w = Math.max(wc, Math.min(sec.minW, maxW));
      let g = x > 0 ? SEC_GAP : 0;
      if (x > 0 && x + g + w > maxW && w <= maxW) { next(); g = 0; }
      if (x + g + w <= maxW) {
        if (build) shelves[shelf].parts.push({ sec, x: x + g, w, cont: false, cols: cols.map((c, i) => Object.assign(c, { x: x + g + i * (colW + gap) })) });
        x += g + w;
        continue;
      }
      // Wider than a shelf: split by columns, the rest continues on the next shelves.
      if (x > 0 && maxW - x - g < Math.max(colW * 4, maxW * 0.3)) { next(); g = 0; }
      let part = null, first = true;
      for (const c of cols) {
        if (part && part.x + part.w + gap + colW > maxW) {
          x = part.x + part.w; part = null; next(); g = 0;
        }
        if (!part) {
          part = { sec, x: x + g, w: 0, cont: !first, cols: [], split: true };
          if (build) shelves[shelf].parts.push(part);
          first = false;
        }
        if (build) Object.assign(c, { x: part.x + (part.cols.length ? part.w + gap : 0) });
        part.w += (part.cols.length ? gap : 0) + colW;
        part.cols.push(c);
      }
      if (part) x = part.x + part.w;
    }
    return build ? shelves : shelf + 1;
  }

  function measureSections() {
    for (const s of model.secs) {
      ctx.font = `600 12px ${C.font}`;
      const lw = ctx.measureText((s.outer ? s.outer + ' › ' : '') + s.label).width;
      ctx.font = `600 9px ${C.font}`;
      const tw = s.type ? Math.min(90, ctx.measureText(s.type.toUpperCase()).width) + 7 : 0;
      s.minW = Math.min(260, tw + lw + 12);
    }
  }

  function computeLayout(vw, vh) {
    const maxW = Math.max(60, vw - 2 * PAD), availH = Math.max(80, vh - 2 * PAD);
    measureSections();
    const flow = mode === 'compact' ? flowCompact : flowSection;
    const flowsAt = (s, Hc) => model.secs.map((sec) => ({ sec, cols: flow(sec, s, Hc) }));
    let best = null;
    for (let k = 1; k <= MAX_K; k++) {
      const Hc = (availH - k * HEAD_H - (k - 1) * SHELF_GAP) / k;
      if (Hc < NAME_H + TILE_H + 6) break;
      const fits = (s) => { const cw = colWOf(s); return cw <= maxW && place(flowsAt(s, Hc), cw, colGapOf(cw), maxW, false) <= k; };
      if (!fits(S_MIN)) continue;
      let lo = S_MIN, hi = S_MAX;
      if (fits(hi)) lo = hi;
      else for (let i = 0; i < 16; i++) { const mid = Math.sqrt(lo * hi); if (fits(mid)) lo = mid; else hi = mid; }
      if (!best || lo > best.s * 1.06) best = { k, s: lo, Hc };
    }
    if (!best) best = { k: 0, s: S_MIN, Hc: Math.max(NAME_H + TILE_H + 6, availH - HEAD_H) }; // does not fit: scroll down
    // Room left on the shelves goes to wider columns (the flow does not depend on the width).
    let colW = colWOf(best.s);
    if (best.k) {
      const flows = flowsAt(best.s, best.Hc);
      let lo = colW, hi = Math.max(colW, Math.min(120, colW * 1.8));
      for (let i = 0; i < 10 && hi - lo > 0.5; i++) { const mid = (lo + hi) / 2; if (place(flows, mid, colGapOf(mid), maxW, false) <= best.k) lo = mid; else hi = mid; }
      colW = Math.floor(lo);
    }
    const colGap = colGapOf(colW);
    const shelves = place(flowsAt(best.s, best.Hc), colW, colGap, maxW, true).filter((sh) => sh.parts.length);
    // Each shelf widens its own columns (up to ×1.35) until it reaches the right edge: no empty strip on the right.
    const lay = (sh, cw) => {
      const gap = colGapOf(cw);
      let x = 0;
      sh.parts.forEach((p, i) => {
        p.x = x + (i ? SEC_GAP : 0);
        p.cols.forEach((c, j) => { c.x = p.x + j * (cw + gap); });
        const wc = p.cols.length * cw + (p.cols.length - 1) * gap;
        p.w = p.split ? wc : Math.max(wc, Math.min(p.sec.minW, maxW));
        x = p.x + p.w;
      });
      return x;
    };
    for (const sh of shelves) {
      let lo = colW, hi = best.k ? Math.min(colW * 1.35, 150) : colW;
      for (let i = 0; i < 12 && hi - lo > 0.25; i++) { const mid = (lo + hi) / 2; if (lay(sh, mid) <= maxW) lo = mid; else hi = mid; }
      sh.colW = lo; sh.colGap = colGapOf(lo);
      lay(sh, lo);
      sh.parts.forEach((p, i) => { p.room = (i + 1 < sh.parts.length ? sh.parts[i + 1].x - 10 : maxW) - p.x; }); // header text may use the free space
    }
    let contentW = 0;
    const firstOf = new Map();
    for (const sh of shelves) for (const p of sh.parts) {
      contentW = Math.max(contentW, p.x + p.w);
      for (const c of p.cols) {
        c.sh = sh;
        for (const it of c.items) { // a file's name stands over all its columns of one shelf (Changed only: atop each)
          if (it.kind === 'seg') continue;
          if (it.first) { it.labelW = sh.colW; firstOf.set(it.f, it); continue; }
          const f0 = firstOf.get(it.f);
          if (f0 && f0.col.sh === sh) { f0.labelW = c.x + sh.colW - f0.col.x; it.under = true; }
        }
      }
    }
    return { s: best.s, k: best.k, Hc: best.Hc, colW, colGap, shelves, contentW: contentW + 2 * PAD, contentH: 0 };
  }

  // ---- Mosaic: the branch as a squarified treemap (groups, then files by path), each file's lines wrapped into its tile ----
  /** Sub-columns for n lines in a body bw x bh: the count whose stripe proportion is closest to M_RATIO. */
  function subCols(n, bw, bh) {
    let best = null;
    const k0 = Math.round(Math.sqrt((bw * n) / (M_RATIO * bh))), kMax = Math.max(1, Math.floor(bw / 9));
    for (let k = Math.max(1, Math.min(kMax, k0 - 2)); k <= Math.max(1, Math.min(kMax, k0 + 2)); k++) {
      const g = k > 1 ? clamp(Math.round((bw / k) * 0.14), 2, 7) : 0, cw = (bw - (k - 1) * g) / k, per = Math.ceil(n / k);
      const ls = Math.min(bh / per, M_LS_CAP);
      const score = Math.abs(Math.log(cw / ls / M_RATIO)) + ((per * k - n) / n) * 0.6;
      if (!best || score < best.score) best = { k, g, cw, per, ls, score };
    }
    return best;
  }
  function computeMosaic(vw, vh) {
    const x0 = 3, y0 = 3, w0 = Math.max(40, vw - 6), h0 = Math.max(40, vh - 6), A = w0 * h0;
    // area by lines; a floor keeps the smallest files big enough to see (and to point at)
    const minA = Math.min(2600, (0.5 * A) / Math.max(1, model.all.length));
    let floor = 1, tot = Math.max(1, model.all.reduce((t, f) => t + (f.tile ? 0 : f.n), 0));
    for (let i = 0; i < 3; i++) { floor = (minA * tot) / A; tot = model.all.reduce((t, f) => t + Math.max(f.tile ? 0 : f.n, floor), 0); }
    for (const f of model.all) f.mw = Math.max(f.tile ? 0 : f.n, floor);
    // a root group with several sections is one region with them inside
    const blocks = [];
    for (const s of model.secs) {
      s.mw = Math.max(s.files.reduce((t, f) => t + f.mw, 0), floor * 3); // a one-file folder still gets room for its name
      const b = blocks[blocks.length - 1];
      if (b && b.root === s.root) { b.secs.push(s); b.w += s.mw; } else blocks.push({ root: s.root, secs: [s], w: s.mw });
    }
    const regions = [], tiles = [];
    const tileOf = (f, r) => {
      const t = { f, x: r.x, y: r.y, w: r.w, h: r.h, nameH: r.w >= 38 && r.h >= 30 ? M_NAME : 0, subs: [], ls: 0, cw: 0, g: 0 };
      t.bx = r.x + 3; t.bw = Math.max(1, r.w - 6);
      t.by = r.y + (t.nameH ? t.nameH + 1 : 3); t.bh = Math.max(1, r.y + r.h - 3 - t.by);
      if (f.tile || !f.n) return t;
      const sc = subCols(f.n, t.bw, t.bh);
      t.ls = sc.ls; t.cw = sc.cw; t.g = sc.g;
      for (let j = 0; j < sc.k; j++) {
        const l0 = j * sc.per, l1 = Math.min(f.n, l0 + sc.per);
        if (l1 <= l0) break;
        t.subs.push({ f, kind: 'lines', l0, l1, ls: sc.ls, bodyH: (l1 - l0) * sc.ls, x: t.bx + j * (sc.cw + sc.g), tile: t });
      }
      return t;
    };
    const secRegion = (s, r, headH, top) => {
      const reg = { x: r.x, y: r.y, w: r.w, h: r.h, color: s.color, label: (top && s.outer ? s.outer + ' › ' : '') + s.label, short: s.label,
        type: s.type, add: s.add, del: s.del, headH: 0 };
      regions.push(reg);
      let iy = r.y + 4, ih = r.h - 6;
      if (r.h > headH + 24 && r.w > 44) { reg.headH = headH; iy = r.y + headH; ih = r.h - headH - 2; }
      const items = s.files.map((f) => ({ f, w: f.mw }));
      fitTreemap(items, r.x + 2, iy, r.w - 4, ih);
      for (const it of items) tiles.push(tileOf(it.f, inset(it.r, 1)));
    };
    fitTreemap(blocks, x0, y0, w0, h0);
    for (const b of blocks) {
      const r = inset(b.r, M_GAP / 2);
      if (b.secs.length < 2) { secRegion(b.secs[0], r, M_HEAD, true); continue; }
      const s0 = b.secs[0];
      const reg = { x: r.x, y: r.y, w: r.w, h: r.h, color: s0.rootColor || s0.color, label: s0.rootLabel || s0.label, type: s0.rootType || '',
        add: b.secs.reduce((t, s) => t + s.add, 0), del: b.secs.reduce((t, s) => t + s.del, 0), headH: 0, outer: true };
      regions.push(reg);
      let iy = r.y + 4, ih = r.h - 6;
      if (r.h > M_HEAD + 40 && r.w > 50) { reg.headH = M_HEAD; iy = r.y + M_HEAD; ih = r.h - M_HEAD - 3; }
      const items = b.secs.map((s) => ({ s, w: s.mw }));
      fitTreemap(items, r.x + 3, iy, r.w - 6, ih);
      for (const it of items) secRegion(it.s, inset(it.r, M_GAP / 2), M_SUB, false);
    }
    let minLs = Infinity;
    for (const t of tiles) if (t.subs.length && t.f.sil) minLs = Math.min(minLs, t.ls);
    return { mosaic: true, W: vw, H: vh, regions, tiles, zmax: Number.isFinite(minLs) ? clamp(16 / minLs, 4, 150) : 4 };
  }

  function geom() {
    if (!L || !L.shelves) return;
    let y = PAD;
    for (const sh of L.shelves) {
      sh.top = y;
      let m = 0;
      for (const p of sh.parts) for (const c of p.cols) m = Math.max(m, c.c + c.sc * zy);
      sh.h = HEAD_H + m;
      y += sh.h + SHELF_GAP;
    }
    L.contentH = y - SHELF_GAP + PAD;
  }
  const maxZoom = () => (!L ? 1 : L.mosaic ? L.zmax : Math.max(1, LINE_MAX_PX / Math.max(L.s, 0.01)));
  const contentW = () => 2 * PAD + (L.contentW - 2 * PAD) * zx;
  function clampPan() {
    if (!L) { panX = panY = 0; return; }
    if (L.mosaic) { panX = clamp(panX, Math.min(0, W - L.W * zy), 0); panY = clamp(panY, Math.min(0, H - L.H * zy), 0); return; }
    const cw = contentW();
    panY = L.contentH <= H ? 0 : clamp(panY, H - L.contentH, 0);
    panX = cw <= W ? 0 : clamp(panX, W - cw, 0);
  }

  function measure() {
    const r = body.getBoundingClientRect();
    W = Math.round(r.width); H = Math.round(r.height);
    return W > 0 && H > 0;
  }
  function relayout() {
    if (dead) return;
    refreshDims();
    const has = model.all.length > 0;
    empty.style.display = has ? 'none' : 'flex';
    if (!has) { L = null; hideTip(); invalidate(); return; }
    if (!measure()) return; // hidden: the ResizeObserver brings us back
    L = mode === 'mosaic' ? computeMosaic(W, H) : computeLayout(W, H);
    zy = clamp(zy, 1, maxZoom());
    zx = mode === 'compact' ? zy : 1;
    geom();
    clampPan();
    if (hover) hover = null;
    invalidate();
  }

  // ---- drawing (on demand) ----
  function invalidate() { if (!raf && !dead) raf = requestAnimationFrame(draw); }
  function fit(text, maxW, font) {
    if (maxW <= 4) return '';
    const key = font + '|' + Math.round(maxW) + '|' + text;
    let v = fitCache.get(key);
    if (v !== undefined) return v;
    ctx.font = font;
    if (ctx.measureText(text).width <= maxW) v = text;
    else {
      let lo = 0, hi = text.length;
      while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (ctx.measureText(text.slice(0, mid) + '…').width <= maxW) lo = mid; else hi = mid - 1; }
      v = lo ? text.slice(0, lo) + '…' : '';
    }
    if (fitCache.size > 4000) fitCache.clear();
    fitCache.set(key, v);
    return v;
  }

  function draw() {
    raf = 0;
    if (dead) return;
    const d = window.devicePixelRatio || 1;
    if (!W || !H) measure();
    const pw = Math.max(1, Math.round(W * d)), ph = Math.max(1, Math.round(H * d));
    if (cv.width !== pw || cv.height !== ph || d !== dpr) { cv.width = pw; cv.height = ph; dpr = d; }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, W, H);
    if (!L || (hold && readDone < readAll)) return;
    if (L.mosaic) { drawMosaic(); thumbs(L.W * zy, L.H * zy); return; }
    for (const sh of L.shelves) {
      const top = sh.top + panY;
      if (top > H) break;
      if (top + sh.h < 0) continue;
      for (const p of sh.parts) drawHeader(p, top);
      for (const p of sh.parts) for (const c of p.cols) drawCol(c, top + HEAD_H);
    }
    sticky();
    thumbs(contentW(), L.contentH);
  }
  /** Where we are, when zoomed: thin thumbs at the right and bottom edges. */
  function thumbs(cw, ch) {
    ctx.globalAlpha = 0.28; ctx.fillStyle = C.sub;
    if (ch > H + 1) { const th = Math.max(24, (H * H) / ch), ty = (-panY / (ch - H)) * (H - th); rrect(W - 5, ty + 2, 3, th - 4, 1.5); ctx.fill(); }
    if (cw > W + 1) { const tw = Math.max(24, (W * W) / cw), tx = (-panX / (cw - W)) * (W - tw); rrect(tx + 2, H - 5, tw - 4, 3, 1.5); ctx.fill(); }
    ctx.globalAlpha = 1;
  }
  /** Zoomed in, a shelf's header scrolls away: its group strips and the names of the files at the top edge stay. */
  function sticky() {
    for (const sh of L.shelves) {
      const top = sh.top + panY;
      if (top + HEAD_H >= 0 || top + sh.h < 30) continue;
      const bandH = 17;
      ctx.globalAlpha = 0.9; ctx.fillStyle = C.bg; ctx.fillRect(0, 0, W, bandH);
      ctx.globalAlpha = 0.6; ctx.fillStyle = C.line; ctx.fillRect(0, bandH, W, 1);
      ctx.globalAlpha = 1;
      const font = `400 10px ${C.font}`;
      for (const p of sh.parts) {
        const px = PAD + p.x * zx + panX;
        ctx.fillStyle = p.sec.color; ctx.globalAlpha = 0.9; ctx.fillRect(px, 0, p.w * zx, 2); ctx.globalAlpha = 1;
        let lastF = null;
        p.cols.forEach((c, ci) => {
          const x = PAD + c.x * zx + panX;
          if (x > W || x + sh.colW * zx < 0) return;
          for (const it of c.items) {
            const y0 = top + HEAD_H + it.c0 + it.s0 * zy, y1 = y0 + itemH(it);
            if (y1 < bandH || y0 > bandH) continue;
            if (it.f === lastF) break;
            lastF = it.f;
            let span = sh.colW; // over the next columns of the same file
            for (let j = ci + 1; j < p.cols.length; j++) { if (!p.cols[j].items.some((o) => o.f === it.f)) break; span = p.cols[j].x + sh.colW - c.x; }
            ctx.fillStyle = stateColor(it.f.state); rrect(x, 6, 5, 5, 1.2); ctx.fill();
            ctx.font = font; ctx.fillStyle = C.title; ctx.textBaseline = 'alphabetic';
            ctx.fillText(fit(baseOf(it.f.path), (span + sh.colGap) * zx - 10, font), x + 8, 12);
            break;
          }
        });
      }
      break;
    }
  }

  function rrect(x, y, w, h, r) {
    ctx.beginPath();
    if (ctx.roundRect) ctx.roundRect(x, y, w, h, r); else ctx.rect(x, y, w, h);
  }

  function drawHeader(p, top) {
    const x = PAD + p.x * zx + panX, s = p.sec;
    if (x > W || x + p.w * zx < 0) return;
    ctx.globalAlpha = p.cont ? 0.45 : 0.95;
    ctx.fillStyle = s.color;
    rrect(x, top + 4, p.w * zx, 3, 1.5); ctx.fill();
    ctx.globalAlpha = 1;
    ctx.textBaseline = 'alphabetic';
    let tx = x;
    const by = top + 22, right = x + Math.max(p.w, p.room || 0) * zx; // the text may run on over free space to the right
    const lf = `600 12px ${C.font}`;
    let label = (p.cont ? '↳ ' : '') + (s.outer && !p.cont ? s.outer + ' › ' : '') + s.label;
    ctx.font = lf;
    if (s.outer && !p.cont && ctx.measureText(label).width > right - x) label = s.label; // short of room: the group's own name first
    const lw = ctx.measureText(label).width;
    if (s.type && !p.cont) { // the type only when the name still fits beside it
      const tf = `600 9px ${C.font}`;
      ctx.font = tf;
      const t = s.type.toUpperCase(), tw = ctx.measureText(t).width;
      if (tw <= 120 && tx + tw + 7 + lw <= right) { ctx.fillStyle = s.color; ctx.globalAlpha = 0.95; ctx.fillText(t, tx, by - 1); tx += tw + 7; ctx.globalAlpha = 1; }
    }
    const lt = fit(label, right - tx, lf);
    ctx.font = lf; ctx.fillStyle = p.cont ? C.sub : C.title;
    ctx.fillText(lt, tx, by);
    tx += ctx.measureText(lt).width + 8;
    if (!p.cont && (s.add || s.del)) { // +a −d after the name, when there is room
      ctx.font = `10.5px ${C.font}`;
      const a = '+' + s.add, dl = '−' + s.del;
      const wa = ctx.measureText(a).width, wd = ctx.measureText(dl).width;
      if (tx + wa + wd + 6 <= right) {
        ctx.fillStyle = C.add; ctx.fillText(a, tx, by);
        ctx.fillStyle = C.del; ctx.fillText(dl, tx + wa + 5, by);
      }
    }
  }

  function drawCol(c, colTop) {
    const x = PAD + c.x * zx + panX, cw = c.sh.colW * zx;
    if (x > W + 10 || x + cw < -10) return;
    for (const it of c.items) {
      const y = colTop + it.c0 + it.s0 * zy;
      if (y > H) break;
      if (y + itemH(it) < 0) continue;
      if (it.kind === 'seg') { drawSeg(it, x, y, cw); continue; }
      drawLabel(it, x, y, cw);
      if (it.kind === 'tile') drawTile(it, x, y + NAME_H, cw);
      else drawBody(it, x, y + NAME_H, cw, it.bodyH * zy, it.ls * zy, false);
    }
  }

  function drawLabel(it, x, y, cw) {
    const f = it.f, hot = hover && hover.it && hover.it.f === f;
    if (it.under) return; // the name over the file's first column covers this one
    ctx.fillStyle = stateColor(f.state);
    ctx.globalAlpha = it.first ? 1 : 0.5;
    rrect(x, y + 4, 5, 5, 1.2); ctx.fill();
    const font = `${hot ? 600 : 400} 10px ${C.font}`;
    const name = (it.first ? '' : '⋯ ') + baseOf(f.path);
    const t = fit(name, (it.labelW ? it.labelW * zx : cw) + it.col.sh.colGap * zx - 10, font);
    ctx.font = font; ctx.fillStyle = hot ? C.title : C.sub; ctx.globalAlpha = it.first ? 1 : 0.6;
    ctx.textBaseline = 'alphabetic';
    ctx.fillText(t, x + 8, y + 10);
    ctx.globalAlpha = 1;
  }

  function drawTile(it, x, y, cw) {
    const f = it.f;
    ctx.fillStyle = C.text; ctx.globalAlpha = 0.05;
    rrect(x, y, cw, TILE_H, 4); ctx.fill();
    ctx.globalAlpha = 0.9; ctx.strokeStyle = stateColor(f.state); ctx.lineWidth = 1;
    rrect(x + 0.5, y + 0.5, cw - 1, TILE_H - 1, 4); ctx.stroke();
    ctx.globalAlpha = 1;
    const e = extOf(f.path) || '?';
    const font = `600 9.5px ${C.font}`;
    const t = fit(e.toUpperCase(), cw - 8, font);
    ctx.font = font; ctx.fillStyle = C.sub; ctx.textAlign = 'center';
    ctx.fillText(t, x + cw / 2, y + TILE_H / 2 + 3.5);
    ctx.textAlign = 'left';
    const mk = f.hunks.find((h) => h.mark)?.mark || f.changes.map((ch) => ch.marks && ch.marks[0]).filter(Boolean).map((n) => model.marks.find((m) => m.name === n)?.color).find(Boolean);
    if (mk) { ctx.fillStyle = mk; ctx.fillRect(x + cw + 2, y + 3, 3, TILE_H - 6); }
    if (sel && f.changes.some((ch) => ch.id === sel)) { ctx.strokeStyle = C.title; ctx.lineWidth = 1.5; rrect(x - 2.5, y - 2.5, cw + 5, TILE_H + 5, 5); ctx.stroke(); }
  }

  /** Lines [l0, l1) of a file in a column x..x+cw from by down, lz px per line. bare: no column box (a Mosaic tile
   *  draws its own). Mosaic zoomed in far enough shows the code text instead of the stripes. */
  function drawBody(it, x, by, cw, bh, lz, bare) {
    const f = it.f;
    if (!bare) {
      const top = Math.max(by, -2), bot = Math.min(by + bh, H + 2);
      ctx.fillStyle = C.text; ctx.globalAlpha = f.ghost ? 0.035 : 0.045;
      ctx.fillRect(x, top, cw, bot - top);
      ctx.fillStyle = stateColor(f.state);
      ctx.globalAlpha = 0.85;
      ctx.fillRect(x, by - 1, cw, 1.5);
      ctx.globalAlpha = 1;
    }
    const i0 = Math.max(it.l0, it.l0 + Math.floor((-by) / lz) - 1), i1 = Math.min(it.l1, it.l0 + Math.ceil((H - by) / lz) + 1);
    if (i1 <= i0) return;
    const tA = mode !== 'columns' && f.sil ? clamp((lz - TEXT_LZ) / 2.5, 0, 1) : 0, fade = 1 - tA;
    const text = () => textRows(it.l0, i0, i1, x, by, cw, lz, tA, (i) => ({ ln: i + 1, kind: f.state === 'del' ? 'del' : kindAt(f, i + 1), text: f.sil.lines[i] }));
    if (f.sil) { if (fade > 0) stripes(f.sil, it.l0, i0, i1, x, by, cw, lz, f.state === 'del' ? C.del : C.text, (f.state === 'del' ? 0.6 : C.ink) * fade); }
    else ghost(it, x, by, cw, lz);
    if (f.state === 'del') { if (tA > 0) text(); outlineSel(f, it, x, by, cw, lz, bare); return; }
    // changed places
    for (const h of f.hunks) {
      const a0 = h.at - 1, a1 = a0 + h.add;
      if (a1 > it.l0 && a0 < it.l1 && h.add > 0) {
        const mEnd = a0 + h.mod;
        if (h.mod > 0) changed(f, it, Math.max(a0, it.l0), Math.min(mEnd, it.l1), x, by, cw, lz, C.mod, h.kind, fade);
        if (a1 > mEnd) changed(f, it, Math.max(mEnd, it.l0), Math.min(a1, it.l1), x, by, cw, lz, f.state === 'new' ? C.stNew : C.add, h.kind, fade);
        if (h.mark) {
          const s0 = Math.max(a0, it.l0), s1 = Math.min(a1, it.l1);
          if (s1 > s0) { const yy = by + (s0 - it.l0) * lz, hh = Math.max((s1 - s0) * lz, 3); ctx.fillStyle = h.mark; ctx.fillRect(x + cw + 2, yy - (hh === 3 ? 1 : 0), 3, hh); }
        }
      }
      const nDel = h.delLines.length - h.mod;
      if (nDel > 0 && a0 >= it.l0 && (a0 < it.l1 || (a0 === it.l1 && it.l1 === f.n))) { // a deletion: red tick at its place
        const yy = by + (a0 - it.l0) * lz + h.mod * lz;
        const th = clamp(1.6 + Math.log2(nDel) * 0.7, 2, 4.5);
        ctx.fillStyle = C.del; ctx.globalAlpha = h.kind ? 0.55 : 1;
        rrect(x - 5, yy - th / 2, Math.max(9, cw * 0.42) + 5, th, th / 2); ctx.fill();
        ctx.globalAlpha = 1;
        if (h.mark && !h.add) { ctx.fillStyle = h.mark; ctx.fillRect(x + cw + 2, yy - 2, 3, 4); }
      }
    }
    for (const r of f.ranges) { // a "code" card: a bracket at its range
      const s0 = Math.max(r.from - 1, it.l0), s1 = Math.min(r.to, it.l1);
      if (s1 <= s0) continue;
      const yy = by + (s0 - it.l0) * lz, hh = Math.max((s1 - s0) * lz, 3);
      ctx.fillStyle = C.accent; ctx.globalAlpha = 0.9;
      ctx.fillRect(x - 4, yy, 2, hh);
      if (r.from - 1 >= it.l0) ctx.fillRect(x - 4, yy, 5, 1.5);
      if (r.to <= it.l1) ctx.fillRect(x - 4, yy + hh - 1.5, 5, 1.5);
      ctx.globalAlpha = 0.08; ctx.fillRect(x, yy, cw, hh);
      ctx.globalAlpha = 1;
    }
    for (const sn of f.snippets) { // a proposal: a dashed amber mark at its lines
      if (sn.kind !== 'proposed') continue;
      const ns = sn.rows.map((r) => r.n).filter((n) => n > 0);
      if (!ns.length) continue;
      const s0 = Math.max(Math.min(...ns) - 1, it.l0), s1 = Math.min(Math.max(...ns), it.l1);
      if (s1 <= s0) continue;
      const yy = by + (s0 - it.l0) * lz, hh = Math.max((s1 - s0) * lz, 4);
      ctx.strokeStyle = C.mod; ctx.lineWidth = 1.2; ctx.setLineDash([3, 2]);
      ctx.strokeRect(x - 2.5, yy - 1.5, cw + 5, hh + 3);
      ctx.setLineDash([]);
    }
    if (tA > 0) text();
    outlineSel(f, it, x, by, cw, lz, bare);
    if (hover && hover.it === it && hover.line) { // the line under the mouse
      const yy = by + (hover.line - 1 - it.l0) * lz, hh = Math.max(lz, 3);
      ctx.strokeStyle = C.title; ctx.globalAlpha = 0.85; ctx.lineWidth = 1;
      ctx.strokeRect(x - 1.5, yy - (hh - lz) / 2 - 0.5, cw + 3, hh + 1);
      ctx.globalAlpha = 1;
    }
  }

  function outlineSel(f, it, x, by, cw, lz, bare) {
    const fl = !bare && flash && flash.f === f ? flash.a : 0;
    if (fl > 0) {
      ctx.strokeStyle = C.title; ctx.globalAlpha = fl; ctx.lineWidth = 2;
      ctx.strokeRect(x - 4, by - NAME_H - 2, cw + 8, (it.l1 - it.l0) * lz + NAME_H + 4);
      ctx.globalAlpha = 1;
    }
    if (!sel) return;
    for (const h of f.hunks) {
      if (h.change.id !== sel) continue;
      const a0 = h.at - 1, a1 = a0 + Math.max(h.add, 0);
      const s0 = Math.max(a0, it.l0), s1 = Math.min(Math.max(a1, a0 + 1), it.l1);
      if (s1 <= s0 && !(a0 >= it.l0 && a0 <= it.l1)) continue;
      const yy = by + (Math.max(s0, a0) - it.l0) * lz, hh = Math.max((s1 - s0) * lz, 4);
      ctx.strokeStyle = C.title; ctx.lineWidth = 1.5;
      rrect(x - 3.5, yy - 2.5, cw + 7, hh + 5, 3); ctx.stroke();
    }
    for (const r of f.ranges) {
      if (r.change.id !== sel) continue;
      const s0 = Math.max(r.from - 1, it.l0), s1 = Math.min(r.to, it.l1);
      if (s1 <= s0) continue;
      ctx.strokeStyle = C.title; ctx.lineWidth = 1.5;
      rrect(x - 5.5, by + (s0 - it.l0) * lz - 2.5, cw + 9, Math.max((s1 - s0) * lz, 4) + 5, 3); ctx.stroke();
    }
  }

  /** Dim stripes of lines [i0, i1): one per line when a line has a pixel or more, else density per pixel row. */
  function stripes(S, l0, i0, i1, x, by, cw, lz, color, alpha) {
    const { ind, len } = S, chW = (cw - 4) / CHARS, x0 = x + 2, xr = x + cw - 2;
    ctx.fillStyle = color;
    if (lz >= 1.25) {
      const th = lz <= 2 ? lz * 0.8 : Math.min(lz - 1, 1 + lz * 0.42, 7), off = (lz - th) / 2;
      ctx.globalAlpha = alpha;
      ctx.beginPath();
      for (let i = i0; i < i1; i++) {
        if (!len[i]) continue;
        const sx = x0 + Math.min(ind[i], CHARS - 2) * chW, sw = Math.min(Math.max(len[i] * chW, 1), xr - sx);
        if (sw > 0) ctx.rect(sx, by + (i - l0) * lz + off, sw, th);
      }
      ctx.fill();
      ctx.globalAlpha = 1;
      return;
    }
    const paths = [new Path2D(), new Path2D(), new Path2D()], byR = Math.round(by);
    let b = -1, mn = 0, mx = 0, cnt = 0, tot = 0;
    const flush = () => {
      if (!cnt) return;
      const r = cnt / tot, lv = r > 0.66 ? 2 : r > 0.33 ? 1 : 0;
      const sx = x0 + Math.min(mn, CHARS - 2) * chW, ex = Math.min(x0 + mx * chW, xr);
      paths[lv].rect(sx, byR + b, Math.max(1, ex - sx), 1);
    };
    for (let i = i0; i < i1; i++) {
      const bi = Math.floor((i - l0) * lz);
      if (bi !== b) { flush(); b = bi; mn = 1e9; mx = 0; cnt = 0; tot = 0; }
      tot++;
      if (len[i]) { cnt++; if (ind[i] < mn) mn = ind[i]; if (ind[i] + len[i] > mx) mx = ind[i] + len[i]; }
    }
    flush();
    const k = [0.5, 0.75, 1];
    for (let j = 0; j < 3; j++) { ctx.globalAlpha = Math.min(1, alpha * k[j]); ctx.fill(paths[j]); }
    ctx.globalAlpha = 1;
  }

  /** No text: an empty box with dashed sides, so a column of unknown lines does not pretend to be code. */
  function ghost(it, x, by, cw, lz) {
    const yA = Math.max(by, -2), yB = Math.min(by + (it.l1 - it.l0) * lz, H + 2);
    ctx.strokeStyle = C.text; ctx.globalAlpha = 0.16; ctx.lineWidth = 1; ctx.setLineDash([2, 3]);
    ctx.beginPath();
    ctx.moveTo(x + 0.5, yA); ctx.lineTo(x + 0.5, yB);
    ctx.moveTo(x + cw - 0.5, yA); ctx.lineTo(x + cw - 0.5, yB);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.globalAlpha = 1;
  }

  /** Changed lines [s0, s1): a soft band across the column and the lines' own stripes in full color. */
  function changed(f, it, s0, s1, x, by, cw, lz, color, kind, fade = 1) {
    if (s1 <= s0) return;
    const y = by + (s0 - it.l0) * lz, hh = (s1 - s0) * lz;
    const soft = kind ? 0.5 : 1;
    ctx.fillStyle = color;
    ctx.globalAlpha = C.glow * soft;
    rrect(x - 3, y - 1.5, cw + 6, Math.max(hh, 2) + 3, 2); ctx.fill();
    if (hh < 2.5 || !f.sil) { // too thin for a silhouette (or no text): a solid bar of the lines' extent
      let mn = 0, mx = CHARS * 0.7;
      if (f.sil) { mn = 1e9; mx = 0; for (let i = s0; i < s1; i++) if (f.sil.len[i]) { mn = Math.min(mn, f.sil.ind[i]); mx = Math.max(mx, f.sil.ind[i] + f.sil.len[i]); } if (mx === 0) { mn = 0; mx = CHARS * 0.35; } }
      const chW = (cw - 4) / CHARS, sx = x + 2 + Math.min(mn, CHARS - 2) * chW, ex = Math.min(x + 2 + Math.max(mx, mn + 6) * chW, x + cw - 2);
      ctx.globalAlpha = 0.95 * soft * fade;
      ctx.fillRect(sx, y + hh / 2 - Math.max(hh, 2) / 2, Math.max(2, ex - sx), Math.max(hh, 2));
      ctx.globalAlpha = 1;
      return;
    }
    ctx.globalAlpha = 1;
    if (fade > 0) stripes(f.sil, it.l0, s0, s1, x, by, cw, lz, color, 0.95 * soft * fade);
  }

  /** Code text of rows [i0, i1) (row(i) = { ln, kind, text }): monospace sized by the line height, diff colors, line
   *  numbers when the column is wide; alpha fades it in over the stripes. */
  function textRows(l0, i0, i1, x, by, cw, lz, alpha, rowAt) {
    const fs = clamp(lz * 0.78, 5, 13), font = `${fs.toFixed(1)}px ${C.mono}`;
    ctx.font = font;
    let chw = charW.get(font);
    if (!chw) { chw = ctx.measureText('MMMMMMMMMM').width / 10; charW.set(font, chw); }
    const gut = cw >= 190 ? Math.ceil(chw * 5.5) : 0, max = Math.max(0, Math.floor((cw - gut - 6) / chw));
    ctx.textBaseline = 'middle';
    for (let i = i0; i < i1; i++) {
      const r = rowAt(i), y = by + (i - l0) * lz + lz / 2;
      if (gut && r.ln && r.kind !== 'del') {
        ctx.globalAlpha = 0.45 * alpha; ctx.fillStyle = C.sub; ctx.textAlign = 'right';
        ctx.fillText(String(r.ln), x + gut - chw, y);
        ctx.textAlign = 'left';
      }
      if (r.text == null || !max) continue;
      let t = r.text.indexOf('\t') >= 0 ? r.text.replace(/\t/g, '    ') : r.text;
      if (t.length > max) t = t.slice(0, Math.max(0, max - 1)) + '…';
      ctx.fillStyle = r.kind === 'del' ? C.del : r.kind ? C.title : C.text;
      ctx.globalAlpha = (r.kind ? 1 : 0.7) * alpha;
      ctx.fillText(t, x + 3 + gut, y);
    }
    ctx.globalAlpha = 1; ctx.textBaseline = 'alphabetic'; ctx.textAlign = 'left';
  }

  /** Changed only: a piece of a file - its name (first rows in a column), a fold separator, then its rows. */
  function drawSeg(it, x, y, cw) {
    const f = it.f, rows = f.rows;
    let by = y;
    if (it.label) { drawLabel(it, x, by, cw); by += NAME_H; }
    if (it.sep) { drawFold(it, x, by, cw); by += SEP_H; }
    if (it.r1 <= it.r0) return;
    const lz = it.ls * zy, bh = (it.r1 - it.r0) * lz;
    const top = Math.max(by, -2), bot = Math.min(by + bh, H + 2);
    ctx.fillStyle = C.text; ctx.globalAlpha = f.ghost ? 0.035 : 0.045;
    ctx.fillRect(x, top, cw, bot - top);
    if (it.label) { ctx.fillStyle = stateColor(f.state); ctx.globalAlpha = 0.85; ctx.fillRect(x, by - 1, cw, 1.5); }
    ctx.globalAlpha = 1;
    const i0 = Math.max(it.r0, it.r0 + Math.floor(-by / lz) - 1), i1 = Math.min(it.r1, it.r0 + Math.ceil((H - by) / lz) + 1);
    if (i1 <= i0) return;
    const tA = clamp((lz - TEXT_LZ) / 2.5, 0, 1);
    for (let i = i0; i < i1;) { // runs of one kind: a soft band behind changed ones, their stripes in full color
      const k = rows[i].kind, h = rows[i].h, soft = h && h.kind ? 0.5 : 1;
      let j = i + 1;
      while (j < i1 && rows[j].kind === k) j++;
      const ry = by + (i - it.r0) * lz, rh = (j - i) * lz;
      const color = k === 'del' ? C.del : k === 'mod' ? C.mod : k === 'add' ? (f.state === 'new' ? C.stNew : C.add) : C.text;
      if (k) {
        ctx.fillStyle = color; ctx.globalAlpha = C.glow * soft * (1 + tA * 0.3);
        if (tA > 0) ctx.fillRect(x, ry, cw, rh); else { rrect(x - 3, ry - 1.5, cw + 6, Math.max(rh, 2) + 3, 2); ctx.fill(); }
        ctx.globalAlpha = 0.9 * soft;
        if (tA > 0) ctx.fillRect(x, ry, 2, rh);
        if (h && h.mark) { ctx.fillStyle = h.mark; ctx.globalAlpha = 1; ctx.fillRect(x + cw + 2, ry, 3, Math.max(rh, 3)); }
      }
      if (tA < 1) {
        const a = k === 'del' ? 0.8 : k ? 0.95 : C.ink;
        if (rh < 2.5 && k) { ctx.fillStyle = color; ctx.globalAlpha = a * soft * (1 - tA); ctx.fillRect(x + 2, ry + rh / 2 - 1, Math.max(6, (cw - 4) * 0.5), 2); }
        else stripes(f.csil, it.r0, i, j, x, by, cw, lz, color, a * soft * (1 - tA));
      }
      i = j;
    }
    ctx.globalAlpha = 1;
    if (tA > 0) textRows(it.r0, i0, i1, x, by, cw, lz, tA, (i) => rows[i]);
    for (const r of f.ranges) { // a "code" card: a bracket at its rows
      let a = -1, b = -1;
      for (let i = i0; i < i1; i++) if (rows[i].kind !== 'del' && rows[i].ln >= r.from && rows[i].ln <= r.to) { if (a < 0) a = i; b = i + 1; }
      if (a < 0) continue;
      ctx.fillStyle = C.accent; ctx.globalAlpha = 0.9;
      ctx.fillRect(x - 4, by + (a - it.r0) * lz, 2, Math.max((b - a) * lz, 3));
      ctx.globalAlpha = 1;
    }
    const outline = (test, pad, alpha, width) => { // runs of rows passing test, outlined
      for (let i = i0; i < i1;) {
        if (!test(rows[i], i)) { i++; continue; }
        let j = i + 1;
        while (j < i1 && test(rows[j], j)) j++;
        ctx.strokeStyle = C.title; ctx.globalAlpha = alpha; ctx.lineWidth = width;
        rrect(x - pad, by + (i - it.r0) * lz - pad + 1, cw + 2 * pad, Math.max((j - i) * lz, 3) + 2 * pad - 2, 3); ctx.stroke();
        i = j;
      }
      ctx.globalAlpha = 1;
    };
    if (sel) outline((r) => (r.h && r.h.change.id === sel) || f.ranges.some((g) => g.change.id === sel && r.kind !== 'del' && r.ln >= g.from && r.ln <= g.to), 3.5, 1, 1.5);
    if (hover && hover.it === it && hover.row != null) outline((r, i) => i === hover.row, 1.5, 0.85, 1);
    if (flash && flash.f === f && flash.a > 0) {
      ctx.strokeStyle = C.title; ctx.globalAlpha = flash.a; ctx.lineWidth = 2;
      ctx.strokeRect(x - 4, by - 2, cw + 8, bh + 4);
      ctx.globalAlpha = 1;
    }
  }
  /** A fold: "··· 120" and a dotted line; inside a long changed run in that run's color. */
  function drawFold(it, x, y, cw) {
    const label = '··· ' + it.sep, font = `600 9px ${C.font}`, my = Math.round(y + SEP_H / 2) + 0.5;
    const color = it.inner === 'del' ? C.del : it.inner === 'mod' ? C.mod : it.inner === 'add' ? (it.f.state === 'new' ? C.stNew : C.add) : C.sub;
    ctx.font = font;
    const t = fit(label, cw - 2, font) || '···', tw = ctx.measureText(t).width;
    ctx.textBaseline = 'middle'; ctx.fillStyle = color; ctx.globalAlpha = it.inner ? 0.95 : 0.75;
    ctx.fillText(t, x + 1, my);
    ctx.textBaseline = 'alphabetic';
    if (cw - tw - 6 > 4) {
      ctx.strokeStyle = color; ctx.globalAlpha = 0.35; ctx.lineWidth = 1; ctx.setLineDash([1, 2]);
      ctx.beginPath(); ctx.moveTo(x + tw + 5, my); ctx.lineTo(x + cw, my); ctx.stroke();
      ctx.setLineDash([]);
    }
    ctx.globalAlpha = 1;
  }

  // ---- Mosaic drawing ----
  function drawMosaic() {
    const z = zy;
    for (const r of L.regions) {
      const x = r.x * z + panX, y = r.y * z + panY, w = r.w * z, h = r.h * z;
      if (x > W || y > H || x + w < 0 || y + h < 0) continue;
      ctx.fillStyle = r.color; ctx.globalAlpha = r.outer ? 0.03 : 0.05;
      rrect(x, y, w, h, 5); ctx.fill();
      ctx.strokeStyle = r.color; ctx.globalAlpha = r.outer ? 0.4 : 0.24; ctx.lineWidth = 1;
      rrect(x + 0.5, y + 0.5, w - 1, h - 1, 5); ctx.stroke();
      ctx.fillStyle = r.color; ctx.globalAlpha = 0.95;
      rrect(x + 1, y + 1, w - 2, r.outer ? 3 : 2.5, 1.5); ctx.fill();
      ctx.globalAlpha = 1;
      if (r.headH && w > 30) mosaicHead(r, x, y, w);
    }
    for (const t of L.tiles) drawTileM(t, z);
  }
  function mosaicHead(r, x, y, w) {
    const by = y + (r.outer ? 15 : 13.5), right = x + w - 6;
    let tx = x + 6;
    const lf = `600 ${r.outer ? 12 : 11.5}px ${C.font}`;
    ctx.textBaseline = 'alphabetic';
    ctx.font = lf;
    let label = r.label;
    if (r.short && label !== r.short && ctx.measureText(label).width > right - tx) label = r.short;
    const lw = ctx.measureText(label).width;
    if (r.type) {
      const tf = `600 8.5px ${C.font}`;
      ctx.font = tf;
      const t = r.type.toUpperCase(), tw = ctx.measureText(t).width;
      if (tw <= 110 && tx + tw + 6 + lw <= right) { ctx.fillStyle = r.color; ctx.fillText(t, tx, by - 1); tx += tw + 6; }
    }
    const lt = fit(label, right - tx, lf);
    ctx.font = lf; ctx.fillStyle = C.title;
    ctx.fillText(lt, tx, by);
    tx += ctx.measureText(lt).width + 7;
    if (r.add || r.del) {
      ctx.font = `10px ${C.font}`;
      const a = '+' + r.add, dl = '−' + r.del, wa = ctx.measureText(a).width, wd = ctx.measureText(dl).width;
      if (tx + wa + wd + 5 <= right) { ctx.fillStyle = C.add; ctx.fillText(a, tx, by); ctx.fillStyle = C.del; ctx.fillText(dl, tx + wa + 4, by); }
    }
  }
  function drawTileM(t, z) {
    const f = t.f, x = t.x * z + panX, y = t.y * z + panY, w = t.w * z, h = t.h * z;
    if (x > W || y > H || x + w < 0 || y + h < 0) return;
    const hot = hover && hover.it && hover.it.f === f;
    ctx.fillStyle = C.text; ctx.globalAlpha = hot ? 0.085 : f.ghost ? 0.035 : 0.05;
    ctx.fillRect(x, y, w, h);
    ctx.fillStyle = stateColor(f.state); ctx.globalAlpha = 0.85;
    ctx.fillRect(x, y, w, 1.5);
    ctx.globalAlpha = 1;
    if (t.nameH && w >= 30) {
      const font = `${hot ? 600 : 400} 10px ${C.font}`;
      ctx.fillStyle = stateColor(f.state); rrect(x + 3, y + 5, 5, 5, 1.2); ctx.fill();
      ctx.font = font; ctx.fillStyle = hot ? C.title : C.sub; ctx.textBaseline = 'alphabetic';
      ctx.fillText(fit(baseOf(f.path), w - 15, font), x + 11, y + 11);
    }
    const by = t.by * z + panY;
    if (f.tile || !t.subs.length) { // binary: its extension in a frame
      const bh = Math.max(6, t.bh * z);
      ctx.strokeStyle = stateColor(f.state); ctx.globalAlpha = 0.7; ctx.lineWidth = 1;
      rrect(x + 3.5, by + 0.5, Math.max(2, w - 7), bh - 1, 4); ctx.stroke();
      ctx.globalAlpha = 1;
      const font = `600 9.5px ${C.font}`, e = fit((extOf(f.path) || '?').toUpperCase(), w - 10, font);
      ctx.font = font; ctx.fillStyle = C.sub; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(e, x + w / 2, by + bh / 2);
      ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic';
      if (sel && f.changes.some((c) => c.id === sel)) { ctx.strokeStyle = C.title; ctx.lineWidth = 1.5; rrect(x - 1.5, y - 1.5, w + 3, h + 3, 4); ctx.stroke(); }
    } else for (const s of t.subs) {
      const sx = s.x * z + panX;
      if (sx > W || sx + t.cw * z < 0) continue;
      drawBody(s, sx, by, t.cw * z, s.bodyH * z, s.ls * z, true);
    }
    if (flash && flash.f === f && flash.a > 0) {
      ctx.strokeStyle = C.title; ctx.globalAlpha = flash.a; ctx.lineWidth = 2;
      ctx.strokeRect(x - 1, y - 1, w + 2, h + 2);
      ctx.globalAlpha = 1;
    }
    if (hot) { ctx.strokeStyle = C.title; ctx.globalAlpha = 0.35; ctx.lineWidth = 1; ctx.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1); ctx.globalAlpha = 1; }
  }

  // ---- hit test ----
  function hit(mx, my) {
    if (!L) return null;
    if (L.mosaic) return hitMosaic(mx, my);
    for (const sh of L.shelves) {
      const top = sh.top + panY;
      if (my < top || my > top + sh.h) continue;
      for (const p of sh.parts) {
        const px = PAD + p.x * zx + panX;
        if (mx < px - 6 || mx > px + p.w * zx + 8) continue;
        if (my < top + HEAD_H) return { part: p };
        for (const c of p.cols) {
          const x = PAD + c.x * zx + panX;
          if (mx < x - 6 || mx > x + (sh.colW + sh.colGap) * zx - 2) continue;
          const ct = top + HEAD_H;
          for (const it of c.items) {
            const y = ct + it.c0 + it.s0 * zy;
            if (my < y - 1 || my > y + itemH(it) + 1) continue;
            if (it.kind === 'seg') {
              const yb = y + it.pre;
              if (my < yb || it.r1 <= it.r0) return { it, label: true, line: 0, fold: it.sep && my >= yb - SEP_H ? it.sep : 0 };
              const lz = it.ls * zy, ri = clamp(it.r0 + Math.floor((my - yb) / lz), it.r0, it.r1 - 1);
              return { it, row: ri, line: it.f.rows[ri].ln || 0, lz };
            }
            const bh = it.kind === 'tile' ? TILE_H : it.bodyH * zy;
            if (my < y + NAME_H || it.kind === 'tile') return { it, label: true, line: 0 };
            const lz = it.ls * zy;
            const line = clamp(it.l0 + Math.floor((my - y - NAME_H) / lz), it.l0, it.l1 - 1) + 1;
            return { it, line, lz };
          }
        }
      }
    }
    return null;
  }
  function hitMosaic(mx, my) {
    const cx = (mx - panX) / zy, cy = (my - panY) / zy;
    for (const t of L.tiles) {
      if (cx < t.x || cx > t.x + t.w || cy < t.y || cy > t.y + t.h) continue;
      if (!t.subs.length || cy < t.by) return { it: t.subs[0] || t, tile: t, label: true, line: 0 };
      const s = t.subs[clamp(Math.floor((cx - t.bx + t.g / 2) / (t.cw + t.g)), 0, t.subs.length - 1)];
      return { it: s, tile: t, line: clamp(s.l0 + Math.floor((cy - t.by) / s.ls), s.l0, s.l1 - 1) + 1, lz: s.ls * zy };
    }
    return null;
  }
  /** The change at a line: a hunk that holds it, a deletion within a few pixels, a code range; else none. */
  function changeAt(f, line, lz) {
    const tol = Math.max(1, Math.ceil(4 / Math.max(lz, 0.01)));
    let best = null, bd = 1e9;
    for (const h of f.hunks) {
      if (h.add > 0 && line >= h.at && line < h.at + h.add) return { h, c: h.change };
      const d = h.add > 0 ? Math.min(Math.abs(line - h.at), Math.abs(line - (h.at + h.add - 1))) : Math.min(Math.abs(line - h.at), Math.abs(line - (h.at - 1)));
      if (d <= tol && d < bd) { bd = d; best = { h, c: h.change }; }
    }
    if (best) return best;
    for (const r of f.ranges) if (line >= r.from && line <= r.to) return { r, c: r.change };
    for (const s of f.snippets) if (s.rows.some((r) => Math.abs((r.n || 0) - line) <= tol)) return { s, c: s.change };
    return null;
  }
  function nearestChange(f, line) {
    let best = f.changes[0], bd = 1e9;
    for (const h of f.hunks) { const d = Math.abs(line - h.at); if (d < bd) { bd = d; best = h.change; } }
    return best;
  }

  // ---- magnifier ----
  function hideTip() { tip.style.display = 'none'; tip._k = ''; }
  function kindAt(f, ln) {
    for (const h of f.hunks) if (h.add > 0 && ln >= h.at && ln < h.at + h.add) return ln - h.at < h.mod ? 'mod' : 'add';
    return '';
  }
  function row(cls, n, sign, text) {
    return `<div class="xr-row ${cls}"><span class="n">${n}</span><span class="s">${sign}</span><span class="c">${esc(text) || ' '}</span></div>`;
  }
  function codeRows(f, line) {
    const out = [];
    const sil = f.sil;
    if (sil && f.state === 'del') {
      const a = Math.max(1, line - 3), b = Math.min(sil.n, line + 3);
      for (let ln = a; ln <= b; ln++) out.push(row('del' + (ln === line ? ' cur' : ''), '', '−', sil.lines[ln - 1]));
      return out.join('');
    }
    if (sil) {
      const a = Math.max(1, line - 3), b = Math.min(sil.n, line + 3);
      const delRows = (ln) => {
        for (const h of f.hunks) {
          if (h.at !== ln || !h.delLines.length) continue;
          const show = h.delLines.slice(0, 4);
          for (const t of show) out.push(row('del', '', '−', t));
          if (h.delLines.length > show.length) out.push(row('del more', '', '', T('xray.moreDeleted', { n: h.delLines.length - show.length })));
        }
      };
      for (let ln = a; ln <= b; ln++) {
        delRows(ln);
        const k = kindAt(f, ln);
        out.push(row(k + (ln === line ? ' cur' : ''), ln, k === 'add' ? '+' : k === 'mod' ? '~' : '', sil.lines[ln - 1]));
      }
      if (b === sil.n) delRows(sil.n + 1);
      return out.join('');
    }
    const sn = f.snippets.flatMap((s) => s.rows).filter((r) => Math.abs((r.n || 0) - line) <= 4).slice(0, 9);
    if (sn.length) return sn.map((r) => row(r.op === '+' ? 'add' : r.op === '-' ? 'del' : '', r.op === '-' ? '' : r.n || '', r.op === '+' ? '+' : r.op === '-' ? '−' : '', r.text)).join('');
    return '';
  }
  function badge(c) {
    const b = c.status === 'code' ? T('xray.code') : c.status === 'proposed' ? T('xray.proposed') : c.status === 'past' ? T('xray.past') + (c.rev ? ' · ' + String(c.rev).slice(0, 7) : '') : '';
    return b ? `<span class="bd">${esc(b)}</span>` : '';
  }
  function marksHTML(c) {
    return (c.marks || []).map((n) => { const m = model.marks.find((x) => x.name === n); return m ? `<span class="mk" style="background:${esc(m.color)}">${esc(m.name)}</span>` : ''; }).join('');
  }
  function showTip(h, mx, my) {
    const f = h.it.f;
    // The change here; else the one whose lines are in the magnifier's window.
    const at = h.line ? changeAt(f, h.line, h.lz) || f.hunks.map((x) => ({ h: x, c: x.change, d: Math.abs(x.at - h.line) }))
      .filter((x) => x.h.at - 1 <= h.line + 3 && x.h.at + Math.max(x.h.add, 1) - 1 >= h.line - 3).sort((a, b) => a.d - b.d)[0] || null : null;
    // zoomed in so far that the code is drawn as text: the magnifier keeps to the change, not the lines
    const textOn = mode !== 'columns' && h.lz >= TEXT_LZ + 2.5;
    const key = f.key + '|' + h.line + '|' + (at ? at.c.id : '') + '|' + (h.label ? 'l' : '') + (h.fold ? 'f' + h.fold : '') + (textOn ? 't' : '');
    if (tip._k !== key) {
      tip._k = key;
      const st = f.state === 'new' ? T('xray.newFile') : f.state === 'del' ? T('xray.deletedFile') : f.state === 'code' ? T('xray.code') : T('xray.modFile');
      let html = `<div class="xr-th"><i style="background:${esc(stateColor(f.state))}"></i><b>${esc(baseOf(f.path))}</b><span class="dir">${esc(dirOf(f.path))}</span>` +
        `<span class="ln">${h.line ? esc(T('xray.line', { n: h.line })) : esc(st)}</span></div>`;
      const list = at ? [at.c] : h.label ? f.changes.slice(0, 4) : [];
      for (const c of list) {
        html += `<div class="xr-tl">${badge(c)}<span>${esc(c.label || '')}</span>${marksHTML(c)}</div>`;
        if (c.why) html += `<div class="xr-tw">${esc(c.why)}</div>`;
      }
      if (h.fold) html += `<div class="xr-tn">··· ${esc(T(h.it.inner ? 'xray.foldedChanged' : 'xray.unchanged', { n: h.fold }))}</div>`;
      if (h.label || !h.line) {
        const n = f.sil ? f.sil.n : 0;
        html += `<div class="xr-tn">${esc(st)}${n ? ' · ' + esc(T('xray.lines', { n })) : ''}${f.add || f.del ? ` · <span class="a">+${f.add}</span> <span class="d">−${f.del}</span>` : ''}` +
          `${f.tile ? ' · ' + esc(T('xray.binary')) : ''}</div>`;
      } else if (textOn) {
        if (!at) html += `<div class="xr-tn">${esc(st)}${f.add || f.del ? ` · <span class="a">+${f.add}</span> <span class="d">−${f.del}</span>` : ''}</div>`;
      } else {
        const rows = codeRows(f, h.line);
        if (rows) html += `<div class="xr-code">${rows}</div>`;
        else html += `<div class="xr-tn">${esc(T('xray.noText'))}</div>`;
      }
      tip.innerHTML = html;
      tip.style.display = 'block';
    }
    // beside the cursor, flipped at the edges
    const tw = tip.offsetWidth, th = tip.offsetHeight;
    let tx = mx + 22, ty = my - th / 2;
    if (tx + tw > W - 6) tx = mx - 22 - tw;
    if (tx < 6) tx = Math.max(6, Math.min(W - tw - 6, mx - tw / 2));
    ty = clamp(ty, 6, Math.max(6, H - th - 6));
    tip.style.transform = `translate(${Math.round(tx)}px,${Math.round(ty)}px)`;
  }

  function onHover(mx, my) {
    const h = hit(mx, my);
    const prev = hover;
    hover = h && h.it ? h : null;
    if (hover) showTip(hover, mx, my); else hideTip();
    cv.style.cursor = hover ? 'pointer' : 'default';
    if ((prev && prev.it) !== (hover && hover.it) || (prev && prev.line) !== (hover && hover.line)) invalidate();
  }

  // ---- zoom anchored at the cursor (vertical: lines get taller, columns keep their width) ----
  function anchorAt(my) {
    const h = mouse ? hit(mouse.x, my) : null;
    if (h && h.it && (h.it.kind === 'lines' || h.it.kind === 'seg') && !h.label && h.it.bodyH > 0) {
      const it = h.it, sh = it.col.sh;
      const y0 = sh.top + panY + HEAD_H + it.c0 + it.s0 * zy + preOf(it);
      return { it, frac: (my - y0) / (it.bodyH * zy), my };
    }
    for (const sh of L.shelves) {
      const top = sh.top + panY;
      if (my >= top && my <= top + sh.h + SHELF_GAP) return { sh, frac: (my - top) / sh.h, my };
    }
    return { frac: (my - panY) / L.contentH, my };
  }
  function restore(a) {
    if (a.it) { const it = a.it, sh = it.col.sh; panY = a.my - (sh.top + HEAD_H + it.c0 + it.s0 * zy + preOf(it) + a.frac * it.bodyH * zy); }
    else if (a.sh) panY = a.my - (a.sh.top + a.frac * a.sh.h);
    else panY = a.my - a.frac * L.contentH;
  }
  /** Columns: the lines get taller, columns keep their width. Changed only: both ways (columns get wide enough for the
   *  code text), names and folds keep their size. Mosaic: the whole map, at the cursor. */
  function zoomTo(nz, my, mx = W / 2) {
    nz = clamp(nz, 1, maxZoom());
    if (!L || Math.abs(nz - zy) < 1e-4) return;
    if (L.mosaic) {
      const cx = (mx - panX) / zy, cy = (my - panY) / zy;
      zy = nz; panX = mx - cx * zy; panY = my - cy * zy;
      clampPan(); invalidate();
      return;
    }
    const a = anchorAt(my), cx = (mx - PAD - panX) / zx;
    zy = nz;
    if (mode === 'compact') { zx = zy; panX = mx - PAD - cx * zx; }
    geom();
    restore(a);
    clampPan();
    invalidate();
  }
  function fitAll() { zy = 1; zx = 1; panX = 0; panY = 0; geom(); clampPan(); invalidate(); }

  // ---- events ----
  const local = (e) => { const r = cv.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
  function onWheel(e) {
    if (!L) return;
    e.preventDefault();
    const p = local(e);
    mouse = p;
    const dy = e.deltaMode === 1 ? e.deltaY * 16 : e.deltaMode === 2 ? e.deltaY * H : e.deltaY;
    if (e.shiftKey) { panY -= dy; clampPan(); invalidate(); }
    else zoomTo(zy * Math.exp(-dy * 0.0018), p.y, p.x);
    onHover(p.x, p.y);
  }
  function onDown(e) {
    if (e.button !== 0 || !L) return;
    const p = local(e);
    drag = { x: p.x, y: p.y, px: panX, py: panY, moved: false, id: e.pointerId };
  }
  function onMove(e) {
    const p = local(e);
    mouse = p;
    if (drag) {
      if (!drag.moved && Math.hypot(p.x - drag.x, p.y - drag.y) > 3) {
        drag.moved = true;
        try { cv.setPointerCapture(drag.id); } catch { /* gone */ }
        body.classList.add('drag');
        hideTip();
        if (hover) { hover = null; }
      }
      if (drag.moved) { panX = drag.px + (p.x - drag.x); panY = drag.py + (p.y - drag.y); clampPan(); invalidate(); return; }
    }
    onHover(p.x, p.y);
  }
  function onUp(e) {
    if (!drag) return;
    const d = drag;
    drag = null;
    body.classList.remove('drag');
    try { cv.releasePointerCapture(d.id); } catch { /* gone */ }
    if (d.moved) { const p = local(e); onHover(p.x, p.y); return; }
    const p = local(e), h = hit(p.x, p.y);
    if (h && h.it) {
      const f = h.it.f;
      const at = h.line ? changeAt(f, h.line, h.lz) : null;
      const c = at ? at.c : h.line ? nearestChange(f, h.line) : f.changes[0];
      if (c) { sel = c.id; studio.select(c.id); invalidate(); }
    }
  }
  function onDbl(e) {
    const p = local(e), h = hit(p.x, p.y);
    if (h && h.it) {
      const f = h.it.f;
      const line = h.line || (f.hunks[0] && f.hunks[0].at) || f.changes[0].line || 1;
      studio.open(f.path, line);
      return;
    }
    if (!h) fitAll();
  }
  function onLeave() { mouse = null; if (!drag) { hideTip(); if (hover) { hover = null; invalidate(); } } }

  cv.addEventListener('wheel', onWheel, { passive: false });
  cv.addEventListener('pointerdown', onDown);
  cv.addEventListener('pointermove', onMove);
  cv.addEventListener('pointerup', onUp);
  cv.addEventListener('pointercancel', onUp);
  cv.addEventListener('dblclick', onDbl);
  cv.addEventListener('pointerleave', onLeave);
  const ro = new ResizeObserver(() => {
    const w = W, h = H;
    if (!measure()) return;
    if (w !== W || h !== H || !L) relayout(); else invalidate();
  });
  ro.observe(body);

  // ---- header ----
  function head() {
    $('.xr-title').textContent = model.title || T('xray.title');
    $('.xr-title').title = [model.title, model.subtitle].filter(Boolean).join(' · ');
    const n = model.all.length;
    $('.xr-stats').innerHTML = n ? `${esc(T('xray.files', { n }))} · <span class="a">+${model.add}</span> <span class="d">−${model.del}</span>` : '';
    $('.xr-read').textContent = readDone < readAll ? T('xray.reading', { done: readDone, all: readAll }) : '';
    const sw = (cls, color, text) => `<span><i class="${cls}" style="background:${esc(color)}"></i>${esc(text)}</span>`;
    $('.xr-legend').innerHTML = n ? sw('', C.add, T('xray.added')) + sw('', C.mod, T('xray.modified')) + sw(mode === 'compact' ? '' : 't', C.del, T('xray.deleted')) +
      (mode === 'compact' ? `<span><b class="f">···</b>${esc(T('xray.folded'))}</span>` : '') +
      model.marks.map((m) => sw('m', m.color, m.name)).join('') : '';
    const hint = T(mode === 'mosaic' ? 'xray.hintMosaic' : mode === 'compact' ? 'xray.hintCompact' : 'xray.hint');
    $('.xr-hint').textContent = n ? hint : '';
    $('.xr-hint').title = hint;
    empty.innerHTML = `<div class="xr-ghost"><i style="height:54px"></i><i style="height:82px"></i><i style="height:36px"></i><i style="height:64px"></i></div>` +
      `<b>${esc(T('xray.emptyTitle'))}</b><span>${esc(T('xray.emptySub'))}</span>`;
  }

  // ---- go ----
  head();
  refreshDims();
  if (readDone < readAll) holdTimer = setTimeout(() => { if (hold) endHold(); }, 350);
  else hold = false;
  relayout();

  function findFile(file) {
    const q = norm(file);
    if (!q) return null;
    for (const f of model.all) if (f.key === q || f.key.endsWith('/' + q) || q.endsWith('/' + f.key)) return f;
    return null;
  }
  function itemsOf(f) {
    const out = [];
    if (L && L.shelves) for (const sh of L.shelves) for (const p of sh.parts) for (const c of p.cols) for (const it of c.items) if (it.f === f) out.push(it);
    return out;
  }
  function scrollTo(f, line) {
    if (L && L.mosaic) {
      const t = L.tiles.find((x) => x.f === f);
      if (!t) return false;
      const x = t.x * zy + panX, y = t.y * zy + panY;
      if (x < 0 || y < 0 || x + t.w * zy > W || y + t.h * zy > H) { panX = W / 2 - (t.x + t.w / 2) * zy; panY = H / 2 - (t.y + t.h / 2) * zy; clampPan(); }
      invalidate();
      return true;
    }
    const its = itemsOf(f);
    if (!its.length) return false;
    let it = its[0], off = 0;
    if (line) {
      outer: for (const x of its) {
        if (x.kind === 'seg') { for (let r = x.r0; r < x.r1; r++) if (x.f.rows[r].ln === line) { it = x; off = (r - x.r0) * x.ls * zy; break outer; } }
        else if (x.kind === 'lines' && line - 1 >= x.l0 && line - 1 < x.l1) { it = x; off = (line - 1 - x.l0) * x.ls * zy; break; }
      }
    }
    const sh = it.col.sh;
    const y = sh.top + HEAD_H + it.c0 + it.s0 * zy + preOf(it) + off;
    if (y + panY < 20 || y + panY > H - 20) { panY = H / 2 - y; clampPan(); }
    const x = PAD + it.col.x * zx;
    if (x + panX < 0 || x + panX > W - sh.colW * zx) { panX = W / 2 - x; clampPan(); }
    invalidate();
    return true;
  }
  function doFlash(f) {
    const t0 = performance.now();
    flash = { f, a: 1 };
    const step = (t) => {
      if (dead || !flash || flash.f !== f) return;
      const k = (t - t0) / 900;
      flash.a = k >= 1 ? 0 : 1 - k * k;
      invalidate();
      if (k < 1) requestAnimationFrame(step); else flash = null;
    };
    requestAnimationFrame(step);
  }

  return {
    update(g) {
      if (dead) return;
      graph = g || { nodes: [], edges: [] };
      model = buildModel(graph, T);
      if (sel && !model.all.some((f) => f.changes.some((c) => c.id === sel))) sel = null;
      head();
      relayout();
    },
    select(id) {
      sel = id || null;
      const f = model.all.find((x) => x.changes.some((c) => c.id === id));
      if (f) { const c = f.changes.find((x) => x.id === id); const h = f.hunks.find((x) => x.change === c); scrollTo(f, h ? h.at : c.line); }
      invalidate();
    },
    reveal(file) {
      const f = findFile(file);
      if (!f || !L) return false;
      scrollTo(f, f.hunks[0] ? f.hunks[0].at : 1);
      doFlash(f);
      return true;
    },
    /** Another variation from the right-click menu: switched in place, the selection kept, the camera fitted. */
    variant(id) {
      const m = pickMode(id);
      if (dead || m === mode) return;
      mode = m;
      zy = 1; zx = 1; panX = 0; panY = 0;
      hover = null; hideTip();
      head();
      relayout();
    },
    theme() { readTheme(); head(); relayout(); },
    state() { return { zoom: zy, panX, panY, variant: mode }; },
    destroy() {
      dead = true;
      cancelAnimationFrame(raf); raf = 0;
      clearTimeout(relayTimer); clearTimeout(holdTimer);
      ro.disconnect();
      cv.removeEventListener('wheel', onWheel);
      cv.removeEventListener('pointerdown', onDown);
      cv.removeEventListener('pointermove', onMove);
      cv.removeEventListener('pointerup', onUp);
      cv.removeEventListener('pointercancel', onUp);
      cv.removeEventListener('dblclick', onDbl);
      cv.removeEventListener('pointerleave', onLeave);
      queue.length = 0;
      cache.clear();
      root.remove();
    },
  };
}
