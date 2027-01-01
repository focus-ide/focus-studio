"""Positive-length intersections of two triangle interiors. Touching is allowed."""
import time
import numpy as np


def normal(f):
    n = np.cross(f[:, 1]-f[:, 0], f[:, 2]-f[:, 0])
    return n/np.maximum(np.linalg.norm(n, axis=1, keepdims=True), 1e-30)


def cuts(points, plane, n, direction, tol):
    # Clip one triangle to the other's plane and project both ends on their common axis.
    dist = np.einsum("nik,nk->ni", points-plane[:, :1], n)
    through = (dist.min(1) < -tol) & (dist.max(1) > tol)
    a, b = dist, dist[:, [1,2,0]]
    t = np.divide(a, a-b, out=np.zeros_like(a), where=a != b)
    pt = points + (points[:, [1,2,0]]-points)*t[:,:,None]
    proj = np.einsum("nik,nk->ni", pt, direction)
    ok = a*b <= 0
    lo = np.where(ok,proj,np.inf).min(1)
    hi = np.where(ok,proj,-np.inf).max(1)
    anchor = pt[np.arange(len(pt)), ok.argmax(1)]
    return through, lo, hi, anchor


def check(job, ref, model, surface, put):
    pairs = np.array([(a,b) for a,b in surface.overlap(surface) if a < b], dtype=int).reshape(-1,2)
    if not len(pairs):
        return
    left, right = model.t[pairs[:,0]], model.t[pairs[:,1]]
    # Edge neighbours cannot cross away from their shared edge. A single shared vertex can.
    same = (left[:,:,None] == right[:,None,:]).sum((1,2))
    pairs = pairs[same < 2]
    tol = ref.base.size*1e-7
    if len(pairs) > 500000:
        return "complex"
    regions = np.max(ref.labels[model.t], axis=1)
    totals = {}
    for i in range(0,len(pairs),20000):
        if time.monotonic() >= ref.deadline:
            return "budget"
        part = pairs[i:i+20000]
        a, b = model.p[model.t[part[:,0]]], model.p[model.t[part[:,1]]]
        na, nb = normal(a), normal(b)
        direction = np.cross(na,nb)
        direction /= np.maximum(np.linalg.norm(direction,axis=1,keepdims=True),1e-30)
        ok1, l1, h1, anchor = cuts(a,b,nb,direction,tol)
        ok2, l2, h2, _ = cuts(b,a,na,direction,tol)
        lo, hi = np.maximum(l1,l2), np.minimum(h1,h2)
        good = np.flatnonzero(ok1 & ok2 & (hi-lo > tol))
        if not len(good):
            continue
        ids = regions[part[good]].max(1)
        for r in np.unique(ids):
            total, longest, center, first, faces = totals.get(r,(0.,0.,None,None,[]))
            found = good[ids == r]
            lengths = hi[found]-lo[found]
            k = found[lengths.argmax()]
            if hi[k]-lo[k] > longest:
                longest = hi[k]-lo[k]
                first = part[k,0]
                center = anchor[k] + direction[k]*((lo[k]+hi[k])/2 - anchor[k]@direction[k])
            faces.extend(part[found].reshape(-1).tolist())
            totals[r] = (total+float(lengths.sum()),longest,center,first,faces)
    for r,(total,_,center,first,faces) in totals.items():
        rule = ref.rules[r]
        limit = rule.get("length",job.of("cross").length)
        share = 100*total/ref.base.size
        if share >= limit:
            marked = np.unique(faces)
            put("cross",center,np.r_[first,marked[marked!=first]],share,limit,rule,mm=total*1000,affected=len(faces)//2)
