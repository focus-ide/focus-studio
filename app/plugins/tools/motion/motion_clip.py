"""Sample one active armature in evaluated world space, including object motion."""
import math
import os
import re

import bpy
import numpy as np
from glb.main import bring


class Unavailable(Exception):
    pass


def load(path, settings):
    scene = bpy.context.scene
    ext = os.path.splitext(path)[1].lower()
    if settings.fps and int(settings.fps) != settings.fps:
        raise ValueError("fps must be a whole number")
    if settings.fps and ext in (".gltf",".glb"):
        scene.render.fps, scene.render.fps_base = int(settings.fps), 1.0
    try:
        if ext == ".blend":
            bpy.ops.wm.open_mainfile(filepath=path, load_ui=False, use_scripts=False)
        else:
            bring(path)
    except (RuntimeError, ValueError, OSError, KeyError) as e:
        raise Unavailable("read") from e
    scene = bpy.context.scene
    rigs = [r for r in scene.objects if r.type == "ARMATURE" and (not settings.rig or r.name == settings.rig)]
    if len(rigs) != 1:
        raise Unavailable("select" if rigs else "rigMissing")
    rig = rigs[0]
    if rig.data.pose_position != "POSE":
        raise Unavailable("rest")
    return scene, rig


def inferred_rate(actions, rate):
    """glTF stores times in seconds. Recover the densest regular grid after import."""
    best = None
    for action in actions:
        for layer in action.layers:
            for strip in layer.strips:
                for bag in strip.channelbags:
                    for curve in bag.fcurves:
                        keys = curve.keyframe_points
                        if len(keys) < 3:
                            continue
                        data = np.empty(2*len(keys),np.float32)
                        keys.foreach_get("co",data)
                        times = data[::2].astype(float)
                        gap = np.diff(times)
                        valid = gap[(gap >= rate/240-1e-4) & (gap <= rate/8+1e-4)]
                        if not len(valid):
                            continue
                        step = valid.min()
                        nearest = valid[np.isclose(valid,step,atol=2e-4,rtol=0.002)]
                        if len(nearest) < 2:
                            continue
                        candidate = rate/nearest.mean()
                        if best is None or candidate>best:
                            best = candidate
    if best is None:
        return rate
    for fps in (round(best),24000/1001,30000/1001,60000/1001,120000/1001):
        if abs(fps-best)<best*0.0003:
            return fps
    return min(best,240.)


def interval(rig, settings, rate, infer):
    actions = []
    node = rig
    while node:
        data = node.animation_data
        if data and data.action:
            actions.append(data.action)
        node = node.parent
    if not actions:
        raise Unavailable("noAction")
    fps = inferred_rate(actions,rate) if infer else rate
    step = rate/fps
    if settings.range:
        if len(settings.range) != 2 or any(type(i) is not int for i in settings.range):
            raise ValueError("range must be [first, last] in integer frames")
        lo, hi = settings.range
        if lo > hi or lo < -1048574 or hi > 1048574:
            raise ValueError("invalid frame range")
    else:
        first = min(a.frame_range[0] for a in actions)
        last = max(a.frame_range[1] for a in actions)
        lo = round(first/step)
        n = max(1,round((last-first)/step)) if last>first else 0
        hi = lo+n
        # Preserve both keys exactly, including exports at fractional frame rates.
        if n:
            step = (last-first)/n
            fps = rate/step
    if hi < lo or hi-lo+1 > 12000:
        raise Unavailable("long")
    if settings.range:
        first = lo*step
    return list(range(lo,hi+1)), [a.name for a in actions], fps, first, step


def number(v):
    return type(v) in (float,int) and math.isfinite(v)


def rule_indices(names,rules):
    result = []
    for r in rules:
        if not isinstance(r,dict) or set(r)-{"bone","max","x","y","z"} or not isinstance(r.get("bone"),str) or len(r)<2:
            raise ValueError("each joint rule needs a bone and max or x, y, z ranges")
        if "max" in r and (not number(r["max"]) or not 0 <= r["max"] <= 180):
            raise ValueError("joint max must be 0 to 180 degrees")
        for key in ("x","y","z"):
            if key not in r:
                continue
            v = r[key]
            if not isinstance(v,list) or len(v)!=2 or not all(map(number,v)) or not -180 <= v[0] <= v[1] <= 180:
                raise ValueError("each joint axis uses [minimum, maximum] in degrees from -180 to 180")
        result.append(names.index(r["bone"]) if r["bone"] in names else None)
    return result


def short(name):
    return re.sub("[^a-z0-9]","",name.lower().split(":")[-1]).removeprefix("mixamorig").removeprefix("def")


def root_index(names, rig, override):
    if override:
        return names.index(override) if override in names else None
    for keys in (("root","rootmotion","master"),("pelvis","hips","hip")):
        candidates = [i for i,n in enumerate(names) if short(n) in keys]
        if candidates:
            return candidates[0] if len(candidates)==1 else None
    roots = [i for i,n in enumerate(names) if not rig.data.bones[n].parent]
    return roots[0] if len(roots)==1 else None


def guess_feet(names):
    for side in (("left","l"),("right","r")):
        for keys in (("foot",),("ankle",)):
            patterns = {v for s in side for k in keys for v in (s+k,k+s)}
            found = [n for n in names if short(n) in patterns]
            if found:
                yield found[0] if len(found)==1 else None
                break
        toes = [n for n in names if short(n) in {
            v for s in side for k in ("toebase","ball","toe") for v in (s+k,k+s)}]
        if len(toes)==1:
            yield {"bone":toes[0],"point":"toe"}
        elif not found:
            yield None


def feet_for(take, feet):
    chosen, missing = [], []
    for entry in feet or list(guess_feet(take.names)):
        if entry is None and not feet:
            missing.append("?")
            continue
        if isinstance(entry,str):
            entry = {"bone":entry}
        if not isinstance(entry,dict) or set(entry)-{"bone","point","sole"} or not isinstance(entry.get("bone"),str):
            raise ValueError("feet entries need a name or {bone, point, sole}")
        name, point, sole = entry["bone"],entry.get("point","low"),entry.get("sole",0)
        if not feet and point=="toe":
            # Leaf bones may acquire an artificial vertical tail during glTF import.
            diff = take.rest[take.names.index(name),1]-take.rest[take.names.index(name),0]
            point = "head" if abs(diff[2])>np.linalg.norm(diff[:2]) else "tail"
        if point not in ("low","head","tail") or not number(sole):
            raise ValueError("point must be low, head or tail. sole is a number in metres")
        if name not in take.names:
            missing.append(name)
            continue
        index = take.names.index(name)
        tip = int(np.argmin(take.rest[index,:,2])) if point=="low" else int(point=="tail")
        if (index,tip) in [(i,t) for i,t,_ in chosen]:
            raise ValueError("duplicate contact point")
        if not feet:
            # A foot joint can sit several centimetres above the sole in the bind pose.
            sole = float(take.rest[index,tip,2])
            if abs(sole)<take.size*1e-6:
                sole = 0.
        chosen.append((index,tip,sole))
    return chosen, missing


class Take:
    def __init__(self,job):
        settings = job.set
        scene, rig = load(job.files.clip[0],settings)
        rate = scene.render.fps / scene.render.fps_base
        infer = not settings.fps and job.files.clip[0].lower().endswith((".glb",".gltf"))
        self.frames,self.actions,self.fps,first,step = interval(rig,settings,rate,infer)

        def sample(frame):
            pos = first+(frame-self.frames[0])*step
            whole = math.floor(pos)
            scene.frame_set(whole,subframe=pos-whole)
        self.rig = rig.name
        if not all(isinstance(n,str) and n in rig.data.bones for n in settings.ignore):
            raise ValueError("ignore must name existing bones")
        self.names = [b.name for b in rig.data.bones if b.name not in settings.ignore]
        count, n = len(self.frames),len(self.names)
        if not n:
            raise Unavailable("rigMissing")
        if count*n > 1500000:
            raise Unavailable("long")
        self.root = root_index(self.names,rig,settings.root)
        if settings.upright and (len(settings.upright)!=1 or type(settings.upright[0]) is not int
                                 or abs(settings.upright[0])>1048574):
            raise ValueError("upright needs a single frame number in a list")
        self.reference_frame = (settings.upright or self.frames)[0]
        sample(self.reference_frame)
        height_axis = rig.matrix_world[2].xyz.copy()
        self.unstable = False
        base = [rig.data.bones[n] for n in self.names]
        index = {name:i for i,name in enumerate(self.names)}
        self.parents = [(i,index[b.parent.name]) for i,b in enumerate(base)
                        if b.parent and b.parent.name in index]
        self.rest = np.array([[tuple(rig.matrix_world @ b.head_local),tuple(rig.matrix_world @ b.tail_local)] for b in base])
        self.units = scene.unit_settings.scale_length if scene.unit_settings.system != "NONE" else 1.0
        self.rest *= self.units
        self.size = settings.size or float(np.ptp(self.rest[:,:,2]))
        if not math.isfinite(self.size):
            raise Unavailable("scale")
        self.rules = job.of("joints").rules if job.on("joints") else []
        self.selected = rule_indices(self.names,self.rules)
        self.local = {i:np.empty((count,4)) for i in self.selected if i is not None}
        self.positions = np.empty((count,n,2,3))
        turn = any(job.on(k) for k in ("jolt","seam","speed"))
        self.quat = np.empty((count,n,4)) if turn else None
        for f, frame in enumerate(self.frames):
            sample(frame)
            evaluated = rig.evaluated_get(bpy.context.evaluated_depsgraph_get())
            world = evaluated.matrix_world
            if not settings.upright and (world[2].xyz-height_axis).length>max(1e-10,height_axis.length*1e-4):
                self.unstable = True
            bones = evaluated.pose.bones
            for i, name in enumerate(self.names):
                b = bones[name]
                self.positions[f,i] = tuple(world @ b.head),tuple(world @ b.tail)
                if turn:
                    self.quat[f,i] = tuple((world @ b.matrix).to_quaternion().normalized())
                if i in self.local:
                    mat = evaluated.convert_space(pose_bone=b,matrix=b.matrix,from_space="POSE",to_space="LOCAL")
                    self.local[i][f,0] = math.degrees(2*math.acos(min(1,abs(mat.to_quaternion().normalized().w))))
                    self.local[i][f,1:] = np.degrees(tuple(mat.to_euler("XYZ")))
        self.positions *= self.units
        self.uncertain_size = self.size<=1e-8 or (self.unstable and not settings.size)
        self.uncertain_feet = self.unstable and (not settings.feet or any(
            not isinstance(p,dict) or p.get("point","low")=="low" for p in settings.feet))
        if self.uncertain_size:
            # Used only for the drawing scale. Height-dependent checks will be skipped.
            self.size = max(1e-8,float(np.linalg.norm(np.ptp(self.rest,axis=(0,1)))))
        self.feet,self.missing = ([],[])
        if (job.on("floor") or job.on("slip")) and not (self.uncertain_feet or self.uncertain_size):
            self.feet,self.missing = feet_for(self,settings.feet)
        for a in [self.positions,self.quat,*self.local.values()]:
            if a is not None and not np.isfinite(a).all():
                raise Unavailable("invalid")
