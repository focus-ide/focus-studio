"""The skin of a model taken apart: each map by itself on the thing, all of them under one small lamp, the hollows and the edges close; and what can be counted, part by part.
Given the model as it was before the wear, it says where the marks lie: on what stands out, on calm places, or in hollows where nothing rubs."""
import json
import os

import bpy
import numpy as np
from mathutils import Vector

from glb.main import bring, readable
from plain import VIEWS, Camera, lit, looks, png, straight

WEAR = ("hollow", "rim", "much")


def run(job):
    baked = {k: f for f in job.files.get("baked") or [] for k in ("Parts", "Curvature", "AO") if f.endswith(f"_{k}.png")}
    names = next((json.load(open(f, encoding="utf8")) for f in job.files.get("baked") or [] if f.endswith(".json")), None)
    with readable(job, "model", "before") as at:
        now = Skin(bring(at(job.files.model[0])))
        was = Skin(bring(at(job.files.before[0]))) if job.files.get("before") else None
    if not now.things:
        raise ValueError("there is no mesh in the model")
    guide = Guide(baked) if baked else None
    cam = Camera(now.points(), job.out, job.set.size)
    if was:
        was.hide(True)
    seen = measure(now, was, guide, cam)
    counted(job, seen, names if "Parts" in baked else None)
    worn(job, seen, was, baked)
    show(job, now, cam, seen if "AO" in baked or "Curvature" in baked else None)


class Skin:
    """The materials of a model, each with a lamp of its own that can show one map alone."""
    def __init__(self, objects):
        self.things = [o for o in objects if o.type == "MESH"]
        self.mats = []
        for o in self.things:
            if not o.data.materials:
                o.data.materials.append(bpy.data.materials.new("none"))
            for slot in o.material_slots:
                slot.material = slot.material or bpy.data.materials.new("none")
        for m in {s.material for o in self.things for s in o.material_slots}:
            m.use_nodes = True
            n, links = m.node_tree.nodes, m.node_tree.links
            body = next((x for x in n if x.type == "BSDF_PRINCIPLED"), None) or n.new("ShaderNodeBsdfPrincipled")
            out = next((x for x in n if x.type == "OUTPUT_MATERIAL"), None) or n.new("ShaderNodeOutputMaterial")
            glow = n.new("ShaderNodeEmission")
            self.mats.append((m, n, links, body, out, glow))

    def points(self):
        return np.array([(o.matrix_world @ v.co)[:] for o in self.things for v in o.data.vertices])

    def hide(self, off):
        for o in self.things:
            o.hide_render = off

    def wear(self, what, guide=None):
        """what: all, colour, maps (smoothness, metal, curvature), guide (parts), shade (openness), relief."""
        for m, n, links, body, out, glow in self.mats:
            for l in list(glow.inputs[0].links):
                links.remove(l)
            links.new((body if what == "all" else glow).outputs[0], out.inputs[0])
            if what == "colour":
                feed(links, body.inputs["Base Color"], glow.inputs[0])
            elif what == "relief":
                half = n.new("ShaderNodeVectorMath")
                half.operation = "MULTIPLY_ADD"
                half.inputs[1].default_value = half.inputs[2].default_value = (0.5, 0.5, 0.5)
                bent = body.inputs["Normal"].links
                links.new(bent[0].from_socket if bent else n.new("ShaderNodeNewGeometry").outputs["Normal"], half.inputs[0])
                links.new(half.outputs[0], glow.inputs[0])
            elif what == "maps":
                join, less = n.new("ShaderNodeCombineColor"), n.new("ShaderNodeMath")
                less.operation = "SUBTRACT"
                less.inputs[0].default_value = 1
                feed(links, body.inputs["Roughness"], less.inputs[1])
                links.new(less.outputs[0], join.inputs[0])
                feed(links, body.inputs["Metallic"], join.inputs[1])
                if guide and "Curvature" in guide.maps:
                    links.new(guide.node(n, "Curvature"), join.inputs[2])
                links.new(join.outputs[0], glow.inputs[0])
            elif what in ("Parts", "AO"):
                links.new(guide.node(n, what), glow.inputs[0])


def feed(links, socket, to):
    if socket.links:
        links.new(socket.links[0].from_socket, to)
    else:
        to.default_value = socket.default_value


class Guide:
    """What was baked beside the relief, lying on the same layout."""
    def __init__(self, files):
        self.maps = {}
        for k, f in files.items():
            im = bpy.data.images.load(f)
            im.colorspace_settings.name = "Non-Color"
            self.maps[k] = im

    def node(self, n, k):
        tex = n.new("ShaderNodeTexImage")
        tex.image, tex.interpolation = self.maps[k], "Closest" if k == "Parts" else "Linear"
        return tex.outputs[0]


SRGB = lambda c: np.where(c <= 0.0031308, c * 12.92, 1.055 * np.clip(c, 1e-9, None) ** (1 / 2.4) - 0.055)


def measure(now, was, guide, cam):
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
        for k in ("Parts", "AO"):
            if guide and k in guide.maps:
                now.wear(k, guide)
                take(k, cam.shot(1)[..., :3], ok)
        ys, xs = np.nonzero(ok)
        take("view", np.full(ok.shape, list(VIEWS).index(name)), ok), rows.setdefault("at", []).append(np.stack([xs, ys], 1))
        if was:
            now.hide(True), was.hide(False)
            was.wear("colour")
            take("colour0", SRGB(cam.shot(1)[..., :3]), ok)
            was.wear("maps")
            a = cam.shot(1)
            take("smooth0", a[..., 0], ok), take("metal0", a[..., 1], ok)
            now.hide(False), was.hide(True)
    return {k: np.concatenate(v) for k, v in rows.items()}


def counted(job, seen, names):
    whole = np.ones(len(seen["smooth"]), bool)
    parts = {}
    for n, c in (names or {}).items():
        base = n.split("__")[0]
        mask = np.abs(seen["Parts"] * 255 - c).max(1) < 2.5
        parts[base] = parts[base] | mask if base in parts else mask
    parts = {n: m for n, m in parts.items() if m.sum() > 40} or {"": whole}
    table = {}
    for n, m in parts.items():
        lo, mid, hi = np.percentile(seen["smooth"][m], (10, 50, 90))
        table[n or "*"] = {"smoothness": [round(float(x), 3) for x in (lo, mid, hi)], "metal": round(float(100 * (seen["metal"][m] > 0.5).mean()), 1), "colour": [int(x) for x in np.median(seen["colour"][m], 0) * 255]}
        if len(table) <= 16:
            job.fact("part", part=n or "-", lo=f"{lo:.2f}", mid=f"{mid:.2f}", hi=f"{hi:.2f}", metal=table[n or "*"]["metal"], colour=" ".join(map(str, table[n or "*"]["colour"])))
    job.file("parts-measured.json", json.dumps(table, ensure_ascii=False, indent=1))
    if job.on("flat"):
        dull = [n for n, t in table.items() if t["smoothness"][2] - t["smoothness"][0] < job.of("flat").spread]
        if dull:
            job.find("flat", n=len(dull), vars={"names": ", ".join(dull[:8])})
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


def worn(job, seen, was, baked):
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
