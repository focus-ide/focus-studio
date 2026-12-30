"""A box with rounded edges, a knob and a pit on it, and the plain box that is to look like it; then what goes wrong with such pairs."""
import json
import math

import bpy
import bmesh
import numpy as np


def fresh():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def heavy_box(name="Box", at=(0, 0, 0), relief=1, size=(0.4, 0.3, 0.2), knob=(0, 0)):
    """Dense, its edges round; on top a round knob, in front a pit."""
    bpy.ops.mesh.primitive_cube_add(size=1, location=(0, 0, 0))
    o = bpy.context.object
    o.name = o.data.name = name
    o.data.transform(__import__("mathutils").Matrix.Diagonal((*size, 1)))
    b = bmesh.new()
    b.from_mesh(o.data)
    bmesh.ops.subdivide_edges(b, edges=b.edges, cuts=110, use_grid_fill=True)
    b.to_mesh(o.data)
    p = np.empty(len(o.data.vertices) * 3)
    o.data.vertices.foreach_get("co", p)
    p = p.reshape(-1, 3)
    half, r = np.array(size) / 2, 0.012
    core = np.clip(p, -(half - r), half - r)
    d = p - core
    long = np.linalg.norm(d, axis=1, keepdims=True)
    p = np.where(long > 1e-9, core + d / np.maximum(long, 1e-9) * r, p)
    soft = lambda x, a, b: (lambda t: t * t * (3 - 2 * t))(np.clip((b - x) / (b - a), 0, 1))
    top, front = p[:, 2] > half[2] - 1e-6, p[:, 1] < -half[1] + 1e-6
    p[top, 2] += relief * 0.008 * soft(np.hypot(p[top, 0] - knob[0], p[top, 1] - knob[1]), 0.035, 0.055)
    p[front, 1] += relief * 0.008 * soft(np.hypot(p[front, 0], p[front, 2]), 0.03, 0.05)
    o.data.vertices.foreach_set("co", p.ravel())
    o.data.shade_smooth()
    o.location = at
    return o


def light_box(name="Box", at=(0, 0, 0), size=(0.4, 0.3, 0.2), uv="cut", smooth=False):
    bpy.ops.mesh.primitive_cube_add(size=1, location=(0, 0, 0))
    o = bpy.context.object
    o.name = o.data.name = name
    o.data.transform(__import__("mathutils").Matrix.Diagonal((*size, 1)))
    o.location = at
    if smooth:
        o.data.shade_smooth()
    if uv == "none":
        o.data.uv_layers.remove(o.data.uv_layers[0])
    elif uv == "cut":
        lay(o)
    return o


def lay(o, part=(0, 0, 1)):
    """Each face of the box a square of its own, with room between; part: the corner and the size of its share of the map."""
    uv = o.data.uv_layers.active.uv
    for i, f in enumerate(o.data.polygons):
        for k, l in enumerate(f.loop_indices):
            x, y = ((0, 0), (1, 0), (1, 1), (0, 1))[k]
            u, v = (i % 3 + 0.08 + 0.84 * x) / 3, (i // 3 + 0.08 + 0.84 * y) / 3
            uv[l].vector = (part[0] + u * part[2], part[1] + v * part[2])


def glb(kit, name, objects):
    bpy.ops.object.select_all(action="DESELECT")
    for o in objects:
        o.select_set(True)
    to = kit.file(name)
    bpy.ops.export_scene.gltf(filepath=to, export_format="GLB", use_selection=True)
    return to


def blend(kit, name):
    to = kit.file(name)
    bpy.ops.wm.save_as_mainfile(filepath=to)
    return to


def pair(high="glb", **low):
    def make(kit):
        a = glb(kit, "light.glb", [light_box(**low)])
        fresh()
        o = heavy_box()
        if high == "blend":
            o.modifiers.new("finer", "SUBSURF").render_levels = 1
            o.modifiers["finer"].levels = 0
            return [a, blend(kit, "heavy.blend")]
        return [a, glb(kit, "heavy.glb", [o])]
    return make


def corner(kit):
    """A high knob beside the corner: there averaged rays lean most."""
    a = glb(kit, "light.glb", [light_box()])
    fresh()
    return [a, glb(kit, "heavy.glb", [heavy_box(relief=2.5, knob=(0.12, 0.075))])]


def neighbours(named):
    """Two boxes with a gap narrower than their relief is high: taken together, one leaves its print on the other."""
    def make(kit):
        x, y = light_box("Left"), light_box("Right", (0.404, 0, 0))
        lay(x, (0, 0, 0.5))
        lay(y, (0.5, 0.5, 0.5))
        a = glb(kit, "light.glb", [x, y])
        fresh()
        return [a, glb(kit, "heavy.glb", [heavy_box("Left" if named else "one"), heavy_box("Right" if named else "two", (0.404, 0, 0))])]
    return make


def one_mesh(kit):
    x, y = light_box("Left"), light_box("Right", (0.404, 0, 0))
    lay(x, (0, 0, 0.5))
    lay(y, (0.5, 0.5, 0.5))
    x.select_set(True), y.select_set(True)
    bpy.context.view_layer.objects.active = x
    bpy.ops.object.join()
    a = glb(kit, "light.glb", [x])
    fresh()
    return [a, glb(kit, "heavy.glb", [heavy_box("one"), heavy_box("two", (0.404, 0, 0))])]


def half_there(kit):
    """The heavy one lacks a side."""
    a = glb(kit, "light.glb", [light_box()])
    fresh()
    o = heavy_box()
    b = bmesh.new()
    b.from_mesh(o.data)
    bmesh.ops.delete(b, geom=[f for f in b.faces if f.calc_center_median().x > 0.18], context="FACES")
    b.to_mesh(o.data)
    return [a, glb(kit, "heavy.glb", [o])]


def other_shape(kit):
    a = glb(kit, "light.glb", [light_box()])
    fresh()
    bpy.ops.mesh.primitive_uv_sphere_add(segments=96, ring_count=48, radius=0.2)
    bpy.context.object.scale = (1, 0.8, 0.6)
    bpy.ops.object.shade_smooth()
    return [a, glb(kit, "heavy.glb", [bpy.context.object])]


def misnamed(kit):
    x, y = light_box("Left"), light_box("Rihgt", (0.45, 0, 0))
    lay(x, (0, 0, 0.5))
    lay(y, (0.5, 0.5, 0.5))
    a = glb(kit, "light.glb", [x, y])
    fresh()
    return [a, glb(kit, "heavy.glb", [heavy_box("Left"), heavy_box("Right", (0.45, 0, 0))])]


def cloth(kit):
    """A cloth eight millimetres thick in shallow waves: thinner than the edges are wide."""
    a = glb(kit, "light.glb", [light_box("Cloth", size=(0.4, 0.3, 0.01))])
    fresh()
    bpy.ops.mesh.primitive_grid_add(x_subdivisions=200, y_subdivisions=150, size=1)
    o = bpy.context.object
    o.name = o.data.name = "Cloth"
    for v in o.data.vertices:
        x, y = v.co.x * 0.4, v.co.y * 0.3
        v.co = x, y, 0.0015 * math.sin(x * 90) * math.cos(y * 25)
    o.data.shade_smooth()
    o.modifiers.new("thick", "SOLIDIFY").thickness, o.modifiers["thick"].offset = 0.008, 0
    return [a, blend(kit, "heavy.blend")]


def lid(kit):
    """A lid that lies on a box and comes off."""
    x, y = light_box("Box"), light_box("Lid", (0, 0, 0.14), (0.3, 0.2, 0.08))
    lay(x, (0, 0, 0.5))
    lay(y, (0.5, 0.5, 0.5))
    a = glb(kit, "light.glb", [x, y])
    fresh()
    return [a, glb(kit, "heavy.glb", [heavy_box("Box", relief=0), heavy_box("Lid", (0, 0, 0.14), relief=0, size=(0.3, 0.2, 0.08))])]


def planned(make, *parts):
    return lambda kit: [*make(kit), kit.file("plan.json", json.dumps({"parts": parts}))]


def sample(name, make, verdict="clean", finds=None, **settings):
    return {"name": name, "make": make, "set": {"size": 512, "padding": 4, **settings}, "expect": {"verdict": verdict, "finds": finds or {}}}


SAMPLES = [
    sample("a knob and a pit on a plain box", pair()),
    sample("the heavy one as .blend with a modifier, green down, sixteen bits", pair("blend"), green="down", bits="16"),
    sample("one smooth skin over the corners, cut nowhere else", pair(smooth=True)),
    sample("a high knob beside the corner stands upright", corner, relief={"angle": 20, "least": 2}, apart=False),
    sample("no layout", pair(uv="none"), "fault", {"uv": 1}),
    sample("hard edges inside a piece of the layout", pair(uv="cube"), "fault", {"edges": 1}),
    sample("two boxes close to each other, by their names", neighbours(True)),
    sample("two boxes close to each other, without names", neighbours(False)),
    sample("... and as one mesh", one_mesh),
    sample("a side is missing", half_there, "fault", {"missed": 1, "relief": 1}),
    sample("quite another shape", other_shape, "look", {"apart": 1}, missed=False, relief=False, turned=False),
    sample("a name written wrong", misnamed, "look", {"partners": 2}),
    sample("a thin cloth that the plan calls soft", planned(cloth, {"name": "Cloth", "soft": True}), size=1024, padding=8, edge=4, missed=False),
    sample("a lid that the plan calls loose", planned(lid, {"name": "Box"}, {"name": "Lid", "loose": True})),
    sample("... on one skin with its box, all taken together", planned(lid, {"name": "Lid", "loose": True}), pairs="all", relief=False, apart=False),
    sample("a part that only the plan knows", planned(pair(), {"name": "Box"}, {"name": "Hood", "soft": True, "loose": True}), "look", {"plan": 1}),
]
