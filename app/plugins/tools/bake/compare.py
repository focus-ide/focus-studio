"""The heavy model and the light one with its new map, as the file gives it back, from the same sides: which way does the surface look at each point of the picture?"""
import math
import os

import bpy
import numpy as np
from mathutils import Matrix, Vector

from files import png
from glb.main import bring
from rays import paint

SIDE = 560
VIEWS = {"front": (0, 1, 0), "left": (-1, 0, 0), "back": (0, -1, 0), "right": (1, 0, 0), "top": (0, 0, -1), "bottom": (0, 0, 1), "quarter": (-0.66, 0.66, -0.36), "quarter back": (0.66, -0.66, -0.36)}


def looks(m, n, links, colour, picture=None):
    """The direction of the surface as a colour, with the map if there is one."""
    way = n.new("ShaderNodeNewGeometry").outputs["Normal"]
    if picture:
        tex, bend = n.new("ShaderNodeTexImage"), n.new("ShaderNodeNormalMap")
        tex.image = picture
        links.new(tex.outputs[0], bend.inputs["Color"])
        way = bend.outputs[0]
    half = n.new("ShaderNodeVectorMath")
    half.operation = "MULTIPLY_ADD"
    links.new(way, half.inputs[0])
    half.inputs[1].default_value = half.inputs[2].default_value = (0.5, 0.5, 0.5)
    links.new(half.outputs[0], colour)


def compare(job, path, highs, groups, size):
    if not (job.on("turned") or job.on("relief") or job.set.shots):
        return
    s = bpy.context.scene
    light = [o for o in bring(path) if o.type == "MESH"]
    mapped, naked = {}, paint("naked", lambda m, n, l, c: looks(m, n, l, c))
    own = [[x.material for x in o.material_slots] for o in light]
    for m in {m for ms in own for m in ms if m}:
        tex = next((x.image for x in m.node_tree.nodes if x.type == "TEX_IMAGE" and any(l.to_node.type == "NORMAL_MAP" for l in x.outputs[0].links)), None)
        if tex:
            tex.colorspace_settings.name = "Non-Color"
        mapped[m.name] = paint("mapped " + m.name, lambda m2, n, l, c, tex=tex: looks(m2, n, l, c, tex))
    dense = paint("dense", lambda m, n, l, c: looks(m, n, l, c))
    for h in highs:
        h.o.data.materials.clear()
        h.o.data.materials.append(dense)
    pts = np.array([(o.matrix_world @ v.co)[:] for o in light for v in o.data.vertices])
    mid, wide = (pts.min(0) + pts.max(0)) / 2, float(np.linalg.norm(np.ptp(pts, axis=0))) * 1.02
    cam = bpy.data.objects.new("cam", bpy.data.cameras.new("cam"))
    s.collection.objects.link(cam)
    s.camera, cam.data.type, cam.data.clip_end = cam, "ORTHO", wide * 10
    s.render.resolution_x = s.render.resolution_y = SIDE
    s.render.film_transparent, s.cycles.samples, s.render.image_settings.file_format = True, 8, "OPEN_EXR"
    s.render.image_settings.color_depth = "32"

    def shot(which):
        for h in highs:
            h.o.hide_render = which != "heavy"
        for o, ms in zip(light, own):
            o.hide_render = which == "heavy"
            for slot, m in zip(o.material_slots, ms):
                slot.material = naked if which == "naked" or not m else mapped[m.name]
        f = os.path.join(job.out, ".shot.exr")
        s.render.filepath = f
        bpy.ops.render.render(write_still=True)
        im = bpy.data.images.load(f)
        a = np.empty(SIDE * SIDE * 4, np.float32)
        im.colorspace_settings.name = "Non-Color"
        im.pixels.foreach_get(a)
        bpy.data.images.remove(im)
        os.remove(f)
        a = a.reshape(SIDE, SIDE, 4)
        ok = a[..., 3] > 0.99
        n = a[..., :3] * 2 - 1
        return n / np.maximum(np.linalg.norm(n, axis=2, keepdims=True), 1e-6), ok

    seen = off = bent = turned = 0
    worst, wrong, sheets, limit = None, None, [], job.of("relief").angle
    for name, d in VIEWS.items():
        d = Vector(d).normalized()
        x = d.cross(Vector((0, 0, 1)) if abs(d.z) < 0.99 else Vector((0, 1 if d.z < 0 else -1, 0))).normalized()
        up = x.cross(d)
        flat = np.array([x[:], up[:], (-d)[:]])
        across = pts @ flat[:2].T
        cam.data.ortho_scale = float(np.ptp(across, axis=0).max()) * 1.08
        c = Vector(mid) @ x * x + Vector(mid) @ up * up
        spot = (across.max(0) + across.min(0)) / 2
        cam.matrix_world = Matrix.Translation(x * float(spot[0]) + up * float(spot[1]) + d * (Vector(mid).dot(d) - wide)) @ Matrix((x, up, -d)).transposed().to_4x4()
        (heavy, ok1), (lite, ok2), (bare, ok3) = shot("heavy"), shot("mapped"), shot("naked")
        ok = inner(ok1 & ok2 & ok3, 2)
        # the outline of the light one lies a point beside that of the heavy one: the nearest of the neighbours counts
        near = np.max([(np.roll(heavy, (dy, dx), (0, 1)) * lite).sum(2) for dy in (-1, 0, 1) for dx in (-1, 0, 1)], axis=0)
        angle = np.degrees(np.arccos(np.clip(near, -1, 1))) * ok
        a, b = heavy - bare, lite - bare
        does = ok & (np.linalg.norm(a, axis=2) > 0.15)
        back = does & ((a * b).sum(2) < -0.02)
        seen, off, bent, turned = seen + int(ok.sum()), off + int((angle > limit).sum()), bent + int(does.sum()), turned + int(back.sum())

        def place(mask):
            n = mask[:SIDE // 20 * 20, :SIDE // 20 * 20].reshape(SIDE // 20, 20, SIDE // 20, 20).sum((1, 3))
            i, k = np.unravel_index(n.argmax(), n.shape)
            u = ((k + 0.5) * 20 / SIDE - 0.5) * cam.data.ortho_scale + spot[0], ((i + 0.5) * 20 / SIDE - 0.5) * cam.data.ortho_scale + spot[1]
            p = np.array(x[:]) * u[0] + np.array(up[:]) * u[1] + np.array(d[:]) * (float(Vector(mid).dot(d)) - wide)
            hit = [(g.low.tree().ray_cast(Vector(p), d), g) for g in groups] if n.max() else []
            hit = min((h for h in hit if h[0][0] is not None), key=lambda h: h[0][3], default=None)
            return int(n.max()), name, (hit[1].name if hit else ""), (hit[0][0] if hit else Vector(p))
        for mask, old in ((angle > limit, "worst"), (back, "wrong")):
            at = place(mask)
            if old == "worst":
                worst = at if at[0] and (worst is None or at[0] > worst[0]) else worst
            else:
                wrong = at if at[0] and (wrong is None or at[0] > wrong[0]) else wrong
        if job.set.shots:
            sheets.append(row(heavy @ flat.T, ok1, lite @ flat.T, ok2, angle, limit))
    share, over = 100 * off / max(1, seen), 100 * turned / max(1, bent)
    job.fact("differs", round(share, 2), "%")
    shots = ["relief-1.png", "relief-2.png"]
    if job.set.shots:
        for f, part in zip(shots, (sheets[:4], sheets[4:])):
            job.image(f, png(np.vstack(part[::-1])))
    names = list(VIEWS)
    for check, value, at in (("relief", share, worst), ("turned", over, wrong)):
        if not job.on(check):
            continue
        # a thing without relief cannot have it turned inside out
        if check == "turned" and bent < seen * 0.002:
            job.unchecked("turned", "smooth")
        elif at and value >= job.of(check).least:
            p = at[3]
            job.find(check, measured=value, limit=job.of(check).least, unit="%", place=at[2] or at[1], where={"view": at[1], "point": [round(p[0], 5), round(p[2], 5), round(-p[1], 5)]},
                     vars={"view": at[1]}, **({"shot": shots[names.index(at[1]) // 4]} if job.set.shots else {}))


def inner(ok, n):
    for _ in range(n):
        ok = ok & np.roll(ok, 1, 0) & np.roll(ok, -1, 0) & np.roll(ok, 1, 1) & np.roll(ok, -1, 1)
    return ok


def row(heavy, ok1, lite, ok2, angle, limit):
    """Heavy and light with the light from the left, both with the light from the right, and where they part. n: to the right, up, to the eye."""
    def lit(n, ok, lamp):
        lamp = np.array(lamp) / np.linalg.norm(lamp)
        half = lamp + [0, 0, 1]
        half /= np.linalg.norm(half)
        v = 0.1 + 0.62 * np.clip(n @ lamp, 0, 1) + 0.35 * np.clip(n @ half, 0, 1) ** 40
        return np.where(ok, np.clip(v, 0, 1) ** 0.8, 0.13)[..., None] * [1, 1, 1]
    part = np.clip(angle / (2 * limit), 0, 1)[..., None]
    grey = lit(heavy, ok1, (-0.7, 0.5, 0.5)) * 0.35 + 0.1
    heat = grey * (1 - part) + np.array([1, 0.25, 0.1]) * part
    line = np.full((SIDE, 4, 3), 0.05)
    left, right = (-0.8, 0.45, 0.4), (0.8, 0.45, 0.4)
    return np.hstack([lit(heavy, ok1, left), line, lit(lite, ok2, left), line, lit(heavy, ok1, right), line, lit(lite, ok2, right), line, heat])
