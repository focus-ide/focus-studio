"""What can be counted on a picture of a material: how many threads or rings go across, whether they still show in the points of the map, what carries them there."""
import numpy as np

from pictures import blur, lum, resized


def beat(l, axis):
    """How often the drawing repeats along an axis, and which share of all its change this beat holds."""
    p = l.mean(1 - axis)
    p = p - blur(p[None], len(p) / 14, True)[0]
    f = np.abs(np.fft.rfft(p * np.hanning(len(p)))) ** 2
    f[:8] = f[len(p) // 6:] = 0             # wider is a blotch, finer the grain of the picture itself
    k = int(f.argmax())
    return k, float(f[k - 1:k + 2].sum() / max(f.sum(), 1e-12))


class Measured:
    def __init__(self, t, wide, dense, light, jump, said):
        """said: how many go across the tile by the list; 0: there is nothing to count, None: nobody said."""
        l = lum(t)
        self.wide, self.dense, self.light, self.jump, self.said = wide, dense, light, jump, said
        across, up = beat(l, 1), beat(l, 0)
        up = up[0] * t.shape[1] / t.shape[0], up[1]
        sure = [k for k, share in (across, up) if share > 0.3 and said != 0]
        self.found = min(sure, key=lambda k: abs(np.log(k / said))) if sure and said else float(np.mean(sure)) if sure else 0
        self.woven = len(sure) == 2
        n = said or self.found
        self.points = wide * dense / n if n else 0          # of the map on one thread
        size = max(8, round(wide * dense)), max(8, round(wide * dense * t.shape[0] / t.shape[1]))
        m = resized(l, size[::-1])
        near = max(2.0, self.points or 6)
        h = m - blur(m, near, True)
        self.left = float(h.std() / max((l - blur(l, near / dense * t.shape[1] / wide, True)).std(), 1e-4))
        self.strong = float(h.std())
        # do the darkest points stand alone, lighter on both sides both ways? Then they are holes; the dark between threads runs on
        step, dark = int(np.clip(round(near / 2), 2, 12)), h < np.percentile(h, 12)
        self.alone = float(np.mean([(np.roll(h, step, a)[dark] > 0).mean() for a in (0, 1)]))
        # does it still repeat far off as it does close by?
        c = np.fft.irfft2(np.abs(np.fft.rfft2(h)) ** 2, h.shape)
        far = np.abs(c[h.shape[0] // 4:h.shape[0] // 2, h.shape[1] // 4:h.shape[1] // 2])
        self.regular = float(far.max() / max(c[0, 0], 1e-12)) if min(h.shape) >= 32 else 0

    def numbers(self, eye):
        return {"wide": round(self.wide, 3), "count": round(self.said or self.found, 1), "counted": round(float(self.found), 1), "density": round(self.dense, 3), "eye": round(eye, 3), "points": round(float(self.points), 2),
                "light": round(self.light, 3), "seam": round(self.jump, 3), "left": round(self.left, 3), "alone": round(self.alone, 3), "regular": round(self.regular, 3)}

    def tell(self, job, id, shot):
        def over(check, value, limit, unit="%", bad=None, more=None, **vars):
            if job.on(check) and (value > limit if bad is None else bad):
                job.find(check, measured=round(value, 1), limit=limit, unit=unit, place=id, shot=shot, key=id, vars=vars, **(more or {}))
        over("light", 100 * self.light, job.of("light").most)
        over("seam", 100 * self.jump, job.of("seam").most)
        if self.points:
            least = job.of("fine").least
            over("fine", self.points, least, "px", self.points < least, {} if self.said else {"as_": "look"})
            if self.woven:
                over("dots", 100 * self.alone, job.of("dots").most)
            if self.said and self.found:
                off = 100 * (max(self.found, self.said) / min(self.found, self.said) - 1)
                over("count", off, job.of("count").off, found=round(float(self.found)), said=round(self.said))
        if self.woven and self.points >= 4:                 # finer ones make a pattern with the points of the map, not with each other
            over("grid", 100 * self.regular, job.of("grid").most)
        over("flat", 100 * self.left, job.of("flat").least, bad=100 * self.left < job.of("flat").least or self.strong < 0.006)
