"""Pictures of materials laid on a model as lay.json says: each in millimetres of the thing and along its part, its grain bent over the relief that was baked, darker where that lies deep; and the model
with its new maps. It says where a drawing came out too fine, too coarse, across its part or too often."""
import json
import os
import re

import bpy
import numpy as np

from glb.main import bring
from glbfile import Glb, as_glb
from layout import parts
from pictures import read
from plain import png
from plan import Plan, load
from sheet import Sheet, part_of


def run(job):
    s = job.set
    name = s.name or os.path.splitext(os.path.basename(job.files.model[0]))[0]
    plan, src = Plan(job), as_glb(job, job.files.model[0])
    try:
        glb = Glb(src)
        glb.bare()
        mats, plain = glb.materials(), os.path.join(job.out, ".plain.glb")
        names = [m.get("name") or f"material{i}" for i, m in enumerate(mats)]
        for i, m in enumerate(mats):            # Blender gives names of its own where two are alike or there is none: for the reading each is a mere number
            m.clear(), m.update(name=str(i))
        glb.save(plain)
        try:
            things = parts(bring(plain))
        finally:
            os.remove(plain)
        if not things:
            raise ValueError("there is no mesh in the model")
        for p in things:
            p.m = np.array([int(n) for n in p.names])[np.clip(p.m, 0, len(p.names) - 1)]
        used = [i for i in range(len(mats)) if any((p.m == i).any() for p in things)]
        size = float(np.ptp(np.vstack([p.p.reshape(-1, 3) for p in things]), axis=0).max())
        colours = next((load(f) for f in job.files.baked if f.endswith(".json")), {})
        cloth = set(colours.pop("*", {}).get("soft", []))
        ways, seen, out = {}, Seen(), {}
        for m in used:
            sheet = Sheet(things, m, baked(job, names[m] if len(used) > 1 else None), colours, ways)
            cover(job, sheet, plan, size, seen, cloth)
            out[m] = {**sheet.maps_out(s.padding), "glass": sheet.glass, "marks": sheet.marks.reshape(sheet.side, sheet.side, 3) if plan.covers else None}
            if sheet.glass and float((sheet.solid[sheet.on.ravel()] > 0.99).mean()) > 0.02:
                job.find("mixed", place=names[m], key=names[m])
        told(job, plan, sheet, things, seen)
        write(job, Glb(src), name, out, names)
    finally:
        if src != job.files.model[0] and os.path.exists(src):
            os.remove(src)
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bring(job.file(f"{name}.glb"))
    bpy.ops.wm.save_as_mainfile(filepath=job.file(f"{name}.blend"), compress=True)


def baked(job, mat):
    """The maps of bake that belong to a material, or the one set for them all."""
    out = {}
    for kind in ("Normal", "AO", "Curvature", "Parts"):
        fits = [f for f in job.files.baked if f.endswith(f"_{kind}.png")]
        own = [f for f in fits if mat and f.endswith(f"_{mat}_{kind}.png")] or (fits if len(fits) == 1 else [])
        if own:
            out[kind] = read(own[0])
        elif fits:
            raise ValueError(f'there are {len(fits)} files _{kind}.png among baked and none is named after the material "{mat}"')
        elif kind in ("Normal", "AO"):
            raise ValueError(f"baked: the _{kind}.png of bake is missing")
    if job.set.green == "down":
        out["Normal"][..., 1] = 1 - out["Normal"][..., 1]
    return out


class Seen:
    """What was met over all sheets."""
    def __init__(self):
        self.names, self.bare, self.all, self.rims = {}, {}, {}, set()

    def met(self, name, idx):
        self.names[name] = self.names.get(name, 0) + len(idx)
        return len(idx)


def cover(job, sheet, plan, size, seen, cloth):
    """What the plan says, from the lowest layer up."""
    for n in sorted(plan.parts, key=lambda n: "__" in n):               # a detail of a part comes after the part
        idx = sheet.points(n)
        if seen.met(n, idx):
            sheet.put(idx, plan.along(n, plan.parts[n]), plan, size=size)
    for names, where, how in plan.over:
        for n in names:
            idx, base = sheet.points(n), plan.parts.get(n) or plan.parts.get(part_of(n))
            if not seen.met(n, idx):
                continue
            if "edges" in where and (n in cloth or part_of(n) in cloth):
                seen.rims.add(n)
                continue
            base, how = base and plan.along(n, base), how if not base or "along" not in base else {"along": base["along"], **how}
            how = plan.along(n, how)
            stuff = plan.stuffs[how["on"]]
            if stuff.edge:
                idx, given, w = sheet.edge(idx, where, how, stuff)
                more = {k: v for k, v in where.items() if k not in ("up", "border")}
                sheet.put(idx, how, plan, w * sheet.weight(idx, more, base, how, plan) if len(idx) else w, size, given, True)
            else:
                sheet.put(idx, how, plan, sheet.weight(idx, where, base, how, plan), size, mark=True)
    for n, at, how in plan.places:
        idx = sheet.points(n)
        if seen.met(n, idx):
            hit, given, w = sheet.once(idx, at, plan.along(n, how), plan)
            sheet.put(hit, {**how, "vary": 0}, plan, w, size, given, True)
    for i, p in enumerate(sheet.parts):
        mine = sheet.which == i
        seen.all[p.name] = seen.all.get(p.name, 0) + int(mine.sum())
        seen.bare[p.name] = seen.bare.get(p.name, 0) + int((mine & ~sheet.done).sum())


def told(job, plan, sheet, things, seen):
    lost, bare = [n for n, k in seen.names.items() if not k], [n for n, k in seen.bare.items() if k > 0.02 * max(1, seen.all[n])]
    if lost:
        job.find("names", n=len(lost), vars={"names": ", ".join(lost), "there": ", ".join(p.name for p in things)})
    if bare:
        job.find("bare", n=len(bare), vars={"names": ", ".join(bare)})
    if seen.rims:
        job.find("rims", n=len(seen.rims), vars={"names": ", ".join(sorted(seen.rims))})
    table, across = {}, job.of("across")
    for i, p in enumerate(things):
        # a thing of one mesh: what lies on it is named after the parts of the heavy model
        for n, how in plan.parts.items():
            whole = n == p.name
            if not whole and not (seen.names.get(n) and (part_of(n) == p.name or len(things) == 1 and n not in seen.all)):
                continue
            how = plan.along(n, how)
            stuff, way = plan.stuffs[how["on"]], sheet.way(i, how.get("along"))
            dense, area = sheet.dense(i, way), np.bincount(way.piece, way.area)
            one, sure, density = how["wide"] ** 2 * stuff.a.shape[0] / stuff.a.shape[1], way.area * (way.sure > 0.5), float(np.average(dense, weights=area + 1e-9))
            off = 0 if how.get("along") == "any" else 100 * float((sure * (way.off > across.angle)).sum() / max(sure.sum(), 1e-9))
            t = {"on": how["on"], "wide": how["wide"], "count": stuff.count, "density": density, "points": density * how["wide"] / stuff.count if stuff.count else None, "coarse": density * how["wide"] / stuff.a.shape[1],
                 "tiles": float(area.sum()) / one, "most": float(area.max()) / one, "off": off}
            if not whole:                   # a part of the mesh: as much of it as its points on the map say
                t["tiles"] = seen.names[n] / density ** 2 / one
                t["most"] = min(t["most"], t["tiles"])
            if stuff.none:
                t["count"] = t["points"] = None
                t["tiles"] = t["most"] = t["coarse"] = 0.0

            table[n] = {k: round(v, 2) if isinstance(v, float) else v for k, v in t.items()}
            job.fact("one", part=n, on=how["on"], dense=f"{density:.2f}", points=f"{t['points']:.1f}" if t["points"] else "-", tiles=f"{t['tiles']:.1f}", most=f"{t['most']:.1f}", off=f"{off:.0f}")
            def say(check, value, limit, bad, **more):
                if bad:
                    job.find(check, measured=round(value, 2), limit=limit, place=n, key=n, vars={"on": how["on"]}, **more)
            if t["points"]:
                say("fine", t["points"], job.of("fine").least, t["points"] < job.of("fine").least, unit="px")
            say("soft", t["coarse"], job.of("soft").most, t["coarse"] > job.of("soft").most)
            say("across", off, across.least, off > across.least, unit="%")
            say("repeat", t["most"], job.of("repeat").most, t["most"] > job.of("repeat").most * (1 + len(how["mix"])) and not how["middle"] and how["colour"] != "flat")
    job.file("laid.json", json.dumps(table, ensure_ascii=False, indent=1))


def write(job, glb, name, out, names):
    glb.bare()
    mats = glb.materials()
    for i, a in out.items():
        mat = re.sub(r'[\\/:*?"<>|]', "_", names[i])

        def put(kind, picture):
            job.file(f"{name}{'_' + mat if len(out) > 1 else ''}_{kind}.png", png(picture))
        clear, glows = a["solid"].min() < 0.99, a["glow"].max() > 0.004
        colour = a["rgb"] * (1 - 0.75 * (1 - a["ao"])) if job.set.shade == "colour" else a["rgb"]         # in the .glb it stays clean: there the shade has its own place
        if clear:                           # the alpha is taken: the smoothness goes with the metal
            put("AlbedoAlpha", np.dstack([colour, a["solid"]]))
            put("MetallicSmoothness", np.dstack([np.repeat(a["metal"], 3, 2), a["smooth"]]))
        else:
            put("AlbedoSmoothness", np.dstack([colour, a["smooth"]]))
            put("Metallic", a["metal"])
        put("AO", a["ao"])
        if a["marks"] is not None:
            job.file(f"{mat + '_' if len(out) > 1 else ''}masks.png", png(a["marks"]))
        put("Normal", a["normal"] if job.set.green == "up" else a["normal"] * [1, -1, 1] + [0, 1, 0])
        if glows:
            put("Emission", a["glow"])
        packed = glb.picture(f"{mat}_ORM", png(np.dstack([a["ao"], 1 - a["smooth"], a["metal"]])))
        new = {"pbrMetallicRoughness": {"baseColorTexture": glb.picture(f"{mat}_Colour", png(np.dstack([a["rgb"], a["solid"]]) if clear else a["rgb"])), "metallicRoughnessTexture": packed, "metallicFactor": 1, "roughnessFactor": 1},
               "normalTexture": glb.picture(f"{mat}_Normal", png(a["normal"])), "occlusionTexture": dict(packed)}
        if clear:
            new.update({"alphaMode": "BLEND"} if a["glass"] else {"alphaMode": "MASK", "alphaCutoff": 0.5})
        if glows:
            new.update(emissiveTexture=glb.picture(f"{mat}_Emission", png(a["glow"])), emissiveFactor=[1, 1, 1])
        for k, m in enumerate(mats):
            if k == i or k not in out and i == min(out):        # one that no part wears gets a set too: none is left pointing at pictures that are gone
                keep = {x: m[x] for x in ("name", "doubleSided") if x in m}
                m.clear()
                m.update({**keep, **new})
    glb.save(job.file(f"{name}.glb"))
