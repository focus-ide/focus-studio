# What the code of a tool is handed in Blender; the same as job.js. A tool only measures: what a found thing means the settings say, its words are in texts.json.
import os


class Bag(dict):
    """job.files.model is job.files["model"]."""
    __getattr__ = dict.__getitem__


class Job:
    def __init__(self, m):
        self.files, self.set = Bag(m["files"]), Bag(m["settings"]["set"])
        self.out, self.dir, self.lib, self.views, self.lang = m["out"], m["dir"], m["lib"], m["views"], m["lang"]
        self.checks = m["settings"]["checks"]
        self.got = {"found": [], "unchecked": [], "facts": [], "files": [], "images": [], "seen": {}}

    def check(self, id):
        if id not in self.checks:
            raise KeyError(f'the tool has no check "{id}" in its tool.json')
        return self.checks[id]

    def on(self, id):
        """Is this check wanted at all? One that is off costs nothing: ask before the work, not after."""
        return self.check(id)["on"]

    def asked(self, id):
        """Did somebody name this check, or is it on by itself or by a preset? See job.js."""
        return bool(self.check(id).get("asked"))

    def of(self, id):
        """The numbers of a check as they are set: job.of("holes").least"""
        return Bag(self.check(id)["set"])

    def find(self, id, **o):
        """say, vars, measured, limit, unit, n, where, place, shot, key, worse, as_ (as is a word of Python). Of each see job.js."""
        if self.on(id):
            self.got["found"].append({"check": id, **{k.rstrip("_"): v for k, v in o.items()}})

    def unchecked(self, id, why):
        if self.on(id):
            self.got["unchecked"].append({"check": id, "why": why})

    def seen(self, id, done, of):
        self.check(id)
        self.got["seen"][id] = {"done": done, "of": of}

    def fact(self, key, value=None, unit=None, **vars):
        self.got["facts"].append({"key": key, **({"value": value} if value is not None else {}), **({"unit": unit} if unit else {}), **({"vars": vars} if vars else {})})

    def file(self, name, data=None):
        """A file of the answer: its path; with data it is written."""
        return self._put("files", name, data)

    def image(self, name, data=None):
        return self._put("images", name, data)

    def _put(self, sort, name, data):
        if "/" in name or "\\" in name:
            raise ValueError(f'"{name}": a file of the answer lies in its folder itself')
        if name not in self.got[sort]:
            self.got[sort].append(name)
        path = os.path.join(self.out, name)
        if data is not None:
            with open(path, "wb") as f:
                f.write(data.encode("utf8") if isinstance(data, str) else data)
        return path
