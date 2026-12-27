# measure: numbers about a model, without a Blender of your own

**When.** You want to know something about a model and would open Blender only to read it: its size, triangles, materials, pieces, bones and weights; whether several files of one thing (.glb, .fbx,
.blend, .obj, .stl) are the same; how far a thing is from a body, or one part of a model from another; how thick or wide it is at a height; what is seen from outside. It only reads: to change a model you still need Blender. Pictures are `photo`, faults of a
mesh `mesh`, a thing that is worn `fit`, UV `uv`.

**What to give.** `model`: the file the questions are about. `body`: a body or a second thing, for `gap` and `rays`. `other`: up to 8 more files of the same thing, for `compare`; name them `other=<file>`, a second
file without a name is taken for the body.

**The questions.** Each answers when its files and settings are there.
- `summary`: always. `{ pieces: 10 }` names more pieces, `{ dump: true }` writes `geometry.json` too (points in mm, triangles, UV, normals, weights by the names of bones), to count further yourself.
- `compare`: each `other` against `model`. A file in other units or with another axis up is first put to stand like the model, and that is said, not counted as a change. Then: what stands elsewhere as a whole, by
  its name and how far ("visor by (0, 0, 3) mm"); where the surface differs; triangles, faces turned the other way, materials by name and by how they are drawn, UV, normals, bones by name and parent, weights.
  How much still passes for the same: `{ move: 0.01 (mm), uv: 0.5 (px of the model's picture), normal: 1 (°), weight: 0.01 }`.
- `gap`: from `model` to `body`; below zero is inside. Without a body between two parts of the model: `{ from: "Visor", to: "Shell" }`. `skip: ["Lining"]` leaves a part out; `near: 2` names each place nearer than
  2 mm (0: only those inside); `below: [0, 2]` counts the vertices nearer than that, `deep: 5` those deeper inside.
- `section`: `{ heights: [660] }` cuts level at these millimetres, `{ planes: [{ point: [x, y, z], normal: [x, y, z] }] }` any way: each outline with its part, width, depth, length and, when it is closed, area. The size of a
  part at a height is this, not its box.
- `rays`: `{ visible: 32 }`: how much of each part is seen from outside, looking in 32 directions: what is hidden may go from a model for a game. `{ list: [{ from: [x, y, z], dir: [x, y, z], min, max }] }` in mm: what each ray
  meets first, from which side, or that it misses; with `through: "body"` whether the body is seen through the thing there. `{ grid: [{ view: "front", step: 10, heights: [1600] }] }`: where parallel rays meet the model.
  `{ around: [{ axis: [x, z], heights: [mm], count: 16 }] }`: the radius round an upright axis.
- One question alone: `{ only: ["gap"] }`, or `{ summary: false }`.

**Parts.** The answers name meshes (materials, when there is one mesh). Your own: `regions: [{ name: "Top", above: 1650 }, { name: "Glass", material: "glass" }, { name: "Left ear", node: "Ear", side: "left" }]`. The
conditions of one hold together, a triangle goes to the first it fits. `box: [[x, y, z], [x, y, z]]`, `below`, `above` are millimetres from the origin of the file, Y up; `side` is the model's own (`front: "+Z"`, as in
.glb); `piece: 2` is the second largest piece of the summary.

**The answer.** A few lines with numbers, the places in words and as a point in mm; `measure.json` beside it holds all of it. Nothing of it is a fault by itself: what is worth a look (open edges, a difference, a
place inside, a crossing) comes first, as a fact. In a scheme set `{ compare: "fault" }` or `{ gap: "fault" }` where it has to send the work back. A file that does not open leaves its question "not checked".

**How exact.** The gap is measured from the vertices of each side to the faces of the other; two edges that pass each other in the air between their vertices may be nearer. By an open edge of the body (a neck) the
side cannot be told: such vertices are counted apart. An .fbx says nothing of how a material is drawn, an .obj and an .stl nothing of bones: that is not compared. Weights are read as a game reads them: four bones a
vertex, together 1. 300 000 triangles take up to half a minute a question.

**Not here.** What lives only inside a .blend: modifiers, seams, vertex groups. A .blend is read as the .glb it exports to.
