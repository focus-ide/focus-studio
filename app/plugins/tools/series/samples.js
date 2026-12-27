// Samples for series: perceptual before/after diffs (1px shift, compression noise, local defect) and multi-image series checks.
import { png } from "../_lib/png.js";

const BG = [28, 35, 51, 255];
const GOLD = [224, 160, 48, 255];
const BLUE = [70, 140, 220, 255];
const DARK_GOLD = [92, 66, 20, 255];
const NEON_GREEN = [40, 230, 80, 255];

/** Draw a centered colored square on a transparent background. */
const icon = (w, h, { size = 36, dx = 0, dy = 0, color = GOLD, bg = [0, 0, 0, 0] } = {}) => {
  const cx = w / 2 + dx, cy = h / 2 + dy, half = size / 2;
  return png(w, h, (x, y) => (Math.abs(x - cx) <= half && Math.abs(y - cy) <= half ? color : bg));
};

export default [
  // ---- before / after diff mode ----
  {
    name: "diff: identical images are clean",
    make: async (kit) => [
      `before=${await kit.file("a.png", icon(96, 96, { size: 44, bg: BG }))}`,
      `after=${await kit.file("b.png", icon(96, 96, { size: 44, bg: BG }))}`,
    ],
    expect: { verdict: "clean" },
  },
  {
    name: "diff: 1px shift and tiny noise ignored",
    make: async (kit) => [
      `before=${await kit.file("a.png", icon(96, 96, { size: 44, dx: 0, bg: BG }))}`,
      `after=${await kit.file("b.png", png(96, 96, (x, y) => {
        const hit = Math.abs(x - 49) <= 22 && Math.abs(y - 48) <= 22;
        const c = hit ? GOLD : BG;
        const n = ((x + y) % 3) - 1;
        return [c[0] + n, c[1] + n, c[2] + n, 255];
      }))}`,
    ],
    expect: { verdict: "clean" },
  },
  {
    name: "diff: 1px shift caught under strict preset",
    make: async (kit) => [
      `before=${await kit.file("a.png", icon(96, 96, { size: 44, dx: 0, bg: BG }))}`,
      `after=${await kit.file("b.png", icon(96, 96, { size: 44, dx: 1, bg: BG }))}`,
    ],
    set: { preset: "strict" },
    expect: { verdict: "fault", finds: { diff: 1 } },
  },
  {
    name: "diff: small local 10x10 defect caught",
    make: async (kit) => [
      `before=${await kit.file("a.png", icon(96, 96, { size: 44, bg: BG }))}`,
      `after=${await kit.file("b.png", png(96, 96, (x, y) => {
        if (x >= 43 && x < 53 && y >= 43 && y < 53) return NEON_GREEN;
        return Math.abs(x - 48) <= 22 && Math.abs(y - 48) <= 22 ? GOLD : BG;
      }))}`,
    ],
    expect: { verdict: "fault", finds: { diff: 1 } },
  },
  {
    name: "diff: small 8x8 high-contrast change on 1024x1024 screen caught despite tiny area share",
    make: async (kit) => [
      `before=${await kit.file("s1.png", png(1024, 1024, () => [120, 124, 130, 255]))}`,
      `after=${await kit.file("s2.png", png(1024, 1024, (x, y) => (x >= 500 && x < 508 && y >= 500 && y < 508 ? [250, 250, 250, 255] : [120, 124, 130, 255])))}`,
    ],
    expect: { verdict: "fault", finds: { diff: 1 } },
  },
  {
    name: "diff: subtle global warm shift (+8 dE) across whole frame caught",
    make: async (kit) => [
      `before=${await kit.file("w1.png", icon(96, 96, { size: 44, bg: [120, 120, 120, 255], color: [160, 150, 140, 255] }))}`,
      `after=${await kit.file("w2.png", icon(96, 96, { size: 44, bg: [134, 122, 108, 255], color: [176, 152, 126, 255] }))}`,
    ],
    expect: { verdict: "fault", finds: { diff: 1 } },
  },
  {
    name: "diff: mismatched dimensions flagged and diff unchecked",
    make: async (kit) => [
      `before=${await kit.file("a.png", icon(64, 64, { size: 32, bg: BG }))}`,
      `after=${await kit.file("b.png", icon(80, 64, { size: 32, bg: BG }))}`,
    ],
    expect: { verdict: "fault", finds: { size: 1 }, unchecked: ["diff"] },
  },

  // ---- series consistency mode ----
  {
    name: "series: 4 consistent transparent icons are clean",
    make: async (kit) => [
      await kit.file("01.png", icon(64, 64, { size: 38, color: GOLD })),
      await kit.file("02.png", icon(64, 64, { size: 36, color: GOLD })),
      await kit.file("03.png", icon(64, 64, { size: 40, color: GOLD })),
      await kit.file("04.png", icon(64, 64, { size: 38, color: GOLD })),
    ],
    expect: { verdict: "clean" },
  },
  {
    name: "series: 3 consistent opaque-background cards are clean",
    make: async (kit) => [
      await kit.file("c1.png", icon(64, 64, { size: 36, color: BLUE, bg: BG })),
      await kit.file("c2.png", icon(64, 64, { size: 38, color: BLUE, bg: BG })),
      await kit.file("c3.png", icon(64, 64, { size: 36, color: BLUE, bg: BG })),
    ],
    expect: { verdict: "clean" },
  },
  {
    name: "series: one clipped icon caught by margins",
    make: async (kit) => [
      await kit.file("01.png", icon(64, 64, { size: 36 })),
      await kit.file("02.png", icon(64, 64, { size: 36 })),
      await kit.file("03.png", icon(64, 64, { size: 36, dx: 14 })),
    ],
    set: { center: false },
    expect: { verdict: "fault", finds: { margins: 1 } },
  },
  {
    name: "series: one tiny icon caught by scale",
    make: async (kit) => [
      await kit.file("01.png", icon(64, 64, { size: 40 })),
      await kit.file("02.png", icon(64, 64, { size: 40 })),
      await kit.file("03.png", icon(64, 64, { size: 40 })),
      await kit.file("04.png", icon(64, 64, { size: 16 })),
    ],
    expect: { verdict: "look", finds: { scale: 1 } },
  },
  {
    name: "series: one shifted icon caught by center",
    make: async (kit) => [
      await kit.file("01.png", icon(80, 80, { size: 30 })),
      await kit.file("02.png", icon(80, 80, { size: 30 })),
      await kit.file("03.png", icon(80, 80, { size: 30, dx: 16 })),
    ],
    expect: { verdict: "look", finds: { center: 1 } },
  },
  {
    name: "series: one dark icon caught by light",
    make: async (kit) => [
      await kit.file("01.png", icon(64, 64, { size: 36, color: GOLD })),
      await kit.file("02.png", icon(64, 64, { size: 36, color: GOLD })),
      await kit.file("03.png", icon(64, 64, { size: 36, color: DARK_GOLD })),
    ],
    set: { palette: false },
    expect: { verdict: "look", finds: { light: 1 } },
  },
  {
    name: "series: one off-palette icon caught automatically as look without set.colors",
    make: async (kit) => [
      await kit.file("01.png", icon(64, 64, { size: 36, color: GOLD })),
      await kit.file("02.png", icon(64, 64, { size: 36, color: GOLD })),
      await kit.file("03.png", icon(64, 64, { size: 36, color: GOLD })),
      await kit.file("04.png", icon(64, 64, { size: 36, color: NEON_GREEN })),
    ],
    set: { light: false },
    expect: { verdict: "look", finds: { palette: 1 } },
  },
  {
    name: "series: distinct yellow and blue icons do not trigger false light alarm",
    make: async (kit) => [
      await kit.file("y1.png", icon(64, 64, { size: 36, color: [240, 220, 40, 255] })),
      await kit.file("y2.png", icon(64, 64, { size: 36, color: [240, 220, 40, 255] })),
      await kit.file("b1.png", icon(64, 64, { size: 36, color: [40, 90, 200, 255] })),
    ],
    set: { palette: false },
    expect: { verdict: "clean" },
  },
  {
    name: "series: three distinct status colours without set.colors reports unchecked palette instead of 3 faults",
    make: async (kit) => [
      await kit.file("red.png", icon(64, 64, { size: 36, color: [220, 50, 50, 255] })),
      await kit.file("grn.png", icon(64, 64, { size: 36, color: [50, 200, 80, 255] })),
      await kit.file("blu.png", icon(64, 64, { size: 36, color: [50, 110, 220, 255] })),
    ],
    expect: { verdict: "partly", unchecked: ["palette"] },
  },
  {
    name: "series: explicit project palette on single image catches foreign colour",
    make: async (kit) => [await kit.file("one.png", icon(64, 64, { size: 36, color: NEON_GREEN }))],
    set: { colors: ["#1c2333", "#e0a030"], size: false, scale: false, center: false, light: false },
    expect: { verdict: "fault", finds: { palette: 1 } },
  },
  {
    name: "series: full-bleed non-uniform border reports unchecked framing",
    make: async (kit) => [
      await kit.file("p1.png", png(64, 64, (x, y) => [x * 4, y * 4, 128, 255])),
      await kit.file("p2.png", png(64, 64, (x, y) => [x * 4, y * 4, 128, 255])),
      await kit.file("p3.png", png(64, 64, (x, y) => [x * 4, y * 4, 128, 255])),
    ],
    expect: { verdict: "partly", unchecked: ["margins", "scale", "center"] },
  },
  {
    name: "series: 1px whisker at odd y on 1024x1024 caught by margins",
    make: async (kit) => [
      await kit.file("whisker.png", png(1024, 1024, (x, y) => {
        const box = x >= 384 && x < 640 && y >= 384 && y < 640;
        const whisker = y === 511 && x >= 640;
        return box || whisker ? GOLD : [0, 0, 0, 0];
      })),
    ],
    set: { only: ["margins"] },
    expect: { verdict: "fault", finds: { margins: 1 } },
  },
  {
    name: "series: two mismatched sizes report one finding against actual size",
    make: async (kit) => [
      await kit.file("small.png", icon(64, 64, { size: 36, color: GOLD })),
      await kit.file("large.png", icon(128, 128, { size: 72, color: GOLD })),
    ],
    set: { only: ["size"] },
    expect: { verdict: "fault", finds: { size: 1 } },
  },
  {
    name: "series: empty transparent image with only palette reports unchecked",
    make: async (kit) => [
      await kit.file("empty.png", png(64, 64, () => [0, 0, 0, 0])),
    ],
    set: { only: ["palette"], colors: ["#e0a030"] },
    expect: { verdict: "partly", unchecked: ["palette"] },
  },
  {
    name: "diff mode with three pictures refused",
    make: async (kit) => [
      await kit.file("a.png", icon(64, 64)),
      await kit.file("b.png", icon(64, 64)),
      await kit.file("c.png", icon(64, 64)),
    ],
    set: { mode: "diff" },
    expect: { wrong: "exactly two images" },
  },
  {
    name: "diff: nearly invisible pixels (alpha 10) of different colour do not trigger false diff",
    make: async (kit) => [
      `before=${await kit.file("a10.png", png(96, 96, (x, y) => (x < 48 ? [240, 20, 20, 10] : GOLD)))}`,
      `after=${await kit.file("b10.png", png(96, 96, (x, y) => (x < 48 ? [20, 240, 60, 10] : GOLD)))}`,
    ],
    expect: { verdict: "clean" },
  },
  {
    name: "series: two-image scale difference (30%) is not halved by averaging",
    make: async (kit) => [
      await kit.file("big.png", icon(100, 100, { size: 60, color: GOLD })),
      await kit.file("small.png", icon(100, 100, { size: 42, color: GOLD })),
    ],
    set: { only: ["scale"] },
    expect: { verdict: "look", finds: { scale: 1 } },
  },
  {
    name: "series: two-image center shift (16%) is not halved by averaging",
    make: async (kit) => [
      await kit.file("c1.png", icon(100, 100, { size: 30, dx: -8, color: GOLD })),
      await kit.file("c2.png", icon(100, 100, { size: 30, dx: 8, color: GOLD })),
    ],
    set: { only: ["center"] },
    expect: { verdict: "look", finds: { center: 1 } },
  },
  {
    name: "diff without after image refused",
    make: async (kit) => [`before=${await kit.file("a.png", icon(64, 64))}`],
    expect: { wrong: "both before and after" },
  },
  {
    name: "series: one corrupt image marks unchecked without crashing checks on readable peers",
    make: async (kit) => [
      await kit.file("01.png", icon(64, 64, { size: 36, color: GOLD })),
      await kit.file("02.png", icon(64, 64, { size: 36, color: GOLD })),
      await kit.file("03.png", icon(64, 64, { size: 36, color: GOLD })),
      await kit.file("corrupt.png", Buffer.from("not-a-valid-png")),
    ],
    expect: { verdict: "partly", unchecked: ["size", "margins", "scale", "center", "light", "palette"] },
  },
  {
    name: "series: small 4% front-only detail colour does not trigger false peer palette alarm",
    make: async (kit) => [
      await kit.file("front.png", png(100, 100, (x, y) => {
        const body = x >= 25 && x < 75 && y >= 25 && y < 75;
        if (!body) return [0, 0, 0, 0];
        // 10x10 visor detail = 100 / 2500 = 4% of subject visible only from the front
        return x >= 45 && x < 55 && y >= 45 && y < 55 ? BLUE : GOLD;
      })),
      await kit.file("back.png", icon(100, 100, { size: 50, color: GOLD })),
      await kit.file("left.png", icon(100, 100, { size: 50, color: GOLD })),
      await kit.file("right.png", icon(100, 100, { size: 50, color: GOLD })),
    ],
    expect: { verdict: "clean" },
  },
  {
    name: "series: 8% foreign blob on one view caught as look in peer palette mode",
    make: async (kit) => [
      await kit.file("front.png", png(100, 100, (x, y) => {
        const body = x >= 25 && x < 75 && y >= 25 && y < 75;
        if (!body) return [0, 0, 0, 0];
        // 20x10 blob = 200 / 2500 = 8% of subject
        return x >= 40 && x < 60 && y >= 45 && y < 55 ? NEON_GREEN : GOLD;
      })),
      await kit.file("back.png", icon(100, 100, { size: 50, color: GOLD })),
      await kit.file("left.png", icon(100, 100, { size: 50, color: GOLD })),
      await kit.file("right.png", icon(100, 100, { size: 50, color: GOLD })),
    ],
    expect: { verdict: "look", finds: { palette: 1 } },
  },
  {
    name: "series: 7% foreign stain across all views caught as fault with explicit set.colors",
    make: async (kit) => {
      const stained = () => png(100, 100, (x, y) => {
        const body = x >= 25 && x < 75 && y >= 25 && y < 75;
        if (!body) return [0, 0, 0, 0];
        // 18x10 stain = 180 / 2500 = 7.2% of subject
        return x >= 41 && x < 59 && y >= 45 && y < 55 ? NEON_GREEN : GOLD;
      });
      return [
        await kit.file("v1.png", stained()),
        await kit.file("v2.png", stained()),
        await kit.file("v3.png", stained()),
      ];
    },
    set: { colors: ["#e0a030"] },
    expect: { verdict: "fault", finds: { palette: 3 } },
  },
];
