# X-ray (Рентген)

The whole branch on one screen, SeeSoft style (Eick, Steffen, Sumner, 1992).

- Every changed file is a column; every source line is a thin stripe whose start and length follow the line's
  indent and length, so the column keeps the shape of the code. All columns use one line height, scaled so that the
  whole branch fits the panel: a file taller than a column continues in the next one, small files stack.
- Columns stand under their meaning group (color strip, type, name, +/− lines); files outside groups stand under
  their folder.
- Changed lines glow: added green, changed amber, deleted lines are a red tick at their place. The first mark of the
  change is a thin bar of its color right of the hunk. A "code" card shows a bracket at its range, a proposal a
  dashed frame. A deleted file is all red. The small square before a file name is the file state.
- File text is read lazily through `studio.readFile` (a few files at a time, cached by file and revision). Without
  text a column shows only its changed places in a dashed box; binary files are a compact tile.

## Variations (right click on the view)

- **Columns** (`columns`): the above.
- **Mosaic** (`mosaic`): the branch as a treemap that fills the panel. Root groups are regions with their nested
  groups inside (color strip, type, name, +/−), folders for files outside groups; every file is a tile with an area
  by its line count (a floor keeps tiny files visible), its lines wrapped into narrow sub-columns inside the tile,
  changed lines glowing in place as in Columns. Order: groups, then paths; squarified, or the ordered split layout
  when that gives squarer tiles, so the same files land in the same places. Wheel zooms the whole map at the mouse;
  close enough, the stripes turn into the code text.
- **Changed only** (`compact`): the Columns flow, but a file shows only its changed places with 4 lines around them;
  deleted lines stand inline (red) before their place; the gaps fold into thin `··· 120` separators (a changed run
  longer than 48 rows keeps its first 36 and last 8). Wheel zooms both ways, so the columns get wide enough for the
  code: from ~7 px a line the stripes turn into monospace text with line numbers and diff colors.

The view reads the variation from `studio.variant()`; a switch calls `variant(id)`: in place, the selection kept,
the camera fitted.

## Controls

- Hover a stripe: magnifier with the lines around it (changed ones highlighted, deleted text in red) and the label
  and why of the change there.
- Click: select the change (the one under the mouse, else the nearest in that file).
- Double-click a stripe: open the file at that line. Double-click empty space: fit everything again.
- Wheel: zoom the lines (vertical, at the mouse). Shift+wheel: scroll. Drag: move.

Files: `view.js` (everything), `strings.json` (UI strings), `view.json`.
