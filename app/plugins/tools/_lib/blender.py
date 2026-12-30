# The Blender that Focus keeps running (main/tools/envBlender.ts): one order a line comes in, each is worked at in a fresh, empty file; the answer goes into a
# file, a line says that it is there. So a hundred calls cost one start.
import importlib.util
import json
import os
import sys
import traceback

import bpy

LIB = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, LIB)
sys.dont_write_bytecode = True
import card  # noqa: E402
from job import Job  # noqa: E402


def say(o):
    sys.__stdout__.write("\n@@focus " + json.dumps(o) + "\n")
    sys.__stdout__.flush()


class Kit:
    """For those who make the samples: a folder, and how to put a file there."""
    def __init__(self, dir):
        self.dir = dir

    def file(self, name, data=None):
        path = os.path.join(self.dir, name)
        if data is not None:
            with open(path, "wb") as f:
                f.write(data.encode("utf8") if isinstance(data, str) else data)
        return path


def answer(m):
    # what an earlier order left behind: its modules and its place; a tool that is being written is read anew each time
    for name in [n for n, x in sys.modules.items() if (getattr(x, "__file__", None) or "").replace("\\", "/").startswith(m["dir"].replace("\\", "/") + "/")]:
        del sys.modules[name]
    os.environ["FOCUS_CALM"] = "1" if m.get("calm") else ""  # the graphics card took Blender down before: without it
    os.chdir(m["out"])
    bpy.ops.wm.read_factory_settings(use_empty=True)
    card.guard()
    sys.path.insert(0, m["dir"])
    try:
        spec = importlib.util.spec_from_file_location("focus_tool", os.path.join(m["dir"], m["code"]))
        tool = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(tool)
        if m["op"] == "samples":
            return [{k: v for k, v in x.items() if k != "make"} for x in tool.SAMPLES]
        if m["op"] == "make":
            return {"files": next(x for x in tool.SAMPLES if x["name"] == m["name"])["make"](Kit(m["out"]))}
        job = Job(m)
        tool.run(job)
        return job.got
    finally:
        if card.held:       # a picture kept ready for the next one still sits on it
            bpy.ops.wm.read_factory_settings(use_empty=True)
        sys.path.remove(m["dir"])
        os.chdir(LIB)  # a folder somebody stands in cannot be deleted


say({"up": bpy.app.version_string})
for line in sys.stdin.buffer:
    if not line.strip():
        continue
    m = json.loads(line)
    try:
        r = {"ok": answer(m)}
    except BaseException:
        r = {"error": traceback.format_exc()[-6000:]}
    with open(m["answer"], "w", encoding="utf8") as f:
        json.dump(r, f, ensure_ascii=False, default=float)
    say({"done": m["id"]})
