# layers: the skin of a model taken apart, and where the wear lies

**When.** A painted model is to be judged: clean materials first, wear and dirt later. All maps at once and soft light hide the faults; here each map stands alone on the thing, then everything under one small lamp. Not for the layout of the maps (`uv`), not for the shape (`photo`, `mesh`), not for pictures a person is to choose by (`show`).

**What to give.** `model`: with its textures inside, .glb best. `baked`: what `bake` made beside the relief, `_Parts.png` with `parts.json`, `_Curvature.png`, `_AO.png`: only with them it can speak of parts, edges and hollows; they must lie on the same layout. `before`: the same model before the wear; without it nothing is said about wear.

**The pictures.** `maps.png`, a row for each side: colour without light, smoothness (white shines), metal (white is metal), relief, all together in soft light. `lamp.png`: everything under one small lamp, from the upper left, from the right, from above, from behind. Leather, cloth, rubber and paint show there what they are.
`close.png`: above the deepest places that can be seen, below the sharpest edges; beside each its smoothness.

**The numbers.** For each part: smoothness in the middle, its dull and its shiny end, how much of it is metal, its colour as 0..255. With `before`: how much was changed, and which share of the rubbed places (paler, or bare metal) lies on what stands out, on calm places, in hollows.
- `hollow`: rubbed places where no hand gets in. Mend it in the mask: only what stands out and can be reached.
- `rim`, `much`: the wear of a program: every edge alike, no place left calm.
- `flat`, `alike`, `haze`, `extreme`: one shine over a whole part or over all, neither metal nor not, colour at the end of the scale. To be looked at: a pane of glass is flat with good reason.

**What to turn.** `views`, `size` (one picture), `close` (how many places), `lamps: false` or `preset: "numbers"` when only the numbers are wanted. Clean materials: give no `before`. A thing that is meant to be worn all over: `much: false`.

**Not done.** It does not know what a part is made of: whether smoothness 0.4 is right for it the list of materials says, and the eye. Dirt is not told from other changes. What cannot be seen from any of eight sides is not counted.

**Time.** Half a minute to a minute; the lamps take most of it, a graphics card helps.
