# photo: consistent studio shots of a 3D model

**When.** You need repeatable, identically framed renders of a 3D asset for visual review, before/after comparison, or downstream inspection tools (`mesh`, `lods`, `fit`, `sketch`). Do not use it to judge artistic taste or replace geometric mesh validation. Pictures for a person to choose by or to accept: `show`.

**What to give.** One 3D model (`.glb`, `.gltf`, `.fbx`, `.obj`, `.stl`, read in millimetres) and optionally external PBR texture files (`textures=...`) when the model carries no embedded textures; the answer names those that were not put on. `.blend` and `.fbx` are read through the Blender that Focus keeps running: of a `.blend` you see what a render of its open scene would show. Without Blender a `.blend` is not checked, an `.fbx` is shown without its textures.

**What to turn.**
- Double-sided materials (`doubleSided: true`, such as cloth or foliage): not judged by `backfaces` by default, only measured under "measured". In a `.blend`, an `.fbx` and a `.glb` exported from Blender they are judged all the same: Blender calls every material double-sided unless told otherwise. There cloth needs `preset: "open"`. To check face winding on them anyway (e.g. before switching to a single-sided shader), set `backfaces: { doubleSided: true }`.
- Open single-sided geometry (cloth, capes, thin planes): use `preset: "open"` or `backfaces: false` so visible interior sides are not flagged.
- Clean turntable without technical overlays: `preset: "turntable"`.
- Full technical inspection with a picture per view: `preset: "inspect"` (or `individual: true`).
- Model exported facing `-Z` (e.g. Unity/Blender): `frontAxis: "-z"`.
- Compare model height against a known project reference (e.g. 1.75 m character): `refHeight: 1.75`; an arrow at the top says that the reference is higher than the frame.
- Clean pictures to be used further: `labels: false, ruler: false, background: "transparent", individual: true`.
- Bright or dark materials hard to read on mid-grey: `background: "dark"` or `background: "light"`.

**Left and right** are those of one who stands before the model: LEFT shows the side that is the thing's own right.

**The answer.** `sheet.jpg` (labelled contact sheet of all requested views with dimensions, triangle count and exact orthographic height ruler on side views), plus a picture per view when `individual: true`. The pictures are JPEG with full colour, several times smaller than PNG; `format: "png"` when they are compared point by point (`series`) or worked on further; views on a transparent ground are always PNG. Also checks that geometry actually rendered (`render`), spans the frame reasonably (`framing`, measuring 10th–90th percentile pixel span so thin spears pass while stray vertices are caught), and has no large inverted-normal patches (`backfaces`, shown bright red on the `backface` tile).

**Not checked.** Exact watertight holes, bone weight normalization, UV distortion, or engine-specific shaders (use `mesh` and `uv` for those). A `.glb` with compressed geometry (Draco, meshopt) is reported as not checked.
