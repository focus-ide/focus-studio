# unwrap: a new UV layout without Blender

**When.** A model has no UV layout, a bad one (`uv` found stretch, overlap, narrow gaps), or one that wastes its texture; a second set is needed for baked light. Before textures are painted or baked, not after. Not for judging a layout that is there (`uv`), not for painting or baking (Blender).

**What to give.** `model`: .glb or .gltf (its files beside it); .fbx and .blend go through Blender first. It comes back as `unwrapped.glb`: every triangle, normal, colour, bone weight, morph target, further UV set, name, material and movement as it was; corners on the cuts are doubled, all that belongs to them goes along. Tangents go only if the normal map lies by the set that changed.

**What to turn.**
- `size` and `padding: { px }`: the side of the texture and the gap between the pieces in its points. The gap holds for as many smaller mip levels as it can be halved down to one point: 4 for two, 8 for three, 16 for four. A texture shown at 512 later: give 512.
- `atlas`: what shares one square: `material` (each material its own texture), `mesh`, `one` (all of it: then one material can serve the whole model). What is painted with one and the same material or picture goes into one square in any case, and the answer says so.
- `mode: "pack"`: the islands stay as somebody cut and turned them and are put closer, all by one scale; halves and copies that lie exactly over each other stay so. Take it for a layout with cuts at meant places.
- `stretch: { mean }`: how much a piece may be stretched on the average: 1.05 gives more and smaller pieces, 1.3 fewer and larger ones. `stretch: { skew, least }`: how much is let be at one place; beyond it that part is cut again, smaller, up to twice.
- `sharp`: an edge bent by more than so many degrees is always cut. `hard`: from here on also one at which the normals part, for detail that is baked into a normal map. `hard: 180` on a thing that is shaded flat and gets no such map: fewer pieces.
- `stack`: `copies`: a part that comes several times is laid once, however it is moved and turned; `halves`: mirrored parts too, and a part that is alike left and right is folded in half. What lies over another piece stands one square further (U + 1): a baker leaves it out, a texture that repeats looks the same on it. Lettering reads backwards on a mirrored half. The answer names the axis.
- `instances: "own"`: a mesh that stands in several places gets a mesh and a layout for each, as baked light needs; else they share one, and a place that draws the texture out is named.
- `meshes`, `materials`: only these, by name; the rest stays as it is.
- `channel: 1`: a second set, the first and its textures stay. `preset: "lightmap"` is that for baked light. An old texture is brought over so: write the new layout into set 1, bake from set 0 to set 1 in Blender, then use the new picture with set 1.

**The answer.** For each square: how many pieces, how much of it is taken, points a metre, the average stretch, the length of the cuts; `layout-N.png` shows it, a colour for each piece. The result is read back from the file and measured by the code of `uv`: a fault means that it did not come to what was asked. `small` (to be looked at): parts that get less than a point at this size. `textures` (to be looked at): pictures made for the old layout lie wrong on the new one until they are baked anew.

**How it cuts.** At sharp and hard edges, else where the surface is seen least, in as few and as large pieces as lie flat within the stretch. The top of the thing looks up in the texture, long straight edges run along its sides, nothing is mirrored. It does not know where a face matters more than a sole, or where a real seam runs: such cuts are set by hand, then `mode: "pack"`.

**Not done.** Textures are not moved over. A square texture is taken for granted. A layout that repeats its texture beyond 0..1 is not packed, it is left as it is and named. Triangle strips and fans come back as plain triangles; lines and points stay as they are. A skinned mesh is measured where its node stands, not in its bones: with an armature scaled apart from its mesh its share of a common square comes out wrong. Models with compressed geometry or unknown extensions are refused, not half read.

**Time.** Seconds up to some ten thousand triangles, half a minute for a quarter of a million, a minute and a half for a million. Beyond that it refuses: make a lighter level first (`lods`), or name some of the meshes. The same model with the same settings always comes out the same.
