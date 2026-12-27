# Checks a mesh: holes, flipped and flickering faces, visible crossings, loose pieces, weights and bones.
# It measures only: what of it is a fault the settings say. Sizes are taken from the model itself, never fixed.
import json
import math
import os
import re

import bpy
import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree
from mathutils.kdtree import KDTree
from glb.main import save

HERE = os.path.dirname(os.path.abspath(__file__))
CHECKS = ["holes", "seams", "flipped", "normals", "winding", "manifold", "degenerate", "zfight", "crossing", "selfcross", "loose", "weights", "far", "bones", "budget"]


class Model:
    """Everything measured once and shared by the checks."""


# ---------- loading ----------

def load(path):
    had = set(bpy.data.objects)
    ext = os.path.splitext(path)[1].lower()
    if ext in (".glb", ".gltf"):
        bpy.ops.import_scene.gltf(filepath=path)
    elif ext == ".fbx":
        bpy.ops.import_scene.fbx(filepath=path)
    elif ext == ".obj":
        bpy.ops.wm.obj_import(filepath=path)
    elif ext == ".stl":
        bpy.ops.wm.stl_import(filepath=path, global_scale=0.001)  # printers read .stl in millimetres
    bpy.context.view_layer.update()
    return [o for o in bpy.data.objects if o not in had]


def readable(job, got):
    """The files as they can be put beside each other: a .blend goes through .glb first, so that what is measured is what leaves it, with the modifiers and without the helpers."""
    blends = {f for role in ("model", "body") for f in job.files.get(role) or [] if f.lower().endswith(".blend")}
    for k, f in enumerate(sorted(blends)):
        got[f] = os.path.join(job.out, f".blend-{k}.glb")
        save(f, got[f])
    if blends:
        bpy.ops.wm.read_factory_settings(use_empty=True)


def arrays(objs):
    """World positions, triangles, which object each triangle is of, corner normals of each triangle."""
    P, T, O, CN, base = [], [], [], [], 0
    for k, o in enumerate(objs):
        me = o.data
        me.calc_loop_triangles()
        nv, nt = len(me.vertices), len(me.loop_triangles)
        if not nt:
            continue
        co = np.empty(nv * 3, np.float32)
        me.vertices.foreach_get("co", co)
        mw = np.array(o.matrix_world, dtype=np.float64)
        pos = co.reshape(-1, 3).astype(np.float64) @ mw[:3, :3].T + mw[:3, 3]
        tv = np.empty(nt * 3, np.int32)
        me.loop_triangles.foreach_get("vertices", tv)
        tl = np.empty(nt * 3, np.int32)
        me.loop_triangles.foreach_get("loops", tl)
        tv, tl = tv.reshape(-1, 3), tl.reshape(-1, 3)
        cn = np.empty(len(me.loops) * 3, np.float32)
        me.corner_normals.foreach_get("vector", cn)
        cn = cn.reshape(-1, 3).astype(np.float64) @ np.linalg.inv(mw[:3, :3])  # normals go by the inverse transpose
        if np.linalg.det(mw[:3, :3]) < 0:
            tv, tl = tv[:, [0, 2, 1]], tl[:, [0, 2, 1]]
        P.append(pos)
        T.append(tv + base)
        O.append(np.full(nt, k))
        CN.append(cn[tl])
        base += nv
    if not P:
        return None
    return np.vstack(P), np.vstack(T), np.concatenate(O), np.vstack(CN)


def weld(P, owner, tol):
    """One number for points of one object that lie together: glTF cuts a mesh along its seams of UV and normals."""
    q = np.round(P / tol).astype(np.int64)
    key = np.concatenate([owner[:, None], q], 1)
    _, inv = np.unique(key, axis=0, return_inverse=True)
    return inv.reshape(-1)


def components(n, pairs):
    """Which group each of n points is in, the pairs joining them."""
    parent = np.arange(n)
    if not len(pairs):
        return parent
    a, b = pairs[:, 0], pairs[:, 1]
    while True:
        pa, pb = parent[a], parent[b]
        if np.array_equal(pa, pb):
            return parent
        lo = np.minimum(pa, pb)
        np.minimum.at(parent, pa, lo)
        np.minimum.at(parent, pb, lo)
        while True:
            up = parent[parent]
            if np.array_equal(up, parent):
                break
            parent = up


def fibonacci(k):
    out = []
    for i in range(k):
        z = 1 - 2 * (i + 0.5) / k
        r, f = math.sqrt(1 - z * z), i * math.pi * (3 - math.sqrt(5))
        out.append((r * math.cos(f), r * math.sin(f), z))
    return np.array(out)


# ---------- words for places ----------

def words(job):
    with open(os.path.join(HERE, "texts.json"), encoding="utf8") as f:
        t = json.load(f)
    return {**t["en"], **t.get(job.lang, {})}


WORDS = {}


def placer(M, job):
    """A point in words, against the model's own box: high or low, its left or right, in front or behind (glTF: the model looks along +Z)."""
    w, lo, hi = words(job), M.lo, M.hi
    span = np.maximum(hi - lo, 1e-9)
    front = M.look

    def place(p):
        r = (np.asarray(p) - lo) / span
        z = "at.high" if r[2] > 0.67 else "at.low" if r[2] < 0.33 else "at.mid"
        side = (r[0] - 0.5) * front[1]  # its left is +X when it looks along -Y of Blender
        x = "at.left" if side < -0.17 else "at.right" if side > 0.17 else "at.centre"
        ahead = (r[1] - 0.5) * front[1]
        y = "at.front" if ahead > 0.17 else "at.back" if ahead < -0.17 else "at.side"
        return ", ".join(w[k] for k in (z, x, y))
    return place


def out_point(p):
    """Blender's Z up back to the file's Y up, as glTF and most engines have it."""
    return [round(float(p[0]), 5), round(float(p[2]), 5), round(float(-p[1]), 5)]


def in_point(p):
    return np.array([p[0], -p[2], p[1]], dtype=np.float64)


def clusters(points, radius):
    """Greedy groups of points closer than radius to the first of the group: one finding a place, not one a face."""
    groups = []
    for i, p in enumerate(points):
        for g in groups:
            if np.sum((g["at"] - p) ** 2) < radius * radius:
                g["ids"].append(i)
                break
        else:
            groups.append({"at": np.array(p), "ids": [i]})
    for g in groups:
        g["at"] = np.mean([points[i] for i in g["ids"]], 0)
    return groups


def regions(M, faces, links=()):
    """Faces that touch each other, through a shared point or a link given (two layers of one place), are one finding;
    its place is the face nearest their middle."""
    faces = np.asarray(faces, dtype=np.int64)
    if not len(faces):
        return []
    verts, inv = np.unique(M.W[faces].reshape(-1), return_inverse=True)
    n = len(faces)
    pairs = np.stack([np.repeat(np.arange(n), 3), n + inv.reshape(-1)], 1)
    if len(links):
        at = {int(f): k for k, f in enumerate(faces)}
        pairs = np.concatenate([pairs, np.array([(at[int(a)], at[int(b)]) for a, b in links], dtype=np.int64)])
    lab = components(n + len(verts), pairs)[:n]
    out = []
    for k in np.unique(lab):
        ids = faces[lab == k]
        mid = M.mid[ids].mean(0)
        out.append({"ids": ids, "at": M.mid[ids[np.argmin(((M.mid[ids] - mid) ** 2).sum(1))]]})
    return out


# ---------- the measure of everything ----------

def measure(job, objs, body):
    got = arrays(objs)
    if got is None:
        return None
    M = Model()
    M.P, M.T, M.obj, M.CN = got
    M.objs = objs
    M.lo, M.hi = M.P.min(0), M.P.max(0)
    M.size = float(np.linalg.norm(M.hi - M.lo)) or 1.0
    M.look = np.array([0.0, -1.0, 0.0])
    A, B, C = (M.P[M.T[:, k]] for k in range(3))
    n = np.cross(B - A, C - A)
    M.area = np.linalg.norm(n, axis=1) / 2
    M.N = n / np.maximum(np.linalg.norm(n, axis=1, keepdims=True), 1e-30)
    M.mid = (A + B + C) / 3
    M.W = weld(M.P, objowner(M), M.size * 2e-6)[M.T]
    same = (M.W[:, 0] == M.W[:, 1]) | (M.W[:, 1] == M.W[:, 2]) | (M.W[:, 0] == M.W[:, 2])
    M.bad = same | (M.area < (M.size * 1e-5) ** 2 * 0.5)
    M.good = np.flatnonzero(~M.bad)
    topology(M)
    M.body = None
    if body is not None:
        b = arrays(body)
        if b is not None:
            M.body = b
    trees(M)
    return M


def objowner(M):
    """For each point, the object it is of."""
    owner = np.zeros(len(M.P), np.int64)
    owner[M.T.reshape(-1)] = np.repeat(M.obj, 3)
    return owner


def topology(M):
    W, g = M.W, M.good
    e = np.concatenate([W[g][:, [0, 1]], W[g][:, [1, 2]], W[g][:, [2, 0]]])
    face = np.concatenate([g, g, g])
    lo, hi = np.minimum(e[:, 0], e[:, 1]), np.maximum(e[:, 0], e[:, 1])
    key = lo.astype(np.int64) * (int(W.max()) + 1) + hi
    uniq, inv, cnt = np.unique(key, return_inverse=True, return_counts=True)
    sign = np.where(e[:, 0] < e[:, 1], 1.0, -1.0)
    turn = np.bincount(inv, weights=sign, minlength=len(uniq))
    first = np.full(len(uniq), -1)
    first[inv[::-1]] = np.arange(len(inv))[::-1]
    M.edge_ends = np.stack([lo[first], hi[first]], 1)
    M.edge_face = face[first]
    M.edge_count = cnt
    M.boundary = np.flatnonzero(cnt == 1)
    M.many = np.flatnonzero(cnt > 2)
    M.twisted = np.flatnonzero((cnt == 2) & (np.abs(turn) == 2))
    M.edge_of = inv  # which edge each side of a good face is
    M.edge_side_face = face
    parent = components(int(W.max()) + 1, M.edge_ends)
    M.piece = parent[W[:, 0]]
    M.piece[M.bad] = -1
    M.at = np.zeros((int(W.max()) + 1, 3))
    M.at[W.reshape(-1)] = M.P[M.T.reshape(-1)]


def trees(M):
    """One tree of the model, one of the model with the body: what a ray from outside stops at."""
    verts, tris = [tuple(p) for p in M.P], [tuple(t) for t in M.T]
    M.tree = BVHTree.FromPolygons(verts, tris, epsilon=0.0)
    M.nT = len(tris)
    if M.body is not None:
        BP, BT = M.body[0], M.body[1]
        off = len(verts)
        M.all = BVHTree.FromPolygons(verts + [tuple(p) for p in BP], tris + [tuple(t + off) for t in BT], epsilon=0.0)
        M.bodytree = BVHTree.FromPolygons([tuple(p) for p in BP], [tuple(t) for t in BT], epsilon=0.0)
    else:
        M.all, M.bodytree = M.tree, None


# ---------- which side of each face is seen from outside ----------

RAYS_AT_MOST = 900000  # rays for all faces together: a large model gets fewer directions, not minutes


def sides(M, rays):
    """How many directions see each face from its front and how many from its back. A face seen mostly from its back is inside out;
    a thin sheet is seen from both alike, and only a body behind it tells its inner side."""
    k = int(max(12, min(rays, RAYS_AT_MOST // max(1, len(M.good)))))
    D = fibonacci(k)
    DV = [Vector(d) for d in D]
    eps = M.size * 1e-5
    S = M.N @ D.T
    front, back = np.zeros(M.nT, np.int16), np.zeros(M.nT, np.int16)
    cast = M.all.ray_cast
    first = range(0, k, 4)  # a quarter of the directions first: a face plainly seen from its front only needs no more

    UP, DOWN, SL = (M.mid + M.N * eps).tolist(), (M.mid - M.N * eps).tolist(), S.tolist()  # plain lists: numpy one item at a time is slow

    def look(i, js, up, down):
        f = b = 0
        s = SL[i]
        for j in js:
            c = s[j]
            if c > 0.15:
                f += cast(up, DV[j])[0] is None
            elif c < -0.15:
                b += cast(down, DV[j])[0] is None
        return f, b

    for i in M.good.tolist():
        up, down = UP[i], DOWN[i]
        f, b = look(i, first, up, down)
        if f >= 2 and b == 0:
            front[i] = round(f * k / len(first))
            continue
        f2, b2 = look(i, (j for j in range(k) if j % 4), up, down)
        front[i], back[i] = f + f2, b + b2
    M.front, M.back = front, back
    M.D, M.DV = D, DV
    M.D2 = fibonacci(max(int(rays), 32))  # the few holes and seams get a full set of directions
    M.DV2 = [Vector(d) for d in M.D2]


def seen_from(M, p, eps, na, nb):
    """From how many directions a point where two faces meet is seen; directions along either face are not counted, a ray slips there."""
    n = 0
    for d, dv in zip(M.D2, M.DV2):
        if abs(d @ na) < 0.1 or abs(d @ nb) < 0.1:
            continue
        if M.all.ray_cast(Vector(p) + dv * eps, dv)[0] is None:
            n += 1
            if n >= 2:
                break
    return n


def escapes(M, p, eps, DV, tree=None):
    """Is the point seen from anywhere outside: the first direction it is seen from, or None."""
    cast = (tree or M.all).ray_cast
    for d in DV:
        if cast(Vector(p) + d * eps, d)[0] is None:
            return d
    return None


# ---------- the checks ----------

def check_flipped(job, M, put):
    g = M.good
    f, b = M.front[g].astype(float), M.back[g].astype(float)
    seen = g[(f + b) > 0]
    if not len(seen):
        return
    flip = g[(b >= 2) & (b > 3 * f)]
    both = g[(f > 0) & (b > 0) & (np.maximum(f, b) <= 3 * np.minimum(f, b))]
    if M.body is None:  # an open sheet seen from its back only is hidden from the front by another sheet: which side is meant, nothing tells
        loose_sheet = np.isin(M.piece, np.unique(M.piece[M.edge_face[M.boundary]]))
        both = np.union1d(both, flip[loose_sheet[flip]])
        flip = flip[~loose_sheet[flip]]
    total = M.area[seen].sum()
    unsure = float(M.area[both].sum() / total * 100)
    if unsure > job.of("flipped").unsure:
        job.unchecked("flipped", "no-body-side" if M.body is None else "far-from-body")
    elif unsure >= 0.05:
        job.fact("both-sides", round(unsure, 1), "%")
    for g in regions(M, flip):
        ids = g["ids"]
        put("flipped", g["at"], ids, measured=round(float(M.area[ids].sum() / total * 100), 3), unit="%",
            vars={"faces": len(ids), "area": round(float(M.area[ids].sum() * 1e4), 2)})


def check_normals(job, M, put):
    dots = np.einsum("tkc,tc->tk", M.CN, M.N)
    A, B, C = (M.P[M.T[:, k]] for k in range(3))
    longest = np.maximum.reduce([np.linalg.norm(B - A, axis=1), np.linalg.norm(C - B, axis=1), np.linalg.norm(A - C, axis=1)])
    shown = 2 * M.area / np.maximum(longest, 1e-30) > M.size * 1e-4  # a sliver thinner than a point of a 4K screen the model fills: its light is never seen
    wrong = M.good[((dots[M.good] < -0.2).sum(1) >= 2) & shown[M.good]]
    for g in regions(M, wrong):
        ids = g["ids"]
        put("normals", g["at"], ids, measured=len(ids))


def edge_mid(M, e):
    a, b = M.edge_ends[e]
    return (M.at[a] + M.at[b]) / 2


def edge_groups(M, edges, links=()):
    """Edges joined end to end, or by the links given (the two sides of a crack), are one finding."""
    edges = np.asarray(edges, dtype=np.int64)
    if not len(edges):
        return []
    ends = M.edge_ends[edges]
    verts = np.unique(np.concatenate([ends.reshape(-1), np.asarray(links, dtype=np.int64).reshape(-1)]))
    at = {int(v): k for k, v in enumerate(verts)}
    pairs = [(at[int(a)], at[int(b)]) for a, b in ends] + [(at[int(a)], at[int(b)]) for a, b in links]
    lab = components(len(verts), np.array(pairs, dtype=np.int64))[[at[int(a)] for a, _b in ends]]
    out = []
    for k in np.unique(lab):
        es = edges[lab == k]
        mids = np.array([edge_mid(M, e) for e in es])
        out.append({"edges": es, "at": mids[np.argmin(((mids - mids.mean(0)) ** 2).sum(1))]})
    return out


def edge_lines(M, edges):
    return M.at[M.edge_ends[np.asarray(edges, dtype=np.int64)]]


def check_edges(job, M, put, check, edges):
    for g in edge_groups(M, edges):
        put(check, g["at"], [int(M.edge_face[e]) for e in g["edges"]], lines=edge_lines(M, g["edges"]), measured=len(g["edges"]))


def check_fans(job, M, put):
    """A point where pieces meet only by a corner: the faces round it make fans that no edge joins."""
    g = M.good
    if not len(g):
        return
    n = len(g)
    corner = np.concatenate([np.arange(n) * 3 + b for b in range(3)]), np.concatenate([np.arange(n) * 3 + (b + 1) % 3 for b in range(3)])
    ends = np.concatenate([M.W[g][:, [0, 1]], M.W[g][:, [1, 2]], M.W[g][:, [2, 0]]])
    order = np.argsort(M.edge_of, kind="stable")
    e = M.edge_of[order]
    two = np.flatnonzero((e[:-1] == e[1:]) & (M.edge_count[e[:-1]] == 2))
    s1, s2 = order[two], order[two + 1]
    same = ends[s1, 0] == ends[s2, 0]
    a1, b1, a2, b2 = corner[0][s1], corner[1][s1], corner[0][s2], corner[1][s2]
    pairs = np.concatenate([np.stack([a1, np.where(same, a2, b2)], 1), np.stack([b1, np.where(same, b2, a2)], 1)])
    label = components(3 * n, pairs)
    vert = M.W[g].reshape(-1)
    skip = np.zeros(len(M.at), bool)
    skip[M.edge_ends[M.many].reshape(-1)] = True
    fans = np.unique(np.stack([vert, label], 1), axis=0)
    count = np.bincount(fans[:, 0], minlength=len(M.at))
    for v in np.flatnonzero((count > 1) & ~skip):
        faces = g[np.flatnonzero(vert == v) // 3]
        put("manifold", M.at[v], faces, paint=False, say="manifold.fan", measured=int(count[v]))


def check_degenerate(job, M, put):
    bad = np.flatnonzero(M.bad)
    for g in regions(M, bad):
        put("degenerate", g["at"], g["ids"], measured=len(g["ids"]))


def loops(M):
    """Runs of open edges joined through points where exactly two of them meet: a punched hole is one run,
    two holes that touch at a corner are two. Each with its points, length, middle."""
    if not len(M.boundary):
        return []
    ends = M.edge_ends[M.boundary]
    deg = np.bincount(ends.reshape(-1), minlength=len(M.at))
    side = np.repeat(np.arange(len(ends)), 2)
    vert = ends.reshape(-1)
    order = np.argsort(vert, kind="stable")
    v, s_ = vert[order], side[order]
    two = (v[:-1] == v[1:]) & (deg[v[:-1]] == 2)
    pairs = np.stack([s_[:-1][two], s_[1:][two]], 1)
    label = components(len(ends), pairs)
    out = []
    for k in np.unique(label):
        es = M.boundary[label == k]
        pts = np.unique(M.edge_ends[es].reshape(-1))
        length = float(np.linalg.norm(M.at[M.edge_ends[es][:, 0]] - M.at[M.edge_ends[es][:, 1]], axis=1).sum())
        out.append({"pts": [int(x) for x in pts], "edges": [int(e) for e in es], "length": length, "mid": M.at[pts].mean(0)})
    return out


def surround(M, loop):
    """Faces round a punched hole lie about it in its plane; at a sleeve they leave the plane, at the edge of a sheet they lie inside."""
    pts = M.at[loop["pts"]]
    c = pts.mean(0)
    _, _, vt = np.linalg.svd(pts - c)
    m = vt[2]
    out = []
    for e in loop["edges"]:
        a, b = M.edge_ends[e]
        em = (M.at[a] + M.at[b]) / 2
        u = M.mid[M.edge_face[e]] - em
        r = em - c
        r -= m * r.dot(m)
        lu, lr = np.linalg.norm(u), np.linalg.norm(r)
        if lu < 1e-12 or lr < 1e-12:
            continue
        out.append(u.dot(r) / lu / lr)
    return float(np.mean(out)) if out else 0.0


def look_through(M, loop, eps):
    """What one sees through the loop from outside: the back of the model, nothing, the body, or the face of another layer."""
    pts, c = M.at[loop["pts"]], loop["mid"]
    step = max(1, len(pts) // 8)
    samples = [c] + [c + (p - c) * 0.5 for p in pts[::step]]
    seen = {"back": 0, "empty": 0, "body": 0, "front": 0}
    for s in samples:
        for d, dv in zip(M.D2, M.DV2):
            if M.all.ray_cast(Vector(s + d * eps), dv)[0] is not None:
                continue
            loc, nrm, j, _ = M.all.ray_cast(Vector(s + d * eps), -dv)
            if j is None:
                seen["empty"] += 1
            elif j >= M.nT:
                seen["body"] += 1
            elif M.N[j].dot(d) < 0:
                seen["back"] += 1
            else:
                seen["front"] += 1
    return seen


def check_holes(job, M, put, rims):
    opening = job.of("holes").opening / 100 * M.size
    allow = [(in_point(a["at"]), float(a.get("r", 0))) for a in job.set.allow]
    eps = M.size * 1e-5
    edges, covered, allowed = [], 0, 0
    for loop in rims:
        closed_kind = opening >= M.size * 100
        if not closed_kind and (loop["length"] > opening or surround(M, loop) < 0.3):
            edges.append(loop)
            continue
        if any(np.linalg.norm(loop["mid"] - a) <= r for a, r in allow):
            allowed += 1
            continue
        s = look_through(M, loop, eps)
        seen = sum(s.values())
        if not closed_kind and not seen:
            continue
        if not closed_kind and (s["back"] + s["empty"]) / seen < 0.25:
            covered += 1 if s["body"] else 0
            continue
        faces = sorted({int(M.edge_face[e]) for e in loop["edges"]})
        put("holes", loop["mid"], faces, lines=edge_lines(M, loop["edges"]), measured=round(loop["length"] * 1000, 1), unit="mm", limit=round(opening * 1000, 1) if not closed_kind else None,
            vars={"edges": len(loop["edges"]), "through": job_word(job, "unseen" if not seen else "back" if s["back"] >= s["empty"] else "empty")})
    if edges:
        longest = sorted((l["length"] for l in edges), reverse=True)[:5]
        job.fact("openings", len(edges), longest=", ".join(f"{x * 1000:.0f}" for x in longest))
    if covered:
        job.fact("covered", covered)
    if allowed:
        job.fact("allowed", allowed)


def job_word(job, key):
    if job.lang not in WORDS:
        WORDS[job.lang] = words(job)
    return WORDS[job.lang].get("w." + key, key)


def along(M, rim, a, limit):
    """Points one reaches from a along the open edge within limit metres: its neighbours, not the other side of a crack."""
    best, go = {a: 0.0}, [a]
    while go:
        x = go.pop()
        for y in rim.get(x, ()):
            d = best[x] + float(np.linalg.norm(M.at[x] - M.at[y]))
            if d <= limit and d < best.get(y, math.inf):
                best[y] = d
                go.append(y)
    return set(best)


def check_seams(job, M, put, rims):
    """Open edges that lie along other open edges but are not joined: a crack, light shows through it."""
    tol = job.of("seams").gap / 100 * M.size
    ends = sorted({int(x) for e in M.boundary for x in M.edge_ends[e]})
    if len(ends) < 2:
        return
    kd = KDTree(len(ends))
    for i, v in enumerate(ends):
        kd.insert(Vector(M.at[v]), i)
    kd.balance()
    near = {}
    for v in ends:
        for _co, j, d in kd.find_range(Vector(M.at[v]), tol):
            w = ends[j]
            if w != v:
                near.setdefault(v, set()).add(w)
    rim = {}
    for e in M.boundary:
        a, b = (int(x) for x in M.edge_ends[e])
        rim.setdefault(a, set()).add(b)
        rim.setdefault(b, set()).add(a)
    lone, across = [], {}
    for v in near:
        across[v] = near[v] - along(M, rim, v, tol * 6)
    for e in M.boundary:
        a, b = (int(x) for x in M.edge_ends[e])
        if across.get(a) and across.get(b):
            lone.append(e)
    for g in edge_groups(M, lone, [(v, w) for v, ws in across.items() for w in ws]):
        es = g["edges"]
        length = sum(np.linalg.norm(M.at[M.edge_ends[e][0]] - M.at[M.edge_ends[e][1]]) for e in es)
        put("seams", g["at"], [int(M.edge_face[e]) for e in es], lines=edge_lines(M, es), measured=round(float(length) * 1000, 1), unit="mm")


def check_zfight(job, M, put):
    z = job.of("zfight")
    depth = z.distance ** 2 / (z.near * 2 ** z.bits)  # one step of the depth buffer at that distance
    limit = max(depth * z.steps, M.size * 1e-6)
    cos = math.cos(math.radians(z.angle))
    pairs, near = [], M.tree.find_nearest_range
    weights = np.array([(1 / 3, 1 / 3, 1 / 3), (0.7, 0.15, 0.15), (0.15, 0.7, 0.15), (0.15, 0.15, 0.7)])
    points = np.einsum("wk,tkc->twc", weights, M.P[M.T[M.good]]).tolist()  # four points of each face, made at once
    bad, seen = M.bad.tolist(), (M.front > 0).tolist()
    for i, pts in zip(M.good.tolist(), points):
        for p in pts:
            hit = False
            for loc, _n, j, _d in near(p, limit):
                if j == i or bad[j] or M.N[j].dot(M.N[i]) < cos or not (seen[i] or seen[j]):
                    continue
                off = np.array(p) - np.array(loc)
                if np.linalg.norm(off - M.N[j] * off.dot(M.N[j])) < M.size * 1e-6:
                    pairs.append((i, j))
                    hit = True
                    break
            if hit:
                break
    if not pairs:
        return
    least = (z.least / 100 * M.size) ** 2
    for g in regions(M, np.unique(pairs), pairs):  # both layers of a place are one finding
        ids = g["ids"]
        layers = {}
        for f in ids:
            layers.setdefault(int(M.piece[f]), []).append(int(f))
        if len(layers) > 1:  # the smaller layer is the one that flickers over the other; its area is the place's
            ids = np.array(min(layers.values(), key=lambda fs: M.area[fs].sum()))
        else:
            ids = ids[M.front[ids] > 0] if (M.front[ids] > 0).any() else ids
        area = float(M.area[ids].sum())
        if area < least:
            continue
        put("zfight", M.mid[ids[np.argmin(((M.mid[ids] - M.mid[ids].mean(0)) ** 2).sum(1))]], ids, measured=float(f"{area * 1e4:.3g}"), unit="cm²",
            limit=float(f"{least * 1e4:.3g}"), vars={"faces": len(ids), "gap": round(limit * 1000, 2)})


def segments(M, pairs):
    """Where two crossing triangles meet: the middle and the length of that bit of line. Points of it: edges through the other's plane
    inside the other triangle, and corners that lie in that plane inside it."""
    A, B = M.P[M.T[pairs[:, 0]]], M.P[M.T[pairs[:, 1]]]
    pts, ok, through = [], [], []
    tol = M.size * 1e-6
    for X, Y in ((A, B), (B, A)):
        n = np.cross(Y[:, 1] - Y[:, 0], Y[:, 2] - Y[:, 0])
        n /= np.maximum(np.linalg.norm(n, axis=1, keepdims=True), 1e-30)
        d = np.einsum("pkc,pc->pk", X - Y[:, :1], n)
        through.append((d.min(1) < -tol) & (d.max(1) > tol))  # it goes through the plane, not only touches it
        for s, t in ((0, 1), (1, 2), (2, 0)):
            da, db = d[:, s], d[:, t]
            f = da / np.where(np.abs(da - db) < 1e-30, 1e-30, da - db)
            p = X[:, s] + f[:, None] * (X[:, t] - X[:, s])
            pts.append(p)
            ok.append((((da < -tol) & (db > tol)) | ((da > tol) & (db < -tol))) & inside(p, Y))
        for k in range(3):
            pts.append(X[:, k])
            ok.append((np.abs(d[:, k]) <= tol) & inside(X[:, k], Y))
    pts, ok = np.stack(pts, 1), np.stack(ok, 1)
    gap = np.linalg.norm(pts[:, :, None] - pts[:, None, :], axis=3)
    gap[~(ok[:, :, None] & ok[:, None, :])] = -1
    flat = gap.reshape(len(pts), -1)
    best = np.argmax(flat, 1)
    a, b = pts[np.arange(len(pts)), best // pts.shape[1]], pts[np.arange(len(pts)), best % pts.shape[1]]
    length = flat[np.arange(len(pts)), best]
    good = (length > tol) & through[0] & through[1]
    return good, (a + b) / 2, np.maximum(length, 0), np.stack([a, b], 1)


def inside(p, Y):
    v0, v1, v2 = Y[:, 1] - Y[:, 0], Y[:, 2] - Y[:, 0], p - Y[:, 0]
    d00, d01, d11 = (v0 * v0).sum(1), (v0 * v1).sum(1), (v1 * v1).sum(1)
    d20, d21 = (v2 * v0).sum(1), (v2 * v1).sum(1)
    den = np.where(np.abs(d00 * d11 - d01 * d01) < 1e-30, 1e-30, d00 * d11 - d01 * d01)
    v, w = (d11 * d20 - d01 * d21) / den, (d00 * d21 - d01 * d20) / den
    return (v >= -1e-9) & (w >= -1e-9) & (v + w <= 1 + 1e-9)


def check_crossing(job, M, put):
    pairs = np.array([(i, j) for i, j in M.tree.overlap(M.tree) if i < j], dtype=np.int64).reshape(-1, 2)
    if not len(pairs):
        return
    W = M.W
    keep = ~(M.bad[pairs[:, 0]] | M.bad[pairs[:, 1]])
    share = (W[pairs[:, 0], :, None] == W[pairs[:, 1], None, :]).any((1, 2))
    pairs = pairs[keep & ~share]
    if not len(pairs):
        return
    cap = 20000
    if len(pairs) > cap:
        job.seen("crossing", cap, int(len(pairs)))
        pairs = pairs[np.linspace(0, len(pairs) - 1, cap).astype(int)]
    good, mids, length, ends = segments(M, pairs)
    pairs, mids, length, ends = pairs[good], mids[good], length[good], ends[good]
    eps, groups, hidden = M.size * 1e-4, {}, 0
    for (i, j), m, l, e in zip(pairs, mids, length, ends):
        pa, pb = int(M.piece[i]), int(M.piece[j])
        g = groups.setdefault((min(pa, pb), max(pa, pb)), {"seen": 0.0, "pts": [], "faces": set(), "lines": []})
        if seen_from(M, m, eps, M.N[i], M.N[j]) >= 2:
            g["seen"] += float(l)
            g["pts"].append(m)
            g["faces"].update((int(i), int(j)))
            g["lines"].append(e)
        else:
            hidden += 1
    stuck, stuck_mm = 0, 0.0
    for (pa, pb), g in groups.items():
        check = "selfcross" if pa == pb else "crossing"
        least = job.of(check).least / 100 * M.size
        if not job.on(check) or g["seen"] <= 0 or g["seen"] < least:
            continue
        if job.check(check).get("as") == "fact":  # parts put into one another: normal, so counted and not shown one by one
            stuck, stuck_mm = stuck + 1, stuck_mm + g["seen"] * 1000
            continue
        pts = np.array(g["pts"])
        at = pts[np.argmin(((pts - pts.mean(0)) ** 2).sum(1))]  # a point on the line itself: the middle of a ring round an arm lies inside it
        put(check, at, sorted(g["faces"]), lines=np.array(g["lines"]), measured=round(g["seen"] * 1000, 1), unit="mm", limit=round(least * 1000, 1))
    if stuck:
        job.fact("stuck", n=stuck, mm=round(stuck_mm))
    if hidden:
        job.fact("hidden", hidden)
    M.touching = {k for k in groups}


def check_loose(job, M, put):
    s = job.of("loose")
    ids = np.unique(M.piece[M.piece >= 0])
    if len(ids) < 2 and M.body is None:
        return
    touching = getattr(M, "touching", set())
    for p in ids:
        faces = np.flatnonzero(M.piece == p)
        vs = np.unique(M.T[faces].reshape(-1))
        pts = M.P[vs]
        size = float(np.linalg.norm(pts.max(0) - pts.min(0)))
        if size < s.crumb / 100 * M.size and len(ids) > 1:
            put("loose", pts.mean(0), faces, measured=round(size * 1000, 2), unit="mm", limit=round(s.crumb / 100 * M.size * 1000, 2),
                vars={"kind": job_word(job, "crumb")})
            continue
        if size > s.alone / 100 * M.size or any(p in k for k in touching):
            continue
        gap = max(s.gap / 100 * size, M.size * 1e-5)
        sample = pts[:: max(1, len(pts) // 64)]
        if any(other(M, p, q, gap) for q in sample):
            continue
        far = nearest_other(M, p, faces)
        if far is None or far > s.near / 100 * M.size:
            continue
        put("loose", pts.mean(0), faces, measured=round(far * 1000, 1), unit="mm", limit=round(gap * 1000, 1), vars={"kind": job_word(job, "floating")})


def other(M, p, q, r):
    """Is anything of another piece, or the body, within r of the point q of piece p."""
    for _loc, _n, j, _d in M.all.find_nearest_range(Vector(q), r):
        if j >= M.nT or M.piece[j] != p:
            return True
    return False


def nearest_other(M, p, faces):
    keep = np.flatnonzero(M.piece != p)
    keep = keep[~M.bad[keep]]
    verts = [tuple(x) for x in M.P]
    tris = [tuple(t) for t in M.T[keep]]
    if M.body is not None:
        off = len(verts)
        verts += [tuple(x) for x in M.body[0]]
        tris += [tuple(t + off) for t in M.body[1]]
    if not tris:
        return None
    tree = BVHTree.FromPolygons(verts, tris, epsilon=0.0)
    vs = np.unique(M.T[faces].reshape(-1))
    best = None
    for v in vs[:: max(1, len(vs) // 200)]:
        hit = tree.find_nearest(Vector(M.P[v]))
        if hit[0] is not None and (best is None or hit[3] < best):
            best = hit[3]
    return best


# ---------- skin ----------

def skins(objs):
    """Armatures and the weights of the meshes on them, in world space."""
    arms = [o for o in objs if o.type == "ARMATURE"]
    out = []
    for o in objs:
        if o.type != "MESH" or not o.vertex_groups:
            continue
        arm = next((m.object for m in o.modifiers if m.type == "ARMATURE" and m.object), None) or (o.parent if o.parent and o.parent.type == "ARMATURE" else None)
        if arm is None:
            continue
        names = [g.name for g in o.vertex_groups]
        mw = np.array(o.matrix_world)
        co = np.empty(len(o.data.vertices) * 3, np.float32)
        o.data.vertices.foreach_get("co", co)
        pos = co.reshape(-1, 3) @ mw[:3, :3].T + mw[:3, 3]
        vi, gi, w = [], [], []
        for v in o.data.vertices:
            for g in v.groups:
                vi.append(v.index)
                gi.append(g.group)
                w.append(g.weight)
        out.append({"obj": o, "arm": arm, "names": names, "pos": pos, "vi": np.array(vi, int), "gi": np.array(gi, int), "w": np.array(w, float)})
    return arms, out


def bone_order(path, arm):
    """Bones as the file has them in order: glTF reads its skin, FBX its clusters; else Blender's order."""
    ext = os.path.splitext(path)[1].lower()
    try:
        if ext in (".glb", ".gltf"):
            j = gltf_json(path)
            if j.get("skins"):
                return [[j["nodes"][k].get("name", f"node{k}") for k in s["joints"]] for s in j["skins"]]
        if ext == ".fbx":
            from io_scene_fbx import parse_fbx
            inner = parse_fbx.parse(path)[0]
            objects = next(e for e in inner.elems if e.id == b"Objects")
            got = []
            for e in objects.elems:
                if e.id == b"Deformer" and e.props[2] == b"Cluster":
                    name = e.props[1].split(b"\0")[0].decode("utf8", "replace")
                    if name not in got:
                        got.append(name)
            if got:
                return [got]
    except Exception:
        pass
    return [[b.name for b in arm.data.bones]] if arm else [[]]


def gltf_json(path):
    with open(path, "rb") as f:
        data = f.read()
    if data[:4] == b"glTF":
        n = int.from_bytes(data[12:16], "little")
        return json.loads(data[20:20 + n])
    return json.loads(data)


def parents(arm):
    return {b.name: (b.parent.name if b.parent else None) for b in arm.data.bones}


TYPES = {5120: np.int8, 5121: np.uint8, 5122: np.int16, 5123: np.uint16, 5125: np.uint32, 5126: np.float32}
WIDTH = {"SCALAR": 1, "VEC2": 2, "VEC3": 3, "VEC4": 4, "MAT4": 16}


def gltf_unweighted(path, skip=()):
    """Vertices of skinned glTF meshes with no weight at all, read from the file: Blender's importer gives them a bone of its own.
    The places are in the mesh's own space, Blender's axes. None when it cannot be read."""
    try:
        with open(path, "rb") as f:
            data = f.read()
        if data[:4] != b"glTF":
            return None
        n = int.from_bytes(data[12:16], "little")
        j, at = json.loads(data[20:20 + n]), 20 + n
        blob = data[at + 8:at + 8 + int.from_bytes(data[at:at + 4], "little")]

        def read(k):
            a = j["accessors"][k]
            v = j["bufferViews"][a["bufferView"]]
            t, w = np.dtype(TYPES[a["componentType"]]), WIDTH[a["type"]]
            stride, start = v.get("byteStride") or t.itemsize * w, v.get("byteOffset", 0) + a.get("byteOffset", 0)
            rows = np.frombuffer(blob, np.uint8, count=stride * (a["count"] - 1) + t.itemsize * w, offset=start)
            out = np.lib.stride_tricks.as_strided(rows, (a["count"], t.itemsize * w), (stride, 1)).copy().view(t).reshape(a["count"], w)
            return out / np.iinfo(t).max if a.get("normalized") and t.kind in "iu" else out.astype(np.float64)
        got = []
        nodes = [n for n in j.get("nodes", []) if "mesh" in n and "skin" in n and not any(r.search(n.get("name", "")) for r in skip)]
        for mesh in [j["meshes"][k] for k in sorted({n["mesh"] for n in nodes})]:
            for prim in mesh["primitives"]:
                attrs = prim["attributes"]
                if "WEIGHTS_0" not in attrs:
                    continue
                total = sum(read(attrs[f"WEIGHTS_{i}"]).sum(1) for i in range(8) if f"WEIGHTS_{i}" in attrs)
                used = np.unique(read(prim["indices"]).astype(np.int64)) if "indices" in prim else np.arange(len(total))
                zero = used[total[used] < 1e-3]
                if len(zero):
                    pos = read(attrs["POSITION"])[zero]
                    got.append({"count": len(zero), "of": len(used), "at": in_point(pos.mean(0))})
        return got
    except Exception:
        return None


def check_weights(job, M, put, sk, raw=None):
    s = job.of("weights") if job.on("weights") else None
    f = job.of("far") if job.on("far") else None
    if s is not None and raw:
        for r in raw:
            put("weights", r["at"], [], measured=r["count"], vars={"kind": job_word(job, "none"), "of": r["of"]})
    for k in sk:
        n = len(k["pos"])
        total = np.bincount(k["vi"], weights=k["w"], minlength=n)
        count = np.bincount(k["vi"][k["w"] > 1e-3], minlength=n)
        bones = {b.name for b in k["arm"].data.bones}
        if s is not None:
            none = np.flatnonzero(total < 1e-3)
            if len(none) and raw is None:
                put("weights", k["pos"][none].mean(0), [], measured=len(none), vars={"kind": job_word(job, "none"), "of": n})
            off = np.flatnonzero((total >= 1e-3) & (np.abs(total - 1) > s.sum / 100))
            if len(off):
                put("weights", k["pos"][off].mean(0), [], measured=len(off),
                    vars={"kind": job_word(job, "sum") + f" {float(total[off].min()):.3g}…{float(total[off].max()):.3g}", "of": n})
            many = np.flatnonzero(count > s.most)
            if len(many):
                put("weights", k["pos"][many].mean(0), [], measured=int(count.max()), limit=s.most, vars={"kind": job_word(job, "most"), "of": len(many)})
            stray = sorted(set(k["names"]) - bones)
            used = {k["names"][g] for g in np.unique(k["gi"][k["w"] > 1e-3])}
            stray = [x for x in stray if x in used]
            if stray:
                put("weights", k["pos"].mean(0), [], vars={"kind": job_word(job, "stray") + " " + ", ".join(stray[:8]), "of": n})
        if f is not None:
            far_bones(job, M, put, k, f)


def far_bones(job, M, put, k, f):
    arm = k["arm"]
    mw = np.array(arm.matrix_world)
    ends = {b.name: (np.array(mw @ np.append(b.head_local, 1))[:3], np.array(mw @ np.append(b.tail_local, 1))[:3]) for b in arm.data.bones}
    allp = np.array([p for ht in ends.values() for p in ht])
    height = float(np.linalg.norm(allp.max(0) - allp.min(0))) or M.size
    limit = f.far / 100 * height
    strong = k["w"] >= f.weight
    for gname in set(k["names"]) & set(ends):
        g = k["names"].index(gname)
        sel = strong & (k["gi"] == g)
        if not sel.any():
            continue
        a, b = ends[gname]
        p = k["pos"][k["vi"][sel]]
        ab = b - a
        t = np.clip(((p - a) @ ab) / max(ab @ ab, 1e-12), 0, 1)
        d = np.linalg.norm(p - (a + t[:, None] * ab), axis=1)
        far = d > limit
        if far.any():
            put("far", p[far].mean(0), [], measured=round(float(d.max()) * 1000, 1), unit="mm", limit=round(limit * 1000, 1), vars={"bone": gname, "count": int(far.sum())})


def check_bones(job, M, put, arms, model_path):
    ref, ref_parents = list(job.set.joints), None
    sk = job.files.get("skeleton") or []
    if sk:
        objs = load(sk[0])
        arm = next((o for o in objs if o.type == "ARMATURE"), None)
        ref = bone_order(sk[0], arm)[0]
        ref_parents = parents(arm) if arm else None
        for o in objs:
            bpy.data.objects.remove(o, do_unlink=True)
    arm = arms[0] if arms else None
    if len(set(ref)) < len(ref):
        job.unchecked("bones", "joints-repeat")
        return
    if not ref:
        if arm:
            job.unchecked("bones", "no-reference")
        return
    if arm is None:
        put("bones", None, [], vars={"what": job_word(job, "no-skeleton")})
        return
    skins_ = bone_order(model_path, arm)
    have = [b for s in skins_ for b in s]
    missing, extra = [b for b in ref if b not in have], sorted({b for b in have if b not in ref})
    if missing:
        put("bones", None, [], measured=len(missing), vars={"what": job_word(job, "missing") + " " + ", ".join(missing[:8])})
    if extra:
        put("bones", None, [], measured=len(extra), vars={"what": job_word(job, "extra") + " " + ", ".join(extra[:8])})
    for one in skins_:
        a, b = [x for x in one if x in ref], [x for x in ref if x in one]
        k = next((i for i, (x, y) in enumerate(zip(a, b)) if x != y), None)
        if k is not None:
            put("bones", None, [], vars={"what": job_word(job, "order").format(at=k + 1, have=a[k], want=b[k])})
            break
    if ref_parents:
        mine = parents(arm)
        wrong = [x for x in ref_parents if x in mine and mine[x] != ref_parents[x]]
        if wrong:
            put("bones", None, [], measured=len(wrong), vars={"what": job_word(job, "parents") + " " + ", ".join(wrong[:8])})


def check_budget(job, M, put, arms):
    s = job.of("budget")
    mats = {m.name for o in M.objs for m in o.data.materials if m}
    nb = max((len(a.data.bones) for a in arms), default=0)
    for key, have in (("tris", M.nT), ("materials", len(mats)), ("bones", nb)):
        if s[key] and have > s[key]:
            put("budget", None, [], measured=have, limit=s[key], vars={"what": job_word(job, "budget." + key)})


# ---------- pictures ----------

COLORS = {"flipped": (0.95, 0.1, 0.1), "holes": (1, 0, 0.85), "seams": (1, 0.5, 0.9), "zfight": (1, 0.7, 0), "crossing": (0.1, 0.4, 1), "selfcross": (0.3, 0.1, 0.9),
          "loose": (1, 0.95, 0.1), "normals": (0.9, 0.4, 0.1), "winding": (0.7, 0, 0.3), "manifold": (0.5, 0, 0.5), "degenerate": (0, 0.8, 0.8),
          "weights": (0, 0.7, 0.3), "far": (0, 0.5, 0.2), "bones": (0.3, 0.3, 0.3), "budget": (0.3, 0.3, 0.3)}
VIEWS = ((0.55, -1, 0.35), (-0.55, 1, 0.35), (-1, -0.45, 0.25), (1, 0.45, 0.25))


def tubes(lines, r):
    """Thin three-sided tubes along pieces of line: an edge or a crossing drawn so that it shows from every side, without colouring the large faces by it."""
    a, b = lines[:, 0], lines[:, 1]
    t = b - a
    t /= np.maximum(np.linalg.norm(t, axis=1, keepdims=True), 1e-30)
    u = np.cross(t, np.where(np.abs(t[:, :1]) < 0.9, [[1.0, 0, 0]], [[0, 1.0, 0]]))
    u /= np.maximum(np.linalg.norm(u, axis=1, keepdims=True), 1e-30)
    v = np.cross(t, u)
    round_ = [u, -0.5 * u + 0.866 * v, -0.5 * u - 0.866 * v]
    verts = np.concatenate([np.stack([end + r * d for d in round_], 1) for end in (a, b)], 1).reshape(-1, 3)
    one = np.array([(0, 1, 4), (0, 4, 3), (1, 2, 5), (1, 5, 4), (2, 0, 3), (2, 3, 5), (0, 2, 1), (3, 4, 5)])
    faces = (one[None] + 6 * np.arange(len(lines))[:, None, None]).reshape(-1, 3)
    return verts, faces


def legend(sc, found, width, names):
    """A strip under the views: the colour of each check found and its name, in the user's language."""
    for o in list(sc.objects):
        o.hide_render = True
    row = max(28, width // 24)
    rows = (len(found) + 1) // 2
    height = rows * row + row // 2
    made = []
    for k, check in enumerate(found):
        x = (k % 2) * width / 2 + row * 0.6
        y = height - row * 0.75 - (k // 2) * row
        me = bpy.data.meshes.new("swatch")
        h = row * 0.3
        me.from_pydata([(x - h, y - h, 0), (x + h, y - h, 0), (x + h, y + h, 0), (x - h, y + h, 0)], [], [(0, 1, 2, 3)])
        sw = bpy.data.objects.new("swatch", me)
        sw.color = (*COLORS.get(check, (1, 0, 0)), 1.0)
        cu = bpy.data.curves.new("name", "FONT")
        cu.body, cu.size = names.get(check, check), row * 0.42
        tx = bpy.data.objects.new("name", cu)
        tx.location = (x + row * 0.55, y - row * 0.15, 0)
        tx.color = (0.95, 0.95, 0.95, 1.0)
        made += [sw, tx]
    for o in made:
        sc.collection.objects.link(o)
    cam = bpy.data.objects.new("flat", bpy.data.cameras.new("flat"))
    sc.collection.objects.link(cam)
    cam.data.type, cam.data.ortho_scale = "ORTHO", width
    cam.location, cam.rotation_euler = (width / 2, height / 2, 10), (0, 0, 0)
    sc.camera = cam
    sc.render.resolution_x, sc.render.resolution_y = width, height
    sc.display.shading.color_type, sc.display.shading.light = "OBJECT", "FLAT"
    bpy.context.view_layer.update()
    f = os.path.join(bpy.app.tempdir or os.path.dirname(os.path.abspath(".")), "mesh-legend.png")
    sc.render.filepath = f
    bpy.ops.render.render(write_still=True)
    im = bpy.data.images.load(f)
    px = np.empty(width * height * 4, np.float32)
    im.pixels.foreach_get(px)
    bpy.data.images.remove(im)
    os.remove(f)
    return px.reshape(height, width, 4)


def pictures(job, M, marks):
    """Four views; faces of each finding in its colour, its edges as thin tubes, every finding ringed; under them what each colour means.
    Only when something was found."""
    if not marks or not job.set.shots:
        return None
    for o in list(bpy.context.scene.objects):
        o.hide_render = True
    me = bpy.data.meshes.new("look")
    me.from_pydata(M.P.tolist(), [], M.T.tolist())
    col = np.tile(np.array([0.72, 0.73, 0.76, 1.0]), (M.nT, 1))
    rank = list(COLORS)  # the first of them wins where two findings share a face
    for check, faces in sorted(marks["faces"], key=lambda m: -rank.index(m[0]) if m[0] in rank else 0):
        if len(faces):
            col[np.asarray(faces, int)] = (*COLORS.get(check, (1, 0, 0)), 1.0)
    attr = me.color_attributes.new("c", "FLOAT_COLOR", "CORNER")
    attr.data.foreach_set("color", np.repeat(col, 3, axis=0).ravel().astype(np.float32))
    me.color_attributes.active_color = attr
    ob = bpy.data.objects.new("look", me)
    bpy.context.scene.collection.objects.link(ob)
    size = max(128, int(job.set.picture) // 2)
    if marks["lines"]:
        r = 2.4 * M.size * 1.08 / size  # a tube about five points wide on the picture
        V, F, C = [], [], []
        for check, lines in marks["lines"]:
            v, f = tubes(lines, r)
            F.append(f + sum(len(x) for x in V))
            V.append(v)
            C.append(np.tile((*COLORS.get(check, (1, 0, 0)), 1.0), (len(f), 1)))
        lm = bpy.data.meshes.new("lines")
        lm.from_pydata(np.concatenate(V).tolist(), [], np.concatenate(F).tolist())
        la = lm.color_attributes.new("c", "FLOAT_COLOR", "CORNER")
        la.data.foreach_set("color", np.repeat(np.concatenate(C), 3, axis=0).ravel().astype(np.float32))
        lm.color_attributes.active_color = la
        bpy.context.scene.collection.objects.link(bpy.data.objects.new("lines", lm))
    if M.body is not None:
        bm = bpy.data.meshes.new("body")
        bm.from_pydata(M.body[0].tolist(), [], M.body[1].tolist())
        bc = bm.color_attributes.new("c", "FLOAT_COLOR", "CORNER")
        bc.data.foreach_set("color", np.tile(np.array([0.42, 0.38, 0.36, 1.0], np.float32), len(bm.loops)))
        bm.color_attributes.active_color = bc
        bpy.context.scene.collection.objects.link(bpy.data.objects.new("body", bm))
    sc = bpy.context.scene
    sc.render.engine = "BLENDER_WORKBENCH"
    sc.display.shading.light = "STUDIO"
    sc.display.shading.color_type = "VERTEX"
    sc.display.shading.show_backface_culling = False
    sc.render.resolution_x = sc.render.resolution_y = size
    sc.render.film_transparent = False
    sc.world = bpy.data.worlds.new("plain")
    sc.world.color = (0.36, 0.37, 0.4)
    sc.view_settings.view_transform = "Standard"
    cam = bpy.data.objects.new("cam", bpy.data.cameras.new("cam"))
    sc.collection.objects.link(cam)
    sc.camera, cam.data.type = cam, "ORTHO"
    mid = (M.lo + M.hi) / 2
    cam.data.ortho_scale = M.size * 1.08
    tiles = []
    for v in VIEWS:
        d = np.array(v) / np.linalg.norm(v)
        cam.location = Vector(mid + d * M.size * 3)
        cam.rotation_euler = Vector(-d).to_track_quat("-Z", "Y").to_euler()
        cam.data.clip_end = M.size * 10
        bpy.context.view_layer.update()
        px = render(sc, size)
        right, up = np.array(cam.matrix_world.col[0][:3]), np.array(cam.matrix_world.col[1][:3])
        for check, at, alts in sorted(marks["rings"], key=lambda m: -rank.index(m[0]) if m[0] in rank else 0):
            at = next((p for p in [at, *alts] if p is not None and escapes(M, p + d * M.size * 0.03, M.size * 1e-4, [Vector(d)], M.all) is not None), None)
            if at is None:
                continue
            x = ((at - mid) @ right / cam.data.ortho_scale + 0.5) * size
            y = ((at - mid) @ up / cam.data.ortho_scale + 0.5) * size
            ring(px, x, y, size * 0.05, COLORS.get(check, (1, 0, 0)))
        tiles.append(px)
    sheet = np.vstack([np.hstack(tiles[2:]), np.hstack(tiles[:2])])
    found = [c for c in COLORS if any(m[0] == c for m in marks["rings"])]
    if found:
        sheet = np.vstack([legend(sc, found, size * 2, words(job)), sheet])  # rows go from the bottom: the strip lies under the views
    im = bpy.data.images.new("faults", sheet.shape[1], sheet.shape[0])
    im.pixels.foreach_set(sheet.astype(np.float32).ravel())
    path = job.image("faults.png")
    im.filepath_raw, im.file_format = path, "PNG"
    im.save()
    return "faults.png"


def render(sc, size):
    f = os.path.join(bpy.app.tempdir or os.path.dirname(os.path.abspath(".")), "mesh-shot.png")
    sc.render.filepath = f
    bpy.ops.render.render(write_still=True)
    im = bpy.data.images.load(f)
    px = np.empty(size * size * 4, np.float32)
    im.pixels.foreach_get(px)
    bpy.data.images.remove(im)
    os.remove(f)
    return px.reshape(size, size, 4)


def ring(px, x, y, r, color):
    """A ring drawn into the pixels (rows go from the bottom)."""
    h, w = px.shape[:2]
    yy, xx = np.ogrid[:h, :w]
    d = np.sqrt((xx - x) ** 2 + (yy - y) ** 2)
    m = (d > r) & (d < r + 3)
    px[m] = (*color, 1.0)


# ---------- the run ----------

def run(job):
    glb = {}  # what was made of a .blend, for as long as it is looked at
    try:
        check(job, glb)
    finally:
        for f in glb.values():
            if os.path.exists(f):
                os.remove(f)


def check(job, glb):
    model = job.files.model[0]
    try:
        readable(job, glb)
        model = glb.get(model, model)
        came = load(model)
    except Exception as e:
        for c in CHECKS:
            job.unchecked(c, "no-open")
        job.fact("error", why=str(e)[:300])
        return
    skip = [re.compile(x) for x in job.set.skip]
    shapes = {b.custom_shape for o in came if o.type == "ARMATURE" for b in o.pose.bones if b.custom_shape}  # shapes an importer gives bones
    meshes = [o for o in came if o.type == "MESH" and o.data.polygons and o not in shapes]
    left = [o for o in meshes if any(r.search(o.name) for r in skip)]
    meshes = [o for o in meshes if o not in left]
    if left:
        job.fact("skipped", len(left), names=", ".join(o.name for o in left[:6]))
    body = None
    if job.files.get("body"):
        body = [o for o in load(glb.get(job.files.body[0], job.files.body[0])) if o.type == "MESH"]
    M = measure(job, meshes, body) if meshes else None
    if M is None:
        for c in CHECKS:
            job.unchecked(c, "no-mesh")
        return
    place = placer(M, job)
    marks = {"faces": [], "rings": [], "lines": []}

    def put(check, at, faces, lines=None, paint=True, **o):
        if not job.on(check):
            return
        if at is not None:
            o["where"] = {"point": out_point(at), **({"faces": [int(x) for x in list(faces)[:200]]} if len(faces) else {})}
            o["place"] = place(at)
            o["shot"] = "faults.png" if job.set.shots else None
            alts = np.asarray(lines, float).reshape(-1, 2, 3).mean(1) if lines is not None and len(lines) else np.zeros((0, 3))
            alts = alts[np.argsort(((alts - np.asarray(at)) ** 2).sum(1))][:: max(1, len(alts) // 12)][:12]  # other points of its line, for a view the first does not see
            marks["rings"].append((check, np.asarray(at), alts))
        if lines is not None and len(lines):
            marks["lines"].append((check, np.asarray(lines, float).reshape(-1, 2, 3)))
        elif paint:
            marks["faces"].append((check, list(faces)))
        job.find(check, **{k: v for k, v in o.items() if v is not None})

    w, h, d = (M.hi - M.lo)[[0, 2, 1]]
    job.fact("tris", M.nT)
    job.fact("size", w=round(float(w), 3), h=round(float(h), 3), d=round(float(d), 3))
    pieces = len(np.unique(M.piece[M.piece >= 0]))
    job.fact("pieces", pieces)
    if job.on("flipped") or job.on("zfight") or job.on("holes") or job.on("crossing") or job.on("selfcross"):
        sides(M, int(job.set.rays))
        if len(M.DV) < job.set.rays:
            job.fact("rays", len(M.DV), want=int(job.set.rays))
    if job.on("flipped"):
        check_flipped(job, M, put)
    if job.on("normals"):
        check_normals(job, M, put)
    if job.on("winding"):
        check_edges(job, M, put, "winding", M.twisted)
    if job.on("manifold"):
        check_edges(job, M, put, "manifold", M.many)
        check_fans(job, M, put)
    if job.on("degenerate"):
        check_degenerate(job, M, put)
    rims = loops(M) if (job.on("holes") or job.on("seams")) else []
    if job.on("holes"):
        check_holes(job, M, put, rims)
    if job.on("seams"):
        check_seams(job, M, put, rims)
    if job.on("zfight"):
        check_zfight(job, M, put)
    if job.on("crossing") or job.on("selfcross"):
        check_crossing(job, M, put)
    if job.on("loose"):
        check_loose(job, M, put)
    arms, sk = skins([o for o in came if o.type == "ARMATURE"] + meshes)
    if job.on("weights") or job.on("far"):
        check_weights(job, M, put, sk, gltf_unweighted(model, skip) if model.lower().endswith(".glb") else None)
    if job.on("bones"):
        check_bones(job, M, put, arms, model)
    if arms:
        job.fact("skeleton", len(arms[0].data.bones))
    if job.on("budget"):
        check_budget(job, M, put, arms)
    pictures(job, M, marks if marks["rings"] else None)
