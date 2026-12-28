# Runs somebody's script in the Blender that is up already.
import contextlib
import io
import os
import runpy
import sys
import traceback


def there(folder):
    """The files in a folder, each with the moment it was written: one that is saved again is made too."""
    return {e.name: e.stat().st_mtime_ns for e in os.scandir(folder) if e.is_file()}


def run(job):
    script = os.path.abspath(job.files.script[0])
    folder, argv, had = os.path.dirname(script), sys.argv, there(job.out)
    said, why, leave = io.StringIO(), "", os._exit

    def ends(code=0):
        raise SystemExit(code)
    os._exit = ends  # it would take the whole of Blender with it
    sys.argv = ["blender", "--", *job.set.args, *job.files.data]
    sys.path.insert(0, folder)
    try:
        with contextlib.redirect_stdout(said), contextlib.redirect_stderr(said):
            runpy.run_path(script, run_name="__main__")
    except SystemExit as e:
        if e.code not in (None, 0):
            why = f"exit {e.code}"
    except BaseException:
        why = traceback.format_exc().strip()[-3000:]
    finally:
        os._exit, sys.argv = leave, argv
        sys.path.remove(folder)
        inside = folder.replace("\\", "/").lower() + "/"
        for name in [n for n, m in sys.modules.items() if (getattr(m, "__file__", None) or "").replace("\\", "/").lower().startswith(inside)]:
            del sys.modules[name]  # the next run reads them as they are then
    if why:
        job.find("ended", vars={"why": why})
    text = said.getvalue().strip()
    if text and job.set.said:
        job.fact("printed", text=text[-int(job.set.said):])
    made = sorted(n for n, at in there(job.out).items() if had.get(n) != at and not n.startswith("."))
    for n in made:
        (job.image if n.lower().endswith((".png", ".jpg", ".jpeg")) else job.file)(n)
    if made:
        job.fact("made", names=", ".join(made))
