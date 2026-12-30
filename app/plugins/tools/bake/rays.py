"""The taking of the maps itself: Cycles sends a ray from a shell round each piece of the light model inwards and writes what it meets on the heavy parts of that piece."""
import colorsys
import math

import bpy
import numpy as np
from mathutils.bvhtree import BVHTree

from plain import many_rays, paint

SHADE = 0.25            # how far a shade reaches, of the size of the thing


class Baker:
    def __init__(self, job, groups, highs, size):
        self.job, self.groups, self.highs, self.size = job, groups, highs, size
        for h in highs:
            p = h.points()
            h.box, h.less = (p.min(0), p.max(0)), None
        s = bpy.context.scene
        s.render.engine, s.cycles.device, s.cycles.use_adaptive_sampling, s.cycles.use_denoising = "CYCLES", "CPU", False, False
        self.over = 2 if job.set.size <= 2048 else 1           # the relief is taken twice as fine and brought together: no stairs on slanting edges
        # one picture for all, or one for each material
        names = sorted({n for g in groups for n in g.low.names})
        self.kinds = [None] if job.set.atlas == "one" or len(names) < 2 else names
        for g in groups:
            self.reach(g)
        self.blank = {k: paint(f"onto {k}", lambda m, n, l, c: c.__setattr__("default_value", (1, 1, 1, 1))) for k in self.kinds}
        for m in self.blank.values():
            m.node_tree.nodes.active = m.node_tree.nodes.new("ShaderNodeTexImage")
        for g in groups:
            g.o = g.low.mesh([self.blank[k] for k in (g.low.names if len(self.kinds) > 1 else [None])])
        self.near = self.rims() if job.set.rays == "mixed" else None
        self.straight = job.set.rays == "straight" or self.near is not None
        if self.straight:
            for g in groups:
                g.open = g.low.shell(g.shell)

    def reach(self, g):
        """How far the heavy parts stand out of this piece and lie behind it: so far out the rays begin, so far in they go."""
        tree, out, deep, at = g.low.tree(), 0.0, 0.0, g.low.v[0]
        pts = np.vstack([h.some(max(400, 30000 // len(g.highs))) for h in g.highs])
        for p in pts:
            q, n, _, d = tree.find_nearest(p)
            if q is None:
                continue
            side = (p[0] - q[0]) * n[0] + (p[1] - q[1]) * n[1] + (p[2] - q[2]) * n[2]
            if side > out:
                out, at = side, (p if side > deep else at)
            elif -side > deep:
                deep, at = -side, (p if -side > out else at)
        g.out, g.deep, g.at = out, deep, at
        if self.job.set.reach:
            g.shell, g.ray = [self.size * self.job.set.reach / 100 * k for k in (1, 2)]
        else:
            g.shell = max(out * 1.15, self.size * 0.0005)
            g.ray = g.shell + max(deep * 1.5, self.size * 0.002)

    def rims(self):
        """Where the averaged rays have to stay, 1, and where the straight ones are right, 0. Beside a hard edge that the heavy model has rounded, straight rays of both sides see different things, and a line of light
        shows; farther in the averaged ones lean, and with them every bolt. The strip is as wide as the rounding. None: no hard edge, there the rays are averaged ones anyway."""
        side, any_hard = self.job.set.size, False
        out = {k: np.zeros((side, side), np.float32) for k in self.kinds}
        for g in self.groups:
            x = g.low
            a, b, corners, broken, _ = x.borders(math.cos(math.radians(20)))
            at = np.flatnonzero(broken)
            if not len(at):
                continue
            any_hard = True
            trees = [BVHTree.FromPolygons(h.points().tolist(), [p.vertices[:] for p in h.o.data.polygons]) for h in g.highs] if sum(len(h.o.data.polygons) for h in g.highs) < 3e6 else []
            mid = (x.v[a[at]] + x.v[b[at]]) / 2
            some = mid[np.linspace(0, len(mid) - 1, min(200, len(mid))).astype(int)]
            off = [min((d for d in (t.find_nearest(p)[3] for t in trees) if d is not None), default=0) for p in some] or [self.size * 0.004]
            strip = max(float(np.percentile(off, 90)) * 3.2, self.size * 0.0015)      # a right angle rounded by r stands off by 0.41 r
            uv, edge = x.uv.reshape(-1, 2) * side, np.linalg.norm(x.v[a[at]] - x.v[b[at]], axis=1)
            for (i, i2, j, j2), long in zip(corners[at], edge):
                for p, q, c in ((uv[i], uv[i2], i), (uv[j], uv[j2], j)):
                    wide = strip * float(np.linalg.norm(q - p)) / max(long, 1e-9)
                    draw(out[self.kinds[0] if len(self.kinds) < 2 else x.names[x.m[c // 3]]], p, q, wide)
        return out if any_hard else None

    def beside(self, g):
        """The parts of other pieces that can throw a shade onto this one: no farther off than a shade reaches."""
        low, top = np.min([h.box[0] for h in g.highs], 0), np.max([h.box[1] for h in g.highs], 0)
        by = [h for h in self.highs if h not in g.highs and np.linalg.norm(np.maximum(0, np.maximum(h.box[0] - top, low - h.box[1]))) < self.size * SHADE]
        for h in by:
            h.less = h.less or h.thin(self.size * min(1 / 600, self.job.set.edge / 400))
        return by

    def shoot(self, kind, side, samples, onto, own, straight=False):
        """own: only the parts of the piece can be met. onto: a picture for each material."""
        for k, image in onto.items():
            self.blank[k].node_tree.nodes.active.image = image
        s = bpy.context.scene
        s.cycles.samples = samples
        for g in self.groups:
            for other in self.groups:
                other.o.hide_render = other is not g
            # Cycles reads in everything that is not hidden, anew for each piece, and millions of faces cost more than the rays: its own parts in full, for the shade the neighbours thinned
            by = self.beside(g) if own and samples > 1 else []
            for h in self.highs:
                h.o.hide_render = not own or h not in g.highs
                if h.less:
                    h.less.hide_render = h not in by
            bpy.ops.object.select_all(action="DESELECT")
            for h in (g.highs if own else []):
                h.o.select_set(True)
            g.o.select_set(True)
            bpy.context.view_layer.objects.active = g.o
            bpy.ops.object.bake(type=kind, width=side, height=side, margin=0, use_clear=False, target="IMAGE_TEXTURES", use_selected_to_active=own, use_cage=own,
                                cage_extrusion=0 if straight or not own else g.shell, cage_object=g.open.name if straight else "", max_ray_distance=g.ray if own else 0, normal_space="TANGENT", normal_r="POS_X", normal_g="POS_Y", normal_b="POS_Z")

    def pictures(self, side):
        out = {}
        for k in self.kinds:
            im = bpy.data.images.new(f"{k}", side, side, alpha=True, float_buffer=True, is_data=True)
            im.generated_color = (0, 0, 0, 0)
            out[k] = im
        return out

    def taken(self, kind, side, samples, own=True):
        """By both sorts of rays, if it needs them, laid over each other."""
        if not own or not self.straight:
            return self.once(kind, side, samples, own)
        a = self.once(kind, side, samples, own, True)
        if self.near is None:
            return a
        for k, b in self.once(kind, side, samples, own).items():
            w = np.repeat(np.repeat(self.near[k], side // len(self.near[k]), 0), side // len(self.near[k]), 1)[..., None]
            if kind == "EMIT" and samples == 1:
                w = np.round(w)                 # parts: one colour or the other
            hit = a[k][..., 3:] > 0.5, b[..., 3:] > 0.5
            w = np.where(hit[0] & hit[1], w, hit[1])
            a[k] = a[k] * (1 - w) + b * w
        return a

    def once(self, kind, side, samples, own=True, straight=False):
        onto = self.pictures(side)
        many_rays(samples > 1)
        try:
            self.shoot(kind, side, samples, onto, own, straight)
        except RuntimeError:
            if samples == 1:
                raise
            many_rays(False)                # a card that is full or too old
            self.shoot(kind, side, samples, onto, own, straight)
        out = {}
        for k, im in onto.items():
            a = np.empty(side * side * 4, np.float32)
            im.pixels.foreach_get(a)
            out[k] = a.reshape(side, side, 4)
            bpy.data.images.remove(im)
        return out

    def dress(self, mats):
        for h in self.highs:
            h.o.data.materials.clear()
            h.o.data.materials.append(mats(h))

    def maps(self):
        s, side = self.job.set, self.job.set.size
        pad, out, plain = s.padding, {}, paint("plain", lambda m, n, l, c: None)
        fine = side * self.over
        self.side = side
        self.dress(lambda h: plain)
        self.ground = {k: a[..., 3] > 0.5 for k, a in self.taken("EMIT", side, 1, own=False).items()}
        relief = self.taken("NORMAL", fine, 1)
        met = {k: a[..., 3] > 0.5 for k, a in relief.items()}
        self.met = {k: gather(m[..., None].astype(np.float32), self.over)[..., 0] > 0 for k, m in met.items()}
        if "normal" in s.maps:
            for k, a in relief.items():
                v = spread(gather((a[..., :3] * 2 - 1) * met[k][..., None], self.over), self.met[k], pad)
                long = np.linalg.norm(v, axis=2, keepdims=True)
                out[k, "normal"] = np.where(long > 1e-6, v / np.maximum(long, 1e-6), [0, 0, 1]) * 0.5 + 0.5
        del relief
        if "ao" in s.maps or "curvature" in s.maps:
            shade = paint("shade", self.shades)
            self.dress(lambda h: shade)
            for k, a in self.taken("EMIT", side, 8).items():
                a, ok = a[..., :3], a[..., 3] > 0.5
                if "ao" in s.maps:
                    out[k, "ao"] = spread(a[..., :1], ok, pad, 1)
                if "curvature" in s.maps:
                    out[k, "curvature"] = np.clip(0.5 + 1.6 * spread(a[..., 2:3] - a[..., 1:2], ok, pad, 0), 0, 1)
        self.colours = {}
        if "parts" in s.maps:
            names = sorted({h.name for h in self.highs})
            for i, n in enumerate(names):
                self.colours[n] = [round(255 * c) for c in colorsys.hsv_to_rgb(i * 0.618034 % 1, (0.55, 0.9)[i % 2], (1, 0.75, 0.5)[i % 3])]
            mats = {n: paint(n, lambda m, x, l, c, n=n: c.__setattr__("default_value", (*[v / 255 for v in self.colours[n]], 1))) for n in names}
            self.dress(lambda h: mats[h.name])
            for k, a in self.taken("EMIT", side, 1).items():
                out[k, "parts"] = spread(a[..., :3], a[..., 3] > 0.5, pad, 0, mix=False)
        for h in self.highs:
            if h.less:
                bpy.data.objects.remove(h.less)
        for g in self.groups:
            bpy.data.objects.remove(g.o)
            if self.straight:
                bpy.data.objects.remove(g.open)
        return out

    def shades(self, m, n, links, colour):
        """red: how open to the sky; green: how much stands within reach before the surface, a hollow; blue: how little is behind it, an edge that stands out."""
        join, near = n.new("ShaderNodeCombineColor"), self.size * self.job.set.edge / 100
        for i, (inside, far) in enumerate(((False, self.size * SHADE), (False, near), (True, near))):
            ao = n.new("ShaderNodeAmbientOcclusion")
            ao.inside, ao.samples = inside, 16
            ao.inputs["Distance"].default_value = far
            if i:
                less = n.new("ShaderNodeMath")
                less.operation = "SUBTRACT"
                less.inputs[0].default_value = 1
                links.new(ao.outputs["AO"], less.inputs[1])
                links.new(less.outputs[0], join.inputs[i])
            else:
                links.new(ao.outputs["AO"], join.inputs[i])
        links.new(join.outputs[0], colour)

    # ---- where a ray met nothing ----
    def lost_share(self):
        ground = sum(int(a.sum()) for a in self.ground.values())
        return 100 * sum(int((a & ~self.met[k]).sum()) for k, a in self.ground.items()) / max(1, ground)

    def lost_most(self):
        """The piece, the place on the map and on the thing where most of them lie together."""
        best = None
        for k, a in self.ground.items():
            lost, cell = a & ~self.met[k], max(1, self.side // 32)
            n = lost[:cell * 32, :cell * 32].reshape(32, cell, 32, cell).sum((1, 3)) if self.side >= 32 else lost
            y, x = np.unravel_index(n.argmax(), n.shape)
            if n[y, x] and (best is None or n[y, x] > best[0]):
                ys, xs = np.nonzero(lost[y * cell:(y + 1) * cell, x * cell:(x + 1) * cell])
                i = len(ys) // 2
                best = n[y, x], k, ((x * cell + xs[i] + 0.5) / self.side, (y * cell + ys[i] + 0.5) / self.side)
        if not best:
            return None
        _, k, uv = best
        for g in self.groups:
            x = g.low
            a, b, c = x.uv[:, 0], x.uv[:, 1], x.uv[:, 2]
            d = (b[:, 0] - a[:, 0]) * (c[:, 1] - a[:, 1]) - (c[:, 0] - a[:, 0]) * (b[:, 1] - a[:, 1])
            d = np.where(np.abs(d) < 1e-14, np.nan, d)
            q = ((b[:, 0] - uv[0]) * (c[:, 1] - uv[1]) - (c[:, 0] - uv[0]) * (b[:, 1] - uv[1])) / d
            r = ((c[:, 0] - uv[0]) * (a[:, 1] - uv[1]) - (a[:, 0] - uv[0]) * (c[:, 1] - uv[1])) / d
            hit = np.flatnonzero((q >= -1e-4) & (r >= -1e-4) & (q + r <= 1.0001))
            if len(hit) and (k is None or k in x.names):
                i = hit[0]
                p = x.v[x.t[i]]
                return g, uv, p[0] * q[i] + p[1] * r[i] + p[2] * (1 - q[i] - r[i])
        return None


def draw(a, p, q, wide):
    """A line on the map: 1 up to its width, then falling to 0."""
    side, far = len(a), wide * 1.6 + 1
    x0, y0 = np.maximum(np.floor(np.minimum(p, q) - far), 0).astype(int)
    x1, y1 = np.minimum(np.ceil(np.maximum(p, q) + far) + 1, side).astype(int)
    if x1 <= x0 or y1 <= y0:
        return
    y, x = np.mgrid[y0:y1, x0:x1] + 0.5
    d = q - p
    t = np.clip(((x - p[0]) * d[0] + (y - p[1]) * d[1]) / max(float(d @ d), 1e-9), 0, 1)
    off = np.hypot(x - p[0] - t * d[0], y - p[1] - t * d[1])
    s = np.clip((far - off) / max(far - wide, 1e-6), 0, 1)
    a[y0:y1, x0:x1] = np.maximum(a[y0:y1, x0:x1], s * s * (3 - 2 * s))


def gather(a, k):
    if k == 1:
        return a
    h, w, c = a.shape
    return a.reshape(h // k, k, w // k, k, c).mean((1, 3))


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
