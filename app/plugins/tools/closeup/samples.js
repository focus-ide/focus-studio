// Samples for closeup: pictures of different sizes and a model at one place, several places, a place in millimetres, a picture without an even ground, words that make no place.
import { box, glb } from "../_lib/glb.js";
import { png } from "../_lib/png.js";

const thing = () => glb([{ name: "stem", ...box([0.05, 0.4, 0.05], [0, 0.2, 0]) }, { name: "head", ...box([0.16, 0.1, 0.1], [0.03, 0.45, 0]) }]);
const sketch = (k) => png(120 * k, 200 * k, (x, y) => ((Math.abs(x / k - 60) < 9 && y / k > 50 && y / k < 180) || (Math.abs(x / k - 66) < 28 && y / k > 20 && y / k <= 52) ? [90, 60, 30, 255] : [235, 240, 245 - (y * 20) / (200 * k), 255]));

export default [
  { name: "two pictures of different sizes and a model from four sides", make: async (kit) => [await kit.file("small.png", sketch(1)), await kit.file("large.png", sketch(3)), await kit.file("thing.glb", thing())], set: { at: [0.7, 1] }, expect: { verdict: "clean" } },
  { name: "two places, one of them in millimetres, with the mesh", make: async (kit) => [await kit.file("thing.glb", thing())], set: { at: [0, 0.3, 390, 500], styles: ["clay", "wire"] }, expect: { verdict: "clean" } },
  { name: "the thing cannot be told from its ground", make: async (kit) => [await kit.file("wood.png", png(90, 90, (x, y) => [(x * 53) % 255, (y * 91) % 255, (x * y) % 255, 255])), await kit.file("sketch.png", sketch(2))], set: { at: [0.5, 1] }, expect: { finds: { place: 1 } } },
  { name: "a hole through the whole height: nothing is there", make: async (kit) => [await kit.file("two.glb", glb([{ name: "low", ...box([0.1, 0.1, 0.1], [0, 0.05, 0]) }, { name: "high", ...box([0.1, 0.1, 0.1], [0, 0.45, 0]) }]))], set: { at: [0.3, 0.7], views: ["front"] }, expect: { finds: { place: 1 } } },
  { name: "a file that is no model", make: async (kit) => [await kit.file("no.glb", new Uint8Array([1, 2, 3]))], expect: { finds: { place: 1 } } },
];
