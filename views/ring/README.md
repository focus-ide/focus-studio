# Ring of links (Кольцо связей)

An alternative view of a branch's changes (`"data": ["changes"]`, format: `views/change-map-3d/FORMAT.md`).

## What it shows

- **Rings, from the inside out:** meaning group → sub-group (when groups nest) → folder → class → method (only when the
  sheet has method nodes). Each segment's length is its number of changes. Bigger gaps mark higher levels. A segment
  takes its group's color (`color` of the group, otherwise the change map's palette in the same order). Changes
  outside every group go into a grey "no group" segment. With no groups at all, folders form the inner ring.
- **Rim:** one tick per change, colored by file state (new / modified / deleted; Code and Proposed cards neutral).
  A dot outside the tick shows the first mark. Change labels stand radially outside the rim when there is room
  (zoom in to see them on big sheets).
- **Disk:** links between changes, drawn as hierarchically bundled B-splines (Holten 2006, `beta = 0.85`). The curve
  passes through the hierarchy's control points, so links between the same groups run as one bundle. Colors by kind
  (calls / field / event / inspector), with a legend and counts in the bottom-left corner.
- With no links the disk shows the number of changes. An empty sheet shows a calm placeholder.

## Controls

- Hover a change or a segment: its bundles light up, the rest dims, dotted spokes join the bundle ends to the rim.
  A tooltip shows the label, file:line, why, and the links by kind and direction.
- Click a change: `studio.select(id)` (it stays lit). Double-click: `studio.open(file, line)`.
- Click a segment: it widens to take more of the circle (animated once). Click it again to restore it.
- Wheel: zoom to the cursor. Drag: pan. Double-click empty space: reset zoom, pan and widening. Esc: clear.

## Variations (right-click menu, view.json `variants`)

The same tree, colors per group, file-state colors, tooltips, click = `studio.select`, double-click = `studio.open`,
double-click on empty space = fit, Esc = reset. `variant(id)` swaps the drawing in place and keeps the selected change.

- **Ring** (`ring`): the description above.
- **Sunburst** (`sunburst`, «Солнце»): the hierarchy grows outward from a center disk (the branch name, the number of
  changes, lines added / deleted). The changes are the outermost petals: length = lines changed (square root of the
  sheet's largest), green part added, red part deleted, a state band at the base, the label along the petal. No links
  at rest: hovering a petal draws thin curves to its linked petals. Click a segment: it takes the full circle
  (animated once), its ancestors become full rings, the center says "← back" (click it, or the segment again, to go up).
  Wheel zooms, drag pans.
- **Icicle** (`icicle`, «Сосульки»): bands top to bottom (group / sub-group / folder / class / method), widths by number
  of changes, horizontal labels cut with an ellipsis (a folder keeps the tail of its path). The bottom band is the
  changes: a state stripe, the label in up to two lines, `+N −M` when wide enough, a +/− bar, the first mark's dot.
  Links are arcs under the bottom band, a dash per kind, dimmed until a cell is hovered. Click a cell: zoom into it
  (again: back out); wheel zooms, Shift+wheel or drag pans.
  A tall panel (height over 1.15 × width, the usual narrow side panel) lays it out sideways: the levels become columns
  left to right, each node a vertical span sized by its changes. Group, sub-group and folder are narrow columns with
  the label along them (a folder keeps the tail of its path, under five letters no label); class and method have
  horizontal labels, one line per row of changes they span (three at most). The last column is the list of changes,
  a row each: state stripe, the label on one line cut with an ellipsis, `+N −M` when the column is wide enough, the
  +/− bar, the first mark's dot; rows of 34 px and more add `file:line`. Rows under 7.5 px keep only the stripe, bar
  and dot (zoom in to read). Links are arcs right of the list, deeper the farther apart their ends. Click zooms
  vertically, the wheel zooms vertically, drag pans vertically. A resize that changes the orientation keeps the
  selection and resets the zoom to fit.

## Files

- `view.js`: the Ring variation (SVG; frames run only during an animation, a zoom or a pan) and `render()`, which
  mounts the chosen variation.
- `sunburst.js`, `icicle.js`: the other variations.
- `common.js`: what they share: colors, polar geometry, base CSS, the legend, the tooltip.
- `layout.js`: the tree, lines per change (from `hunksOf`), its angles and its linear layout (pure functions).
- `strings.json`: UI strings (en / ru), read through `studio.t`. Plural forms (`one|few|many`) are picked by the view.
