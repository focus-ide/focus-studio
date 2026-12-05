// Focus · view «Метро» (Metro): the branch as a Harry Beck style transit map.
// render(el, graph, studio) -> { update, select, reveal, state, destroy } (see views/VIEWS.md, README.md).
// Plain SVG: nothing moves at rest; the camera changes only on wheel / drag / fit.
import { buildMetro, roundPath, linkPts, GEO } from './layout.js';

const NS = 'http://www.w3.org/2000/svg';
const KIND = { calls: '#9b8cff', field: '#3fd6ea', event: '#ffb547', inspector: '#ff74b8' };
const INK = '#1c2029';
const ST = { new: 'var(--view-st-new, #2fbf63)', mod: 'var(--view-st-mod, #e8c14a)', del: 'var(--view-st-del, #f0524a)' };

const CSS = `
.mtr-root{position:absolute;inset:0;overflow:hidden;user-select:none;-webkit-user-select:none;font-family:var(--font-ui);color:var(--view-text);cursor:grab;touch-action:none}
.mtr-root.mtr-drag{cursor:grabbing}
.mtr-svg{position:absolute;inset:0;width:100%;height:100%;display:block}
.mtr-casing{fill:none;stroke:var(--view-bg-solid,#0d1230);stroke-linecap:round;stroke-linejoin:round}
.mtr-line{fill:none;stroke-linecap:round;stroke-linejoin:round}
.mtr-loc .mtr-line,.mtr-loc .mtr-term{stroke:var(--view-sub,#8a93a6);opacity:.62}
.mtr-hit{fill:none;stroke:transparent;stroke-width:18px;pointer-events:stroke;cursor:pointer}
.mtr-river{fill:none;stroke:#4aa3e8;stroke-opacity:.15;stroke-linecap:round;stroke-linejoin:round}
.mtr-lbl{font-size:11px;fill:var(--view-text);paint-order:stroke;stroke:var(--view-bg-solid,#0d1230);stroke-width:3px;stroke-linejoin:round;pointer-events:none}
.mtr-lbl .mtr-n{fill:var(--view-sub)}
.mtr-lbl.mtr-closed{text-decoration:line-through;opacity:.6}
.mtr-lbl.mtr-planned{font-style:italic;opacity:.82}
.mtr-lname{font-size:12px;font-weight:700;letter-spacing:.02em;fill:var(--view-title);paint-order:stroke;stroke:var(--view-bg-solid,#0d1230);stroke-width:3px;stroke-linejoin:round;pointer-events:none}
.mtr-lname.mtr-loc{font-weight:600;font-style:italic;fill:var(--view-sub)}
.mtr-ltype{font-size:9px;font-weight:600;letter-spacing:.08em;text-transform:uppercase;fill:var(--view-sub);paint-order:stroke;stroke:var(--view-bg-solid,#0d1230);stroke-width:3px;pointer-events:none}
.mtr-bg{fill:var(--view-bg-solid,#0d1230)}
.mtr-bead{stroke:var(--view-bg-solid,#0d1230)}
.mtr-st{cursor:pointer}
.mtr-st .mtr-hot{fill:transparent}
.mtr-chip text{font-size:8.5px;font-weight:700;fill:#fff;letter-spacing:.03em}
.mtr-link{display:none;fill:none;stroke-linecap:round;stroke-linejoin:round}
.mtr-stub{opacity:.85}
.mtr-far .mtr-stub{display:none}
.mtr-rnd text{font-size:11px;font-weight:800;text-anchor:middle;dominant-baseline:central;pointer-events:none}
.mtr-sel{fill:none;stroke:var(--accent,#6d62f0);stroke-width:2.5px}
.mtr-far .mtr-lbl,.mtr-far .mtr-chip,.mtr-far .mtr-ltype{display:none}
.mtr-pop{animation:mtr-pop .6s ease-out 1 both;transform-box:fill-box;transform-origin:center}
@keyframes mtr-pop{from{opacity:0;transform:scale(2.2)}to{opacity:1;transform:none}}
.mtr-legend{position:absolute;left:12px;top:12px;width:236px;max-height:calc(100% - 24px);display:flex;flex-direction:column;box-sizing:border-box;
  background:var(--view-panel-bg);border:1px solid var(--view-btn-border);border-radius:10px;box-shadow:0 6px 22px rgba(0,0,0,.28);cursor:default;font-size:12px;overflow:hidden}
.mtr-lg-head{display:flex;align-items:flex-start;gap:8px;padding:10px 10px 8px 12px;border-bottom:1px solid var(--view-line)}
.mtr-lg-head .mtr-logo{flex:none;width:22px;height:22px;border-radius:50%;border:4px solid #e5413a;box-sizing:border-box;position:relative;margin-top:1px}
.mtr-lg-head .mtr-logo::after{content:"";position:absolute;left:-6px;right:-6px;top:50%;height:5px;margin-top:-2.5px;background:#2f86e0}
.mtr-lg-tt{flex:1;min-width:0}
.mtr-lg-title{font-weight:800;font-size:13px;color:var(--view-title);letter-spacing:.01em;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.mtr-lg-sub{color:var(--view-sub);font-size:11px;margin-top:1px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.mtr-lg-tog{flex:none;width:22px;height:22px;border-radius:6px;border:1px solid var(--view-btn-border);background:var(--view-btn-bg);color:var(--view-btn-text);font:14px/1 var(--font-ui);cursor:pointer;padding:0}
.mtr-lg-body{overflow:auto;padding:6px 0 8px}
.mtr-lg-sec{padding:6px 12px 3px;font-size:10px;font-weight:700;letter-spacing:.08em;text-transform:uppercase;color:var(--view-sub)}
.mtr-lg-row{display:flex;align-items:center;gap:8px;padding:3px 12px;cursor:pointer;color:var(--view-text)}
.mtr-lg-row:hover{background:var(--view-line)}
.mtr-lg-row .mtr-rd{flex:none;width:18px;height:18px;border-radius:50%;font-size:10px;font-weight:800;display:flex;align-items:center;justify-content:center}
.mtr-lg-row .mtr-sw{flex:none;width:18px;height:5px;border-radius:3px;background:var(--view-sub);opacity:.62}
.mtr-lg-row .mtr-nm{flex:1;min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.mtr-lg-row .mtr-ct{flex:none;color:var(--view-sub);font-variant-numeric:tabular-nums;font-size:11px}
.mtr-lg-row.mtr-loc{font-size:11.5px}
.mtr-lg-row.mtr-loc .mtr-nm{color:var(--view-sub)}
.mtr-key{display:flex;align-items:center;gap:8px;padding:2px 12px;color:var(--view-text);font-size:11.5px}
.mtr-key svg{flex:none;width:34px;height:16px;overflow:visible}
.mtr-lg-hint{padding:8px 12px 0;color:var(--view-sub);font-size:10.5px;line-height:1.4}
.mtr-legend.mtr-shut .mtr-lg-body{display:none}
.mtr-legend.mtr-shut .mtr-lg-head{border-bottom:0}
.mtr-tip{position:absolute;z-index:5;pointer-events:none;display:none;max-width:340px;padding:8px 11px;border-radius:9px;background:var(--view-pop-bg);
  border:1px solid var(--view-btn-border);box-shadow:0 8px 24px rgba(0,0,0,.32);font-size:12px;line-height:1.4;color:var(--view-text)}
.mtr-tip b{color:var(--view-title)}
.mtr-tip .mtr-f{font-family:var(--font-mono);font-size:11px;color:var(--view-sub);word-break:break-all}
.mtr-tip .mtr-w{margin-top:3px}
.mtr-tip .mtr-tl{display:flex;flex-wrap:wrap;gap:4px;margin-top:6px}
.mtr-tip .mtr-tl span{padding:1px 7px;border-radius:9px;font-size:10.5px;font-weight:700}
.mtr-tip .mtr-stt{font-size:10.5px;font-weight:700;margin-left:6px}
.mtr-empty{position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:10px;color:var(--view-sub);pointer-events:none;text-align:center;padding:20px}
.mtr-empty svg{width:220px;height:40px}
.mtr-empty .mtr-e1{font-size:14px;font-weight:700;color:var(--view-text)}
.mtr-empty .mtr-e2{font-size:12px}
`;

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const short = (s, n) => (s.length > n ? s.slice(0, n - 1) + '…' : s);
const lum = (hex) => {
  const h = hex.length === 4 ? hex.replace(/^#(.)(.)(.)$/, '#$1$1$2$2$3$3') : hex;
  const v = [1, 3, 5].map((i) => parseInt(h.substr(i, 2), 16) / 255);
  return 0.2126 * v[0] + 0.7152 * v[1] + 0.0722 * v[2];
};
const inkOn = (hex) => (lum(hex) > 0.6 ? '#141821' : '#ffffff');
// Small glyph of a transfer kind at the end of its stub: calls circle, field square, event diamond, inspector triangle.
function glyph(kind, x, y) {
  const r = 3.2;
  if (kind === 'field') return `M${x - r} ${y - r}h${2 * r}v${2 * r}h${-2 * r}z`;
  if (kind === 'event') return `M${x} ${y - r - 1}L${x + r + 1} ${y}L${x} ${y + r + 1}L${x - r - 1} ${y}z`;
  if (kind === 'inspector') return `M${x} ${y - r - 0.5}L${x + r + 0.5} ${y + r}L${x - r - 0.5} ${y + r}z`;
  return `M${x - r} ${y}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0`;
}
const normPath = (p) => String(p || '').replace(/\\/g, '/').toLowerCase();

function svg(tag, attrs, parent) {
  const e = document.createElementNS(NS, tag);
  if (attrs) for (const k in attrs) if (attrs[k] != null) e.setAttribute(k, attrs[k]);
  if (parent) parent.appendChild(e);
  return e;
}

export function render(el, graph, studio) {
  // UI strings: studio.t looks the view's strings.json up first.
  const T = (k, v) => { const s = typeof studio?.t === 'function' ? studio.t(k, v) : k; return s == null ? k : s; };

  let cur = graph || { nodes: [], edges: [] };
  let M = null;
  let cam = { x: 0, y: 0, k: 1 };
  let touched = false;      // the user moved the camera: resize / update keep it
  let selected = null;      // station id
  let hoverLine = null, hoverSt = null;
  let seen = null;          // station ids of the previous draw (new ones pop in)

  el.classList.add('mtr-root');
  el.textContent = '';
  const style = document.createElement('style');
  style.textContent = CSS;
  const hl = document.createElement('style');
  el.append(style, hl);
  const root = svg('svg', { class: 'mtr-svg' }, el);
  const camG = svg('g', null, root);
  const legend = document.createElement('div');
  legend.className = 'mtr-legend';
  const tip = document.createElement('div');
  tip.className = 'mtr-tip';
  const empty = document.createElement('div');
  empty.className = 'mtr-empty';
  el.append(legend, tip, empty);
  // The legend: shut by the user (remembered), or by itself in a panel narrower than 700 px until opened there.
  let legendShut = false, openNarrow = false;
  try { legendShut = localStorage.getItem('metro.legendShut') === '1'; } catch { /* no storage */ }
  const NARROW = 700;
  const isShut = () => (el.clientWidth && el.clientWidth < NARROW ? !openNarrow : legendShut);
  function syncLegend() {
    const shut = isShut();
    legend.classList.toggle('mtr-shut', shut);
    const b = legend.querySelector('.mtr-lg-tog');
    if (b) { b.textContent = shut ? '+' : '−'; b.title = T(shut ? 'metro.expand' : 'metro.collapse'); }
  }

  // ---------- drawing ----------
  function draw(keepCamera) {
    M = buildMetro(cur, el.clientWidth > 50 && el.clientHeight > 50 ? (el.clientWidth - 200) / el.clientHeight : 1.5);
    camG.textContent = '';
    tip.style.display = 'none';
    hoverLine = hoverSt = null;
    applyHighlight();
    if (M.empty) {
      legend.style.display = 'none';
      empty.style.display = '';
      empty.innerHTML = `<svg viewBox="0 0 220 40"><path d="M14 20 H206" stroke="currentColor" stroke-opacity=".45" stroke-width="6" stroke-linecap="round" stroke-dasharray="1 14"/>
        <path d="M14 10 V30 M206 10 V30" stroke="currentColor" stroke-opacity=".55" stroke-width="5" stroke-linecap="round"/>
        <circle cx="110" cy="20" r="8" style="fill:var(--view-bg-solid)" stroke="currentColor" stroke-opacity=".7" stroke-width="3"/></svg>
        <div class="mtr-e1">${esc(T('metro.empty'))}</div><div class="mtr-e2">${esc(T('metro.emptySub'))}</div>`;
      seen = new Set();
      return;
    }
    empty.style.display = 'none';
    legend.style.display = '';
    const lineKey = new Map(M.lines.map((l, i) => [l, 'L' + i]));
    const lk = (ls) => ls.map((l) => lineKey.get(l)).join(' ');
    const stKey = new Map(M.stations.map((s, i) => [s, 'S' + i]));

    const gRiver = svg('g', null, camG), gLinks = svg('g', null, camG), gLines = svg('g', null, camG),
      gConn = svg('g', null, camG), gSt = svg('g', null, camG), gLbl = svg('g', null, camG), gBadge = svg('g', null, camG);
    const { LW, R, TRACK, LANE } = GEO;

    // The river between the meaning lines and the local ones.
    if (M.localTop != null) {
      const y = M.localTop - LANE * 0.98, b = M.bbox, w = b.w + 160, x0 = b.x - 80;
      const pts = [{ x: x0, y: y + 10 }, { x: x0 + w * 0.22, y: y + 10 }, { x: x0 + w * 0.22 + 22, y: y - 12 }, { x: x0 + w * 0.55, y: y - 12 },
        { x: x0 + w * 0.55 + 22, y: y + 10 }, { x: x0 + w * 0.8, y: y + 10 }, { x: x0 + w * 0.8 + 16, y: y - 6 }, { x: x0 + w, y: y - 6 }];
      svg('path', { class: 'mtr-river', d: roundPath(pts, 24), 'stroke-width': 22 }, gRiver);
    }

    // Transfer passages (under the lines). At rest only a short stub with a kind glyph at both stations; the whole
    // route shows while its station or line is hovered or the station is selected (see applyHighlight).
    const stubs = svg('g', null, gLinks);
    for (const L of M.links) {
      if (L.bar) continue;
      const pa = { x: L.ia.x, y: (L.ia.y0 + L.ia.y1) / 2 }, pb = { x: L.ib.x, y: (L.ib.y0 + L.ib.y1) / 2 };
      const route = linkPts(pa, pb);
      const ds = stKey.get(L.a) + ' ' + stKey.get(L.b), dl = lk([...L.ia.lines, ...L.ib.lines]);
      const dash = L.kind === 'calls' ? { 'stroke-width': 3.4, 'stroke-dasharray': '0.1 7' } : L.kind === 'field' ? { 'stroke-width': 1.6 }
        : L.kind === 'event' ? { 'stroke-width': 1.8, 'stroke-dasharray': '7 5' } : { 'stroke-width': 1.8, 'stroke-dasharray': '2.5 4' };
      svg('path', { class: 'mtr-link', d: roundPath(route, 18), stroke: KIND[L.kind], 'data-s': ds, 'data-l': dl, ...dash }, gLinks);
      for (const [p, q, inst] of [[route[0], route[1], L.ia], [route[route.length - 1], route[route.length - 2], L.ib]]) {
        const len = Math.hypot(q.x - p.x, q.y - p.y) || 1, ux = (q.x - p.x) / len, uy = (q.y - p.y) / len;
        const half = (inst.y1 - inst.y0) / 2;
        const r0 = 9 + Math.abs(uy) * half, r1 = r0 + Math.min(14, len * 0.45);
        const ex = p.x + ux * r1, ey = p.y + uy * r1;
        const g = svg('g', { class: 'mtr-stub', 'data-s': ds, 'data-l': dl }, stubs);
        svg('path', { d: `M${p.x + ux * r0} ${p.y + uy * r0} L${ex} ${ey}`, stroke: KIND[L.kind], 'stroke-width': 2, 'stroke-linecap': 'round' }, g);
        svg('path', { d: glyph(L.kind, ex + ux * 4, ey + uy * 4), fill: KIND[L.kind], class: 'mtr-bead', 'stroke-width': 1.2 }, g);
      }
    }

    // Lines: local first, then the meaning lines bottom-up, so upper lines cross over with a gap (casing).
    const order = [...M.localLines, ...[...M.groupLines].reverse()];
    for (const l of order) {
      if (!l.pts.length) continue;
      const g = svg('g', { class: 'mtr-ln' + (l.local ? ' mtr-loc' : ''), 'data-l': lineKey.get(l), 'data-line': lineKey.get(l) }, gLines);
      const d = roundPath(l.pts, R);
      svg('path', { class: 'mtr-casing', d, 'stroke-width': LW + 4 }, g);
      svg('path', { class: 'mtr-line', d, 'stroke-width': LW, stroke: l.color || null }, g);
      svg('path', { class: 'mtr-hit', d }, g);
      // Termini: meaning lines get numbered roundels, local lines end in a bar.
      if (l.local) {
        for (const p of [l.start, l.end]) svg('path', { class: 'mtr-term', d: `M${p.x} ${p.y - 8} V${p.y + 8}`, 'stroke-width': 5, 'stroke-linecap': 'round', fill: 'none' }, g);
      } else {
        for (const p of [l.start, l.end]) {
          const rg = svg('g', { class: 'mtr-rnd', 'data-l': lineKey.get(l) }, gBadge);
          svg('circle', { cx: p.x, cy: p.y, r: 11.5, fill: l.color, class: null }, rg);
          svg('circle', { cx: p.x, cy: p.y, r: 13, fill: 'none', class: 'mtr-casing', 'stroke-width': 2.5 }, rg);
          const t = svg('text', { x: p.x, y: p.y + 0.5, fill: inkOn(l.color) }, rg);
          t.textContent = String(l.num);
        }
      }
      // Name left of the start.
      const nx = l.start.x - (l.local ? 12 : 19), ny = l.start.y + 4;
      const nm = svg('text', { class: 'mtr-lname' + (l.local ? ' mtr-loc' : ''), x: nx, y: ny, 'text-anchor': 'end', 'data-l': lineKey.get(l) }, gLbl);
      nm.textContent = short(l.name, 30);
      if (!l.local && (l.type || l.area)) {
        const ty = svg('text', { class: 'mtr-ltype', x: nx, y: ny + 13, 'text-anchor': 'end', 'data-l': lineKey.get(l) }, gLbl);
        ty.textContent = [l.type, l.area].filter(Boolean).join(' · ');
      }
    }

    // Interchange bars (one station on lanes apart, or stations joined across lines in one column).
    for (const c of M.conns) {
      const d = `M${c.a.x} ${c.a.y1} V${c.b.y0}`;
      const g = svg('g', { 'data-l': lk(c.lines) }, gConn);
      svg('path', { d, stroke: INK, 'stroke-width': 10, 'stroke-linecap': 'round', fill: 'none' }, g);
      svg('path', { d, stroke: '#ffffff', 'stroke-width': 5, 'stroke-linecap': 'round', fill: 'none' }, g);
    }

    // Stations and labels.
    const fresh = new Set();
    for (const s of M.stations) {
      const key = stKey.get(s);
      const pop = seen && !seen.has(s.id);
      fresh.add(s.id);
      for (const inst of s.inst) {
        const { x, y0, y1 } = inst;
        const one = inst.lines.length === 1 ? inst.lines[0] : null;
        const col = one ? one.color || 'var(--view-sub, #8a93a6)' : null;
        const ring = s.state === 'added' ? ST.new : s.state === 'deleted' ? ST.del : INK;
        const g = svg('g', { class: 'mtr-st' + (pop ? ' mtr-pop' : ''), 'data-st': key, 'data-l': lk(inst.lines) }, gSt);
        svg('rect', { class: 'mtr-hot', x: x - 13, y: y0 - 13, width: 26, height: y1 - y0 + 26 }, g);
        if (!one) {
          svg('rect', { x: x - 7.5, y: y0 - 7.5, width: 15, height: y1 - y0 + 15, rx: 7.5, fill: '#fff', style: `stroke:${ring}`, 'stroke-width': 2.6 }, g);
        } else if (s.interchange) {
          svg('circle', { cx: x, cy: y0, r: 6.8, fill: '#fff', style: `stroke:${ring}`, 'stroke-width': 2.6 }, g);
        } else if (s.state === 'added' || s.status === 'proposed') {
          svg('circle', { cx: x, cy: y0, r: 6, class: 'mtr-bg', style: `stroke:${col}`, 'stroke-width': 3.2, 'stroke-dasharray': s.status === 'proposed' ? '2.6 2.2' : null }, g);
        } else if (s.state === 'deleted') {
          svg('circle', { cx: x, cy: y0, r: 6, class: 'mtr-bg', style: `stroke:${ST.del}`, 'stroke-width': 2.6 }, g);
        } else {
          svg('circle', { cx: x, cy: y0, r: 6.2, class: 'mtr-bead', 'stroke-width': 2.4, style: `fill:${col}` + (s.status === 'past' || s.status === 'code' ? ';opacity:.55' : '') }, g);
        }
        if (s.state === 'deleted') {
          const c = `M${x - 5} ${y0 - 5} L${x + 5} ${y0 + 5} M${x + 5} ${y0 - 5} L${x - 5} ${y0 + 5}`;
          svg('path', { d: c, style: `stroke:${ST.del}`, 'stroke-width': 2.4, 'stroke-linecap': 'round' }, g);
        }
        // Tag under the station: new / closed / planned.
        const tag = s.status === 'proposed' ? ['metro.planned', 'var(--accent, #6d62f0)'] : s.state === 'added' ? ['metro.new', ST.new] : s.state === 'deleted' ? ['metro.closed', ST.del] : null;
        if (tag) {
          const txt = T(tag[0]);
          const w = txt.length * 5.4 + 9;
          const cg = svg('g', { class: 'mtr-chip' }, g);
          svg('rect', { x: x - w / 2, y: y1 + 10, width: w, height: 13, rx: 6.5, style: `fill:${tag[1]}` }, cg);
          const t = svg('text', { x, y: y1 + 19.6, 'text-anchor': 'middle' }, cg);
          t.textContent = txt;
        }
        // Label at 45° above the station (above the pill top).
        const lb = svg('text', { class: 'mtr-lbl' + (s.state === 'deleted' ? ' mtr-closed' : '') + (s.status === 'proposed' ? ' mtr-planned' : ''),
          transform: `translate(${x + 4} ${y0 - 11}) rotate(-45)`, 'data-l': lk(inst.lines) }, gLbl);
        if (s.mark) { const m = svg('tspan', { fill: s.mark, style: `fill:${s.mark}` }, lb); m.textContent = '● '; }
        lb.appendChild(document.createTextNode(short(s.label, GEO.LABEL_MAX)));
        if (s.changes.length > 1) { const n = svg('tspan', { class: 'mtr-n' }, lb); n.textContent = ' ×' + s.changes.length; }
      }
    }
    seen = fresh;
    if (selected) markSelected();
    buildLegend(lineKey);
    if (!keepCamera || !touched) fit(false);
    else applyCam();
  }

  function markSelected() {
    camG.querySelectorAll('.mtr-sel').forEach((n) => n.remove());
    applyHighlight(); // the selected station's transfer routes
    const s = M?.stations.find((x) => x.id === selected);
    if (!s) return;
    const g = camG.lastChild;
    for (const i of s.inst) svg('rect', { class: 'mtr-sel', x: i.x - 12, y: i.y0 - 12, width: 24, height: i.y1 - i.y0 + 24, rx: 12 }, g);
  }

  // ---------- legend ----------
  function buildLegend(lineKey) {
    const t = cur.title ? String(cur.title) : T('metro.title');
    const rows = [];
    rows.push(`<div class="mtr-lg-sec">${esc(T('metro.lines'))}</div>`);
    for (const l of M.groupLines) {
      rows.push(`<div class="mtr-lg-row" data-line="${lineKey.get(l)}" title="${esc(l.name)}"><span class="mtr-rd" style="background:${l.color};color:${inkOn(l.color)}">${l.num}</span>` +
        `<span class="mtr-nm">${esc(l.name)}</span><span class="mtr-ct">${esc(T('metro.count', { n: l.stations.length }))}</span></div>`);
    }
    if (M.localLines.length) {
      rows.push(`<div class="mtr-lg-sec">${esc(T('metro.localLines'))}</div>`);
      for (const l of M.localLines) {
        rows.push(`<div class="mtr-lg-row mtr-loc" data-line="${lineKey.get(l)}" title="${esc(l.name)}"><span class="mtr-sw"></span>` +
          `<span class="mtr-nm">${esc(l.name)}</span><span class="mtr-ct">${esc(T('metro.count', { n: l.stations.length }))}</span></div>`);
      }
    }
    const key = (icon, k) => `<div class="mtr-key"><svg viewBox="0 0 34 16">${icon}</svg><span>${esc(T(k))}</span></div>`;
    const lineI = (c) => `<path d="M1 8 H33" stroke="${c}" stroke-width="5" stroke-linecap="round"/>`;
    const base = '#8a93a6';
    rows.push(`<div class="mtr-lg-sec">${esc(T('metro.key'))}</div>`);
    rows.push(key(lineI(base) + `<circle cx="17" cy="8" r="5.4" fill="${base}" style="stroke:var(--view-bg-solid)" stroke-width="2.2"/>`, 'metro.key.modified'));
    rows.push(key(lineI(base) + `<circle cx="17" cy="8" r="5" style="fill:var(--view-bg-solid);stroke:${ST.new}" stroke-width="3"/>`, 'metro.key.added'));
    rows.push(key(lineI(base) + `<circle cx="17" cy="8" r="5" style="fill:var(--view-bg-solid);stroke:${ST.del}" stroke-width="2.4"/><path d="M13 4 L21 12 M21 4 L13 12" style="stroke:${ST.del}" stroke-width="2.2" stroke-linecap="round"/>`, 'metro.key.deleted'));
    rows.push(key(`<path d="M1 4 H33" stroke="#e5413a" stroke-width="4.5"/><path d="M1 12 H33" stroke="#2f86e0" stroke-width="4.5"/><rect x="11" y="-0.5" width="12" height="17" rx="6" fill="#fff" stroke="${INK}" stroke-width="2.2"/>`, 'metro.key.interchange'));
    rows.push(key(`<path d="M2 8 H32" stroke="${KIND.calls}" stroke-width="3.4" stroke-linecap="round" stroke-dasharray="0.1 7"/>`, 'metro.key.calls'));
    rows.push(key(`<path d="M2 8 H32" stroke="${KIND.field}" stroke-width="1.6"/>`, 'metro.key.field'));
    rows.push(key(`<path d="M2 8 H32" stroke="${KIND.event}" stroke-width="1.8" stroke-dasharray="7 5"/>`, 'metro.key.event'));
    rows.push(key(`<path d="M2 8 H32" stroke="${KIND.inspector}" stroke-width="1.8" stroke-dasharray="2.5 4" stroke-linecap="round"/>`, 'metro.key.inspector'));
    rows.push(`<div class="mtr-lg-hint">${esc(T('metro.hint'))}</div>`);
    legend.innerHTML = `<div class="mtr-lg-head"><span class="mtr-logo"></span><div class="mtr-lg-tt"><div class="mtr-lg-title">${esc(t)}</div>` +
      (cur.subtitle ? `<div class="mtr-lg-sub">${esc(cur.subtitle)}</div>` : '') +
      `</div><button class="mtr-lg-tog"></button></div><div class="mtr-lg-body">${rows.join('')}</div>`;
    syncLegend();
  }

  // ---------- highlight ----------
  function applyHighlight() {
    let css = '';
    if (hoverLine) css += `.mtr-root [data-l]:not([data-l~="${hoverLine}"]){opacity:.14}.mtr-root .mtr-link[data-l~="${hoverLine}"]{display:inline;opacity:.95}`;
    if (hoverSt) css += `.mtr-root .mtr-link[data-s~="${hoverSt}"]{display:inline;opacity:1}`;
    const sel = selected && M && !M.empty ? M.stations.findIndex((x) => x.id === selected) : -1;
    if (sel >= 0) css += `.mtr-root .mtr-link[data-s~="S${sel}"]{display:inline;opacity:.9}`;
    hl.textContent = css;
    el.classList.toggle('mtr-hs', !!hoverSt);
  }

  // ---------- camera ----------
  function applyCam() {
    camG.setAttribute('transform', `translate(${Math.round(cam.x * 10) / 10} ${Math.round(cam.y * 10) / 10}) scale(${cam.k})`);
    el.classList.toggle('mtr-far', cam.k < 0.42);
  }
  function fit(user) {
    if (!M || M.empty) return;
    const W = el.clientWidth, H = el.clientHeight;
    if (!W || !H) return;
    const b = M.bbox;
    const left = !isShut() && legend.style.display !== 'none' && W > 640 ? Math.min(legend.offsetWidth || 236, 260) + 24 : 16;
    const aw = W - left - 20, ah = H - 36;
    const k = Math.max(0.06, Math.min(1.15, Math.min(aw / b.w, ah / b.h)));
    cam = { k, x: left + (aw - b.w * k) / 2 - b.x * k, y: 18 + (ah - b.h * k) / 2 - b.y * k };
    if (user) touched = false;
    applyCam();
  }
  function zoomAt(px, py, f) {
    const k = Math.max(0.05, Math.min(4, cam.k * f));
    const r = k / cam.k;
    cam = { k, x: px - (px - cam.x) * r, y: py - (py - cam.y) * r };
    touched = true;
    applyCam();
  }

  // ---------- events ----------
  const local = (e) => { const r = el.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
  const stationOf = (t) => {
    const g = t && t.closest ? t.closest('[data-st]') : null;
    return g && M ? M.stations[+g.getAttribute('data-st').slice(1)] : null;
  };
  const lineOf = (t) => {
    const g = t && t.closest ? t.closest('[data-line]') : null;
    return g ? g.getAttribute('data-line') : null;
  };

  function onWheel(e) {
    if (legend.contains(e.target)) return;
    e.preventDefault();
    const [x, y] = local(e);
    const d = e.deltaMode === 1 ? e.deltaY * 16 : e.deltaY;
    zoomAt(x, y, Math.exp(-Math.max(-300, Math.min(300, d)) * 0.0016));
  }
  let drag = null;
  function onDown(e) {
    if (e.button !== 0 || legend.contains(e.target)) return;
    drag = { x: e.clientX, y: e.clientY, cx: cam.x, cy: cam.y, moved: false };
    el.setPointerCapture?.(e.pointerId);
  }
  function onMove(e) {
    if (drag) {
      const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
      if (!drag.moved && Math.hypot(dx, dy) > 4) { drag.moved = true; el.classList.add('mtr-drag'); hideTip(); }
      if (drag.moved) { cam.x = drag.cx + dx; cam.y = drag.cy + dy; touched = true; applyCam(); }
      return;
    }
    hover(e);
  }
  function onUp(e) {
    if (!drag) return;
    const wasDrag = drag.moved;
    drag = null;
    el.classList.remove('mtr-drag');
    el.releasePointerCapture?.(e.pointerId);
    if (!wasDrag) {
      const s = stationOf(e.target);
      if (s) { selected = s.id; markSelected(); if (typeof studio?.select === 'function') studio.select(s.id); }
    }
  }
  function onDbl(e) {
    if (legend.contains(e.target)) return;
    const s = stationOf(e.target);
    if (s) { if (s.file && typeof studio?.open === 'function') studio.open(s.file, s.line); return; }
    fit(true);
  }
  function hover(e) {
    const s = stationOf(e.target);
    const ln = s ? null : lineOf(e.target);
    const sk = s ? 'S' + M.stations.indexOf(s) : null;
    if (sk !== hoverSt || ln !== hoverLine) { hoverSt = sk; hoverLine = ln; applyHighlight(); }
    if (s) showTip(s, e); else hideTip();
  }
  function showTip(s, e) {
    const stName = { modified: 'metro.st.modified', added: 'metro.st.added', deleted: 'metro.st.deleted' };
    const parts = [];
    for (const c of s.changes.slice(0, 6)) {
      const fs = c.status ? 'metro.st.' + c.status : stName[c.fileState === 'untracked' ? 'added' : c.fileState] || null;
      const stc = c.fileState === 'deleted' ? ST.del : c.fileState === 'added' || c.fileState === 'untracked' ? ST.new : ST.mod;
      parts.push(`<div><b>${esc(c.label || c.id)}</b>${fs ? `<span class="mtr-stt" style="color:${stc}">${esc(c.fileState === 'untracked' && !c.status ? T('metro.st.untracked') : T(fs))}</span>` : ''}</div>` +
        `<div class="mtr-f">${esc(c.file || '')}${c.file ? ':' + (c.line || 1) : ''}</div>` + (c.why ? `<div class="mtr-w">${esc(c.why)}</div>` : ''));
    }
    if (s.changes.length > 6) parts.push(`<div class="mtr-f">+${s.changes.length - 6}</div>`);
    const lines = [...s.lines].map((l) => l.local
      ? `<span style="background:var(--view-line);color:var(--view-sub)">${esc(l.name)}</span>`
      : `<span style="background:${l.color};color:${inkOn(l.color)}">${l.num} · ${esc(l.name)}</span>`).join('');
    const links = s.links.length ? `<div class="mtr-w" style="color:var(--view-sub);font-size:11px">${esc(T('metro.tip.links'))}: ${s.links.map((L) => esc((L.a === s ? L.b : L.a).label) + ' (' + esc(T('metro.key.' + L.kind).split(':').pop().trim()) + ')').slice(0, 5).join(', ')}</div>` : '';
    tip.innerHTML = parts.join('<div style="height:6px"></div>') + `<div class="mtr-tl">${lines}</div>` + links;
    tip.style.display = 'block';
    const [x, y] = local(e);
    const W = el.clientWidth, H = el.clientHeight, tw = tip.offsetWidth, th = tip.offsetHeight;
    tip.style.left = Math.max(6, Math.min(W - tw - 6, x + 16)) + 'px';
    tip.style.top = Math.max(6, y + 18 + th > H ? y - th - 12 : y + 18) + 'px';
  }
  function hideTip() { tip.style.display = 'none'; }
  function onLeave() { if (!drag) { hoverSt = hoverLine = null; applyHighlight(); hideTip(); } }

  function onLegendClick(e) {
    if (e.target.closest('.mtr-lg-tog')) {
      if (el.clientWidth && el.clientWidth < NARROW) openNarrow = !openNarrow;
      else {
        legendShut = !legendShut;
        try { localStorage.setItem('metro.legendShut', legendShut ? '1' : '0'); } catch { /* no storage */ }
      }
      syncLegend();
      return;
    }
    const row = e.target.closest('[data-line]');
    if (row) focusLine(row.getAttribute('data-line'));
  }
  function onLegendOver(e) {
    const row = e.target.closest('[data-line]');
    const ln = row ? row.getAttribute('data-line') : null;
    if (ln !== hoverLine) { hoverLine = ln; hoverSt = null; applyHighlight(); }
  }
  function focusLine(key) {
    const l = M?.lines[+key.slice(1)];
    if (!l || !l.pts.length) return;
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    for (const p of l.pts) { x0 = Math.min(x0, p.x); x1 = Math.max(x1, p.x); y0 = Math.min(y0, p.y); y1 = Math.max(y1, p.y); }
    const W = el.clientWidth, H = el.clientHeight;
    const k = Math.max(0.3, Math.min(1.2, (W - 300) / (x1 - x0 + 200), (H - 80) / (y1 - y0 + 260)));
    cam = { k, x: (W + 260) / 2 - ((x0 + x1) / 2) * k, y: H / 2 - ((y0 + y1) / 2 - 50) * k };
    touched = true;
    applyCam();
  }
  function centerOn(s) {
    const i = s.inst[0];
    const W = el.clientWidth, H = el.clientHeight;
    if (cam.k < 0.6) cam.k = 0.9;
    const left = !isShut() && W > 640 ? (legend.offsetWidth || 236) + 12 : 0;
    cam.x = (W + left) / 2 - i.x * cam.k; cam.y = H / 2 - i.y0 * cam.k;
    touched = true;
    applyCam();
  }

  el.addEventListener('wheel', onWheel, { passive: false });
  el.addEventListener('pointerdown', onDown);
  el.addEventListener('pointermove', onMove);
  el.addEventListener('pointerup', onUp);
  el.addEventListener('pointercancel', onUp);
  el.addEventListener('pointerleave', onLeave);
  el.addEventListener('dblclick', onDbl);
  legend.addEventListener('click', onLegendClick);
  legend.addEventListener('pointerover', onLegendOver);
  legend.addEventListener('pointerleave', onLeave);
  // First real size (the panel may be hidden at mount) and later resizes: refit until the user moves the map.
  const ro = typeof ResizeObserver === 'function' ? new ResizeObserver(() => { syncLegend(); if (!touched) fit(false); }) : null;
  ro?.observe(el);

  draw(false);

  return {
    update(g) {
      const wasEmpty = !M || M.empty;
      cur = g || { nodes: [], edges: [] };
      draw(!wasEmpty);
    },
    select(id) {
      const s = M?.stations.find((x) => x.id === id || x.changes.some((c) => c.id === id));
      selected = s ? s.id : null;
      if (s) { markSelected(); centerOn(s); }
      return !!s;
    },
    reveal(file) {
      const f = normPath(file);
      if (!f || !M) return false;
      const s = M.stations.find((x) => { const p = normPath(x.file); return p === f || p.endsWith('/' + f) || f.endsWith('/' + p); });
      if (!s) return false;
      selected = s.id;
      markSelected();
      centerOn(s);
      return true;
    },
    state() { return { cam: { ...cam } }; },
    destroy() {
      ro?.disconnect();
      el.removeEventListener('wheel', onWheel);
      el.removeEventListener('pointerdown', onDown);
      el.removeEventListener('pointermove', onMove);
      el.removeEventListener('pointerup', onUp);
      el.removeEventListener('pointercancel', onUp);
      el.removeEventListener('pointerleave', onLeave);
      el.removeEventListener('dblclick', onDbl);
      el.textContent = '';
      el.classList.remove('mtr-root', 'mtr-far', 'mtr-hs', 'mtr-drag');
    },
  };
}
