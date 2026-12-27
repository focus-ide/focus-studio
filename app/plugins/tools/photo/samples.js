// Samples for photo: clean models in multiple formats, planted defects, good lookalikes, unchecked and invalid calls.
import { box, glb } from "../_lib/glb.js";

/** Invert every triangle's winding so all normals point inward (shows red in backface view). */
function invert(mesh) {
  const indices = [...mesh.indices];
  for (let i = 0; i < indices.length; i += 3) [indices[i + 1], indices[i + 2]] = [indices[i + 2], indices[i + 1]];
  const normals = mesh.normals?.map((v) => -v);
  return { ...mesh, indices, ...(normals ? { normals } : {}) };
}

/** Single-sided flat cloth quad (facing +Z, open from behind). */
const clothQuad = () => ({
  name: "cloth",
  positions: [-0.5, 0, 0, 0.5, 0, 0, 0.5, 1.0, 0, -0.5, 1.0, 0],
  normals: [0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1],
  uvs: [0, 0, 1, 0, 1, 1, 0, 1],
  indices: [0, 1, 2, 0, 2, 3],
});

/** Patch a GLB buffer so material 0 is marked doubleSided: true. */
function makeDoubleSided(bytes) {
  const buf = Buffer.from(bytes), n = buf.readUInt32LE(12), doc = JSON.parse(buf.subarray(20, 20 + n).toString());
  doc.materials = [{ pbrMetallicRoughness: { baseColorFactor: [0.75, 0.78, 0.82, 1] }, doubleSided: true }];
  for (const m of doc.meshes) for (const p of m.primitives) p.material = 0;
  const text = Buffer.from(JSON.stringify(doc)), padded = Buffer.alloc(Math.ceil(text.length / 4) * 4, 32);
  text.copy(padded);
  const out = Buffer.concat([buf.subarray(0, 20), padded, buf.subarray(20 + n)]);
  out.writeUInt32LE(out.length, 8);
  out.writeUInt32LE(padded.length, 12);
  return out;
}

/** Minimal valid OBJ cube. */
const OBJ_CUBE = `o cube
v -0.5 0 -0.5
v  0.5 0 -0.5
v  0.5 1 -0.5
v -0.5 1 -0.5
v -0.5 0  0.5
v  0.5 0  0.5
v  0.5 1  0.5
v -0.5 1  0.5
f 5 6 7 8
f 2 1 4 3
f 1 5 8 4
f 6 2 3 7
f 8 7 3 4
f 1 2 6 5
`;

/** Minimal valid ASCII STL pyramid. */
const STL_PYRAMID = `solid pyr
facet normal 0 -1 0
 outer loop
  vertex -0.5 -0.5 0
  vertex  0.5 -0.5 0
  vertex 0 0 1
 endloop
endfacet
facet normal 1 0 0
 outer loop
  vertex 0.5 -0.5 0
  vertex 0.5  0.5 0
  vertex 0 0 1
 endloop
endfacet
facet normal 0 1 0
 outer loop
  vertex 0.5 0.5 0
  vertex -0.5 0.5 0
  vertex 0 0 1
 endloop
endfacet
facet normal -1 0 0
 outer loop
  vertex -0.5  0.5 0
  vertex -0.5 -0.5 0
  vertex 0 0 1
 endloop
endfacet
facet normal 0 0 -1
 outer loop
  vertex -0.5 -0.5 0
  vertex -0.5  0.5 0
  vertex  0.5  0.5 0
 endloop
endfacet
facet normal 0 0 -1
 outer loop
  vertex -0.5 -0.5 0
  vertex  0.5  0.5 0
  vertex  0.5 -0.5 0
 endloop
endfacet
endsolid pyr
`;

export default [
  {
    name: "clean glb prop",
    make: async (kit) => [await kit.file("prop.glb", glb([{ name: "body", ...box([0.8, 1.6, 0.5], [0, 0.8, 0]) }]))],
    set: { preset: "quick" },
    expect: { verdict: "clean" },
  },
  {
    name: "clean obj cube",
    make: async (kit) => [await kit.file("cube.obj", OBJ_CUBE)],
    set: { preset: "quick" },
    expect: { verdict: "clean" },
  },
  {
    name: "clean stl pyramid",
    make: async (kit) => [await kit.file("pyramid.stl", STL_PYRAMID)],
    set: { preset: "quick" },
    expect: { verdict: "clean" },
  },
  {
    name: "thin flat disc passes framing cleanly",
    make: async (kit) => [await kit.file("disc.glb", glb([{ name: "disc", ...box([1.2, 0.08, 1.2], [0, 0.04, 0]) }]))],
    set: { preset: "quick" },
    expect: { verdict: "clean" },
  },
  {
    name: "thin 2m spear passes framing cleanly",
    make: async (kit) => [await kit.file("spear.glb", glb([{ name: "spear", ...box([0.03, 2.0, 0.03], [0, 1.0, 0]) }]))],
    set: { preset: "quick" },
    expect: { verdict: "clean" },
  },
  {
    name: "turntable preset with light backdrop and refHeight",
    make: async (kit) => [await kit.file("stand.glb", glb([{ name: "stand", ...box([0.6, 1.8, 0.4], [0, 0.9, 0]) }]))],
    set: { preset: "turntable", size: 384, background: "light", light: "dramatic", refHeight: 1.75, individual: true },
    expect: { verdict: "clean" },
  },
  {
    name: "inverted normals caught by backfaces",
    make: async (kit) => [await kit.file("flipped.glb", glb([{ name: "flipped", ...invert(box([1, 1, 1], [0, 0.5, 0])) }]))],
    set: { preset: "quick" },
    expect: { verdict: "look", finds: { backfaces: 1 } },
  },
  {
    name: "double-sided cloth passes backfaces cleanly by default",
    make: async (kit) => [await kit.file("cape.glb", makeDoubleSided(glb([invert(clothQuad())])))],
    set: { preset: "quick" },
    expect: { verdict: "clean" },
  },
  {
    name: "double-sided cloth flagged when backfaces.doubleSided is enabled",
    make: async (kit) => [await kit.file("cape.glb", makeDoubleSided(glb([invert(clothQuad())])))],
    set: { preset: "quick", backfaces: { doubleSided: true } },
    expect: { verdict: "look", finds: { backfaces: 1 } },
  },
  {
    name: "open cloth with open preset (backfaces off)",
    make: async (kit) => [await kit.file("cloth.glb", glb([clothQuad()]))],
    set: { preset: ["quick", "open"], views: ["front", "iso", "wire", "backface"] },
    expect: { verdict: "clean" },
  },
  {
    name: "stray far vertex collapses framing",
    make: async (kit) => [await kit.file("stray.glb", glb([
      { name: "main", ...box([0.2, 0.2, 0.2], [0, 0.1, 0]) },
      { name: "stray", positions: [25, 25, 25, 25.01, 25, 25, 25, 25.01, 25], normals: [0, 0, 1, 0, 0, 1, 0, 0, 1], indices: [0, 1, 2] },
    ]))],
    set: { preset: "quick" },
    expect: { verdict: "look", finds: { framing: 1 } },
  },
  {
    name: "degenerate zero-area mesh fails render",
    make: async (kit) => [await kit.file("zero.glb", glb([{ name: "zero", positions: [0, 0, 0, 0, 0, 0, 0, 0, 0], indices: [0, 1, 2] }]))],
    set: { preset: "quick" },
    expect: { verdict: "fault", finds: { render: 1 } },
  },
  {
    name: "broken blend file does not open",
    make: async (kit) => [await kit.file("scene.blend", Buffer.from("BLENDER-v300"))],
    set: { preset: "quick" },
    expect: { verdict: "fault", finds: { render: 1 } },
  },
  {
    name: "compressed glb reports unchecked, not broken",
    make: async (kit) => {
      const bytes = Buffer.from(glb([{ name: "cube", ...box([1, 1, 1]) }])), n = bytes.readUInt32LE(12), doc = JSON.parse(bytes.subarray(20, 20 + n).toString());
      doc.extensionsUsed = doc.extensionsRequired = ["KHR_draco_mesh_compression"];
      doc.meshes[0].primitives[0].extensions = { KHR_draco_mesh_compression: { bufferView: 0, attributes: { POSITION: 0 } } };
      const text = Buffer.from(JSON.stringify(doc)), padded = Buffer.alloc(Math.ceil(text.length / 4) * 4, 32);
      text.copy(padded);
      const out = Buffer.concat([bytes.subarray(0, 20), padded, bytes.subarray(20 + n)]);
      out.writeUInt32LE(out.length, 8);
      out.writeUInt32LE(padded.length, 12);
      return [await kit.file("packed.glb", out)];
    },
    set: { preset: "quick" },
    expect: { verdict: "partly", unchecked: ["render", "framing", "backfaces"] },
  },
  {
    name: "open cloth with back then front views",
    make: async (kit) => [await kit.file("cloth.glb", glb([clothQuad()]))],
    set: { preset: ["quick", "open"], views: ["back", "front"] },
    expect: { verdict: "clean" },
  },
  {
    name: "open cloth with front then back views",
    make: async (kit) => [await kit.file("cloth.glb", glb([clothQuad()]))],
    set: { preset: ["quick", "open"], views: ["front", "back"] },
    expect: { verdict: "clean" },
  },
  {
    name: "unreferenced far vertex ignored by bounds",
    make: async (kit) => {
      const b = box([1, 1, 1], [0, 0.5, 0]);
      b.positions.push(100, 0, 0);
      b.normals.push(0, 1, 0);
      b.uvs.push(0, 0);
      return [await kit.file("orphan.glb", glb([{ name: "cube", ...b }]))];
    },
    set: { preset: "quick" },
    expect: { verdict: "clean" },
  },
  {
    name: "corrupt glb with render off reports unchecked",
    make: async (kit) => [await kit.file("bad.glb", Buffer.from("not-a-glb"))],
    set: { render: false },
    expect: { verdict: "partly", unchecked: ["framing", "backfaces"] },
  },
  {
    name: "sheet and individual both off refused",
    make: async (kit) => [await kit.file("ok.glb", glb([{ name: "ok", ...box([1, 1, 1]) }]))],
    set: { sheet: false, individual: false },
    expect: { wrong: "sheet or individual" },
  },
  {
    name: "unknown setting refused",
    make: async (kit) => [await kit.file("ok.glb", glb([{ name: "ok", ...box([1, 1, 1]) }]))],
    set: { angle: "front" },
    expect: { wrong: 'has no "angle"' },
  },
];
