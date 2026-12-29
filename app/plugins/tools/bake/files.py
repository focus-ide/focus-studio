"""Pictures and the .glb: the light model comes back byte for byte as it was, with the new map hung on."""
import json
import os
import struct
import zlib

import bpy
import numpy as np

from glb.main import bring, save


def png(a, bits=8):
    """0..1, the first line is the lowest one. In eight bits a smooth slope would come out in steps that gloss shows: a grain finer than a step hides them, always the same."""
    a = np.clip(a[::-1], 0, 1)
    top = (1 << bits) - 1
    grain = np.random.default_rng(7).random(a.shape, np.float32) if bits == 8 and a.shape[2] == 3 else 0.5
    flat = np.abs(a * top - np.round(a * top)) < 1e-3
    a = np.where(flat, np.round(a * top), np.floor(a * top + grain)).clip(0, top).astype(">u2" if bits == 16 else np.uint8)
    h, w, c = a.shape
    lines = np.hstack([np.zeros((h, 1), np.uint8), a.reshape(h, -1).view(np.uint8).reshape(h, -1)])
    part = lambda kind, data: struct.pack(">I", len(data)) + kind + data + struct.pack(">I", zlib.crc32(kind + data))
    return b"\x89PNG\r\n\x1a\n" + part(b"IHDR", struct.pack(">IIBBBBB", w, h, bits, {1: 0, 3: 2}[c], 0, 0, 0)) + part(b"IDAT", zlib.compress(lines.tobytes(), 6)) + part(b"IEND", b"")


def light_glb(job):
    path = job.files.model[0]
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


def with_normals(path, to, pictures):
    """pictures: by the name of a material, None: one for all."""
    with open(path, "rb") as f:
        b = f.read()
    size = struct.unpack_from("<I", b, 12)[0]
    j, rest = json.loads(b[20:20 + size]), b[20 + size:]
    data = bytearray(rest[8:8 + struct.unpack_from("<I", rest)[0]]) if rest else bytearray()
    at = {}
    for k, picture in pictures.items():
        data += b"\0" * (-len(data) % 4)
        j.setdefault("bufferViews", []).append({"buffer": 0, "byteOffset": len(data), "byteLength": len(picture)})
        data += picture
        j.setdefault("images", []).append({"name": f"{k + '_' if k else ''}Normal", "mimeType": "image/png", "bufferView": len(j["bufferViews"]) - 1})
        j.setdefault("textures", []).append({"source": len(j["images"]) - 1})
        at[k] = len(j["textures"]) - 1
    mats, bare = j.setdefault("materials", []), None
    for mesh in j.get("meshes", []):
        for p in mesh["primitives"]:
            if "material" not in p:
                if bare is None:
                    mats.append({"name": "material"})
                    bare = len(mats) - 1
                p["material"] = bare
    for m in mats:
        k = None if None in at else m.get("name", "")
        if k in at:
            m["normalTexture"] = {"index": at[k]}
    if not j.get("buffers"):
        j["buffers"] = [{}]
    j["buffers"][0]["byteLength"] = len(data)
    data += b"\0" * (-len(data) % 4)
    text = json.dumps(j, separators=(",", ":"), ensure_ascii=False).encode()
    text += b" " * (-len(text) % 4)
    with open(to, "wb") as f:
        f.write(struct.pack("<4sII", b"glTF", 2, 28 + len(text) + len(data)) + struct.pack("<I4s", len(text), b"JSON") + text + struct.pack("<I4s", len(data), b"BIN\0") + data)
