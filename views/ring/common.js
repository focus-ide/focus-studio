// Shared by the variations of the Ring view (Ring, Sunburst, Icicle): colors, polar geometry, base CSS, the legend and
// the tooltip. Small helpers and DOM builders, no state.
import { TAU } from './layout.js';

export const NS = 'http://www.w3.org/2000/svg';
export const KINDS = ['calls', 'field', 'event', 'inspector'];
export const KIND_COLOR = {
  dark: { calls: '#9b8cff', field: '#3fd6ea', event: '#ffb547', inspector: '#ff74b8', link: '#8f9ac8' },
  light: { calls: '#5a45d8', field: '#08879d', event: '#bd6c00', inspector: '#c92e7d', link: '#68718f' },
};
// Dash of each link kind where the line style tells them apart besides the color (Icicle arcs, their legend).
export const KIND_DASH = { calls: '', field: '5 3', event: '1.2 3.2', inspector: '7 3 1.5 3', link: '' };
// File state colors: the skin's variables when it sets them, else these (bright for dark skins, deeper for light ones).
export const STATE = {
  new: ['--view-st-new', '#3fcf6e', '#1e9a4a'], mod: ['--view-st-mod', '#f2c230', '#b48600'],
  del: ['--view-st-del', '#f2554f', '#cf3631'],
};

export const f2 = (v) => Math.round(v * 100) / 100;
export const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
/** Point at radius r and angle a (clockwise from the top). */
export const P = (r, a) => [r * Math.sin(a), -r * Math.cos(a)];
export const pt = (p) => `${f2(p[0])},${f2(p[1])}`;

/** Annular sector with constant-width gaps (pad in world units on each side). */
export function sector(r0, r1, a0, a1, pad) {
  const span = a1 - a0;
  if (!(span > 1e-5) || !(r1 > r0)) return '';
  if (span > TAU - 1e-4) {
    return `M0,${f2(-r1)}A${f2(r1)},${f2(r1)} 0 1 1 0,${f2(r1)}A${f2(r1)},${f2(r1)} 0 1 1 0,${f2(-r1)}Z` +
      (r0 > 0 ? `M0,${f2(-r0)}A${f2(r0)},${f2(r0)} 0 1 0 0,${f2(r0)}A${f2(r0)},${f2(r0)} 0 1 0 0,${f2(-r0)}Z` : '');
  }
  const po = Math.min(pad / r1, span * 0.3), pi = r0 > 0 ? Math.min(pad / r0, span * 0.3) : 0;
  const o0 = a0 + po, o1 = a1 - po, i0 = a0 + pi, i1 = a1 - pi;
  return `M${pt(P(r1, o0))}A${f2(r1)},${f2(r1)} 0 ${o1 - o0 > Math.PI ? 1 : 0} 1 ${pt(P(r1, o1))}` +
    `L${pt(P(r0, i1))}A${f2(r0)},${f2(r0)} 0 ${i1 - i0 > Math.PI ? 1 : 0} 0 ${pt(P(r0, i0))}Z`;
}

/** Arc for a label: clockwise on the top half, counter-clockwise on the bottom half so the text stays upright. */
export function labelArc(r, a0, a1) {
  const mid = (a0 + a1) / 2, flip = mid > Math.PI / 2 && mid < Math.PI * 1.5;
  const large = a1 - a0 > Math.PI ? 1 : 0;
  return flip ? `M${pt(P(r, a1))}A${r},${r} 0 ${large} 0 ${pt(P(r, a0))}` : `M${pt(P(r, a0))}A${r},${r} 0 ${large} 1 ${pt(P(r, a1))}`;
}

export function rgbOf(c) {
  c = String(c || '').trim();
  let m = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(c);
  if (m) { let h = m[1]; if (h.length === 3) h = h.replace(/./g, '$&$&'); return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16)); }
  m = /rgba?\(([^)]+)\)/i.exec(c);
  if (m) return m[1].split(/[\s,/]+/).slice(0, 3).map(Number);
  return null;
}
export const lum = (rgb) => (0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2]) / 255;
export function darken(hex, t) {
  const c = rgbOf(hex);
  return c ? '#' + c.map((v) => Math.round(v * (1 - t)).toString(16).padStart(2, '0')).join('') : hex;
}
/** Text color readable on a fill of color c. */
export const inkOn = (c) => { const v = rgbOf(c); return v && lum(v) > 0.52 ? 'rgba(8,12,28,.84)' : 'rgba(255,255,255,.95)'; };
export const rgba = (c, a) => { const v = rgbOf(c); return v ? `rgba(${v[0]},${v[1]},${v[2]},${a})` : c; };

export function svgEl(tag, attrs, parent) {
  const e = document.createElementNS(NS, tag);
  if (attrs) for (const k in attrs) e.setAttribute(k, attrs[k]);
  if (parent) parent.appendChild(e);
  return e;
}
export function div(cls, parent, text) {
  const e = document.createElement('div');
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  if (parent) parent.appendChild(e);
  return e;
}
export const reducedMotion = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

/** Skin colors: light or dark, file states, link kinds. Sets rg-light and --rg-add / --rg-del on root. */
export function readColors(root) {
  const cs = getComputedStyle(root);
  const bg = rgbOf(cs.getPropertyValue('--view-bg-solid')) || rgbOf(cs.getPropertyValue('--bg'));
  const light = !!bg && lum(bg) > 0.55;
  root.classList.toggle('rg-light', light);
  const st = {};
  for (const k in STATE) st[k] = cs.getPropertyValue(STATE[k][0]).trim() || (light ? STATE[k][2] : STATE[k][1]);
  st.code = cs.getPropertyValue('--view-sub').trim() || '#8f96b8';
  st.prop = cs.getPropertyValue('--accent').trim() || '#8b7bff';
  root.style.setProperty('--rg-add', st.new);
  root.style.setProperty('--rg-del', st.del);
  return { light, st, kind: KIND_COLOR[light ? 'light' : 'dark'], text: cs.getPropertyValue('--view-title').trim() || '#fff' };
}

/** Label of a change without the name of its class ("ChangeMap.Snapshot" under the class ChangeMap: "Snapshot"). */
export function shortLabel(n) {
  let p = n.parent;
  while (p && p.type !== 'class' && p.type !== 'root') p = p.parent;
  const c = p && p.type === 'class' ? p.label : '';
  return c && n.label.length > c.length + 1 && n.label.startsWith(c + '.') ? n.label.slice(c.length + 1) : n.label;
}

/** Links of the sheet between tree nodes: { e, a, b, kind }. */
export function buildEdges(tree, graph) {
  const out = [];
  for (const e of Array.isArray(graph.edges) ? graph.edges : []) {
    if (!e) continue;
    const a = tree.ref.get(e.from), b = tree.ref.get(e.to);
    if (!a || !b || a === b) continue;
    out.push({ e, a, b, kind: KINDS.includes(e.kind) ? e.kind : 'link' });
  }
  return out;
}
export const inside = (x, n) => { for (let p = x; p; p = p.parent) if (p === n) return true; return false; };

export const BASE_CSS = `
.rg-root{position:absolute;inset:0;isolation:isolate;overflow:hidden;user-select:none;-webkit-user-select:none;font-family:var(--font-ui,system-ui,sans-serif);color:var(--view-text,#c8cde8)}
.rg-root::before{content:"";position:absolute;inset:0;z-index:-1;pointer-events:none;opacity:var(--glass-view,1);background:var(--view-bg,#0d1230)}
.rg-head{position:absolute;left:16px;top:12px;pointer-events:none;max-width:max(42%,min(100% - 32px,440px))}
.rg-title{color:var(--view-title,#fff);font-size:14px;font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.rg-stats{color:var(--view-sub,#8f96b8);font-size:11.5px;margin-top:3px;font-variant-numeric:tabular-nums;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.rg-legend{position:absolute;left:16px;bottom:12px;pointer-events:none;font-size:11px;color:var(--view-sub,#8f96b8);display:flex;flex-direction:column;gap:9px}
.rg-legend.rg-lw{flex-direction:row;flex-wrap:wrap;right:16px;gap:8px 22px}
.rg-legend.rg-lw .rg-hint{width:100%}
.rg-lh{font-size:9.5px;letter-spacing:.16em;text-transform:uppercase;color:var(--view-label,var(--view-sub,#8f96b8));opacity:.75;margin-bottom:2px}
.rg-lrow{display:flex;align-items:center;gap:8px;line-height:16px;white-space:nowrap}
.rg-sw{width:18px;height:2px;border-radius:1px;flex:none}
.rg-swl{width:18px;height:6px;flex:none;display:block}
.rg-swt{width:3px;height:10px;border-radius:1px;flex:none;margin:0 7.5px}
.rg-swd{width:6px;height:6px;border-radius:50%;flex:none;margin:0 6px}
.rg-n{opacity:.55;font-variant-numeric:tabular-nums}
.rg-hint{opacity:.5;font-size:10.5px}
.rg-tip{position:absolute;left:0;top:0;pointer-events:none;box-sizing:border-box;max-width:min(344px,calc(100% - 12px));padding:8px 11px 9px;border-radius:8px;background:var(--view-pop-bg,rgba(18,22,46,.98));border:1px solid var(--view-line,rgba(140,150,255,.2));box-shadow:0 8px 26px rgba(0,0,0,.3);font-size:12px;line-height:1.4;color:var(--view-text,#c8cde8);opacity:0;transition:opacity .1s;will-change:transform;z-index:3}
.rg-tip.on{opacity:1}
.rg-tk{display:flex;align-items:center;gap:6px;font-size:9.5px;letter-spacing:.13em;text-transform:uppercase;color:var(--view-sub,#8f96b8)}
.rg-tt{color:var(--view-title,#fff);font-weight:600;font-size:12.5px;margin-top:2px;word-break:break-word}
.rg-tf{font-family:var(--font-mono,monospace);font-size:11px;color:var(--view-card-file,var(--view-sub,#8f96b8));margin-top:1px;word-break:break-all}
.rg-tw{margin-top:5px}
.rg-tn{margin-top:4px;font-size:11.5px;font-variant-numeric:tabular-nums}
.rg-tn b{font-weight:600}
.rg-tl{margin-top:6px;display:flex;flex-wrap:wrap;gap:3px 11px;font-size:11px;color:var(--view-sub,#8f96b8)}
.rg-tl span{display:inline-flex;align-items:center;gap:5px}
.rg-th{margin-top:6px;font-size:10.5px;color:var(--view-sub,#8f96b8);opacity:.7}
.rg-add{color:var(--rg-add,#3fcf6e)}
.rg-del{color:var(--rg-del,#f2554f)}
`;

/** "+12 −3" into a box, colored; nothing when the change has no lines. */
export function linesInto(box, add, del) {
  if (add) { const b = document.createElement('b'); b.className = 'rg-add'; b.textContent = '+' + add; box.appendChild(b); }
  if (add && del) box.appendChild(document.createTextNode(' '));
  if (del) { const b = document.createElement('b'); b.className = 'rg-del'; b.textContent = '−' + del; box.appendChild(b); }
}

function dashSwatch(color, dash) {
  const s = svgEl('svg', { class: 'rg-swl', viewBox: '0 0 18 6' });
  svgEl('line', { x1: 1.5, y1: 3, x2: 16.5, y2: 3, stroke: color, 'stroke-width': 1.7, 'stroke-linecap': 'round', 'stroke-dasharray': dash || 'none' }, s);
  return s;
}

/** Legend: links by kind, files by state with the lines added / deleted, marks, a hint. */
export function fillLegend(legend, o) {
  const { T, colors, tree, edges, graph, tint } = o;
  legend.textContent = '';
  if (!tree.count) return;
  const sec = (title) => { const s = div('rg-ls', legend); div('rg-lh', s, title); return s; };
  const row = (s, sw, label, n) => {
    const r = div('rg-lrow', s);
    r.appendChild(sw);
    div('', r, label);
    if (n != null) div('rg-n', r, String(n));
  };
  const sw = (cls, color) => { const e = div(cls); e.style.background = color; return e; };
  const byKind = new Map();
  for (const ed of edges) byKind.set(ed.kind, (byKind.get(ed.kind) || 0) + 1);
  if (byKind.size) {
    const s = sec(o.linksTitle || T('ring.legendLinks'));
    for (const k of [...KINDS, 'link']) if (byKind.has(k)) row(s, dashSwatch(colors.kind[k], o.dashes ? KIND_DASH[k] : ''), T('ring.' + k), byKind.get(k));
  }
  const bySt = new Map();
  for (const n of tree.lists.leaf) bySt.set(n.state, (bySt.get(n.state) || 0) + 1);
  const s2 = sec(T('ring.legendFiles'));
  for (const k of ['new', 'mod', 'del', 'code', 'prop']) if (bySt.has(k)) row(s2, sw('rg-swt', colors.st[k]), T('ring.' + k), bySt.get(k));
  if (o.lines && (tree.root.add || tree.root.del)) {
    const s = o.lines === 'own' ? sec(T('ring.legendLines')) : s2;
    row(s, sw('rg-swd', colors.st.new), T('ring.added'), '+' + tree.root.add);
    row(s, sw('rg-swd', colors.st.del), T('ring.deleted'), '−' + tree.root.del);
  }
  const used = new Map();
  for (const n of tree.lists.leaf) if (n.mark) used.set(n.mark, (used.get(n.mark) || 0) + 1);
  const ms = (graph.marks || []).filter((m) => m && used.has(m.name) && m.color);
  if (ms.length) {
    const s3 = sec(T('ring.legendMarks'));
    for (const m of ms) row(s3, sw('rg-swd', tint(m.color)), m.title ? `${m.name} · ${m.title}` : m.name, used.get(m.name));
  }
  if (o.hint) div('rg-hint', legend, o.hint);
}

/** Tooltip of a tree node: kind, label, file:line, why, lines, links by kind and direction, a hint. */
export function fillTip(tip, n, o) {
  const { T, colors, edges, tint } = o;
  tip.textContent = '';
  const kindRow = div('rg-tk', tip);
  const dot = (css) => { const i = document.createElement('i'); i.style.cssText = 'display:inline-block;flex:none;' + css; kindRow.appendChild(i); };
  if (n.type === 'leaf') {
    const c = n.ref;
    dot(`width:3px;height:9px;border-radius:1px;background:${colors.st[n.state] || colors.st.mod}`);
    let k = T('ring.' + n.state);
    if (c.status === 'past') k += ' · ' + T('ring.past');
    if (n.mark) k += ' · ' + n.mark;
    kindRow.appendChild(document.createTextNode(k));
    div('rg-tt', tip, n.label);
    if (n.file) div('rg-tf', tip, n.line ? `${n.file}:${n.line}` : n.file);
    if (c.why) div('rg-tw', tip, String(c.why));
    if (n.add || n.del) linesInto(div('rg-tn', tip), n.add, n.del);
  } else {
    const g = n.ref;
    const gt = g && g.type ? T('ring.t.' + g.type) : '';
    let k = n.type === 'group' || n.type === 'sub' ? (gt && !gt.startsWith('ring.') ? gt : T('ring.t.group')) : T('ring.t.' + n.type);
    if (g && g.note && (n.type === 'group' || n.type === 'sub')) k += ' · ' + g.note;
    dot(`width:8px;height:8px;border-radius:2px;background:${tint(n.color)}`);
    kindRow.appendChild(document.createTextNode(k));
    div('rg-tt', tip, n.label);
    if (n.type === 'class' && g && g.file) div('rg-tf', tip, g.file);
    const box = div('rg-tn', tip, T('ring.changes', { n: n.n }) + (n.add || n.del ? ' · ' : ''));
    linesInto(box, n.add, n.del);
  }
  const cnt = new Map();
  let total = 0;
  for (const ed of edges) {
    const ia = inside(ed.a, n), ib = inside(ed.b, n);
    if (!ia && !ib) continue;
    if (ia && ib && n.type !== 'leaf') continue;
    total++;
    const k = ed.kind + (ia ? '>' : '<');
    cnt.set(k, (cnt.get(k) || 0) + 1);
  }
  if (total) {
    const l = div('rg-tl', tip);
    for (const k of [...KINDS, 'link']) for (const dir of ['>', '<']) {
      const c = cnt.get(k + dir);
      if (!c) continue;
      const sp = document.createElement('span');
      const i = document.createElement('i');
      i.style.cssText = `display:inline-block;width:12px;height:2px;border-radius:1px;background:${colors.kind[k]}`;
      sp.appendChild(i);
      sp.appendChild(document.createTextNode(`${dir === '>' ? '→' : '←'} ${T('ring.' + k)} ${c}`));
      l.appendChild(sp);
    }
  }
  if (o.hint) div('rg-th', tip, o.hint);
  tip.classList.add('on');
}

export function placeTip(tip, px, py, W, H) {
  const box = tip.offsetParent ? tip.offsetParent.getBoundingClientRect() : null;
  if (box && box.width) { W = box.width; H = box.height; }
  const w = tip.offsetWidth, h = tip.offsetHeight;
  let x = px + 16, y = py + 18;
  if (x + w > W - 6) x = px - w - 14;
  if (y + h > H - 6) y = py - h - 12;
  x = clamp(x, 6, Math.max(6, W - w - 6));
  y = clamp(y, 6, Math.max(6, H - h - 6));
  tip.style.transform = `translate(${Math.round(x)}px,${Math.round(y)}px)`;
}
