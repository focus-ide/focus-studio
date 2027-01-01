// A 3D file: the left button turns it, the right one leads the light around it, the middle one moves it, the wheel brings it nearer; W A S D fly
// through it. Shown in a window of the Result frame, or (hosted) by Focus's own window: in a square of the Workflow frame ("box"), large over the
// page ("pop"), or only for its picture ("shot"). Reading: modelRead.js.
import * as T from "./vendor/three/three.module.min.js";
import { facts } from "./modelFacts.js";
import { mouseHint } from "./modelMouse.js";
import { GROUNDS, lookOn, LOOKS, panel, pressLook, tintOf } from "./modelPanel.js";
import { forget, onPicture, read } from "./modelRead.js";

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
/** The picture of a model: its size in points; how much of it the model may take. */
const SHOT = [960, 640], FILL = 0.86;
/** Cut out: from so far above, and the turns to choose from (radians). */
const CUT_PITCH = 0.26, CUT_YAWS = [-0.95, -0.75, -0.55, -0.38, 0.38, 0.55, 0.75, 0.95];
/** Where the light stands is shown by a mark: its way from the middle to the edge is this share of the smaller side, the edge is so far around the model (radians). */
const REACH = 0.43, AROUND = 2.75;
const SUN = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="12" r="4.2"/><path d="M12 2.500v2.500M12 19v2.500M2.500 12H5M19 12h2.500M5.300 5.300l1.800 1.800M16.900 16.900l1.800 1.800M5.300 18.700l1.800-1.800M16.900 7.100l1.800-1.800"/></svg>';
/** The mark goes so long after the light was moved. */
const SUN_MS = 1300;
/** So many models are kept read, to go from one to another at once. */
const KEPT = 3;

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

/** host: Focus's window around this page: as - "box", "pop" or "shot"; set - the settings the user left; shot - it has no picture of this model yet; tell - says
 *  something to it, hear - what it says. all: the files it may go to. */
export async function show(box, file, { t, say, host, all }) {
  const wait = host ? undefined : say(t.reading), as = host?.as ?? "", hosted = !!host;
  let m = await read(file, t);
  if (hosted) await Promise.race([m.ready, new Promise((ok) => setTimeout(ok, as === "shot" || as === "cut" ? 20000 : 5000))]);
  wait?.remove();

  const canvas = document.createElement("canvas");
  canvas.tabIndex = 0;
  const renderer = new T.WebGLRenderer({ canvas, antialias: true, alpha: hosted });
  renderer.toneMapping = T.NeutralToneMapping;
  renderer.toneMappingExposure = 0.8;
  const scene = new T.Scene(), sun = new T.DirectionalLight(0xffffff, 1.5), camera = new T.PerspectiveCamera(40, 1, 0.01, 1000);
  scene.environment = room(renderer);
  scene.add(sun, sun.target);
  const clay = new T.MeshStandardMaterial({ color: 0xc4c2bd, roughness: 0.9, side: T.DoubleSide }), wire = new T.MeshBasicMaterial({ wireframe: true, transparent: true });
  // the mesh lies over the surface: a little nearer to the camera, at the same place of the view
  wire.onBeforeCompile = (s) => { s.vertexShader = s.vertexShader.replace("#include <project_vertex>", "#include <project_vertex>\nmvPosition.xyz *= 0.997;\ngl_Position = projectionMatrix * mvPosition;"); };
  let mixer, grid;
  /** This model stands in the scene now. */
  const stand = () => {
    scene.add(m.root);
    mixer = m.clips.length ? new T.AnimationMixer(m.root) : undefined;
    if (mixer) mixer.clipAction(m.clips[0]).play();
  };
  stand();
  if (!hosted) {
    grid = new T.GridHelper(m.R * 8, 32, 0x3d444f, 0x2b3038);
    grid.position.set(m.mid.x, m.box.min.y - m.R * 0.002, m.mid.z);
    scene.background = new T.Color(0x1c2026);
    scene.add(grid);
  }

  // Where the camera is, in shares of a size. Models of about one size share the one of the window that leads, so what is at one place in
  // two scenes is at one place on the screen; one in metres and one in centimetres are looked at each by its own.
  let ref = { mid: m.mid, R: m.R };
  const YAW = 0.65, PITCH = -0.32, tall = Math.tan(T.MathUtils.degToRad(20));
  const dir = (s = v) => new T.Vector3(-Math.sin(s.yaw) * Math.cos(s.pitch), Math.sin(s.pitch), -Math.cos(s.yaw) * Math.cos(s.pitch));
  /** So far that all of it is seen from where it is looked at first. */
  const fit = () => {
    const to = dir({ yaw: YAW, pitch: PITCH }), right = new T.Vector3(Math.cos(YAW), 0, -Math.sin(YAW)), up = right.clone().cross(to), c = new T.Vector3();
    let far = 0.2;
    m.root.traverse((o) => {
      const at = o.isMesh && o.geometry?.getAttribute("position");
      if (at) for (let i = 0, step = Math.max(1, Math.floor(at.count / 6000)); i < at.count; i += step) {
        c.fromBufferAttribute(at, i).applyMatrix4(o.matrixWorld).sub(m.mid).divideScalar(m.R);
        far = Math.max(far, Math.abs(c.dot(right)) / (tall * SHOT[0] / SHOT[1] * FILL) - c.dot(to), Math.abs(c.dot(up)) / (tall * FILL) - c.dot(to));
      }
    });
    return far;
  };
  const start = () => ({ x: 0, y: 0, z: 0, far: hosted ? fit() : 2.9, yaw: YAW, pitch: PITCH });
  /** sun: where the light stands, seen from the camera: right and up of the middle of the view, 1 is the edge; it stays there while the model is turned. */
  const plainly = { look: "own", wire: false, bright: 0.5, tint: 0.5, ground: 1, sun: [-0.27, 0.3] };
  let v = { ...start(), ...plainly, time: 0, play: false, ...(host?.set ?? {}) }, dirty = true;
  if (v.look === "wire") Object.assign(v, { look: "none", wire: true }); // (kept from before the mesh lay over the rest)
  const redraw = () => { dirty = true; };
  onPicture(redraw);
  const aim = () => new T.Vector3(v.x, v.y, v.z).multiplyScalar(ref.R).add(ref.mid);
  const eye = () => aim().addScaledVector(dir(), -v.far * ref.R);
  /** Turns the head on its place: what is looked at moves, the camera does not. */
  const turnHead = (yaw, pitch) => { const at = dir().multiplyScalar(-v.far); v.yaw = yaw; v.pitch = pitch; const now = dir().multiplyScalar(-v.far); v.x += at.x - now.x; v.y += at.y - now.y; v.z += at.z - now.z; };

  /** Draws it once, w by h points. */
  let sized = "";
  function draw(w, h, px) {
    const size = `${w} ${h} ${px}`;
    if (size !== sized) {
      sized = size;
      renderer.setPixelRatio(px);
      renderer.setSize(w, h, false);
      camera.aspect = w / h;
      camera.fov = T.MathUtils.radToDeg(2 * Math.atan(tall * Math.max(1, (h / w) * (hosted ? SHOT[0] / SHOT[1] : 1)))); // a narrow one: its width has to hold it
    }
    camera.near = ref.R / 500;
    camera.far = ref.R * Math.max(60, v.far * 2);
    camera.updateProjectionMatrix();
    camera.position.copy(eye());
    camera.rotation.set(v.pitch, v.yaw, 0, "YXZ");
    camera.updateMatrixWorld();
    const [sx, sy] = v.sun, way = Math.hypot(sx, sy), around = way * AROUND, k = way ? Math.sin(around) / way : 0, strong = 2 ** ((v.bright - 0.5) * 4);
    sun.position.set(sx * k, sy * k, Math.cos(around)).applyQuaternion(camera.quaternion).multiplyScalar(m.R * 4).add(m.mid);
    sun.target.position.copy(m.mid);
    sun.color.setRGB(...tintOf(v.tint), T.SRGBColorSpace);
    sun.intensity = 1.9 * strong;
    scene.environmentIntensity = 0.55 * strong ** 0.6;
    if (hosted) scene.environmentRotation.set(0, v.yaw - YAW, 0); // the lamps stand where they stood, the model is what turns
    mixer?.setTime(v.time);
    scene.overrideMaterial = v.look === "clay" ? clay : null;
    m.root.visible = v.look !== "none";
    renderer.render(scene, camera);
    m.root.visible = true;
    if (!v.wire) return;
    const bare = v.look === "none", behind = scene.background;
    wire.color.set(bare ? (hosted && v.ground > 1 ? 0x2b5fa8 : 0x9fc3ff) : v.look === "clay" ? 0x24569c : 0x62abff);
    wire.opacity = bare ? 1 : 0.6;
    scene.overrideMaterial = wire;
    scene.background = null; // (it would wipe out what is there)
    renderer.autoClear = false;
    if (grid) grid.visible = false;
    renderer.render(scene, camera);
    if (grid) grid.visible = true;
    renderer.autoClear = true;
    scene.background = behind;
  }
  /** Its picture, as it is seen at first, whatever it is like now. */
  const shoot = () => {
    const now = v;
    v = { ...start(), ...plainly, time: 0, play: false };
    draw(...SHOT, 1);
    v = now;
    dirty = true;
    return new Promise((ok) => canvas.toBlob((b) => (b ? b.arrayBuffer().then(ok) : ok(undefined)), "image/webp", 0.9));
  };
  /** The model alone: of several turns the one whose outline fills its box best and is seen well from the side, cut out along its edge. */
  const cut = () => {
    const cam = new T.OrthographicCamera(-1, 1, 1, -1, 0.01, 1000), c = m.box.getCenter(new T.Vector3()), r = m.box.getSize(new T.Vector3()).length() / 2;
    renderer.toneMappingExposure = 1.05;
    const at = (yaw, px) => {
      cam.position.set(Math.sin(yaw) * Math.cos(CUT_PITCH), Math.sin(CUT_PITCH), Math.cos(yaw) * Math.cos(CUT_PITCH)).multiplyScalar(r * 6).add(c);
      cam.lookAt(c);
      Object.assign(cam, { left: -r, right: r, top: r, bottom: -r, near: r / 50, far: r * 20 });
      cam.updateProjectionMatrix();
      cam.updateMatrixWorld();
      sun.position.set(-0.5, 0.75, 1).applyQuaternion(cam.quaternion).multiplyScalar(r * 4).add(c);
      sun.target.position.copy(c);
      sun.intensity = 2.6;
      scene.environmentIntensity = 0.75;
      scene.environmentRotation.set(0, yaw - YAW, 0);
      renderer.setPixelRatio(1);
      renderer.setSize(px, px, false);
      renderer.render(scene, cam);
      const k = document.createElement("canvas"), g = k.getContext("2d", { willReadFrequently: true });
      k.width = k.height = px;
      g.drawImage(canvas, 0, 0);
      const d = g.getImageData(0, 0, px, px).data;
      let x0 = px, x1 = 0, y0 = px, y1 = 0, n = 0;
      for (let y = 0; y < px; y++) for (let x = 0; x < px; x++) if (d[(y * px + x) * 4 + 3] > 40) { n++; x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
      return { k, x0, y0, w: Math.max(1, x1 - x0 + 1), h: Math.max(1, y1 - y0 + 1), n };
    };
    let best;
    for (const yaw of CUT_YAWS) {
      const o = at(yaw, 96), a = o.w / o.h, v = (o.n / (96 * 96)) * 0.6 + (o.n / (o.w * o.h)) * 0.5 + Math.min(a, 1 / a) * 0.5 - Math.abs(Math.abs(yaw) - 0.6) * 0.16;
      if (!best || v > best.v + 0.004) best = { v, yaw };
    }
    const o = at(best.yaw, 720), out = document.createElement("canvas");
    // its shadow is a part of the picture
    const side = Math.round(o.h * 0.05), g = out.getContext("2d");
    out.width = o.w + 2 * side;
    out.height = Math.round(o.h * 1.09);
    Object.assign(g, { shadowColor: "rgba(0,0,0,.6)", shadowBlur: o.h * 0.055, shadowOffsetY: o.h * 0.045 });
    g.drawImage(o.k, o.x0, o.y0, o.w, o.h, side, 0, o.w, o.h);
    return new Promise((ok) => out.toBlob((b) => (b ? b.arrayBuffer().then(ok) : ok(undefined)), "image/webp", 0.92));
  };
  if (as === "shot" || as === "cut") {
    host.tell({ shot: await (as === "cut" ? cut() : shoot()), tris: m.tris });
    renderer.dispose();
    renderer.forceContextLoss();
    return;
  }
  if (host?.shot) void shoot().then((bytes) => host.tell({ shot: bytes, tris: m.tris }));
  box.append(canvas);

  // ---- what stands over it ----
  const mark = document.createElement("div"), hint = as === "box" ? undefined : mouseHint(box, t);
  let told = () => {}, tells = () => {}, markTimer = 0;
  mark.className = "sun";
  mark.innerHTML = SUN;
  box.append(mark);
  /** ms: it goes after so long, 0: not yet. */
  const sunSeen = (ms = SUN_MS) => { mark.classList.add("on"); clearTimeout(markTimer); if (ms) markTimer = setTimeout(() => mark.classList.remove("on"), ms); };
  if (hosted) {
    const ground = () => { const [mid, edge] = GROUNDS[v.ground] ?? GROUNDS[1]; document.body.style.background = `radial-gradient(circle at 50% 45%, ${mid}, ${edge} 78%)`; document.body.classList.toggle("pale", v.ground > 1); };
    document.body.classList.add("hosted", as);
    ground();
    if (as === "pop") {
      const keep = () => host.tell({ set: { look: v.look, wire: v.wire, bright: v.bright, tint: v.tint, ground: v.ground, folded: !!v.folded } }); // for the next time
      told = panel(box, t, () => v, (x) => { v = { ...v, ...x }; dirty = true; told(); ground(); if (!("play" in x)) keep(); }, m.clips.length > 0);
      told();
      tells = facts(box, t, !!v.folded, (folded) => { v.folded = folded; keep(); });
      tells(m);
      sunSeen(2600);
    }
  } else {
    const foot = document.createElement("div"), count = document.createElement("span");
    foot.className = "foot";
    const button = (text, tip, fn) => { const b = document.createElement("button"); b.textContent = text; b.title = tip; b.addEventListener("click", () => { fn(); dirty = true; }); foot.append(b); return b; };
    const looks = LOOKS(t).map(([k, w]) => [k, button(w, "", () => { Object.assign(v, pressLook(v, k)); })]);
    const playB = mixer && button("▶", t.anim, () => { v.play = !v.play; });
    button("⌂", t.home, () => { v = { ...v, ...start(), sun: plainly.sun }; });
    count.className = "n";
    count.textContent = `${m.tris.toLocaleString()} ${t.tris}`;
    foot.prepend(count);
    box.append(foot);
    told = () => { for (const [k, b] of looks) b.classList.toggle("on", lookOn(v, k)); if (playB) { playB.textContent = v.play ? "❚❚" : "▶"; playB.classList.toggle("on", v.play); } };
  }

  // ---- the hand ----
  let drag, glide;
  const keys = new Set(), FLY = { KeyW: [0, 0, 1], KeyS: [0, 0, -1], KeyA: [-1, 0, 0], KeyD: [1, 0, 0], KeyE: [0, 1, 0], KeyQ: [0, -1, 0], ...(hosted ? {} : { ArrowUp: [0, 0, 1], ArrowDown: [0, 0, -1], ArrowLeft: [-1, 0, 0], ArrowRight: [1, 0, 0] }) };
  let flying = false, speed = 1;
  /** In a square of the scheme the middle button drags the scheme, the window around hears where the hand is. */
  let pan;
  canvas.addEventListener("pointerdown", (e) => {
    if (drag || pan !== undefined) return;
    if (as === "box" && e.button === 1) { pan = e.pointerId; canvas.setPointerCapture(pan); canvas.style.cursor = "grabbing"; host.tell({ pan: { x: e.screenX, y: e.screenY } }); return; }
    canvas.focus();
    canvas.setPointerCapture(e.pointerId);
    glide = undefined;
    drag = { x: e.clientX, y: e.clientY, button: e.button, does: e.button === 2 ? "light" : e.button || e.shiftKey ? "move" : "turn", moved: false, id: e.pointerId };
  });
  canvas.addEventListener("mousedown", (e) => { if (e.button === 1) e.preventDefault(); }); // no scrolling by the middle button
  /** What a point of the screen is long at the distance of what is looked at, in shares of the size. */
  const point = () => (2 * v.far * Math.tan(T.MathUtils.degToRad(camera.fov / 2))) / canvas.clientHeight;
  /** Right and up as the camera sees it. */
  const shift = (x, y) => { const by = new T.Vector3().setFromMatrixColumn(camera.matrixWorld, 0).multiplyScalar(x).add(new T.Vector3().setFromMatrixColumn(camera.matrixWorld, 1).multiplyScalar(y)); v.x += by.x; v.y += by.y; v.z += by.z; };
  canvas.addEventListener("pointermove", (e) => {
    if (e.pointerId === pan) host.tell({ pan: { x: e.screenX, y: e.screenY } });
    if (!drag || e.pointerId !== drag.id) return;
    const dx = e.clientX - drag.x, dy = e.clientY - drag.y, k = Math.PI / Math.max(300, canvas.clientHeight);
    if (!drag.moved) {
      if (Math.hypot(dx, dy) < 3) return;
      drag.moved = true;
      hint?.hold(drag.does);
    }
    drag.x = e.clientX;
    drag.y = e.clientY;
    if (drag.does === "move") shift(-dx * point(), dy * point());
    else if (drag.does === "light") { // the mark goes with the hand
      const reach = REACH * Math.min(canvas.clientWidth, canvas.clientHeight), x = v.sun[0] + dx / reach, y = v.sun[1] - dy / reach, far = Math.max(1, Math.hypot(x, y));
      v.sun = [x / far, y / far];
      sunSeen(0);
    } else {
      const yaw = v.yaw - dx * k, pitch = clamp(v.pitch - dy * k, -1.55, 1.55);
      if (flying) turnHead(yaw, pitch); else { v.yaw = yaw; v.pitch = pitch; }
    }
    dirty = true;
  });
  for (const type of ["pointerup", "pointercancel", "lostpointercapture"]) canvas.addEventListener(type, (e) => {
    if (e.pointerId === pan) { pan = undefined; canvas.style.cursor = ""; host.tell({ pan: null }); }
    if (!drag || e.pointerId !== drag.id) return;
    const { moved, button, does } = drag;
    drag = undefined;
    hint?.hold();
    if (does === "light" && moved) sunSeen();
    if (as === "box" && !moved && !button && type === "pointerup") host.tell({ open: true });
  });
  canvas.addEventListener("contextmenu", (e) => e.preventDefault());
  canvas.addEventListener("wheel", (e) => {
    if (as === "box" && !e.ctrlKey) return; // there the wheel scrolls the scheme
    e.preventDefault();
    glide = undefined;
    const d = e.deltaY * (e.deltaMode ? 30 : 1);
    if (flying && keys.size) speed = clamp(speed * Math.exp(-d * 0.0015), 0.05, 20); // in flight: faster, slower
    else if (flying) { const by = dir().multiplyScalar(-d * 0.0012 * speed); v.x += by.x; v.y += by.y; v.z += by.z; }
    else { // what is under the mouse stays under it
      const r = canvas.getBoundingClientRect(), one = point(), far = clamp(v.far * Math.exp(d * (e.ctrlKey ? 0.004 : 0.0012)), 0.02, 40), part = 1 - far / v.far;
      shift((e.clientX - r.left - r.width / 2) * one * part, (r.height / 2 - (e.clientY - r.top)) * one * part);
      v.far = far;
    }
    hint?.wheel();
    dirty = true;
  }, { passive: false });
  if (as === "pop") canvas.addEventListener("dblclick", () => { // back to how it was seen at first
    flying = false;
    glide = { at: performance.now(), from: { ...v }, to: start() };
    glide.to.yaw += Math.round((v.yaw - glide.to.yaw) / (2 * Math.PI)) * 2 * Math.PI;
    dirty = true;
  });
  // a double click: what is under it is turned around from now on
  else if (!hosted) canvas.addEventListener("dblclick", (e) => {
    const r = canvas.getBoundingClientRect(), ray = new T.Raycaster();
    ray.setFromCamera(new T.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, 1 - ((e.clientY - r.top) / r.height) * 2), camera);
    const hit = ray.intersectObject(m.root, true)[0];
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
  if (as !== "box") addEventListener("keydown", (e) => { if (!FLY[e.code] || e.ctrlKey || e.altKey || e.metaKey) return; e.preventDefault(); if (!flying) { flying = true; speed = clamp(v.far / 3, 0.05, 1); } keys.add(e.code); });
  addEventListener("keyup", (e) => keys.delete(e.code));
  addEventListener("blur", () => keys.clear());
  let fast = false;
  for (const type of ["keydown", "keyup"]) addEventListener(type, (e) => { fast = e.shiftKey; });

  // ---- the frames ----
  let last = performance.now(), shown = "", first = true;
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
    if (glide) {
      const k = matchMedia("(prefers-reduced-motion: reduce)").matches ? 1 : clamp((now - glide.at) / 340, 0, 1), e = 1 - (1 - k) ** 3;
      for (const key of ["x", "y", "z", "far", "yaw", "pitch"]) v[key] = glide.from[key] + (glide.to[key] - glide.from[key]) * e;
      if (k === 1) glide = undefined;
      dirty = true;
    }
    if (mixer && v.play) { v.time += dt; dirty = true; }
    const w = canvas.clientWidth, h = canvas.clientHeight, px = Math.min(devicePixelRatio, 2);
    if (w < 2 || h < 2) return;
    const size = `${w} ${h} ${px}`;
    if (!dirty && size === shown) return;
    dirty = false;
    shown = size;
    if (!hosted) told();
    draw(w, h, px);
    const reach = REACH * Math.min(w, h);
    mark.style.transform = `translate(${(w / 2 + v.sun[0] * reach).toFixed(1)}px, ${(h / 2 - v.sun[1] * reach).toFixed(1)}px)`;
    mark.style.color = `rgb(${tintOf(v.tint).map((x) => Math.round(x * 255)).join(" ")})`;
    if (first) { first = false; host?.tell({ ready: true, tris: m.tris }); }
  }
  requestAnimationFrame(frame);
  canvas.addEventListener("webglcontextrestored", redraw);

  // ---- from one model to another ----
  const kept = new Map([[file.url, m]]);
  let wanted = file.url;
  /** Another one stands in its place: turned, moved and lit as this one is. */
  async function turnTo(other) {
    wanted = other.url;
    const next = kept.get(other.url) ?? await read(other, t);
    await Promise.race([next.ready, new Promise((ok) => setTimeout(ok, 5000))]);
    kept.delete(other.url);
    kept.set(other.url, next);
    if (wanted !== other.url) return;
    if (next !== m) {
      scene.remove(m.root);
      m = next;
      stand();
      tells(m);
      if (!(m.R / ref.R > 0.4 && m.R / ref.R < 2.5 && m.mid.distanceTo(ref.mid) < 0.6 * ref.R)) ref = { mid: m.mid, R: m.R };
      dirty = true;
      for (const [url, x] of kept) if (kept.size > KEPT && x !== m) { kept.delete(url); forget(x); }
    }
    host.tell({ stands: all.indexOf(other), tris: m.tris });
  }
  host?.hear((x) => { if (all[x.go]) turnTo(all[x.go]).catch((e) => host.tell({ failed: String(e?.message ?? e), at: x.go })); });

  window.focusView = {
    get: () => ({ ...v, ref: [...ref.mid.toArray(), ref.R] }),
    set: ({ ref: r, ...s }) => { const like = r && r[3] / m.R > 0.4 && r[3] / m.R < 2.5; ref = like ? { mid: new T.Vector3(r[0], r[1], r[2]), R: r[3] } : { mid: m.mid, R: m.R }; v = { ...v, ...s }; dirty = true; },
  };
}
