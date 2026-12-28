"""The studio: a ground that rises behind the thing without an edge, three soft lamps, a camera that takes the whole thing in. All of it is as large as the thing."""
import math

import bpy
from mathutils import Vector

GROUND = {"dark": (0.045, 0.053, 0.066), "light": (0.62, 0.64, 0.67)}


class Studio:
    def __init__(self, points, ground):
        self.scene = bpy.context.scene
        self.points = points
        low, high = [[f(p[i] for p in points) for i in range(3)] for f in (min, max)]
        self.low = low[2]
        self.middle = Vector([(a + b) / 2 for a, b in zip(low, high)])
        self.size = max((Vector(high) - Vector(low)).length, 1e-6)
        self.pivot = self._put("pivot", None)
        self.pivot.location = self.middle
        bpy.context.view_layer.update()
        self.floor = None if ground == "transparent" else self._floor(GROUND[ground])
        self.lamps = [
            self._lamp((-1.5, -1.9, 1.8), 1.7, 62, (1.0, 0.96, 0.9)),
            self._lamp((2.1, -1.3, 0.8), 2.0, 17, (0.85, 0.92, 1.0)),
            self._lamp((0.7, 2.1, 1.9), 1.0, 88, (1.0, 1.0, 1.0)),
        ]
        self._sky()
        self.camera = self._put("camera", bpy.data.cameras.new("camera"))
        self.camera.data.lens = 70
        self.camera.data.clip_start = self.size * 0.01
        self.camera.data.clip_end = self.size * 60
        self.scene.camera = self.camera
        self.scene.render.film_transparent = ground == "transparent"

    def _put(self, name, data):
        o = bpy.data.objects.new(name, data)
        self.scene.collection.objects.link(o)
        return o

    def _floor(self, colour):
        s, mid = self.size, self.middle
        rise = [(-7, 0)] + [(1.6 + 3 * math.sin(k * math.pi / 24), 3 - 3 * math.cos(k * math.pi / 24)) for k in range(13)] + [(4.6, 14)]
        points = [(mid.x + x * s, mid.y + y * s, self.low + z * s) for y, z in rise for x in (-14, 14)]
        mesh = bpy.data.meshes.new("ground")
        mesh.from_pydata(points, [], [(2 * i, 2 * i + 1, 2 * i + 3, 2 * i + 2) for i in range(len(rise) - 1)])
        mesh.polygons.foreach_set("use_smooth", [True] * len(mesh.polygons))
        m = bpy.data.materials.new("ground")
        m.use_nodes = True
        b = m.node_tree.nodes["Principled BSDF"]
        b.inputs["Base Color"].default_value = (*colour, 1)
        b.inputs["Roughness"].default_value = 0.9
        b.inputs["Specular IOR Level"].default_value = 0.08  # (the lamp behind would lie on it as a bright sheen)
        mesh.materials.append(m)
        o = self._put("ground", mesh)
        self._follow(o)
        self.colour = colour
        return o

    def _lamp(self, at, size, power, colour):
        s = self.size
        light = bpy.data.lights.new("lamp", "AREA")
        light.size, light.energy, light.color = size * s, power * s * s, colour
        o = self._put("lamp", light)
        o.location = self.middle + Vector(at) * s
        o.rotation_euler = (self.middle - o.location).to_track_quat("-Z", "Y").to_euler()
        self._follow(o)
        return light

    def _follow(self, o):
        """Goes round with the camera: every view is lit alike."""
        bpy.context.view_layer.update()
        o.parent = self.pivot
        o.matrix_parent_inverse = self.pivot.matrix_world.inverted()

    def _sky(self):
        """What metal mirrors: dark below, lighter above."""
        w = bpy.data.worlds.new("sky")
        self.scene.world = w
        w.use_nodes = True
        t = w.node_tree
        at, parts, ramp = t.nodes.new("ShaderNodeTexCoord"), t.nodes.new("ShaderNodeSeparateXYZ"), t.nodes.new("ShaderNodeValToRGB")
        ramp.color_ramp.elements[0].position, ramp.color_ramp.elements[0].color = 0.3, (0.05, 0.06, 0.08, 1)
        ramp.color_ramp.elements[1].position, ramp.color_ramp.elements[1].color = 1.0, (0.62, 0.7, 0.82, 1)
        half = t.nodes.new("ShaderNodeMapRange")
        half.inputs["From Min"].default_value = -1
        t.links.new(at.outputs["Generated"], parts.inputs[0])
        t.links.new(parts.outputs["Z"], half.inputs["Value"])
        t.links.new(half.outputs["Result"], ramp.inputs[0])
        back = t.nodes["Background"]
        t.links.new(ramp.outputs[0], back.inputs[0])
        back.inputs[1].default_value = 0.42

    def look(self, turn, lift):
        """From the front, so many degrees to the right of it and over it; the thing fills the frame."""
        a, up = math.radians(turn), math.radians(lift)
        d = Vector((math.sin(a) * math.cos(up), -math.cos(a) * math.cos(up), math.sin(up)))
        self.pivot.rotation_euler[2] = a
        self.camera.rotation_euler = d.to_track_quat("Z", "Y").to_euler()
        bpy.context.view_layer.update()
        turned = self.camera.rotation_euler.to_matrix()
        right, over = turned.col[0], turned.col[1]
        r = self.scene.render
        wide = 18 / self.camera.data.lens
        tx, ty = (wide * min(1, r.resolution_x / r.resolution_y), wide * min(1, r.resolution_y / r.resolution_x))
        # the least distance from which every point lies in the inner part of the frame, and the middle of what is seen in the middle of it
        rel = [p - self.middle for p in self.points]
        shift = [0.0, 0.0]
        for _ in range(3):
            far = max(max(abs(p.dot(right) - shift[0]) / (tx * 0.8), abs(p.dot(over) - shift[1]) / (ty * 0.8)) + p.dot(d) for p in rel)
            seen = [((p.dot(right) - shift[0]) / (far - p.dot(d)), (p.dot(over) - shift[1]) / (far - p.dot(d))) for p in rel]
            for i in (0, 1):
                shift[i] += (min(s[i] for s in seen) + max(s[i] for s in seen)) / 2 * far
        self.camera.location = self.middle + right * shift[0] + over * shift[1] + d * far
        bpy.context.view_layer.update()

    def expose(self, stops):
        """The thing lighter or darker; the ground stays as it is."""
        self.scene.view_settings.exposure = stops
        if self.floor:
            b = self.floor.data.materials[0].node_tree.nodes["Principled BSDF"]
            b.inputs["Base Color"].default_value = (*[min(0.9, c / 2 ** stops) for c in self.colour], 1)
