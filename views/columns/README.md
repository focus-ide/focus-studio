# Columns (Столбцы)

The branch's changes as side-by-side lists of entities, one list per facet (after Jigsaw's List View, Stasko, Görg,
Liu 2008). Ask the data by clicking: pick entries in any column, every other column shows what is connected to them.

## Columns

Groups (by meaning, nested ones show their outer group) · Folders (or Files, from the column menu) · Classes ·
Methods · Marks · State (git state of the file, or the card kind: proposed / past / code) · Links (edge kinds) ·
Changes (label, file:line, why, +/− bar). Every entry has a count and a thin count bar; "No group", "No mark",
"No links", "Outside classes" collect the rest.

Two entries are connected by the changes they share. Marks, State and Links stack in one slot while they are short.
A panel too narrow for everything folds Methods, then Classes (the Changes column already names `Class.Method`), then
squeezes the columns a little, and folds Folders only below that; "Columns ▾ +2" tells how many are folded. They come
back when there is room. When the selection has no changes in common, the columns stay readable and a line says so.

## Controls

- Click an entry: select it (click again: clear). Ctrl+click: add / remove one more.
  Inside one column the selection is OR, across columns AND: `(Risk or UI) and Skins → 3 of 250 changes`.
- The selection lights up the connected entries everywhere: shade and accent bar = how many selected changes they
  share (`3/12`), the unrelated ones dim, thin lines tie neighbouring columns. Connected entries go to the top
  (column menu: "Connected first"); the column you select in keeps its order.
- Changes linked to the selection by an edge (call, field, event) but not in it are marked `↔` with a dotted edge.
- Change: click — `studio.select`, double-click — open the file at the line, hover — label, file:line, why.
- Hover any entry for its full name and counts. Esc clears the selection (in the search box: the search).
- Search filters all columns (label, path, why).
- Column menu `⋯`: sort (by count / name; changes by file / size / links / name), connected first, folders / files,
  move left / right, hide. Drag a header to move a column. "Columns ▾" shows hidden ones and resets.
  The setup is kept in the view state (`{ columns }`) and in `localStorage` under `columns.setup`.

## Code

`view.js` (rendering, virtualized lists, lines, menus), `model.js` (graph → facets), `style.js` (CSS, `col-` classes,
skin variables), `strings.json`. Long columns draw only the rows on screen; nothing runs at rest.

Shots with a state: harness scenes `tools/view-harness/scenes/columns-risk.js` (mark Risk + a tooltip) and
`columns-pick.js` (`pick=marks:Risk;groups:Skins`, `search=`, `tip=changes:1`, `menu=modules` or `*`) - real clicks,
no debug code in the view.
