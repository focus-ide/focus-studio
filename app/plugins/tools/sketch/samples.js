// Samples for sketch: matching angles, line-art sketches, slight artistic lookalikes, planted silhouette/proportion/bulge defects, unchecked and invalid inputs.
import { box, glb } from "../_lib/glb.js";
import { png } from "../_lib/png.js";

const WHITE = [245, 245, 245, 255];
const INK = [28, 32, 40, 255];
const CLEAR = [0, 0, 0, 0];

/** L-shaped asymmetric model (tall vertical pillar + right foot) so its angle is unambiguous. */
const lShapeModel = () => glb([
  { name: "stem", ...box([0.4, 1.4, 0.4], [-0.3, 0.7, 0]) },
  { name: "foot", ...box([0.6, 0.4, 0.4], [0.2, 0.2, 0]) },
]);

/** Draw front silhouette of the L-shape (bounding box 1.0 wide x 1.4 tall). */
const lShapeSketch = ({ bg = CLEAR, fill = INK, scaleX = 1, missingFoot = false, extraTop = false, outlineOnly = false } = {}) =>
  png(180, 180, (x, y) => {
    // Map normalized [-0.5..0.5] x [0..1.4] into centered 180x180 canvas
    const px = ((x - 90) / (96 * scaleX));
    const py = (158 - y) / 96;
    const inStem = px >= -0.5 && px <= -0.1 && py >= 0 && py <= 1.4;
    const inFoot = !missingFoot && px >= -0.1 && px <= 0.5 && py >= 0 && py <= 0.4;
    const inTop = extraTop && px >= 0.05 && px <= 0.45 && py >= 1.0 && py <= 1.4;
    const inside = inStem || inFoot || inTop;
    if (!outlineOnly) return inside ? fill : bg;
    // Draw a 3px dark outline around the L-shape on white paper (empty white interior)
    const test = (ox, oy) => {
      const qx = ((x + ox - 90) / (96 * scaleX)), qy = (158 - (y + oy)) / 96;
      return (qx >= -0.5 && qx <= -0.1 && qy >= 0 && qy <= 1.4) || (qx >= -0.1 && qx <= 0.5 && qy >= 0 && qy <= 0.4);
    };
    if (!inside) return bg;
    const border = !test(-3, 0) || !test(3, 0) || !test(0, -3) || !test(0, 3);
    return border ? INK : bg;
  });

/** Tall T-hammer model for checking missing side head vs good match. */
const hammerModel = (withHead = true) => glb([
  { name: "handle", ...box([0.28, 1.5, 0.28], [0, 0.75, 0]) },
  ...(withHead ? [{ name: "head", ...box([1.1, 0.36, 0.36], [0, 1.32, 0]) }] : []),
]);

export default [
  {
    name: "clean front L-shape matches automatically on transparent sketch",
    make: async (kit) => [
      await kit.file("l.glb", lShapeModel()),
      await kit.file("sketch.png", lShapeSketch()),
    ],
    expect: { verdict: "clean" },
  },
  {
    name: "clean white-paper line-art outline sketch fills and matches cleanly",
    make: async (kit) => [
      await kit.file("l.glb", lShapeModel()),
      await kit.file("lineart.png", lShapeSketch({ bg: WHITE, outlineOnly: true })),
    ],
    expect: { verdict: "clean" },
  },
  {
    name: "rotated model found automatically from 3D angle search",
    make: async (kit) => [
      // Same L-shape rotated 90 deg around Y (stem along Z instead of X)
      await kit.file("l_rot.glb", glb([
        { name: "stem", ...box([0.4, 1.4, 0.4], [0, 0.7, -0.3]) },
        { name: "foot", ...box([0.4, 0.4, 0.6], [0, 0.2, 0.2]) },
      ])),
      await kit.file("sketch.png", lShapeSketch()),
    ],
    expect: { verdict: "clean" },
  },
  {
    name: "slight artistic proportion tolerance (5% wider sketch) passes cleanly",
    make: async (kit) => [
      await kit.file("l.glb", lShapeModel()),
      await kit.file("loose.png", lShapeSketch({ scaleX: 1.05 })),
    ],
    expect: { verdict: "clean" },
  },
  {
    name: "squashed proportions caught by proportions and silhouette",
    make: async (kit) => [
      await kit.file("wide.glb", glb([{ name: "wide", ...box([1.8, 0.9, 0.6], [0, 0.45, 0]) }])),
      await kit.file("tall.png", png(160, 160, (x, y) => (x >= 55 && x < 105 && y >= 25 && y < 135 ? INK : WHITE))),
    ],
    set: { angle: "front" },
    expect: { verdict: "fault", finds: { silhouette: 1, proportions: 1, bulge: [1, 4] } },
  },
  {
    name: "missing side part on L-shape caught by bulge and silhouette",
    make: async (kit) => [
      await kit.file("stem_only.glb", glb([{ name: "stem", ...box([0.4, 1.4, 0.4], [-0.3, 0.7, 0]) }])),
      await kit.file("l_sketch.png", lShapeSketch()),
    ],
    set: { angle: "front", minMatch: 30 },
    expect: { verdict: "fault", finds: { silhouette: 1, proportions: 1, bulge: [1, 2] } },
  },
  {
    name: "extra lump on model caught by bulge even when IoU passes",
    make: async (kit) => [
      await kit.file("l_lump.glb", glb([
        { name: "stem", ...box([0.4, 1.4, 0.4], [-0.3, 0.7, 0]) },
        { name: "foot", ...box([0.6, 0.4, 0.4], [0.2, 0.2, 0]) },
        { name: "lump", ...box([0.35, 0.35, 0.35], [0.08, 1.22, 0]) },
      ])),
      await kit.file("l_sketch.png", lShapeSketch()),
    ],
    set: { angle: "front", silhouette: { iou: 70 } },
    expect: { verdict: "look", finds: { bulge: 1 } },
  },
  {
    name: "strict preset catches 8% aspect drift that default ignores",
    make: async (kit) => [
      await kit.file("box.glb", glb([{ name: "b", ...box([1.0, 1.0, 1.0], [0, 0.5, 0]) }])),
      await kit.file("rect.png", png(160, 160, (x, y) => (x >= 30 && x < 130 && y >= 34 && y < 126 ? INK : WHITE))),
    ],
    set: { preset: "strict", angle: "front" },
    expect: { verdict: "look", finds: { proportions: 1 } },
  },
  {
    name: "bulge disabled suppresses extra lump finding",
    make: async (kit) => [
      await kit.file("l_lump.glb", glb([
        { name: "stem", ...box([0.4, 1.4, 0.4], [-0.3, 0.7, 0]) },
        { name: "foot", ...box([0.6, 0.4, 0.4], [0.2, 0.2, 0]) },
        { name: "lump", ...box([0.35, 0.35, 0.35], [0.08, 1.22, 0]) },
      ])),
      await kit.file("l_sketch.png", lShapeSketch()),
    ],
    set: { angle: "front", silhouette: { iou: 70 }, bulge: false },
    expect: { verdict: "clean" },
  },
  {
    name: "completely unmatchable shape in auto mode reports unchecked instead of random mismatch",
    make: async (kit) => [
      await kit.file("bar.glb", hammerModel(false)),
      // Hollow diagonal X sketch that cannot match a single solid bar from any angle
      await kit.file("x.png", png(160, 160, (x, y) => (Math.abs(x - y) < 8 || Math.abs(x + y - 160) < 8 ? INK : CLEAR))),
    ],
    expect: { verdict: "partly", unchecked: ["silhouette", "proportions", "bulge"] },
  },
  {
    name: "noisy full-bleed sketch without uniform background reports unchecked",
    make: async (kit) => [
      await kit.file("l.glb", lShapeModel()),
      await kit.file("busy.png", png(128, 128, (x, y) => [(x * 7) % 256, (y * 5) % 256, ((x + y) * 3) % 256, 255])),
    ],
    expect: { verdict: "partly", unchecked: ["silhouette", "proportions", "bulge"] },
  },
  {
    name: "broken blend model reports unchecked",
    make: async (kit) => [
      await kit.file("scene.blend", Buffer.from("BLENDER-v300")),
      await kit.file("sketch.png", lShapeSketch()),
    ],
    expect: { verdict: "partly", unchecked: ["silhouette", "proportions", "bulge"] },
  },
  {
    name: "clean transparent line-art square outline fills identically to white-paper outline",
    make: async (kit) => [
      await kit.file("cube.glb", glb([{ name: "c", ...box([1, 1, 1], [0, 0.5, 0]) }])),
      await kit.file("outline_alpha.png", png(160, 160, (x, y) => {
        const inside = x >= 30 && x < 130 && y >= 30 && y < 130;
        const inner = x >= 33 && x < 127 && y >= 33 && y < 127;
        return inside && !inner ? INK : CLEAR;
      })),
    ],
    set: { angle: "front" },
    expect: { verdict: "clean" },
  },
  {
    name: "exact fill mode preserves intentional hollow frame against solid cube",
    make: async (kit) => [
      await kit.file("cube.glb", glb([{ name: "c", ...box([1, 1, 1], [0, 0.5, 0]) }])),
      await kit.file("frame_alpha.png", png(160, 160, (x, y) => {
        const inside = x >= 30 && x < 130 && y >= 30 && y < 130;
        const inner = x >= 45 && x < 115 && y >= 45 && y < 115;
        return inside && !inner ? INK : CLEAR;
      })),
    ],
    set: { angle: "front", fill: "exact" },
    expect: { verdict: "fault", finds: { silhouette: 1, bulge: 1 } },
  },
  {
    name: "right-side protrusion on cube stays inside padded overlay and is caught cleanly",
    make: async (kit) => [
      await kit.file("cube_tab.glb", glb([
        { name: "c", ...box([1.0, 1.0, 1.0], [0, 0.5, 0]) },
        { name: "tab", ...box([0.25, 0.25, 0.25], [0.625, 0.5, 0]) },
      ])),
      await kit.file("square.png", png(160, 160, (x, y) => (x >= 30 && x < 130 && y >= 30 && y < 130 ? INK : WHITE))),
    ],
    set: { angle: "front" },
    expect: { verdict: "look", finds: { proportions: 1, bulge: 1 } },
  },
  {
    name: "left-right mirrored L-shape matched only from back flagged as look",
    make: async (kit) => [
      // Mirrored L-shape (stem on +X, foot on -X) vs sketch with stem on -X, foot on +X
      await kit.file("l_mirror.glb", glb([
        { name: "stem", ...box([0.4, 1.4, 0.4], [0.3, 0.7, 0]) },
        { name: "foot", ...box([0.6, 0.4, 0.4], [-0.2, 0.2, 0]) },
      ])),
      await kit.file("sketch.png", lShapeSketch()),
    ],
    expect: { verdict: "look", finds: { silhouette: 1 } },
  },
  {
    name: "16% taller thin model in auto mode caught by proportions without pitch cheating",
    make: async (kit) => [
      await kit.file("tall_plate.glb", glb([{ name: "p", ...box([1.0, 1.16, 0.08], [0, 0.58, 0]) }])),
      await kit.file("square.png", png(160, 160, (x, y) => (x >= 30 && x < 130 && y >= 30 && y < 130 ? INK : WHITE))),
    ],
    expect: { verdict: "look", finds: { proportions: 1 } },
  },
  {
    name: "missing thin long staff in model caught by bulge span despite tiny area",
    make: async (kit) => [
      await kit.file("body_no_staff.glb", glb([{ name: "body", ...box([0.6, 1.2, 0.4], [0, 0.6, 0]) }])),
      await kit.file("body_with_staff.png", png(180, 180, (x, y) => {
        const body = x >= 60 && x < 110 && y >= 40 && y < 140;
        const staff = x >= 110 && x < 152 && y >= 86 && y < 92;
        return body || staff ? INK : CLEAR;
      })),
    ],
    set: { angle: "front", proportions: false, silhouette: false },
    expect: { verdict: "look", finds: { bulge: 1 } },
  },
  {
    name: "invalid angle refused",
    make: async (kit) => [
      await kit.file("l.glb", lShapeModel()),
      await kit.file("sketch.png", lShapeSketch()),
    ],
    set: { angle: "sideways" },
    expect: { wrong: 'invalid angle "sideways"' },
  },
];
