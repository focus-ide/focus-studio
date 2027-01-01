# Making the highpoly on a locked blockout
The model in full detail, with as many polygons as it takes, built by script in Blender. A program bakes the normal map and the other maps from it. Never draw relief into a map by hand.

**Every part looks like its material already in plain grey.** Later a picture brings only what is finer than about 8 pixels of the map: threads, pores, grain. Creases, sag, dents, thickness, torn edges, cracks, knots, seams are yours, and no colour replaces them: a drawing of threads on a smooth cone is paper. The plan tells for each part what it is `made` of and what `shows` it; `outline` and `relief` there are your list. Metal, glass and moulded plastic may rightly be smooth.

**Locked:** the size and place of every part, its axis, openings, places of contact. A part may differ by no more than the number you were given; for a part the plan calls `soft` that number is larger, so that cloth has room to crumple. The drawings give the look of a detail, the blockout its place and size. If the blockout is wrong, or a cut-out that changes the outline is missing, say so and stop: do not mend it in silence.

**Measures.** S = longest side of the thing. t = thickness of the sheet, wall or cloth. d = diameter of a bolt or rivet. px = one pixel of the final map on the thing: √(outer area / 0.7) / map side; 0.5 m² on a 2048 map is about 0.4 mm. Map size not given: take 2048 and say so. Numbers here are starting values; a drawing or a real measure beats them.

## 1. Order of work
1. For each part write down: material and its signs from the plan, how it was made, what holds it, what touches it, which way thread, fibre or brushing runs. Edges, joints and folds follow from that.
2. Keep a clean copy of each part: the final large shape without cuts or bevels. Later steps measure from it, project on it, take normals from it.
3. Large surface → middle shapes and cuts → thickness → edges → joints → soft parts over the hard ones → rows → damage. One part at a time: build, take a picture, look, go on. The part keeps its name; every detail is an object named after its part.
4. One script per part: a table of sizes on top, a fixed random seed. A correction changes the table and rebuilds the part.
5. After smoothing, remeshing or cloth compare with the blockout: bounds, axis, largest distance to the clean copy away from details. Apply object scale first, or bevels and thickness come out uneven.
6. Rounding eats the outline: a radius r pulls a square corner in by 0.41 r. If that breaks the tolerance, take a smaller radius and say so.

| Shape | Way to build |
|---|---|
| Round about an axis | one profile, revolved in 96–256 steps |
| Tube, bead, strap | a section swept along a curve |
| Panel, shell, body | a dense surface through few sections, then thickness |
| Block with cuts | booleans, then bevels; or booleans, voxel remesh, smoothing |
| Grooves, raised lines, dents, creases, wear | the distance brush |
| Cloth, thin leather | simulation for folds and for the crumple between them; the distance brush for single creases |

**Do not imitate hand subdivision.** You can compute the dense surface directly. If you do subdivide, round things shrink: a ring of 8 sides loses 10% of its radius, 16 sides 2.5%, 32 sides 0.6%. Enlarge the cage by that share. Hold the edges with a narrow bevel of 3 segments, profile 0.7 (a round one makes the flats beside it bulge), outer corners as arcs, and mirror before the bevel, or a pinch runs down the middle.

**The distance brush** is your sculpting tool. On a dense mesh (points no further apart than 1/6 of the detail) find each point's distance x to a curve on the surface; move it along the normal of the *clean copy* by h·f(x), where f falls smoothly from 1 to 0 between an inner and an outer width. These widths set the slope of the wall. Vary h along the curve and let it run out at the ends. Add all shifts together and apply them once, or crossing details tear the surface.

**The remesh way** gives many joined cuts one soft edge: crease the sharp edges, subdivide, voxel remesh, smooth, then thin out to 10–20% of the faces. For hard parts only. Voxel at most 1/4 of the narrowest bevel and of the thinnest wall, or the wall gets holes. Softness is about voxel × √(smoothing passes), the same for every edge: parts with other edges go separately or under a mask. If gloss shows faint steps on calm areas, project these back on the clean copy.

## 2. Clean surfaces and the highlight
- **Few controls.** Shape a curve with 3–5 points, make it dense afterwards; points read off a drawing one by one give waves.
- **Large surfaces first, to sharp corners;** then the roundings. When a rounding misbehaves, look for the fault in the surfaces under it.
- **Soft body corners need a soft entry.** A plain arc joined to a flat starts the highlight with a hard line. Use a fuller bevel profile (0.6–0.7, where 0.5 is an arc) and 8 or more segments. Machined chamfers are the opposite: flat, with a clear start.
- **A corner where three edges meet** is the worst place: the light dies there. Round the edge with the largest radius first, the other two after it, and give the corner itself more room than any of them.
- **A large pressed or moulded "flat" has a crown** of 0.2–0.4% of its length, one hump, within the tolerance. Milled faces and glass panes stay flat.
- **Symmetry:** the surface crosses the centre plane at a right angle; no ridge.
- **Normals:** smooth shading plus real bevels. A flat face shaded like a pillow: weight its normals by face area.

*In gloss:* stripes broken off at a border = the surfaces do not meet smoothly; stripes that meet but kink = an arc against a flat; stripes that flow = right. Waves = too many or uneven controls; a star at a cut = long triangles on a curved face; fine ripples = voxel steps.

## 3. Edges
The width comes from how the thing was made, then is widened until the map can hold it: main edges at least 3 px, small ones 2 px, more if the thing is seen from afar. Widen all by one factor, so that their order remains, but not where a wider edge or stitch spoils the fit of two parts: there say what the map will not hold.

| Made by | Outer edge | Inner corner |
|---|---|---|
| Bent sheet | inner radius + t | about t |
| Cut edge of a sheet | 0.1–0.2 t, one side rounder | – |
| Pressed sheet | 4–10 t, soft | the same, less t |
| Casting | 0.3–1 wall, a little uneven | always a fillet, 0.5–1.5 wall |
| Moulded plastic | inner radius + wall | about 0.5 wall |
| Milled | flat 45° chamfer, narrow, constant | upright corners of a pocket at least 1/3 of its depth; floor nearly sharp |
| Turned | small crisp chamfers | small radius or relief groove |
| Forged | 0.1–0.2 of the bar, full, uneven | wide fillet |
| Wood | 0.5–3 mm, larger where hands go | nearly sharp, a joint line |

One thing carries three or four widths, each about twice the last: cut sheet, fasteners, parts, body. A cut made in an already rounded body gets its own bevel, about half as wide. By script: sort edges into classes by part, angle and length, write bevel weights, use one bevel modifier.
**The trap:** with overlap clamping on, one tiny edge thins every bevel in the mesh, without a warning. Dissolve slivers, switch clamping off, measure the bevel you got.
*In grey:* no line of light = too narrow; the same line everywhere = toy; small parts like soap = the body's bevel on a bolt.

## 4. Cuts, holes and panels on a curved surface
1. Where it will be cut the base has faces smaller than 1/4 of the cut's corner radius. Base and cutter are closed, share no face, and the cutter goes well through.
2. Aim the cutter along the surface normal at its centre (a drilled hole) or along one common direction (a moulded part). For a long opening draw its outline on the surface and sink copies of it along the normals. A round hole can also be a ring projected on the surface and sewn into its edges.
3. Exact solver. Then test: did the volume change by what the cutter should take, is the mesh closed, are there faces of zero area? Booleans fail silently, giving back the old mesh or an empty one.
4. Merge near points, dissolve slivers, bevel the rim. It will not bevel: take the remesh way.
5. Copy normals from the clean copy to all outer faces except rim and walls. The baker reads these normals, and the stars round the holes vanish.

**A panel is a piece, not a scratch.** Best: split the surface, give each piece thickness and its own rounded edge, leave a gap with something dark below. Cheaper: the distance brush, with rounded lips. Gap 0.3–1 t in good work, 1–3 t in rough, never under 5 px, one width all along. Lines end at an edge, a hole or another line; corners are round, for the slot was drilled at its ends. A punched hole has a rim drawn in on one side, a drilled one a small chamfer.

## 5. Joints: how it is put together
At every contact choose one: a gap, a step, an overlap, a seat (a shallow pocket for the part) or a weld. The foot of a part on a curved one is cut to that curve. If the two are one piece (cast, moulded), let the foot take the body's normals and the joint vanishes; if they are two, the joint must be seen.
- **Rivets.** d about 3 t in thin sheet; head 2 d wide, 0.4–0.5 d high; centre 2–4 d from the edge; step 4–8 d.
- **Bolts.** Head 1.5–1.6 d across the flats, 0.65 d high; nut 0.8–0.9 d high; washer 2–2.2 d wide, 0.15–0.2 d thick; thread step 0.12–0.17 d; one to three turns past the nut; room for a spanner.
- **Weld.** A bead in the corner, each leg about t of the thinner sheet, slightly swollen, its sides melting into both plates. It is a row of drops, each covering the edge of the last, 1/4–1/3 of the width apart, bowed one way; a lump at the start, a crater at the end; width wandering 5–10%. Thin sheet is held by short separate dabs.
- **Solder:** a smooth hollow fillet, 1–2 t wide, no ripples.
- **Hinge:** one straight pin; knuckles of the two leaves in turn, thin gaps; both leaves fastened, in thin plastic by pins right through. Turn it in the script: does it clear?
- **Lapped sheet:** the upper one stands proud by t, the lap facing down or back.

If nothing holds a part, add the smallest fitting that the drawings allow and name it in the report.

## 6. Hard materials by the way they were made
- **Sheet.** One thickness everywhere: middle surface first, then thickness. Holes stay 3 t away from a bend, slots 4 t; a flange is at least 4 t; where two bends meet there is a notch, t wide. Edges that hands touch are folded back flat (crude, early) or rolled into a hollow bead at least 4 t across (fine). Long sheets are stiffened by beads, steps, and by a ridge: a line where the surface turns, not a groove pressed into it.
- **Hammered shell** (helmet). A smooth bowl first, ridges after it, the next plate fitted to the one before. Thickness nearly even, thinner where an edge was beaten outwards.
- **Casting.** Walls lean 1–3° away from the parting line on both sides of it, so roundings stop at the line and start again; it is a faint ridge round the widest contour, or a strip ground flat. Lumps of 0.1–0.3% of the part on the skin; bosses under bolts milled flat and crisp.
- **Forged.** One flowing bar: it thins as it tapers, swells at heads and eyes, passes from square through eight sides to round.
- **Turned.** Grooves, steps, shoulders on one axis. Knurling is a band with a chamfer at both ends and a whole number of teeth round it.
- **Milled.** Flats, straight walls, pockets of different depths with round upright corners.
- **Moulded plastic.** Even wall 1.5–3 mm, 1–2° of lean, ribs inside half as thick as the wall, a parting line, a lip and groove where halves meet; what fits into a leaning wall leans too.
- **Cut from a slab** (spectacle frame, horn, grip plate). One thickness, bent afterwards; edges rounded by polishing.
- **Wood.** Boards with thickness, end grain on the ends, real joints. Low ridges stretched 10–20 times along the grain, bending round knots; each board with its own direction. Cracks, knots, plates of bark, splintered ends that the sketch shows are made one by one, as they lie there.

## 7. Soft things
**Cloth does not stretch, it comes nearer.** To raise folds the hem must travel inwards; folds pushed out of a still surface look like swollen rubber. The length measured along the cloth stays within 2–3% of flat; leather and knitwear within 5–10%.

**Folds: simulate.** Flat panels joined by sewing springs, or a slightly loose shape; 60–150 points across; a pin group for what is sewn or clamped; a collision on the hard part. The default collision distances are a centimetre or two: on a small thing cloth floats. Simulate a copy enlarged to 1–2 m with the smallest distances, then scale back. Step through every frame; a jump to the last simulates nothing. When it is still, take the evaluated mesh, subdivide, add thickness and small folds. Stiff bending gives few broad folds (leather, canvas), soft gives many; one cloth has one stiffness all over. Steps per frame at least 10, collision quality at least 8, self-collision on. If cloth goes through the body, raise these, not the distance.

**Between the folds cloth is not smooth either.** Whatever has been folded, carried or tied has shallow dents, small gathers and sag all over; folds in front and a clean cone behind are stiff paper. Crumple it by the same simulation:
- **No lines to follow.** A regular grid folds along its rows. Shift the inner points by up to a third of the step, then split into triangles.
- **Somewhere to give way.** A few dozen soft bumps and hollows of different width, hardly higher than the cloth is thick; uneven padding or lumps below.
- **Something that pushes.** Lead the rim or the sewn edges inwards by 5–8%, more in one place than in another, and let the cloth settle.
- **Bending stiffness is the knob.** Change it until the creases have the width seen on the sketch or on such cloth: 10–25 mm for coarse cloth on a thing held in the hand, less for shirting, more for thick leather.
- **Room for it.** Cut the panels larger by what the push takes away: the tops of the crumple then reach the size of the blockout, the hollows lie inside. Hold the places where it is tied and gripped. If the lock forbids even that, say so; do not smooth the cloth to win a millimetre.
- **Stretched places stay calm,** so do stiff, moulded and coated cloths: look how much the sketch has.

**Settle the direction before the first fold.** For each part whose stuff runs one way (thread, fibre, rolled or brushed lines, scales, hair) write a line in `along.json`: `{ "<part>": { "axis": [x, y, z], "says": "warp from the rim to the knot" } }`, the axis in the coordinates of the .glb. In `says` also what one axis cannot tell: that it follows a bend, winds round, meets the next panel at which line, where the end face is. Every soft part has a line, if only `"says": "no direction"` for felt; a missing line means forgotten. Keep the flat pattern of each panel in the .blend as a second set of coordinates, made before the simulation: thread has to follow the folds later.

**Every fold has a cause.** Mark the holds first: seams, knots, buckles, corners, belts, and the places where the body presses from within. Weight alone makes no large folds; the holds do.
- Folds are waves across the push. At the hold they are close together and tall; away from it they grow wider apart and lose height fast. The usual mistake is too many large folds, too far from any hold.
- Stretched on one side means squeezed on the other. Where the body presses from within there are no folds; they start at the border of that place and run away from it, or join it to the next one.
- Two pushes crossing give lozenges, drawn out along the weaker one.
- A fold takes cloth from its neighbours: if nothing around it moved, nor the outline, it is false.

| Cause | Fold |
|---|---|
| Hangs from a point or line | tubes, narrow and close at the hold, wider and softer downwards, a wavy hem |
| Hangs between two holds | nested sagging arcs |
| Pulled between two holds | few shallow straight ridges |
| Bent | inside 2–4 wedges stepping left and right, shallower away from the bend; outside smooth |
| Twisted | slanting ridges winding round, 30–50° to the axis |
| A tube turning sharply | one overhang, a deep pocket under it down to the body |
| Gathered by a seam or cord | short rays, fading after 3–8 stitch steps |
| Lying in a heap | loose flattened loops of all sizes |

Few large folds, some middle, small only where squeezed. They meet in a Y, end at different places, fade out; one side is steeper; no bend tighter than t. A ridge is broad and soft along its length, tight at its peak, with a small hollow behind the peak. Crisp cloth breaks there at an angle; leather and knitwear stay round. Creases of long wear are another layer on top: short, sharp, in small triangles.

- **Woven cloth:** the edge is turned in (2–3 t thick, stitches 2–3 mm from the fold) or frayed: a few tears of different depth on a long, nearly whole edge, tufts bent out of the plane, never a row of teeth. A strip that ends goes under something, is knotted, or is torn off; it does not stop like a cut hose. A seam is a groove with two swollen lips, puckered between stitches only where the thread is too tight or the cloth thin. In heavy cloth it is laid over and stitched down: one side stands up by 2–3 t, with one row or two, 6 mm apart.
- **Leather:** 1.2–1.6 mm for small things, 2–2.5 for bags, 3–4 for belts and straps. Edges rounded 0.3–0.5 t, thinned where turned over; a pressed line 2–4 mm in; stitches 3–5 mm long in a shallow groove 3–6 mm from the edge, all slanting the same way. Few folds. At a bend: sharp creases crossing at uneven depth, and the skin between them swollen.
- **Felt and moulded leather:** shaped over a block, so no folds and no seam: smooth double curves, pressed creases with soft shoulders and unchanged thickness, an edge cut clean or bound.
- **Straps** run straight over hollows; projected on the body they dive into each one. Lay a curve; repeat 100–300 times: move each point to the middle of its neighbours, then push it out of the body to t/2. Take the width direction from the surface below, smoothed along the strap; sweep a rounded section. It does not bend sideways in its own plane. Tight, it sinks 0.2–0.5 t into soft things and sends rays of folds from its edge. Round a buckle bar it doubles back, held by stitches or a rivet; even holes, a keeper for the tail.
- **Rope:** three strands, each 0.46 of the rope's radius, centres at 0.54 of it, one turn in 3–4 diameters.
- **Padding** swells between seams, is flat at them, with short rays at corners and buttons.

**Soft on hard:** contact along an area, not a point; free hanging where the body falls away. *In grey:* an even thin shadow all round = it floats; no shadow at all = it is sunk.

## 8. Rows and repeats
1. Take the real line (an offset of the edge, a seam), make it dense, measure its length L. n = round(L / step); the step becomes L / n; an open row keeps equal ends. Never let the last gap be the remainder.
2. Place by length, not by the curve's parameter: points crowd in the bends.
3. Turn each piece by three directions: along the line; the surface normal of the clean copy, not of the bevels; their cross product.
4. Put one piece on each sharp corner and count between corners.
5. Machine work is even; only screw slots and bolt heads turn freely. Handwork: 2–5% in place and length, 2–4° in turn, drifting slowly along the row.
- **Stitches:** each a small capsule diving at both ends into its hole and pressing the material down. A thread under 3 px may be made 3 px thick, the stitches longer in proportion, if it still looks as fine as on the sketch and the parts still fit; else it keeps its size and the materials show it by its colour: it is a detail with a name of its own, `Bag__stitches`.
- **Weave, plaits, mail:** one repeat with true over and under; check that it closes; lay it along the surface by length. A repeat under about 8 px belongs to the material pictures.

## 9. Middle shapes and rest
Between the part and its bolts there is a middle, 1/3 to 1/8 of the part. Take it from the drawings; if they are silent, from the way it is made, within the locked size: a raised rim, a step, a stiffening bead, a pressed field, a boss, a lap, a thicker edge, a shallow waist, a section passing from round to flat. One to three to a part.
Split fields about 70 to 30, the smaller one again; some details barely raised, some in full. Plates in two or three levels beat lines scratched into one. Group three to five details, then nothing. Leave half to two thirds of a hard surface calm, best the broad curved places that carry the highlight.
*Test:* shrink the picture to 128 px. Grey patch: no middle. Even noise: too much small stuff.

## 10. Damage that has depth
Only if asked for or drawn, and only what a finger would feel. First decide what happened to the thing.
- **Where:** points close to the convex hull of the whole thing get the blows; points standing above a strongly smoothed copy are worn edges. Multiply both by slow noise. Hollows stay whole.
- **Dent in sheet:** 8–20 times as wide as deep, one side steeper, the back bulging. Solid metal: small nicks with a raised lip.
- **Worn edge:** the bevel grows 1.5–3 times in places.
- **Chips** in brittle things: flat broken facets starting at an edge. Wood breaks in long splinters with the grain; plastic is gouged and leaves a burr.
- **Cracks** begin at a hole, corner, weld or board end, run crookedly, close up in places, narrow to nothing. The surface stays flat right up to a sharp broken lip; a soft groove is no crack.

One large, three middle, some small; never evenly scattered.

## 11. For the bake
- The map records slope seen from the front; an upright wall takes no width and vanishes. A wall of depth h leaning by angle a gets h·tan(a), which must be 2 px or more: at a depth of 10 px that is 11°. Shallow details may lean 30–45°.
- The main surface stays where the blockout has it; details rise from it or sink into it.
- Least size: a groove with a floor 5–6 px, a plain V 4 px, a raised detail 4 px across its top. Smaller: widen, if neither the fit nor the look beside the sketch suffers; else leave it to the materials and say so.
- A deeper cut is no stronger in a normal map; a wider, slanting wall is. Keep added bits low, or they come out skewed.
- **Floating details** suit flat and gently curved places: just above the surface, the foot shaped to it, a sloping rim. They give false shade and height: list them, and attach them if those maps matter.
- **Must be real in the game mesh:** what changes the outline by more than about 0.5% of S, holes one sees through, deep openings, straps and folds with air below, whatever moves.
- Blind holes get a floor; near neighbours stay separate objects.

## 12. Look at your own work
**First, part by part in grey, light from the side, the part filling the picture, beside the same place of the sketch:** does it look like what it is made of, and by what? Smooth as a pipe where the sketch has cloth, bark or cast stone: not finished, however exact the size.
Then the shape: grey under a low side light, and gloss: an emission material with 10–16 black and white stripes driven by the reflection direction.
1. Outline over the blockout in every base view: only drawn cut-outs differ.
2. The whole in grey from all sides, top, below: middle shapes, calm places, nothing hanging.
3. Stripes, two angles for each large part: no kinks, no stars.
4. Every joint close: gap or overlap, what holds it.
5. Every row close, also at corners and where it closes; edges with light along them.
6. Soft parts from along the surface: contact, thickness, a cause for each fold.
7. From the front at the size of the map: what cannot be read there will not be in the map.
8. The worst place, as large as it will ever be shown.

Change the light and the gloss once: a fault hides in one and shows in another.
By numbers: bounds, axes, open and doubled edges, faces inside out, zero areas, parts passing through each other, bevel widths.
Write what the picture shows, not what the script was meant to do.

## 13. Where scripts go wrong
| What happened | How it shows |
|---|---|
| A step did nothing | the picture is as before: compare points and volume |
| Shapes stuck into each other | a sharp line at the joint, no gap or fillet |
| Detail along the world axes | leaning bolts, lopsided grooves |
| Exact mirroring | the same dent left and right: mirror the shape, not damage or folds |
| Cloth left as a clean shell | paper or plastic, whatever colour comes later |
| Too much, too early | small stuff on a wrong large shape: delete it, go back |

Two failed repairs of one place: change the way of building, not the numbers.

**Hand over** the file, the scripts that built it (.py), pictures in grey and gloss if no program takes them, and a line for each part: material and way of making, what was added, what was guessed, how far it differs from the blockout. Name the details that must be real in the game mesh (torn edges and crumple on the outline among them), the floating ones, and what was left to the material pictures. `along.json` goes with them.
