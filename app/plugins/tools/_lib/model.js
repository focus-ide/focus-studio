// Opening a model for three.js in a hidden window, for the tools that look at one. A tool takes it from the folder of the common things:
//   const { openModel, measureModel } = await import(job.io.url(`${job.lib}/model.js`));

const extOf = (p) => { const i = p.lastIndexOf("."); return i < 0 ? "" : p.slice(i).toLowerCase(); };

/** Minimal OBJ parser (positions, normals, UVs, basic diffuse colour) for self-contained loading. */
function parseObj(T, text) {
  const v = [], vt = [], vn = [], parts = new Map();
  let part = "default";
  const bucket = () => { if (!parts.has(part)) parts.set(part, { p: [], u: [], n: [] }); return parts.get(part); };
  for (const raw of text.split(/\r?\n/)) {
    const [k, ...a] = raw.trim().split(/\s+/);
    if (k === "v") v.push([Number(a[0]), Number(a[1]), Number(a[2])]);
    else if (k === "vt") vt.push([Number(a[0]), Number(a[1] ?? 0)]);
    else if (k === "vn") vn.push([Number(a[0]), Number(a[1]), Number(a[2])]);
    else if (k === "usemtl" || k === "o" || k === "g") part = a.join(" ") || "default";
    else if (k === "f" && a.length >= 3) {
      const b = bucket(), pts = a.map((x) => x.split("/").map((s) => (s ? Number(s) : 0)));
      const pick = (l, i) => l[i < 0 ? l.length + i : i - 1];
      for (let i = 1; i + 1 < pts.length; i++) {
        for (const [pi, ui, ni] of [pts[0], pts[i], pts[i + 1]]) {
          b.p.push(...(pick(v, pi) ?? [0, 0, 0]));
          b.u.push(...(ui ? pick(vt, ui) ?? [0, 0] : [0, 0]));
          if (ni) b.n.push(...(pick(vn, ni) ?? [0, 0, 0]));
        }
      }
    }
  }
  const root = new T.Group();
  for (const [name, b] of parts) {
    if (!b.p.length) continue;
    const g = new T.BufferGeometry();
    g.setAttribute("position", new T.Float32BufferAttribute(b.p, 3));
    g.setAttribute("uv", new T.Float32BufferAttribute(b.u, 2));
    if (b.n.length === b.p.length) g.setAttribute("normal", new T.Float32BufferAttribute(b.n, 3));
    else g.computeVertexNormals();
    const mesh = new T.Mesh(g, new T.MeshStandardMaterial({ color: 0xb9bec6, roughness: 0.78, metalness: 0 }));
    mesh.name = name;
    root.add(mesh);
  }
  return root;
}

/** Minimal binary + ASCII STL parser (converts STL Z-up to Y-up, and the millimetres printers read it in to metres). */
function parseStl(T, bytes) {
  const buf = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
  const view = new DataView(buf), p = [];
  const triCount = buf.byteLength > 84 ? view.getUint32(80, true) : 0;
  if (triCount > 0 && 84 + triCount * 50 === buf.byteLength) {
    for (let i = 0; i < triCount; i++) {
      for (let k = 0; k < 9; k++) p.push(view.getFloat32(84 + i * 50 + 12 + k * 4, true));
    }
  } else {
    const text = new TextDecoder().decode(bytes);
    for (const m of text.matchAll(/vertex\s+(\S+)\s+(\S+)\s+(\S+)/g)) {
      p.push(Number(m[1]), Number(m[2]), Number(m[3]));
    }
  }
  const root = new T.Group();
  if (p.length >= 9) {
    const g = new T.BufferGeometry();
    g.setAttribute("position", new T.Float32BufferAttribute(p, 3));
    g.computeVertexNormals();
    root.add(new T.Mesh(g, new T.MeshStandardMaterial({ color: 0xb9bec6, roughness: 0.78, metalness: 0 })));
    root.rotation.x = -Math.PI / 2;
    root.scale.setScalar(0.001);
  }
  return root;
}

let fbxLibPromise;
function loadFbxLib(viewsUrl) {
  fbxLibPromise ??= new Promise((ok, no) => {
    const s = document.createElement("script");
    s.src = `${viewsUrl}/shared/vendor/three-fbx.min.js`;
    s.onload = () => ok(window.__lcmThree);
    s.onerror = () => no(new Error("could not load bundled FBX reader"));
    document.head.append(s);
  });
  return fbxLibPromise;
}

async function parseFbx(T, bytes, viewsUrl) {
  const L = await loadFbxLib(viewsUrl);
  const manager = new L.LoadingManager();
  manager.setURLModifier(() => "data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7");
  const buf = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
  const src = new L.FBXLoader(manager).parse(buf, "");
  src.updateMatrixWorld(true);
  const root = new T.Group(), done = new Map();
  const mapMat = (m) => {
    if (!m) return new T.MeshStandardMaterial({ color: 0xb9bec6, roughness: 0.78, metalness: 0 });
    if (done.has(m)) return done.get(m);
    const c = m.color ? new T.Color(m.color.r, m.color.g, m.color.b) : new T.Color(0xb9bec6);
    const out = new T.MeshStandardMaterial({ color: c, roughness: 0.75, metalness: 0, transparent: !!m.transparent, opacity: m.opacity ?? 1, vertexColors: !!m.vertexColors });
    done.set(m, out);
    return out;
  };
  src.traverse((o) => {
    if (!o.isMesh || !o.geometry?.getAttribute("position")) return;
    const g = new T.BufferGeometry();
    for (const [k, a] of Object.entries(o.geometry.attributes)) {
      if (!/^skin/.test(k)) g.setAttribute(k, new T.BufferAttribute(a.array, a.itemSize, a.normalized));
    }
    if (o.geometry.index) g.setIndex(new T.BufferAttribute(o.geometry.index.array, 1));
    for (const gr of o.geometry.groups) g.addGroup(gr.start, gr.count, gr.materialIndex);
    if (!g.getAttribute("normal")) g.computeVertexNormals();
    const mesh = new T.Mesh(g, Array.isArray(o.material) ? o.material.map(mapMat) : mapMat(o.material));
    mesh.name = o.name;
    mesh.matrixAutoUpdate = false;
    mesh.matrix.fromArray(o.matrixWorld.elements);
    root.add(mesh);
  });
  root.scale.setScalar((src.userData.unitScaleFactor ?? 100) / 100); // the file says how many centimetres its unit is
  return root;
}

async function gltf(job, path, ext) {
  const { GLTFLoader } = await import(`${job.views}/compare/vendor/three/addons/loaders/GLTFLoader.js`);
  try {
    if (ext === ".gltf") return await new GLTFLoader().loadAsync(job.io.url(path));
    const bytes = await job.io.read(path);
    return await new GLTFLoader().parseAsync(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength), "");
  } catch (e) {
    // the model may be good, only this reader has no key to it
    if (/No DRACOLoader|setMeshoptDecoder|setKTX2Loader/.test(e?.message)) e.packed = true;
    throw e;
  }
}

/** .glb, .gltf, .obj, .stl, .blend and .fbx: the last two are turned into .glb by the Blender of Focus, an .fbx is read here where there is none.
 *  Comes back: { root, ext, fromBlender, plain }. ext: of what was read in the end. fromBlender: a file Blender made, it calls every material double-sided unless
 *  told otherwise. plain: an .fbx read without Blender, so without its textures. It throws: e.missing - a .blend and no Blender; e.packed - compressed geometry or
 *  textures; anything else - the file does not open. */
export async function openModel(job, T, path) {
  let ext = extOf(path), plain = false;
  if (ext === ".blend" || ext === ".fbx") {
    try { path = await job.io.toGlb(path); ext = ".glb"; } catch (e) { if (ext === ".blend") throw e; plain = true; }
  }
  if (ext === ".obj") return { root: parseObj(T, await job.io.text(path)), ext, plain };
  if (ext === ".stl") return { root: parseStl(T, await job.io.read(path)), ext, plain };
  if (ext === ".fbx") return { root: await parseFbx(T, await job.io.read(path), job.views), ext, plain };
  const g = await gltf(job, path, ext);
  return { root: g.scene, ext, plain, fromBlender: /blender/i.test(g.asset?.generator ?? "") };
}

/** Numbers of the mesh and the box round the vertices that faces use (with morphs, skinning and instances); lights and cameras go out of it.
 *  hasNan: some vertices have no place at all. */
export function measureModel(T, root) {
  root.updateMatrixWorld(true);
  let tris = 0, verts = 0, meshes = 0, hasNan = false;
  const box = new T.Box3(), pt = new T.Vector3(), instMat = new T.Matrix4(), worldMat = new T.Matrix4();
  const drop = [];
  root.traverse((o) => {
    if (o.isLight || o.isCamera) drop.push(o);
    if (!o.isMesh || !o.geometry?.getAttribute("position")) return;
    const pos = o.geometry.getAttribute("position"), idx = o.geometry.index;
    const instances = o.isInstancedMesh ? o.count : 1;
    const triCount = Math.floor((idx ? idx.count : pos.count) / 3);
    if (!triCount) return;
    meshes++;
    tris += triCount * instances;
    // collect only vertex indices actually referenced by triangles
    const used = new Uint8Array(pos.count);
    const refList = [];
    if (idx) {
      for (let i = 0; i < triCount * 3; i++) {
        const vi = idx.getX(i);
        if (vi < pos.count && !used[vi]) { used[vi] = 1; refList.push(vi); }
      }
    } else {
      for (let i = 0; i < triCount * 3; i++) refList.push(i);
    }
    verts += refList.length * instances;
    const getPos = typeof o.getVertexPosition === "function";
    for (let inst = 0; inst < instances; inst++) {
      if (o.isInstancedMesh) {
        o.getMatrixAt(inst, instMat);
        worldMat.multiplyMatrices(o.matrixWorld, instMat);
      } else {
        worldMat.copy(o.matrixWorld);
      }
      for (const vi of refList) {
        if (getPos) o.getVertexPosition(vi, pt); else pt.fromBufferAttribute(pos, vi);
        pt.applyMatrix4(worldMat);
        if (!Number.isFinite(pt.x) || !Number.isFinite(pt.y) || !Number.isFinite(pt.z)) { hasNan = true; continue; }
        box.expandByPoint(pt);
      }
    }
  });
  for (const o of drop) o.parent?.remove(o);
  return { tris, verts, meshes, hasNan, box };
}
