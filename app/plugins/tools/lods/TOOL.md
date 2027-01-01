# Levels of detail

Use `lods` to make lighter triangle meshes for known screen sizes. Repair geometry before simplification.
Give one self-contained GLB with its textures, a default scene and dense attributes.
Focus uses Blender to read FBX and the renderable scene of a BLEND file.
Compressed meshes, sparse geometry and unsupported extensions need a plain export.

Measure the longest edge of the model's world-aligned box in screen pixels at each switch.
For example, `{"sizes":[320,160,80],"silhouette":{"pixels":1}}` makes three levels.
Use 1–8 decreasing integer sizes. Size times samples per axis must fit in 1536.
Each level starts from the original mesh. The tool may reuse a lighter earlier result.
The initial `error` guides meshoptimizer. The measured silhouette controls retries.
Use `inspect` to see the first attempt, or `strict` for fine outlines.
Increase `silhouette.samples` for finer measurements and `views` for more directions.
Turn off both `silhouette` and `depth` to skip screen-space verification and images.

Keep `borders` on where open edges must fit. A mesh's material groups are simplified together.
Default `seams:"screen"` lets hard edges simplify within the pixel budget.
UV and material seams can shorten along their shared line. Inspect shading and textures at the switch.
Use `seams:"follow"` to preserve normal seams too, or `"lock"` to pin every split vertex.
Lower `weightStep` to protect more joints. Zero locks any weight transition.
Increase `normal` or `uv` to favour shading or texture coordinates over triangle savings.
Surviving vertex data is copied exactly, including skin weights and morph deltas.
When two corner normals oppose a new face, the tool pins the surrounding vertices and retries.
If that fails it keeps the source mesh. Check pre-existing defects and animated poses with `mesh`.
New faces are probed at four points for close, nearly parallel layers, including other meshes.
Opposite faces are compared if either material is double-sided. Thin walls may retain more faces.
Each close point is checked against both original surfaces at that spot.
Existing contact is left alone. Check it with `mesh` for flicker.
The guard retries affected meshes with less simplification. It may keep the originals.
Set `layerGap` in mm and `layerAngle` in degrees to match the camera depth tolerance of `mesh`.
Set `layerGap:0` to skip this step. Tiny overlaps between probes may still flicker.
Set `reduction.least` to flag levels that save too little. It never forces a collapse.

On each worst-view image orange means lost area, mint added area. A ring marks the largest shift.
Distance is the maximum nearest covered sample distance in either direction.
Both masks use the same orthographic projection and pixel grid. Empty views are counted separately.
A tight limit can restore the full source mesh. Skip levels that do not save enough.
Measure again at the actual switch size after changing scale or camera framing.
Use `relief` to compare the nearest visible depths along each axis on shared samples.
The nearer visible layer in either image seeks a depth match within `depth.radius` pixels on the other.
A default radius of 1 allows small shifts at occlusion edges. Set 0 for narrow slots or exact alignment.
Depth reports shifts after simplification. It does not force retries. Check steep edges visually.
Depth alone uses seven axes with one sample per pixel. With silhouettes it shares their grid.
Only the initial pose is measured. Opaque face culling respects mirrored nodes and double-sided materials.
Use `uv` for texture stretch. Inspect gaps, hidden parts, alpha cuts, lighting and other poses separately.
The tool does not remove occluded faces or push geometry away from a body.
