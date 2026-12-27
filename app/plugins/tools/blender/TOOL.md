# blender: your script in a Blender that is up already

**When.** Your own work in Blender that no other tool does: building a model by a script, converting a file, a render of your own. Not for reading a model
(`measure`), for pictures of one (`photo`), for checking a mesh (`mesh`) or for LODs (`lods`).

**What to give.** The script, a .py; after it the files it works with. `set: { args: ["500"] }`: words for the script. It finds both after `--`:

```python
import bpy, sys
args = sys.argv[sys.argv.index("--") + 1:]
```

**How it runs.** In an empty file, as `blender -b --factory-startup` would open it: nothing of the run before is left, nothing of the user's own Blender is touched. The current folder is the
folder of the answer: what the script saves there by a plain name (`bpy.ops.wm.save_as_mainfile(filepath=os.path.abspath("part.blend"))`) comes back in the answer.

**The answer.** `clean`: it came to its end. `fault`: an error, with its place, or an exit code other than 0. What it printed stands under "measured", the end of it.

**Not to do.** Do not call `bpy.ops.wm.quit_blender()`: the call fails and Blender has to start again. Do not start blender.exe from a console for each step: this one is up, a start of your
own takes seconds each time and memory beside it.
