"""How a drawing runs over a part: for each corner its place on the drawing in millimetres, to the right and up. Every piece of the layout is worked out by itself on the thing, not on the map: however it is
turned, mirrored or stretched there, the drawing keeps its size and goes the way it was told to."""
import zlib

import numpy as np

FOLLOW = 0.35           # how much the direction counts against keeping the drawing whole where the surface bends away


def long(a):
    return np.linalg.norm(a, axis=-1, keepdims=True)


def unit(a):
    return a / np.maximum(long(a), 1e-12)


class Way:
    """st: the place of each corner; right, up: how fast its two numbers grow, on the thing; piece: of each triangle; off: by how many degrees it leaves the wanted direction; sure: 0..1, was there one."""
    def __init__(self, part, along):
        self.part, p = part, part.p
        n = np.cross(p[:, 1] - p[:, 0], p[:, 2] - p[:, 0])
        self.area = long(n)[:, 0] / 2
        n = unit(n)
        self.n = n = np.where((n * part.n.sum(1)).sum(1, keepdims=True) < 0, -n, n)
        e1, e2, d1, d2 = p[:, 1] - p[:, 0], p[:, 2] - p[:, 0], part.uv[:, 1] - part.uv[:, 0], part.uv[:, 2] - part.uv[:, 0]
        det = d1[:, 0] * d2[:, 1] - d1[:, 1] * d2[:, 0]
        safe = np.where(np.abs(det) < 1e-14, 1e-14, det)[:, None]
        u, v = (e1 * d2[:, 1:] - e2 * d1[:, 1:]) / safe, (e2 * d1[:, :1] - e1 * d2[:, :1]) / safe
        self.u = unit(u - n * (u * n).sum(1, keepdims=True))
        side = np.cross(n, self.u)
        self.v = np.where((side * v).sum(1, keepdims=True) < 0, -side, side)        # the two directions a relief map counts in
        ids, self.piece = welded(part)
        want, self.sure = self.wanted(along, u, v)
        up = unit(want)
        self.solve(p, ids, np.cross(up, n), up)
        rng, k = np.random.default_rng(zlib.crc32(part.name.encode())), self.piece.max() + 1
        self.shift, self.half, self.any = rng.random((k, 2)), rng.random(k) < 0.5, rng.random(k) * 360

    def wanted(self, along, u, v):
        n, k, part = self.n, self.piece.max() + 1, self.part
        if isinstance(along, str):             # "any" has no direction: it only needs one to keep the drawing whole
            a = np.tile([0.0, 1.0], (k, 1))
            for i in range(k if along == "strip" else 0):       # the long way of the piece, its directions on the map weighed by what they measure on the thing
                m = self.piece == i
                w = self.area[m] + 1e-12
                c = part.uv[m].mean(1) * [np.average(long(u[m])[:, 0], weights=w), np.average(long(v[m])[:, 0], weights=w)]
                c = c - np.average(c, axis=0, weights=w)
                a[i] = np.linalg.eigh((c * w[:, None]).T @ c)[1][:, 1]
            a = (a * np.where(a[:, 1:] < 0, -1, 1))[self.piece]
            return unit(u) * a[:, :1] + unit(v) * a[:, 1:], np.ones(len(n))
        flat = lambda axis: axis - n * (n @ axis)[:, None]
        got = flat(along)
        sure = np.clip((long(got)[:, 0] - 0.1) / 0.4, 0, 1)
        for i in range(k):                  # a piece that looks along the direction itself, a cut end: there another one has to do
            m = self.piece == i
            if np.average(sure[m], weights=self.area[m] + 1e-12) < 0.3:
                mean = np.abs((n[m] * self.area[m, None]).sum(0))
                got[m] = flat(np.eye(3)[int(np.argmin(mean / max(mean.max(), 1e-12) + [0, 0.01, 0.02]))])[m]
                sure[m] = 0
        bad = long(got)[:, 0] < 1e-6
        got[bad] = np.cross(n[bad], [0.31, 0.52, 0.8])
        return got, sure

    def solve(self, p, ids, right, up):
        """The places whose growth comes nearest to one millimetre on each millimetre: first the wanted way, then turned as little as the bending of the surface asks for."""
        x = np.stack([((p - p[:, :1]) * right[:, None]).sum(2), ((p - p[:, :1]) * up[:, None]).sum(2)], 2)
        twice = x[:, 1, 0] * x[:, 2, 1] - x[:, 1, 1] * x[:, 2, 0]
        twice = np.where(np.abs(twice) < 1e-9, 1e-9, twice)
        a, b = x[:, [1, 2, 0]], x[:, [2, 0, 1]]
        g = np.stack([a[..., 1] - b[..., 1], b[..., 0] - a[..., 0]], 1) / twice[:, None, None]      # triangle, direction, corner
        turn, k, at = np.zeros(len(p)), ids.max() + 1, None
        for step in range(7):
            w = self.area * ((self.sure + 0.03) if step == 0 else 1)
            c, s = np.cos(turn), np.sin(turn)
            to = np.stack([np.stack([c, s], 1), np.stack([-s, c], 1)], 2)                           # triangle, direction, which of the two numbers
            stiff = np.einsum("t,tdi,tdj->tij", w, g, g)
            at = solved(stiff, gather(np.einsum("t,tdi,tdk->tik", w, g, to), ids, k), ids, k, at)
            j = np.einsum("tdi,tik->tdk", g, at[ids])
            free = np.arctan2(j[:, 1, 0] - j[:, 0, 1], j[:, 0, 0] + j[:, 1, 1])
            turn = free * (1 - FOLLOW * self.sure)
        self.off, self.st = np.degrees(np.abs(free)), at[ids]
        self.right, self.up = (right * j[:, 0, i, None] + up * j[:, 1, i, None] for i in (0, 1))
        for i in range(self.piece.max() + 1):
            m = self.piece == i
            all_ = self.st[m].reshape(-1, 2)
            self.st[m] -= (all_.max(0) + all_.min(0)) / 2


def gather(a, ids, k):
    return np.stack([np.bincount(ids.ravel(), a[..., i].ravel(), k) for i in range(a.shape[2])], 1)


def solved(stiff, load, ids, k, x):
    """Conjugate gradients: a part has some thousand corners."""
    much = np.maximum(np.bincount(ids.ravel(), np.einsum("tii->ti", stiff).ravel(), k), 1e-12)[:, None]
    times = lambda y: gather(np.einsum("tij,tjk->tik", stiff, y[ids]), ids, k) + 1e-9 * much * y
    x = np.zeros_like(load) if x is None else x
    r = load - times(x)
    z = r / much
    d, rz, stop = z, (r * z).sum(0), 1e-10 * np.maximum((load * load / much).sum(0), 1e-12)
    for _ in range(1500):
        if (rz <= stop).all():
            break
        q = times(d)
        a = rz / np.maximum((d * q).sum(0), 1e-30)
        x, r = x + d * a, r - q * a
        z = r / much
        was, rz = rz, (r * z).sum(0)
        d = z + d * (rz / np.maximum(was, 1e-30))
    return x


def welded(part):
    """Corners that are one on the thing and on the map get one number; and of each triangle the piece of the layout it belongs to."""
    size = max(float(np.ptp(part.p.reshape(-1, 3), axis=0).max()), 1e-9)
    key = np.concatenate([np.round(part.p.reshape(-1, 3) / size * 1e5), np.round(part.uv.reshape(-1, 2) * 1e5)], 1).astype(np.int64)
    ids = np.unique(key, axis=0, return_inverse=True)[1].reshape(-1, 3)
    label = np.arange(ids.max() + 1)
    while True:
        new = label.copy()
        np.minimum.at(new, ids.ravel(), np.repeat(label[ids].min(1), 3))
        new = new[new]
        if (new == label).all():
            break
        label = new
    return ids, np.unique(label[ids[:, 0]], return_inverse=True)[1].reshape(-1)
