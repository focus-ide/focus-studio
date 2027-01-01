SAMPLES = [
    {"name": "a script that makes a cube", "make": lambda kit: [kit.file("ok.py", "import bpy, os\nbpy.ops.mesh.primitive_cube_add()\nbpy.ops.wm.save_as_mainfile(filepath=os.path.abspath('cube.blend'))\nprint('made')\n")],
     "expect": {"verdict": "clean", "finds": {}}},
    {"name": "an error in it", "make": lambda kit: [kit.file("bad.py", "import bpy\nprint('begun')\nraise ValueError('no such thing')\n")], "expect": {"verdict": "fault", "finds": {"ended": 1}}},
    {"name": "it ends the process itself", "make": lambda kit: [kit.file("ends.py", "import os, sys\nassert sys.argv[sys.argv.index('--') + 1:] == ['7']\nos._exit(0)\n")], "set": {"args": ["7"]}, "expect": {"verdict": "clean", "finds": {}}},
    {"name": "an exit code", "make": lambda kit: [kit.file("code.py", "import sys\nsys.exit(3)\n")], "expect": {"verdict": "fault", "finds": {"ended": 1}}},
]
