"""Many rays at once, by the geometry nodes of Blender: they work with every processor and build the tree of a mesh once, where a bake of Cycles reads the whole scene in anew."""
import bpy
import numpy as np

KINDS = {"FLOAT_VECTOR": ("vector", 3, np.float32), "FLOAT_COLOR": ("color", 4, np.float32), "FLOAT": ("value", 1, np.float32), "BOOLEAN": ("value", 1, bool)}


def put(me, name, kind, where, values):
    me.attributes.new(name, kind, where).data.foreach_set(KINDS[kind][0], np.ascontiguousarray(values, KINDS[kind][2]).ravel())


def mesh_of(name, v, corners, starts):
    """v: points; corners: which point each corner of a face is; starts: where each face begins there."""
    me = bpy.data.meshes.new(name)
    me.vertices.add(len(v))
    me.vertices.foreach_set("co", np.ascontiguousarray(v, np.float32).ravel())
    me.loops.add(len(corners))
    me.loops.foreach_set("vertex_index", np.ascontiguousarray(corners, np.int32))
    me.polygons.add(len(starts))
    me.polygons.foreach_set("loop_start", np.ascontiguousarray(starts, np.int32))
    me.update(calc_edges=True)
    return me


def stand(me):
    o = bpy.data.objects.new(me.name, me)
    bpy.context.scene.collection.objects.link(o)
    o.hide_render = True
    return o


def drop(*objects):
    for o in objects:
        me = o.data
        bpy.data.objects.remove(o)
        if not me.users:
            bpy.data.meshes.remove(me)


def cast(target, start, way, far):
    """From start along way, no farther than far. Comes back: which rays met the target; how far off it was; which way the face looks there; and what joined() has written on its corners: the direction of the surface and the
    number of the part."""
    if not len(start):
        return np.zeros(0, bool), np.zeros(0, np.float32), np.zeros((0, 3), np.float32), np.zeros((0, 3), np.float32), np.zeros(0, np.int32)
    me = bpy.data.meshes.new("rays")
    me.vertices.add(len(start))
    me.vertices.foreach_set("co", np.ascontiguousarray(start, np.float32).ravel())
    put(me, "way", "FLOAT_VECTOR", "POINT", way)
    put(me, "far", "FLOAT", "POINT", np.broadcast_to(far, len(start)))
    o, tree = stand(me), bpy.data.node_groups.new("rays", "GeometryNodeTree")
    try:
        for side in ("INPUT", "OUTPUT"):
            tree.interface.new_socket("Geometry", in_out=side, socket_type="NodeSocketGeometry")
        new, link = tree.nodes.new, tree.links.new

        def told(name, kind):
            n = new("GeometryNodeInputNamedAttribute")
            n.data_type, n.inputs["Name"].default_value = kind, name
            return n.outputs["Attribute"]
        there, ray = new("GeometryNodeObjectInfo"), new("GeometryNodeRaycast")
        there.inputs["Object"].default_value, ray.data_type = target, "FLOAT_COLOR"
        for value, socket in ((there.outputs["Geometry"], "Target Geometry"), (told("way", "FLOAT_VECTOR"), "Ray Direction"), (told("far", "FLOAT"), "Ray Length"), (told("tells", "FLOAT_COLOR"), "Attribute")):
            link(value, ray.inputs[socket])
        flow, want = new("NodeGroupInput").outputs[0], (("hit", "BOOLEAN", "Is Hit"), ("off", "FLOAT", "Hit Distance"), ("face", "FLOAT_VECTOR", "Hit Normal"), ("told", "FLOAT_COLOR", "Attribute"))
        # caught all at once: each thing stored by itself would send the rays anew
        caught = new("GeometryNodeCaptureAttribute")
        caught.domain = "POINT"
        link(flow, caught.inputs["Geometry"])
        flow = caught.outputs["Geometry"]
        for name, kind, socket in want:
            caught.capture_items.new({"FLOAT_VECTOR": "VECTOR", "FLOAT_COLOR": "RGBA"}.get(kind, kind), name)
            link(ray.outputs[socket], caught.inputs[name])
        for name, kind, _ in want:
            keep = new("GeometryNodeStoreNamedAttribute")
            keep.data_type, keep.domain, keep.inputs["Name"].default_value = kind, "POINT", name
            link(flow, keep.inputs["Geometry"])
            link(caught.outputs[name], keep.inputs["Value"])
            flow = keep.outputs[0]
        link(flow, new("NodeGroupOutput").inputs[0])
        o.modifiers.new("rays", "NODES").node_group = tree
        met, got = o.evaluated_get(bpy.context.evaluated_depsgraph_get()).data, []
        for name, kind, _ in want:
            field, wide, number = KINDS[kind]
            a = np.empty(len(start) * wide, number)
            met.attributes[name].data.foreach_get(field, a)
            got.append(a.reshape(-1, wide) if wide > 1 else a)
        return *got[:3], got[3][:, :3], np.round(got[3][:, 3]).astype(np.int32)
    finally:
        drop(o)
        bpy.data.node_groups.remove(tree)


def joined(highs):
    """The heavy parts of a piece as one mesh for the rays. "tells", at each corner: the direction of the surface, and the number of the part."""
    v, corners, starts, n, at, first = [], [], [], [], 0, 0
    for i, h in enumerate(highs):
        me = h.o.data
        for of, name, wide, to in ((me.vertices, "co", 3, v), (me.loops, "vertex_index", 1, corners), (me.polygons, "loop_start", 1, starts), (me.corner_normals, "vector", 3, n)):
            a = np.empty(len(of) * wide, np.float32 if wide == 3 else np.int32)
            of.foreach_get(name, a)
            to.append(a.reshape(-1, 3) if wide == 3 else a)
        corners[-1] += at
        starts[-1] += first
        n[-1] = np.hstack([n[-1], np.full((len(n[-1]), 1), i, np.float32)])
        at, first = at + len(v[-1]), first + len(corners[-1])
    me = mesh_of("met", np.vstack(v), np.concatenate(corners), np.concatenate(starts))
    put(me, "tells", "FLOAT_COLOR", "CORNER", np.vstack(n))
    return stand(me)


def covered(uv, side):
    """Triangles on the map, (n, 3, 2): each point whose middle lies in one: its place, line by line, which triangle, and its share of the first two corners. What lies on another square is not taken."""
    at, w = np.full(side * side, -1, np.int32), np.zeros((side * side, 2), np.float32)
    t = uv.astype(np.float64) * side
    low, high = np.maximum(np.floor(t.min(1)), 0).astype(int), np.minimum(np.ceil(t.max(1)), side).astype(int)
    for i in np.flatnonzero((high > low).all(1)):
        (a, b, c), (x0, y0), (x1, y1) = t[i], low[i], high[i]
        d = (b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1])
        if abs(d) < 1e-9:
            continue
        x, y = np.arange(x0, x1)[None] + 0.5, np.arange(y0, y1)[:, None] + 0.5
        q = ((b[0] - x) * (c[1] - y) - (c[0] - x) * (b[1] - y)) / d
        r = ((c[0] - x) * (a[1] - y) - (a[0] - x) * (c[1] - y)) / d
        ys, xs = np.nonzero((q >= -1e-6) & (r >= -1e-6) & (q + r <= 1 + 1e-6))
        to = (ys + y0) * side + xs + x0
        at[to], w[to, 0], w[to, 1] = i, q[ys, xs], r[ys, xs]
    spots = np.flatnonzero(at >= 0)
    return spots, at[spots], w[spots]
