# Files that only Blender makes and reads: a post of 1.8 m, painted, with a camera and a hidden helper that must not be seen.
import bpy


def post(kit):
    bpy.ops.mesh.primitive_cube_add(size=1, location=(0, 0, 0.9))
    it = bpy.context.object
    it.scale = (0.5, 0.3, 1.8)
    paint = bpy.data.materials.new("paint")
    paint.use_nodes = True
    paint.node_tree.nodes["Principled BSDF"].inputs["Base Color"].default_value = (0.8, 0.25, 0.1, 1)
    it.data.materials.append(paint)
    bpy.ops.object.camera_add(location=(30, 0, 0))
    bpy.ops.mesh.primitive_cube_add(size=1, location=(40, 0, 0))
    bpy.context.object.hide_render = True
    return it


def blend(kit):
    post(kit)
    to = kit.file("post.blend")
    bpy.ops.wm.save_as_mainfile(filepath=to)
    return [to]


def fbx(kit):
    it = post(kit)
    to = kit.file("post.fbx")
    bpy.ops.object.select_all(action="DESELECT")
    it.select_set(True)
    bpy.ops.export_scene.fbx(filepath=to, use_selection=True)
    return [to]


SAMPLES = [
    {"name": "blend: only what a render shows", "make": blend, "set": {"preset": "quick"}, "expect": {"verdict": "clean"}},
    {"name": "fbx of Blender itself", "make": fbx, "set": {"preset": "quick"}, "expect": {"verdict": "clean"}},
]
