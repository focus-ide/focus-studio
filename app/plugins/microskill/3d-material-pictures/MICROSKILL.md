# Drawing pictures of materials
For each material of the list you draw one picture: a flat piece of the stuff itself, seen straight from above. A program closes its edges, shrinks it to the size of the map and lays it over the model, many times side by side. The shape, the folds and the shadows are already on the model. You give what is finer than they are: threads, fibres, pores, grain, small changes of tone.

**The whole picture often shrinks to a few hundred pixels.** What charms at full size may be gone there, and what is left decides. So draw for the small size, and look at it small before you give it away.

## Before you draw
1. Look at the part on the chosen sketch, as large as you can get it. Its character is your aim: how coarse, how uneven, how warm. Then at the photographs, for how such a stuff is really built.
2. Read the row of the list: what it is, `wide` (how many millimetres lie across the picture), `count` (how many threads, rings or scales that makes), `along` (which way it runs), `now` (what must be seen).
3. `later` is not yours now: no dirt, soot, stains or rubbed places, unless such a mark is itself the material that was ordered: an entry with an empty `now` is a coat for the wear step (soot, rust, bloom). Draw it with the others.

## What to ask the generator for
Say all of it, in plain words, each time:
- **what:** the stuff, how it is made, how old and how coarse; undyed or of which colour;
- **size:** "a piece 100 mm wide, about 55 threads across";
- **how it is seen:** flat, straight from above, no perspective, sharp from corner to corner, filling the whole square, no border, no table, no object, no writing;
- **light:** even from all sides, no shine, no shadow to one side, no darker corners;
- **direction:** the main thread, fibre or brush line runs upright, unless the list says otherwise;
- **no folds, creases, dents or seams:** they come from the shape. Painted on, they lie on the model like print;
- **unevenness,** and which: see below.

## What makes a material readable
- **The stuff, not the gaps.** Threads lie close, are lighter than what is between them, and can be followed along their whole way. If black holes are the strongest thing in the picture, small it becomes a grid of dots. The same with rings, scales, wicker, planks: each piece has its body and its edge, the gap is thin and not black.
- **Neighbours differ:** in thickness, in tone, a little in direction. An even grid turns into a mosaic when small.
- **Three sizes at once:** large pale and dark patches, bunches of threads or bands of fibre, and single hairs and pores. The small size keeps the first two, so they must be there.
- **The stuff built the way it grows or is made:** wood has fibres that go on, bend round a knot, end in cracks; leather has pores and creases that change over the hide; stamped leatherette is the same all over; cast stone has grains and pits of many sizes.
- **Nothing that catches the eye alone.** One dark knot or bright spot comes back in every copy. Several quiet ones, spread unevenly.
- **Calm stuffs stay calm.** Moulded plastic, rubber, paint: hardly anything to see is right. Do not make them rich.

## Special pictures
- **Bare metal, glass, gloss:** never as a photograph, for the reflections would be painted on for good. Draw a grey picture of the finish alone: brush lines, orange skin, fine pits, light on middle grey.
- **Edge** (`<id>_edge.png`): frayed threads, a cut edge, a hem. The edge runs across the whole picture from side to side, the stuff below it, above it an even ground of a colour that the stuff does not have. A frayed edge is a few tears of different depth and loose threads on a long, nearly whole edge, not a row of teeth.
- **End face** (`<id>_end.png`): the cut of a board or rope as it is, filling the square, its rings round the middle.
- **A pattern in colour only** (print, dye, a spotted hide): dark there does not mean deep. Write `"height": "none"` into `pictures.json`, or the program will make hollows of it.
- **Soot, char, rust, moss as a stuff:** the same rules; let its thickness change over the picture, for its border on the model is torn by this.

## Look, choose, draw again
1. Shrink it to the size of the map (the sheet of `swatch`, or `wide` × pixels to a millimetre), then to the size at which the user sees the thing. At the first the threads or fibres are still lines, at the second it is still this stuff and no other.
2. Lay four copies side by side: no seam, no spot that comes back, no light growing to one side.
3. Lay it beside the piece of the sketch. Not poorer, not cleaner, not of another temperature.
4. **Count.** The generator does not keep to numbers. If everything is only a little larger or smaller, do not draw again: write into `pictures.json` how many millimetres the picture really shows. If the proportions are wrong, draw again.
5. Make two or three and take the best small one, not the best large one.
6. A new attempt begins from the words and the sketch, not from your last picture: from copy to copy false squiggles and dirt grow in it.
7. A remark says what is missing. "Dots" means better threads, not weaker ones. Never answer by blurring, paling or making finer.

All pictures lie on one thing: side by side they must be of one world, as sharp and as rich as each other where the stuffs allow it.

**Hand over** a square PNG for each at the largest size of the generator, named `<id>.png`. For a stuff that covers a large part a second and a third cut of it, `<id>_2.png`, `<id>_3.png`: same width, same threads, other knots and patches; laid in turns they keep the picture from being seen to repeat. An entry with `"picture": false` gets none.
Beside them `pictures.json`, only for what came out otherwise than the list says: `{ "<id>": { "wide": 120, "count": 48, "height": "none" } }`; `height` is the tone that lies deep, `dark`, `light` or `none`. The programs read this file, not your text. Nothing differs: leave it out.
In the text for each: what it shows, which way it runs, which place is the weakest.
