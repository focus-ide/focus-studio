// Skinned columns written number by number: the Blender exporter would mend weights that are wrong, these keep them as they are.
import { glb, box } from "../_lib/glb.js";

const bones = [{ name: "root", at: [0, 0, 0] }, { name: "spine", at: [0, 0.3, 0], parent: 0 }, { name: "head", at: [0, 1.0, 0], parent: 1 }];
const names = bones.map((b) => b.name);

/** weigh(y, own): the four weights of a vertex at height y whose own bone is own. */
function part(name, weigh, x = 0) {
  const b = box([0.2, 1.4, 0.2], [x, 0.7, 0]), joints = [], weights = [];
  for (let i = 0; i < b.positions.length / 3; i++) {
    const y = b.positions[i * 3 + 1], own = y < 0.3 ? 0 : y < 1.0 ? 1 : 2;
    joints.push(own, 0, 0, 0);
    weights.push(...weigh(y, own));
  }
  return { name, ...b, joints, weights };
}
const column = (weigh) => glb([part("column", weigh)], bones);

const one = (name, weigh, expect, set = { joints: names }) => ({ name, make: async (kit) => [await kit.file("model.glb", column(weigh))], set, expect });
export default [
  one("a column written by hand, weights whole", () => [1, 0, 0, 0], { verdict: "clean" }),
  one("vertices with no weight", (y) => (y > 1.3 ? [0, 0, 0, 0] : [1, 0, 0, 0]), { verdict: "fault", finds: { weights: 1 } }),
  one("weights that do not add up to one", (y) => (y > 1.3 ? [0.5, 0, 0, 0] : [1, 0, 0, 0]), { verdict: "fault", finds: { weights: 1 } }),
  one("bones to compare with name one bone twice", () => [1, 0, 0, 0], { verdict: "partly", unchecked: ["bones"] }, { joints: ["root", "spine", "spine"] }),
  { name: "a LOD left out by its name has no weights", make: async (kit) => [await kit.file("model.glb", glb([part("column", () => [1, 0, 0, 0]), part("column_LOD1", () => [0, 0, 0, 0], 0.6)], bones))],
    set: { joints: names }, expect: { verdict: "clean" } },
];
