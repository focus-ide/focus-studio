"""The maps themselves, part by part: how strong the drawing and the grain are at three sizes, against the hand-over before; and whether the baked relief is still in them."""
import numpy as np

from layout import density, raster
from pictures import blur, lum, resized

STEPS = (1.5, 5, 15)            # in points of the map of the hand-over before: fine is what is lost by the first, middle what the second takes more, wide the third
LEAST = {"colour": 0.008, "slope": 0.02}
Q = 4                           # what is wide is looked at on a map so many times smaller


def pooled(a):
    h, w = (v // Q * Q for v in a.shape[:2])
    return a[:h, :w].reshape(h // Q, Q, w // Q, Q, *a.shape[2:]).mean((1, 3))


class Maps:
    """The maps of one material. on: where something lies on them; dense: points on a millimetre."""
    def __init__(self, maps, on, dense, name):
        self.maps, self.on, self.dense, self.side, self.name = maps, on, dense, len(on), name
        self.weight = pooled(on.astype(np.float32))

    def small(self, a):
        return pooled(a * (self.on[..., None] if a.ndim == 3 else self.on)) / np.maximum(self.weight, 1e-3)[(..., None) if a.ndim == 3 else ...]

    def soft(self, a, s):
        """A mean on the small map, only over what lies there."""
        w = self.weight[..., None] if a.ndim == 3 else self.weight
        return blur(a * w, s / Q) / np.maximum(blur(w, s / Q), 1e-3)

    def bands(self, unit):
        """unit: so many points of this map are one of the map of the hand-over before. By size: how far each point is off its neighbourhood, squared."""
        out = {}
        for k in ("colour", "slope"):
            a = self.maps[k]
            if a is None:
                continue
            a = lum(a)[..., None] if k == "colour" else a
            on = self.on[..., None].astype(np.float32)
            b = blur(a * on, STEPS[0] * unit) / np.maximum(blur(on, STEPS[0] * unit), 1e-3)
            c = self.small(b)
            d = self.soft(c, STEPS[1] * unit)
            out[k] = [((x - y) ** 2).sum(2) for x, y in ((a, b), (c, d), (d, self.soft(d, STEPS[2] * unit)))]
        return out


class Region:
    """What belongs to a part on them, as numbers of the points; few: the same on the small map."""
    def __init__(self, maps, mask):
        self.maps, self.at, few = maps, np.flatnonzero(mask), pooled(mask.astype(np.float32)) > 0.5
        self.few = np.flatnonzero(few)

    def strong(self, bands):
        """Of each size how far colour and slope swing over the part."""
        return {k: [float(b.reshape(-1)[self.few if i else self.at].mean()) ** 0.5 if len(self.few) else 0.0 for i, b in enumerate(x)] for k, x in bands[self.maps].items()}


def regions(skin, colours, look):
    """By name: the parts of the heavy model where their map tells them, else the meshes. look: that map of a material, 0..1."""
    pictures, out, laid = skin.maps(), {}, {}
    for p in skin.parts():
        for i in np.unique(p.m):
            laid.setdefault(p.names[min(i, len(p.names) - 1)], []).append((p, i))
    for mat, own in laid.items():
        m = pictures.get(mat, {})
        side = max((a.shape[0] for a in m.values() if a is not None), default=0)
        if not side:
            continue
        m = {k: v if v is None or v.shape[:2] == (side, side) else resized(v, (side, side), round=False) for k, v in m.items()}
        at = raster(np.concatenate([p.uv[p.m == i] for p, i in own]), side)[0]
        maps = Maps(m, at >= 0, density([p for p, _ in own], side), mat)
        parts_map = look and look(mat)
        if look is None:
            ends = np.cumsum([(p.m == i).sum() for p, i in own])
            found = {p.name: (at >= e - (p.m == i).sum()) & (at < e) for (p, i), e in zip(own, ends)}
        elif parts_map is None:
            continue
        else:
            to = ((np.arange(side) + 0.5) * parts_map.shape[0] / side).astype(int)
            here = np.round(parts_map[to][:, to] * 255).astype(int)
            here = np.where(maps.on, here[..., 0] << 16 | here[..., 1] << 8 | here[..., 2], -1)
            found = {n: here == (c[0] << 16 | c[1] << 8 | c[2]) for n, c in colours.items()}
        for n, mask in found.items():
            if mask.sum() > 60 and (n not in out or len(out[n].at) < mask.sum()):
                out[n] = Region(maps, mask)
    return out


def alike(now, was):
    """Do both lie on one layout, however their meshes are cut or called?"""
    a, b = (raster(np.concatenate([p.uv for p in s.parts()]), 512)[0] >= 0 for s in (now, was))
    return (a & b).sum() > 0.985 * (a | b).sum()


def against(job, now, was):
    """Which parts have less of anything than in the hand-over before, and which are not as they were."""
    limit, lost, changed, table = job.of("poorer").lost, [], [], {}
    any_ = next(iter(was.values()))
    x_of, y_of = ({m: m.bands(m.dense / any_.maps.dense) for m in {r.maps for r in rs.values()}} for rs in (now, was))
    for n in [n for n in now if n in was]:
        x, y = now[n].strong(x_of), was[n].strong(y_of)
        x = {k: x.get(k, [0.0] * 3) for k in y}
        table[n] = {k: {"before": [round(v, 4) for v in y[k]], "now": [round(v, 4) for v in x[k]]} for k in y}
        worst = max(((100 * (1 - x[k][i] / y[k][i]), k, i, y[k][i], x[k][i]) for k in y for i in range(3) if y[k][i] >= LEAST[k]), default=(0,))
        if worst[0] >= limit:
            lost.append((n, *worst))
        if differs(now[n], was[n], x, y):
            changed.append(n)
    job.fact("changed", n=len(changed), of=len(table), names=", ".join(changed) or "-")
    gone = [n for n in was if n not in now]
    if gone:
        job.fact("gone", names=", ".join(gone))
    lost.sort(key=lambda t: -t[1])
    for n, share, k, i, y, x in lost:
        job.find("poorer", say=f"poorer.{k}{i}", measured=round(share, 1), limit=limit, unit="%", place=n, key=n, shot="was.png", vars={"was": f"{y:.3f}", "now": f"{x:.3f}"})
    return table, [n for n, *_ in lost], changed


def differs(a, b, x, y):
    if a.maps.side != b.maps.side or len(a.at) != len(b.at) or (a.at != b.at).any():        # not point by point: by what can be told of the whole part
        mean = lambda r, k: 0 if r.maps.maps[k] is None else r.maps.maps[k].reshape(-1, r.maps.maps[k].shape[2])[r.at].mean(0)
        return any(abs(x[k][i] - y[k][i]) > max(LEAST[k], 0.15 * y[k][i]) for k in y for i in range(3)) or any(np.abs(mean(a, k) - mean(b, k)).max() > 0.012 for k in ("colour", "smooth"))
    for k, least in (("colour", 0.008), ("slope", 0.02), ("smooth", 0.01)):
        x, y = a.maps.maps[k], b.maps.maps[k]
        if (x is None) != (y is None) or x is not None and float(np.abs(x.reshape(-1, x.shape[2])[a.at] - y.reshape(-1, y.shape[2])[a.at]).mean()) > least:
            return True
    return False


def kept(job, now, normal):
    """What is wide in the relief has to be the baked one: a material brings only grain. normal: the baked map of a material."""
    limit, off = job.of("relief"), {}
    for m in {r.maps for r in now.values()}:
        n = normal(m.name)
        if n is None:
            continue
        n = n * 2 - 1
        b = -n[..., :2] / np.maximum(n[..., 2:], 0.25)
        b = b if len(b) == m.side else resized(b, (m.side, m.side), round=False)
        b, s = m.soft(m.small(b), max(5, 8 * m.side / 2048)), m.maps["slope"]
        s = np.zeros_like(b) if s is None else m.soft(m.small(s), max(5, 8 * m.side / 2048))
        off[m] = [np.degrees(np.arctan(np.hypot(s[..., 0] - b[..., 0], s[..., 1] - g * b[..., 1]))).reshape(-1) > limit.angle for g in (1, -1)]       # a bake for DirectX has green the other way round
    bad = min(([(float(off[r.maps][g][r.few].mean()) if len(r.few) else 0, len(r.few), n) for n, r in now.items() if r.maps in off] for g in (0, 1)), key=lambda b: sum(x * k for x, k, _ in b))
    if not off:
        return job.unchecked("relief", "noNormal")
    share = 100 * sum(x * k for x, k, _ in bad) / max(1, sum(k for _, k, _ in bad))
    if share >= limit.least:
        worst = sorted(bad, key=lambda b: -b[0] * b[1])
        job.find("relief", measured=round(share, 1), limit=limit.least, unit="%", place=worst[0][2], vars={"names": ", ".join(n for x, _, n in worst[:6] if x > 0.1)})


def crops(now, was, names, half=90):
    """The same place of a part before and now, its colour and its relief under one light, two points of the picture for one of the map."""
    rows = []
    for n in names[:4]:
        row = []
        for r in (was[n], now[n]):
            m = r.maps
            y, x = np.divmod(r.at, m.side)
            k = np.argmin((y - np.median(y)) ** 2 + (x - np.median(x)) ** 2)
            y, x = (int(np.clip(v, half, m.side - half)) for v in (y[k], x[k]))
            at, on = np.s_[y - half:y + half, x - half:x + half], np.zeros(m.side ** 2, bool)
            on[r.at] = True
            for what in ("colour", "slope"):
                a = m.maps[what]
                if a is None:
                    a = np.full((2 * half, 2 * half, 3), 0.5)
                elif what == "colour":
                    a = a[at]
                else:
                    to = np.dstack([-a[at], np.ones((2 * half, 2 * half))])
                    a = np.repeat(np.clip(0.1 + 0.8 * (to @ np.array([-0.6, 0.5, 0.62])) / np.linalg.norm(to, axis=2), 0, 1)[..., None], 3, 2)
                a = np.where(on.reshape(m.side, -1)[at][..., None], a, 0.35 * a + 0.03)          # what belongs to a neighbour is dimmed
                row += [np.repeat(np.repeat(a, 2, 0), 2, 1), np.full((half * 4, 4, 3), 0.03)]
        rows.append(np.hstack(row[:-1]))
    return np.vstack([x for r in rows[::-1] for x in (r, np.full((4, r.shape[1], 3), 0.03))][:-1])
