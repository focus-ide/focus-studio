# swatch: drawn pictures of materials made ready for a model

**When.** An image AI has drawn the materials and they are to be laid on a model: before `lay`, and as soon as the first picture is there. It draws nothing and mends nothing that is drawn wrong: what it finds goes back to the one who draws.

**What to give.** `picture`: a square one for each material, the largest the generator makes, seen straight from before, without light from one side. The name says what it is: `<id>.png` the main one; `<id>_2.png` to `_9` other cuts of the same stuff, of the same width and count; `<id>_end.png` its cut end; `<id>_edge.png` its edge: the line runs across the whole picture, the stuff below, above it an even ground of a colour the stuff does not have.
`list`: the materials as JSON, `[{ "id", "parts", "wide", "count" }]`, and beside it what was put right while drawing, `{ "<id or name of a picture>": { "wide", "count", "height" } }`, which goes before the list: `wide` millimetres of the thing across the picture, `count` threads or rings across it, 0 when there is nothing to count; `"picture": false` for an even coat that needs none; `"once": true` for a picture that is laid on one place and gets no tile. `model` with its layout, and `size` of the map: how many points of the map lie on a millimetre is counted from it, for the parts of each material. `sketch`: shown beside.

**What comes.** `<id>.png`, the tile without a seam: cut where its borders differ least, nothing is mixed, so it is a little smaller than the picture. `swatch.json`: the width of each tile in millimetres and all numbers. `lay` takes this folder as it is. An edge goes on to the sides only; its ground is clear.

**The sheets.** `sheet-1.jpg` ..., a row for each picture: four tiles together; a piece in the points of the map, three times as large; the same piece as large as the eye sees it (from `seen`, seen.json, at 60 degrees on 1080 points; without it the longest side of the model takes 900); the sketch. In the second the material itself has to be read, threads as lines; in the third it is still this stuff.

**What it finds.**
- `missing`: a material of the list without its main picture.
- `fine`: fewer than 4 points of the map on one thread: draw fewer and larger ones, or give the part more of the map. Only counted, with no `count` in the list, it is a mere hint.
- `dots`, `grid`: dark holes carry the picture instead of threads; it repeats like print. Ask for uneven threads that touch each other, not for a blur.
- `count`: another number than the list says; the program counts only what repeats evenly, so on bark and rope it is silent.
- `flat`: in the size of the map the drawing is gone.
- `light`: brighter on one side. That was evened out; shadows of single things stay.
- `seam`: the borders do not meet. Look at the four tiles.
All but the first two are for the eye: the sheet decides.

**Not done.** Whether it is the right stuff, and whether dark lies deep on it: a dyed thread looks like a deep one. One striking spot that will come back is seen on the four tiles, not measured.

**Time.** About four seconds a picture.
