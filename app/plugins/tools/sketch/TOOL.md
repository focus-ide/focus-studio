# sketch: compare a 3D model against a 2D concept sketch

**When.** You have a 3D blockout or finished model and a 2D concept sketch (turnaround, silhouette, or single-view concept) and want an objective check of silhouette accuracy, overall proportions, and missing or extra protruding parts. Do not use it to judge surface textures, lighting, or interior line details.

**What to give.** One 3D model (`model`: `.glb`, `.gltf`, `.fbx`, `.obj`, `.stl`, `.blend`; `.blend` and `.fbx` are read through the Blender that Focus keeps running) and one 2D image (`sketch`: `.png`, `.jpg`, `.webp`) showing the subject on a transparent or uniform background (filled shapes or clean dark-on-light outlines).

**What to turn.**
- Known view (e.g. front turnaround): `angle: "front"` (or `preset: "front"`, or `"30,-15"` for explicit yaw/pitch degrees). Locks the view instead of searching all angles. Note: in orthographic `auto` mode, left and right handedness cannot be proven because the back view mirrors the front; pass an explicit `angle` when handedness matters.
- Pitched 3/4 or top-down concept sketches: `preset: "free"` (or raise `pitchRange` up to 89°). By default `auto` keeps vertical tilt within `±8°` so camera foreshortening cannot hide height/proportion errors.
- Hollow sketches or intentional holes/rings: `fill: "exact"` keeps holes open; `fill: "solid"` always fills closed contours; default `fill: "auto"` fills hollow line-art symmetrically on both transparent and opaque sketches.
- Perspective concept art (non-orthographic drawing): `preset: "perspective"`.
- Early rough blockout: `preset: "rough"`; final tight check: `preset: "strict"`.
- Unrelated or unreadable sketch in `auto` mode: when the best found overlap falls below `minMatch` (default 45%), all checks report `unchecked` rather than inventing a random mismatch score.

**The answer.** `overlay.png` shows three panels side by side: the input sketch with its detected silhouette contour, the lit 3D render from the matched angle, and a colour-coded overlay (green = match, red = extra in 3D, cyan = missing in 3D, yellow boxes = flagged `bulge` regions). Findings report exact IoU %, aspect ratio difference %, and localized `extra`/`missing` regions.

**Not checked.** Interior creases, facial features, colours/materials, 3D depth along the camera axis, or full-bleed concept paintings with busy non-uniform backgrounds (those report `unchecked`).
