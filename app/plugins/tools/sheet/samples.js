// Samples for sheet: a sheet with everything on it, a picture without a ground of its own, a file that is no model, a wrong place of the eyes.
import { box, glb } from "../_lib/glb.js";
import { png } from "../_lib/png.js";

const thing = () => glb([{ name: "stem", ...box([0.05, 0.4, 0.05], [0, 0.2, 0]) }, { name: "head", ...box([0.16, 0.1, 0.1], [0.03, 0.45, 0]) }]), hand = () => glb([{ name: "Hand", ...box([0.09, 0.09, 0.09], [0, 0.15, 0.03]) }]);
const sketch = () => png(120, 200, (x, y) => ((Math.abs(x - 60) < 9 && y > 50 && y < 180) || (Math.abs(x - 66) < 28 && y > 20 && y <= 52) ? [90, 60, 30, 255] : [235, 240, 245, 255]));

export default [
  { name: "the sketch, four sides, the hand by eye, the mesh", make: async (kit) => [await kit.file("thing.glb", thing()), `body=${await kit.file("hand.glb", hand())}`, await kit.file("sketch.png", sketch())],
    set: { views: ["front", "left", "back", "right"], styles: ["plain", "wire"], eye: [-150, 600, 500], names: ["sketch"] }, expect: { verdict: "clean" } },
  { name: "a picture whose ground is not even is shown whole", make: async (kit) => [await kit.file("thing.glb", thing()), await kit.file("wood.png", png(90, 90, (x, y) => [(x * 53) % 255, (y * 91) % 255, (x * y) % 255, 255]))], set: { views: ["front"] }, expect: { verdict: "clean" } },
  { name: "a long flat thing", make: async (kit) => [await kit.file("long.glb", glb([{ name: "bar", ...box([1.4, 0.06, 0.1], [0, 0, 0]) }]))], expect: { verdict: "clean" } },
  { name: "no model at all", make: async (kit) => [await kit.file("no.glb", new Uint8Array([1, 2, 3]))], expect: { finds: { render: 1 } } },
];
