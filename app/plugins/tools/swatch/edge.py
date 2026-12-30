"""The picture of an edge: the stuff below, above it an even ground that is not the stuff. It goes on only to the sides; the ground becomes clear."""
import numpy as np

from pictures import joined


def edged(a):
    """Comes back: colour and how solid it is, the jump of the cut, and from how many lines on, counted from below, the ground shows."""
    h, w = a.shape[:2]
    top = a[-max(2, h // 25):].reshape(-1, 3)
    ground = np.median(top, 0)
    if np.abs(top - ground).max(1).mean() > 0.12:
        raise ValueError("the top of the picture of an edge has to be an even ground of one colour, the stuff below it")
    off = np.abs(a - ground).max(2)
    level = max(0.06, 3 * float(np.percentile(np.abs(top - ground).max(1), 95)))
    solid = np.clip((off - level * 0.5) / level, 0, 1)
    open_ = solid < 0.5
    reach = np.zeros((h, w), bool)
    reach[-1] = open_[-1]
    for rows in (range(h - 2, -1, -1), range(1, h), range(h - 2, -1, -1)):          # only what hangs together with the ground above: a dark hole in the weave is no ground
        for y in rows:
            by = reach[y + 1] if rows.step < 0 else reach[y - 1]
            run = np.cumsum(~open_[y])
            hit = np.bincount(run[(by | reach[y]) & open_[y]], minlength=run[-1] + 1) > 0
            reach[y] |= hit[run] & open_[y]
    line = np.flatnonzero(reach.mean(1) > 0.03)
    if len(line):
        reach[line[0]:] |= open_[line[0]:]      # above the line of the edge the ground shows between threads too
    near = reach.copy()
    for _ in range(2):
        near[1:] |= near[:-1].copy(); near[:-1] |= near[1:].copy(); near[:, 1:] |= near[:, :-1].copy(); near[:, :-1] |= near[:, 1:].copy()
    solid = np.where(near, solid, 1).astype(np.float32)
    clean = np.clip((a - ground * (1 - solid[..., None])) / np.maximum(solid[..., None], 0.25), 0, 1)      # the ground shines through at the rim of a thread
    body = clean[solid > 0.95]
    clean = np.where(solid[..., None] < 0.05, np.median(body, 0) if len(body) else ground, clean)
    t, jump = joined(np.dstack([clean, solid]).astype(np.float32))
    full = np.flatnonzero(t[..., 3].mean(1) < 0.97)
    return t, jump, int(full[0]) if len(full) else h
