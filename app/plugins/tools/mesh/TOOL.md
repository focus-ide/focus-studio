# mesh: is the geometry sound

**When.** A model is made or changed and has to go into a game, onto a page or into print: holes, faces inside out, layers that flicker, pieces through each other, crumbs, hanging pieces, weights, bones. Not for how the model looks or whether it fits the body in motion (`fit`), not for UV and textures (`uv`), not for pictures of it (`photo`).

**What to give.** `model`: .glb, .gltf, .fbx, .obj, .stl or .blend; an .stl is read in millimetres, as printers read it. Of a .blend goes what a render of its open scene would show, with the modifiers. If the model is worn or stands on something, give that as `body`: it covers holes such as a neck, holds pieces that touch it, and tells the inner side of thin cloth. To check bones give `skeleton` (a file) or `set: { joints: [...] }` in their order. Objects named like other LODs (`_LOD1`, `LOD2`) are left out; `skip` sets this.

**What to turn.**
- Cloth, shells and other open things: the defaults. Sleeves, wide necks and the edges of a sheet are openings, not holes; a gap is a hole when the faces lie round it in its plane and one sees the back side or empty space through it. A narrow neck lies in the plane of the shoulders and counts as a hole unless the body fills it or `allow` names it.
- A thing that must be closed all round (a prop, a printed part): `preset: "closed"`; for print `preset: "print"`. Then every open edge is a hole, seen from outside or not.
- A hole that is meant: `allow: [{ at: [x, y, z], r: 0.03 }]`, in the file's metres, Y up. A hole the body covers needs nothing.
- Flicker depends on the camera: `zfight: { distance: 30, near: 0.1 }`, the farthest the model is seen from and the near plane; a far thing: `preset: "far"`. A place smaller than a square of `zfight: { least: 0.1 }` per cent of the model's size on a side is not told; both layers of one place are one finding.
- Pieces put into one another (kit parts) are normal: they are only counted in the facts. To see each place: `crossing: "look"`; for print they are a fault.
- Weights for an engine with 8 bones a vertex: `weights: { most: 8 }`. Triangle limits: `budget: { on: true, tris: 20000 }`.

**The answer.** Each finding has its place: `where.point` (file metres, Y up), `where.faces` (triangle numbers as the file has them, at most 200), words for the place, and its size in mm, cm² or a share. `faults.png` shows four views, under them what each colour means; `picture` sets its width in points. Faces of a finding are coloured, the edges of holes, seams and wrong joins and the lines where pieces cross are drawn as thin lines, every finding is ringed where a view sees it:
red inside out, magenta holes, pink seams, orange flicker, blue crossings, violet a piece through itself, yellow crumbs and hanging pieces, brown normals, dark red winding, purple edges of three faces and points where pieces touch by a corner, cyan faces without area.
Normals are not told on slivers thinner than a point of a 4K screen the whole model fills: their light is never seen.
"Not checked: flipped" means thin sheets were seen from both sides alike: no body was given, or they hang away from it (a cape, a ribbon). Give the body, or turn the check off for a flag-like thing.

**Not checked.** The model in motion; how thick a wall is; UV, materials and textures; whether a crossing that is seen is meant. Sizes come from the model itself, so a model in wrong units is measured as it is: `size` in the facts tells.
