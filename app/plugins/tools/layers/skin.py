"""The materials of a model as Blender has them after reading the file as it is, and what was baked beside: each map can be shown alone."""
import os
import re

import bpy
import numpy as np

from layout import parts
from pictures import pixels


class Skin:
    """The materials of a model, each with a lamp of its own that can show one map alone."""
    def __init__(self, objects, beside=()):
        """beside: the names of what was there already: Blender calls the same part of a second file Bag.001."""
        self.things = [o for o in objects if o.type == "MESH"]
        own = lambda n: n[:-4] if n[-4:-3] == "." and n[:-4] in beside else n
        self.names = {o.name: own(o.name) for o in self.things}
        self.mats, self.small = [], {}
        for o in self.things:
            if not o.data.materials:
                o.data.materials.append(bpy.data.materials.new("none"))
            for slot in o.material_slots:
                slot.material = slot.material or bpy.data.materials.new("none")
        for m in {s.material for o in self.things for s in o.material_slots}:
            m.use_nodes = True
            n, links = m.node_tree.nodes, m.node_tree.links
            body = next((x for x in n if x.type == "BSDF_PRINCIPLED"), None) or n.new("ShaderNodeBsdfPrincipled")
            out = next((x for x in n if x.type == "OUTPUT_MATERIAL"), None) or n.new("ShaderNodeOutputMaterial")
            glow = n.new("ShaderNodeEmission")
            self.mats.append((m, n, links, body, out, glow))
        self.names.update({m.name: own(m.name) for m, *_ in self.mats if m.name not in self.names})

    def parts(self):
        """Lying on their layout, by the names they have in the file."""
        out = parts([o for o in self.things if o.data.uv_layers])
        for p in out:
            p.name, p.names = self.names[p.name], [self.names.get(n, n) for n in p.names]
        return out

    def points(self):
        return np.array([(o.matrix_world @ v.co)[:] for o in self.things for v in o.data.vertices])

    def hide(self, off):
        for o in self.things:
            o.hide_render = off

    def wear(self, what, guide=None):
        """what: all, colour, maps (smoothness, metal, curvature), relief, shade (the one of the file itself), Parts, AO (of the guide)."""
        for m, n, links, body, out, glow in self.mats:
            for l in list(glow.inputs[0].links):
                links.remove(l)
            links.new((body if what == "all" else glow).outputs[0], out.inputs[0])
            if what == "colour":
                feed(links, body.inputs["Base Color"], glow.inputs[0])
            elif what == "shade":           # Blender has no place for it: what reads a .glb lays it into a group beside
                group = next((x for x in n if x.type == "GROUP" and "Occlusion" in x.inputs), None)
                glow.inputs[0].default_value = (1, 1, 1, 1)
                if group and group.inputs["Occlusion"].links:
                    feed(links, group.inputs["Occlusion"], glow.inputs[0])
            elif what == "relief":
                half = n.new("ShaderNodeVectorMath")
                half.operation = "MULTIPLY_ADD"
                half.inputs[1].default_value = half.inputs[2].default_value = (0.5, 0.5, 0.5)
                bent = body.inputs["Normal"].links
                links.new(bent[0].from_socket if bent else n.new("ShaderNodeNewGeometry").outputs["Normal"], half.inputs[0])
                links.new(half.outputs[0], glow.inputs[0])
            elif what == "maps":
                join, less = n.new("ShaderNodeCombineColor"), n.new("ShaderNodeMath")
                less.operation = "SUBTRACT"
                less.inputs[0].default_value = 1
                feed(links, body.inputs["Roughness"], less.inputs[1])
                links.new(less.outputs[0], join.inputs[0])
                feed(links, body.inputs["Metallic"], join.inputs[1])
                if guide and "Curvature" in guide.maps:
                    links.new(guide.node(n, "Curvature", m.name), join.inputs[2])
                links.new(join.outputs[0], glow.inputs[0])
            elif what in ("Parts", "AO", "Masks"):
                links.new(guide.node(n, what, m.name), glow.inputs[0])

    def maps(self):
        """By the name of a material: colour, relief as slopes, smoothness, 0..1 as they are stored; None where there is no picture."""
        out = {}
        for m, _, _, body, *_ in self.mats:
            a = [pixels(im) if im else None for im in (behind(body.inputs[s]) for s in ("Base Color", "Normal", "Roughness"))]
            n = None if a[1] is None else a[1] * 2 - 1
            out[self.names[m.name]] = {"colour": a[0], "slope": None if n is None else -n[..., :2] / np.maximum(n[..., 2:], 0.25), "smooth": None if a[2] is None else 1 - a[2][..., 1:2]}
        return out

    def shrunk(self, level):
        """As a graphics card shows them from afar: every picture 2, 4, 8 times smaller. 0: as they were."""
        for _, n, *_ in self.mats:
            for x in [x for x in n if x.type == "TEX_IMAGE" and x.image]:
                own = x["own"] = x.get("own") or x.image.name
                if level and (own, level) not in self.small:
                    im = bpy.data.images[own]
                    k, a = min(2 ** level, *im.size), pixels(im, True)
                    h, w = a.shape[0] // k, a.shape[1] // k
                    to = bpy.data.images.new(f"{own} {k}", w, h, alpha=True, is_data=im.colorspace_settings.is_data)
                    to.colorspace_settings.name = im.colorspace_settings.name
                    to.pixels.foreach_set(a[:h * k, :w * k].reshape(h, k, w, k, 4).mean((1, 3)).ravel())
                    to.update()
                    self.small[own, level] = to
                x.image = self.small[own, level] if level else bpy.data.images[own]


def behind(socket):
    """The picture that feeds a socket, however many steps lie between."""
    todo, been = [l.from_node for l in socket.links], set()
    while todo:
        x = todo.pop(0)
        if x.type == "TEX_IMAGE" and x.image:
            return x.image
        if x.name not in been:
            been.add(x.name)
            todo += [l.from_node for i in x.inputs for l in i.links]
    return None


def feed(links, socket, to):
    if socket.links:
        links.new(socket.links[0].from_socket, to)
    else:
        to.default_value = socket.default_value


class Guide:
    """What was baked beside the relief, lying on the same layout: a map for all, or one for each material, named after it."""
    def __init__(self, files, mats):
        """files: by kind, a list; mats: the names of the materials."""
        self.maps = {}
        for k, some in files.items():
            for f in some:
                im = bpy.data.images.load(f)
                im.colorspace_settings.name = "Non-Color"
                stem = os.path.splitext(os.path.basename(f))[0]
                mat = None if len(some) == 1 else next((m for m in sorted(mats, key=len, reverse=True) if f"_{plain(m)}_" in f"_{stem}"), None)
                self.maps.setdefault(k, {})[mat] = im

    def of(self, k, mat):
        return self.maps.get(k, {}).get(mat) or self.maps.get(k, {}).get(None)

    def pixels(self, k, mat):
        im = self.of(k, mat)
        return pixels(im) if im else None

    def node(self, n, k, mat):
        im = self.of(k, mat)
        if not im:
            return n.new("ShaderNodeRGB").outputs[0]            # an even grey: no part has it
        tex = n.new("ShaderNodeTexImage")
        tex.image, tex.interpolation = im, "Linear" if k in ("AO", "Curvature") else "Closest"
        return tex.outputs[0]


def plain(name):
    """As it stands in the name of a file."""
    return re.sub(r'[\\/:*?"<>|]', "_", name)
