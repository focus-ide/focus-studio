// Focus · view «Archipelago»: the branch as an archipelago at night, seen from above.
// Meaning groups are islands (nested groups = regions), classes are plots, changes are lights; edges are sea routes.
// The layout is stable (layout.js): new cards are washed ashore at the edge of their island, nothing reshuffles.
// One canvas, drawn only on a change or an interaction; no loop at rest.
// Variations (view.json "variants"): Islands (this file), Countries (countries.js), Relief (relief.js). They share the
// model, the stable layout, the camera, input, tooltip and legend; variant(id) switches in place.
import { buildModel, layoutModel, islandShapes, islandSig, hash, baseOf, hunksOf } from './layout.js';
import { makeCountries } from './countries.js';
import { makeRelief } from './relief.js';

const MODES = ['islands', 'countries', 'relief'];
const pickMode = (v) => (MODES.includes(v) ? v : 'islands');

/** Lines a change touches: [added, deleted] over its hunks (`del` may be text or an array of lines). */
function linesOf(n) {
  let a = 0, d = 0;
  for (const h of hunksOf(n)) {
    a += Math.max(0, +h.add || 0);
    const del = h.del;
    d += Array.isArray(del) ? del.length : typeof del === 'string' && del ? del.replace(/\n$/, '').split('\n').length : 0;
  }
  return [a, d];
}

const KINDS = ['calls', 'field', 'event', 'inspector'];
const PALETTE = [174, 262, 34, 330, 96, 204, 12, 142, 50, 290, 188, 228];

const CSS = `
.arch-root{position:absolute;inset:0;isolation:isolate;overflow:hidden;user-select:none;-webkit-user-select:none;font-family:var(--font-ui);color:var(--view-text)}
.arch-root::before{content:"";position:absolute;inset:0;z-index:-1;pointer-events:none;opacity:var(--glass-view,1);background:var(--view-bg,#0d1230)}
.arch-cv{position:absolute;inset:0;width:100%;height:100%;display:block;cursor:grab;touch-action:none;outline:none}
.arch-cv.drag{cursor:grabbing}.arch-cv.hot{cursor:pointer}
.arch-head{position:absolute;left:14px;top:10px;pointer-events:none;max-width:calc(100% - 90px)}
.arch-title{font-size:13px;font-weight:600;color:var(--view-title);letter-spacing:.02em;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.arch-sub{font-size:11px;color:var(--view-sub);margin-top:2px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.arch-tools{position:absolute;right:10px;top:10px;display:flex;gap:6px}
.arch-btn{width:26px;height:26px;border-radius:7px;background:var(--view-btn-bg);border:1px solid var(--view-btn-border);color:var(--view-btn-text);display:grid;place-items:center;cursor:pointer;padding:0;font:inherit;font-size:13px;line-height:1}
.arch-btn:hover{filter:brightness(1.15)}.arch-btn.on{border-color:var(--view-chip-border)}
.arch-legend{position:absolute;left:10px;bottom:10px;padding:7px 10px 8px;border-radius:9px;background:var(--view-panel-bg);border:1px solid var(--view-btn-border);font-size:10.5px;color:var(--view-sub);display:flex;flex-direction:column;gap:5px;max-width:calc(100% - 90px);box-sizing:border-box}
.arch-legend.off{display:none}
.arch-row{display:flex;flex-wrap:wrap;gap:3px 11px;align-items:center}
.arch-row>i{font-style:normal;color:var(--view-label);opacity:.7;font-size:9.5px;letter-spacing:.08em;text-transform:uppercase;margin-right:2px}
.arch-k{display:inline-flex;align-items:center;gap:5px;white-space:nowrap}
.arch-dot{width:7px;height:7px;border-radius:50%;background:currentColor;box-shadow:0 0 6px currentColor}
.arch-ruin{width:6px;height:6px;border:1.3px solid currentColor;opacity:.75;transform:rotate(10deg)}
.arch-town{width:6px;height:6px;border-radius:50%;background:currentColor;outline:1px solid currentColor;outline-offset:1.5px}
.arch-peak{width:0;height:0;border-left:4.5px solid transparent;border-right:4.5px solid transparent;border-bottom:8px solid currentColor}
.arch-ramp{display:inline-block;width:64px;height:7px;border-radius:4px}
.arch-hint{opacity:.75}
.arch-tip{position:absolute;left:0;top:0;pointer-events:none;max-width:330px;padding:8px 10px 9px;border-radius:9px;background:var(--view-pop-bg);border:1px solid var(--view-btn-border);box-shadow:0 10px 30px rgba(0,0,0,.35);font-size:11.5px;color:var(--view-text);opacity:0;transition:opacity .12s;box-sizing:border-box}
.arch-tip.on{opacity:1}
.arch-tip b{display:block;color:var(--view-title);font-weight:600;font-size:12px}
.arch-tip .f{font-family:var(--font-mono);font-size:10.5px;color:var(--view-sub);margin-top:2px;word-break:break-all}
.arch-tip .w{margin-top:5px;line-height:1.38}
.arch-tip .m{display:flex;gap:4px;margin-top:6px;flex-wrap:wrap}
.arch-chip{padding:0 6px;border-radius:9px;font-size:10px;line-height:15px;border:1px solid currentColor;white-space:nowrap}
.arch-empty{position:absolute;inset:0;display:none;flex-direction:column;align-items:center;justify-content:center;gap:9px;pointer-events:none;color:var(--view-sub);text-align:center;padding:20px}
.arch-empty.on{display:flex}
.arch-empty .t{font-size:15px;color:var(--view-title);opacity:.9;letter-spacing:.03em}
.arch-empty .s{font-size:11.5px;max-width:300px;line-height:1.4}
.arch-rose{position:absolute;right:12px;bottom:12px;width:58px;height:58px;pointer-events:none;opacity:.42;color:var(--view-sub)}
.arch-empty .arch-rose2{width:92px;height:92px;color:var(--view-sub);opacity:.6}
`;

const ROSE = `<svg viewBox="-50 -50 100 100" fill="none" stroke="currentColor"><circle r="34" stroke-width="1" opacity=".55"/><circle r="27" stroke-width=".6" stroke-dasharray="1.5 3" opacity=".7"/>
<path d="M0-44L5-5L0 0L-5-5Z" fill="currentColor" stroke="none"/><path d="M0 44L5 5L0 0L-5 5Z" stroke-width=".9"/><path d="M44 0L5 5L0 0L5-5Z" stroke-width=".9"/><path d="M-44 0L-5 5L0 0L-5-5Z" stroke-width=".9"/>
<text y="-46" text-anchor="middle" font-size="10" fill="currentColor" stroke="none" font-family="sans-serif">N</text></svg>`;

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const ease = (t) => 1 - Math.pow(1 - clamp(t, 0, 1), 3);
const easeIO = (t) => { t = clamp(t, 0, 1); return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2; };
const hsla = (h, s, l, a) => `hsla(${h.toFixed(1)},${s}%,${l}%,${a})`;
const esc = (s) => String(s == null ? '' : s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

export function render(el, graph, studio) {
  studio = studio || {};
  // UI strings: studio.t (the view's strings.json first, then app/i18n)
  const T = (key, vars) => {
    let s = key;
    try { if (typeof studio.t === 'function') s = studio.t(key, vars); } catch (_) { s = key; }
    return s == null ? key : String(s);
  };

  // ---------- DOM ----------
  const root = document.createElement('div');
  root.className = 'arch-root';
  const style = document.createElement('style');
  style.textContent = CSS;
  const cv = document.createElement('canvas');
  cv.className = 'arch-cv';
  cv.tabIndex = -1;
  const head = document.createElement('div');
  head.className = 'arch-head';
  head.innerHTML = '<div class="arch-title"></div><div class="arch-sub"></div>';
  const tools = document.createElement('div');
  tools.className = 'arch-tools';
  tools.innerHTML = '<button class="arch-btn" data-a="legend">i</button><button class="arch-btn" data-a="fit">⤢</button>';
  const legend = document.createElement('div');
  legend.className = 'arch-legend';
  const tip = document.createElement('div');
  tip.className = 'arch-tip';
  const empty = document.createElement('div');
  empty.className = 'arch-empty';
  const rose = document.createElement('div');
  rose.className = 'arch-rose';
  rose.innerHTML = ROSE;
  root.append(style, cv, rose, head, legend, tools, empty, tip);
  el.appendChild(root);
  const ctx = cv.getContext('2d');

  // ---------- state ----------
  let model = null;
  const L = { isl: new Map(), cl: new Map(), pl: new Map(), slot: new Map() };
  const shapeCache = new Map(); // island id -> { sig, sh }
  const cam = { s: 1, x: 0, y: 0 };
  let W = 0, H = 0, dpr = 1, sized = false, userMoved = false;
  let zoomGoal = null, tween = null, raf = 0, lastT = 0;
  let hover = null; // { type: 'c', id } | { type: 'i', id }
  let selected = null;
  let drag = null;
  let lastMove = 0;
  let anims = []; // { kind: 'in'|'out', id, t0, dur, fx, fy, x, y, col }
  let hits = [];
  let routes = [];
  let theme = null;
  let legendOn = null;
  let destroyed = false;
  let savedLayout = false, islandsByAspect = false;
  let mode = pickMode(typeof studio.variant === 'function' ? (() => { try { return studio.variant(); } catch (_) { return undefined; } })() : undefined);
  const alts = {};
  // the current variation's renderer (null = Islands, drawn by this file)
  const cur = () => (mode === 'islands' ? null : alts[mode] || (alts[mode] = (mode === 'countries' ? makeCountries : makeRelief)(api)));
  // islands spread along the panel: wide panel -> wide archipelago, tall narrow one -> tall
  const islandFy = () => {
    const w = W || el.clientWidth, h = H || el.clientHeight;
    return w && h ? clamp((h / w) * 1.05, 0.55, 2.2) : 0.72;
  };
  const sprites = new Map();
  const textCache = new Map();
  const sheetKey = 'archipelago.layout.' + String((graph && graph.title) || 'sheet').slice(0, 80);

  // ---------- persistence of the layout ----------
  function loadLayout() {
    let st = null;
    try { if (typeof studio.viewState === 'function') st = studio.viewState(); } catch (_) { st = null; }
    if (!st || !st.arch) { try { st = JSON.parse(localStorage.getItem(sheetKey) || 'null'); } catch (_) { st = null; } }
    if (!st || !st.arch) return;
    savedLayout = true;
    const put = (m, o) => { for (const [k, v] of Object.entries(o || {})) if (Array.isArray(v)) m.set(k, { x: +v[0] || 0, y: +v[1] || 0 }); };
    put(L.isl, st.isl); put(L.cl, st.cl); put(L.pl, st.pl);
    for (const [k, v] of Object.entries(st.slot || {})) if (Number.isInteger(v) && v >= 0) L.slot.set(k, v);
  }
  function snapshot() {
    const st = { arch: 1, isl: {}, cl: {}, pl: {}, slot: {} };
    if (!model) return st;
    const r = (v) => Math.round(v * 10) / 10;
    for (const isl of model.islands) {
      st.isl[isl.id] = [r(isl.x), r(isl.y)];
      for (const cl of isl.clusters.values()) {
        st.cl[cl.key] = [r(cl.lx), r(cl.ly)];
        for (const p of cl.plots.values()) { st.pl[p.key] = [r(p.lx), r(p.ly)]; for (const id of p.changes) st.slot[id] = L.slot.get(id); }
      }
    }
    return st;
  }
  let saveTimer = 0;
  function saveLayout() {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => {
      if (destroyed) return;
      const st = snapshot();
      try { if (typeof studio.saveViewState === 'function') { studio.saveViewState(st); return; } } catch (_) { /* fall back */ }
      try { localStorage.setItem(sheetKey, JSON.stringify(st)); } catch (_) { /* full or blocked */ }
    }, 900);
  }

  // ---------- theme ----------
  const probe = document.createElement('canvas').getContext('2d');
  function rgba(str, fb) {
    probe.fillStyle = '#010203';
    try { probe.fillStyle = String(str || '').trim() || fb; } catch (_) { probe.fillStyle = fb; }
    let v = probe.fillStyle;
    if (v === '#010203' && str !== '#010203') { probe.fillStyle = fb; v = probe.fillStyle; }
    if (v[0] === '#') return [parseInt(v.slice(1, 3), 16), parseInt(v.slice(3, 5), 16), parseInt(v.slice(5, 7), 16), 1];
    const m = v.match(/[\d.]+/g) || [0, 0, 0, 1];
    return [+m[0], +m[1], +m[2], m[3] != null ? +m[3] : 1];
  }
  function hueOf(str) {
    const [r, g, b] = rgba(str, '#888888').map((v, i) => (i < 3 ? v / 255 : v));
    const mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn;
    if (d < 1e-6) return 210;
    let h = mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
    h *= 60;
    return h < 0 ? h + 360 : h;
  }
  function readTheme() {
    const cs = getComputedStyle(el);
    const v = (n, fb) => (cs.getPropertyValue(n) || '').trim() || fb;
    const bg = rgba(v('--view-bg-solid', '#0d1230'), '#0d1230');
    const lum = (0.2126 * bg[0] + 0.7152 * bg[1] + 0.0722 * bg[2]) / 255;
    const dark = lum < 0.5;
    theme = {
      dark,
      bg: `rgb(${bg[0]},${bg[1]},${bg[2]})`,
      text: v('--view-text', dark ? '#dfe4ff' : '#1d2533'),
      title: v('--view-title', dark ? '#f3f4ff' : '#0b1220'),
      sub: v('--view-sub', dark ? '#a3abd3' : '#566275'),
      label: v('--view-label', dark ? '#cfd5ff' : '#1d2533'),
      line: v('--view-line', dark ? 'rgba(140,150,255,.14)' : '#e1e7f0'),
      font: v('--font-ui', 'system-ui, sans-serif'),
      mono: v('--font-mono', 'monospace'),
      stNew: v('--view-st-new', dark ? '#4ec27a' : '#1f9d48'),
      stMod: v('--view-st-mod', dark ? '#e8c14a' : '#c08d00'),
      stDel: v('--view-st-del', dark ? '#e06c75' : '#d0312d'),
      neutral: dark ? '#cfe3ff' : '#4a5a74',
      route: dark
        ? { calls: '#8fd3ff', field: '#ffcf7a', event: '#e59cff', inspector: '#9ff0c0' }
        : { calls: '#2f6fd0', field: '#b7791f', event: '#9b3fc7', inspector: '#1f8a55' },
    };
    sprites.clear();
    textCache.clear();
  }

  // ---------- model ----------
  function colorOf(c) {
    const n = c.n;
    if (Array.isArray(n.marks)) for (const m of n.marks) { const mk = model.marks.get(String(m)); if (mk && mk.color) return mk.color; }
    if (n.status === 'code') return theme.neutral;
    if (n.status === 'past') return theme.dark ? '#9aa6b8' : '#7b8799';
    return c.state === 'deleted' ? theme.stDel : c.state === 'added' || c.state === 'untracked' ? theme.stNew : theme.stMod;
  }
  function assignHues() {
    const used = new Set();
    for (const isl of model.islands) {
      if (isl.kind === 'islet') { isl.hue = theme.dark ? 212 : 38; isl.sat = theme.dark ? 16 : 26; for (const cl of isl.clusters.values()) cl.hue = isl.hue; continue; }
      let h;
      if (isl.color) h = hueOf(isl.color);
      else {
        let k = hash(isl.id) % PALETTE.length;
        for (let t = 0; t < PALETTE.length && used.has(k); t++) k = (k + 5) % PALETTE.length;
        used.add(k);
        h = PALETTE[k];
      }
      isl.hue = h; isl.sat = 62;
      for (const cl of isl.clusters.values()) cl.hue = cl.region ? (cl.color ? hueOf(cl.color) : (h + 34 + (hash(cl.region) % 3) * 18) % 360) : h;
    }
    for (const c of model.changes.values()) c.col = colorOf(c);
  }
  function endpoint(id) {
    id = String(id);
    const c = model.changes.get(id);
    if (c) return { c };
    const n = model.byId.get(id);
    if (!n) return null;
    if (n.kind === 'group') {
      for (const isl of model.islands) {
        if (isl.id === id) return { isl };
        for (const cl of isl.clusters.values()) if (cl.region === id) return { cl };
      }
      return null;
    }
    if (n.kind === 'module') { const isl = model.islands.find((i) => i.id === '~m:' + id); return isl ? { isl } : null; }
    // class / method: its plot (the first one that holds one of its changes)
    const stack = [id];
    for (let k = 0; stack.length && k < 400; k++) {
      const x = stack.pop();
      const ch = model.changes.get(x);
      if (ch) return { plot: ch };
      for (const kid of model.kids.get(x) || []) stack.push(kid);
    }
    return null;
  }
  function buildRoutes() {
    const agg = new Map();
    for (const e of model.edges) {
      const kind = KINDS.includes(e.kind) ? e.kind : 'calls';
      const a = endpoint(e.from), b = endpoint(e.to);
      if (!a || !b) continue;
      const ca = a.c || a.plot, cb = b.c || b.plot;
      if (ca && cb && ca.plot === cb.plot) continue; // inside one plot = one file: not drawn
      if (ca && cb && ca.n.file && ca.n.file === cb.n.file) continue;
      const key = String(e.from) + '>' + String(e.to) + '>' + kind;
      if (agg.has(key)) { agg.get(key).count++; continue; }
      agg.set(key, { a, b, kind, count: 1, key, ids: [String(e.from), String(e.to)], label: e.label || (e.via ? T('arch.via', { via: e.via }) : ''),
        isl: [islandOfEnd(a), islandOfEnd(b)], sign: hash(key) & 1 ? 1 : -1 });
    }
    routes = [...agg.values()];
  }
  const islandOfEnd = (p) => (p.c ? p.c.island : p.plot ? p.plot.island : p.isl ? p.isl.id : p.cl ? p.cl.island : '');

  function rebuild(g, animate) {
    const old = model;
    model = buildModel(g || {});
    layoutModel(model, L, islandFy());
    for (const c of model.changes.values()) { const [a, d] = linesOf(c.n); c.add = a; c.del = d; c.lines = a + d; }
    assignHues();
    for (const isl of model.islands) {
      const sig = islandSig(isl);
      const c = shapeCache.get(isl.id);
      if (!c || c.sig !== sig) shapeCache.set(isl.id, { sig, sh: islandShapes(isl) });
      let top = Infinity, x0 = Infinity, x1 = -Infinity, y1 = -Infinity;
      for (const cl of isl.clusters.values()) for (const p of cl.plots.values()) {
        top = Math.min(top, p.y - p.r * 1.3); y1 = Math.max(y1, p.y + p.r * 1.3);
        x0 = Math.min(x0, p.x - p.r * 1.3); x1 = Math.max(x1, p.x + p.r * 1.3);
      }
      isl.top = top; isl.bot = y1; isl.cx = (x0 + x1) / 2; isl.x0 = x0; isl.x1 = x1;
      isl.states = { added: 0, modified: 0, deleted: 0 };
      for (const cl of isl.clusters.values()) for (const p of cl.plots.values()) for (const id of p.changes) {
        const st = model.changes.get(id).state;
        isl.states[st === 'untracked' ? 'added' : st in isl.states ? st : 'modified']++;
      }
    }
    for (const id of [...shapeCache.keys()]) if (!model.islands.some((i) => i.id === id)) shapeCache.delete(id);
    buildRoutes();
    if (old && animate) {
      const now = performance.now();
      const drift = mode === 'islands'; // washed ashore from the sea; on the other maps a new one appears in place
      for (const c of model.changes.values()) {
        if (old.changes.has(c.id)) continue;
        const isl = model.islands.find((i) => i.id === c.island);
        let dx = c.x - isl.x, dy = c.y - isl.y;
        const d = Math.hypot(dx, dy) || 1;
        dx /= d; dy /= d;
        const off = drift ? Math.max(70, isl.r - d + 70) : 0;
        anims.push({ kind: 'in', id: c.id, t0: now, dur: 1500, fx: c.x + dx * off, fy: c.y + dy * off });
      }
      for (const c of old.changes.values()) {
        if (model.changes.has(c.id)) continue;
        anims.push({ kind: 'out', id: c.id, t0: now, dur: 800, x: c.x, y: c.y, col: c.col });
      }
      if (hover && hover.type === 'c' && !model.changes.has(hover.id)) setHover(null);
      if (selected && !model.changes.has(selected)) selected = null;
    }
    refreshTexts();
    const V = cur();
    if (V) V.build(); // after the legend: the countries' frame leaves room for it
    saveLayout();
  }

  // ---------- texts (header, legend, empty state) ----------
  function refreshTexts() {
    const nCh = model ? model.changes.size : 0, nIs = model ? model.islands.length : 0;
    const unit = mode === 'countries' ? 'arch.countries' : mode === 'relief' ? 'arch.regions' : 'arch.islands';
    const sfx = mode === 'islands' ? '' : '.' + mode;
    head.querySelector('.arch-title').textContent = (graph && graph.title) || T('arch.name');
    head.querySelector('.arch-sub').textContent = nCh
      ? [T(unit, { n: nIs }), T('arch.changes', { n: nCh }), graph && graph.subtitle].filter(Boolean).join(' · ')
      : (graph && graph.subtitle) || '';
    empty.classList.toggle('on', !nCh);
    empty.innerHTML = `<div class="arch-rose2">${ROSE}</div><div class="t">${esc(T('arch.empty.title' + sfx))}</div><div class="s">${esc(T('arch.empty.sub' + sfx))}</div>`;
    rose.style.display = nCh ? '' : 'none';
    tools.querySelector('[data-a="fit"]').title = T('arch.fit');
    tools.querySelector('[data-a="legend"]').title = T('arch.legend');
    tools.style.display = nCh ? '' : 'none';
    // legend
    const V = cur();
    const parts = V ? V.legend() : [legendStates('arch.lights', 'dot'), legendMarks('dot'), legendRoutes('arch.routes'), legendHint('arch.hint')];
    legend.innerHTML = parts.filter(Boolean).join('');
    applyLegend();
  }
  // legend rows, shared by the variations
  function legendStates(titleKey, shape) {
    const th = theme, used = new Set();
    if (model) for (const c of model.changes.values()) used.add(c.state === 'untracked' ? 'added' : c.state);
    const st = [['added', th.stNew, shape], ['modified', th.stMod, shape], ['deleted', th.stDel, 'ruin']].filter((s) => used.has(s[0]) || s[0] === 'modified');
    return `<div class="arch-row"><i>${esc(T(titleKey))}</i>${st.map(([k, col, sh]) => `<span class="arch-k"><span class="arch-${sh}" style="color:${col}"></span>${esc(T('arch.st.' + k))}</span>`).join('')}</div>`;
  }
  function legendMarks(shape = 'town') {
    if (!model || !model.marks.size) return '';
    const ms = [...model.marks.values()].filter((m) => [...model.changes.values()].some((c) => Array.isArray(c.n.marks) && c.n.marks.includes(m.name)));
    return ms.length ? `<div class="arch-row"><i>${esc(T('arch.marks'))}</i>${ms.map((m) => `<span class="arch-k" title="${esc(m.title || '')}"><span class="arch-${shape}" style="color:${esc(m.color || theme.neutral)}"></span>${esc(m.name)}</span>`).join('')}</div>` : '';
  }
  function legendRoutes(titleKey) {
    const th = theme, kinds = new Set(routes.map((r) => r.kind));
    if (!kinds.size) return '';
    const sw = (k) => {
      const c = th.route[k];
      if (k === 'inspector') return `<svg width="22" height="8"><path d="M1 2.2H21M1 5.8H21" stroke="${c}" stroke-width="1"/></svg>`;
      const da = k === 'field' ? 'stroke-dasharray="1 3.2" stroke-linecap="round"' : k === 'event' ? 'stroke-dasharray="5 3.5"' : '';
      return `<svg width="22" height="8"><path d="M1 4H21" stroke="${c}" stroke-width="1.6" ${da}/></svg>`;
    };
    return `<div class="arch-row"><i>${esc(T(titleKey))}</i>${KINDS.filter((k) => kinds.has(k)).map((k) => `<span class="arch-k">${sw(k)}${esc(T('arch.r.' + k))}</span>`).join('')}</div>`;
  }
  const legendHint = (key) => `<div class="arch-row arch-hint">${esc(T(key))}</div>`;
  function applyLegend() {
    const on = legendOn == null ? W >= 560 || W === 0 : legendOn;
    legend.classList.toggle('off', !on || !model || !model.changes.size);
    tools.querySelector('[data-a="legend"]').classList.toggle('on', on);
  }

  // ---------- camera ----------
  function bounds() {
    if (!model || !model.islands.length) return null;
    const V = cur();
    if (V && V.bounds) { const b = V.bounds(); if (b) return b; }
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const i of model.islands) { x0 = Math.min(x0, i.x - i.r); x1 = Math.max(x1, i.x + i.r); y0 = Math.min(y0, i.y - i.r); y1 = Math.max(y1, i.y + i.r); }
    return { x0, y0, x1, y1 };
  }
  /** The part of the panel "show everything" fits the map into (under the header, above the legend). */
  function fitArea() {
    const tight = mode === 'countries';
    const pad = tight ? 14 : 28, topPad = tight ? 50 : 46;
    const botPad = legend.classList.contains('off') ? (tight ? 14 : 20) : Math.min(H * 0.3, legend.offsetHeight + 14);
    return { pad, topPad, botPad, w: Math.max(40, W - pad * 2), h: Math.max(40, H - topPad - botPad) };
  }
  function fitCam(b) {
    b = b || bounds();
    if (!b || !W || !H) return { s: 1, x: W / 2, y: H / 2 };
    const { pad, topPad, botPad } = fitArea();
    const room = mode === 'countries' ? 0 : 40; // room for the top island's / region's label
    const bw = Math.max(40, b.x1 - b.x0), bh = Math.max(40, b.y1 - b.y0);
    let s = Math.min((W - pad * 2) / bw, (H - topPad - botPad) / bh);
    s = clamp(s, 0.04, 2.6);
    const lab = room / s;
    s = clamp(Math.min((W - pad * 2) / bw, (H - topPad - botPad) / (bh + lab)), 0.04, 2.6);
    const cx = (b.x0 + b.x1) / 2, cy = (b.y0 - room / s + b.y1) / 2;
    return { s, x: W / 2 - cx * s, y: (topPad + H - botPad) / 2 - cy * s };
  }
  const minS = () => Math.min(0.5, fitCam().s * 0.45);
  const MAX_S = 7;
  function flyTo(goal, dur = 420) {
    zoomGoal = null;
    const wc = (c) => ({ x: (W / 2 - c.x) / c.s, y: (H / 2 - c.y) / c.s });
    tween = { t0: performance.now(), dur, from: { s: cam.s, ...wc(cam) }, to: { s: goal.s, ...wc(goal) } };
    kick();
  }
  function stepCamera(now, dt) {
    let moving = false;
    if (tween) {
      const t = (now - tween.t0) / tween.dur, k = easeIO(t);
      const s = Math.exp(Math.log(tween.from.s) + (Math.log(tween.to.s) - Math.log(tween.from.s)) * k);
      const wx = tween.from.x + (tween.to.x - tween.from.x) * k, wy = tween.from.y + (tween.to.y - tween.from.y) * k;
      cam.s = s; cam.x = W / 2 - wx * s; cam.y = H / 2 - wy * s;
      if (t >= 1) tween = null; else moving = true;
    }
    if (zoomGoal) {
      const k = 1 - Math.exp(-dt / 55);
      const ls = Math.log(cam.s) + (Math.log(zoomGoal.s) - Math.log(cam.s)) * k;
      cam.s = Math.abs(ls - Math.log(zoomGoal.s)) < 0.003 ? zoomGoal.s : Math.exp(ls);
      cam.x = zoomGoal.ax - zoomGoal.wx * cam.s; cam.y = zoomGoal.ay - zoomGoal.wy * cam.s;
      if (cam.s === zoomGoal.s) zoomGoal = null; else moving = true;
    }
    return moving;
  }

  // ---------- frame loop: only while something moves ----------
  function kick() { if (!raf && !destroyed) { raf = requestAnimationFrame(frame); } }
  function frame(now) {
    raf = 0;
    if (destroyed) return;
    const dt = lastT ? Math.min(64, now - lastT) : 16;
    lastT = now;
    let more = stepCamera(now, dt);
    anims = anims.filter((a) => now - a.t0 < a.dur);
    if (anims.length) {
      if (getComputedStyle(el).visibility === 'hidden') anims = []; else more = true;
    }
    draw(now);
    if (hover && hasHotEvent && now - lastMove < 4000) more = true;
    if (more) raf = requestAnimationFrame(frame); else lastT = 0;
  }
  let hasHotEvent = false;

  // ---------- drawing ----------
  function sprite(col) {
    let s = sprites.get(col);
    if (s) return s;
    s = document.createElement('canvas');
    s.width = s.height = 64;
    const g = s.getContext('2d');
    const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    const [r, gg, b] = rgba(col, '#ffffff');
    gr.addColorStop(0, `rgba(${r},${gg},${b},0.85)`);
    gr.addColorStop(0.22, `rgba(${r},${gg},${b},0.35)`);
    gr.addColorStop(0.55, `rgba(${r},${gg},${b},0.08)`);
    gr.addColorStop(1, `rgba(${r},${gg},${b},0)`);
    g.fillStyle = gr;
    g.fillRect(0, 0, 64, 64);
    sprites.set(col, s);
    return s;
  }

  function visible(isl, m = 60) {
    const s = cam.s;
    return (isl.x + isl.r + m) * s + cam.x > -40 && (isl.x - isl.r - m) * s + cam.x < W + 40
      && (isl.y + isl.r + m) * s + cam.y > -60 && (isl.y - isl.r - m) * s + cam.y < H + 40;
  }

  function hotIds() {
    const ids = new Set();
    if (hover && hover.type === 'c') ids.add(hover.id);
    if (selected) ids.add(selected);
    return ids;
  }

  function drawSea() {
    const th = theme;
    if (!th.dark) { ctx.fillStyle = 'rgba(64,118,190,0.075)'; ctx.fillRect(0, 0, W, H); }
    else {
      const g = ctx.createRadialGradient(W * 0.72, H * 0.12, 0, W * 0.72, H * 0.12, Math.max(W, H) * 0.9);
      g.addColorStop(0, 'rgba(150,180,255,0.07)');
      g.addColorStop(1, 'rgba(150,180,255,0)');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, W, H);
    }
    graticule(th.dark ? 0.45 : 0.9);
  }
  // graticule: like a sea chart, spacing by zoom (screen space)
  function graticule(alpha) {
    const th = theme;
    let G = 100;
    while (G * cam.s < 110) G *= 2;
    while (G * cam.s > 260) G /= 2;
    ctx.save();
    ctx.strokeStyle = th.line;
    ctx.globalAlpha = alpha;
    ctx.lineWidth = 1;
    ctx.setLineDash(th.dark ? [2, 5] : [3, 4]);
    ctx.beginPath();
    const gx0 = Math.floor(-cam.x / cam.s / G) * G, gy0 = Math.floor(-cam.y / cam.s / G) * G;
    for (let gx = gx0; gx * cam.s + cam.x < W; gx += G) { const x = Math.round(gx * cam.s + cam.x) + 0.5; ctx.moveTo(x, 0); ctx.lineTo(x, H); }
    for (let gy = gy0; gy * cam.s + cam.y < H; gy += G) { const y = Math.round(gy * cam.s + cam.y) + 0.5; ctx.moveTo(0, y); ctx.lineTo(W, y); }
    ctx.stroke();
    ctx.restore();
  }

  function drawIsland(isl, sh, hot) {
    const th = theme, h = isl.hue, sat = isl.sat, px = 1 / cam.s;
    const dk = th.dark;
    ctx.fillStyle = dk ? hsla(h, sat, 55, 0.05) : hsla(h, sat, 48, 0.07);
    ctx.fill(sh.shelf2.fill);
    ctx.fillStyle = dk ? hsla(h, sat, 58, 0.085) : hsla(h, sat, 48, 0.11);
    ctx.fill(sh.shelf.fill);
    // land with moonlight from the upper right
    const g = ctx.createLinearGradient(isl.x + isl.r, isl.y - isl.r, isl.x - isl.r, isl.y + isl.r);
    if (dk) { g.addColorStop(0, hsla(h, Math.round(sat * 0.42), 17, 1)); g.addColorStop(1, hsla(h, Math.round(sat * 0.38), 10, 1)); }
    else { g.addColorStop(0, hsla(h, Math.round(sat * 0.5), 98, 1)); g.addColorStop(1, hsla(h, Math.round(sat * 0.5), 92.5, 1)); }
    ctx.fillStyle = g;
    ctx.fill(sh.coast.fill);
    ctx.fillStyle = dk ? hsla(h, Math.round(sat * 0.45), 60, 0.05) : hsla(h, Math.round(sat * 0.5), 40, 0.04);
    ctx.fill(sh.hill.fill);
    ctx.fill(sh.high.fill);
    ctx.lineWidth = 0.8 * px;
    ctx.strokeStyle = dk ? hsla(h, sat, 70, 0.1) : hsla(h, sat, 35, 0.12);
    ctx.stroke(sh.hill.line);
    // regions (nested groups)
    for (const r of sh.regions) {
      const rh = r.cl.hue;
      ctx.fillStyle = dk ? hsla(rh, 60, 55, 0.06) : hsla(rh, 55, 50, 0.06);
      ctx.fill(r.fill);
      ctx.setLineDash([5 * px, 4 * px]);
      ctx.lineWidth = 1.1 * px;
      ctx.strokeStyle = dk ? hsla(rh, 70, 72, 0.5) : hsla(rh, 55, 38, 0.55);
      ctx.stroke(r.line);
      ctx.setLineDash([]);
    }
    // plots
    const hotPlot = hoverPlot();
    for (const [key, cell] of sh.cells) {
      const ch = cell.cl.hue, on = key === hotPlot;
      ctx.fillStyle = dk ? hsla(ch, 40, on ? 55 : 45, on ? 0.2 : 0.1) : hsla(ch, 45, 55, on ? 0.16 : 0.08);
      ctx.fill(cell.path);
      ctx.lineWidth = (on ? 1.2 : 0.8) * px;
      ctx.strokeStyle = dk ? hsla(ch, 55, 72, on ? 0.5 : 0.22) : hsla(ch, 40, 35, on ? 0.45 : 0.22);
      ctx.stroke(cell.path);
    }
    // coast: soft glow outward, a fine bright rim
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    const k = hot ? 1.6 : 1;
    if (dk) {
      ctx.lineWidth = 11 * px; ctx.strokeStyle = hsla(h, Math.min(95, sat + 20), 62, 0.05 * k); ctx.stroke(sh.coast.line);
      ctx.lineWidth = 4.5 * px; ctx.strokeStyle = hsla(h, Math.min(95, sat + 20), 66, 0.13 * k); ctx.stroke(sh.coast.line);
      ctx.lineWidth = 1.25 * px; ctx.strokeStyle = hsla(h, Math.min(95, sat + 25), hot ? 84 : 76, 0.9); ctx.stroke(sh.coast.line);
    } else {
      ctx.lineWidth = 5 * px; ctx.strokeStyle = hsla(h, sat, 45, 0.1 * k); ctx.stroke(sh.coast.line);
      ctx.lineWidth = 1.2 * px; ctx.strokeStyle = hsla(h, Math.max(25, sat - 10), hot ? 26 : 34, 0.85); ctx.stroke(sh.coast.line);
    }
  }

  function hoverPlot() {
    if (hover && hover.type === 'c') { const c = model.changes.get(hover.id); return c ? c.plot : null; }
    return null;
  }

  // display position of a change (washing in)
  function posOf(c, now) {
    const a = c._anim;
    if (!a) return [c.x, c.y, 1];
    const t = (now - a.t0) / a.dur;
    if (t >= 1) { c._anim = null; return [c.x, c.y, 1]; }
    const k = ease(t * 1.15);
    return [a.fx + (c.x - a.fx) * k, a.fy + (c.y - a.fy) * k, clamp(t * 3, 0, 1)];
  }
  function endPos(p, now) {
    if (p.c) return posOf(p.c, now);
    if (p.plot) return [p.plot.px, p.plot.py, 1];
    if (p.isl) return [p.isl.cx, (p.isl.top + p.isl.bot) / 2, 1];
    if (p.cl) return [p.cl.x, p.cl.y, 1];
    return [0, 0, 1];
  }

  // opts.onlyHot: only the routes of the hovered / selected change (roads of the other maps); opts.casing: a road's
  // light under-stroke in that colour
  function drawRoutes(now, hot, opts = {}) {
    if (!routes.length) return;
    const th = theme, px = 1 / cam.s;
    const many = routes.length > 40;
    const anyHot = hot.size > 0 || (hover && hover.type === 'i');
    const hotIsl = hover && hover.type === 'i' ? hover.id : null;
    hasHotEvent = false;
    ctx.lineCap = 'round';
    for (const r of routes) {
      const isHot = hot.has(r.ids[0]) || hot.has(r.ids[1]) || (hotIsl && (r.isl[0] === hotIsl || r.isl[1] === hotIsl));
      if (opts.onlyHot && !isHot) continue;
      const [ax, ay, aa] = endPos(r.a, now), [bx, by, ba] = endPos(r.b, now);
      const dx = bx - ax, dy = by - ay, len = Math.hypot(dx, dy);
      if (len < 1) continue;
      if (r.kind === 'event' && isHot && hover) hasHotEvent = true;
      const bend = (r.isl[0] === r.isl[1] ? 0.3 : 0.2) * r.sign;
      const nx = -dy / len, ny = dx / len;
      const cx = (ax + bx) / 2 + nx * len * bend, cy = (ay + by) / 2 + ny * len * bend;
      const col = th.route[r.kind];
      const w = (many ? 1 : 1.35) * Math.min(2.2, 1 + (r.count - 1) * 0.35);
      let alpha = (anyHot ? (isHot ? 1 : 0.12) : (many ? 0.26 : 0.4) * clamp(cam.s * 1.3, 0.55, 1)) * Math.min(aa, ba);
      ctx.globalAlpha = alpha;
      if (opts.casing) {
        ctx.save(); ctx.setLineDash([]); ctx.strokeStyle = opts.casing; ctx.lineWidth = (w * 1.25 + 3.2) * px;
        ctx.beginPath(); ctx.moveTo(ax, ay); ctx.quadraticCurveTo(cx, cy, bx, by); ctx.stroke(); ctx.restore();
      }
      ctx.strokeStyle = col;
      if (th.dark && isHot && !opts.casing) {
        ctx.save(); ctx.globalAlpha = alpha * 0.18; ctx.lineWidth = 5 * px; ctx.setLineDash([]);
        ctx.beginPath(); ctx.moveTo(ax, ay); ctx.quadraticCurveTo(cx, cy, bx, by); ctx.stroke(); ctx.restore();
      }
      if (r.kind === 'inspector') {
        ctx.setLineDash([]);
        ctx.lineWidth = 0.85 * px;
        const o = 1.5 * px;
        for (const sgn of [-1, 1]) {
          ctx.beginPath();
          ctx.moveTo(ax + nx * o * sgn, ay + ny * o * sgn);
          ctx.quadraticCurveTo(cx + nx * o * sgn, cy + ny * o * sgn, bx + nx * o * sgn, by + ny * o * sgn);
          ctx.stroke();
        }
      } else {
        ctx.lineWidth = w * px * (isHot ? 1.25 : 1);
        if (r.kind === 'field') ctx.setLineDash([0.5 * px, 4 * px]);
        else if (r.kind === 'event') { ctx.setLineDash([6 * px, 4.5 * px]); ctx.lineDashOffset = isHot && hover ? -((now / 45) % 10.5) * px : 0; }
        else ctx.setLineDash([]);
        ctx.beginPath(); ctx.moveTo(ax, ay); ctx.quadraticCurveTo(cx, cy, bx, by); ctx.stroke();
        ctx.lineDashOffset = 0;
      }
      if (isHot) { // where it goes
        ctx.setLineDash([]);
        const tx = bx - (bx - cx) * 0.001, ty = by - (by - cy) * 0.001;
        const ang = Math.atan2(by - cy, bx - cx);
        const s = 5 * px;
        ctx.fillStyle = col;
        ctx.beginPath();
        ctx.moveTo(tx - Math.cos(ang) * 4 * px, ty - Math.sin(ang) * 4 * px);
        ctx.lineTo(tx - Math.cos(ang) * (4 * px + s) + Math.cos(ang + Math.PI / 2) * s * 0.55, ty - Math.sin(ang) * (4 * px + s) + Math.sin(ang + Math.PI / 2) * s * 0.55);
        ctx.lineTo(tx - Math.cos(ang) * (4 * px + s) - Math.cos(ang + Math.PI / 2) * s * 0.55, ty - Math.sin(ang) * (4 * px + s) - Math.sin(ang + Math.PI / 2) * s * 0.55);
        ctx.closePath(); ctx.fill();
      }
    }
    ctx.setLineDash([]);
    ctx.globalAlpha = 1;
  }

  function coreR() { return clamp(1.7 + 1.55 * Math.sqrt(cam.s), 2.4, 6); }

  function drawLights(now, hot) {
    const th = theme, s = cam.s, r = coreR();
    hits = [];
    const house = s >= 1.7;
    const list = [];
    for (const isl of model.islands) {
      if (!visible(isl)) continue;
      for (const cl of isl.clusters.values()) for (const p of cl.plots.values()) for (const id of p.changes) {
        const c = model.changes.get(id);
        const [wx, wy, al] = posOf(c, now);
        const sx = wx * s + cam.x, sy = wy * s + cam.y;
        if (sx < -20 || sy < -20 || sx > W + 20 || sy > H + 20) continue;
        list.push([c, sx, sy, al]);
        hits.push({ id, sx, sy, c });
      }
    }
    // glow
    if (th.dark) {
      ctx.globalCompositeOperation = 'lighter';
      for (const [c, sx, sy, al] of list) {
        if (c.state === 'deleted') continue;
        const g = r * (hot.has(c.id) ? 7.5 : 5.5) * (c.n.status === 'past' ? 0.6 : 1);
        ctx.globalAlpha = al * (c.n.status === 'past' ? 0.4 : 0.9);
        ctx.drawImage(sprite(c.col), sx - g, sy - g, g * 2, g * 2);
      }
      ctx.globalCompositeOperation = 'source-over';
    } else {
      for (const [c, sx, sy, al] of list) {
        if (c.state === 'deleted') continue;
        const g = r * 3.6;
        ctx.globalAlpha = al * 0.45;
        ctx.drawImage(sprite(c.col), sx - g, sy - g, g * 2, g * 2);
      }
    }
    ctx.globalAlpha = 1;
    // cores / houses / ruins
    for (const [c, sx, sy, al] of list) {
      ctx.globalAlpha = al;
      const st = c.n.status;
      if (c.state === 'deleted') { ruin(sx, sy, r, c.col); continue; }
      if (house) houseAt(sx, sy, r, c.col, st);
      else {
        ctx.beginPath(); ctx.arc(sx, sy, r, 0, Math.PI * 2);
        ctx.fillStyle = c.col; ctx.fill();
        if (th.dark) { ctx.beginPath(); ctx.arc(sx, sy, r * 0.45, 0, Math.PI * 2); ctx.fillStyle = 'rgba(255,255,255,0.85)'; ctx.fill(); }
        else { ctx.lineWidth = 0.9; ctx.strokeStyle = 'rgba(20,30,50,0.45)'; ctx.stroke(); }
      }
      if (st === 'proposed') {
        ctx.setLineDash([2, 2]); ctx.lineWidth = 1; ctx.strokeStyle = c.col;
        ctx.beginPath(); ctx.arc(sx, sy, r + 3.5, 0, Math.PI * 2); ctx.stroke(); ctx.setLineDash([]);
      }
    }
    ctx.globalAlpha = 1;
    drawAnimMarks(r, now);
    drawRings(r);
  }
  // leaving ones fade where they stood; arriving ones leave a ripple (screen space)
  function drawAnimMarks(r, now) {
    const s = cam.s;
    for (const a of anims) {
      const t = (now - a.t0) / a.dur;
      if (a.kind === 'out') {
        const sx = a.x * s + cam.x, sy = a.y * s + cam.y;
        ctx.globalAlpha = (1 - t) * 0.9;
        ctx.beginPath(); ctx.arc(sx, sy, r * (1 + t * 1.5), 0, Math.PI * 2);
        ctx.strokeStyle = a.col; ctx.lineWidth = 1.2; ctx.stroke();
      } else if (t > 0.55) {
        const c = model.changes.get(a.id);
        if (!c) continue;
        const k = (t - 0.55) / 0.45, sx = c.x * s + cam.x, sy = c.y * s + cam.y;
        for (const d of [0, 0.25]) {
          const kk = clamp(k - d, 0, 1);
          if (kk <= 0) continue;
          ctx.globalAlpha = (1 - kk) * 0.7;
          ctx.beginPath(); ctx.ellipse(sx, sy, r + kk * 22, (r + kk * 22) * 0.75, 0, 0, Math.PI * 2);
          ctx.strokeStyle = c.col; ctx.lineWidth = 1.1; ctx.stroke();
        }
      }
    }
    ctx.globalAlpha = 1;
  }
  // hover / selection rings
  function drawRings(r) {
    for (const h of hits) {
      const sel = h.id === selected, hv = hover && hover.type === 'c' && hover.id === h.id;
      if (!sel && !hv) continue;
      ctx.beginPath(); ctx.arc(h.sx, h.sy, r + (sel ? 5 : 4), 0, Math.PI * 2);
      ctx.lineWidth = sel ? 1.8 : 1.2;
      ctx.strokeStyle = sel ? theme.title : h.c.col;
      ctx.stroke();
    }
  }

  function houseAt(x, y, r, col, st) {
    const w = r * 2.1, hb = r * 1.45, roof = r * 1.15;
    const x0 = x - w / 2, yb = y + hb * 0.5;
    ctx.beginPath();
    ctx.moveTo(x0, yb); ctx.lineTo(x0, yb - hb); ctx.lineTo(x, yb - hb - roof); ctx.lineTo(x0 + w, yb - hb); ctx.lineTo(x0 + w, yb); ctx.closePath();
    ctx.fillStyle = col;
    ctx.fill();
    if (theme.dark) {
      ctx.fillStyle = 'rgba(255,250,235,0.9)';
      ctx.fillRect(x - r * 0.32, yb - hb * 0.78, r * 0.64, r * 0.62);
    } else {
      ctx.lineWidth = 0.9; ctx.strokeStyle = 'rgba(20,30,50,0.5)'; ctx.stroke();
      ctx.fillStyle = 'rgba(255,255,255,0.85)';
      ctx.fillRect(x - r * 0.3, yb - hb * 0.75, r * 0.6, r * 0.58);
    }
    if (st === 'past') { ctx.fillStyle = theme.dark ? 'rgba(0,0,0,0.35)' : 'rgba(255,255,255,0.4)'; ctx.fill(); }
  }
  function ruin(x, y, r, col) {
    const s = r * 1.05;
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(0.18);
    ctx.globalAlpha *= theme.dark ? 0.62 : 0.75;
    ctx.strokeStyle = col;
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(-s, -s * 0.2); ctx.lineTo(-s, s); ctx.lineTo(s * 0.25, s);
    ctx.moveTo(s, s * 0.35); ctx.lineTo(s, -s); ctx.lineTo(-s * 0.35, -s);
    ctx.stroke();
    ctx.fillStyle = col;
    ctx.globalAlpha *= 0.35;
    ctx.fillRect(-s * 0.5, -s * 0.5, s, s);
    ctx.restore();
  }

  // ---------- labels (screen space, sizes grow slower than the map) ----------
  function fit(text, font, maxW) {
    const key = font + '|' + maxW + '|' + text;
    let v = textCache.get(key);
    if (v != null) return v;
    ctx.font = font;
    if (ctx.measureText(text).width <= maxW) v = text;
    else {
      let lo = 0, hi = text.length;
      while (lo < hi) { const m = (lo + hi + 1) >> 1; if (ctx.measureText(text.slice(0, m) + '…').width <= maxW) lo = m; else hi = m - 1; }
      v = text.slice(0, lo).trimEnd() + '…';
    }
    if (textCache.size > 4000) textCache.clear();
    textCache.set(key, v);
    return v;
  }
  function haloText(text, x, y, fill, halo, hw) {
    ctx.lineWidth = hw;
    ctx.strokeStyle = halo;
    ctx.strokeText(text, x, y);
    ctx.fillStyle = fill;
    ctx.fillText(text, x, y);
  }

  const haloCol = () => (theme.dark ? 'rgba(4,8,14,0.72)' : 'rgba(255,255,255,0.85)');
  /** Label collision: free(x0, y0, x1, y1) is true (and takes the box) when it overlaps no label placed before. */
  function boxer() {
    const boxes = [];
    return (x0, y0, x1, y1) => {
      for (const b of boxes) if (x0 < b[2] && x1 > b[0] && y0 < b[3] && y1 > b[1]) return false;
      boxes.push([x0, y0, x1, y1]);
      return true;
    };
  }
  /** Card titles (label + why) right of their marks; hot ones first and always. Uses `hits` of this frame. */
  function cardLabels(hot, free, gap = 6) {
    const th = theme, F = th.font, z = Math.sqrt(clamp(cam.s, 0.05, 4)), halo = haloCol(), r = coreR();
    const fsT = clamp(9.5 + 1.2 * z, 10, 12.5), fsW = fsT - 1.2;
    const maxW = clamp(90 + cam.s * 28, 130, 250);
    const hotList = [], rest = [];
    for (const h of hits) (hot.has(h.id) ? hotList : rest).push(h);
    for (const h of hotList.concat(rest)) {
      const c = h.c, n = c.n;
      const x = h.sx + r + gap, y = h.sy + 3;
      const title = fit(String(n.label || baseOf(n.file) || c.id), `600 ${fsT}px ${F}`, maxW);
      const why = n.why ? fit(String(n.why), `400 ${fsW}px ${F}`, maxW) : '';
      ctx.font = `600 ${fsT}px ${F}`;
      let w = ctx.measureText(title).width;
      if (why) { ctx.font = `400 ${fsW}px ${F}`; w = Math.max(w, ctx.measureText(why).width); }
      const hh = why ? fsT + fsW + 3 : fsT;
      if (!free(x - r * 2 - 8, y - fsT, x + w + 2, y - fsT + hh + 3) && !hot.has(h.id)) continue;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'alphabetic';
      ctx.font = `600 ${fsT}px ${F}`;
      haloText(title, x, y, c.state === 'deleted' ? th.sub : th.title, halo, 3);
      if (why) { ctx.font = `400 ${fsW}px ${F}`; haloText(why, x, y + fsW + 3, th.sub, halo, 3); }
    }
  }

  function drawLabels(hot) {
    const th = theme, s = cam.s, F = th.font;
    const halo = haloCol();
    const free = boxer();
    ctx.textBaseline = 'alphabetic';
    ctx.lineJoin = 'round';
    // islands
    const z = Math.sqrt(clamp(s, 0.05, 4));
    for (const isl of model.islands) {
      if (!visible(isl, 120)) continue;
      const islet = isl.kind === 'islet';
      const fs = clamp((islet ? 9 : 10.5) + (islet ? 3 : 4.5) * z, islet ? 9.5 : 11.5, islet ? 13 : 18);
      const x = isl.cx * s + cam.x;
      let y = isl.top * s + cam.y - 7;
      const hv = hover && ((hover.type === 'i' && hover.id === isl.id) || (hover.type === 'c' && model.changes.get(hover.id)?.island === isl.id));
      const name = fit(isl.label, `${islet ? 500 : 650} ${fs}px ${F}`, Math.max(120, (isl.x1 - isl.x0) * s + 60));
      ctx.textAlign = 'center';
      // count line under the name, small
      const cnt = T('arch.changes', { n: isl.count });
      ctx.font = `${islet ? 500 : 650} ${fs}px ${F}`;
      const nw = ctx.measureText(name).width;
      const typeTxt = islet ? '' : [isl.type, isl.note].filter(Boolean).join(' · ');
      const lines = 1 + (typeTxt ? 1 : 0);
      const blockTop = y - fs - (typeTxt ? 13 : 0);
      if (!free(x - nw / 2 - 4, blockTop - 2, x + nw / 2 + 4, y + 14) && !hv) continue;
      // count, right under the name? keep it beside: "Name  12"
      ctx.font = `${islet ? 500 : 650} ${fs}px ${F}`;
      haloText(name, x, y, hv ? th.title : th.dark ? hsla(isl.hue, islet ? 20 : 45, 90, 1) : hsla(isl.hue, islet ? 20 : 45, 20, 1), halo, 3.5);
      if (typeTxt) {
        ctx.font = `600 ${clamp(fs * 0.58, 8.5, 10)}px ${F}`;
        ctx.letterSpacing = '1.6px';
        haloText(typeTxt.toUpperCase(), x, y - fs - 2, th.dark ? hsla(isl.hue, islet ? 20 : 60, 72, 0.85) : hsla(isl.hue, islet ? 20 : 50, 35, 0.9), halo, 3);
        ctx.letterSpacing = '0px';
      }
      ctx.font = `500 ${clamp(fs * 0.62, 9, 10.5)}px ${F}`;
      haloText(cnt, x, y + 12.5, th.sub, halo, 3);
      void lines;
    }
    // regions (nested groups)
    for (const isl of model.islands) {
      if (!visible(isl)) continue;
      for (const cl of isl.clusters.values()) {
        if (!cl.region || isl.clusters.size < 2 || cl.r * s < 42) continue;
        let top = Infinity, bot = -Infinity;
        for (const p of cl.plots.values()) { top = Math.min(top, p.y - p.r * 1.05); bot = Math.max(bot, p.y + p.r * 1.05); }
        const fs = clamp(9 + 2 * z, 9.5, 12.5);
        const x = cl.x * s + cam.x;
        ctx.font = `italic 600 ${fs}px ${F}`;
        ctx.letterSpacing = '0.8px';
        const txt = fit(cl.label, ctx.font, Math.max(80, cl.r * s * 1.8));
        const w = ctx.measureText(txt).width;
        ctx.textAlign = 'center';
        // above the region; if the island's name is there, under it
        for (const y of [top * s + cam.y - 4, bot * s + cam.y + fs + 2]) {
          if (!free(x - w / 2, y - fs, x + w / 2, y + 3)) continue;
          haloText(txt, x, y, th.dark ? hsla(cl.hue, 70, 78, 0.95) : hsla(cl.hue, 55, 30, 0.95), halo, 3);
          break;
        }
        ctx.letterSpacing = '0px';
      }
    }
    // plots (classes) and cards
    const cards = s * 11 >= 25;
    const plotsOn = s >= 0.75;
    if (plotsOn || cards) {
      const fsP = clamp(8.5 + 1.6 * z, 9, 11.5);
      for (const isl of model.islands) {
        if (!visible(isl)) continue;
        const sh = shapeCache.get(isl.id)?.sh;
        for (const cl of isl.clusters.values()) for (const p of cl.plots.values()) {
          if (p.r * s < 26) continue;
          const cell = sh && sh.cells.get(p.key);
          const x = p.x * s + cam.x, y = (cell ? cell.top : p.y - p.r) * s + cam.y + fsP + 3;
          ctx.font = `500 ${fsP}px ${F}`;
          const txt = fit(p.label, ctx.font, Math.max(50, p.r * s * 1.7));
          const w = ctx.measureText(txt).width;
          if (!free(x - w / 2 - 2, y - fsP, x + w / 2 + 2, y + 3)) continue;
          ctx.textAlign = 'center';
          haloText(txt, x, y, th.dark ? hsla(cl.hue, 25, 82, 0.8) : hsla(cl.hue, 30, 28, 0.85), halo, 3);
        }
      }
      if (cards) cardLabels(hot, free);
    }
  }

  function draw(now) {
    if (!W || !H) return;
    now = now || performance.now();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, W, H);
    if (!theme) readTheme();
    const V = cur();
    if (!V) drawSea();
    if (!model || !model.islands.length) { hits = []; return; }
    // arriving lights: attach their animation
    for (const a of anims) if (a.kind === 'in') { const c = model.changes.get(a.id); if (c && !c._anim) c._anim = a; }
    const hot = hotIds();
    if (V) { V.draw(now, hot); ctx.setTransform(dpr, 0, 0, dpr, 0, 0); return; }
    ctx.setTransform(dpr * cam.s, 0, 0, dpr * cam.s, dpr * cam.x, dpr * cam.y);
    const hotIsl = hover ? (hover.type === 'i' ? hover.id : model.changes.get(hover.id)?.island) : null;
    for (const isl of model.islands) {
      if (!visible(isl)) continue;
      const sc = shapeCache.get(isl.id);
      if (sc) drawIsland(isl, sc.sh, isl.id === hotIsl);
    }
    drawRoutes(now, hot);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    drawLights(now, hot);
    drawLabels(hot);
  }

  // ---------- hit testing, tooltip ----------
  function hitAt(x, y) {
    let best = null, bd = Math.max(9, coreR() + 6);
    for (const h of hits) { const d = Math.hypot(h.sx - x, h.sy - y); if (d < bd) { bd = d; best = h; } }
    if (best) return { type: 'c', id: best.id };
    if (!model) return null;
    const wx = (x - cam.x) / cam.s, wy = (y - cam.y) / cam.s;
    const V = cur();
    if (V) { const id = V.region(wx, wy); return id ? { type: 'i', id } : null; }
    for (const isl of model.islands) {
      if (Math.hypot(wx - isl.x, wy - isl.y) > isl.r + 30) continue;
      for (const cl of isl.clusters.values()) for (const p of cl.plots.values()) if (Math.hypot(wx - p.x, wy - p.y) < p.r * 1.35) return { type: 'i', id: isl.id };
    }
    return null;
  }
  function setHover(h, ev) {
    const same = (hover && h && hover.type === h.type && hover.id === h.id) || (!hover && !h);
    hover = h;
    cv.classList.toggle('hot', !!(h && h.type === 'c'));
    if (!h) { tip.classList.remove('on'); }
    else if (!same) fillTip(h);
    if (h && ev) placeTip(ev);
    if (!same) kick();
  }
  function fillTip(h) {
    const th = theme;
    if (h.type === 'c') {
      const c = model.changes.get(h.id);
      if (!c) return;
      const n = c.n;
      const chips = [];
      const stKey = c.state === 'untracked' ? 'untracked' : c.state;
      const stCol = c.state === 'deleted' ? th.stDel : c.state === 'added' || c.state === 'untracked' ? th.stNew : th.stMod;
      chips.push(`<span class="arch-chip" style="color:${stCol}">${esc(T('arch.st.' + stKey))}</span>`);
      if (n.status === 'code') chips.push(`<span class="arch-chip">${esc(T('arch.status.code'))}</span>`);
      if (n.status === 'proposed') chips.push(`<span class="arch-chip">${esc(T('arch.status.proposed'))}</span>`);
      if (n.status === 'past') chips.push(`<span class="arch-chip">${esc(T('arch.status.past', { rev: String(n.rev || '').slice(0, 7) }))}</span>`);
      if (n.binary) chips.push(`<span class="arch-chip">${esc(T('arch.binary'))}</span>`);
      if (c.lines) chips.push(`<span class="arch-chip" style="color:${th.sub}">+${c.add} −${c.del}</span>`);
      for (const m of Array.isArray(n.marks) ? n.marks : []) { const mk = model.marks.get(String(m)); chips.push(`<span class="arch-chip" style="color:${esc((mk && mk.color) || th.neutral)}">${esc(m)}</span>`); }
      const file = n.file ? String(n.file).replace(/\\/g, '/') + (n.line ? ':' + n.line : '') : '';
      tip.innerHTML = `<b>${esc(n.label || baseOf(n.file) || c.id)}</b>${file ? `<div class="f">${esc(file)}</div>` : ''}${n.why ? `<div class="w">${esc(n.why)}</div>` : ''}<div class="m">${chips.join('')}</div>`;
    } else {
      const isl = model.islands.find((i) => i.id === h.id);
      if (!isl) return;
      const typeTxt = isl.kind === 'islet' ? T('arch.folder') : [isl.type, isl.note].filter(Boolean).join(' · ');
      const parts = [T('arch.changes', { n: isl.count })];
      let plots = 0;
      for (const cl of isl.clusters.values()) plots += cl.plots.size;
      parts.push(T('arch.plots', { n: plots }));
      const chips = [];
      if (isl.states.added) chips.push(`<span class="arch-chip" style="color:${th.stNew}">${esc(T('arch.st.added'))} ${isl.states.added}</span>`);
      if (isl.states.modified) chips.push(`<span class="arch-chip" style="color:${th.stMod}">${esc(T('arch.st.modified'))} ${isl.states.modified}</span>`);
      if (isl.states.deleted) chips.push(`<span class="arch-chip" style="color:${th.stDel}">${esc(T('arch.st.deleted'))} ${isl.states.deleted}</span>`);
      tip.innerHTML = `<b>${esc(isl.label)}</b>${typeTxt ? `<div class="f">${esc(typeTxt)}</div>` : ''}<div class="w">${esc(parts.join(' · '))}</div><div class="m">${chips.join('')}</div>`;
    }
    tip.classList.add('on');
  }
  function placeTip(ev) {
    const r = root.getBoundingClientRect();
    let x = ev.clientX - r.left + 14, y = ev.clientY - r.top + 16;
    const tw = tip.offsetWidth, th = tip.offsetHeight;
    if (x + tw > r.width - 6) x = Math.max(6, ev.clientX - r.left - tw - 12);
    if (y + th > r.height - 6) y = Math.max(6, ev.clientY - r.top - th - 12);
    tip.style.transform = `translate(${Math.round(x)}px,${Math.round(y)}px)`;
  }

  // ---------- input ----------
  const local = (e) => { const r = cv.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
  function onDown(e) {
    if (e.button !== 0) return;
    try { cv.setPointerCapture(e.pointerId); } catch (_) { /* gone */ }
    drag = { x0: e.clientX, y0: e.clientY, cx: cam.x, cy: cam.y, moved: false };
    zoomGoal = null; tween = null;
  }
  function onMove(e) {
    lastMove = performance.now();
    if (drag) {
      const dx = e.clientX - drag.x0, dy = e.clientY - drag.y0;
      if (!drag.moved && Math.hypot(dx, dy) > 3) { drag.moved = true; cv.classList.add('drag'); setHover(null); }
      if (drag.moved) { cam.x = Math.round(drag.cx + dx); cam.y = Math.round(drag.cy + dy); userMoved = true; kick(); }
      return;
    }
    const [x, y] = local(e);
    setHover(hitAt(x, y), e);
    if (hover && hasHotEvent) kick();
  }
  function onUp(e) {
    if (!drag) return;
    const d = drag;
    drag = null;
    cv.classList.remove('drag');
    if (d.moved) return;
    const [x, y] = local(e);
    const h = hitAt(x, y);
    if (h && h.type === 'c') {
      selected = h.id;
      try { studio.select(h.id); } catch (_) { /* window side */ }
    } else selected = null;
    kick();
  }
  function onDbl(e) {
    const [x, y] = local(e);
    const h = hitAt(x, y);
    if (h && h.type === 'c') {
      const c = model.changes.get(h.id);
      if (c && c.n.file) try { studio.open(c.n.file, c.n.line || 1); } catch (_) { /* window side */ }
      return;
    }
    if (h && h.type === 'i') {
      const isl = model.islands.find((i) => i.id === h.id);
      if (isl) {
        // already looking at it: back to everything (on the countries map there is no empty sea to click)
        const goal = fitCam({ x0: isl.x - isl.r, x1: isl.x + isl.r, y0: isl.y - isl.r, y1: isl.y + isl.r });
        const there = Math.abs(Math.log(goal.s / cam.s)) < 0.08 && Math.hypot(goal.x - cam.x, goal.y - cam.y) < 30;
        flyTo(there ? fitCam() : goal);
        return;
      }
    }
    flyTo(fitCam());
  }
  function onWheel(e) {
    e.preventDefault();
    if (!model || !model.islands.length) return;
    const [ax, ay] = local(e);
    const d = e.deltaY * (e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? 400 : 1);
    const base = zoomGoal ? zoomGoal.s : cam.s;
    const ns = clamp(base * Math.exp(-d * 0.0017), minS(), MAX_S);
    tween = null;
    zoomGoal = { s: ns, ax, ay, wx: (ax - cam.x) / cam.s, wy: (ay - cam.y) / cam.s };
    userMoved = true;
    setHover(null);
    kick();
  }
  function onLeave() { if (!drag) setHover(null); }
  function onTool(e) {
    const b = e.target.closest('.arch-btn');
    if (!b) return;
    if (b.dataset.a === 'fit') flyTo(fitCam());
    if (b.dataset.a === 'legend') { legendOn = !legend.classList.contains('off') ? false : true; applyLegend(); }
  }
  cv.addEventListener('pointerdown', onDown);
  cv.addEventListener('pointermove', onMove);
  cv.addEventListener('pointerup', onUp);
  cv.addEventListener('pointercancel', onUp);
  cv.addEventListener('pointerleave', onLeave);
  cv.addEventListener('dblclick', onDbl);
  cv.addEventListener('wheel', onWheel, { passive: false });
  tools.addEventListener('click', onTool);

  // ---------- size ----------
  function resize() {
    const w = el.clientWidth, h = el.clientHeight;
    if (!w || !h) return;
    const nd = Math.min(2, window.devicePixelRatio || 1);
    if (w === W && h === H && nd === dpr) return;
    const wc = W && H ? { x: (W / 2 - cam.x) / cam.s, y: (H / 2 - cam.y) / cam.s } : null;
    W = w; H = h; dpr = nd;
    cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr);
    applyLegend();
    // islands were placed before the panel had a size: place them once more for its proportions (nothing saved yet)
    if (!islandsByAspect && !savedLayout && model && model.islands.length) { L.isl.clear(); rebuild(graph, false); }
    else { const V = cur(); if (V && V.resized && model) V.resized(); }
    islandsByAspect = true;
    if (!sized || !userMoved) { Object.assign(cam, fitCam()); sized = true; }
    else if (wc) { cam.x = W / 2 - wc.x * cam.s; cam.y = H / 2 - wc.y * cam.s; }
    draw();
  }
  const ro = typeof ResizeObserver === 'function' ? new ResizeObserver(() => resize()) : null;
  if (ro) ro.observe(el);

  // ---------- what the other variations (countries.js, relief.js) use ----------
  const api = {
    ctx,
    get model() { return model; },
    get cam() { return cam; },
    get theme() { return theme; },
    get W() { return W; },
    get H() { return H; },
    get hover() { return hover; },
    get selected() { return selected; },
    get routes() { return routes; },
    setHits(h) { hits = h; },
    worldTf() { ctx.setTransform(dpr * cam.s, 0, 0, dpr * cam.s, dpr * cam.x, dpr * cam.y); },
    screenTf() { ctx.setTransform(dpr, 0, 0, dpr, 0, 0); },
    T, esc, hsla, clamp, fit, haloText, haloCol, boxer, coreR, posOf, ruin, graticule, fitArea,
    cardLabels, drawRings, drawAnimMarks, drawRoutes,
    legendStates, legendMarks, legendRoutes, legendHint,
  };

  // ---------- start ----------
  readTheme();
  loadLayout();
  islandsByAspect = !!(el.clientWidth && el.clientHeight);
  rebuild(graph, false);
  resize();

  return {
    update(g) {
      if (destroyed) return;
      const wasEmpty = !model || !model.islands.length;
      graph = g || { nodes: [], edges: [] };
      rebuild(graph, true);
      if (wasEmpty && model.islands.length && W) { Object.assign(cam, fitCam()); userMoved = false; }
      kick();
    },
    select(id) {
      if (!model || !model.changes.has(String(id))) return false;
      selected = String(id);
      const c = model.changes.get(selected);
      const sx = c.x * cam.s + cam.x, sy = c.y * cam.s + cam.y;
      if (sx < 30 || sy < 30 || sx > W - 30 || sy > H - 30) flyTo({ s: Math.max(cam.s, 1.4), x: W / 2 - c.x * Math.max(cam.s, 1.4), y: H / 2 - c.y * Math.max(cam.s, 1.4) });
      kick();
      return true;
    },
    reveal(file) {
      if (!model || !file) return false;
      const want = String(file).replace(/\\/g, '/').toLowerCase();
      for (const c of model.changes.values()) {
        const f = String(c.n.file || '').replace(/\\/g, '/').toLowerCase();
        if (f && (f === want || f.endsWith('/' + want) || want.endsWith('/' + f))) {
          selected = c.id;
          const s = Math.max(cam.s, 1.6);
          flyTo({ s, x: W / 2 - c.x * s, y: H / 2 - c.y * s });
          return true;
        }
      }
      return false;
    },
    theme() { readTheme(); if (model) assignHues(); refreshTexts(); const V = cur(); if (V && model) V.build(); draw(); },
    state() { return snapshot(); },
    /** Another variation from the right-click menu: switched in place, the camera and the selection kept. */
    variant(v) {
      const next = pickMode(v);
      if (destroyed || next === mode) return;
      mode = next;
      setHover(null);
      refreshTexts();
      const V = cur();
      if (V && model) V.build();
      if (!userMoved && W) Object.assign(cam, fitCam()); // still at "everything": fit this map
      kick();
    },
    destroy() {
      destroyed = true;
      if (raf) cancelAnimationFrame(raf);
      raf = 0;
      clearTimeout(saveTimer);
      if (ro) ro.disconnect();
      cv.removeEventListener('pointerdown', onDown);
      cv.removeEventListener('pointermove', onMove);
      cv.removeEventListener('pointerup', onUp);
      cv.removeEventListener('pointercancel', onUp);
      cv.removeEventListener('pointerleave', onLeave);
      cv.removeEventListener('dblclick', onDbl);
      cv.removeEventListener('wheel', onWheel);
      tools.removeEventListener('click', onTool);
      root.remove();
      sprites.clear();
      textCache.clear();
      shapeCache.clear();
    },
  };
}
