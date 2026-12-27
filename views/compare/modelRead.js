// Reads a 3D file: GLB, GLTF, FBX, OBJ and STL, with their colours and pictures; one that has no pictures of its own is dressed in those that lie
// beside it, by their names (skins).
import * as T from "./vendor/three/three.module.min.js";

const ext = (name) => name.slice(name.lastIndexOf(".") + 1).toLowerCase();
/** What is still on its way, and who is told when some of it has come. */
let coming = [], came = () => {};
export const onPicture = (f) => { came = f; };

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
    if (m.map && name(m.map)) { coming.push(picture(url, name(m.map)).then((p) => { if (p && !out.map) { p.wrapS = p.wrapT = T.RepeatWrapping; p.colorSpace = T.SRGBColorSpace; out.map = p; out.color.set(0xffffff); out.needsUpdate = true; came(); } })); }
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
    else if (m && k === "map_Kd") { const mine = m; coming.push(picture(url, a.at(-1).split(/[\\/]/).pop()).then((p) => { if (p && !mine.map) { p.colorSpace = T.SRGBColorSpace; p.wrapS = p.wrapT = T.RepeatWrapping; Object.assign(mine, { map: p, needsUpdate: true }); came(); } })); }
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

// ---------- the pictures of its surface ----------

/** What a picture is, by the end of its name; the first that fits. */
const PARTS = [
  ["orm", /(?:orm|arm|metal(?:lic|ness)?_?rough(?:ness)?|rough(?:ness)?_?metal(?:lic|ness)?)$/], ["rma", /rma$/], ["colorGloss", /(?:albedo|base_?colou?r|diffuse|colou?r)_?(?:smoothness|gloss)$/], ["metalGloss", /metal(?:lic|ness)?_?(?:smoothness|gloss)$/],
  ["normalDx", /(?:normal|nrm)s?_?(?:dx|directx)$/], ["normal", /(?:(?:normal|nrm)s?(?:_?(?:gl|opengl|map))?|_nor(?:m)?|_n)$/], ["rough", /(?:rough(?:ness)?|_r|_rgh)$/], ["gloss", /(?:smooth(?:ness)?|gloss(?:iness)?)$/], ["metal", /(?:metal(?:lic|ness)?|_met|_m)$/],
  ["glow", /(?:emissi(?:on|ve)|_e|_emit)$/], ["ao", /(?:ambient_?occlusion|occlusion|_ao)$/], ["alpha", /(?:opacity|_alpha)$/], ["none", /(?:height|displacement|_h|_disp|specular|_s|_spec|_mask)$/],
  ["color", /(?:(?:albedo|base_?colou?r)_?(?:transparency|alpha|opacity)|albedo|base_?colou?r|diffuse|_diff|colou?r|_col|_d|_c|_a|texture|bake)$/],
];
const plain = (name) => name.replace(/\.[^.]*$/, "").toLowerCase().replace(/[\s._-]+/g, "_").replace(/_\d{1,4}k?$/, "");
const partOf = (name) => { const key = plain(name); for (const [part, x] of PARTS) { const m = x.exec(key); if (m) return { part, rest: key.slice(0, m.index).replace(/_+$/, "") }; } return { part: "", rest: key }; };

/** One channel of a picture as a grey one; undefined: it says nothing, the same all over. */
function grey(img, channel, turnOver) {
  const k = Math.min(1, 2048 / Math.max(img.width, img.height)), c = document.createElement("canvas");
  c.width = Math.max(1, Math.round(img.width * k));
  c.height = Math.max(1, Math.round(img.height * k));
  const g = c.getContext("2d", { willReadFrequently: true });
  g.drawImage(img, 0, 0, c.width, c.height);
  const d = g.getImageData(0, 0, c.width, c.height), p = d.data;
  let lo = 255, hi = 0;
  for (let i = 0; i < p.length; i += 4) { const v = p[i + channel]; if (v < lo) lo = v; if (v > hi) hi = v; p[i] = p[i + 1] = p[i + 2] = turnOver ? 255 - v : v; p[i + 3] = 255; }
  if (channel === 3 && hi - lo < 2) return undefined;
  g.putImageData(d, 0, 0);
  const made = new T.CanvasTexture(c);
  made.userData.from = [img.width, img.height];
  return made;
}

/** Puts the pictures beside a model on it: of several of one sort that by whose name its material goes, else the one that begins with the name of the model. up: they begin at the lower edge, as they do for all but glTF. */
async function dress(root, skins, called, up) {
  const all = (await Promise.all(skins.map(async (s) => ({ ...partOf(s.name), map: await new T.TextureLoader().loadAsync(s.url).catch(() => undefined) })))).filter((s) => s.map && s.part !== "none"), mats = new Set(), made = new Map();
  if (!all.length) return;
  root.traverse((o) => { if (o.isMesh && o.geometry?.getAttribute("uv")) for (const m of [o.material].flat()) if (m) mats.add(m); });
  /** A picture made ready once for all the materials: as it is, or something made of it. */
  const once = (s, key, make = () => s.map) => {
    const k = `${all.indexOf(s)} ${key}`;
    if (!made.has(k)) {
      const map = make();
      if (map) { map.wrapS = map.wrapT = T.RepeatWrapping; map.flipY = up; map.anisotropy = 8; if (key === "color") map.colorSpace = T.SRGBColorSpace; map.needsUpdate = true; }
      made.set(k, map);
    }
    return made.get(k);
  };
  const part = (s, channel, turnOver) => once(s, `${channel} ${!!turnOver}`, () => grey(s.map.image, channel, turnOver));
  for (const m of mats) {
    const name = plain(m.name ?? "");
    const of = (...parts) => {
      const l = all.filter((s) => parts.includes(s.part));
      return (name && l.filter((s) => s.rest && (s.rest.endsWith(name) || name.endsWith(s.rest))).sort((a, b) => b.rest.length - a.rest.length)[0]) || l.sort((a, b) => Number(b.rest.startsWith(called)) - Number(a.rest.startsWith(called)) || a.rest.length - b.rest.length)[0];
    };
    const color = of("color", "colorGloss") ?? of(""), // (one that tells nothing by its name is its colour, if anything)
       normal = of("normal", "normalDx"), metal = of("metal", "metalGloss"), orm = of("orm"), rma = of("rma"), rough = of("rough"), gloss = of("gloss"), glow = of("glow"), ao = of("ao"), alpha = of("alpha");
    if (color) { m.map = once(color, "color"); m.color?.set(0xffffff); }
    if (normal) { m.normalMap = once(normal, "own"); m.normalScale?.set(1, normal.part === "normalDx" ? -1 : 1); }
    // how smooth it is often lies in the transparency of the colour or of the metal
    const shine = metal?.part === "metalGloss" ? metal : color?.part === "colorGloss" ? color : undefined;
    const dull = rough ? once(rough, "own") : orm ? once(orm, "own") : rma ? part(rma, 0) : gloss ? part(gloss, 1, true) : shine ? part(shine, 3, true) : undefined;
    if (dull) { m.roughnessMap = dull; m.roughness = 1; }
    const hard = metal ? once(metal, "own") : orm ? once(orm, "own") : rma ? part(rma, 1) : undefined;
    if (hard) { m.metalnessMap = hard; m.metalness = 1; }
    const shade = ao ? once(ao, "own") : rma ? part(rma, 2) : undefined;
    if (shade) m.aoMap = shade;
    if (glow) { m.emissiveMap = once(glow, "color"); m.emissive?.set(0xffffff); }
    if (alpha) { m.alphaMap = once(alpha, "own"); m.alphaTest = 0.5; }
    m.needsUpdate = true;
  }
  came();
}

/** ready: all its pictures have come; tris: how many triangles; lights and cameras of the file are left out. Fails when it cannot be read, or holds no model. */
export async function read(file, t) {
  const by = READ[ext(file.name)];
  if (!by) throw new Error(t.noView);
  const mine = coming = [], { root, clips } = await by(file.url), drop = [];
  let tris = 0, own = false;
  root.traverse((o) => {
    if (o.isLight || o.isCamera) drop.push(o);
    if (!o.isMesh || !o.geometry?.getAttribute("position")) return;
    tris += Math.floor((o.geometry.index?.count ?? o.geometry.getAttribute("position").count) / 3) * (o.isInstancedMesh ? o.count : 1);
    own ||= [o.material].flat().some((m) => m?.map || m?.normalMap || m?.metalnessMap);
  });
  for (const o of drop) o.parent?.remove(o);
  root.updateMatrixWorld(true);
  const box = new T.Box3().setFromObject(root);
  if (box.isEmpty()) throw new Error(t.empty3d);
  if (!own && file.skins?.length) mine.push(dress(root, file.skins, plain(file.name), !/^gl(?:b|tf)$/.test(ext(file.name))).catch((e) => console.error(e)));
  return { root, clips, tris, box, mid: box.getCenter(new T.Vector3()), R: Math.max(box.getSize(new T.Vector3()).length() / 2, 1e-6), ready: Promise.allSettled(mine) };
}
/** What it holds on the graphics card is let go. */
export function forget({ root }) {
  root.traverse((o) => {
    if (!o.isMesh) return;
    o.geometry?.dispose();
    for (const m of [o.material].flat()) { for (const v of Object.values(m ?? {})) if (v?.isTexture) v.dispose(); m?.dispose(); }
  });
}
