# Link fabric («Ткань связей»)

A changes view that stays readable at 250 cards. It is BioFabric (Longabaugh 2012, biofabric.org): every change is
a **horizontal row** and every link a **short vertical segment** in its own column, joining the two rows it links,
with a dot on each row. Rows never overlap and links never cross a label, so there is no hairball at any size.

- **Rows** are changes, grouped into **bands** by meaning group (band tint, a bar of the group color, the name in
  the band's header line). Nested groups are indented bands inside their group. Changes outside every group go to
  bands by folder at the bottom. Inside a band, rows are ordered by their number of links (most linked first).
- **Label column** (left): the change label, `file:line` dimmed, the link count on the right. Before the label there
  is a slim **gutter**: the first strip is the file state (new / modified / deleted; code, proposed and past cards
  have their own tones), the second the first mark's color.
- **Columns** are links (one per pair of changes and kind; a repeated link is thicker, "×n" in the tooltip), ordered
  by their upper row, then their lower row, so each row's links sit together. Links **inside one band** come first,
  then the shaded zone of links **between bands**.
- A row's line spans from its first to its last link column. Link style by kind: calls solid, field dotted, event
  dashed, inspector double. The ring end is the source, the filled dot the target.
- **Zoomed out** (rows under 10 px), row labels give way to one summary per band (name and count); zoom in for rows.
- **No links**: the rows show as a plain grouped list (rows sized to read), with a short note.
- **Empty sheet**: a calm "No changes" line.

## Controls

- Hover a row (in the labels or in the fabric): the row, its links and the rows they reach light up, the rest dims;
  the tooltip shows label, `file:line`, why, state, marks and link count. Hover a link segment: it and both of its
  rows light up; the tooltip shows the kind (or its label / "via ...") and both ends.
- Click a row: select it (`studio.select`). It stays highlighted with its neighbourhood; Esc or a click on empty
  space clears. Double-click a row: open the file at its line (`studio.open`).
- Wheel: zoom to the cursor. Shift + wheel: scroll sideways. Drag: move. `+` / `-`: zoom.
- Double-click empty space, `F` or the ⤢ button: show everything. Until you move or zoom by hand, the view refits
  whenever the panel changes size.

## Notes

- Canvas 2D, drawn only on a change or an interaction (no animation loop). The only animation is a 1.4 s fade on rows
  that arrive with `update()`; then it stops.
- `update()` keeps the camera, the selection and the zoom. `reveal(file)` selects the file's first row and scrolls
  to it. `theme()` rereads the skin's `--view-*` variables (dark skins and the light `skin-4`).
- Files: `view.js` (drawing, interaction), `fabric-layout.js` (graph to rows, bands and columns), `strings.json`.
