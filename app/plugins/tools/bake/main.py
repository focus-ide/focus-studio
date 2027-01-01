"""The maps of a light model, taken from a heavy one of the same thing: relief, shade, what stands out and what lies deep, which part is where.
Then both are looked at from all sides with one light: does the light one bend it as the heavy one does?"""
import json
import math
import os

import bpy
import numpy as np

from compare import compare
from files import light_glb, with_normals
from glb.main import bring
from marks import BASE, marked
from plain import png
from rays import Baker
from shapes import Low, heavy


def run(job):
    s, name = job.set, os.path.splitext(os.path.basename(job.files.model[0]))[0]
    glb = light_glb(job)
    try:
        lows = [Low(o) for o in bring(glb) if o.type == "MESH" and len(o.data.polygons)]
        for o in list(bpy.data.objects):
            bpy.data.objects.remove(o)
        bare = [x.name for x in lows if x.uv is None]
        if bare or not lows:
            job.find("uv", n=max(1, len(bare)), vars={"names": ", ".join(bare[:6]) or "-"})
            return rest(job, ("edges", "missed", "turned", "relief", "apart", "partners", "plan"), "noUv")
        highs = [h for f in job.files.high for h in heavy(f)]
        if not highs:
            raise ValueError("there is no mesh in the heavy model")
        whole = np.vstack([x.v for x in lows])
        size = float(np.linalg.norm(np.ptp(whole, axis=0)))
        hard_edges(job, lows)
        marks = marked(job, highs)
        groups = pair(job, lows, highs)
        baker = Baker(job, groups, highs, size)
        fits(job, groups, size)
        out = baker.maps()
        missed(job, baker)
        if baker.thin:
            job.fact("thin", names=", ".join(f"{n} {v:.0f} %" for n, v in baker.thin.items()))
        taken, which = {}, {}
        for (group, kind), a in out.items():
            f = f"{name}{'' if group is None else '_' + group}_{dict(normal='Normal', ao='AO', curvature='Curvature', parts='Parts')[kind]}.png"
            if kind == "normal":
                taken[group] = png(a, 8)
                if s.green == "down":
                    a = a * [1, -1, 1] + [0, 1, 0]
            to = job.file(f, png(a, int(s.bits) if kind == "normal" else 8))
            if kind == "parts":
                which[group] = to
        if "parts" in s.maps:
            job.file("parts.json", json.dumps({**baker.colours, **({"*": marks} if any(marks.values()) else {})}, ensure_ascii=False, indent=1))
        job.fact("size", s.size, "px")
        job.fact("way", len(groups))
        if not taken:
            return rest(job, ("turned", "relief"), "noNormal")
        with_normals(glb, job.file(f"{name}.glb"), taken)
        compare(job, job.file(f"{name}.glb"), highs, groups, which, baker.colours)
    finally:
        if glb != job.files.model[0] and os.path.exists(glb):
            os.remove(glb)


def rest(job, checks, why):
    for c in checks:
        job.unchecked(c, why)


def hard_edges(job, lows):
    """An edge where the light breaks and the layout does not: both sides share their points of the map, and the map cannot hold two directions in one point."""
    if not job.on("edges"):
        return
    limit, bad, total, worst = job.of("edges"), 0.0, 0.0, None
    for x in lows:
        a, b, _, broken, cut = x.borders(math.cos(math.radians(limit.angle)))
        long = np.linalg.norm(x.v[a] - x.v[b], axis=1)
        total += float(long.sum())
        long = long * (broken & ~cut)
        bad += float(long.sum())
        if long.any() and (worst is None or long.max() > worst[0]):
            i = long.argmax()
            worst = long[i], x, (x.v[a[i]] + x.v[b[i]]) / 2
    share = 100 * bad / total if total else 0
    if worst and share >= limit.least:
        job.find("edges", measured=share, limit=limit.least, unit="%", place=worst[1].name, vars={"mm": bad * 1000}, where=here(worst[2]))


def here(p):
    """Of Blender's axes to those of the file: metres, Y up."""
    return {"point": [round(float(p[0]), 5), round(float(p[2]), 5), round(float(-p[1]), 5)]}


class Group:
    """What is taken together: a piece of the light model and the heavy parts that belong to it, so that no neighbour leaves its print."""
    def __init__(self, low, highs):
        self.low, self.highs, self.name = low, highs, low.name


def pair(job, lows, highs):
    way = job.set.pairs
    if way == "all":
        return [Group(x, highs) for x in lows]
    of = {}
    for h in highs:
        of.setdefault(BASE(h.name), []).append(h)
    named = [BASE(x.name) in of for x in lows]
    if way == "names" or any(named):
        lost = [n for n in of if n not in {BASE(x.name) for x in lows}]
        alone = [x for x, ok in zip(lows, named) if not ok]
        if lost or alone:
            job.find("partners", n=len(lost) + len(alone), vars={"lost": ", ".join(lost[:8]) or "-", "alone": ", ".join(x.name for x in alone[:8]) or "-"})
        left = nearest(alone, [h for n in lost for h in of[n]])      # a name written wrong: what is left over on both sides belongs together
        return [Group(x, of[BASE(x.name)] if ok else left[alone.index(x)] or highs) for x, ok in zip(lows, named)]
    # no names to go by: each heavy part belongs to the piece of the light model it lies nearest to
    pieces = [p for x in lows for p in x.pieces()]
    if len(pieces) < 2 or len(highs) < 2 or len(pieces) > 400:
        return [Group(x, highs) for x in lows]
    return [Group(p, m or highs) for p, m in zip(pieces, nearest(pieces, highs))]


def nearest(pieces, highs):
    """For each piece the heavy parts that lie nearer to it than to any other."""
    trees, mine = [p.tree() for p in pieces], [[] for _ in pieces]
    for h in highs if pieces else []:
        pts = h.some(300)
        far = [np.median([1e9 if d is None else d for d in (t.find_nearest(p)[3] for p in pts)]) for t in trees]
        mine[int(np.argmin(far))].append(h)
    return mine


def fits(job, groups, size):
    """How far the heavy one stands off the light one: the outline is lost there, no map brings it back."""
    if not job.on("apart"):
        return
    limit, worst = job.of("apart").far, max(groups, key=lambda g: max(g.out, g.deep))
    far = max(worst.out, worst.deep)
    job.fact("off", 1000 * far, "mm")
    if 100 * far / size >= limit:
        job.find("apart", measured=100 * far / size, limit=limit, unit="%", place=worst.name, vars={"mm": far * 1000}, where=here(worst.at))


def missed(job, baker):
    if not job.on("missed"):
        return
    limit, share, where = job.of("missed").least, baker.lost_share(), baker.lost_most()
    job.fact("missed", round(share, 3), "%")
    if share >= limit and where:
        g, uv, p = where
        job.find("missed", measured=share, limit=limit, unit="%", place=g.name, where={**here(p), "uv": [round(uv[0], 4), round(1 - uv[1], 4)]})
