# The game mesh that will carry the baked relief
A light mesh, built by script in Blender. A program throws rays from it at the highpoly and writes normal, shade and other maps. Another AI makes the UV layout. You own the outline, the triangles, the shading normals, the fit to the highpoly and the names that pair them.

**Locked:** size, place and axis of every part, as in the blockout, plus what the highpoly really added to the outline. Its list "must be real in the game mesh" is your order. If the highpoly is wrong, say so and stop: a crooked arc cannot be baked straight, and no fault of it vanishes on the way.

**Measures.** S = longest side of the thing. t = thickness of sheet or cloth. sp = one screen pixel on the thing at its **largest show**: S divided by the pixels it then fills, about S/1000 full screen on a phone, down to S/2000 on a monitor. px = one pixel of the map on the thing, √(outer area / 0.7) / map side. e = the error allowed in an outline: 0.5 sp on a monitor, 1 sp on a phone. The shop picture decides, not the size in play. Numbers are starting values; the task beats them.

## 1. Where triangles go
1. The outline from every side it will be shown, big shapes before small.
2. Bends, where it moves.
3. Openings one sees into; steps deep enough to show their side when the thing turns.
4. Large soft corners that carry the main highlight.
5. Support for the baking rays (section 8).

The rest belongs to the map: screws, stitches, welds, small bevels, shallow panels. A mesh that carries every small bevel itself has made the highpoly for nothing.

**Is this edge surplus?** Dissolve the loop or point, fill, triangulate, measure the largest distance between old and new surface. Under e, and it is no bend, hard edge, border of materials, needed cut or ray support: leave it out. Go through all, cheapest first, until nothing is under e. A mesh that never passed this test holds two or three times too much.
Then the other way round: where does the outline show corners? Put the saved triangles there. Colour the mesh by points per area: the dense spots tell you where to look, not what to delete.
A loop that matters only at the outline stays there and is ended with one triangle on the calm side; do not carry it round the whole part, do not drop it whole.

## 2. Round things
An N-sided ring of radius R misses the circle by R·(1 − cos(180°/N)), so N ≈ 2.2·√(R/e).

| Diameter in sp | N, e = 0.5 sp | N, e = 1 sp |
|---|---|---|
| 10 | 7–8 | 6 |
| 20 | 10 | 7–8 |
| 50 | 16 | 12 |
| 100 | 22–24 | 16 |
| 200 | 32 | 22–24 |
| 400 | 44–48 | 32 |
| 800 | 64 | 44–48 |

- Under 6 sides it is no longer round. Inner walls and a half nobody sees: half the sides.
- Part of a ring takes its share. A quarter round gets N/4, never under 1, or 2 if it is in the outline. Equal radii get equal steps everywhere.
- **Even steps within one arc.** One step longer than the rest makes a crease in the gloss. Compute the points; never place them by eye.
- **Neighbours line up.** Rings that touch or nearly touch share N or an exact half, and their points stand at the same angles. Nearly equal rings with different N look like a beginner's mistake. N need not be 8, 16, 32: 10, 14 or 20 is right if points then fall on slots, spokes and the middle plane.
- Keep one N along a tube, or its side cannot be laid as a straight strip. Change it at a cap, a step or behind a joint.
- Too few sides also spoil the map: rims come out wavy. Add sides; painting it out is no cure.

## 3. What to build from
| Part | Start |
|---|---|
| Turned, swept, regular | the same script with lower numbers: same profile, axis, curve. Best of all, it fits by itself |
| Block, shell, panel | the clean copy, plus only the cuts that pass section 4 |
| Simple in shape, rich in detail | a new plain shape drawn round the profile; ten times lighter than a highpoly with loops removed |
| Soft, dented, sagging | new faces laid on the highpoly by sections |
| Rubble, torn wood, a heap | a simplifier, then mending |
| Never | the blockout alone when the highpoly changed the outline |

**Profile first.** Take the profile of the highpoly, make it dense, drop points as long as the line stays within e (Douglas–Peucker), keep corners and contact points. Do the same along the length. Ten good points beat forty even ones.

**On a soft part** make a grid along and across it. Put the next line where a section's error is largest, one at a time, until all is under e. Snap points to a slightly smoothed highpoly (only so far that no dent of the outline is lost), then shift them along the normal until the faces, not only the points, lie half in and half out. Sewn cloth that has a flat pattern: lay the grid on the flat pattern, carry it over to the worn shape, give thickness last.

In doubt whether a place will bake (a deep recess, a leaning bolt, a round rim): try that one pair of parts alone, with throwaway coordinates. The whole thing is baked once, after the layout is accepted.

## 4. Real shape or map
| Real | Map |
|---|---|
| moves the outline by more than 0.5% of S always; by 0.1–0.5% if it stands on a visible outline and there is room | less |
| a hole one sees through; an opening deeper than half its width | a blind hole narrower than 10 sp |
| a wide groove or step whose side shows when the thing turns | a panel line, a lap thinner than 2 sp |
| straps, flaps, folds with air below, brims, frames, handles | seams, stitches, pressed creases, lettering |
| whatever moves | bolts and rivets, except on the outline: 6–8 sides, no bottom |

A thing that stands out needs at least a rough body of its own: from above the map deceives, from the side it is flat. A large rounding in the highpoly over a plain box corner also passes only from one side: build it with 2 steps.

## 5. Flat, curved, soft
**Flat.** Points of a flat face lie in one plane within 0.1 px: flatten them by script. Inside, the layout is free, many-cornered faces too, until the last step.
**Curved.** Faces of even width, longer along the straight direction, up to 1:8. Domes and saddles need lines both ways. A twisted four-corner face is two triangles with a wrong fold: turn the diagonal or flatten it.
**Round corner of a plate:** the lines from the arc point to its centre, then end in a few wide triangles on the flat. The bevel keeps one width all along.
**A small cut or boss** is set into the one face it stands on. Its lines do not run across the whole part.
Density differs from place to place, dense at rims, bends and folds, empty on plates; but not within one curve.

**Cloth and leather.** First the plain rings of the sleeve, leg or bag, then the large folds laid over them, even across the rings: a foot, a crest, a foot, more if broad and round. A fold is real if higher than 0.5% of S or on the outline. Its lines run out in one triangle where it dies. Small folds and creases go to the map. The hem gets its waves: it is outline. So are the crumple and sag of a soft part and the larger notches of a torn edge, splintered end or bark: the outline of the highpoly is followed within e there too, not evened out. A bag or sleeve with a straight outline is paper again, and an edge cut straight is a paper edge. Single loose threads go to the material pictures. Cloth that the engine will simulate is an even grid that ignores the folds.
**Thickness.** The seen edge is turned in: outside, edge, 3–5 t of inside, stop. The whole inside only where one looks in.
**Strap.** Outer face and two sides, no bottom where it lies. Points by bend: dense round the buckle, sparse on straights. Where the highpoly leaves the body, it leaves too. Put a line of the cloth under it along the strap's edge, so that both bend alike.
**Brim.** Top, underside, rim. Steps round the head by section 2; 3–5 rings from crown to rim by the profile. Its slow wave is outline: look from the front, from low down, from 3/4. Rim: one strip, two if rolled and over 4 sp.
**Spectacle frame, wire.** Section of 6 sides if thinner than 8 sp, 8 if thicker; a point at each change of thickness; bridge and hinges as they are. A lens is its own piece in a clean seat and shares no face with the frame.

## 6. Joined or separate
Split it as the real thing is split. Join one material flowing on, and what bends together: a belt or pad that follows a bend is merged in. Apart: moving, removable and rigid parts, other materials, clean hard joints.

**Pushing a part into another is allowed** when both are rigid and never move apart, the foot goes in 1–2 px, buried faces are deleted, the highpoly has the same joint, and the crossing line hides in a real joint. That line stays visible after the bake: no map softens it. So weld where the joint should be soft (weld bead, fillet, cloth), where the line crosses a large calm form, or where over 10% of the part is buried and eats map space. Never let two nearly parallel surfaces cross: the line wanders and flickers. Sheets lying on each other: 2 sp apart, or merged.

Take away what is never seen, after a test: render face numbers from 60 directions and in every pose; a face never found goes, but keep one row beyond the rim. Loose flat bits (a tag, a patch) may float; bake them apart.

## 7. Hard edges and normals
Look at the mesh **without any map**, dark and glossy, before all else. The map mends small differences; it does not mend bad shading, it fights it, and an artist sees that at once. Decide edge by edge from the highpoly, never by one angle for all:

| The highpoly shows | Game mesh |
|---|---|
| a smooth surface | soft, whatever the angle; over 60° add a step |
| a corner under 30° | soft; the map holds it |
| a corner over about 45°, bevel under 4 sp | one hard edge, also a UV cut |
| the same, bevel of 4 sp and more, or a corner in the outline of the largest show | a real bevel, 1–2 steps, soft, weighted normals |

30–45°: soft first; if a flat face darkens toward that edge, make it hard.

- **Every hard edge is a UV cut. A cut need not be hard:** on a tube cut lengthwise it stays soft. At a true corner the hard edge costs nothing beyond the cut and frees the map of steep gradients, which break up when it is compressed or shrunk.
- Hard edges form closed lines round a face or end at a rim. One lying alone inside a surface is the first thing an artist sees.
- Few hard edges and few cuts: each splits points, and points are what the engine pays for.
- **A bevel is finished only with its normals:** Bevel with hardened normals, then Weighted Normal last, keep sharp, face influence. Flat faces then differ from their own normal by under 1°. Weighting without a real bevel gives nothing.
- For one cube corner: hard edges cost 12 triangles, soft bevels 44, support loops 108. Mix them; do not put one on everything.
- Normals that came with an imported or joined mesh may be locked: you change edges and nothing happens. Clear them, then set your own. Apply scale first.
- Bake with exactly these normals. Change normals, triangles or bevels, and bake again.

For the layout maker: hard edges marked sharp and seam; a soft hidden line for each tube, ring and strap, straight along the piece at the back; `along.json` of the highpoly, corrected where you turned, renamed or split a part (yours is the one the layout and the materials go by; every soft part has its line, if only `"says": "no direction"`), and the flat pattern if there is one; borders of materials; faces in even rungs on strips, for he cannot lay a tangled one straight.

## 8. Fitting it for the bake
**Fit.** Most faults come from a light mesh that follows the heavy one badly. Mend this first, touch settings later. The light surface runs through the middle of the heavy one, not round it; flat faces coincide; do not lift a face to catch its bolts, the shell reaches them. Rims lie at the same height within 0.5 px.
Walls of a recess lean a little in both meshes, 5–10°, so that the rays reach them.

**The shell.** Rays start on a shell pushed out from the light mesh and run inwards; from where to where they run decides what lands on which pixel. The tool `bake` builds it: beside a hard edge the direction is averaged between both sides, so that a rounded edge shows no line of light; farther in the rays of a flat face run straight. What is left to you:
- **Names.** Light part and heavy part are called alike, its details `Part__detail`, so that a neighbour leaves no print. Nearly touching parts must be separate objects.
- **Soft corners.** Where the mesh is smooth over a corner there is no hard edge to go by, and all rays lean. Weighted normals do not straighten them: tested. There only a line beside the detail helps, or a hard edge.
- With another baker: hand over a shell of your own, the same points in the same order, made after the last triangulation, pushed out by the greatest height near each point plus 1–2 px, never crossing itself.

**Leaning details.** On a soft cube the averaged ray stands 55° off the face at the corner, 0° in the middle. A detail of height h slides by h·tan(angle). By script: for every bolt, letter and hole on a soft face find the triangle below, mix the point normals of its corners, count the slide. Over 1 px, take the first that serves:
1. a real bevel at the edge, if section 7 wants one anyway;
2. a loop between edge and detail, or straight through the row of bolts;
3. a few cuts round this place only;
4. hard edges round this face, if they are sharp in the highpoly too;
5. a lower detail in the highpoly.

Added loops stay. Some remove them after the bake when it looks right; on slanted faces the shading breaks, and later steps never notice.

| Seen | Cause | Cure |
|---|---|---|
| Raised looks sunk | green channel, faces turned round | check one known bolt first |
| Bolts oval, slanted | averaged rays on a big flat | above |
| Wavy rim | too few sides, no loop near the end | sides, then a loop |
| Line along an edge | hard without a cut, no margin, straight rays over a rounding, map read as colour | in this order |
| Cross or diagonal of shade | triangles or normals changed after the bake | fix them, bake again |
| Print of a neighbour | parts taken together | separate objects, names alike |
| Black spots | a hole in the highpoly, a part without its partner | close the hole, mend the name |
| Facets of the heavy mesh in the map | highpoly shaded flat | smooth it |

**Test by distance.** 20,000 points each way, light to heavy and back. Per part: greatest, average, and signed average, which must be near 0; off to one side means swollen or shrunk. Allow e at outlines, 2 px on fields; more only at details meant for the map.

## 9. Triangles
1. Longer than 10 times its height is a warning, 20 a fault, unless it lies flat among flat ones and is wider than 2 sp. Slivers glitter in motion and spoil the gloss.
2. Slivers beside a bevel: bring the ends together in one point on the flat side, so that few wide triangles are left.
3. **Round caps:** no fan from the middle or from one corner. Cut the largest triangle first, then the largest in each remaining bow, and so on.
4. Many edges into one point: harmless on a flat, a pinch on a curve. There spread them over two or three points of the next edge.
5. A point lying on a neighbour's edge without being joined makes sparks: merge it or give the neighbour a point, unless the two are separate parts.
6. Out go: points with two edges that bend nothing, double faces, faces turned inside out. **Look before you delete:** a very short edge may hold a highlight, a bevel or a bend; points at one place may be a hard edge, a lid that lifts, a mouth that opens. An edge goes only by the test of section 1, points are merged only inside one skin. Do it part by part, not with one distance for all, and look at the gloss afterwards.
   Scale, merging, hard and soft edges are settled here, before you hand over: the layout maker does not touch them.
7. After a boolean merge, dissolve flat leftovers, look at each sliver left.
8. **Fix the triangles yourself, last, before layout and bake.** Of the two diagonals take the one nearer to the highpoly; on bends the same way all round, mirrored on the other side. Nobody changes them afterwards.

## 10. Bends, symmetry, repeats
Three loops at a hinge-like bend, five for a wide round one, the middle one on the axis, about a quarter of the thickness apart; fewer points inside the bend, more outside. Loops run square to the limb. Triangles that carry a fold may stand between them. Straps and plates over the bend take the loops of what lies below; rigid ones take none and hang on one bone. Test at the greatest angle and at half of it.

Build one half, fix triangles, mirror: both sides then shade alike. Points of the middle plane sit on it and are merged. Bake with the whole thing present, or the middle shows a line. Repeats are copies of one finished piece. One map serves only copies of the *same* shape; a slightly different one gets false light. Writing, folds and damage are not mirrored: say where.

## 11. Simplifiers
They weigh distance only. On hard things they eat the round rims of holes first, move corners off the line, break symmetry, melt thin parts, leave slivers. **Good for** rubble, torn or crumpled lumps, far steps of detail. **Safe on plates:** merging flat faces (limit 1°, borders by sharp, seam, material); not on cylinders, whose sides it joins. Otherwise lock sharp edges, rims and the middle plane, stop at error e, never at a wished share, then run all checks. For things that bend: no.

## 12. Phones
- Keep triangles over 10 screen pixels in area: at any distance no more than about 0.2 of the thing's area in pixels. Farther off, far steps take over.
- Points cost most: count them after hard edges and cuts have split them. More points than triangles means too many cuts.
- Under 65,535 points a mesh. The number comes from the task; hold 5% back for mending.
- Slivers under 10 pixels wide cost more here: the screen is drawn in small tiles.

## 13. Look at your own work
1. Black shape on white, light over heavy, from 12 sides at the largest show: difference in sp. Turn it slowly: which corner jumps?
2. No map, dark gloss with stripes: flats calm, roundings even, no crease.
3. Wire over grey, each part: could a third go? Slivers? Do neighbours line up?
4. Hard edges alone, red on grey: closed lines, each with a reason?
5. If you baked a trial pair: light beside heavy, same camera, low light, then turned by 90°: the worst groove, bolt, rim, bevel close.
6. Bends at the greatest angle.

Numbers: triangles, points after splitting, share per part, slivers, open edges, hard edges without cut, distance both ways, largest slide.

## 14. Where scripts go wrong
| What happened | How it shows |
|---|---|
| Hard edges set by one angle | broken lines strewn over curves |
| One N for barrel and bolt | corners on the large, clots of wire on the small |
| Bevel on everything | triple the triangles, nothing more to see |
| Long even faces from a sweep | hundreds on a straight strap |
| Fitted to points, not faces | the thing is thinner than the heavy one |
| Points placed by eye on a circle | one dull patch in the gloss |
| Another triangulation at export | crosses of shade |
| Normals lost at join or mirror | pillows on flats |
| Baked before the last change | bolts slide, spots |

**Hand over** the mesh with fixed triangles, pairs of light and heavy parts by name, hard edges and wished cuts, what mirrors, repeats or floats, the numbers, where the largest share of triangles went, and what you guessed.
