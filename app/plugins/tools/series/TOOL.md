# series: before/after perceptual diff and series consistency

**When.** Use `series` in two cases: (1) compare a `before` and `after` image to catch real visual changes without false alarms from recompression or 1px antialiasing shifts; (2) verify that a set of icons, cards, sketches or renders shares consistent dimensions, margins, subject scale, centering, brightness and palette. Do not use it to judge artistic beauty.

**What to give.**
- For visual diff: `before=old.png after=new.png` (or two files with `preset: "diff"`).
- For a series: 2–24 images (`pictures`), optionally with `set.colors: ["#1c2333", "#e0a030"]`.
- For a single image palette/margin check: 1 image with `set.colors`.

**What to turn.**
- Flat UI/vector comparisons where even a 1px shift matters: `preset: "strict"`.
- Icon or badge sets with strict framing: `preset: "icons"`.
- Full-bleed photographs where subjects intentionally touch the frame edges: `margins: false, scale: false, center: false` (or let `series` auto-detect non-uniform borders and mark framing unchecked).
- Series with intentionally varied brightness (day/night variants): `light: false`.
- With `set.colors` a picture may have `palette.share` (3%) of other colours. Without them the pictures are held against each other, and `palette.peers` (6%) counts: a small detail that only one side shows, such as a visor, is no stray colour.

**The answer.**
- Diff mode: `diff.png` triptych (`Before | After | Difference` with red boxes around every changed cluster), area share, max ΔE and exact pixel bboxes.
- Series mode: `series.png` contact sheet with green boxes on clean items and red highlights/labels on outliers, plus per-file dominant colours and series medians.

**Not checked.** Semantic meaning, composition aesthetics, or ICC colour profile conversion (raw decoded RGBA pixels are compared).
