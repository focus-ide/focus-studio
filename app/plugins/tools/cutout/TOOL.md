# Inspect a cutout

Use `cutout` on a single PNG or WebP whose background should be transparent.
A flattened picture or an empty mask cannot establish a clean cutout.
Give `display` as the intended longer side in pixels. Zero uses native size.
The default of -1 caps that side at 1024 pixels without enlarging small sources.
Areas and distances use this scale. Reported coordinates refer to the original.

Start with the default checks. A finding asks for a visual decision.
Open the marked overview and the enlarged crop. The yellow ring marks the example.
The report lists inclusive boxes with the origin at top left.
When a check finds over 64 regions, its additional locations go to a JSON file.
A small gap open to the frame is allowed. Diagonally touching pieces stay together.
Fragment areas are weighted by opacity, including faint detached pieces.
Increase `holes.maxArea` or `specks.maxArea` to review larger fragments too.
For lettering or perforated fabric, switch off `holes`. Try `hair` for loose strands.
Use `glass` for soft materials and shadows, or increase `haze.depth` for feathering.
Confirmed fringe pixels are excluded from haze. Turn off `halo` to check opacity alone.
A deliberate sawtooth pattern may need `jagged:false`. Regular diagonals are allowed.

In `auto` the fringe check tries white, black, pure green and pure blue.
For a known background provide its sRGB colour, e.g. `{"matte":"#00ff00"}`.
Enable `attached` with that colour to spot opaque remnants at the boundary.
It requires contact with a differently coloured solid area and a non-solid pixel.
It models a second blend against the old background near a solid neighbour.
Colours outside `halo.reach` lack a reference and reduce coverage.
An exact bright outline, patterned background or fine hair can confound this model.
It cannot infer the subject or recognise all backgrounds in a photograph.

After inspecting the marks, use `{"matte":"#00ff00","repair":true}` to opt in.
When a qualifying fringe exists, `repaired.png` uses nearby solid colours at those pixels.
Repair follows the same matte into adjacent fainter pixels for up to another `halo.reach`.
It stops at a different colour, higher opacity or a fully transparent pixel.
Opacity is unchanged. The source remains untouched. The report describes the source.
The decoded PNG copy may lose metadata or invisible RGB at zero opacity.
Compare the copy over light and dark backgrounds before accepting it.
