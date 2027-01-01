"""Import parts separately, then evaluate the same selected pose on each rig."""
import math

import bpy
import numpy as np
from mathutils import Euler, Matrix
from mathutils.kdtree import KDTree
from glb.main import bring


def load(path):
    items = bring(path)
    rigs = [o for o in items if o.type == "ARMATURE"]
    helpers = {b.custom_shape for r in rigs for b in r.pose.bones if b.custom_shape}
    meshes = [o for o in items if o.type == "MESH" and o not in helpers and len(o.data.polygons)]
    return meshes, rigs


def vector(v):
    return isinstance(v, list) and len(v) == 3 and all(type(x) in (float, int) and math.isfinite(x) for x in v)


def validate(settings):
    for k in ("stride", "maxFrames"):
        if int(settings[k]) != settings[k]:
            raise ValueError(f"{k} must be an integer")
    for f in settings.frames:
        if type(f) is not int or abs(f) > 1048574:
            raise ValueError("frames must be integer Blender frame numbers")
    if len(set(settings.frames)) != len(settings.frames):
        raise ValueError("duplicate frame")
    names = set()
    for pose in settings.poses:
        if not isinstance(pose, dict) or set(pose) != {"name", "bones"}:
            raise ValueError("each pose needs name and bones")
        name, bones = pose["name"], pose["bones"]
        if not isinstance(name, str) or not name.strip() or name in names:
            raise ValueError("each pose needs a unique name")
        names.add(name)
        if not isinstance(bones, dict) or not bones or not all(k and vector(v) for k, v in bones.items()):
            raise ValueError("pose bones must map joint names to [x,y,z] angles in degrees")


def action(rig):
    return rig.animation_data.action if rig.animation_data else None


def schedule(settings, source, requested):
    """Use only the active clip. Bound implicit frame ranges and declare skipped work."""
    frames = settings.frames
    if requested and not frames and source and action(source):
        lo, hi = action(source).frame_range
        frames = range(math.floor(lo), math.ceil(hi) + 1, int(settings.stride))
    if requested and not frames:
        frames = [None]
    count = len(frames)
    if count > settings.maxFrames:
        positions = np.linspace(0, count - 1, int(settings.maxFrames), dtype=int)
        frames = [frames[i] for i in positions]
    return frames, count


def compatible(source, rigs):
    # Copy local transforms only between compatible bone frames.
    if not source:
        return False
    for target in rigs:
        if source == target:
            continue
        for b in target.data.bones:
            peer = source.data.bones.get(b.name)
            if peer is None or (peer.parent.name if peer.parent else None) != (b.parent.name if b.parent else None):
                return False
            if abs(peer.matrix_local.to_quaternion().dot(b.matrix_local.to_quaternion())) < 0.99999:
                return False
    return True


def rest(rigs, on):
    for rig in rigs:
        rig.data.pose_position = "REST" if on else "POSE"
    bpy.context.view_layer.update()


def animate(rigs, source, frame):
    if frame is None or not source or not action(source) or not compatible(source, rigs):
        return False
    bpy.context.scene.frame_set(frame)
    bpy.context.view_layer.update()
    snapshot = {b.name: b.matrix_basis.copy() for b in source.pose.bones}
    for target in rigs:
        if target != source:
            for b in target.pose.bones:
                b.matrix_basis = snapshot[b.name]
    bpy.context.view_layer.update()
    return bool(rigs)


def custom(rigs, pose):
    names = pose["bones"]
    if not rigs or any(not any(name in r.pose.bones for r in rigs) for name in names):
        return False
    for rig in rigs:
        for b in rig.pose.bones:
            v = names.get(b.name)
            b.matrix_basis = Euler(tuple(math.radians(x) for x in v), 'XYZ').to_matrix().to_4x4() if v else Matrix.Identity(4)
    bpy.context.view_layer.update()
    return True


class Shape:
    """World positions and triangle IDs stable across frames."""
    def __init__(self, objects):
        dep = bpy.context.evaluated_depsgraph_get()
        points, triangles, owners = [], [], []
        base = 0
        self.names = [o.name for o in objects]
        for k, obj in enumerate(objects):
            evaluated = obj.evaluated_get(dep)
            mesh = evaluated.data
            mesh.calc_loop_triangles()
            n, m = len(mesh.vertices), len(mesh.loop_triangles)
            if not m:
                continue
            p = np.empty(n * 3, np.float32)
            t = np.empty(m * 3, np.int32)
            mesh.vertices.foreach_get("co", p)
            mesh.loop_triangles.foreach_get("vertices", t)
            world = np.asarray(evaluated.matrix_world, float)
            points.append(p.reshape(-1, 3) @ world[:3, :3].T + world[:3, 3])
            triangles.append(t.reshape(-1, 3) + base)
            owners.append(np.full(n, k, np.int32))
            base += n
        if not triangles:
            raise ValueError("empty mesh")
        self.p = np.vstack(points)
        self.t = np.vstack(triangles)
        self.owner = np.concatenate(owners)
        self.used = np.unique(self.t)
        self.size = float(np.linalg.norm(np.ptp(self.p[self.used], axis=0)))
        if not np.isfinite(self.size) or not self.size:
            raise ValueError("invalid mesh bounds")

    def edges(self):
        edges = self.t[:, [[0, 1], [1, 2], [2, 0]]].reshape(-1, 2)
        return np.unique(np.sort(edges, axis=1), axis=0)

    def weld(self):
        # Collapse exact duplicates first, then compare nearby points across rounding bins.
        unique, ids = np.unique(self.p[self.used], axis=0, return_inverse=True)
        points = ((unique - unique[0])/self.size).tolist()
        tree = KDTree(len(points))
        for i, point in enumerate(points):
            tree.insert(point,i)
        tree.balance()
        mapped = np.arange(len(points))
        for i, point in enumerate(points):
            if mapped[i] != i:
                continue
            for _, j, _ in tree.find_range(point, 1e-6):
                if j > i and mapped[j] == j:
                    mapped[j] = i
        groups = np.full(len(self.p), -1, np.int64)
        groups[self.used] = mapped[ids.reshape(-1)]
        return groups
