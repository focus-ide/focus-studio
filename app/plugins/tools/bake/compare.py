"""The heavy model and the light one with its new map, as the file gives it back, from the same sides: which way does the surface look at each point of the picture?"""
import bpy
import numpy as np

from glb.main import bring
from marks import BASE
from plain import VIEWS, Camera, lit, looks, paint, png, straight

SIDE = 560


def compare(job, path, highs, groups, which, colours):
    """which: the pictures of the parts, by the name of a material, None: one for all; colours: of each part there."""
    if not (job.on("turned") or job.on("relief") or job.set.shots):
        return
    light = [o for o in bring(path) if o.type == "MESH"]
    mapped, naked = {}, paint("naked", lambda m, n, l, c: looks(m, n, l, c))
    own = [[x.material for x in o.material_slots] for o in light]
    for m in {m for ms in own for m in ms if m}:
        tex = next((x.image for x in m.node_tree.nodes if x.type == "TEX_IMAGE" and any(l.to_node.type == "NORMAL_MAP" for l in x.outputs[0].links)), None)
        if tex:
            tex.colorspace_settings.name = "Non-Color"
        mapped[m.name] = paint("mapped " + m.name, lambda m2, n, l, c, tex=tex: looks(m2, n, l, c, tex))
    parted = {k: paint(f"parts {k}", lambda m, n, l, c, f=f: flat(n, l, c, f)) for k, f in which.items()}
    dense = paint("dense", lambda m, n, l, c: looks(m, n, l, c))
    for h in highs:
        h.o.data.materials.clear()
        h.o.data.materials.append(dense)
    pts = np.array([(o.matrix_world @ v.co)[:] for o in light for v in o.data.vertices])
    cam = Camera(pts, job.out, SIDE)

    def shot(which):
        for h in highs:
            h.o.hide_render = which != "heavy"
        for o, ms in zip(light, own):
            o.hide_render = which == "heavy"
            for slot, m in zip(o.material_slots, ms):
                slot.material = naked if which == "naked" or not m else mapped[m.name] if which == "mapped" else parted.get(m.name) or parted.get(None) or naked
        a = cam.shot(1 if which == "parts" else 8)
        if which == "parts":
            return a[..., :3] * 255
        return straight(a), a[..., 3] > 0.99

    # one sort after the other from all sides: what stands before the camera is read in once, then only the camera goes round
    bpy.context.scene.render.use_persistent_data = True
    seen_by = {}
    for which in ("heavy", "mapped", "naked") + ("parts",) * bool(parted and job.on("turned")):
        for name, d in VIEWS.items():
            cam.turn(d)
            seen_by[name, which] = shot(which)
    seen = off = bent = turned = 0
    sides, by = {}, {}                  # the places with relief and those of them that are turned round: from each side, on each part
    worst, wrong, sheets, limit = None, None, [], job.of("relief").angle
    for name, d in VIEWS.items():
        cam.turn(d)
        (heavy, ok1), (lite, ok2), (bare, ok3) = (seen_by[name, x] for x in ("heavy", "mapped", "naked"))
        ok = inner(ok1 & ok2 & ok3, 2)
        # the outline of the light one lies a point beside that of the heavy one: the nearest of the neighbours counts
        near = np.max([(np.roll(heavy, (dy, dx), (0, 1)) * lite).sum(2) for dy in (-1, 0, 1) for dx in (-1, 0, 1)], axis=0)
        angle = np.degrees(np.arccos(np.clip(near, -1, 1))) * ok
        a, b = heavy - bare, lite - bare
        does = ok & (np.linalg.norm(a, axis=2) > 0.15)
        back = does & ((a * b).sum(2) < -0.02)
        seen, off, bent, turned = seen + int(ok.sum()), off + int((angle > limit).sum()), bent + int(does.sum()), turned + int(back.sum())

        sides[name] = int(does.sum()), int(back.sum())
        if parted and job.on("turned"):
            at = seen_by[name, "parts"]
            for part, c in colours.items():
                mine, had = np.abs(at - c).max(2) < 1.5, by.get(BASE(part), (0, 0))
                by[BASE(part)] = had[0] + int((does & mine).sum()), had[1] + int((back & mine).sum())

        def place(mask):
            n = mask[:SIDE // 20 * 20, :SIDE // 20 * 20].reshape(SIDE // 20, 20, SIDE // 20, 20).sum((1, 3))
            i, k = np.unravel_index(n.argmax(), n.shape)
            p = cam.point((k + 0.5) * 20 / SIDE, (i + 0.5) * 20 / SIDE)
            hit = [(g.low.tree().ray_cast(p, cam.d), g) for g in groups] if n.max() else []
            hit = min((h for h in hit if h[0][0] is not None), key=lambda h: h[0][3], default=None)
            return int(n.max()), name, (hit[1].name if hit else ""), (hit[0][0] if hit else p)
        for mask, old in ((angle > limit, "worst"), (back, "wrong")):
            at = place(mask)
            if old == "worst":
                worst = at if at[0] and (worst is None or at[0] > worst[0]) else worst
            else:
                wrong = at if at[0] and (wrong is None or at[0] > wrong[0]) else wrong
        if job.set.shots:
            sheets.append(row(heavy @ cam.axes.T, ok1, lite @ cam.axes.T, ok2, angle, limit, does, back))
    share, over = 100 * off / max(1, seen), 100 * turned / max(1, bent)
    job.fact("differs", round(share, 2), "%")
    shots = ["relief-1.png", "relief-2.png"]
    if job.set.shots:
        for f, part in zip(shots, (sheets[:4], sheets[4:])):
            job.image(f, png(np.vstack(part[::-1])))
    names, of = list(VIEWS), lambda a: 100 * a[1] / max(1, a[0])
    if job.on("turned") and bent >= seen * 0.002:
        job.fact("turned.sides", list=", ".join(f"{n} {of(a):.1f} %" for n, a in sides.items()))
        worst_parts = sorted(((n, a) for n, a in by.items() if a[0] >= max(50, bent * 0.002) and a[1]), key=lambda x: -x[1][1])
        if worst_parts:
            job.fact("turned.parts", list="; ".join(f"{n} {of(a):.1f} % ({100 * a[1] / turned:.0f} %)" for n, a in worst_parts[:12]))
    for check, value, at in (("relief", share, worst), ("turned", over, wrong)):
        if not job.on(check):
            continue
        # a thing without relief cannot have it turned inside out
        if check == "turned" and bent < seen * 0.002:
            job.unchecked("turned", "smooth")
        elif at and value >= job.of(check).least:
            p = at[3]
            job.find(check, measured=value, limit=job.of(check).least, unit="%", place=at[2] or at[1], where={"view": at[1], "point": [round(p[0], 5), round(p[2], 5), round(-p[1], 5)]},
                     vars={"view": at[1], "own": f"{of(sides[at[1]]):.1f}"}, **({"shot": shots[names.index(at[1]) // 4]} if job.set.shots else {}))


def inner(ok, n):
    for _ in range(n):
        ok = ok & np.roll(ok, 1, 0) & np.roll(ok, -1, 0) & np.roll(ok, 1, 1) & np.roll(ok, -1, 1)
    return ok


def flat(n, links, colour, path):
    """A picture as it is, each point by itself."""
    tex = n.new("ShaderNodeTexImage")
    tex.image, tex.interpolation = bpy.data.images.load(path), "Closest"
    tex.image.colorspace_settings.name = "Non-Color"
    links.new(tex.outputs[0], colour)


def row(heavy, ok1, lite, ok2, angle, limit, does, back):
    """Heavy and light with the light from the left, both with the light from the right, where they part, and where the relief is turned round. n: to the right, up, to the eye."""
    part = np.clip(angle / (2 * limit), 0, 1)[..., None]
    grey = lit(heavy, ok1, (-0.7, 0.5, 0.5)) * 0.35 + 0.1
    heat = grey * (1 - part) + np.array([1, 0.25, 0.1]) * part
    inside_out = np.where(back[..., None], [1, 0.2, 0.9], np.where(does[..., None], grey * 0.6 + np.array([0.05, 0.2, 0.4]), grey))
    line = np.full((SIDE, 4, 3), 0.05)
    left, right = (-0.8, 0.45, 0.4), (0.8, 0.45, 0.4)
    return np.hstack([lit(heavy, ok1, left), line, lit(lite, ok2, left), line, lit(heavy, ok1, right), line, lit(lite, ok2, right), line, heat, line, inside_out])
