"""Geometry measurements in evaluated world space. Convert to relative limits at the end."""
import math
import time

import numpy as np
from mathutils.bvhtree import BVHTree

from poses import vector


def length(v):
    return np.linalg.norm(v, axis=-1)


def triangle_area(f):
    return length(np.cross(f[:, 1] - f[:, 0], f[:, 2] - f[:, 0])) * 0.5


def tree(shape):
    return BVHTree.FromPolygons(shape.p.tolist(), shape.t.tolist(), all_triangles=True)


def regions(settings, shape):
    """Regions are defined on the reference garment, so they follow the same vertices."""
    labels = np.zeros(len(shape.p), int)
    names = set()
    for i, block in enumerate(settings.regions, 1):
        if not isinstance(block, dict) or set(block) - {"name", "at", "radius", "object", "depth", "area", "gap", "increase", "length"}:
            raise ValueError("invalid region setting")
        name = block.get("name")
        if not isinstance(name, str) or not name.strip() or name in names:
            raise ValueError("each region needs a unique name")
        names.add(name)
        for key in ("radius", "depth", "area", "gap", "increase", "length"):
            v = block.get(key, 0)
            if type(v) not in (int, float) or not math.isfinite(v) or v < 0:
                raise ValueError(f"{name}.{key} must be a non-negative number")
        if block.get("area", 0) > 100:
            raise ValueError("area is a percentage from 0 to 100")
        active = np.ones(len(labels), bool)
        if "object" in block:
            if block["object"] not in shape.names:
                raise ValueError(f"{name} object missing from {shape.names}")
            active &= shape.owner == shape.names.index(block["object"])
        if "at" in block or "radius" in block:
            if not vector(block.get("at")) or not block.get("radius"):
                raise ValueError(f"{name} needs at [x,y,z] and positive radius")
            x, y, z = block["at"]
            active &= length(shape.p - (x, -z, y)) <= block["radius"]
        elif "object" not in block:
            raise ValueError(f"{name} needs an object or a sphere")
        if not np.any(active[shape.used]):
            raise ValueError(f"{name} contains no used vertices")
        labels[active] = i
    return labels


def seam_pairs(base):
    """Match boundary runs, also when one side has extra vertices between matching ends."""
    welded = base.weld()
    all_edges = base.t[:, [[0,1],[1,2],[2,0]]].reshape(-1,2)
    edges, counts = np.unique(np.sort(all_edges,axis=1),axis=0,return_counts=True)
    edges = edges[counts == 1]
    adjacent = {}
    for a,b in edges.tolist():
        adjacent.setdefault(a,[]).append(b)
        adjacent.setdefault(b,[]).append(a)
    multiple = np.bincount(welded[list(adjacent)]) > 1
    runs = []
    for a, ends in adjacent.items():
        if not multiple[welded[a]]:
            continue
        for b in ends:
            prev = a
            for step in range(8):
                if multiple[welded[b]]:
                    if a < b and welded[a] != welded[b]:
                        runs.append((a,b))
                    break
                nb = adjacent[b]
                if len(nb) != 2:
                    break
                nxt = nb[0] if nb[1] == prev else nb[1]
                u, v = base.p[b]-base.p[prev], base.p[nxt]-base.p[b]
                if u@v <= 0.8*math.sqrt((u@u)*(v@v)):
                    break
                prev, b = b, nxt
    edges = np.asarray(runs,dtype=int).reshape(-1,2)
    groups = welded[edges]
    order = np.argsort(groups, axis=1)
    ends = np.take_along_axis(edges, order, axis=1)
    keys = np.take_along_axis(groups, order, axis=1)
    indices = np.lexsort((keys[:, 1], keys[:, 0]))
    same = np.all(keys[indices[1:]] == keys[indices[:-1]], axis=1)
    a, b = ends[indices[1:][same]].reshape(-1), ends[indices[:-1][same]].reshape(-1)
    distinct = a != b
    return np.unique(np.sort(np.column_stack((a[distinct], b[distinct])), axis=1), axis=0)


class Rest:
    def __init__(self, base, job, deadline):
        self.base = base
        self.labels = regions(job.set, base)
        self.rules = [{}] + job.set.regions
        self.shells = None
        self.deadline = deadline
        self.remaining = 18000000
        if job.on("stretch") or job.on("tear"):
            edges = base.edges()
            if job.on("stretch"):
                size = length(base.p[edges[:, 1]] - base.p[edges[:, 0]])
                valid = size > base.size * 1e-8
                self.edges, self.length = edges[valid], size[valid]
            if job.on("tear"):
                self.pairs = seam_pairs(base)

    def edges_at(self, check, model, job, put):
        stretch = check == "stretch"
        edges = self.edges if stretch else self.pairs
        if not len(edges):
            return "shape" if stretch else "noSeams"
        d = length(model.p[edges[:, 0]] - model.p[edges[:, 1]])
        values = (d / self.length - 1) * 100 if stretch else d / self.base.size * 100
        key = "increase" if stretch else "gap"
        ids = np.max(self.labels[edges], axis=1)
        for region in np.unique(ids):
            rule = self.rules[region]
            limit = rule.get(key, job.of(check)[key])
            bad = np.flatnonzero((ids == region) & (values > limit + 1e-5))
            if len(bad):
                i = bad[values[bad].argmax()]
                pair = edges[i]
                faces = np.flatnonzero(np.any(np.isin(model.t, pair), axis=1))
                put(check, model.p[pair].mean(0), faces, values[i], limit, rule,
                    vertices=pair.tolist(), affected=len(bad), mm=float(d[i]*1000))


def fans(rim, groups, welded, faces):
    """Walk directed boundary loops within each consistently wound patch."""
    if not len(rim):
        return None
    ids = np.empty(welded.max()+1,int)
    ids[welded] = faces
    onward = {}
    for (a,b),group in zip(rim.tolist(),groups.tolist()):
        onward.setdefault((group,a),[]).append(b)
    starts,ends,loops,owners = [],[],[],[]
    while onward:
        group, start = next(iter(onward))
        here, tag = start,len(starts)
        # Each directed triangle is a cycle. Cancelling opposite pairs leaves
        # equal numbers entering and leaving, even at a branching rim.
        while True:
            choices = onward[group,here]
            there = choices.pop()
            if not choices:
                del onward[group,here]
            starts.append(there)
            ends.append(here)
            loops.append(tag)
            owners.append(group)
            if there == start:
                break
            here = there
    return ids[starts], ids[ends], np.asarray(loops), np.asarray(owners)


def components(n,groups,paired):
    """Only join neighbours across a good edge. A flipped face cannot spoil an entire torso."""
    order = np.argsort(groups)
    links = order[paired[groups[order]]].reshape(-1,2)//3
    parent = np.arange(n)
    while True:
        roots = parent[links]
        if np.all(roots[:,0] == roots[:,1]):
            return parent
        np.minimum.at(parent,roots.max(1),roots.min(1))
        parent = parent[parent]


class Shells:
    """Cache connectivity. Distances, normals and signed volumes still follow the pose."""
    def __init__(self, body):
        self.original = body.t
        self.n = len(body.p)
        welded = body.weld()
        w = welded[body.t]
        edges = w[:, [[0, 1], [1, 2], [2, 0]]].reshape(-1, 2)
        links, groups, count = np.unique(np.sort(edges, axis=1), axis=0, return_inverse=True, return_counts=True)
        groups = groups.reshape(-1)
        balance = np.bincount(groups, weights=np.sign(edges[:, 0]-edges[:, 1]))
        paired = (count == 2) & (balance == 0) & (links[:,0] != links[:,1])
        owner = components(len(w),groups,paired)
        exposed = ~paired[groups]
        rim = edges[exposed]
        self.rim = fans(rim,np.repeat(owner,3)[exposed],w,body.t)
        nodes,degree = np.unique(rim,return_counts=True)
        suspect = exposed & (count[groups] != 1)
        self.suspect = suspect.reshape(-1,3).any(1) | np.isin(w,nodes[degree != 2]).any(1)
        self.w, self.owner = w, owner
        self.groups = groups.reshape(-1,3)
        self.nedges, self.nverts = len(links),int(w.max())+1
        ids = np.unique(body.t)
        ordered = ids[np.argsort(welded[ids])]
        same = np.diff(welded[ordered]) == 0
        self.seams = ordered[:-1][same],ordered[1:][same]
        self.noted = False

    def surfaces(self, body, job):
        """Virtual caps determine orientation and the excluded zone. Never measure depth against a cap."""
        tris = body.p[body.t]
        area = np.cross(tris[:,1]-tris[:,0],tris[:,2]-tris[:,0])
        origin = body.p[body.used].mean(0)
        volume = np.bincount(self.owner,weights=np.einsum("ij,ij->i",tris[:,0]-origin,area))
        guard = []
        if self.rim:
            i,j,loop,group = self.rim
            centres = np.zeros((loop.max()+1,3))
            np.add.at(centres,loop,body.p[i])
            centres /= np.maximum(1,np.bincount(loop))[:,None]
            caps = np.stack((body.p[i],body.p[j],centres[loop]),axis=1)
            axis = np.cross(caps[:,1]-caps[:,0],caps[:,2]-caps[:,0])
            np.add.at(volume,group,np.einsum("ij,ij->i",caps[:,0]-origin,axis))
        solid = np.abs(volume) > body.size**3 * 1e-14
        valid = solid[self.owner] & (length(area)>0)
        if self.suspect.any():
            guard.append(tris[self.suspect])
        if self.rim:
            guard.append(caps[solid[group]])
        if not valid.all():
            if not self.noted:
                job.fact("skippedShells",int((~valid).sum()),total=len(valid))
                self.noted = True
            # Exclude tiny loose cards as before. Large unusable pieces mask only their vicinity.
            if length(area[~valid]).sum() > length(area).sum()*0.05:
                guard.append(tris[~valid])
        mask = None
        if any(len(part) for part in guard):
            points = np.concatenate(guard).reshape(-1,3)
            mask = BVHTree.FromPolygons(points.tolist(),np.arange(len(points)).reshape(-1,3).tolist(),all_triangles=True)
        return valid, np.sign(volume), mask


def orientation(body, shells, job):
    if shells.n != len(body.p) or not np.array_equal(body.t,shells.original):
        return None
    i,j = shells.seams
    if np.any(length(body.p[i]-body.p[j]) > body.size*1.1e-6):
        shells = Shells(body)
    valid, signs, mask = shells.surfaces(body,job)
    if not valid.any():
        return None
    owner, w, groups = shells.owner[valid],shells.w[valid],shells.groups[valid].reshape(-1)
    tris = body.p[body.t[valid]]
    a = tris[:,[1,2,0]]-tris
    b = tris[:,[2,0,1]]-tris
    area = np.cross(a[:,0],b[:,0])
    normal = area * (signs[owner]/length(area))[:,None]
    # A BVH can select either wall of a sharp crease. Use the same normal on both.
    edge = np.zeros((shells.nedges,3))
    np.add.at(edge, groups, np.repeat(normal,3,axis=0))
    angle = np.arctan2(length(area)[:,None],np.sum(a*b,axis=2))
    vertex = np.zeros((shells.nverts,3))
    np.add.at(vertex,w,normal[:,None,:]*angle[:,:,None])
    return (tris, normal, edge[groups].reshape(-1,3,3), vertex[w], body.size*1e-6), mask, body.t[valid]


def signed_depth(points, surface, orientation_data, mask, margin):
    tris, normal, edge, vertex, tolerance = orientation_data
    closest = np.empty_like(points)
    index = np.empty(len(points),int)
    out = np.empty(len(points), float)
    for i, p in enumerate(points):
        near, _, face, d = surface.find_nearest(p)
        if near is None:
            raise ValueError("no body surface")
        closest[i], index[i] = tuple(near), face
        out[i] = np.nan if mask and mask.find_nearest(p, d+margin)[0] is not None else d
    delta = points - closest
    n = normal[index]
    # Away from creases the displacement is parallel to the face normal.
    near_edge = np.flatnonzero(length(np.cross(delta,n)) > tolerance*0.1)
    if len(near_edge):
        faces = index[near_edge]
        tri = tris[faces]
        rel = closest[near_edge,None,:]-tri
        sides = tri[:,[1,2,0]]-tri
        distance = length(np.cross(sides,rel))/length(sides)
        rows = np.flatnonzero(distance.min(1) <= tolerance)
        n[near_edge[rows]] = edge[faces[rows],distance[rows].argmin(1)]
        distance = length(rel)
        rows = np.flatnonzero(distance.min(1) <= tolerance)
        n[near_edge[rows]] = vertex[faces[rows],distance[rows].argmin(1)]
    return np.where(np.sum(delta*n,axis=1)<0,out,-out)


def fraction(d, threshold):
    """Area above a threshold for a linearly interpolated triangle field."""
    a, b, c = np.sort(d, axis=1).T
    f = (a > threshold).astype(float)
    one = (b <= threshold) & (c > threshold)
    two = (a <= threshold) & (b > threshold)
    f[one] = (c[one]-threshold[one])**2 / ((c[one]-a[one])*(c[one]-b[one]))
    f[two] = 1 - (threshold[two]-a[two])**2 / ((b[two]-a[two])*(c[two]-a[two]))
    return f


def penetration(job, ref, model, body, model_tree, put, coverage):
    opt = job.of("through")
    if ref.shells is None:
        ref.shells = Shells(body)
    sign = orientation(body,ref.shells,job)
    if sign is None:
        return "open"
    sign, mask, real = sign
    margin = max(body.size*1e-6,opt.rim*ref.base.size/100)
    surface = BVHTree.FromPolygons(body.p.tolist(),real.tolist(),all_triangles=True)
    tris = model.p[model.t]
    total = triangle_area(tris).sum()
    if not total:
        return "shape"
    ids = np.max(ref.labels[model.t], axis=1)
    limits = np.array([s.get("depth", opt.depth) for s in ref.rules])
    allowance = np.maximum(limits*ref.base.size/100, ref.base.size*1e-7)
    fractions = np.zeros(len(tris))
    omitted = np.zeros(len(tris))
    peak = np.zeros(len(tris))
    worst = tris.mean(1)
    # Subdivide faces that intersect the body, even when all original corners are outside.
    idx = np.arange(len(tris))
    if opt.refine:
        crossed = np.zeros(len(tris), bool)
        for i, _ in model_tree.overlap(surface):
            crossed[i] = True
        if mask:
            for i, _ in model_tree.overlap(mask):
                crossed[i] = True
        idx = idx[~crossed]
        selected = np.flatnonzero(crossed)
        if len(selected)*4**int(opt.refine) > 1500000:
            return "complex"
    else:
        selected = np.empty(0, int)
    # Query each original vertex only once. Midpoints also share indices within a batch.
    steps = int(opt.refine)
    div = 2**steps
    extra = (div+1)*(div+2)//2 - 3 + div**2
    cost = len(model.used)+len(idx)+len(selected)*extra
    if cost > ref.remaining:
        return "budget"
    ref.remaining -= cost
    vertex_depth = np.empty(len(model.p),float)
    for start in range(0,len(model.used),20000):
        if time.monotonic() > ref.deadline:
            return "budget"
        batch = model.used[start:start+20000]
        vertex_depth[batch] = signed_depth(model.p[batch],surface,sign,mask,margin)
    for pick, steps in ((idx, 0), (selected, steps)):
        for start in range(0, len(pick), max(1, 20000//4**steps)):
            original = pick[start:start+max(1, 20000//4**steps)]
            if time.monotonic() > ref.deadline:
                return "budget"
            cells = model.t[original]
            points, depths = model.p, vertex_depth
            if steps:
                local, cell_ids = np.unique(cells,return_inverse=True)
                cells = cell_ids.reshape(-1,3)
                points, depths = points[local], depths[local]
                for _ in range(steps):
                    edges = cells[:,[[0,1],[1,2],[2,0]]].reshape(-1,2)
                    pairs, ix = np.unique(np.sort(edges,axis=1),axis=0,return_inverse=True)
                    u,v,w = (ix.reshape(-1,3)+len(points)).T
                    a,b,c = cells.T
                    cells = np.vstack([np.column_stack(t) for t in ((a,u,w),(b,v,u),(c,w,v),(u,v,w))])
                    points = np.vstack((points,points[pairs].mean(1)))
                depths = np.concatenate((depths,signed_depth(points[len(local):],surface,sign,mask,margin)))
            f = points[cells]
            centers = f.mean(1)
            source = np.tile(original, 4**steps)
            corners = np.concatenate((f, centers[:,None,:]), axis=1)
            depth = np.column_stack((depths[cells],signed_depth(centers,surface,sign,mask,margin)))
            limit = allowance[ids[source]]
            sizes = triangle_area(f)/3
            valid = np.isfinite(depth)
            for j in range(3):
                cols = [j,(j+1)%3,3]
                ok = valid[:,cols].all(1)
                np.add.at(omitted,source[~ok],sizes[~ok])
                np.add.at(fractions,source[ok],fraction(depth[ok][:,cols],limit[ok])*sizes[ok])
            depth[~valid] = -np.inf
            values = depth.max(1)
            np.maximum.at(peak, source, values)
            winners = np.flatnonzero(values == peak[source])
            worst[source[winners]] = corners[winners,depth[winners].argmax(1)]
    if omitted.any():
        i = omitted.argmax()
        missed = np.flatnonzero(omitted)
        coverage(min(1.,float(omitted.sum()/total)),np.r_[i,missed[missed!=i]],tris[i].mean(0),ref.rules[ids[i]])
    for region in np.unique(ids):
        rule = ref.rules[region]
        bad = np.flatnonzero((ids == region) & (fractions > 0))
        if not len(bad):
            continue
        area = float(fractions[bad].sum())
        share = 100*area/total
        if share < rule.get("area",opt.area):
            continue
        i = bad[peak[bad].argmax()]
        put("through", worst[i], np.concatenate(([i],bad[bad != i])), 100*peak[i]/ref.base.size, limits[region],
            rule, mm=float(peak[i]*1000), cm2=area*10000, share=share, affected=len(bad))
    return None
