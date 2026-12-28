"""A coloured thing, a black and a white one, a flat one, one far from the middle, an empty file."""
import bpy


def thing(colour, place=(0, 0, 0), size=(1, 1, 1), metal=0.0, rough=0.5):
    def make(kit):
        bpy.ops.mesh.primitive_monkey_add(size=1, location=place)
        o = bpy.context.object
        o.scale = size
        bpy.ops.object.shade_smooth()
        m = bpy.data.materials.new("m")
        m.use_nodes = True
        b = m.node_tree.nodes["Principled BSDF"]
        b.inputs["Base Color"].default_value = (*colour, 1)
        b.inputs["Metallic"].default_value, b.inputs["Roughness"].default_value = metal, rough
        o.data.materials.append(m)
        return save(kit)
    return make


def save(kit):
    path = kit.file("thing.glb")
    bpy.ops.export_scene.gltf(filepath=path, export_format="GLB")
    return [path]


def empty(kit):
    bpy.data.objects.new("nothing", None)
    bpy.context.scene.collection.objects.link(bpy.data.objects["nothing"])
    return save(kit)


def sample(name, make, verdict="clean", finds=None, **settings):
    return {"name": name, "make": make, "set": {"size": 256, **settings}, "expect": {"verdict": verdict, "finds": finds or {}}}


SAMPLES = [
    sample("a red thing", thing((0.6, 0.08, 0.05))),
    sample("a dark one is lit more", thing((0.02, 0.02, 0.025))),
    sample("a white one is lit less", thing((0.9, 0.9, 0.9))),
    sample("bright metal", thing((0.8, 0.8, 0.82), metal=1.0, rough=0.25)),
    sample("a flat one far from the middle, from four sides", thing((0.2, 0.4, 0.7), (40, -30, 12), (3, 1, 0.05)), preset="around", size=256),
    sample("without a ground, wide", thing((0.2, 0.5, 0.3)), ground="transparent", frame="wide", angles=[60]),
    sample("nothing in the file", empty, "fault", {"render": 1}),
]
