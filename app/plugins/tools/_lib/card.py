"""The graphics card, for one Blender at a time: where two work on it, its driver can take one of them down when that one lets go of the card. The system itself lets go for whoever ends or dies."""
import os
import tempfile
import time

WAIT = 40       # seconds; after that the processor does it: slower, but it goes on
held = None


def take():
    """Is the card ours now? Not where Focus has said to do without it."""
    global held
    if os.environ.get("FOCUS_CALM"):
        return False
    if held:
        return True
    try:
        f = open(os.path.join(tempfile.gettempdir(), "focus-graphics-card.lock"), "a+b")
    except OSError:
        return True             # no place for a lock: as it would be without one
    until = time.monotonic() + WAIT
    while True:
        try:
            lock(f, True)
            held = f
            return True
        except OSError:
            if time.monotonic() > until:
                f.close()
                return False
            time.sleep(0.2)


def let_go():
    global held
    if held:
        try:
            lock(held, False)
        except OSError:
            pass
        held.close()
        held = None


def guard():
    """Whatever is rendered or baked with Cycles from now on, by a tool or by somebody's script: from the moment Cycles goes to the card until it has left it again nobody else is on it. Where it cannot be had the processor does the work."""
    from cycles import engine
    if hasattr(engine.create, "guarded"):
        return
    create, free, sent = engine.create, engine.free, {}

    def begins(e, data, *a, **k):
        on = [s for s in data.scenes if s.cycles.device == "GPU"]
        if on and not take():
            for s in on:
                s.cycles.device = "CPU"
            sent[id(e)] = [s.name for s in on]
        elif on:
            sent[id(e)] = None
        create(e, data, *a, **k)

    def ends(e):
        free(e)
        if id(e) not in sent:
            return
        names = sent.pop(id(e))
        if names is None:
            if None not in sent.values():
                let_go()
            return
        import bpy
        for s in bpy.data.scenes:
            if s.name in names:
                s.cycles.device = "GPU"
    begins.guarded = True
    engine.create, engine.free = begins, ends


def lock(f, on):
    if os.name == "nt":
        import msvcrt
        f.seek(0)
        msvcrt.locking(f.fileno(), msvcrt.LK_NBLCK if on else msvcrt.LK_UNLCK, 1)
    else:
        import fcntl
        fcntl.flock(f, fcntl.LOCK_EX | fcntl.LOCK_NB if on else fcntl.LOCK_UN)
