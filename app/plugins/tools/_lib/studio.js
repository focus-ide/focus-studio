// The light of the photo studio, and shots of a model for the tools that put several of them on one sheet. A tool takes it from the folder of the common things:
//   const { openStudio } = await import(job.io.url(`${job.lib}/studio.js`));

/** Build a soft studio PMREM environment so metallic PBR surfaces reflect realistic light panels. */
export function makeStudioEnv(T, renderer) {
  const s = new T.Scene();
  const boxGeo = new T.BoxGeometry();
  const wall = new T.Mesh(boxGeo, new T.MeshBasicMaterial({ color: 0x5c636d, side: T.BackSide }));
  wall.scale.setScalar(20);
  s.add(wall);
  const panels = [
    [0, 9.5, 0, 9, 0.2, 9, 8],
    [-9.5, 3, 2, 0.2, 7, 7, 4],
    [9.5, 2, -3, 0.2, 5, 9, 2.5],
    [2, 2, 9.5, 8, 5, 0.2, 1.8],
    [0, -9.8, 0, 18, 0.2, 18, 0.45],
  ];
  for (const [x, y, z, w, h, d, k] of panels) {
    const m = new T.Mesh(boxGeo, new T.MeshBasicMaterial({ color: new T.Color(k, k, k) }));
    m.position.set(x, y, z);
    m.scale.set(w, h, d);
    s.add(m);
  }
  const pm = new T.PMREMGenerator(renderer);
  const out = pm.fromScene(s, 0.03).texture;
  pm.dispose();
  boxGeo.dispose();
  return out;
}

/** The four lights of the studio, put into the scene; applyLights places them. */
export function makeLights(T, scene) {
  const lights = {
    amb: new T.AmbientLight(0xffffff, 0.5),
    key: new T.DirectionalLight(0xffffff, 1.7),
    fill: new T.DirectionalLight(0xdce8ff, 0.65),
    rim: new T.DirectionalLight(0xfff1dc, 0.95),
  };
  scene.add(lights.amb, lights.key, lights.key.target, lights.fill, lights.fill.target, lights.rim, lights.rim.target);
  return lights;
}

/** Configure studio lights according to preset, aligned to the active camera orientation. */
export function applyLights(T, lights, preset, camera, mid, R) {
  const { key, fill, rim, amb } = lights;
  const put = (light, x, y, z) => {
    light.position.set(x, y, z).applyQuaternion(camera.quaternion).multiplyScalar(R * 4).add(mid);
    light.target.position.copy(mid);
    light.target.updateMatrixWorld();
  };
  if (preset === "flat") {
    amb.intensity = 1.6;
    key.intensity = 0.55; put(key, 0.2, 0.6, 1.0);
    fill.intensity = 0.45; put(fill, -0.8, 0.2, 0.8);
    rim.intensity = 0.2; put(rim, 0, 0.8, -1.0);
  } else if (preset === "dramatic") {
    amb.intensity = 0.25;
    key.intensity = 2.6; put(key, 0.9, 0.85, 0.55);
    fill.intensity = 0.35; put(fill, -0.9, -0.2, 0.6);
    rim.intensity = 1.2; put(rim, -0.4, 0.7, -1.0);
  } else if (preset === "rim") {
    amb.intensity = 0.35;
    key.intensity = 0.9; put(key, 0.3, 0.5, 1.0);
    fill.intensity = 0.4; put(fill, -0.6, 0.2, 0.7);
    rim.intensity = 2.4; put(rim, 0.1, 0.75, -1.0);
  } else {
    // studio default
    amb.intensity = 0.55;
    key.intensity = 1.75; put(key, 0.65, 0.75, 0.85);
    fill.intensity = 0.65; put(fill, -0.85, 0.25, 0.65);
    rim.intensity = 0.95; put(rim, 0.1, 0.7, -1.0);
  }
}

/** From where a side is seen (degrees round the upright axis, then up): the thing's own left and right, as of one who wears it, with its front to +z. */
export const SIDES = {
  front: [0, 0], left: [90, 0], back: [180, 0], right: [-90, 0], top: [0, 89.9], bottom: [0, -89.9],
  "three-quarter": [35, 18], "three-quarter-left": [-35, 18], "three-quarter-back": [145, 18], "three-quarter-back-left": [-145, 18],
};
const FRONT = { "+z": 0, "-z": 180, "+x": 90, "-x": -90 };

/** Models before one camera. Lengths in millimetres, y up, as the files have it.
 *  const s = await openStudio(job); const m = await s.load(path); s.shot([m], { side: "left", mm: 0.4, w: 800, h: 900 }) - a see-through canvas. */
export async function openStudio(job, { front = "+z" } = {}) {
  const T = await import(`${job.views}/compare/vendor/three/three.module.min.js`), { openModel, measureModel } = await import(job.io.url(`${job.lib}/model.js`));
  const canvas = document.createElement("canvas"), renderer = new T.WebGLRenderer({ canvas, antialias: true, alpha: true, preserveDrawingBuffer: true }), scene = new T.Scene(), lights = makeLights(T, scene), all = [];
  renderer.setPixelRatio(1);
  renderer.toneMapping = T.NeutralToneMapping;
  renderer.toneMappingExposure = 0.9;
  renderer.setClearColor(0x000000, 0);
  scene.environment = makeStudioEnv(T, renderer);
  scene.environmentIntensity = 0.6;
  const clay = new T.MeshStandardMaterial({ color: 0xc2c6cd, roughness: 0.85, metalness: 0, side: T.DoubleSide }), wire = new T.MeshBasicMaterial({ color: 0x1e4d92, wireframe: true, transparent: true });
  wire.onBeforeCompile = (x) => { x.vertexShader = x.vertexShader.replace("#include <project_vertex>", "#include <project_vertex>\nmvPosition.xyz *= 0.9985;\ngl_Position = projectionMatrix * mvPosition;"); };
  const most = renderer.capabilities.maxTextureSize, corners = (b) => [b.min.x, b.max.x].flatMap((x) => [b.min.y, b.max.y].flatMap((y) => [b.min.z, b.max.z].map((z) => new T.Vector3(x, y, z))));
  /** The directions of a side: to the right on the picture, up, and away from the camera. */
  const turned = (side) => {
    const [yaw, up] = SIDES[side], a = T.MathUtils.degToRad(yaw + (FRONT[front] ?? 0)), b = T.MathUtils.degToRad(up);
    const ahead = new T.Vector3(-Math.sin(a) * Math.cos(b), -Math.sin(b), -Math.cos(a) * Math.cos(b)), right = new T.Vector3(Math.cos(a), 0, -Math.sin(a));
    return { ahead, right, up: right.clone().cross(ahead).normalize() };
  };
  const draw = (models, camera, w, h, mode, mid, R) => {
    if (w > most || h > most) throw new Error(`a picture of ${w}×${h} points is more than can be drawn here (${most})`);
    renderer.setSize(w, h, false);
    for (const m of all) m.root.visible = models.includes(m);
    applyLights(T, lights, "studio", camera, mid, R);
    renderer.autoClear = true;
    scene.overrideMaterial = mode === "plain" ? null : clay;
    renderer.render(scene, camera);
    if (mode === "wire") {
      // so many lines that they would run together are drawn thinner
      wire.opacity = Math.max(0.16, Math.min(0.75, 0.75 * Math.sqrt((w * h) / 24 / Math.max(1, models.reduce((n, m) => n + m.tris, 0)))));
      scene.overrideMaterial = wire;
      renderer.autoClear = false;
      renderer.render(scene, camera);
    }
    scene.overrideMaterial = null;
    const out = new OffscreenCanvas(w, h);
    out.getContext("2d").drawImage(canvas, 0, 0);
    return out;
  };
  return {
    /** { root, box (mm), size (mm), tris }; it throws as openModel does, and when nothing of the model can be seen: e.blank. */
    load: async (path) => {
      const m = await openModel(job, T, path), n = measureModel(T, m.root);
      if (n.hasNan || n.box.isEmpty() || !n.tris) throw Object.assign(new Error("there is nothing to be seen in it"), { blank: true });
      scene.add(m.root);
      const box = new T.Box3(n.box.min.clone().multiplyScalar(1000), n.box.max.clone().multiplyScalar(1000)), v = box.getSize(new T.Vector3()), made = { root: m.root, box, size: [v.x, v.y, v.z], tris: n.tris };
      all.push(made);
      return made;
    },
    /** How far these reach on the picture from their middle, to the right and up: { mid, w, h } in mm. */
    reach: (models, side) => {
      const { right, up } = turned(side), box = models.reduce((b, m) => b.union(m.box), new T.Box3()), mid = box.getCenter(new T.Vector3()), far = (v) => 2 * Math.max(...corners(box).map((c) => Math.abs(c.sub(mid).dot(v))));
      return { mid: mid.toArray(), w: far(right), h: far(up) };
    },
    /** Seen from a side, without perspective. mm: so many millimetres a point; at: what is in the middle (mm), else the middle of the models; move: from there to the right and up (mm). */
    shot: (models, { side, mm, w, h, at, move = [0, 0], mode = "plain" }) => {
      const { ahead, right, up } = turned(side), box = models.reduce((b, m) => b.union(m.box), new T.Box3()), whole = box.getCenter(new T.Vector3()), R = box.getSize(new T.Vector3()).length() / 2000;
      const mid = (at ? new T.Vector3(...at) : whole.clone()).addScaledVector(right, move[0]).addScaledVector(up, move[1]).multiplyScalar(0.001), a = (w * mm) / 2000, b = (h * mm) / 2000;
      const camera = new T.OrthographicCamera(-a, a, b, -b, R / 100, R * 12);
      camera.up.copy(up);
      camera.position.copy(mid).addScaledVector(ahead, -R * 6);
      camera.lookAt(mid);
      camera.updateMatrixWorld();
      return draw(models, camera, w, h, mode, whole.multiplyScalar(0.001), R);
    },
    /** Seen by an eye that stands at eye and looks at look (mm), fov degrees from top to bottom. */
    eye: (models, { eye, look, fov, w, h, mode = "plain" }) => {
      const from = new T.Vector3(...eye).multiplyScalar(0.001), to = new T.Vector3(...look).multiplyScalar(0.001), R = Math.max(from.distanceTo(to), 1e-3), camera = new T.PerspectiveCamera(fov, w / h, R / 200, R * 40);
      camera.position.copy(from);
      camera.lookAt(to);
      camera.updateMatrixWorld();
      return draw(models, camera, w, h, mode, to, R / 2);
    },
    /** Parts of a model in another place: moves of moves.json (moves.js), each part at the end of its way; one that comes off is not seen. They go by their names, what stands before "__". Comes back { lost: names that are not there,
     *  back(): all as it was }. */
    pose: (m, moves) => {
      const base = (o) => (o.userData.name || o.name).split("__")[0], was = { box: m.box, nodes: [] }, lost = [];
      for (const w of moves) {
        const own = [w.name, ...w.with], met = [];
        const find = (o) => { if (own.includes(base(o))) met.push(o); else o.children.forEach(find); };
        find(m.root);
        if (!met.some((o) => base(o) === w.name)) { lost.push(w.name); continue; }
        const go = new T.Matrix4();
        if (w.kind !== "off") {
          const axis = new T.Vector3(...w.axis).normalize(), at = new T.Vector3(...(w.at ?? [0, 0, 0])).multiplyScalar(0.001);
          if (w.kind === "slide") go.makeTranslation(axis.multiplyScalar(w.to / 1000));
          else go.makeTranslation(at).multiply(new T.Matrix4().makeRotationAxis(axis, T.MathUtils.degToRad(w.to))).multiply(new T.Matrix4().makeTranslation(at.clone().negate()));
        }
        for (const o of met) {
          if (o.matrixAutoUpdate) o.updateMatrix();
          was.nodes.push([o, o.matrix.clone(), o.visible]);
          if (w.kind === "off") { o.visible = false; continue; }
          const up = o.parent.matrixWorld;
          o.matrix.premultiply(up.clone().invert().multiply(go).multiply(up));
          o.matrix.decompose(o.position, o.quaternion, o.scale);
        }
      }
      m.root.updateMatrixWorld(true);
      const seen = new T.Box3(), take = (o) => { if (!o.visible) return; if (o.isMesh) seen.expandByObject(o); o.children.forEach(take); }, root = m.root.visible;
      m.root.visible = true; take(m.root); m.root.visible = root;
      if (!seen.isEmpty()) m.box = new T.Box3(seen.min.multiplyScalar(1000), seen.max.multiplyScalar(1000));
      return { lost, back: () => {
        for (const [o, matrix, visible] of was.nodes.reverse()) { o.matrix.copy(matrix); o.matrix.decompose(o.position, o.quaternion, o.scale); o.visible = visible; }
        m.root.updateMatrixWorld(true); m.box = was.box;
      } };
    },
    close: () => {
      for (const m of all) m.root.traverse((o) => { if (o.isMesh) { o.geometry?.dispose(); for (const x of [o.material].flat()) { for (const v of Object.values(x ?? {})) if (v?.isTexture) v.dispose(); x?.dispose(); } } });
      clay.dispose(); wire.dispose(); scene.environment?.dispose(); renderer.dispose(); renderer.forceContextLoss();
    },
  };
}
