# show: pictures of a model for a person

**When.** A person is to look at a model: to choose, to accept, to see how the work goes on. A studio in Blender with soft light, reflections and a shadow under the thing. Not for your own checks: there `photo` is quicker and
exact (wireframe, back sides, a ruler, the same frame each time).

**What to give.** One model with its textures: `.glb`, `.gltf`, `.fbx`, `.blend`, `.obj`, `.stl`. Lamps and cameras of the file are not used.

**Which one.**
- While the work goes round (a new version, a choice of several): as it is by itself, `quality: "fast"`. Seconds a picture.
- The main shot, once, of what is finished: `preset: "final"`. True light and shadow; from some ten seconds to minutes a picture, so do not take it in every round.
- From all sides: `preset: "around"`; views of your own: `angles: [20, 60]`.
- Several versions beside each other: the same settings for each, the light is set by each thing itself, so a black one and a white one are seen equally well.
- To be put on a page or a sheet of your own: `ground: "transparent"`.
- The front looks to the wrong side: `frontAxis: "-z"`.

**The answer.** A picture for each view, named by it (`three-quarter.jpg`, `front.jpg`). `light` asks you to look where a part of the model is white or black without any detail.

**Not checked.** Whether the model is right: `mesh`, `uv`, `fit`. The engine of a game draws it another way; a picture from there is its own.
