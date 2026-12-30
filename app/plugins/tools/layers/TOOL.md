# layers: the skin of a model taken apart, and where the wear lies

**When.** A painted model is to be judged: clean materials first, wear and dirt later. All maps at once and soft light hide the faults; here each map stands alone on the thing, then everything under one small lamp. Not for the layout of the maps (`uv`), not for the shape (`photo`, `mesh`), not for pictures a person is to choose by (`show`).

**What to give.** `model`: with its textures inside, .glb best. `baked`: what `bake` made beside the relief, `_Parts.png` with `parts.json`, `_Curvature.png`, `_AO.png`: only with them it can speak of parts, edges and hollows; they must lie on the same layout. `_Normal.png` tells whether the baked relief is still in the maps. `before`: the same model before the wear; without it nothing is said about wear. `was`: the hand-over before this one. `sketch`: the thing from one side on an even ground. `plan` and `masks`: lay.json and the masks.png of `lay`; then what lies over a part is counted by itself, `Bag + rust`. `seen`: seen.json, for the size of the picture from afar. Give the .glb that is handed over, not one with maps hung on again: it is read as it is.

**The pictures.** `maps.png`, a row for each side: colour without light, smoothness (white shines), metal (white is metal), relief, all together in soft light. `lamp.png`: everything under one small lamp, from the upper left, from the right, from above, from behind. Leather, cloth, rubber and paint show there what they are.
`close.png`: above the deepest places that can be seen, below the sharpest edges; beside each its smoothness.

`shade.png`: two sides under an even sky, each without the shade of the file and with it. `far.png`: four frames of a small turn as a game would show it from afar, then the calm picture, then in orange what jumps. `was.png`: the parts that lost most, one a row: colour and relief before, then now. `sketch.png`: the sketch and the side of the model like it.

**The numbers.** For each part and each covering that `parts.json` names (`Bag__stitches`), and which of them were too small or hidden to be counted: smoothness in the middle, its dull and its shiny end, how much of it is metal, its colour as 0..255. With `before`: how much was changed, and which share of the rubbed places (paler, or bare metal) lies on what stands out, on calm places, in hollows.
- `shade`: the .glb has no occlusionTexture, or one that is all white. The game wants none: `shade: false`.
- `relief`: folds and seams are not the baked ones any more: the grain was laid over them instead of bent with them, or green was turned.
- `poorer`: against `was`: a part lost a third of its drawing or its grain at one of three sizes. The numbers are sure; whether it was meant, `was.png` shows. `against.json` has them all, and the line `changed:` names the parts that are not as they were (with another layout they are held against each other in millimetres, mesh by mesh): what a person had called good should not be among them.
- `sketch`: the sketch has twice the contrast there. The light painted into it counts too, so it is a hint where to look, no measure.
- `shimmer`: restless from afar. A guess at a graphics card: the last word is the game's.
- `hollow`: rubbed places where no hand gets in. Mend it in the mask: only what stands out and can be reached.
- `rim`, `much`: the wear of a program: every edge alike, no place left calm. Parts that `parts.json` calls soft have no edges that count.
- `flat`, `alike`, `haze`, `extreme`: one shine over a whole part or over all, neither metal nor not, colour at the end of the scale. To be looked at: a pane of glass is flat with good reason.

**What to turn.** `views`, `size` (one picture), `close` (how many places), `far` (points high, 0: none), `lamps: false` or `preset: "numbers"` when only the numbers are wanted. Clean materials: give no `before`. A thing that is meant to be worn all over: `much: false`.

**Not done.** It does not know what a part is made of: whether smoothness 0.4 is right for it the list of materials says, and the eye. Dirt is not told from other changes. What cannot be seen from any of eight sides is not counted.

**Time.** One to two minutes at maps of 2048; the lamps and the comparison take most of it, a graphics card helps.
