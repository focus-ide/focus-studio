// Samples for sheet: a sheet with everything on it, a picture without a ground of its own, a file that is no model, a wrong place of the eyes.
import { box, glb } from "../_lib/glb.js";
import { png } from "../_lib/png.js";

const thing = () => glb([{ name: "stem", ...box([0.05, 0.4, 0.05], [0, 0.2, 0]) }, { name: "head", ...box([0.16, 0.1, 0.1], [0.03, 0.45, 0]) }]), hand = () => glb([{ name: "Hand", ...box([0.09, 0.09, 0.09], [0, 0.15, 0.03]) }]);
const sketch = () => png(120, 200, (x, y) => ((Math.abs(x - 60) < 9 && y > 50 && y < 180) || (Math.abs(x - 66) < 28 && y > 20 && y <= 52) ? [90, 60, 30, 255] : [235, 240, 245, 255]));

export default [
  { name: "the sketch, four sides, the hand by eye, the mesh", make: async (kit) => [await kit.file("thing.glb", thing()), `body=${await kit.file("hand.glb", hand())}`, await kit.file("sketch.png", sketch())],
    set: { views: ["front", "left", "back", "right"], styles: ["plain", "wire"], eye: [-150, 600, 500], names: ["sketch"] }, expect: { verdict: "clean" } },
  { name: "the eyes from a file, the place to look at from the call", make: async (kit) => [await kit.file("thing.glb", thing()), await kit.file("seen.json", JSON.stringify({ eye: [-150, 600, 500], look: [0, 200, 0], side: "left", why: "held in the right hand" }))], set: { views: ["front"], look: [0, 300, 0] }, expect: { verdict: "clean" } },
  { name: "a flap turned up and a cap taken off; the sketch and a thing beside it in two parcels, each named by its file", make: async (kit) => [`model=${await kit.file("thing.glb", glb([{ name: "stem", ...box([0.05, 0.4, 0.05], [0, 0.2, 0]) }, { name: "flap__rim", ...box([0.16, 0.1, 0.01], [0, 0.3, 0.03]) }, { name: "cap", ...box([0.08, 0.05, 0.08], [0, 0.42, 0]) }]))}`,
    `pictures=${await kit.file("sketch.png", sketch())}`, `pictures=${await kit.file("other.png", sketch())}`, `moves=${await kit.file("moves.json", JSON.stringify({ flap: { kind: "turn", axis: [1, 0, 0], at: [0, 350, 30], from: 0, to: -90 }, cap: { kind: "off" }, bolt: { kind: "off" } }))}`],
    set: { views: ["front", "left"], names: ["other.png=a thing of the same game", "sketch.png=the sketch", "as it is"] }, expect: { verdict: "clean" } },
  { name: "a picture whose ground is not even is shown whole", make: async (kit) => [await kit.file("thing.glb", thing()), await kit.file("wood.png", png(90, 90, (x, y) => [(x * 53) % 255, (y * 91) % 255, (x * y) % 255, 255]))], set: { views: ["front"] }, expect: { verdict: "clean" } },
  { name: "a long flat thing", make: async (kit) => [await kit.file("long.glb", glb([{ name: "bar", ...box([1.4, 0.06, 0.1], [0, 0, 0]) }]))], expect: { verdict: "clean" } },
  { name: "no model at all", make: async (kit) => [await kit.file("no.glb", new Uint8Array([1, 2, 3]))], expect: { finds: { render: 1 } } },
];
