# Levels of detail

Use `lods` to make lighter triangle meshes for known screen sizes. Not for repairing a mesh, and not for a retopology: the triangles left are the old ones.
Give one self-contained GLB with its textures, a default scene and dense attributes.
.fbx and .blend are read through the Blender that Focus keeps running; of a .blend goes what a render of its open scene would show.
Compressed meshes, sparse geometry and unsupported extensions need a plain export.

Measure the longest edge of the model's world-aligned box in screen pixels at each switch.
For example, `{"sizes":[320,160,80],"silhouette":{"pixels":1}}` makes three levels.
Use 1–8 decreasing integer sizes. Size times samples per axis must fit in 1536.
Each level starts from the original mesh. The tool may reuse a lighter earlier result.
The initial `error` guides meshoptimizer. The measured silhouette controls retries.
Use `inspect` to see the first attempt, or `strict` for fine outlines.
Increase `silhouette.samples` for finer measurements and `views` for more directions.
Use `silhouette:false` to skip image generation and all screen-space verification.

Keep `borders` on where edges must fit. Coincident split vertices stay fixed.
Lower `weightStep` to protect more joints. Zero locks any weight transition.
Increase `normal` or `uv` to favour shading or texture coordinates over triangle savings.
Surviving vertex data is copied exactly, including skin weights and morph deltas.
Set `reduction.least` to flag levels that save too little. It never forces a collapse.

Each `lod-N.glb` has a matching image for the worst measured view when available.
Orange means lost area, mint means added area. A ring marks the largest shift.
Distance is the maximum nearest covered sample distance in either direction.
Both masks use the same orthographic projection and pixel grid. Empty views are counted separately.
A tight limit can restore the full source mesh. Skip levels that do not save enough.
Measure again at the actual switch size after changing scale or camera framing.

Use `relief` to compare the nearest visible depths along each axis on shared samples.
Depth reports shifts after simplification. It does not force retries. Check steep edges visually.
Depth alone uses seven axes with one sample per pixel. With silhouettes it shares their grid.
Only the initial pose is measured. Opaque face culling respects mirrored nodes and double-sided materials.
Coincident split vertices are held still. Interior UV stretch is not measured. Check it with `uv`.
Tiny gaps, hidden parts, alpha cuts, lighting, texture drift and other poses need separate checks.
The tool does not remove occluded faces or push geometry away from a body.
