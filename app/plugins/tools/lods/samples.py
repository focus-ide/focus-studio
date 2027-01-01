# A file that only Blender makes: a ball with twice the triangles it needs, as .fbx and as .blend with a modifier.
import bpy


def ball(kit, name):
    bpy.ops.mesh.primitive_uv_sphere_add(segments=64, ring_count=32)
    bpy.ops.object.shade_smooth()
    bpy.context.object.modifiers.new("finer", "SUBSURF").render_levels = 1
    return kit.file(name)


def fbx(kit):
    to = ball(kit, "ball.fbx")
    bpy.ops.export_scene.fbx(filepath=to)
    return [to]


def blend(kit):
    to = ball(kit, "ball.blend")
    bpy.ops.wm.save_as_mainfile(filepath=to)
    return [to]


SET = {"sizes": [160], "reduction": {"least": 30}}
SAMPLES = [
    {"name": "fbx of Blender itself", "make": fbx, "set": SET, "expect": {"verdict": "clean"}},
    {"name": "blend with a modifier", "make": blend, "set": SET, "expect": {"verdict": "clean"}},
]
