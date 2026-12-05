// «Круги на воде» (Ripples): the change graph around ONE change.
// The change in focus sits in the center as a card; every other change sits on an oval ring by its link distance
// from it (ring 1 = an edge between them, ring 2 = two steps ...; the same class / method is a weak step, drawn
// fainter). Angles follow the meaning groups (a group = a sector); changes with no path to the focus rest in an
// outer "not linked" band. A new focus sends one ripple outward and the chips glide to their new rings; at rest
// nothing runs. Contract: views/VIEWS.md; graph: views/change-map-3d/FORMAT.md.

const SVGNS = 'http://www.w3.org/2000/svg';
const KIND_COLOR = { calls: '#9b8cff', field: '#3fd6ea', event: '#ffb547', inspector: '#ff74b8', link: '#9aa3c7' };
const GROUP_COLORS = ['#8b7bff', '#3fd6ea', '#ff9f5a', '#36d97f', '#ff74b8', '#4f8dff', '#ffd25a', '#c9a36b', '#b18cff', '#5ee0c0'];
const NEUTRAL = '#8f9ac8';
const ST_COLOR = { new: 'var(--view-st-new, #3fcf6e)', mod: 'var(--view-st-mod, #f2c230)', del: 'var(--view-st-del, #f2554f)', code: 'var(--view-sub)' };
const CARD_W = 300, CARD_H = 120, CARD_M = 22;        // focus card (its height follows the "why") and the room around it for its shadow
const CHIP_H = 24, CHIP_PAD = 10, LABEL_MAX = 176, FONT_PX = 12, DOT_D = 11;
// Focus + context: the further the ring, the smaller and fainter its chips and the tighter the gap.
const RING_SCALE = [1, 1.08, 0.88, 0.78, 0.72];
const RING_ALPHA = [1, 1, 0.95, 0.88, 0.82];
const RING_GAP = [0, 30, 22, 18, 16];
const BAND_SCALE = 0.64, BAND_ALPHA = 0.5, BAND_GAP = 30;
const MAX_RING = 4;                                    // the last ring holds everything further ("4+ steps")
const ASPECT = 1.7;                                    // rings are ovals: a pond at a slant; fits wide panels and horizontal labels
const SEAM = 0.46;                                     // parametric gap on the left where the ring labels sit
const GLIDE_MS = 760, RIPPLE_MS = 1350, FIT_MS = 360, DBL_MS = 380;
let seq = 0;

const CSS = `
.rp{position:absolute;inset:0;overflow:hidden;user-select:none;-webkit-user-select:none;font-family:var(--font-ui);font-size:12px;color:var(--view-text);
 --rp-calls:color-mix(in srgb,${KIND_COLOR.calls} 76%,var(--view-text));--rp-field:color-mix(in srgb,${KIND_COLOR.field} 70%,var(--view-text));
 --rp-event:color-mix(in srgb,${KIND_COLOR.event} 74%,var(--view-text));--rp-inspector:color-mix(in srgb,${KIND_COLOR.inspector} 74%,var(--view-text));
 --rp-link:var(--view-sub);--rp-chip:color-mix(in srgb,var(--view-bg-solid) 86%,var(--view-text));
 --rp-chip1:color-mix(in srgb,var(--view-bg-solid) 80%,var(--view-text));--rp-chip-band:color-mix(in srgb,var(--view-bg-solid) 93%,var(--view-text));
 --rp-chip-line:color-mix(in srgb,var(--view-bg-solid) 66%,var(--view-text))}
.rp-svg{position:absolute;inset:0;width:100%;height:100%;display:block;cursor:grab;touch-action:none;outline:none}
.rp-svg.pan{cursor:grabbing}
.rp-svg text{font-family:inherit}
.rp-wedge{stroke:none;fill:var(--sc);fill-opacity:.075}
.rp-wedge.dim{fill-opacity:.035}
.rp-rim{fill:none;stroke:var(--sc);stroke-width:2.2;stroke-opacity:.6;vector-effect:non-scaling-stroke;stroke-linecap:round}
.rp-div{fill:none;stroke:var(--view-line);stroke-width:1;vector-effect:non-scaling-stroke}
.rp-sl{pointer-events:none}
.rp-sl .m{font-size:12.5px;font-weight:600;fill:color-mix(in srgb,var(--sc) 62%,var(--view-text))}
.rp-sl .n{font-weight:400;fill:var(--view-sub)}
.rp-sl .s{font-size:9.5px;letter-spacing:.07em;text-transform:uppercase;fill:var(--view-sub)}
.rp-ring{fill:none;stroke:var(--view-line);stroke-width:1;vector-effect:non-scaling-stroke}
.rp-ring.r1{stroke:color-mix(in srgb,var(--view-line),var(--view-text) 22%);stroke-width:1.3}
.rp-ring.band{stroke-dasharray:2 5}
.rp-ring.lit{stroke:var(--accent);stroke-width:2;stroke-opacity:.8}
.rp-rl{pointer-events:none}
.rp-rl rect{fill:var(--view-bg-solid);stroke:var(--view-line);vector-effect:non-scaling-stroke}
.rp-rl text{font-size:11px;fill:var(--view-sub);text-anchor:middle;dominant-baseline:central}
.rp-rl .c{fill:var(--view-label);font-weight:600}
.rp-ripple{fill:none;stroke:var(--accent);vector-effect:non-scaling-stroke;pointer-events:none}
.rp-eg{fill:none;transition:opacity .16s}
.rp-eg path{fill:none;stroke-width:1.5;vector-effect:non-scaling-stroke;stroke-linecap:round}
.rp-eg.k-calls .p1{stroke:var(--rp-calls)}
.rp-eg.k-field .p1{stroke:var(--rp-field);stroke-dasharray:.5 4.5;stroke-width:2.4}
.rp-eg.k-event .p1{stroke:var(--rp-event);stroke-dasharray:7 5}
.rp-eg.k-inspector .p1{stroke:var(--rp-inspector);stroke-width:4.4}
.rp-eg.k-inspector .p2{stroke:var(--view-bg-solid);stroke-width:1.7}
.rp-eg.k-link .p1{stroke:var(--rp-link)}
.rp-eg.weak .p1{stroke:var(--view-sub);stroke-width:1;stroke-dasharray:1 3}
.rp-eg{opacity:.85}
.rp-eg.same{opacity:.32}
.rp-eg.far{opacity:.5}
.rp-eg.long{opacity:.2}
.rp-eg.weak{opacity:.55}
.rp-eg.off{display:none}
.rp-hov .rp-eg{opacity:.07}
.rp-hov .rp-eg.hot{opacity:.95;display:inline}
.rp-hov .rp-eg.path{opacity:1;display:inline}
.rp-hov .rp-eg.path .p1{stroke-width:3}
.rp-hov .rp-eg.path.k-inspector .p1{stroke-width:5.5}
.rp-n{cursor:pointer}
.rp-n.focus{pointer-events:none}
.rp-chip{fill:var(--rp-chip);stroke:var(--rp-chip-line);stroke-width:1;vector-effect:non-scaling-stroke}
.rp-n.mk .rp-chip{stroke:var(--mk)}
.rp-n.r1 .rp-chip{fill:var(--rp-chip1);stroke-width:1.4}
.rp-n.band .rp-chip{fill:var(--rp-chip-band)}
.rp-n.prop .rp-chip{stroke-dasharray:4 3}
.rp-st{fill:var(--st)}
.rp-lb{fill:var(--view-text);font-size:${FONT_PX}px;dominant-baseline:central;pointer-events:none}
.rp-n.band .rp-lb{fill:var(--view-sub)}
.rp-dot{fill:var(--st);stroke:var(--view-bg-solid);stroke-width:1.5;vector-effect:non-scaling-stroke}
.rp-n.dot .rp-chip,.rp-n.dot .rp-lb,.rp-n.dot .rp-st{display:none}
.rp-n:not(.dot) .rp-dot{display:none}
.rp-n:hover .rp-chip{stroke:var(--accent);stroke-width:1.8}
.rp-n:hover .rp-dot{stroke:var(--accent)}
.rp-n.lit .rp-chip,.rp-n.lit .rp-dot{stroke:var(--accent);stroke-width:2.2}
.rp-n>g{transition:opacity .16s}
.rp-hov .rp-n:not(.hot)>g{opacity:.25}
.rp-card{overflow:visible}
.rp-cardin{box-sizing:border-box;position:relative;margin:${CARD_M}px;width:${CARD_W}px;height:${CARD_H}px;padding:10px 14px 10px 18px;
 border-radius:var(--view-card-radius,14px);background:linear-gradient(180deg,var(--view-card-a),var(--view-card-b));color:var(--view-card-text);
 box-shadow:0 6px 22px color-mix(in srgb,#000 30%,transparent),0 0 0 1px color-mix(in srgb,var(--st) 55%,transparent);
 display:flex;flex-direction:column;gap:3px;cursor:pointer;font-family:var(--font-ui);overflow:hidden}
.rp-cardin::before{content:"";position:absolute;left:0;top:12px;bottom:12px;width:4px;border-radius:0 3px 3px 0;background:var(--st)}
.rp-ck{display:flex;align-items:center;gap:6px;font-size:10px;letter-spacing:.07em;text-transform:uppercase;color:var(--view-card-file);white-space:nowrap;overflow:hidden}
.rp-ck i{flex:none;width:8px;height:8px;border-radius:50%;background:var(--gc)}
.rp-ck b{font-weight:600;color:var(--accent)}
.rp-ck span{overflow:hidden;text-overflow:ellipsis}
.rp-ct{font-size:15px;font-weight:600;color:var(--view-card-title);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.rp-cw{flex:1;min-height:0;font-size:12px;line-height:1.35;color:var(--view-card-why);display:-webkit-box;-webkit-line-clamp:3;-webkit-box-orient:vertical;overflow:hidden}
.rp-cf{font:11px var(--font-mono);color:var(--view-card-file);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.rp-cf:hover{color:var(--accent);text-decoration:underline}
.rp-alone{font-size:12px;fill:var(--view-sub);text-anchor:middle}
.rp-tip{position:absolute;z-index:5;display:none;max-width:330px;padding:8px 11px;border-radius:9px;background:var(--view-pop-bg);border:1px solid var(--view-btn-border);
 color:var(--view-text);font-size:12px;line-height:1.38;pointer-events:none;box-shadow:0 8px 24px color-mix(in srgb,#000 30%,transparent)}
.rp-tip b{display:block;color:var(--view-title);font-size:12.5px;font-weight:600;overflow-wrap:anywhere}
.rp-tip .f{font:11px var(--font-mono);color:var(--view-sub);margin-top:2px;overflow-wrap:anywhere}
.rp-tip .w{margin-top:5px}
.rp-tip .s{margin-top:6px;color:var(--view-sub);font-size:11px;display:flex;flex-wrap:wrap;gap:4px 10px;align-items:center}
.rp-tip .s i{display:inline-block;width:7px;height:7px;border-radius:50%;background:var(--c);margin-right:5px;vertical-align:0}
.rp-legend{position:absolute;left:10px;bottom:10px;z-index:3;max-width:calc(100% - 20px);box-sizing:border-box;padding:6px 10px;border-radius:9px;
 background:var(--view-panel-bg);border:1px solid var(--view-btn-border);color:var(--view-sub);font-size:11px;pointer-events:none;opacity:.94}
.rp-lrow{display:flex;flex-wrap:wrap;gap:3px 13px}
.rp-lr{display:flex;align-items:center;gap:6px;white-space:nowrap}
.rp-lr svg{display:block}
.rp-hint{margin-top:4px;font-size:10.5px;opacity:.78}
.rp-back{position:absolute;left:10px;top:10px;z-index:3;display:none;max-width:min(320px,calc(100% - 20px));box-sizing:border-box;padding:4px 10px;border-radius:8px;
 background:var(--view-btn-bg);border:1px solid var(--view-btn-border);color:var(--view-btn-text);font:12px var(--font-ui);cursor:pointer;
 white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.rp-back:hover{border-color:var(--accent)}
.rp-empty{position:absolute;inset:0;display:none;flex-direction:column;align-items:center;justify-content:center;gap:8px;text-align:center;padding:24px;pointer-events:none}
.rp-empty svg{width:220px;height:120px;opacity:.9}
.rp-empty ellipse{fill:none;stroke:var(--view-line);stroke-width:1.2}
.rp-empty .t{font-size:15px;font-weight:600;color:var(--view-title)}
.rp-empty .u{max-width:360px;font-size:12px;line-height:1.45;color:var(--view-sub)}
`;

// ---------- helpers ----------

function svg(tag, attrs, parent) {
  const e = document.createElementNS(SVGNS, tag);
  if (attrs) for (const k in attrs) e.setAttribute(k, attrs[k]);
  if (parent) parent.appendChild(e);
  return e;
}
function html(tag, cls, parent) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (parent) parent.appendChild(e);
  return e;
}
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const f1 = (v) => (Math.round(v * 10) / 10).toString();
const lerp = (a, b, e) => a + (b - a) * e;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const easeInOut = (p) => (p < 0.5 ? 4 * p * p * p : 1 - Math.pow(-2 * p + 2, 3) / 2);
const easeOut = (p) => 1 - Math.pow(1 - p, 3);
const hexOk = (c) => typeof c === 'string' && /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(c.trim());
const normFile = (f) => String(f || '').replace(/\\/g, '/');
const dirOf = (f) => { const s = normFile(f), i = s.lastIndexOf('/'); return i < 0 ? '' : s.slice(0, i); };
const baseOf = (f) => normFile(f).split('/').pop();

function stateOf(n) {
  if (n.status === 'code') return 'code';
  const fs = n.fileState;
  if (fs === 'added' || fs === 'untracked') return 'new';
  if (fs === 'deleted') return 'del';
  if (fs === 'modified') return 'mod';
  const h = Array.isArray(n.hunks) ? n.hunks : [];
  return h.length === 1 && h[0].at === 1 && !h[0].del && h[0].add > 0 ? 'new' : 'mod';
}

// ---------- the view ----------

export function render(el, graph, studio) {
  studio = studio || {};
  const uid = ++seq;
  let cardH = CARD_H;
  const reduce = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

  // UI strings: the window looks them up in our strings.json (then app/i18n).
  const t = (k, v) => (typeof studio.t === 'function' ? studio.t(k, v) : k);

  // ----- DOM -----
  const root = html('div', 'rp', el);
  html('style', '', root).textContent = CSS;
  const svgRoot = svg('svg', { class: 'rp-svg', tabindex: '-1' }, root);
  const defs = svg('defs', null, svgRoot);
  const glowId = `rp-glow-${uid}`;
  const grad = svg('radialGradient', { id: glowId }, defs);
  svg('stop', { offset: '0', style: 'stop-color:var(--accent);stop-opacity:.32' }, grad);
  svg('stop', { offset: '.55', style: 'stop-color:var(--accent);stop-opacity:.08' }, grad);
  svg('stop', { offset: '1', style: 'stop-color:var(--accent);stop-opacity:0' }, grad);
  const camG = svg('g', null, svgRoot);
  const gSectors = svg('g', null, camG);
  const gDiv = svg('path', { class: 'rp-div' }, camG);
  const gRings = svg('g', null, camG);
  const glow = svg('ellipse', { rx: CARD_W * 0.95, ry: cardH * 1.15, fill: `url(#${glowId})` }, camG);
  const ripples = [svg('ellipse', { class: 'rp-ripple', rx: 1, ry: 1, opacity: 0 }, camG), svg('ellipse', { class: 'rp-ripple', rx: 1, ry: 1, opacity: 0 }, camG)];
  const gEdges = svg('g', null, camG);
  const gWeak = svg('g', null, camG);
  const gNodes = svg('g', null, camG);
  const gRingLabels = svg('g', null, camG);
  const gSecLabels = svg('g', null, camG);
  const cardG = svg('g', null, camG);
  const cardFO = svg('foreignObject', { class: 'rp-card', x: -CARD_W / 2 - CARD_M, y: -cardH / 2 - CARD_M, width: CARD_W + 2 * CARD_M, height: cardH + 2 * CARD_M }, cardG);
  const cardIn = html('div', 'rp-cardin', cardFO);
  const aloneT = svg('text', { class: 'rp-alone', x: 0, y: cardH / 2 + 34 }, cardG);
  const tip = html('div', 'rp-tip', root);
  const legend = html('div', 'rp-legend', root);
  const back = html('button', 'rp-back', root);
  const empty = html('div', 'rp-empty', root);

  // ----- state -----
  let dead = false;
  let M = null;                 // model of the graph
  let L = null;                 // layout around the focus
  let focus = null;
  const history = [];
  const nodeEls = new Map();    // id → { g, inner, sig, gone }
  const ringEls = new Map();    // key (1..n | 'band') → { el, lab, rect, text, gone }
  let edgeEls = [];             // { a, b, kind, g, p1, p2, key }
  const edgeByPair = new Map(); // 'a|b' → [edge rec]
  let weakEls = [];             // { a, b, g, p1 }
  let secEls = [];              // { s, wedge, rim, lab }
  const cur = { nodes: new Map(), rings: new Map(), rim: { A: CARD_W, B: cardH }, card: { x: 0, y: 0, s: 1, o: 0 } };
  let tween = null, ripple = null, camTween = null, raf = 0;
  let cam = { x: 0, y: 0, k: 1 }, userCam = false;
  let hovId = null, hotEls = [];
  let down = null, lastClick = null;

  // ----- measuring -----
  const ctx = document.createElement('canvas').getContext('2d');
  let fontFam = 'sans-serif';
  const textW = (s, px, weight) => { ctx.font = `${weight || 400} ${px}px ${fontFam}`; return ctx.measureText(s).width; };
  function fitText(s, px, max, weight) {
    if (textW(s, px, weight) <= max) return s;
    let lo = 0, hi = s.length;
    while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (textW(s.slice(0, mid) + '…', px, weight) <= max) lo = mid; else hi = mid - 1; }
    return s.slice(0, lo).trimEnd() + '…';
  }

  // ---------- model ----------

  function buildModel(g) {
    const nodes = Array.isArray(g && g.nodes) ? g.nodes.filter((n) => n && n.id != null) : [];
    const byId = new Map(nodes.map((n) => [String(n.id), n]));
    const marks = new Map();
    for (const m of Array.isArray(g && g.marks) ? g.marks : []) if (m && m.name != null && hexOk(m.color)) marks.set(String(m.name), m.color.trim());
    const C = new Map(), order = [];
    for (const n of nodes) {
      if (n.kind !== 'change') continue;
      const id = String(n.id);
      if (C.has(id)) continue;
      const mk = Array.isArray(n.marks) ? n.marks.map((x) => marks.get(String(x))).find(Boolean) : null;
      C.set(id, { id, n, i: order.length, label: String(n.label || baseOf(n.file) || id), file: n.file ? String(n.file) : '', line: Number(n.line) || 1,
        st: stateOf(n), mark: mk || null, strong: new Map(), weak: new Set(), sector: 0, group: null, text: '', w: 0 });
      order.push(id);
    }
    // containers → their changes; the nearest class (or method) makes the weak "same class" step
    const under = new Map(), byClass = new Map();
    for (const id of order) {
      const c = C.get(id);
      let p = c.n.parent != null ? String(c.n.parent) : null, cls = null, meth = null;
      for (let k = 0; p && k < 32; k++) {
        const pn = byId.get(p);
        if (!pn || pn.kind === 'change' || pn.kind === 'group') break;
        if (!under.has(p)) under.set(p, []);
        under.get(p).push(id);
        if (pn.kind === 'class' && !cls) cls = p;
        if (pn.kind === 'method' && !meth) meth = p;
        p = pn.parent != null ? String(pn.parent) : null;
      }
      const key = cls || meth;
      if (key) { if (!byClass.has(key)) byClass.set(key, []); byClass.get(key).push(id); }
    }
    const ends = (x) => { const s = String(x); return C.has(s) ? [s] : (under.get(s) || []).slice(0, 16); };
    const edges = [], seen = new Set();
    for (const e of Array.isArray(g && g.edges) ? g.edges : []) {
      if (!e || e.from == null || e.to == null) continue;
      const kind = KIND_COLOR[e.kind] && e.kind !== 'link' ? e.kind : 'link';
      for (const a of ends(e.from)) for (const b of ends(e.to)) {
        if (a === b) continue;
        const key = a + '\u0001' + b + '\u0001' + kind;
        if (seen.has(key)) continue;
        seen.add(key);
        const r = { a, b, kind, label: e.label ? String(e.label) : '', via: e.via ? String(e.via) : '', key };
        edges.push(r);
        for (const [x, y] of [[a, b], [b, a]]) { const m = C.get(x).strong; if (!m.has(y)) m.set(y, []); m.get(y).push(r); }
      }
    }
    for (const list of byClass.values()) {
      if (list.length < 2) continue;
      const pairs = list.length <= 24;
      for (let i = 0; i < list.length; i++) for (let j = i + 1; j < (pairs ? list.length : Math.min(list.length, i + 2)); j++) {
        C.get(list[i]).weak.add(list[j]); C.get(list[j]).weak.add(list[i]);
      }
    }
    // meaning groups → sectors (the innermost group wins); no groups at all → sectors by folder
    const groups = new Map();
    let ci = 0;
    for (const n of nodes) {
      if (n.kind !== 'group') continue;
      const id = String(n.id);
      if (groups.has(id)) continue;
      groups.set(id, { id, label: String(n.label || id), type: n.type ? String(n.type) : '', color: hexOk(n.color) ? n.color.trim() : GROUP_COLORS[ci++ % GROUP_COLORS.length],
        parentId: n.parent != null ? String(n.parent) : null, parent: null, kids: [], members: new Set(), depth: 0, own: [], children: n.children });
    }
    for (const gr of groups.values()) {
      let p = gr.parentId && groups.has(gr.parentId) && gr.parentId !== gr.id ? groups.get(gr.parentId) : null;
      for (let q = p, k = 0; q && k < 64; q = q.parentId ? groups.get(q.parentId) : null, k++) if (q === gr) { p = null; break; }
      gr.parent = p;
      if (p) p.kids.push(gr);
    }
    for (const gr of groups.values()) {
      for (let q = gr.parent, k = 0; q && k < 64; q = q.parent, k++) gr.depth++;
      for (const ch of Array.isArray(gr.children) ? gr.children : []) for (const id of ends(ch)) gr.members.add(id);
    }
    const ungrouped = [];
    for (const id of order) {
      let best = null;
      for (const gr of groups.values()) if (gr.members.has(id) && (!best || gr.depth > best.depth)) best = gr;
      if (best) { best.own.push(id); C.get(id).group = best; } else ungrouped.push(id);
    }
    const sectors = [];
    const anyGroup = [...groups.values()].some((gr) => gr.own.length);
    if (anyGroup) {
      const emit = (gr) => {
        if (gr.own.length) sectors.push({ key: 'g:' + gr.id, label: gr.label, sub: gr.parent ? gr.parent.label : gr.type, color: gr.color, ids: gr.own, dim: false });
        for (const k of gr.kids) emit(k);
      };
      for (const gr of groups.values()) if (!gr.parent) emit(gr);
      if (ungrouped.length) sectors.push({ key: '~none', label: t('rp.noGroup'), sub: '', color: NEUTRAL, ids: ungrouped, dim: true });
    } else if (order.length) {
      const by = new Map();
      for (const id of order) { const d = dirOf(C.get(id).file) || '.'; if (!by.has(d)) by.set(d, []); by.get(d).push(id); }
      let list = [...by.entries()].map(([d, ids]) => ({ d, ids }));
      if (list.length > 9) {
        const keep = [...list].sort((a, b) => b.ids.length - a.ids.length).slice(0, 8);
        const rest = list.filter((x) => !keep.includes(x));
        list = list.filter((x) => keep.includes(x)).concat([{ d: '~other', ids: rest.flatMap((x) => x.ids) }]);
      }
      list.forEach((x, i) => sectors.push({ key: 'd:' + x.d, label: x.d === '~other' ? t('rp.other') : x.d.split('/').slice(-2).join('/'),
        sub: x.d === '~other' ? '' : t('rp.folder'), color: x.d === '~other' ? NEUTRAL : GROUP_COLORS[i % GROUP_COLORS.length], ids: x.ids, dim: true }));
    }
    sectors.forEach((s, k) => { for (const id of s.ids) C.get(id).sector = k; });
    // angles: proportional to the size (softened), every sector some room; the seam on the left stays free
    const n = sectors.length, avail = Math.PI * 2 - SEAM;
    if (n) {
      const w = sectors.map((s) => Math.pow(s.ids.length, 0.8)), sw = w.reduce((a, b) => a + b, 0);
      const minSpan = Math.min(0.32, (avail / n) * 0.55);
      let tt = Math.PI + SEAM / 2;
      sectors.forEach((s, k) => {
        const span = n === 1 ? avail : minSpan + ((avail - minSpan * n) * w[k]) / sw;
        const pad = n === 1 ? 0 : Math.min(0.045, span * 0.12);
        s.t0 = tt; s.t1 = tt + span; s.a0 = tt + pad; s.a1 = tt + span - pad;
        tt += span;
      });
    }
    return { C, order, edges, sectors, groups, byId };
  }

  function measureAll() {
    const fam = getComputedStyle(root).fontFamily;
    if (fam) fontFam = fam;
    for (const c of M.C.values()) {
      c.text = fitText(c.label, FONT_PX, LABEL_MAX);
      c.w = Math.ceil(textW(c.text, FONT_PX)) + 2 * CHIP_PAD + 11;
    }
  }

  function defaultFocus() {
    let best = null, bs = -1;
    for (const id of M.order) {
      const c = M.C.get(id), s = c.strong.size * 100 + c.weak.size;
      if (s > bs) { bs = s; best = id; }
    }
    return best;
  }

  // ---------- layout ----------

  function hit(a, b, m) { return Math.abs(a.x - b.x) < a.hw + b.hw + m && Math.abs(a.y - b.y) < a.hh + b.hh + m; }
  function fits(rects, lab, obst, reach) {
    const n = rects.length;
    for (const r of rects) {
      if (hit(r, lab, 4)) return false;
      for (const o of obst) if (hit(r, o, 7)) return false;
    }
    for (let i = 0; i < n; i++) for (let d = 1; d <= Math.min(reach, n - 1); d++) if (hit(rects[i], rects[(i + d) % n], 5)) return false;
    return true;
  }

  // Places one ring: angles from the sectors, then the oval grows until nothing overlaps (or the ring turns into dots).
  function placeRing(ids, sc, A0, B0, obst, label, ly, allowDot, lmax) {
    const n = ids.length, ts = new Array(n);
    for (let i = 0; i < n;) {
      const s = M.C.get(ids[i]).sector;
      let j = i;
      while (j < n && M.C.get(ids[j]).sector === s) j++;
      const sec = M.sectors[s], m = j - i;
      for (let k = 0; k < m; k++) ts[i + k] = sec.a0 + ((k + 0.5) * (sec.a1 - sec.a0)) / m;
      i = j;
    }
    const lw = textW(label, 11) + 18;
    let best = null;
    for (const dot of allowDot ? [false, true] : [false]) {
      const hh = dot ? DOT_D / 2 : (CHIP_H * sc) / 2;
      const hw = ids.map((id) => (dot ? DOT_D / 2 : (M.C.get(id).w * sc) / 2));
      // many dots lie in two or three staggered rows, like gravel at the pond's edge
      const rows = dot ? (n > 120 ? 3 : n > 45 ? 2 : 1) : 1, rg = DOT_D + 5, mid = (rows - 1) / 2;
      for (let lam = 1; lam <= lmax + 1e-9; lam *= 1.04) {
        const A = A0 * lam, B = B0 * lam;
        const rects = ts.map((tt, k) => { const o = (k % rows) * rg; return { x: (A + o * ASPECT) * Math.cos(tt), y: (B + o) * Math.sin(tt), hw: hw[k], hh }; });
        const lab = { x: -A - mid * rg * ASPECT, y: ly, hw: lw / 2, hh: 9 };
        best = { A: A + mid * rg * ASPECT, B: B + mid * rg, rects, dot, lab, hh: hh + mid * rg };
        if (fits(rects, lab, obst, rows + 1)) return best;
      }
    }
    return best;
  }

  function computeLayout() {
    const out = { focus, dist: new Map(), via: new Map(), pos: new Map(), rings: [], band: null, rim: { A: CARD_W / 2 + 60, B: cardH / 2 + 44 }, bounds: null };
    if (!focus || !M.C.has(focus)) return out;
    // rings by link distance: strong edges first, the same class / method as a weak step
    const dist = out.dist, via = out.via;
    dist.set(focus, 0);
    let frontier = [focus];
    for (let d = 1; frontier.length; d++) {
      const cand = new Map();
      for (const u of frontier) for (const [v, recs] of M.C.get(u).strong) if (!dist.has(v) && (!cand.has(v) || cand.get(v).weak)) cand.set(v, { from: u, weak: false, kind: recs[0].kind });
      for (const u of frontier) for (const v of M.C.get(u).weak) if (!dist.has(v) && !cand.has(v)) cand.set(v, { from: u, weak: true, kind: 'weak' });
      for (const [v, info] of cand) { dist.set(v, d); via.set(v, info); }
      frontier = [...cand.keys()];
    }
    const rings = [], band = [];
    let maxD = 0;
    for (const id of M.order) {
      if (id === focus) continue;
      const d = dist.get(id);
      if (d == null) { band.push(id); continue; }
      maxD = Math.max(maxD, d);
      const r = Math.min(d, MAX_RING);
      (rings[r] = rings[r] || []).push(id);
    }
    const bySector = (a, b) => M.C.get(a).sector - M.C.get(b).sector || M.C.get(a).i - M.C.get(b).i;
    let pA = CARD_W / 2, pB = cardH / 2, pHH = 0;
    let obst1 = [{ x: 0, y: 0, hw: CARD_W / 2 + 4, hh: cardH / 2 + 4 }], obst2 = [];
    let row = 0;                                       // ring labels alternate above / below the left axis: neighbours never collide
    const take = (ids, key, sc, alpha, label, gap, allowDot, lmax) => {
      ids.sort(bySector);
      const ly = row++ % 2 ? 11 : -11;
      const hh = (CHIP_H * sc) / 2;
      const B0 = pB + pHH + hh + gap, A0 = pA + (B0 - pB) * ASPECT;
      const g = placeRing(ids, sc, A0, B0, obst1.concat(obst2), label, ly, allowDot, lmax);
      const ring = { key, A: g.A, B: g.B, label, ly, n: ids.length, dot: g.dot };
      ids.forEach((id, k) => {
        const r = g.rects[k], weak = key !== 'band' && via.get(id) && via.get(id).weak;
        out.pos.set(id, { x: r.x, y: r.y, s: g.dot ? 1 : sc, o: alpha * (weak ? 0.8 : 1), dot: g.dot, ring: key, hw: r.hw, hh: r.hh });
      });
      obst2 = obst1; obst1 = g.rects.concat([g.lab]);
      pA = g.A; pB = g.B; pHH = g.hh;
      return ring;
    };
    for (let r = 1; r < rings.length; r++) {
      if (!rings[r] || !rings[r].length) continue;
      const lab = r === MAX_RING && maxD > MAX_RING ? t('rp.ringMore', { n: r }) : t('rp.ring', { n: r });
      out.rings.push(take(rings[r], r, RING_SCALE[r], RING_ALPHA[r], lab, RING_GAP[r], r >= 2, r === 1 ? 3.4 : 2.1));
    }
    if (band.length) out.band = take(band, 'band', BAND_SCALE, BAND_ALPHA, t('rp.unlinked'), BAND_GAP, true, 1.6);
    // rim: an oval around everything
    const outer = out.band || out.rings[out.rings.length - 1];
    if (outer) {
      let mu = 1;
      for (const p of out.pos.values()) mu = Math.max(mu, Math.hypot((Math.abs(p.x) + p.hw) / outer.A, (Math.abs(p.y) + p.hh) / outer.B));
      out.rim = { A: outer.A * mu + 16, B: outer.B * mu + 12 };
    }
    out.bounds = boundsOf(out.rim);
    return out;
  }

  // ---------- sectors (stable for a model: their angles do not depend on the focus) ----------

  function buildSectors() {
    gSectors.textContent = ''; gSecLabels.textContent = '';
    secEls = [];
    if (!M || M.order.length < 2) { gDiv.setAttribute('d', ''); return; }
    for (const s of M.sectors) {
      const style = `--sc:${s.color}`;
      const wedge = svg('path', { class: 'rp-wedge' + (s.dim ? ' dim' : ''), style }, gSectors);
      const rim = svg('path', { class: 'rp-rim', style }, gSectors);
      const lab = svg('text', { class: 'rp-sl', style }, gSecLabels);
      secEls.push({ s, wedge, rim, lab, fit: '' });
    }
  }

  function secLabelGeo(s, rim) {
    const tm = (s.t0 + s.t1) / 2, c = Math.cos(tm), sn = Math.sin(tm);
    const x = (rim.A + 12) * c, y = (rim.B + 10) * sn;
    const anchor = c > 0.3 ? 'start' : c < -0.3 ? 'end' : 'middle';
    const two = !!s.sub;
    const side = Math.abs(sn) <= 0.45;
    const arc = (s.t1 - s.t0) * (rim.A + rim.B) * 0.5;
    const maxW = side ? 210 : clamp(arc * 0.92, 54, 230);
    let ys, ym;
    if (!side && sn < 0) { ym = y - 4; ys = ym - 15; } else if (!side) { ys = y + 12; ym = two ? ys + 15 : y + 14; } else { ym = two ? y + 9 : y + 4; ys = y - 7; }
    return { x, ys, ym, anchor, two, maxW };
  }

  function boundsOf(rim) {
    let x0 = -rim.A, x1 = rim.A, y0 = -rim.B, y1 = rim.B;
    if (M && M.order.length > 1) for (const s of M.sectors) {
      const g = secLabelGeo(s, rim), w = Math.min(g.maxW, textW(s.label, 12.5, 600) + 30);
      const lx0 = g.anchor === 'start' ? g.x : g.anchor === 'end' ? g.x - w : g.x - w / 2;
      x0 = Math.min(x0, lx0); x1 = Math.max(x1, lx0 + w);
      y0 = Math.min(y0, (g.two ? Math.min(g.ys, g.ym) : g.ym) - 14); y1 = Math.max(y1, Math.max(g.ys, g.ym) + 6);
    }
    return { x0, y0, x1, y1 };
  }

  function fillSecLabels(rim) {
    for (const se of secEls) {
      const g = secLabelGeo(se.s, rim);
      const cnt = ' ' + se.s.ids.length;
      const main = fitText(se.s.label, 12.5, g.maxW - textW(cnt, 12.5), 600);
      const sub = g.two ? fitText(se.s.sub, 9.5, g.maxW) : '';
      const k = main + '\u0001' + sub;
      if (se.fit === k) continue;
      se.fit = k;
      se.lab.innerHTML = (g.two ? `<tspan class="s">${esc(sub)}</tspan>` : '') + `<tspan class="m">${esc(main)}<tspan class="n">${esc(cnt)}</tspan></tspan>`;
    }
  }

  // ---------- nodes and edges ----------

  function syncNodes() {
    for (const id of M.order) {
      const c = M.C.get(id);
      let ne = nodeEls.get(id);
      if (!ne) {
        const g = svg('g', { class: 'rp-n', 'data-id': id, opacity: 0 }, gNodes);
        ne = { g, inner: svg('g', null, g), sig: '', gone: false };
        nodeEls.set(id, ne);
      }
      ne.gone = false;
      const sig = [c.text, c.w, c.st, c.mark, c.n.status].join('\u0001');
      if (ne.sig === sig) continue;
      ne.sig = sig;
      const g = ne.inner, w = c.w, h = CHIP_H;
      g.textContent = '';
      svg('rect', { class: 'rp-chip', x: -w / 2, y: -h / 2, width: w, height: h, rx: h / 2 }, g);
      svg('circle', { class: 'rp-st', cx: -w / 2 + CHIP_PAD + 3, cy: 0, r: 3.4 }, g);
      const tx = svg('text', { class: 'rp-lb', x: -w / 2 + CHIP_PAD + 11, y: 0.5 }, g);
      tx.textContent = c.text;
      svg('circle', { class: 'rp-dot', r: DOT_D / 2 }, g);
      ne.g.style.setProperty('--st', ST_COLOR[c.st]);
      if (c.mark) ne.g.style.setProperty('--mk', c.mark); else ne.g.style.removeProperty('--mk');
      ne.g.classList.toggle('mk', !!c.mark);
      ne.g.classList.toggle('prop', c.n.status === 'proposed');
    }
    for (const [id, ne] of nodeEls) if (!M.C.has(id)) ne.gone = true;
  }

  function syncEdges() {
    const old = new Map(edgeEls.map((e) => [e.key, e]));
    edgeEls = [];
    edgeByPair.clear();
    for (const r of M.edges) {
      let e = old.get(r.key);
      if (e) old.delete(r.key);
      else {
        const g = svg('g', { class: 'rp-eg k-' + r.kind }, gEdges);
        e = { key: r.key, g, p1: svg('path', { class: 'p1' }, g), p2: r.kind === 'inspector' ? svg('path', { class: 'p2' }, g) : null };
      }
      Object.assign(e, { a: r.a, b: r.b, kind: r.kind, label: r.label, via: r.via });
      edgeEls.push(e);
      const pk = r.a < r.b ? r.a + '|' + r.b : r.b + '|' + r.a;
      if (!edgeByPair.has(pk)) edgeByPair.set(pk, []);
      edgeByPair.get(pk).push(e);
    }
    for (const e of old.values()) e.g.remove();
  }

  // Classes that depend on the focus: rings of the chips, which edges show, the weak steps.
  function applyLayoutClasses() {
    for (const [id, ne] of nodeEls) {
      if (ne.gone) continue;
      const p = L.pos.get(id), isF = id === focus;
      ne.g.classList.toggle('focus', isF);
      ne.g.classList.toggle('r1', !!p && p.ring === 1);
      ne.g.classList.toggle('band', !!p && p.ring === 'band');
      ne.g.classList.toggle('dot', !!p && p.dot);
    }
    for (const e of edgeEls) {
      const da = L.dist.get(e.a), db = L.dist.get(e.b);
      const off = da == null || db == null;
      e.g.classList.toggle('off', off);
      e.g.classList.toggle('same', !off && da === db);
      e.g.classList.toggle('far', !off && da !== db && Math.min(da, db) >= 3);
      // an edge across the pond (chips far apart in angle) stays faint until its chip is hovered
      let long = false;
      if (!off && e.a !== focus && e.b !== focus) {
        const pa = L.pos.get(e.a), pb = L.pos.get(e.b);
        if (pa && pb) { let d = Math.atan2(pb.y, pb.x / ASPECT) - Math.atan2(pa.y, pa.x / ASPECT); d = Math.abs(((d + 3 * Math.PI) % (2 * Math.PI)) - Math.PI); long = d > 1.5; }
      }
      e.g.classList.toggle('long', long);
    }
    gWeak.textContent = '';
    weakEls = [];
    for (const [v, info] of L.via) {
      if (!info.weak) continue;
      const g = svg('g', { class: 'rp-eg weak' }, gWeak);
      weakEls.push({ a: info.from, b: v, g, p1: svg('path', { class: 'p1' }, g) });
    }
  }

  function syncRings() {
    const want = new Map();
    for (const r of L.rings) want.set(r.key, r);
    if (L.band) want.set('band', L.band);
    for (const [key, r] of want) {
      let re = ringEls.get(key);
      if (!re) {
        const el = svg('ellipse', { class: 'rp-ring' + (key === 1 ? ' r1' : '') + (key === 'band' ? ' band' : ''), rx: 1, ry: 1, opacity: 0 }, gRings);
        const lab = svg('g', { class: 'rp-rl', opacity: 0 }, gRingLabels);
        re = { el, lab, rect: svg('rect', { rx: 9, ry: 9, height: 18, y: -9 }, lab), text: svg('text', { y: 0.5 }, lab), sig: '' };
        ringEls.set(key, re);
      }
      re.gone = false;
      re.ly = r.ly;
      const sig = r.label + '\u0001' + r.n;
      if (re.sig !== sig) {
        re.sig = sig;
        const cnt = ' · ' + r.n;
        re.text.innerHTML = `${esc(r.label)}<tspan class="c">${esc(cnt)}</tspan>`;
        const w = textW(r.label + cnt, 11) + 16;
        re.rect.setAttribute('width', f1(w)); re.rect.setAttribute('x', f1(-w / 2));
      }
    }
    for (const [key, re] of ringEls) if (!want.has(key)) re.gone = true;
  }

  function fillCard() {
    const c = focus && M.C.get(focus);
    cardG.style.display = c ? '' : 'none';
    glow.style.display = c ? '' : 'none';
    if (!c) return;
    // the card is as tall as its "why" needs (up to three lines)
    const why = String(c.n.why || '');
    const lines = why ? clamp(Math.ceil((textW(why, 12) * 1.04) / (CARD_W - 34)), 1, 3) : 0;
    cardH = Math.round(80 + lines * 16.5);
    cardIn.style.height = cardH + 'px';
    cardFO.setAttribute('y', -cardH / 2 - CARD_M);
    cardFO.setAttribute('height', cardH + 2 * CARD_M);
    glow.setAttribute('ry', f1(cardH * 1.2));
    aloneT.setAttribute('y', cardH / 2 + 34);
    const gr = c.group || null;
    const gLabel = gr ? gr.label : '';
    const gColor = gr ? gr.color : NEUTRAL;
    const badge = c.n.status === 'code' ? t('rp.st.code') : c.n.status === 'proposed' ? t('rp.st.proposed') : c.n.status === 'past' ? t('rp.st.past') + (c.n.rev ? ' · ' + c.n.rev : '') : t('rp.st.' + c.st);
    cardIn.style.setProperty('--st', ST_COLOR[c.st]);
    cardIn.style.setProperty('--gc', gColor);
    cardIn.innerHTML =
      `<div class="rp-ck"><b>${esc(t('rp.focus'))}</b><span>· ${esc(badge)}</span>${gLabel ? `<i></i><span>${esc(gLabel)}</span>` : ''}</div>` +
      `<div class="rp-ct" title="${esc(c.label)}">${esc(c.label)}</div>` +
      `<div class="rp-cw">${esc(c.n.why || '')}</div>` +
      (c.file ? `<div class="rp-cf" title="${esc(c.file)}">${esc(c.file)}:${c.line}</div>` : '');
    aloneT.textContent = M.order.length === 1 ? t('rp.alone') : '';
  }

  // ---------- geometry over time ----------

  function targetGeo(first) {
    const T = { nodes: new Map(), rings: new Map(), rim: L.rim, card: { x: 0, y: 0, s: 1, o: focus ? 1 : 0 } };
    for (const [id, ne] of nodeEls) {
      if (ne.gone) { const f = cur.nodes.get(id); if (f) T.nodes.set(id, { x: f.x, y: f.y, s: f.s * 0.6, o: 0 }); continue; }
      if (id === focus) { T.nodes.set(id, { x: 0, y: 0, s: 1, o: 0 }); continue; }
      const p = L.pos.get(id);
      if (p) T.nodes.set(id, { x: p.x, y: p.y, s: p.s, o: p.o });
    }
    for (const r of L.rings) T.rings.set(r.key, { A: r.A, B: r.B, o: 1 });
    if (L.band) T.rings.set('band', { A: L.band.A, B: L.band.B, o: 1 });
    for (const [key, re] of ringEls) if (re.gone) { const f = cur.rings.get(key); if (f) T.rings.set(key, { A: f.A * 1.06, B: f.B * 1.06, o: 0 }); }
    if (first) T.first = true;
    return T;
  }

  function startTween(T, focusMoved) {
    const from = { nodes: new Map(), rings: new Map(), rim: { ...cur.rim }, card: { ...cur.card } };
    for (const [id, tn] of T.nodes) {
      const f = cur.nodes.get(id);
      from.nodes.set(id, f ? { ...f } : T.first ? { x: tn.x * 0.2, y: tn.y * 0.2, s: tn.s * 0.5, o: 0 } : { ...tn, s: tn.s * 0.4, o: 0 });
    }
    for (const [key, tr] of T.rings) {
      const f = cur.rings.get(key);
      from.rings.set(key, f ? { ...f } : { A: tr.A * (T.first ? 0.3 : 0.86), B: tr.B * (T.first ? 0.3 : 0.86), o: 0 });
    }
    if (T.first) from.rim = { A: T.rim.A * 0.3, B: T.rim.B * 0.3 };
    if (focusMoved) {
      const p = cur.nodes.get(focus);
      from.card = p && p.o > 0.05 ? { x: p.x, y: p.y, s: 0.3, o: 0 } : { x: 0, y: 0, s: 0.86, o: 0 };
    }
    const instant = reduce || !visible();
    tween = { t0: performance.now(), dur: GLIDE_MS, from, to: T };
    if (instant) { stepTween(1); return; }
    kick();
  }

  function stepTween(p) {
    const e = easeInOut(p), { from, to } = tween;
    cur.nodes = new Map();
    for (const [id, tn] of to.nodes) {
      const f = from.nodes.get(id);
      cur.nodes.set(id, { x: lerp(f.x, tn.x, e), y: lerp(f.y, tn.y, e), s: lerp(f.s, tn.s, e), o: lerp(f.o, tn.o, e) });
    }
    cur.rings = new Map();
    for (const [key, tr] of to.rings) { const f = from.rings.get(key); cur.rings.set(key, { A: lerp(f.A, tr.A, e), B: lerp(f.B, tr.B, e), o: lerp(f.o, tr.o, e) }); }
    cur.rim = { A: lerp(from.rim.A, to.rim.A, e), B: lerp(from.rim.B, to.rim.B, e) };
    const ec = easeOut(p);
    cur.card = { x: lerp(from.card.x, to.card.x, ec), y: lerp(from.card.y, to.card.y, ec), s: lerp(from.card.s, to.card.s, ec), o: lerp(from.card.o, to.card.o, Math.min(1, p * 1.6)) };
    paint();
    if (p >= 1) { tween = null; dropGone(); }
  }

  function dropGone() {
    for (const [id, ne] of nodeEls) if (ne.gone) { ne.g.remove(); nodeEls.delete(id); cur.nodes.delete(id); }
    for (const [key, re] of ringEls) if (re.gone) { re.el.remove(); re.lab.remove(); ringEls.delete(key); cur.rings.delete(key); }
  }

  function paint() {
    // sectors hang on the rim
    const Ai = CARD_W / 2 + 6, Bi = cardH / 2 + 6, rim = cur.rim;
    const P = (A, B, tt) => `${f1(A * Math.cos(tt))},${f1(B * Math.sin(tt))}`;
    let div = '';
    for (const se of secEls) {
      const { t0, t1, a0, a1 } = se.s, large = t1 - t0 > Math.PI ? 1 : 0;
      se.wedge.setAttribute('d', `M${P(rim.A, rim.B, t0)}A${f1(rim.A)},${f1(rim.B)} 0 ${large} 1 ${P(rim.A, rim.B, t1)}L${P(Ai, Bi, t1)}A${f1(Ai)},${f1(Bi)} 0 ${large} 0 ${P(Ai, Bi, t0)}Z`);
      se.rim.setAttribute('d', `M${P(rim.A, rim.B, a0)}A${f1(rim.A)},${f1(rim.B)} 0 ${a1 - a0 > Math.PI ? 1 : 0} 1 ${P(rim.A, rim.B, a1)}`);
      if (secEls.length > 1) div += `M${P(Ai, Bi, t0)}L${P(rim.A, rim.B, t0)}`;
      const g = secLabelGeo(se.s, rim);
      se.lab.setAttribute('text-anchor', g.anchor);
      const ts = se.lab.children;
      if (g.two && ts.length > 1) { ts[0].setAttribute('x', f1(g.x)); ts[0].setAttribute('y', f1(g.ys)); ts[1].setAttribute('x', f1(g.x)); ts[1].setAttribute('y', f1(g.ym)); }
      else if (ts[0]) { ts[0].setAttribute('x', f1(g.x)); ts[0].setAttribute('y', f1(g.ym)); }
    }
    gDiv.setAttribute('d', div);
    for (const [key, re] of ringEls) {
      const r = cur.rings.get(key);
      if (!r) continue;
      re.el.setAttribute('rx', f1(r.A)); re.el.setAttribute('ry', f1(r.B)); re.el.setAttribute('opacity', r.o.toFixed(3));
      re.lab.setAttribute('transform', `translate(${f1(-r.A)} ${re.ly || 0})`); re.lab.setAttribute('opacity', r.o.toFixed(3));
    }
    for (const [id, p] of cur.nodes) {
      const ne = nodeEls.get(id);
      if (!ne) continue;
      ne.g.setAttribute('transform', `translate(${f1(p.x)} ${f1(p.y)}) scale(${p.s.toFixed(3)})`);
      ne.g.setAttribute('opacity', p.o.toFixed(3));
    }
    const c = cur.card;
    cardG.setAttribute('transform', `translate(${f1(c.x)} ${f1(c.y)}) scale(${c.s.toFixed(3)})`);
    cardG.setAttribute('opacity', c.o.toFixed(3));
    glow.setAttribute('opacity', c.o.toFixed(3));
    for (const e of edgeEls) {
      if (e.g.classList.contains('off') && !e.g.classList.contains('hot')) continue;
      const d = edgeD(e.a, e.b);
      e.p1.setAttribute('d', d);
      if (e.p2) e.p2.setAttribute('d', d);
    }
    for (const w of weakEls) w.p1.setAttribute('d', edgeD(w.a, w.b));
  }

  function pt(id) {
    if (id === focus) return { x: cur.card.x, y: cur.card.y };
    const p = cur.nodes.get(id);
    return p ? { x: p.x, y: p.y } : { x: 0, y: 0 };
  }
  function clipCard(P, Q) {
    const dx = Q.x - P.x, dy = Q.y - P.y, s = cur.card.s;
    const k = Math.min(dx ? (CARD_W / 2) * s / Math.abs(dx) : Infinity, dy ? (cardH / 2) * s / Math.abs(dy) : Infinity);
    return k >= 1 ? P : { x: P.x + dx * k, y: P.y + dy * k };
  }
  // An edge as an arc: straight rays from the card, curves along the rings between two chips.
  function edgeD(a, b) {
    let A = pt(a), B = pt(b);
    const fa = a === focus, fb = b === focus;
    if (fa) A = clipCard(A, B);
    if (fb) B = clipCard(B, A);
    const ua = A.x / ASPECT, ub = B.x / ASPECT;
    const pa = Math.atan2(A.y, ua), pb = Math.atan2(B.y, ub);
    let d = pb - pa;
    while (d > Math.PI) d -= 2 * Math.PI;
    while (d < -Math.PI) d += 2 * Math.PI;
    if (fa || fb || Math.abs(d) < 0.05) return `M${f1(A.x)},${f1(A.y)}L${f1(B.x)},${f1(B.y)}`;
    const ra = Math.hypot(ua, A.y), rb = Math.hypot(ub, B.y);
    const rc = ((ra + rb) / 2) * (1 - (0.42 * Math.abs(d)) / Math.PI), pm = pa + d / 2;
    return `M${f1(A.x)},${f1(A.y)}Q${f1(rc * Math.cos(pm) * ASPECT)},${f1(rc * Math.sin(pm))} ${f1(B.x)},${f1(B.y)}`;
  }

  // ---------- the ripple ----------

  function startRipple() {
    stopRipple();
    if (reduce || !visible() || !L) return;
    const stops = [{ A: CARD_W * 0.32, B: cardH * 0.32, key: null }];
    for (const r of L.rings) stops.push({ A: r.A, B: r.B, key: r.key });
    if (L.band) stops.push({ A: L.band.A, B: L.band.B, key: 'band' });
    stops.push({ A: L.rim.A, B: L.rim.B, key: null });
    ripple = { t0: performance.now() + 90, dur: RIPPLE_MS, stops, lit: new Set() };
    kick();
  }

  function stepRipple(now) {
    const R = ripple, n = R.stops.length - 1;
    const p = (now - R.t0) / R.dur;
    const at = (q) => {
      const x = clamp(q, 0, 1) * n, i = Math.min(n - 1, Math.floor(x)), fr = x - i;
      return { A: lerp(R.stops[i].A, R.stops[i + 1].A, fr), B: lerp(R.stops[i].B, R.stops[i + 1].B, fr) };
    };
    [p, p - 0.14].forEach((q, k) => {
      const el = ripples[k];
      if (q <= 0 || q >= 1) { el.setAttribute('opacity', 0); return; }
      const g = at(easeOut(q) * 0.35 + q * 0.65);
      el.setAttribute('rx', f1(g.A)); el.setAttribute('ry', f1(g.B));
      el.setAttribute('opacity', ((k ? 0.35 : 0.7) * Math.pow(1 - q, 0.7)).toFixed(3));
      el.setAttribute('stroke-width', f1(lerp(k ? 1.6 : 2.6, 0.8, q)));
    });
    // the ring under the wave lights up for a moment, and so do its chips
    const x = clamp(easeOut(p) * 0.35 + p * 0.65, 0, 1) * n;
    const done = p >= 1.14;
    for (let i = 1; i < n; i++) {
      const key = R.stops[i].key, on = !done && p < 1 && Math.abs(x - i) < 0.42;
      if (key == null || R.lit.has(key) === on) continue;
      if (on) R.lit.add(key); else R.lit.delete(key);
      lightRing(key, on);
    }
    if (done) { stopRipple(); return false; }
    return true;
  }
  function lightRing(key, on) {
    const re = ringEls.get(key);
    if (re) re.el.classList.toggle('lit', on);
    if (!on) { for (const ne of nodeEls.values()) ne.g.classList.remove('lit'); if (ripple) for (const k of ripple.lit) lightRing(k, true); return; }
    if (L) for (const [id, pp] of L.pos) if (pp.ring === key) { const ne = nodeEls.get(id); if (ne) ne.g.classList.add('lit'); }
  }
  function stopRipple() {
    if (!ripple) return;
    ripple = null;
    for (const re of ringEls.values()) re.el.classList.remove('lit');
    for (const ne of nodeEls.values()) ne.g.classList.remove('lit');
    ripples.forEach((el) => el.setAttribute('opacity', 0));
  }

  // ---------- the frame loop (runs only while something moves) ----------

  function kick() { if (!raf && !dead) raf = requestAnimationFrame(tick); }
  function tick(now) {
    raf = 0;
    if (dead) return;
    let more = false;
    if (tween) { stepTween(clamp((now - tween.t0) / tween.dur, 0, 1)); more = more || !!tween; }
    if (ripple) more = stepRipple(now) || more;
    if (camTween) {
      const p = clamp((now - camTween.t0) / camTween.dur, 0, 1), e = easeInOut(p), a = camTween.from, b = camTween.to;
      cam = { x: lerp(a.x, b.x, e), y: lerp(a.y, b.y, e), k: a.k * Math.pow(b.k / a.k, e) };
      applyCam();
      if (p >= 1) camTween = null; else more = true;
    }
    if (more) raf = requestAnimationFrame(tick);
  }
  function visible() {
    if (document.hidden || !root.isConnected) return false;
    if (!root.clientWidth || !root.clientHeight) return false;
    return getComputedStyle(root).visibility !== 'hidden';
  }

  // ---------- camera ----------

  function applyCam() { camG.setAttribute('transform', `translate(${Math.round(cam.x)} ${Math.round(cam.y)}) scale(${cam.k.toFixed(4)})`); }
  function fitCam() {
    const W = root.clientWidth, H = root.clientHeight;
    if (!W || !H || !L || !L.bounds) return null;
    const b = L.bounds, padX = 18, padT = 16, padB = 16 + Math.min(legend.offsetHeight || 0, 60) * 0.55;
    const k = clamp(Math.min((W - 2 * padX) / (b.x1 - b.x0), (H - padT - padB) / (b.y1 - b.y0)), 0.04, 1.3);
    return { k, x: W / 2 - ((b.x0 + b.x1) / 2) * k, y: padT + (H - padT - padB) / 2 - ((b.y0 + b.y1) / 2) * k };
  }
  function fit(animate) {
    const c = fitCam();
    if (!c) return;
    userCam = false;
    if (!animate || reduce || !visible()) { camTween = null; cam = c; applyCam(); return; }
    camTween = { t0: performance.now(), dur: FIT_MS, from: { ...cam }, to: c };
    kick();
  }

  // ---------- relayout ----------

  function relayout({ animate, ripple: wave, focusMoved }) {
    if (!M) return;
    const first = !L;
    fillCard();
    L = computeLayout();
    applyLayoutClasses();
    syncRings();
    fillSecLabels(L.rim);
    const T = targetGeo(first && animate);
    if (!animate) {
      tween = { t0: 0, dur: 1, from: { nodes: new Map(T.nodes), rings: new Map(T.rings), rim: T.rim, card: T.card }, to: T };
      stepTween(1);
    } else startTween(T, focusMoved);
    if (wave) startRipple();
    if (!userCam) fit(animate && !first);
    updateBack();
  }

  function focusOn(id, user) {
    if (!M || !M.C.has(id)) return;
    if (user && typeof studio.select === 'function') studio.select(id);
    if (id === focus) return;
    if (focus) { history.push(focus); if (history.length > 40) history.shift(); }
    focus = id;
    saveFocus();
    setHover(null);
    relayout({ animate: true, ripple: true, focusMoved: true });
  }

  function saveFocus() {
    const s = { focus };
    if (typeof studio.saveViewState === 'function') { try { studio.saveViewState(s); } catch { /* host refused */ } } else { try { localStorage.setItem('ripples.focus', focus || ''); } catch { /* no storage */ } }
  }
  function loadFocus() {
    let f = null;
    if (typeof studio.viewState === 'function') { try { const s = studio.viewState(); if (s && s.focus) f = String(s.focus); } catch { /* none */ } } else { try { f = localStorage.getItem('ripples.focus'); } catch { /* no storage */ } }
    return f;
  }

  function updateBack() {
    while (history.length && (!M.C.has(history[history.length - 1]) || history[history.length - 1] === focus)) history.pop();
    const prev = history[history.length - 1];
    back.style.display = prev ? 'block' : 'none';
    if (prev) { back.textContent = '← ' + M.C.get(prev).label; back.title = t('rp.back'); }
  }

  // ---------- hover and the tooltip ----------

  function setHover(id) {
    for (const e of hotEls) e.classList.remove('hot', 'path');
    hotEls = [];
    hovId = id;
    if (!id || !M.C.has(id)) { root.classList.remove('rp-hov'); tip.style.display = 'none'; hovId = null; return; }
    root.classList.add('rp-hov');
    const mark = (e, cls) => { e.classList.add(cls); hotEls.push(e); };
    const ne = nodeEls.get(id);
    if (ne) mark(ne.g, 'hot');
    for (const [v] of M.C.get(id).strong) { const n2 = nodeEls.get(v); if (n2) mark(n2.g, 'hot'); }
    for (const e of edgeEls) if (e.a === id || e.b === id) { mark(e.g, 'hot'); if (e.g.classList.contains('off')) e.p1.setAttribute('d', edgeD(e.a, e.b)), e.p2 && e.p2.setAttribute('d', edgeD(e.a, e.b)); }
    for (const w of weakEls) if (w.a === id || w.b === id) mark(w.g, 'hot');
    // the shortest way back to the focus
    for (let v = id, k = 0; L.via.has(v) && k < 64; k++) {
      const info = L.via.get(v), u = info.from;
      const n2 = nodeEls.get(u); if (n2) mark(n2.g, 'hot');
      if (info.weak) { for (const w of weakEls) if (w.b === v) mark(w.g, 'path'); }
      else for (const e of edgeByPair.get(u < v ? u + '|' + v : v + '|' + u) || []) mark(e.g, 'path');
      v = u;
    }
    fillTip(id);
  }

  function kindName(k) { return t('rp.k.' + k); }
  function fillTip(id) {
    const c = M.C.get(id), d = L.dist.get(id);
    let where;
    if (id === focus) where = t('rp.tipFocus');
    else if (d == null) where = t('rp.tipUnlinked');
    else {
      const kinds = [];
      for (let v = id, k = 0; L.via.has(v) && k < 64; k++) { const info = L.via.get(v); kinds.unshift(kindName(info.kind)); v = info.from; }
      where = t('rp.tipSteps', { n: d }) + (kinds.length ? ': ' + kinds.join(' → ') : '');
    }
    const links = [];
    for (const [v, recs] of c.strong) for (const r of recs) {
      const name = r.label || (r.via ? t('rp.via', { name: r.via }) : kindName(r.kind));
      const other = M.C.get(v).label;
      links.push((r.a === id ? '→ ' : '← ') + other + ' · ' + name);
    }
    const gr = c.group || M.sectors[c.sector];
    const stName = c.n.status === 'code' ? t('rp.st.code') : c.n.status === 'proposed' ? t('rp.st.proposed') : c.n.status === 'past' ? t('rp.st.past') : t('rp.st.' + c.st);
    tip.innerHTML = `<b>${esc(c.label)}</b>` + (c.file ? `<div class="f">${esc(c.file)}:${c.line}</div>` : '') +
      (c.n.why ? `<div class="w">${esc(c.n.why)}</div>` : '') +
      (links.length ? `<div class="f">${links.slice(0, 6).map(esc).join('<br>')}${links.length > 6 ? '<br>…' : ''}</div>` : '') +
      `<div class="s"><span><i style="--c:${ST_COLOR[c.st]}"></i>${esc(stName)}</span>` + (gr ? `<span><i style="--c:${gr.color}"></i>${esc(gr.label)}</span>` : '') + `<span>${esc(where)}</span></div>`;
    tip.style.display = 'block';
  }

  function placeTip(ev) {
    const r = root.getBoundingClientRect();
    const w = tip.offsetWidth, h = tip.offsetHeight;
    let x = ev.clientX - r.left + 16, y = ev.clientY - r.top + 16;
    if (x + w > r.width - 6) x = Math.max(6, ev.clientX - r.left - w - 12);
    if (y + h > r.height - 6) y = Math.max(6, ev.clientY - r.top - h - 12);
    tip.style.left = x + 'px'; tip.style.top = y + 'px';
  }

  // ---------- input ----------

  const targetOf = (t0) => {
    if (!t0 || !t0.closest) return null;
    const n = t0.closest('.rp-n');
    if (n) return n.dataset.id;
    if (t0.closest('.rp-cf')) return '@file';
    if (t0.closest('.rp-card')) return '@card';
    return null;
  };
  function openId(id) { const c = M && M.C.get(id); if (c && c.file && typeof studio.open === 'function') studio.open(c.file, c.line); }
  function click(id, ev) {
    const now = performance.now();
    const dbl = lastClick && now - lastClick.t < DBL_MS && Math.hypot(ev.clientX - lastClick.x, ev.clientY - lastClick.y) < 8;
    const target = dbl ? lastClick.id : id;
    lastClick = dbl ? null : { id, t: now, x: ev.clientX, y: ev.clientY };
    if (target === '@file') { openId(focus); return; }
    if (target === '@card') { if (dbl) openId(focus); else if (typeof studio.select === 'function') studio.select(focus); return; }
    if (target) { if (dbl) openId(target); else focusOn(target, true); return; }
    if (dbl) fit(true);
  }

  const onDown = (e) => {
    if (e.button !== 0) return;
    down = { x: e.clientX, y: e.clientY, cx: cam.x, cy: cam.y, id: targetOf(e.target), moved: false, pid: e.pointerId };
  };
  const onMove = (e) => {
    if (down && e.pointerId === down.pid) {
      const dx = e.clientX - down.x, dy = e.clientY - down.y;
      if (!down.moved && Math.hypot(dx, dy) > 4) {
        down.moved = true;
        try { svgRoot.setPointerCapture(e.pointerId); } catch { /* gone */ }
        svgRoot.classList.add('pan');
        setHover(null);
      }
      if (down.moved) { camTween = null; cam.x = down.cx + dx; cam.y = down.cy + dy; userCam = true; applyCam(); }
      return;
    }
    const id0 = targetOf(e.target), id = id0 === '@card' || id0 === '@file' ? focus : id0;
    if (id !== hovId) setHover(id);
    if (hovId) placeTip(e);
  };
  const onUp = (e) => {
    if (!down || e.pointerId !== down.pid) return;
    const d = down;
    down = null;
    svgRoot.classList.remove('pan');
    if (!d.moved) click(d.id, e);
  };
  const onCancel = () => { down = null; svgRoot.classList.remove('pan'); };
  const onLeave = () => { if (!down) setHover(null); };
  const onWheel = (e) => {
    e.preventDefault();
    const f = Math.exp(-e.deltaY * (e.deltaMode === 1 ? 0.06 : 0.0016));
    const k = clamp(cam.k * f, 0.03, 4);
    const r = root.getBoundingClientRect(), mx = e.clientX - r.left, my = e.clientY - r.top;
    camTween = null;
    cam = { x: mx - (mx - cam.x) * (k / cam.k), y: my - (my - cam.y) * (k / cam.k), k };
    userCam = true;
    applyCam();
  };
  const onBack = () => {
    const prev = history.pop();
    if (!prev || !M.C.has(prev)) { updateBack(); return; }
    if (typeof studio.select === 'function') studio.select(prev);
    focus = prev;
    saveFocus();
    setHover(null);
    relayout({ animate: true, ripple: true, focusMoved: true });
  };
  svgRoot.addEventListener('pointerdown', onDown);
  svgRoot.addEventListener('pointermove', onMove);
  svgRoot.addEventListener('pointerup', onUp);
  svgRoot.addEventListener('pointercancel', onCancel);
  svgRoot.addEventListener('pointerleave', onLeave);
  svgRoot.addEventListener('wheel', onWheel, { passive: false });
  back.addEventListener('click', onBack);
  const ro = typeof ResizeObserver === 'function' ? new ResizeObserver(() => { if (!userCam && !camTween) fit(false); }) : null;
  if (ro) ro.observe(root);

  // ---------- legend and empty state ----------

  function buildLegend() {
    const line = (k) => {
      const cls = k === 'weak' ? 'rp-eg weak' : 'rp-eg k-' + k;
      return `<svg width="26" height="10" viewBox="0 0 26 10"><g class="${cls}" style="opacity:1"><path class="p1" d="M2,5L24,5"/>${k === 'inspector' ? '<path class="p2" d="M2,5L24,5"/>' : ''}</g></svg>`;
    };
    legend.innerHTML = `<div class="rp-lrow">${['calls', 'field', 'event', 'inspector', 'weak'].map((k) => `<span class="rp-lr">${line(k)}${esc(kindName(k))}</span>`).join('')}</div>` +
      `<div class="rp-hint">${esc(t('rp.hint'))}</div>`;
    empty.innerHTML = `<svg viewBox="-110 -60 220 120"><ellipse rx="34" ry="16"/><ellipse rx="66" ry="31" opacity=".7"/><ellipse rx="104" ry="52" opacity=".4"/></svg>` +
      `<div class="t">${esc(t('rp.emptyTitle'))}</div><div class="u">${esc(t('rp.emptySub'))}</div>`;
  }

  function showEmpty(on) {
    empty.style.display = on ? 'flex' : 'none';
    svgRoot.style.display = on ? 'none' : '';
    legend.style.display = on ? 'none' : '';
    if (on) { back.style.display = 'none'; tip.style.display = 'none'; }
  }

  // ---------- mount ----------

  function load(g, animate) {
    M = buildModel(g);
    measureAll();
    buildSectors();
    syncNodes();
    syncEdges();
    showEmpty(!M.order.length);
    let moved = false;
    if (!focus || !M.C.has(focus)) {
      const saved = !L ? loadFocus() : null;
      focus = saved && M.C.has(saved) ? saved : defaultFocus();
      moved = !!L;
    }
    relayout({ animate, ripple: animate && (moved || !L), focusMoved: moved });
  }

  buildLegend();
  load(graph, true);
  applyCam();

  return {
    update(g) { if (dead) return; setHover(null); load(g, true); },
    select(id) { if (!dead) focusOn(String(id), false); },
    theme() { if (dead || !M) return; measureAll(); syncNodes(); buildSectors(); relayout({ animate: false }); },
    state() { return { focus }; },
    destroy() {
      dead = true;
      if (raf) cancelAnimationFrame(raf);
      raf = 0; tween = ripple = camTween = null;
      if (ro) ro.disconnect();
      root.remove();
    },
  };
}
