// Consistent 3D photo studio: fixed angles, lighting, wireframe, backface highlight, metric height ruler and contact sheet.

const ANGLE_VIEWS = {
  front: { yaw: 0, pitch: 0, label: ["FRONT", "СПЕРЕДИ"], ruler: true, ortho: true },
  back: { yaw: Math.PI, pitch: 0, label: ["BACK", "СЗАДИ"], ruler: true, ortho: true },
  left: { yaw: -Math.PI / 2, pitch: 0, label: ["LEFT", "СЛЕВА"], ruler: true, ortho: true },
  right: { yaw: Math.PI / 2, pitch: 0, label: ["RIGHT", "СПРАВА"], ruler: true, ortho: true },
  top: { yaw: 0, pitch: -Math.PI * 0.499, label: ["TOP", "СВЕРХУ"], ruler: false, ortho: true },
  bottom: { yaw: 0, pitch: Math.PI * 0.499, label: ["BOTTOM", "СНИЗУ"], ruler: false, ortho: true },
  iso: { yaw: 0.65, pitch: -0.32, label: ["ISO 3/4", "ВПОЛОБОРОТА"], ruler: false, ortho: false },
  "iso-back": { yaw: 0.65 - Math.PI, pitch: -0.32, label: ["ISO BACK", "СЗАДИ ВПОЛОБОРОТА"], ruler: false, ortho: false },
  wire: { yaw: 0.65, pitch: -0.32, label: ["WIREFRAME", "СЕТКА"], mode: "wire", ruler: false, ortho: false },
  backface: { yaw: 0.65, pitch: -0.32, label: ["BACKFACES", "ИЗНАНКА"], mode: "backface", ruler: false, ortho: false },
  clay: { yaw: 0.65, pitch: -0.32, label: ["CLAY", "БЕЗ КРАСОК"], mode: "clay", ruler: false, ortho: false },
};

const FRONT_YAW = { "+z": 0, "-z": Math.PI, "+x": Math.PI / 2, "-x": -Math.PI / 2 };

const BG_RGB = {
  neutral: [118, 125, 136],
  light: [224, 229, 236],
  dark: [34, 39, 48],
  checker: [120, 126, 136],
  transparent: [0, 0, 0],
};

const baseOf = (p) => p.replace(/^.*[\\/]/, "");

/** Build a soft studio PMREM environment so metallic PBR surfaces reflect realistic light panels. */
function makeStudioEnv(T, renderer) {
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

/** Apply optional external PBR textures (matched by filename role) when the model lacks embedded maps. Comes back: the files that were not put on. */
async function applyExternalTextures(T, root, paths, io, flipY) {
  if (!paths.length) return [];
  const loader = new T.TextureLoader();
  const rules = [
    ["normalDx", /(?:normal|nrm)s?_?(?:dx|directx)$/],
    ["normal", /(?:(?:normal|nrm)s?(?:_?(?:gl|opengl|map))?|_nor(?:m)?|_n)$/],
    ["orm", /(?:orm|arm|metal(?:lic|ness)?_?rough(?:ness)?)$/],
    ["rough", /(?:rough(?:ness)?|_r|_rgh)$/],
    ["metal", /(?:metal(?:lic|ness)?|_met|_m)$/],
    ["glow", /(?:emissi(?:on|ve)|_e|_emit)$/],
    ["color", /(?:albedo|base_?colou?r|diffuse|_diff|colou?r|_col|_d|_c|texture|bake)$/],
  ];
  const classify = (file) => {
    const stem = baseOf(file).replace(/\.[^.]*$/, "").toLowerCase().replace(/[\s._-]+/g, "_").replace(/_\d{1,4}k?$/, "");
    for (const [role, re] of rules) if (re.test(stem)) return role;
    return "color";
  };
  const maps = new Map(), left = [];
  for (const p of paths) {
    const role = classify(p), tex = maps.has(role) ? undefined : await loader.loadAsync(io.url(p)).catch(() => undefined);
    if (!tex) { left.push(baseOf(p)); continue; }
    tex.wrapS = tex.wrapT = T.RepeatWrapping;
    tex.flipY = flipY;
    if (role === "color" || role === "glow") tex.colorSpace = T.SRGBColorSpace;
    tex.needsUpdate = true;
    maps.set(role, tex);
  }
  let worn = false;
  root.traverse((o) => {
    if (!o.isMesh || !maps.size) return;
    for (const m of [o.material].flat()) {
      if (!m || m.map) continue;
      worn = true;
      if (maps.has("color")) { m.map = maps.get("color"); m.color?.set(0xffffff); }
      if (maps.has("normal") || maps.has("normalDx")) {
        const dx = maps.has("normalDx") && !maps.has("normal");
        m.normalMap = maps.get(dx ? "normalDx" : "normal");
        m.normalScale?.set(1, dx ? -1 : 1);
      }
      if (maps.has("orm")) { m.roughnessMap = m.metalnessMap = maps.get("orm"); m.roughness = m.metalness = 1; }
      if (maps.has("rough")) { m.roughnessMap = maps.get("rough"); m.roughness = 1; }
      if (maps.has("metal")) { m.metalnessMap = maps.get("metal"); m.metalness = 1; }
      if (maps.has("glow")) { m.emissiveMap = maps.get("glow"); m.emissive?.set(0xffffff); }
      m.needsUpdate = true;
    }
  });
  return worn ? left : paths.map(baseOf);
}

/** Configure studio lights according to preset, aligned to the active camera orientation. */
function applyLights(T, lights, preset, camera, mid, R) {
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

/** Distance (perspective) or half-extent (orthographic) so the bounding box stays within FILL of the viewport. */
function fitCamera(T, box, mid, yaw, pitch, fovDeg, fill = 0.78) {
  const halfFov = T.MathUtils.degToRad(fovDeg / 2), tanH = Math.tan(halfFov);
  const forward = new T.Vector3(-Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), -Math.cos(yaw) * Math.cos(pitch));
  const right = new T.Vector3(Math.cos(yaw), 0, -Math.sin(yaw));
  const up = right.clone().cross(forward).normalize();
  const corners = [];
  for (const x of [box.min.x, box.max.x]) for (const y of [box.min.y, box.max.y]) for (const z of [box.min.z, box.max.z]) corners.push(new T.Vector3(x, y, z));
  let dist = 1e-4, halfExtent = 1e-4, maxDepth = 1e-4;
  for (const c of corners) {
    const d = c.clone().sub(mid);
    const px = Math.abs(d.dot(right)), py = Math.abs(d.dot(up)), pz = d.dot(forward);
    dist = Math.max(dist, px / (tanH * fill) - pz, py / (tanH * fill) - pz);
    halfExtent = Math.max(halfExtent, px / fill, py / fill);
    maxDepth = Math.max(maxDepth, Math.abs(pz));
  }
  return { dist, halfExtent, maxDepth, forward };
}

/** Format a length in metres into clean human units. */
function formatMetric(metres, ru) {
  if (metres >= 1) return { unit: ru ? "м" : "m", scale: 1 };
  if (metres >= 0.05) return { unit: ru ? "см" : "cm", scale: 100 };
  return { unit: ru ? "мм" : "mm", scale: 1000 };
}

/** Choose clean round tick spacing for a height span. */
function niceStep(span) {
  const raw = span / 4, pow = 10 ** Math.floor(Math.log10(Math.max(raw, 1e-6))), n = raw / pow;
  return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 5 ? 5 : 10) * pow;
}

/** Draw backdrop (solid or checkerboard) on a 2D canvas. */
function drawBackdrop(ctx, w, h, bg) {
  if (bg === "transparent") return;
  if (bg === "checker") {
    const cell = Math.max(12, Math.round(w / 32));
    for (let y = 0; y < h; y += cell) {
      for (let x = 0; x < w; x += cell) {
        ctx.fillStyle = ((x / cell + y / cell) & 1) ? "#6d7480" : "#878f9c";
        ctx.fillRect(x, y, cell, cell);
      }
    }
    return;
  }
  const [r, g, b] = BG_RGB[bg] ?? BG_RGB.neutral;
  ctx.fillStyle = `rgb(${r},${g},${b})`;
  ctx.fillRect(0, 0, w, h);
}

/** Draw a vertical metric height ruler projected from the model's exact world Y bounds. */
function drawRuler(T, ctx, w, h, camera, box, mid, bg, refHeight, ru) {
  const modelH = box.max.y - box.min.y;
  if (modelH <= 1e-6) return;
  const projectY = (wy) => {
    const v = new T.Vector3(mid.x, wy, mid.z).project(camera);
    return (1 - (v.y + 1) / 2) * h;
  };
  const yBot = projectY(box.min.y), yTop = projectY(box.max.y);
  const pxSpan = yBot - yTop;
  if (pxSpan < 24) return;
  const darkInk = bg === "light";
  const ink = darkInk ? "rgba(25,30,38,0.82)" : "rgba(236,242,250,0.86)";
  const sub = darkInk ? "rgba(25,30,38,0.35)" : "rgba(236,242,250,0.32)";
  const x = Math.round(w * 0.045);
  const { unit, scale } = formatMetric(Math.max(modelH, refHeight || 0), ru);
  const topH = Math.max(modelH, refHeight || 0);
  const step = niceStep(topH);

  ctx.save();
  ctx.strokeStyle = ink;
  ctx.fillStyle = ink;
  ctx.lineWidth = Math.max(1, Math.round(w / 512));
  ctx.font = `600 ${Math.max(11, Math.round(w / 34))}px sans-serif`;
  ctx.textBaseline = "middle";

  // vertical spine spanning model height
  ctx.beginPath();
  ctx.moveTo(x, yBot);
  ctx.lineTo(x, yTop);
  ctx.stroke();

  // subtle baseline guide
  ctx.strokeStyle = sub;
  ctx.beginPath();
  ctx.moveTo(x, yBot);
  ctx.lineTo(w * 0.94, yBot);
  ctx.stroke();

  // metric ticks
  ctx.strokeStyle = ink;
  for (let val = 0; val <= modelH + step * 0.01; val += step) {
    const y = projectY(box.min.y + Math.min(val, modelH));
    if (y < 14 || y > h - 14) continue;
    ctx.beginPath();
    ctx.moveTo(x - 4, y);
    ctx.lineTo(x + 6, y);
    ctx.stroke();
    const label = `${Number((Math.min(val, modelH) * scale).toPrecision(3))} ${unit}`;
    ctx.fillText(label, x + 9, y);
  }
  // top cap exact model height
  ctx.beginPath();
  ctx.moveTo(x - 5, yTop);
  ctx.lineTo(x + 8, yTop);
  ctx.stroke();

  // optional project reference height tick (e.g. 1.75 m)
  if (refHeight > 0) {
    const yRef = projectY(box.min.y + refHeight), refText = `${ru ? "эталон" : "ref"} ${Number((refHeight * scale).toPrecision(3))} ${unit}`;
    ctx.fillStyle = "#f0a830";
    ctx.textAlign = "right";
    if (yRef <= 14) { // it is far higher than the model
      ctx.fillText(`↑ ${refText}`, w - 12, h * 0.045);
    } else if (yRef < h - 14) {
      ctx.strokeStyle = "#f0a830";
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      ctx.moveTo(x, yRef);
      ctx.lineTo(w * 0.92, yRef);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillText(refText, w * 0.92, yRef - Math.round(w / 40));
    }
  }
  ctx.restore();
}

/** Measure foreground bounding-box span (10th–90th percentile to ignore isolated stray specks) and backface red share. */
function measurePixels(data, w, h) {
  let solid = 0, red = 0;
  const colCounts = new Uint32Array(w), rowCounts = new Uint32Array(h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      if (data[i + 3] < 16) continue;
      solid++;
      colCounts[x]++;
      rowCounts[y]++;
      const r = data[i], g = data[i + 1], b = data[i + 2];
      if (r > 130 && r > g * 2.2 && r > b * 2.2) red++;
    }
  }
  const quantileSpan = (counts, len) => {
    if (!solid) return 0;
    const loTarget = Math.floor(solid * 0.1), hiTarget = Math.max(loTarget, Math.ceil(solid * 0.9) - 1);
    let acc = 0, lo = 0, hi = len - 1, gotLo = false;
    for (let i = 0; i < len; i++) {
      acc += counts[i];
      if (!gotLo && acc > loTarget) { lo = i; gotLo = true; }
      if (acc > hiTarget) { hi = i; break; }
    }
    return ((hi - lo + 1) / len) * 100;
  };
  const spanPct = solid ? Math.max(quantileSpan(colCounts, w), quantileSpan(rowCounts, h)) : 0;
  return { total: w * h, solid, fillPct: spanPct, redPct: solid ? (red / solid) * 100 : 0 };
}

/** Draw a neat corner badge label on a view tile. */
function drawTileLabel(ctx, w, text, bg, warn = false) {
  const fontSize = Math.max(12, Math.round(w / 27));
  ctx.save();
  ctx.font = `700 ${fontSize}px sans-serif`;
  const padX = Math.round(fontSize * 0.65), padY = Math.round(fontSize * 0.35);
  const tw = ctx.measureText(text).width;
  const bw = tw + padX * 2, bh = fontSize + padY * 2;
  const bx = 10, by = 10;
  ctx.fillStyle = warn ? "rgba(205, 40, 40, 0.9)" : bg === "light" ? "rgba(24, 30, 40, 0.78)" : "rgba(12, 16, 24, 0.72)";
  ctx.beginPath();
  ctx.roundRect(bx, by, bw, bh, 6);
  ctx.fill();
  ctx.fillStyle = "#ffffff";
  ctx.textBaseline = "middle";
  ctx.fillText(text, bx + padX, by + bh / 2);
  ctx.restore();
}

/** Render backface diagnostic pass, respecting DoubleSide materials unless checkDoubleSided is enabled. */
function renderBackfacePass(T, renderer, scene, root, camera, { frontMat, doubleMat, backMat, skipMat, checkDoubleSided }) {
  if (checkDoubleSided) {
    scene.overrideMaterial = frontMat;
    renderer.render(scene, camera);
    scene.overrideMaterial = backMat;
    renderer.autoClear = false;
    renderer.render(scene, camera);
    renderer.autoClear = true;
    scene.overrideMaterial = null;
    return;
  }
  const saved = [];
  const swap = (pick) => {
    for (const entry of saved) {
      entry.mesh.material = Array.isArray(entry.orig) ? entry.orig.map(pick) : pick(entry.orig);
    }
  };
  root.traverse((o) => { if (o.isMesh) saved.push({ mesh: o, orig: o.material }); });
  try {
    swap((m) => (m?.side === T.DoubleSide ? doubleMat : frontMat));
    renderer.render(scene, camera);
    swap((m) => (m?.side === T.DoubleSide ? skipMat : backMat));
    renderer.autoClear = false;
    renderer.render(scene, camera);
    renderer.autoClear = true;
  } finally {
    for (const entry of saved) entry.mesh.material = entry.orig;
  }
}

export async function run(job) {
  if (!job.set.sheet && !job.set.individual) throw new Error("at least one of sheet or individual must be true");
  const modelPath = job.files.model[0], file = baseOf(modelPath), ru = job.lang === "ru" ? 1 : 0;
  const unable = (why) => { for (const id of ["render", "framing", "backfaces"]) job.unchecked(id, why); };

  const failRender = (o) => {
    job.find("render", o);
    job.unchecked("framing", "no-render");
    job.unchecked("backfaces", "no-render");
  };

  const T = await import(`${job.views}/compare/vendor/three/three.module.min.js`);
  const { openModel, measureModel } = await import(job.io.url(`${job.lib}/model.js`));
  let model;
  try { model = await openModel(job, T, modelPath); } catch (e) {
    const why = e instanceof Error ? e.message : String(e);
    if (e?.missing) unable(why);
    else if (e?.packed) unable("glb.packed");
    else failRender({ vars: { file, why }, where: { file: modelPath } });
    return;
  }
  const { root, ext } = model;
  if (model.plain) job.fact("fbx-plain");

  const left = await applyExternalTextures(T, root, job.files.textures ?? [], job.io, ext !== ".glb" && ext !== ".gltf");
  if (left.length) job.fact("textures-left", undefined, undefined, { files: left });

  const stats = measureModel(T, root);
  job.fact("triangles", stats.tris);
  job.fact("vertices", stats.verts);
  job.fact("meshes", stats.meshes);

  if (stats.hasNan) {
    failRender({ say: "render.nan", vars: { file }, where: { file: modelPath } });
    return;
  }
  if (stats.box.isEmpty() || stats.tris === 0) {
    failRender({ say: "render.blank", vars: { file }, where: { file: modelPath } });
    return;
  }

  const sizeVec = stats.box.getSize(new T.Vector3());
  const mid = stats.box.getCenter(new T.Vector3());
  const R = Math.max(sizeVec.length() / 2, 1e-6);
  const dim = formatMetric(Math.max(sizeVec.x, sizeVec.y, sizeVec.z), ru);
  job.fact("dimensions", undefined, undefined, {
    unit: dim.unit,
    w: Number((sizeVec.x * dim.scale).toPrecision(3)),
    h: Number((sizeVec.y * dim.scale).toPrecision(3)),
    d: Number((sizeVec.z * dim.scale).toPrecision(3)),
  });

  // WebGL setup on an offscreen canvas with alpha for exact coverage measurement + clean backdrop compositing
  const tile = job.set.size;
  const glCanvas = document.createElement("canvas");
  glCanvas.width = glCanvas.height = tile;
  const renderer = new T.WebGLRenderer({ canvas: glCanvas, antialias: true, alpha: true, preserveDrawingBuffer: true });
  renderer.setPixelRatio(1);
  renderer.setSize(tile, tile, false);
  renderer.toneMapping = T.NeutralToneMapping;
  renderer.toneMappingExposure = 0.9;
  renderer.setClearColor(0x000000, 0);

  const scene = new T.Scene();
  scene.environment = makeStudioEnv(T, renderer);
  scene.environmentIntensity = job.set.light === "flat" ? 0.9 : 0.6;
  const lights = {
    amb: new T.AmbientLight(0xffffff, 0.5),
    key: new T.DirectionalLight(0xffffff, 1.7),
    fill: new T.DirectionalLight(0xdce8ff, 0.65),
    rim: new T.DirectionalLight(0xfff1dc, 0.95),
  };
  scene.add(lights.amb, lights.key, lights.key.target, lights.fill, lights.fill.target, lights.rim, lights.rim.target, root);

  const fov = 36;
  const perspCam = new T.PerspectiveCamera(fov, 1, Math.max(R / 500, 1e-4), R * 80);
  const orthoCam = new T.OrthographicCamera(-1, 1, 1, -1, Math.max(R / 500, 1e-4), R * 80);

  // Inspection materials
  const clayMat = new T.MeshStandardMaterial({ color: 0xc2c6cd, roughness: 0.85, metalness: 0, side: T.DoubleSide });
  const wireMat = new T.MeshBasicMaterial({ color: 0x1e4d92, wireframe: true, transparent: true, opacity: 0.72 });
  wireMat.onBeforeCompile = (s) => { s.vertexShader = s.vertexShader.replace("#include <project_vertex>", "#include <project_vertex>\nmvPosition.xyz *= 0.997;\ngl_Position = projectionMatrix * mvPosition;"); };
  const frontMat = new T.MeshLambertMaterial({ color: 0xbac0ca, side: T.FrontSide });
  const doubleMat = new T.MeshLambertMaterial({ color: 0xbac0ca, side: T.DoubleSide });
  const backMat = new T.MeshLambertMaterial({ color: 0xff2b2b, emissive: 0x881010, side: T.BackSide });
  const skipMat = new T.MeshBasicMaterial({ colorWrite: false, depthWrite: false, side: T.DoubleSide });
  const checkDoubleSided = job.on("backfaces") && (model.fromBlender || job.of("backfaces").doubleSided);

  const yawOffset = FRONT_YAW[job.set.frontAxis] ?? 0;
  const views = job.set.views.length ? job.set.views : ["iso"];
  const bg = job.set.background;
  const rendered = [];
  let heroMetrics, backfaceMetrics, letOff = 0;

  // what is see-through has to stay so: those views are PNG whatever was asked (the sheet has a ground of its own)
  const plain = job.set.format === "png" ? ".png" : ".jpg", clear = bg === "transparent" ? ".png" : plain;
  const shoot = async (name, canvas, end) => job.image(`${name}${end}`, await (end === ".png" ? job.io.png(canvas) : job.io.jpeg(canvas)));
  for (const name of views) {
    const spec = ANGLE_VIEWS[name];
    if (!spec) continue;
    const yaw = spec.yaw + yawOffset, pitch = spec.pitch;
    const fillRatio = job.set.ruler && spec.ruler ? 0.72 : 0.78;
    const fit = fitCamera(T, stats.box, mid, yaw, pitch, fov, fillRatio);
    let camera;
    if (spec.ortho) {
      orthoCam.left = -fit.halfExtent;
      orthoCam.right = fit.halfExtent;
      orthoCam.top = fit.halfExtent;
      orthoCam.bottom = -fit.halfExtent;
      orthoCam.near = Math.max(R / 500, 1e-4);
      orthoCam.far = fit.maxDepth * 4 + R * 20;
      orthoCam.updateProjectionMatrix();
      orthoCam.position.copy(mid).addScaledVector(fit.forward, -(fit.maxDepth + R * 4));
      orthoCam.lookAt(mid);
      orthoCam.updateMatrixWorld();
      camera = orthoCam;
    } else {
      perspCam.position.copy(mid).addScaledVector(fit.forward, -fit.dist);
      perspCam.lookAt(mid);
      perspCam.updateMatrixWorld();
      camera = perspCam;
    }
    applyLights(T, lights, job.set.light, camera, mid, R);

    renderer.autoClear = true;
    renderer.clear(true, true, true);

    if (spec.mode === "wire") {
      scene.overrideMaterial = clayMat;
      renderer.render(scene, camera);
      scene.overrideMaterial = wireMat;
      renderer.autoClear = false;
      renderer.render(scene, camera);
      renderer.autoClear = true;
    } else if (spec.mode === "backface") {
      renderBackfacePass(T, renderer, scene, root, camera, { frontMat, doubleMat, backMat, skipMat, checkDoubleSided });
    } else if (spec.mode === "clay") {
      scene.overrideMaterial = clayMat;
      renderer.render(scene, camera);
    } else {
      scene.overrideMaterial = null;
      renderer.render(scene, camera);
    }
    scene.overrideMaterial = null;

    // Measure foreground alpha coverage & backface red share on transparent render before compositing backdrop
    const probeCanvas = new OffscreenCanvas(tile, tile);
    const probeCtx = probeCanvas.getContext("2d", { willReadFrequently: true });
    probeCtx.drawImage(glCanvas, 0, 0);
    let picture = glCanvas;
    const metrics = measurePixels(probeCtx.getImageData(0, 0, tile, tile).data, tile, tile);
    // prefer non-empty iso view, else best non-empty shaded view (single-sided cloth may be empty from behind)
    if (!spec.mode && metrics.solid > 0) {
      if (!heroMetrics || (name === "iso" && heroMetrics.name !== "iso") || (heroMetrics.name !== "iso" && metrics.fillPct > heroMetrics.fillPct)) {
        heroMetrics = { name, ...metrics };
      }
    }
    if (spec.mode === "backface") backfaceMetrics = metrics;
    // what double-sided materials let through is told as a number: inside-out faces hide behind such a material too
    if (spec.mode === "backface" && job.on("backfaces") && !checkDoubleSided) {
      const shown = new OffscreenCanvas(tile, tile), g = shown.getContext("2d");
      g.drawImage(glCanvas, 0, 0);
      renderer.clear(true, true, true);
      renderBackfacePass(T, renderer, scene, root, camera, { frontMat, backMat, checkDoubleSided: true });
      probeCtx.clearRect(0, 0, tile, tile);
      probeCtx.drawImage(glCanvas, 0, 0);
      letOff = measurePixels(probeCtx.getImageData(0, 0, tile, tile).data, tile, tile).redPct - metrics.redPct;
      picture = shown;
    }

    // Composite final tile with backdrop, optional ruler and clean badge
    const outCanvas = new OffscreenCanvas(tile, tile);
    const ctx = outCanvas.getContext("2d");
    drawBackdrop(ctx, tile, tile, bg);
    ctx.drawImage(picture, 0, 0);
    if (job.set.ruler && spec.ruler) drawRuler(T, ctx, tile, tile, camera, stats.box, mid, bg, job.set.refHeight, ru);
    const badBack = spec.mode === "backface" && job.on("backfaces") && metrics.redPct > job.of("backfaces").share;
    const badge = spec.mode === "backface" ? `${spec.label[ru]} (${metrics.redPct.toFixed(1)}%)` : spec.label[ru];
    if (job.set.labels) drawTileLabel(ctx, tile, badge, bg, badBack);

    rendered.push({ name, canvas: outCanvas, metrics });
    if (job.set.individual) await shoot(name, outCanvas, clear);
  }

  // Contact sheet
  let primaryShot;
  if (job.set.sheet && rendered.length) {
    const n = rendered.length;
    const cols = job.set.columns > 0 ? Math.min(job.set.columns, n) : n === 8 ? 4 : n === 6 ? 3 : Math.ceil(Math.sqrt(n));
    const rows = Math.ceil(rendered.length / cols);
    const pad = 12, sheetW = cols * tile + (cols + 1) * pad, headH = Math.max(44, Math.round(sheetW / 28));
    const sheetH = headH + rows * tile + (rows + 1) * pad;
    const sheet = new OffscreenCanvas(sheetW, sheetH);
    const ctx = sheet.getContext("2d");
    ctx.fillStyle = bg === "light" ? "#eef1f5" : "#151921";
    ctx.fillRect(0, 0, sheetW, sheetH);

    // Header summary bar
    ctx.fillStyle = bg === "light" ? "#1c222d" : "#e8eef7";
    ctx.textBaseline = "middle";
    const summary = `${file}   ·   ${stats.tris.toLocaleString(ru ? "ru" : "en")} ${ru ? "треугольников" : "triangles"}   ·   ${Number((sizeVec.x * dim.scale).toPrecision(3))} × ${Number((sizeVec.y * dim.scale).toPrecision(3))} × ${Number((sizeVec.z * dim.scale).toPrecision(3))} ${dim.unit}`;
    let size = Math.round(headH * 0.46);
    do ctx.font = `600 ${size}px sans-serif`; while (ctx.measureText(summary).width > sheetW - 2 * pad && --size > 11);
    ctx.fillText(summary, pad, headH / 2);

    rendered.forEach((item, idx) => {
      const col = idx % cols, row = Math.floor(idx / cols);
      const x = pad + col * (tile + pad), y = headH + pad + row * (tile + pad);
      ctx.drawImage(item.canvas, x, y);
      ctx.strokeStyle = bg === "light" ? "rgba(0,0,0,0.12)" : "rgba(255,255,255,0.1)";
      ctx.lineWidth = 1;
      ctx.strokeRect(x + 0.5, y + 0.5, tile - 1, tile - 1);
    });
    primaryShot = await shoot("sheet", sheet, plain);
  } else if (rendered.length) {
    primaryShot = `${rendered[0].name}${clear}`;
    if (!job.set.individual) primaryShot = await shoot(rendered[0].name, rendered[0].canvas, clear);
  }

  if (letOff >= 0.05) job.fact("double-sided-back", Number(letOff.toFixed(1)), "%");
  job.fact("rendered", undefined, undefined, { views: rendered.map((r) => r.name).join(", ") });

  // Evaluate checks
  const anyVisible = rendered.some((r) => r.metrics.solid > 0);
  if (!anyVisible) {
    failRender({ say: "render.blank", vars: { file }, where: { file: modelPath }, shot: primaryShot });
  } else {
    if (job.on("framing")) {
      if (!heroMetrics) {
        job.unchecked("framing", "no-shot-view");
      } else {
        const limit = job.of("framing").fill;
        if (heroMetrics.fillPct < limit) {
          job.find("framing", {
            vars: { file, fill: Number(heroMetrics.fillPct.toFixed(1)) },
            measured: Number(heroMetrics.fillPct.toFixed(2)),
            limit,
            unit: "%",
            where: { file: modelPath, view: heroMetrics.name },
            shot: job.set.sheet ? primaryShot : `${heroMetrics.name}${clear}`,
          });
        }
      }
    }
    if (job.on("backfaces")) {
      if (!backfaceMetrics) {
        job.unchecked("backfaces", "no-backface-view");
      } else {
        const limit = job.of("backfaces").share;
        if (backfaceMetrics.redPct > limit) {
          job.find("backfaces", {
            vars: { file, share: Number(backfaceMetrics.redPct.toFixed(1)) },
            measured: Number(backfaceMetrics.redPct.toFixed(2)),
            limit,
            unit: "%",
            where: { file: modelPath, view: "backface" },
            shot: job.set.individual ? `backface${clear}` : primaryShot,
          });
        }
      }
    }
  }

  // Release WebGL resources cleanly
  root.traverse((o) => {
    if (!o.isMesh) return;
    o.geometry?.dispose();
    for (const m of [o.material].flat()) {
      if (!m) continue;
      for (const v of Object.values(m)) if (v?.isTexture) v.dispose();
      m.dispose();
    }
  });
  for (const m of [clayMat, wireMat, frontMat, doubleMat, backMat, skipMat]) m.dispose();
  scene.environment?.dispose();
  renderer.dispose();
  renderer.forceContextLoss();
}
