# Table lens (Таблица-линза)

All changes of the branch as rows of one table that always fits the panel height (Rao & Card, "The Table Lens",
1994). With hundreds of rows each row is a thin stripe, so the whole branch is one picture; the rows at the cursor
and pinned rows open into readable text rows: a one-dimensional fisheye with a smooth falloff.

## Columns

Every column is a small graphic while the row is a stripe and text when it is open.

| column | stripe | open row |
|---|---|---|
| Group | color chip (folder pseudo-groups grey); a tall enough run of one group gets its name written on it | chip + name; second line: type · outer group · note |
| File · class · method | a lane per folder (sorted by path) in a folder hue: shows where the folders are | `label · file:line`; second line: full path |
| Lines | red to the left of the axis, green to the right, square-root scale | `+12 −3`; second line: hunk count |
| State | block: new green, changed yellow, deleted red, code / proposed / past grey | dot + word |
| Marks | a slot per mark of the sheet, in the mark color | dots; second line: mark names |
| Links | incoming to the left of the axis, outgoing to the right, stacked by kind color | `←2   3→`; second line: per kind |
| Why | — | the why line (two lines in the middle of the lens and in pinned rows) |

The thin strip on the left is the group band: the outer group (area / namespace) 2 px, the group itself the rest.
Columns with nothing to show (no marks, no links in the sheet) are left out; a narrow panel drops Why, Group, Links,
Marks, State in this order.

The row under the cursor (or the keyboard focus) shows its links across the table: linked rows get a tint and a tick
in the right gutter, colored by link kind.

## Controls

- Hover: the rows under the cursor open; the row under the cursor is always the middle of the lens.
- Click a row: pin / unpin it open and select it (`studio.select`). Double-click: open the file at the line.
- Click a column header: sort by it (numbers biggest first, again to reverse). Default: group, then file, then line.
  Sorts are stable (ties keep the default order). The sort is remembered (`localStorage`, `table-lens.sort`).
- Wheel, ↑ ↓, PgUp / PgDn, Home / End: move the focus row one by one (precise with 2000 rows); Space pins it,
  Enter opens it, Esc leaves the keyboard focus.
- "× N pinned" in the head unpins all.

## How it is built

- `data.js` turns the graph into rows (groups resolved like the change map: `children` may name a class or method,
  nesting by `parent`; ends of links on a class go to its first change; repeated and same-row links dropped).
- `view.js` draws stripes on one canvas and keeps real DOM only for open rows (reused per row id). Layout: open rows
  get their height, all closed rows share the rest equally; the lens center is solved so that it lands under the
  cursor. Closed rows are either all stripes or all text (a compact font when they are short), never half of each.
- Frames run only while the lens, a pin or the keyboard focus moves, then stop (idle = no rAF). Reduced motion: no
  easing. `update()` keeps the sort, the pins and the focus row.

Shot states for the harness (no hooks in the view): `tools/view-harness/scenes/table-lens-*.js` — `hover` (cursor at
`y=0.45` of the table), `pin` (two rows pinned, cursor elsewhere), `sort` (`col=lines` header clicked, keyboard focus
moved), `big` (every change repeated `x=8` times through `update()`: 2000 rows, then hover).
