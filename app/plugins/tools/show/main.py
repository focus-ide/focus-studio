"""Pictures of a model for people to look at: a studio in Blender, Eevee or Cycles, the light set by the thing itself."""
import math
import os
import time

import bpy
import numpy as np
from mathutils import Vector

from glb.main import bring, readable
from studio import Studio

VIEWS = {"three-quarter": (-35, 14), "front": (0, 8), "side": (90, 8), "back": (180, 10), "three-quarter-back": (145, 14), "above": (-35, 55)}
FRONT = {"+z": 0, "-z": 180, "+x": 90, "-x": -90}
FRAME = {"square": (1, 1), "wide": (1, 0.5625), "tall": (0.75, 1)}
#: how light the middle of the thing is to be on the screen, and by how much its light is changed for that at most
WISH, MOST = 0.42, 1.6


def corners(things):
    """The points of all that is seen, as it stands now; of very many every so-manyth."""
    seen, out = bpy.context.evaluated_depsgraph_get(), []
    for o in things:
        if o.type != "MESH" or o.hide_render:
            continue
        e = o.evaluated_get(seen)
        m = e.to_mesh()
        at = np.empty(len(m.vertices) * 3, np.float32)
        m.vertices.foreach_get("co", at)
        at = at.reshape(-1, 3)
        e.to_mesh_clear()
        if len(at):
            w = np.array(o.matrix_world)
            out.append((at @ w[:3, :3].T + w[:3, 3]))
    if not out:
        return []
    all_ = np.vstack(out)
    all_ = all_[np.isfinite(all_).all(1)]
    if len(all_) > 4000:  # the outermost ones in many directions hold all the others
        n = np.arange(1500) + 0.5
        lift, turn = np.arccos(1 - 2 * n / 1500), math.pi * (1 + 5 ** 0.5) * n
        ways = np.column_stack((np.cos(turn) * np.sin(lift), np.sin(turn) * np.sin(lift), np.cos(lift)))
        keep = set()
        for k in range(0, 1500, 100):
            keep.update(np.argmax(all_ @ ways[k:k + 100].T, axis=0).tolist())
        all_ = all_[sorted(keep)]
    return [Vector(p) for p in all_.tolist()]


def pixels(path):
    image = bpy.data.images.load(path)
    try:
        a = np.empty(len(image.pixels), np.float32)
        image.pixels.foreach_get(a)
        return a.reshape(image.size[1], image.size[0], 4)
    finally:
        bpy.data.images.remove(image)


def grey(a):
    return a[..., :3] @ np.array([0.2126, 0.7152, 0.0722], np.float32)


class Shooter:
    def __init__(self, job, studio):
        self.job, self.studio, self.scene = job, studio, bpy.context.scene

    def engine(self, final):
        s = self.scene
        if final:
            s.render.engine = "CYCLES"
            s.cycles.samples, s.cycles.use_denoising, s.cycles.use_adaptive_sampling = 160, True, True
            s.cycles.device = "CPU"
            prefs = bpy.context.preferences.addons["cycles"].preferences
            for kind in () if os.environ.get("FOCUS_CALM") else ("OPTIX", "CUDA", "HIP", "METAL", "ONEAPI"):
                try:
                    prefs.compute_device_type = kind
                    prefs.get_devices()
                except TypeError:
                    continue
                own = [d for d in prefs.devices if d.type == kind]
                if own:
                    for d in prefs.devices:
                        d.use = d.type == kind
                    s.cycles.device = "GPU"
                    break
        else:
            s.render.engine = "BLENDER_EEVEE"
            s.eevee.use_raytracing, s.eevee.taa_render_samples = True, 96

    def save(self, path, kind, size):
        r = self.scene.render
        r.resolution_x, r.resolution_y, r.resolution_percentage = *size, 100
        f = r.image_settings
        f.file_format = kind
        f.color_mode = "RGBA" if kind == "PNG" else "RGB"
        if kind == "JPEG":
            f.quality = 92
        r.filepath = path
        bpy.ops.render.render(write_still=True)

    def alone(self):
        """How light the thing by itself is, small and quick: the values of its points."""
        path = os.path.join(self.job.out, ".light.png")
        floor, clear, samples = self.studio.floor, self.scene.render.film_transparent, self.scene.eevee.taa_render_samples
        r = self.scene.render
        w, h = r.resolution_x, r.resolution_y
        try:
            if floor:
                floor.hide_render = True
            self.scene.render.film_transparent, self.scene.eevee.taa_render_samples = True, 16
            k = 200 / max(w, h)
            self.save(path, "PNG", (max(1, round(w * k)), max(1, round(h * k))))
            a = pixels(path)
            return grey(a)[a[..., 3] > 0.9]
        finally:
            if floor:
                floor.hide_render = False
            self.scene.render.film_transparent, self.scene.eevee.taa_render_samples = clear, samples
            r.resolution_x, r.resolution_y = w, h
            if os.path.exists(path):
                os.remove(path)


def run(job):
    want = [(v, *VIEWS[v]) for v in job.set.views] + [(f"{round(a)}", float(a), 14) for a in job.set.angles]
    with readable(job, "model") as at:
        try:
            things = bring(at(job.files.model[0]))
        except Exception as e:
            return job.find("render", say="render.say", vars={"file": os.path.basename(job.files.model[0]), "why": str(e).strip().splitlines()[-1][:300]})
        points = corners(things)
        for o in things:  # lamps and cameras of the file's own would light it another way each time
            if o.type in ("LIGHT", "CAMERA"):
                o.hide_render = True
        name = os.path.basename(job.files.model[0])
        if not points:
            return job.find("render", say="render.blank", vars={"file": name})
        s = bpy.context.scene
        s.view_settings.view_transform, s.view_settings.look = "AgX", "AgX - Medium High Contrast"
        k = FRAME[job.set.frame]
        size = tuple(2 * round(job.set.size * x / 2) for x in k)
        s.render.resolution_x, s.render.resolution_y = size
        studio = Studio(points, job.set.ground)
        shooter = Shooter(job, studio)
        turn = FRONT[job.set.frontAxis]
        # one light for all the views: they lie side by side
        shooter.engine(False)
        studio.look(turn + want[0][1], want[0][2])
        seen = shooter.alone()
        if len(seen) < 20:
            return job.find("render", say="render.blank", vars={"file": name})
        stops = 0.0
        for _ in range(2):
            stops += math.log2(WISH / max(float(np.median(seen)), 0.02)) * 1.5
            stops = max(-MOST, min(MOST, stops))
            studio.expose(stops)
            seen = shooter.alone()
        burnt, dark = 100 * float((seen > 0.97).mean()), 100 * float((seen < 0.03).mean())
        limits = job.of("light")
        if burnt > limits.burnt:
            job.find("light", say="light.white", vars={"share": round(burnt, 1)}, measured=burnt, limit=limits.burnt, unit="%")
        if dark > limits.dark:
            job.find("light", say="light.black", vars={"share": round(dark, 1)}, measured=dark, limit=limits.dark, unit="%")
        final = job.set.quality == "final"
        shooter.engine(final)
        clear = job.set.ground == "transparent"
        kind, ext = ("PNG", "png") if clear or job.set.format == "png" else ("JPEG", "jpg")
        began = time.time()
        for label, a, lift in want:
            studio.look(turn + a, lift)
            shooter.save(job.image(f"{label}.{ext}"), kind, size)
        job.fact("shots", len(want), None, engine="Cycles" if final else "Eevee", device=s.cycles.device if final else "GPU", size=f"{size[0]} × {size[1]}")
        job.fact("seconds", round((time.time() - began) / len(want), 1), "s")
        job.fact("exposure", round(stops, 2), None)
