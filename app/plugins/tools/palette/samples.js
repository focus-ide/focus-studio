// Pictures with a known fault put into them, and good ones that must pass.
import { png } from "../_lib/png.js";

const A = [28, 35, 51], B = [224, 160, 48], palette = ["#1c2333", "#e0a030"], halves = (x) => (x < 32 ? A : B);
const one = (name, at, set, expect) => ({ name, make: async (kit) => [await kit.file("a.png", png(64, 64, at))], set, expect });
export default [
  one("two colours of the palette", (x) => halves(x), { colors: palette }, { verdict: "clean" }),
  one("shades an eye hardly tells", (x, y) => halves(x).map((v) => v + (y % 3)), { colors: palette }, { verdict: "clean" }),
  one("a green spot", (x, y) => (x < 10 && y < 10 ? [30, 200, 60] : halves(x)), { colors: palette }, { verdict: "fault", finds: { foreign: 1 } }),
  one("a spot smaller than the share allows", (x, y) => (x < 3 && y < 3 ? [30, 200, 60] : halves(x)), { colors: palette }, { verdict: "clean" }),
  one("the same spot, strictly", (x, y) => (x < 3 && y < 3 ? [30, 200, 60] : halves(x)), { colors: palette, preset: "strict" }, { verdict: "fault", finds: { foreign: 1 } }),
  one("the spot, but the check is off", (x, y) => (x < 10 && y < 10 ? [30, 200, 60] : halves(x)), { colors: palette, foreign: false }, { verdict: "clean" }),
  one("a foreign colour that is not seen", (x, y) => (x < 10 && y < 10 ? [30, 200, 60, 0] : halves(x)), { colors: palette }, { verdict: "clean" }),
  one("a colour of the palette is missing", () => A, { colors: palette, unused: true }, { verdict: "look", finds: { unused: 1 } }),
  one("no palette is set", (x) => halves(x), undefined, { verdict: "partly", unchecked: ["foreign"] }),
  one("a colour that is none", (x) => halves(x), { colors: ["red"] }, { wrong: "is not a colour" }),
  one("a setting that is none", (x) => halves(x), { colours: palette }, { wrong: "has no \"colours\"" }),
];
