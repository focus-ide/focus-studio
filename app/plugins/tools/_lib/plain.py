"""Pictures of a model as plain numbers, without a studio: a camera that sees straight, a colour that no lamp changes, the surface lit afterwards."""
import os
import struct
import zlib

import bpy
import numpy as np
from mathutils import Matrix, Vector

VIEWS = {"front": (0, 1, 0), "left": (-1, 0, 0), "back": (0, -1, 0), "right": (1, 0, 0), "top": (0, 0, -1), "bottom": (0, 0, 1), "quarter": (-0.66, 0.66, -0.36), "quarter back": (0.66, -0.66, -0.36)}


def paint(name, build):
    """A material that shines by itself; build(material, nodes, links, the socket of its colour)."""
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    m.cycles.emission_sampling = "NONE"        # it is seen, it lights nothing: else Cycles makes a lamp of each face, and with millions of them that takes longer than the picture
    n, links = m.node_tree.nodes, m.node_tree.links
    n.clear()
    out, glow = n.new("ShaderNodeOutputMaterial"), n.new("ShaderNodeEmission")
    links.new(glow.outputs[0], out.inputs[0])
    build(m, n, links, glow.inputs[0])
    return m


def looks(m, n, links, colour, picture=None):
    """The direction of the surface as a colour, with the relief map if there is one."""
    way = n.new("ShaderNodeNewGeometry").outputs["Normal"]
    if picture:
        tex, bend = n.new("ShaderNodeTexImage"), n.new("ShaderNodeNormalMap")
        tex.image = picture
        links.new(tex.outputs[0], bend.inputs["Color"])
        way = bend.outputs[0]
    half = n.new("ShaderNodeVectorMath")
    half.operation = "MULTIPLY_ADD"
    links.new(way, half.inputs[0])
    half.inputs[1].default_value = half.inputs[2].default_value = (0.5, 0.5, 0.5)
    links.new(half.outputs[0], colour)


def many_rays(yes):
    """Much light goes to the graphics card, if there is one: ten times as fast. Not by OptiX: that one is built anew for minutes at its first use on a computer. Single rays are the processor's: there the way to the card costs more."""
    s = bpy.context.scene
    s.cycles.device = "CPU"
    if not yes or os.environ.get("FOCUS_CALM"):
        return
    prefs = bpy.context.preferences.addons["cycles"].preferences
    for kind in ("CUDA", "HIP", "METAL", "ONEAPI"):
        try:
            prefs.compute_device_type = kind
            prefs.get_devices()
        except TypeError:
            continue
        if any(d.type == kind for d in prefs.devices):
            for d in prefs.devices:
                d.use = d.type == kind
            s.cycles.device = "GPU"
            return


def straight(a):
    """Colours of looks() back as directions."""
    n = a[..., :3] * 2 - 1
    return n / np.maximum(np.linalg.norm(n, axis=2, keepdims=True), 1e-6)


def lit(n, ok, lamp):
    """n: to the right, up, to the eye."""
    lamp = np.array(lamp) / np.linalg.norm(lamp)
    half = lamp + [0, 0, 1]
    half /= np.linalg.norm(half)
    v = 0.1 + 0.62 * np.clip(n @ lamp, 0, 1) + 0.35 * np.clip(n @ half, 0, 1) ** 40
    return np.where(ok, np.clip(v, 0, 1) ** 0.8, 0.13)[..., None] * [1, 1, 1]


class Camera:
    def __init__(self, points, out, side):
        self.pts, self.out, self.side = points, out, side
        self.mid = Vector((points.min(0) + points.max(0)) / 2)
        self.wide = max(float(np.linalg.norm(np.ptp(points, axis=0))), 1e-6) * 1.02
        s = bpy.context.scene
        self.o = bpy.data.objects.new("cam", bpy.data.cameras.new("cam"))
        s.collection.objects.link(self.o)
        s.camera, self.o.data.type, self.o.data.clip_end, self.o.data.clip_start = self.o, "ORTHO", self.wide * 10, self.wide * 1e-4
        s.render.engine, s.cycles.device, s.cycles.use_adaptive_sampling, s.cycles.use_denoising = "CYCLES", "CPU", False, False
        s.render.resolution_x = s.render.resolution_y = side
        s.render.film_transparent, s.render.image_settings.file_format, s.render.image_settings.color_depth = True, "OPEN_EXR", "32"

    def turn(self, d, at=None, span=None):
        """Looks along d at the whole thing, or at a place of it. axes: to the right, up, to the eye."""
        d = Vector(d).normalized()
        x = d.cross(Vector((0, 0, 1)) if abs(d.z) < 0.99 else Vector((0, 1 if d.z < 0 else -1, 0))).normalized()
        up = x.cross(d)
        self.d, self.x, self.up, self.axes = d, x, up, np.array([x[:], up[:], (-d)[:]])
        across = self.pts @ self.axes[:2].T
        self.span = span or float(np.ptp(across, axis=0).max()) * 1.08
        self.spot = (Vector(at).dot(x), Vector(at).dot(up)) if at is not None else tuple((across.max(0) + across.min(0)) / 2)
        self.depth = Vector(at if at is not None else self.mid).dot(d) - self.wide
        self.o.data.ortho_scale = self.span
        self.o.matrix_world = Matrix.Translation(self.point(0.5, 0.5)) @ Matrix((x, up, -d)).transposed().to_4x4()

    def point(self, u, v):
        """Where in the world, before the thing, a place of the picture begins."""
        return self.x * ((u - 0.5) * self.span + self.spot[0]) + self.up * ((v - 0.5) * self.span + self.spot[1]) + self.d * self.depth

    def shot(self, samples=8):
        """The numbers of the picture, its lowest line first."""
        s, f = bpy.context.scene, os.path.join(self.out, ".shot.exr")
        s.cycles.samples, s.render.filepath = samples, f
        many_rays(samples >= 24)
        try:
            bpy.ops.render.render(write_still=True)
        except RuntimeError:
            many_rays(False)                # a card that is full or too old
            bpy.ops.render.render(write_still=True)
        im = bpy.data.images.load(f)
        im.colorspace_settings.name = "Non-Color"
        a = np.empty(self.side * self.side * 4, np.float32)
        im.pixels.foreach_get(a)
        bpy.data.images.remove(im)
        os.remove(f)
        return a.reshape(self.side, self.side, 4)


def png(a, bits=8):
    """0..1, the first line is the lowest one. In eight bits a smooth slope would come out in steps that gloss shows: a grain finer than a step hides them, always the same."""
    a = np.clip(a[::-1], 0, 1)
    top = (1 << bits) - 1
    grain = np.random.default_rng(7).random(a.shape, np.float32) if bits == 8 and a.shape[2] >= 3 else 0.5
    flat = np.abs(a * top - np.round(a * top)) < 1e-3
    a = np.where(flat, np.round(a * top), np.floor(a * top + grain)).clip(0, top).astype(">u2" if bits == 16 else np.uint8)
    h, w, c = a.shape
    lines = np.hstack([np.zeros((h, 1), np.uint8), a.reshape(h, -1).view(np.uint8).reshape(h, -1)])
    part = lambda kind, data: struct.pack(">I", len(data)) + kind + data + struct.pack(">I", zlib.crc32(kind + data))
    return b"\x89PNG\r\n\x1a\n" + part(b"IHDR", struct.pack(">IIBBBBB", w, h, bits, {1: 0, 3: 2, 4: 6}[c], 0, 0, 0)) + part(b"IDAT", zlib.compress(lines.tobytes(), 4)) + part(b"IEND", b"")
