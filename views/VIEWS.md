# Writing a view for Focus

The right panel of every tab shows **views**: plugins in `views/<id>/`. A view with `"data": ["changes"]` gets the
tab's change graph (the current sheet); its format is in `views/change-map-3d/FORMAT.md`. You need only this file
and FORMAT.md.

## Check a view without opening a window

The harness in `tools/view-harness/` (not in `views/`, so it is never listed or shipped) mounts a view with a sample
graph, a skin and a fake studio in an **offscreen** Electron window and saves a PNG. From the repo root:

```
app/node_modules/.bin/electron tools/view-harness/shot.js --view <id> --sample medium --skin skin-9 --size 1200x800 --out shot.png
```

- `--sample`: `empty` (0 cards), `small` (~6), `medium` (~40: 7 groups incl. nested, all edge kinds, marks,
  added/modified/untracked/deleted files, a binary asset, Code / Proposed / Past cards, git sections), `large` (~250).
  Built from this repo's real files: `studio.readFile` returns their real text (with a `rev`, `git show rev:file`).
  Made-up files of the large sample have no text: `readFile` rejects, the card has `snippet`.
- `--skin`: a folder of `app/skins/` (`skin-1` ... `skin-11`, `style-1` ... `style-8`, `focus`). Skin pictures
  (`--tex-*`) are not loaded, the variables are.
- `--update`: calls `update()` with a changed graph (one card gone, one new, a why and hunks changed) 0.4 s after
  render, to check that the update path does not throw.
- `--lang ru|en` (UI strings for `studio.t`), `--wait <ms>` (settle time before the shot, default 1500),
  `--timeout <ms>` (default 20000), `--gpu` (default is software raster).
- It prints the page console (`[page error] ...`) and exits by itself: 0 = no console errors, 1 = errors, 2 = timeout.
- The page has the app's Content-Security-Policy: no inline scripts, no `eval`, no network, no blob workers — what
  fails there fails in Focus too.
- In a plain browser: serve the repo root over http on `127.0.0.1` and open `tools/view-harness/index.html?view=<id>&sample=medium&skin=skin-9&update=1`.
- On a remote Linux box with Chromium: `FOCUS_SHOT_HOST=<ssh host> bash tools/view-harness/remote-shot.sh <id> medium skin-9 out.png 1200x800 "update=1&rest=1"`
  — `rest=1` turns on reduced motion, so the shot shows the end state instead of an animation mid-flight.
- Hover, click, selection for a shot: a scene `tools/view-harness/scenes/<name>.js` exporting
  `run({ el, view, graph, studio, q, act })`, called with `scene=<name>` (`--scene <name>`; its own parameters go
  through `--query "k=v&k2=v2"`, e.g. `--scene change-map-3d-story --query story=exp` — the story on the change map,
  one card expanded and scrolled so braces clamp and stack). `act.click / dblclick / hover / wheel / key`
  fire real DOM events at an element, a selector inside the mount or `{x, y}`. Keep such code there, never in the view.

Look at the PNG (and at 0 / 5 / 300 cards) before you call a view done.

## Folder

```
views/<id>/
  view.json   metadata (required)
  view.js     ES module with render() (required)
  ...         anything else the view imports by relative URL (vendor/, css, workers); no build step, no npm
```

`views/shared/` is not a view (no `view.json`) but parts for views, imported as `../shared/<file>.js`; how to use one is
at the top of its file:

- `field.js` - a field with cards: the camera (wheel zoom to the cursor, moving with inertia and rubber edges, flying to
  a place), dragging things on it, lines between cards;
- `model-view.js` - FBX models side by side, turned and zoomed together.

`<id>` is the folder name (lowercase, dashes). Load your own CSS by `new URL('./view.css', import.meta.url)` or put
styles into the mount from JS; prefix every class with a short view prefix (the change map uses `lcm-`) — all views of
a tab live in one document.

## view.json

```json
{ "name": "Timeline", "nameKey": "view.timeline", "data": ["changes"], "hidden": false }
```

- `name` — button text when there is no `nameKey`: a string or `{ "en": "...", "ru": "..." }`.
- `nameKey` — key in the view's own `strings.json` or in `app/i18n/ru.json` / `en.json`. Wins over `name` when found.
- `strings.json` (optional, next to `view.json`) — the view's own UI strings: `{ "en": { "key": "text {n}" }, "ru": { ... } }`.
  `studio.t(key, vars)` looks a key up here first, then in `app/i18n`; English fills keys missing in the current
  language; `{name}` placeholders take `vars`, plural forms go as in `app/i18n` (ru `"one|few|many"`, en `"one|other"`,
  picked by `vars.n`). A view keeps all its strings here - it does not edit `app/i18n` and does not load the file itself.
- `variants` (optional) — variations of the view: `[{ "id": "columns", "name": { "en": "...", "ru": "..." } }, ...]`
  (`nameKey` works too), the first is the default. A right click on the view opens a menu with them (unless the view's
  own right-click handler calls `preventDefault`); the choice is remembered for all tabs. The view reads the current
  one with `studio.variant()`; on a switch Focus calls the instance's `variant(id)` if it has one (keep camera and
  selection), else destroys the view and renders it anew. In the harness: `variant=<id>` in the query (`--variant`).
- `data` — what the view gets: `["changes"]` = the change graph; `["graph"]` = Claude's explicit diagram (canvas).
- `hidden: true` — stays on disk, not offered (the archipelago, the ring and the X-ray are kept this way).

The panel has buttons only when there is something to choose: the change map first (main and default), then the other
`changes` views by name, then the canvas once Claude has drawn on it. With the change map alone there are no buttons.

## Contract

```js
export function render(el, graph, studio) {
  // draw into el; return the instance
  return { update(graph) {}, destroy() {} /* + optional methods */ };
}
```

`el` is an absolutely positioned box filling the panel; style it as you like (it is not in the flow). `graph` may be
`{ nodes: [], edges: [] }` (the sheet is not there yet) — render an empty state, never throw.

| method | required | when |
|---|---|---|
| `update(graph)` | yes | a new sheet (the whole graph). Draw the difference; keep scroll, camera, expanded cards. |
| `destroy()` | yes | the tab closes. Remove listeners, observers, timers, workers, rAF. |
| `select(id)` | no | select a node from outside (tests). |
| `theme(vars)` | no | the tab's skin changed; `vars` = resolved values (see Theme). CSS views need nothing. |
| `reveal(file, section)` | no | git panel click on a file. Show its block, return `true`; not on the view → `false`. |
| `openDiff(o)` | no | git panel click on a committed / pushed file: show a diff window (see FORMAT.md). |
| `closeDiff()` | no | close that window. |
| `state()` | no | the view's state for saving. |
| `variant(id)` | no | the user picked another variation (view.json `variants`) from the right-click menu. |

How the window calls you:

- Every `changes` view of a tab gets the **same** graph object. Views stay mounted when hidden: switching away and back
  keeps your DOM and state. A hidden view is not updated; when shown it gets `update(graph)` only if the sheet
  changed meanwhile. Do not rely on being visible during `update` — measure lazily (ResizeObserver, next show).
- A hidden view sits under `visibility: hidden`: stop any rAF loop when your box is not visible.
- Errors you throw from any method are caught and logged; the panel keeps working, but your view looks broken.
- `reveal` / `openDiff` are optional: if the active view has neither, a git panel click switches to the change map.
  With `reveal` but no `openDiff`, a file you return `false` for just does nothing.
- `reveal(file, section)`: `section` is `"unstaged" | "staged" | "branch" | "unpushed"`; compare paths without case
  and `\` vs `/`; accept a path from the project root or its tail.

## studio

| member | |
|---|---|
| `select(nodeId)` | the user picked a node: the window shows it under the panel and tells Claude. |
| `open(file, line?)` | open the file at a line (status line for now). |
| `ask(text)` | put a question into the input panel (not sent). |
| `savePicture(png)` → `Promise<string>` | saves a PNG of the view (`Uint8Array`) for the AIs, returns its path; gone after 30 minutes. |
| `readFile(file, rev?)` → `Promise<string>` | full text of a file (with `rev`: that git revision, `":"` = index). May reject. |
| `readBytes(file, rev?, fetch?)` → `Promise<{data}|{missing}|{tooBig}|{lfs}|{error}>` | bytes for asset previews. |
| `theme()` | resolved skin variables (for iframes / canvas / WebGL that cannot read CSS). |
| `t(key, vars?)` | UI string from `app/i18n` with `{name}` substitutions, plural forms by `vars.n`. |
| `variant()` | the chosen variation id (view.json `variants`), `undefined` without them. |
| `viewState()`, `saveViewState(s)` | optional: may be missing. Fall back to `localStorage` under your own prefix (`<id>.`), never `lcm.`. |
| `codeQuery(what, args)` → `Promise<object>` | optional: C# questions to the tab's server (Roslyn index). `"at"` with `{ file, line, col, text, word }` (line 1-based, col 0-based, text = the line as shown) → `{ kind: "call", same, poly?, iface?, defs: [{ type, member, sig, file, line, nameLine, code }] }`, `{ kind: "decl" }` or `{ kind: "none", reason }` (`"loading"` while the index loads); `"callers"` with the same + `skip`, `take` → `{ kind: "callers", total, skip, items: [{ type, member, file, line, lines: [{ n, text }], hl: { row, from, len } }] }`. The change map draws ghost cards from it. |

Treat every member except `select`, `open`, `ask`, `readFile`, `t` as optional (`typeof studio.x === 'function'`).
Read files lazily (only cards on screen), cache by `file + rev`, never read all 300 files at once.

## Theme

Use the skin's CSS variables; they resolve inside your box (the tab carries `data-skin`). Never hard-code colors of
the background, text or cards. Defaults are in `app/static/styles/base.css` `:root`; every `app/skins/*/skin.css` overrides them.

- Surface: `--view-bg` (may be a gradient; under it the skin's picture may show), `--view-bg-solid`,
  `--view-head-bg`, `--view-panel-bg`, `--view-pop-bg`, `--view-line` (grid, separators).
- Text: `--view-text`, `--view-title`, `--view-sub`, `--view-label`, `--view-icon`.
- Buttons and chips: `--view-btn-bg`, `--view-btn-border`, `--view-btn-text`, `--view-chip-bg`, `--view-chip-border`,
  `--view-chip-glow`, `--view-chip-text`.
- Groups: `--view-group-border`, `--view-group-bg`.
- Cards: `--view-card-a`, `--view-card-b` (gradient), `--view-card-mix`, `--view-card-text`, `--view-card-title`,
  `--view-card-why`, `--view-card-file`, `--view-card-radius`, `--view-card-edge`.
- Code: `--view-code-bg`, `--view-code-border`; diff `--view-diff-add`, `--view-diff-add-bg`, `--view-diff-del`,
  `--view-diff-del-bg`; file state `--view-st-new`, `--view-st-mod`, `--view-st-del` (skins may leave these unset:
  give a fallback, e.g. `var(--view-st-mod, #e8c14a)`).
- Window: `--font-ui`, `--font-mono`, `--font-size`, `--accent`, `--accent-2`, `--text`, `--text-dim`, `--text-mute`.

Check at least one dark skin (`skin-9`) and one photo skin (`photo-jellyfish`) in the harness.

## Hard rules

1. **Idle = ~0% GPU.** No endless animations at rest: no infinite CSS animations, no rAF loop that runs when nothing
   moves. Animate only on a change (update) or an interaction, then stop. Never animate `background-position` /
   `mask-position` / filters on a big area without a layer of its own (`will-change: transform` on a small element,
   animate `transform` / `opacity` only). A hidden view does nothing.
2. **0 / 5 / 300 cards.** Empty sheet → a calm empty state. 300 cards → stay responsive: collapse, cluster or
   virtualize (the change map collapses groups above 30 code cards); do not create 300 live code editors.
3. **Never block the UI thread for long** (> ~50 ms). Layout of hundreds of nodes: incremental, in chunks
   (`requestIdleCallback` / `setTimeout(0)`), or a worker. Read files lazily.
4. `update` keeps what the user did: camera, scroll, expanded and pinned things. Unchanged cards are not rebuilt.
5. No network, no `eval`, no globals other than one namespace of your own. `destroy` leaves nothing behind.
6. UI strings through `studio.t` (add keys to both `app/i18n/ru.json` and `en.json`), or plain English for a view of
   one's own.
