// Focus view "Ring of links", variation "Icicle": the same hierarchy unrolled into levels (group / sub-group / folder /
// class / method), sizes by the number of changes. Oriented by the panel's shape:
// - a wide panel: horizontal bands top to bottom, labels always horizontal. The bottom band is the changes: a cell each
//   with its label, a +/− lines bar and the first mark's dot. Links run as arcs under the bottom band.
// - a tall panel (height > 1.15 × width): the levels become columns left to right (group, folder: narrow, labels along
//   the column; class, method: horizontal labels), the last column is a list of the changes, a row each with its label,
//   the +/− bar and the dot. Links run as arcs right of the list.
// Links take a dash per kind and stay dimmed until a cell is hovered. Click a cell: zoom into it along the long axis;
// wheel zooms, drag pans. HTML cells (the browser cuts labels with an ellipsis) over an SVG of arcs; frames run only
// while a zoom animation, a wheel zoom or a pan goes on.
import { buildTree, layoutLinear } from './layout.js';
import {
  BASE_CSS, KIND_DASH, f2, clamp, darken, inkOn, rgba, svgEl, div, readColors, reducedMotion, shortLabel, buildEdges,
  inside, linesInto, fillLegend, fillTip, placeTip,
} from './common.js';

const TYPES = ['group', 'sub', 'module', 'class', 'method'];
const BAND_H = { group: 26, sub: 20, module: 24, class: 24, method: 20 };
const ALPHA = {
  dark: { group: 0.9, sub: 0.62, module: 0.36, class: 0.25, method: 0.18 },
  light: { group: 0.88, sub: 0.56, module: 0.28, class: 0.19, method: 0.14 },
};
const LEAF_H = 68, GAP_Y = 3, PADX = 12, ZOOM_MS = 420;
// Sideways (tall panel): columns with labels along them (px), the share / min / max width of the columns with
// horizontal labels, the gap between columns.
const TALL = 1.15;
const COL_W = { group: 22, sub: 20, module: 22 };
const COL_PREF = { class: [0.21, 56, 120], method: [0.16, 48, 96] };
const GAP_X = 2;

// A label that may break between the words of a camelCase name and after dots: "range|Diff", "Tab.|show|View".
const breakable = (s) => s.replace(/([a-z0-9])([A-Z])/g, '$1​$2').replace(/([._/-])/g, '$1​');
// The tail of a folder path that fits m characters: "…/change-map-3d", else "…map-3d".
function tailFit(s, m) {
  if (s.length <= m) return s;
  const seg = s.split('/');
  let out = seg.pop();
  while (seg.length && out.length + seg[seg.length - 1].length + 3 <= m) out = seg.pop() + '/' + out;
  return out.length + 2 <= m ? '…/' + out : '…' + out.slice(out.length - Math.max(1, m - 1));
}

const CSS = `
.rgi-arcs{position:absolute;inset:0;width:100%;height:100%;display:block;pointer-events:none}
.rgi-cells{position:absolute;inset:0;overflow:hidden;pointer-events:none}
.rgi-c{position:absolute;left:0;top:0;box-sizing:border-box;overflow:hidden;border-radius:3px;pointer-events:auto;cursor:pointer;transition:opacity .14s ease}
.rgi-seg{display:flex;align-items:center;padding:0 6px;color:var(--view-text,#c8cde8)}
.rgi-l{min-width:0;flex:1 1 auto;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.rgi-t-group .rgi-l{font-size:10.5px;font-weight:650;letter-spacing:.08em;text-transform:uppercase}
.rgi-t-sub .rgi-l{font-size:10px;font-weight:600;letter-spacing:.03em}
.rgi-t-module .rgi-l{font-size:10.5px;direction:rtl;text-align:left}
.rgi-t-class .rgi-l{font-size:10.5px}
.rgi-t-method .rgi-l{font-size:10px;opacity:.85}
.rgi-narrow .rgi-l,.rgi-narrow .rgi-n{visibility:hidden}
.rgi-leaf{border-top:3px solid;padding:5px 6px 0}
.rgi-leaf .rgi-l{display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:2;white-space:normal;overflow-wrap:normal;word-break:normal;font-size:11px;line-height:13px;max-height:26px;color:var(--view-title,#fff);padding-right:7px}
.rgi-n{display:none;font-size:10px;line-height:14px;margin-top:2px;font-variant-numeric:tabular-nums;white-space:nowrap;overflow:hidden;color:var(--view-sub,#8f96b8)}
.rgi-w2 .rgi-n{display:block}
.rgi-n b{font-weight:600}
.rgi-b{position:absolute;left:5px;right:5px;bottom:6px;height:4px;border-radius:2px;background:var(--view-line,rgba(140,150,255,.16));display:flex;overflow:hidden}
.rgi-narrow .rgi-b{left:2px;right:2px}
.rgi-b i{display:block;height:100%;flex:none}
.rgi-m{position:absolute;right:3px;top:4px;width:6px;height:6px;border-radius:50%}
.rgi-past{opacity:.72}
.rgi-sel{outline:1.5px solid var(--view-title,#fff);outline-offset:-1.5px}
.rgi-dim .rgi-c:not(.on){opacity:.3}
.rgi-dim .rgi-c.rgi-lk{box-shadow:inset 0 0 0 1px var(--view-title,#fff)}
.rgi-arc{fill:none;stroke-linecap:round;stroke-width:1.3px;opacity:var(--rgi-ao,.3);transition:opacity .14s ease}
.rgi-dim .rgi-arc{opacity:.05}
.rgi-dim .rgi-arc.on{opacity:1;stroke-width:2px}
.rgi-legend{right:16px;flex-direction:row;flex-wrap:wrap;gap:8px 26px;align-items:flex-start}
.rgi-legend .rg-ls{display:flex;flex-wrap:wrap;align-items:center;gap:0 14px;min-width:0}
.rgi-legend .rg-lh{width:100%;margin-bottom:1px}
.rgi-legend .rg-hint{width:100%}
.rgi-empty{position:absolute;left:0;right:0;top:44%;text-align:center;color:var(--view-sub,#8f96b8);pointer-events:none}
.rgi-empty b{display:block;font-size:12px;letter-spacing:.2em;font-weight:500}
.rgi-empty span{display:block;font-size:11px;opacity:.7;margin-top:6px}
.rgi-tall .rgi-seg{display:block;padding:var(--rgi-pt,0px) 5px 0}
.rgi-tall .rgi-seg .rgi-l{display:-webkit-box;-webkit-box-orient:vertical;white-space:normal;overflow-wrap:normal;word-break:normal;font-size:min(var(--rgi-fs,11px),10.5px);line-height:var(--rgi-lh,14px)}
.rgi-tall .rgi-seg.rgi-1l .rgi-l{display:block;white-space:nowrap}
.rgi-tall .rgi-v{display:flex;writing-mode:vertical-rl;padding:6px 0;align-items:center;justify-content:center}
.rgi-tall .rgi-v .rgi-l{display:block;flex:0 1 auto;min-width:auto;min-height:0;white-space:nowrap;font-size:10px;line-height:normal;direction:ltr;text-align:start}
.rgi-leaf.rgi-row{border-top:0;border-left:3px solid;border-radius:2px;padding:var(--rgi-pt,0px) 6px 0 7px;display:grid;grid-template-columns:minmax(0,1fr) 54px 30px 6px;column-gap:7px;align-content:center;align-items:center}
.rgi-nonum .rgi-leaf.rgi-row{grid-template-columns:minmax(0,1fr) 30px 6px}
.rgi-nonum .rgi-row .rgi-n{display:none}
.rgi-roomy .rgi-leaf.rgi-row{align-content:start}
.rgi-leaf.rgi-row .rgi-l{display:block;white-space:nowrap;max-height:none;padding:0;font-size:var(--rgi-fs,11px);line-height:var(--rgi-lh,14px)}
.rgi-row .rgi-n{display:block;margin:0;text-align:right;font-size:min(var(--rgi-fs,11px),10px);line-height:var(--rgi-lh,14px)}
.rgi-row .rgi-b{position:static;width:30px}
.rgi-row .rgi-m{position:static}
.rgi-row .rgi-f{grid-column:1/-1;display:none;font-family:var(--font-mono,monospace);font-size:10px;line-height:13px;color:var(--view-card-file,var(--view-sub,#8f96b8));white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.rgi-roomy .rgi-row .rgi-f{display:block}
.rgi-tall .rgi-legend{gap:6px 20px}
.rgi-tall .rgi-legend .rg-lh{width:auto;margin:0 2px 0 0}
`;

export function renderIcicle(el, graph0, studio, init = {}) {
  const T = (k, vars) => (typeof studio.t === 'function' ? String(studio.t(k, vars)) : k);

  // ---- DOM ----
  el.textContent = '';
  const style = document.createElement('style');
  style.textContent = BASE_CSS + CSS;
  el.appendChild(style);
  const root = div('rg-root', el);
  const svg = svgEl('svg', { class: 'rgi-arcs' }, root);
  const arcG = svgEl('g', null, svg);
  const cellsBox = div('rgi-cells', root);
  const head = div('rg-head', root);
  const titleEl = div('rg-title', head);
  const statsEl = div('rg-stats', head);
  const legend = div('rg-legend rgi-legend', root);
  const empty = div('rgi-empty', root);
  const tip = div('rg-tip', root);

  // ---- state ----
  let graph = graph0 || { nodes: [], edges: [] };
  let tree = null, edges = [], arcs = [], colors = null, light = false, unit = 1, lmax = 1;
  let bandTypes = [], Y = {}, arcTop = 0, arcBot = 0;
  let W = 0, H = 0, selKey = init.sel != null ? 'L:' + init.sel : null, hoverN = null, zoomKey = null, dead = false;
  // Sideways: the band of the panel the levels take (top..bot), the columns, the gutter of the arcs.
  let tall = false, top = 0, bot = 0, gutter = 0, colX = {}, colW = {}, colRot = {}, rowKey = '';
  const dom = { d0: 0, d1: 1 };            // the slice of [0, 1] shown along the long axis
  const cells = new Map();                 // tree key -> { el, n, type, l, ... }
  let hiEls = [];
  const tint = (c) => (light ? darken(c, 0.18) : c);

  // ---- frame scheduler: rAF only while something moves ----
  const tasks = new Set();
  let raf = 0;
  const kick = () => { if (!raf && !dead) raf = requestAnimationFrame(tick); };
  function tick(now) {
    raf = 0;
    for (const t of [...tasks]) if (!t(now)) tasks.delete(t);
    if (tasks.size) kick();
  }
  let placeQueued = false;
  const placeTask = () => { placeQueued = false; placeAll(); return false; };
  const queuePlace = () => { if (!placeQueued) { placeQueued = true; tasks.add(placeTask); kick(); } };

  const minSpan = () => Math.min(1, Math.max(unit * 2.5, 1e-4));
  function setDom(d0, d1) {
    const span = clamp(d1 - d0, minSpan(), 1);
    const c = (d0 + d1) / 2;
    dom.d0 = clamp(c - span / 2, 0, 1 - span);
    dom.d1 = dom.d0 + span;
  }
  // The long axis in pixels: across the panel when wide, down the levels' band when tall.
  const axStart = () => (tall ? top : PADX);
  const axLen = () => Math.max(1, tall ? bot - top : W - 2 * PADX);

  /** Picks the orientation by the panel's shape; true when it changed. */
  function orient() {
    const r = root.getBoundingClientRect();
    const t = r.width > 0 && r.height > r.width * TALL;
    if (t === tall) return false;
    tall = t;
    root.classList.toggle('rgi-tall', tall);
    rowKey = '';
    return true;
  }

  // ---- layout ----
  function measure() {
    const r = root.getBoundingClientRect();
    W = r.width; H = r.height;
    if (tall) { measureTall(); return; }
    svg.style.clipPath = '';
    let y = 12 + head.offsetHeight + 12;
    Y = {};
    for (const t of bandTypes) { Y[t] = y; y += BAND_H[t] + GAP_Y; }
    Y.leaf = y;
    arcTop = y + LEAF_H + 3;
    arcBot = Math.max(arcTop + 30, H - legend.offsetHeight - 22);
  }
  function measureTall() {
    top = 12 + head.offsetHeight + 10;
    bot = Math.max(top + 40, H - legend.offsetHeight - 20);
    const avail = W - 2 * PADX;
    gutter = edges.length ? clamp(Math.round(avail * 0.1), 22, 52) : 0;
    // Columns with labels along them keep their width; those with horizontal labels give way to the list of changes.
    const hor = bandTypes.filter((t) => !COL_W[t]);
    const fixed = bandTypes.reduce((s, t) => s + (COL_W[t] || 0) + GAP_X, 0);
    const pref = {};
    for (const t of hor) { const [k, a, b] = COL_PREF[t]; pref[t] = clamp(avail * k, a, b); }
    const want = hor.reduce((s, t) => s + pref[t], 0);
    const room = avail - gutter - fixed - Math.max(130, avail * 0.5);
    const k = want ? clamp(room / want, 0, 1) : 1;
    colX = {}; colW = {}; colRot = {};
    let x = PADX;
    for (const t of bandTypes) {
      const w = COL_W[t] || Math.max(20, Math.round(pref[t] * k));
      colX[t] = x; colW[t] = w; colRot[t] = !!COL_W[t] || w < 44;
      x += w + GAP_X;
    }
    colX.leaf = x;
    colW.leaf = Math.max(40, W - PADX - gutter - x);
    root.classList.toggle('rgi-nonum', colW.leaf < 250);
    svg.style.clipPath = `inset(${f2(top - 2)}px 0 ${f2(Math.max(0, H - bot - 2))}px 0)`;
  }
  function placeAll() {
    if (!tree || !W) return;
    if (tall) { placeTall(); return; }
    const k = (W - 2 * PADX) / (dom.d1 - dom.d0);
    const X = (u) => PADX + (u - dom.d0) * k;
    for (const c of cells.values()) {
      const n = c.n, x0 = X(n.x0), x1 = X(n.x1), y = Y[n.type];
      if (y == null || x1 < 0 || x0 > W || x1 - x0 < 0.6) {
        if (!c.hid) { c.el.style.display = 'none'; c.hid = true; }
        continue;
      }
      if (c.hid) { c.el.style.display = ''; c.hid = false; }
      // A cell wider than the panel is clipped to it, so its label stays in view.
      const a = Math.max(x0, -2), b = Math.min(x1, W + 2), w = Math.max(0.5, b - a - 1);
      c.el.style.transform = `translate(${f2(a)}px,${y}px)`;
      c.el.style.width = f2(w) + 'px';
      // Too narrow for a few letters: no label at all rather than "F…" (zoom in to read it).
      const narrow = w < (n.type === 'leaf' ? 36 : n.type === 'group' ? 40 : 34);
      if (narrow !== c.narrow) { c.narrow = narrow; c.el.classList.toggle('rgi-narrow', narrow); }
      if (n.type === 'leaf') { const w2 = w >= 58; if (w2 !== c.w2) { c.w2 = w2; c.el.classList.toggle('rgi-w2', w2); } }
    }
    const maxH = Math.max(12, arcBot - arcTop);
    for (const ar of arcs) {
      const xa = X((ar.a.x0 + ar.a.x1) / 2), xb = X((ar.b.x0 + ar.b.x1) / 2);
      const l = Math.min(xa, xb), r = Math.max(xa, xb);
      if (r - l < 1 || r < 0 || l > W) { ar.el.setAttribute('d', ''); continue; }
      const rx = (r - l) / 2, ry = Math.min(maxH, Math.max(6, rx * 0.8));
      ar.el.setAttribute('d', `M${f2(l)},${arcTop}A${f2(rx)},${f2(ry)} 0 0 0 ${f2(r)},${arcTop}`);
    }
  }
  function placeTall() {
    const k = (bot - top) / (dom.d1 - dom.d0);
    const Yp = (u) => top + (u - dom.d0) * k;
    // Every change is one row of the same height: its font, line box and top padding go to CSS variables at once.
    const rh = unit * k, roomy = rh >= 34;
    const fs = clamp(rh - 2, 8, 11.5), lh = roomy ? 14 : Math.min(rh, 30), pt = roomy ? 5 : 0;
    const key = `${f2(fs)}|${f2(lh)}|${pt}`;
    if (key !== rowKey) {
      rowKey = key;
      root.style.setProperty('--rgi-fs', f2(fs) + 'px');
      root.style.setProperty('--rgi-lh', f2(lh) + 'px');
      root.style.setProperty('--rgi-pt', pt + 'px');
      root.classList.toggle('rgi-roomy', roomy);
    }
    for (const c of cells.values()) {
      const n = c.n, t = n.type, x = colX[t], y0 = Yp(n.x0), y1 = Yp(n.x1);
      if (x == null || y1 < top - 2 || y0 > bot + 2 || y1 - y0 < 0.6) {
        if (!c.hid) { c.el.style.display = 'none'; c.hid = true; }
        continue;
      }
      if (c.hid) { c.el.style.display = ''; c.hid = false; }
      // A cell taller than the band is clipped to it, so its label stays in view.
      const a = Math.max(y0, top - 2), b = Math.min(y1, bot + 2), h = Math.max(0.5, b - a - (rh < 12 && t === 'leaf' ? 0.5 : 1));
      const rot = t !== 'leaf' && colRot[t];
      if (rot !== c.rot) { c.rot = rot; c.el.classList.toggle('rgi-v', rot); c.mc = null; c.lines = null; }
      c.el.style.transform = `translate(${x}px,${f2(a)}px)${rot ? ' rotate(180deg)' : ''}`;
      c.el.style.width = colW[t] + 'px';
      c.el.style.height = f2(h) + 'px';
      // Along a column: the letters that fit; fewer than five ("T…", "…s") say nothing, so no label then. A class
      // label goes with the labels of its rows (under 7.5 px a row shows its bar and dot only).
      const m = rot ? Math.floor((h - 12) / (t === 'group' ? 7.2 : 5.9)) : 0;
      const narrow = t === 'leaf' ? h < 7 : rot ? colW[t] < 14 || (m < 5 && m < n.label.length) : h < 6.5 || colW[t] < 24;
      if (narrow !== c.narrow) { c.narrow = narrow; c.el.classList.toggle('rgi-narrow', narrow); }
      if (narrow || t === 'leaf') continue;
      if (rot) {
        // A folder: the tail of its path that fits (the browser's ellipsis would keep its head).
        if (t === 'module' && m !== c.mc) { c.mc = m; c.l.textContent = tailFit(n.label, m); }
      } else {
        // A class or method label takes as many lines as its rows give (three at most), aligned with them.
        const lines = clamp(Math.floor((h - pt) / lh), 1, 3);
        if (lines !== c.lines) { c.lines = lines; c.el.classList.toggle('rgi-1l', lines === 1); c.l.style.webkitLineClamp = String(lines); }
      }
    }
    // Arcs right of the list: deeper the farther apart their ends are.
    const xr = colX.leaf + colW.leaf + 1, maxW = Math.max(6, gutter - 5), half = Math.max(1, (bot - top) / 2);
    for (const ar of arcs) {
      const ya = Yp((ar.a.x0 + ar.a.x1) / 2), yb = Yp((ar.b.x0 + ar.b.x1) / 2);
      const t0 = Math.min(ya, yb), t1 = Math.max(ya, yb);
      if (t1 - t0 < 1 || t1 < top || t0 > bot) { ar.el.setAttribute('d', ''); continue; }
      const ry = (t1 - t0) / 2, rx = Math.max(4, maxW * Math.sqrt(Math.min(1, ry / half)));
      ar.el.setAttribute('d', `M${f2(xr)},${f2(t0)}A${f2(rx)},${f2(ry)} 0 0 1 ${f2(xr)},${f2(t1)}`);
    }
  }

  // ---- build / rebuild from the graph ----
  const markColor = (name) => {
    const m = (graph.marks || []).find((x) => x && x.name === name);
    return m && m.color ? tint(m.color) : null;
  };
  function makeCell(n) {
    const e = document.createElement('div');
    e.dataset.k = n.key;
    const c = { el: e, type: n.type, n, hid: false, narrow: null, w2: null, rot: null, mc: null, lines: null };
    const bar = () => {
      const b = div('rgi-b', e);
      c.ba = document.createElement('i'); c.bd = document.createElement('i');
      b.appendChild(c.ba); b.appendChild(c.bd);
    };
    if (n.type === 'leaf' && tall) {
      // A row of the list: label | +N −M | bar | mark dot, and file:line under them when the rows are roomy.
      e.className = 'rgi-c rgi-leaf rgi-row';
      c.l = div('rgi-l', e);
      c.nn = div('rgi-n', e);
      bar();
      c.m = document.createElement('i'); c.m.className = 'rgi-m'; e.appendChild(c.m);
      c.f = div('rgi-f', e);
    } else if (n.type === 'leaf') {
      e.className = 'rgi-c rgi-leaf';
      e.style.height = LEAF_H + 'px';
      c.m = document.createElement('i'); c.m.className = 'rgi-m'; e.appendChild(c.m);
      c.l = div('rgi-l', e);
      c.nn = div('rgi-n', e);
      bar();
    } else {
      e.className = `rgi-c rgi-seg rgi-t-${n.type}`;
      if (!tall) e.style.height = BAND_H[n.type] + 'px';
      const l = div('rgi-l', e);
      // A folder keeps the tail of its path in view: the box runs right to left, the path inside left to right.
      if (n.type === 'module' && !tall) { c.l = document.createElement('span'); c.l.dir = 'ltr'; l.appendChild(c.l); } else c.l = l;
    }
    cellsBox.appendChild(e);
    return c;
  }
  function fillCell(c, n) {
    c.n = n;
    if (n.type === 'leaf') {
      c.el.style[tall ? 'borderLeftColor' : 'borderTopColor'] = colors.st[n.state] || colors.st.mod;
      c.el.style.background = rgba(tint(n.color), light ? 0.14 : 0.11);
      c.el.classList.toggle('rgi-past', n.ref.status === 'past');
      // Wide: two lines at most, broken between words. Tall: one line, cut with an ellipsis.
      const lab = tall ? shortLabel(n) : breakable(shortLabel(n));
      if (c.l.textContent !== lab) c.l.textContent = lab;
      c.nn.textContent = '';
      if (n.add || n.del) linesInto(c.nn, n.add, n.del); else c.nn.textContent = T('ring.' + n.state);
      const L = n.add + n.del, f = L ? Math.sqrt(L / lmax) : 0;
      c.ba.style.width = (L ? (f * n.add * 100) / L : 0).toFixed(1) + '%';
      c.ba.style.background = colors.st.new;
      c.bd.style.width = (L ? (f * n.del * 100) / L : 0).toFixed(1) + '%';
      c.bd.style.background = colors.st.del;
      const mc = n.mark ? markColor(n.mark) : null;
      // In a row the dot keeps its place even when missing, so the bars of all rows stay in one column.
      if (tall) c.m.style.visibility = mc ? '' : 'hidden'; else c.m.style.display = mc ? '' : 'none';
      if (mc) c.m.style.background = mc;
      if (c.f) { const fl = n.file ? (n.line ? `${n.file}:${n.line}` : n.file) : ''; if (c.f.textContent !== fl) c.f.textContent = fl; }
      c.el.classList.toggle('rgi-sel', n.key === selKey);
      return;
    }
    const col = tint(n.color), a = ALPHA[light ? 'light' : 'dark'][n.type];
    c.el.style.background = rgba(col, n.key === 'g:~' ? a * 0.55 : a);
    c.el.style.color = n.type === 'group' || n.type === 'sub' ? inkOn(col) : '';
    if (tall && n.type === 'module') { c.mc = null; return; }   // placeTall writes the tail that fits
    const lab = tall && (n.type === 'class' || n.type === 'method') ? breakable(n.label) : n.label;
    if (c.l.textContent !== lab) c.l.textContent = lab;
  }
  function rebuild() {
    tree = buildTree(graph, { ungrouped: T('ring.ungrouped') });
    colors = readColors(root);
    light = colors.light;
    unit = layoutLinear(tree) || 1;
    bandTypes = TYPES.filter((t) => tree.lists[t].length > 0);
    if (selKey && !tree.byKey.has(selKey)) selKey = null;
    const Z = zoomKey ? tree.byKey.get(zoomKey) : null;
    if (zoomKey && !Z) zoomKey = null;
    if (Z) setDom(Z.x0, Z.x1); else setDom(dom.d0, dom.d1);
    lmax = 1;
    for (const n of tree.lists.leaf) lmax = Math.max(lmax, n.add + n.del);

    const keys = new Set(tree.all.map((n) => n.key));
    for (const [k, c] of cells) if (!keys.has(k)) { c.el.remove(); cells.delete(k); }
    for (const n of tree.all) {
      let c = cells.get(n.key);
      if (!c) { c = makeCell(n); cells.set(n.key, c); }
      fillCell(c, n);
    }

    edges = buildEdges(tree, graph);
    arcG.textContent = '';
    arcs = edges.map((ed) => ({ ...ed, el: svgEl('path', { class: 'rgi-arc', stroke: colors.kind[ed.kind], 'stroke-dasharray': KIND_DASH[ed.kind] || 'none' }, arcG) }));
    root.style.setProperty('--rgi-ao', edges.length <= 30 ? '0.3' : edges.length <= 90 ? '0.2' : '0.12');

    titleEl.textContent = graph.title || T('ring.title');
    const parts = [T('ring.changes', { n: tree.count })];
    if (tree.groups) parts.push(T('ring.groups', { n: tree.groups }));
    if (edges.length) parts.push(T('ring.links', { n: edges.length }));
    if (tree.root.add || tree.root.del) parts.push(`+${tree.root.add} −${tree.root.del}`);
    statsEl.textContent = (graph.subtitle ? graph.subtitle + '  ·  ' : '') + parts.join(' · ');
    fillLegend(legend, { T, colors, tree, edges, graph, tint, lines: true, dashes: true, hint: T('ring.hintIcicle') });
    empty.textContent = '';
    if (!tree.count) {
      const b = document.createElement('b'); b.textContent = T('ring.empty').toUpperCase(); empty.appendChild(b);
      const s = document.createElement('span'); s.textContent = T('ring.emptySubIcicle'); empty.appendChild(s);
    }

    hideTip();
    hoverN = null;
    measure();
    placeAll();
    highlight(selNode());
  }
  const selNode = () => (selKey && tree ? tree.byKey.get(selKey) || null : null);
  function setSel(key) {
    const old = selKey && cells.get(selKey);
    if (old) old.el.classList.remove('rgi-sel');
    selKey = key;
    const c = key && cells.get(key);
    if (c) c.el.classList.add('rgi-sel');
    if (!hoverN) highlight(selNode());
  }

  // ---- highlight: the hovered (or selected) cell, its subtree and ancestors, its arcs and their other ends ----
  function highlight(n) {
    for (const e of hiEls) e.classList.remove('on', 'rgi-lk');
    hiEls = [];
    if (!n || !tree) { root.classList.remove('rgi-dim'); return; }
    const on = (e, cls) => { if (e) { e.classList.add(cls || 'on'); hiEls.push(e); } };
    const stack = [n];
    while (stack.length) { const x = stack.pop(); on(cells.get(x.key)?.el); for (const k of x.kids) stack.push(k); }
    for (let p = n.parent; p && p.type !== 'root'; p = p.parent) on(cells.get(p.key)?.el);
    for (const ar of arcs) {
      const ia = inside(ar.a, n), ib = inside(ar.b, n);
      if (!ia && !ib) continue;
      on(ar.el);
      arcG.appendChild(ar.el);
      const ce = cells.get((ia ? ar.b : ar.a).key)?.el;
      if (ce && !(ia && ib)) { on(ce); on(ce, 'rgi-lk'); }
    }
    root.classList.add('rgi-dim');
  }

  // ---- tooltip ----
  function hideTip() { tip.classList.remove('on'); }
  function setHover(n, px, py) {
    if (n !== hoverN) { hoverN = n; highlight(n || selNode()); }
    if (!n) { hideTip(); return; }
    const hint = n.type === 'leaf' ? T('ring.hintLeaf') : T(zoomKey === n.key ? 'ring.hintUp' : 'ring.hintZoom');
    fillTip(tip, n, { T, colors, edges, tint, hint });
    placeTip(tip, px, py, W, H);
  }

  // ---- zoom: a pure zoom around the point the two slices share, so it reads as one smooth move ----
  let animTask = null;
  function zoomTo(n) {
    zoomKey = n ? n.key : null;
    const from = [dom.d0, dom.d1];
    setDom(n ? n.x0 : 0, n ? n.x1 : 1);
    const to = [dom.d0, dom.d1];
    if (animTask) tasks.delete(animTask);
    animTask = null;
    hideTip();
    if (reducedMotion() || (Math.abs(from[0] - to[0]) < 1e-9 && Math.abs(from[1] - to[1]) < 1e-9)) { placeAll(); return; }
    const w0 = from[1] - from[0], w1 = to[1] - to[0];
    const p = Math.abs(w1 - w0) > 1e-12 ? (from[0] * w1 - to[0] * w0) / (w1 - w0) : null;
    const t0 = performance.now();
    const task = (now) => {
      if (task !== animTask) return false;
      const t = Math.min(1, (now - t0) / ZOOM_MS), e = t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
      if (p == null) { dom.d0 = from[0] + (to[0] - from[0]) * e; dom.d1 = dom.d0 + w0; }
      else { const w = w0 * Math.pow(w1 / w0, e); dom.d0 = p - ((p - from[0]) * w) / w0; dom.d1 = dom.d0 + w; }
      if (t >= 1) { dom.d0 = to[0]; dom.d1 = to[1]; }
      placeAll();
      if (t < 1) return true;
      animTask = null;
      return false;
    };
    dom.d0 = from[0]; dom.d1 = from[1];
    animTask = task;
    tasks.add(task);
    kick();
    // No frames (a throttled window, a headless shot): land on the target anyway.
    setTimeout(() => { if (animTask === task && !dead) { tasks.delete(task); animTask = null; dom.d0 = to[0]; dom.d1 = to[1]; placeAll(); } }, ZOOM_MS + 300);
  }

  // ---- input (the long axis: x when wide, y when tall) ----
  const local = (e) => { const r = root.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
  const cellOf = (e) => {
    const t = e.target && e.target.closest ? e.target.closest('.rgi-c') : null;
    const c = t ? cells.get(t.dataset.k) : null;
    return c ? c.n : null;
  };
  let drag = null, eatClick = false;
  function onDown(e) {
    if (e.button !== 0) return;
    eatClick = false;
    drag = { x: e.clientX, y: e.clientY, d0: dom.d0, d1: dom.d1, moved: false };
  }
  function onMove(e) {
    const p = local(e);
    if (drag) {
      const d = tall ? e.clientY - drag.y : e.clientX - drag.x;
      if (!drag.moved && Math.abs(d) > 4) {
        drag.moved = true;
        try { root.setPointerCapture(e.pointerId); } catch { /* gone */ }
        root.style.cursor = 'grabbing';
        setHover(null);
        if (animTask) { tasks.delete(animTask); animTask = null; }
      }
      if (drag.moved) {
        const du = -(d / axLen()) * (drag.d1 - drag.d0);
        setDom(drag.d0 + du, drag.d1 + du);
        zoomKey = null;
        queuePlace();
        return;
      }
    }
    if (animTask) return;
    setHover(cellOf(e), p.x, p.y);
  }
  function onUp() {
    if (drag && drag.moved) { eatClick = true; root.style.cursor = ''; }
    drag = null;
  }
  function onLeave() { if (!drag) setHover(null); }
  function onClick(e) {
    if (eatClick) { eatClick = false; return; }
    const n = cellOf(e);
    if (!n) { if (e.detail === 1 && selKey) setSel(null); return; }
    if (n.type === 'leaf') {
      setSel(n.key);
      if (e.detail === 1) studio.select(n.ref.id);
      return;
    }
    if (e.detail > 1) return;
    if (zoomKey === n.key) zoomTo(n.parent && n.parent.type !== 'root' ? n.parent : null);
    else zoomTo(n);
  }
  function onDbl(e) {
    const n = cellOf(e);
    if (n && n.type === 'leaf') { if (n.file && typeof studio.open === 'function') studio.open(n.file, n.line || undefined); return; }
    if (n) return;
    zoomTo(null);
  }
  function onWheel(e) {
    e.preventDefault();
    if (!tree || !tree.count) return;
    const p = local(e), m = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? 400 : 1;
    let dx = e.deltaX * m, dy = e.deltaY * m;
    if (e.shiftKey && !dx) { dx = dy; dy = 0; }
    const span = dom.d1 - dom.d0;
    if (animTask) { tasks.delete(animTask); animTask = null; }
    if (Math.abs(dx) > Math.abs(dy)) {
      const du = (dx / axLen()) * span;
      setDom(dom.d0 + du, dom.d1 + du);
    } else {
      const u = dom.d0 + clamp(((tall ? p.y : p.x) - axStart()) / axLen(), 0, 1) * span;
      const ns = clamp(span * Math.exp(dy * 0.0016), minSpan(), 1);
      const d0 = u - ((u - dom.d0) * ns) / span;
      setDom(d0, d0 + ns);
    }
    zoomKey = null;
    hideTip();
    queuePlace();
  }
  function onKey(e) {
    if (e.key !== 'Escape') return;
    if (selKey) setSel(null);
    zoomTo(null);
  }
  root.addEventListener('pointerdown', onDown);
  root.addEventListener('pointermove', onMove);
  root.addEventListener('pointerup', onUp);
  root.addEventListener('pointercancel', onUp);
  root.addEventListener('pointerleave', onLeave);
  root.addEventListener('click', onClick);
  root.addEventListener('dblclick', onDbl);
  root.addEventListener('wheel', onWheel, { passive: false });
  root.tabIndex = -1;
  root.addEventListener('keydown', onKey);

  // A resize that turns the panel from wide to tall (or back): cells of the other orientation, the zoom back to fit,
  // the selection kept.
  const ro = new ResizeObserver(() => {
    if (dead) return;
    if (!orient()) { measure(); placeAll(); return; }
    if (animTask) { tasks.delete(animTask); animTask = null; }
    for (const c of cells.values()) c.el.remove();
    cells.clear();
    zoomKey = null; dom.d0 = 0; dom.d1 = 1;
    rebuild();
  });
  ro.observe(root);

  orient();
  rebuild();

  return {
    update(g) {
      if (dead || g === graph) return;
      graph = g || { nodes: [], edges: [] };
      rebuild();
    },
    select(id) {
      if (!tree) return;
      const n = tree.byKey.get('L:' + id);
      setSel(n ? n.key : null);
    },
    selected() { const n = selNode(); return n ? n.ref.id : null; },
    theme() { if (tree) rebuild(); },
    state() { return { zoom: [dom.d0, dom.d1], focus: zoomKey, sideways: tall }; },
    destroy() {
      dead = true;
      if (raf) cancelAnimationFrame(raf);
      tasks.clear();
      ro.disconnect();
      root.removeEventListener('pointerdown', onDown);
      root.removeEventListener('pointermove', onMove);
      root.removeEventListener('pointerup', onUp);
      root.removeEventListener('pointercancel', onUp);
      root.removeEventListener('pointerleave', onLeave);
      root.removeEventListener('click', onClick);
      root.removeEventListener('dblclick', onDbl);
      root.removeEventListener('wheel', onWheel);
      root.removeEventListener('keydown', onKey);
      el.textContent = '';
    },
  };
}
