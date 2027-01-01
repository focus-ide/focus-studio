"""lay.json, the list of materials and the pictures, read and held against each other: what cannot be is told at once, a word that nobody knows too."""
import json
import os

import numpy as np

from pictures import covers, height, known, lum, read, resized, stuffs_in, tile

HOW = {"on": str, "along": (str, list), "turn": (int, float), "flip": bool, "middle": bool, "shift": list, "wide": (int, float), "mix": list, "colour": str, "height": str, "tint": list, "vary": (int, float),
       "depth": (int, float), "shine": list, "metal": (int, float), "hollows": (int, float), "clear": (int, float), "glow": (int, float, list), "cut": bool}
WHERE = {"up", "edges", "hollows", "towards", "mask", "ragged", "border"}
USUAL = {"turn": 0, "flip": True, "mix": [], "colour": "picture", "height": "dark", "vary": 0.04, "depth": 0.15, "shine": [0.08, 0.16], "metal": 0, "hollows": 0.3, "clear": 0, "glow": 0, "cut": False}
WORDS = {"colour": ("picture", "flat"), "height": ("dark", "light", "none"), "along": ("strip", "map", "any")}
stem = lambda f: os.path.splitext(os.path.basename(f))[0]


def load(path):
    with open(path, encoding="utf-8-sig") as f:
        return json.load(f)


class Stuff:
    """A picture of a material, or none for one even colour. wide: millimetres of the thing on one tile; count: threads or rings across it, 0: not known; clear: it has places without anything."""
    def __init__(self, path, known, tiled, relief, once):
        self.once, self.edge, self.none = once or bool(known.get("once")), bool(tiled.get("edge")), path is None
        self.loops = (False, False) if self.once else (not self.edge, True)         # does it go on at its other side: upwards, to the right
        a, self.k = np.full((8, 8, 4), (0.5, 0.5, 0.5, 1), np.float32) if self.none else read(path, True), tiled.get("cut", 1.0)
        if not tiled and not self.once and not self.none:
            whole = a.shape[1]
            a = tile(a)[0]
            self.k = a.shape[1] / whole
        h = read(relief)[..., 0] if relief else np.full(a.shape[:2], 0.5, np.float32) if self.none else height(a)
        self.a = np.dstack([a, h if h.shape == a.shape[:2] else resized(h, a.shape[:2])])
        self.clear = float(a[..., 3].min()) < 0.5
        self.mean = np.average(a[..., :3].reshape(-1, 3), axis=0, weights=a[..., 3].ravel() + 1e-6)
        self.wide, self.count, self.sizes = float(known.get("wide") or tiled.get("wide", 0) / self.k) * self.k, float(known["count"] or 0) * self.k if "count" in known else float(tiled.get("count") or 0), {}
        self.middle = tiled.get("middle") or [0.5 / self.k] * 2

    def at(self, dense, wide):
        """In twice the points of the map, holding nothing finer than its points: colour, how solid, height."""
        n, kept = tuple(max(4, round(2 * dense * wide * s / self.a.shape[1])) for s in self.a.shape[:2]), 0.5
        if n[1] > self.a.shape[1]:
            n, kept = self.a.shape[:2], 1
        if n not in self.sizes:
            self.sizes[n] = resized(self.a, n, kept, round=self.loops)
        return self.sizes[n]


class Plan:
    def __init__(self, job):
        p = load(job.files.plan[0])
        if not isinstance(p, dict) or not isinstance(p.get("parts"), dict) or set(p) - {"parts", "over", "places"}:
            raise ValueError('lay.json is { "parts": { "<part>": { "on": "<material>", … } }, "over": [ { "parts": […], "on": …, "where": {…} } ], "places": [ { "part", "on", "at", "wide" } ] }')
        self.covers = covers(p)
        self.files, self.stuffs = {stem(f): f for f in job.files.get("picture") or []}, {}
        beside = {os.path.join(os.path.dirname(f), "swatch.json") for f in self.files.values()}
        self.known, self.tiles = stuffs_in([f for f in [*sorted(beside), *(job.files.get("list") or [])] if os.path.exists(f)])
        self.ways = {n: x["axis"] for n, x in (load(job.files.along[0]) if job.files.get("along") else {}).items() if isinstance(x, dict) and x.get("axis")}
        self.parts = {n: self.how(x, f'parts, "{n}"') for n, x in p["parts"].items()}
        self.over = []
        for i, x in enumerate(p.get("over") or []):
            x, place = dict(x), f"over, {i + 1}"
            parts, where = x.pop("parts", None), x.pop("where", {})
            if not isinstance(parts, list) or not isinstance(where, dict) or set(where) - WHERE:
                raise ValueError(f'{place}: it needs "parts", a list, and in "where" there may be only {", ".join(sorted(WHERE))}')
            if "mask" in where and where["mask"] not in self.files:
                raise ValueError(f'{place}: there is no picture "{where["mask"]}" for its mask')
            how = self.how(x, place)
            if self.stuffs[x["on"]].edge and not where.get("border") and "up" not in where:
                raise ValueError(f'{place}: "{x["on"]}" is the picture of an edge: "where" has to say the line, "up": [from, to] in millimetres or "border": true')
            if where.get("ragged"):
                where = {**where, "ragged": x["on"] if where["ragged"] is True else where["ragged"]}
                self.stuff(where["ragged"])
            self.over.append((parts, where, how))
        self.places = []
        for i, x in enumerate(p.get("places") or []):
            x, place = dict(x), f"places, {i + 1}"
            part, at = x.pop("part", None), x.pop("at", None)
            if not part or not isinstance(at, list) or len(at) != 3 or "wide" not in x:
                raise ValueError(f'{place}: it needs "part", "on", "at" [x, y, z] in millimetres and "wide"')
            self.places.append((part, at, self.how(x, place, True)))

    def how(self, x, place, once=False):
        if not isinstance(x, dict) or "on" not in x:
            raise ValueError(f'{place}: it needs "on", the name of a picture')
        for k, v in x.items():
            if k not in HOW:
                raise ValueError(f'{place}: there is no "{k}"; there are {", ".join(HOW)}')
            if not isinstance(v, HOW[k]) or (isinstance(v, str) and k in WORDS and v not in WORDS[k]):
                raise ValueError(f'{place}: "{k}" cannot be {json.dumps(v)}' + (f'; the words are {", ".join(WORDS[k])}' if k in WORDS else ""))
        s, about = self.stuff(x["on"], once), known(self.known, x["on"])
        out = {**USUAL, "middle": x["on"].endswith("_end"), **{k: v for k, v in about.items() if k in ("depth", "shine", "metal", "height", "clear", "tint")}, **x}
        for id in out["mix"]:
            self.stuff(id)
        if s.none:
            out.update(colour="flat", height="none")
        if out["colour"] == "flat" and "tint" not in out:
            raise ValueError(f'{place}: an even colour needs "tint", [r, g, b]')
        if not x.get("wide") and not s.wide and not s.none:
            raise ValueError(f'{place}: how many millimetres of the thing lie across the picture "{x["on"]}"? Give the swatch.json that belongs to it as list, or "wide" here')
        out["wide"] = float(x["wide"]) * s.k if x.get("wide") else s.wide or 100.0
        return out

    def along(self, part, how):
        """Its own way, else that of along.json for the part or the one it belongs to."""
        own = self.ways.get(part) or self.ways.get(part.split("__")[0])
        return {"along": own, **how} if own else how

    def stuff(self, id, once=False):
        if id not in self.stuffs:
            even = known(self.known, id).get("picture") is False
            if id not in self.files and not even:
                raise ValueError(f'there is no picture "{id}"; there are {", ".join(sorted(self.files)) or "none"}')
            self.stuffs[id] = Stuff(self.files.get(id), known(self.known, id), self.tiles.get(id, {}), self.files.get(f"{id}_height"), once)
        return self.stuffs[id]

    def mask(self, id):
        return lum(read(self.files[id]))
