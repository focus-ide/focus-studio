"""A .glb opened as it lies in its file: pictures are taken out and hung on, all else stays byte for byte as it was."""
import json
import os
import struct

import bpy

from glb.main import bring, save


def as_glb(job, path):
    """The model as a .glb; what was made for it is another file than path, and whoever asked takes it away. What was in Blender is gone."""
    ext = os.path.splitext(path)[1].lower()
    if ext == ".glb":
        return path
    to = os.path.join(job.out, ".light.glb")
    if ext == ".gltf":
        bring(path)
        bpy.ops.export_scene.gltf(filepath=to, export_format="GLB")
    else:
        save(path, to)
    bpy.ops.wm.read_factory_settings(use_empty=True)
    return to


class Glb:
    def __init__(self, path):
        with open(path, "rb") as f:
            b = f.read()
        size = struct.unpack_from("<I", b, 12)[0]
        self.j, rest = json.loads(b[20:20 + size]), b[20 + size:]
        self.data = bytearray(rest[8:8 + struct.unpack_from("<I", rest)[0]]) if rest else bytearray()

    def materials(self):
        """All of them; a piece without one gets one."""
        mats, bare = self.j.setdefault("materials", []), None
        for mesh in self.j.get("meshes", []):
            for p in mesh["primitives"]:
                if "material" not in p:
                    if bare is None:
                        mats.append({"name": "material"})
                        bare = len(mats) - 1
                    p["material"] = bare
        return mats

    def picture(self, name, data):
        """A .png hung in; comes back: how a material names it."""
        j = self.j
        self.data += b"\0" * (-len(self.data) % 4)
        j.setdefault("bufferViews", []).append({"buffer": 0, "byteOffset": len(self.data), "byteLength": len(data)})
        self.data += data
        j.setdefault("images", []).append({"name": name, "mimeType": "image/png", "bufferView": len(j["bufferViews"]) - 1})
        j.setdefault("textures", []).append({"source": len(j["images"]) - 1})
        return {"index": len(j["textures"]) - 1}

    def bytes_of(self, texture):
        """The file of a picture that lies inside, None: it lies elsewhere."""
        image = self.j["images"][self.j["textures"][texture["index"]].get("source", 0)]
        if "bufferView" not in image:
            return None
        v = self.j["bufferViews"][image["bufferView"]]
        return bytes(self.data[v.get("byteOffset", 0):v.get("byteOffset", 0) + v["byteLength"]])

    def bare(self):
        """Without any picture, their bytes too."""
        j = self.j
        gone = {i["bufferView"] for i in j.pop("images", []) if "bufferView" in i}
        j.pop("textures", None), j.pop("samplers", None)
        data, views, now = bytearray(), [], {}
        for k, v in enumerate(j.get("bufferViews", [])):
            if k not in gone:
                data += b"\0" * (-len(data) % 4)
                at, now[k] = v.get("byteOffset", 0), len(views)
                views.append({**v, "byteOffset": len(data)})
                data += self.data[at:at + v["byteLength"]]
        for a in j.get("accessors", []):
            sparse = a.get("sparse", {})
            for x in (a, sparse.get("indices", {}), sparse.get("values", {})):
                if "bufferView" in x:
                    x["bufferView"] = now[x["bufferView"]]
        self.data, j["bufferViews"] = data, views

    def save(self, to):
        j, data = self.j, self.data
        if not j.get("buffers"):
            j["buffers"] = [{}]
        j["buffers"][0]["byteLength"] = len(data)
        data = bytes(data) + b"\0" * (-len(data) % 4)
        text = json.dumps(j, separators=(",", ":"), ensure_ascii=False).encode()
        text += b" " * (-len(text) % 4)
        with open(to, "wb") as f:
            f.write(struct.pack("<4sII", b"glTF", 2, 28 + len(text) + len(data)) + struct.pack("<I4s", len(text), b"JSON") + text + struct.pack("<I4s", len(data), b"BIN\0") + data)
