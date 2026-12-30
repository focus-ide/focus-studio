"""The parts of a model lying on their layout: triangles in millimetres of the world and in points of the map."""
import numpy as np


class Part:
    """A mesh of the model. p, n: place and direction of each corner, Blender's axes; uv: its place on the map, 0..1; m: of each triangle its material, a number in names."""
    def __init__(self, o):
        me = o.data
        me.calc_loop_triangles()
        world, k = np.array(o.matrix_world), len(me.loop_triangles)
        if not me.uv_layers or not k:
            raise ValueError(f"{o.name}: there is no layout")
        loops, ids = np.empty(k * 3, np.int32), np.empty(k * 3, np.int32)
        me.loop_triangles.foreach_get("loops", loops), me.loop_triangles.foreach_get("vertices", ids)
        co, no, uv = np.empty(len(me.vertices) * 3, np.float32), np.empty(len(me.loops) * 3, np.float32), np.empty(len(me.loops) * 2, np.float32)
        me.vertices.foreach_get("co", co), me.corner_normals.foreach_get("vector", no), me.uv_layers[0].uv.foreach_get("vector", uv)
        self.name, self.m = o.name, np.empty(k, np.int32)
        me.loop_triangles.foreach_get("material_index", self.m)
        self.names = [s.material.name if s.material else "" for s in o.material_slots] or [""]
        self.p = ((co.reshape(-1, 3) @ world[:3, :3].T + world[:3, 3])[ids] * 1000).reshape(-1, 3, 3).astype(np.float64)
        n = no.reshape(-1, 3)[loops] @ np.linalg.inv(world[:3, :3])
        self.n = (n / np.maximum(np.linalg.norm(n, axis=1, keepdims=True), 1e-9)).reshape(-1, 3, 3)
        self.uv = uv.reshape(-1, 2)[loops].reshape(-1, 3, 2).astype(np.float64)

    def areas(self):
        """Of each triangle: square millimetres, and its share of the map."""
        a, b, c = self.p[:, 0], self.p[:, 1], self.p[:, 2]
        d, e = self.uv[:, 1] - self.uv[:, 0], self.uv[:, 2] - self.uv[:, 0]
        return np.linalg.norm(np.cross(b - a, c - a), axis=1) / 2, np.abs(d[:, 0] * e[:, 1] - d[:, 1] * e[:, 0]) / 2


def parts(objects):
    return [Part(o) for o in objects if o.type == "MESH" and len(o.data.polygons)]


def density(some, side):
    """Points of the map on a millimetre of the thing."""
    mm, uv = (sum(x) for x in zip(*((a.sum(), b.sum()) for a, b in (p.areas() for p in some))))
    return float((uv * side * side / max(mm, 1e-9)) ** 0.5)


def raster(uv, side):
    """Triangles (n, 3, 2) onto the map: of each point the number of its triangle, -1: none, and its share of the first two corners. A layout that lies a square further comes back into this one."""
    at, w = np.full((side, side), -1, np.int32), np.zeros((side, side, 2), np.float32)
    t = (uv - np.floor(uv.mean(1, keepdims=True))) * side
    low, high = np.maximum(np.floor(t.min(1)), 0).astype(int), np.minimum(np.ceil(t.max(1)), side).astype(int)
    for i, ((a, b, c), (x0, y0), (x1, y1)) in enumerate(zip(t, low, high)):
        d = (b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1])
        if x1 <= x0 or y1 <= y0 or abs(d) < 1e-9:
            continue
        x, y = np.arange(x0, x1)[None] + 0.5, np.arange(y0, y1)[:, None] + 0.5
        q = ((b[0] - x) * (c[1] - y) - (c[0] - x) * (b[1] - y)) / d
        r = ((c[0] - x) * (a[1] - y) - (a[0] - x) * (c[1] - y)) / d
        ok = (q >= -1e-3) & (r >= -1e-3) & (q + r <= 1.001)
        at[y0:y1, x0:x1][ok] = i
        w[y0:y1, x0:x1][ok] = np.stack([q, r], -1)[ok]
    return at, w
