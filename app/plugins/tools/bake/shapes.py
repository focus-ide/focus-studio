"""The light model as numbers, the heavy one as plain meshes, both in metres of the world."""
import bpy
import numpy as np
from mathutils.bvhtree import BVHTree

from glb.main import bring


def read(seq, name, n, kind=np.float32):
    a = np.empty(len(seq) * n, kind)
    seq.foreach_get(name, a)
    return a.reshape(-1, n) if n > 1 else a


class Low:
    """v: points, each place once; t: triangles; n, uv: a direction and a place on the map for each corner; m: the material of each triangle."""
    def __init__(self, o=None):
        if o is None:
            return
        me = o.data
        me.calc_loop_triangles()
        world = np.array(o.matrix_world)
        v = read(me.vertices, "co", 3) @ world[:3, :3].T + world[:3, 3]
        loops, t = read(me.loop_triangles, "loops", 3, np.int32), read(me.loop_triangles, "vertices", 3, np.int32)
        n = read(me.corner_normals, "vector", 3)[loops] @ np.linalg.inv(world[:3, :3])
        self.uv = read(me.uv_layers[0].uv, "vector", 2)[loops] if me.uv_layers else None
        self.m = read(me.loop_triangles, "material_index", 1, np.int32)
        self.names = [s.material.name if s.material else "" for s in o.material_slots] or [""]
        if np.linalg.det(world[:3, :3]) < 0:
            t, n = t[:, ::-1], n[:, ::-1]
            self.uv = None if self.uv is None else self.uv[:, ::-1]
        # a file for games holds a point once for every direction and every place on the map: here it is one again, or the rays would part at each hard edge
        step = max(float(np.ptp(v, axis=0).max()), 1e-9) * 1e-6
        _, first, same = np.unique(np.round(v / step).astype(np.int64), axis=0, return_index=True, return_inverse=True)
        self.name, self.v, self.t = o.name, v[first], same.reshape(-1)[t]
        self.n = n / np.maximum(np.linalg.norm(n, axis=2, keepdims=True), 1e-12)
        flat = (self.t[:, 0] == self.t[:, 1]) | (self.t[:, 1] == self.t[:, 2]) | (self.t[:, 0] == self.t[:, 2])
        if flat.any():
            self.keep(~flat)

    def keep(self, mask):
        self.t, self.n, self.m = self.t[mask], self.n[mask], self.m[mask]
        self.uv = None if self.uv is None else self.uv[mask]

    def pieces(self):
        """What hangs together."""
        label = np.arange(len(self.v))
        while True:
            low = label[self.t].min(1)
            new = label.copy()
            np.minimum.at(new, self.t.ravel(), np.repeat(low, 3))
            new = new[new]
            if (new == label).all():
                break
            label = new
        of, out = label[self.t[:, 0]], []
        for k in np.unique(of):
            p = Low()
            p.__dict__.update(self.__dict__)
            p.keep(of == k)
            out.append(p)
        return out

    def tree(self):
        return BVHTree.FromPolygons(self.v.tolist(), self.t.tolist(), all_triangles=True)

    def borders(self, straight):
        """Every edge with two faces: its ends, the corners of both sides there (of each its two), does the light break there, is the layout cut there."""
        a, b = self.t.ravel(), self.t[:, [1, 2, 0]].ravel()
        corner = np.arange(len(a))
        after = corner - corner % 3 + (corner + 1) % 3
        key = np.minimum(a, b).astype(np.int64) * len(self.v) + np.maximum(a, b)
        order = np.argsort(key, kind="stable")
        k = key[order]
        two = np.flatnonzero((k[1:] == k[:-1]) & np.r_[True, k[1:-1] != k[:-2]] & np.r_[k[2:] != k[1:-1], True])
        i, j = order[two], order[two + 1]
        n, uv = self.n.reshape(-1, 3), self.uv.reshape(-1, 2)
        turn = a[i] == a[j]                 # both faces go along it the same way: one is inside out
        i1, i2 = np.where(turn, j, after[j]), np.where(turn, after[j], j)
        broken = ((n[i] * n[i1]).sum(1) < straight) | ((n[after[i]] * n[i2]).sum(1) < straight)
        cut = (np.abs(uv[i] - uv[i1]).max(1) > 1e-5) | (np.abs(uv[after[i]] - uv[i2]).max(1) > 1e-5)
        return a[i], b[i], np.stack([i, after[i], i1, i2], 1), broken, cut

    def shell(self, far):
        """The same faces, each corner pushed out along its own direction: over a hard edge the shell stands open, so the rays of a flat face run straight."""
        me = bpy.data.meshes.new("shell")
        me.from_pydata((self.v[self.t] + self.n * far).reshape(-1, 3).tolist(), [], np.arange(len(self.t) * 3).reshape(-1, 3).tolist())
        o = bpy.data.objects.new("shell", me)
        bpy.context.scene.collection.objects.link(o)
        o.hide_render = True
        return o

    def mesh(self, slots):
        """In Blender, with one material for each picture that is painted."""
        me = bpy.data.meshes.new(self.name)
        me.from_pydata(self.v.tolist(), [], self.t.tolist())
        me.polygons.foreach_set("use_smooth", np.ones(len(self.t), bool))
        me.uv_layers.new(name="uv").uv.foreach_set("vector", self.uv.astype(np.float32).ravel())
        for mat in slots:
            me.materials.append(mat)
        me.polygons.foreach_set("material_index", self.m if len(slots) > 1 else np.zeros(len(self.t), np.int32))
        me.normals_split_custom_set(self.n.reshape(-1, 3).tolist())
        o = bpy.data.objects.new(self.name, me)
        bpy.context.scene.collection.objects.link(o)
        return o


class High:
    def __init__(self, name, me):
        self.name, me.name = name, name
        self.o = bpy.data.objects.new(name, me)
        bpy.context.scene.collection.objects.link(self.o)

    def points(self):
        return read(self.o.data.vertices, "co", 3)

    def thin(self, cell):
        """Its surface with the points of each small cell brought together in their middle: enough to throw a shade on a neighbour, at a tenth of the faces."""
        me, p = self.o.data, self.points()
        me.calc_loop_triangles()
        at = np.floor((p - p.min(0)) / cell).astype(np.int64)
        wide = at.max(0) + 1
        _, same, n = np.unique((at[:, 0] * wide[1] + at[:, 1]) * wide[2] + at[:, 2], return_inverse=True, return_counts=True)
        v = np.stack([np.bincount(same, p[:, i]) / n for i in range(3)], 1).astype(np.float32)
        t = same[read(me.loop_triangles, "vertices", 3, np.int32)]
        t = t[(t[:, 0] != t[:, 1]) & (t[:, 1] != t[:, 2]) & (t[:, 0] != t[:, 2])].astype(np.int32)
        less = bpy.data.meshes.new(self.name + " thin")
        less.vertices.add(len(v))
        less.vertices.foreach_set("co", v.ravel())
        less.loops.add(len(t) * 3)
        less.loops.foreach_set("vertex_index", t.ravel())
        less.polygons.add(len(t))
        less.polygons.foreach_set("loop_start", np.arange(len(t), dtype=np.int32) * 3)
        less.update(calc_edges=True)
        o = bpy.data.objects.new(less.name, less)
        bpy.context.scene.collection.objects.link(o)
        o.hide_render = True
        return o

    def some(self, n):
        p = self.points()
        return p[np.linspace(0, len(p) - 1, min(n, len(p))).astype(int)]


def heavy(path):
    """What a render of the file would show, with its modifiers, as meshes that stand still. A .blend is read as it is: millions of faces need no way through another file."""
    if path.lower().endswith(".blend"):
        had = set(bpy.data.objects)
        with bpy.data.libraries.load(path, link=False) as (there, want):
            want.objects = there.objects
        came = [o for o in bpy.data.objects if o not in had]
        for o in came:
            if o.name not in bpy.context.scene.collection.objects:
                bpy.context.scene.collection.objects.link(o)
        bpy.context.view_layer.update()
    else:
        came = bring(path)
    deps, out = bpy.context.evaluated_depsgraph_get(), []
    for o in came:
        if o.type not in ("MESH", "CURVE", "SURFACE", "FONT", "META") or o.hide_render:
            continue
        me = bpy.data.meshes.new_from_object(o.evaluated_get(deps), preserve_all_data_layers=True, depsgraph=deps)
        if me is None or not len(me.polygons):
            continue
        me.transform(o.matrix_world)
        if o.matrix_world.determinant() < 0:
            me.flip_normals()
        me.materials.clear()
        out.append((o.name, me))
    for o in came:
        bpy.data.objects.remove(o)
    return [High(n, me) for n, me in out]
