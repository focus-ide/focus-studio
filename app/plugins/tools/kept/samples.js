// Samples for kept: a drawing made anew with the same things on it, and one thing lost each time: a torn edge, a part, the colour of a place, the grain.
import { png } from "../_lib/png.js";

const noise = (x, y, s) => { const v = Math.sin(x * 12.9898 + y * 78.233 + s * 37.719) * 43758.5453; return v - Math.floor(v); };
/** A post with a cloth round it; the cloth hangs in threads below. seed: another hand draws the same. */
const post = ({ seed = 1, threads = true, arm = true, stain = false, grain = true, light = 0, move = 0 } = {}) => png(300, 500, (px, y) => {
  const x = px - move, cloth = y > 200 && y < 330 && Math.abs(x - 150) < 60, thread = threads && y >= 330 && y < 372 && Math.abs(x - 150) < 60 && Math.floor(x / 5) % 2 === 0 && y < 338 + 34 * noise(Math.floor(x / 5), 3, 1);
  const wood = Math.abs(x - 150) < 34 && y > 30 && y < 470, limb = arm && y > 70 && y < 110 && x >= 180 && x < 262;
  if (!cloth && !thread && !wood && !limb) return [232, 240, 247, 255];
  const base = cloth || thread ? (stain && y > 250 && y < 310 && x < 150 ? [96, 74, 52] : [190, 168, 138]) : [110, 72, 44], g = grain ? (noise(px, y, seed) - 0.5) * 36 : 0;
  return [...base.map((c) => Math.max(0, Math.min(255, Math.round(c + g + light)))), 255];
});
const two = (o) => async (kit) => [`accepted=${await kit.file("was.png", post())}`, `new=${await kit.file("now.png", post({ seed: 2, ...o }))}`];

export default [
  { name: "drawn anew, nothing lost, a little to the side", make: two({ move: 4 }), expect: { verdict: "clean" } },
  { name: "all of it lighter: told once, no place", make: two({ light: 18 }), expect: { verdict: "clean" } },
  { name: "the torn edge has become smooth", make: two({ threads: false }), set: { only: ["edge", "outline"] }, expect: { loose: true, finds: { outline: true } } },
  { name: "a limb is gone", make: two({ arm: false }), set: { only: ["outline"] }, expect: { finds: { outline: 1 } } },
  { name: "a stain where none was", make: two({ stain: true }), set: { only: ["colour"] }, expect: { finds: { colour: 1 } } },
  { name: "the stain was asked for", make: two({ stain: true }), set: { only: ["colour"], asked: [0.25, 0.6] }, expect: { finds: {} } },
  { name: "a set: each against its own, the one that is the same passed over", make: async (kit) => [`accepted=${await kit.file("was/a.png", post())}`, `accepted=${await kit.file("was/b.png", post())}`, `new=${await kit.file("now/a.png", post())}`, `new=${await kit.file("now/b.png", post({ seed: 2, arm: false }))}`], set: { only: ["outline"] }, expect: { finds: { outline: 1 } } },
  { name: "nothing was accepted yet", make: async (kit) => [`new=${await kit.file("now.png", post())}`], expect: { verdict: "clean" } },
  { name: "the grain is gone", make: two({ grain: false, seed: 1 }), set: { only: ["detail"] }, expect: { loose: true } },
];
