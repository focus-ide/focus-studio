# Focus canvas: helpers for `canvas_draw`

`canvas_draw(code, mode = "2d" | "3d", title?)` runs JavaScript code in a sandbox of the Focus window (an iframe
without access to files or network). The tool answers with a picture of what came out, or with the error text and the
line number in your code: fix it and call again. Every call draws on a clean sheet. The code may be `async` (`await` is allowed at the top level); it
has up to 8 s to work.

The canvas is for one-off explanatory drawings. For code and edits there is the change map.

Colours everywhere: a palette name — `violet blue cyan green yellow orange red pink gray white` — or any CSS colour.
Every helper takes `{ id }`: a click on such an object selects it in Focus (`get_selection` returns the id).

## 2D (`mode: "2d"`, the default)

Available: `canvas`, `ctx` (2D context, coordinates in screen pixels), `svg` (the SVG root above the canvas),
`W`, `H` (the size), `color(c, alpha)` → a CSS colour string.

| helper | what it does |
|---|---|
| `box(x, y, w, h, { label, sub, color, fill, radius, size, id })` | a glass rectangle with a label (`\n` — a line break), `sub` — a small second line. Returns `{x, y, w, h, cx, cy}` |
| `arrow(a, b, { label, color, dashed, curve, both, head, width, id })` | an arrow between two `box`/`codeCard` (attaches to their edges) or points `[x, y]`; `curve` — the bend in px (±) |
| `text(x, y, str, { size, color, bold, mono, align, id })` | text (top left at x, y); `mono: true` — monospaced, for pseudographics |
| `codeCard(file, start, end, { x, y, w, title, highlight: [from, to], color, id })` | a code window: lines `start..end` of a project file with C# highlighting; `highlight` — light up a part |
| `readFile(file)` | `Promise<string>` — the text of a project file |
| `clear()` | erase everything |

Vector objects (`box`, `arrow`, `text`, `codeCard`) that go over the edge are shrunk into the window by the view itself.
Pixels on `ctx` are drawn in screen coordinates and are not shrunk.

## 3D (`mode: "3d"`)

Available: `THREE` (three.js r159), `scene`, `world`, `camera`, `renderer`. The scene, light, floor grid and mouse
control are already there (drag — rotate, right button/Shift — move, wheel — closer/farther). After the code the camera
fits everything drawn; `keepCamera()` — leave the camera alone (if you place it yourself). The Y axis points up.
It is redrawn only on movement; `animate(fn)` — call `fn(t)` every frame (t — seconds).

| helper | what it does |
|---|---|
| `plate(x, z, w, d, { label, color, y, h, id })` | a glass plate centred at (x, z) at height `y` (0), `h` thick (0.25); the label is at the back left edge |
| `card3d(x, y, z, { title, text, badge, color, w, id })` | a card with text, always facing the camera; `w` — the width in scene units (3) |
| `link3d(a, b, { label, color, lift, radius, id })` | a glowing arc between objects (their centres) or points `[x, y, z]`; `lift` — the arc's height |
| `lamp(x, y, z, { color, intensity, distance, size, id })` | a point light with a visible bulb |
| `label3d(x, y, z, str, { size, color, align, scale, id })` | a label, always facing the camera |
| `animate(fn)`, `fitCamera()`, `keepCamera()` | frame by frame; fit the camera; leave the camera alone |

Add your own three.js objects to `world` (`world.add(mesh)`): then the camera fits them too and the next drawing
removes them. `scene` is the scene itself (background, fog, light).
