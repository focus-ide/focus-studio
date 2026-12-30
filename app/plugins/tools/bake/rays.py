"""The taking of the maps itself: from a shell round each piece of the light model a ray goes inwards for every point of the map and tells what it meets on the heavy parts of that piece; how much light gets there Cycles tells."""
import colorsys
import math

import bpy
import numpy as np

from cast import cast, covered, drop, joined, mesh_of, put, stand
from marks import BASE, thickness
from plain import many_rays, paint
from shapes import read

SHADE = 0.25            # how far a shade reaches, of the size of the thing


class Baker:
    def __init__(self, job, groups, highs, size):
        self.job, self.groups, self.highs, self.size = job, groups, highs, size
        for h in highs:
            h.o.hide_render = True
        s = bpy.context.scene
        s.render.engine, s.cycles.use_adaptive_sampling, s.cycles.use_denoising = "CYCLES", False, False
        self.over = 2 if job.set.size <= 2048 else 1           # the relief is taken twice as fine and brought together: no stairs on slanting edges
        # one picture for all, or one for each material
        names = sorted({n for g in groups for n in g.low.names})
        self.kinds = [None] if job.set.atlas == "one" or len(names) < 2 else names
        self.thin = {}
        for g in groups:
            self.reach(g)
            self.surface(g)
        self.near = self.rims() if job.set.rays == "mixed" else None
        # the ways of the rays, straight ones and averaged ones: where both are taken they are laid over each other
        self.ways = ("straight", "round") if self.near is not None else ("straight",) if job.set.rays == "straight" else ("round",)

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

    def surface(self, g):
        """Of each corner of the light piece: its place, the direction of its light, the averaged one over all faces around, and the way of the map there."""
        o = g.low.mesh([None])
        me, t = o.data, g.low.t
        me.calc_tangents(uvmap="uv")
        corners = lambda of, name, n: read(of, name, n).reshape(-1, 3, n)
        g.p, g.n, g.round = g.low.v[t].astype(np.float32), corners(me.corner_normals, "vector", 3), read(me.vertex_normals, "vector", 3)[t]
        g.tangent, g.hand = corners(me.loops, "tangent", 3), read(me.loops, "bitangent_sign", 1)[::3]
        drop(o)

    def rims(self):
        """Where the averaged rays have to stay, 1, and where the straight ones are right, 0. Beside a hard edge that the heavy model has rounded, straight rays of both sides see different things, and a line of light
        shows; farther in the averaged ones lean, and with them every bolt. The strip is as wide as the rounding. None: no hard edge, there the rays are averaged ones anyway."""
        side, any_hard = self.job.set.size, False
        out = {k: np.zeros((side, side), np.float32) for k in self.kinds}
        bpy.context.view_layer.update()
        for g in self.groups:
            x = g.low
            a, b, corners, broken, _ = x.borders(math.cos(math.radians(20)))
            at = np.flatnonzero(broken)
            if not len(at):
                continue
            any_hard = True
            mid = (x.v[a[at]] + x.v[b[at]]) / 2
            some = mid[np.linspace(0, len(mid) - 1, min(200, len(mid))).astype(int)]
            off = [min((float(np.linalg.norm(p - np.array(q))) for ok, q, *_ in (h.o.closest_point_on_mesh(p.tolist()) for h in g.highs) if ok), default=0) for p in some]
            strip = max(float(np.percentile(off, 90)) * 3.2, self.size * 0.0015)      # a right angle rounded by r stands off by 0.41 r
            uv, edge = x.uv.reshape(-1, 2) * side, np.linalg.norm(x.v[a[at]] - x.v[b[at]], axis=1)
            for (i, i2, j, j2), long in zip(corners[at], edge):
                for p, q, c in ((uv[i], uv[i2], i), (uv[j], uv[j2], j)):
                    wide = strip * float(np.linalg.norm(q - p)) / max(long, 1e-9)
                    draw(out[self.kinds[0] if len(self.kinds) < 2 else x.names[x.m[c // 3]]], p, q, wide)
        return out if any_hard else None

    def spots(self, side):
        """Every point of the maps that belongs to the thing: { picture: (its places, which piece, which triangle of it, its share of the first two corners) }."""
        out = {}
        for k in self.kinds:
            mine = [np.arange(len(g.low.t)) if len(self.kinds) < 2 else np.flatnonzero(np.array([n == k for n in g.low.names])[g.low.m]) for g in self.groups]
            of, tri = np.repeat(np.arange(len(mine)), [len(m) for m in mine]), np.concatenate(mine)
            at, i, w = covered(np.concatenate([g.low.uv[m] for g, m in zip(self.groups, mine)]), side)
            out[k] = at, of[i], tri[i], w
        return out

    def meet(self, spots, side, take, wide):
        """What the rays of each point meet: { picture: [(which points met something, so many numbers for each) for each way of the rays] }. The averaged rays are sent only where they count: beside hard edges and where a
        straight one met nothing. take: makes the numbers, of the piece, its triangles, what tells a value of the corners at the points, and what cast() brought."""
        out = {}
        for k, (at, of, tri, w) in spots.items():
            out[k] = [(np.zeros(len(at), bool), np.zeros((len(at), wide), np.float32)) for _ in self.ways]
            much = self.share(k, side, at)
            for i, g in enumerate(self.groups):
                here = np.flatnonzero(of == i)
                for way, (hit, got) in zip(self.ways, out[k]):
                    s = here[(much[here] > 0) | ~out[k][0][0][here]] if way == "round" and len(self.ways) > 1 else here
                    t, q, r = tri[s], w[s, :1], w[s, 1:]
                    mix = lambda a: a[t, 0] * q + a[t, 1] * r + a[t, 2] * (1 - q - r)
                    n = mix(g.n if way == "straight" else g.round)
                    d = n / np.maximum(np.linalg.norm(n, axis=1, keepdims=True), 1e-9)
                    start = mix(g.p) + (n if way == "straight" else d) * g.shell
                    met = cast(g.met, start, -d, g.ray)
                    hit[s], got[s] = met[0], take(g, t, mix, start - d * met[1][:, None], *met[2:])
        return out

    def share(self, k, side, at):
        """How much the averaged rays count at these points."""
        if self.near is None:
            return np.full(len(at), float(self.ways == ("round",)), np.float32)
        small = side // self.job.set.size
        return self.near[k][at // side // small, at % side // small]

    def mixed(self, k, side, at, hits):
        """The same where one sort of rays may have met nothing: there the other counts alone."""
        w = self.share(k, side, at)
        return w if len(hits) < 2 else np.where(hits[0] & hits[1], w, hits[1])

    def maps(self):
        s, side = self.job.set, self.job.set.size
        pad, out, fine = s.padding, {}, side * self.over
        self.side, self.ground, self.met = side, {}, {}
        for g in self.groups:
            g.met = joined(g.highs)
        spots = self.spots(side)
        number = {h: i for i, h in enumerate(self.highs)}
        whose = {g: np.array([number[h] for h in g.highs], np.float32) for g in self.groups}
        places = self.meet(spots, side, lambda g, t, mix, p, face, n, who: np.hstack([p, face, n, whose[g][who][:, None]]), 10)      # the place, the way of the face, that of the surface, which part
        for k, (at, *_) in spots.items():
            self.ground[k], self.met[k] = laid(at, np.ones(len(at), bool), side), laid(at, np.any([h for h, _ in places[k]], 0), side)
        ok = dict(self.met)
        if "normal" in s.maps:
            many = self.spots(fine) if fine != side else spots
            for k, got in self.meet(many, fine, bent, 3).items():
                at, hits = many[k][0], [h for h, _ in got]
                w, hit = self.mixed(k, fine, at, hits)[:, None], np.any(hits, 0)
                self.met[k] = gather(laid(at, hit.astype(np.float32)[:, None], fine), self.over)[..., 0] > 0
                v = spread(gather(laid(at, (got[0][1] * (1 - w) + got[-1][1] * w) * hit[:, None], fine), self.over), self.met[k], pad)
                long = np.linalg.norm(v, axis=2, keepdims=True)
                out[k, "normal"] = np.where(long > 1e-6, v / np.maximum(long, 1e-6), [0, 0, 1]) * 0.5 + 0.5
            del many, got
        for g in self.groups:
            drop(g.met)
        if "ao" in s.maps or "curvature" in s.maps:
            lit = self.lit(side, spots, places)
            for k, (at, *_) in spots.items():
                w = self.mixed(k, side, at, [h for h, _ in places[k]])[:, None]
                a = laid(at, lit[k][0] * (1 - w) + lit[k][-1] * w, side)
                if "ao" in s.maps:
                    out[k, "ao"] = spread(a[..., :1], ok[k], pad, 1)
                if "curvature" in s.maps:
                    out[k, "curvature"] = np.clip(0.5 + 1.6 * spread(a[..., 2:3] - a[..., 1:2], ok[k], pad, 0), 0, 1)
        self.colours = {}
        if "parts" in s.maps:
            names = sorted({h.name for h in self.highs})
            for i, n in enumerate(names):
                self.colours[n] = [round(255 * c) for c in colorsys.hsv_to_rgb(i * 0.618034 % 1, (0.55, 0.9)[i % 2], (1, 0.75, 0.5)[i % 3])]
            colours = np.array([self.colours[h.name] for h in self.highs], np.float32) / 255
            for k, (at, *_) in spots.items():
                who = np.where(self.mixed(k, side, at, [h for h, _ in places[k]]) > 0.5, places[k][-1][1][:, 9], places[k][0][1][:, 9])
                out[k, "parts"] = spread(laid(at, colours[who.astype(int)], side), ok[k], pad, 0, mix=False)
        return out

    def lit(self, side, spots, places):
        """How open to the sky each place is, how much stands close before it, a hollow, and how little is behind it, an edge that stands out: { picture: [three numbers a point, for each way of the rays] }.
        Cycles tells it, all at once, since it reads in everything anew each time. For each question a tiny face stands at the place, unseen by the rays, with a point of one picture of its own. What must not see each other stands far
        apart: every loose part, and each soft one once more by itself: what lies on a cloth or goes through it is not its other side."""
        near, step, points, back = self.size * self.job.set.edge / 100, self.size * (1.2 + SHADE), [], []
        plain, stands, spot, row = paint("plain", lambda m, n, l, c: None), [], {}, 1
        while row ** 3 < 2 * len(self.highs):
            row += 1

        def apart(name, highs):
            """These parts at a place of their own; without a name where they are."""
            i = len(spot)
            spot[name] = np.array([i % row, i // row % row, i // row ** 2], np.float32) * step
            for h in highs:
                h.o.data.materials.clear()
                h.o.data.materials.append(plain)
                o = bpy.data.objects.new(h.name, h.o.data)
                o.location = spot[name]
                bpy.context.scene.collection.objects.link(o)
                stands.append(o)
        for alone in sorted({h.alone for h in self.highs}, key=lambda n: n or ""):
            apart(alone, [h for h in self.highs if h.alone == alone])
        behind = {h: apart(h, [h]) or thickness(h, near) for h in self.highs if h.soft} if "curvature" in self.job.set.maps else {}
        fine, told = self.point(), {}
        out = {k: [np.zeros((len(at), 3), np.float32) for _ in self.ways] for k, (at, *_) in spots.items()}
        for k, (at, *_) in spots.items():
            hits = [h for h, _ in places[k]]
            w = self.mixed(k, side, at, hits)
            for i, (hit, a) in enumerate(places[k]):
                counts = hit & ((w > 0) if i else (w < 1)) if len(self.ways) > 1 else hit
                for number, h in enumerate(self.highs):
                    s = np.flatnonzero(counts & (a[:, 9] == number))
                    if not len(s):
                        continue
                    p, face, n = a[s, :3], a[s, 3:6], a[s, 6:9] / np.maximum(np.linalg.norm(a[s, 6:9], axis=1, keepdims=True), 1e-9)
                    face = face * np.where((face * n).sum(1) < 0, -1, 1)[:, None] * min(fine / 8, self.size * 1e-4)     # a little before the surface or behind it: a ray must not meet the face it comes from, nor one laid into the same place
                    sure, reach = np.ones(len(s), np.float32), np.full(len(s), near, np.float32)
                    if h in behind:
                        reach = behind[h](p)
                        sure = np.clip(reach / fine - 1, 0, 1).astype(np.float32)
                        had = told.setdefault(BASE(h.name), [0, 0])
                        had[0], had[1] = had[0] + int((sure < 0.5).sum()), had[1] + len(s)
                    points.append((p + face + spot[h.alone], n, np.full(len(s), near, np.float32), False))
                    back.append((k, i, s, slice(0, 2), sure))
                    if "curvature" in self.job.set.maps:
                        points.append((p - face + spot[h if h in behind else h.alone], -n, np.maximum(reach, near * 1e-3), True))
                        back.append((k, i, s, slice(2, 3), sure))
        self.thin = {n: 100 * a / b for n, (a, b) in told.items() if a >= b * 0.01}
        got, at = self.shaded(points), 0
        for k, i, s, which, sure in back:
            a = got[at:at + len(s)]
            at += len(s)
            if which.start:
                out[k][i][s, 2] = (1 - a[:, 0]) * sure
            else:
                out[k][i][s, 0], out[k][i][s, 1] = a[:, 0], (1 - a[:, 1]) * sure
        drop(*stands)
        return out

    def point(self):
        """How wide a point of the map is on the thing."""
        mm = uv = 0.0
        for g in self.groups:
            a, b, c = (g.low.v[g.low.t[:, i]] for i in range(3))
            d, e = g.low.uv[:, 1] - g.low.uv[:, 0], g.low.uv[:, 2] - g.low.uv[:, 0]
            mm, uv = mm + np.linalg.norm(np.cross(b - a, c - a), axis=1).sum(), uv + np.abs(d[:, 0] * e[:, 1] - d[:, 1] * e[:, 0]).sum()
        return float((mm / max(uv, 1e-9)) ** 0.5) / self.job.set.size

    def shaded(self, points):
        """points: [(places, which way is up there, how near is near, only that)]. Comes back for each place the share of the sky that is open, far around and near by, 1 and 1 where there is nothing."""
        p, up, near = (np.concatenate([x[i] for x in points]).astype(np.float32) for i in range(3))
        only, many = np.concatenate([np.full(len(x[0]), x[3]) for x in points]), len(p)
        wide, tiny = math.ceil(many ** 0.5), self.size * 5e-6
        a = np.cross(up, np.where(np.abs(up[:, :1]) > 0.7, [[0, 1, 0]], [[1, 0, 0]]).astype(np.float32))
        a /= np.maximum(np.linalg.norm(a, axis=1, keepdims=True), 1e-9)
        b = np.cross(up, a)
        me = mesh_of("places", np.stack([p - tiny * a - tiny * b, p + tiny * a - tiny * b, p + tiny * b], 1).reshape(-1, 3), np.arange(many * 3), np.arange(many) * 3)
        put(me, "up", "FLOAT_VECTOR", "FACE", up)
        put(me, "near", "FLOAT", "FACE", near)
        spot = np.stack([np.arange(many) % wide, np.arange(many) // wide], 1).astype(np.float32)
        me.uv_layers.new(name="uv").uv.foreach_set("vector", ((spot[:, None] + np.array([[0.1, 0.1], [0.9, 0.1], [0.5, 0.95]], np.float32)) / wide).astype(np.float32).ravel())
        im = bpy.data.images.new("shade", wide, wide, alpha=True, float_buffer=True, is_data=True)
        im.generated_color = (0, 0, 0, 0)

        def open_sky(m, n, links, colour):
            join = n.new("ShaderNodeCombineColor")
            told = {}
            for name, socket in (("up", "Vector"), ("near", "Fac")):
                x = n.new("ShaderNodeAttribute")
                x.attribute_name = name
                told[name] = x.outputs[socket]
            for i, far in enumerate((told["near"],) if m.name.startswith("near") else (self.size * SHADE, told["near"])):
                ao = n.new("ShaderNodeAmbientOcclusion")
                ao.samples = 16
                links.new(told["up"], ao.inputs["Normal"])
                if i or m.name.startswith("near"):
                    links.new(far, ao.inputs["Distance"])
                else:
                    ao.inputs["Distance"].default_value = far
                links.new(ao.outputs["AO"], join.inputs[i])
            links.new(join.outputs[0], colour)
            n.active = n.new("ShaderNodeTexImage")
            n.active.image = im
        me.materials.append(paint("far and near", open_sky))
        me.materials.append(paint("near", open_sky))
        me.polygons.foreach_set("material_index", only.astype(np.int32))
        o, s = stand(me), bpy.context.scene
        o.hide_render, o.visible_shadow = False, False
        bpy.ops.object.select_all(action="DESELECT")
        o.select_set(True)
        bpy.context.view_layer.objects.active = o
        s.cycles.samples = 8
        bake = lambda: bpy.ops.object.bake(type="EMIT", margin=0, use_clear=False, target="IMAGE_TEXTURES", use_selected_to_active=False)
        many_rays(True)
        try:
            bake()
        except RuntimeError:
            many_rays(False)                # a card that is full or too old
            bake()
        got = np.empty(wide * wide * 4, np.float32)
        im.pixels.foreach_get(got)
        bpy.data.images.remove(im)
        drop(o)
        return got.reshape(-1, 4)[:many]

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


def laid(at, a, side):
    """Values of points onto their places on the map."""
    out = np.zeros((side * side, *a.shape[1:]), a.dtype)
    out[at] = a
    return out.reshape(side, side, *a.shape[1:])


def bent(g, tri, mix, place, face, n, who):
    """The direction of the surface as the map has it, in the frame of MikkTSpace: nothing in it is made one long on the way."""
    a, z = mix(g.n), mix(g.tangent)
    b = np.cross(a, z) * g.hand[tri, None]
    x = np.cross(b, a)
    v = np.stack([(n * x).sum(1), (n * np.cross(a, z)).sum(1), (n * np.cross(z, b)).sum(1)], 1) * np.sign((z * x).sum(1))[:, None]
    return v / np.maximum(np.linalg.norm(v, axis=1, keepdims=True), 1e-9)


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
