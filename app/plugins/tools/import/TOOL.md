# Verify a model in the engine

Use `import` when a model that looks right in its authoring tool may arrive at a different scale,
with a changed axis, missing materials or a broken skeleton. Only use trusted files and editors.
This runs a real editor without a window. The tool removes the disposable project after measuring.
Allow enough time for first import. Raise `seconds` for larger projects and `copyMB` for a larger copy.

Godot 4 is the default. Set `editor` to an absolute executable path, set `FOCUS_GODOT` or put godot4 on PATH.
Supply a GLB, glTF, FBX or OBJ. Prefer self-contained assets. glTF sidecars must be inside the model folder.
Give optional `assets` such as textures and MTL files from that same directory tree.
For Godot, `project` may name a folder with project.godot. Only importer defaults are copied.
The temporary scene excludes editor plug-ins, autoloads, project scripts and per-asset import overrides.
If defaults rely on project resources the tool skips those references and marks size and axes uncertain.
Keep the glTF JSON portion under 32 MiB. Use binary buffers for large models.

The Unity way has not been tried with a live editor yet: the answer says so, check it by hand.
Unity requires both an explicit `editor` program and a closed `project` folder matching that editor.
Choose `preset:"unity"`. The output must lie outside the source project.
Only Assets, ProjectSettings and Packages are copied. Avoid links and dependencies outside the copy.
Unity can execute package and project code and use its normal package cache and licence.
For existing assets in Assets, the copied project supplies metadata and dependencies.
Unity needs a suitable importer for formats such as glTF. No editor or importer is installed for you.

Start with `geometry` for mesh acceptance and warnings. `character` also expects bones.
Use `{"scale":{"on":true,"size":[null,1.8,null],"tolerance":2}}` to check Y height in metres.
Use `{"axes":{"on":true,"lines":[["Hip","Head","+Y"]]}}` for orientation between unique markers.
Choose from ±X, ±Y and ±Z using the engine's conventions. Missing or coincident points are unmeasurable.
For glTF the bones check requires at least the number of unique joints in all input skins.
Give required names in `bones.names` or `materials.names`. Godot bone and point names also match
underscores substituted for punctuation. Use unique markers after this conversion.
Adjust `warnings.ignore` only for recognised unrelated editor warnings. It does not suppress errors.

Open `import.json` for bounds, mesh counts, named points, bones, materials and editor diagnostics.
Unrelated editor diagnostics and shutdown messages are counted separately.
Inspect the full editor log separately for messages with no asset path during project import.
Measurements use the imported rest geometry and static transforms. Empty slots count separately.
Unity reports bones referenced by skinned renderers. Godot reports bones in the imported skeletons.
Review shaders, animation, collisions, per-platform compression and actual rendering separately.
A missing program, failed probe or incomplete copy cannot establish a successful import.
