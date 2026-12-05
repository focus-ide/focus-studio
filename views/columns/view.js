// Focus · view "Columns" (Jigsaw List View, Stasko et al. 2008): side-by-side lists of the branch's entities, one per facet.
// Click entries in any column: every other column shows what is connected to them (shared changes), strongest on top,
// thin lines tie the columns together. Contract: views/VIEWS.md; data: views/change-map-3d/FORMAT.md.
import { COLS, buildModel, baseOrder } from './model.js';
import { CSS } from './style.js';

const ROW = 24, CROW = 42, PAD = 3, OVER = 6;            // row heights (facets / changes), list top padding, rows drawn past the edge
const SIZE = {                                          // flex weight and min width of each column
  groups: [1.25, 120], modules: [1.1, 108], classes: [1.0, 104], methods: [1.05, 108],
  marks: [0.8, 96], state: [0.8, 100], links: [0.8, 96], changes: [2.4, 250],
};
const GAP = 16, PADX = 10;                               // strip gap and side padding (style.js .col-strip)
const FOLDABLE = ['methods', 'classes'];                 // folded first when the panel is too narrow
const SQUEEZE = 0.8, SQUEEZE_MIN = 0.62;                 // min widths shrink to 80% before "Folders" fold; never below 62%
const SHORT = new Set(['marks', 'state', 'links']), SHORT_MAX = 10;   // facets that stack in one slot when this short
const SORTS = { changes: ['file', 'size', 'links', 'name'] };
const sortsOf = (col) => SORTS[col] || ['count', 'name'];
const LS = 'columns.setup';
const MAX_LINES = 700;

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const nameOf = (f) => String(f || '').slice(String(f || '').lastIndexOf('/') + 1);

export function render(el, graph, studio) {
  const T = (k, v) => { try { const s = studio.t(k, v); return s == null ? k : String(s); } catch (_) { return k; } };

  // ---------- state ----------
  const S = {
    g: graph || { nodes: [], edges: [] }, M: null,
    setup: loadSetup(),
    sel: new Map(),          // column -> Set of entry keys (OR inside a column, AND across columns)
    q: '',                   // search
    focus: null, focusN: 0,  // changes matching the selection (Uint8Array) and their count
    nb: null, nbN: 0,        // changes linked to the focus by an edge (not in it)
    st: {}, maxS: {},        // per column: strength of every entry (shared focus changes) and its max
    views: {}, pos: {},      // per column: shown entry indices in order; entry index -> row
    base: {},                // cached base orders
    ver: 0, drawn: {},       // render keys per column (skip rebuilding the same rows)
  };

  // ---------- DOM ----------
  const style = document.createElement('style');
  style.textContent = CSS;
  const root = document.createElement('div');
  root.className = 'col-root';
  root.tabIndex = -1;
  root.innerHTML = `
    <div class="col-bar">
      <div class="col-title"></div>
      <input class="col-search" type="text" spellcheck="false">
      <div class="col-status"></div>
      <button class="col-btn col-clear" hidden></button>
      <button class="col-btn col-cols"></button>
    </div>
    <div class="col-zero" hidden></div>
    <div class="col-strip"><svg class="col-links"></svg></div>
    <div class="col-empty" hidden></div>
    <div class="col-tip" hidden></div>
    <div class="col-menu" hidden></div>`;
  el.textContent = '';
  el.appendChild(style);
  el.appendChild(root);
  const $ = (s) => root.querySelector(s);
  const titleEl = $('.col-title'), search = $('.col-search'), statusEl = $('.col-status'), clearBtn = $('.col-clear'), colsBtn = $('.col-cols');
  const zeroEl = $('.col-zero'), strip = $('.col-strip'), svg = $('.col-links'), emptyEl = $('.col-empty'), tip = $('.col-tip'), menu = $('.col-menu');
  search.style.backgroundImage = 'url("data:image/svg+xml,' + encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 12 12" fill="none" stroke="#8b93b8" stroke-width="1.5"><circle cx="5" cy="5" r="3.6"/><path d="M7.7 7.7 11 11"/></svg>') + '")';

  const C = {};
  for (const col of COLS) {
    const c = document.createElement('div');
    c.className = 'col-col';
    c.dataset.c = col;
    c.style.setProperty('--w', SIZE[col][0]);
    c.style.setProperty('--min', SIZE[col][1] + 'px');
    c.innerHTML = `<div class="col-head"><span class="col-name"></span><span class="col-hn"></span><button class="col-mb" title="">⋯</button></div>
      <div class="col-body"><div class="col-spacer"></div><div class="col-rows"></div><div class="col-nf" hidden></div></div>`;
    C[col] = { el: c, head: c.querySelector('.col-head'), name: c.querySelector('.col-name'), hn: c.querySelector('.col-hn'),
      mb: c.querySelector('.col-mb'), body: c.querySelector('.col-body'), spacer: c.querySelector('.col-spacer'),
      rows: c.querySelector('.col-rows'), nf: c.querySelector('.col-nf') };
  }

  // ---------- setup (order, hidden, sort, connected-first, folders/files) ----------
  function loadSetup() {
    let s = null;
    try { if (typeof studio.viewState === 'function') { const v = studio.viewState(); if (v && typeof v === 'object' && v.columns) s = v.columns; } } catch (_) { s = null; }
    if (!s) try { s = JSON.parse(localStorage.getItem(LS) || 'null'); } catch (_) { s = null; }
    return normSetup(s);
  }
  function normSetup(s) {
    s = s && typeof s === 'object' ? s : {};
    const order = (Array.isArray(s.order) ? s.order : []).filter((c, i, a) => COLS.includes(c) && a.indexOf(c) === i);
    for (const c of COLS) if (!order.includes(c)) order.splice(c === 'changes' ? order.length : Math.min(order.length, COLS.indexOf(c)), 0, c);
    return {
      order,
      hidden: (Array.isArray(s.hidden) ? s.hidden : []).filter((c) => COLS.includes(c)),
      sort: s.sort && typeof s.sort === 'object' ? { ...s.sort } : {},
      conn: s.conn && typeof s.conn === 'object' ? { ...s.conn } : {},
      files: !!s.files,
    };
  }
  function saveSetup() {
    const s = JSON.parse(JSON.stringify(S.setup));
    try { if (typeof studio.saveViewState === 'function') studio.saveViewState({ columns: s }); } catch (_) { /* optional */ }
    try { localStorage.setItem(LS, JSON.stringify(s)); } catch (_) { /* no storage */ }
  }
  const sortOf = (col) => (sortsOf(col).includes(S.setup.sort[col]) ? S.setup.sort[col] : sortsOf(col)[0]);
  const connFirst = (col) => S.setup.conn[col] !== false;
  const shownCols = () => S.setup.order.filter((c) => !S.setup.hidden.includes(c));
  const rowH = (col) => (col === 'changes' ? CROW : ROW);
  const visCols = () => (S.slots || []).flatMap((s) => s.cols);      // shown and not folded for lack of room

  // ---------- model and derived lists ----------
  function rebuild() {
    S.M = buildModel(S.g, { files: S.setup.files, t: T });
    S.base = {};
    for (const [col, keys] of [...S.sel]) {                       // drop selected entries that are gone
      for (const k of [...keys]) if (!S.M.facets[col].byKey.has(k)) keys.delete(k);
      if (!keys.size) S.sel.delete(col);
    }
  }

  function recompute() {
    const M = S.M, n = M.n;
    let focus = null, fn = 0;
    if (S.sel.size) {
      focus = new Uint8Array(n).fill(1);
      for (const [col, keys] of S.sel) {
        const f = M.facets[col], m = new Uint8Array(n);
        for (const k of keys) { const e = f.byKey.get(k); if (e) for (const i of e.members) m[i] = 1; }
        for (let i = 0; i < n; i++) focus[i] &= m[i];
      }
      for (let i = 0; i < n; i++) fn += focus[i];
    }
    // Nothing has all of the selected at once: no dimming of everything - the columns stay readable, a hint says why.
    S.zero = !!focus && fn === 0;
    if (S.zero) focus = null;
    S.focus = focus; S.focusN = fn;
    const nb = new Uint8Array(n);
    let nbN = 0;
    if (focus) for (let i = 0; i < n; i++) if (focus[i]) for (const j of M.nbr[i]) if (!focus[j] && !nb[j]) { nb[j] = 1; nbN++; }
    S.nb = nb; S.nbN = nbN;

    const words = S.q.toLowerCase().split(/\s+/).filter(Boolean);
    for (const col of COLS) {
      const f = M.facets[col], E = f.entries;
      const st = new Int32Array(E.length);
      let maxS = 0;
      if (focus) for (const e of E) { let s = 0; for (const i of e.members) s += focus[i]; st[e.idx] = s; if (s > maxS) maxS = s; }
      S.st[col] = st; S.maxS[col] = maxS;
      const key = col + ':' + sortOf(col);
      const base = S.base[key] || (S.base[key] = baseOrder(f, sortOf(col)));
      let v = words.length ? base.filter((x) => words.every((w) => E[x].text.includes(w))) : base;
      if (focus && connFirst(col) && !S.sel.has(col)) {
        if (col === 'changes') {
          const a = [], b = [], c = [];
          for (const x of v) { const i = E[x].change.i; (focus[i] ? a : nb[i] ? b : c).push(x); }
          v = a.concat(b, c);
        } else {
          const rank = new Map(v.map((x, k) => [x, k]));
          v = v.slice().sort((x, y) => (st[y] > 0) - (st[x] > 0) || st[y] - st[x] || rank.get(x) - rank.get(y));
        }
      }
      S.views[col] = v;
      const pos = new Int32Array(E.length).fill(-1);
      v.forEach((x, k) => { pos[x] = k; });
      S.pos[col] = pos;
    }
    S.ver++;
  }

  // ---------- rendering ----------
  // Slots: neighbouring short facets (marks, state, links with few entries) share one slot, stacked, to save width.
  // A panel too narrow for all of them folds the columns closest to "one entry per change" (methods, classes) first:
  // the Changes column already names Class.Method. They come back when there is room.
  function computeSlots() {
    const shown = shownCols(), fold = new Set();
    const build = () => {
      const slots = [];
      for (const col of shown) {
        if (fold.has(col)) continue;
        const short = SHORT.has(col) && S.M.facets[col].entries.length <= SHORT_MAX;
        const last = slots[slots.length - 1];
        if (short && last && last.short) last.cols.push(col); else slots.push({ short, cols: [col] });
      }
      return slots;
    };
    const fixed = (sl) => GAP * (sl.length - 1) + 2 * PADX;
    const mins = (sl) => sl.reduce((w, s) => w + slotMin(s), 0);
    const room = (sl) => (avail - fixed(sl)) / mins(sl);           // how much the min widths must shrink to fit (1 = fits)
    let slots = build(), sq = 1;
    const avail = strip.clientWidth;
    if (avail > 0) {
      const cands = FOLDABLE.filter((c) => shown.includes(c)).sort((a, b) => S.M.facets[b].entries.length - S.M.facets[a].entries.length);
      for (const c of cands) { if (room(slots) >= 1 || slots.length <= 2) break; fold.add(c); slots = build(); }
      // Still too wide: squeeze the columns a little; much narrower - fold the folders too. Below that - a scroll.
      if (room(slots) < SQUEEZE && shown.includes('modules') && slots.length > 2) { fold.add('modules'); slots = build(); }
      sq = Math.max(SQUEEZE_MIN, Math.min(1, room(slots)));
    }
    S.folded = fold;
    S.squeeze = sq;
    return slots;
  }
  const slotMin = (s) => Math.max(...s.cols.map((c) => SIZE[c][1])) + (s.cols.length > 1 ? 8 : 0);
  /** Min widths of the shown slots, squeezed when the panel is narrow. */
  function applyMins(slots) {
    for (const s of slots) {
      const node = s.cols.length > 1 ? C[s.cols[0]].el.parentNode : C[s.cols[0]].el;
      if (node) node.style.setProperty('--min', Math.floor(slotMin(s) * (S.squeeze || 1)) + 'px');
    }
  }
  let slotSig = '';
  const slotEls = [];
  /** Puts the columns into the strip in setup order. DOM is moved only when the arrangement changed (moving resets scroll). */
  function layout(force) {
    if (S.M.n && strip.style.display === 'none') strip.style.display = '';  // measure the width it will have
    const slots = computeSlots();
    const sig = slots.map((s) => s.cols.join('+')).join('|');
    S.slots = slots;
    if (sig === slotSig && !force) { applyMins(slots); return false; }
    slotSig = sig;
    for (const col of COLS) { C[col].el.style.display = 'none'; C[col].el.classList.remove('col-stk'); C[col].body.style.height = ''; }
    let prev = svg, used = 0;
    for (const s of slots) {
      let node;
      if (s.cols.length > 1) {
        node = slotEls[used] || (slotEls[used] = Object.assign(document.createElement('div'), { className: 'col-slot' }));
        used++;
        node.style.setProperty('--w', Math.max(...s.cols.map((c) => SIZE[c][0])) + 0.15);
        s.cols.forEach((col, k) => {
          const x = C[col].el;
          x.classList.add('col-stk');
          if (node.children[k] !== x) node.insertBefore(x, node.children[k] || null);
        });
        while (node.children.length > s.cols.length) node.lastChild.remove();
      } else node = C[s.cols[0]].el;
      for (const col of s.cols) C[col].el.style.display = '';
      if (prev.nextSibling !== node) strip.insertBefore(node, prev.nextSibling);
      prev = node;
    }
    for (let k = used; k < slotEls.length; k++) slotEls[k].remove();
    for (const col of COLS) if (C[col].el.style.display === 'none' && C[col].el.parentNode && C[col].el.parentNode.classList.contains('col-slot')) strip.appendChild(C[col].el);
    applyMins(slots);
    S.drawn = {};
    return true;
  }

  function renderAll() {
    const empty = !S.M.n;
    const g = S.g || {};
    titleEl.innerHTML = esc(g.title || T('col.title')) + (g.subtitle ? `<small>${esc(g.subtitle)}</small>` : '');
    titleEl.title = (g.title || T('col.title')) + (g.subtitle ? ' · ' + g.subtitle : '');
    strip.style.display = empty ? 'none' : '';
    search.style.display = empty ? 'none' : '';
    colsBtn.style.display = empty ? 'none' : '';
    statusEl.style.visibility = empty ? 'hidden' : '';
    emptyEl.hidden = !empty;
    if (empty) {
      emptyEl.innerHTML = `<svg viewBox="0 0 120 72" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round">
        ${[6, 30, 54, 78].map((x, k) => `<path d="M${x} 6h${k === 3 ? 36 : 18}"/>` + [18, 28, 38, 48].slice(0, 4 - (k % 2)).map((y) => `<path d="M${x} ${y}h${(k === 3 ? 30 : 14) - ((y / 10) % 3) * 3}" opacity=".55"/>`).join('')).join('')}
        </svg><b>${esc(T('col.emptyTitle'))}</b><span>${esc(T('col.emptySub'))}</span>`;
      hideTip();
      closeMenu();
      clearBtn.hidden = true;
      zeroEl.hidden = true;
      svg.innerHTML = '';
      return;
    }
    renderStatus();
    const nf = S.folded ? S.folded.size : 0;                       // columns folded for lack of room: a hint on the button
    colsBtn.innerHTML = esc(T('col.columns')) + (nf ? ` <i>+${nf}</i>` : '') + ' ▾';
    colsBtn.title = nf ? [...S.folded].map((c) => T('col.l.' + headKey(c))).join(', ') + ' · ' + T('col.noRoom') : '';
    for (const col of visCols()) renderCol(col, true);
    drawLines();
  }

  function renderStatus() {
    const n = S.M.n;
    clearBtn.hidden = !S.sel.size;
    if (!S.sel.size) zeroEl.hidden = true;
    if (!S.sel.size) { statusEl.innerHTML = `<span>${esc(T('col.hint', { n }))}</span>`; return; }
    const parts = [], words = [];
    let first = true;
    for (const col of S.setup.order) {
      const keys = S.sel.get(col);
      if (!keys) continue;
      if (!first) parts.push(`<span class="col-op">${esc(T('col.and'))}</span>`);
      first = false;
      let k = 0;
      const names = [];
      for (const key of keys) {
        const e = S.M.facets[col].byKey.get(key);
        if (!e) continue;
        if (k++) parts.push(`<span class="col-op">${esc(T('col.or'))}</span>`);
        parts.push(`<span class="col-chip" title="${esc(T('col.h.' + headKey(col)) + ': ' + e.label)}"><span>${esc(e.label)}</span><button data-c="${col}" data-k="${esc(key)}">×</button></span>`);
        names.push('«' + e.label + '»');
      }
      words.push(names.join(' ' + T('col.or') + ' '));
    }
    parts.push(`<span class="col-res">→ ${esc(T('col.result', { m: S.focusN, n }))}${S.nbN ? ` <i>${esc(T('col.linkedN', { k: S.nbN }))}</i>` : ''}</span>`);
    statusEl.innerHTML = parts.join('');
    zeroEl.hidden = !S.zero;
    if (S.zero) zeroEl.textContent = T('col.zero', { what: words.join(' ' + T('col.and') + ' ') });
  }

  const headKey = (col) => (col === 'modules' && S.setup.files ? 'files' : col);

  function renderHead(col) {
    const c = C[col], v = S.views[col], E = S.M.facets[col].entries;
    c.name.textContent = T('col.h.' + headKey(col));
    c.head.title = T('col.d.' + headKey(col));
    c.mb.title = T('col.menu');
    const real = v.filter((x) => !E[x].none).length;
    if (S.focus && !S.sel.has(col)) {
      let k = 0;
      if (col === 'changes') k = S.focusN; else for (const x of v) if (S.st[col][x] > 0 && !E[x].none) k++;
      c.hn.innerHTML = `<b>${k}</b><span class="col-ht"> / ${real}</span>`;
    } else c.hn.textContent = String(real);
  }

  function renderCol(col, force) {
    const c = C[col], v = S.views[col], h = rowH(col);
    if (force) renderHead(col);
    c.spacer.style.height = v.length * h + PAD + 'px';
    if (c.el.classList.contains('col-stk')) c.body.style.height = Math.max(1, v.length) * h + PAD + 4 + 'px'; // stacked: no own scroll
    const top = c.body.scrollTop, height = c.body.clientHeight || 800;
    const i0 = Math.max(0, Math.floor((top - PAD) / h) - OVER), i1 = Math.min(v.length - 1, Math.ceil((top + height) / h) + OVER);
    const key = S.ver + ':' + i0 + ':' + i1;
    if (!force && S.drawn[col] === key) return;
    S.drawn[col] = key;
    c.nf.hidden = v.length > 0;
    if (!v.length) c.nf.textContent = S.q ? T('col.nothing') : '';
    const E = S.M.facets[col].entries, out = [];
    for (let k = i0; k <= i1; k++) out.push(col === 'changes' ? changeRow(E[v[k]], k) : facetRow(col, E[v[k]], k));
    c.rows.innerHTML = out.join('');
  }

  function facetRow(col, e, k) {
    const f = S.M.facets[col], total = e.members.length;
    const sel = S.sel.get(col)?.has(e.key);
    const s = S.focus ? S.st[col][e.idx] : 0, maxS = S.maxS[col] || 1;
    let cls = 'col-row';
    if (sel) cls += ' col-sel'; else if (S.focus) cls += s > 0 ? ' col-conn' : ' col-dim';
    if (e.none) cls += ' col-none';
    const sh = s > 0 ? Math.round(5 + 15 * (s / maxS)) : 0;
    const w0 = total / (f.max || 1), w1 = s / (f.max || 1);
    return `<div class="${cls}" data-c="${col}" data-i="${e.idx}" style="top:${k * ROW}px;--sh:${sh}%">`
      + (e.color ? `<span class="col-sw" style="background:${e.color}"></span>` : '')
      + `<span class="col-lbl">${e.pre ? `<u>${esc(e.pre)}</u>` : ''}${esc(e.label)}${e.sub ? `<i>${esc(e.sub)}</i>` : ''}</span>`
      + `<span class="col-num">${s > 0 && !sel ? `<b>${s}</b>/${total}` : total}</span>`
      + `<span class="col-b0" style="width:calc((100% - 16px) * ${w0.toFixed(3)})"></span>`
      + (s > 0 ? `<span class="col-b1" style="width:calc((100% - 16px) * ${w1.toFixed(3)})"></span>` : '')
      + `</div>`;
  }

  function changeRow(e, k) {
    const ch = e.change, i = ch.i;
    const sel = S.sel.get('changes')?.has(e.key);
    let cls = 'col-row col-ch';
    if (sel) cls += ' col-sel';
    else if (S.focus) cls += S.focus[i] ? ' col-conn' : S.nb[i] ? ' col-nb' : ' col-dim';
    const max = S.M.maxLines || 1;
    const wa = ch.add ? Math.max(2, Math.round(Math.sqrt(ch.add / max) * 36)) : 0;
    const wd = ch.del ? Math.max(2, Math.round(Math.sqrt(ch.del / max) * 36)) : 0;
    const scale = wa + wd > 37 ? 37 / (wa + wd) : 1;
    const file = ch.file ? nameOf(ch.file) + (ch.line ? ':' + ch.line : '') : '';
    return `<div class="${cls}" data-c="changes" data-i="${e.idx}" style="top:${k * CROW}px;--sh:22%">`
      + `<span class="col-st" style="background:${e.color}"></span>`
      + `<div class="col-l1"><span class="col-lbl">${esc(ch.label)}</span>`
      + (e.marks.length ? `<span class="col-mk">${e.marks.map((m) => `<i style="background:${m}"></i>`).join('')}</span>` : '')
      + `<span class="col-fl">${esc(file)}</span>`
      + `<span class="col-db">${wa ? `<i style="width:${Math.round(wa * scale) || 1}px"></i>` : ''}${wd ? `<b style="width:${Math.round(wd * scale) || 1}px"></b>` : ''}</span></div>`
      + `<div class="col-l2">${esc(ch.why || ' ')}</div></div>`;
  }

  // Thin lines between neighbouring columns: for every pair of shown entries that share focus changes; width/opacity by count.
  function drawLines() {
    if (!S.focus || !S.focusN) { if (svg.firstChild) svg.innerHTML = ''; return; }
    const M = S.M, n = M.n, slots = S.slots || [];
    svg.setAttribute('width', strip.scrollWidth);
    svg.setAttribute('height', strip.clientHeight);
    const buckets = [[], [], [], [], [], [], [], []];              // 4 weights x (primary, secondary = to or from a stack)
    let budget = MAX_LINES;
    const pairsOfCols = [];                                        // every column of a slot with every column of the next slot
    for (let k = 0; k + 1 < slots.length; k++) {
      const second = slots[k].cols.length > 1 || slots[k + 1].cols.length > 1;
      for (const A of slots[k].cols) for (const B of slots[k + 1].cols) pairsOfCols.push([A, B, second]);
    }
    const G = {};
    for (const [A, B, second] of pairsOfCols) {
      if (budget <= 0) break;
      const ga = G[A] || (G[A] = geo(A)), gb = G[B] || (G[B] = geo(B));
      const fa = M.facets[A], fb = M.facets[B], pa = S.pos[A], pb = S.pos[B];
      const pairs = new Map();
      for (let i = 0; i < n; i++) {
        if (!S.focus[i]) continue;
        for (const a of fa.memberOf[i]) {
          const ra = pa[a];
          if (ra < ga.r0 || ra > ga.r1) continue;
          for (const b of fb.memberOf[i]) {
            const rb = pb[b];
            if (rb < gb.r0 || rb > gb.r1) continue;
            const key = ra * 100000 + rb;
            pairs.set(key, (pairs.get(key) || 0) + 1);
          }
        }
      }
      let max = 1;
      for (const w of pairs.values()) if (w > max) max = w;
      for (const [key, w] of pairs) {
        if (budget-- <= 0) break;
        const ra = Math.floor(key / 100000), rb = key % 100000;
        const y1 = ga.y(ra), y2 = gb.y(rb), x1 = ga.right, x2 = gb.left, mx = (x2 - x1) / 2;
        const lvl = Math.min(3, Math.floor((w / max) * 3.999));
        buckets[lvl + (second ? 4 : 0)].push(`M${x1} ${y1.toFixed(1)}C${(x1 + mx).toFixed(1)} ${y1.toFixed(1)} ${(x2 - mx).toFixed(1)} ${y2.toFixed(1)} ${x2} ${y2.toFixed(1)}`);
      }
    }
    const many = MAX_LINES - budget > 90 ? 0.75 : 1;              // a dense bundle gets lighter
    const op = [0.28, 0.42, 0.6, 0.8, 0.12, 0.17, 0.23, 0.3], wd = [0.9, 1.1, 1.4, 1.8, 0.8, 0.9, 1, 1.2];
    svg.innerHTML = buckets.map((b, l) => (b.length ? `<path d="${b.join('')}" stroke-width="${wd[l]}" opacity="${(op[l] * many).toFixed(2)}"/>` : '')).join('');
  }
  function geo(col) {
    const c = C[col], h = rowH(col);
    const slot = c.el.parentNode && c.el.parentNode.classList.contains('col-slot') ? c.el.parentNode : null;
    // offsets are from the strip (the slot is not positioned); a stacked column scrolls with its slot
    const top = c.el.offsetTop + c.body.offsetTop - (slot ? slot.scrollTop : 0), st = c.body.scrollTop, ch = c.body.clientHeight;
    return {
      left: c.el.offsetLeft + 1, right: c.el.offsetLeft + c.el.offsetWidth - 1,
      r0: Math.max(0, Math.floor((st - PAD) / h)), r1: Math.floor((st + ch - PAD - h / 2) / h),
      y: (r) => top + PAD + r * h + h / 2 - st,
    };
  }

  // ---------- scheduling (one frame per burst of scroll / resize events, nothing at rest) ----------
  let raf = 0, dirtyAll = false;
  const dirty = new Set();
  function schedule(col) {
    if (col) dirty.add(col); else dirtyAll = true;
    if (!raf) raf = requestAnimationFrame(flush);
  }
  function flush() {
    raf = 0;
    if (!S.M || !S.M.n) { dirty.clear(); dirtyAll = false; return; }
    if (dirtyAll && layout()) { dirty.clear(); dirtyAll = false; renderAll(); return; } // resized past a fold point
    const cols = dirtyAll ? visCols() : [...dirty];
    dirty.clear();
    const all = dirtyAll;
    dirtyAll = false;
    for (const col of cols) if (C[col] && !S.setup.hidden.includes(col)) renderCol(col, all);
    drawLines();
  }
  function refresh() { recompute(); renderAll(); }

  // ---------- selection ----------
  function pick(col, e, add) {
    const keys = S.sel.get(col), has = !!keys && keys.has(e.key);
    const total = [...S.sel.values()].reduce((s, k) => s + k.size, 0);
    if (add) {
      if (has) { keys.delete(e.key); if (!keys.size) S.sel.delete(col); }
      else { if (keys) keys.add(e.key); else S.sel.set(col, new Set([e.key])); }
    } else if (has && total === 1) S.sel.clear();
    else S.sel = new Map([[col, new Set([e.key])]]);
    if (col === 'changes' && S.sel.get('changes')?.has(e.key)) { try { studio.select(e.change.id); } catch (err) { console.error(err); } }
    refresh();
  }
  function clearSel() { if (!S.sel.size) return; S.sel.clear(); refresh(); }
  function scrollToRow(col, x) {
    const c = C[col], r = S.pos[col][x];
    if (r < 0) return;
    const h = rowH(col), y = PAD + r * h;
    if (y < c.body.scrollTop || y + h > c.body.scrollTop + c.body.clientHeight) c.body.scrollTop = Math.max(0, y - c.body.clientHeight / 3);
  }

  // ---------- tooltip ----------
  let tipKey = null, tipTimer = 0;
  function hideTip() { clearTimeout(tipTimer); tipTimer = 0; tipKey = null; tip.hidden = true; }
  function showTip(col, idx, cx, cy) {
    const e = S.M.facets[col].entries[idx];
    if (!e) return;
    let html;
    if (col === 'changes') {
      const ch = e.change;
      const marks = ch.marks.map((m, k) => `<span class="col-sw" style="background:${e.marks[k]}"></span>${esc(m)}`).join('  ');
      const bits = [T('col.st.' + ch.st), marks, T('col.tipLinks', { n: ch.deg }), `+${ch.add} −${ch.del}`].filter(Boolean);
      html = `<b>${esc(ch.label)}</b>` + (ch.file ? `<div class="col-tf">${esc(ch.file)}${ch.line ? ':' + ch.line : ''}</div>` : '')
        + (ch.why ? `<div class="col-tw">${esc(ch.why)}</div>` : '')
        + `<div class="col-tm">${bits.join(' · ')}</div>`
        + (S.focus && !S.focus[ch.i] && S.nb[ch.i] ? `<div class="col-tm">↔ ${esc(T('col.tipLinked'))}</div>` : '')
        + (ch.file ? `<div class="col-tm">${esc(T('col.tipOpen'))}</div>` : '');
    } else {
      const s = S.focus ? S.st[col][e.idx] : 0;
      html = `<b>${esc(e.label)}</b>` + (e.sub ? ` <i>${esc(e.sub)}</i>` : '')
        + (e.full && e.full !== e.label ? `<div class="col-tf">${esc(e.full)}</div>` : '')
        + `<div class="col-tm">${esc(T('col.tipCount', { n: e.members.length }))}${e.edges ? ' · ' + esc(T('col.tipEdges', { n: e.edges })) : ''}</div>`
        + (S.focus && !S.sel.get(col)?.has(e.key) ? `<div class="col-tm">${esc(T('col.tipConn', { m: s, n: e.members.length }))}</div>` : '')
        + `<div class="col-tm">${esc(T('col.tipClick'))}</div>`;
    }
    tip.innerHTML = html;
    tip.hidden = false;
    const r = root.getBoundingClientRect(), tw = tip.offsetWidth, th = tip.offsetHeight;
    let x = cx - r.left + 14, y = cy - r.top + 16;
    if (x + tw > r.width - 6) x = Math.max(6, cx - r.left - tw - 12);
    if (y + th > r.height - 6) y = Math.max(6, cy - r.top - th - 12);
    tip.style.left = x + 'px';
    tip.style.top = y + 'px';
  }

  // ---------- menus ----------
  let menuFor = null;
  function closeMenu() {
    if (menu.hidden) return;
    menu.hidden = true;
    menuFor = null;
    for (const col of COLS) C[col].mb.classList.remove('col-on');
    document.removeEventListener('mousedown', onDocDown, true);
  }
  function onDocDown(ev) { if (!menu.contains(ev.target) && !ev.target.closest?.('.col-mb, .col-cols')) closeMenu(); }
  function openMenu(items, anchor, owner) {
    hideTip();
    menu.innerHTML = items.map((it, k) => it === '-' ? '<div class="col-msep"></div>'
      : it.head ? `<div class="col-mh">${esc(it.head)}</div>`
        : `<button class="col-mi" data-k="${k}"${it.off ? ' disabled' : ''}><span class="col-ck">${it.on ? (it.radio ? '•' : '✓') : ''}</span>${esc(it.label)}</button>`).join('');
    menu._items = items;
    menu.hidden = false;
    menuFor = owner;
    const r = root.getBoundingClientRect(), a = anchor.getBoundingClientRect();
    const mw = menu.offsetWidth, mh = menu.offsetHeight;
    let x = a.right - r.left - mw, y = a.bottom - r.top + 3;
    if (x < 6) x = 6;
    if (x + mw > r.width - 6) x = r.width - 6 - mw;
    if (y + mh > r.height - 6) y = Math.max(6, a.top - r.top - mh - 3);
    menu.style.left = x + 'px';
    menu.style.top = y + 'px';
    document.addEventListener('mousedown', onDocDown, true);
  }
  function colMenu(col) {
    const order = shownCols(), at = order.indexOf(col);
    const items = [{ head: T('col.h.' + headKey(col)) }];
    for (const m of sortsOf(col)) items.push({ label: T('col.sort.' + m), on: sortOf(col) === m, radio: true, act: () => { S.setup.sort[col] = m; } });
    items.push({ label: T('col.connFirst'), on: connFirst(col), act: () => { S.setup.conn[col] = !connFirst(col); } });
    if (col === 'modules') {
      items.push('-');
      items.push({ label: T('col.showFolders'), on: !S.setup.files, radio: true, act: () => { if (S.setup.files) { S.setup.files = false; S.sel.delete('modules'); S.rebuildNeeded = true; } } });
      items.push({ label: T('col.showFiles'), on: S.setup.files, radio: true, act: () => { if (!S.setup.files) { S.setup.files = true; S.sel.delete('modules'); S.rebuildNeeded = true; } } });
    }
    items.push('-');
    items.push({ label: T('col.moveLeft'), off: at <= 0, act: () => moveCol(col, order[at - 1], 0) });
    items.push({ label: T('col.moveRight'), off: at >= order.length - 1, act: () => moveCol(col, order[at + 1], 1) });
    items.push({ label: T('col.hide'), off: order.length <= 1, act: () => { S.setup.hidden.push(col); S.sel.delete(col); } });
    C[col].mb.classList.add('col-on');
    openMenu(items, C[col].mb, col);
  }
  function colsMenu() {
    const items = [{ head: T('col.columns') }];
    for (const col of S.setup.order) {
      const on = !S.setup.hidden.includes(col);
      items.push({ label: T('col.l.' + headKey(col)) + (on && S.folded && S.folded.has(col) ? ' · ' + T('col.noRoom') : ''), on, off: on && shownCols().length <= 1, keep: true, act: () => {
        if (on) { S.setup.hidden.push(col); S.sel.delete(col); } else S.setup.hidden = S.setup.hidden.filter((c) => c !== col);
      } });
    }
    items.push('-');
    items.push({ label: T('col.reset'), act: () => { const files = S.setup.files; S.setup = normSetup(null); if (files) S.rebuildNeeded = true; } });
    openMenu(items, colsBtn, '*');
  }
  /** Moves column `col` next to `target`: after it (after = 1) or before it. */
  function moveCol(col, target, after) {
    const o = S.setup.order.filter((c) => c !== col);
    let i = o.indexOf(target);
    if (i < 0) i = o.length; else i += after;
    o.splice(i, 0, col);
    S.setup.order = o;
  }
  function applySetup() {
    saveSetup();
    if (S.rebuildNeeded) { S.rebuildNeeded = false; rebuild(); }
    layout();
    refresh();
  }

  // ---------- events ----------
  const on = (t, ev, fn, o) => { t.addEventListener(ev, fn, o); offs.push(() => t.removeEventListener(ev, fn, o)); };
  const offs = [];

  on(strip, 'click', (ev) => {
    if (drag && drag.moved) return;
    const mb = ev.target.closest('.col-mb');
    if (mb) { const col = mb.closest('.col-col').dataset.c; if (menuFor === col) closeMenu(); else colMenu(col); return; }
    const row = ev.target.closest('.col-row');
    if (!row) return;
    const col = row.dataset.c, e = S.M.facets[col].entries[+row.dataset.i];
    if (e) { hideTip(); pick(col, e, ev.ctrlKey || ev.metaKey); }
  });
  on(strip, 'dblclick', (ev) => {
    const row = ev.target.closest('.col-row.col-ch');
    if (!row) return;
    const e = S.M.facets.changes.entries[+row.dataset.i];
    if (e && e.change.file) { try { studio.open(e.change.file, e.change.line || undefined); } catch (err) { console.error(err); } }
  });
  on(strip, 'mousemove', (ev) => {
    if (drag) return;
    const row = ev.target.closest('.col-row');
    const key = row ? row.dataset.c + '|' + row.dataset.i : null;
    if (key === tipKey) return;
    hideTip();
    tipKey = key;
    if (row) { const cx = ev.clientX, cy = ev.clientY; tipTimer = setTimeout(() => showTip(row.dataset.c, +row.dataset.i, cx, cy), 320); }
  });
  on(strip, 'mouseleave', hideTip);
  on(strip, 'scroll', (ev) => {
    hideTip();
    const body = ev.target.closest && ev.target.closest('.col-body');
    if (body) schedule(body.parentNode.dataset.c);
    else if (ev.target.classList && ev.target.classList.contains('col-slot')) schedule('-'); // lines only
  }, { capture: true, passive: true });
  on(strip, 'wheel', () => { if (!menu.hidden) closeMenu(); }, { passive: true });

  on(statusEl, 'click', (ev) => {
    const b = ev.target.closest('button[data-c]');
    if (!b) return;
    const keys = S.sel.get(b.dataset.c);
    if (keys) { keys.delete(b.dataset.k); if (!keys.size) S.sel.delete(b.dataset.c); refresh(); }
  });
  on(clearBtn, 'click', clearSel);
  on(colsBtn, 'click', () => { if (menuFor === '*') closeMenu(); else colsMenu(); });
  on(menu, 'click', (ev) => {
    const b = ev.target.closest('.col-mi');
    if (!b || b.disabled) return;
    const it = menu._items[+b.dataset.k], owner = menuFor;
    if (!it || !it.act) return;
    it.act();
    closeMenu();
    applySetup();
    if (it.keep && owner === '*') colsMenu();                     // the column list stays open for more toggles
  });

  let qTimer = 0;
  on(search, 'input', () => {
    clearTimeout(qTimer);
    qTimer = setTimeout(() => { S.q = search.value.trim(); for (const col of COLS) C[col].body.scrollTop = 0; refresh(); }, 110);
  });
  on(root, 'keydown', (ev) => {
    if (ev.key !== 'Escape') return;
    if (!menu.hidden) { closeMenu(); return; }
    if (ev.target === search && search.value) { search.value = ''; S.q = ''; refresh(); return; }
    clearSel();
  });

  // Dragging a column header reorders the columns (a marker shows where it lands).
  let drag = null, ins = null;
  on(strip, 'pointerdown', (ev) => {
    if (ev.button !== 0) return;
    const head = ev.target.closest('.col-head');
    if (!head || ev.target.closest('.col-mb')) return;
    drag = { col: head.parentNode.dataset.c, x: ev.clientX, id: ev.pointerId, moved: false, head, to: null };
    try { head.setPointerCapture(ev.pointerId); } catch (_) { /* fine */ }
  });
  on(strip, 'pointermove', (ev) => {
    if (!drag || ev.pointerId !== drag.id) return;
    if (!drag.moved && Math.abs(ev.clientX - drag.x) < 6) return;
    if (!drag.moved) { drag.moved = true; hideTip(); C[drag.col].el.classList.add('col-drag'); ins = document.createElement('div'); ins.className = 'col-ins'; strip.appendChild(ins); }
    // Drop places: before each slot (a stack of short columns is one place) or after the last one.
    const cols = shownCols(), nodeOf = (s) => (s.cols.length > 1 ? C[s.cols[0]].el.parentNode : C[s.cols[0]].el);
    let to = cols.length, gx = 0;
    for (const s of S.slots) {
      const node = nodeOf(s), r = node.getBoundingClientRect();
      if (ev.clientX < r.left + r.width / 2) { to = cols.indexOf(s.cols[0]); gx = node.offsetLeft - 8; break; }
    }
    if (to === cols.length) { const node = nodeOf(S.slots[S.slots.length - 1]); gx = node.offsetLeft + node.offsetWidth + 8; }
    drag.to = to;
    ins.style.left = gx + 'px';
  });
  const endDrag = (ev) => {
    if (!drag || (ev && ev.pointerId !== drag.id)) return;
    const d = drag;
    if (ins) { ins.remove(); ins = null; }
    C[d.col].el.classList.remove('col-drag');
    try { d.head.releasePointerCapture(d.id); } catch (_) { /* fine */ }
    if (d.moved && d.to != null) {
      const cols = shownCols(), target = cols[d.to];
      if (target !== d.col && cols[d.to - 1] !== d.col) {
        if (target) moveCol(d.col, target, 0); else moveCol(d.col, cols[cols.length - 1], 1);
        applySetup();
      }
    }
    setTimeout(() => { if (drag === d) drag = null; }, 0);         // the click after a drag is swallowed
  };
  on(strip, 'pointerup', endDrag);
  on(strip, 'pointercancel', endDrag);

  const ro = new ResizeObserver(() => schedule());
  ro.observe(root);

  // ---------- start ----------
  search.placeholder = T('col.search');
  clearBtn.textContent = T('col.clear');
  colsBtn.textContent = T('col.columns') + ' ▾';
  rebuild();
  layout();
  refresh();

  return {
    update(g) {
      S.g = g || { nodes: [], edges: [] };
      hideTip();
      rebuild();
      layout();                                                    // moves DOM only if the stacking changed
      refresh();
    },
    select(id) {
      const e = S.M && S.M.facets.changes.byKey.get('c:' + id);
      if (!e) return false;
      S.sel = new Map([['changes', new Set([e.key])]]);
      refresh();
      scrollToRow('changes', e.idx);
      schedule('changes');
      return true;
    },
    state() { return { columns: JSON.parse(JSON.stringify(S.setup)) }; },
    destroy() {
      if (raf) cancelAnimationFrame(raf);
      clearTimeout(qTimer);
      hideTip();
      closeMenu();
      ro.disconnect();
      for (const f of offs) f();
      offs.length = 0;
      el.textContent = '';
    },
  };
}
