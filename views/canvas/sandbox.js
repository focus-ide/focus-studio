/* Focus - Canvas, the sandbox. Runs Claude's code and gives it helpers (described in HELPERS.md).
   Talks to the view only by postMessage: run / graph / file (in), ready / done / select / readFile / error (out). */
/* Wrapped in a function: the view passes its text (toString) into the iframe, and it runs there. */
(globalThis.FocusCanvasSrc = globalThis.FocusCanvasSrc || {}).sandbox = function () {
'use strict';

const host = window.parent;
const send = m => host.postMessage(m, '*');
const NS = 'http://www.w3.org/2000/svg';
const c2d = document.getElementById('c2d');
const svg = document.getElementById('svg');
let W = innerWidth, H = innerHeight;
let ctx = null, layer = null, three = null, last = null, runNo = 0;
let answered = true; // the last canvas_draw got its answer (a resize redraw of an unanswered one must still answer)
const pending = new Set();
const fileWait = new Map();
const libWait = new Map();
let fileSeq = 0;

// ---------- colours ----------
const PALETTE = {
  violet: '#8b7bff', blue: '#4f8dff', cyan: '#3fd6ea', green: '#36d97f', yellow: '#ffd25a',
  orange: '#ffb547', red: '#ff5a72', pink: '#ff74b8', gray: '#8a92c0', white: '#eef0ff',
};
const probe = document.createElement('canvas').getContext('2d');
function rgb(c) {                                   // any CSS colour -> [r,g,b]
  probe.fillStyle = '#000'; probe.fillStyle = PALETTE[c] || c || PALETTE.violet;
  const s = probe.fillStyle;
  if (s[0] === '#') return [1, 3, 5].map(i => parseInt(s.slice(i, i + 2), 16));
  const m = s.match(/[\d.]+/g) || [139, 123, 255];
  return m.slice(0, 3).map(Number);
}
const col = (c, a = 1) => { const [r, g, b] = rgb(c); return a >= 1 ? `rgb(${r},${g},${b})` : `rgba(${r},${g},${b},${a})`; };
const esc = s => String(s == null ? '' : s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

// ---------- 2D ----------
function el(tag, attrs, parent) {
  const e = document.createElementNS(NS, tag);
  for (const k in attrs || {}) if (attrs[k] != null) e.setAttribute(k, attrs[k]);
  (parent || layer).appendChild(e);
  return e;
}
function tagId(g, id) { if (id != null) g.setAttribute('data-id', String(id)); }
const markers = new Map();
function marker(c) {
  const key = col(c);
  if (markers.has(key)) return markers.get(key);
  const id = 'm' + markers.size;
  let defs = svg.querySelector('defs') || el('defs', {}, svg);
  const m = el('marker', { id, viewBox: '0 0 10 10', refX: 9, refY: 5, markerWidth: 7, markerHeight: 7, orient: 'auto-start-reverse' }, defs);
  el('path', { d: 'M0,0 L10,5 L0,10 z', fill: key }, m);
  markers.set(key, 'url(#' + id + ')');
  return markers.get(key);
}
function multiText(g, x, y, str, o) {
  const lines = String(str).split('\n'), size = o.size || 14, lh = size * 1.3;
  const t = el('text', {
    x, y: y - (lines.length - 1) * lh / 2, 'text-anchor': o.align || 'middle', 'dominant-baseline': o.baseline || 'middle',
    fill: o.color ? col(o.color) : '#eef0ff', 'font-size': size, 'font-weight': o.bold ? 700 : 500,
    'font-family': o.mono ? 'Cascadia Mono, Consolas, monospace' : 'Segoe UI, system-ui, sans-serif',
  }, g);
  lines.forEach((ln, i) => { const s = el('tspan', { x, dy: i ? lh : 0 }, t); s.textContent = ln; });
  return t;
}
function anchorOf(p) {
  if (Array.isArray(p)) return { x: p[0], y: p[1], w: 0, h: 0 };
  if (p && typeof p.x === 'number') return { x: p.x, y: p.y, w: p.w || 0, h: p.h || 0 };
  throw new Error('arrow: an end must be an object from box()/codeCard() or a point [x, y]');
}
function edgePoint(r, to) {                        // the point on a rectangle's edge towards `to`
  const cx = r.x + r.w / 2, cy = r.y + r.h / 2, dx = to.x - cx, dy = to.y - cy;
  if (!r.w && !r.h) return { x: r.x, y: r.y };
  if (!dx && !dy) return { x: cx, y: cy };
  const s = Math.min(r.w / 2 / Math.abs(dx || 1e-9), r.h / 2 / Math.abs(dy || 1e-9));
  return { x: cx + dx * s, y: cy + dy * s };
}

function box(x, y, w, h, o = {}) {
  const c = o.color || 'violet';
  const g = el('g', { class: 'obj' });
  el('rect', { x, y, width: w, height: h, rx: o.radius != null ? o.radius : 10, fill: o.fill ? col(o.fill) : col(c, 0.16), stroke: col(c),
    'stroke-width': 1.5, style: `filter:drop-shadow(0 0 7px ${col(c, 0.5)})` }, g);
  if (o.label != null) multiText(g, x + w / 2, y + h / 2 - (o.sub ? 8 : 0), o.label, { size: o.size || 15, bold: true, color: o.textColor });
  if (o.sub != null) multiText(g, x + w / 2, y + h / 2 + 12, o.sub, { size: 12, color: o.subColor || 'gray' });
  tagId(g, o.id);
  return { x, y, w, h, cx: x + w / 2, cy: y + h / 2, id: o.id, el: g };
}
function arrow(a, b, o = {}) {
  const A = anchorOf(a), B = anchorOf(b);
  const ca = { x: A.x + A.w / 2, y: A.y + A.h / 2 }, cb = { x: B.x + B.w / 2, y: B.y + B.h / 2 };
  const p1 = edgePoint(A, cb), p2 = edgePoint(B, ca);
  const c = o.color || 'violet', g = el('g', { class: 'obj' });
  let d = `M${p1.x},${p1.y} L${p2.x},${p2.y}`, mx = (p1.x + p2.x) / 2, my = (p1.y + p2.y) / 2;
  if (o.curve) {
    const len = Math.hypot(p2.x - p1.x, p2.y - p1.y) || 1, nx = -(p2.y - p1.y) / len, ny = (p2.x - p1.x) / len;
    const qx = mx + nx * o.curve, qy = my + ny * o.curve;
    d = `M${p1.x},${p1.y} Q${qx},${qy} ${p2.x},${p2.y}`;
    mx = (p1.x + 2 * qx + p2.x) / 4; my = (p1.y + 2 * qy + p2.y) / 4;
  }
  el('path', { d, fill: 'none', stroke: col(c, 0.25), 'stroke-width': 7, 'stroke-linecap': 'round' }, g);
  el('path', { d, fill: 'none', stroke: col(c), 'stroke-width': o.width || 2, 'stroke-dasharray': o.dashed ? '6 5' : null,
    'marker-end': o.head === false ? null : marker(c), 'marker-start': o.both ? marker(c) : null }, g);
  if (o.label) {
    const t = multiText(g, mx, my, o.label, { size: 12, color: c });
    const bb = t.getBBox();
    const bg = el('rect', { x: bb.x - 6, y: bb.y - 3, width: bb.width + 12, height: bb.height + 6, rx: 6, fill: 'rgba(13,17,36,.92)', stroke: col(c, 0.5) }, g);
    g.insertBefore(bg, t);
  }
  tagId(g, o.id);
  return { x: mx, y: my, w: 0, h: 0, id: o.id, el: g };
}
function text(x, y, str, o = {}) {
  const g = el('g', { class: 'obj' });
  multiText(g, x, y, str, Object.assign({ align: 'start', baseline: 'hanging', size: 14 }, o));
  tagId(g, o.id);
  const bb = g.getBBox();
  return { x: bb.x, y: bb.y, w: bb.width, h: bb.height, id: o.id, el: g };
}
function readFile(file) {
  return new Promise((resolve, reject) => {
    const id = ++fileSeq;
    fileWait.set(id, { resolve, reject });
    send({ type: 'readFile', id, file });
    setTimeout(() => { if (fileWait.delete(id)) reject(new Error('readFile: no answer for ' + file)); }, 5000);
  });
}
function hlLine(s, lang) {
  const P = window.Prism;
  return P && lang && P.languages[lang] ? P.highlight(s, P.languages[lang], lang) : esc(s);
}
function codeCard(file, start, end, o = {}) {
  start = Math.max(1, start | 0); end = Math.max(start, end | 0);
  const x = o.x != null ? o.x : 20, y = o.y != null ? o.y : 20, w = o.w || 560;
  const n = end - start + 1, h = 34 + n * 18 + 12;
  const c = o.color || 'violet';
  const g = el('g', { class: 'obj' });
  el('rect', { x, y, width: w, height: h, rx: 10, fill: '#1e1e1e', stroke: col(c), 'stroke-width': 1.5, style: `filter:drop-shadow(0 0 8px ${col(c, 0.45)})` }, g);
  multiText(g, x + 12, y + 17, o.title || `${String(file).split(/[\\/]/).pop()}:${start}–${end}`, { align: 'start', size: 13, bold: true, color: c });
  const fo = el('foreignObject', { x: x + 4, y: y + 32, width: w - 8, height: n * 18 + 8 }, g);
  const div = document.createElement('div');
  div.className = 'cc-rows';
  div.textContent = '…';
  fo.appendChild(div);
  const lang = /\.cs$/i.test(file) ? 'csharp' : null;
  const hl = o.highlight || null;
  const job = readFile(file).then(txt => {
    const lines = String(txt).replace(/\r\n?/g, '\n').split('\n');
    div.innerHTML = '';
    for (let i = start; i <= end; i++) {
      const on = hl && i >= hl[0] && i <= hl[1];
      div.insertAdjacentHTML('beforeend', `<div class="cc-r${on ? ' hl' : ''}"><span class="cc-n">${i}</span><span>${hlLine(lines[i - 1] || '', lang) || ' '}</span></div>`);
    }
  }).catch(err => { div.textContent = String(err.message || err); });
  pending.add(job); job.finally(() => pending.delete(job));
  tagId(g, o.id);
  return { x, y, w, h, cx: x + w / 2, cy: y + h / 2, id: o.id, el: g };
}
function clear() {
  if (three) { three.disposeAll(); return; }
  if (ctx) ctx.clearRect(0, 0, W, H);
  if (layer) layer.innerHTML = '';
}

function setup2d() {
  teardown3d();
  W = innerWidth; H = innerHeight;               // the size at the moment of drawing (at load the layout may not have settled yet)
  const dpr = window.devicePixelRatio || 1;
  c2d.style.display = ''; svg.style.display = '';
  c2d.width = Math.round(W * dpr); c2d.height = Math.round(H * dpr);
  ctx = c2d.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, W, H);
  svg.innerHTML = '';
  svg.removeAttribute('viewBox');
  markers.clear();
  layer = el('g', {}, svg);
}
function finish2d() {                               // fit everything that went over the edge (the vector layer only)
  const bb = layer.getBBox();
  if (!bb.width || !bb.height) return;
  if (bb.x >= 0 && bb.y >= 0 && bb.x + bb.width <= W && bb.y + bb.height <= H) return;
  const m = 16;
  svg.setAttribute('viewBox', `${bb.x - m} ${bb.y - m} ${bb.width + 2 * m} ${bb.height + 2 * m}`);
  svg.setAttribute('preserveAspectRatio', 'xMidYMid meet');
}
svg.addEventListener('click', e => {
  const g = e.target.closest && e.target.closest('[data-id]');
  if (g) send({ type: 'select', id: g.getAttribute('data-id') });
});

// ---------- 3D ----------
function loadThree() {
  if (window.THREE) return Promise.resolve();
  return new Promise((resolve, reject) => {
    libWait.set('three', { resolve, reject });
    send({ type: 'need', lib: 'three' });
    setTimeout(() => { if (libWait.delete('three')) reject(new Error('three.js did not load')); }, 8000);
  });
}
function teardown3d() {
  if (!three) return;
  three.stop = true;
  three.disposeAll();
  three.renderer.dispose();
  three.renderer.domElement.remove();
  three = null;
}
function textCanvas(draw, w, h) {                  // a 2x canvas for sharp text on sprites
  const k = 2, cv = document.createElement('canvas');
  cv.width = w * k; cv.height = h * k;
  const g = cv.getContext('2d');
  g.scale(k, k);
  draw(g);
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}
function roundRect(g, x, y, w, h, r) { g.beginPath(); g.roundRect(x, y, w, h, r); }
function wrap(g, str, maxW) {
  const out = [];
  for (const para of String(str).split('\n')) {
    let line = '';
    for (const word of para.split(' ')) {
      const t = line ? line + ' ' + word : word;
      if (g.measureText(t).width > maxW && line) { out.push(line); line = word; } else line = t;
    }
    out.push(line);
  }
  return out;
}

async function setup3d() {
  await loadThree();
  teardown3d();
  c2d.style.display = 'none'; svg.style.display = 'none';
  ctx = null; layer = null;
  W = innerWidth; H = innerHeight;
  const T = THREE;
  const renderer = new T.WebGLRenderer({ antialias: true });
  renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
  renderer.setSize(W, H, false);                  // the canvas's size by CSS (100%), the buffer by W×H
  renderer.setClearColor(clearColor ? new T.Color(rgbOnly(clearColor)) : 0x0d1124);
  renderer.domElement.id = 'gl';
  document.body.appendChild(renderer.domElement);
  const scene = new T.Scene();
  scene.fog = new T.Fog(clearColor ? new T.Color(rgbOnly(clearColor)).getHex() : 0x0d1124, 60, 160);
  const camera = new T.PerspectiveCamera(45, W / H, 0.1, 1000);
  const base = new T.Group();
  base.add(new T.HemisphereLight(0xc8d0ff, 0x1a1d33, 2.2));
  const sun = new T.DirectionalLight(0xffffff, 2.2);
  sun.position.set(6, 12, 8);
  base.add(sun);
  const grid = new T.GridHelper(80, 80, 0x3a4380, 0x1f2550);
  grid.material.transparent = true; grid.material.opacity = 0.55;
  base.add(grid);
  scene.add(base);
  const user = new T.Group();                      // everything the code draws goes here (easier to fit the camera and to clear)
  scene.add(user);
  const st = { target: new T.Vector3(), r: 22, th: 0.7, ph: 0.95 };
  let raf = 0;
  const t3 = three = {
    renderer, scene, camera, user, base, st, frameFns: [], stop: false, manual: false,
    render() {
      if (raf || t3.stop) return;
      raf = requestAnimationFrame(time => {
        raf = 0;
        if (t3.stop) return;
        for (const f of t3.frameFns) {
          try { f(time / 1000); } catch (e) { t3.frameFns = []; send({ type: 'error', error: 'animate: ' + e.message }); }
        }
        renderer.render(scene, camera);
        if (t3.frameFns.length) t3.render();
      });
    },
    apply() {
      const s = Math.sin(st.ph);
      camera.position.set(st.target.x + st.r * s * Math.sin(st.th), st.target.y + st.r * Math.cos(st.ph), st.target.z + st.r * s * Math.cos(st.th));
      camera.lookAt(st.target);
      t3.render();
    },
    fit() {
      const bb = new T.Box3().setFromObject(user);
      if (bb.isEmpty()) { t3.apply(); return; }
      const size = bb.getSize(new T.Vector3()), c = bb.getCenter(new T.Vector3());
      st.target.copy(c);
      const rad = Math.max(size.x, size.z) * 0.5 + size.y * 0.3 + 0.6;
      st.r = Math.max(3, rad / Math.tan(camera.fov * Math.PI / 360) * (camera.aspect < 1 ? 1 / camera.aspect : 1) * 0.8);
      t3.apply();
    },
    disposeAll() {
      user.traverse(o => { if (o.geometry) o.geometry.dispose(); if (o.material) [].concat(o.material).forEach(m => { if (m.map) m.map.dispose(); m.dispose(); }); });
      user.clear();
      t3.frameFns = [];
      t3.render();
    },
  };
  // mouse: drag - rotate, right button/Shift - move, wheel - closer/farther, click - select an object with an id
  const dom = renderer.domElement;
  let drag = null;
  dom.addEventListener('contextmenu', e => e.preventDefault());
  dom.addEventListener('pointerdown', e => { drag = { x: e.clientX, y: e.clientY, b: e.button, shift: e.shiftKey, moved: false }; dom.setPointerCapture(e.pointerId); });
  dom.addEventListener('pointermove', e => {
    if (!drag) return;
    const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
    if (Math.abs(dx) + Math.abs(dy) > 2) drag.moved = true;
    drag.x = e.clientX; drag.y = e.clientY;
    if (drag.b === 2 || drag.shift) {
      const right = new T.Vector3().setFromMatrixColumn(camera.matrix, 0), up = new T.Vector3().setFromMatrixColumn(camera.matrix, 1);
      st.target.addScaledVector(right, -dx * st.r * 0.0016).addScaledVector(up, dy * st.r * 0.0016);
    } else {
      st.th -= dx * 0.006;
      st.ph = Math.max(0.08, Math.min(1.55, st.ph - dy * 0.006));
    }
    t3.apply();
  });
  dom.addEventListener('pointerup', e => {
    if (drag && !drag.moved && drag.b === 0) pick3d(e);
    drag = null;
  });
  dom.addEventListener('wheel', e => { e.preventDefault(); st.r = Math.max(1, Math.min(600, st.r * Math.exp(e.deltaY * 0.001))); t3.apply(); }, { passive: false });
  t3.apply();
}
function pick3d(e) {
  const T = THREE, rc = new T.Raycaster(), p = new T.Vector2(e.clientX / W * 2 - 1, -(e.clientY / H) * 2 + 1);
  rc.setFromCamera(p, three.camera);
  for (const hit of rc.intersectObjects(three.user.children, true)) {
    let o = hit.object;
    while (o && o.userData.id == null) o = o.parent;
    if (o) { send({ type: 'select', id: String(o.userData.id) }); return; }
  }
}
const v3 = p => Array.isArray(p) ? new THREE.Vector3(p[0], p[1], p[2]) : p && p.isObject3D ? new THREE.Box3().setFromObject(p).getCenter(new THREE.Vector3()) : new THREE.Vector3(p.x, p.y, p.z);
function idOf(o, opt) { if (opt && opt.id != null) o.userData.id = opt.id; three.user.add(o); three.render(); return o; }

function label3d(x, y, z, str, o = {}) {
  const size = o.size || 22, c = o.color || 'white';
  const probeW = (() => { const g = document.createElement('canvas').getContext('2d'); g.font = `600 ${size}px Segoe UI, sans-serif`; return Math.max(...String(str).split('\n').map(l => g.measureText(l).width)); })();
  const lines = String(str).split('\n'), w = Math.ceil(probeW + 20), h = Math.ceil(lines.length * size * 1.3 + 10);
  const tex = textCanvas(g => {
    g.font = `600 ${size}px Segoe UI, sans-serif`; g.textBaseline = 'top'; g.fillStyle = col(c);
    g.shadowColor = 'rgba(0,0,0,.8)'; g.shadowBlur = 4;
    lines.forEach((l, i) => g.fillText(l, 10, 5 + i * size * 1.3));
  }, w, h);
  const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false }));
  const k = (o.scale || 1) / 60;
  sp.scale.set(w * k, h * k, 1);
  sp.center.set(o.align === 'center' ? 0.5 : 0, 0);
  sp.position.set(x, y, z);
  return idOf(sp, o);
}
function plate(x, z, w, d, o = {}) {
  const T = THREE, c = o.color || 'violet', [r, g, b] = rgb(c);
  const color = new T.Color(`rgb(${r},${g},${b})`);
  const h = o.h || 0.25, y = o.y || 0;
  const grp = new T.Group();
  const mesh = new T.Mesh(new T.BoxGeometry(w, h, d), new T.MeshStandardMaterial({ color, transparent: true, opacity: 0.42, emissive: color, emissiveIntensity: 0.18, roughness: 0.35, metalness: 0.1 }));
  grp.add(mesh);
  const edges = new T.LineSegments(new T.EdgesGeometry(mesh.geometry), new T.LineBasicMaterial({ color, transparent: true, opacity: 0.9 }));
  grp.add(edges);
  grp.position.set(x, y + h / 2, z);
  idOf(grp, o);
  if (o.label) label3d(x - w / 2 + 0.2, y + h + 0.05, z - d / 2 + 0.1, o.label, { size: 26, color: o.labelColor || 'white', scale: o.labelScale || 1.2 });
  return grp;
}
function card3d(x, y, z, o = {}) {
  const c = o.color || 'violet', W2 = 300, pad = 14;
  const g0 = document.createElement('canvas').getContext('2d');
  g0.font = '14px Segoe UI, sans-serif';
  const body = o.text ? wrap(g0, o.text, W2 - pad * 2) : [];
  const H2 = pad + (o.badge ? 24 : 0) + (o.title ? 24 : 0) + body.length * 19 + pad;
  const tex = textCanvas(g => {
    roundRect(g, 1, 1, W2 - 2, H2 - 2, 12);
    g.fillStyle = 'rgba(244,243,255,.96)'; g.fill();
    g.lineWidth = 2.5; g.strokeStyle = col(c); g.stroke();
    let yy = pad;
    if (o.badge) {
      g.font = '600 12px Segoe UI, sans-serif';
      const bw = g.measureText(o.badge).width + 14;
      roundRect(g, pad, yy, bw, 19, 5); g.fillStyle = col(c); g.fill();
      g.fillStyle = '#fff'; g.textBaseline = 'middle'; g.fillText(o.badge, pad + 7, yy + 10); yy += 24;
    }
    g.textBaseline = 'top';
    if (o.title) { g.font = '700 16px Segoe UI, sans-serif'; g.fillStyle = '#15183a'; g.fillText(o.title, pad, yy); yy += 24; }
    g.font = '14px Segoe UI, sans-serif'; g.fillStyle = '#3a3f66';
    body.forEach((l, i) => g.fillText(l, pad, yy + i * 19));
  }, W2, H2);
  const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true }));
  const k = (o.w || 3) / W2;
  sp.scale.set(W2 * k, H2 * k, 1);
  sp.position.set(x, y, z);
  return idOf(sp, o);
}
function link3d(a, b, o = {}) {
  const T = THREE, p1 = v3(a), p2 = v3(b), c = o.color || 'cyan', [r, g, bb] = rgb(c);
  const mid = p1.clone().add(p2).multiplyScalar(0.5);
  mid.y += o.lift != null ? o.lift : p1.distanceTo(p2) * 0.25;
  const curve = new T.QuadraticBezierCurve3(p1, mid, p2);
  const mesh = new T.Mesh(new T.TubeGeometry(curve, 40, o.radius || 0.045, 8, false), new T.MeshBasicMaterial({ color: new T.Color(`rgb(${r},${g},${bb})`) }));
  idOf(mesh, o);
  if (o.label) { const m = curve.getPoint(0.5); label3d(m.x, m.y + 0.15, m.z, o.label, { size: 20, color: c, align: 'center' }); }
  return mesh;
}
function lamp(x, y, z, o = {}) {
  const T = THREE, c = o.color || 'yellow', [r, g, b] = rgb(c), color = new T.Color(`rgb(${r},${g},${b})`);
  const light = new T.PointLight(color, o.intensity != null ? o.intensity : 30, o.distance || 0);
  light.position.set(x, y, z);
  const bulb = new T.Mesh(new T.SphereGeometry(o.size || 0.18, 16, 12), new T.MeshBasicMaterial({ color }));
  light.add(bulb);
  return idOf(light, o);
}
function animate(fn) { three.frameFns.push(fn); three.render(); }
function fitCamera() { three.manual = false; three.fit(); }

// ---------- running the code ----------
function api() {
  const is3 = !!three;
  return {
    canvas: is3 ? null : c2d, ctx: is3 ? null : ctx, svg: is3 ? null : svg, W, H, color: col,
    box, arrow, text, codeCard, clear, readFile,
    THREE: window.THREE || null, scene: is3 ? three.scene : null, world: is3 ? three.user : null, camera: is3 ? three.camera : null, renderer: is3 ? three.renderer : null,
    plate, card3d, link3d, lamp, label3d, animate, fitCamera,
    keepCamera: () => { if (three) three.manual = true; },
  };
}
function lineOf(err) {
  const m = String(err && err.stack || '').match(/canvas\.js:(\d+):(\d+)/);
  return m ? Math.max(1, +m[1] - 1) : null;
}
function execute(code, A) {
  return new Promise((resolve, reject) => {
    const names = Object.keys(A);
    let syntax = null;
    const onErr = ev => { syntax = ev; ev.preventDefault(); };
    window.__lc = { A, ok: resolve, fail: e => reject({ message: (e && e.message) || String(e), line: lineOf(e) }), started: false };
    const s = document.createElement('script');
    s.textContent = `window.__lc.started=true;(async function(){const {${names.join(',')}}=window.__lc.A;return (async()=>{\n${code}\n})();})().then(window.__lc.ok,window.__lc.fail);\n//# sourceURL=canvas.js`;
    window.addEventListener('error', onErr);
    document.body.appendChild(s);
    window.removeEventListener('error', onErr);
    s.remove();
    if (!window.__lc.started) reject({ message: syntax ? syntax.message : 'the code did not start', line: syntax && syntax.lineno ? Math.max(1, syntax.lineno - 1) : null });
  });
}
const sleep = ms => new Promise(r => setTimeout(r, ms));

/** The drawing as a PNG of the screen's size (at most 1600 px a side): canvas_draw answers with it. */
async function picture() {
  const w = innerWidth, h = innerHeight, k = Math.min(1, 1600 / Math.max(w, h));
  const cv = document.createElement('canvas'), g = cv.getContext('2d');
  cv.width = Math.round(w * k); cv.height = Math.round(h * k);
  g.scale(k, k);
  if (three) {
    three.renderer.render(three.scene, three.camera);   // its buffer is readable only right after a render
    g.drawImage(three.renderer.domElement, 0, 0, w, h);
  } else {
    g.fillStyle = clearColor ? rgbOnly(clearColor) : '#0d1124';
    g.fillRect(0, 0, w, h);
    g.drawImage(c2d, 0, 0, w, h);
    const copy = svg.cloneNode(true), css = document.createElementNS(NS, 'style');
    css.textContent = document.querySelector('style').textContent;
    copy.removeAttribute('id'); copy.setAttribute('width', w); copy.setAttribute('height', h);
    copy.prepend(css);
    const img = new Image();
    await new Promise((ok, bad) => {
      img.onload = ok; img.onerror = bad;
      img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(new XMLSerializer().serializeToString(copy));
    });
    g.drawImage(img, 0, 0, w, h);
  }
  return (await new Promise(r => cv.toBlob(r, 'image/png'))).arrayBuffer();
}

async function run(m) {
  last = m;
  if (!m.rerun) answered = false;
  const my = ++runNo;
  try {
    // A frame mounted a moment ago may have no layout yet (0x0): wait for it (up to 3 s), else the drawing is lost.
    // Waits for the resize event, not by polling: timers of a frame without layout are throttled by the browser.
    if (!(innerWidth && innerHeight)) await new Promise(r => { addEventListener('resize', r, { once: true }); setTimeout(r, 3000); });
    if (my !== runNo) return;
    if (m.mode === '3d') await setup3d(); else setup2d();
    const ret = execute(String(m.code || ''), api());
    await Promise.race([ret, sleep(8000).then(() => { throw { message: 'the code did not finish in 8 s' }; })]);
    await Promise.race([Promise.allSettled([...pending]), sleep(5000)]);
    if (my !== runNo) return;
    if (three) { if (!three.manual) three.fit(); else three.render(); }
    else finish2d();
    const count = three ? three.user.children.length : layer.childNodes.length;
    const png = m.rerun ? null : await Promise.race([picture(), sleep(3000)]).catch(() => null);
    if (my !== runNo) return;
    answered = true;
    send({ type: 'done', req: m.req, rerun: !!m.rerun, ok: true, info: `${m.mode === '3d' ? '3d' : '2d'}, objects: ${count}`, size: [innerWidth, innerHeight], png: png || null });
  } catch (err) {
    if (my !== runNo) return;
    answered = true;
    send({ type: 'done', req: m.req, rerun: !!m.rerun, ok: false, error: String(err && err.message || err), line: err && err.line || null });
  }
}

// A plain graph (show_graph): layers from top to bottom, boxes and arrows.
function runGraph(m) {
  last = m;
  setup2d();
  const nodes = (m.graph.nodes || []).filter(n => n && n.id != null), edges = (m.graph.edges || []).filter(e => e && e.from != null && e.to != null);
  const ids = new Map(nodes.map(n => [String(n.id), n]));
  const depth = new Map(nodes.map(n => [String(n.id), 0]));
  for (let pass = 0; pass < nodes.length; pass++) {
    let changed = false;
    for (const e of edges) {
      const a = String(e.from), b = String(e.to);
      if (!ids.has(a) || !ids.has(b) || a === b) continue;
      if (depth.get(b) < depth.get(a) + 1 && depth.get(a) + 1 < nodes.length) { depth.set(b, depth.get(a) + 1); changed = true; }
    }
    if (!changed) break;
  }
  const rows = [];
  for (const n of nodes) { const d = depth.get(String(n.id)); (rows[d] = rows[d] || []).push(n); }
  const BW = 200, BH = 58, GX = 36, GY = 70, out = new Map();
  rows.forEach((row, ri) => {
    const rw = row.length * BW + (row.length - 1) * GX;
    row.forEach((n, i) => {
      const x = Math.max(20, W / 2 - rw / 2) + i * (BW + GX), y = 30 + ri * (BH + GY);
      out.set(String(n.id), box(x, y, BW, BH, { label: n.label || n.id, sub: n.kind || '', id: n.id, color: 'violet' }));
    });
  });
  for (const e of edges) {
    const a = out.get(String(e.from)), b = out.get(String(e.to));
    if (a && b && a !== b) arrow(a, b, { label: e.label || e.kind || '', color: 'cyan' });
  }
  finish2d();
  send({ type: 'done', req: null, rerun: !!m.rerun, ok: true, info: `graph: ${nodes.length} nodes` });
}

// Skin of the tab: variables on <html> (the page background follows), 3D clear color from --view-bg-solid.
let clearColor = null;
function applyTheme(vars) {
  for (const [k, v] of Object.entries(vars)) if (/^--[\w-]+$/.test(k) && typeof v === 'string') document.documentElement.style.setProperty(k, v);
  clearColor = vars['--view-bg-solid'] || null;
  if (three && clearColor) { three.renderer.setClearColor(new THREE.Color(rgbOnly(clearColor))); if (three.scene.fog) three.scene.fog.color = new THREE.Color(rgbOnly(clearColor)); three.render(); }
}
const rgbOnly = c => col(c);

window.addEventListener('message', e => {
  if (e.source !== host) return;
  const m = e.data || {};
  if (m.type === 'run') run(m);
  else if (m.type === 'graph') runGraph(m);
  else if (m.type === 'theme') applyTheme(m.vars || {});
  else if (m.type === 'lib') {
    const w = libWait.get(m.lib);
    if (w) { libWait.delete(m.lib); try { (0, eval)('(' + m.src + ').call(window)'); w.resolve(); } catch (e) { w.reject(e); } }
  }
  else if (m.type === 'file') {
    const w = fileWait.get(m.id);
    if (w) { fileWait.delete(m.id); if (m.error) w.reject(new Error(m.error)); else w.resolve(m.text); }
  }
});
let rt = 0;
window.addEventListener('resize', () => {
  clearTimeout(rt);
  rt = setTimeout(() => {
    if (innerWidth === W && innerHeight === H) return;
    W = innerWidth; H = innerHeight;
    if (!W || !H || !last) return;
    if (three) { three.renderer.setSize(W, H, false); three.camera.aspect = W / H; three.camera.updateProjectionMatrix(); three.render(); }
    else { const again = Object.assign({}, last, { rerun: answered }); if (again.type === 'graph') runGraph(again); else run(again); }
  }, 150);
});
send({ type: 'ready' });
};
