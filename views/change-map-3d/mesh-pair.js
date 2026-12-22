// Focus - the change map: two FBX models side by side with a shared camera (the old one left, the new one right).
// A plain script: sets window.lcmMeshPair = { mount(el, left, right, { texts }) -> Promise<{ dispose() }> }.
// three.js + FBXLoader is the local build vendor/three-fbx.min.js, loaded at the first mount.
// One WebGL context per pair: two views by viewport/scissor, drawn only on an event.
(function () {
  'use strict';

  // The script's own path: currentScript for a classic script; from the call stack when imported as a module.
  const SELF = (document.currentScript && document.currentScript.src) || (function () {
    const m = String(new Error().stack || '').match(/((?:file|https?|app):\/\/[^\s)]*?mesh-pair\.js)/);
    return m ? m[1] : location.href;
  })();
  const VENDOR_URL = new URL('vendor/three-fbx.min.js', SELF).href;

  let vendorPromise = null;
  function loadThree() {
    if (window.__lcmThree) return Promise.resolve(window.__lcmThree);
    if (!vendorPromise) {
      vendorPromise = new Promise((resolve, reject) => {
        const s = document.createElement('script');
        s.src = VENDOR_URL;
        s.onload = () => (window.__lcmThree ? resolve(window.__lcmThree) : reject(new Error('three: empty bundle')));
        s.onerror = () => reject(new Error('three: cannot load ' + VENDOR_URL));
        document.head.appendChild(s);
      }).catch((e) => { vendorPromise = null; throw e; });
    }
    return vendorPromise;
  }

  const PIXEL = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';
  const BG = '#1b1e23', GAP_BG = '#121418', STATS_H = 20;

  function css(node, style) { Object.assign(node.style, style); return node; }
  function div(parent, style, text) {
    const d = css(document.createElement('div'), style || {});
    if (text != null) d.textContent = text;
    if (parent) parent.appendChild(d);
    return d;
  }

  // Reading an FBX: geometry only, with our own "clay" materials; the file's lights and cameras are dropped.
  function parseFbx(T, buf, material) {
    const manager = new T.LoadingManager();
    manager.setURLModifier(() => PIXEL); // the fbx's textures are not needed - no requests for files
    const root = new T.FBXLoader(manager).parse(buf, '');
    const drop = [];
    let tris = 0, verts = 0, meshes = 0;
    root.traverse((o) => {
      if (o.isLight || o.isCamera) { drop.push(o); return; }
      if (!o.isMesh || !o.geometry) return;
      const old = o.material;
      (Array.isArray(old) ? old : [old]).forEach((m) => m && m.dispose && m.dispose());
      o.material = material;
      const g = o.geometry, pos = g.getAttribute('position');
      if (!pos) return;
      meshes++;
      tris += Math.floor((g.index ? g.index.count : pos.count) / 3);
      verts += countUniquePositions(pos);
    });
    drop.forEach((o) => o.parent && o.parent.remove(o));
    if (!meshes) throw new Error('no meshes');
    root.updateMatrixWorld(true);
    const box = new T.Box3().setFromObject(root);
    if (box.isEmpty()) throw new Error('empty bounds');
    return { root, box, tris, verts };
  }

  // FBXLoader gives geometry without an index - vertices are counted by unique positions.
  function countUniquePositions(pos) {
    const seen = new Set(), a = pos.array, n = pos.count, s = pos.itemSize;
    if (!pos.isInterleavedBufferAttribute && s === 3) {
      for (let i = 0; i < n * 3; i += 3) seen.add(a[i] + ',' + a[i + 1] + ',' + a[i + 2]);
    } else {
      for (let i = 0; i < n; i++) seen.add(pos.getX(i) + ',' + pos.getY(i) + ',' + pos.getZ(i));
    }
    return seen.size;
  }

  function stop(e) { e.stopPropagation(); if (e.cancelable) e.preventDefault(); }

  async function mount(el, left, right, opts) {
    const texts = Object.assign({ empty: 'no file', error: 'cannot open', tris: 'tris', verts: 'verts', wire: 'wireframe' },
      (opts && opts.texts) || {});
    const fmt = (n) => n.toLocaleString();

    // --- markup ---
    el.textContent = '';
    const root = div(el, { position: 'relative', width: '100%', height: '100%', minHeight: '160px', background: GAP_BG,
      userSelect: 'none', touchAction: 'none', overflow: 'hidden', borderRadius: '4px' });
    const canvas = css(document.createElement('canvas'), { position: 'absolute', left: '0', top: '0', width: '100%',
      height: `calc(100% - ${STATS_H}px)`, display: 'block' });
    root.appendChild(canvas);
    const row = div(root, { position: 'absolute', inset: '0', display: 'flex', gap: '3px', pointerEvents: 'none' });
    const sides = [left, right].map((buf) => {
      const cell = div(row, { flex: '1 1 0', display: 'flex', flexDirection: 'column', minWidth: '0' });
      const view = div(cell, { flex: '1 1 auto', position: 'relative' });
      const msg = div(view, { position: 'absolute', inset: '0', display: 'flex', alignItems: 'center', justifyContent: 'center',
        textAlign: 'center', padding: '8px', color: '#8a9099', font: '12px sans-serif', background: BG, wordBreak: 'break-word' });
      const stats = div(cell, { height: STATS_H + 'px', lineHeight: STATS_H + 'px', textAlign: 'center', color: '#9aa1ab',
        font: '11px sans-serif', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' });
      return { buf, view, msg, stats, model: null, scene: null };
    });
    const wireBtn = css(document.createElement('button'), { position: 'absolute', top: '4px', right: '4px', zIndex: '2',
      font: '11px sans-serif', padding: '1px 6px', color: '#c9ced6', background: 'rgba(40,44,52,0.85)',
      border: '1px solid #3a404a', borderRadius: '3px', cursor: 'pointer', display: 'none' });
    wireBtn.textContent = '▦';
    wireBtn.title = texts.wire;
    root.appendChild(wireBtn);

    let disposed = false;
    const cleanups = [];
    const handle = {
      dispose() {
        if (disposed) return;
        disposed = true;
        cleanups.splice(0).reverse().forEach((f) => { try { f(); } catch (_) { /* already released */ } });
        root.remove();
      },
    };

    sides.forEach((s) => { s.msg.textContent = s.buf ? '…' : texts.empty; });
    if (!sides.some((s) => s.buf)) return handle;

    let T;
    try {
      T = await loadThree();
    } catch (e) {
      sides.forEach((s) => { if (s.buf) s.msg.textContent = `${texts.error}: ${e.message}`; });
      return handle;
    }
    if (disposed) return handle;

    // --- models ---
    const material = new T.MeshStandardMaterial({ color: 0xc9c9c9, roughness: 0.85, metalness: 0, side: T.DoubleSide });
    cleanups.push(() => material.dispose());
    for (const s of sides) {
      if (!s.buf) continue;
      try {
        s.model = parseFbx(T, s.buf, material);
        s.msg.style.display = 'none';
        s.stats.textContent = `${fmt(s.model.tris)} ${texts.tris} · ${fmt(s.model.verts)} ${texts.verts}`;
      } catch (e) {
        const why = String((e && e.message) || e).replace(/^THREE\.FBXLoader:\s*/, '').slice(0, 120);
        s.msg.textContent = `${texts.error}: ${why}`;
      }
    }
    const loaded = sides.filter((s) => s.model);
    cleanups.push(() => loaded.forEach((s) => s.model.root.traverse((o) => { if (o.geometry) o.geometry.dispose(); })));
    if (!loaded.length) return handle;

    // --- common bounds, scenes ---
    const box = new T.Box3();
    loaded.forEach((s) => box.union(s.model.box));
    const target = box.getCenter(new T.Vector3());
    const size = box.getSize(new T.Vector3());
    const radius = Math.max(size.length() / 2, 1e-4);
    const lightOffsets = [new T.Vector3(1.2, 1.6, 1.0), new T.Vector3(-1.4, 0.2, 0.6)];
    for (const s of loaded) {
      const scene = new T.Scene();
      scene.background = new T.Color(BG);
      scene.add(new T.HemisphereLight(0xdfe6ef, 0x2a2d33, 1.1));
      const key = new T.DirectionalLight(0xffffff, 1.8), fill = new T.DirectionalLight(0xcfd8e6, 0.5);
      scene.add(key, key.target, fill, fill.target);
      const grid = new T.GridHelper(radius * 6, 24, 0x3a404a, 0x2a2f37);
      grid.position.set(target.x, box.min.y, target.z);
      scene.add(grid);
      cleanups.push(() => { grid.geometry.dispose(); grid.material.dispose(); });
      scene.add(s.model.root);
      s.scene = scene;
      s.lights = [key, fill];
    }

    // --- renderer: one context for both sides ---
    let renderer;
    try {
      renderer = new T.WebGLRenderer({ canvas, antialias: true });
    } catch (e) {
      loaded.forEach((s) => { s.msg.style.display = ''; s.msg.textContent = `${texts.error}: WebGL`; });
      return handle;
    }
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setScissorTest(true);
    renderer.setClearColor(new T.Color(GAP_BG), 1);
    cleanups.push(() => { renderer.dispose(); renderer.forceContextLoss(); });

    const camera = new T.PerspectiveCamera(35, 1, radius / 100, radius * 100);
    const sph = new T.Spherical(radius / Math.tan(T.MathUtils.degToRad(35 / 2)) * 1.15, Math.PI / 2.6, Math.PI / 5);
    const minR = radius * 0.05, maxR = radius * 40;

    let frame = 0;
    function requestRender() { if (!frame && !disposed) frame = requestAnimationFrame(draw); }
    cleanups.push(() => { if (frame) cancelAnimationFrame(frame); frame = 0; });

    function draw() {
      frame = 0;
      if (disposed) return;
      const cr = canvas.getBoundingClientRect();
      const w = Math.round(cr.width), h = Math.round(cr.height);
      if (w < 2 || h < 2) return;
      const cur = renderer.getSize(new T.Vector2());
      if (cur.x !== w || cur.y !== h) renderer.setSize(w, h, false);
      renderer.setScissor(0, 0, w, h);
      renderer.setViewport(0, 0, w, h);
      renderer.clear();
      camera.position.setFromSpherical(sph).add(target);
      camera.lookAt(target);
      camera.updateMatrixWorld();
      for (const s of loaded) {
        const r = s.view.getBoundingClientRect();
        const x = r.left - cr.left, y = cr.bottom - r.bottom, vw = r.width, vh = r.height;
        if (vw < 1 || vh < 1) continue;
        camera.aspect = vw / vh;
        camera.updateProjectionMatrix();
        s.lights.forEach((l, i) => {
          l.position.copy(lightOffsets[i]).multiplyScalar(radius * 4).applyQuaternion(camera.quaternion).add(target);
          l.target.position.copy(target);
          l.target.updateMatrixWorld();
        });
        renderer.setViewport(x, y, vw, vh);
        renderer.setScissor(x, y, vw, vh);
        renderer.render(s.scene, camera);
      }
    }

    // --- controls: one camera for both sides ---
    let drag = null;
    function on(target_, type, fn, o) {
      target_.addEventListener(type, fn, o);
      cleanups.push(() => target_.removeEventListener(type, fn, o));
    }
    function pan(dx, dy) {
      const h = canvas.clientHeight || 1;
      const k = (2 * sph.radius * Math.tan(T.MathUtils.degToRad(camera.fov / 2))) / h;
      const rightV = new T.Vector3().setFromMatrixColumn(camera.matrixWorld, 0);
      const upV = new T.Vector3().setFromMatrixColumn(camera.matrixWorld, 1);
      target.addScaledVector(rightV, -dx * k).addScaledVector(upV, dy * k);
    }
    on(root, 'pointerdown', (e) => {
      if (e.target === wireBtn) { e.stopPropagation(); return; }
      stop(e);
      drag = { id: e.pointerId, x: e.clientX, y: e.clientY, mode: e.button === 0 && !e.shiftKey ? 'orbit' : 'pan' };
      try { root.setPointerCapture(e.pointerId); } catch (_) { /* not critical */ }
    });
    on(root, 'pointermove', (e) => {
      e.stopPropagation();
      if (!drag || e.pointerId !== drag.id) return;
      if (e.cancelable) e.preventDefault();
      const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
      drag.x = e.clientX; drag.y = e.clientY;
      if (drag.mode === 'orbit') {
        sph.theta -= dx * 0.01;
        sph.phi = Math.min(Math.PI - 0.01, Math.max(0.01, sph.phi - dy * 0.01));
      } else {
        pan(dx, dy);
      }
      requestRender();
    });
    const end = (e) => {
      e.stopPropagation();
      if (drag && e.pointerId === drag.id) {
        try { root.releasePointerCapture(e.pointerId); } catch (_) { /* already released */ }
        drag = null;
      }
    };
    on(root, 'pointerup', end);
    on(root, 'pointercancel', end);
    on(root, 'wheel', (e) => {
      stop(e);
      const d = e.deltaMode === 1 ? e.deltaY * 16 : e.deltaMode === 2 ? e.deltaY * 400 : e.deltaY;
      sph.radius = Math.min(maxR, Math.max(minR, sph.radius * Math.exp(d * 0.0015)));
      requestRender();
    }, { passive: false });
    ['mousedown', 'mousemove', 'mouseup', 'click', 'dblclick', 'contextmenu', 'auxclick'].forEach((t) =>
      on(root, t, (e) => { if (e.target === wireBtn && t === 'click') { e.stopPropagation(); return; } stop(e); }));

    wireBtn.style.display = '';
    on(wireBtn, 'click', () => {
      material.wireframe = !material.wireframe;
      wireBtn.style.background = material.wireframe ? 'rgba(70,90,120,0.95)' : 'rgba(40,44,52,0.85)';
      requestRender();
    });

    const ro = new ResizeObserver(requestRender);
    ro.observe(root);
    cleanups.push(() => ro.disconnect());

    requestRender();
    return handle;
  }

  window.lcmMeshPair = { mount };
})();
