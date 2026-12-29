# Judging the game mesh and its baked relief
Two judges, apart from each other; neither built it. Programs count, you decide what matters. Judge at the **largest show** (shop, full screen), then once from afar. A picture is missing: ask, do not guess.

**You need:** light and heavy mesh from the same cameras; black outlines laid over each other; the light one in dark gloss without a map; wire over grey; hard edges in red; the baked one beside the heavy one under a low light from two sides; the list of numbers.

## Look in this order
A step fails badly: stop and send it back.

1. **Outline.** Light over heavy from all sides, also from above, below and 3/4. Corners on something round? A strap, hem, brim or frame without its curve or thickness?
2. **Shading without the map.** Dark patches on flats, a crease across a curve, one dull field in a row of even ones, light that stops where the surface does not. The map will not cure it.
3. **Hard edges.** Follow each red line. It runs along a true corner and closes or ends at a rim.
4. **Where the triangles went.** Name the densest place. Does the outline or a bend need it? Name two places where a third could go unnoticed.
5. **Wire.** Long slivers, stars on curved places, touching rings that do not line up, rows of needless faces on straight pieces.
6. **Joints.** Parts pushed into each other: does the line sit in a real joint? Flicker, gaps, buried halves?
7. **Relief, side by side.** First one bolt and one groove: **is raised still raised?** Then every row of bolts, groove, seam, letter: same place, round, upright, same strength.
8. **Edges in the bake.** A line along a bevel, a step of light, waves at rims, a cross of shade on a flat, black spots, the print of a neighbour. Turn the light by 90°: some show only then.
9. **Bends,** if it moves: greatest angle and half of it. Does it pinch, lose thickness, does a rigid plate bend?

## Fault
- Relief turned inside out, slanted or doubled: always.
- Hard edges strewn at random; a hard edge that shows as a line.
- An outline off by more than 1 sp, corners you can count on a large round form at the largest show.
- Slivers that glitter in motion or crease the gloss.
- Twice the triangles for the same outline. Say where to take them.
- Small bevels everywhere as geometry, and hardly anything in the map.
- A baked line or wave painted over instead of mended.
- A gap or see-through face from any allowed side.

## Not a fault
- Triangles, many-cornered faces before the last step, a star of edges: on a flat face they harm nothing.
- Uneven density between places; a fold laid across the rings; a triangle that ends a loop.
- A separate piece pushed in, if both are rigid and the line hides.
- 10 or 14 sides; extra loops near bolts: they steer the rays.
- A missing inside or bottom nobody can see.
- Tiny waves in the blue map that no light shows. Judge the lit thing, not the coloured picture.

## Whose fault is it
| You see | Goes back to |
|---|---|
| crooked, wavy or soft already in the heavy mesh | high poly |
| outline, slivers, hard edges, leaning bolts, wavy rims | game mesh |
| stairs along a straight edge, blur in one piece | UV layout |
| spots, a neighbour's print, all raised turned to sunk | bake: names, reach of the rays, green channel |
| shine, colour, dirt | materials; not your matter |

## Write it so
At most seven findings, the worst first. For each: part, picture and place, what is seen, how large in sp or px, who mends it, what "good" would look like. No findings: name the three places you looked at closest. Numbers good, eye says bad: trust the eye.
Verdict: pass, mend, or build again. Build again when the outline is wrong or half the wire has to go.
