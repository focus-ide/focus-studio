"""A painted box with a pocket in each side, lids of leather: clean, worn where things rub, worn where nothing can; and skins that say nothing."""
import json

import bpy
import numpy as np
from mathutils import Matrix

from plain import png

N = 384


def box():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.mesh.primitive_cube_add(size=1)
    o = bpy.context.object
    o.data.transform(Matrix.Diagonal((0.4, 0.3, 0.2, 1)))
    uv = o.data.uv_layers.active.uv
    for i, f in enumerate(o.data.polygons):
        for k, l in enumerate(f.loop_indices):
            x, y = ((0, 0), (1, 0), (1, 1), (0, 1))[k]
            uv[l].vector = ((i % 3 + 0.05 + 0.9 * x) / 3, (i // 3 + 0.05 + 0.9 * y) / 3)
    return o


def places():
    """Of each point of the map: how far from the border of its side, how far from the middle, a slow noise."""
    y, x = (np.mgrid[0:N, 0:N] + 0.5) / N * 3
    u, v = (x % 1 - 0.05) / 0.9, (y % 1 - 0.05) / 0.9
    rim, mid = np.minimum(np.minimum(u, 1 - u), np.minimum(v, 1 - v)), np.hypot(u - 0.5, v - 0.5)
    slow = 0.5 + 0.5 * np.sin(x * 23 + 3 * np.sin(y * 17)) * np.sin(y * 19 + 2)
    return rim, mid, slow, (y < 1) & (x < 2)          # the last: the two sides of leather


def skin(o, colour, smooth, metal):
    m = bpy.data.materials.new("skin")
    m.use_nodes = True
    n, links = m.node_tree.nodes, m.node_tree.links
    body = n["Principled BSDF"]
    def picture(name, a, data):
        im = bpy.data.images.new(name, N, N, is_data=data)
        im.pixels.foreach_set(np.dstack([a, np.ones((N, N))]).astype(np.float32).ravel())
        im.pack()
        t = n.new("ShaderNodeTexImage")
        t.image = im
        return t
    links.new(picture("colour", colour, False).outputs[0], body.inputs["Base Color"])
    part = n.new("ShaderNodeSeparateColor")
    links.new(picture("orm", np.dstack([np.ones((N, N)), 1 - smooth, metal]), True).outputs[0], part.inputs[0])
    links.new(part.outputs["Green"], body.inputs["Roughness"])
    links.new(part.outputs["Blue"], body.inputs["Metallic"])
    o.data.materials.append(m)


def model(kit, name, wear=None, flat=False, alike=False, haze=False):
    rim, mid, slow, leather = places()
    base = np.where(leather[..., None], (0.33, 0.2, 0.13), (0.24, 0.32, 0.36)) * (0.92 + 0.16 * slow[..., None])
    smooth = np.where(leather, 0.5, 0.5 if alike else 0.3) + (0 if flat else 0.1 * (slow - 0.5))
    metal = np.full((N, N), 0.4 if haze else 0.0)
    if wear:
        rub = np.zeros((N, N), bool)
        if "edges" in wear:
            rub |= (rim < 0.05) & (slow > 0.62)
        if "everywhere" in wear:
            rub |= rim < 0.07
        if "pockets" in wear:
            rub |= (mid < 0.2) & (slow > 0.3)
        base, smooth, metal = np.where(rub[..., None], (0.75, 0.74, 0.72), base), np.where(rub, 0.65, smooth), np.where(rub & ~leather, 1.0, metal)
    o = box()
    skin(o, base, smooth, metal)
    to = kit.file(name)
    bpy.ops.export_scene.gltf(filepath=to, export_format="GLB")
    return to


def guide(kit):
    rim, mid, _, leather = places()
    curve = np.where(rim < 0.07, 0.85, np.where(mid < 0.2, 0.2, 0.5))[..., None]
    colours = {"Body": [200, 80, 80], "Lid": [80, 120, 230]}
    parts = np.where(leather[..., None], colours["Lid"], colours["Body"]) / 255
    return [kit.file("box_Curvature.png", png(curve)), kit.file("box_AO.png", png(np.where(mid < 0.2, 0.4, 1.0)[..., None])), kit.file("box_Parts.png", png(parts)), kit.file("parts.json", json.dumps(colours))]


def one(**o):
    return lambda kit: [model(kit, "box.glb", **o), *guide(kit)]


def two(*wear):
    return lambda kit: ["model=" + model(kit, "worn.glb", wear), "before=" + model(kit, "clean.glb"), *guide(kit)]


def sample(name, make, verdict="clean", finds=None, **settings):
    return {"name": name, "make": make, "set": {"size": 200, "views": ["quarter", "left"], "close": 1, **settings}, "expect": {"verdict": verdict, "finds": finds or {}}}


CLEAN = {"hollow": False, "rim": False, "much": False}
SAMPLES = [
    sample("two clean materials", one(), **CLEAN),
    sample("one smoothness for all, without life", one(flat=True, alike=True), "look", {"flat": 2, "alike": 1}, **CLEAN),
    sample("a haze of metal", one(haze=True), "look", {"haze": 1}, **CLEAN),
    sample("worn here and there along the edges", two("edges")),
    sample("bare metal in the pockets", two("edges", "pockets"), "fault", {"hollow": 1}),
    sample("the same rim along every edge", two("everywhere"), "look", {"rim": 1}),
]
