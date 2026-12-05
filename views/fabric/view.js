// Link fabric: every change is a horizontal row, every link a short vertical segment in its own column joining the two
// rows it links (BioFabric). Rows never overlap and links never cross a row's label, so 250 changes stay readable.
// Canvas 2D, drawn only on a change or an interaction (no loop). Contract: views/VIEWS.md.
import { buildFabric, GAP_ROOT, GAP_NEST, KINDS, baseOf } from './fabric-layout.js';

const KIND_COLOR = { calls: '#9b8cff', field: '#3fd6ea', event: '#ffb547', inspector: '#ff74b8' };
const KIND_CSS = { calls: 'solid', field: 'dotted', event: 'dashed', inspector: 'double' };
const HEAD = 46, ZONE_H = 20, FOOT = 28, IND = 12;
const SX_MAX = 40, SY_MAX = 34, S_MIN = 0.6;
const LABEL_SY = 10;     // rows carry their labels from this row height (px)

const CSS = `
.fb-root{position:absolute;inset:0;overflow:hidden;outline:none;user-select:none;-webkit-user-select:none;
  font:var(--font-size,13px) var(--font-ui,system-ui,sans-serif);color:var(--view-text);contain:strict}
.fb-root.fb-drag{cursor:grabbing}.fb-root.fb-hot{cursor:pointer}
.fb-cv{position:absolute;inset:0;width:100%;height:100%;display:block}
.fb-head{position:absolute;left:16px;top:12px;right:56px;pointer-events:none;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.fb-title{font-size:15px;font-weight:700;color:var(--view-title,var(--view-text))}
.fb-sub{margin-left:12px;font-size:11.5px;color:var(--view-sub)}
.fb-tools{position:absolute;right:10px;top:9px;display:flex;gap:6px}
.fb-tools button{width:28px;height:28px;padding:0;border-radius:7px;border:1px solid var(--view-btn-border,rgba(128,128,128,.4));
  background:var(--view-btn-bg,transparent);color:var(--view-btn-text,var(--view-text));font:15px/1 var(--font-ui,sans-serif);cursor:pointer}
.fb-tools button:hover{border-color:var(--accent)}
.fb-legend{position:absolute;left:14px;right:14px;bottom:0;height:${FOOT}px;display:flex;flex-wrap:wrap;align-items:center;column-gap:14px;
  font-size:11px;color:var(--view-sub);pointer-events:none;white-space:nowrap;overflow:hidden;line-height:${FOOT}px}
.fb-legend .k{display:inline-block;width:18px;height:0;margin-right:6px;vertical-align:middle;border-top-width:2px}
.fb-legend .k.double{border-top-width:4px}
.fb-legend .s{display:inline-block;width:4px;height:11px;border-radius:1px;margin-right:5px;vertical-align:middle}
.fb-legend .h{margin-left:auto;opacity:.75}
.fb-tip{position:absolute;z-index:2;display:none;pointer-events:none;max-width:360px;padding:8px 11px;border-radius:9px;
  background:var(--view-pop-bg,rgba(16,20,28,.97));border:1px solid var(--view-btn-border,rgba(128,128,128,.4));color:var(--view-text);
  box-shadow:0 8px 26px rgba(0,0,0,.3);font-size:12px;line-height:1.4}
.fb-tip .t{font-weight:700;color:var(--view-title,var(--view-text))}
.fb-tip .f{font-family:var(--font-mono,monospace);font-size:11px;color:var(--view-card-file,var(--view-sub));margin-top:2px;word-break:break-all}
.fb-tip .w{margin-top:5px;color:var(--view-card-why,var(--view-text))}
.fb-tip .c{margin-top:6px;display:flex;flex-wrap:wrap;gap:4px}
.fb-tip .c span{font-size:10.5px;padding:0 6px;border-radius:8px;border:1px solid;line-height:16px}
.fb-tip .d{margin-top:5px;font-size:10.5px;color:var(--view-sub)}
.fb-tip .k{display:inline-block;width:16px;height:0;border-top-width:2px;margin-right:6px;vertical-align:middle}
.fb-note{position:absolute;right:18px;max-width:260px;font-size:12px;line-height:1.5;color:var(--view-sub);pointer-events:none;display:none}
.fb-empty{position:absolute;inset:0;display:none;place-items:center;color:var(--view-sub);font-size:13px;pointer-events:none}
`;

// ---------- colors ----------
const probe = document.createElement('canvas').getContext('2d');
function rgb(str, fb = '#888888') {
  probe.fillStyle = fb;
  if (str) probe.fillStyle = str;
  const v = probe.fillStyle;
  if (v[0] === '#') return [parseInt(v.slice(1, 3), 16), parseInt(v.slice(3, 5), 16), parseInt(v.slice(5, 7), 16)];
  const m = v.match(/[\d.]+/g) || [128, 128, 128];
  return [+m[0], +m[1], +m[2]];
}
const mix = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const css = (c, a = 1) => `rgba(${c[0] | 0},${c[1] | 0},${c[2] | 0},${a})`;
const lum = (c) => (0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]) / 255;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const WHITE = [255, 255, 255], BLACK = [0, 0, 0];

function node(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  return e;
}

export function render(el, graph, studio) {
  let dead = false;

  // ---- strings: studio.t looks the keys up in this folder's strings.json ----
  const t = (key, vars) => {
    try { const s = studio && typeof studio.t === 'function' ? studio.t(key, vars) : key; return s == null ? key : String(s); } catch { return key; }
  };

  // ---- DOM ----
  el.classList.add('fb-root');
  el.tabIndex = 0;
  const style = node('style'); style.textContent = CSS;
  const cv = node('canvas', 'fb-cv');
  const ctx = cv.getContext('2d');
  const head = node('div', 'fb-head'), title = node('span', 'fb-title'), sub = node('span', 'fb-sub');
  head.append(title, sub);
  const tools = node('div', 'fb-tools'), fitBtn = node('button', '', '⤢');
  tools.append(fitBtn);
  const legend = node('div', 'fb-legend'), tip = node('div', 'fb-tip'), note = node('div', 'fb-note'), empty = node('div', 'fb-empty');
  el.append(style, cv, head, tools, legend, note, empty, tip);

  // ---- theme ----
  let T;
  function readTheme(vars) {
    const cs = getComputedStyle(el);
    const v = (n) => cs.getPropertyValue(n).trim() || (vars && vars[n]) || '';
    const bg = rgb(v('--view-bg-solid'), '#0b1016');
    const light = lum(bg) > 0.55;
    const text = rgb(v('--view-text'), light ? '#1d2533' : '#e4eef1');
    const accent = rgb(v('--accent'), '#5aa9ff');
    const st = {
      new: rgb(v('--view-st-new'), light ? '#1f9d48' : '#3fcf6e'),
      mod: rgb(v('--view-st-mod'), light ? '#c08d00' : '#f2c230'),
      del: rgb(v('--view-st-del'), light ? '#d0312d' : '#f2554f'),
    };
    st.code = mix(text, bg, 0.45); st.plan = accent; st.past = mix(st.mod, bg, 0.5);
    T = {
      light, bg, text, accent, st,
      title: rgb(v('--view-title'), light ? '#111827' : '#ffffff'),
      sub: rgb(v('--view-sub'), light ? '#566275' : '#a3adb1'),
      font: v('--font-ui') || 'system-ui, sans-serif',
      mono: v('--font-mono') || 'Consolas, monospace',
      kind: Object.fromEntries(KINDS.map((k) => [k, light ? mix(rgb(KIND_COLOR[k]), BLACK, 0.3) : rgb(KIND_COLOR[k])])),
    };
  }
  readTheme();

  // ---- data ----
  let G = graph || { nodes: [], edges: [] };
  let F = buildFabric(G);
  const flash = new Map(); // row id -> t0 (new rows after update)

  // ---- screen layout and camera ----
  let W = 0, H = 0, dpr = 1, Lw = 240, mL = 252, top = HEAD + ZONE_H, bottom = 400;
  let cam = { sx: 10, sy: 14, tx: 0, ty: 0 }, fitted = false, userCam = false; // userCam: moved or zoomed by hand
  function frameDims() {
    const noLinks = !F.links.length;
    Lw = noLinks ? clamp(W * 0.68, 200, 640) : clamp(W * 0.3, 170, 340);
    mL = Lw + 14;
    top = HEAD + (noLinks ? 2 : ZONE_H);
    bottom = H - FOOT;
    note.style.top = (top + 6) + 'px';
  }
  const rowY = (r) => top + cam.ty + (r.y + 0.5) * cam.sy;
  const colX = (l) => mL + cam.tx + (l.x + 0.5) * cam.sx;
  function fit() {
    frameDims();
    const ah = bottom - top - 10, aw = W - mL - 18;
    // Everything in view; a sheet without links is a plain list: rows big enough to read, it scrolls.
    cam.sy = F.links.length ? clamp(ah / Math.max(1, F.height), S_MIN, 22) : clamp(ah / Math.max(1, F.height), 15, 22);
    cam.sx = F.width ? clamp(aw / F.width, S_MIN, 24) : 10;
    cam.tx = 0; cam.ty = 4;
    fitted = W > 0 && H > 0;
    userCam = false;
  }
  function clampCam() {
    const cw = F.width * cam.sx, ch = F.height * cam.sy, aw = W - mL, ah = bottom - top;
    cam.tx = clamp(cam.tx, Math.min(0, aw - cw - 30), 30);
    cam.ty = clamp(cam.ty, Math.min(0, ah - ch - 30), 30);
  }

  // ---- interaction state ----
  let hover = null, selectedId = null;
  const selectedRow = () => (selectedId != null ? F.rowOf.get(selectedId) || null : null);
  function focusOf(h) {
    if (!h) return null;
    if (h.link) return { rows: new Set([h.link.from, h.link.to]), links: new Set([h.link]), main: null, link: h.link };
    const r = h.row, rows = new Set([r]), links = new Set(r.edges);
    for (const l of r.edges) { rows.add(l.from); rows.add(l.to); }
    return { rows, links, main: r, link: null };
  }

  // ---- drawing (on demand) ----
  let raf = 0;
  function invalidate() { if (!raf && !dead) raf = requestAnimationFrame(frame); }
  function frame(now) {
    raf = 0;
    paint(now);
    if (flash.size) invalidate();
  }
  /** Draws right now (first show, resize, update): the panel never waits for the next frame to show something. */
  function paint(now) {
    if (dead || !W || !H) return;
    try { draw(now || performance.now()); } catch (e) { console.error('[fabric] draw', e && e.stack || e); }
  }

  const truncCache = new Map();
  function fitText(text, maxW) {
    if (maxW <= 8) return '';
    const key = ctx.font + '\u0000' + maxW + '\u0000' + text;
    let s = truncCache.get(key);
    if (s !== undefined) return s;
    if (ctx.measureText(text).width <= maxW) s = text;
    else {
      let lo = 0, hi = text.length;
      while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (ctx.measureText(text.slice(0, mid) + '…').width <= maxW) lo = mid; else hi = mid - 1; }
      s = lo ? text.slice(0, lo) + '…' : '';
    }
    if (truncCache.size > 4000) truncCache.clear();
    truncCache.set(key, s);
    return s;
  }

  function stateColor(r) {
    if (r.status === 'code') return T.st.code;
    if (r.status === 'proposed') return T.st.plan;
    if (r.status === 'past') return T.st.past;
    return T.st[r.state] || T.st.mod;
  }

  function draw(now) {
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, cv.width, cv.height);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    if (!F.rows.length) return;
    const focus = focusOf(hover) || focusOf(selectedRow() ? { row: selectedRow() } : null);
    const { sx, sy } = cam;
    const labels = sy >= LABEL_SY;
    const rows = F.rows;
    // Visible row range (rows are sorted by y).
    const wy0 = -cam.ty / sy - 1, wy1 = (bottom - top - cam.ty) / sy + 1;
    let i0 = 0, i1 = rows.length;
    { let lo = 0, hi = rows.length; while (lo < hi) { const m = (lo + hi) >> 1; if (rows[m].y < wy0) lo = m + 1; else hi = m; } i0 = lo; }
    { let lo = i0, hi = rows.length; while (lo < hi) { const m = (lo + hi) >> 1; if (rows[m].y <= wy1) lo = m + 1; else hi = m; } i1 = lo; }

    ctx.save();
    ctx.beginPath(); ctx.rect(0, top, W, bottom - top); ctx.clip();

    // Bands: a tint across the whole width and a bar of the group color at the left.
    for (const b of F.bands) {
      const y0 = top + cam.ty + (b.y0 + 0.35) * sy, y1 = top + cam.ty + (b.y1 + 0.15) * sy;
      if (y1 < top || y0 > bottom) continue;
      const col = rgb(b.color), x0 = b.level * IND;
      ctx.fillStyle = css(col, (T.light ? 0.075 : 0.06) * (b.group ? 1 : 0.7));
      ctx.fillRect(x0, y0, W - x0, y1 - y0);
      ctx.fillStyle = css(col, b.group ? 0.85 : 0.5);
      ctx.fillRect(x0, y0, 2.5, y1 - y0);
    }

    // Zone of links between groups: a faint shade and a dashed border.
    const z1 = F.zones.find((z) => z.zone === 1);
    if (z1 && F.zones.length > 1) {
      const x0 = mL + cam.tx + (z1.x0 - F.zones[0].x1 > 0 ? (z1.x0 - 1.5) : z1.x0) * sx;
      const xa = Math.max(mL, x0), xb = mL + cam.tx + z1.x1 * sx + sx * 0.5;
      if (xb > xa) {
        ctx.fillStyle = css(T.text, T.light ? 0.035 : 0.03);
        ctx.fillRect(xa, top, xb - xa, bottom - top);
        if (x0 >= mL) {
          ctx.setLineDash([3, 4]); ctx.lineWidth = 1; ctx.strokeStyle = css(T.text, 0.18);
          ctx.beginPath(); ctx.moveTo(x0 + 0.5, top); ctx.lineTo(x0 + 0.5, bottom); ctx.stroke(); ctx.setLineDash([]);
        }
      }
    }

    // Highlighted rows: a band of light across the width.
    const nowMs = now || performance.now();
    for (let i = i0; i < i1; i++) {
      const r = rows[i], y = rowY(r);
      let a = 0;
      if (focus && focus.rows.has(r)) a = focus.main === r ? 0.17 : 0.08;
      if (r.id === selectedId) a = Math.max(a, 0.2);
      const f0 = flash.get(r.id);
      if (f0 !== undefined) {
        const k = (nowMs - f0) / 1400;
        if (k >= 1) flash.delete(r.id); else a = Math.max(a, 0.32 * (1 - k));
      }
      if (a > 0) { ctx.fillStyle = css(T.accent, a); ctx.fillRect(0, y - sy / 2, W, sy); }
    }
    if (selectedRow() && rows.indexOf(selectedRow()) >= 0) {
      const r = selectedRow(), y = rowY(r);
      ctx.strokeStyle = css(T.accent, 0.8); ctx.lineWidth = 1;
      ctx.strokeRect(0.5, y - sy / 2 + 0.5, W - 1, Math.max(1, sy - 1));
    }

    // ---- the fabric (clipped to the right of the labels) ----
    ctx.save();
    ctx.beginPath(); ctx.rect(mL - 4, top, W - mL + 4, bottom - top); ctx.clip();
    const pad = Math.min(4, sx * 0.4);
    const lineN = new Path2D(), lineF = new Path2D();
    for (let i = i0; i < i1; i++) {
      const r = rows[i];
      if (!(r.x1 >= r.x0)) continue;
      const y = Math.round(rowY(r)) + 0.5;
      const xa = mL + cam.tx + (r.x0 + 0.5) * sx - pad, xb = mL + cam.tx + (r.x1 + 0.5) * sx + pad;
      if (xb < mL || xa > W) continue;
      const p = focus && focus.rows.has(r) ? lineF : lineN;
      p.moveTo(xa, y); p.lineTo(xb, y);
    }
    ctx.lineWidth = sy >= 5 ? 1.2 : 1;
    ctx.strokeStyle = css(T.text, focus ? 0.13 : (T.light ? 0.42 : 0.36));
    ctx.stroke(lineN);
    ctx.lineWidth = sy >= 5 ? 1.8 : 1.3;
    ctx.strokeStyle = css(T.text, 0.85);
    ctx.stroke(lineF);

    // Links: one vertical segment per column, end dots on both rows (ring = from, dot = to).
    const r0 = clamp(Math.min(sx, sy) * 0.3, 1.2, 3.6);
    const yTop = top - 4, yBot = bottom + 4;
    const drawLink = (l, hot, dim) => {
      const x = Math.round(colX(l)) + 0.5;
      if (x < mL - 6 || x > W + 6) return;
      const ya = rowY(l.top), yb = rowY(l.bot);
      if (yb < yTop || ya > yBot) return;
      const c = T.kind[l.kind];
      const alpha = dim ? 0.12 : hot ? 1 : 0.88;
      const w = (hot ? 2 : 1.4) + Math.min(1.6, (l.count - 1) * 0.5);
      ctx.strokeStyle = css(c, alpha);
      ctx.lineCap = l.kind === 'field' ? 'round' : 'butt';
      if (l.kind === 'inspector') {
        const o = Math.max(1, w * 0.75);
        ctx.lineWidth = Math.max(0.9, w * 0.6);
        ctx.setLineDash([]);
        ctx.beginPath(); ctx.moveTo(x - o, ya); ctx.lineTo(x - o, yb); ctx.moveTo(x + o, ya); ctx.lineTo(x + o, yb); ctx.stroke();
      } else {
        ctx.lineWidth = w;
        ctx.setLineDash(l.kind === 'field' ? [0.01, w * 2.4] : l.kind === 'event' ? [w * 3.2, w * 2.2] : []);
        ctx.beginPath(); ctx.moveTo(x, ya); ctx.lineTo(x, yb); ctx.stroke();
      }
      ctx.setLineDash([]);
      const rr = hot ? r0 * 1.25 : r0;
      const yf = l.from === l.top ? ya : yb, yt = l.from === l.top ? yb : ya;
      ctx.fillStyle = css(T.light ? WHITE : mix(T.bg, BLACK, 0.2), dim ? 0.3 : 1);
      ctx.beginPath(); ctx.arc(x, yf, rr, 0, Math.PI * 2); ctx.fill();
      ctx.lineWidth = Math.max(1, rr * 0.55);
      ctx.strokeStyle = css(c, alpha);
      ctx.stroke();
      ctx.fillStyle = css(c, alpha);
      ctx.beginPath(); ctx.arc(x, yt, rr, 0, Math.PI * 2); ctx.fill();
    };
    // Only the columns in view (they are sorted by x).
    const links = F.links;
    let c0 = 0;
    { const wx = (mL - 8 - mL - cam.tx) / sx - 1; let lo = 0, hi = links.length; while (lo < hi) { const m = (lo + hi) >> 1; if (links[m].x < wx) lo = m + 1; else hi = m; } c0 = lo; }
    const wxEnd = (W + 8 - mL - cam.tx) / sx + 1;
    const hot = [];
    for (let i = c0; i < links.length && links[i].x <= wxEnd; i++) {
      const l = links[i];
      if (focus && focus.links.has(l)) { hot.push(l); continue; }
      drawLink(l, false, !!focus);
    }
    for (const l of hot) drawLink(l, true, false);
    ctx.restore();

    // ---- labels column ----
    ctx.save();
    ctx.beginPath(); ctx.rect(0, top, Lw, bottom - top); ctx.clip();
    ctx.textBaseline = 'middle';
    // Gutter: file state, then the first mark.
    const gh = Math.max(1, Math.min(sy - (sy > 4 ? 1.5 : 0), sy * 0.78));
    for (let i = i0; i < i1; i++) {
      const r = rows[i], y = rowY(r), x = r.band.level * IND + 7;
      const dim = focus && !focus.rows.has(r);
      ctx.fillStyle = css(stateColor(r), dim ? 0.35 : 1);
      ctx.fillRect(x, y - gh / 2, 3, gh);
      if (r.mark) { ctx.fillStyle = css(rgb(r.mark), dim ? 0.35 : 1); ctx.fillRect(x + 4.5, y - gh / 2, 3, gh); }
    }
    if (labels) {
      const fs = clamp(sy * 0.64, 9.5, 13), ffs = Math.max(8.5, fs - 1.5);
      for (let i = i0; i < i1; i++) {
        const r = rows[i], y = rowY(r), x = r.band.level * IND + 17;
        const dim = focus && !focus.rows.has(r), strong = focus && focus.main === r;
        ctx.font = `${strong ? 700 : 500} ${fs}px ${T.font}`;
        const lab = fitText(r.label, Lw - x - 8);
        ctx.fillStyle = css(T.text, dim ? 0.35 : 1);
        ctx.fillText(lab, x, y);
        const lw = ctx.measureText(lab).width;
        const loc = r.file ? baseOf(r.file) + (r.line ? ':' + r.line : '') : '';
        if (loc && lab === r.label) {
          ctx.font = `${ffs}px ${T.mono}`;
          const s = fitText(loc, Lw - x - lw - 18);
          if (s) { ctx.fillStyle = css(T.sub, dim ? 0.3 : 0.8); ctx.fillText(s, x + lw + 8, y + 0.5); }
        }
        if (r.deg && sy >= 13) {
          // Link count at the right edge of the labels.
          ctx.font = `600 ${ffs}px ${T.font}`;
          ctx.textAlign = 'right';
          ctx.fillStyle = css(T.sub, dim ? 0.3 : 0.7);
          ctx.fillText(String(r.deg), Lw - 2, y);
          ctx.textAlign = 'left';
        }
      }
    }
    // Band names: a header line when there is room, else one summary per band at its middle.
    let lastBottom = -Infinity;
    for (const b of F.bands) {
      const gap = b.level ? GAP_NEST : GAP_ROOT;
      const x = b.level * IND + 7, col = rgb(b.color);
      const nameCol = T.light ? css(mix(col, BLACK, 0.45)) : css(mix(col, WHITE, 0.45));
      const typeTxt = (b.group ? [b.type, b.note] : [t('fabric.folder')]).filter(Boolean).join(' · ').toUpperCase();
      const count = b.rows.length;
      let y, fs;
      const headerMode = labels && gap * sy >= 13;
      if (headerMode) {
        fs = clamp(gap * sy * 0.66, 9.5, b.level ? 11.5 : 12.5);
        y = top + cam.ty + b.yRows * sy - Math.max(fs * 0.62, gap * sy * 0.42);
      } else {
        const ownTop = top + cam.ty + b.y0 * sy, ownBot = top + cam.ty + (b.yRows + count) * sy;
        const fullBot = top + cam.ty + b.y1 * sy;
        fs = b.level ? 10.5 : 11.5;
        if (ownBot - ownTop >= 13) y = (Math.max(ownTop, top) + Math.min(ownBot, bottom)) / 2;
        else if (fullBot - ownTop >= 26) y = ownTop + 7;
        else continue;
      }
      if (y < top - 10 || y > bottom + 10 || y - fs / 2 < lastBottom + 1) continue;
      lastBottom = y + fs / 2;
      // A summary sits beside the gutters of its nested bands' rows, not on them.
      let xx = x + 10 + (!headerMode && F.bands.some((z) => z.parent === b) ? IND : 0);
      if (typeTxt) {
        ctx.font = `700 ${Math.max(8.5, fs - 3.5)}px ${T.font}`;
        const s = fitText(typeTxt, Math.min(110, Lw * 0.3));
        ctx.fillStyle = css(col, 0.85);
        ctx.fillText(s, xx, y + 0.5);
        xx += ctx.measureText(s).width + 7;
      }
      ctx.font = `700 ${fs}px ${T.font}`;
      const cnt = String(count || '');
      const name = fitText(b.label, Lw - xx - 30);
      ctx.fillStyle = nameCol;
      ctx.fillText(name, xx, y);
      if (cnt) {
        const nw = ctx.measureText(name).width;
        ctx.font = `500 ${fs - 1.5}px ${T.font}`;
        ctx.fillStyle = css(T.sub, 0.75);
        ctx.fillText(cnt, xx + nw + 6, y);
      }
    }
    ctx.restore();
    ctx.restore();

    // ---- zone captions above the fabric ----
    if (F.zones.length) {
      ctx.save();
      ctx.beginPath(); ctx.rect(mL - 4, HEAD - 2, W - mL + 4, ZONE_H + 2); ctx.clip();
      ctx.font = `600 10.5px ${T.font}`;
      ctx.textBaseline = 'middle';
      ctx.textAlign = 'center';
      const y = HEAD + ZONE_H / 2 - 1;
      for (const z of F.zones) {
        const xa = mL + cam.tx + z.x0 * sx, xb = mL + cam.tx + z.x1 * sx;
        // A narrow zone lends its caption the gap next to it.
        const room = z.zone === 0 ? (F.zones.length > 1 ? (F.zones[1].x0 - z.x1) * sx : W) : 0;
        const va = Math.max(xa, mL), vb = Math.min(xb, W - 4);
        const txt0 = (z.zone ? t('fabric.between') : t('fabric.inside')).toUpperCase();
        const need = ctx.measureText(txt0).width + 8;
        if (vb - va >= need) { ctx.fillStyle = css(T.sub, 0.85); ctx.fillText(txt0, (va + vb) / 2, y); }
        else if (vb + room - va >= need && xa >= mL) { ctx.textAlign = 'left'; ctx.fillStyle = css(T.sub, 0.85); ctx.fillText(txt0, va + 2, y); ctx.textAlign = 'center'; }
        ctx.strokeStyle = css(T.sub, 0.3); ctx.lineWidth = 1;
        ctx.beginPath(); ctx.moveTo(xa + 2, y + 8.5); ctx.lineTo(xb - 2, y + 8.5); ctx.stroke();
      }
      ctx.restore();
    }
  }

  // ---- header, legend, notes ----
  function chrome() {
    title.textContent = (G && G.title) || t('fabric.name');
    sub.textContent = F.rows.length ? t('fabric.stats', { changes: F.counts.changes, links: F.counts.links, groups: F.counts.groups }) : '';
    fitBtn.title = t('fabric.fit');
    legend.textContent = '';
    if (F.rows.length) {
      const present = new Set(F.links.map((l) => l.kind));
      for (const k of KINDS) {
        if (present.size && !present.has(k)) continue;
        const it = node('span');
        const sw = node('i', 'k' + (k === 'inspector' ? ' double' : ''));
        sw.style.borderTopStyle = KIND_CSS[k];
        sw.style.borderTopColor = css(T.kind[k]);
        it.append(sw, document.createTextNode(t('fabric.' + k)));
        legend.append(it);
      }
      if (F.links.length) legend.append(node('span', '', t('fabric.ends')));
      for (const s of ['new', 'mod', 'del']) {
        const it = node('span'), sw = node('i', 's');
        sw.style.background = css(T.st[s]);
        it.append(sw, document.createTextNode(t('fabric.' + s)));
        legend.append(it);
      }
      legend.append(node('span', 'h', t('fabric.hint')));
    }
    note.textContent = t('fabric.noLinks');
    note.style.display = F.rows.length && !F.links.length ? 'block' : 'none';
    empty.textContent = t('fabric.empty');
    empty.style.display = F.rows.length ? 'none' : 'grid';
    tools.style.display = F.rows.length ? 'flex' : 'none';
  }

  // ---- tooltip ----
  function chip(text, color) {
    const s = node('span', '', text);
    s.style.borderColor = css(color, 0.7);
    s.style.color = T.light ? css(mix(color, BLACK, 0.25)) : css(mix(color, WHITE, 0.25));
    return s;
  }
  function showTip(h, mx, my) {
    if (!h) { tip.style.display = 'none'; return; }
    tip.textContent = '';
    if (h.row) {
      const r = h.row;
      tip.append(node('div', 't', r.label));
      if (r.file) tip.append(node('div', 'f', r.file + (r.line ? ':' + r.line : '')));
      if (r.why) tip.append(node('div', 'w', r.why));
      const c = node('div', 'c');
      const stKey = r.status === 'proposed' ? 'plan' : r.status === 'code' ? 'code' : r.status === 'past' ? 'past' : r.state;
      c.append(chip(t('fabric.' + stKey), stateColor(r)));
      for (const m of r.marks) {
        const mk = (G.marks || []).find((x) => x && x.name === m);
        c.append(chip(m, rgb(mk && mk.color, '#999999')));
      }
      if (r.deg) c.append(chip(t('fabric.links', { n: r.deg }), T.sub));
      tip.append(c);
      tip.append(node('div', 'd', t('fabric.tipRow')));
    } else if (h.link) {
      const l = h.link;
      const head1 = node('div', 't');
      const sw = node('i', 'k');
      sw.style.borderTopStyle = KIND_CSS[l.kind];
      sw.style.borderTopColor = css(T.kind[l.kind]);
      if (l.kind === 'inspector') sw.style.borderTopWidth = '4px';
      const kindTxt = l.labels.length ? l.labels.join(' · ') : l.via ? t('fabric.via', { name: l.via }) : t('fabric.' + l.kind);
      head1.append(sw, document.createTextNode(kindTxt + (l.count > 1 ? '  ' + t('fabric.count', { n: l.count }) : '')));
      tip.append(head1);
      tip.append(node('div', 'w', l.from.label + '  →  ' + l.to.label));
      tip.append(node('div', 'f', baseOf(l.from.file) + '  →  ' + baseOf(l.to.file)));
    }
    tip.style.display = 'block';
    const tw = tip.offsetWidth, th = tip.offsetHeight;
    let x = mx + 14, y = my + 16;
    if (x + tw > W - 6) x = Math.max(6, mx - tw - 12);
    if (y + th > H - 6) y = Math.max(6, my - th - 12);
    tip.style.left = x + 'px';
    tip.style.top = y + 'px';
  }

  // ---- hit test ----
  function hitAt(mx, my) {
    if (!F.rows.length || my < top || my > bottom) return null;
    const wy = (my - top - cam.ty) / cam.sy;
    const rows = F.rows;
    let lo = 0, hi = rows.length - 1, row = null;
    while (lo <= hi) { const m = (lo + hi) >> 1; if (rows[m].y > wy) hi = m - 1; else if (rows[m].y + 1 <= wy) lo = m + 1; else { row = rows[m]; break; } }
    if (mx >= mL && F.links.length) {
      const links = F.links, wx = (mx - mL - cam.tx) / cam.sx - 0.5;
      let a = 0, b = links.length - 1;
      while (a < b) { const m = (a + b) >> 1; if (links[m].x < wx) a = m + 1; else b = m; }
      const tol = Math.max(3.5, cam.sx * 0.45);
      let best = null, bd = Infinity;
      for (let i = Math.max(0, a - 1); i <= Math.min(links.length - 1, a + 1); i++) {
        const l = links[i], d = Math.abs(colX(l) - mx);
        if (d > tol || d >= bd) continue;
        if (my < rowY(l.top) - 4 || my > rowY(l.bot) + 4) continue;
        best = l; bd = d;
      }
      // On a row with the cursor right on its dot, the row wins: its whole neighborhood is the more useful answer.
      if (best && !(row && (row === best.top || row === best.bot) && Math.abs(rowY(row) - my) < 2.5 && cam.sy > 8)) return { link: best };
    }
    return row ? { row } : null;
  }
  const sameHit = (a, b) => (a && b ? a.row === b.row && a.link === b.link : a === b);

  // ---- events ----
  let drag = null;
  function onDown(e) {
    if (e.button !== 0) return;
    el.focus({ preventScroll: true });
    drag = { x: e.clientX, y: e.clientY, tx: cam.tx, ty: cam.ty, moved: false };
    try { cv.setPointerCapture(e.pointerId); } catch { /* not capturable */ }
  }
  function local(e) { const r = el.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; }
  function onMove(e) {
    const [mx, my] = local(e);
    if (drag) {
      const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
      if (!drag.moved && Math.hypot(dx, dy) > 3) { drag.moved = true; el.classList.add('fb-drag'); hover = null; showTip(null); }
      if (drag.moved) { cam.tx = drag.tx + dx; cam.ty = drag.ty + dy; userCam = true; clampCam(); invalidate(); }
      return;
    }
    const h = hitAt(mx, my);
    el.classList.toggle('fb-hot', !!h);
    if (!sameHit(h, hover)) { hover = h; invalidate(); }
    showTip(h, mx, my);
  }
  function onUp(e) {
    if (!drag) return;
    const d = drag; drag = null;
    el.classList.remove('fb-drag');
    try { cv.releasePointerCapture(e.pointerId); } catch { /* released */ }
    if (d.moved) return;
    const [mx, my] = local(e);
    const h = hitAt(mx, my);
    const r = h ? (h.row || h.link.from) : null;
    selectedId = r ? r.id : null;
    if (r) { try { studio.select(r.id); } catch (err) { console.error(err); } }
    invalidate();
  }
  function onDbl(e) {
    const [mx, my] = local(e);
    const h = hitAt(mx, my);
    if (h && h.row) { try { studio.open(h.row.file, h.row.line || undefined); } catch (err) { console.error(err); } return; }
    if (!h) { fit(); invalidate(); }
  }
  function zoomAt(mx, my, f) {
    const nsx = clamp(cam.sx * f, S_MIN, SX_MAX), nsy = clamp(cam.sy * f, S_MIN, SY_MAX);
    const ax = Math.max(0, mx - mL), ay = my - top;
    cam.tx = ax - (ax - cam.tx) * (nsx / cam.sx);
    cam.ty = ay - (ay - cam.ty) * (nsy / cam.sy);
    cam.sx = nsx; cam.sy = nsy;
    userCam = true;
    clampCam();
    invalidate();
  }
  function onWheel(e) {
    e.preventDefault();
    const [mx, my] = local(e);
    if (e.shiftKey) { cam.tx -= e.deltaY || e.deltaX; userCam = true; clampCam(); invalidate(); return; }
    const dy = e.deltaMode === 1 ? e.deltaY * 33 : e.deltaY;
    zoomAt(mx, my, Math.exp(-clamp(dy, -300, 300) * 0.0018));
    hover = hitAt(mx, my);
    showTip(hover, mx, my);
  }
  function onLeave() { if (!drag) { hover = null; showTip(null); el.classList.remove('fb-hot'); invalidate(); } }
  function onKey(e) {
    if (e.code === 'KeyF' || e.code === 'Digit0' || e.code === 'Home') { fit(); invalidate(); e.preventDefault(); }
    else if (e.code === 'Escape') { selectedId = null; invalidate(); }
    else if (e.code === 'Equal' || e.code === 'NumpadAdd') { zoomAt(mL + (W - mL) / 2, (top + bottom) / 2, 1.25); e.preventDefault(); }
    else if (e.code === 'Minus' || e.code === 'NumpadSubtract') { zoomAt(mL + (W - mL) / 2, (top + bottom) / 2, 0.8); e.preventDefault(); }
  }
  cv.addEventListener('pointerdown', onDown);
  cv.addEventListener('pointermove', onMove);
  cv.addEventListener('pointerup', onUp);
  cv.addEventListener('pointercancel', onUp);
  cv.addEventListener('pointerleave', onLeave);
  cv.addEventListener('dblclick', onDbl);
  cv.addEventListener('wheel', onWheel, { passive: false });
  el.addEventListener('keydown', onKey);
  fitBtn.addEventListener('click', () => { fit(); invalidate(); });

  // ---- size ----
  function resize() {
    const r = el.getBoundingClientRect();
    const w = Math.round(r.width), h = Math.round(r.height);
    if (!w || !h) return; // hidden: nothing to do until shown
    dpr = window.devicePixelRatio || 1;
    if (w !== W || h !== H || cv.width !== Math.round(w * dpr)) {
      W = w; H = h;
      cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr);
      if (!fitted || !userCam) fit(); else { frameDims(); clampCam(); }
      paint();
    }
  }
  const ro = new ResizeObserver(resize);
  ro.observe(el);
  chrome();
  resize();

  return {
    update(g) {
      const before = new Set(F.rows.map((r) => r.id));
      const wasEmpty = !F.rows.length;
      G = g || { nodes: [], edges: [] };
      F = buildFabric(G);
      if (hover) hover = null;
      showTip(null);
      const now = performance.now();
      if (!wasEmpty) for (const r of F.rows) if (!before.has(r.id)) flash.set(r.id, now);
      if (wasEmpty || !fitted || !userCam) fit(); else { frameDims(); clampCam(); }
      chrome();
      paint();
      if (flash.size) invalidate();
    },
    select(id) { selectedId = id; invalidate(); },
    reveal(file) {
      const norm = (s) => String(s || '').replace(/\\/g, '/').toLowerCase();
      const f = norm(file);
      const r = F.rows.find((x) => { const a = norm(x.file); return a && (a === f || a.endsWith('/' + f) || f.endsWith('/' + a)); });
      if (!r) return false;
      selectedId = r.id;
      const y = rowY(r);
      if (y < top + 20 || y > bottom - 20) { cam.ty += (top + bottom) / 2 - y; userCam = true; clampCam(); }
      invalidate();
      return true;
    },
    theme(vars) { readTheme(vars); chrome(); invalidate(); },
    state() { return { sx: cam.sx, sy: cam.sy, tx: cam.tx, ty: cam.ty }; },
    destroy() {
      dead = true;
      if (raf) cancelAnimationFrame(raf);
      raf = 0;
      ro.disconnect();
      el.removeEventListener('keydown', onKey);
      el.textContent = '';
      el.classList.remove('fb-root', 'fb-drag', 'fb-hot');
      el.removeAttribute('tabindex');
    },
  };
}
