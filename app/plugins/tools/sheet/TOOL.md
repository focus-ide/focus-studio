# sheet: one numbered sheet for a person

**When.** A person is to accept or to choose: a blockout, a heavy model, a mesh, the finished thing. All they need lies on one picture and has a number they can name. `show` makes single beautiful shots, `photo` is for your own checks;
the same place close up on several pictures is `closeup`.

**What to give.** The model; `pictures=` what it is held against (the sketch it was made from, the version before), up to 4: they stand first, the thing on them as high as the model; `body=` the hand or the body the thing is on, in the
same coordinates; `seen=` a file `seen.json` that says once for all sheets from where the thing is seen in use:
`{ "eye": [x, y, z], "look": [x, y, z], "side": "left", "why": "held low in the right hand" }`, mm, y up, in the coordinates of the .glb;
`moves=` a file `moves.json` that says how parts move: `{ "Visor": { "kind": "turn", "axis": [x, y, z], "at": [x, y, z], "from": 0, "to": 90 } }`, in the coordinates of the .glb, mm, counted from where the part stands there. `turn`: degrees round the axis
through `at`; `slide`: mm along the axis; `off`: it is taken off. Two sides with the parts at `to` are added, and two without those that come off. A part is found by its name, `Visor` and `Visor__rim`; others that go along: `"with": ["Strap"]`. In a mesh joined
into one, or led by bones, nothing can be moved. Two .json need their roles.

**What to turn.**
- As the one who uses the thing sees it: `eye: [x, y, z]`, where their eyes are, and `look`, where they look; mm, y up, as `measure` tells places. A Blender place (x, y, z) in metres is [x, z, -y] times 1000. With a `body` the hand is in the
  picture. `seen.json` says the same; an `eye` or a `look` in the call is stronger than the one in the file. Without either the body is shown once from behind.
- To show the mesh: `styles: ["clay", "wire"]`; the number of triangles stands above the sheet.
- Fewer or other sides: `views`. Left and right are the thing's own, as of one who wears it.
- In the words of the user: `names: ["sketch", "back", ...]`, one for each panel in its order, or `"sketch.png=the sketch"` for one of the `pictures` by its file, whatever else is given; `title`.
- A second sheet goes on with the numbers of the first: `from: 9`.
- The front looks to the wrong side: `frontAxis: "-z"`.

**The answer.** `sheet.jpg`, and which number is what. All sides are at one scale, without perspective. Look at the sheet before you hand it on: is what was changed to be seen on it? If not, turn it, or add a `closeup`.

**Not checked.** Whether the thing is right.
