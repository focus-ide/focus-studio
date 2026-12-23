/* Focus - the "Canvas" view, the window's side. A classic script: puts render into globalThis.FocusCanvas
   (view.js, an ES module by the contract of views, imports it).
   Claude's code does not run here but in sandbox.html: an iframe with sandbox="allow-scripts", no files or network, linked by postMessage.
   The sandbox loads no files itself: the helpers (sandbox.js), Prism and three.js are here as functions (globalThis.FocusCanvasSrc),
   their text goes into the iframe in a 'boot' / 'lib' message.

   Data comes by the show_graph channel ("graph"):
     graph.canvas = { req, mode: "2d"|"3d", code, title?, port?, tab?, sentAt? } - a drawing from canvas_draw;
     without canvas - a plain graph of nodes/edges, drawn as boxes and arrows.
   The answer "drawn / error" goes to the server over a short WS connection of its own as a service selection
   { id: "__canvas_result", req, ok, error, line, image } - CanvasTools waits for it; the selection is cleared after 1.5 s.
   image: the file with the picture of the drawing (studio.savePicture), Claude gets it with the answer. */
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
    if (current && (g === current || (c && current.canvas && c.req && c.req === current.canvas.req))) return;  // the same drawing - do not draw again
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
    if (c.sentAt && Math.abs(Date.now() - c.sentAt) > 20000) return;   // a repeat after a reconnection - nobody waits for the answer any more
    try {
      const ws = new WebSocket(`ws://127.0.0.1:${c.port}/ws?tab=${encodeURIComponent(c.tab)}`);
      ws.onopen = () => {
        ws.send(JSON.stringify({ type: 'select', nodes: [{ id: RESULT_ID, req: c.req, ok: !!m.ok, error: m.error || null, line: m.line || null, info: m.info || null, hidden: m.hidden || null, image: m.image || null }] }));
        setTimeout(() => { try { ws.send(JSON.stringify({ type: 'select', nodes: [] })); ws.close(); } catch (_) { /* fine */ } }, 1500);
      };
      ws.onerror = () => { /* the server is not reachable - Claude gets a timeout */ };
    } catch (_) { /* fine */ }
  }

  // three.js (650 KB) is loaded into the window only when 3D is needed: a file wrapped in a function whose text goes into the sandbox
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
        const said = v.hidden ? Object.assign({}, m, { hidden: v.hidden }) : Object.assign({}, m, { info: [m.info, v.info].filter(Boolean).join(', ') });
        const saved = m.png && studio.savePicture ? Promise.resolve(studio.savePicture(new Uint8Array(m.png))).catch(() => '') : Promise.resolve('');
        saved.then(image => reply(Object.assign(said, { image })));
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
