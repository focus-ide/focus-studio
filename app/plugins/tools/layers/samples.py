"""A painted box with a pocket in each side, lids of leather: clean, worn where things rub, worn where nothing can; skins that say nothing; hand-overs that lost their shade, their folds or their drawing."""
import json

import bpy
import numpy as np
from mathutils import Matrix

from glbfile import Glb
from pictures import covers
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


def folds(on=True):
    """A relief map: wide folds."""
    y, x = (np.mgrid[0:N, 0:N] + 0.5) / N * 3
    a = 0.45 * np.sin(x * 14) * on
    return np.dstack([a, a * 0, np.sqrt(1 - a * a)]) * 0.5 + 0.5


def skin(o, colour, smooth, metal, relief):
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
    bend = n.new("ShaderNodeNormalMap")
    links.new(picture("relief", relief, True).outputs[0], bend.inputs["Color"])
    links.new(bend.outputs[0], body.inputs["Normal"])
    o.data.materials.append(m)


def threads(harsh=False):
    y, x = np.mgrid[0:N, 0:N]
    return np.random.default_rng(1).choice((-3.9, 9.0), (N, N)) if harsh else np.sin(x * 1.3) * np.sin(y * 1.1)


def model(kit, name, wear=None, flat=False, alike=False, haze=False, shade="there", drawn=1.0, fold=True, glitter=False, two=False):
    rim, mid, slow, leather = places()
    base = np.where(leather[..., None], (0.33, 0.2, 0.13), (0.24, 0.32, 0.36)) * (0.92 + 0.16 * slow[..., None]) * (1 + 0.25 * drawn * threads(glitter)[..., None])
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
    if glitter:
        smooth = smooth * 0 + 0.7 + 0.2 * (slow - 0.5) + 0.05 * leather
    skin(o, np.clip(base, 0, 1), smooth, metal, folds(fold))
    if two:
        lid = o.data.materials[0].copy()
        lid.name = "lid"
        o.data.materials.append(lid)
        for f in o.data.polygons[:2]:
            f.material_index = 1
    to = kit.file(name)
    bpy.ops.export_scene.gltf(filepath=to, export_format="GLB")
    if shade:
        glb = Glb(to)
        hung = glb.picture("shade", png((np.where(mid < 0.2, 0.4, 1.0) if shade == "there" else np.ones((N, N)))[..., None]))
        for m in glb.materials():
            m["occlusionTexture"] = hung
        glb.save(to)
    return to


def guide(kit, *mats):
    rim, mid, _, leather = places()
    curve = np.where(rim < 0.07, 0.85, np.where(mid < 0.2, 0.2, 0.5))[..., None]
    colours = {"Body": [200, 80, 80], "Lid": [80, 120, 230]}
    parts = np.where(leather[..., None], colours["Lid"], colours["Body"]) / 255
    maps = {"Curvature": curve, "AO": np.where(mid < 0.2, 0.4, 1.0)[..., None], "Normal": folds(), "Parts": parts}
    return [*(kit.file(f"box_{m}{k}.png", png(a)) for m in mats or [""] for k, a in maps.items()), kit.file("parts.json", json.dumps({**colours, "*": {"soft": [], "loose": []}}))]


def one(**o):
    return lambda kit: [model(kit, "box.glb", **o), *guide(kit)]


def split(kit):
    """The lids are a material of their own, each material with a set of maps."""
    return ["model=" + model(kit, "box.glb", two=True, drawn=0.3), "was=" + model(kit, "was.glb", two=True), *["baked=" + f for f in guide(kit, "skin_", "lid_")]]


def two(*wear):
    return lambda kit: ["model=" + model(kit, "worn.glb", wear), "before=" + model(kit, "clean.glb"), *guide(kit)]


def after(**now):
    return lambda kit: ["model=" + model(kit, "now.glb", **now), "was=" + model(kit, "was.glb"), *guide(kit)]


def covered(kit):
    """A dull covering on the shiny lids: together they would pass for lively."""
    leather, look = places()[3], np.full((N, N, 3), 64 / 255)
    plan = {"parts": {}, "over": [{"parts": ["Lid"], "on": "dust"}]}
    look[leather & (np.mgrid[0:N, 0:N][1] % 60 < 30)] = np.array(covers(plan)["dust"]) / 255
    return ["model=" + model(kit, "box.glb", flat=True), *["baked=" + f for f in guide(kit)], "plan=" + kit.file("lay.json", json.dumps(plan)), "masks=" + kit.file("masks.png", png(look))]


def drawn(kit):
    """The front of the box as a sketch, much livelier than the model."""
    y, x = np.mgrid[0:300, 0:500]
    on = (np.abs(x - 250) < 200) & (np.abs(y - 150) < 100)
    a = np.where(on, 0.35 + 0.25 * np.sin(x * 0.9) * np.sin(y * 0.8), 0.95)
    return ["model=" + model(kit, "box.glb", drawn=0), "sketch=" + kit.file("sketch.png", png(np.dstack([a, a * 0.9, a * 0.8]))), *guide(kit)]


def sample(name, make, verdict="clean", finds=None, **settings):
    return {"name": name, "make": make, "set": {"size": 200, "views": ["quarter", "left"], "close": 1, "far": 96, "sketch": False, "poorer": False, **settings}, "expect": {"verdict": verdict, "finds": finds or {}}}


CLEAN = {"hollow": False, "rim": False, "much": False}
SAMPLES = [
    sample("two clean materials", one(), **CLEAN),
    sample("no shade in the file", one(shade=None), "fault", {"shade": 1}, **CLEAN),
    sample("a shade that is all white", one(shade="blank"), "fault", {"shade": 1}, **CLEAN),
    sample("the folds were lost under the grain", one(fold=False), "fault", {"relief": 1}, **CLEAN),
    sample("as it was before", after(), poorer=True, **CLEAN),
    sample("the drawing was nearly wiped off", after(drawn=0.3), "look", {"poorer": 2}, poorer=True, **CLEAN),
    sample("two materials, each with maps of its own, and most of the drawing gone", split, "look", {"poorer": 2}, poorer=True, **CLEAN),
    sample("a covering is counted by itself", covered, "look", {"flat": 3}, **CLEAN),
    sample("a sketch that shows much more", drawn, "look", {"sketch": True}, sketch=True, **CLEAN),
    sample("black and white grains of one point, and glossy", one(glitter=True), "look", {"shimmer": 1}, extreme=False, **CLEAN),
    sample("one smoothness for all, without life", one(flat=True, alike=True), "look", {"flat": 2, "alike": 1}, **CLEAN),
    sample("a haze of metal", one(haze=True), "look", {"haze": 1}, **CLEAN),
    sample("worn here and there along the edges", two("edges")),
    sample("bare metal in the pockets", two("edges", "pockets"), "fault", {"hollow": 1}),
    sample("the same rim along every edge", two("everywhere"), "look", {"rim": 1}),
]
