# Clean materials
Every part as it left the workshop, before any wear. You do not make patterns by formula. The artist draws a picture of each material, the program `swatch` prepares and measures it, the program `lay` puts it on the model. You choose, set the numbers, and answer for how the thing looks.

**The measure is the chosen sketch.** Lay the thing beside it, same side, same size: no part may look poorer than there. Photographs serve for physics (shine, size, depth).

**Three layers carry a material,** and none can stand in for another:

| Layer | Carries | Comes from |
|---|---|---|
| Outline | silhouette, large folds, thickness | the mesh |
| Relief | whatever is wider than about 8 px: creases, dents, seams, cracks, knots, torn edges | the highpoly, already baked |
| Picture | whatever is finer: threads, fibres, pores, grain, small changes of tone | the material pictures |

The drawing of threads on a smooth cone is printed paper. A part that does not look like its material in plain grey goes back to the highpoly: say what is missing.

**Measures.** px = one pixel of the final map on the thing: √(outer area / 0.7) / map side; 0.5 m² on a 2048 map is about 0.4 mm. Sizes are in real millimetres, colours in sRGB 0–255. **S = smoothness = 1 − roughness.** Numbers here are starting points; a good photograph beats them, and the sketch beats both in how rich the thing looks.

## 1. The list of materials
Before anything is laid. A row for each material, also for the thread, the glue line, the pin, the inner side, the cut edge and the end face. Others hold the list against the sketch, so say where on the sketch each sign is seen.

| Field | What to write |
|---|---|
| What it is | not "leather" but "PVC on cotton backing, embossed"; how it was made and finished |
| Parts | every part of the plan has a material; `made` and `shows` of the plan are your beginning. Also what exists only in the highpoly and lies baked on another part (stitching, rivets, a weld, lettering): its name stands in `parts.json`, `Bag__stitches` |
| Pattern | cell, thread or scratch in mm, depth in mm, which way it runs on the part |
| S | from dull to shiny inside the part, and what drives the change |
| Metal | what the light meets first. Paint, rust, thick dirt, lacquered wood: not metal |
| Colour | middle, darkest, lightest, second and third tint, and why they differ |
| Known by | the two or three signs without which it is another material; the nearest wrong material |
| Photographs | link, and what each one proves |

**`now` and `later`.** Go over the sketch part by part and sort all that is seen on its surface. `now`: what belongs to the stuff itself or lies evenly all over it, even if the stuff is old: uneven threads, fuzz, bark, knots, the grey of old timber, casting skin. `later`: what has a place and a cause: soot at a vent, grease from hands, rubbed edges, runs. In doubt it is `now`. The wear step takes only what stands under `later`; a poor material is not left there in the hope that dirt will cover it.

**`stuffs.json`:** the same for the programs, one entry a material: `id`, `parts`, `what`, `wide` (mm of the thing across the picture), `count` (threads, rings, scales across that width; 0 if they cannot be counted), `along`, `shine` [from, to], `metal`, `depth` in mm, `now`, `later`; where needed `picture` and `clear`. An `id` is letters and digits only.
- **An empty `now`** makes the entry a coat for the wear step: soot, rust, bloom, moss, whatever under `later` has a pattern of its own. Order it here, together with the rest, so that its picture is ready; on the clean thing it is not laid.
- **`wide`:** one thread or cell should get at least 4 px of the map. If the real one is finer, order a picture where bunches of threads or changes in the weave are seen, as the eye sees such cloth from there; a finer repeating map in the engine only if the task allows it. A picture too narrow comes back on a long part again and again.
- **More pictures of one stuff** are no entries of their own, they belong to its entry by name: `<id>_edge` a frayed or cut edge, `<id>_end` an end face, `<id>_2`, `<id>_3` other cuts of the same piece. Say in `what` which of them you need.
- **Smooth stuffs** (bare metal, glass, plastic, rubber, paint, enamel, powder coat): the colour is one constant value. Order a grey picture of the finish alone: brush lines, orange skin, moulding grain. A coloured picture of chrome brings painted reflections, one of enamel painted stains. If the finish cannot be seen at the size of the map, write `"picture": false`: an even coat, nothing is drawn.
- **`clear`,** 0 to 1, for what one sees through: 0 is solid. Glass is a material of its own, as the plan names it under `materials`.

**The list is a plan, the sketch is the measure.** Laying it you may find that a number is wrong (raw wood came out as lacquer): change it in `lay.json` until it looks like the sketch, and say in the text which number and why. If the entry itself is wrong (another stuff, a forgotten part or coat, a sign under the wrong heading, a width no picture can hold), the list is corrected: say so, and when [List to blame] comes, mend these entries and leave all others with their ids, so that their accepted pictures stay good.

Then sort the rows by S. Neighbours on the thing should differ by at least 0.1 in S or clearly in pattern. With the colour switched off the materials should still part.

## 2. Photographs: find them and read them
**Three kinds** for each material: close with a scale ("12 oz duck canvas close up ruler"); a whole object in ordinary light, from an auction or repair page; the same object used for years, kept for the wear. Search the trade name of the finish ("phosphated steel", "fine texture powder coat"), not the look.

**Read S from the highlight.** Find a round place (cylinder, ball, rolled edge) lit by a small lamp. Width of the highlight at half its brightness, w, against the diameter of the round place, D:

| w / D | 0.03 | 0.06 | 0.10 | 0.17 | 0.25 | 0.37 | over 0.5 |
|---|---|---|---|---|---|---|---|
| S | 0.8 | 0.7 | 0.6 | 0.5 | 0.4 | 0.3 | 0.2 or less |

A large lamp or window widens it: subtract its own width as seen in something shiny nearby. No round place: a window you can recognise means S over 0.8; a soft patch with a visible place 0.5–0.7; only a slow change from light to dark under 0.35.

**Read the pattern** by counting threads or cells along a known length (coin, screw head, finger 16–20 mm). Does the shine sit on the tops or in the valleys, does the pattern repeat, does it stretch at bends?
**Read colour** in the lit part away from the highlight, and correct by something white in the picture. Two photographs that disagree: trust the plain one.
**No numbers from** renders, texture-shop pictures, catalogue shots with a softbox on both sides, wet things, heavy phone sharpening. As an example of character for the artist they are welcome.

## 3. From picture to thing
1. **Look at the sheet of `swatch` first,** at the size of the map and at the size the user sees: there the material itself must be read, not dots or a grid. What it names (`seam`, `light`, `fine`, `dots`, `grid`, `count`, `flat`) goes back to the artist as a wish: what is missing, what it should resemble. 
2. **Try one part before all.** Lay the largest or the most doubtful material on its part, take the sheet beside the sketch, settle it there. Then the rest.
3. **Write `lay.json`.** All lengths and places in millimetres, axes as in the .glb, Y up. For each part:
   - `on` which stuff, `tint`, `depth`, `shine`, `metal`, `hollows`;
   - `along`: which way the picture's upright runs: the axis from `along.json` of the game mesh; `"strip"` for what winds round or bends (wrapping, rope, strap): it follows each piece of the layout lengthwise; `"any"` for stuffs without a direction. Without it the long axis of the part. `turn`: degrees away from that;
   - `colour`: `picture`, or `flat` for metal, plastic, rubber, glass, paint, enamel, powder coat: one even colour, the picture works only in shine and relief;
   - `height`: which tone lies deep, `dark` or `light`; `none` where tone says nothing about depth (print, dye, a spotted hide);
   - `mix`: a second or third picture of the same stuff in large soft patches; `shift`: another cut of the picture; `vary`: slow change of tone. These three keep a tile from being seen;
   - `places`: a picture of its own at one place: `part`, `on`, `at` [x, y, z], `wide`.

   Same stuff, same millimetres on every part: a coarser weave on one of two sleeves is a fault. A darker or cleaner part gets another `tint`, not another scale.
4. **Direction** as the part was made. It comes from `along.json` of the **game mesh**, for there it was corrected after parts were turned or split; that of the highpoly is out of date: threads along the piece as it was cut, fibre along the board or branch, brush lines along the bar and round a turned face, scales and hair the way they lie. Wound strips each follow their own winding.
5. **Colour and grain come from one picture,** in one place: the light thread is also the raised one. Height read from tone is a guess: check it on a crease under a moving lamp.
6. **Tie them to the baked relief:** a little darker and duller in creases and grooves, lighter on ridges (`hollows`). Without it the pattern floats over the folds like a film. The relief itself must stay as strong as before the grain.
7. **`over`:** a second stuff on the same part (char over wood, bare weave under a peeled coat, primer under paint), where `where` says: `up` [from, to], `edges`, `hollows`, `towards` a side (a cut end), `mask` (a picture on the layout), all that are named at once. `ragged`: its border is torn by the picture, never a straight band. A picture of an edge (`<id>_edge`) needs its line: `up`, or `border: true` for the open rim of the part; with `cut: true` the model ends where the threads end.
8. **Large parts** need slow change over the pattern: a part cut from another piece, a side a little paler. Broad masks for this may be computed; the pattern itself may not. A single striking spot that comes back is a matter for the picture.
9. **One-off places** (a face, embroidery, a sign, one great knot) are not tiles: `places`, from the chosen sketch or drawn for it, its borders cleaned.

If no drawn picture will do for a stuff, a scanned material under a free licence may stand in, with the user's consent.

**What `lay` says** you answer: pixels to one thread, how often the same tile is seen, where the pattern runs across a part, parts without a material.

**Occlusion.** `<name>_AO.png` is always handed over and sits in the .glb as its occlusion map. If the engine has a place for it, keep it out of the colour. If the task says there is none, it is mixed into the colour file for the game (`shade`), softly and in the tint of the part, never black; the .glb still carries the clean colour with the map beside it, or it would be shaded twice.

**Glass and other clear parts** have a set of maps of their own and a material of their own in the .glb: how solid they are lies in the alpha of the colour (`_AlbedoAlpha`), so the smoothness goes into the alpha of the metal map (`_MetallicSmoothness`). No other light or shadow is painted in.

## 4. Colour, metal, smoothness: rules for all
1. **Metal is 0 or 1.** Grey only in the one pixel of a border and in thin dirt over metal. Bare metal: colour 170–255, for that is its reflection. Everything else sits between 40 and 240, down to 30 for the blackest cloth or paint; coal is about 50, rubber 53.
2. **Paint on steel is paint.** If a painted part glints like coloured metal, its metal map is wrong.
3. **S has life inside a part:** from the pattern (tops and valleys), and a slow change over the part from how it was made. One flat value is dead, except in chrome and glass; a change nobody sees under a moving lamp is too weak.
4. **Colour has tints:** several of nearly the same lightness, a warm and a cold one, thread by thread or patch by patch. One flat brown is dead. Real glass, dust and steel have far less colour than one thinks.
5. **Look for the fault in this order:** shape, then S, then pattern, then colour. Most "wrong colour" is wrong S: varnished instead of raw is a matter of S alone.
6. **Every stuff ends at its part.** A trace of one material over its neighbour shows only in the separate maps.
7. **Know which way the map runs.** A chrome patch must come out with alpha near 1, felt near 0.

## 5. What makes them known
Sizes in mm. S with few exceptions is an estimate, not a measurement: check it on a photograph. Not in the table: ask what makes it known in the outline, in the relief and in the picture, and write that down.

| Material | Known by | S | Taken for something else when |
|---|---|---|---|
| Coarse cloth: canvas, sacking | threads one can follow, each with its own thickness and tone, thick places, fuzz; creases and a frayed or hemmed edge in the shape. Canvas threads 0.6–1 apart, sacking wider | 0.05–0.15, waxed 0.35 | even dots in a square grid; threads running straight through folds |
| Fine cloth: shirting | threads below the pixel: a trace of direction, soft folds, seams | 0.15 | a visible weave: a toy's sacking |
| Wool cloth, felt | twill lines 1–2 apart under a haze of fibre; felt has fibre without threads and pressed smoother places | 0.08–0.15 | clean lines; fur at the outline |
| Knit, mail | loops or rings that hold one another, 2–6 wide; from about 8 px wide they belong to the highpoly | knit 0.1, rings as their metal | a print of rings on a smooth shirt |
| Rope, cord | strands in the shape, fibres along each strand, single hairs | 0.1–0.15 | a tube with slanted stripes |
| Leatherette, vinyl | stamped grain, the same all over: cells 0.8–2, depth 0.03–0.15; a wide clear highlight broken into glints; few soft folds | 0.55, valleys 0.1 duller | velvet (S under 0.3), wet skin (over 0.7), honeycomb |
| Smooth leather | pores and creases that change over the hide, cells 0.4–1, depth 0.01–0.05; clouds of tint 20–60 wide | 0.45, waxed 0.65, raw 0.35 | the same grain on every panel: vinyl |
| Rough or oiled leather | rounded pads of two sizes, 1.5–4, depth 0.1–0.3 | 0.35, tops smoother | depth from a harsh photograph: reptile |
| Suede, velvet | no highlight; patches lighter and darker as the pile lies, 10–40 wide | 0.15–0.3 | leather, as soon as a highlight travels |
| Raw wood | fibres that run on and bend round knots, growth lines 1–5 apart, darker end face with rings; cracks and knots in the relief; colour about 135,92,60 | 0.15–0.3, dark lines rougher | varnish: a clean highlight above the figure |
| Bark, char, stone, concrete | plates, cubes, chips or pits in the relief; many close tones | dull; char and polished stone glint on single faces | a photograph glued on a smooth body |
| Varnished wood | the figure lies below one clean highlight; pores half filled | 0.8, oiled 0.45 | raw wood, when the highlight breaks |
| Brushed, turned metal | highlight drawn out across the lines; lines follow the work, 0.1–0.4 wide, and live in S more than in relief | 0.6–0.65 | grey paint: metal 0, colour 128 |
| Cast or blasted metal | lumps 0.5–2, depth 0.05–0.15; blasted: fine even grain; machined faces brighter | 0.3–0.35 | stone, when its metal is 0 |
| Blackened steel | dark skin, bright only where cut. Metal 1 with colour 85–115 is a compromise: say so | 0.55 | black plastic |
| Chrome | the surroundings in it; no pattern | 0.95 | grey, judged under an empty sky |
| Paint on metal | white highlight over a coloured body; thin on sharp edges, gathered in corners; brush lanes or slow waves of the spray | gloss 0.65, matt 0.3 | plastic: too even; metal: a coloured highlight |
| Powder coat | rounded small details, waves 1–8 wide, depth 0.02–0.05 | 0.55, textured 0.3 | brushed steel showing through |
| Matt, glossy plastic | colour perfectly even; fine moulding grain, or none with slow shrink marks; parting line in the shape | 0.42; 0.85 | noise added to make it "richer": here calm is right |
| Rubber | colour 45–60, never black, a grey bloom | 0.28 | matt plastic, if both have one S |
| Glass | you recognise the lamp in it and see depth; dark ring at the rim | 0.95–1 | milky: S too low or the map read backwards |

Bare metal, colour as reflection: iron and steel 192,189,186; aluminium 245,246,246; brass 244,228,173; copper 251,216,184; chromium 196,197,196; titanium between 178,169,162 and 206,200,194.

**What a plain game shader cannot do:** the glowing outline of velvet, light through skin and leaves, fur and hair, a highlight drawn out by brushing. Threads finer than a pixel flicker or vanish on a small screen in motion; that only the game shows. Come as near as you can and say it aloud; the choice of another shader is the user's.

## 6. Look at your work
1. **The whole beside the sketch,** same side, same size (`sheet`). Name for every part what is seen on the sketch and not on the thing. Each such difference is mended now, or stands under `later`, or is told to the user. It is not "left".
2. **As the user sees it:** from `eye` in `seen.json` of the blockout, at that distance, and beside the accepted things of the same project if the task has them (`sample-….png`): as rich, as sharp, at the same scale. The pattern still reads as thread, fibre or grain, without dots, squares or sparkle.
3. **Part by part, close** (`closeup`), beside the same place of the sketch and the photograph. Does it look like the stuff in the plan, and by what?
4. **Each map alone, then a small lamp moved round against dark** (`layers`): the highlight travels and shows the grain. Occlusion switched on and off makes a difference in folds and joints.
5. **Against your last version** (`layers` with `was`): where contrast or grain fell though nobody asked for a calmer material, something was lost (`poorer`). Bring it back. Parts already accepted stay as they are.

**By numbers,** by part: S against photograph and sketch, with every number that left the list named; share of metal between 0.1 and 0.9 under 2%; colours in range; pixels to a thread; the slope of the grain.

## 7. When a remark comes
A remark about a pattern means: make it anew, never: take it away.

| Remark | Do | Do not |
|---|---|---|
| mosaic, dots, squares | another picture: threads close together, unequal, lighter than the gaps; check the scale | blur, make finer, lower the contrast |
| like paper, like plastic | look at the part in grey: no creases, no thickness means the highpoly | recolour it once more |
| lacquered, wet | S of this part, against a photograph | more grain |
| flat, dead | tints in the picture, `hollows`, `depth`, occlusion | noise over all |
| wallpaper | another cut of the picture for each part, slow change over large ones, no striking spot | a tiny tile |

The same place comes back a second time: do not turn the same knob again. Ask in which layer it is broken, and compare it with a part of this thing that came out well. Two remarks that exclude each other: do not guess, give [Dispute]. If a wish contradicts the chosen sketch, the sketch wins unless the user said it.

## 8. Where it goes wrong
| What happened | How it shows |
|---|---|
| Smoothness and roughness swapped | leatherette like velvet, glass milky, rubber wet |
| Scale different by part | one sleeve of sacking, one of linen |
| Pattern through folds and seams, across the fibre | cut from a block |
| Judged only in soft light | all S values look the same |
| Alpha treated as transparency | colour lost where S is low |
| Occlusion baked and forgotten | joints and folds without depth |

**Hand over** what the task lists, the occlusion map among it, and `lay.json`. In the text: which picture lies on which part, the numbers really used, every difference from the sketch with its decision, what was guessed, and what the shape did not allow.
