"""One set of maps: what lies under each of its points, what was baked there, and the materials put on it one over the other."""
import zlib

import numpy as np
from mathutils.kdtree import KDTree

from layout import raster
from pictures import blur_in, lum, resized, spread
from way import Way

UP = np.array([0.0, 0.0, 1.0])


def axes(v):
    """Of the file's axes, Y up, to Blender's."""
    return np.array([v[0], -v[2], v[1]], float)


def soft(x):
    t = np.clip(x, 0, 1)
    return t * t * (3 - 2 * t)


def part_of(name):
    return name.split("__")[0]


class Sheet:
    def __init__(self, parts, m, maps, colours, ways):
        """parts: of the model; m: the material whose triangles lie here; maps: what was baked, 0..1; ways: kept from one sheet to the next."""
        self.parts, self.side, self.colours, self.ways, self.maps = parts, maps["Normal"].shape[0], colours, ways, maps
        self.first = np.cumsum([0, *[len(p.uv) for p in parts]])
        own = np.concatenate([np.flatnonzero(p.m == m) + f for p, f in zip(parts, self.first)])
        got, w = raster(np.concatenate([p.uv for p in parts])[own], self.side)
        self.on = got >= 0
        self.tri, self.w = np.where(self.on, own[np.maximum(got, 0)], -1).ravel(), w.reshape(-1, 2)
        self.which = np.where(self.on.ravel(), np.searchsorted(self.first, self.tri, "right") - 1, -1)
        n = maps["Normal"] * 2 - 1
        deep = np.maximum(n[..., 2], 0.25)
        self.sx, self.sy = (np.where(self.on, -n[..., i] / deep, 0).ravel() for i in (0, 1))
        self.fine, self.wide = self.cavities()
        self.open = blur_in(maps["AO"][..., 0], self.on, self.side / 2048).ravel()
        flat = lambda v, *more: np.full((self.side ** 2, *more), v, np.float32)
        self.rgb, self.smooth, self.metal, self.gx, self.gy, self.solid, self.glow, self.done = flat(0.5, 3), flat(0.2), flat(0), flat(0), flat(0), flat(1), flat(0, 3), flat(0) > 0
        self.glass, self.marks = False, np.full((self.side ** 2, 3), 64 / 255, np.float32)

    def cavities(self):
        """The relief as a height again, and where it lies lower or higher than round about, -1..1: narrow grooves, and wide ones."""
        n, sx, sy = self.side, self.sx.reshape(self.side, -1), self.sy.reshape(self.side, -1)
        fy, fx = np.fft.fftfreq(n)[:, None], np.fft.rfftfreq(n)[None]
        d = (2 * np.pi) ** 2 * (fx * fx + fy * fy)
        d[0, 0] = 1
        h = np.fft.irfft2(-2j * np.pi * (fx * np.fft.rfft2(sx) + fy * np.fft.rfft2(sy)) / d, (n, n)).astype(np.float32)
        out = []
        for s in (3, 9):
            c = (h - blur_in(h, self.on, s * n / 2048)) * self.on
            most = np.percentile(np.abs(c[self.on]), 92) if self.on.any() else 0
            out.append((np.clip(c / most, -1, 1) if most > 1e-3 else c * 0).ravel())
        return out

    # ---- where ----
    def points(self, name):
        """The points of the map that belong to a part: a mesh of the model, or one of the parts of the heavy model that parts.json names."""
        at = [i for i, p in enumerate(self.parts) if p.name == name]
        if at:
            return np.flatnonzero(self.which == at[0])
        names = [n for n in self.colours if n == name or part_of(n) == name]
        if not names or "Parts" not in self.maps:
            return np.zeros(0, int)
        look = self.maps["Parts"].reshape(-1, 3) * 255
        return np.flatnonzero(self.on.ravel() & np.any([np.abs(look - self.colours[n]).max(1) < 2.5 for n in names], 0))

    def of(self, idx, corners, first=0):
        """A value of each corner, carried to the points."""
        c, w = corners[self.tri[idx] - first], self.w[idx]
        return (c[:, 0] * w[:, :1] + c[:, 1] * w[:, 1:] + c[:, 2] * (1 - w.sum(1, keepdims=True))).astype(np.float32)

    def all(self, k):
        if k not in self.ways:
            self.ways[k] = np.concatenate([getattr(p, k) for p in self.parts])
        return self.ways[k]

    def way(self, i, along):
        """along: as it was asked for; None: the long way of the part, or upwards."""
        p, axis = self.parts[i], along
        if along is None:
            x = p.p.reshape(-1, 3)
            size, lies = np.linalg.eigh(np.cov((x - x.mean(0)).T))
            axis = lies[:, 2] if size[2] > 2 * size[1] else UP
            axis = -axis if axis[2] < -1e-6 else axis
        elif not isinstance(along, str):
            axis = axes(along)
        key = p.name, axis if isinstance(axis, str) else tuple(np.round(axis, 4))
        if key not in self.ways:
            self.ways[key] = Way(p, axis if isinstance(axis, str) else axis / max(np.linalg.norm(axis), 1e-9))
        return self.ways[key]

    def dense(self, i, way):
        """Points of the map on a millimetre, for each piece of the layout."""
        k = len(way.half)
        return np.sqrt(np.maximum(np.bincount(way.piece, self.parts[i].areas()[1], k) * self.side ** 2, 1e-9) / np.maximum(np.bincount(way.piece, way.area, k), 1e-9))

    # ---- one material ----
    def drawn(self, idx, how, stuff):
        """What a picture gives to these points: colour, how solid it is there, height 0..1; and how the height rises along the two directions of the map, if it is a millimetre deep."""
        out = np.zeros((len(idx), 5), np.float32), np.zeros((len(idx), 2), np.float32)
        high = how["wide"] * stuff.a.shape[0] / stuff.a.shape[1]
        along, still = how.get("along"), "shift" in how or how["middle"]
        for i in np.unique(self.which[idx]):
            mine = np.flatnonzero(self.which[idx] == i)
            way = self.way(i, along)
            t = self.tri[idx[mine]] - self.first[i]
            piece = way.piece[t]
            turn = np.radians(how["turn"] + (way.any if along == "any" else 180.0 * way.half * (how["flip"] and not still)))
            c, s = np.cos(turn)[way.piece], np.sin(turn)[way.piece]
            off = way.shift * [how["wide"], high]
            if still:
                off = off * 0 + np.array(stuff.middle if how["middle"] else [0, 0]) * [how["wide"], high] - how.get("shift", [0, 0])
            st = self.of(idx[mine], way.st, self.first[i])
            x = st[:, 0] * c[t] + st[:, 1] * s[t] + off[piece, 0]
            y = st[:, 1] * c[t] - st[:, 0] * s[t] + off[piece, 1]
            gx, gy = way.right * c[:, None] + way.up * s[:, None], way.up * c[:, None] - way.right * s[:, None]
            step = np.round(np.log2(self.dense(i, way)) * 3)[piece]
            for k in np.unique(step):
                at = np.flatnonzero(step == k)
                a, hx, hy = taken(stuff, how["wide"], 2 ** (k / 3), x[at], y[at], high, stuff.loops)
                out[0][mine[at]] = a
                q = t[at]
                for j, axis in enumerate((way.u, way.v)):
                    out[1][mine[at], j] = hx * (gx * axis).sum(1)[q] + hy * (gy * axis).sum(1)[q]
        return out

    def put(self, idx, how, plan, weight=None, size=100.0, given=None, mark=False):
        """Lays a material over what is there. given: a picture on one place, as drawn() would give it; mark: it is one that lies over another."""
        if not len(idx):
            return
        stuff = plan.stuffs[how["on"]]
        tint = np.array(how["tint"], np.float32) / 255 if "tint" in how else None
        a, slope = given or self.drawn(idx, how, stuff)
        where = self.of(idx, self.all("p"))
        if how["mix"] and not given:
            most = waves(where, how["wide"] * 0.8, how["on"]) + 1.5 * (a[:, 4] - 0.5)
            for k, id in enumerate(how["mix"]):
                b, slope_b = self.drawn(idx, how, plan.stuffs[id])
                b[:, :3] *= stuff.mean / np.maximum(plan.stuffs[id].mean, 1e-3)         # sorts of one material: their mean is one
                level = waves(where, how["wide"] * 0.8, f"{k} {id}") + 1.5 * (b[:, 4] - 0.5)
                new = level > most
                a[new], slope[new], most[new] = b[new], slope_b[new], level[new]
        colour, h = a[:, :3], a[:, 4]
        if how["colour"] == "flat":
            colour = np.repeat(tint[None], len(idx), 0)
        elif tint is not None:
            colour = colour * (tint / np.maximum(stuff.mean, 1e-3))
        f = np.ones(len(idx), np.float32)
        for c, down, up in ((self.fine[idx], 0.6, 0.33), (self.wide[idx], 0.5, 0.25)):
            f += how["hollows"] * np.where(c < 0, c * down, c * up)
        if how["vary"]:
            own = np.array([np.random.default_rng(zlib.crc32(p.name.encode())).uniform(-1, 1) for p in self.parts], np.float32)[self.which[idx]]
            f *= 1 + how["vary"] * (own + waves(where, size / 3, how["on"]))
        deep = how["depth"] * {"dark": 1, "light": -1, "none": 0}[how["height"]]
        lo, hi = how["shine"]
        w = (a[:, 3] if stuff.clear else np.ones(len(idx), np.float32)) * (1 if weight is None else weight)
        glow = np.array(how["glow"], np.float32) / 255 if isinstance(how["glow"], list) else colour * how["glow"]
        for to, new in ((self.rgb, colour * f[:, None]), (self.smooth, lo + (hi - lo) * np.clip(h + 0.2 * self.fine[idx], 0, 1)), (self.metal, how["metal"]), (self.gx, slope[:, 0] * deep), (self.gy, slope[:, 1] * deep),
                        (self.solid, 1 - how["clear"]), (self.glow, glow)):
            u = w[:, None] if to.ndim == 2 else w
            to[idx] = to[idx] * (1 - u) + new * u
        if how["cut"]:                      # beyond the threads there is nothing: the model itself ends there
            self.solid[idx] = np.minimum(self.solid[idx], a[:, 3])
        self.glass |= how["clear"] > 0.05
        self.done[idx[w > 0.5]] = True
        if mark:
            self.marks[idx[w > 0.5]] = np.array(plan.covers[how["on"]], np.float32) / 255

    def weight(self, idx, where, base, how, plan):
        """How much of the upper material lies at each point: all that "where" says has to be true."""
        x, far = np.ones(len(idx), np.float32), lambda v, a, b: (v - a) / ((b - a) or 1e-6)
        for k, v in where.items():
            if k == "up":
                x = np.minimum(x, far(self.of(idx, self.all("p"))[:, 2], *v))
            elif k in ("edges", "hollows"):
                if "Curvature" not in self.maps:
                    raise ValueError(f'over, where: "{k}" needs the _Curvature.png of bake')
                curve = (self.maps["Curvature"].reshape(-1, 3)[idx, 0] - 0.5) * 2
                x = np.minimum(x, far(curve if k == "edges" else -curve, *v))
            elif k == "towards":
                x = np.minimum(x, far(self.of(idx, self.all("n")) @ (axes(v) / np.linalg.norm(v)), 0.6, 0.8))
            elif k == "mask":
                a = plan.mask(v)
                x = np.minimum(x, (a if a.shape == (self.side, self.side) else resized(a, (self.side, self.side), round=False)).ravel()[idx])
        if where.get("ragged"):             # the dark places of the drawing give way first: the border follows it, not a line
            id = where["ragged"]
            own = base if base and base["on"] == id else {**how, "wide": how["wide"] if how["on"] == id else plan.stuffs[id].wide or how["wide"]}
            flat, mask = np.zeros(self.side ** 2, np.float32), np.zeros(self.side ** 2, bool)
            flat[idx], mask[idx] = lum(self.drawn(idx, own, plan.stuffs[id])[0]), True
            a = blur_in(flat.reshape(self.side, -1), mask.reshape(self.side, -1), 2.5 * self.side / 2048).ravel()[idx]
            x = x - 0.32 * np.clip((a - np.median(a)) / (a.std() + 1e-4), -1.5, 1.5)
        return soft(x)

    def once(self, idx, at, how, plan):
        """A picture on one place, laid on straight from before it: the points it touches, what it gives there, how much of it."""
        p, n = self.of(idx, self.all("p")), self.of(idx, self.all("n"))
        near = np.argsort(((p - axes(at)) ** 2).sum(1))[:200]
        out, mid, first = n[near].mean(0), p[near[:20]].mean(0), idx[near[0]]
        out = out / max(np.linalg.norm(out), 1e-6)
        way = self.way(self.which[first], how.get("along"))
        up = way.up[self.tri[first] - self.first[self.which[first]]]
        up = up - out * (up @ out)
        up = up / max(np.linalg.norm(up), 1e-9)
        right, r = np.cross(up, out), np.radians(how["turn"])
        right, up = right * np.cos(r) + up * np.sin(r), up * np.cos(r) - right * np.sin(r)
        stuff = plan.stuffs[how["on"]]
        wide, high = how["wide"], how["wide"] * stuff.a.shape[0] / stuff.a.shape[1]
        x, y, z = (p - mid) @ right, (p - mid) @ up, (p - mid) @ out
        hit = np.flatnonzero((np.abs(x) < wide / 2) & (np.abs(y) < high / 2) & (np.abs(z) < wide / 2) & (n @ out > 0.3))
        t = self.tri[idx[hit]]
        dense = self.dense(self.which[first], way)[way.piece[self.tri[first] - self.first[self.which[first]]]]
        a, hx, hy = taken(stuff, wide, dense, x[hit] + wide / 2, y[hit] + high / 2, high, (False, False))
        u, v = (np.concatenate([getattr(self.way(j, None), k) for j in range(len(self.parts))])[t] for k in "uv")
        rim = np.minimum(1 - np.abs(x[hit]) / (wide / 2), 1 - np.abs(y[hit]) / (high / 2))
        return idx[hit], (a, np.stack([hx * (q @ right) + hy * (q @ up) for q in (u, v)], 1).astype(np.float32)), np.ones(len(hit), np.float32) if stuff.clear else soft(rim / 0.12)

    def edge(self, idx, where, how, stuff):
        """The picture of an edge along its line, its top there: a height, or the open border of the part. The same three as once()."""
        p, n = self.of(idx, self.all("p")), self.of(idx, self.all("n"))
        i = self.which[idx[0]]
        way, high = self.way(i, how.get("along")), how["wide"] * stuff.a.shape[0] / stuff.a.shape[1]
        if where.get("border"):
            to, x = rim(self.parts[i], p, how["wide"])
            y = high - np.linalg.norm(to, axis=1)
        else:
            a, b = where["up"]
            to = np.tile(UP if b >= a else -UP, (len(idx), 1))
            x, y = self.of(idx, way.st, self.first[i])[:, 0], high + (p[:, 2] - b) * (1 if b >= a else -1)
        hit = np.flatnonzero((y > 0) & (y <= high))
        gy = to[hit] - n[hit] * (to[hit] * n[hit]).sum(1, keepdims=True)
        gy = gy / np.maximum(np.linalg.norm(gy, axis=1, keepdims=True), 1e-6)
        gx, t = np.cross(gy, n[hit]), self.tri[idx[hit]] - self.first[i]
        a, hx, hy = taken(stuff, how["wide"], float(np.median(self.dense(i, way))), x[hit], np.minimum(y[hit], high * 0.9999), high, stuff.loops)
        return idx[hit], (a, np.stack([hx * (gx * q[t]).sum(1) + hy * (gy * q[t]).sum(1) for q in (way.u, way.v)], 1).astype(np.float32)), np.ones(len(hit), np.float32)

    # ---- the finished maps ----
    def maps_out(self, pad):
        """0..1, the pieces carried on beyond their borders."""
        s, on, rgb = self.side, self.on, self.rgb
        n = np.stack([-(self.sx + self.gx), -(self.sy + self.gy), np.ones(s * s, np.float32)], 1)
        n = n / np.linalg.norm(n, axis=1, keepdims=True)
        a = np.concatenate([np.clip(rgb, 0, 1), np.clip(self.smooth, 0.01, 0.99)[:, None], self.metal[:, None], self.open[:, None], n, self.solid[:, None], np.clip(self.glow, 0, 1)], 1).reshape(s, s, -1)
        a = spread(a, on, pad, np.array([0.5, 0.5, 0.5, 0.2, 0, 1, 0, 0, 1, 1, 0, 0, 0], np.float32))
        n = a[..., 6:9]
        return {"rgb": a[..., :3], "smooth": a[..., 3:4], "metal": a[..., 4:5], "ao": a[..., 5:6], "normal": n / np.maximum(np.linalg.norm(n, axis=2, keepdims=True), 1e-6) * 0.5 + 0.5, "solid": a[..., 9:10], "glow": a[..., 10:13]}


def rim(part, p, wide):
    """From each place to the nearest point of the part's open border, and how far along it that point lies; the way round is as long as whole pictures of this width."""
    v = np.round(part.p.reshape(-1, 3), 3)
    _, first, ids = np.unique(v, axis=0, return_index=True, return_inverse=True)
    t, v = ids.reshape(-1, 3), v[first]
    sides = np.concatenate([t[:, [0, 1]], t[:, [1, 2]], t[:, [2, 0]]])
    _, back, n = np.unique(np.sort(sides, 1), axis=0, return_inverse=True, return_counts=True)
    after = {int(a): int(b) for a, b in sides[n[back.reshape(-1)] == 1] if a != b}
    if not after:
        raise ValueError(f'{part.name} has no open border: say the line of its edge with "up": [from, to]')
    at, run = [], []
    while after:
        a, loop = next(iter(after)), []
        while a in after:
            loop.append(a)
            a = after.pop(a)
        c = v[[*loop, a]]
        far = np.r_[0, np.cumsum(np.linalg.norm(np.diff(c, axis=0), axis=1))]
        steps = np.linspace(0, far[-1], max(2, int(far[-1] / 0.2)))
        at.append(np.stack([np.interp(steps, far, c[:, k]) for k in range(3)], 1))
        run.append(steps * max(1, round(far[-1] / wide)) * wide / max(far[-1], 1e-6))
    at, run = np.concatenate(at), np.concatenate(run)
    tree = KDTree(len(at))
    for i, q in enumerate(at):
        tree.insert(q, i)
    tree.balance()
    near = np.array([tree.find(q)[1] for q in p])
    return at[near] - p, run[near]


def waves(p, size, name):
    """A slow change over the thing, about -1..1: only for large patches, never for the drawing of a material."""
    rng = np.random.default_rng(zlib.crc32(str(name).encode()))
    out = np.zeros(len(p), np.float32)
    for _ in range(6):
        d = rng.normal(size=3)
        out += np.cos(p @ (d / np.linalg.norm(d) * 2 * np.pi / size * rng.uniform(0.6, 1.5)) + rng.uniform(0, 6.3)).astype(np.float32)
    return out / 2.2


def taken(stuff, wide, dense, x, y, high, loops):
    """The picture at these places, millimetres from its lower left corner: colour, how solid, height; and how the height rises on a millimetre to the right and up."""
    a = stuff.at(dense, wide)
    h, w = a.shape[:2]
    beside = (((y < 0) | (y >= high)) & (not loops[0])) | (((x < 0) | (x >= wide)) & (not loops[1]))
    x, y = x / wide * w - 0.5, y / high * h - 0.5
    j, i = np.floor(x).astype(int), np.floor(y).astype(int)
    fx, fy = (x - j)[:, None].astype(np.float32), (y - i)[:, None].astype(np.float32)
    flat = a.reshape(h * w, -1)
    line, column = (lambda i: i % h) if loops[0] else (lambda i: np.clip(i, 0, h - 1)), (lambda j: j % w) if loops[1] else (lambda j: np.clip(j, 0, w - 1))
    at = lambda i, j: flat[line(i) * w + column(j)]
    out = (at(i, j) * (1 - fx) + at(i, j + 1) * fx) * (1 - fy) + (at(i + 1, j) * (1 - fx) + at(i + 1, j + 1) * fx) * fy
    out[beside, 3] = 0
    i, j = i + (fy[:, 0] > 0.5), j + (fx[:, 0] > 0.5)
    return out, (at(i, j + 1)[:, 4] - at(i, j - 1)[:, 4]) / 2 * (w / wide), (at(i + 1, j)[:, 4] - at(i - 1, j)[:, 4]) / 2 * (h / high)
