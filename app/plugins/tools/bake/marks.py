"""What the plan of the parts says of them: which are soft, which move or come off; and how thick a soft one is at each place."""
import json

import bpy
import numpy as np
from mathutils.bvhtree import BVHTree

BASE = lambda n: n.split("__")[0].removesuffix("_high").removesuffix("_low").removesuffix("_LOD0")
SORTS = ("soft", "loose")


def marked(job, highs):
    """Each heavy part learns what it is: soft; alone: the name of the loose part it belongs to, None: it stands still. Comes back { "soft": [names], "loose": [names] }."""
    said = {k: set() for k in SORTS}
    for f in job.files.get("plan") or []:
        try:
            with open(f, encoding="utf-8-sig") as x:
                parts = json.load(x)["parts"]
            for p in parts:
                for k in SORTS:
                    if p.get(k) not in (None, True, False):
                        raise ValueError(f'"{k}" of {p["name"]} is true or false')
                    if p.get(k):
                        said[k].add(BASE(p["name"]))
        except (ValueError, KeyError, TypeError, AttributeError) as e:
            raise ValueError(f'the plan is {{ "parts": [ {{ "name": "Hood", "soft": true, "loose": false }} ] }}: {e!r}') from e
    there = {BASE(h.name) for h in highs}
    for h in highs:
        base = BASE(h.name)
        h.soft, h.alone = base in said["soft"], base if base in said["loose"] else None
    lost = sorted((said["soft"] | said["loose"]) - there)
    if lost:
        job.find("plan", n=len(lost), vars={"names": ", ".join(lost[:8])})
    out = {k: sorted(said[k] & there) for k in SORTS}
    for k in SORTS:
        if out[k]:
            job.fact(k, names=", ".join(out[k]))
    if job.files.get("plan") and not any(said.values()):
        job.fact("noMarks")
    return out


def measured(h, near, point):
    """For the shade of a soft part, at each of its points: "near", how far a ray may go behind the surface without coming out on the other side of the cloth, half of its thickness, and "sure":
    0 where that is finer than a point of the map (point: its width) and nothing can be told, 1 where it can. Comes back the share of the part that cannot be told."""
    me, p = h.o.data, h.points()
    n = np.empty(len(p) * 3, np.float32)
    me.vertex_normals.foreach_get("vector", n)
    n = n.reshape(-1, 3)
    bpy.context.view_layer.update()
    tree, far = BVHTree.FromObject(h.o, bpy.context.evaluated_depsgraph_get()), 2 * near
    some = np.random.default_rng(3).permutation(len(p))[:120000]
    a = p[some] - n[some] * near * 1e-3
    thick = np.array([far if d is None else d for d in (tree.ray_cast(q, w, far)[3] for q, w in zip(a.tolist(), (-n[some]).tolist()))], np.float32)
    # evened out over cells, or every thread of a weave would have a thickness of its own; both sides of the cloth say the same there
    cell = near / 2
    low = p.min(0) - cell
    wide = np.ceil((p.max(0) - low) / cell).astype(np.int64) + 2
    key = lambda c: (c[..., 0] * wide[1] + c[..., 1]) * wide[2] + c[..., 2]
    keys, same = np.unique(key(np.floor((p[some] - low) / cell).astype(np.int64)), return_inverse=True)
    mean = np.bincount(same, thick) / np.bincount(same)
    at = (p - low) / cell - 0.5
    c0 = np.floor(at).astype(np.int64)
    part, total, weight = at - c0, np.zeros(len(p)), np.zeros(len(p))
    for dx, dy, dz in np.ndindex(2, 2, 2):
        k = key(np.maximum(c0 + (dx, dy, dz), 0))
        i = np.minimum(np.searchsorted(keys, k), len(keys) - 1)
        w = np.prod(np.abs(part - (1 - np.array([dx, dy, dz]))), 1) * (keys[i] == k)
        total, weight = total + w * mean[i], weight + w
    reach = np.minimum(np.where(weight > 1e-6, total / np.maximum(weight, 1e-6), 0) / 2, near)
    sure = np.clip(reach / point - 1, 0, 1)
    for name, v in (("near", np.maximum(reach, near * 1e-3)), ("sure", sure)):
        me.attributes.new(name, "FLOAT", "POINT").data.foreach_set("value", v.astype(np.float32))
    return float((sure < 0.5).mean())
