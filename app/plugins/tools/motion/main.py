"""Motion measurements. Each enabled check reports its worst event and the measured trace."""
import json

import numpy as np

from motion_clip import Take, Unavailable
from motion_strip import draw

CHECKS = ("floor","slip","jolt","joints","drift","seam","speed")


def length(v):
    return np.linalg.norm(v,axis=-1)


def rotation(a,b):
    # Shortest world-space rotation b * inverse(a). Antipodal quaternions agree.
    axis = a[...,:1]*b[...,1:] - b[...,:1]*a[...,1:] + np.cross(a[...,1:],b[...,1:])
    dot = (a*b).sum(-1)
    size = length(axis)
    degrees = np.degrees(2*np.arctan2(size,np.abs(dot)))
    return axis*(np.where(dot<0,-degrees,degrees)/np.maximum(size,1e-12))[...,None]


def spans(active):
    edge = np.diff(np.r_[False,active,False].astype(np.int8))
    return zip(np.flatnonzero(edge>0),np.flatnonzero(edge<0))


class Report:
    def __init__(self,job,take):
        self.job,self.t = job,take
        self.records = [dict(frame=f,time=i/take.fps,values={}) for i,f in enumerate(take.frames)]
        self.hits = {}
        self.bad = {}
        self.seen = set()

    def miss(self,key,why):
        self.job.unchecked(key,why)
        self.seen.add(key)

    def series(self,key,metric,values,limit,unit,bones,start=0,**detail):
        # Keep the worst bone at every frame. Rank separate units by the ratio to their limit.
        values = np.asarray(values).reshape(-1,len(bones))
        cols = values.argmax(axis=1)
        for f,j in enumerate(cols,start):
            bone = int(bones[j])
            value = float(values[f-start,j])
            row = self.records[f]["values"]
            if metric in row and value <= row[metric]["value"]:
                continue
            row[metric] = dict(bone=self.t.names[bone],value=value,limit=limit,unit=unit,**detail)
            if value <= limit+1e-5:
                continue
            self.bad.setdefault(f,set()).add(bone)
            score = value-limit if key=="joints" else value/max(1e-8,limit)
            if key not in self.hits or score > self.hits[key][0]:
                self.hits[key] = (score,f,metric,row[metric])

    def finish(self):
        job,t = self.job,self.t
        shown = draw(job,t,self.hits,self.bad) if job.set.strip else []
        report = dict(rig=t.rig,actions=t.actions,rate=t.fps,height=None if t.uncertain_size else t.size,
                      referenceFrame=t.reference_frame,ground=job.set.ground,belt=job.set.belt,
                      root=t.names[t.root] if t.root is not None else None,
                      feet=[dict(bone=t.names[b],point="tail" if k else "head",sole=s) for b,k,s in t.feet],
                      missingFeet=t.missing,strip=[t.frames[f] for f in shown],frames=self.records)
        job.file("frames.json",json.dumps(report,ensure_ascii=False,allow_nan=False))
        for key in CHECKS:
            if job.on(key) and key not in self.seen:
                job.seen(key,len(t.frames),len(t.frames))
        for key,(_,f,metric,d) in self.hits.items():
            name,frame = d["bone"],t.frames[f]
            where = dict(frame=frame,time=f/t.fps,bone=name,metric=metric)
            for field in ("bounds","point","contact"):
                if field in d:
                    where[field] = d[field]
            if key in ("speed","seam"):
                where["first"] = t.frames[0]
            args = dict(measured=d["value"],limit=d["limit"],unit=d["unit"],where=where,
                        place=f"{name} · {frame}",key=name,vars=dict(bone=name,frame=frame))
            if f in shown:
                args["shot"] = "strip.png"
            job.find(key,**args)


def feet(r):
    job,t = r.job,r.t
    if not any(job.on(k) for k in ("slip","floor")):
        return
    if t.missing:
        job.fact("missing",names=", ".join(t.missing))
        for key in ("floor","slip"):
            if job.on(key):
                r.miss(key,"missingFoot")
                job.seen(key,len(t.feet),len(t.feet)+len(t.missing))
    supported = False
    belt = job.set.belt or [0,0]
    if job.on("slip") and (len(belt)!=2 or not all(type(v) in (float,int) and np.isfinite(v) for v in belt)):
        raise ValueError("belt needs two numbers [vx,vy] in m/s")
    for b,tip,sole in t.feet:
        point = t.positions[:,b,tip]
        height = (point[:,2]-job.set.ground-sole)*100/t.size
        tag = "tail" if tip else "head"
        point_name = ("конец" if tip else "начало") if job.lang=="ru" else tag
        job.fact("manualFoot" if job.set.feet else "autoFoot",sole,"m",bone=t.names[b],point=point_name)
        if job.on("floor"):
            r.series("floor","depth",np.maximum(-height,0),job.of("floor").depth,"%",[b],point=tag)
        if not job.on("slip"):
            continue
        limits = job.of("slip")
        for a,end in spans(height<=limits.height):
            if end-a < 2 or (end-a-1)*1000/t.fps < limits.hold:
                continue
            supported = True
            travel = point[a:end,:2]-point[a,:2]-np.arange(end-a)[:,None]*belt/t.fps
            span = length(travel)*100/t.size
            r.series("slip","travel",span,limits.travel,"%",[b],int(a),point=tag,
                     contact=[t.frames[a],t.frames[end-1]])
    if job.on("slip") and t.feet and not supported:
        r.miss("slip","noContact")


def translation(r):
    t,job = r.t,r.job
    root = t.root
    if job.on("drift") or (job.set.moving and job.on("seam")):
        if root is not None:
            job.fact("manualRoot" if job.set.root else "autoRoot",name=t.names[root])
        elif job.on("drift"):
            r.miss("drift","missingRoot")
    if job.on("drift") and root is not None:
        p = t.positions[:,root,0,:2]
        r.series("drift","drift",length(p-p[0])*100/t.size,job.of("drift").radius,"%",[root])
    if not job.on("seam"):
        return
    if len(t.frames)<2:
        return r.miss("seam","tooShort")
    if job.set.moving and root is None:
        return r.miss("seam","missingRoot")
    a,b = t.positions[0],t.positions[-1]
    delta = (b-a)
    if job.set.moving:
        delta[:,:,:2] -= (b[root,0,:2]-a[root,0,:2])
    opts = job.of("seam")
    ids = range(len(t.names))
    r.series("seam","distance",length(delta).max(1)*100/t.size,opts.distance,"%",ids,len(t.frames)-1)
    angles = length(rotation(t.quat[0],t.quat[-1]))
    r.series("seam","angle",angles,opts.angle,"°",ids,len(t.frames)-1)


def rates(r):
    t,job = r.t,r.job
    if not (job.on("speed") or job.on("jolt")):
        return
    if len(t.frames) < 3:
        for key in ("speed","jolt"):
            if job.on(key):
                r.miss(key,"tooShort")
        return
    ids = range(len(t.names))
    if job.on("jolt"):
        opts = job.of("jolt")
        # Compare with the smooth continuation from the nearest neighbours.
        # A one-frame error keeps its amplitude regardless of the scene clock.
        def measure(start,stop,order,weight,at):
            p,q = t.positions[start:stop],t.quat[start:stop]
            change = length(np.diff(p,n=order,axis=0)).max(2)*100/(weight*t.size)
            spin = length(np.diff(rotation(q[:-1],q[1:]),n=order-1,axis=0))/weight
            r.series("jolt","offset",change,opts.offset,"%",ids,at)
            r.series("jolt","spin",spin,opts.spin,"°",ids,at)
        n = len(t.frames)
        if n==3:
            measure(0,3,2,2,1)
        else:
            measure(0,4,3,3,1)
            for first in range(2,n-2,256):
                measure(first-2,min(n,first+258),4,6,first)
            measure(n-4,n,3,3,n-2)
    if job.on("speed"):
        opts = job.of("speed")
        p,q = t.positions,t.quat
        # Quadratic endpoint tangents cancel acceleration at a smooth turning point.
        delta = (3*(p[1]-p[0])-(p[2]-p[1])-3*(p[-1]-p[-2])+(p[-2]-p[-3]))/2
        turn = (3*rotation(q[0],q[1])-rotation(q[1],q[2])
                -3*rotation(q[-2],q[-1])+rotation(q[-3],q[-2]))/2
        r.series("speed","change",length(delta).max(1)*t.fps/t.size,opts.change,"1/s",ids,len(p)-1)
        r.series("speed","turn",length(turn)*t.fps,opts.turn,"°/s",ids,len(p)-1)


def joints(r):
    t = r.t
    if not r.job.on("joints"):
        return
    if not t.rules:
        return r.miss("joints","noRules")
    for rule,i in zip(t.rules,t.selected):
        if i is None:
            r.miss("joints","missingJoint")
            r.job.fact("missing",names=rule["bone"])
            continue
        data = t.local[i]
        if "max" in rule:
            r.series("joints","max."+rule["bone"],data[:,0],rule["max"],"°",[i])
        for k,axis in enumerate("xyz",1):
            if axis in rule:
                lo,hi = rule[axis]
                excess = np.maximum(0,np.maximum(lo-data[:,k],data[:,k]-hi))
                r.series("joints",axis+"."+rule["bone"],excess,0,"°",[i],bounds=[lo,hi])
    r.job.seen("joints",sum(i is not None for i in t.selected),len(t.rules))
    r.seen.add("joints")


def run(job):
    if not any(job.on(k) for k in CHECKS):
        return
    try:
        take = Take(job)
    except Unavailable as e:
        for k in CHECKS:
            job.unchecked(k,str(e))
        return
    job.fact("clipInfo",len(take.frames),rig=take.rig,actions=", ".join(take.actions),
             start=take.frames[0],end=take.frames[-1],fps=round(take.fps,4))
    r = Report(job,take)
    if take.uncertain_size:
        for key in CHECKS:
            if key!="joints" and job.on(key):
                r.miss(key,"orientation" if take.unstable else "scale")
    else:
        job.fact("reference",take.size,"m")
        if take.uncertain_feet:
            for key in ("slip","floor"):
                if job.on(key):
                    r.miss(key,"orientation")
        else:
            feet(r)
        translation(r)
        rates(r)
    joints(r)
    r.finish()
