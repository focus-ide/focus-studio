# closeup: the same place close up, side by side

**When.** You judge one place of a thing: is this edge as on the sketch, does the winding go round all the sides, which of five pictures has it best. Seen whole a thing hides that. Take it instead of cutting the pictures by a script of
your own: the thing is found on each picture by itself, and all of them come out at one scale.

**What to give.** Any mix of pictures (`.png`, `.jpg`, `.webp`; the thing on an even or see-through ground, standing the same way on all) and models. A model is shot anew at that place, sharply, from every side.

**What to turn.**
- The place: `at: [0.1, 0.45]`, from the bottom 0 to the top 1 of the thing's height; with a model in millimetres too, `at: [40, 220]`. Several places in one call: `at: [0, 0.2, 0.7, 1]`, a picture for each.
- A narrow place on a wide thing: `across: [0.6, 1]`.
- Something that goes round (a winding, a strap, a seam): all four sides, which is how it stands, and follow one line from picture to picture.
- The shape without its colours: `styles: ["clay"]`; the mesh there: `["wire"]`.
- Pictures alone, with a ruler: `tall: 465`.

**The answer.** `closeup.jpg` (`closeup-1.jpg`, `-2` ... for several places), and which number is what. The red marks are the height from the bottom. Name a fault by the number and the height: "3, at 14 cm".

**Not checked.** What is wrong there: that you see. How far the outline of a model is from a sketch is measured by `sketch`; what else has changed on a new picture is found by `kept`.
