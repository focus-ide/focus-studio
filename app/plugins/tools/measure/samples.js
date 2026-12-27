// Models made of boxes on the spot, metres, Y up. What measure says as worth a look (finds of the kind "fact") is what the samples hold it to.
import { glb, box } from "../_lib/glb.js";
import { weld, boxOf } from "./scene.js";
import { section } from "./section.js";
import { rays } from "./rays.js";
import { gap } from "./gap.js";

const mesh = (name, b, extra = {}) => ({ name, ...b, ...extra });
const file = (kit, n, meshes, bones) => kit.file(n, glb(meshes, bones));
/** The same mesh with every point and normal moved by f([x, y, z], isNormal). */
const moved = (b, f) => {
  const out = { ...b, positions: [], normals: [] };
  for (let i = 0; i < b.positions.length; i += 3) {
    out.positions.push(...f(b.positions.slice(i, i + 3), false));
    out.normals.push(...f(b.normals.slice(i, i + 3), true));
  }
  return out;
};
const without = (b, face) => ({ ...b, indices: b.indices.filter((_x, i) => Math.floor(i / 6) !== face) });
// in centimetres with Z up, as an .fbx often is
const cmZup = ([x, y, z], n) => (n ? [x, -z, y] : [100 * x, -100 * z, 100 * y]);
// a box that is a little bigger than the head and over it: a helmet 5 mm off
const head = box([0.2, 0.2, 0.2], [0, 1.6, 0]), helmet = box([0.21, 0.21, 0.21], [0, 1.6, 0]);
const skinned = (w) => {
  const b = box([0.1, 0.4, 0.1], [0, 0.2, 0]), n = b.positions.length / 3;
  return { ...b, joints: Array.from({ length: n * 4 }, (_x, i) => (i % 4 === 1 ? 1 : 0)), weights: Array.from({ length: n * 4 }, (_x, i) => (i % 4 === 0 ? w(Math.floor(i / 4)) : i % 4 === 1 ? 1 - w(Math.floor(i / 4)) : 0)) };
};
const bones = [{ name: "root", at: [0, 0, 0] }, { name: "upper", at: [0, 0.2, 0], parent: 0 }];
/** A .glb with its description changed by f(json): a node turned in a mirror, a material drawn otherwise. */
const patch = (buf, f) => {
  const len = buf.readUInt32LE(12), json = JSON.parse(buf.subarray(20, 20 + len).toString("utf8")), rest = buf.subarray(20 + len);
  f(json);
  const t = Buffer.from(JSON.stringify(json)), words = Buffer.concat([t, Buffer.alloc((4 - (t.length % 4)) % 4, 32)]), head = Buffer.alloc(20);
  head.writeUInt32LE(0x46546c67, 0); head.writeUInt32LE(2, 4); head.writeUInt32LE(20 + words.length + rest.length, 8); head.writeUInt32LE(words.length, 12); head.writeUInt32LE(0x4e4f534a, 16);
  return Buffer.concat([head, words, rest]);
};
// a square, one side lifted by a centimetre: how it is cut into two triangles shows
const quad = (cut) => ({ positions: [0, 0, 0, 0.1, 0, 0, 0.1, 0, 0.1, 0, 0.01, 0.1], normals: [0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0], uvs: [0, 0, 1, 0, 1, 1, 0, 1], indices: cut ? [0, 1, 3, 1, 2, 3] : [0, 1, 2, 0, 2, 3] });
// two squares across each other; their diagonals meet where they cross
const square = (pts) => ({ positions: pts.flat(), normals: pts.flatMap(() => [0, 0, 1]), uvs: [0, 0, 1, 0, 1, 1, 0, 1], indices: [0, 1, 2, 0, 2, 3] });
// a square cut in halves along its middle, each half in two triangles; two such squares, across each other along Y
const halves = (pts) => ({ positions: pts.flat(), normals: pts.flatMap(() => [0, 1, 0]), uvs: pts.flatMap(() => [0, 0]), indices: [0, 1, 4, 0, 4, 3, 1, 2, 5, 1, 5, 4] });
const halfA = [[-0.1, -0.1, 0], [0, -0.1, 0], [0.1, -0.1, 0], [-0.1, 0.1, 0], [0, 0.1, 0], [0.1, 0.1, 0]], halfB = [[0, -0.1, -0.1], [0, -0.1, 0], [0, -0.1, 0.1], [0, 0.1, -0.1], [0, 0.1, 0], [0, 0.1, 0.1]];
const stray = (b) => ({ ...b, positions: [...b.positions, 10, 10, 10], normals: [...b.normals, 0, 1, 0], uvs: [...b.uvs, 0, 0] });
const only = (...ids) => ({ only: ids });
/** The numbers themselves, held without the page: meshes put together as measure reads them, each mesh a region; a question asked of them
 *  straight; a number that is off stops the sample with what it was. */
const straight = (meshes) => {
  const P = [], T = [], of = [];
  meshes.forEach((m, r) => { const first = P.length / 3; P.push(...m.positions); for (const i of m.indices) T.push(first + i); for (let t = 0; t < m.indices.length / 3; t++) of.push(r); });
  const model = { P: Float64Array.from(P), T: Uint32Array.from(T), box: boxOf(Float64Array.from(P)) };
  model.size = Math.hypot(...model.box.max.map((x, k) => x - model.box.min[k]));
  model.file = meshes[0].name;
  return { model, regions: { of, names: meshes.map((m) => m.name) }, welded: weld(model.P, model.size * 1e-7) };
};
const job = { lang: "en", set: { front: "+Z" }, fact() {}, find() {}, unchecked() {} };
const near = (what, got, want, tol = 0.05) => { if (!(Math.abs(got - want) <= tol)) throw new Error(`${what}: ${got}, not ${want}`); };

export default [
  // summary
  { name: "a closed box: nothing worth a look", make: async (kit) => [await file(kit, "box.glb", [mesh("box", box([0.2, 0.3, 0.1]))])], set: only("summary"), expect: { verdict: "clean" } },
  { name: "a box without its top: open edges", make: async (kit) => [await file(kit, "open.glb", [mesh("box", without(box([0.2, 0.3, 0.1]), 2))])], set: only("summary"), expect: { finds: { summary: 1 } } },
  { name: "two boxes apart are two pieces, not a fault", make: async (kit) => [await file(kit, "two.glb", [mesh("a", box([0.1, 0.1, 0.1])), mesh("b", box([0.1, 0.1, 0.1], [1, 0, 0]))])], set: only("summary"), expect: { verdict: "clean" } },
  { name: "every vertex on its bones with weights summing to 1", make: async (kit) => [await file(kit, "arm.glb", [mesh("arm", skinned(() => 0.5))], bones)], set: only("summary"), expect: { verdict: "clean" } },
  { name: "one of two meshes without UV", make: async (kit) => [await file(kit, "two.glb", [mesh("a", box([0.1, 0.1, 0.1])), mesh("b", { ...box([0.1, 0.1, 0.1], [1, 0, 0]), uvs: undefined })])], set: only("summary"), expect: { finds: { summary: 1 } } },
  // compare
  { name: "the same file twice", make: async (kit) => [await file(kit, "a.glb", [mesh("box", box([0.2, 0.3, 0.1]))]), `other=${await file(kit, "b.glb", [mesh("box", box([0.2, 0.3, 0.1]))])}`], set: only("compare"), expect: { verdict: "clean" } },
  { name: "in centimetres and Z up it is the same", make: async (kit) => [await file(kit, "a.glb", [mesh("box", box([0.2, 0.3, 0.1], [0.05, 0.4, 0]))]), `other=${await file(kit, "b.glb", [mesh("box", moved(box([0.2, 0.3, 0.1], [0.05, 0.4, 0]), cmZup))])}`], set: only("compare"), expect: { verdict: "clean" } },
  { name: "one corner moved by a millimetre", make: async (kit) => [await file(kit, "a.glb", [mesh("box", box([0.2, 0.3, 0.1]))]), `other=${await file(kit, "b.glb", [mesh("box", moved(box([0.2, 0.3, 0.1]), (p, n) => (!n && p[0] > 0 && p[1] > 0 && p[2] > 0 ? [p[0] + 0.001, p[1], p[2]] : p)))])}`], set: only("compare"), expect: { finds: { compare: 1 } } },
  { name: "one part of three moved by 3 mm, all in centimetres and Z up: told once, as that part", make: async (kit) => { const parts = (by) => [mesh("shell", box([0.2, 0.2, 0.2])), mesh("visor", box([0.1, 0.05, 0.02], [0, 0, 0.12 + by])), mesh("knob", box([0.02, 0.02, 0.02], [0.15, 0, 0]))]; return [await file(kit, "a.glb", parts(0)), `other=${await file(kit, "b.glb", parts(0.003).map((m) => ({ ...moved(m, cmZup), name: m.name })))}`]; }, set: only("compare"), expect: { finds: { compare: 1 } } },
  { name: "one part of three is gone", make: async (kit) => { const parts = [mesh("shell", box([0.2, 0.2, 0.2])), mesh("visor", box([0.1, 0.05, 0.02], [0, 0, 0.12])), mesh("knob", box([0.02, 0.02, 0.02], [0.15, 0, 0]))]; return [await file(kit, "a.glb", parts), `other=${await file(kit, "b.glb", parts.slice(0, 2))}`]; }, set: only("compare"), expect: { finds: { compare: [2, 3] } } },
  { name: "a comparison asked for, and no second file", make: async (kit) => [await file(kit, "a.glb", [mesh("box", box([0.2, 0.3, 0.1]))])], set: only("compare"), expect: { verdict: "partly", unchecked: ["compare"] } },
  { name: "moved as a whole by five centimetres", make: async (kit) => [await file(kit, "a.glb", [mesh("box", box([0.2, 0.3, 0.1]))]), `other=${await file(kit, "b.glb", [mesh("box", box([0.2, 0.3, 0.1], [0.05, 0, 0]))])}`], set: only("compare"), expect: { finds: { compare: 1 } } },
  { name: "UV of one face moved", make: async (kit) => [await file(kit, "a.glb", [mesh("box", box([0.2, 0.3, 0.1]))]), `other=${await file(kit, "b.glb", [mesh("box", (() => { const b = box([0.2, 0.3, 0.1]); for (let i = 0; i < 8; i += 2) b.uvs[i] += 0.01; return b; })())])}`], set: only("compare"), expect: { finds: { compare: 1 } } },
  // gap
  { name: "a helmet 5 mm off the head", make: async (kit) => [await file(kit, "helmet.glb", [mesh("helmet", helmet)]), await file(kit, "head.glb", [mesh("head", head)])], set: only("gap"), expect: { verdict: "clean" } },
  { name: "a helmet with a corner 2 cm into the head", make: async (kit) => [await file(kit, "helmet.glb", [mesh("helmet", moved(helmet, (p, n) => (!n && p[0] > 0 && p[1] > 1.6 && p[2] > 0 ? [p[0] - 0.025, p[1] - 0.025, p[2] - 0.025] : p)))]), await file(kit, "head.glb", [mesh("head", head)])], set: only("gap"), expect: { finds: { gap: [1, 6] } } },
  { name: "a head open at the neck under the helmet", make: async (kit) => [await file(kit, "helmet.glb", [mesh("helmet", helmet)]), await file(kit, "head.glb", [mesh("head", without(head, 3))])], set: only("gap"), expect: { verdict: "clean" } },
  { name: "a visor through the shell, parts of one model", make: async (kit) => [await file(kit, "parts.glb", [mesh("shell", box([0.2, 0.2, 0.2])), mesh("visor", box([0.1, 0.05, 0.1], [0, 0, 0.1]))])], set: { ...only("gap"), gap: { from: "visor", to: "shell" } }, expect: { finds: { gap: [1, 6] } } },
  { name: "a visor in front of the shell", make: async (kit) => [await file(kit, "parts.glb", [mesh("shell", box([0.2, 0.2, 0.2])), mesh("visor", box([0.1, 0.05, 0.01], [0, 0, 0.11]))])], set: { ...only("gap"), gap: { from: "visor", to: "shell" } }, expect: { verdict: "clean" } },
  { name: "the lining left out", make: async (kit) => [await file(kit, "helmet.glb", [mesh("shell", helmet), mesh("lining", box([0.19, 0.19, 0.19], [0, 1.6, 0]))]), await file(kit, "head.glb", [mesh("head", head)])], set: { ...only("gap"), gap: { skip: ["lining"] } }, expect: { verdict: "clean" } },
  { name: "the lining in", make: async (kit) => [await file(kit, "helmet.glb", [mesh("shell", helmet), mesh("lining", box([0.19, 0.19, 0.19], [0, 1.6, 0]))]), await file(kit, "head.glb", [mesh("head", head)])], set: only("gap"), expect: { finds: { gap: [1, 6] } } },
  // the numbers themselves: the faces of the helmet are 5 mm from the head's, its corners 8.7 mm from the head's corners
  { name: "a helmet 5 mm off: nearer than 5.5 mm", make: async (kit) => [await file(kit, "helmet.glb", [mesh("helmet", helmet)]), await file(kit, "head.glb", [mesh("head", head)])], set: { ...only("gap"), gap: { near: 5.5 } }, expect: { finds: { gap: [1, 8] } } },
  { name: "a helmet 5 mm off: not nearer than 4.5 mm", make: async (kit) => [await file(kit, "helmet.glb", [mesh("helmet", helmet)]), await file(kit, "head.glb", [mesh("head", head)])], set: { ...only("gap"), gap: { near: 4.5 } }, expect: { verdict: "clean" } },
  { name: "a bead 9 cm deep in the head: deeper than 89.5 mm", make: async (kit) => [await file(kit, "bead.glb", [mesh("bead", box([0.02, 0.02, 0.02], [0, 1.6, 0]))]), await file(kit, "head.glb", [mesh("head", head)])], set: { ...only("gap"), gap: { near: -89.5 } }, expect: { finds: { gap: [1, 8] } } },
  { name: "a bead 9 cm deep in the head: not deeper than 90.5 mm", make: async (kit) => [await file(kit, "bead.glb", [mesh("bead", box([0.02, 0.02, 0.02], [0, 1.6, 0]))]), await file(kit, "head.glb", [mesh("head", head)])], set: { ...only("gap"), gap: { near: -90.5 } }, expect: { verdict: "clean" } },
  { name: "a head turned in a mirror still has its outside out", make: async (kit) => [await file(kit, "helmet.glb", [mesh("helmet", helmet)]), await kit.file("head.glb", patch(glb([mesh("head", head)]), (j) => { j.nodes[0].scale = [-1, 1, 1]; }))], set: only("gap"), expect: { verdict: "clean" } },
  { name: "a body 2 mm out at the top and the bottom of a box", make: async (kit) => [await file(kit, "thing.glb", [mesh("thing", box([0.3, 0.2, 0.3]))]), await file(kit, "body.glb", [mesh("body", box([0.1, 0.204, 0.1]))])], set: only("gap"), expect: { finds: { gap: 2 } } },
  { name: "two squares across each other, their diagonals where they cross", make: async (kit) => [await file(kit, "squares.glb", [mesh("a", square([[-0.1, -0.1, 0], [0.1, -0.1, 0], [0.1, 0.1, 0], [-0.1, 0.1, 0]])), mesh("b", square([[0, -0.1, -0.1], [0, 0.1, -0.1], [0, 0.1, 0.1], [0, -0.1, 0.1]]))])], set: { ...only("gap"), gap: { from: "a", to: "b" } }, expect: { finds: { gap: 1 }, unchecked: ["gap"] } },
  { name: "a square 30 mm over a small cube, whatever deep is", make: async (kit) => [await file(kit, "square.glb", [mesh("square", square([[-0.05, 0.035, -0.05], [0.05, 0.035, -0.05], [0.05, 0.035, 0.05], [-0.05, 0.035, 0.05]]))]), await file(kit, "cube.glb", [mesh("cube", box([0.01, 0.01, 0.01]))])], set: { ...only("gap"), gap: { near: 30.5, deep: 1 } }, expect: { finds: { gap: [1, 8] } } },
  { name: "two triangles of one model with one corner shared, cutting each other from it", make: async (kit) => [await file(kit, "fan.glb", [mesh("a", { positions: [0, 0, 0, 0.2, 0, 0, 0, 0.2, 0], normals: [0, 0, 1, 0, 0, 1, 0, 0, 1], uvs: [0, 0, 1, 0, 0, 1], indices: [0, 1, 2] }), mesh("b", { positions: [0, 0, 0, 0.1, 0.1, -0.1, 0.1, 0.1, 0.1], normals: [1, -1, 0, 1, -1, 0, 1, -1, 0], uvs: [0, 0, 1, 0, 0, 1], indices: [0, 1, 2] })])], set: { ...only("gap"), gap: { from: "a", to: "b" } }, expect: { finds: { gap: 1 }, unchecked: ["gap"] } },
  { name: "a box standing on a slab, parts of one model", make: async (kit) => [await file(kit, "stand.glb", [mesh("slab", box([0.3, 0.02, 0.3])), mesh("cube", box([0.1, 0.1, 0.1], [0, 0.06, 0]))])], set: { ...only("gap"), gap: { from: "cube", to: "slab" } }, expect: { verdict: "clean" } },
  { name: "a small cube 1 mm out through a plate is not a 1 mm gap", make: async (kit) => [await file(kit, "plate.glb", [mesh("plate", { positions: [-0.05, 0, -0.05, 0.05, 0, -0.05, 0.05, 0, 0.05, -0.05, 0, 0.05], normals: [0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0], uvs: [0, 0, 1, 0, 1, 1, 0, 1], indices: [0, 2, 1, 0, 3, 2] })]), await file(kit, "cube.glb", [mesh("cube", box([0.01, 0.01, 0.01], [0, -0.004, 0]))])], set: { ...only("gap"), gap: { near: 2 } }, expect: { finds: { gap: 2 } } },
  { name: "a wall through a slab, past its rims", make: async (kit) => [await file(kit, "slab.glb", [mesh("slab", box([0.1, 0.02, 0.1]))]), await file(kit, "wall.glb", [mesh("wall", box([0.2, 0.4, 0.05]))])], set: only("gap"), expect: { finds: { gap: 1 } } },
  { name: "two squares in two files, each cut in halves along the line where they cross", make: async (kit) => [await file(kit, "a.glb", [mesh("a", halves(halfA))]), await file(kit, "b.glb", [mesh("b", halves(halfB))])], set: only("gap"), expect: { finds: { gap: 1 }, unchecked: ["gap"] } },
  { name: "the same two squares as parts of one model", make: async (kit) => [await file(kit, "both.glb", [mesh("a", halves(halfA)), mesh("b", halves(halfB))])], set: { ...only("gap"), gap: { from: "a", to: "b" } }, expect: { finds: { gap: 1 }, unchecked: ["gap"] } },
  { name: "a fin standing on a plate along a seam, parts of one model", make: async (kit) => [await file(kit, "fin.glb", [mesh("plate", halves(halfA)), mesh("fin", { positions: [0, -0.1, 0, 0, 0.1, 0, 0, -0.1, 0.1, 0, 0.1, 0.1], normals: [1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0], uvs: [0, 0, 1, 0, 0, 1, 1, 1], indices: [0, 1, 2, 2, 1, 3] })])], set: { ...only("gap"), gap: { from: "fin", to: "plate" } }, expect: { unchecked: ["gap"] } },
  { name: "two cubes in two files side by side, face to face", make: async (kit) => [await file(kit, "a.glb", [mesh("a", box([0.1, 0.1, 0.1]))]), await file(kit, "b.glb", [mesh("b", box([0.1, 0.1, 0.1], [0.1, 0, 0]))])], set: only("gap"), expect: { verdict: "clean" } },
  { name: "a small closed body 1 mm over a plate, its upper faces looking up as the plate does", make: async (kit) => [await file(kit, "plate.glb", [mesh("plate", { positions: [-0.05, -0.05, 0, 0.05, -0.05, 0, 0.05, 0.05, 0, -0.05, 0.05, 0], uvs: [0, 0, 1, 0, 1, 1, 0, 1], indices: [0, 1, 2, 0, 2, 3] })]), await file(kit, "tetra.glb", [mesh("tetra", { positions: [0, 0, 0.001, 0.01, 0, 0.003, 0.01, 0.01, 0.003, 0.01, 0, 0.002], uvs: [0, 0, 1, 0, 1, 1, 0, 1], indices: [0, 1, 2, 0, 3, 1, 0, 2, 3, 1, 3, 2] })])], set: { ...only("gap"), gap: { near: 1.5 } }, expect: { finds: { gap: [1, 4] } } },
  { name: "two wide boards through a thin post, each region at nought", make: async (kit) => {
      const boards = [mesh("A", box([0.3, 0.02, 0.1], [0, 0.1, 0])), mesh("B", box([0.3, 0.02, 0.1], [0, -0.1, 0]))], post = [mesh("post", box([0.02, 0.5, 0.02]))];
      const b = straight(boards), r = gap(job, b.model, straight(post).model, b.regions, { below: [], deep: 5, places: 5, near: 0, skip: [] });
      for (const g of r.regions) near(`least of ${g.region}`, g.least, 0);
      near("the post out through them", r.through.most, 140);
      return [await file(kit, "boards.glb", boards), await file(kit, "post.glb", post)];
    }, set: only("gap"), expect: { finds: { gap: 2 } } },
  { name: "a gap asked for, and nothing to measure to", make: async (kit) => [await file(kit, "box.glb", [mesh("box", box([0.2, 0.3, 0.1]))])], set: only("gap"), expect: { verdict: "partly", unchecked: ["gap"] } },
  { name: "a region over the whole model has nothing to measure to", make: async (kit) => [await file(kit, "box.glb", [mesh("box", box([0.2, 0.3, 0.1]))])], set: { ...only("gap"), regions: [{ name: "top", above: 5000 }], gap: { to: "top" } }, expect: { unchecked: ["gap"] } },
  { name: "a body that does not open is not replaced", make: async (kit) => [await file(kit, "helmet.glb", [mesh("helmet", helmet)]), `body=${await kit.file("head.glb", Buffer.from("this is not a model"))}`], set: only("gap"), expect: { unchecked: ["gap"] } },
  { name: "two regions with one name", make: async (kit) => [await file(kit, "box.glb", [mesh("box", box([0.2, 0.3, 0.1]))])], set: { regions: [{ name: "top", above: 0 }, { name: "top", below: 0 }] }, expect: { wrong: "two regions are named" } },
  // compare, more
  { name: "the same file twice, one of its parts without UV", make: async (kit) => { const parts = () => [mesh("a", box([0.1, 0.1, 0.1])), mesh("b", { ...box([0.1, 0.1, 0.1], [0.5, 0, 0]), uvs: undefined })]; return [await file(kit, "a.glb", parts()), `other=${await file(kit, "b.glb", parts())}`]; }, set: only("compare"), expect: { verdict: "clean" } },
  { name: "a point no triangle uses changes nothing", make: async (kit) => [await file(kit, "a.glb", [mesh("box", box([0.2, 0.3, 0.1]))]), `other=${await file(kit, "b.glb", [mesh("box", stray(box([0.2, 0.3, 0.1])))])}`], set: only("compare"), expect: { verdict: "clean" } },
  { name: "a thin triangle with two corners nearer than the tolerance, against itself", make: async (kit) => { const t = () => [mesh("thin", { positions: [0, 0, 0, 0.0005, 0, 0, 0, 0.1, 0], normals: [0.70710678, 0.70710678, 0, 0.70710678, 0.70710678, 0, 0.70710678, 0.70710678, 0], uvs: [0, 0, 1, 0, 0, 1], indices: [0, 1, 2] })]; return [await file(kit, "a.glb", t()), `other=${await file(kit, "b.glb", t())}`]; }, set: { ...only("compare"), compare: { move: 1, normal: 0 } }, expect: { verdict: "clean" } },
  { name: "normals turned on the part that has them, the other part without any", make: async (kit) => { const plain = { ...box([0.1, 0.1, 0.1], [0.5, 0, 0]), normals: undefined }; return [await file(kit, "a.glb", [mesh("a", box([0.1, 0.1, 0.1])), mesh("b", plain)]), `other=${await file(kit, "b.glb", [mesh("a", moved(box([0.1, 0.1, 0.1]), (p, n) => (n ? p.map((x) => -x) : p))), mesh("b", plain)])}`]; }, set: only("compare"), expect: { finds: { compare: 1 } } },
  { name: "the other lost its UV", make: async (kit) => [await file(kit, "a.glb", [mesh("box", box([0.2, 0.3, 0.1]))]), `other=${await file(kit, "b.glb", [mesh("box", { ...box([0.2, 0.3, 0.1]), uvs: undefined })])}`], set: only("compare"), expect: { finds: { compare: 1 } } },
  { name: "a square cut along the other diagonal", make: async (kit) => [await file(kit, "a.glb", [mesh("quad", quad(false))]), `other=${await file(kit, "b.glb", [mesh("quad", quad(true))])}`], set: only("compare"), expect: { finds: { compare: 1 } } },
  { name: "a bone under another parent", make: async (kit) => [await file(kit, "a.glb", [mesh("arm", skinned(() => 0.5))], bones), `other=${await file(kit, "b.glb", [mesh("arm", skinned(() => 0.5))], [bones[0], { name: "upper", at: [0, 0.2, 0] }])}`], set: only("compare"), expect: { finds: { compare: 1 } } },
  { name: "a material drawn see-through", make: async (kit) => [await file(kit, "a.glb", [mesh("box", box([0.2, 0.3, 0.1]))]), `other=${await kit.file("b.glb", patch(glb([mesh("box", box([0.2, 0.3, 0.1]))]), (j) => { j.materials[0].alphaMode = "BLEND"; }))}`], set: only("compare"), expect: { finds: { compare: 1 } } },
  { name: "another file that does not open", make: async (kit) => [await file(kit, "a.glb", [mesh("box", box([0.2, 0.3, 0.1]))]), `other=${await kit.file("b.glb", Buffer.from("this is not a model"))}`], set: only("compare"), expect: { unchecked: ["compare"] } },
  { name: "a summary alone when nothing else was asked for or given", make: async (kit) => [await file(kit, "box.glb", [mesh("box", box([0.2, 0.3, 0.1]))])], set: {}, expect: { verdict: "clean" } },
  // rays and sections
  { name: "the head seen through a slit in the helmet", make: async (kit) => [await file(kit, "helmet.glb", [mesh("helmet", without(helmet, 4))]), await file(kit, "head.glb", [mesh("head", head)])], set: { ...only("rays"), rays: { list: [{ from: [0, 1600, 400], dir: [0, 0, -1] }], through: "body" } }, expect: { finds: { rays: 1 } } },
  { name: "a closed helmet covers the head", make: async (kit) => [await file(kit, "helmet.glb", [mesh("helmet", helmet)]), await file(kit, "head.glb", [mesh("head", head)])], set: { ...only("rays"), rays: { list: [{ from: [0, 1600, 400], dir: [0, 0, -1] }, { from: [400, 1600, 0], dir: [-1, 0, 0] }], through: "body" } }, expect: { verdict: "clean" } },
  { name: "a box hidden inside another is not seen from outside", make: async (kit) => [await file(kit, "nested.glb", [mesh("outer", box([0.3, 0.3, 0.3])), mesh("inner", box([0.1, 0.1, 0.1]))])], set: { ...only("rays"), rays: { visible: 32 } }, expect: { finds: { rays: 1 } } },
  { name: "two boxes apart are seen whole", make: async (kit) => [await file(kit, "two.glb", [mesh("a", box([0.1, 0.1, 0.1])), mesh("b", box([0.1, 0.1, 0.1], [0.5, 0, 0]))])], set: { ...only("rays"), rays: { visible: 32, grid: [{ view: "front", step: 50 }], around: [{ axis: [0, 0], heights: [0], count: 8 }] } }, expect: { verdict: "clean" } },
  { name: "the numbers of a level cut through a box: 200 × 100 mm, 600 mm round, 200 cm²", make: async (kit) => {
      const { model, regions, welded } = straight([mesh("box", box([0.2, 0.3, 0.1]))]), [c] = section(job, model, regions, { heights: [0], planes: [] }, welded);
      near("contours", c.contours.length, 1); near("closed", c.contours[0].closed ? 1 : 0, 1); near("width", c.width, 200); near("depth", c.depth, 100); near("length", c.contours[0].length, 600); near("area", c.contours[0].areaCm2, 200);
      const [top] = section(job, model, regions, { heights: [150], planes: [] }, welded);
      near("a cut along the top face, contours", top.contours.length, 1); near("its length", top.contours[0].length, 600);
      const [slant] = section(job, model, regions, { heights: [], planes: [{ point: [0, 0, 0], normal: [0.4, 1, 0] }] }, welded);
      near("a slanted cut, width", slant.width, 215.4, 0.1); near("its depth", slant.depth, 100); near("its area", slant.contours[0].areaCm2, 215.4, 0.1);
      // the bottom and the top face, with the normal either way: one closed outline each time
      for (const [y, ny] of [[-150, 1], [-150, -1], [150, 1], [150, -1]]) {
        const [c2] = section(job, model, regions, { heights: [], planes: [{ point: [0, y, 0], normal: [0, ny, 0] }] }, welded);
        near(`a cut on the face at ${y} with the normal ${ny}, contours`, c2.contours.length, 1); near("its area", c2.contours[0].areaCm2, 200); near("closed", c2.contours[0].closed ? 1 : 0, 1);
      }
      // two cubes touching along an edge: two squares, not one outline round both
      const pair = straight([mesh("a", box([0.2, 0.2, 0.2], [-0.1, 0, -0.1])), mesh("b", box([0.2, 0.2, 0.2], [0.1, 0, 0.1]))]), [two] = section(job, pair.model, pair.regions, { heights: [0], planes: [] }, pair.welded);
      near("cubes touching along an edge, contours", two.contours.length, 2); near("the first area", two.contours[0].areaCm2, 400); near("the second area", two.contours[1].areaCm2, 400);
      // the same two turned inside out, the walk begun on each of the faces in turn: still two squares
      const inside = (b) => ({ ...b, indices: b.indices.map((_x, i, a) => a[i - (i % 3) + 2 - (i % 3)]) }), pairOut = [mesh("a", inside(box([0.2, 0.2, 0.2], [-0.1, 0, -0.1]))), mesh("b", inside(box([0.2, 0.2, 0.2], [0.1, 0, 0.1])))];
      for (let k = 0; k < 12; k++) {
        const turned = pairOut.map((m) => ({ ...m, indices: [...m.indices.slice(k * 3), ...m.indices.slice(0, k * 3)] })), q = straight(turned), [c4] = section(job, q.model, q.regions, { heights: [0], planes: [] }, q.welded);
        near(`cubes inside out from face ${k}, contours`, c4.contours.length, 2); near("the first area", c4.contours[0].areaCm2, 400); near("the second area", c4.contours[1].areaCm2, 400);
      }
      // a box drawn from both sides (its faces again, the other way round): one outline, told twice
      const b = box([0.2, 0.3, 0.1]), both = straight([mesh("box", { ...b, indices: [...b.indices, ...b.indices.map((_x, i, a) => a[i - (i % 3) + 2 - (i % 3)])] })]), [tw] = section(job, both.model, both.regions, { heights: [0], planes: [] }, both.welded);
      near("a box drawn from both sides, contours", tw.contours.length, 1); near("its length", tw.contours[0].length, 600); near("told twice", tw.contours[0].twice ? 1 : 0, 1);
      // a box as a .glb keeps it: 32-bit numbers, its top at 349.99999 mm; cut on its faces, and just past them
      const tall = box([0.2, 0.7, 0.1]), f32 = straight([mesh("box", { ...tall, positions: tall.positions.map(Math.fround) })]);
      for (const y of [350, -350]) near(`a cut on the face at ${y} of a box kept in 32-bit numbers, contours`, section(job, f32.model, f32.regions, { heights: [y], planes: [] }, f32.welded)[0].contours.length, 1);
      for (const x of [0, 1000000]) near(`a cut 0.1 mm past its top, the plane given at x ${x}, contours`, section(job, f32.model, f32.regions, { heights: [], planes: [{ point: [x, 350.1, 0], normal: [0, 1, 0] }] }, f32.welded)[0].contours.length, 0);
      // a flat square in the plane, drawn from both sides: its rim, told twice, and not its diagonal
      const sq = { positions: [-0.1, 0, -0.1, 0.1, 0, -0.1, 0.1, 0, 0.1, -0.1, 0, 0.1], indices: [0, 2, 1, 0, 3, 2] }, sheet = straight([mesh("sheet", { ...sq, indices: [...sq.indices, 0, 1, 2, 0, 2, 3] })]), [sh] = section(job, sheet.model, sheet.regions, { heights: [0], planes: [] }, sheet.welded);
      near("a flat square drawn from both sides, contours", sh.contours.length, 1); near("its length", sh.contours[0].length, 800); near("its area", sh.contours[0].areaCm2, 400); near("told twice", sh.contours[0].twice ? 1 : 0, 1);
      // a roof whose ridge only touches the plane: nothing is cut
      const roof = straight([mesh("roof", { positions: [-0.1, -0.1, -0.1, 0, 0, -0.1, 0.1, -0.1, -0.1, -0.1, -0.1, 0.1, 0, 0, 0.1, 0.1, -0.1, 0.1], indices: [0, 1, 4, 0, 4, 3, 1, 2, 5, 1, 5, 4] })]);
      near("a ridge that touches the plane, contours", section(job, roof.model, roof.regions, { heights: [0], planes: [] }, roof.welded)[0].contours.length, 0);
      return [await file(kit, "box.glb", [mesh("box", box([0.2, 0.3, 0.1]))])];
    }, set: { ...only("section"), section: { heights: [0] } }, expect: { verdict: "clean" } },
  { name: "the numbers of rays: a ray, a grid from the front, rays round an axis, what is seen", make: async (kit) => {
      const head = straight([mesh("head", box([0.2, 0.2, 0.2], [0, 1.6, 0]))]), r = rays(job, head.model, null, head.regions, { list: [{ from: [0, 1600, 400], dir: [0, 0, -1] }, { from: [0, 1600, 400], dir: [0, 0, 1] }], grid: [{ view: "front", step: 50, heights: [1600] }], around: [{ axis: [0, 1600 - 1600], heights: [1600], count: 8 }], visible: 0 });
      near("the ray", r.list[0].distance, 300); near("the ray away", r.list[1].miss ? 1 : 0, 1);
      // the two rays along the side faces may graze them or not; the three between hit the front face
      near("grid hits", Math.min(3, r.grid[0].rows[0].hits.filter((x) => x === 100).length), 3);
      near("radius at 0°", r.around[0].rows[0].radius[0], 100); near("radius at 45°", r.around[0].rows[0].radius[1], 141.4, 0.1);
      const off = straight([mesh("cube", box([0.2, 0.2, 0.2], [1, 0, 0]))]), ring = rays(job, off.model, null, off.regions, { list: [], grid: [], around: [{ axis: [0, 0], heights: [0], count: 4 }], visible: 0 }).around[0].rows[0].radius;
      near("a cube off the axis, rays at 0°, 180° and 270° miss", ring.filter((x) => x === null).length, 3); near("and at 90° it is 1100 mm away", ring[1], 1100);
      const nested = straight([mesh("outer", box([0.3, 0.3, 0.3])), mesh("inner", box([0.1, 0.1, 0.1]))]), v = rays(job, nested.model, null, nested.regions, { list: [], grid: [], around: [], visible: 16 }).visible;
      near("outer seen", v.regions[0].share, 100); near("inner seen", v.regions[1].share, 0);
      return [await file(kit, "box.glb", [mesh("head", box([0.2, 0.2, 0.2], [0, 1.6, 0]))])];
    }, set: { ...only("rays"), rays: { list: [{ from: [0, 1600, 400], dir: [0, 0, -1] }] } }, expect: { verdict: "clean" } },
  { name: "a grid on a flat plate has its row in the middle", make: async (kit) => {
      const { model, regions } = straight([mesh("plate", { positions: [-0.505, 0.125, -0.505, 0.505, 0.125, -0.505, 0.505, 0.125, 0.505, -0.505, 0.125, 0.505], indices: [0, 2, 1, 0, 3, 2] })]);
      const g = rays(job, model, null, regions, { list: [], grid: [{ view: "top", step: 100 }], around: [], visible: 0 }).grid[0];
      near("rows over the plate", g.rows.length, 11); near("all of them hit", g.rows.flatMap((r) => r.hits).filter((x) => x === 125).length, 121);
      let refused = false;
      try { rays(job, model, null, regions, { list: [], grid: [{ view: "front", step: 0.003 }], around: [], visible: 0 }); } catch (e) { refused = /more than/.test(e.message); }
      near("a grid of one row in the middle and a third of a million rays across is refused", refused ? 1 : 0, 1);
      return [await file(kit, "box.glb", [mesh("box", box([0.2, 0.3, 0.1]))])];
    }, set: { ...only("section"), section: { heights: [0] } }, expect: { verdict: "clean" } },
  { name: "a ray with two numbers for its way", make: async (kit) => [await file(kit, "box.glb", [mesh("box", box([0.2, 0.3, 0.1]))])], set: { ...only("rays"), rays: { list: [{ from: [0, 0, 500], dir: [0, 1] }] } }, expect: { wrong: "a ray needs" } },
  { name: "too many rays are refused before any goes", make: async (kit) => [await file(kit, "box.glb", [mesh("box", box([0.2, 0.3, 0.1]))])], set: { ...only("rays"), rays: { grid: [{ view: "front", step: 0.001 }] } }, expect: { wrong: "more than" } },
  { name: "rays round an axis need heights", make: async (kit) => [await file(kit, "box.glb", [mesh("box", box([0.2, 0.3, 0.1]))])], set: { ...only("rays"), rays: { around: [{ axis: [0, 0], count: 1000000 }] } }, expect: { wrong: "needs heights" } },
  { name: "a level cut and a slanted one", make: async (kit) => [await file(kit, "box.glb", [mesh("box", box([0.2, 0.3, 0.1]))])], set: { ...only("section"), section: { heights: [0, 100, 500], planes: [{ point: [0, 0, 0], normal: [1, 1, 0] }] } }, expect: { verdict: "clean" } },
  { name: "a plane without a normal", make: async (kit) => [await file(kit, "box.glb", [mesh("box", box([0.2, 0.3, 0.1]))])], set: { ...only("section"), section: { planes: [{ point: [0, 0, 0], normal: [0, 0, 0] }] } }, expect: { wrong: "a plane needs" } },
  { name: "a grid from a side that is none", make: async (kit) => [await file(kit, "box.glb", [mesh("box", box([0.2, 0.3, 0.1]))])], set: { ...only("rays"), rays: { grid: [{ view: "above", step: 10 }] } }, expect: { wrong: "view is one of" } },
  // refused and unchecked
  { name: "a region that is not there", make: async (kit) => [await file(kit, "parts.glb", [mesh("shell", box([0.2, 0.2, 0.2])), mesh("visor", box([0.1, 0.05, 0.01], [0, 0, 0.11]))])], set: { ...only("gap"), gap: { from: "glass", to: "shell" } }, expect: { wrong: "no region" } },
  { name: "a region with a misspelled word", make: async (kit) => [await file(kit, "box.glb", [mesh("box", box([0.2, 0.3, 0.1]))])], set: { regions: [{ name: "top", abvoe: 100 }] }, expect: { wrong: "a region has no" } },
  { name: "not a model", make: async (kit) => [await kit.file("broken.glb", Buffer.from("this is not a model"))], set: only("summary"), expect: { verdict: "partly", unchecked: ["summary"] } },
  { name: "every question turned off", make: async (kit) => [await file(kit, "box.glb", [mesh("box", box([0.2, 0.3, 0.1]))])], set: { summary: false, compare: false, gap: false, rays: false, section: false }, expect: { verdict: "clean" } },
];
