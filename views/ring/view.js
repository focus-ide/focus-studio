// Focus view "Ring of links": the branch's changes as a radial hierarchy (group > folder > class > method), the
// changes as ticks on the rim, links between them as hierarchically bundled B-splines (Holten 2006) in the disk.
// Plain SVG. Nothing runs at rest: frames only while an animation, a zoom or a pan is going on.
// Variations (view.json "variants"): Ring (this file), Sunburst (sunburst.js), Icicle (icicle.js); render() at the end
// mounts the chosen one and switches between them in place, keeping the selection.
import { TAU, buildTree, layoutAngles } from './layout.js';
import { NS, KINDS, KIND_COLOR, STATE, BASE_CSS, P, f2, clamp, pt, sector, labelArc, rgbOf, lum, darken } from './common.js';
import { renderSunburst } from './sunburst.js';
import { renderIcicle } from './icicle.js';

const INNER = ['group', 'sub', 'module', 'class', 'method'];
const TRACK_H = { group: 18, sub: 13, module: 15, class: 12, method: 10 };
const FS = { group: 9.6, sub: 8.4, module: 9.2, class: 8.4, method: 7.8 };   // label size at zoom 1 (screen px)
const CAP = { group: 11.4, sub: 8.4, module: 9.6, class: 7.8, method: 6.4 };
const CLASS_WIDE = 38, AGG_MIN = 80, AGG_ZOOM = 1.8;  // class track with radial labels; strands above this many links, below this zoom  // the most a label may take of its track
const WEIGHT = { group: 650, sub: 600, module: 500, class: 500, method: 500 };
const SPACING = { group: 0.09, sub: 0.04, module: 0, class: 0, method: 0 };   // letter-spacing, em
const R_RIM = 300, TICK = 10, EXT = 414, LEAF_FS = 9.5, BETA = 0.85, PAD = 0.75;

const CSS = BASE_CSS + `
.rg-svg{position:absolute;inset:0;width:100%;height:100%;display:block;touch-action:none}
.rg-svg.rg-pt{cursor:pointer}
.rg-svg.rg-pan{cursor:grabbing}
.rg-svg text{font-family:var(--font-ui,system-ui,sans-serif)}
.rg-guide{fill:none;stroke:var(--view-line,rgba(140,150,255,.16));stroke-width:1px;vector-effect:non-scaling-stroke}
.rg-guide.rg-d{stroke-dasharray:1 4;stroke-linecap:round}
.rg-arc,.rg-tick,.rg-mark,.rg-edge{transition:opacity .14s ease}
.rg-a-group{fill-opacity:.9}.rg-a-sub{fill-opacity:.6}.rg-a-module{fill-opacity:.34}.rg-a-class{fill-opacity:.22}.rg-a-method{fill-opacity:.16}
.rg-light .rg-a-group{fill-opacity:.88}.rg-light .rg-a-sub{fill-opacity:.55}.rg-light .rg-a-module{fill-opacity:.26}.rg-light .rg-a-class{fill-opacity:.17}.rg-light .rg-a-method{fill-opacity:.13}
.rg-edge{fill:none;stroke-linecap:round;stroke-width:var(--rg-ew,1.3px);opacity:var(--rg-eo,.6);vector-effect:non-scaling-stroke}
.rg-dim .rg-edge{opacity:.045}
.rg-dim .rg-edge.on{opacity:1;stroke-width:2.2px}
.rg-strand{fill:none;stroke-linecap:round;opacity:.5;vector-effect:non-scaling-stroke;display:none;transition:opacity .14s ease}
.rg-agg .rg-strand{display:inline}
.rg-agg .rg-edge{display:none}
.rg-agg.rg-dim .rg-edge.on{display:inline}
.rg-dim .rg-strand{opacity:.07}
.rg-dim .rg-arc:not(.on){opacity:.2}
.rg-dim .rg-tick:not(.on),.rg-dim .rg-mark:not(.on){opacity:.2}
.rg-dim .rg-al:not(.on){opacity:.22}
.rg-al-group,.rg-al-sub{font-weight:650}
.rg-al-group{font-size:min(calc(var(--rg-z,1)*9.6px),11.4px);letter-spacing:.09em}
.rg-al-sub{font-size:min(calc(var(--rg-z,1)*8.4px),8.4px);letter-spacing:.04em;font-weight:600}
.rg-al-module{font-size:min(calc(var(--rg-z,1)*9.2px),9.6px);fill:var(--view-text,#c8cde8)}
.rg-al-class{font-size:min(calc(var(--rg-z,1)*8.4px),7.8px);fill:var(--view-text,#c8cde8);opacity:.85}
.rg-al-method{font-size:min(calc(var(--rg-z,1)*7.8px),6.4px);fill:var(--view-text,#c8cde8);opacity:.8}
.rg-ll{fill:var(--view-sub,#8f96b8);font-size:calc(var(--rg-z,1)*9.5px)}
.rg-dim .rg-ll:not(.on){opacity:.18}
.rg-dim .rg-ll.on{fill:var(--view-title,#fff);font-weight:600}
.rg-moving .rg-al,.rg-moving .rg-ll{opacity:0!important}
.rg-spoke{fill:none;stroke:var(--view-title,#fff);stroke-width:1px;opacity:.45;stroke-dasharray:2 3;vector-effect:non-scaling-stroke}
.rg-sel{fill:none;stroke:var(--view-title,#fff);stroke-width:1.4px;vector-effect:non-scaling-stroke}
.rg-c1{fill:var(--view-title,#fff);font-weight:250;font-size:54px;letter-spacing:-.02em}
.rg-c2{fill:var(--view-sub,#8f96b8);font-size:10px;letter-spacing:.22em}
.rg-c3{fill:var(--view-sub,#8f96b8);font-size:10.5px;opacity:.7}
`;

let seq = 0;

/** d3.curveBundle: straighten the control points by beta, then a uniform cubic B-spline through them. */
function bundle(pts, beta) {
  const n = pts.length - 1;
  if (n < 1) return '';
  const [x0, y0] = pts[0], dx = pts[n][0] - x0, dy = pts[n][1] - y0;
  const q = pts.map((p, i) => [beta * p[0] + (1 - beta) * (x0 + (i / n) * dx), beta * p[1] + (1 - beta) * (y0 + (i / n) * dy)]);
  let d = '', a0 = 0, b0 = 0, a1 = 0, b1 = 0, st = 0;
  const bez = (x, y) => {
    d += `C${f2((2 * a0 + a1) / 3)},${f2((2 * b0 + b1) / 3)} ${f2((a0 + 2 * a1) / 3)},${f2((b0 + 2 * b1) / 3)} ${f2((a0 + 4 * a1 + x) / 6)},${f2((b0 + 4 * b1 + y) / 6)}`;
  };
  for (const [x, y] of q) {
    if (st === 0) { d += `M${f2(x)},${f2(y)}`; st = 1; } else if (st === 1) st = 2;
    else { if (st === 2) { d += `L${f2((5 * a0 + a1) / 6)},${f2((5 * b0 + b1) / 6)}`; st = 3; } bez(x, y); }
    a0 = a1; a1 = x; b0 = b1; b1 = y;
  }
  if (st === 3) bez(a1, b1);
  if (st >= 2) d += `L${f2(a1)},${f2(b1)}`;
  return d;
}

function renderRing(el, graph0, studio, init = {}) {
  const uid = 'rg' + ++seq;
  const svgEl = (tag, attrs, parent) => {
    const e = document.createElementNS(NS, tag);
    if (attrs) for (const k in attrs) e.setAttribute(k, attrs[k]);
    if (parent) parent.appendChild(e);
    return e;
  };
  const div = (cls, parent, text) => {
    const e = document.createElement('div');
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    if (parent) parent.appendChild(e);
    return e;
  };

  // ---- strings: studio.t reads this view's strings.json ({name} substitutions, plural forms "one|few|many" by vars.n) ----
  const T = (k, vars) => (typeof studio.t === 'function' ? String(studio.t(k, vars)) : k);
  // ---- DOM ----
  el.textContent = '';
  const style = document.createElement('style');
  style.textContent = CSS;
  el.appendChild(style);
  const root = div('rg-root', el);
  const svg = svgEl('svg', { class: 'rg-svg' }, root);
  const defs = svgEl('defs', null, svg);
  const cam = svgEl('g', null, svg);
  const guidesG = svgEl('g', null, cam);
  const strandsG = svgEl('g', null, cam);
  const edgesG = svgEl('g', null, cam);
  const arcsG = svgEl('g', null, cam);
  const ticksG = svgEl('g', null, cam);
  const marksG = svgEl('g', null, cam);
  const spokes = svgEl('path', { class: 'rg-spoke', d: '' }, cam);
  const selPath = svgEl('path', { class: 'rg-sel', d: '' }, cam);
  const alG = svgEl('g', null, cam);
  const llG = svgEl('g', null, cam);
  const centerG = svgEl('g', { 'text-anchor': 'middle' }, cam);
  const head = div('rg-head', root);
  const titleEl = div('rg-title', head);
  const statsEl = div('rg-stats', head);
  const legend = div('rg-legend', root);
  const tip = div('rg-tip', root);
  const measureCtx = document.createElement('canvas').getContext('2d');

  // ---- state ----
  let graph = graph0 || { nodes: [], edges: [] };
  let tree = null, edges = [], light = false, colors = null;
  let tracks = {}, trackTypes = [], R0p = 200, rimIn = R_RIM - TICK, rimOut = R_RIM, RM = R_RIM + 5, RL = R_RIM + 12, inR = {};
  let focusKey = null, hoverN = null, selKey = init.sel != null ? 'L:' + init.sel : null, moving = false, dead = false;
  const view = { k: 1, x: 0, y: 0 };
  let W = 0, H = 0, CY = 0, k0 = 1;
  const arcEls = new Map(), labEls = new Map(), tickEls = new Map(), markEls = new Map(), llEls = new Map(), edgeEls = new Map(), strandEls = new Map();
  let strands = [];
  let hiEls = [];
  let lastPtr = null;

  // ---- frame scheduler: rAF only while something moves ----
  const tasks = new Set();
  let raf = 0;
  const kick = () => { if (!raf && !dead) raf = requestAnimationFrame(tick); };
  function tick(now) {
    raf = 0;
    for (const t of [...tasks]) if (!t(now)) tasks.delete(t);
    if (tasks.size) kick();
  }
  let camQueued = false;
  const camTask = () => { camQueued = false; applyCam(); return false; };
  const queueCam = () => { if (!camQueued) { camQueued = true; tasks.add(camTask); kick(); } };
  let relabelTimer = 0;
  const relabelSoon = () => { clearTimeout(relabelTimer); relabelTimer = setTimeout(() => { if (!moving) relabel(); }, 150); };

  const S = () => k0 * view.k;
  function measure() {
    const r = root.getBoundingClientRect();
    W = r.width; H = r.height;
    // A tall panel: the ring sits between the header and the legend; a wide one: centered, the legend in a corner.
    const hh = head.offsetHeight + 18, lh = legend.offsetHeight + 18;
    const tall = H - hh - lh >= W * 0.8;
    const top = tall ? hh : 0, box = tall ? H - hh - lh : H;
    CY = top + box / 2;
    k0 = fitScale(Math.min(W, box) / 2 - 6);
  }
  /** Fit scale: the rim labels keep about their screen size (world size x s^-0.7), so with long names the ring
   *  shrinks until the longest one fits instead of running off a narrow panel. */
  function fitScale(half) {
    const k = Math.max(0.05, half / EXT);
    if (!tree || !tree.lists.leaf.length) return k;
    if (!fontFamily) fontFamily = getComputedStyle(svg).fontFamily || 'sans-serif';
    let longest = 0;
    for (const n of tree.lists.leaf) {
      const lab = n.label.length > 30 ? n.label.slice(0, 29) + '…' : n.label;
      longest = Math.max(longest, textW(lab, 'class') * (LEAF_FS / FS.class));
    }
    const need = (x) => x * (RL + 4) + longest * Math.pow(x, 0.3);
    if (need(k) <= half) return k;
    let lo = 0.02, hi = k;
    for (let i = 0; i < 24; i++) { const m = (lo + hi) / 2; if (need(m) <= half) lo = m; else hi = m; }
    return lo;
  }
  function applyCam() {
    if (!W) return;
    const s = S();
    cam.setAttribute('transform', `translate(${f2(W / 2 + view.x)},${f2(CY + view.y)}) scale(${s.toFixed(5)})`);
    svg.style.setProperty('--rg-z', Math.pow(s, -0.7).toFixed(4));
    svg.classList.toggle('rg-agg', strands.length > 0 && view.k < AGG_ZOOM);
  }

  // ---- colors ----
  function readColors() {
    const cs = getComputedStyle(root);
    const bg = rgbOf(cs.getPropertyValue('--view-bg-solid')) || rgbOf(cs.getPropertyValue('--bg'));
    light = !!bg && lum(bg) > 0.55;
    root.classList.toggle('rg-light', light);
    const st = {};
    for (const k in STATE) st[k] = cs.getPropertyValue(STATE[k][0]).trim() || (light ? STATE[k][2] : STATE[k][1]);
    st.code = cs.getPropertyValue('--view-sub').trim() || '#8f96b8';
    st.prop = cs.getPropertyValue('--accent').trim() || '#8b7bff';
    colors = { st, kind: KIND_COLOR[light ? 'light' : 'dark'], text: cs.getPropertyValue('--view-title').trim() || '#fff' };
  }
  const tint = (c) => (light ? darken(c, 0.18) : c);
  const ink = (c) => { const v = rgbOf(c); return v && lum(v) > 0.52 ? 'rgba(8,12,28,.84)' : 'rgba(255,255,255,.95)'; };
  const markColor = (name) => {
    const m = (graph.marks || []).find((x) => x && x.name === name);
    return m && m.color ? tint(m.color) : null;
  };

  // ---- geometry ----
  function computeTracks() {
    trackTypes = INNER.filter((t) => t === 'module' || t === 'class' || tree.has[t]);
    rimOut = R_RIM; rimIn = R_RIM - TICK;
    let r = rimIn - 5;
    tracks = {};
    const wide = tree.lists.class.length > 16;  // many classes: a thick class track, its labels may stand radially
    for (const t of [...trackTypes].reverse()) {
      const h = t === 'class' && wide ? CLASS_WIDE : TRACK_H[t];
      tracks[t] = { r1: r, r0: r - h };
      r = tracks[t].r0 - 2.5;
    }
    R0p = r - 1.5;
    RM = rimOut + 5; RL = rimOut + 11;
    inR = {};
    // Bundle control points: each level of the hierarchy on its own inner radius (outer levels nearer the rim).
    trackTypes.forEach((t, i) => { inR[t] = R0p * (trackTypes.length === 1 ? 0.6 : 0.42 + (0.46 * i) / (trackTypes.length - 1)); });
  }
  const mid = (n) => (n.c0 + n.c1) / 2;
  // Control point of a segment: the centroid of its arc (r * sin(h) / h, h = half span), so wide segments pull to the
  // center and a full ring sits in it instead of dragging every bundle toward its mid-angle.
  const ptOf = (n) => {
    if (n.type === 'root') return [0, 0];
    if (n.type === 'leaf') return P(R0p, mid(n));
    const h = Math.max(1e-6, (n.c1 - n.c0) / 2);
    return P(inR[n.type] * Math.sin(Math.min(h, Math.PI)) / Math.min(h, Math.PI), mid(n));
  };
  function edgeD(ed) {
    const up = [];
    for (let n = ed.a; n; n = n.parent) up.push(n);
    const set = new Set(up), down = [];
    let m = ed.b;
    while (m && !set.has(m)) { down.push(m); m = m.parent; }
    const pts = [];
    // The root is not a control point: links between two groups run as one strand from group point to group point.
    for (const n of up) { if (n === m) { if (n.type !== 'root') pts.push(ptOf(n)); break; } pts.push(ptOf(n)); }
    for (let i = down.length - 1; i >= 0; i--) pts.push(ptOf(down[i]));
    return bundle(pts, ed.beta);
  }
  /** The two children of the lowest common ancestor (null when one end contains the other) and the ancestor. */
  function sides(a, b) {
    const up = [];
    for (let n = a; n; n = n.parent) up.push(n);
    const set = new Set(up);
    let cb = null, m = b;
    while (m && !set.has(m)) { cb = m; m = m.parent; }
    const ca = up[up.indexOf(m) - 1] || null;
    return [ca, cb, m];
  }
  function strandD(st) {
    const pts = [P(R0p, mid(st.a)), ptOf(st.a)];
    if (st.lca && st.lca.type !== 'root') pts.push(ptOf(st.lca));
    pts.push(ptOf(st.b), P(R0p, mid(st.b)));
    return bundle(pts, BETA);
  }
  function applyGeometry() {
    if (!tree) return;
    for (const t of trackTypes) {
      const { r0, r1 } = tracks[t];
      for (const n of tree.lists[t]) { const e = arcEls.get(n.key); if (e) e.setAttribute('d', sector(r0, r1, n.c0, n.c1, PAD)); }
    }
    for (const n of tree.lists.leaf) {
      const a = mid(n), span = n.c1 - n.c0;
      const t = tickEls.get(n.key);
      if (t) {
        t.setAttribute('d', `M${pt(P(rimIn, a))}L${pt(P(rimOut, a))}`);
        t.setAttribute('stroke-width', f2(clamp(span * rimOut * 0.62, 0.9, 5)));
      }
      const m = markEls.get(n.key);
      if (m) { const p = P(RM, a); m.setAttribute('cx', f2(p[0])); m.setAttribute('cy', f2(p[1])); m.setAttribute('r', f2(clamp(span * RM * 0.3, 0.9, 2.4))); }
    }
    for (const ed of edges) ed.el.setAttribute('d', edgeD(ed));
    for (const st of strands) st.el.setAttribute('d', strandD(st));
    drawSel();
  }
  function drawSel() {
    const n = selKey && tree ? tree.byKey.get(selKey) : null;
    if (!n) { selPath.setAttribute('d', ''); return; }
    const a = mid(n), w = Math.max((n.c1 - n.c0) / 2, 3.2 / rimOut);
    selPath.setAttribute('d', sector(rimIn - 2.5, rimOut + 2.5, a - w, a + w, 0));
  }

  // ---- labels (after zoom settles and after animations) ----
  const widthCache = new Map();
  let labSeq = 0;
  let fontFamily = '';
  function textW(s, type) {
    const k = type + '\u0001' + s;
    let w = widthCache.get(k);
    if (w == null) {
      measureCtx.font = `${WEIGHT[type] || 500} ${FS[type] || LEAF_FS}px ${fontFamily}`;
      w = measureCtx.measureText(s).width;
      if (widthCache.size > 6000) widthCache.clear();
      widthCache.set(k, w);
    }
    return w;
  }
  function fit(text, type, fsW, avail, tail) {
    const sc = fsW / FS[type], ls = SPACING[type] * fsW;
    const wOf = (s) => textW(s, type) * sc + ls * s.length;
    if (wOf(text) <= avail) return text;
    let lo = 0, hi = text.length - 1;
    while (lo < hi) {
      const m = (lo + hi + 1) >> 1;
      const s = tail ? '…' + text.slice(text.length - m) : text.slice(0, m) + '…';
      if (wOf(s) <= avail) lo = m; else hi = m - 1;
    }
    if (lo < Math.min(type === 'class' || type === 'method' ? Math.max(5, Math.ceil(text.length * 0.6)) : 5, text.length - 1)) return null;
    return tail ? '…' + text.slice(text.length - lo) : text.slice(0, lo).trimEnd() + '…';
  }
  function relabel() {
    if (!tree || !W) return;
    fontFamily = getComputedStyle(svg).fontFamily || 'sans-serif';
    const s = S(), z = Math.pow(s, -0.7);
    for (const t of trackTypes) {
      const { r0, r1 } = tracks[t], rm = (r0 + r1) / 2, fsW = Math.min(z * FS[t], CAP[t]);
      for (const n of tree.lists[t]) {
        const avail = (n.c1 - n.c0) * rm - 2 * PAD - fsW * 1.4;
        const base = t === 'group' ? n.label.toUpperCase() : n.label;
        let text = avail > fsW * 2.4 ? fit(base, t, fsW, avail, t === 'module') : null;
        // A class or method arc too short for its name along the arc: the name stands radially across the track.
        let radial = null;
        if ((t === 'class' || t === 'method') && text !== base && (n.c1 - n.c0) * r0 >= fsW * 1.3) {
          const rt = fit(base, t, fsW, r1 - r0 - 4, false);
          if (rt && (!text || rt.length > text.length)) { radial = rt; text = null; }
        }
        let L = labEls.get(n.key);
        if (!L) { L = {}; labEls.set(n.key, L); }
        const lit = hiEls.length && arcEls.get(n.key)?.classList.contains('on');
        if (text) {
          if (!L.text) {
            const id = `${uid}-l${++labSeq}`;
            L.path = svgEl('path', { id }, defs);
            L.text = svgEl('text', { class: `rg-al rg-al-${t}`, 'dominant-baseline': 'central', 'text-anchor': 'middle' }, alG);
            L.tp = svgEl('textPath', { href: '#' + id, startOffset: '50%' }, L.text);
            if (lit) { L.text.classList.add('on'); hiEls.push(L.text); }
          }
          L.text.style.display = '';
          L.path.setAttribute('d', labelArc(rm, n.c0, n.c1));
          if (L.tp.textContent !== text) L.tp.textContent = text;
          if (t === 'group' || t === 'sub') L.text.setAttribute('fill', ink(tint(n.color)));
        } else if (L.text) L.text.style.display = 'none';
        if (radial) {
          if (!L.rad) {
            L.rad = svgEl('text', { class: `rg-al rg-al-${t}`, 'dominant-baseline': 'central', 'text-anchor': 'middle' }, alG);
            if (lit) { L.rad.classList.add('on'); hiEls.push(L.rad); }
          }
          const a = mid(n), deg = (a * 180) / Math.PI - 90;
          L.rad.setAttribute('transform', a < Math.PI ? `rotate(${f2(deg)}) translate(${f2(rm)},0)` : `rotate(${f2(deg + 180)}) translate(${f2(-rm)},0)`);
          L.rad.style.display = '';
          if (L.rad.textContent !== radial) L.rad.textContent = radial;
        } else if (L.rad) L.rad.style.display = 'none';
      }
    }
    const fsS = LEAF_FS * Math.pow(s, 0.3);
    for (const n of tree.lists.leaf) {
      const e = llEls.get(n.key);
      if (!e) continue;
      const show = (n.c1 - n.c0) * RL * s >= fsS * 1.12;
      e.style.display = show ? '' : 'none';
      if (!show) continue;
      const a = mid(n), deg = (a * 180) / Math.PI - 90;
      if (a < Math.PI) { e.setAttribute('transform', `rotate(${f2(deg)}) translate(${RL},0)`); e.setAttribute('text-anchor', 'start'); }
      else { e.setAttribute('transform', `rotate(${f2(deg + 180)}) translate(${-RL},0)`); e.setAttribute('text-anchor', 'end'); }
    }
  }

  // ---- build / rebuild DOM from the graph ----
  function keyed(map, keys, create) {
    for (const [k, e] of map) if (!keys.has(k)) { e.remove(); map.delete(k); }
    for (const k of keys) if (!map.has(k)) map.set(k, create(k));
  }
  function rebuild(animate) {
    const old = tree;
    tree = buildTree(graph, { ungrouped: T('ring.ungrouped') });
    readColors();
    computeTracks();
    if (focusKey && !tree.byKey.has(focusKey)) focusKey = null;
    if (selKey && !tree.byKey.has(selKey)) selKey = null;
    layoutAngles(tree, focusKey);
    let changed = !old;
    for (const n of tree.all) {
      const o = old && old.byKey.get(n.key);
      if (o && animate) { n.c0 = o.c0; n.c1 = o.c1; if (Math.abs(o.c0 - n.a0) > 1e-4 || Math.abs(o.c1 - n.a1) > 1e-4) changed = true; }
      else if (animate) { n.c0 = n.c1 = (n.a0 + n.a1) / 2; changed = true; }
      else { n.c0 = n.a0; n.c1 = n.a1; }
    }

    // arcs
    const arcKeys = new Set();
    for (const t of trackTypes) for (const n of tree.lists[t]) arcKeys.add(n.key);
    keyed(arcEls, arcKeys, () => svgEl('path', null, arcsG));
    for (const t of trackTypes) for (const n of tree.lists[t]) {
      const e = arcEls.get(n.key);
      e.setAttribute('class', `rg-arc rg-a-${t}`);
      e.setAttribute('fill', tint(n.color));
      if (n.type === 'group' && n.key === 'g:~') e.setAttribute('fill-opacity', '0.5'); else e.removeAttribute('fill-opacity');
    }
    for (const [k, L] of labEls) if (!arcKeys.has(k)) { L.text?.remove(); L.path?.remove(); L.rad?.remove(); labEls.delete(k); }

    // rim: ticks, mark beads, labels
    const leafKeys = new Set(tree.lists.leaf.map((n) => n.key));
    keyed(tickEls, leafKeys, () => svgEl('path', { class: 'rg-tick', fill: 'none' }, ticksG));
    keyed(llEls, leafKeys, () => svgEl('text', { class: 'rg-ll', 'dominant-baseline': 'central' }, llG));
    const markKeys = new Set(tree.lists.leaf.filter((n) => n.mark && markColor(n.mark)).map((n) => n.key));
    keyed(markEls, markKeys, () => svgEl('circle', { class: 'rg-mark' }, marksG));
    for (const n of tree.lists.leaf) {
      tickEls.get(n.key).setAttribute('stroke', colors.st[n.state] || colors.st.mod);
      tickEls.get(n.key).setAttribute('stroke-opacity', n.ref.status === 'past' ? '0.55' : '1');
      const m = markEls.get(n.key);
      if (m) m.setAttribute('fill', markColor(n.mark));
      const lab = n.label.length > 30 ? n.label.slice(0, 29) + '…' : n.label;
      const e = llEls.get(n.key);
      if (e.textContent !== lab) e.textContent = lab;
    }

    // edges
    edges = [];
    const pairs = new Map();
    for (const e of Array.isArray(graph.edges) ? graph.edges : []) {
      if (!e) continue;
      const a = tree.ref.get(e.from), b = tree.ref.get(e.to);
      if (!a || !b || a === b) continue;
      const pk = a.key < b.key ? a.key + '>' + b.key : b.key + '>' + a.key;
      const k = pairs.get(pk) || 0;
      pairs.set(pk, k + 1);
      const kind = KINDS.includes(e.kind) ? e.kind : 'link';
      edges.push({ e, a, b, kind, key: `${a.key}>${b.key}:${kind}:${k}`, beta: Math.max(0.6, BETA - 0.09 * k) });
    }
    keyed(edgeEls, new Set(edges.map((x) => x.key)), () => svgEl('path', { class: 'rg-edge' }, edgesG));
    for (const ed of edges) { ed.el = edgeEls.get(ed.key); ed.el.setAttribute('stroke', colors.kind[ed.kind]); }
    // Many links: at fit zoom they are drawn as one strand per pair of groups (width = count), each link on hover / zoom.
    const agg = new Map();
    if (edges.length > AGG_MIN) for (const ed of edges) {
      const [ca, cb, lca] = sides(ed.a, ed.b);
      if (!ca || !cb) continue;
      const key = ca.key < cb.key ? ca.key + '~' + cb.key : cb.key + '~' + ca.key;
      let st = agg.get(key);
      if (!st) agg.set(key, (st = { key, a: ca, b: cb, lca, n: 0, kinds: new Map() }));
      st.n++;
      st.kinds.set(ed.kind, (st.kinds.get(ed.kind) || 0) + 1);
    }
    strands = [...agg.values()];
    keyed(strandEls, new Set(agg.keys()), () => svgEl('path', { class: 'rg-strand' }, strandsG));
    for (const st of strands) {
      st.el = strandEls.get(st.key);
      let top = 'link', topN = 0;
      for (const [k, c] of st.kinds) if (c > topN) { top = k; topN = c; }
      st.el.setAttribute('stroke', topN >= st.n * 0.6 ? colors.kind[top] : colors.kind.link);
      st.el.setAttribute('stroke-width', f2(clamp(0.6 + 1.15 * Math.sqrt(st.n), 1, 10)));
    }
    const ne = edges.length;
    edgesG.style.setProperty('--rg-eo', ne <= 30 ? '0.8' : ne <= 80 ? '0.56' : ne <= 200 ? '0.34' : '0.24');
    edgesG.style.setProperty('--rg-ew', ne <= 80 ? '1.4px' : '1px');

    guides();
    center();
    header();
    buildLegend();

    hideTip();
    hoverN = null;
    highlight(selNode());
    if (W) { measure(); applyCam(); }
    if (animate && changed && old && old.count) animateTo(560);
    else { applyGeometry(); relabel(); }
  }
  const selNode = () => (selKey && tree ? tree.byKey.get(selKey) || null : null);

  function guides() {
    guidesG.textContent = '';
    if (!tree.count) {
      svgEl('circle', { class: 'rg-guide rg-d', r: R_RIM }, guidesG);
      svgEl('circle', { class: 'rg-guide rg-d', r: R_RIM - 70 }, guidesG);
      return;
    }
    svgEl('circle', { class: 'rg-guide', r: f2(R0p + 0.5) }, guidesG);
    svgEl('circle', { class: 'rg-guide', r: f2(rimIn + TICK / 2) }, guidesG);
    if (!edges.length) {
      svgEl('circle', { class: 'rg-guide rg-d', r: f2(R0p * 0.62) }, guidesG);
      svgEl('circle', { class: 'rg-guide rg-d', r: f2(R0p * 0.31) }, guidesG);
    }
  }
  function center() {
    centerG.textContent = '';
    const txt = (cls, y, s) => { const e = svgEl('text', { class: cls, y, 'dominant-baseline': 'central' }, centerG); e.textContent = s; return e; };
    if (!tree.count) {
      const a = txt('rg-c2', -8, T('ring.empty').toUpperCase());
      a.style.fontSize = '12px';
      txt('rg-c3', 14, T('ring.emptySub'));
      return;
    }
    if (edges.length) return;
    txt('rg-c1', -10, String(tree.count));
    txt('rg-c2', 30, T('ring.changesWord', { n: tree.count }).toUpperCase());
    txt('rg-c3', 50, T('ring.noLinks'));
  }
  function header() {
    titleEl.textContent = graph.title || T('ring.title');
    const parts = [T('ring.changes', { n: tree.count })];
    if (tree.groups) parts.push(T('ring.groups', { n: tree.groups }));
    parts.push(T('ring.links', { n: edges.length }));
    statsEl.textContent = (graph.subtitle ? graph.subtitle + '  ·  ' : '') + parts.join(' · ');
  }
  function buildLegend() {
    legend.textContent = '';
    if (!tree.count) return;
    const sec = (title) => { const s = div('', legend); div('rg-lh', s, title); return s; };
    const row = (s, swCls, color, label, n) => {
      const r = div('rg-lrow', s);
      const sw = div(swCls, r);
      sw.style.background = color;
      div('', r, label);
      if (n != null) div('rg-n', r, String(n));
    };
    const byKind = new Map();
    for (const ed of edges) byKind.set(ed.kind, (byKind.get(ed.kind) || 0) + 1);
    if (byKind.size) {
      const s = sec(T('ring.legendLinks'));
      for (const k of [...KINDS, 'link']) if (byKind.has(k)) row(s, 'rg-sw', colors.kind[k], T('ring.' + k), byKind.get(k));
      if (strands.length) { row(s, 'rg-sw', colors.kind.link, T('ring.strands')); s.lastChild.firstChild.style.height = '4px'; }
    }
    const bySt = new Map();
    for (const n of tree.lists.leaf) bySt.set(n.state, (bySt.get(n.state) || 0) + 1);
    const s2 = sec(T('ring.legendFiles'));
    for (const k of ['new', 'mod', 'del', 'code', 'prop']) if (bySt.has(k)) row(s2, 'rg-swt', colors.st[k], T('ring.' + k), bySt.get(k));
    const used = new Map();
    for (const n of tree.lists.leaf) if (n.mark) used.set(n.mark, (used.get(n.mark) || 0) + 1);
    const ms = (graph.marks || []).filter((m) => m && used.has(m.name) && m.color);
    if (ms.length) {
      const s3 = sec(T('ring.legendMarks'));
      for (const m of ms) row(s3, 'rg-swd', tint(m.color), m.title ? `${m.name} · ${m.title}` : m.name, used.get(m.name));
    }
    div('rg-hint', legend, T('ring.hint'));
  }

  // ---- highlight: the hovered (or selected) leaf / segment, its bundles, the other ends ----
  function highlight(n) {
    for (const e of hiEls) e.classList.remove('on');
    hiEls = [];
    spokes.setAttribute('d', '');
    if (!n || !tree || moving) { svg.classList.remove('rg-dim'); return; }
    const on = (e) => { if (e) { e.classList.add('on'); hiEls.push(e); } };
    const inside = (x) => { for (let p = x; p; p = p.parent) if (p === n) return true; return false; };
    const lit = new Set();
    const up = (x) => { for (let p = x; p && p.type !== 'root'; p = p.parent) lit.add(p); };
    const stack = [n];
    while (stack.length) { const x = stack.pop(); lit.add(x); for (const k of x.kids) stack.push(k); }
    up(n);
    const ends = new Set(n.type === 'leaf' ? [n] : []);
    for (const ed of edges) {
      if (!inside(ed.a) && !inside(ed.b)) continue;
      on(ed.el);
      edgesG.appendChild(ed.el);
      up(ed.a); up(ed.b);
      if (ed.a.type === 'leaf') ends.add(ed.a);
      if (ed.b.type === 'leaf') ends.add(ed.b);
    }
    for (const x of lit) {
      on(arcEls.get(x.key));
      if (x.type === 'leaf') { on(tickEls.get(x.key)); on(markEls.get(x.key)); on(llEls.get(x.key)); }
      else { const L = labEls.get(x.key); if (L) { on(L.text); on(L.rad); } }
    }
    let d = '', i = 0;
    for (const x of ends) { if (i++ > 80) break; const a = mid(x); d += `M${pt(P(R0p, a))}L${pt(P(rimIn - 1, a))}`; }
    spokes.setAttribute('d', d);
    svg.classList.add('rg-dim');
  }

  // ---- tooltip ----
  function hideTip() { tip.classList.remove('on'); }
  function linkSummary(n, box) {
    const inside = (x) => { for (let p = x; p; p = p.parent) if (p === n) return true; return false; };
    const cnt = new Map();
    let total = 0;
    for (const ed of edges) {
      const ia = inside(ed.a), ib = inside(ed.b);
      if (!ia && !ib) continue;
      if (ia && ib && n.type !== 'leaf') continue;
      total++;
      const k = ed.kind + (ia ? '>' : '<');
      cnt.set(k, (cnt.get(k) || 0) + 1);
    }
    if (!total) return;
    const l = div('rg-tl', box);
    for (const k of [...KINDS, 'link']) for (const dir of ['>', '<']) {
      const c = cnt.get(k + dir);
      if (!c) continue;
      const sp = document.createElement('span');
      const dot = document.createElement('i');
      dot.style.cssText = `display:inline-block;width:12px;height:2px;border-radius:1px;background:${colors.kind[k]}`;
      sp.appendChild(dot);
      sp.appendChild(document.createTextNode(`${dir === '>' ? '→' : '←'} ${T('ring.' + k)} ${c}`));
      l.appendChild(sp);
    }
  }
  function showTip(n, px, py) {
    tip.textContent = '';
    const kindRow = div('rg-tk', tip);
    if (n.type === 'leaf') {
      const c = n.ref;
      const dot = document.createElement('i');
      dot.style.cssText = `display:inline-block;width:3px;height:9px;border-radius:1px;background:${colors.st[n.state] || colors.st.mod}`;
      kindRow.appendChild(dot);
      let k = T('ring.' + n.state);
      if (c.status === 'past') k += ' · ' + T('ring.past');
      if (n.mark) k += ' · ' + n.mark;
      kindRow.appendChild(document.createTextNode(k));
      div('rg-tt', tip, n.label);
      if (n.file) div('rg-tf', tip, n.line ? `${n.file}:${n.line}` : n.file);
      if (c.why) div('rg-tw', tip, String(c.why));
      linkSummary(n, tip);
      div('rg-th', tip, T('ring.hintLeaf'));
    } else {
      const g = n.ref;
      const gt = g && g.type ? T('ring.t.' + g.type) : '';
      let k = n.type === 'group' || n.type === 'sub' ? (gt && !gt.startsWith('ring.') ? gt : T('ring.t.group')) : T('ring.t.' + n.type);
      if (g && g.note && (n.type === 'group' || n.type === 'sub')) k += ' · ' + g.note;
      const dot = document.createElement('i');
      dot.style.cssText = `display:inline-block;width:8px;height:8px;border-radius:2px;background:${tint(n.color)}`;
      kindRow.appendChild(dot);
      kindRow.appendChild(document.createTextNode(k));
      div('rg-tt', tip, n.label);
      if (n.type === 'class' && g && g.file) div('rg-tf', tip, g.file);
      div('rg-tw', tip, T('ring.changes', { n: n.n }));
      linkSummary(n, tip);
      div('rg-th', tip, T(focusKey === n.key ? 'ring.hintBack' : 'ring.hintWiden'));
    }
    tip.classList.add('on');
    placeTip(px, py);
  }
  function placeTip(px, py) {
    const w = tip.offsetWidth, h = tip.offsetHeight;
    let x = px + 16, y = py + 18;
    if (x + w > W - 6) x = Math.max(6, px - w - 14);
    if (y + h > H - 6) y = Math.max(6, py - h - 12);
    tip.style.transform = `translate(${Math.round(x)}px,${Math.round(y)}px)`;
  }

  // ---- hit test in polar coordinates ----
  function find(list, a, tolA) {
    let lo = 0, hi = list.length - 1, i = -1;
    while (lo <= hi) { const m = (lo + hi) >> 1; if (list[m].c0 <= a) { i = m; lo = m + 1; } else hi = m - 1; }
    if (i >= 0 && a <= list[i].c1) return list[i];
    const prev = i >= 0 ? list[i] : null, next = list[i + 1] || null;
    const dp = prev ? a - prev.c1 : Infinity, dn = next ? next.c0 - a : Infinity;
    if (Math.min(dp, dn) > tolA) return null;
    return dp <= dn ? prev : next;
  }
  function hit(px, py) {
    if (!tree || !tree.count || moving) return null;
    const s = S(), wx = (px - W / 2 - view.x) / s, wy = (py - CY - view.y) / s;
    const r = Math.hypot(wx, wy);
    let a = Math.atan2(wx, -wy);
    if (a < 0) a += TAU;
    if (r >= rimIn - 2.5 && r <= RL + 130) {
      if (r > RL + 2) {
        const n = find(tree.lists.leaf, a, 0);
        const e = n && llEls.get(n.key);
        if (!e || e.style.display === 'none') return null;
        const len = textW(e.textContent, 'class') * (LEAF_FS / FS.class) * Math.pow(s, -0.7);
        return r <= RL + len + 6 ? n : null;
      }
      return find(tree.lists.leaf, a, 4 / (s * r));
    }
    for (const t of trackTypes) {
      const tr = tracks[t];
      if (r >= tr.r0 - 1.25 && r <= tr.r1 + 1.25) return find(tree.lists[t], a, 0);
    }
    return null;
  }

  // ---- animation of angles (segment widening, update) ----
  let animTask = null, animTimer = 0;
  function animateTo(dur) {
    if (animTask) tasks.delete(animTask);
    const from = tree.all.map((n) => [n.c0, n.c1]);
    const list = tree.all, t0 = performance.now();
    moving = true;
    svg.classList.add('rg-moving');
    hideTip();
    highlight(null);
    const task = (now) => {
      if (task !== animTask) return false;
      const t = Math.min(1, (now - t0) / dur), e = t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
      list.forEach((n, i) => { n.c0 = from[i][0] + (n.a0 - from[i][0]) * e; n.c1 = from[i][1] + (n.a1 - from[i][1]) * e; });
      applyGeometry();
      if (t < 1) return true;
      animTask = null;
      clearTimeout(animTimer);
      moving = false;
      svg.classList.remove('rg-moving');
      relabel();
      refreshHover();
      return false;
    };
    animTask = task;
    tasks.add(task);
    kick();
    // No frames (a throttled window, a headless shot): finish the move without them.
    clearTimeout(animTimer);
    animTimer = setTimeout(() => { if (animTask === task && !dead) task(t0 + dur); }, dur + 300);
  }
  function tweenView(dur) {
    const f = { ...view }, t0 = performance.now();
    if (Math.abs(f.k - 1) < 1e-3 && Math.abs(f.x) < 0.5 && Math.abs(f.y) < 0.5) return;
    tasks.add((now) => {
      const t = Math.min(1, (now - t0) / dur), e = 1 - Math.pow(1 - t, 3);
      view.k = f.k * Math.pow(1 / f.k, e); view.x = f.x * (1 - e); view.y = f.y * (1 - e);
      applyCam();
      if (t < 1) return true;
      relabel();
      return false;
    });
    kick();
  }
  function refreshHover() {
    if (!lastPtr) { highlight(hoverN || selNode()); return; }
    const n = hit(lastPtr.x, lastPtr.y);
    hoverN = null;
    setHover(n, lastPtr.x, lastPtr.y);
  }
  function setHover(n, px, py) {
    if (n !== hoverN) {
      hoverN = n;
      highlight(n || selNode());
      svg.classList.toggle('rg-pt', !!n);
    }
    if (n) showTip(n, px, py); else hideTip();
  }

  // ---- input ----
  const local = (e) => { const r = svg.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
  let drag = null, eatClick = false;
  function onDown(e) {
    if (e.button !== 0) return;
    eatClick = false;
    drag = { x: e.clientX, y: e.clientY, vx: view.x, vy: view.y, moved: false };
  }
  function onMove(e) {
    const p = local(e);
    lastPtr = p;
    if (drag) {
      const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
      if (!drag.moved && Math.hypot(dx, dy) > 4) {
        drag.moved = true;
        try { svg.setPointerCapture(e.pointerId); } catch { /* gone */ }
        svg.classList.add('rg-pan');
        setHover(null);
      }
      if (drag.moved) { view.x = drag.vx + dx; view.y = drag.vy + dy; queueCam(); return; }
    }
    if (moving) return;
    setHover(hit(p.x, p.y), p.x, p.y);
  }
  function onUp() {
    if (drag && drag.moved) { eatClick = true; svg.classList.remove('rg-pan'); relabelSoon(); }
    drag = null;
  }
  function onLeave() { lastPtr = null; if (!drag) setHover(null); }
  function onClick(e) {
    if (eatClick) { eatClick = false; return; }
    const p = local(e), n = hit(p.x, p.y);
    if (!n) { if (e.detail === 1 && selKey) { selKey = null; drawSel(); highlight(hoverN); } return; }
    if (n.type === 'leaf') {
      selKey = n.key;
      drawSel();
      if (e.detail === 1) studio.select(n.ref.id);
      return;
    }
    if (e.detail > 1) return;
    focusKey = focusKey === n.key ? null : n.key;
    layoutAngles(tree, focusKey);
    animateTo(520);
  }
  function onDbl(e) {
    const p = local(e), n = hit(p.x, p.y);
    if (n && n.type === 'leaf') { if (n.file && typeof studio.open === 'function') studio.open(n.file, n.line || undefined); return; }
    if (n) return;
    if (focusKey) { focusKey = null; layoutAngles(tree, null); animateTo(520); }
    tweenView(380);
  }
  function onWheel(e) {
    e.preventDefault();
    const p = local(e);
    const dy = e.deltaMode === 1 ? e.deltaY * 16 : e.deltaMode === 2 ? e.deltaY * 400 : e.deltaY;
    const nk = clamp(view.k * Math.exp(-dy * 0.0016), 0.6, 16), f = nk / view.k;
    if (f === 1) return;
    view.x = p.x - W / 2 - (p.x - W / 2 - view.x) * f;
    view.y = p.y - CY - (p.y - CY - view.y) * f;
    view.k = nk;
    hideTip();
    queueCam();
    relabelSoon();
  }
  function onKey(e) {
    if (e.key === 'Escape' && (selKey || focusKey)) {
      selKey = null; drawSel();
      if (focusKey) { focusKey = null; layoutAngles(tree, null); animateTo(520); } else highlight(hoverN);
    }
  }
  svg.addEventListener('pointerdown', onDown);
  svg.addEventListener('pointermove', onMove);
  svg.addEventListener('pointerup', onUp);
  svg.addEventListener('pointercancel', onUp);
  svg.addEventListener('pointerleave', onLeave);
  svg.addEventListener('click', onClick);
  svg.addEventListener('dblclick', onDbl);
  svg.addEventListener('wheel', onWheel, { passive: false });
  root.tabIndex = -1;
  root.addEventListener('keydown', onKey);

  const ro = new ResizeObserver(() => {
    const had = W;
    measure();
    if (!W) return;
    applyCam();
    if (!had) relabel(); else relabelSoon();
  });
  ro.observe(root);

  rebuild(false);

  return {
    update(g) {
      if (dead || g === graph) return;
      graph = g || { nodes: [], edges: [] };
      rebuild(true);
    },
    select(id) {
      if (!tree) return;
      const n = tree.byKey.get('L:' + id);
      selKey = n ? n.key : null;
      drawSel();
      if (!hoverN) highlight(selNode());
    },
    theme() { if (tree) rebuild(false); },
    state() { return { focus: focusKey }; },
    selected() { const n = selNode(); return n ? n.ref.id : null; },
    destroy() {
      dead = true;
      if (raf) cancelAnimationFrame(raf);
      tasks.clear();
      clearTimeout(relabelTimer);
      clearTimeout(animTimer);
      ro.disconnect();
      svg.removeEventListener('pointerdown', onDown);
      svg.removeEventListener('pointermove', onMove);
      svg.removeEventListener('pointerup', onUp);
      svg.removeEventListener('pointercancel', onUp);
      svg.removeEventListener('pointerleave', onLeave);
      svg.removeEventListener('click', onClick);
      svg.removeEventListener('dblclick', onDbl);
      svg.removeEventListener('wheel', onWheel);
      root.removeEventListener('keydown', onKey);
      el.textContent = '';
    },
  };
}

const VARIANTS = { ring: renderRing, sunburst: renderSunburst, icicle: renderIcicle };
const pickVariant = (id) => (Object.prototype.hasOwnProperty.call(VARIANTS, id) ? id : 'ring');

/** Mounts the chosen variation; variant(id) swaps it in place, the same sheet and the selected change kept. */
export function render(el, graph0, studio) {
  let graph = graph0 || { nodes: [], edges: [] };
  let id = pickVariant(typeof studio.variant === 'function' ? studio.variant() : undefined);
  let inner = VARIANTS[id](el, graph, studio, {});
  let dead = false;
  return {
    update(g) { if (dead) return; graph = g || { nodes: [], edges: [] }; inner.update(graph); },
    select(nid) { if (!dead && typeof inner.select === 'function') inner.select(nid); },
    theme(vars) { if (!dead && typeof inner.theme === 'function') inner.theme(vars); },
    state() { return { variant: id, ...(typeof inner.state === 'function' ? inner.state() : {}) }; },
    variant(v) {
      const next = pickVariant(v);
      if (dead || next === id) return;
      const sel = typeof inner.selected === 'function' ? inner.selected() : null;
      inner.destroy();
      id = next;
      inner = VARIANTS[id](el, graph, studio, { sel });
    },
    destroy() { if (dead) return; dead = true; inner.destroy(); },
  };
}
