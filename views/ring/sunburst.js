// Focus view "Ring of links", variation "Sunburst": the same hierarchy growing outward from a center disk (group >
// sub-group > folder > class > method), the changes as the outermost petals: the length is the lines changed (added
// part green, deleted part red), the label runs along the petal. No bundles at rest: hovering a petal draws thin
// curves to the petals it is linked with. Clicking a segment zooms into it (it takes the full circle, animated once);
// the center then says "← back". Plain SVG; frames run only while a zoom animation, a wheel zoom or a pan goes on.
import { TAU, buildTree, layoutAngles } from './layout.js';
import {
  BASE_CSS, P, f2, clamp, pt, sector, labelArc, darken, inkOn, svgEl, div, readColors, reducedMotion, shortLabel,
  buildEdges, fillLegend, fillTip, placeTip,
} from './common.js';

const TYPES = ['group', 'sub', 'module', 'class', 'method'];
const TRACK = { group: 24, sub: 15, module: 22, class: 22, method: 16 };
const CLASS_WIDE = 34;                       // the class track with many classes: their names stand radially
const FS = { group: 9.4, sub: 8.4, module: 9, class: 8.4, method: 7.8, leaf: 9.5 };   // label size at zoom 1
const CAP = { group: 11, sub: 9, module: 9.6, class: 8.4, method: 7.6 };
const WEIGHT = { group: 650, sub: 600, module: 500, class: 500, method: 500, leaf: 500 };
const SPACING = { group: 0.08, sub: 0.04, module: 0, class: 0, method: 0, leaf: 0 };
const R_C = 66, GAP_R = 2.5, BAND = 4, PMIN = 7, PMAX = 110, STUB = 6, PAD = 0.7, PETAL = 0.6, PETAL_MAX = 26, ZOOM_MS = 620;
const CENTER = { type: 'center' };

const CSS = `
.rgs-svg{position:absolute;inset:0;width:100%;height:100%;display:block;touch-action:none}
.rgs-svg.rg-pt{cursor:pointer}
.rgs-svg.rg-pan{cursor:grabbing}
.rgs-svg text{font-family:var(--font-ui,system-ui,sans-serif)}
.rgs-seg,.rgs-pet,.rgs-band,.rgs-mark{transition:opacity .14s ease}
.rgs-t-group{fill-opacity:.9}.rgs-t-sub{fill-opacity:.62}.rgs-t-module{fill-opacity:.36}.rgs-t-class{fill-opacity:.25}.rgs-t-method{fill-opacity:.18}
.rg-light .rgs-t-group{fill-opacity:.88}.rg-light .rgs-t-sub{fill-opacity:.56}.rg-light .rgs-t-module{fill-opacity:.28}.rg-light .rgs-t-class{fill-opacity:.19}.rg-light .rgs-t-method{fill-opacity:.14}
.rgs-pet{fill-opacity:.8}
.rgs-pet.rgs-stub{fill-opacity:.55}
.rgs-guide{fill:none;stroke:var(--view-line,rgba(140,150,255,.16));stroke-width:1px;vector-effect:non-scaling-stroke}
.rgs-guide.rgs-d{stroke-dasharray:1 4;stroke-linecap:round}
.rgs-dim .rgs-seg:not(.on){opacity:.22}
.rgs-dim .rgs-pet:not(.on),.rgs-dim .rgs-band:not(.on),.rgs-dim .rgs-mark:not(.on){opacity:.16}
.rgs-dim .rgs-al:not(.on){opacity:.25}
.rgs-dim .rgs-ll:not(.on){opacity:.16}
.rgs-dim .rgs-ll.on{fill:var(--view-title,#fff);font-weight:600}
.rgs-al-group,.rgs-al-sub{font-weight:650}
.rgs-al-group{font-size:min(calc(var(--rg-z,1)*9.4px),11px);letter-spacing:.08em}
.rgs-al-sub{font-size:min(calc(var(--rg-z,1)*8.4px),9px);letter-spacing:.04em;font-weight:600}
.rgs-al-module{font-size:min(calc(var(--rg-z,1)*9px),9.6px);fill:var(--view-text,#c8cde8)}
.rgs-al-class{font-size:min(calc(var(--rg-z,1)*8.4px),8.4px);fill:var(--view-text,#c8cde8);opacity:.88}
.rgs-al-method{font-size:min(calc(var(--rg-z,1)*7.8px),7.6px);fill:var(--view-text,#c8cde8);opacity:.8}
.rgs-ll{fill:var(--view-sub,#8f96b8);font-size:calc(var(--rg-z,1)*9.5px)}
.rgs-moving .rgs-al,.rgs-moving .rgs-ll{opacity:0!important}
.rgs-halo{fill:none;stroke:var(--view-bg-solid,#0d1230);stroke-width:4.5px;stroke-linecap:round;opacity:.75;vector-effect:non-scaling-stroke}
.rgs-link{fill:none;stroke-linecap:round;stroke-width:1.6px;vector-effect:non-scaling-stroke}
.rgs-sel{fill:none;stroke:var(--view-title,#fff);stroke-width:1.4px;vector-effect:non-scaling-stroke}
.rgs-disk{fill:var(--view-bg-solid,var(--bg,#0d1230));stroke:var(--view-line,rgba(140,150,255,.2));stroke-width:1px;vector-effect:non-scaling-stroke;transition:stroke .14s}
.rgs-back .rgs-disk{stroke:var(--view-title,#fff)}
.rgs-c-name{fill:var(--view-sub,#8f96b8);font-size:8.6px;font-weight:600;letter-spacing:.02em}
.rgs-c-n{fill:var(--view-title,#fff);font-weight:300;font-size:30px;letter-spacing:-.02em}
.rgs-c-w{fill:var(--view-sub,#8f96b8);font-size:7.4px;letter-spacing:.2em}
.rgs-c-l{font-size:9.4px;font-variant-numeric:tabular-nums;font-weight:600}
.rgs-c-back{fill:var(--view-title,#fff);font-size:10.5px;font-weight:600;letter-spacing:.04em}
.rgs-c-f{fill:var(--view-text,#c8cde8);font-size:9px;font-weight:600}
.rgs-c-e{fill:var(--view-sub,#8f96b8);font-size:9.5px;opacity:.75}
`;

let seq = 0;

export function renderSunburst(el, graph0, studio, init = {}) {
  const uid = 'rgs' + ++seq;
  const T = (k, vars) => (typeof studio.t === 'function' ? String(studio.t(k, vars)) : k);

  // ---- DOM ----
  el.textContent = '';
  const style = document.createElement('style');
  style.textContent = BASE_CSS + CSS;
  el.appendChild(style);
  const root = div('rg-root', el);
  const svg = svgEl('svg', { class: 'rgs-svg' }, root);
  const defs = svgEl('defs', null, svg);
  const cam = svgEl('g', null, svg);
  const guideG = svgEl('g', null, cam);
  const segG = svgEl('g', null, cam);
  const bandG = svgEl('g', null, cam);
  const petG = svgEl('g', null, cam);
  const markG = svgEl('g', null, cam);
  const selPath = svgEl('path', { class: 'rgs-sel', d: '' }, cam);
  const alG = svgEl('g', null, cam);
  const llG = svgEl('g', null, cam);
  const linkG = svgEl('g', null, cam);
  const centerG = svgEl('g', { 'text-anchor': 'middle' }, cam);
  const head = div('rg-head', root);
  const titleEl = div('rg-title', head);
  const statsEl = div('rg-stats', head);
  const legend = div('rg-legend', root);
  const tip = div('rg-tip', root);
  const measureCtx = document.createElement('canvas').getContext('2d');

  // ---- state ----
  let graph = graph0 || { nodes: [], edges: [] };
  let tree = null, edges = [], colors = null, light = false;
  let trackTypes = [], tracks = {}, RB = 0, RP = 0, lmax = 1;
  let focusKey = null, hoverN = null, selKey = init.sel != null ? 'L:' + init.sel : null, moving = false, dead = false;
  const dom = { d0: 0, d1: TAU };           // the slice of the layout shown on the full circle
  const view = { k: 1, x: 0, y: 0 };
  let W = 0, H = 0, CY = 0, k0 = 1, half = 100;
  const segEls = new Map(), labEls = new Map(), petEls = new Map(), llEls = new Map();
  let hiEls = [], lastPtr = null, fontFamily = '';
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
  let camQueued = false;
  const camTask = () => { camQueued = false; applyCam(); return false; };
  const queueCam = () => { if (!camQueued) { camQueued = true; tasks.add(camTask); kick(); } };
  let relabelTimer = 0;
  const relabelSoon = () => { clearTimeout(relabelTimer); relabelTimer = setTimeout(() => { if (!moving) relabel(); }, 150); };

  const S = () => k0 * view.k;
  const A = (a) => clamp((a - dom.d0) / (dom.d1 - dom.d0), 0, 1) * TAU;
  const mid = (n) => (n.m0 + n.m1) / 2;
  const shown = (n) => n.m1 - n.m0 > 1e-6;
  const labR = (n) => RP + n.len + (n.mark ? 9 : 4.5);

  // ---- text ----
  const widthCache = new Map();
  function textW(s, type) {
    const k = type + '\u0001' + s;
    let w = widthCache.get(k);
    if (w == null) {
      measureCtx.font = `${WEIGHT[type] || 500} ${FS[type]}px ${fontFamily || 'sans-serif'}`;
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
    if (lo < Math.min(type === 'class' || type === 'method' ? Math.max(5, Math.ceil(text.length * 0.6)) : 4, text.length - 1)) return null;
    return tail ? '…' + text.slice(text.length - lo) : text.slice(0, lo).trimEnd() + '…';
  }
  const leafText = (n) => { const s = shortLabel(n); return s.length > 30 ? s.slice(0, 29) + '…' : s; };

  // ---- layout of the panel ----
  function measure() {
    const r = root.getBoundingClientRect();
    W = r.width; H = r.height;
    // A narrow panel: the legend's sections stand side by side, so the disk keeps more of the height.
    legend.classList.toggle('rg-lw', W < 560);
    // A tall panel: the disk sits between the header and the legend; a wide one: centered, the legend in a corner.
    const hh = head.offsetHeight + 18, lh = legend.offsetHeight + 18;
    const tall = H - hh - lh >= W * 0.8;
    const top = tall ? hh : 0, box = tall ? H - hh - lh : H;
    CY = top + box / 2;
    half = Math.min(W, box) / 2 - 6;
    const F = focusKey && tree ? tree.byKey.get(focusKey) : null;
    k0 = fitScale(F ? F.a0 : 0, F ? F.a1 : TAU);
  }
  /** Fit scale for a shown slice [d0, d1]: petal labels keep about their screen size (world size x s^-0.7), so with
   *  long names the disk shrinks until the longest label that can show fits the panel. */
  function fitScale(d0, d1) {
    if (!tree || !tree.count) return Math.max(0.05, half / (RP + 60));
    if (!fontFamily) fontFamily = getComputedStyle(svg).fontFamily || 'sans-serif';
    const span = d1 - d0, items = [];
    let ext = RP + 10;
    for (const n of tree.lists.leaf) {
      const a0 = Math.max(n.a0, d0), a1 = Math.min(n.a1, d1);
      if (a1 <= a0) continue;
      const e = labR(n);
      ext = Math.max(ext, RP + n.len + 4);
      items.push([((a1 - a0) / span) * TAU, e, textW(leafText(n), 'leaf')]);
    }
    const hi = Math.max(0.05, half / ext);
    // Labels that could show at the label-free size count fully; those too thin to show even then do not.
    const vis = items.filter(([sl, e]) => sl * e * Math.pow(hi, 0.7) >= FS.leaf * 1.12);
    const need = (x) => { let m = x * ext; for (const [, e, w] of vis) m = Math.max(m, x * e + w * Math.pow(x, 0.3)); return m; };
    if (need(hi) <= half) return hi;
    let lo = 0.02, top = hi;
    for (let i = 0; i < 24; i++) { const m = (lo + top) / 2; if (need(m) <= half) lo = m; else top = m; }
    return lo;
  }
  function applyCam() {
    if (!W) return;
    const s = S();
    cam.setAttribute('transform', `translate(${f2(W / 2 + view.x)},${f2(CY + view.y)}) scale(${s.toFixed(5)})`);
    svg.style.setProperty('--rg-z', Math.pow(s, -0.7).toFixed(4));
  }

  // ---- geometry ----
  function computeTracks() {
    trackTypes = TYPES.filter((t) => t === 'module' || t === 'class' || tree.has[t]);
    tracks = {};
    let r = R_C + 4;
    for (const t of trackTypes) {
      const h = t === 'class' && tree.lists.class.length > 16 ? CLASS_WIDE : TRACK[t];
      tracks[t] = { r0: r, r1: r + h };
      r += h + GAP_R;
    }
    RB = r; RP = r + BAND + 1.5;
  }
  function applyGeometry() {
    if (!tree) return;
    for (const n of tree.all) { n.m0 = A(n.a0); n.m1 = A(n.a1); }
    for (const t of trackTypes) {
      const { r0, r1 } = tracks[t];
      for (const n of tree.lists[t]) { const e = segEls.get(n.key); if (e) e.setAttribute('d', sector(r0, r1, n.m0, n.m1, PAD)); }
    }
    for (const n of tree.lists.leaf) {
      const p = petEls.get(n.key);
      if (!p) continue;
      p.band.setAttribute('d', sector(RB, RB + BAND, n.m0, n.m1, PAD * 0.7));
      // A petal takes the middle of its slot, so neighbours read as petals and not as one wall.
      const c = mid(n), h = Math.min((n.m1 - n.m0) * PETAL, PETAL_MAX / RP) / 2, q0 = c - h, q1 = c + h;
      if (n.lenA > 0 || !(n.add + n.del)) p.a.setAttribute('d', sector(RP, RP + (n.add + n.del ? n.lenA : n.len), q0, q1, 0.2));
      else p.a.setAttribute('d', '');
      p.d.setAttribute('d', n.len - n.lenA > 0.01 && n.del ? sector(RP + n.lenA, RP + n.len, q0, q1, 0.2) : '');
      if (p.mark) {
        const q = P(RP + n.len + 4, mid(n));
        p.mark.setAttribute('cx', f2(q[0])); p.mark.setAttribute('cy', f2(q[1]));
        p.mark.setAttribute('r', f2(clamp((n.m1 - n.m0) * (RP + n.len) * 0.3, 0.9, 2.4)));
        p.mark.style.display = shown(n) ? '' : 'none';
      }
    }
    drawSel();
  }
  function drawSel() {
    const n = selKey && tree ? tree.byKey.get(selKey) : null;
    if (!n || !shown(n)) { selPath.setAttribute('d', ''); return; }
    const a = mid(n), w = Math.max((n.m1 - n.m0) / 2, 3 / RP);
    selPath.setAttribute('d', sector(RB - 2, RP + n.len + 2, a - w, a + w, 0));
  }

  // ---- labels (after the camera settles and after animations) ----
  let labSeq = 0;
  function relabel() {
    if (!tree || !W) return;
    fontFamily = getComputedStyle(svg).fontFamily || 'sans-serif';
    const s = S(), z = Math.pow(s, -0.7);
    for (const t of trackTypes) {
      const { r0, r1 } = tracks[t], rm = (r0 + r1) / 2, fsW = Math.min(z * FS[t], CAP[t]);
      for (const n of tree.lists[t]) {
        const span = n.m1 - n.m0;
        const base = t === 'group' ? n.label.toUpperCase() : n.label;
        let text = null, radial = null;
        if (span > 1e-6) {
          const avail = (span > TAU - 1e-3 ? Math.PI * 0.9 : span) * rm - 2 * PAD - fsW * 1.2;
          text = avail > fsW * 2.2 ? fit(base, t, fsW, avail, t === 'module') : null;
          // A class or method arc too short for its name along the arc: the name stands radially across the track.
          if ((t === 'class' || t === 'method') && text !== base && span * r0 >= fsW * 1.3) {
            const rt = fit(base, t, fsW, r1 - r0 - 4, false);
            if (rt && (!text || rt.length > text.length)) { radial = rt; text = null; }
          }
        }
        let L = labEls.get(n.key);
        if (!L) { L = {}; labEls.set(n.key, L); }
        const lit = hiEls.length && segEls.get(n.key)?.classList.contains('on');
        if (text) {
          if (!L.text) {
            const id = `${uid}-l${++labSeq}`;
            L.path = svgEl('path', { id }, defs);
            L.text = svgEl('text', { class: `rgs-al rgs-al-${t}`, 'dominant-baseline': 'central', 'text-anchor': 'middle' }, alG);
            L.tp = svgEl('textPath', { href: '#' + id, startOffset: '50%' }, L.text);
            if (lit) { L.text.classList.add('on'); hiEls.push(L.text); }
          }
          L.text.style.display = '';
          // A full ring (the zoomed segment or its ancestors): the label sits on the top arc.
          if (span > TAU - 1e-3) L.path.setAttribute('d', labelArc(rm, -Math.PI * 0.45, Math.PI * 0.45));
          else L.path.setAttribute('d', labelArc(rm, n.m0, n.m1));
          if (L.tp.textContent !== text) L.tp.textContent = text;
          if (t === 'group' || t === 'sub') L.text.setAttribute('fill', inkOn(tint(n.color)));
        } else if (L.text) L.text.style.display = 'none';
        if (radial) {
          if (!L.rad) {
            L.rad = svgEl('text', { class: `rgs-al rgs-al-${t}`, 'dominant-baseline': 'central', 'text-anchor': 'middle' }, alG);
            if (lit) { L.rad.classList.add('on'); hiEls.push(L.rad); }
          }
          const a = mid(n), deg = (a * 180) / Math.PI - 90;
          L.rad.setAttribute('transform', a < Math.PI ? `rotate(${f2(deg)}) translate(${f2(rm)},0)` : `rotate(${f2(deg + 180)}) translate(${f2(-rm)},0)`);
          L.rad.style.display = '';
          if (L.rad.textContent !== radial) L.rad.textContent = radial;
        } else if (L.rad) L.rad.style.display = 'none';
      }
    }
    const fsS = FS.leaf * Math.pow(s, 0.3);
    for (const n of tree.lists.leaf) {
      const e = llEls.get(n.key);
      if (!e) continue;
      const r = labR(n);
      const show = shown(n) && (n.m1 - n.m0) * r * s >= fsS * 1.12;
      e.style.display = show ? '' : 'none';
      if (!show) continue;
      const a = mid(n), deg = (a * 180) / Math.PI - 90;
      if (a < Math.PI) { e.setAttribute('transform', `rotate(${f2(deg)}) translate(${f2(r)},0)`); e.setAttribute('text-anchor', 'start'); }
      else { e.setAttribute('transform', `rotate(${f2(deg + 180)}) translate(${f2(-r)},0)`); e.setAttribute('text-anchor', 'end'); }
    }
    center();
  }

  // ---- build / rebuild DOM from the graph ----
  function keyed(map, keys, create, drop) {
    for (const [k, e] of map) if (!keys.has(k)) { drop(e); map.delete(k); }
    for (const k of keys) if (!map.has(k)) map.set(k, create(k));
  }
  function rebuild() {
    tree = buildTree(graph, { ungrouped: T('ring.ungrouped') });
    colors = readColors(root);
    light = colors.light;
    computeTracks();
    layoutAngles(tree, null);
    if (focusKey && !tree.byKey.has(focusKey)) focusKey = null;
    if (selKey && !tree.byKey.has(selKey)) selKey = null;
    const F = focusKey ? tree.byKey.get(focusKey) : null;
    dom.d0 = F ? F.a0 : 0; dom.d1 = F ? F.a1 : TAU;
    lmax = 1;
    for (const n of tree.lists.leaf) lmax = Math.max(lmax, n.add + n.del);
    for (const n of tree.lists.leaf) {
      const L = n.add + n.del;
      n.len = L > 0 ? PMIN + (PMAX - PMIN) * Math.sqrt(L / lmax) : STUB;
      n.lenA = L > 0 ? (n.len * n.add) / L : 0;
    }
    edges = buildEdges(tree, graph);

    // segments
    const segKeys = new Set();
    for (const t of trackTypes) for (const n of tree.lists[t]) segKeys.add(n.key);
    keyed(segEls, segKeys, () => svgEl('path', null, segG), (e) => e.remove());
    for (const t of trackTypes) for (const n of tree.lists[t]) {
      const e = segEls.get(n.key);
      e.setAttribute('class', `rgs-seg rgs-t-${t}`);
      e.setAttribute('fill', tint(n.color));
      if (n.type === 'group' && n.key === 'g:~') e.setAttribute('fill-opacity', '0.5'); else e.removeAttribute('fill-opacity');
    }
    for (const [k, L] of labEls) if (!segKeys.has(k)) { L.text?.remove(); L.path?.remove(); L.rad?.remove(); labEls.delete(k); }

    // petals: a state band at the base, the added part, the deleted part, the first mark's dot, the label
    const leafKeys = new Set(tree.lists.leaf.map((n) => n.key));
    keyed(petEls, leafKeys, () => ({
      band: svgEl('path', { class: 'rgs-band' }, bandG),
      a: svgEl('path', { class: 'rgs-pet' }, petG),
      d: svgEl('path', { class: 'rgs-pet' }, petG),
      mark: null,
    }), (p) => { p.band.remove(); p.a.remove(); p.d.remove(); p.mark?.remove(); });
    keyed(llEls, leafKeys, () => svgEl('text', { class: 'rgs-ll', 'dominant-baseline': 'central' }, llG), (e) => e.remove());
    for (const n of tree.lists.leaf) {
      const p = petEls.get(n.key), stc = colors.st[n.state] || colors.st.mod;
      const past = n.ref.status === 'past' ? '0.55' : '1';
      p.band.setAttribute('fill', stc);
      p.band.setAttribute('fill-opacity', past);
      const has = n.add + n.del > 0;
      p.a.setAttribute('fill', has ? colors.st.new : stc);
      p.a.classList.toggle('rgs-stub', !has);
      p.d.setAttribute('fill', colors.st.del);
      const mc = n.mark ? markColor(n.mark) : null;
      if (mc && !p.mark) p.mark = svgEl('circle', { class: 'rgs-mark' }, markG);
      if (!mc && p.mark) { p.mark.remove(); p.mark = null; }
      if (p.mark) p.mark.setAttribute('fill', mc);
      const e = llEls.get(n.key), lab = leafText(n);
      if (e.textContent !== lab) e.textContent = lab;
    }

    guides();
    header();
    fillLegend(legend, {
      T, colors, tree, edges, graph, tint, lines: true,
      linksTitle: T('ring.legendLinksHover'), hint: T('ring.hintSun'),
    });
    hideTip();
    hoverN = null;
    if (W) { measure(); applyCam(); }
    applyGeometry();
    center();
    relabel();
    highlight(selNode());
  }
  const selNode = () => (selKey && tree ? tree.byKey.get(selKey) || null : null);
  const markColor = (name) => {
    const m = (graph.marks || []).find((x) => x && x.name === name);
    return m && m.color ? tint(m.color) : null;
  };

  function guides() {
    guideG.textContent = '';
    if (tree.count) return;
    svgEl('circle', { class: 'rgs-guide rgs-d', r: R_C + 90 }, guideG);
    svgEl('circle', { class: 'rgs-guide rgs-d', r: R_C + 190 }, guideG);
  }
  function center() {
    centerG.textContent = '';
    centerG.classList.remove('rgs-back');
    svgEl('circle', { class: 'rgs-disk', r: R_C - 1 }, centerG);
    // On a small disk (a narrow panel) the words grow back toward their screen size and the branch name, which the
    // header already shows, steps out.
    const s = S(), cz = clamp(1 / s, 1, 1.6), small = s * R_C < 52;
    const tg = svgEl('g', { transform: `scale(${cz.toFixed(3)})` }, centerG);
    const txt = (cls, y, str) => { const e = svgEl('text', { class: cls, y, 'dominant-baseline': 'central' }, tg); e.textContent = str; return e; };
    if (!tree.count) {
      txt('rgs-c-w', -8, T('ring.empty').toUpperCase()).style.fontSize = '9px';
      txt('rgs-c-e', 10, T('ring.emptySubSun'));
      return;
    }
    if (!fontFamily) fontFamily = getComputedStyle(svg).fontFamily || 'sans-serif';
    const lines = (y, n) => {
      if (!n.add && !n.del) return;
      const e = svgEl('text', { class: 'rgs-c-l', y, 'dominant-baseline': 'central' }, tg);
      const sp = (cls, s) => { const t = svgEl('tspan', { class: cls }, e); t.textContent = s; return t; };
      if (n.add) sp('rg-add', '+' + n.add).setAttribute('fill', colors.st.new);
      if (n.add && n.del) sp('', ' ');
      if (n.del) sp('rg-del', '−' + n.del).setAttribute('fill', colors.st.del);
    };
    const narrow = (str, size, avail, weight) => {
      measureCtx.font = `${weight} ${size}px ${fontFamily}`;
      avail /= cz;
      if (measureCtx.measureText(str).width <= avail) return str;
      let t = str;
      while (t.length > 2 && measureCtx.measureText(t + '…').width > avail) t = t.slice(0, -1);
      return t + '…';
    };
    const F = focusKey ? tree.byKey.get(focusKey) : null;
    if (F) {
      centerG.classList.add('rgs-back');
      txt('rgs-c-back', -24, T('ring.back'));
      txt('rgs-c-f', -6, narrow(F.type === 'group' ? F.label.toUpperCase() : F.label, 9, 110, 600));
      txt('rgs-c-w', 12, T('ring.changes', { n: F.n }).toUpperCase());
      lines(28, F);
      return;
    }
    if (!small) txt('rgs-c-name', -33, narrow(graph.title || T('ring.title'), 8.6, 96, 600));
    txt('rgs-c-n', small ? -12 : -7, String(tree.count));
    txt('rgs-c-w', small ? 12 : 16, T('ring.changesWord', { n: tree.count }).toUpperCase());
    lines(small ? 29 : 32, tree.root);
  }
  function header() {
    titleEl.textContent = graph.title || T('ring.title');
    const parts = [T('ring.changes', { n: tree.count })];
    if (tree.groups) parts.push(T('ring.groups', { n: tree.groups }));
    if (edges.length) parts.push(T('ring.links', { n: edges.length }));
    statsEl.textContent = (graph.subtitle ? graph.subtitle + '  ·  ' : '') + parts.join(' · ');
  }

  // ---- highlight: the hovered (or selected) petal / segment; a petal also draws curves to its linked ends ----
  function highlight(n) {
    for (const e of hiEls) e.classList.remove('on');
    hiEls = [];
    linkG.textContent = '';
    if (!n || n === CENTER || !tree || moving) { svg.classList.remove('rgs-dim'); return; }
    const on = (e) => { if (e) { e.classList.add('on'); hiEls.push(e); } };
    const lit = new Set();
    const stack = [n];
    while (stack.length) { const x = stack.pop(); lit.add(x); for (const k of x.kids) stack.push(k); }
    for (let p = n.parent; p && p.type !== 'root'; p = p.parent) lit.add(p);
    if (n.type === 'leaf') {
      const p0 = P(RP - 1, mid(n));
      for (const ed of edges) {
        const o = ed.a === n ? ed.b : ed.b === n ? ed.a : null;
        if (!o || !shown(o)) continue;
        lit.add(o);
        const ro = o.type === 'leaf' ? RP - 1 : tracks[o.type] ? tracks[o.type].r1 : RP - 1;
        const p1 = P(ro, mid(o));
        let da = Math.abs(mid(o) - mid(n)); if (da > Math.PI) da = TAU - da;
        const cr = Math.max(R_C * 0.6, Math.min(RP, ro) * (1 - 0.86 * (da / Math.PI)));
        const d = `M${pt(p0)}C${pt(P(cr, mid(n)))} ${pt(P(cr, mid(o)))} ${pt(p1)}`;
        svgEl('path', { class: 'rgs-halo', d }, linkG);
        svgEl('path', { class: 'rgs-link', d, stroke: colors.kind[ed.kind] }, linkG);
        svgEl('circle', { cx: f2(p1[0]), cy: f2(p1[1]), r: 2.2, fill: colors.kind[ed.kind] }, linkG);
      }
    }
    for (const x of lit) {
      if (x.type === 'leaf') {
        const p = petEls.get(x.key);
        if (p) { on(p.band); on(p.a); on(p.d); on(p.mark); }
        on(llEls.get(x.key));
      } else {
        on(segEls.get(x.key));
        const L = labEls.get(x.key);
        if (L) { on(L.text); on(L.rad); }
      }
    }
    svg.classList.add('rgs-dim');
  }

  // ---- tooltip ----
  function hideTip() { tip.classList.remove('on'); }
  function showTip(n, px, py) {
    if (n === CENTER) { hideTip(); return; }
    const hint = n.type === 'leaf' ? T('ring.hintLeaf') : T(n.key === focusKey ? 'ring.hintUp' : 'ring.hintZoom');
    fillTip(tip, n, { T, colors, edges, tint, hint });
    placeTip(tip, px, py, W, H);
  }

  // ---- hit test in polar coordinates ----
  function find(list, a, tolA) {
    let lo = 0, hi = list.length - 1, i = -1;
    while (lo <= hi) { const m = (lo + hi) >> 1; if (list[m].m0 <= a) { i = m; lo = m + 1; } else hi = m - 1; }
    let n = null;
    if (i >= 0 && a <= list[i].m1) n = list[i];
    else {
      const prev = i >= 0 ? list[i] : null, next = list[i + 1] || null;
      const dp = prev ? a - prev.m1 : Infinity, dn = next ? next.m0 - a : Infinity;
      if (Math.min(dp, dn) <= tolA) n = dp <= dn ? prev : next;
    }
    return n && shown(n) ? n : null;
  }
  function hit(px, py) {
    if (!tree || !tree.count || moving) return null;
    const s = S(), wx = (px - W / 2 - view.x) / s, wy = (py - CY - view.y) / s;
    const r = Math.hypot(wx, wy);
    let a = Math.atan2(wx, -wy);
    if (a < 0) a += TAU;
    if (r < R_C) return CENTER;
    for (const t of trackTypes) {
      const tr = tracks[t];
      if (r >= tr.r0 - 1.25 && r <= tr.r1 + 1.25) return find(tree.lists[t], a, 0);
    }
    if (r < RB - 1.5) return null;
    const n = find(tree.lists.leaf, a, 3 / (s * Math.max(r, 1)));
    if (!n) return null;
    const rl = labR(n);
    if (r <= rl + 1) return n;
    const e = llEls.get(n.key);
    if (!e || e.style.display === 'none') return null;
    return r <= rl + textW(e.textContent, 'leaf') * Math.pow(s, -0.7) + 6 ? n : null;
  }

  // ---- zoom into a segment: the shown slice and the fit scale move together ----
  let animTask = null, animTimer = 0;
  function zoomTo(key, resetView) {
    const F = key ? tree.byKey.get(key) : null;
    focusKey = F ? F.key : null;
    const to = F ? [F.a0, F.a1] : [0, TAU];
    const from = [dom.d0, dom.d1], kFrom = k0, kTo = fitScale(to[0], to[1]);
    const vFrom = { ...view }, vTo = resetView ? { k: 1, x: 0, y: 0 } : { ...view };
    center();
    if (animTask) tasks.delete(animTask);
    const finish = () => {
      animTask = null;
      clearTimeout(animTimer);
      moving = false;
      svg.classList.remove('rgs-moving');
      relabel();
      refreshHover();
    };
    const set = (e) => {
      dom.d0 = from[0] + (to[0] - from[0]) * e;
      dom.d1 = from[1] + (to[1] - from[1]) * e;
      k0 = kFrom + (kTo - kFrom) * e;
      view.k = vFrom.k * Math.pow(vTo.k / vFrom.k, e); view.x = vFrom.x + (vTo.x - vFrom.x) * e; view.y = vFrom.y + (vTo.y - vFrom.y) * e;
      applyCam();
      applyGeometry();
    };
    hideTip();
    if (reducedMotion()) { set(1); dom.d0 = to[0]; dom.d1 = to[1]; applyGeometry(); finish(); return; }
    moving = true;
    svg.classList.add('rgs-moving');
    highlight(null);
    const t0 = performance.now();
    const task = (now) => {
      if (task !== animTask) return false;
      const t = Math.min(1, (now - t0) / ZOOM_MS), e = t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
      set(e);
      if (t < 1) return true;
      dom.d0 = to[0]; dom.d1 = to[1];
      applyGeometry();
      finish();
      return false;
    };
    animTask = task;
    tasks.add(task);
    kick();
    // No frames (a throttled window, a headless shot): finish the move without them.
    clearTimeout(animTimer);
    animTimer = setTimeout(() => { if (animTask === task && !dead) task(t0 + ZOOM_MS); }, ZOOM_MS + 300);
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
      svg.classList.toggle('rg-pt', !!n && (n !== CENTER || !!focusKey));
    }
    if (n) showTip(n, px, py); else hideTip();
  }
  const upKey = (n) => (n && n.parent && n.parent.type !== 'root' ? n.parent.key : null);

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
    if (n === CENTER) {
      if (e.detail === 1 && focusKey) zoomTo(upKey(tree.byKey.get(focusKey)), true);
      return;
    }
    if (n.type === 'leaf') {
      selKey = n.key;
      drawSel();
      if (e.detail === 1) studio.select(n.ref.id);
      return;
    }
    if (e.detail > 1) return;
    zoomTo(n.key === focusKey ? upKey(n) : n.key, true);
  }
  function onDbl(e) {
    const p = local(e), n = hit(p.x, p.y);
    if (n && n.type === 'leaf') { if (n.file && typeof studio.open === 'function') studio.open(n.file, n.line || undefined); return; }
    if (n) return;
    fitAll();
  }
  function fitAll() {
    if (focusKey || Math.abs(view.k - 1) > 1e-3 || Math.abs(view.x) > 0.5 || Math.abs(view.y) > 0.5) zoomTo(null, true);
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
    if (e.key !== 'Escape') return;
    if (selKey) { selKey = null; drawSel(); highlight(hoverN); }
    fitAll();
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
      selKey = n ? n.key : null;
      drawSel();
      if (!hoverN) highlight(selNode());
    },
    selected() { const n = selNode(); return n ? n.ref.id : null; },
    theme() { if (tree) rebuild(); },
    state() { return { focus: focusKey }; },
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
