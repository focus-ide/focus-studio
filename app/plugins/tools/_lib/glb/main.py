# A model that only Blender reads, .blend or .fbx, as one .glb with its pictures inside (main/tools/toGlb.ts).
import bpy


def run(job):
    path = job.files.model[0]
    blend = path.lower().endswith(".blend")
    if blend:
        # its scripts stay asleep: it may be anybody's file
        bpy.ops.wm.open_mainfile(filepath=path, load_ui=False, use_scripts=False)
    elif hasattr(bpy.ops.wm, "fbx_import") and "fbx_import" in dir(bpy.ops.wm):
        bpy.ops.wm.fbx_import(filepath=path)
    else:
        bpy.ops.import_scene.fbx(filepath=path)
    # Of a .blend what a render of its open scene would show, with the modifiers; no lights, no cameras.
    bpy.ops.export_scene.gltf(filepath=job.file("model.glb"), export_format="GLB", export_apply=blend, use_renderable=blend, use_active_scene=blend, export_try_sparse_sk=False)
