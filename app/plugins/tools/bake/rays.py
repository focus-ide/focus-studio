"""The taking of the maps itself: Cycles sends a ray from a shell round each piece of the light model inwards and writes what it meets on the heavy parts of that piece."""
import colorsys
import math

import bpy
import numpy as np
from mathutils.bvhtree import BVHTree


def paint(name, build):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    n, links = m.node_tree.nodes, m.node_tree.links
    n.clear()
    out, glow = n.new("ShaderNodeOutputMaterial"), n.new("ShaderNodeEmission")
    links.new(glow.outputs[0], out.inputs[0])
    build(m, n, links, glow.inputs[0])
    return m


class Baker:
    def __init__(self, job, groups, highs, size):
        self.job, self.groups, self.highs, self.size = job, groups, highs, size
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

    def shoot(self, kind, side, samples, onto, own):
        """own: only the parts of the piece can be met. onto: a picture for each material."""
        for k, image in onto.items():
            self.blank[k].node_tree.nodes.active.image = image
        s = bpy.context.scene
        s.cycles.samples = samples
        for g in self.groups:
            for other in self.groups:
                other.o.hide_render = other is not g
            bpy.ops.object.select_all(action="DESELECT")
            for h in (g.highs if own else []):
                h.o.select_set(True)
            g.o.select_set(True)
            bpy.context.view_layer.objects.active = g.o
            bpy.ops.object.bake(type=kind, width=side, height=side, margin=0, use_clear=False, target="IMAGE_TEXTURES", use_selected_to_active=own, use_cage=own,
                                cage_extrusion=g.shell if own else 0, max_ray_distance=g.ray if own else 0, normal_space="TANGENT", normal_r="POS_X", normal_g="POS_Y", normal_b="POS_Z")

    def pictures(self, side):
        out = {}
        for k in self.kinds:
            im = bpy.data.images.new(f"{k}", side, side, alpha=True, float_buffer=True, is_data=True)
            im.generated_color = (0, 0, 0, 0)
            out[k] = im
        return out

    def taken(self, kind, side, samples, own=True):
        onto = self.pictures(side)
        self.shoot(kind, side, samples, onto, own)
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
        self.side = side * self.over
        self.dress(lambda h: plain)
        self.ground = {k: a[..., 3] > 0.5 for k, a in self.taken("EMIT", self.side, 1, own=False).items()}
        relief = self.taken("NORMAL", self.side, 1)
        self.met = {k: a[..., 3] > 0.5 for k, a in relief.items()}
        if "normal" in s.maps:
            for k, a in relief.items():
                v = (a[..., :3] * 2 - 1) * self.met[k][..., None]
                v, w = gather(v, self.over), gather(self.met[k][..., None].astype(np.float32), self.over)[..., 0]
                v = spread(v, w > 0, pad)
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
        for g in self.groups:
            bpy.data.objects.remove(g.o)
        return out

    def shades(self, m, n, links, colour):
        """red: how open to the sky; green: how much stands within reach before the surface, a hollow; blue: how little is behind it, an edge that stands out."""
        join, near = n.new("ShaderNodeCombineColor"), self.size * self.job.set.edge / 100
        for i, (inside, far) in enumerate(((False, self.size * 0.25), (False, near), (True, near))):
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


def gather(a, k):
    if k == 1:
        return a
    h, w, c = a.shape
    return a.reshape(h // k, k, w // k, k, c).mean((1, 3))


def spread(a, ok, steps, ground=0.0, mix=True):
    """Beyond the border of a piece its last colour goes on, or the smaller pictures of the graphics card bring the ground in at the seams."""
    a, ok = np.where(ok[..., None], a, 0).astype(np.float32), ok.copy()
    for _ in range(steps):
        if ok.all():
            break
        total, n = np.zeros_like(a), np.zeros(ok.shape, np.float32)
        for dy, dx in ((0, 1), (0, -1), (1, 0), (-1, 0), (1, 1), (1, -1), (-1, 1), (-1, -1)):
            there = np.roll(ok, (dy, dx), (0, 1))
            new = there & ~ok & ((n == 0) | mix)
            total[new] += np.roll(a, (dy, dx), (0, 1))[new]
            n[new] += 1
        got = n > 0
        a[got] = total[got] / n[got][:, None]
        ok |= got
    return np.where(ok[..., None], a, ground)
