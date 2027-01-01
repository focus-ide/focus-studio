"""A bag, a pipe and a ring with maps as they come from bake, and a woven and a striped picture; then what goes wrong with such plans."""
import json
import math

import bpy
import numpy as np
from mathutils import Matrix

from plain import png

N, SIDE = 256, 1024
STUFFS = {"weave": {"wide": 100, "count": 10, "cut": 1}, "bars": {"wide": 60, "count": 0, "cut": 1}}


def weave():
    y, x = (np.mgrid[0:N, 0:N] + 0.5) / N * 10
    up = (np.floor(x) + np.floor(y)) % 2 == 0
    a = 0.35 + 0.4 * np.where(up, np.sin(np.pi * (x % 1)), np.sin(np.pi * (y % 1)))
    return np.clip(a[..., None] * [1, 0.9, 0.7], 0, 1)


def bars():
    x = (np.arange(N) + 0.5) / N
    a = 0.5 + 0.2 * np.sin(2 * np.pi * 7 * x) + 0.1 * np.sin(2 * np.pi * 17 * x + 1)
    return np.clip(np.repeat(a[None], N, 0)[..., None] * [0.9, 0.6, 0.4], 0, 1)


def into(o, x, y, w, h):
    """Its layout into a share of the map."""
    uv = o.data.uv_layers.active.uv
    a = np.array([l.vector[:] for l in uv])
    a = (a - a.min(0)) / np.maximum(np.ptp(a, axis=0), 1e-9) * [w, h] + [x, y]
    for l, v in zip(uv, a):
        l.vector = v


def things(ring=False):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.mesh.primitive_cube_add(size=1)
    bag = bpy.context.object
    bag.data.transform(Matrix.Diagonal((0.08, 0.06, 0.1, 1)))
    into(bag, 0.02, 0.02, 0.6, 0.45)
    bpy.ops.mesh.primitive_cylinder_add(vertices=24, radius=0.02, depth=0.12, end_fill_type="NOTHING", location=(0.09, 0, 0), rotation=(0, 0.5, 0))
    pipe = bpy.context.object
    into(pipe, 0.02, 0.52, 0.5, 0.45)
    bag.name, pipe.name = "Bag", "Pipe"
    out = [bag, pipe]
    if ring:
        bpy.ops.mesh.primitive_torus_add(major_radius=0.03, minor_radius=0.006, location=(0, 0, 0.09))
        bpy.context.object.name = "Ring"
        into(bpy.context.object, 0.6, 0.52, 0.35, 0.45)
        out.append(bpy.context.object)
    m = bpy.data.materials.new("skin")
    for o in out:
        o.data.materials.clear()
        o.data.materials.append(m)
    return out


def make(parts, over=(), places=(), ring=False, soft=(), two=False, more=(), drawn=True):
    def out(kit):
        all_ = things(ring)
        if two:
            all_[1].data.materials[0] = bpy.data.materials.new("glass")
        model = kit.file("bag.glb")
        bpy.ops.export_scene.gltf(filepath=model, export_format="GLB")
        y, x = (np.mgrid[0:SIDE, 0:SIDE] + 0.5) / SIDE
        dent = 0.3 * np.sin(x * 60) * np.sin(y * 40)
        n = np.dstack([dent, dent * 0.5, np.sqrt(1 - 1.25 * dent ** 2)]) * 0.5 + 0.5
        files = ["baked=" + kit.file("bag_Normal.png", png(n)), "baked=" + kit.file("bag_AO.png", png((0.75 + 0.25 * np.cos(x * 30))[..., None])), "baked=" + kit.file("bag_Curvature.png", png((0.5 + 0.4 * np.sin(x * 25))[..., None])),
                 "baked=" + kit.file("parts.json", json.dumps({"Bag": [200, 80, 80], "Pipe": [80, 80, 200], "*": {"soft": list(soft), "loose": []}}))]
        files += ["picture=" + kit.file(f"{k}.png", png(f())) for k, f in (("weave", weave), ("bars", bars)) if drawn]
        files.append("list=" + kit.file("swatch.json", json.dumps({k: {**v, **dict(more).get(k, {})} for k, v in STUFFS.items()})))
        if not drawn:
            files.append("list=" + kit.file("stuffs.json", json.dumps([{"id": "enamel", "parts": ["Bag", "Pipe"], "picture": False, "shine": [0.6, 0.7]}])))
        return ["model=" + model, "plan=" + kit.file("lay.json", json.dumps({"parts": parts, "over": list(over), "places": list(places)})), *files]
    return out


def sample(title, make, verdict="clean", finds=None, wrong=None, **settings):
    return {"name": title, "make": make, "set": settings, "expect": {"wrong": wrong} if wrong else {"verdict": verdict, "finds": finds or {}}}


BAG, PIPE = {"on": "weave", "tint": [180, 150, 120]}, {"on": "bars", "along": [math.sin(0.5), math.cos(0.5), 0]}
BOTH = {"Bag": BAG, "Pipe": PIPE}
SAMPLES = [
    sample("a woven bag and a striped pipe that stands aslant", make(BOTH)),
    sample("bars over the weave from a height on, a mark on one place, even metal, the shade in the colour",
           make({"Bag": {**BAG, "mix": ["bars"], "vary": 0.1}, "Pipe": {**PIPE, "colour": "flat", "tint": [150, 150, 150], "metal": 1, "height": "none"}},
                [{"parts": ["Bag"], "on": "bars", "where": {"up": [10, 30], "ragged": "weave"}}, {"parts": ["Pipe"], "on": "weave", "where": {"edges": [0.2, 0.6]}}], [{"part": "Bag", "on": "weave", "at": [0, 0, 30], "wide": 20, "turn": 30}]), shade="colour"),
    sample("glass has maps of its own", make({"Bag": BAG, "Pipe": {**PIPE, "clear": 0.7, "glow": [20, 60, 90]}}, two=True), name="thing"),
    sample("glass in one material with the rest", make({"Bag": BAG, "Pipe": {**PIPE, "clear": 0.7}}), "fault", {"mixed": 1}),
    sample("even coats only, no picture at all", make({"Bag": {"on": "enamel", "tint": [200, 30, 30]}, "Pipe": {"on": "enamel", "tint": [230, 230, 220]}}, drawn=False)),
    sample("a part was forgotten", make({"Bag": BAG}), "fault", {"bare": 1}),
    sample("a part that is not there", make({**BOTH, "Strap": BAG}), "fault", {"names": 1}),
    sample("threads finer than the map", make({"Bag": {**BAG, "wide": 10}, "Pipe": PIPE}), "fault", {"fine": 1, "repeat": 1}),
    sample("a picture much too wide", make({"Bag": BAG, "Pipe": {**PIPE, "wide": 900}}), "look", {"soft": 1}),
    sample("edges asked for on something soft", make(BOTH, [{"parts": ["Bag"], "on": "bars", "where": {"edges": [0.2, 0.6]}}], soft=["Bag"]), "look", {"rims": 1}),
    sample("one axis for a ring", make({**BOTH, "Ring": {"on": "bars", "along": [1, 0, 0]}}, ring=True), "look", {"across": 1}),
    sample("... and lengthwise", make({**BOTH, "Ring": {"on": "bars", "along": "strip"}}, ring=True)),
    sample("a word nobody knows", make({"Bag": {**BAG, "colr": 1}, "Pipe": PIPE}), wrong='there is no "colr"'),
    sample("no width anywhere", make(BOTH, more={"weave": {"wide": 0}}), wrong="how many millimetres"),
]
