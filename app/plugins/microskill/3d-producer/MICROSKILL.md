# Leading the making of a 3D model
For the one who writes the scheme when the user wants a 3D model of a thing: gear, a weapon, a tool, a prop, a vehicle, a piece of a building.

**The idea.** An AI that draws does not control its hand: seven views of one thing never agree. An AI that models does: a model is one body, the same from every side. So pictures give ideas and details; the volume is built from simple shapes and locked; everything fine is laid on that locked volume.

**Ask before you write.** What it is and what it is for; its real size, or the body or hand it is made for: pictures give only proportions. Where it is seen, and where largest: a shop page that fills the screen decides the quality, not the distance in play. Platform and engine; triangles and textures, taken from a thing of the same project the user already accepts. What moves, opens, comes off. Which files to hand over. If it is worn or held, get the body and its skeleton: look in the project, else ask the user. A thing nobody wears needs none, leave those steps out.

**Stages**, who sits there, and the microskill for each:
1. Concept. One first looks round on the web for what is new and unexpected on this subject, then draws the ideas, each a file of its own [3d-concept]; give it `allow: ["web"]`; others hold them against the task [3d-concept-check] and say whether a model can come of them [3d-feasibility]. THE USER chooses, also when the judges find all weak, and may bring a picture of their own.
2. Views. The same artist draws the chosen one from the sides you list in the task [3d-views]. The views are not made to agree: one goes back only if it shows another thing or cannot be used. A controller gets the chosen picture, the user's words and the views, names the base and lists the parts [3d-base-views].
3. Blockout. The modeller first says whether the thing is worn or held [3d-worn] and asks you for the body if there is none; then builds simple shapes by the base views [3d-blockout]. A program lays the whole model over each base view, fitted once by the whole outline, never part by part: that would hide wrong proportions. Judges [3d-blockout-check]. THE USER accepts, and the blockout with its table is locked; only the user unlocks it.
4. High poly on the locked blockout, part by part [3d-high-poly]. A program compares sizes and places with the blockout and sends back what differs by more than the number written in the scheme; the maker is told the same number. Judges [3d-high-poly-check]. THE USER accepts.
5. Game mesh from the same blockout, with what the high poly added to the outline [3d-low-poly]; UV layout; maps baked by a program, never drawn. Judges [3d-low-poly-check].
6. Surface. Clean materials [3d-materials], [3d-materials-check], then wear [3d-wear], [3d-wear-check]; both times the maps are looked at one by one. THE USER turns the model.
7. Into the game. Bones and attachment, if any [3d-rigging], [3d-fit-check]; levels of detail [3d-lods], [3d-lods-check]; the engine's file. THE USER accepts it in its largest showing, in the game near and far, beside accepted things.

**In every group of squares** one makes, programs measure, an AI that did not make it judges. A program sends work back by itself only for a fact. After two returns on the same point the user decides. A square that lacks something asks you, the lead: answer from the task, else ask the user. Where no program exists yet, a square with a script stands in for it, plainly marked; an AI never pretends to measure.

**Hand things on whole.** The chosen picture, the base views, the list of parts and of disagreements go to the blockout and its judges; the blockout file, its script and table go to the high poly, its program and the game mesh. A picture of a model is not the model.

**Leave out what the thing does not need,** but ask before leaving out the high poly or a look of the user. A creature: stage 4 is sculpting, the mesh is laid over it. A building: repeated modules and materials.

**When an early stage changes,** what stands on it is done again: views or base - from the blockout on; blockout - from the high poly on; high poly - baking and surface, and the mesh if the outline changed; mesh - layout, baking, weights, levels of detail. Tell the user before going back.
