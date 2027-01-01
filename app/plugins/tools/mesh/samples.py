# Models with a known fault put into them, and good ones that look like a fault and must pass. Made in Blender, saved as .glb.
import bmesh
import bpy
from mathutils import Vector


def mesh(name, bm, at=(0, 0, 0)):
    bmesh.ops.translate(bm, verts=bm.verts, vec=Vector(at))
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    o = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(o)
    return o


def box(size=(1, 1, 1), cuts=3):
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    if cuts:
        bmesh.ops.subdivide_edges(bm, edges=bm.edges[:], cuts=cuts, use_grid_fill=True)
    for v in bm.verts:
        v.co = Vector(c * s for c, s in zip(v.co, size))
    return bm


def ball(r=0.5, seg=48, ring=24):
    bm = bmesh.new()
    bmesh.ops.create_uvsphere(bm, u_segments=seg, v_segments=ring, radius=r)
    return bm


def sheet(size=1.0, cuts=12):
    bm = bmesh.new()
    bmesh.ops.create_grid(bm, x_segments=cuts, y_segments=cuts, size=size / 2)
    return bm


def tube(r=0.1, depth=0.6, seg=32):
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=False, segments=seg, radius1=r, radius2=r, depth=depth)
    return bm


def nearest_face(bm, p):
    return min(bm.faces, key=lambda f: (f.calc_center_median() - Vector(p)).length)


def punch(bm, p):
    bmesh.ops.delete(bm, geom=[nearest_face(bm, p)], context="FACES_ONLY")
    return bm


def save(kit, objs, name="model.glb"):
    for o in bpy.context.scene.objects:
        o.select_set(o in objs)
    path = kit.file(name)
    bpy.ops.export_scene.gltf(filepath=path, export_format="GLB", use_selection=True, export_all_influences=True)
    return path


def one(*parts):
    """A sample of one model: the parts are made, all saved into model.glb."""
    def make(kit):
        objs = [p() for p in parts]
        return [save(kit, objs)]
    return make


def with_body(model, body):
    def make(kit):
        m = [p() for p in model]
        b = [p() for p in body]
        return [save(kit, m, "model.glb"), save(kit, b, "body.glb")]
    return make


# ---------- the faults ----------

def turned_patch():
    bm = ball()
    f = nearest_face(bm, (0, -0.5, 0.1))
    near = [x for x in bm.faces if (x.calc_center_median() - f.calc_center_median()).length < 0.08]
    bmesh.ops.reverse_faces(bm, faces=near)
    return mesh("ball", bm)


def inward_normals():
    """The top looks up, but its normals for light look down."""
    o = mesh("box", box(cuts=2))
    me = o.data
    normals = [None] * len(me.loops)
    for p in me.polygons:
        n = (0.0, 0.0, -1.0) if p.normal.z > 0.9 else tuple(p.normal)
        for li in p.loop_indices:
            normals[li] = n
    me.normals_split_custom_set(normals)
    return o


def pulled():
    bm = box(cuts=3)
    top = max(bm.verts, key=lambda v: (v.co.z, -abs(v.co.x) - abs(v.co.y)))
    top.co.z = -0.8
    return mesh("box", bm)


def sliver():
    bm = box(cuts=1)
    e = next(e for e in bm.edges if all(v.co.z > 0.49 for v in e.verts))
    a, b = e.verts
    m = bm.verts.new((a.co + b.co) / 2)
    bm.faces.new((a, m, b))
    return mesh("box", bm)


def fin():
    bm = box(cuts=0)
    e = next(e for e in bm.edges if all(v.co.z > 0.49 for v in e.verts) and all(abs(v.co.y) > 0.49 for v in e.verts) and e.verts[0].co.y > 0)
    a, b = e.verts
    c, d = bm.verts.new(b.co + Vector((0, 0.5, 0.3))), bm.verts.new(a.co + Vector((0, 0.5, 0.3)))
    bm.faces.new((a, b, c, d))
    return mesh("box", bm)


def cracked():
    bm = box(cuts=5)
    line = [e for e in bm.edges if all(abs(v.co.x) < 1e-4 and v.co.y < -0.49 for v in e.verts)]
    bmesh.ops.split_edges(bm, edges=line)
    for v in bm.verts:
        if abs(v.co.x) < 1e-4 and v.co.y < -0.49 and v.link_faces and all(f.calc_center_median().x < 0 for f in v.link_faces):
            v.co.x -= 0.0005
    return mesh("box", bm)


def skinned(order=("root", "spine", "head"), stray=False, none=False, far=False, five=False):
    arm = bpy.data.armatures.new("rig")
    rig = bpy.data.objects.new("rig", arm)
    bpy.context.scene.collection.objects.link(rig)
    bpy.context.view_layer.objects.active = rig
    bpy.ops.object.mode_set(mode="EDIT")
    spans = {"root": (0, 0.3), "spine": (0.3, 1.0), "head": (1.0, 1.4), "hand": (0.6, 0.7), "foot": (0.0, 0.1)}
    names = list(order) + (["hand", "foot"] if five else [])
    made = {}
    for n in names:
        b = arm.edit_bones.new(n)
        b.head, b.tail = (0, 0, spans[n][0]), (0, 0, spans[n][1])
        if n != names[0]:
            b.parent = made.get("spine" if n in ("head", "hand", "foot") else "root") or made[names[0]]
        made[n] = b
    bpy.ops.object.mode_set(mode="OBJECT")
    bm = box((0.2, 0.2, 1.4), cuts=6)
    bmesh.ops.translate(bm, verts=bm.verts, vec=Vector((0, 0, 0.7)))
    o = mesh("body", bm)
    groups = {n: o.vertex_groups.new(name=n) for n in names}
    for v in o.data.vertices:
        z = v.co.z
        if none and z > 1.3:
            continue
        own = "root" if z < 0.3 else "spine" if z < 1.0 else "head"
        groups[own].add([v.index], 1.0, "REPLACE")
        if far and z > 1.35:
            groups[own].add([v.index], 0.5, "REPLACE")
            groups["root"].add([v.index], 0.5, "REPLACE")
        if five and 0.6 < z < 0.7:
            for n in names:
                groups[n].add([v.index], 0.2, "REPLACE")
    if stray:
        g = o.vertex_groups.new(name="extra_group")
        g.add([0], 0.5, "REPLACE")
    o.parent = rig
    o.modifiers.new("rig", "ARMATURE").object = rig
    return [rig, o]


def skin_sample(**k):
    def make(kit):
        return [save(kit, skinned(**k))]
    return make


def not_a_model(kit):
    return [kit.file("model.glb", b"this is not a model")]


def no_mesh(kit):
    e = bpy.data.objects.new("empty", None)
    bpy.context.scene.collection.objects.link(e)
    return [save(kit, [e])]


# ---------- cases the review brought ----------

def triangle(name, pts):
    """One face as it is: glTF keeps Y up, these points are in Blender's Z-up metres."""
    bm = bmesh.new()
    bm.faces.new([bm.verts.new(p) for p in pts])
    return mesh(name, bm)


def tilted(deg):
    import math
    bm = sheet(1.0, cuts=5)
    a = math.radians(deg)
    for v in bm.verts:
        y, z = v.co.y, v.co.z
        v.co.y, v.co.z = y * math.cos(a) - z * math.sin(a), y * math.sin(a) + z * math.cos(a)
    return bm


def corner_cubes():
    """Two closed cubes in one object that touch by one corner only."""
    bm = box((0.5, 0.5, 0.5), cuts=1)
    bmesh.ops.translate(bm, verts=bm.verts, vec=Vector((-0.25, -0.25, -0.25)))
    other = box((0.5, 0.5, 0.5), cuts=1)
    bmesh.ops.translate(other, verts=other.verts, vec=Vector((0.25, 0.25, 0.25)))
    me = bpy.data.meshes.new("tmp")
    other.to_mesh(me)
    other.free()
    bm.from_mesh(me)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-6)
    return mesh("cubes", bm)


def two_holes_at_a_corner():
    """A closed box with two squares cut out of its top, the squares touching at one point."""
    bm = box(cuts=9)
    top = [f for f in bm.faces if f.normal.z > 0.9]
    a = min(top, key=lambda f: (f.calc_center_median() - Vector((-0.05, -0.05, 0.5))).length)
    b = min(top, key=lambda f: (f.calc_center_median() - Vector((0.05, 0.05, 0.5))).length)
    bmesh.ops.delete(bm, geom=[a, b], context="FACES_ONLY")
    return mesh("box", bm)


def hole_under_a_box():
    """A hole in the top of a box, a smaller box standing over it: nobody sees the hole."""
    bm = box(cuts=9)
    f = min((f for f in bm.faces if f.normal.z > 0.9), key=lambda f: f.calc_center_median().length)
    bmesh.ops.delete(bm, geom=[f], context="FACES_ONLY")
    return [mesh("box", bm), mesh("lid", box((0.2, 0.2, 0.1), cuts=1), (0, 0, 0.55))]


def layer_behind_a_wall():
    """A small sheet 0.3 mm behind the front of a box, inside it, away from the middle of the wall."""
    bm = sheet(0.2, cuts=1)
    for v in bm.verts:
        v.co.x, v.co.y, v.co.z = v.co.x + 0.25, -0.4997, v.co.y + 0.2
    return [mesh("box", box(cuts=0)), mesh("sheet", bm)]


def patch_on_a_corner():
    """A patch lying flat on the top of a box, one of its points welded to the box's corner."""
    bm = box(cuts=0)
    c = next(v for v in bm.verts if v.co.x < -0.49 and v.co.y < -0.49 and v.co.z > 0.49)
    b1, b2 = bm.verts.new((-0.2, -0.5, 0.5)), bm.verts.new((-0.5, -0.2, 0.5))
    bm.faces.new((c, b1, b2))
    return mesh("box", bm)


def splinters(height, n=9, length=0.009):
    """A strip of thin triangles standing on the top of a box, their normals for light turned against their faces."""
    me = bpy.data.meshes.new("splinters")
    pts = [(-0.2 + k * length, -0.2, 0.5) for k in range(n + 1)] + [(-0.2 + (k + 0.5) * length, -0.2, 0.5 + height) for k in range(n)]
    tris = [(k, k + 1, n + 1 + k) for k in range(n)] + [(n + 1 + k, k + 1, n + 2 + k) for k in range(n - 1)]
    me.from_pydata(pts, [], tris)
    me.update()
    me.normals_split_custom_set([tuple(-p.normal) for p in me.polygons for _l in p.loop_indices])
    o = bpy.data.objects.new("splinters", me)
    bpy.context.scene.collection.objects.link(o)
    return [mesh("box", box(cuts=2)), o]


def decal(side, over=0.0002, narrow=None):
    """A one-sided square (or a strip narrow wide) lying over the top of a box."""
    bm = sheet(side, cuts=2)
    if narrow:
        for v in bm.verts:
            v.co.y *= narrow / side
    return [mesh("box", box(cuts=2)), mesh("decal", bm, (0.1, 0.1, 0.5 + over))]


def stuck_in():
    """Parts put together: an arm and a peg pushed into a body, as kits are made."""
    return [mesh("body", box((0.6, 0.4, 1.0), cuts=2)), mesh("arm", box((0.5, 0.12, 0.12), cuts=1), (0.4, 0, 0.2)), mesh("peg", box((0.1, 0.1, 0.3), cuts=0), (0, 0, 0.55))]


def in_stl(kit):
    """A punched ball saved as .stl, 50 mm across as a printer reads it."""
    o = mesh("ball", punch(ball(), (0, -0.5, 0)))
    o.scale = (50, 50, 50)
    bpy.context.view_layer.update()
    for x in bpy.context.scene.objects:
        x.select_set(x == o)
    path = kit.file("model.stl")
    bpy.ops.wm.stl_export(filepath=path, export_selected_objects=True, apply_modifiers=True)
    return [path]


def plate_in_a_blend(kit):
    """An open sheet that a modifier makes a closed plate, and a helper with holes that no render shows."""
    plate = mesh("plate", sheet())
    plate.modifiers.new("thick", "SOLIDIFY").thickness = 0.1
    mesh("helper", punch(ball(), (0, -0.5, 0)), (3, 0, 0)).hide_render = True
    path = kit.file("plate.blend")
    bpy.ops.wm.save_as_mainfile(filepath=path)
    return [path]


BONES = ["root", "spine", "head"]
SAMPLES = [
    {"name": "a closed box", "make": one(lambda: mesh("box", box())), "expect": {"verdict": "clean"}},
    {"name": "a punched ball", "make": one(lambda: mesh("ball", punch(ball(), (0, -0.5, 0)))), "expect": {"verdict": "fault", "finds": {"holes": 1}}},
    {"name": "the same hole, meant there", "make": one(lambda: mesh("ball", punch(ball(), (0, -0.5, 0)))), "set": {"allow": [{"at": [0, 0, 0.5], "r": 0.1}]}, "expect": {"verdict": "clean"}},
    {"name": "the same hole, holes off", "make": one(lambda: mesh("ball", punch(ball(), (0, -0.5, 0)))), "set": {"holes": False}, "expect": {"verdict": "clean"}},
    {"name": "a hole in cloth over the body", "make": with_body([lambda: mesh("cloth", punch(sheet(), (0.1, 0.1, 0)), (0, 0, 0.01))], [lambda: mesh("body", box((1.4, 1.4, 0.3), cuts=2), (0, 0, -0.15))]),
     "expect": {"verdict": "clean"}},
    {"name": "a hole in cloth with nothing behind", "make": one(lambda: mesh("cloth", punch(sheet(), (0.1, 0.1, 0)))), "expect": {"verdict": "fault", "finds": {"holes": 1}, "unchecked": ["flipped"]}},
    {"name": "a sleeve: an open tube on an arm", "make": with_body([lambda: mesh("sleeve", tube(0.1))], [lambda: mesh("arm", tube(0.07, 1.0))]), "expect": {"verdict": "clean"}},
    {"name": "an inside-out box beside a good one", "make": one(lambda: mesh("good", box(), (-0.8, 0, 0)), lambda: inside_out()), "expect": {"verdict": "fault", "finds": {"flipped": 1}}},
    {"name": "a patch turned over", "make": one(turned_patch), "expect": {"verdict": "fault", "finds": {"flipped": 1, "winding": [1, 3]}}},
    {"name": "normals for light turned inward", "make": one(inward_normals), "expect": {"verdict": "fault", "finds": {"normals": 1}}},
    {"name": "splinters 0.003 mm high, their normals turned", "make": lambda kit: [save(kit, splinters(0.000003))], "expect": {"verdict": "clean"}},
    {"name": "the same splinters 3 mm high", "make": lambda kit: [save(kit, splinters(0.003))], "expect": {"verdict": "fault", "finds": {"normals": 1}}},
    {"name": "a layer 0.4 mm over a box", "make": one(lambda: mesh("box", box()), lambda: mesh("layer", box((0.5, 0.5, 0.0002), cuts=1), (0, 0, 0.5003))),
     "expect": {"verdict": "fault", "finds": {"zfight": 1}}},
    {"name": "a one-sided decal 0.2 mm over a box: one place", "make": lambda kit: [save(kit, decal(0.3))], "expect": {"verdict": "fault", "finds": {"zfight": 1}}},
    {"name": "a strip of decal 10 by 0.2 mm, 0.2 mm over a box", "make": lambda kit: [save(kit, decal(0.01, narrow=0.0002))], "expect": {"verdict": "clean"}},
    {"name": "a decal 5 mm over a box", "make": one(lambda: mesh("box", box()), lambda: mesh("decal", box((0.5, 0.5, 0.0002), cuts=1), (0, 0, 0.5051))), "expect": {"verdict": "clean"}},
    {"name": "a plate through a plate", "make": one(lambda: mesh("a", box((1, 1, 0.1), cuts=2)), lambda: mesh("b", box((0.1, 0.6, 0.8), cuts=2))), "set": {"crossing": "look"},
     "expect": {"verdict": "look", "finds": {"crossing": 1}}},
    {"name": "parts pushed into a body, as kits are made", "make": lambda kit: [save(kit, stuck_in())], "expect": {"verdict": "clean"}},
    {"name": "the same parts, for print", "make": lambda kit: [save(kit, stuck_in())], "set": {"preset": "print"}, "expect": {"verdict": "fault", "finds": {"crossing": 2}}},
    {"name": "a rivet, its seam under the head", "make": one(lambda: mesh("plate", box((1, 1, 0.1), cuts=2)), lambda: mesh("shaft", box((0.04, 0.04, 0.045), cuts=0), (0, 0, 0.0425)),
                                                           lambda: mesh("head", box((0.1, 0.1, 0.02), cuts=0), (0, 0, 0.06))), "expect": {"verdict": "clean"}},
    {"name": "a point pulled through the bottom", "make": one(pulled), "expect": {"verdict": "fault", "finds": {"selfcross": 1, "flipped": [0, 9]}}},
    {"name": "a sliver with no area", "make": one(sliver), "expect": {"verdict": "fault", "finds": {"degenerate": 1}}},
    {"name": "three faces on an edge", "make": one(fin), "expect": {"verdict": "fault", "finds": {"manifold": 1}}},
    {"name": "a crack not sewn", "make": one(cracked), "expect": {"verdict": "look", "finds": {"seams": 1}}},
    {"name": "a crumb far away", "make": one(lambda: mesh("box", box()), lambda: mesh("crumb", box((0.002, 0.002, 0.002), cuts=0), (1.2, 0, 0))), "expect": {"verdict": "fault", "finds": {"loose": 1}}},
    {"name": "a button hanging over the box", "make": one(lambda: mesh("box", box()), lambda: mesh("button", box((0.04, 0.04, 0.01), cuts=0), (0, -0.2, 0.515))), "expect": {"verdict": "fault", "finds": {"loose": 1}}},
    {"name": "a button resting on the box", "make": one(lambda: mesh("box", box()), lambda: mesh("button", box((0.04, 0.04, 0.01), cuts=0), (0, -0.2, 0.5055))), "expect": {"verdict": "clean"}},
    {"name": "two things apart on purpose", "make": one(lambda: mesh("a", box((0.3, 0.3, 0.3)), (-0.4, 0, 0)), lambda: mesh("b", box((0.3, 0.3, 0.3)), (0.4, 0, 0))), "expect": {"verdict": "clean"}},
    {"name": "a triangle through another, touching it with a corner", "make": one(lambda: triangle("a", [(0, 0, 0), (2, 1, 0), (2, -1, 0)]), lambda: triangle("b", [(-1, 0, -1), (-1, 0, 1), (5, 0, 0)])),
     "set": {"crossing": "look"}, "expect": {"verdict": "look", "finds": {"crossing": 1}, "unchecked": ["flipped"]}},
    {"name": "two sheets crossing at one degree", "make": one(lambda: mesh("a", sheet(1.0, 5)), lambda: mesh("b", tilted(1))), "set": {"zfight": False, "crossing": "look"},
     "expect": {"verdict": "look", "finds": {"crossing": 1}, "unchecked": ["flipped"]}},
    {"name": "two cubes in one object touching by a corner", "make": one(corner_cubes), "expect": {"verdict": "fault", "finds": {"manifold": 1}}},
    {"name": "two holes that touch at a corner", "make": one(two_holes_at_a_corner), "expect": {"verdict": "fault", "finds": {"holes": 2, "manifold": 1}}},
    {"name": "a hole nobody sees, the thing must be closed", "make": lambda kit: [save(kit, hole_under_a_box())], "set": {"preset": "closed"}, "expect": {"verdict": "fault", "finds": {"holes": 1}}},
    {"name": "the same hole nobody sees, open things allowed", "make": lambda kit: [save(kit, hole_under_a_box())], "expect": {"verdict": "clean"}},
    {"name": "a sheet 0.3 mm behind the wall of a box", "make": lambda kit: [save(kit, layer_behind_a_wall())], "expect": {"verdict": "fault", "finds": {"zfight": [1, 2]}}},
    {"name": "a patch flat on a box, welded at a corner", "make": one(patch_on_a_corner), "expect": {"verdict": "fault", "finds": {"zfight": [1, 2], "manifold": [0, 1]}}},
    {"name": "a cape hanging away from the body", "make": with_body([lambda: mesh("cape", tilted(90), (0, 1.2, 0))], [lambda: mesh("body", box((0.4, 0.3, 1.0), cuts=2))]),
     "expect": {"verdict": "partly", "unchecked": ["flipped"]}},
    {"name": "a skinned column, all fine", "make": skin_sample(), "set": {"joints": BONES}, "expect": {"verdict": "clean"}},
    {"name": "a weight on a far bone", "make": skin_sample(far=True), "set": {"joints": BONES}, "expect": {"verdict": "look", "finds": {"far": 1}}},
    {"name": "too many bones on a vertex", "make": skin_sample(five=True), "expect": {"verdict": "fault", "finds": {"weights": 1}, "unchecked": ["bones"]}},
    {"name": "bones in another order", "make": skin_sample(order=("root", "head", "spine")), "set": {"joints": BONES}, "expect": {"verdict": "fault", "finds": {"bones": 1}}},
    {"name": "a skeleton and nothing to compare with", "make": skin_sample(), "expect": {"verdict": "partly", "unchecked": ["bones"]}},
    {"name": "too many triangles", "make": one(lambda: mesh("box", box())), "set": {"budget": {"on": True, "tris": 100}}, "expect": {"verdict": "fault", "finds": {"budget": 1}}},
    {"name": "a punched ball in .stl, in millimetres", "make": in_stl, "expect": {"verdict": "fault", "finds": {"holes": 1}}},
    {"name": "a punched ball, a small picture", "make": one(lambda: mesh("ball", punch(ball(), (0, -0.5, 0)))), "set": {"picture": 400}, "expect": {"verdict": "fault", "finds": {"holes": 1}}},
    {"name": "a .blend as a render shows it, with its modifiers", "make": plate_in_a_blend, "set": {"preset": "closed"}, "expect": {"verdict": "clean"}},
    {"name": "a file that is no model", "make": not_a_model, "expect": {"verdict": "partly", "unchecked": ["holes", "flipped"]}},
    {"name": "a file with no mesh", "make": no_mesh, "expect": {"verdict": "partly", "unchecked": ["holes"]}},
    {"name": "a word that is none", "make": one(lambda: mesh("box", box())), "set": {"holes": {"leest": 3}}, "expect": {"wrong": "leest"}},
]


def inside_out():
    bm = box()
    bmesh.ops.reverse_faces(bm, faces=bm.faces[:])
    return mesh("turned", bm, (0.8, 0, 0))
