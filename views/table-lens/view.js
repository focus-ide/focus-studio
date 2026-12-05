// Table lens (Rao & Card 1994): every change of the branch is a row of one table that always fits the panel height.
// With hundreds of rows a row is a thin canvas stripe (bars per column), so the whole branch is one picture; the rows at
// the cursor and the pinned rows open into readable text rows (one-dimensional fisheye, smooth falloff).
// Real DOM only for open rows. No animation at rest: frames run only while the lens, a pin or the focus moves.
import { buildRows, sortRows, SORTS, KINDS, KIND_COLORS } from './data.js';

const ROW = 24, TALL = 40;              // px: open row, the row in the middle of the lens / a pinned row (two lines)
const T_TEXT = 9.5, XFADE = 2.5;        // px: a row this tall starts showing text (compact font), fully over XFADE px
const BAND = 8, GUTTER = 8, PAD = 6;    // px: group band on the left, link-target ticks on the right, cell padding
const P_HALF = 1.5, P_FALL = 5;         // rows: fully open around the lens center (half-width), then the falloff
const TAU_LENS = 110, TAU_GLIDE = 70, TAU_PIN = 110;   // ms

const COLS = [
  { key: 'group', w: 0.8, min: 84, max: 190 },
  { key: 'name', w: 2, min: 150, max: 1e9 },
  { key: 'lines', w: 0.7, min: 72, max: 130 },
  { key: 'state', fixed: 90 },
  { key: 'marks', fixed: 0 },
  { key: 'links', w: 0.6, min: 66, max: 120 },
  { key: 'why', w: 2.2, min: 130, max: 1e9 },
];
const DROP = ['why', 'group', 'links', 'marks', 'state'];   // a narrow panel hides columns in this order

const CSS = `
.tl-root{position:relative;isolation:isolate;width:100%;height:100%;display:flex;flex-direction:column;overflow:hidden;outline:none;
 user-select:none;-webkit-user-select:none;color:var(--view-text,#dfe4ff);font:12px/15px var(--font-ui,"Segoe UI",system-ui,sans-serif)}
.tl-root::before{content:"";position:absolute;inset:0;z-index:-1;pointer-events:none;opacity:var(--glass-view,1);background:var(--view-bg,#0d1230)}
.tl-head{flex:none;height:38px;display:flex;align-items:center;gap:14px;padding:0 12px 0 14px;min-width:0;overflow:hidden;
 border-bottom:1px solid var(--view-line,rgba(140,150,255,.14));background:var(--view-head-bg,rgba(20,24,50,.96))}
.tl-title{flex:0 0 auto;max-width:34%;font-size:13.5px;font-weight:600;color:var(--view-title,#f3f4ff);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.tl-sum{flex:none;color:var(--view-sub,#a3abd3);white-space:nowrap;font-variant-numeric:tabular-nums}
.tl-sum b{font-weight:500;color:var(--view-text,#dfe4ff)}
.tl-legend{flex:none;display:flex;gap:10px;color:var(--view-sub,#a3abd3);white-space:nowrap;font-size:11px}
.tl-legend span{display:inline-flex;align-items:center;gap:4px}
.tl-legend i{display:inline-block;width:7px;height:7px;border-radius:50%}
.tl-legend i.tl-sq{border-radius:1px;width:9px;height:3px}
.tl-gap{flex:1 1 0;min-width:0}
.tl-hint{flex:0 1 auto;min-width:0;overflow:hidden;text-overflow:ellipsis;color:var(--view-sub,#a3abd3);opacity:.7;font-size:11px;white-space:nowrap}
.tl-pins{all:unset;flex:none;cursor:pointer;padding:1px 8px;border-radius:9px;font-size:11px;white-space:nowrap;
 border:1px solid var(--view-btn-border,rgba(120,130,220,.28));background:var(--view-btn-bg,rgba(30,36,74,.7));color:var(--view-btn-text,#c3c9f0)}
.tl-pins:hover{border-color:var(--view-chip-border,rgba(160,150,255,.6));color:var(--view-title,#fff)}
.tl-root.tl-n1 .tl-hint{display:none}
.tl-root.tl-n2 .tl-legend{display:none}
.tl-cols{flex:none;height:24px;display:grid;grid-template-columns:var(--tl-grid);border-bottom:1px solid var(--view-line,rgba(140,150,255,.14))}
.tl-col{all:unset;box-sizing:border-box;min-width:0;padding:0 ${PAD}px;display:flex;align-items:center;gap:4px;cursor:pointer;
 font-size:11px;letter-spacing:.02em;color:var(--view-sub,#a3abd3);white-space:nowrap;overflow:hidden}
.tl-col span{overflow:hidden;text-overflow:ellipsis}
.tl-col:hover{color:var(--view-text,#dfe4ff)}
.tl-col.on{color:var(--view-title,#fff)}
.tl-col i{font-style:normal;font-size:9px;color:var(--accent,#8b7bff)}
.tl-body{position:relative;flex:1;min-height:0;overflow:hidden;cursor:default}
.tl-cv{position:absolute;left:0;top:0}
.tl-rows{position:absolute;inset:0;pointer-events:none;overflow:hidden}
.tl-row{position:absolute;left:0;right:0;top:0;font-size:var(--tl-fs,12px);line-height:var(--tl-lh,15px);display:grid;grid-template-columns:var(--tl-grid);align-items:start;overflow:hidden;box-sizing:border-box;contain:layout style}
.tl-c{box-sizing:border-box;min-width:0;padding:0 ${PAD}px;overflow:hidden}
.tl-l1,.tl-l2{white-space:nowrap;overflow:hidden;text-overflow:ellipsis;height:var(--tl-lh,15px)}
.tl-l2{font-size:11px;color:var(--view-sub,#a3abd3);opacity:var(--tl-k2,0)}
.tl-l1 b{font-weight:600;color:var(--view-title,#f3f4ff)}
.tl-dim{color:var(--view-sub,#a3abd3)}
.tl-chip{display:inline-block;width:8px;height:8px;border-radius:2px;margin-right:6px}
.tl-fold{font-style:italic;color:var(--view-sub,#a3abd3)}
.tl-n{font-variant-numeric:tabular-nums}
.tl-r{text-align:right}
.tl-dot{display:inline-block;width:7px;height:7px;border-radius:50%;margin-right:6px;background:var(--c);vertical-align:0}
.tl-dot.tl-dash{background:none;border:1px dashed var(--c);width:5px;height:5px}
.tl-ln{display:flex;justify-content:space-between}
.tl-why{white-space:normal;overflow-wrap:anywhere;display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:2;max-height:30px;color:var(--view-text,#dfe4ff)}
.tl-one .tl-why{-webkit-line-clamp:1;max-height:var(--tl-lh,15px)}
.tl-empty{position:absolute;inset:0;display:none;flex-direction:column;align-items:center;justify-content:center;gap:8px;text-align:center;padding:24px;pointer-events:none}
.tl-root.tl-none .tl-empty{display:flex}
.tl-root.tl-none .tl-cols,.tl-root.tl-none .tl-body{visibility:hidden}
.tl-ico{display:flex;flex-direction:column;gap:3px;width:120px;opacity:.45;margin-bottom:6px}
.tl-ico i{display:block;height:3px;border-radius:2px;background:var(--view-sub,#a3abd3)}
.tl-e1{font-size:14px;color:var(--view-title,#f3f4ff)}
.tl-e2{font-size:12px;color:var(--view-sub,#a3abd3);max-width:340px}
`;

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const fall = (d) => (d <= P_HALF ? 1 : d >= P_HALF + P_FALL ? 0 : 0.5 + 0.5 * Math.cos(Math.PI * (d - P_HALF) / P_FALL));

// Any CSS color → [r, g, b] through a scratch canvas (it normalizes to #rrggbb or rgba()).
const probe = document.createElement('canvas').getContext('2d');
function rgbOf(c) {
  probe.fillStyle = '#000';
  try { probe.fillStyle = c; } catch { /* keep black */ }
  const v = probe.fillStyle;
  if (v[0] === '#') return [1, 3, 5].map((i) => parseInt(v.slice(i, i + 2), 16));
  const m = v.match(/[\d.]+/g);
  return m ? m.slice(0, 3).map(Number) : [0, 0, 0];
}
const lum = ([r, g, b]) => (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
const shade = (c, t) => { const [r, g, b] = rgbOf(c); return `rgb(${Math.round(r * (1 - t))},${Math.round(g * (1 - t))},${Math.round(b * (1 - t))})`; };

export function render(el, graph, studio) {
  const t = (k, v) => (studio && typeof studio.t === 'function' ? studio.t(k, v) : k);
  const root = document.createElement('div');
  root.className = 'tl-root';
  root.tabIndex = 0;
  root.innerHTML = `<style>${CSS}</style><div class="tl-head"></div><div class="tl-cols"></div>`
    + '<div class="tl-body"><canvas class="tl-cv"></canvas><div class="tl-rows"></div></div><div class="tl-empty"></div>';
  el.appendChild(root);
  const head = root.querySelector('.tl-head'), colsEl = root.querySelector('.tl-cols'), body = root.querySelector('.tl-body');
  const cv = root.querySelector('.tl-cv'), rowsEl = root.querySelector('.tl-rows'), emptyEl = root.querySelector('.tl-empty');
  const ctx = cv.getContext('2d');

  const S = {
    data: null, rows: [], order: [], pos: new Map(),
    sort: 'group', dir: 1,
    pins: new Map(),                  // id → { amp, target }
    mode: null, kfId: null, keyMouseY: -1e9,
    over: false, cursorY: 0, a: 0, aT: 0, uc: 0, uT: 0,
    W: 0, H: 0, dpr: 1, cols: [], colSig: '', grid: '',
    ys: new Float64Array(1), hs: new Float64Array(0), hover: -1, linked: null,
    raf: 0, last: 0, C: null, dom: new Map(), dead: false, wheelAcc: 0,
  };
  try {
    const saved = JSON.parse(localStorage.getItem('table-lens.sort') || 'null');
    if (saved && SORTS[saved.sort]) { S.sort = saved.sort; S.dir = saved.dir === -1 ? -1 : 1; }
  } catch { /* no storage */ }

  const reduced = () => { try { return matchMedia('(prefers-reduced-motion: reduce)').matches; } catch { return false; } };

  // ---------- theme ----------
  function readTheme() {
    const cs = getComputedStyle(root);
    const v = (n, fb) => (cs.getPropertyValue(n) || '').trim() || fb;
    const light = lum(rgbOf(v('--view-bg-solid', '#0d1230'))) > 0.55;
    const cache = new Map();
    const pal = (c) => { if (!light) return c; let v = cache.get(c); if (!v) { v = shade(c, 0.28); cache.set(c, v); } return v; };
    const lanes = [];
    const stNew = v('--view-st-new', light ? '#1f9d48' : '#3fcf6e'), stMod = v('--view-st-mod', light ? '#c08d00' : '#f2c230');
    const stDel = v('--view-st-del', light ? '#d0312d' : '#f2554f');
    S.C = {
      light, pal, font: `11px ${v('--font-ui', 'system-ui, sans-serif')}`,
      text: v('--view-text', '#dfe4ff'), sub: v('--view-sub', '#a3abd3'), line: v('--view-line', 'rgba(140,150,255,.14)'),
      accent: v('--accent', '#8b7bff'),
      add: v('--view-diff-add', stNew), del: v('--view-diff-del', stDel),
      st: { new: stNew, mod: stMod, del: stDel, code: v('--view-sub', '#a3abd3'), proposed: v('--view-sub', '#a3abd3'), past: v('--view-sub', '#a3abd3') },
      kinds: KIND_COLORS.map(pal),
      lane: (i) => lanes[i] || (lanes[i] = `hsl(${(i * 137.508) % 360} ${light ? '48%' : '45%'} ${light ? '42%' : '66%'})`),
    };
  }
  const groupColor = (g) => (g.color ? S.C.pal(g.color) : S.C.sub);
  const markColor = (i) => S.C.pal(S.data.marks[i].color);

  // ---------- data ----------
  function setData(g) {
    S.data = buildRows(g || { nodes: [], edges: [] });
    S.rows = S.data.rows;
    for (const id of [...S.pins.keys()]) if (!S.rows.some((r) => r.id === id)) S.pins.delete(id);
    if (S.kfId != null && !S.rows.some((r) => r.id === S.kfId)) S.kfId = null;
    resort();
    const alive = new Set(S.rows.map((r) => r.id));
    for (const [id, e] of S.dom) if (!alive.has(id)) { e.el.remove(); S.dom.delete(id); }
    root.classList.toggle('tl-none', !S.rows.length);
  }
  function resort() {
    S.order = sortRows(S.rows, S.sort, S.dir);
    S.pos = new Map();
    S.order.forEach((ri, s) => S.pos.set(S.rows[ri].id, s));
  }
  const rowAt = (s) => S.rows[S.order[s]];

  // ---------- head, column header, empty state ----------
  function drawHead() {
    const d = S.data, n = d.rows.length;
    const title = (S.title || '').trim() || t('tl.title');
    let h = `<div class="tl-title">${esc(title)}</div>`;
    if (n) {
      h += `<div class="tl-sum"><b>${esc(t('tl.changes', { n }))}</b> · ${esc(t('tl.files', { n: d.nFiles }))}`
        + (d.sumAdd || d.sumDel ? ` · <span style="color:${S.C.add}">+${d.sumAdd}</span> <span style="color:${S.C.del}">−${d.sumDel}</span>` : '') + '</div>';
      const lg = [];
      for (const [i, m] of d.marks.entries()) lg.push(`<span title="${esc(m.title)}"><i style="background:${markColor(i)}"></i>${esc(m.name)}</span>`);
      if (d.nLinks) {
        const used = new Set();
        for (const r of d.rows) for (let k = 0; k < 5; k++) if (r.lout[k]) used.add(k);
        for (const k of [...used].sort()) lg.push(`<span><i class="tl-sq" style="background:${S.C.kinds[k]}"></i>${esc(t('tl.k.' + KINDS[k]))}</span>`);
      }
      if (lg.length) h += `<div class="tl-legend">${lg.join('')}</div>`;
    }
    h += '<div class="tl-gap"></div>';
    if (n) h += `<div class="tl-hint">${esc(t('tl.hint'))}</div>`;
    const np = [...S.pins.values()].filter((p) => p.target > 0).length;
    if (np) h += `<button class="tl-pins" title="${esc(t('tl.unpinTip'))}">× ${esc(t('tl.pinned', { n: np }))}</button>`;
    head.innerHTML = h;
    const pb = head.querySelector('.tl-pins');
    if (pb) pb.addEventListener('click', () => { for (const p of S.pins.values()) p.target = 0; drawHead(); kick(); });
    fitHead();
  }
  // A crowded head drops the hint first (never shown cut), then the legend.
  function fitHead() {
    root.classList.remove('tl-n1', 'tl-n2');
    if (!head.clientWidth) return;
    const hint = head.querySelector('.tl-hint');
    if (hint && hint.scrollWidth > hint.clientWidth + 1) root.classList.add('tl-n1');
    if (head.scrollWidth > head.clientWidth + 1) root.classList.add('tl-n2');
  }
  function drawCols() {
    let h = '<div></div>';
    for (const c of S.cols) {
      const on = c.key === S.sort;
      const tip = c.key === 'lines' ? t('tl.sortTipLines') : c.key === 'links' ? t('tl.sortTipLinks') : t('tl.sortTip');
      h += `<button class="tl-col${on ? ' on' : ''}" data-k="${c.key}" title="${esc(tip)}"><span>${esc(t('tl.col.' + c.key))}</span>${on ? `<i>${S.dir > 0 ? '▲' : '▼'}</i>` : ''}</button>`;
    }
    colsEl.innerHTML = h + '<div></div>';
  }
  function drawEmpty() {
    emptyEl.innerHTML = '<div class="tl-ico">' + [100, 72, 88, 54, 80].map((w) => `<i style="width:${w}%"></i>`).join('') + '</div>'
      + `<div class="tl-e1">${esc(t('tl.empty'))}</div><div class="tl-e2">${esc(t('tl.emptySub'))}</div>`;
  }

  // ---------- columns ----------
  function layoutCols() {
    const d = S.data, avail = Math.max(0, S.W - BAND - GUTTER);
    let vis = COLS.filter((c) => !(c.key === 'marks' && !d.marks.length) && !(c.key === 'links' && !d.nLinks));
    const fixedW = (c) => (c.key === 'marks' ? Math.max(48, 14 + d.marks.length * 12) : c.fixed);
    const need = () => vis.reduce((s, c) => s + (c.fixed != null ? fixedW(c) : c.min), 0);
    for (const k of DROP) { if (need() <= avail) break; vis = vis.filter((c) => c.key !== k); }
    const w = new Map(vis.map((c) => [c.key, c.fixed != null ? fixedW(c) : c.min]));
    let extra = avail - need(), flex = vis.filter((c) => c.fixed == null);
    for (let pass = 0; pass < 4 && extra > 0.5 && flex.length; pass++) {
      const sw = flex.reduce((s, c) => s + c.w, 0), next = [];
      let used = 0;
      for (const c of flex) {
        const add = extra * c.w / sw, cur = w.get(c.key), cap = c.max - cur;
        if (add >= cap) { w.set(c.key, c.max); used += cap; } else { w.set(c.key, cur + add); used += add; next.push(c); }
      }
      extra -= used;
      flex = next;
    }
    let x = BAND;
    S.cols = vis.map((c) => { const o = { key: c.key, x, w: w.get(c.key) }; x += o.w; return o; });
    S.colOf = Object.fromEntries(S.cols.map((c) => [c.key, c]));
    S.grid = `${BAND}px ${S.cols.map((c) => c.w.toFixed(2) + 'px').join(' ')} ${Math.max(0, S.W - x).toFixed(2)}px`;
    root.style.setProperty('--tl-grid', S.grid);
    const sig = S.cols.map((c) => c.key).join(',');
    if (sig !== S.colSig) { S.colSig = sig; for (const e of S.dom.values()) e.sig = ''; }
    fitHead();
  }

  // ---------- layout: heights of all rows ----------
  // Lens weights for center u (rows, continuous) and amplitude a: g (0 = stripe, 1 = open) and open height E per row;
  // returns the stripe height s shared by all closed rows (the same above and below the lens).
  function weights(u, a) {
    const N = S.rows.length, H = S.H, g = S.bG.fill(0), E = S.bE, pa = S.bPa;
    for (const [id, p] of S.pins) {
      const s = S.pos.get(id);
      if (s == null || p.amp <= 0) continue;
      g[s] = Math.max(g[s], p.amp);
      if (s > 0) g[s - 1] = Math.max(g[s - 1], p.amp * 0.35);
      if (s < N - 1) g[s + 1] = Math.max(g[s + 1], p.amp * 0.35);
    }
    const lo = Math.max(0, Math.floor(u - P_HALF - P_FALL - 1)), hi = Math.min(N - 1, Math.ceil(u + P_HALF + P_FALL + 1));
    if (a > 0) for (let s = lo; s <= hi; s++) g[s] = Math.max(g[s], a * fall(Math.abs(s + 0.5 - u)));
    let X = 0, G = 0;
    for (let s = 0; s < N; s++) {
      const near = a > 0 && s >= lo && s <= hi ? a * Math.max(0, 1 - Math.abs(s + 0.5 - u)) : 0;
      E[s] = ROW + (TALL - ROW) * Math.max(near, pa[s]);
      X += g[s] * E[s]; G += g[s];
    }
    const smin = Math.min(1, 0.4 * H / N);
    if (X + smin * (N - G) > H) {                 // too many open rows: open rows get smaller
      const k = Math.max(0, H - smin * (N - G)) / X;
      for (let s = 0; s < N; s++) E[s] *= k;
      X *= k;
    }
    return N - G > 1e-9 ? Math.max(0, (H - X) / (N - G)) : 0;
  }
  // Where the lens center u itself lands in its own layout.
  function centerY(u, a) {
    const s = weights(u, a), g = S.bG, E = S.bE, c = Math.floor(u);
    let y = 0;
    for (let i = 0; i < c; i++) y += s * (1 - g[i]) + E[i] * g[i];
    return y + (u - c) * (s * (1 - g[c]) + E[c] * g[c]);
  }
  // The lens center that lands exactly under the cursor (centerY grows with u): the row under the cursor is the
  // middle of the lens, and the stripes above and below it stay equally thick.
  function solveU(y) {
    const N = S.rows.length;
    let lo = 0, hi = N - 1e-6;
    if (y <= 0) return 0;
    if (y >= S.H) return hi;
    for (let i = 0; i < 26 && hi - lo > 1e-4; i++) { const m = (lo + hi) / 2; if (centerY(m, 1) < y) lo = m; else hi = m; }
    return (lo + hi) / 2;
  }
  function layout() {
    const N = S.rows.length, H = S.H;
    if (S.ys.length !== N + 1) {
      S.ys = new Float64Array(N + 1); S.hs = new Float64Array(N); S.kt = new Float64Array(N); S.ks = new Float64Array(N);
      S.bPa = new Float64Array(N); S.bG = new Float64Array(N); S.bE = new Float64Array(N);
    }
    const ys = S.ys, hs = S.hs;
    if (!N || H <= 0) { S.fit = true; return; }
    const pa = S.bPa.fill(0);
    for (const [id, p] of S.pins) { const s = S.pos.get(id); if (s != null) pa[s] = p.amp; }
    let base;
    if (N * TALL <= H) {                          // few rows: all of them open and tall
      for (let s = 0; s < N; s++) { hs[s] = TALL; ys[s] = s * TALL; }
      ys[N] = N * TALL; S.fit = true; base = TALL;
    } else if (N * ROW <= H) {                    // they fit open: pinned rows tall if there is room
      let extra = 0;
      for (let s = 0; s < N; s++) extra += (TALL - ROW) * pa[s];
      const k = extra > H - N * ROW ? (H - N * ROW) / extra : 1;
      let y = 0;
      for (let s = 0; s < N; s++) { ys[s] = y; hs[s] = ROW + (TALL - ROW) * pa[s] * k; y += hs[s]; }
      ys[N] = y; S.fit = true; base = ROW;
    } else {
      S.fit = false;
      const sb = weights(clamp(S.uc, 0, N - 1e-6), S.a), g = S.bG, E = S.bE;
      let y = 0;
      for (let s = 0; s < N; s++) { ys[s] = y; hs[s] = sb * (1 - g[s]) + E[s] * g[s]; y += hs[s]; }
      ys[N] = y; base = sb;
    }
    // Text or stripe: closed rows are either all text (compact font) or all stripes, never half of each; only rows
    // in the falloff of the lens cross-fade.
    const lo = base >= T_TEXT + 1 ? Math.min(T_TEXT, base - XFADE - 0.1) : Math.max(T_TEXT, base + 0.5);
    for (let s = 0; s < N; s++) {
      S.kt[s] = clamp((hs[s] - lo) / XFADE, 0, 1);
      S.ks[s] = 1 - clamp((hs[s] - lo) / (XFADE * 0.6), 0, 1);
    }
  }
  function pick(y) {
    const N = S.rows.length, ys = S.ys;
    if (!N || y < 0 || y >= ys[N]) return -1;
    let lo = 0, hi = N - 1;
    while (lo < hi) { const m = (lo + hi + 1) >> 1; if (ys[m] <= y) lo = m; else hi = m - 1; }
    return lo;
  }

  // ---------- canvas ----------
  function draw() {
    const W = S.W, H = S.H, N = S.rows.length, C = S.C, dpr = S.dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, W, H);
    if (!N) return;
    const ys = S.ys, hs = S.hs, cols = S.colOf, d = S.data;
    const focus = S.over ? S.hover : S.mode === 'key' && S.kfId != null ? S.pos.get(S.kfId) ?? -1 : -1;
    const snap = (v) => Math.round(v * dpr) / dpr;
    // stripe rect of row s: thin rows full height, thicker ones with a gap, never fatter than 9 px
    const sr = (s) => {
      const h = hs[s], y = ys[s];
      if (h < 2) return [y, h];
      const sh = Math.min(h - (h >= 4 ? 1 : 0), 9), y0 = snap(y + (h - sh) / 2);
      return [y0, Math.max(1 / dpr, snap(y0 + sh) - y0)];
    };
    const endY = ys[N];

    // active sort column, column rules
    const sc = cols[S.sort];
    if (sc) { ctx.globalAlpha = C.light ? 0.05 : 0.06; ctx.fillStyle = C.accent; ctx.fillRect(sc.x, 0, sc.w, endY); }
    ctx.globalAlpha = 1; ctx.fillStyle = C.line;
    for (const c of S.cols) ctx.fillRect(Math.round(c.x) - 0.5, 0, 1, endY);

    // rows: separators of open rows, hover / pin / focus fills
    for (let s = 0; s < N; s++) {
      const h = hs[s], k = S.kt[s];
      if (k <= 0) continue;
      ctx.globalAlpha = k; ctx.fillStyle = C.line;
      ctx.fillRect(BAND, snap(ys[s] + h) - 1 / dpr, W - BAND, 1 / dpr);
    }
    for (const [id, p] of S.pins) {
      const s = S.pos.get(id);
      if (s == null || p.amp <= 0) continue;
      ctx.globalAlpha = 0.08 * p.amp; ctx.fillStyle = C.accent; ctx.fillRect(BAND, ys[s], W - BAND, hs[s]);
      ctx.globalAlpha = p.amp; ctx.fillRect(BAND, ys[s], 2, hs[s]);
    }
    if (focus >= 0) {
      ctx.globalAlpha = C.light ? 0.1 : 0.14; ctx.fillStyle = C.accent; ctx.fillRect(BAND, ys[focus], W - BAND, Math.max(1, hs[focus]));
      if (S.mode === 'key' && !S.over) { ctx.globalAlpha = 0.8; ctx.strokeStyle = C.accent; ctx.lineWidth = 1; ctx.strokeRect(BAND + 0.5, ys[focus] + 0.5, W - BAND - 1, Math.max(1, hs[focus] - 1)); }
    }
    // rows linked to the focus row: a tint across and a tick in the right gutter, colored by link kind
    const linked = focus >= 0 ? rowAt(focus).adj : null;
    if (linked) for (const l of linked) {
      const s = S.pos.get(l.r.id);
      if (s == null) continue;
      const h = hs[s], cy = ys[s] + h / 2, th = Math.max(h, 2.5);
      ctx.globalAlpha = 0.12; ctx.fillStyle = C.kinds[l.k]; ctx.fillRect(BAND, ys[s], W - BAND - GUTTER, h);
      ctx.globalAlpha = 1; ctx.fillRect(W - GUTTER + 2, cy - th / 2, GUTTER - 3, th);
    }

    // group band: outer group 2 px, own group the rest; no gaps, so groups read as bands
    ctx.globalAlpha = 1;
    let last = '';
    for (let s = 0; s < N; s++) {
      const r = rowAt(s), gr = r.g, y = ys[s], h = hs[s];
      const inner = groupColor(gr);
      if (gr.outer) {
        const oc = groupColor(gr.outer);
        if (oc !== last) { ctx.fillStyle = oc; last = oc; }
        ctx.fillRect(0, y, 2, h);
        if (inner !== last) { ctx.fillStyle = inner; last = inner; }
        ctx.fillRect(3, y, BAND - 4, h);
      } else {
        if (inner !== last) { ctx.fillStyle = inner; last = inner; }
        ctx.globalAlpha = gr.folder ? (gr.rank % 2 ? 0.28 : 0.5) : 1;
        ctx.fillRect(0, y, BAND - 1, h);
        ctx.globalAlpha = 1;
      }
    }

    // stripes per column (alpha a: gone once the row shows text); bars of lines and links stay as a faint
    // background under the numbers of an open row
    const barA = (a) => 0.9 * a + 0.2 * (1 - a);
    const cg = cols.group;
    if (cg) for (let s = 0; s < N; s++) {
      const a = S.ks[s]; if (a <= 0) continue;
      const r = rowAt(s), [y, h] = sr(s);
      ctx.fillStyle = groupColor(r.g);
      ctx.globalAlpha = a * (r.g.folder ? (r.g.rank % 2 ? 0.3 : 0.55) : 0.95); ctx.fillRect(cg.x + PAD, y, 10, h);
      ctx.globalAlpha = a * (r.g.folder ? 0.08 : 0.2); ctx.fillRect(cg.x + PAD + 12, y, cg.w - 2 * PAD - 12, h);
    }
    // names on the group bands: a run of stripe rows of one group, tall enough, gets its name written on it
    if (cg) {
      ctx.save();
      ctx.beginPath(); ctx.rect(cg.x + PAD + 12, 0, cg.w - 2 * PAD - 12, endY); ctx.clip();
      ctx.font = C.font; ctx.textBaseline = 'middle'; ctx.fillStyle = C.text;
      for (let s = 0; s < N;) {
        if (S.ks[s] < 1) { s++; continue; }
        const key = rowAt(s).g.key;
        let e = s;
        while (e + 1 < N && S.ks[e + 1] >= 1 && rowAt(e + 1).g.key === key) e++;
        const y0 = ys[s], y1 = ys[e] + hs[e];
        if (y1 - y0 >= 14) {
          const gr = rowAt(s).g;
          ctx.globalAlpha = gr.folder ? 0.6 : 0.9;
          ctx.fillText(gr.name || t('tl.noGroup'), cg.x + PAD + 16, y0 + Math.min(8, (y1 - y0) / 2));
        }
        s = e + 1;
      }
      ctx.restore();
    }
    const cn = cols.name;
    if (cn) {
      const lw = (cn.w - 2 * PAD) / d.nLanes, bw = clamp(lw - (lw > 3 ? 1 : 0), 1.5, 16);
      for (let s = 0; s < N; s++) {
        const a = S.ks[s]; if (a <= 0) continue;
        const r = rowAt(s), [y, h] = sr(s);
        ctx.globalAlpha = a * 0.85; ctx.fillStyle = C.lane(r.lane);
        ctx.fillRect(cn.x + PAD + r.lane * lw, y, bw, h);
      }
    }
    const cl = cols.lines;
    if (cl && (d.maxAdd || d.maxDel)) {
      const span = cl.w - 2 * PAD, qa = Math.sqrt(d.maxAdd), qd = Math.sqrt(d.maxDel), kq = span / (qa + qd || 1);
      const axis = cl.x + PAD + qd * kq;
      ctx.globalAlpha = 0.5; ctx.fillStyle = C.line; ctx.fillRect(Math.round(axis) - 0.5, 0, 1, endY);
      for (const [color, isAdd] of [[C.add, true], [C.del, false]]) {
        ctx.fillStyle = color;
        for (let s = 0; s < N; s++) {
          const r = rowAt(s), v = isAdd ? r.add : r.del;
          if (!v) continue;
          const len = Math.max(1, Math.sqrt(v) * kq), x = isAdd ? axis : axis - len, [y, h] = sr(s);
          ctx.globalAlpha = barA(S.ks[s]); ctx.fillRect(x, y, len, h);
        }
      }
    }
    const cs = cols.state;
    if (cs) for (let s = 0; s < N; s++) {
      const a = S.ks[s]; if (a <= 0) continue;
      const r = rowAt(s), [y, h] = sr(s), neutral = r.state !== 'new' && r.state !== 'mod' && r.state !== 'del';
      ctx.globalAlpha = a * (neutral ? 0.4 : 0.85); ctx.fillStyle = C.st[r.state];
      ctx.fillRect(cs.x + PAD, y, cs.w - 2 * PAD, h);
    }
    const cm = cols.marks;
    if (cm) {
      const slot = (cm.w - 2 * PAD) / Math.max(1, d.marks.length);
      for (let s = 0; s < N; s++) {
        const r = rowAt(s);
        if (!r.marks.length) continue;
        const k = S.kt[s], a = S.ks[s];
        for (const mi of r.marks) {
          ctx.fillStyle = markColor(mi);
          const x0 = cm.x + PAD + mi * slot;
          if (a > 0) { const [y, h] = sr(s); ctx.globalAlpha = a; ctx.fillRect(x0 + 1, y, Math.max(2, slot - 3), h); }
          if (k > 0) {
            const hh = hs[s], cy = hh < 15 ? ys[s] + hh / 2 : ys[s] + clamp((Math.min(hh, ROW) - 15) / 2, 0, 5) + 7.5;
            ctx.globalAlpha = k; ctx.beginPath(); ctx.arc(x0 + slot / 2, cy, Math.min(3.5, hh / 4), 0, Math.PI * 2); ctx.fill();
          }
        }
      }
    }
    const ck = cols.links;
    if (ck && d.nLinks) {
      const span = ck.w - 2 * PAD, mi = d.maxIn, mo = d.maxOut, kq = span / ((mi + mo) || 1), axis = ck.x + PAD + mi * kq;
      ctx.globalAlpha = 0.5; ctx.fillStyle = C.line; ctx.fillRect(Math.round(axis) - 0.5, 0, 1, endY);
      for (let s = 0; s < N; s++) {
        const r = rowAt(s);
        if (!r.nin && !r.nout) continue;
        const [y, h] = sr(s);
        ctx.globalAlpha = barA(S.ks[s]);
        let xo = axis, xi = axis;
        for (let q = 0; q < 5; q++) {
          if (!r.lout[q] && !r.lin[q]) continue;
          ctx.fillStyle = C.kinds[q];
          const lo = r.lout[q] * kq, li = r.lin[q] * kq;
          if (lo) ctx.fillRect(xo, y, lo, h);
          if (li) ctx.fillRect(xi - li, y, li, h);
          xo += lo; xi -= li;
        }
      }
    }
    ctx.globalAlpha = 1;
  }

  // ---------- DOM rows (open rows only) ----------
  function stateLabel(r) {
    if (r.state === 'past') return t('tl.st.past');
    if (r.state === 'code' || r.state === 'proposed') return t('tl.st.' + r.state);
    return t('tl.st.' + (r.stateRaw === 'untracked' ? 'untracked' : r.state));
  }
  function groupSub(gr) {
    if (gr.folder) return t('tl.folder');
    let type = '';
    if (gr.type) { const key = 'mv.ly' + gr.type[0].toUpperCase() + gr.type.slice(1), v = t(key); type = v === key ? gr.type : v; }
    return [type, gr.outer ? gr.outer.name : '', gr.note].filter(Boolean).join(' · ');
  }
  function rowHTML(r) {
    const C = S.C;
    let h = '<div></div>';
    for (const c of S.cols) {
      switch (c.key) {
        case 'group': {
          const gr = r.g, name = gr.folder ? (gr.name || t('tl.noGroup')) : gr.name;
          h += `<div class="tl-c"><div class="tl-l1${gr.folder ? ' tl-fold' : ''}"><i class="tl-chip" style="background:${groupColor(gr)};${gr.folder ? 'opacity:.55' : ''}"></i>${esc(name)}</div>`
            + `<div class="tl-l2">${esc(groupSub(gr))}</div></div>`;
          break;
        }
        case 'name': {
          const same = r.label === r.base;
          h += `<div class="tl-c"><div class="tl-l1"><b>${esc(r.label)}</b>${same ? '' : `<span class="tl-dim"> · ${esc(r.base)}</span>`}<span class="tl-dim">:${r.line}</span></div>`
            + `<div class="tl-l2">${esc(r.file)}</div></div>`;
          break;
        }
        case 'lines': {
          const v = r.bin ? `<span class="tl-dim">${esc(t('tl.binary'))}</span>`
            : (r.add ? `<span style="color:${C.add}">+${r.add}</span>` : '') + (r.add && r.del ? ' ' : '') + (r.del ? `<span style="color:${C.del}">−${r.del}</span>` : '')
            || '<span class="tl-dim">·</span>';
          h += `<div class="tl-c tl-n tl-r"><div class="tl-l1">${v}</div><div class="tl-l2">${r.hunks ? esc(t('tl.hunks', { n: r.hunks })) : ''}</div></div>`;
          break;
        }
        case 'state': {
          const col = C.st[r.state], loud = r.state === 'new' || r.state === 'del';
          h += `<div class="tl-c"><div class="tl-l1"><i class="tl-dot${r.state === 'proposed' ? ' tl-dash' : ''}" style="--c:${col}"></i>`
            + `<span style="color:${loud ? col : 'var(--view-sub)'}">${esc(stateLabel(r))}</span></div>`
            + `<div class="tl-l2">${r.state === 'past' && r.rev ? esc(r.rev) : ''}</div></div>`;
          break;
        }
        case 'marks':
          h += `<div class="tl-c"><div class="tl-l1"></div><div class="tl-l2">${esc(r.marks.map((i) => S.data.marks[i].name).join(' · '))}</div></div>`;
          break;
        case 'links': {
          const kinds = [];
          for (let q = 0; q < 5; q++) { const n = r.lin[q] + r.lout[q]; if (n) kinds.push(`<span style="color:${C.kinds[q]}">${esc(t('tl.k.' + KINDS[q]))} ${n}</span>`); }
          h += `<div class="tl-c tl-n"><div class="tl-l1 tl-ln"><span>${r.nin ? '←' + r.nin : ''}</span><span>${r.nout ? r.nout + '→' : ''}</span></div>`
            + `<div class="tl-l2">${kinds.join(' ')}</div></div>`;
          break;
        }
        case 'why':
          h += `<div class="tl-c"><div class="tl-why">${esc(r.why)}</div></div>`;
          break;
      }
    }
    return h + '<div></div>';
  }
  function syncDom() {
    const N = S.rows.length, ys = S.ys, hs = S.hs, seen = new Set();
    for (let s = 0; s < N; s++) {
      const h = hs[s];
      if (S.kt[s] <= 0) continue;
      const r = rowAt(s);
      let e = S.dom.get(r.id);
      if (!e) {
        const elr = document.createElement('div');
        elr.className = 'tl-row';
        rowsEl.appendChild(elr);
        e = { el: elr, sig: '', y: NaN, h: NaN, k: NaN, on: true, one: null, lh: 0 };
        S.dom.set(r.id, e);
      }
      if (e.sig !== r.sig) { e.el.innerHTML = rowHTML(r); e.sig = r.sig; }
      seen.add(r.id);
      const y = Math.round(ys[s] * 2) / 2, hh = Math.round(h * 2) / 2, k = Math.round(S.kt[s] * 100) / 100;
      if (!e.on) { e.el.style.display = ''; e.on = true; }
      if (y !== e.y || hh !== e.h || k !== e.k) {
        const st = e.el.style, pt = clamp((Math.min(h, ROW) - 15) / 2, 0, 5);
        st.transform = `translateY(${y}px)`;
        st.height = hh + 'px';
        st.paddingTop = pt.toFixed(1) + 'px';
        st.opacity = String(k);
        st.setProperty('--tl-k2', clamp((h - 30) / 8, 0, 1).toFixed(3));
        // short rows: a compact font that fits the row instead of clipped glyphs
        const lh = h < 15 ? Math.max(9, Math.floor(hh)) : 15;
        if (lh !== e.lh) {
          if (lh < 15) { st.setProperty('--tl-lh', lh + 'px'); st.setProperty('--tl-fs', Math.max(8.5, lh - 3) + 'px'); }
          else { st.removeProperty('--tl-lh'); st.removeProperty('--tl-fs'); }
          e.lh = lh;
        }
        const one = h < 32;
        if (one !== e.one) { e.el.classList.toggle('tl-one', one); e.one = one; }
        e.y = y; e.h = hh; e.k = k;
      }
    }
    for (const [id, e] of S.dom) {
      if (seen.has(id) || !e.on) continue;
      e.el.style.display = 'none'; e.on = false;
    }
    if (S.dom.size > 300) for (const [id, e] of S.dom) if (!e.on) { e.el.remove(); S.dom.delete(id); }
  }

  // ---------- frames: only while something moves ----------
  function kick() { if (!S.raf && !S.dead) S.raf = requestAnimationFrame(frame); }
  function frame(now) {
    S.raf = 0;
    if (S.dead) return;
    const dt = S.last ? Math.min(50, now - S.last) : 16;
    const instant = reduced();
    let moving = false;
    const step = (v, to, tau, eps) => {
      if (v === to) return v;
      if (instant) return to;
      const n = v + (to - v) * (1 - Math.exp(-dt / tau));
      if (Math.abs(to - n) < eps) return to;
      moving = true;
      return n;
    };
    S.a = step(S.a, S.aT, TAU_LENS, 0.004);
    S.uc = step(S.uc, S.uT, TAU_GLIDE, 0.01);
    for (const [id, p] of S.pins) {
      p.amp = step(p.amp, p.target, TAU_PIN, 0.004);
      if (p.amp === 0 && p.target === 0) S.pins.delete(id);
    }
    paint();
    if (moving) { S.last = now; S.raf = requestAnimationFrame(frame); } else S.last = 0;
  }
  function paint() {
    if (S.W <= 0 || S.H <= 0) return;
    layout();
    S.hover = S.over ? pick(S.cursorY) : -1;
    draw();
    syncDom();
  }

  function measure() {
    const W = body.clientWidth, H = body.clientHeight;
    if (!W || !H) return false;
    const dpr = Math.max(1, Math.min(3, globalThis.devicePixelRatio || 1));
    if (W !== S.W || H !== S.H || dpr !== S.dpr) {
      S.W = W; S.H = H; S.dpr = dpr;
      cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr);
      cv.style.width = W + 'px'; cv.style.height = H + 'px';
      layoutCols(); drawCols();
    }
    return true;
  }
  // A new height moves every row: the lens center is solved again for the cursor (no glide).
  const ro = new ResizeObserver(() => {
    if (!measure()) return;
    if (S.mode === 'mouse' && S.over) { mouseTarget(); S.uc = S.uT; }
    paint();
  });
  ro.observe(body);

  // ---------- interaction ----------
  const localY = (e) => e.clientY - body.getBoundingClientRect().top;
  function mouseTarget() {
    const N = S.rows.length;
    if (!N || S.H <= 0) return;
    if (S.ys.length !== N + 1) layout();
    S.uT = N * ROW <= S.H ? clamp(S.cursorY / ROW, 0, N - 1e-6) : solveU(S.cursorY);
    if (S.a < 0.02 || Math.abs(S.uT - S.uc) < 2) S.uc = S.uT;
  }
  function onMove(e) {
    S.cursorY = localY(e);
    if (S.mode === 'key' && Math.abs(S.cursorY - S.keyMouseY) < 5) return;   // the keyboard keeps the lens until the mouse really moves
    S.over = true;
    S.mode = 'mouse';
    S.aT = 1;
    mouseTarget();
    kick();
  }
  function onLeave() {
    S.over = false;
    if (S.mode === 'mouse') { S.mode = null; S.aT = 0; }
    kick();
  }
  function togglePin(r) {
    const p = S.pins.get(r.id);
    if (p && p.target > 0) p.target = 0;
    else if (p) p.target = 1;
    else S.pins.set(r.id, { amp: 0, target: 1 });
    drawHead();
    kick();
  }
  function onClick(e) {
    S.cursorY = localY(e);
    layout();
    const s = pick(S.cursorY);
    if (s < 0) return;
    const r = rowAt(s);
    togglePin(r);
    studio.select(r.id);
  }
  function onDbl(e) {
    layout();
    const s = pick(localY(e));
    if (s < 0) return;
    const r = rowAt(s);
    if (r.file) studio.open(r.file, r.line);
  }
  function keyStep(delta, abs) {
    const N = S.rows.length;
    if (!N) return;
    let cur = S.kfId != null ? S.pos.get(S.kfId) : null;
    if (cur == null) cur = S.over && S.hover >= 0 ? S.hover : delta > 0 ? -1 : N;
    const nx = abs != null ? abs : clamp(cur + delta, 0, N - 1);
    S.kfId = rowAt(nx).id;
    S.mode = 'key';
    S.keyMouseY = S.cursorY;
    S.over = false;
    S.aT = 1;
    S.uT = nx + 0.5;
    if (S.a < 0.02) S.uc = S.uT;
    kick();
  }
  function onKey(e) {
    const N = S.rows.length;
    if (!N) return;
    const k = e.key;
    if (k === 'ArrowDown' || k === 'ArrowUp') keyStep(k === 'ArrowDown' ? 1 : -1);
    else if (k === 'PageDown' || k === 'PageUp') keyStep(k === 'PageDown' ? 10 : -10);
    else if (k === 'Home' || k === 'End') keyStep(0, k === 'Home' ? 0 : N - 1);
    else if ((k === ' ' || k === 'Enter') && S.kfId != null) {
      const r = S.rows.find((x) => x.id === S.kfId);
      if (!r) return;
      if (k === ' ') { togglePin(r); studio.select(r.id); } else if (r.file) studio.open(r.file, r.line);
    } else if (k === 'Escape') {
      if (S.mode === 'key') { S.mode = null; S.kfId = null; S.aT = 0; kick(); } else return;
    } else return;
    e.preventDefault();
  }
  function onWheel(e) {
    if (!S.rows.length) return;
    e.preventDefault();
    S.wheelAcc += e.deltaMode === 1 ? e.deltaY * 40 : e.deltaY;
    const n = Math.trunc(S.wheelAcc / 50);
    if (!n) return;
    S.wheelAcc -= n * 50;
    S.cursorY = localY(e);
    keyStep(n);
  }
  function onSort(e) {
    const b = e.target.closest('.tl-col');
    if (!b) return;
    const k = b.dataset.k;
    if (k === S.sort) S.dir = -S.dir;
    else { S.sort = k; S.dir = SORTS[k].num ? -1 : 1; }
    try { localStorage.setItem('table-lens.sort', JSON.stringify({ sort: S.sort, dir: S.dir })); } catch { /* no storage */ }
    resort();
    if (S.mode === 'key' && S.kfId != null) { S.uT = S.uc = S.pos.get(S.kfId) + 0.5; }
    drawCols();
    kick();
  }
  body.addEventListener('mousemove', onMove);
  body.addEventListener('mouseleave', onLeave);
  body.addEventListener('mousedown', () => root.focus({ preventScroll: true }));
  body.addEventListener('click', onClick);
  body.addEventListener('dblclick', onDbl);
  body.addEventListener('wheel', onWheel, { passive: false });
  root.addEventListener('keydown', onKey);
  colsEl.addEventListener('click', onSort);

  // ---------- go ----------
  function setAll(g) {
    S.title = g && g.title;
    setData(g);
    if (!S.C) readTheme();
    drawHead();
    drawEmpty();
    if (S.W) { layoutCols(); drawCols(); }
  }
  readTheme();
  setAll(graph);
  if (measure()) paint();

  return {
    update(g) {
      setAll(g);
      if (S.mode === 'key' && S.kfId != null) S.uT = S.uc = S.pos.get(S.kfId) + 0.5;
      else if (S.mode === 'mouse') mouseTarget();
      kick();
    },
    theme() {
      readTheme();
      for (const e of S.dom.values()) e.sig = '';
      drawHead();
      kick();
    },
    select(id) {
      const s = S.pos.get(id);
      if (s == null) return false;
      keyStep(0, s);
      return true;
    },
    reveal(file) {
      const want = String(file || '').replace(/\\/g, '/').toLowerCase();
      if (!want) return false;
      const r = S.rows.find((x) => { const f = x.file.toLowerCase(); return f === want || f.endsWith('/' + want) || want.endsWith('/' + f); });
      if (!r) return false;
      const p = S.pins.get(r.id);
      if (!p) S.pins.set(r.id, { amp: 0, target: 1 }); else p.target = 1;
      drawHead();
      keyStep(0, S.pos.get(r.id));
      return true;
    },
    state() { return { sort: S.sort, dir: S.dir, pins: [...S.pins].filter(([, p]) => p.target > 0).map(([id]) => id) }; },
    destroy() {
      S.dead = true;
      if (S.raf) cancelAnimationFrame(S.raf);
      ro.disconnect();
      root.remove();
      S.dom.clear();
    },
  };
}
