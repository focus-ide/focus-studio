# Clean materials
Every part as it left the workshop, before any wear. Maps to hand over: colour with smoothness in its alpha, metal, relief, glow. The relief of the shape comes from the bake; you add only the grain of the material.

**Measures.** px = one pixel of the final map on the thing: √(outer area / 0.7) / map side; 0.5 m² on a 2048 map is about 0.4 mm. Sizes are in real millimetres, colours in sRGB 0–255. **S = smoothness = 1 − roughness**, the same number in Blender's main shader and in Unity. Numbers here are starting points; a good photograph beats them.

## 1. First the list of materials
Do this before opening Blender. One row for each part, also for the thread, the glue line, the pin, the inner side.

| Field | What to write |
|---|---|
| Part, material | what it really is: not "leather" but "PVC on cotton backing, embossed" |
| Made and finished how | rolled, cast, pressed, woven; then brushed, sprayed, dyed, waxed |
| Bare metal or not | what the light meets first. Paint, rust, thick dirt, lacquered wood: not metal |
| Colour | middle, darkest and lightest value, second and third tint, and why they differ |
| S | middle, spread inside the part, what drives the spread |
| Pattern | cell, thread or scratch size in mm, depth in mm, direction |
| Answer to light | where the highlight sits, how wide, broken by what, what the rim does |
| Not to be confused with | the nearest wrong material, and the one sign that parts them |
| Photographs | links and what each one proves |

The last two rows are what the judge will use, so write them so that somebody else can say yes or no.
Then sort the rows by S. Neighbours on the thing should differ by at least 0.1 in S or clearly in pattern; if three materials sit within 0.05, look at the photographs again. The whole thing must be readable with the colour switched off.

## 2. Photographs: find them and read them
**Search for three kinds** for each material: (a) *close, with a scale*: "PVC leatherette swatch macro", "12 oz duck canvas close up ruler"; (b) *a whole object in ordinary light*: the same sort of thing on an auction or repair page, taken by phone from many sides; (c) *the same object used for years*, kept for the wear step. Search the trade name of the finish ("semi-aniline", "phosphated steel", "fine texture powder coat"), not the look ("dark leather").

**Read S from the highlight.** Find a round place (cylinder, ball, rolled edge) lit by a small lamp. Measure the width of the highlight at half its brightness, w, and the visible diameter of the round place, D.

| w / D | 0.03 | 0.06 | 0.10 | 0.17 | 0.25 | 0.37 | over 0.5 |
|---|---|---|---|---|---|---|---|
| S | 0.8 | 0.7 | 0.6 | 0.5 | 0.4 | 0.3 | 0.2 or less |

A large lamp or window widens the highlight: subtract its own width as seen in something shiny nearby, else you will take a glossy thing for a dull one. No round place: a window you can recognise means S over 0.8; a soft patch with a visible place 0.5–0.7; only a slow change from light to dark under 0.35.

**Read the grain** by counting cells or threads along a known length (coin, stitch of 3–4 mm, screw head, finger 16–20 mm). Look whether the shine sits on the tops or in the valleys, whether the pattern repeats, whether it stretches at bends.
**Read colour** in the lit part away from the highlight, never in it, and correct by something white in the picture. Two photographs that disagree: trust the plain one.

**Do not trust:** renders and texture-shop pictures; catalogue shots with a softbox on both sides (everything looks satin); wet or freshly oiled things; pictures whose shadows are blocked to black; heavy phone sharpening, which makes grain look deeper; a single picture for colour.
**Write down** for each material: link, what it proves, w/D, cells in 10 mm, rim lighter or darker than the middle, one sentence "it is right when…".

## 3. Colour, metal, smoothness: rules for all
1. **Metal is 0 or 1.** Grey only in the one pixel of a border and in thin dirt over metal. Bare metal: base colour 170–255, for that is its reflection. Everything else sits between 40 and 240, down to 30 for the blackest cloth or paint; coal is about 50, rubber 53. Two samples of one stuff differ by a tenth: aim at the place, not at one exact value.
2. **Paint on steel is paint.** If a painted part glints like coloured metal, its metal map is wrong.
3. **S tells the story.** Give each part a middle value, then three layers of change: slow (over 1/3 to 1 of the part, ±0.04–0.08: spraying, tanning, handling in the workshop), middle (10–30 mm, ±0.03), and one tied to the relief (tops smoother than valleys, or the reverse). Drive the layers by different causes; do not simply copy the colour noise into S. A layer that cannot be seen in the picture under a moving lamp is too weak: double it or drop it.
4. **Colour has gradients too:** ±3–6% in value from part to part, a slow change inside large parts, pieces cut from different sheets or hides slightly unlike. Build a colour from two or three tints of nearly the same value (a warm and a cold one), softly mixed; one flat brown is dead. Keep them pale: real glass, dust and steel have far less colour than one thinks. No light, no shadow, no occlusion painted in.
5. **Order of repair:** highlight first (S), then grain, then colour. Most "wrong colour" is wrong S.
6. **Every material behind its own mask,** one part or group each, made from part names; the tool `bake` leaves a map of the parts, `_Parts.png` with `parts.json`. A glass layer that lies faintly over the whole body is a common fault, seen only in the separate maps.
7. **Know which way the map runs.** Test on two pixels before anything else: a chrome patch must come out with alpha near 1, felt near 0. Read backwards, leatherette turns to velvet and glass to frosted plastic, and people then "repair" a map that was right.

## 4. Building in Blender
**A board of samples first.** For every material a cylinder 40 mm wide, a ball, and a bent sheet, with the real grain in mm, one small lamp from the upper side, one from behind at the side, a grey world, standard view transform. Render it next to the photograph and settle it there; only then put it on the thing. Put three versions of S side by side, 0.2, 0.55 and 0.8: with one and the same grain the first looks like velvet, the last like wet skin. A cloth or leather sample needs a fold and a seam, on a ball no cloth looks like cloth.

**Coordinates.**
- Hard parts: object coordinates in metres, scale applied. Noise in space has no seams and the same size on every part. Noise Scale = 1000 / size in mm.
- Straps, brushed and turned metal, wood: the pattern needs a direction. Store a vector on the points of the dense mesh (along, across, height) and use it as coordinates.
- Cloth and leather that were simulated or bent: store the flat coordinates **before** the simulation. The weave then follows the folds. Space coordinates cut through folds like through a block of marble.

**Grain below the size of a pixel.** One cell or thread needs 4 px, better 6. For px = 0.4 mm a grain of 1 mm cannot be drawn. Choose in this order: (1) a tiling detail map in the engine, if it is allowed; (2) enlarge the grain, up to twice, the same for all parts; (3) leave the relief out and give its effect to S. For (3): if the slopes of the lost relief spread by σ (standard deviation of rise over run), the new roughness is ⁴√(r⁴ + 2σ²). A grain drawn too fine comes out as sparkle near and as felt from afar.

**Adding grain to the baked relief.** Never lay one normal map over another by overlay or by averaging: both go flat. In the low-poly material: baked map (Non-Color) → Normal Map node → *Normal* input of a Bump node; grain as height in **metres** → *Height*; Strength 1, **Distance 1** (the default in 5.2 is 0.001 and the grain vanishes); Bump → shader. Then bake NORMAL, tangent space, from the low poly itself, not from the high poly, into a new image, margin type Extend. The slope that comes out is the true one, so depth is a number you can check. Mask the grain off at bolts, letters, stitches and sharp edges.

**Baking the rest.** Do not bake the diffuse colour: metals come out black. Feed colour, S and metal one after another into an Emission shader and bake EMIT, 1–4 samples, no colour management on data images (Non-Color). POSITION bakes add the samples up in 5.2: use exactly 1 sample. Join S into the alpha with numpy, mark the image as channel-packed alpha. PNG, never a lossy format. Read the saved file back and compare three known pixels.

**Helpers worth writing once:** `noise(mm)`, `warp(mm, amount)`, `cells(mm)` (Voronoi, distance to edge), `weave(step)`, `bump(height_mm)`, `spread(value, range)`. Then a material is a few lines and a table of numbers. Leatherette on such helpers, sizes in mm, tried on a sample:
```python
w   = warp(3.2, 0.7)                    # coordinates shifted by slow noise
big = smooth(cells(1.6, w), 0, 0.35)    # distance to cell edge -> 0..1
sml = smooth(cells(0.7, w), 0, 0.18)
top = big * (0.65 + 0.35*sml)           # two sizes: not a honeycomb
bump(top * 0.12)                        # mm; times 0.001 into Height
rough = lerp(top, 0.58, 0.42) + spread(noise(25), 0.04)
```

## 5. Recipes
S is middle ± spread. Depth in mm. "Tops" are the raised parts of the grain.

### Leatherette, vinyl, coated cloth
*What it is:* a plastic skin of about 0.3 mm on a foamed layer and a woven backing, 1–1.5 mm in all, printed or lacquered for shine, then pressed with a patterned roller.
*Known by:* the stamped grain. The highlight is wide but **clear**, broken into small glints on the shoulders of the grain; tops and valleys nearly one colour; the pattern even in size and depth all over; few folds, soft, with fine parallel lines in the inner bend.
*Numbers:* not metal. S 0.55 ± 0.05, valleys 0.10–0.15 duller. Cells 0.8–2 mm, depth 0.03–0.08 fine, 0.08–0.15 medium, 0.25 at most. Colour flat, ±2%, darkest 35.
*Grain:* the code in part 4: Voronoi distance to edge, coordinates shifted by nearly half a cell, a second cell size inside the first. The same strength over the whole panel: that sameness is the sign.
*Mistakes:* **velvet** — S under 0.3, or fine round noise instead of cells: no highlight and a dull even shade. **Wet** — S over 0.7 everywhere with no grain in S. **Cracked mud or honeycomb** — straight valleys of one width: more shift, a softer step, the second size.
*Honest limit:* leather with a thick painted finish has the same plastic skin on top and is bought to match vinyl. From the front only stitches, thickness, bends and cut edges part them. If the thing says "leather" and shows such a finish, this recipe is right for it.

### Smooth leather
*Known by:* pores and fine creases that change over the piece: tight on the back, loose and larger at belly and bends. Dyed leather shows its fibre and clouds of tint through the colour, painted leather hides them. The final wax or lacquer sets the shine, not the hide.
*Numbers:* S 0.45 ± 0.10 finished; waxed or polished 0.65; raw vegetable-tanned 0.35. Cells 0.4–1 mm, depth 0.01–0.05. Colour ±8% in clouds of 20–60 mm, warm dark against cooler light, each cloud with an S of its own. Valleys may be darker or, on dry and worn hide, lighter than the tops: look at the photograph.
*Grain:* as leatherette, but smaller, step 0–0.12, and depth multiplied by slow noise (0.2 to 1). Cut edges and the flesh side are fibrous, S 0.2.
*Mistake:* the same grain at the same strength on every panel: that is vinyl.

### Rough, pebbled, oiled leather
Cells 1.5–4 mm, depth 0.1–0.3, two sizes mixed, pads rounded, not flat. S 0.35 ± 0.08, tops 0.1 smoother than valleys. Oiled leather goes lighter where it is bent. *Mistake:* depth taken from a strong photograph: it reads as reptile.

### Suede and nubuck, velvet
*Known by:* **no highlight at all.** Suede is short, uneven fibre: patches 10–40 mm wide lighter and darker as the nap lies, tracks where a finger went. Velvet is long, even pile: dark where you look into it, bright along the outline and on the backs of folds.
*Numbers:* suede S 0.2 ± 0.05, nubuck 0.3; velvet 0.15. Relief almost nothing: 0.02 mm at 0.3–0.6 mm, small grains and flakes of two sizes, no threads.
*Make:* colour carries it: patches of ±10–15% with soft edges, stretched along the nap. In Blender the bright rim is Sheen; a plain game shader has none and no map can replace it. Ask for a cloth shader; if there is none, the patches of turned pile are all you have: make them irregular, never tiled, and say aloud that the rim is missing.
*Parting it from leatherette:* turn the lamp round. The patch that moves with the lamp and shows grain is leatherette; shade that stays with the folds and brightens at the outline is velvet.

### Felt
Matted fibre without threads. S 0.08 ± 0.03. Colour ±6% at 4–8 mm, single lighter hairs 3–10 mm long, 1 px. Relief: noise 1–1.5 mm with distortion, depth 0.05–0.1. Pressed places are smoother, S 0.15. *Mistake:* weave lines, or a fur-like outline.

### Cotton, canvas, wool and knit
Mix each colour from threads of two or three tints; a flat fill never looks woven.
- **Cotton shirt cloth:** thread 0.15–0.3 mm, below the pixel: no weave, only S 0.15 and a trace of direction in the colour.
- **Canvas:** threads 0.6–1 mm apart, depth 0.1–0.2, over and under in a plain weave: each thread a sine arch, neighbours half a step apart, the higher one wins. Every thread its own value ±5% and width ±10%, a thick place every 30–100 mm. S 0.15 ± 0.04; waxed 0.35 and darker.
- **Wool cloth:** diagonal lines of a twill 1–2 mm apart under a haze of fibre. S 0.1.
- **Knit:** columns of V loops 2–6 mm wide, depth 0.5–1.5: loops over 6 px belong to the high poly.

*Mistake for all:* a perfect grid, running straight through seams and folds. Turn the coordinates for each panel.

### Bare metals
Colour is the reflection. Measured values: iron and steel 192,189,186; aluminium 245,246,246; brass 244,228,173; copper 251,216,184; chromium 196,197,196; titanium between 178,169,162 and 206,200,194. Everything else is S and direction.

| Metal and finish | S | Pattern |
|---|---|---|
| Steel, brushed | 0.62 ± 0.08 | lines 0.1–0.4 mm wide, 10–60 mm long, depth 0.002–0.005 |
| Steel, turned or milled | 0.65 ± 0.05 | even arcs or rings of the tool, 0.1–0.5 mm |
| Steel, hot rolled with scale | 0.4 ± 0.1 | blue-grey, not metal where the scale is whole |
| Steel, blackened | 0.55 ± 0.08 | a dark skin: metal 1 with colour 85–115 is a compromise, say so |
| Aluminium, blasted | 0.35 ± 0.04 | fine even noise, no direction |
| Aluminium, coloured by anodising | 0.5 ± 0.05 | metal 1, tinted colour, very even |
| Brass, copper, worked | 0.7 ± 0.08 | soft polish lines in several directions |
| Cast iron, raw skin | 0.3 ± 0.08 | lumps 0.5–2 mm, depth 0.05–0.15; dark, dull; machined faces are steel |
| Chrome plate | 0.95 ± 0.02 | none; slow waves of the steel beneath |

*Brushed:* noise in coordinates squeezed 50 times along the brush line; let it drive S (±0.08) more than relief. The direction follows the way the piece was worked: along a bar, round a turned face, never across a weld without a break.
*Mistakes:* grey plastic (metal 0, colour 128); steel darkened in the colour map where the surroundings should do it; a chrome part judged under an empty sky.

### Paint on metal, powder coat
Paint is a liquid that dried: it **draws back from sharp edges and gathers in inner corners.** So edges are a little thinner and crisper, corners rounder and glossier. Brushed paint has shallow lanes along the stroke. Parts painted apart differ by a hair in tint.
- **Sprayed paint:** S 0.65 ± 0.05 half-gloss, 0.3 ± 0.05 matt. Slow waves 2–8 mm wide, 0.005–0.02 deep; thicker, softer edges; a little dry dust (S −0.15) on sides turned away from the gun.
- **Powder coat:** thicker, rounds small details; the skin of an orange: waves 1–8 mm, depth 0.02–0.05, S 0.55 ± 0.03; textured sort: bumps 0.3–0.8 mm, S 0.3.

*Known by:* a coloured body with a **white** highlight on top. A coloured highlight means metal. *Mistake:* brush lines of the steel showing through paint.

### Plastic and rubber
- **Matt moulded:** S 0.42 ± 0.04, spark-worn grain 0.1–0.4 mm, mostly below the pixel and so in S; places near ribs and gates a trifle glossier. Colour perfectly even.
- **Glossy moulded:** S 0.85 ± 0.03, slow shrink marks over the ribs, no grain.
- **Rubber:** colour 45–60, never black. S 0.28 ± 0.06, with a slight grey bloom in the colour; moulded parting line; rubbed ribs smoother.

*Mistake:* one value for all three. Set them side by side on the board.

### Wood, raw and varnished
Colour near 135,92,60 for a middle brown. Growth lines 1–5 mm apart, stretched 10–20 times along the board, bending round knots; pores as short dark dashes 0.1 × 2–8 mm in oak and ash, none to be seen in beech or pine. The end grain shows rings and is darker. Raw: S 0.22 ± 0.06, dark lines rougher. Varnished: S 0.8 ± 0.05, colour deeper and warmer, relief only a third, because lacquer fills the pores; oil finish S 0.45.
*Known by:* under varnish the figure lies **below** a clean highlight; in raw wood the highlight is broken by it. *Mistake:* one plank texture over two boards.

### Glass and lenses
S 0.95–1, not metal, colour nearly white, or the tint. Opaque game glass: make a lens from depth: a dark ring at the rim, a real curved surface, something behind it. A coating gives a faint violet or green reflection. Glow goes into the glow map only where light really leaves, brighter in the middle, with a dark frame. *Mistakes:* milky glass (map read backwards, or S under 0.85 all over); a flat glowing sticker.

## 6. Look at your work
The tool `layers` makes the pictures of 1, 3 and 4 in one go and gives the numbers by part. Look before you hand over.
1. Each map alone on the model: S in grey, metal in black and white, colour without light.
2. Colour set to one grey, metal kept: do the materials still part?
3. One small lamp, moved in three steps round the thing, against a dark ground: the highlight must travel and show the grain.
4. The same from behind at the side: rim of leatherette stays dark with a thin gleam, cloth brightens softly.
5. The photograph beside it, same angle of light, same size. Change one thing at a time; keep the last good state, for late touches often make it worse.
6. At playing distance: grain gone, contrast of materials left, no sparkle.

**By numbers,** by part: middle and spread of S against the list; share of metal between 0.1 and 0.9 under 2%; colour of non-metals within 30–240; cells per 10 mm in the finished map; slope of the grain; no part with a spread of S under 0.02 except chrome and glass.

## 7. Where scripts go wrong
| What happened | How it shows |
|---|---|
| Smoothness and roughness swapped | leatherette like velvet, glass milky, rubber wet |
| Sizes in object units with unapplied scale | grain larger on one part than on its neighbour |
| Same noise in colour, S and relief | looks like stain; use different seeds and sizes |
| One material function with only the colour changed | everything is plastic |
| Pattern through folds and seams | cut from a block |
| Data image saved as colour | S off by 0.1–0.2, greyish metal |
| Strength in place of depth | grain deeper on small maps than on large |
| Judged only in soft light | all S values look the same |
| Alpha treated as transparency | colour lost where S is low |

**Hand over:** the maps, the list of materials with the numbers really used, the board, the photographs, which way each map runs, and what was guessed.
