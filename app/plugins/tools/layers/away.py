"""As it is seen in use: from afar, its pictures shrunk as a graphics card does it, one ray for a point, and turned a little from frame to frame; and against the sketch, side for side."""
import math

import numpy as np
from mathutils import Matrix, Vector

from pictures import blur_in, lum, resized
from plain import VIEWS, Camera, straight

SRGB = lambda c: np.where(c <= 0.0031308, c * 12.92, 1.055 * np.clip(c, 1e-9, None) ** (1 / 2.4) - 0.055)


def lamp(colour, n, smooth, shade=None):
    """One lamp and a sky, by numbers: as a game lights it. colour: light, not as stored; n: to the right, up, to the eye."""
    l = np.array([-0.5, 0.65, 0.57])
    h = l + [0, 0, 1]
    h = h / np.linalg.norm(h)
    power = 2 ** (2 + 8 * np.clip(smooth, 0, 1))
    shine = np.clip(n @ h, 0, 1) ** power * (0.02 + 0.5 * smooth ** 2)
    sky = 0.35 + 0.15 * n[..., 1]
    return colour * (0.9 * np.clip(n @ l, 0, 1) + sky * (1 if shade is None else shade))[..., None] + shine[..., None]


def lit(skin, cam, rays=1):
    skin.wear("colour")
    a = cam.shot(rays)
    skin.wear("relief")
    b = cam.shot(rays)
    skin.wear("maps")
    c = cam.shot(rays)
    return lamp(a[..., :3], straight(b) @ cam.axes.T, c[..., 0]), a[..., 3]


def far(job, skin, view, dense, side):
    """Frames of a small turn at the size it has in the game. What one ray for a point gives is held against many: where the difference jumps from frame to frame it glitters."""
    limit = job.of("shimmer").most
    pts = skin.points()
    small, large = Camera(pts, job.out, side), Camera(pts, job.out, side * 6)
    d, off, first, seen = Vector(VIEWS[view]).normalized(), [], [], None
    for k in range(4):
        way = Matrix.Rotation(math.radians(0.7 * k), 3, "Z") @ d
        for cam in (small, large):
            cam.turn(way)
            cam.o.data.ortho_scale = cam.span
        if not k:
            level = max(0, round(math.log2(max(1e-6, dense * small.span * 1000 / side))))      # points of the map on one of the picture
        use(small)
        skin.shrunk(level)
        one, ok = lit(skin, small)
        use(large)
        skin.shrunk(0)
        many, _ = lit(skin, large, 2)
        many = many.reshape(side, 6, side, 6, 3).mean((1, 3))
        inside = ok > 0.99
        for axis in (0, 1):
            inside = inside & np.roll(inside, 1, axis) & np.roll(inside, -1, axis)
        first.append(np.clip(SRGB(one), 0, 1) * ok[..., None] + 0.09 * (1 - ok[..., None]))
        off.append(lum(np.clip(SRGB(one), 0, 1)) - lum(np.clip(SRGB(many), 0, 1)))
        seen = inside if seen is None else seen & inside
        last = many
    jump = np.std(off, axis=0) * seen
    share = 100 * float(jump[seen].mean()) if seen.any() else 0
    job.fact("glitter", round(share, 2), "%", side=side)
    if share > limit:
        job.find("shimmer", measured=round(share, 2), limit=limit, unit="%", shot="far.png")
    z = max(1, 480 // side)
    big = lambda a: np.repeat(np.repeat(a, z, 0), z, 1)
    line = np.full((side * z, 4, 3), 0.03)
    still = np.clip(SRGB(last), 0, 1)
    heat = np.clip(jump * 8, 0, 1)[..., None] * [1, 0.5, 0.2]
    return np.hstack([x for a in (*first, still * (ok[..., None] > 0.5) + 0.09 * (ok[..., None] <= 0.5), heat) for x in (big(a), line)][:-1])


def use(cam):
    import bpy
    s = bpy.context.scene
    s.camera, s.render.resolution_x, s.render.resolution_y = cam.o, cam.side, cam.side


def silhouette(a):
    """The thing on an even ground: where it is, cut out to its borders."""
    rim = np.concatenate([a[:3].reshape(-1, 3), a[-3:].reshape(-1, 3), a[:, :3].reshape(-1, 3), a[:, -3:].reshape(-1, 3)])
    ground = np.median(rim, 0)
    if np.abs(rim - ground).max(1).mean() > 0.06:
        return None
    mask = np.abs(a - ground).max(2) > 0.1
    rows, columns = np.flatnonzero(mask.mean(1) > 0.004), np.flatnonzero(mask.mean(0) > 0.004)
    return (mask, rows[0], rows[-1] + 1, columns[0], columns[-1] + 1) if len(rows) > 20 and len(columns) > 20 else None


def sketched(job, skin, cam, guide, colours, sketch):
    """The side of the model that the sketch shows, and each part there against the same place of the sketch."""
    s = silhouette(sketch)
    if not s:
        return job.unchecked("sketch", "noGround")
    mask, y0, y1, x0, x1 = s
    h, w = 400, max(20, round(400 * (x1 - x0) / (y1 - y0)))
    paper, there = resized(sketch[y0:y1, x0:x1], (h, w), round=False), resized(mask[y0:y1, x0:x1].astype(np.float32), (h, w), round=False) > 0.5
    use(cam)
    best = None
    for name, d in VIEWS.items():
        cam.turn(d)
        skin.wear("colour")
        a = cam.shot(1)
        ok = a[..., 3] > 0.5
        r, c = np.flatnonzero(ok.any(1)), np.flatnonzero(ok.any(0))
        at = np.s_[r[0]:r[-1] + 1, c[0]:c[-1] + 1]
        mine = resized(ok[at].astype(np.float32), (h, w), round=False) > 0.5
        part = abs(math.log((len(c) / len(r)) / ((x1 - x0) / (y1 - y0))))
        same = float((mine & there).sum() / max(1, (mine | there).sum())) - min(1, part)
        if best is None or same > best[0]:
            best = same, name, at, mine
    same, name, at, mine = best
    if same < 0.72:
        return job.unchecked("sketch", "noSide")
    cam.turn(VIEWS[name])
    now, _ = lit(skin, cam, 4)
    now = resized(np.clip(SRGB(now), 0, 1)[at].astype(np.float32), (h, w), round=False)
    whole, names = mine & there, {"": mine & there}
    if guide and "Parts" in guide.maps and colours:
        skin.wear("Parts", guide)
        look = cam.shot(1)[..., :3][at] * 255
        i, j = (np.arange(h) * look.shape[0] // h), (np.arange(w) * look.shape[1] // w)
        look = look[i][:, j]
        names = {}
        for n, c in colours.items():
            n = n.split("__")[0]
            names[n] = names.get(n, False) | (whole & (np.abs(look - c).max(2) < 3))
    for n, m in names.items():
        m = m & np.roll(m, 2, 0) & np.roll(m, -2, 0) & np.roll(m, 2, 1) & np.roll(m, -2, 1)
        if m.sum() < 400:
            continue
        a, b = (contrast(lum(x), m) for x in (now, paper))
        k = max(range(2), key=lambda k: b[k] / max(a[k], 0.004))
        if b[k] > 0.02 and b[k] > job.of("sketch").times * a[k]:
            job.find("sketch", measured=round(b[k] / max(a[k], 0.004), 1), limit=job.of("sketch").times, place=n or name, key=n or "*", shot="sketch.png", vars={"was": f"{b[k]:.3f}", "now": f"{a[k]:.3f}"})
    job.fact("side", view=name, same=round(100 * same))
    on = lambda a, m: np.where(m[..., None], a, 0.09)
    return np.hstack([on(paper, there), np.full((h, 4, 3), 0.03), on(now, mine)])


def contrast(l, m):
    soft = [l, blur_in(l, m, 1.5), blur_in(l, m, 5)]
    return [float((a - b)[m].std()) for a, b in zip(soft, soft[1:])]
