"""Synthetic cloth, closed and open bodies, split seams and animated joints."""
import math

import bmesh
import bpy
from mathutils import Vector


def mesh(name, points, faces):
    data = bpy.data.meshes.new(name)
    data.from_pydata(points,[],faces)
    data.update()
    obj = bpy.data.objects.new(name, data)
    bpy.context.scene.collection.objects.link(obj)
    return obj


def box(center=(0,0,0), size=2, closed=True):
    bm = bmesh.new()
    bmesh.ops.create_cube(bm,size=size)
    bmesh.ops.translate(bm,verts=bm.verts[:],vec=Vector(center))
    if closed is not True:
        axis = 0 if closed == "side" else 2
        top = max(bm.faces,key=lambda f: f.calc_center_median()[axis])
        bmesh.ops.delete(bm,geom=[top],context="FACES")
    data = bpy.data.meshes.new("Body")
    bm.to_mesh(data)
    bm.free()
    obj = bpy.data.objects.new("Body",data)
    bpy.context.scene.collection.objects.link(obj)
    return obj


def panel(z, n=2, offset=0, half=0.8):
    pts = [(offset+half*(2*x/n-1),half*(2*y/n-1),z) for y in range(n+1) for x in range(n+1)]
    faces = []
    for y in range(n):
        for x in range(n):
            i = y*(n+1)+x
            faces += [(i,i+1,i+n+1),(i+n+1,i+1,i+n+2)]
    return mesh("Panel",pts,faces)


def save(kit,name,items,animation=False):
    for obj in bpy.context.scene.objects:
        obj.select_set(obj in items)
    path = kit.file(name+".glb")
    bpy.ops.export_scene.gltf(filepath=path,export_format="GLB",use_selection=True,
                              export_animations=animation,export_all_influences=True)
    return path


def blend(kit, name, items, animation=False):
    """The same as save(), as a .blend with a clock of its own."""
    other = [o for o in bpy.context.scene.objects if o not in items]
    for o in other:
        bpy.context.scene.collection.objects.unlink(o)
    bpy.context.scene.render.fps = 30
    path = kit.file(name+".blend")
    bpy.ops.wm.save_as_mainfile(filepath=path,copy=True)
    for o in other:
        bpy.context.scene.collection.objects.link(o)
    return path


def plain(z, n=2, closed=True, unit=1):
    def make(kit):
        cloth = panel(z*unit,n,half=0.8*unit)
        body = box(size=2*unit,closed=closed)
        return [save(kit,"panel",[cloth]), save(kit,"body",[body])]
    return make


def open_side(depth, mixed=False, reverse=False):
    def make(kit):
        body = box(closed="side")
        if reverse:
            for f in body.data.polygons:
                f.flip()
        wear = panel(depth, n=10, offset=0.65 if mixed else 0, half=0.45)
        return [save(kit,"panel",[wear]),save(kit,"skin",[body])]
    return make


def damaged(extra=False, near=False):
    def make(kit):
        body = box(closed="side")
        bm = bmesh.new()
        bm.from_mesh(body.data)
        back = min(bm.faces,key=lambda f: f.calc_center_median().z)
        if extra:
            edge = min(back.edges,key=lambda e: sum(v.co.x for v in e.verts))
            bm.faces.new([*edge.verts,bm.verts.new((-1.2,0,-1.2))])
        else:
            back.normal_flip()
        bm.to_mesh(body.data)
        bm.free()
        cloth = panel(-0.96 if near else 0.96,half=0.35)
        return [save(kit,"panel",[cloth]),save(kit,"skin",[body])]
    return make


def crossing(clip):
    def make(kit):
        first = mesh("Plane",[(0,0,0),(2,1,0),(2,-1,0)],[(0,1,2)])
        second = mesh("Fold",[(-1,0,-1),(-1,0,1 if clip else 0),(5,0,0)],[(0,1,2)])
        return [save(kit,"fold",[first,second])]
    return make


def stitched(extra):
    def make(kit):
        shirt = panel(0,4)
        insert = mesh("Button",[(-0.02,0.07,-0.005),(-0.02,0.07,0.005),(0.02,0.07,0)],[(0,1,2)])
        items = [shirt,insert]
        if extra:
            items.append(mesh("Fold",[(0.2,-0.6,-0.1),(0.2,-0.6,0.1),(0.7,-0.6,0)],[(0,1,2)]))
        return [save(kit,"parts",items)]
    return make


def hair(kit):
    return [save(kit,"shirt",[panel(0.94)]),save(kit,"body",[box(),panel(0.975,half=0.07)])]


def crease(notch):
    def make(kit):
        # Thin strip just above a sharp ridge or just under an inward valley.
        z = -0.012 if notch else 0.012
        cloth = panel(z,n=2,half=0.024)
        side = 1 if notch else -1
        profile = [(-0.36,-1.2),(0.36,-1.2),(0.36,side),(0,0),(-0.36,side)]
        pts = [(x,y,h) for y in [-0.5,0.5] for x,h in profile]
        faces = [(0,1,2,3,4),(9,8,7,6,5)]
        faces.extend((i,i+5,(i+1)%5+5,(i+1)%5) for i in range(5))
        return [save(kit,"panel",[cloth]),save(kit,"crease",[mesh("Body",pts,faces)])]
    return make


def split_body(kit):
    cube = box()
    panels = []
    for i, face in enumerate(cube.data.polygons):
        points = [tuple(cube.data.vertices[j].co) for j in face.vertices]
        piece = mesh("Wall",points,[(0,1,2,3)])
        piece.location.z = i*1e-7
        panels.append(piece)
    return [save(kit,"panel",[panel(0.94)]),save(kit,"body",panels)]


def rigged(kind):
    data = bpy.data.armatures.new("Bones")
    rig = bpy.data.objects.new("Rig",data)
    bpy.context.scene.collection.objects.link(rig)
    bpy.context.view_layer.objects.active = rig
    bpy.ops.object.mode_set(mode="EDIT")
    root = data.edit_bones.new("root")
    root.head, root.tail = (0,-1,0),(0,0,0)
    joint = data.edit_bones.new("bend")
    joint.head, joint.tail = (0,0,0),(0,1,0)
    joint.parent = root
    bpy.ops.object.mode_set(mode="OBJECT")
    if kind in ("seam","nearSeam","uneven","unison"):
        shapes = [panel(0,2,1,0.2),panel(0,4 if kind == "uneven" else 2,1.4000001 if kind == "nearSeam" else 1.4,0.2)]
    elif kind == "dense":
        shapes = [panel(0.999,n=158)]
    else:
        shapes = [panel(0,2,1.2,0.25)]
    for i, shape in enumerate(shapes):
        base, move = [shape.vertex_groups.new(name=n) for n in ("root","bend")]
        for v in shape.data.vertices:
            fixed = (kind == "stretch" and v.co.x < 1.2) or (kind in ("seam","nearSeam","uneven") and not i)
            (base if fixed else move).add([v.index],1.,"REPLACE")
        shape.parent = rig
        shape.modifiers.new("Weights","ARMATURE").object = rig
    if kind in ("animated","dense"):
        bone = rig.pose.bones["bend"]
        bone.rotation_mode = "XYZ"
        for f, r in [(1,0),(11,0.1 if kind == "dense" else math.pi)]:
            bone.rotation_euler.z = r
            bone.keyframe_insert(data_path="rotation_euler",frame=f)
        bpy.context.scene.frame_start = 1
        bpy.context.scene.frame_end = 11
        bpy.context.scene.frame_set(1)
    return [rig,*shapes]


def partial(kit):
    wear = rigged("rigid")
    other = rigged("rigid")
    bpy.ops.object.mode_set(mode="EDIT")
    other[0].data.edit_bones["bend"].name = "leg"
    bpy.ops.object.mode_set(mode="OBJECT")
    return [save(kit,"wear",wear),save(kit,"skin",other)]


def pose(kind,clip=False,save=save):
    def make(kit):
        wear = rigged(kind)
        skin = box() if kind == "dense" else box((-1.2,0,0),1.0)
        files = [save(kit,"wear",wear,kind in ("animated","dense")),save(kit,"skin",[skin])]
        if clip:
            files.append(save(kit,"move",rigged("animated"),True))
        return files
    return make


def sample(name,make,only,verdict="clean",finds=None,unchecked=None,**settings):
    return {"name":name, "make":make, "set":{"only":only,**settings},
            "expect":{"verdict":verdict,"finds":finds or {},"unchecked":unchecked or []}}


bend = [{"name":"Fold","bones":{"bend":[0,0,180]}}]
through = ["through"]
button = [{"name":"Insert","at":[0,0,-0.07],"radius":0.04,"length":5}]
SAMPLES = [
    sample("clean space above body",plain(1.02),through),
    sample("body touches cloth",plain(1),through),
    sample("outside a convex ridge",crease(False),through),
    sample("inside a concave valley",crease(True),through,"fault",{"through":1}),
    sample("split body with roundoff",split_body,through,"fault",{"through":1}),
    sample("open hair card on solid body",hair,through,"fault",{"through":1}),
    sample("body crosses cloth",plain(0.96),through,"fault",{"through":1}),
    sample("scaled body has same relative violation",plain(0.96,unit=0.1),through,"fault",{"through":1}),
    sample("regional allowance",plain(0.96),through,regions=[{"name":"Hem","at":[0,0,0],"radius":3,"depth":3}]),
    sample("edge on open body",plain(0.96,closed=False),through,"partly",unchecked=through),
    sample("open neck far from penetration",open_side(0.96),through,"fault",{"through":1}),
    sample("open neck reversed winding",open_side(0.96,reverse=True),through,"fault",{"through":1}),
    sample("open neck flipped back penetration at front",damaged(),through,"fault",{"through":1}),
    sample("open neck flipped back ambiguous at back",damaged(near=True),through,"partly",unchecked=through),
    sample("open neck nonmanifold back penetration at front",damaged(extra=True),through,"fault",{"through":1}),
    sample("open neck safe cloth",open_side(1.02),through),
    sample("open neck partial coverage with penetration",open_side(0.96,True),through,"fault",{"through":1},through),
    sample("open neck partial coverage without hit",open_side(1.02,True),through,"partly",unchecked=through),
    sample("open neck custom margin",plain(0.96,n=10,closed="side"),through,"fault",{"through":1},through,through={"rim":10}),
    sample("ignore body",plain(0.96),["cross"]),
    sample("cloth layers cross at vertex",crossing(True),["cross"],"look",{"cross":1}),
    sample("buried button",stitched(False),["cross"],"look",{"cross":1}),
    sample("allowed insert",stitched(False),["cross"],regions=button),
    sample("sleeve crosses away from insert",stitched(True),["cross"],"look",{"cross":1},regions=button),
    sample("layers touch but do not cross",crossing(False),["cross"]),
    sample("body missing",crossing(False),through,"partly",unchecked=through),
    sample("pose enters body",pose("rigid"),through,"fault",{"through":1},poses=bend),
    sample("neutral pose clears body",pose("rigid"),through,poses=[{"name":"Still","bones":{"bend":[0,0,0]}}]),
    sample("incorrect bone name",pose("rigid"),["stretch"],"partly",unchecked=["stretch"],
           poses=[{"name":"Lost","bones":{"unknown":[20,0,0]}}]),
    sample("split seam opens",pose("seam"),["tear"],"fault",{"tear":1},poses=bend),
    sample("near-coincident seam opens",pose("nearSeam"),["tear"],"fault",{"tear":1},poses=bend),
    sample("pose spanning two partial rigs",partial,["stretch"],poses=[
        {"name":"Move","bones":{"bend":[0,0,20],"leg":[0,0,25]}}]),
    sample("seam across two edge densities",pose("uneven"),["tear"],"fault",{"tear":1},poses=bend),
    sample("both sides follow one joint",pose("unison"),["tear"],poses=bend),
    sample("intentional slit",pose("seam"),["tear"],poses=[{"name":"Step","bones":{"bend":[0,0,2]}}],
           regions=[{"name":"Slit","at":[1.2,0,0],"radius":0.22,"gap":6}]),
    sample("no matching edges",pose("rigid"),["tear"],"partly",unchecked=["tear"],poses=bend),
    sample("stretch caused by incorrect weights",pose("stretch"),["stretch"],"look",{"stretch":1},poses=bend),
    sample("rigid rotation preserves edges",pose("rigid"),["stretch"],poses=bend),
    sample("embedded clip enters body",pose("animated"),through,"fault",{"through":1},frames=[1,11]),
    sample("external clip enters body",pose("rigid",True),through,"fault",{"through":1},frames=[1,11]),
    sample("the same clip in a .blend at 30 frames a second",pose("animated",save=blend),through,"fault",{"through":1},frames=[1,11]),
    sample("in that .blend the joint is not there yet at its seventh frame",pose("animated",save=blend),through,frames=[7]),
    sample("no clip for requested frame",plain(1.1),through,"partly",unchecked=through,frames=[11]),
    sample("fitted 50k triangles across frames",pose("dense"),["cross","through"],frames=[1,6,11]),
    sample("small time allowance leaves frames unchecked",pose("dense"),through,"partly",
           unchecked=through,frames=list(range(1,12)),seconds=0.1,shots=False),
    {"name":"misspelled region setting", "make":plain(0.96), "set":{"regions":[{"name":"hem","dept":3}]},
     "expect":{"wrong":"invalid region setting"}},
]
