# Metro view (Метро)

The branch's changes as a Harry Beck style transit map.

- **Lines** - every group with members of its own is a coloured line (group `color` or a metro palette), numbered in
  reading order. Changes outside groups form a grey **local line** per module (folder), below the river.
- **Stations** - changes of one class / method (same `status` and `rev`) are one station, labelled with the change
  label at 45° (`×2` when it holds several changes; a coloured dot = the first mark).
- **Interchanges** - a change in several groups: lines of adjacent lanes run in parallel through one white pill (a
  corridor; a line that leaves the corridor for up to three stations stays on its parallel track); lanes further apart
  get one station each in the same column, joined by a white interchange bar. A `calls` / `field` edge between
  stations of different lines that end up in one column is drawn the same way.
- **Transfers** - other edges across lines: at rest a short stub with a kind glyph at both stations; the whole route
  shows on hover or selection of a station or line: `calls` dotted walking link, `field` thin line, `event` dashed,
  `inspector` short dashes. Edges within one line are not drawn.
- **Station marks** by `fileState`: modified - filled dot; added / untracked - ring with a "new" tag; deleted -
  crossed-out ring with a "closed" tag and a struck-out label; `proposed` - dashed ring "planned"; `code` / `past` -
  dimmed dot.
- **Layout** - octilinear (horizontal / 45°), rounded corners. Lines that share stations form a block of lanes; blocks
  and local lines are packed into centred shelves toward the panel's aspect; a long single line turns back under
  itself. The legend lists the lines with station counts, the key and the controls.

## Controls

- Wheel - zoom to the cursor; drag - move; double-click on empty space - fit.
- Hover a station - tooltip (label, `file:line`, why, lines, transfers) and its transfers lit; hover a line or its
  legend row - the line lit, the rest dimmed; click a legend row - zoom to that line.
- Click a station - `studio.select(id)`; double-click - `studio.open(file, line)`.
- `−` in the legend header hides the key (remembered in `localStorage` `metro.legendShut`); below 700 px the legend
  starts collapsed.

## Files

- `view.js` - render, interaction, legend (plain SVG + HTML, styles injected with the `mtr-` prefix).
- `layout.js` - graph -> lines, stations, positions (pure, no DOM).
- `strings.json` - UI strings (en, ru), served by `studio.t`.

Nothing moves at rest: the SVG is redrawn only on `update()`, and the camera changes only on wheel / drag / fit. New
stations after `update()` pop in once (a finite CSS animation). Optional methods: `select(id)`, `reveal(file)`, `state()`.
