// A 3D file: turned, moved and zoomed by the mouse, flown through by W A S D. GLB, GLTF, FBX, OBJ and STL, with their colours and pictures.
import * as T from "./vendor/three/three.module.min.js";

const ext = (name) => name.slice(name.lastIndexOf(".") + 1).toLowerCase();
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

// ---------- reading ----------

async function glb(url) {
  const { GLTFLoader } = await import("./vendor/three/addons/loaders/GLTFLoader.js");
  const g = await new GLTFLoader().loadAsync(url);
  return { root: g.scene, clips: g.animations };
}

let fbxLib;
/** The reader of FBX is a bundle with a three.js of its own (views/shared): its meshes are made anew with ours. */
async function fbx(url) {
  fbxLib ??= new Promise((ok, no) => { const s = document.createElement("script"); s.src = "shared/vendor/three-fbx.min.js"; s.onload = () => ok(window.__lcmThree); s.onerror = no; document.head.append(s); });
  const L = await fbxLib, manager = new L.LoadingManager();
  manager.setURLModifier(() => "data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7"); // its pictures are asked for below
  const src = new L.FBXLoader(manager).parse(await (await fetch(url)).arrayBuffer(), ""), root = new T.Group(), done = new Map();
  src.updateMatrixWorld(true);
  const material = (m) => {
    if (done.has(m)) return done.get(m);
    const c = m.color ? new T.Color(m.color.r, m.color.g, m.color.b) : new T.Color(0xb9bec6);
    const out = new T.MeshStandardMaterial({ color: c, roughness: 0.75, metalness: 0, side: T.DoubleSide, transparent: m.transparent, opacity: m.opacity ?? 1, vertexColors: !!m.vertexColors });
    const name = (x) => String(x?.name ?? "").split(/[\\/]/).pop();
    if (m.map && name(m.map)) { picture(url, name(m.map)).then((p) => { if (p) { p.wrapS = p.wrapT = T.RepeatWrapping; p.colorSpace = T.SRGBColorSpace; out.map = p; out.color.set(0xffffff); out.needsUpdate = true; redraw(); } }); }
    done.set(m, out);
    return out;
  };
  src.traverse((o) => {
    if (!o.isMesh || !o.geometry?.getAttribute("position")) return;
    const g = new T.BufferGeometry();
    for (const [k, a] of Object.entries(o.geometry.attributes)) if (!/^skin/.test(k)) g.setAttribute(k, new T.BufferAttribute(a.array, a.itemSize, a.normalized));
    if (o.geometry.index) g.setIndex(new T.BufferAttribute(o.geometry.index.array, 1));
    for (const x of o.geometry.groups) g.addGroup(x.start, x.count, x.materialIndex);
    const mesh = new T.Mesh(g, Array.isArray(o.material) ? o.material.map(material) : material(o.material));
    mesh.matrixAutoUpdate = false;
    mesh.matrix.fromArray(o.matrixWorld.elements);
    root.add(mesh);
  });
  return { root, clips: [] };
}
/** A picture that lies with the model, or in a folder of pictures beside it. */
async function picture(url, name) {
  for (const dir of ["", "textures/", "Textures/", "../textures/", "../Textures/"]) {
    const at = new URL(dir + encodeURIComponent(name), new URL(url, location.href)).href;
    const p = await new T.TextureLoader().loadAsync(at).catch(() => undefined);
    if (p) return p;
  }
  return undefined;
}

async function obj(url) {
  const text = await (await fetch(url)).text(), v = [], vt = [], vn = [], parts = new Map(), mats = new Map();
  let part = "";
  const into = () => { if (!parts.has(part)) parts.set(part, { p: [], u: [], n: [] }); return parts.get(part); };
  for (const line of text.split(/\r?\n/)) {
    const [k, ...a] = line.trim().split(/\s+/);
    if (k === "v") v.push(a.slice(0, 3).map(Number));
    else if (k === "vt") vt.push([Number(a[0]), Number(a[1] ?? 0)]);
    else if (k === "vn") vn.push(a.slice(0, 3).map(Number));
    else if (k === "usemtl") part = a.join(" ");
    else if (k === "mtllib") await mtl(new URL(encodeURIComponent(a.join(" ")), new URL(url, location.href)).href, mats, url).catch(() => undefined);
    else if (k === "f") {
      const at = into(), pts = a.map((x) => x.split("/").map((s) => (s ? Number(s) : 0))), of = (l, i) => l[i < 0 ? l.length + i : i - 1];
      for (let i = 1; i + 1 < pts.length; i++) for (const [p, u, n] of [pts[0], pts[i], pts[i + 1]]) {
        at.p.push(...(of(v, p) ?? [0, 0, 0]));
        at.u.push(...(u ? of(vt, u) ?? [0, 0] : [0, 0]));
        if (n) at.n.push(...(of(vn, n) ?? [0, 0, 0]));
      }
    }
  }
  const root = new T.Group();
  for (const [name, x] of parts) {
    const g = new T.BufferGeometry();
    g.setAttribute("position", new T.Float32BufferAttribute(x.p, 3));
    g.setAttribute("uv", new T.Float32BufferAttribute(x.u, 2));
    if (x.n.length === x.p.length) g.setAttribute("normal", new T.Float32BufferAttribute(x.n, 3)); else g.computeVertexNormals();
    root.add(new T.Mesh(g, mats.get(name) ?? new T.MeshStandardMaterial({ color: 0xb9bec6, roughness: 0.8, side: T.DoubleSide })));
  }
  return { root, clips: [] };
}
async function mtl(at, mats, url) {
  const r = await fetch(at);
  if (!r.ok) return;
  let m;
  for (const line of (await r.text()).split(/\r?\n/)) {
    const [k, ...a] = line.trim().split(/\s+/);
    if (k === "newmtl") mats.set(a.join(" "), (m = new T.MeshStandardMaterial({ roughness: 0.75, side: T.DoubleSide })));
    else if (m && k === "Kd") m.color.setRGB(...a.slice(0, 3).map(Number), T.SRGBColorSpace);
    else if (m && k === "d" && Number(a[0]) < 1) Object.assign(m, { transparent: true, opacity: Number(a[0]) });
    else if (m && k === "map_Kd") { const mine = m; void picture(url, a.at(-1).split(/[\\/]/).pop()).then((p) => { if (p) { p.colorSpace = T.SRGBColorSpace; p.wrapS = p.wrapT = T.RepeatWrapping; Object.assign(mine, { map: p, needsUpdate: true }); redraw(); } }); }
  }
}

async function stl(url) {
  const buf = await (await fetch(url)).arrayBuffer(), d = new DataView(buf), n = buf.byteLength > 84 ? d.getUint32(80, true) : 0, p = [];
  if (n && 84 + n * 50 === buf.byteLength) for (let i = 0; i < n; i++) for (let k = 0; k < 9; k++) p.push(d.getFloat32(84 + i * 50 + 12 + k * 4, true));
  else for (const m of new TextDecoder().decode(buf).matchAll(/vertex\s+(\S+)\s+(\S+)\s+(\S+)/g)) p.push(Number(m[1]), Number(m[2]), Number(m[3]));
  const g = new T.BufferGeometry();
  g.setAttribute("position", new T.Float32BufferAttribute(p, 3));
  g.computeVertexNormals();
  const root = new T.Group();
  root.add(new T.Mesh(g, new T.MeshStandardMaterial({ color: 0xb9bec6, roughness: 0.8, side: T.DoubleSide })));
  root.rotation.x = -Math.PI / 2; // its up is Z
  return { root, clips: [] };
}
const READ = { glb, gltf: glb, fbx, obj, stl };

// ---------- showing ----------

let redraw = () => {};

/** A plain bright room: metal has something to mirror. */
function room(renderer) {
  const s = new T.Scene(), g = new T.BoxGeometry(), wall = new T.Mesh(g, new T.MeshBasicMaterial({ color: 0x5a6069, side: T.BackSide }));
  wall.scale.setScalar(20);
  s.add(wall);
  for (const [x, y, z, w, h, d, k] of [[0, 9.5, 0, 9, 0.2, 9, 9], [-9.5, 3, 2, 0.2, 7, 7, 4], [9.5, 2, -3, 0.2, 5, 9, 2.5], [2, 2, 9.5, 8, 5, 0.2, 1.6], [0, -9.8, 0, 18, 0.2, 18, 0.35]]) {
    const m = new T.Mesh(g, new T.MeshBasicMaterial({ color: new T.Color(k, k, k) }));
    m.position.set(x, y, z);
    m.scale.set(w, h, d);
    s.add(m);
  }
  const pm = new T.PMREMGenerator(renderer), out = pm.fromScene(s, 0.03).texture;
  pm.dispose();
  return out;
}

export async function show(box, file, { t, say }) {
  const wait = say(t.reading), read = READ[ext(file.name)];
  if (!read) throw new Error(t.noView);
  const { root, clips } = await read(file.url);
  const drop = [];
  let tris = 0;
  root.traverse((o) => {
    if (o.isLight || o.isCamera) drop.push(o);
    if (o.isMesh && o.geometry?.getAttribute("position")) tris += Math.floor((o.geometry.index?.count ?? o.geometry.getAttribute("position").count) / 3) * (o.isInstancedMesh ? o.count : 1);
  });
  for (const o of drop) o.parent?.remove(o);
  root.updateMatrixWorld(true);
  const bounds = new T.Box3().setFromObject(root);
  if (bounds.isEmpty()) throw new Error(t.empty3d);

  const canvas = document.createElement("canvas"), foot = document.createElement("div");
  canvas.tabIndex = 0;
  foot.className = "foot";
  const renderer = new T.WebGLRenderer({ canvas, antialias: true });
  renderer.toneMapping = T.NeutralToneMapping;
  renderer.toneMappingExposure = 0.8;
  const scene = new T.Scene(), size = bounds.getSize(new T.Vector3()), R = Math.max(size.length() / 2, 1e-6), mid = bounds.getCenter(new T.Vector3());
  scene.background = new T.Color(0x1c2026);
  scene.environment = room(renderer);
  scene.environmentIntensity = 0.55;
  const sun = new T.DirectionalLight(0xffffff, 1.5);
  sun.position.copy(mid).add(new T.Vector3(1.1, 1.7, 1.3).multiplyScalar(R * 3));
  sun.target.position.copy(mid);
  const grid = new T.GridHelper(R * 8, 32, 0x3d444f, 0x2b3038);
  grid.position.set(mid.x, bounds.min.y - R * 0.002, mid.z);
  scene.add(root, sun, sun.target, grid);
  const camera = new T.PerspectiveCamera(40, 1, R / 500, R * 60);
  wait.remove();
  box.append(canvas, foot);

  // Where the camera is, in shares of a size. Models of about one size share the one of the window that leads, so what is at one place in
  // two scenes is at one place on the screen; one in metres and one in centimetres are looked at each by its own.
  let ref = { mid, R };
  const start = () => ({ x: 0, y: 0, z: 0, far: 2.9, yaw: 0.65, pitch: -0.32, look: "own", time: 0, play: false });
  let v = start(), dirty = true;
  redraw = () => { dirty = true; };
  const dir = (s = v) => new T.Vector3(-Math.sin(s.yaw) * Math.cos(s.pitch), Math.sin(s.pitch), -Math.cos(s.yaw) * Math.cos(s.pitch));
  const aim = () => new T.Vector3(v.x, v.y, v.z).multiplyScalar(ref.R).add(ref.mid);
  const eye = () => aim().addScaledVector(dir(), -v.far * ref.R);
  /** Turns the head on its place: what is looked at moves, the camera does not. */
  const turnHead = (yaw, pitch) => { const at = dir().multiplyScalar(-v.far); v.yaw = yaw; v.pitch = pitch; const now = dir().multiplyScalar(-v.far); v.x += at.x - now.x; v.y += at.y - now.y; v.z += at.z - now.z; };

  const clay = new T.MeshStandardMaterial({ color: 0xc4c2bd, roughness: 0.9, side: T.DoubleSide }), wire = new T.MeshBasicMaterial({ color: 0x9fc3ff, wireframe: true });
  const mixer = clips.length ? new T.AnimationMixer(root) : undefined;
  if (mixer) mixer.clipAction(clips[0]).play();

  // the foot: how it is drawn, the animation, the size
  const button = (text, tip, fn) => { const b = document.createElement("button"); b.textContent = text; b.title = tip; b.addEventListener("click", () => { fn(); dirty = true; }); foot.append(b); return b; };
  const looks = [["own", t.lookOwn], ["clay", t.lookClay], ["wire", t.lookWire]].map(([k, w]) => [k, button(w, "", () => { v.look = k; })]);
  const playB = mixer && button("▶", t.anim, () => { v.play = !v.play; });
  button("⌂", t.home, () => { v = { ...start(), look: v.look, time: v.time, play: v.play }; });
  const count = document.createElement("span");
  count.className = "n";
  count.textContent = `${tris.toLocaleString()} ${t.tris}`;
  foot.prepend(count);

  // ---- the hand ----
  let drag;
  const keys = new Set(), FLY = { KeyW: [0, 0, 1], KeyS: [0, 0, -1], KeyA: [-1, 0, 0], KeyD: [1, 0, 0], KeyE: [0, 1, 0], KeyQ: [0, -1, 0], ArrowUp: [0, 0, 1], ArrowDown: [0, 0, -1], ArrowLeft: [-1, 0, 0], ArrowRight: [1, 0, 0] };
  let flying = false, speed = 1;
  canvas.addEventListener("pointerdown", (e) => { canvas.focus(); canvas.setPointerCapture(e.pointerId); drag = { x: e.clientX, y: e.clientY, pan: e.button !== 0 || e.shiftKey }; });
  canvas.addEventListener("pointermove", (e) => {
    if (!drag) return;
    const dx = e.clientX - drag.x, dy = e.clientY - drag.y, k = Math.PI / Math.max(300, canvas.clientHeight);
    drag.x = e.clientX;
    drag.y = e.clientY;
    if (drag.pan) {
      const s = (2 * v.far * Math.tan(T.MathUtils.degToRad(camera.fov / 2))) / canvas.clientHeight, right = new T.Vector3().setFromMatrixColumn(camera.matrixWorld, 0), up = new T.Vector3().setFromMatrixColumn(camera.matrixWorld, 1);
      const by = right.multiplyScalar(-dx * s).add(up.multiplyScalar(dy * s));
      v.x += by.x; v.y += by.y; v.z += by.z;
    } else {
      const yaw = v.yaw - dx * k, pitch = clamp(v.pitch - dy * k, -1.55, 1.55);
      if (flying) turnHead(yaw, pitch); else { v.yaw = yaw; v.pitch = pitch; }
    }
    dirty = true;
  });
  for (const type of ["pointerup", "pointercancel"]) canvas.addEventListener(type, () => { drag = undefined; });
  canvas.addEventListener("contextmenu", (e) => e.preventDefault());
  canvas.addEventListener("wheel", (e) => {
    e.preventDefault();
    const d = e.deltaY * (e.deltaMode ? 30 : 1);
    if (flying && keys.size) speed = clamp(speed * Math.exp(-d * 0.0015), 0.05, 20); // in flight: faster, slower
    else if (flying) { const by = dir().multiplyScalar(-d * 0.0012 * speed); v.x += by.x; v.y += by.y; v.z += by.z; }
    else v.far = clamp(v.far * Math.exp(d * 0.0012), 0.02, 40);
    dirty = true;
  }, { passive: false });
  // a double click: what is under it is turned around from now on
  canvas.addEventListener("dblclick", (e) => {
    const r = canvas.getBoundingClientRect(), ray = new T.Raycaster();
    ray.setFromCamera(new T.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, 1 - ((e.clientY - r.top) / r.height) * 2), camera);
    const hit = ray.intersectObject(root, true)[0];
    if (!hit) return;
    const from = eye(), at = hit.point;
    flying = false;
    v.far = Math.max(0.02, from.distanceTo(at) / ref.R);
    const d = at.clone().sub(from).normalize();
    v.pitch = Math.asin(clamp(d.y, -1, 1));
    v.yaw = Math.atan2(-d.x, -d.z);
    const p = at.sub(ref.mid).divideScalar(ref.R);
    Object.assign(v, { x: p.x, y: p.y, z: p.z });
    dirty = true;
  });
  addEventListener("keydown", (e) => { if (!FLY[e.code] || e.ctrlKey || e.altKey || e.metaKey) return; e.preventDefault(); if (!flying) { flying = true; speed = clamp(v.far / 3, 0.05, 1); } keys.add(e.code); });
  addEventListener("keyup", (e) => keys.delete(e.code));
  addEventListener("blur", () => keys.clear());
  let fast = false;
  for (const type of ["keydown", "keyup"]) addEventListener(type, (e) => { fast = e.shiftKey; });

  // ---- the frames ----
  let last = performance.now(), shown = "";
  function frame(now) {
    requestAnimationFrame(frame);
    const dt = Math.min(0.1, (now - last) / 1000);
    last = now;
    if (keys.size) {
      const right = new T.Vector3(Math.cos(v.yaw), 0, -Math.sin(v.yaw)), go = new T.Vector3();
      for (const k of keys) { const [r, u, f] = FLY[k]; go.addScaledVector(right, r).addScaledVector(dir(), f); go.y += u; }
      go.multiplyScalar(dt * speed * (fast ? 4 : 1));
      v.x += go.x; v.y += go.y; v.z += go.z;
      dirty = true;
    }
    if (mixer && v.play) { v.time += dt; dirty = true; }
    const w = canvas.clientWidth, h = canvas.clientHeight, px = Math.min(devicePixelRatio, 2);
    if (w < 2 || h < 2) return;
    const size = `${w} ${h} ${px}`;
    if (!dirty && size === shown) return;
    dirty = false;
    if (size !== shown) { shown = size; renderer.setPixelRatio(px); renderer.setSize(w, h, false); camera.aspect = w / h; camera.fov = w < h ? T.MathUtils.radToDeg(2 * Math.atan(Math.tan(T.MathUtils.degToRad(20)) * h / w)) : 40; camera.updateProjectionMatrix(); }
    camera.position.copy(eye());
    camera.rotation.set(v.pitch, v.yaw, 0, "YXZ");
    camera.updateMatrixWorld();
    mixer?.setTime(v.time);
    scene.overrideMaterial = v.look === "own" ? null : v.look === "clay" ? clay : wire;
    for (const [k, b] of looks) b.classList.toggle("on", v.look === k);
    if (playB) { playB.textContent = v.play ? "❚❚" : "▶"; playB.classList.toggle("on", v.play); }
    renderer.render(scene, camera);
  }
  requestAnimationFrame(frame);
  canvas.addEventListener("webglcontextrestored", redraw);

  window.focusView = {
    get: () => ({ ...v, ref: [...ref.mid.toArray(), ref.R] }),
    set: ({ ref: r, ...s }) => { const like = r && r[3] / R > 0.4 && r[3] / R < 2.5; ref = like ? { mid: new T.Vector3(r[0], r[1], r[2]), R: r[3] } : { mid, R }; v = { ...v, ...s }; dirty = true; },
  };
}
