"""The skin of a model taken apart: each map by itself on the thing, all of them under one small lamp, the hollows and the edges close; and what can be counted, part by part.
Given the model as it was before the wear, it says where the marks lie: on what stands out, on calm places, or in hollows where nothing rubs."""
import json
import os

import bpy
import numpy as np
from mathutils import Vector

from away import SRGB, far, sketched, use
from glb.main import bring, readable
from glbfile import Glb
from grain import against, alike, crops, kept, regions
from layout import density
from pictures import covers, read
from plain import VIEWS, Camera, lit, png, straight
from seen import points_a_mm
from skin import Guide, Skin

WEAR = ("hollow", "rim", "much")
ROLES = ("model", "before", "was")


def run(job):
    baked = {}
    for f in job.files.get("baked") or []:
        for k in ("Parts", "Curvature", "AO", "Normal"):
            if f.endswith(f"_{k}.png"):
                baked.setdefault(k, []).append(f)
    names = next((json.load(open(f, encoding="utf-8-sig")) for f in job.files.get("baked") or [] if f.endswith(".json")), None) or {}
    soft = set(names.pop("*", {}).get("soft", []))
    names = names if "Parts" in baked else {}
    with readable(job, *ROLES) as at:
        now, before, was = (loaded(at(job.files[r][0])) if job.files.get(r) else None for r in ROLES)
        if not now.things:
            raise ValueError("there is no mesh in the model")
        hung = shaded(at(job.files.model[0]))
    for x in (before, was):
        if x:
            x.hide(True)
    over = {}
    if job.files.get("masks") and job.files.get("plan"):        # what lay put over the parts, each stuff by its colour
        with open(job.files.plan[0], encoding="utf-8-sig") as f:
            over = covers(json.load(f))
        baked["Masks"] = job.files.masks
    guide = Guide(baked, [m.name for m, *_ in now.mats]) if baked else None
    cam = Camera(now.points(), job.out, job.set.size)
    seen = measure(now, before, guide, cam)
    counted(job, seen, names, over)
    worn(job, seen, before, baked, names, soft)
    dark(job, now, cam, seen, hung)
    grain(job, now, was, guide, names)
    away(job, now, cam, guide, names)
    show(job, now, cam, seen if "AO" in baked or "Curvature" in baked else None)


def loaded(path):
    there = {x.name for some in (bpy.data.objects, bpy.data.materials) for x in some}
    return Skin(bring(path), there)


def shaded(path):
    """The materials of the file as it is that lack their shade; None: such a file cannot say it."""
    ext = os.path.splitext(path)[1].lower()
    if ext not in (".glb", ".gltf"):
        return None
    j = Glb(path).j if ext == ".glb" else json.load(open(path, encoding="utf-8-sig"))
    mats, used = j.get("materials", []), {p.get("material", -1) for m in j.get("meshes", []) for p in m["primitives"]}
    return [mats[i].get("name", str(i)) if i >= 0 else "-" for i in sorted(used) if i < 0 or mats[i].get("occlusionTexture", {"strength": 0}).get("strength", 1) == 0]


def dark(job, skin, cam, seen, hung):
    """Is the shade in the hand-over itself, and does it do anything? Two sides under an even sky, without it and with it."""
    if hung is None:
        job.unchecked("shade", "noShade")
    elif hung:
        job.find("shade", n=len(hung), vars={"names": ", ".join(hung[:8])})
    elif np.ptp(np.percentile(seen["shade"], (1, 99))) < 0.03:
        job.find("shade", say="shade.blank", shot="shade.png")
    if not job.set.lamps:
        return
    row = []
    for v in job.set.views[:2]:
        cam.turn(VIEWS[v])
        a = {}
        for k in ("colour", "relief", "shade"):
            skin.wear(k)
            a[k] = cam.shot(4)
        sky = 0.7 + 0.3 * (straight(a["relief"]) @ cam.axes.T)[..., 1:2]
        for shade in (1, a["shade"][..., :1]):
            row += [on_ground(np.dstack([a["colour"][..., :3] * sky * shade, a["colour"][..., 3]]), True), np.full((cam.side, 4, 3), 0.03)]
    job.image("shade.png", png(np.hstack(row[:-1])))


def grain(job, now, was, guide, names):
    """What the maps themselves tell: against the baked relief, against the hand-over before."""
    look = (lambda mat: guide.pixels("Parts", mat)) if names else None
    mine = regions(now, names, look)
    held, old = mine, {}
    if was and names and alike(now, was):
        old = regions(was, names, look)
    elif was:                                       # another layout: the map of the parts does not fit the old one, so mesh against mesh, in millimetres
        held, old = regions(now, {}, None), regions(was, {}, None)
    if mine and guide and "Normal" in guide.maps:
        kept(job, mine, lambda mat: guide.pixels("Normal", mat))
    else:
        job.unchecked("relief", "noNormal" if mine else "noMaps")
    if not was or not set(old) & set(held):
        return job.unchecked("poorer", "noMaps" if was else "noWas")
    table, lost, changed = against(job, held, old)
    job.file("against.json", json.dumps(table, ensure_ascii=False, indent=1))
    if lost or changed:
        job.image("was.png", png(crops(held, old, lost + [n for n in changed if n not in lost])))


def away(job, now, cam, guide, names):
    """As others see it: beside the sketch, and from afar on its way."""
    if not job.files.get("sketch"):
        job.unchecked("sketch", "noSketch")
    elif job.on("sketch"):
        a = sketched(job, now, cam, guide, names, read(job.files.sketch[0]))
        if a is not None:
            job.image("sketch.png", png(a))
    if job.on("shimmer"):
        laid = now.parts()
        side = max([a.shape[0] for m in now.maps().values() for a in m.values() if a is not None], default=0)
        if job.set.far and laid and side:
            high = job.set.far
            if job.files.get("seen"):               # as many points as it takes in the picture of the one who uses it
                points = now.points() * 1000
                high = int(np.clip(points_a_mm(job.files.seen[0], points) * np.ptp(points, axis=0).max(), 32, 480))
            job.image("far.png", png(far(job, now, job.set.views[0], density(laid, side), high)))
        else:
            job.unchecked("shimmer", "noMaps" if job.set.far else "noFar")
    use(cam)


def measure(now, before, guide, cam):
    """Every point of eight pictures: colour as it is stored, smoothness, metal, and what the baked maps say of the place."""
    rows = {}
    def take(k, a, ok):
        rows.setdefault(k, []).append(a[ok])
    for name, d in VIEWS.items():
        cam.turn(d)
        now.wear("colour")
        a = cam.shot(1)
        ok = a[..., 3] > 0.99
        take("colour", SRGB(a[..., :3]), ok)
        now.wear("maps", guide)
        a = cam.shot(1)
        take("smooth", a[..., 0], ok), take("metal", a[..., 1], ok)
        if guide and "Curvature" in guide.maps:
            take("curve", a[..., 2], ok)
        for k in ("Parts", "AO", "Masks"):
            if guide and k in guide.maps:
                now.wear(k, guide)
                take(k, cam.shot(1)[..., :3], ok)
        now.wear("shade")
        take("shade", cam.shot(1)[..., 0], ok)
        ys, xs = np.nonzero(ok)
        take("view", np.full(ok.shape, list(VIEWS).index(name)), ok), rows.setdefault("at", []).append(np.stack([xs, ys], 1))
        if before:
            now.hide(True), before.hide(False)
            before.wear("colour")
            take("colour0", SRGB(cam.shot(1)[..., :3]), ok)
            before.wear("maps")
            a = cam.shot(1)
            take("smooth0", a[..., 0], ok), take("metal0", a[..., 1], ok)
            now.hide(False), before.hide(True)
    return {k: np.concatenate(v) for k, v in rows.items()}


def counted(job, seen, names, over):
    whole = np.ones(len(seen["smooth"]), bool)
    parts = {n: np.abs(seen["Parts"] * 255 - c).max(1) < 2.5 for n, c in names.items()}
    if over:
        parts = {f"{n or '*'}{end}": m & on for n, m in (parts or {"": whole}).items() for end, on in split(seen["Masks"] * 255, over) if not end or (m & on).any()}
    small = [n for n, m in parts.items() if m.sum() <= 40]                # hidden, or a few points of the pictures: nothing can be said of them
    if small:
        job.fact("unseen", n=len(small), names=", ".join(small))
    parts = {n: m for n, m in parts.items() if n not in small} or {"": whole}
    table = {}
    for n in sorted(parts, key=lambda n: -int(parts[n].sum())):
        m = parts[n]
        lo, mid, hi = np.percentile(seen["smooth"][m], (10, 50, 90))
        table[n or "*"] = {"smoothness": [round(float(x), 3) for x in (lo, mid, hi)], "metal": round(float(100 * (seen["metal"][m] > 0.5).mean()), 1), "colour": [int(x) for x in np.median(seen["colour"][m], 0) * 255]}
        if len(table) <= 16:
            job.fact("part", part=n or "-", lo=f"{lo:.2f}", mid=f"{mid:.2f}", hi=f"{hi:.2f}", metal=table[n or "*"]["metal"], colour=" ".join(map(str, table[n or "*"]["colour"])))
    job.file("parts-measured.json", json.dumps(table, ensure_ascii=False, indent=1))
    if job.on("flat"):
        dull = [n for n, t in table.items() if t["smoothness"][2] - t["smoothness"][0] < job.of("flat").spread]
        if dull:
            job.find("flat", n=len(dull), vars={"names": ", ".join(dull[:8])})
        if names:
            job.seen("flat", len(parts), len(parts) + len(small))
    if job.on("alike"):
        mids = [t["smoothness"][1] for t in table.values()]
        if len(mids) < 2:
            job.unchecked("alike", "oneType")
        elif max(mids) - min(mids) < job.of("alike").apart:
            job.find("alike", measured=max(mids) - min(mids), limit=job.of("alike").apart)
    if job.on("haze"):
        share = 100 * float(((seen["metal"] > 0.1) & (seen["metal"] < 0.9)).mean())
        if share >= job.of("haze").least:
            job.find("haze", measured=share, limit=job.of("haze").least, unit="%")
    if job.on("extreme"):
        e, bright = job.of("extreme"), seen["colour"].max(1) * 255
        for way, mask in (("dark", bright < e.dark), ("bright", seen["colour"].min(1) * 255 > e.bright)):
            share = 100 * float(mask.mean())
            if share >= e.least:
                job.find("extreme", measured=share, limit=e.least, unit="%", key=way, vars={"way": way})


def split(look, over):
    """Where the part itself is bare, and where each of the coverings lies on it."""
    by = {f" + {n}": np.abs(look - c).max(1) < 2.5 for n, c in over.items()}
    return [("", ~np.any(list(by.values()), 0)), *by.items()]


def worn(job, seen, was, baked, names, soft):
    if not was or "Curvature" not in baked:
        for c in WEAR:
            job.unchecked(c, "noBefore" if not was else "noCurve")
        return
    light = lambda c: c @ np.array([0.3, 0.59, 0.11])
    paler, metal = light(seen["colour"]) - light(seen["colour0"]), seen["metal"] - seen["metal0"]
    marked = (np.abs(seen["colour"] - seen["colour0"]).max(1) > 0.06) | (np.abs(seen["smooth"] - seen["smooth0"]) > 0.08) | (np.abs(metal) > 0.3)
    rubbed = marked & ((paler > 0.05) | (metal > 0.3))
    deep = seen["curve"] < 0.46
    if "AO" in seen:
        deep |= seen["AO"][:, 0] < 0.55
    out = (seen["curve"] > 0.58) & ~deep
    for n, c in names.items():             # what is soft bends everywhere: it has no edges to be rubbed
        if n in soft or n.split("__")[0] in soft:
            out = out & (np.abs(seen["Parts"] * 255 - c).max(1) >= 2.5)
    job.fact("marked", round(100 * float(marked.mean()), 1), "%")
    if rubbed.sum() > 50:
        of = lambda m: round(100 * float((rubbed & m).sum() / rubbed.sum()), 1)
        job.fact("lies", out=of(out), calm=of(~out & ~deep), deep=of(deep))
        if job.on("hollow") and of(deep) >= job.of("hollow").least:
            i = np.flatnonzero(rubbed & deep)
            view = np.bincount(seen["view"][i]).argmax()
            job.find("hollow", measured=of(deep), limit=job.of("hollow").least, unit="%", place=list(VIEWS)[view], where={"view": list(VIEWS)[view]})
    else:
        job.unchecked("hollow", "noMarks")
    if job.on("rim") and out.sum() > 200:
        share = 100 * float((rubbed & out).sum() / out.sum())
        if share > job.of("rim").most:
            job.find("rim", measured=share, limit=job.of("rim").most, unit="%")
    if job.on("much") and 100 * marked.mean() > job.of("much").most:
        job.find("much", measured=100 * float(marked.mean()), limit=job.of("much").most, unit="%")


# ---- pictures ----
GROUND = 0.09


def on_ground(a, colour=False):
    c = a[..., :3]
    return (SRGB(np.clip(c, 0, None)) if colour else c) * a[..., 3:] + GROUND * (1 - a[..., 3:])


class Lamps:
    def __init__(self, cam):
        self.cam, s = cam, bpy.context.scene
        s.world = bpy.data.worlds.new("w")
        s.world.use_nodes = True
        self.sky = next(x for x in s.world.node_tree.nodes if x.type == "BACKGROUND")
        self.o = bpy.data.objects.new("lamp", bpy.data.lights.new("lamp", "AREA"))
        self.o.data.shape = "DISK"
        s.collection.objects.link(self.o)
        s.cycles.use_denoising = True

    def set(self, way, span=None):
        """way: where the lamp stands, to the right, up, to the eye; None: soft light from everywhere."""
        self.sky.inputs[1].default_value, self.sky.inputs[0].default_value = (1.0, (0.75, 0.75, 0.75, 1)) if way is None else (1.0, (0.06, 0.06, 0.065, 1))
        self.o.hide_render = way is None
        if way is None:
            return
        far = self.cam.wide * 1.5
        d = (Vector(self.cam.axes.T @ np.array(way, float))).normalized()
        mid = self.cam.point(0.5, 0.5) + self.cam.d * self.cam.wide
        self.o.location = mid + d * far
        self.o.rotation_euler = d.to_track_quat("Z", "Y").to_euler()
        self.o.data.size, self.o.data.energy = far * 0.12, far * far * 34


def show(job, skin, cam, seen):
    rows, side = [], job.set.size
    line = lambda a: np.hstack([x for p in a for x in (p, np.full((side, 4, 3), 0.03))][:-1])
    for v in job.set.views:
        cam.turn(VIEWS[v])
        skin.wear("colour")
        row = [on_ground(cam.shot(4), True)]
        skin.wear("maps")
        a = cam.shot(4)
        row += [on_ground(np.dstack([a[..., k]] * 3 + [a[..., 3]])) for k in (0, 1)]
        skin.wear("relief")
        a = cam.shot(4)
        n, ok = straight(a) @ cam.axes.T, a[..., 3] > 0.99
        row += [np.where(ok[..., None], lit(n, ok, (-0.8, 0.45, 0.4)), GROUND)]
        rows.append((v, row))
    lamps = Lamps(cam)
    skin.wear("all")
    lamps.set(None)
    for v, row in rows:
        cam.turn(VIEWS[v])
        row.append(on_ground(cam.shot(24), True))
    job.image("maps.png", png(np.vstack([line(r) for _, r in rows][::-1])))
    if job.set.lamps:
        sheets = []
        for v in job.set.views[:2]:
            cam.turn(VIEWS[v])
            row = []
            for way in ((-0.7, 0.8, 0.8), (0.9, 0.5, 0.6), (0.1, 1, 0.15), (0.75, 0.35, -0.8)):
                lamps.set(way)
                row.append(on_ground(cam.shot(32), True))
            sheets.append(line(row))
        job.image("lamp.png", png(np.vstack(sheets[::-1])))
    if job.set.close and seen is not None:
        close(job, skin, cam, lamps, seen, line)


def close(job, skin, cam, lamps, seen, line):
    """The deepest places that can be seen and the sharpest edges, each under the lamp and its smoothness beside it."""
    deps, scene, sheets = bpy.context.evaluated_depsgraph_get(), bpy.context.scene, []
    deep = -seen["AO"][:, 0] if "AO" in seen else 0.5 - seen["curve"]
    for score, ok in ((deep, deep > (-0.8 if "AO" in seen else 0.03)), (seen.get("curve", deep), seen.get("curve", deep) > 0.58)):
        taken, row = [], []
        order = np.argsort(-score)
        for i in order[ok[order]][::7][:4000]:
            if len(taken) >= job.set.close:
                break
            cam.turn(VIEWS[list(VIEWS)[seen["view"][i]]])
            u, v = (seen["at"][i] + 0.5) / cam.side
            hit, p, n, *_ = scene.ray_cast(deps, cam.point(u, v), cam.d)
            if hit and all((p - q).length > cam.wide * 0.22 for q, *_ in taken):
                taken.append((p.copy(), cam.d.copy(), n.copy()))
        for p, d, n in taken:
            cam.turn(d, at=p, span=cam.wide * 0.16)
            skin.wear("all")
            lamps.set(cam.axes @ np.array(n) + [-0.5, 0.6, 0.2])       # the lamp stands over the place itself, a little aside
            row.append(on_ground(cam.shot(32), True))
            skin.wear("maps")
            a = cam.shot(4)
            row.append(on_ground(np.dstack([a[..., 0]] * 3 + [a[..., 3]])))
        while row and len(row) < job.set.close * 2:
            row.append(np.full_like(row[0], GROUND))
        if row:
            sheets.append(line(row))
    if sheets:
        job.image("close.png", png(np.vstack(sheets[::-1])))
