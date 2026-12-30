"""seen.json, from where the one who uses a thing sees it (as seen.js reads it), for the tools in Blender: millimetres, Y up."""
import json

import numpy as np

HALF, HIGH = np.tan(np.radians(30)), 1080          # a picture 1080 points high that shows 60 degrees


def points_a_mm(path, points):
    """How many points of the picture a millimetre of the thing takes where it is nearest to the eye. points: of the thing, mm, Blender's axes."""
    with open(path, encoding="utf-8-sig") as f:
        s = json.load(f)
    eye = s.get("eye") if isinstance(s, dict) else None
    if not isinstance(eye, list) or len(eye) != 3 or not all(isinstance(v, (int, float)) for v in eye):
        raise ValueError('seen.json is { "eye": [x, y, z], "look": [x, y, z] }: places in millimetres, y up')
    far = float(np.linalg.norm(points - [eye[0], -eye[2], eye[1]], axis=1).min())
    return HIGH / 2 / HALF / max(far, 1.0)
