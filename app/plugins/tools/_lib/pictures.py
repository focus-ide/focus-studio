"""Pictures as plain numbers for the tools that work in Blender: 0..1 as they are stored, the lowest line first, as Blender and plain.png have it."""
import colorsys
import json
import os
import re

import bpy
import numpy as np


def stuff_of(id):
    """sacking_2, sacking_edge and sacking_end are pictures of the stuff sacking: another cut of it, its edge, its cut end."""
    return re.sub(r"(_[2-9]|_edge|_end)+$", "", id)


def stuffs_in(paths):
    """What is known of the materials, by id: the list of them (stuffs.json) and over it what the one who drew them put right (pictures.json, by id or by the name of a picture). Comes back with the
    numbers of swatch.json, if that is among the files."""
    lists, right, tiles = {}, {}, {}
    for path in paths:
        with open(path, encoding="utf-8-sig") as f:
            a = json.load(f)
        if isinstance(a, list) and all(isinstance(x, dict) and x.get("id") for x in a):
            lists.update({x["id"]: x for x in a})
        elif isinstance(a, dict) and all(isinstance(x, dict) for x in a.values()):
            (tiles if any("cut" in x for x in a.values()) else right).update({os.path.splitext(k)[0]: x for k, x in a.items()})
        else:
            raise ValueError(f'{os.path.basename(path)}: the materials are a JSON list [{{ "id", "parts", "wide", "count" }}], what is put right on them {{ "<id>": {{ "wide", "count", "height" }} }}')
    return {id: {**lists.get(id, {}), **right.get(id, {})} for id in [*lists, *(k for k in right if k not in lists)]}, tiles


def known(stuffs, id):
    """What holds for a picture: its stuff, and what was said of this very picture. An edge and an end have a count of their own."""
    of = stuff_of(id)
    if of == id:
        return stuffs.get(id, {})
    base = {k: v for k, v in stuffs.get(of, {}).items() if k not in (("count", "once") if id.endswith(("_edge", "_end")) else ("once",))}
    return {**base, **stuffs.get(id, {})}


def covers(plan):
    """What lay.json puts over the parts, each stuff with its colour on masks.png, 0..255."""
    names = list(dict.fromkeys(x["on"] for k in ("over", "places") for x in plan.get(k) or [] if isinstance(x, dict) and "on" in x))
    return {n: [round(255 * c) for c in colorsys.hsv_to_rgb(i * 0.618034 % 1, 0.85, (1, 0.7)[i % 2])] for i, n in enumerate(names)}


def lum(a):
    return a[..., :3] @ np.array([0.3, 0.59, 0.11], np.float32)


def read(path, clear=False):
    """The picture of a file: height, width, three colours; clear: a fourth, how solid it is."""
    im = bpy.data.images.load(path)
    im.alpha_mode = "CHANNEL_PACKED"        # or the colour under what is clear would be lost
    try:
        return pixels(im, clear)
    finally:
        bpy.data.images.remove(im)


def pixels(im, clear=False):
    w, h = im.size
    if not w or not h:
        raise ValueError(f"{im.name}: this picture cannot be read")
    a = np.empty(w * h * im.channels, np.float32)
    im.pixels.foreach_get(a)            # (as stored: Blender turns only float pictures into light)
    a = a.reshape(h, w, im.channels)
    if clear:
        return a if im.channels == 4 else np.dstack([pixels(im), np.ones((h, w), np.float32)])
    return a[..., :3] if im.channels >= 3 else np.repeat(a[..., :1], 3, 2)


def blur(a, s, round=False):
    """Three means over a square: as good as a bell of width s. round: the picture goes on at its other side."""
    r = int(s + 0.5)
    if r < 1:
        return a
    for axis in (0, 1) * 3:
        n = a.shape[axis]
        p = np.take(a, np.arange(-r - 1, n + r), axis, mode="wrap" if round else "clip")
        c = np.cumsum(p, axis, dtype=np.float64)
        a = ((np.take(c, np.arange(2 * r + 1, 2 * r + 1 + n), axis) - np.take(c, np.arange(n), axis)) / (2 * r + 1)).astype(np.float32)
    return a


def blur_in(a, mask, s):
    """The same over a part only: what lies beside it on the map does not come in."""
    k = mask.astype(np.float32)
    up, down = blur(a * k, s), blur(k, s)
    return np.where(mask, up / np.maximum(down, 1e-3), 0)


def resized(a, to, kept=1.0, round=True):
    """to: height, width. kept: so much of what the new size could show stays in: at 0.5 a picture of twice the points holds nothing finer than one of the plain size, so it can be read between its points.
    round: it goes on at its other side; of both ways or (up, to the right)."""
    loops = round if isinstance(round, tuple) else (round, round)
    for axis, n in enumerate(to):
        m = a.shape[axis]
        x = (np.arange(n) + 0.5) * m / n - 0.5
        wide = max(1.0, m / (n * kept))
        reach = int(np.ceil(3 * wide))
        at = np.floor(x).astype(int)[:, None] + np.arange(-reach, reach + 1)
        d = (at - x[:, None]) / wide
        w = np.where(np.abs(d) < 3, np.sinc(d) * np.sinc(d / 3), 0)
        w = (w / w.sum(1, keepdims=True)).astype(np.float32)
        at = at % m if loops[axis] else np.clip(at, 0, m - 1)
        b = np.moveaxis(a, axis, 0)
        out = np.zeros((n, *b.shape[1:]), np.float32)
        for k in range(at.shape[1]):
            out += w[:, k].reshape(-1, *[1] * (b.ndim - 1)) * b[at[:, k]]
        a = np.moveaxis(out, 0, axis)
    return a


def even(a):
    """Light that lies over the whole picture, brighter on one side or in the middle, taken out; and how strong it was, share of the mean."""
    h, w = a.shape[:2]
    small = np.clip(resized(lum(a), (32, 32), round=False), 0, 1)
    basis = lambda y, x: np.stack([np.ones_like(x), x, y, x * x, y * y, x * y], -1)
    grid = lambda h, w: ((np.arange(h)[:, None] + 0.5) / h * 2 - 1 + np.zeros((1, w)), (np.arange(w)[None] + 0.5) / w * 2 - 1 + np.zeros((h, 1)))
    f = np.linalg.lstsq(basis(*grid(32, 32)).reshape(-1, 6), small.ravel(), rcond=None)[0]
    low, mid = (basis(*grid(h, w)) @ f).astype(np.float32), max(float(small.mean()), 1e-3)
    return np.clip(a * (mid / np.maximum(low, mid * 0.3))[..., None], 0, 1), float(np.ptp(low)) / mid


def tile(a):
    """No seam: opposite borders lie over each other and are cut where they differ least, nothing is mixed. The strip is so wide that the drawing meets itself best. Comes back a little smaller, and how much
    more the picture jumps along the cut than elsewhere."""
    a, j1 = joined(a)
    b, j2 = joined(a.transpose(1, 0, 2))
    return b.transpose(1, 0, 2), max(j1, j2)


def joined(a):
    h, w, _ = a.shape
    q = max(1, w // 400)
    small = a[:h // q * q, :w // q * q].reshape(h // q, q, w // q, q, -1).mean((1, 3))
    sw = small.shape[1]
    o = q * min(range(sw // 14, sw // 5), key=lambda o: float(((small[:, :o] - small[:, sw - o:]) ** 2).sum(2).mean()))
    left, right = a[:, :o], a[:, w - o:]
    soft_l, soft_r = blur(left, q), blur(right, q)
    off = ((soft_l - soft_r)[..., :3] ** 2).sum(2) + 1e-5
    cost = off.copy()
    for y in range(1, h):
        p = np.pad(cost[y - 1], 1, constant_values=1e9)
        cost[y] += np.minimum(np.minimum(p[:-2], p[1:-1]), p[2:])
    out, x, jump = a[:, :w - o].copy(), int(cost[-1].argmin()), 0.0
    for y in range(h - 1, -1, -1):
        out[y, :x] = right[y, :x]
        jump += off[y, x] ** 0.5
        if y:
            lo = max(0, x - 1)
            x = lo + int(cost[y - 1, lo:x + 2].argmin())
    soft = blur(a, q)
    return out, jump / h / (float((((soft - soft.mean((0, 1)))[..., :3] ** 2).sum(2).mean()) ** 0.5) + 0.02)


def height(a):
    """The relief that the drawing itself shows, 0..1: what is lighter than its neighbourhood stands higher."""
    l = lum(a)
    h = l - blur(l, a.shape[1] / 14, True)
    return np.clip(0.5 + h / (2 * np.percentile(np.abs(h), 97) + 1e-3), 0, 1)


def slopes(h, step):
    """Of a height in mm, its points step mm apart: how it rises to the right and up."""
    return (np.roll(h, -1, 1) - np.roll(h, 1, 1)) / (2 * step), (np.roll(h, -1, 0) - np.roll(h, 1, 0)) / (2 * step)


def bent(x, y):
    """Slopes as a relief map: 0..1, green up."""
    n = np.stack([-x, -y, np.ones_like(x)], -1)
    return n / np.linalg.norm(n, axis=-1, keepdims=True) * 0.5 + 0.5


def spread(a, ok, steps, ground=0.0, mix=True):
    """Beyond the border of a piece its last colour goes on, or the smaller pictures of the graphics card bring the ground in at the seams. Only the border is worked at, step by step."""
    h, w = ok.shape
    a, ok = np.where(ok[..., None], a, ground).astype(np.float32), ok.copy()
    flat, known = a.reshape(h * w, -1), ok.reshape(-1)
    for _ in range(steps):
        near = np.zeros_like(ok)
        near[1:] |= ok[:-1]; near[:-1] |= ok[1:]; near[:, 1:] |= ok[:, :-1]; near[:, :-1] |= ok[:, 1:]
        at = np.flatnonzero(near & ~ok)
        if not len(at):
            break
        y, x = np.divmod(at, w)
        total, n = np.zeros((len(at), flat.shape[1]), np.float32), np.zeros(len(at), np.float32)
        for dy, dx in ((0, 1), (0, -1), (1, 0), (-1, 0), (1, 1), (1, -1), (-1, 1), (-1, -1)):
            to = (np.clip(y + dy, 0, h - 1)) * w + np.clip(x + dx, 0, w - 1)
            there = known[to] & ((n == 0) | mix)
            total[there] += flat[to[there]]
            n[there] += 1
        flat[at] = total / n[:, None]
        known[at] = True
    return a


def jpg(path, a):
    h, w = a.shape[:2]
    im = bpy.data.images.new("sheet", w, h, is_data=True)
    try:
        im.pixels.foreach_set(np.dstack([np.clip(a, 0, 1), np.ones((h, w))]).astype(np.float32).ravel())
        im.file_format = "JPEG"
        im.save(filepath=path, quality=90)
    finally:
        bpy.data.images.remove(im)
