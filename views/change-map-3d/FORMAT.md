# The `changes` data for the "Change map" view

The view gets `graph`, a JSON object:

```json
{ "title": "...", "subtitle": "...", "marks": [ ... ], "nodes": [ ... ], "edges": [ ... ], "story": [ ... ], "links": [ ... ], "notes": [ ... ] }
```

`story`, `links`, `notes` are an optional story of the work, see "The story".

`title`, `subtitle` are optional and go into the view's header.

## nodes

| field | on | meaning |
|---|---|---|
| `id` | all | unique node id |
| `kind` | all | `module` \| `class` \| `method` \| `change` \| `group` |
| `label` | all | the caption: a folder, a class, `Class.Method` for an edit |
| `parent` | all but module | id of the container: class → module, edit → class (method), group → outer group (or none) |
| `file`, `line` | optional | file and line; for an edit - the file to show and where to open the editor |
| `why` | change | the "why" line |
| `marks` | change | names of marks from `marks`; the first one is a thin strip at the new code lines |
| `hunks` | change | where the edit is in the file, see below |
| `snippet` | change | a fallback without a file: `{ "n": 42, "op": "+" \| "-" \| " ", "text": "..." }` |
| `status` | change | the kind of card, see "Badges"; no field - an ordinary edit |
| `fileState` | change | the file's git status: `added` \| `untracked` \| `modified` \| `deleted` - the border's colour, see "File status" |
| `baseRev` | change | the revision where a deleted file still exists (default `HEAD`), to show "all deleted" |
| `binary` | change | `true` - a binary file: the diff window shows the plate "Binary file, changed" |
| `rev` | change | the git revision the file is shown at (`abc1234`; `:` - the index); `readFile(file, rev)` |
| `range` | change | `[from, to]` - a highlighted piece of code without a diff (a "Code" card) |
| `diffs` | change | several diffs of one file by git section, see below |
| `children` | group | ids of the member cards (edits, assets; the id of a class/method means all its cards), see "Groups and halos" |
| `type` | group | `gameobject` \| `prefab` \| `scene` \| `area` \| `namespace` - the caption above the group's title |
| `note` | group | an optional short line next to the type |
| `color` | group | an optional halo colour (`#rrggbb`); none - from the palette in the order of groups |

### Groups and halos: `group` nodes

There are two planes: cards in front, halos behind. **Every** card (a class plate and an asset too) has its own halo, a
rounded shape slightly larger than the card. Halos of one group that come close merge like liquid: `clouds.js`
puts the group's cards on a coarse grid, blurs it and takes the outline at a threshold as a smooth curve. It is made anew
only when the group's cards move, and drawn on every frame on one canvas under the cards, so a cloud never lags behind its
cards. Clouds look like neon: a thin rim (about 1 screen px) in turquoise with a tint of the group, bluer at the top and
greener at the bottom, a soft glow, almost no fill. A new group lights up and settles, a group that is gone fades out,
brightness changes smoothly. Blobs of one group start reaching for each other from afar; halos of different groups do not
merge. The camera moves by whole screen pixels and the
card layer stays during a move and its inertia, so the text is not rasterized again at the end of the motion.
Cards outside groups are gathered by folder (`module`), their halos are neutral; assets outside groups make one cloud per
type (the caption is the type, the halo has the type's colour).
Above every merged blob of a group is a title: the type (and `note`) small, `label` large; if the group is pulled apart
into several blobs, the full title is above the largest and the others get a small label with the name. The title is on
the blob itself, above its top-left card, not in the corner of the common frame. When the camera zooms out the title
shrinks slower than the map (its visible size goes roughly as the root of the scale, upscaled at most ×2). Hovering the
title or the cloud's empty margin (the cloud can be dragged by them) makes the cloud and the title brighter.
Halos do not grow under the mouse: their size and shape follow only from the places and sizes of the cards.
A halo is exactly under its card: the margin is equal on all sides (no parallax), the back plane moves with the map.
Hovering a card (or selecting it) brightens the halos of its groups, their titles get full brightness.
Nesting goes through `parent`, only area/namespace ⊃ gameobject/prefab/scene (the server accepts no other): cards of a
nested group also have the area's outer halo, wider (with room for the titles of nested groups) and paler; it wraps and
merges the halos of its GameObjects.
A card can be in several groups only if one is inside the other; otherwise it stays in the first by order.
Claude makes the groups by the meaning of the edits (MCP `map_group`, `map_ungroup`, `map_groups`); where a script is
attached is told on request (`unity_where_used`, `godot_where_used`). Groups are part of the tab's sheet: they are saved
and survive a restart.

At the start the layout puts a group's cards in a tight cluster (halos merged at once), with gaps between groups. After
that the layout is not recomputed: standing bubbles keep their places. New ones (Claude's edits, an expanded group, an
unpinned card) take the nearest free spot next to their group without moving the standing ones; an expanded group takes
the place of its plate, a collapsed plate the place of the group's cards.

### Big maps: collapsed groups

If there are more cards with code edits than the limit (30 by default; the window may pass its own by
`studio.setting("mapCardLimit")` or the field `studio.mapCardLimit`), all groups are **collapsed** by default: a group is
one plate (type, name, the tag "auto" on automatic groups, number of files, total +/−, a strip of statuses), its cards are
not in the DOM at all. A click on a plate expands that group (the others stay collapsed); "−" at the title of an expanded
group folds that piece (see "Pieces of a group"). If after an expansion there are again more code cards on the map than the
limit, a yellow warning shows, but expanding is still allowed.
Without Claude's groups (and for cards outside them) groups are made automatically by the folders of the path: folder →
subfolders, until a group has no more than the limit (chains of single folders are joined, folders that are too big are
cut into parts "· 1/3"); assets make a cloud per type. Claude's groups win over automatic ones. With few edits (no more
than the limit) everything is expanded, cards outside groups are by folder (`module`).
`reveal` and `openDiff` for a file in a collapsed group expand the groups on the way to it.
Links: the end of a link is the card if it is on the map, else the plate of its collapsed group. All links of one pair of
ends (in one cloud or between clouds, card or plate) are one line: a single link is the line of its kind, several are a
summary line whose width and number say how many. Links inside one file are not drawn (it is one card): their number is a
chip in the card's header ("3 links inside"). The lines of the card under the cursor (or the selected one) are brighter,
the rest are dimmed; with more than 40 lines they are thinner, more transparent and without a glow. Thumbnail code is
loaded when the card shows in the window.
Lines and the clouds' headers are laid out again only when bubbles move or the scale changes; when only the camera moves
their layers travel as a whole.

### Dragging cards

Any card (an asset, the plate of a collapsed group or of a folded piece) can be grabbed and dragged with the mouse (an open
one by its header and margins, its code scrolls). The other bubbles stay, nobody pushes them; the group's cloud adapts its
shape: the halo stretches after the card, tears off the group's blob if the card is taken far, and merges again when it
comes back. A released card stays where it was put (pinned, a white dot in the corner) and does not push anybody either;
dragging has no inertia, it stands exactly where it was released. Its old place stays empty. A double click on the card's
header unpins it: it goes to its group on a free spot.

An expanded cloud is dragged as a whole by the halo's margin or by its title (an outer area only by its title): all its
cards travel together and are pinned where they are released.

**Pieces of a group.** If a group is pulled apart, every connected cloud is a piece of its own with its title and a "−"
button. "−" folds only this piece into a plate (at its place; the number of files is this piece's), the other pieces are
not touched. "−" on the last piece with cards collapses the whole group into its usual plate (no cloud around it), pieces
folded before go back into the group: it will expand whole.
A click on a piece's plate unfolds it: the cards go exactly where they were before folding (if the plate was moved, to the
same places relative to it; if a place is taken, to the nearest free one), the others do not move. Pieces of one group
released next to each other (their halos have merged) are joined: folded with folded - one plate with the common number;
folded into expanded - it unfolds there: the cloud stays, the new cards take the nearest free spots at its edge; expanded
(a cloud or a single card) into folded - it folds into that plate. The other bubbles do not move. Only pieces of one
original cloud (torn off and brought back) are joined: a cloud or a plate released at another cloud (another folder,
another asset type, another group, even a neighbour in the same area) stays separate.

**Saving.** The view's state is `{ "pins": { "<node id>": [x, y] }, "shut": ["<cloud id>", …], "open": [ … ], "seen": [ … ], "folds": { "<piece id>": { "cl": "<group id>",
"ids": ["<edit id>", …] } } }` (world coordinates of the map; the plate of a folded piece is pinned as `f:<piece id>`; a
piece also has `rel`, the places of its cards relative to the plate, `{ "<id>": [dx, dy, pinned 0|1] }`; `shut` / `open` -
clouds collapsed / expanded by the user, `seen` - asset clouds already shown at least once). The view takes it from
`studio.viewState()` (if there is one) → the graph's `view` field (if the server puts it into the sheet) → `localStorage`
(`lcm.view.<sheet name>`, only when the window gives no `saveViewState`). It writes with `studio.saveViewState(state)` on
every pin/unpin, otherwise to `localStorage`. For pins to live with the map's sheet, the window has to keep this state per
sheet (or give it to the server for the sheet as `view`) and return it from `viewState()`. The present state is also given
by the view object's `state()`.

### hunks: an edit in the file

`hunks` is an array of `{ "at", "add", "del" }`:

- `at` - the line number (from 1) in the **present** file where the edit starts;
- `add` - how many lines from `at` on were added by this edit (0 - a deletion only);
- `del` - the text of the deleted lines (as it was, with indents); they are shown before line `at`.

The view takes the full text itself: `studio.readFile(file)` → `Promise<string>`. The card holds the whole file with
scrolling (wheel, bar), a window of ~20 lines, with the edit scrolled to the middle. Ordinary code has C# highlighting in
the colours of Visual Studio Dark. Wherever a diff is shown (the diff window, an open card, thumbnails) deleted lines have a
clear red background, a red bar on the left and the sign "−", without a number; added ones have a clear green background, a
green bar and "+"; the edit's mark (the first of `marks`) is a narrow strip of its colour at the very edge of the added lines.
The colours are the skin's variables `--view-diff-del`, `--view-diff-del-bg`, `--view-diff-add`, `--view-diff-add-bg` (the
defaults suit a dark code background; light skins have darker ones). If there is no `readFile` or it failed, `snippet` is
shown if there is one.

### File status: the card's colour

The card's border, header strip and badge, the border of an asset chip and the header of the diff window go by the file's
status: modified - yellow, new (added / untracked) - green, deleted - red. It is not the group's colour (the halo) and not
the marks (the strip at the lines). The status is the field `fileState`; without it, one piece from the first line with
additions only is a new file, otherwise modified. The content of a deleted file is an "all deleted" diff: the `del` lines of
`hunks` or, without them, the text of `readFile(file, baseRev || "HEAD")`. Cards with `status: code` have a neutral colour.
The colours are the skin's variables `--view-st-new`, `--view-st-mod`, `--view-st-del` (the defaults are set in the view).

### diffs: sections of a diff (for the file panel on the left)

```json
"diffs": {
  "unstaged": { "hunks": [ ... ] },
  "staged":   { "hunks": [ ... ], "rev": ":" },
  "branch":   { "hunks": [ ... ] }
}
```

`unstaged` - not in the index, `staged` - in the index, `branch` - from the branch's parent. Every section has the same
`hunks` (and, if needed, `rev`: the revision to read the "new" side of the file at; for `branch` it is `HEAD`, and for a
branch that is not checked out in a folder, as in a review tab, the commit of its tip). In a review tab the edit cards are
the branch's commits: their `hunks` and `rev` are for the text at the branch's tip, `baseRev` is the merge-base.
Shown by default: the node's own `hunks` if there are any, else the first of `unstaged`, `staged`, `branch`. `reveal`
switches the section.

### How it is drawn (2D)

- **One window per file.** `change` nodes of one code file (with the same `status` and `rev`, without `range` and not with
  a `snippet` alone) are shown as one card: the `hunks` of all the edits together, their unbroken pieces are the blocks for
  "‹ 1 of N ›"; the title is the file name and the changed places (the edits' `label` without the class name; an edit whose
  `label` equals the file name is "Outside classes"), the "why" is all the `why` lines, the marks are all of them. The card's
  id is the id of the file's first edit; links and `children` of groups that name the file's edits and classes are mapped to
  it. There are no class plates.
- **Code** (`cs`, `js`, `ts`, `py`, shaders etc.) is shown as "bubble" cards, thumbnails by default (the whole card, its
  code small). Magnifier: one or two cards right at the cursor grow a little, smoothly; over the legend, the diff window,
  buttons and the header there is no magnifier and the cards go back smoothly to their usual size. A click opens a card at
  full size (the one open before closes; with Ctrl it stays), a click on empty space closes all.
  The code of an open card scrolls by the wheel and the bars; the scroll place is remembered; its header has "‹ ›" to the
  neighbour piece of changes above / below the visible part (with a single edit too: scrolled away - go back to it); an
  arrow is dimmed only when none of its targets is off the edge. An enlarged card (by the magnifier or by opening) is above
  its neighbours.
- **Assets** are all that is not code (`prefab`, `unity`, `asset`, `mat`, `anim`, `controller`, `meta`, …): small chips
  "name · type · +/− lines"; the border goes by the file's status, the tint by the type; every type is a cloud of its own
  with the type as a caption; a cloud of more than 12 cards starts collapsed, after that it stays as the user left it.
  `X.meta` with a changed `X` (an asset or code) has no card of its own but a "+meta" tag on the card of `X` (a click - the
  diff of the `.meta`); a lone `.meta` is a card in the meta cloud. A click opens the diff window (scrolling, "‹ | ›" and
  the counter "5 of 20" over the pieces of changes; the arrows work as in an open card); a click elsewhere (outside the map
  too) or Esc closes it; when the window's block leaves the map (the file was committed, the group was collapsed) the window
  closes by itself. The scroll place of the window is remembered for every asset.
- **Folders** (`module`): bubbles of one folder (except those in groups) keep in a cluster, the halo is neutral, the name is
  above it.
- **Groups** (`group`) are halos on the back plane, see above.
- Opening a card moves its neighbours apart, closing it glides them back; cards of different groups keep a gap so that their
  halos do not overlap. Far from the open card a slight overlap of neighbours is possible. Frames are drawn only while
  something moves.
- **Camera.** The wheel zooms to the cursor, smoothly: every notch sets a target scale, the camera catches up in ~150 ms, a
  series of notches adds up. A move has inertia after the release (it fades in ~0.4 s) and "rubber" edges: past the
  content's bounds it pulls with growing resistance and springs back smoothly after the release.

### Badges: the `status` field

| `status` | badge | what is inside |
|---|---|---|
| none | "New" (additions only) or "Changed" | `hunks` on the present file |
| `code` | "Code" | the whole file, `range` is highlighted and scrolled to the middle, no diff |
| `proposed` | "Proposal", a dashed border | `snippet`: "as is → as proposed", the file on disk is untouched |
| `past` | "Before · <short hash>" | `hunks` on the text of revision `rev` |

Claude puts "Code" cards, "Proposal" cards and edits from git itself (MCP `map_show_code`, `map_show_proposed`,
`map_show_git`); edits from hooks come without `status`.

## edges

`{ "from": id, "to": id, "kind": "calls" | "field" | "event" | "inspector", "label": "optional" }`

The colour and the caption go by the kind: `calls` - "calls", `field` - "via a field", `event` - "via an event",
`inspector` - "via the inspector". `label` replaces the caption shown on hover; `via` (the name of the field or event that
links two edits) gives the caption "via <via>" in the interface's language. The ends are any nodes (usually edits; an edit →
a class is possible). The link of an edit with its class is drawn by itself and is not written into `edges`.

## The story: story, links, notes

Optional fields of the graph: Claude lays the map out as a story of the work. Without them, or with empty ones, the map is as
it is without a story.

```json
"story": [ { "id": "s:1", "step": 1, "title": "...", "caption": "..." | null, "next": "..." | null, "cards": ["<edit id>", …] } ],
"links": [ { "id": "...", "from": { "id": "<edit id>", "lines": [a, b] | null }, "to": { … }, "label": "..." } ],
"notes": [ { "id": "...", "card": "<edit id>", "lines": [a, b] | null, "text": "...", "kind": "issue" | "doubt" | null, "mark": "..." | null } ]
```

- `lines` are line numbers of the card's file itself (the same as its code lines have); `null` - the whole card. Edit ids
  are as in `nodes` (edits of one file are one card, a link with any of them is a link with the card).
- **Chapters** (`story`, by `step`): the map's top level is the chapters in reading order, from left to right, in rows to the
  window's proportions (with a gap between chapters for the arrow). A chapter is a cloud with a colour by order; above it are
  the number, the number of edits, the title and, smaller, the caption (`caption`), wrapped to the cloud's width. Inside a
  chapter are the usual pieces: Claude's group, a folder, an asset type; a single piece has no cloud of its own (its name is a
  tag at the number). A card is in one chapter at most (the first by order); cards outside the chapters are the "Other" block
  with the usual layout, aside: to the right of the story after a double gap. Chapters are always expanded (the card limit
  collapses only "Other"); pinning, dragging, "−" and joining pieces work as for groups.
- Between neighbour chapters is a wide soft arrow of the reading order with the label `next` on a plate: to a chapter on the
  right - from the end of the header to the header of the next one; to the next row - down, along the gap between rows, down
  into the header of the next one.
- **Braces.** The piece `lines` is marked with a curly brace left or right of the card's code window, on the side of the
  link's other end (for a note, on the side with fewer braces), from the first to the last line of the piece. If the code
  window is scrolled so that the piece goes over the edge, half of the brace rests on the window's edge (without a curl); a
  piece wholly beyond the edge is a short dash at the edge, as wide as the brace; several of them on one side are stacked
  outwards 3–4 px apart, the one nearest in the text to the visible part at the corner. The brace's nose (the link or note is
  attached to it) is in the middle of the visible part. Overlapping pieces of one side have tracks of their own, the shorter
  closer to the code. On a thumbnail a brace is not smaller than a few screen px. Braces move with scrolling, opening, the
  lens, dragging and zooming in the same frame.
- **Story links** (`links`) are smooth golden curves (the skin's variable `--view-story`, with a dark outline) from the nose of
  the `from` brace to the nose of the `to` brace (or to the card's edge with `lines: null`; for a card in a collapsed group, to
  its plate); they leave and enter across the edge, the arrow is at `to`. `label` is on a plate at the middle of the curve
  (background and text from the skin's colours, readable on dark and light ones); if the place is taken by another label or a
  note, a little higher or lower.
- **Notes** (`notes`) are a brace and a callout beside the card on the brace's side, with a short dashed line to the nose; the
  text wraps at ~260 px; several notes of one card are stacked without overlap.
- A note with `kind` is a review remark: a callout in the colour of the mark of that kind (`mark` is its name in `marks`; if it
  is not there, doubt #ffa53a, issue #ff3b3b), with the mark's name in a line above the text. The card under it has this mark
  in its own `marks`; the text does not go into its `why`. A note without `kind` is an ordinary one, in the story's colours.
- When there are story links, they and the notes replace the other lines: automatic links (`edges`) are barely visible and
  show fully only for the card under the cursor or the selected one, "card → class" lines are not drawn.
- The story's lines are on canvases of their own above the cards (one more above an open card), so a line that moves does not
  redraw the cards; the lines are laid out again when bubbles move, a card's code scrolls, the scale or the map's members change. Zoomed out, labels and callouts shrink slower than the
  map (up to ×2.2).

## marks

`{ "name": "GPU", "color": "#36d97f", "title": "rendering" }` - the list comes with the data, the legend is built from it. In
a branch review tab the server adds two review marks to the list, "Doubt" (`#ffa53a`) and "Issue" (`#ff3b3b`), named in the
interface's language; a card with a review remark has that mark first in `marks`, and a remark about the card as a whole is in
`why`. The view does not treat them in any special way: they are ordinary marks.

## The view's contract

- `view.json`: the view's name and `"data": ["changes"]` (the view's folder is still called `change-map-3d`)
- `view.js`: `export function render(el, graph, studio)` →
  `{ update(graph), reveal(file, section), openDiff(opts), closeDiff(), state(), destroy() }`.
- `reveal(file, section)` is called by the file panel; `section`: `"unstaged"` | `"staged"` | `"branch"` | `"unpushed"`.
  If the file's block is on the map, it opens as by a click (a code card or an asset's diff window) with the diff of that
  section from `diffs[section]` (no such section - the default diff), the camera moves to it; returns `true`. If there is no
  block, it does nothing and returns `false` (then the caller opens the window with `openDiff`). The path is compared without
  regard to case and `\` / `/`; both a path from the project's root and its tail will do.
- `openDiff({ file, section?, rev?, baseRev?, hunks?, state?, binary?, snippet? })` - the same diff window (the "‹ 1 of N ›"
  navigation, scrolling, colours) even when the file has no block on the map: for committed and pushed files.
  The text is `studio.readFile(file, rev)`, `hunks` are in the `at/add/del` format relative to that text. `state`:
  `"modified"` (the default) | `"added"` | `"untracked"` | `"deleted"` - the header's colour; with `"deleted"` everything is
  shown as deleted (the `del` lines of `hunks` or the text of `readFile(file, baseRev || "HEAD")`). A binary file
  (`binary: true`, a text with a zero byte, or no text and nothing to show in `hunks`) gives the plate "Binary file, changed".
  The window is in the middle of the map and closes by a click outside it, Esc or `closeDiff()`. Returns `true`.
- `state()` - the view's state for saving (pinned cards), see "Dragging cards".
  `update` takes a whole new graph and draws the difference with an animation: new nodes fly out of their class/module,
  removed ones fade. Cards whose data did not change are not redrawn (the code's scroll place stays).
- `studio.select(nodeId)` - a click on a card or class; `studio.open(file, line)` - a click on `file:line` in the card's
  header; `studio.ask(text)` - the "?" button; `studio.readFile(file, rev?)` → `Promise<string>` - the full text of a file for
  the code window (with `rev`, at that git revision).
  Optional: `studio.viewState()` → the saved state of the view for this sheet (or `undefined`),
  `studio.saveViewState(state)` - save it (see "Dragging cards").
  `studio.codeQuery(what, args)` - questions about C# to the tab's server (the Roslyn index, see VIEWS.md): with them a click
  on a name in an open `.cs` card draws ghosts: the code of the called method, the bubble of a call within the class, the list
  of implementations, the callers (a layer above the map that pushes nobody). Without this method there are no ghosts.
- The wheel over the code of an open card or the diff window scrolls the code, elsewhere it zooms the map (to the cursor).
  Dragging empty space moves the map, dragging a card moves the card; a double click on empty space shows everything.
  A hint about the controls is at the bottom of the legend.
- The implementation is in `view-impl.js` (sets `globalThis.FocusChangeMap3D`), the highlighting in
  `vendor/prism-csharp.js` (Prism 1.30, MIT); `view.js` imports both. The camera, dragging and lines are
  `../shared/field.js`, the picture of an FBX model is `../shared/model-view.js`.
