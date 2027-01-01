"""Pictures of cloth, planks and a frayed edge drawn by numbers: such as can be laid, and each with one thing wrong."""
import json

import numpy as np

from pictures import blur
from plain import png

N = 640


def cloth(count=26, uneven=0.8, holes=0.0, seed=3):
    """Threads over and under each other, thicker and thinner, or all alike with a hole between any four."""
    rng = np.random.default_rng(seed)
    def threads():
        wide = 1 + 0.6 * uneven * rng.uniform(-1, 1, count)
        ends = np.r_[0, np.cumsum(wide)] / wide.sum()
        x = (np.arange(N) + 0.5) / N
        i = np.clip(np.searchsorted(ends, x) - 1, 0, count - 1)
        return i, (x - ends[i]) / (ends[i + 1] - ends[i])
    (i, x), (j, y) = threads(), threads()
    tone = 1 + 0.16 * uneven * rng.uniform(-1, 1, (2, count))
    up = (i[None] + j[:, None]) % 2 == 0
    bump = lambda t: np.sin(np.pi * t) ** 0.6
    warp, weft = bump(x)[None] * tone[0][i][None] + np.zeros((N, 1)), bump(y)[:, None] * tone[1][j][:, None] + np.zeros((1, N))
    a = 0.42 + 0.3 * np.where(up, warp, weft)
    a = a + 0.05 * uneven * (blur(rng.random((N, N)).astype(np.float32), 2, True) - 0.5) * 4
    if holes:
        a = np.where((np.abs(x - 0.5)[None] > 0.5 - holes) & (np.abs(y - 0.5)[:, None] > 0.5 - holes), 0.08, 0.62)
    return np.clip(a[..., None] * [1.0, 0.88, 0.7], 0, 1)


def planks(seed=5):
    rng = np.random.default_rng(seed)
    a = blur(np.repeat(rng.random((1, N)), N, 0).astype(np.float32), 1, True) + 0.6 * (blur(np.repeat(rng.random((N // 16, N)), 16, 0).astype(np.float32), 3, True) - 0.5)
    return np.clip((0.25 + 0.4 * a)[..., None] * [1, 0.7, 0.45], 0, 1)


def fray():
    a, rng = cloth(), np.random.default_rng(2)
    y, top = (np.arange(N)[:, None] + 0.5) / N, 0.5 + 0.12 * blur(rng.random((1, N)).astype(np.float32).repeat(9, 0), 3, True)[4:5]
    return np.where((y < top)[..., None], a, [0.05, 0.1, 0.5])


def make(pictures, count=26, wide=60, more=()):
    def out(kit):
        files = [kit.file(f"{n}.png", png(a())) for n, a in pictures.items()]
        names = [n for n in pictures if "_" not in n] + list(more)
        return [*files, "list=" + kit.file("stuffs.json", json.dumps([{"id": n, "parts": [], "wide": wide, "count": 0 if n == "planks" else count} for n in names]))]
    return out


def sample(name, make, verdict="clean", finds=None, **settings):
    return {"name": name, "make": make, "set": {"density": 5, **settings}, "expect": {"verdict": verdict, "finds": finds or {}}}


SAMPLES = [
    sample("an uneven cloth, another cut of it and planks", make({"cloth": cloth, "cloth_2": lambda: cloth(seed=4), "planks": planks})),
    sample("a frayed edge", make({"cloth": cloth, "cloth_edge": fray})),
    sample("one without a picture", make({"cloth": cloth}, more=["felt"]), "fault", {"missing": 1}),
    sample("threads finer than the map", make({"cloth": cloth}, wide=16), "fault", {"fine": 1}),
    sample("an even net of dark holes", make({"cloth": lambda: cloth(uneven=0, holes=0.2)}), "look", {"dots": 1, "grid": 1}),
    sample("half as many threads as the list says", make({"cloth": cloth}, count=52), "look", {"count": 1}),
    sample("bright on one side", make({"cloth": lambda: cloth() * np.linspace(0.55, 1.25, N)[None, :, None]}), "look", {"light": 1}),
    sample("one colour and next to nothing on it", make({"cloth": lambda: 0.5 + 0.01 * (cloth() - 0.5)}), "look", {"flat": 1}),
]
