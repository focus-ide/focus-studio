# bake: the maps of a light model, taken from a heavy one

**When.** The light model has its final triangles and its UV layout (`unwrap`), the heavy one its detail: now the relief goes into a map. After it neither triangles nor layout may change; if they do, bake again. It draws no colour and no wear, and it does not make the heavy model.

**What to give.** `model`: the light one, .glb best. `high`: the heavy one, .blend as it was saved (modifiers count, hidden objects do not), or .glb, .fbx, .obj; several files are one model. Both stand in the same place at the same size.
Names decide what belongs together: `Shell` of the light model takes `Shell` and everything called `Shell__…` of the heavy one, and nothing else, so that a neighbour does not leave its print. Without common names each loose piece takes the heavy parts nearest to it. `_low` and `_high` at the end do not count.

**What comes.** `<name>_Normal.png` (tangent space, MikkTSpace, green up), `_AO.png` (white: open), `_Curvature.png` (grey: flat; lighter: stands out, darker: a hollow), `_Parts.png` with `parts.json` (each heavy part its colour), and `<name>.glb`: the light model as it was, with the relief hung on.

**What to turn.**
- `size`, `padding`: side of the maps, and how far the colour goes on beyond a piece: 16 points for 2048, 8 for 1024. `preset: "draft"` for a quick look.
- `green: "down"` for Unreal and DirectX (the .glb keeps it up, as its format wants). `bits: "16"` for slow curves in gloss.
- `edge`: how wide the edges and hollows of the curvature map are, in per cent of the thing.
- `pairs: "all"`: everything together, for a light model that is one skin over many heavy parts, or where parts melt into each other. `"names"`: by names only.
- `rays`: `mixed`: beside a hard edge the rays go by the averaged direction, so that a rounded edge shows no line, farther in they run straight, so that bolts stand upright. `averaged` or `straight`: one sort alone. On a mesh that is soft all over they lean anyway: there only an edge beside the detail helps.
- `reach`: how far outside the rays begin; it is found out from both models, set it only when a far detail is missed or a neighbour is met.
- `atlas: "material"`: a set of maps for each material of the light model.
- `maps`: leave out what you do not need, each costs time.

**The answer.** `relief-1.png`, `relief-2.png`: from eight sides, in each row the heavy one and the light one with the light from the left, both with the light from the right, and in red where their surfaces part. What stands out in the first must stand out in the second. The numbers come from the same pictures.
- `turned`: relief inside out. Usually a mirrored piece of the layout or the wrong green. Never paint over it.
- `missed`: no heavy part over that place: a gap in it, a name without partner, a part that stands elsewhere.
- `edges`: hard edges that run through a piece of the layout: cut there (`unwrap` with `hard`), or make them soft.
- `apart`: the outline differs by so much; a map does not mend it: move or add points in the light mesh.
- `relief`: look at the red places. Along rounded corners of a light model with sharp ones a thin red line is natural.
Wavy rims, lines across a bevel, bolts that still lean: the light mesh has too few points there or is soft where it should be hard; add an edge near them and bake again.

**Not done.** Pieces that lie over each other on the map must stand one square further, as `unwrap` puts them; which of two in one place wins is chance. No height, thickness or light from outside. A see-through heavy material is taken as solid.

**Time.** At 2048 half a minute to a minute with a graphics card, about twice that without. Each piece is taken by itself: a heavy model of millions of faces in fifteen pieces takes about ten minutes, and that is no reason to thin it.
