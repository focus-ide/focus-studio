# A model that only Blender reads, .blend or .fbx, as one .glb with its pictures inside (main/tools/toGlb.ts). A tool that works in Blender itself takes two things from here:
#   from glb.main import bring, readable
#   with readable(job, "model", "body") as at:       # before anything else: what was in Blender is gone after it
#       things = bring(at(job.files.model[0]))
import contextlib
import os

import bpy


@contextlib.contextmanager
def readable(job, *roles):
    """Files of these roles as they can be put beside each other: a .blend goes through .glb first, so that what is measured is what leaves it, with the modifiers and without
    the helpers, and with the movement that is on it now. The frames keep their numbers: Blender counts them by the rate of the last .blend. at(path) throws when that file did not open."""
    made, rate = {}, None
    try:
        for f in [f for role in roles for f in job.files.get(role) or [] if f.lower().endswith(".blend")]:
            if f not in made:
                to = os.path.join(job.out, f".blend-{len(made)}.glb")
                made[f] = to, None
                try:
                    save(f, to, export_animation_mode="ACTIVE_ACTIONS")
                    rate = bpy.context.scene.render.fps, bpy.context.scene.render.fps_base
                except Exception as e:
                    made[f] = to, e
        if made:
            bpy.ops.wm.read_factory_settings(use_empty=True)
        if rate:
            bpy.context.scene.render.fps, bpy.context.scene.render.fps_base = rate

        def at(f):
            to, wrong = made.get(f, (f, None))
            if wrong:
                raise wrong
            return to
        yield at
    finally:
        for to, _wrong in made.values():
            if os.path.exists(to):
                os.remove(to)


def bring(path):
    """A .glb, .gltf, .fbx, .obj or .stl into the open file; comes back: the objects that came."""
    had = set(bpy.data.objects)
    ext = os.path.splitext(path)[1].lower()
    if ext in (".glb", ".gltf"):
        bpy.ops.import_scene.gltf(filepath=path)
    elif ext == ".fbx":
        bpy.ops.import_scene.fbx(filepath=path)
    elif ext == ".obj":
        bpy.ops.wm.obj_import(filepath=path)
    elif ext == ".stl":
        bpy.ops.wm.stl_import(filepath=path, global_scale=0.001)  # printers read .stl in millimetres
    bpy.context.view_layer.update()
    return [o for o in bpy.data.objects if o not in had]


def save(path, to, **more):
    """What was in Blender is gone after it."""
    blend = path.lower().endswith(".blend")
    if blend:
        # its scripts stay asleep: it may be anybody's file
        bpy.ops.wm.open_mainfile(filepath=path, load_ui=False, use_scripts=False)
    elif "fbx_import" in dir(bpy.ops.wm):
        bpy.ops.wm.fbx_import(filepath=path)
    else:
        bpy.ops.import_scene.fbx(filepath=path)
    # Of a .blend what a render of its open scene would show, with the modifiers; no lights, no cameras.
    bpy.ops.export_scene.gltf(filepath=to, export_format="GLB", export_apply=blend, use_renderable=blend, use_active_scene=blend, export_try_sparse_sk=False, **more)


def run(job):
    save(job.files.model[0], job.file("model.glb"))
