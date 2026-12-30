"""What the plan of the parts says of them: which are soft, which move or come off; and how thick a soft one is at each place."""
import json

import numpy as np

from cast import cast
from shapes import read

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


def thickness(h, near):
    """How far a ray may go behind the surface of a soft part without coming out on the other side of the cloth: half of what is behind it there, no more than near. Comes back: what tells it for places on the part."""
    p, far, cell = h.points(), 2 * near, near / 2
    n, some = read(h.o.data.vertex_normals, "vector", 3), np.random.default_rng(3).permutation(len(p))[:60000]
    p = p[some]
    hit, thick, *_ = cast(h.o, p - n[some] * near * 1e-3, -n[some], far)
    thick = np.where(hit, thick, far)
    # evened out over cells, or every thread of a weave would have a thickness of its own; both sides of the cloth say the same there
    low = p.min(0) - cell
    wide = np.ceil((p.max(0) - low) / cell).astype(np.int64) + 3
    key = lambda c: (c[..., 0] * wide[1] + c[..., 1]) * wide[2] + c[..., 2]
    keys, same = np.unique(key(np.floor((p - low) / cell).astype(np.int64)), return_inverse=True)
    mean = np.bincount(same, thick) / np.bincount(same)

    def tell(places):
        at = (places - low) / cell - 0.5
        c0 = np.floor(at).astype(np.int64)
        part, total, weight = at - c0, np.zeros(len(at)), np.zeros(len(at))
        for corner in np.ndindex(2, 2, 2):
            k = key(np.clip(c0 + corner, 0, wide - 1))
            i = np.minimum(np.searchsorted(keys, k), len(keys) - 1)
            w = np.prod(np.abs(part - (1 - np.array(corner))), 1) * (keys[i] == k)
            total, weight = total + w * mean[i], weight + w
        return np.minimum(np.where(weight > 1e-6, total / np.maximum(weight, 1e-6), 0) / 2, near).astype(np.float32)
    return tell
