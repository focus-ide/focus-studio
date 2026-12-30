# Unwrapping the game mesh
You take the finished game mesh and give it the flat layout on which the highpoly will be baked and the materials will lie. A program cuts and packs; you decide where cuts belong, which way the material runs, and you look at the result.

**Locked:** the shape, the points, the triangles, the normals with their hard and soft edges, the weights. If something in the mesh stops a good layout (no edge where a cut must go, a hard edge without a reason, a soft one at a true corner, a scale left on the object, doubled points, faces nobody can ever see), name the place and send it back to the mesh step. Do not mend it in silence.

**Measures.** px = one pixel of the final map. D = density, map pixels for each metre of the thing: D ≈ map side × √(share taken / area of the pieces). 0.5 m² on 2048 with 65% taken: about 2300 px/m, 0.4 mm a pixel. Map size not given: take 2048 and say so. All limits below are starting values; what the pictures show beats them.

**Four aims pull against each other:** little stretch, few cuts, straight borders, a full square. None can win everywhere. On a part with a pattern (cloth, wood, leather, brushed metal, anything with stitches) the order is: pattern runs right → cuts out of sight → straight → stretch → full. On plain paint, felt, castings: cuts out of sight → stretch → straight → full.

## 1. Before the first cut: a table
One line for every part: material; how the real thing is made; which way its pattern runs; where the real one is joined; what is seen in use; what repeats. The layout follows from this table, not from the shape alone.

| Made by | Pattern on the piece |
|---|---|
| Cut from cloth | straight across the whole flat piece, whatever its outline; "up" on the piece = down the body or the limb |
| Strap, belt, trim | along its length, without a joint across |
| Bent bar, tube, bent wood | follows the bend: lay it as a straight strip |
| Sawn from a board, cut from a plate | straight through the part: lay a ring flat as a ring, do not straighten it |
| Turned, brushed round | round the axis: a straight band, lines along the pixels |
| Felt, cast, moulded | none: only stretch and cuts count |

First check the object's scale: left on the object it makes every density wrong, a negative one hides pieces turned inside out. Points that lie at one place may be a hard edge, a lid that lifts or a joint that opens: do not join them, ask the mesh step.

## 2. Where to cut
Each cut costs a possible line in sight, a break in the pattern, a strip of empty gap on both sides and doubled points for the engine. So each needs a reason, in this order:
1. **Hard edges:** always. A hard edge inside a piece bakes a dark or bright line along itself.
2. **Real joints of the thing:** a sewn seam, a panel border, the line under a ribbon. The eye expects a break there, the cut is free.
3. **Change of material or of pattern direction.**
4. **Hidden places:** inside, below, behind, under a strap, in a groove, the inner side of a bend.
5. **Relief:** where a piece will not lie flat. The shortest line from an existing border into the worst place.

A cut follows one row of edges from border to border. It does not jump between rows, cross the front, run through a calm field or down the middle of a bevel. One long cut behind beats two short ones in sight.

**When you do not see where to cut:** cut too much first, along every sharp edge and part border, unfold, then join pieces back one by one. Join two when they lie flat together within the stretch of section 9, the edge between them is not hard, and the joined outline still packs. Stop when the next join breaks one of the three.

**Lumps first.** A lug, hinge or boss growing out of a band bends the whole band. Cut it off along its foot, unfold it alone, and the band rolls out straight.

**Small and hidden parts:** one piece, even with visible stretch in the checker. Five clean crumbs bake worse than one stretched piece.

## 3. Hard edges, cuts and the normal map
- Every hard edge is a cut. Not every cut is hard: on a smoothly curved place it stays soft, or it shows as a crease. A cut at a real corner (from about 45°) wants a hard edge: if it has none, that is a wish to the mesh step.
- A hard cut costs no extra points, for the cut has doubled them already; the map then holds only small slopes, squeezes better and survives small sizes. Cutting must not change a normal: compare them before and after.
- A bevel stays joined to at least one of its faces, better to both, with soft edges. If one side must be cut, take the border on the side less seen. A lone strip for each bevel draws a line on each of them.

## 4. Unfolding by shape
For a shape you know, write the coordinates by script, in metres: length along the thing one way, length around it the other way. That is exact and straight. A solver run over it afterwards bends it again: do not. Use the solver for free forms only.

- **Cylinder:** one cut behind or below, a straight band, the caps apart as disks. A slightly bulging one (a barrel) also by length around, not by the solver, which bends it into a smile.
- **Cone:** flat, it is a sector of 360° × (R − r) / slant length. The pattern is upright in the middle and leans by half this angle at each side, so at the cut it meets as a herringbone. End radii within 20% of each other: lay it as a rectangle, the stretch stays near 10%. Steeper: n panels, each upright by its own middle; the lean falls to 1/n. Tailors use four to six.
- **Skull cap, crown of a hat:** a disk for the top, a band for the side; the line between them goes where the curve is strongest or where a ribbon hides it; the band opens at the back. A sewn cap: its real panels. A ball: two cuts on opposite sides, or the six faces of a blown-up cube. Never a cut from the top down the front.
- **Brim, flat ring:** lies flat as it is, uncut; top and underside apart, the thin edge joined to one of them. A brim that rises more than about 20° needs one cut at the back.
- **Ring with a thick section (frame, rim, tyre):** section under 1/5 of the ring's radius: one strip, cut along the inside, opened once at a hidden place. Thicker: front and back as flat rings, inner and outer sides as strips. Cut from a plate: flat rings; bent from a rod: strips.
- **Belt, strap:** front and back as straight strips running the same way; rounded edges stay with the front, a square edge is its own thin strip. Longer than the square: cut it across only under the buckle, a keeper or an overlap, never into equal thirds.
- **Box with bevels:** a row of faces with the bevels between them, the cuts on the bottom and the back. If the row will not lie straight or leaves the square half empty, one more cut at a corner is a fair price.
- **Tube along a curve:** a strip; the cut stays on one row of edges on the inner side of the bend. Its width is the way round, not the diameter.
- **Blade, wedge:** two flat sides and an edge, not a cylinder.
- **Sleeve, trouser leg, bag, soft folds:** cut where the tailor sews: under the arm or behind the elbow, inner leg, side, shoulder. Folds stay whole; do not cut along a fold because it is steep. Solver "minimum stretch". Taper by the panel rule for cones. Left and right sleeve lie the same way.
- **Bolts, small caps:** head and sides as one star, or the head alone if the side is under 3 px.

**Length sets the scale.** All pieces share one density, so the longest strip decides for all: the thin rim of a hat laid as one strip of 1.17 m pulled the whole hat from 1460 down to 860 px/m. Before packing check: longest piece × D ≤ map side. If not: join it to a neighbour, lay it flat as a ring, or cut it at a hidden place.

## 5. Straightening
A border on a pixel row is clean at any size; that is why straight things are laid straight. Straighten bands, straps, tubes, panel borders, all that is nearly straight already.

The price: a ring of width w and middle radius r, laid straight, is stretched by w / 2r at one edge and squeezed as much at the other. Up to 0.1: always. Up to 0.2: when it carries a pattern or its border is seen; a pattern that runs right with 15% of stretch looks true, an unstretched curved piece with the pattern running askew looks broken. More: divide it, or leave the curve and turn its longest straight part to the axis.

Leave alone: free soft shapes, wide curved shells, flat rings, whatever is cut from a plate.

By script: on a net of four-sided faces u = length along, v = length across, both averaged over the rows; or `uv.follow_active_quads(mode="LENGTH_AVERAGE")` from one face made into a true rectangle. On mixed faces: straighten the border only, pin it, unfold the inside again. Straightening every row at once tears the piece.

## 6. The pattern across a cut
*Fault on the picture:* stripes meeting as a herringbone, a sideways step, a jump in width.

Take one direction of the texture ("up"), carry it to the surface on both sides of the cut and compare the two, measured against the cut:
- 0–5°: good. 5–15°: passes on plain materials. More, on a visible cut in a patterned material: a fault.
- Near 90°: one of the two lies on its side. Turn it by a quarter.
- The same lean on both sides: a herringbone. Straighten both borders along the thread, or divide by panels.
- 180°: the stripes agree but nap, arrows and light do not. Turn it round.

Order of cures: turn the piece → straighten both borders → move the cut to a real joint → hide it.
**Lines that must go on through a cut:** draw one level line round the whole thing (the waist, the hem), find it on every piece, then slide the pieces so that this line falls on the same place of the pattern. Begin with the front, fit the others to it. Same scale on both sides, or it drifts apart.
**Not all can match.** A tapering garment never matches everywhere. Rank: middle of the front, middle of the back, sleeve to front, sides, shoulders; let the inner leg and the armhole go. A small piece that cannot match (pocket, flap, yoke) may lie clearly otherwise, at 45°: this reads as meant; 7° off reads as a mistake.
**The materials are laid by this layout.** The program `lay` puts a picture of cloth, wood or metal on each part and turns it to one direction. It cannot straighten thread that bends inside a piece, nor mend a stretch: both have to be right here. The direction of each part stands in `along.json` of the game mesh: `axis` in the coordinates of the .glb, `says` in words. Give it to `unwrap` as `grain` and look at the stripes whether it came out so. Where one axis cannot tell it (a strip that winds round), `says` decides: along the strip, laid straight.
**The front is the side that is looked at.** `seen.json` of the blockout names it (`side`, `eye`, `look`): of a thing in the hand the side turned to its user, of a worn thing the side turned to the nearest camera, never the inside before the wearer's eyes: cuts go away from there, density goes there, also when that is the back of the thing.
If a flat pattern of the cloth came with the mesh, lay the piece as that pattern: the threads then follow the folds. Where the baked layout must run otherwise, make a second set of coordinates (straight, overlapping allowed, pattern direction only), if the task allows one.

## 7. Stairs on a cut
The border of a piece runs through pixels. On the axis the edge is clean. Askew by an angle a it jumps one pixel every 1/tan(a) pixels: at 45° a fine even tooth, at 2–10° long steps that everyone sees. Two sides with different angles have different teeth, and the line looks chewed.
1. Turn the piece so that its longest visible border lies on a row. Askew by less than half a pixel over its whole length counts as straight.
2. Lay the other side of the cut on the axis too, with the same scale, and put both borders on whole pixels.
3. Still curved: move the cut under something, or to a hard edge, groove or real seam, where a dark line belongs anyway.
4. More pixels only make the steps smaller.

**To see it:** `pieces.png` and the lowest row of `cuts.png` from the tool: each piece in its own flat colour, at the real map size, without smoothing. Every step stands out at once, long before any bake.

## 8. Density
- Begin with the piece seen most, fit the others to it. Across a visible cut the two sides differ by no more than 1.15 times.
- More (up to 1.5 times): lettering, a dial, what comes closest to the eye. Less: undersides one half to three quarters, insides seen by chance one quarter to one half. Never by accident; write each into the report.
- How much is enough: at the nearest view one map pixel for one screen pixel. More is wasted.
- A thread, cell or fibre needs at least 4 px to be drawn. Count it for each patterned part: size of one in metres × D. Less on a part that is seen close: give it more density, or say so, for its picture must then show bunches instead of threads.
- A part thinner than 3 px shows no material: join its piece to the neighbour's in the layout. If the part itself is too thin, that is a wish to the mesh step.

## 9. Stretch
Squares of the checker become oblongs (stretch), lean (skew), or change size (density). Limits, long side against short: hard things 1.05–1.1 on average and 1.3 at the worst visible place; cloth and leather 1.1–1.2 and 1.5. On flat faces the lines must be straight; on curved ones a slow bend is normal, a kink is not. Lettering and brushed metal show stretch first, wood along the grain and plain paint last. Judge by the pattern, not by the colours of a stretch map: pale red that nobody can see in the pattern is no fault.
A bulge with one bad place: a dart, one short cut from the nearest border into its middle. A bad place where tiny faces meet large ones is a fault of the mesh.

## 10. Mirrored halves and stacked copies
They save space, but every mark, stain and shade is the same on all of them.
- **Yes:** bolts, rivets, links, hidden twins, when their surroundings are alike.
- **No:** lettering, one-sided wear, a copy that lies in shadow when another does not, front and back of a thing, and wherever a later step puts dirt by height or by neighbours. For a single hero thing: stack small fasteners only.
- One copy lies in the square: the best lit, least covered one, for its shade goes to all. The others lie exactly one whole square further, or the baker writes them over each other.
- Two equal sides: turn a copy round by 180° instead of mirroring it. Letters stay readable and the relief is not turned inside out.
- A mirrored half: its points on the centre line have to be one; if they are double, that is a fault of the mesh. Bake with the whole thing standing there, never with the half alone, or a scar runs down the middle. Keep a strip of its own down the centre if it is in sight.

## 11. Gaps
Smaller copies of the map melt neighbours together; each halving halves the gap. Between pieces: 4 px at 512, 8 at 1024, 16 at 2048, 32 at 4096. The task names one number: order it from `unwrap`, bake with it and measure by it, not by half of it. Twice as much for a thing also seen small and far away, half for one seen only close. The baker spreads colour outwards until neighbours meet; what stays empty takes the average colour of the thing, not black. Check on a copy of the map reduced to 1/8, not on the full one.

## 12. Packing
1. Even out the density, then apply the wanted differences.
2. Keep the direction decided above. Quarter turns only where the material has no direction; no free angles.
3. Large pieces first, long strips along the sides, small things inside rings, crumbs last.
4. Pieces of one part and one material stay near each other, the same way up: easier to read, and what bleeds in small copies is its own kind.
5. 65–75% taken is good. The last 5% are not worth one turned piece. Under 50%: a strip is too long, or a large odd shape should be cut in two.
6. A long thing alone: a map twice as wide as high, if the engine allows it.

**One set or several?** One while it reaches the wanted D. Another one for glass and other see-through parts, for a part that is swapped or used elsewhere, or when one set falls short. Each set is one more thing to draw.

## 13. The round
1. Run `unwrap` with what the table already says: `front`, `grain` for each patterned part, `none` for felt, paint and castings. Look at `layout-N.png`, then at `stripes.png` and `checker.png` from all sides, then at `cuts.png`. The answer names cuts in sight (`sight`) and cuts where the pattern turns (`turned`), the longest first.
2. Write a list: place, fault, cause, cure. The front first, then the large pieces.
3. **A knob, if the fault is everywhere:**

| Fault | Knob |
|---|---|
| too many small pieces | `stretch.mean` up to 1.15–1.2; `hard: 180` where nothing is baked |
| stretch on curved places | `stretch.mean` 1.05 |
| cuts along soft bevels | `sharp` up to 80–90 |
| cloth or wood lying on its side | `turn: "up"` |
| bolts eat space | `stack: "copies"` |
| dark lines when small | `padding.px`, or `size` as shown |
| a cut down the front of a part | `calm: ["Part"]` |
| herringbone, pattern askew | `grain: ["Part=up"]`, `along` or `round`; on a cone with `stretch.mean` 1.2 |
| the thing looks another way | `front` |

4. **By marks, if the fault is one place or you know the real seam:** in Blender mark seams (cut) and the edge attribute `keep` (never cut), write `marks.json` with the script in the tool's help, run again. The rest is still cut for you. Coordinates by hand (section 4) only where marks do not do: keep all pieces inside the square and apart, then `mode: "pack"`, which moves and scales but does not turn or cut.
5. Look again with the same cameras (`at` with the `where.point` of the old fault shows that very place again), compare number by number, keep the better file. Two rounds of knobs without a gain: go to marks. Two rounds of marks without a gain on one place: the mesh is at fault, say so.
6. Stop when no fault can be seen from the distances of use. Do not polish the underside.

`clean` means: no overlap, no big stretch, gaps kept, no long cut in sight, no pattern turned at a visible cut. `look` is not a fault: on plain paint leave it. Knobs are a trade: compare the numbers and the pictures, on a soft sleeve `grain` made it worse.

**In Blender:** triangles fixed, edit mode, all faces selected; `uv.unwrap(method="ANGLE_BASED" | "CONFORMAL" | "MINIMUM_STRETCH", no_flip=True)`; pinned points stay; `uv.average_islands_scale()`; `uv.align_rotation(method="GEOMETRY", axis="Z")`; `uv.pack_islands(rotate=False, margin_method="FRACTION", margin=gap / side)`. Compare normals before and after: none has changed.

## 14. After the bake nothing moves
The maps belong to these coordinates, triangles, normals and hard edges. Changing any of them means baking anew. Free are: moving a copy by a whole square, adding a further set. Lower levels of detail keep the borders of the pieces where they are; long straight borders survive that best.

## 15. Look at your own work
Pictures: `layout-N.png`, `checker.png`, `stripes.png`, `pieces.png` (the flat colours of section 7), `cuts.png` (the longest visible cuts close).
Numbers: pieces; share taken; D, lowest and highest; average and worst stretch; length of all cuts, of those on the front, of those where the pattern turns by more than 15°, of visible ones lying askew; smallest gap; hard edges without a cut (0); mirrored pieces (each named).

| What scripts do | How it shows |
|---|---|
| cut by angle only | a piece for each bevel, a cut through a soft bulge |
| cut the shortest way | a herringbone down the middle of the front |
| jump between rows of edges | notched borders like a key |
| turn pieces to save space | belts and planks with the pattern across |
| one endless strip | a tiny layout in an empty square |
| solver on a known shape | a band bent by 2–3°, stairs along all of it |
| old cuts left in the file | borders nobody ordered |
| mirrored pieces | lettering reversed, relief turned inside out |
| judging by the average | 1.03 on average and a smear in the most visible place |

**Hand over** the file, `layout-N.png`, your `marks.json` if you made one, what else the task asks for, and for each part: where it is cut and why, which way its pattern runs, what density it has if not the common one, what is stacked. Name the faults you left and why.
