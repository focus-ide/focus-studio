# Check a garment across poses

Give `fit` a garment as `model` and a closed body as `body`, in one coordinate system.
Use GLB, glTF, FBX or BLEND for rigs. A BLEND keeps its own frame rate. OBJ is suitable for a static surface.
Start with `{"preset":"static"}` to check penetration and cloth intersections in place.
For a moving garment, choose frames, named poses, or both. Retain the same topology.

`{"frames":[1,8,16]}` samples Blender frames in the active rig animation.
A separate `clip` supplies its own active animation. Otherwise the body takes precedence.
With a separate clip and no explicit frames, `stride` walks its active frame range.
If `maxFrames` limits the sample, coverage reports the skipped frames.
For explicit poses try `{"poses":[{"name":"Reach","bones":{"Joint":[0,0,60]}}]}`.
Use local XYZ rotations in degrees on the imported rig. Other joints reset for each pose.
Each named bone must exist on at least one rig. Poses affect only rigs with that bone.
Match bone names, parent relationships and local axes. Bake constraints first.
Unrigged meshes stay still. The tool does not retarget dissimilar rigs or simulate cloth.

Depth, seam gaps and crossing lengths are percentages of the rest garment box diagonal.
Penetration area estimates the fraction of garment surface submerged beyond the depth limit.
Use `through.refine` for small details. Stretch is relative to each edge's original length.
For a local override use `{"regions":[{"name":"Cuff","object":"Sleeve","depth":0.3}]}`.
Alternatively give `at:[x,y,z]` and `radius` in metres, Y up, in the rest pose.
A region applies to faces and edges touching its vertices. Later entries win.
Overrides can change `area`, `depth`, `gap`, `increase` and summed crossing `length` per region.
Intersections use the last region touching either face of a pair. Give inserts their own region.

Read `poses.json` for the frame, location, affected triangles and checks actually completed.
The highest excess per check has a marked screenshot. Red marks affected faces.
Inspect the ring with the geometry in motion before changing weights.
Seams need matching boundary points within one millionth of the rest diagonal.
Up to eight nearly aligned edges can separate matches. Crossings exclude coplanar contact.
Crease signs use adjacent face normals, weighted by corner angles at a vertex.
A depth estimate uses consistently wound, closed shells. Small invalid shells up to 5% of
total body area are excluded and counted. Above that the inside is uncertain.
The sampling budget is 18 million depth queries or about 195 seconds. Overlapping body shells,
tiny protrusions between samples, root motion and changing topology need separate review.
A covered garment layer can be inside the body without being visible from the camera.
