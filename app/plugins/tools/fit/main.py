"""Garment fit in the reference pose, clip frames and named local bone rotations."""
import bpy
import time
import numpy as np

import cross
import measure
import poses
from glb.main import readable
from picture import capture

CHECKS = ("through","stretch","tear","cross")


def failed(job, reason):
    for check in CHECKS:
        job.unchecked(check, reason)


def xyz(p):
    return [float(p[0]),float(p[2]),-float(p[1])]


def describe(job, model):
    import os, json
    with open(os.path.join(os.path.dirname(__file__),"texts.json"),encoding="utf8") as f:
        words = json.load(f)
    w = words.get(job.lang,words["en"])
    points = model.p[model.used]
    middle = (points.max(0)+points.min(0))/2
    span = np.maximum(np.ptp(points,axis=0),model.size*1e-6)
    front = -1 if job.set.front == "+Z" else 1

    def place(at, rule, face):
        x,y,z = (np.asarray(at)-middle)/span
        def part(v,lo,mid,hi):
            return w["at."+(lo if v < -1/6 else hi if v > 1/6 else mid)]
        label = rule.get("name") or model.names[model.owner[model.t[face,0]]]
        where = [part(z,"low","mid","high"),part(x*front,"left","centre","right")]
        if span[1] > model.size*1e-5:
            where.append(part(y*front,"back","middle","front"))
        return label+" · "+", ".join(where)
    return place


class Report:
    def __init__(self, job, ref):
        self.job = job
        self.ref = ref
        self.ru = job.lang == "ru"
        self.done = {k:0 for k in CHECKS}
        self.missing = set()
        self.best = {}
        self.rows = []

    def miss(self, check, why):
        if (check,why) not in self.missing:
            self.job.unchecked(check,why)
            self.missing.add((check,why))

    def pose(self, name, frame, model, body, rest=False):
        entry = {"pose":name, "frame":frame, "checked":[], "unavailable":{}, "findings":[]}
        self.rows.append(entry)
        active = [k for k in CHECKS if self.job.on(k) and not (rest and k in ("stretch","tear"))]
        if not active:
            return

        place = describe(self.job,model) if model else None
        def coverage(lost,faces,at,rule):
            here = place(at,rule,int(faces[0]))
            entry["throughCoverage"] = {"percent":100*(1-lost),"excludedFaces":faces[:100].tolist(),
                                        "affected":len(faces),"place":here,"point":xyz(at)}
            self.job.fact("coverage",100*(1-lost),"%",pose=name,place=here)
            self.miss("through","rim")

        def put(check, at, faces, value, limit, rule, **details):
            position = xyz(at)
            region = rule.get("name", "вся вещь" if self.ru else "garment")
            location = {"pose":name, "region":region, "point":position,
                        "faces":[int(i) for i in faces[:100]], **details}
            if frame is not None:
                location["frame"] = frame
            issue = {"check":check, "measured":float(value), "limit":float(limit), "unit":"%",
                     "where":location, "vars":{"pose":name,"region":region,**details},
                     "place":place(at,rule,int(faces[0]))}
            entry["findings"].append(issue)
            if self.job.set.shots and (check not in self.best or value-limit > self.best[check][0]):
                self.best[check] = (value-limit, issue, model, body, at, faces)

        topology = model and len(model.p) == len(self.ref.base.p) and np.array_equal(model.t,self.ref.base.t)
        tree = None
        for check in active:
            reason = None
            if time.monotonic() >= self.ref.deadline:
                reason = "budget"
            elif model is None:
                reason = "missingPose"
            elif not topology:
                reason = "changed"
            elif check == "through" and body is None:
                reason = "noBody"
            elif check in ("stretch","tear"):
                reason = self.ref.edges_at(check, model, self.job, put)
            else:
                if tree is None:
                    tree = measure.tree(model)
                if check == "through":
                    reason = measure.penetration(self.job,self.ref,model,body,tree,put,coverage)
                else:
                    reason = cross.check(self.job,self.ref,model,tree,put)
            if reason:
                self.miss(check,reason)
                entry["unavailable"][check] = reason
            elif check == "through" and "throughCoverage" in entry:
                entry["partial"] = [check]
                if entry["throughCoverage"]["percent"] > 1e-6:
                    self.done[check] += 1
            else:
                self.done[check] += 1
                entry["checked"].append(check)

    def finish(self, total):
        import json
        for check, done in self.done.items():
            if not self.job.on(check):
                continue
            count = total if check in ("stretch","tear") else total+int(self.job.set.rest)
            if not count:
                self.miss(check, "needMotion")
            else:
                self.job.seen(check, done, count)
        for check, (_,issue,model,body,at,faces) in self.best.items():
            if time.monotonic() >= self.ref.deadline:
                self.job.fact("noShot")
                break
            shot = check+".png"
            capture(self.job,shot,model,body,at,faces)
            issue["shot"] = shot
        all_issues = [hit for row in self.rows for hit in row["findings"]]
        for hit in sorted(all_issues,key=lambda x:x["measured"]-x["limit"],reverse=True):
            self.job.find(hit["check"],**{k:v for k,v in hit.items() if k != "check"})
        self.job.file("poses.json",json.dumps(self.rows,ensure_ascii=False,indent=2))
        self.job.fact("views",len(self.rows),total=total+int(self.job.set.rest))
        if any("shot" in hit for hit in all_issues):
            self.job.fact("guide")


def shape(meshes):
    if not meshes:
        return None
    try:
        return poses.Shape(meshes)
    except (ValueError,RuntimeError):
        return None


def run(job):
    with readable(job, "model", "body", "clip") as at:
        check(job, at)


def check(job, at):
    deadline = time.monotonic()+job.set.seconds
    poses.validate(job.set)
    if job.on("through") and int(job.of("through").refine) != job.of("through").refine:
        raise ValueError("through.refine must be an integer")
    try:
        clothing, cloth_rigs = poses.load(at(job.files.model[0]))
        body, body_rigs = poses.load(at(job.files.body[0])) if job.files.body else ([],[])
    except (ValueError,RuntimeError,OSError):
        return failed(job,"unreadable")
    rigs = cloth_rigs+body_rigs
    source = next((r for r in body_rigs+cloth_rigs if poses.action(r)),None)
    if job.files.clip:
        try:
            _, drivers = poses.load(at(job.files.clip[0]))
            source = next((r for r in drivers if poses.action(r)),None)
        except (ValueError,RuntimeError,OSError):
            source = None
    frames, n = poses.schedule(job.set, source, bool(job.files.clip))
    if n > len(frames):
        job.fact("limited",len(frames),total=n)
    if len(job.set.poses) > 256:
        raise ValueError("at most 256 explicit poses")
    if len(frames)+len(job.set.poses) == 0 and not job.set.rest:
        return failed(job,"needMotion")
    poses.rest(rigs,True)
    base = shape(clothing)
    if base is None:
        return failed(job,"unreadable")
    reference = measure.Rest(base,job,deadline)
    job.fact("span",base.size,"m")
    report = Report(job,reference)
    need_body = job.on("through")
    if job.set.rest:
        report.pose("Исходная" if report.ru else "Rest",None,base,shape(body) if need_body else None,True)
    poses.rest(rigs,False)

    def evaluate(ok, name, frame=None):
        report.pose(name,frame,shape(clothing) if ok else None,shape(body) if need_body and ok else None)

    def exhausted():
        if time.monotonic() < reference.deadline:
            return False
        for k in CHECKS:
            if job.on(k):
                report.miss(k,"budget")
        return True

    if frames:
        if source and poses.action(source):
            job.fact("action",name=poses.action(source).name)
        for frame in frames:
            if exhausted():
                break
            name = ("Кадр " if report.ru else "Frame ")+str(frame if frame is not None else "—")
            evaluate(poses.animate(rigs,source,frame),name,frame)
    if job.set.poses:
        for rig in rigs:
            rig.animation_data_clear()
        for pose in job.set.poses:
            if exhausted():
                break
            evaluate(poses.custom(rigs,pose),pose["name"])
    report.finish(n+len(job.set.poses))
