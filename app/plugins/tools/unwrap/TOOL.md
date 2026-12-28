# unwrap: a new UV layout without Blender

**When.** A model has no UV layout, a bad one (`uv` found stretch, overlap, narrow gaps), or one that wastes its texture; a second set is needed for baked light. Before textures are painted or baked, not after. Not for judging a layout that is there (`uv`), not for painting or baking (Blender).

**What to give.** `model`: .glb or .gltf (its files beside it); .fbx and .blend go through Blender first. It comes back as `unwrapped.glb`: every triangle, normal, colour, bone weight, morph target, further UV set, name, material and movement as it was; corners on the cuts are doubled, all that belongs to them goes along.

**What to turn.**
- `size` and `padding: { px }`: the side of the texture and the gap between the pieces in its points. A texture shown at 512 later: give 512.
- `atlas`: what shares one square: `material` (each material its own texture), `mesh`, `one` (all of it: then one material can serve the whole model).
- `mode: "pack"`: the islands stay as somebody cut them and are put closer, all by one scale; halves and copies that lie exactly over each other stay so. Take it for a layout with cuts at meant places.
- `bend`: how far a piece may bend: 1 gives more pieces and less stretch, 16 fewer and larger ones. `stretch: { skew, least }`: how much stretch is let be; beyond it the model is cut again, smaller, up to twice.
- `meshes`, `materials`: only these, by name; the rest stays as it is.
- `channel: 1`: a second set, the first and its textures stay. `preset: "lightmap"` is that for baked light. An old texture is brought over so: write the new layout into set 1, bake from set 0 to set 1 in Blender, then use the new picture with set 1.

**The answer.** For each square: how many pieces, how much of it is taken, points a metre, the average stretch, the length of the cuts; `layout-N.png` shows it, a colour for each piece. The result is measured by the code of `uv`: a fault means that it did not come to what was asked. `textures` (to be looked at): pictures made for the old layout lie wrong on the new one until they are baked anew.

**Beside Blender's Smart UV Project.** Less stretch and shorter cuts, above all on grown shapes; about as full a square; on hundreds of tiny parts its cuts come out a little longer. It does not know where a cut would be seen: cuts at hidden places are set by hand, then `mode: "pack"`.

**Not done.** Textures are not moved over. A square texture is taken for granted. A layout that repeats its texture beyond 0..1 is not packed, it is left as it is and named. Models with compressed geometry or unknown extensions are refused, not half read. Time: seconds up to some ten thousand triangles, a minute or more for a hundred thousand.
