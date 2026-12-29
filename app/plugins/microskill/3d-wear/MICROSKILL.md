# Wear, dirt and age
The clean materials are finished and accepted. Now the thing gets a past. A mark without a cause is noise; an even rim along every edge is the signature of a program. Maps: colour with smoothness **S** (1 − roughness) in the alpha, metal, relief.

## 1. The story first
Write it before any mask, in seven lines, and take the masks from it:
1. How old, how used: daily tool, parade piece, forgotten in a shed?
2. **Held** where, by which hand, how often? Bare hand or glove?
3. **Rubs** against what: strap, holster, sleeve, head, table, its own lid? How does it open, slide, turn, and what touches on the way?
4. **Stands or lies** on which points? Hangs from what?
5. **Hit** by what, from which side, and which part comes first?
6. **Weather:** rain, sun, dust, mud, sweat; which way was up?
7. **Care:** cleaned, oiled, painted over, one part replaced?

Count touches, not years: a daily holster strips paint in weeks, a century in a cupboard leaves some scratches. Use alone is not ruin.

Then a table of places: *place – cause – what it does to colour, S, metal, relief – how strong 0–3 – what stays clean beside it.* Six to twelve rows. Each mask in the script carries the name of its row. A mark that belongs to no row is not made.

## 2. The map of places
| What happens | Where it is found | Where never |
|---|---|---|
| **Handled** | grips, latches, edges of lids, wheel rims, the way a hand takes to reach the switch; **under** a rim where fingers curl round, a dark greasy band | behind a guard, deeper than a fingertip gets in |
| **Rubbed by a neighbour** | under and beside straps, round hinges, along slides and the path of a latch; a patch or lines in the shape and direction of the movement | a finger's width away from it |
| **Set down, dragged** | feet, lowest corners, rims it lies on; long scratches one way | the roof, the inside of a rim |
| **Knocked** | outer corners, lowest and foremost parts, protruding bolts | flat middle, anything lying behind a taller neighbour |
| **Dust** | faces looking up, ledges, behind raised rims | faces looking down, whatever is handled daily |
| **Grime** | inner corners **next to** handled places, round bolts, in lettering, in stitches | open flats, faces rubbed clean |
| **Runs** | below a bolt, seam, lower edge of a hole; straight down, fading, narrower | upwards, or starting from nothing |
| **Rust** | where paint is thin or broken and water stays: sharp edges, rims of holes, welds, threads, lower edges, joints. This needs no touch, so it may sit in a recess | the middle of a sound painted plate; aluminium, brass, plastic; dry clean steel |
| **Green wax** | on greased leather in a narrow ring round brass and copper rivets, snaps, buckles, most on the back | round steel or plastic |
| **Sun and air** | faces up and to one side: paler, chalky; bare wood outside darker than inside | under straps, covers, badges: there the old colour remains |
| **Heat** | round vents, muzzles, lamps | elsewhere |

**Hollows are not rubbed.** The rim of a pocket, the inside of a groove, the joint behind a flange, the ground under a cover plate: sharp edges, but nothing reaches them. They collect dirt or stay as new. **Inside** a helmet there is sweat, hair grease and a polished band where the head sits, not chipped edges.

## 3. Finding the places by script
Work on the dense high poly of the **whole assembled** thing, with one float attribute per mask on its points, then bake the masks with the other maps. Take the wearer's body and the straps into the test as well. 100 000 points take about a second per test.

- **Reach, the main test.** Can a ball of radius r touch this point from outside? Centre = point + normal × r; find the nearest surface to the centre; if it is nearer than r × 0.96, the ball does not fit. Multiply **every** rubbing and knocking mask by it. r: cloth or strap 3 mm, fingertip 8 mm, palm 35–45 mm, table or wall 5 × the length of the thing. The flat of a wide pocket passes the fingertip test and fails the table test, just as in life. Rust, dust and dirt do not need this test.
- **Proud edges.** Smooth a copy strongly (60 passes); height of the point above it along the normal, divided by its 99th percentile. **Keep only the positive side.** The absolute value, or a curvature map without its sign, is what scratches the hollows. A curvature map also depends on the mesh: on a coarse barrel every facet counts as an edge and the whole barrel comes out worn. Measure in millimetres on the dense mesh.
- **First to be hit.** Distance to the convex hull of the whole thing: 0 to 1% of its length is struck, over 4% never.
- **Open to the sky.** Share of 32–64 rays into the upper half that get out: dust and sun. Normal pointing up (z over 0.5) for lying dust; a ledge below a wall gets more.
- **Closed places.** Short-range occlusion, 5–20 mm, for grime. Long-range occlusion only darkens the thing.
- **Zones of the story.** For hands, straps, neighbours: distance to a point, line or part that you place by hand with its radius. This is the part no program knows, and the one that makes the marks believable.
- **Moving parts.** Turn or slide the part through its whole way in 20–40 steps; where it comes nearer than 0.3 mm, mark the neighbour and store the direction of travel. That gives scratches no noise can invent.
- **Runs.** From each source step down along the surface: direction = gravity minus its part along the normal; 1–3 mm wide, 20–100 mm long, each its own length; stop at an edge that drips.

Put together: **mark = reach × zone × (base + edge) − noise**, then a threshold. The zone decides where, the edge how much, the noise only where the border runs. An edge term alone, with no zone, is allowed for one thing: rare knocks, on a tenth of the edges at most.

**Breaking the rim.** Three noises: 1/3 of the thing (which edges at all), 20–40 mm (which stretch of an edge), 1–3 mm (ragged border). Width of the mark from nothing to three times the middle one. Raggedness follows the material: splinters for wood, crumbs for stone, soft bends for bare metal. Test: colour all proud edges and measure the length that is worn. 10–35% is a used thing, over 60% a filter. Widths: spread at least half of the mean.

## 4. How each material ages
| Material | Begins with | Then | Never |
|---|---|---|---|
| Painted steel | gloss changes: rubbed places shinier, dusty ones duller | **knocked:** small sharp chips; **rubbed long:** many tiny scuffs, the undercoat first, metal in the middle, soft but grainy; in damp brown spots at edges and holes | a smooth airbrushed metal glow |
| Powder coat, chrome | hardly anything: chrome stays bright beside paint worn to the metal | flakes and blisters with a hard step, rust dots through pores | thinning like paint |
| Blackened steel | black turns brown-grey and shiny at the high spots | bright steel only in the middle of the rub | chips: it has no thickness |
| Bare steel | fingerprints, dull film; edges bend and round, they do not crumble | brown specks, then a skin of rust: not metal, S 0.1–0.2 | red rust where it is rubbed daily |
| Aluminium | dents, bright scratches | grey dull film, white salt in corners | red rust |
| Brass, copper | brown darkening | nearly black in hollows, bright where touched, green only where wet stays | green all over |
| Leatherette | tops of the grain worn smooth and **shiny** | fine cracks across the bend; the skin comes off in flakes with hard, curled edges, starting at a snag, seam or bend; **woven** backing below, white or grey | darkening like leather, fibrous scuffs |
| Leather | open, vegetable-tanned: darker and shinier from hands; painted: hardly changes | folds become creases, creases split across the pull; scuffed fibre at corners; cracks follow the borders of the grain; stiff and warped after water; red-brown powder when very old | woven backing; even darkening of a painted hide |
| Suede, velvet, felt | pile pressed flat: smoother, darker | bald places, shiny; threads at the edges | a scratch with a bright edge |
| Canvas, cotton | fading, soft edges | pale lines along folds, hems and seams, frayed edge; sweat rings with a dark border | metal-like edge highlights |
| Matt plastic | polished to a shine by hands | whitish scuffs, burrs along scratches; sun: pale, yellow or chalky | another colour below: it is coloured right through |
| Gloss plastic | hair scratches in swirls | dull zones | the same |
| Rubber | grey bloom | polished ribs, fine cracks where stretched | chips showing metal |
| Raw wood | grey from weather, dark from hands | corners rounded, dents, splinters along the grain | paint-like chips |
| Varnished wood | swirls | varnish lost at edges, grey or dirty wood below, white water rings | even wear on both arms of a pair |
| Glass | prints, dust at the rim | few hair scratches, chips at the edge | overall frosting |

Touch smooths what is rough and dulls what is glossy: matt goes up in S, polish goes down. That one rule corrects most wear maps.

## 5. The marks, map by map
| Mark | Colour | S | Metal | Relief |
|---|---|---|---|---|
| Handling shine | −3 to −8% value | matt +0.10–0.25, gloss −0.05–0.15 | same | grain at half depth |
| Fingerprint | none | on gloss −0.10–0.15, ridges 0.4–0.5 mm; thumb 16–20 mm | same | none |
| Hair scratch | none or ±3%; on matt a glossy one, on gloss a matt one | ±0.10 | same | none: narrower than a pixel |
| Scratch through paint | bare metal in the **middle**, undercoat beside it | 0.6 | 1 only in the middle | −0.03–0.1 mm, one lip |
| Chip, small | paint colour one step lighter, no metal | as paint | 0 | hardly any |
| Chip, large | a thin pale rim of paint, inside it dark steel or undercoat, hard border | by what is below | 1 only on bare metal | step down by the paint, 0.05–0.15 mm, widened to 2 px |
| Rust | 90,50,30 to 140,75,40, three tones | 0.1–0.25 | **0** | +0.05–0.2 mm, grainy |
| Dust | towards 150,140,125, 10–50% | towards 0.1 | falls with the cover | none; thick: softer grain |
| Grime, old grease | dark, warm, never black, 40–70% | dry 0.2, greasy 0.6 | 0 where it covers | fills: grain shallower |
| Run of water | thin pale edge, a little darker inside | −0.1 | 0 | none |
| Fading | value +5–15%, saturation −10–30% | −0.1 | same | none |
| Crack in coating | dark line, pale lips | 0.2 | 0 | −0.1 mm, borders curling up |

If a mark lives in the colour only, it will look painted on. Every mark needs at least two maps, and most need S.

**Film or damage?** Scratches, rust and polish change the surface itself: change S as far as needed. Prints, dust, stains and grease are a thin film **on top**: in a real mirror the reflection behind a fingerprint stays sharp and is only dimmed. A simple game shader has one S for both, and a print done with strong S smears the reflection into fog. So on glass, chrome and lacquer keep prints weak and finely drawn (clean lines between the ridges), give them a little pale colour, and leave the main highlight free. An engine with a second coat layer does it properly: ask.

## 6. Order
Each layer sees the ones below and covers or cuts them:
1. Repairs and replaced parts: newer, with their own values.
2. Slow age: fading, darkening, general loss of gloss.
3. Rubbing over months: polish, thinned finish, bare places.
4. Knocks and scratches, old ones, dirt already inside.
5. Rust and salts out of those breaks.
6. Grime in corners, runs.
7. Wiping: the handled zones are cleaned again. **Dirt is multiplied by one minus handling.**
8. Dust on top, light.
9. Last: two or three fresh scratches, bright and clean, and prints on gloss.

Craftsmen differ over chips before or after the dirt: before gives quiet old ones, after gives crisp fresh ones. Use both, mostly before.
Lettering and signs go in before layer 2, so that they age with the ground. Two or three moments in time are enough; marks of one age look like one afternoon.
Keep every layer as its own mask with one strength number. The human will ask for "less here", not for a new map.

## 7. How much, and where nothing
- The hardest and most useful state is **neither new nor old**: nobody notices that it was aged. A trace of dark in the joints, S alive, two or three marks. Go further only if the story says so.
- One **main** place that tells the story (the worn grip), two or three secondary, the rest nearly clean. 60–75% of the surface shows only its material and slow changes of S.
- Sizes: one large, some middle, many tiny; each step down about three times smaller and three times as many. Scratches 3–60 mm, most of them short, within ±25° of the direction of use, a few across.
- Marks come in groups: a knock with three small ones beside it, then nothing for a long way.
- Never mirrored: right hand and left hand, front and back differ. If halves share the map, keep the marks off it or put them on parts that have their own place.
- The large calm highlight of the thing stays whole. A scratch across it must be the one that you wanted.
- Strong marks keep away from faces, lenses, letters.
- Dirt takes its colour from the place where the thing lives: pale in a desert, brown on a field, black in a workshop. On black parts it is **lighter** than the part.
- Seen from afar marks must be larger and stronger, close by quieter. Ask for the working distance; if both count, few large ones and faint small ones.
- Not all history is wear: a newer screw, tape, a sticker, an old hole beside the new handle.
- Edges stay sharp in relief: wear in the map cannot round them. A notch deep enough for a finger to feel belongs to the high poly.

**Too much?** Make all strengths half and compare from playing distance. If the thing says the same, keep the half.

## 8. Look at your work
The tool `layers`, given the clean version as `before`, makes 2, 3, 4 and 7 and says how much was rubbed in hollows, on edges, on calm places. The picture of masks you make yourself.
1. The picture of masks: each cause in its own colour on grey. Can you name the cause of each patch without the table?
2. S alone: handled places, dust and prints must be seen here.
3. Metal alone: small islands, hard borders, none in hollows.
4. Close to three hollows (pocket, groove, under an overhang): no rubbing.
5. Every long edge from end to end: calm stretches exist.
6. Left beside right, front beside back.
7. From playing distance, small lamp: first the thing, then its condition, then marks.
8. Beside the clean version: is every material still itself?

**By numbers:** worn length of proud edges 10–35%; rubbing where the fingertip test fails: 0%; metal not 0 or 1 under 3%; dust on faces looking down: 0%; area touched by any strong mark under 30%.

## 9. Where scripts go wrong
| What happened | How it shows |
|---|---|
| Curvature without sign | light rims in pockets and grooves |
| Masks made part by part | wear under straps, plates and in joints |
| One threshold for the whole thing | the same rim everywhere |
| Noise decides where | blotches like camouflage |
| Dirt as multiplied occlusion | black airbrushed corners |
| Chips with grey metal | plastic flakes: metal and S not switched together |
| Soft borders on chips | glow in place of a break |
| Same wear recipe on cloth, leather and steel | grey edges on a strap |
| Wear shares its noise with the material | marks follow the grain |
| Everything at full strength | a wreck where a used thing was asked |

**Hand over:** the maps, the story, the table of places, the masks by name, the strengths, and the picture of masks.
