"""Pictures of materials made ready to be laid on a model: the light on them taken out, no seam; and how each reads where it counts: in the points of the map and as
the one who holds the thing sees it."""
import json
import os

import numpy as np

from glb.main import bring, readable
from edge import edged
from layout import density, parts
from measure import Measured
from pictures import even, jpg, known, read, resized, stuffs_in, tile
from plain import png
from seen import points_a_mm

PANEL, SHEETS, BIG = 560, 8, 3
stem = lambda f: os.path.splitext(os.path.basename(f))[0]


def run(job):
    s, pictures = job.set, {stem(f): f for f in job.files.picture}
    stuffs = stuffs_in(job.files.get("list") or [])[0]
    missing(job, stuffs, pictures)
    things = []
    if job.files.get("model"):
        with readable(job, "model") as at:
            things = parts(bring(at(job.files.model[0])))
    points = np.vstack([p.p.reshape(-1, 3) for p in things]) if things else None
    eye = s.eye or (points_a_mm(job.files.seen[0], points) if things and job.files.get("seen") else 900 / max(float(np.ptp(points, axis=0).max()), 1e-6) if things else 2)
    sketch = read(job.files.sketch[0]) if job.files.get("sketch") else None
    names, each = sorted(pictures), -(-len(pictures) // SHEETS)
    told, rows, done = {}, [], []
    for i, id in enumerate(names):
        stuff = known(stuffs, id)
        own = {n.split("__")[0] for n in stuff.get("parts", [])}
        own = [p for p in things if p.name in own]
        dense = s.density or (density(own or things, s.size) if things else 4)
        plain = read(pictures[id])
        edge, once = id.endswith("_edge"), bool(stuff.get("once")) and not id.endswith("_edge")
        if edge:                    # it goes on to the sides only, and has no light over the whole of it that could be told from the stuff
            (t, jump, full), light = edged(plain), 0.0
        else:
            plain, light = even(plain)
            t, jump = (plain, 0.0) if once else tile(plain)
        cut = t.shape[1] / plain.shape[1]
        said = float(stuff["count"] or 0) * cut if "count" in stuff else None
        wide = float(stuff.get("wide") or s.wide) * cut          # the strip that lay over the other side is gone
        body = t[:max(full, 16), :, :3] if edge else t
        m = Measured(body, wide, dense, light, jump, said)
        shot = f"sheet-{i // each + 1}.jpg"
        m.tell(job, id, shot)
        done.append(m)
        told[id] = {**m.numbers(eye), "cut": round(cut, 5), **({"edge": True} if edge else {}), **({"once": True} if once else {"middle": [round(0.5 * plain.shape[1] / t.shape[1], 4), round(0.5 * plain.shape[0] / t.shape[0], 4)]})}
        job.fact("one", id=id, shot=shot, row=i % each + 1, wide=told[id]["wide"], dense=round(dense, 2), points=told[id]["points"] or "-", eye=round(eye, 2))
        job.file(f"{id}.png", png(t))
        rows.append(row(on_ground(t), wide, dense, eye, sketch))
        if len(rows) == each or i == len(names) - 1:
            jpg(job.image(shot), np.vstack([x for r in rows[::-1] for x in (r, np.full((4, r.shape[1], 3), 0.05))][:-1]))
            rows = []
    counted = [m for m in done if m.said != 0]                # what the list says has neither threads nor rings has nothing to count
    for check, of in (("fine", "points"), ("count", "found"), ("dots", "woven")):
        n = sum(bool(getattr(m, of)) for m in counted)
        if counted:
            job.seen(check, n, len(counted)) if n else job.unchecked(check, "noBeat")
    job.file("swatch.json", json.dumps(told, ensure_ascii=False, indent=1, default=float))


def on_ground(t):
    """What is clear shows a ground no stuff has."""
    return t if t.shape[2] == 3 else t[..., :3] * t[..., 3:] + np.array([0.1, 0.25, 0.32], np.float32) * (1 - t[..., 3:])


def missing(job, stuffs, pictures):
    lost = [i for i, x in stuffs.items() if i not in pictures and "parts" in x and x.get("picture") is not False]
    if lost:
        job.find("missing", n=len(lost), vars={"names": ", ".join(lost)})


def row(t, wide, dense, eye, sketch):
    """Four of them side by side; a piece of it in the points of the map, each three times as large; the same piece as the eye gets it; the sketch."""
    k, line = max(t.shape[:2]), np.full((PANEL, 4, 3), 0.05)
    four = np.tile(t, (2, 2, 1))
    out = [resized(four, (PANEL, PANEL), round=False), line]
    span = PANEL / BIG / dense                                                       # mm across the piece
    for d, sharp in ((dense, True), (eye, False)):
        n = max(4, round(wide * d)), max(4, round(wide * t.shape[0] / t.shape[1] * d))
        small, side = resized(t, n[::-1]), max(2, round(span * d))
        piece = np.take(np.take(small, np.arange(side), 0, mode="wrap"), np.arange(side), 1, mode="wrap")
        if sharp:
            at = (np.arange(PANEL) * side // PANEL)
            out.append(piece[at][:, at])
        else:
            out.append(resized(piece, (PANEL, PANEL), round=False))
        out.append(line)
    if sketch is not None:
        h, w = sketch.shape[:2]
        z = PANEL / max(h, w)
        small = resized(sketch, (max(1, round(h * z)), max(1, round(w * z))), round=False)
        paper = np.full((PANEL, PANEL, 3), 0.09, np.float32)
        y, x = (PANEL - small.shape[0]) // 2, (PANEL - small.shape[1]) // 2
        paper[y:y + small.shape[0], x:x + small.shape[1]] = small
        out += [paper, line]
    return np.hstack(out[:-1])
