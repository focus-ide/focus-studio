/* Focus · вид «Холст» — сторона окна. Классический скрипт: кладёт render в globalThis.FocusCanvas
   (view.js — ES-модуль по контракту плагинов — его импортирует).
   Код Claude исполняется не здесь, а в sandbox.html: iframe sandbox="allow-scripts", без файлов и сети, связь — postMessage.
   Песочница сама файлов не грузит: помощники (sandbox.js), Prism и three.js лежат здесь как функции (globalThis.FocusCanvasSrc),
   их текст уходит в iframe сообщением 'boot' / 'lib'.

   Данные приходят по каналу show_graph ("graph"):
     graph.canvas = { req, mode: "2d"|"3d", code, title?, port?, tab?, sentAt? } — рисунок от canvas_draw;
     без canvas — обычный граф nodes/edges, рисуется коробками и стрелками.
   Ответ «нарисовано / ошибка» уходит серверу коротким своим WS-подключением как служебное выделение
   { id: "__canvas_result", req, ok, error, line } — его ждёт CanvasTools; через 1.5 с выделение очищается. */
(function (global) {
'use strict';

const SCRIPT_BASE = document.currentScript && document.currentScript.src ? new URL('.', document.currentScript.src).href : '';
const RESULT_ID = '__canvas_result';

const CSS = `
.lcv-root{position:relative;width:100%;height:100%;display:flex;flex-direction:column;overflow:hidden;background:var(--view-bg-solid,#0b0f20);color:var(--view-text,#dfe4ff);font:13px var(--font-ui,"Segoe UI",system-ui,sans-serif)}
.lcv-head{height:44px;flex:none;display:flex;align-items:center;gap:12px;padding:0 16px;border-bottom:1px solid var(--view-line,rgba(140,150,255,.14));background:var(--view-head-bg,linear-gradient(180deg,rgba(23,28,58,.96),rgba(15,19,42,.96)))}
.lcv-title{font-size:15px;font-weight:600;color:var(--view-title,#f3f4ff)}
.lcv-mode{font-size:11.5px;padding:2px 8px;border-radius:6px;background:rgba(98,83,245,.35);color:#d9d4ff}
.lcv-status{margin-left:auto;font-size:12.5px;color:var(--view-sub,#8f97c4);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:70%}
.lcv-status.err{color:#ff8a9a}
.lcv-stage{position:relative;flex:1;min-height:0}
.lcv-frame{position:absolute;inset:0;width:100%;height:100%;border:0;display:block;background:var(--view-bg-solid,#0d1124)}
`;
function injectCss() {
  if (document.getElementById('lcv-css')) return;
  const st = document.createElement('style');
  st.id = 'lcv-css';
  st.textContent = CSS;
  document.head.appendChild(st);
}
const esc = s => String(s == null ? '' : s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

function render(el, graph, studio, base) {
  injectCss();
  base = base || SCRIPT_BASE;
  studio = Object.assign({ select() {}, readFile: () => Promise.reject(new Error('readFile is not available')) }, studio || {});
  const T = typeof studio.t === 'function' ? studio.t : (k) => k; // UI strings from the window (app/i18n)
  el.classList.add('lcv-root');
  el.innerHTML = `<div class="lcv-head"><span class="lcv-title">${esc(T('cv.title'))}</span><span class="lcv-mode"></span><span class="lcv-status"></span></div>
    <div class="lcv-stage"><iframe class="lcv-frame" sandbox="allow-scripts" src="${esc(base)}sandbox.html" title="${esc(T('cv.title'))}"></iframe></div>`;
  const frame = el.querySelector('.lcv-frame'), titleEl = el.querySelector('.lcv-title'), modeEl = el.querySelector('.lcv-mode'), statusEl = el.querySelector('.lcv-status');
  let ready = false, queued = null, current = null, destroyed = false;
  // Skin of the tab: the window's variables (colors resolved) go into the iframe — it cannot inherit CSS.
  let theme = typeof studio.theme === 'function' ? studio.theme() : null;

  const post = m => { if (frame.contentWindow) frame.contentWindow.postMessage(m, '*'); };
  const status = (t, err) => { statusEl.textContent = t; statusEl.title = t; statusEl.classList.toggle('err', !!err); };

  function show(g) {
    if (!g) return;
    const c = g.canvas;
    if (current && (g === current || (c && current.canvas && c.req && c.req === current.canvas.req))) return;  // тот же рисунок — не перерисовывать
    let msg = null;
    if (c && typeof c.code === 'string') msg = { type: 'run', req: c.req || null, mode: c.mode === '3d' ? '3d' : '2d', code: c.code };
    else if (g.nodes && g.nodes.length) msg = { type: 'graph', graph: { nodes: g.nodes, edges: g.edges || [] } };
    current = g;
    titleEl.textContent = (c && c.title) || g.title || T('cv.title');
    modeEl.textContent = msg ? (msg.type === 'run' ? msg.mode.toUpperCase() : T('cv.graph')) : '';
    modeEl.style.display = msg ? '' : 'none';
    if (!msg) { status(T('cv.empty')); return; }
    status(T('cv.drawing'));
    if (ready) post(msg); else queued = msg;
  }

  /** Is the drawing on screen: { info: sizes } or { hidden: the reason } (not mounted, 0x0, inactive view, clipped). */
  function visibility(size) {
    const r = el.getBoundingClientRect(), f = frame.getBoundingClientRect();
    const sizes = `view ${Math.round(r.width)}x${Math.round(r.height)}, frame ${Math.round(f.width)}x${Math.round(f.height)}` +
      (Array.isArray(size) ? `, canvas ${size[0]}x${size[1]}` : '');
    if (destroyed || !el.isConnected || !frame.isConnected) return { hidden: 'the Canvas view is not mounted' };
    if (!r.width || !r.height || !f.width || !f.height || el.offsetParent === null || (Array.isArray(size) && (!size[0] || !size[1])))
      return { hidden: `the canvas has no size (${sizes})` };
    if (getComputedStyle(frame).visibility !== 'visible') return { hidden: `the Canvas view is not the active one (${sizes})` };
    // Clipped away by the panel (e.g. pushed below another view): the frame's center must be inside every clipping box.
    const cx = f.left + f.width / 2, cy = f.top + f.height / 2;
    for (let p = el.parentElement; p; p = p.parentElement) {
      if (getComputedStyle(p).overflow === 'visible') continue;
      const q = p.getBoundingClientRect();
      if (cx < q.left || cx > q.right || cy < q.top || cy > q.bottom)
        return { hidden: `the canvas is outside the panel (${sizes}, at ${Math.round(f.left)},${Math.round(f.top)})` };
    }
    const hit = document.elementFromPoint(cx, cy);
    const cover = hit && hit !== frame && !el.contains(hit) ? `, covered now by ${String(hit.className || hit.tagName).slice(0, 40)}` : '';
    return { info: sizes + cover };
  }

  function reply(m) {
    const c = current && current.canvas;
    if (!c || !c.port || !c.tab || !c.req || c.req !== m.req) return;
    if (c.sentAt && Math.abs(Date.now() - c.sentAt) > 20000) return;   // повтор после переподключения — ответ уже никто не ждёт
    try {
      const ws = new WebSocket(`ws://127.0.0.1:${c.port}/ws?tab=${encodeURIComponent(c.tab)}`);
      ws.onopen = () => {
        ws.send(JSON.stringify({ type: 'select', nodes: [{ id: RESULT_ID, req: c.req, ok: !!m.ok, error: m.error || null, line: m.line || null, info: m.info || null, hidden: m.hidden || null }] }));
        setTimeout(() => { try { ws.send(JSON.stringify({ type: 'select', nodes: [] })); ws.close(); } catch (_) { /* ок */ } }, 1500);
      };
      ws.onerror = () => { /* сервер недоступен — Claude получит таймаут */ };
    } catch (_) { /* ок */ }
  }

  // three.js (650 КБ) грузим в окно только когда нужен 3D: обёрнутый в функцию файл, текст которой уходит в песочницу
  function loadLib(name) {
    const L = global.FocusCanvasSrc || {};
    if (L[name]) return Promise.resolve(String(L[name]));
    return new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = base + 'vendor/' + name + '-src.js';
      s.onload = () => { const f = (global.FocusCanvasSrc || {})[name]; if (f) resolve(String(f)); else reject(new Error(name)); };
      s.onerror = reject;
      document.head.appendChild(s);
    });
  }

  function onMsg(e) {
    if (destroyed || e.source !== frame.contentWindow) return;
    const m = e.data || {};
    if (m.type === 'sandbox-loaded') {
      const L = global.FocusCanvasSrc || {};
      if (!L.sandbox) { status(T('cv.noHelpers'), true); return; }
      post({ type: 'boot', scripts: [L.prism, L.sandbox].filter(Boolean).map(String) });
    }
    else if (m.type === 'ready') { ready = true; if (theme) post({ type: 'theme', vars: theme }); if (queued) { post(queued); queued = null; } }
    else if (m.type === 'need' && m.lib === 'three') loadLib('three').then(src => post({ type: 'lib', lib: 'three', src }), () => status(T('cv.threeFail'), true));
    else if (m.type === 'done') {
      status(m.ok ? T('cv.done') + (m.info ? ' · ' + m.info : '') : T('cv.error', { err: m.error }) + (m.line ? T('cv.line', { n: m.line }) : ''), !m.ok);
      if (!m.rerun) {
        // Claude is told what the user really sees: a drawing that is not on screen is reported as such, not as "drawn".
        const v = m.ok ? visibility(m.size) : {};
        reply(v.hidden ? Object.assign({}, m, { hidden: v.hidden }) : Object.assign({}, m, { info: [m.info, v.info].filter(Boolean).join(', ') }));
      }
    }
    else if (m.type === 'error') status(T('cv.error', { err: m.error }), true);
    else if (m.type === 'select' && m.id != null) studio.select(String(m.id));
    else if (m.type === 'readFile') {
      Promise.resolve().then(() => studio.readFile(String(m.file)))
        .then(text => post({ type: 'file', id: m.id, text: String(text) }), err => post({ type: 'file', id: m.id, error: String((err && err.message) || err) }));
    }
  }
  window.addEventListener('message', onMsg);
  show(graph);

  return {
    update(g) { show(g); },
    theme(vars) { theme = vars; if (ready) post({ type: 'theme', vars }); },
    destroy() { destroyed = true; window.removeEventListener('message', onMsg); el.innerHTML = ''; el.classList.remove('lcv-root'); },
  };
}

global.FocusCanvas = { render };
})(typeof globalThis !== 'undefined' ? globalThis : window);
