# lay: pictures of materials laid on a model

**When.** The model has its layout, `bake` has taken its maps, the pictures have been through `swatch`. It makes clean materials, and later lays what wear brings (soot, rust, moss) by masks. It does not draw, and it makes no folds or dents: those are the relief of the heavy model.

**What to give.** `model`: the one `bake` gave back. `baked`: its `_Normal.png` and `_AO.png`, better all of its maps with `parts.json`. `picture`: the .png files of `swatch`. `list`: its `swatch.json` (found by itself beside the pictures), stuffs.json, pictures.json: what they say of `depth`, `shine`, `metal`, `clear`, `height`, `tint` holds where lay.json is silent; plain pictures do too, with a width from there. `along`: along.json, `{ "<part>": { "axis": [x, y, z] } }`, the way of each part that has none in lay.json. A name ending in `_height` is a relief drawn for its picture. `plan`: `lay.json`.

**lay.json.** Millimetres everywhere; axes of the .glb, Y up. Other tools tell places in metres: times 1000.
```json
{ "parts": { "Bag": { "on": "canvas", "along": [0, 1, 0], "tint": [181, 154, 127], "depth": 0.15, "shine": [0.05, 0.14], "hollows": 0.3, "mix": ["canvas_2"] },
             "Buckle": { "on": "brushed", "along": "strip", "colour": "flat", "tint": [150, 148, 143], "metal": 1, "shine": [0.5, 0.75] } },
  "over": [ { "parts": ["Bag"], "on": "rust", "where": { "up": [40, 10], "ragged": "canvas" } } ],
  "places": [ { "part": "Bag", "on": "badge", "at": [0, 120, 45], "wide": 60 } ] }
```
A part is a mesh of the model, or a name of `parts.json`: `Bag` takes all of its details, `Bag__stitches` them alone, over it.
- `along`: which way the upright of the picture runs: an axis; `"strip"`: each piece of the layout lengthwise, for what winds round or bends; `"map"`: up on the map; `"any"`: no direction, each piece turned as it comes. Without it that of along.json, else the long axis of the part, or upwards. `turn`: degrees from there, against the clock. However the pieces lie on the map, turned, mirrored or stretched, the drawing keeps its size and way.
- Every piece gets another cut of the tile, half of them upside down. `flip: false`: none upside down (drips, scales). `shift: [x, y]`: this cut, in millimetres from the middle of the piece. `middle: true`: the middle of the picture in the middle of the piece (rings of a cut end; by itself with `<id>_end`).
- `tint`: the mean colour it is to have. `colour: "flat"`: only the tint, the picture works in shine and relief: metal, plastic, rubber, glass. `mix`: other cuts of the same stuff in large patches. `vary` (0.04): slow change of tone between parts and along the thing.
- `depth`: of the grain. `height`: which tone lies deep, `"dark"`, `"light"`, or `"none"`: a printed pattern gives no relief. `shine`: smoothness of the lowest and the highest places. `metal`: 0 or 1. `hollows`: how much darker grooves and lighter ridges of the baked relief are.
- A stuff with `"picture": false` needs only `tint` and `shine`. `clear`, 0 solid to 1: glass; it needs a material of its own in the model. `glow`: a colour, or a share of its own colour.

**over**: a second stuff on top, in the order they are written. All that `where` says has to be true: `up` [from, to] a height, 0 at the first, whole at the second; `edges` or `hollows` [from, to] of the curvature, 0 to 1; `towards` a direction: a cut end; `mask`: a picture on the layout, by its name among `picture`, white: here. `ragged`: true or a picture: the border follows its dark places. A picture of an edge needs its line: `up` [from, to], its top at the second; or `border: true`, the open rim of the part. `cut: true`: beyond its threads the model is clear.
**places**: a picture once, straight from before, at the point of the part nearest to `at`; also with clear places of its own.

**What comes.** `<name>_AlbedoSmoothness.png` (smoothness in alpha), `_Metallic.png`, `_Normal.png`, `_AO.png`; a material with something clear has `_AlbedoAlpha.png` and `_MetallicSmoothness.png` (smoothness in alpha) instead of the first two; with glow `_Emission.png`; `<name>.glb` with all of it inside, the shade as occlusionTexture; `<name>.blend`; `laid.json`, the numbers; with `over` or `places` `masks.png`: where which of them lies, each stuff its colour. Triangles, normals, layout and the names of the materials stay as they were. A model of several materials: a set for each, `<name>_<material>_…`. `name`: else that of the model.

**What to turn.** `shade: "colour"` when the game has no place for it: mixed into the outer colour picture; the .glb keeps a clean colour and the shade beside it. `green: "down"` for maps of DirectX, in and out.

**What it finds.** `bare`: nothing lies there. `names`: no such part. `mixed`: glass shares its material with something solid. `rims`: edges asked for on what `bake` was told is soft: left out. `fine`: too few points of the map on a thread. `soft`: the picture is coarser than the map. `across`: the surface bends so that the drawing leaves its way. `repeat`: the tile side by side with itself; look whether it shows.

**Then look:** `closeup`, `layers` with `baked` and the last version as `was`.

**Not done.** It does not see whether the stuff is right. A place that bends round a corner stretches the picture of `places`. An edge on a part with thickness has no open rim: give its height.

**Time.** Half a minute at 2048, as much again with many layers.
