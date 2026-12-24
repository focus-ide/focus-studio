# Focus skins: how a skin is built

This file is for anyone (and their Claude) who wants to make their own Focus skin. Everything needed is here and in the
built-in skin folders next to this file; no Focus sources are required.

## Where skins live

- **Built-in skins**: the folder this file is in (`resources/skins/` next to `Focus.exe`; macOS:
  `Focus.app/Contents/Resources/skins/`). Do not edit them: an update replaces them. Copy them instead.
- **Your own skins**: `%APPDATA%\Focus\skins\` (macOS: `~/Library/Application Support/Focus/skins/`). Focus creates
  the folder on first start; "Open skins folder…" at the bottom of every skin list opens it.

Every subfolder with a `skin.json` and a `skin.css` is one skin. Your skins appear in every skin list (right click on
a tab; the skin chooser in Settings → Projects) after the built-in ones.

**Live editing**: Focus watches your skins folder. Save `skin.css`, `skin.json` or a picture and every tab wearing that
skin changes at once, without a restart. A broken `skin.json` (invalid JSON) hides the skin until it is fixed.

## Quick start

1. Copy a built-in skin folder that is close to what you want (for example `skin-9`, a dark skin with a window
   picture) into your skins folder and rename it, e.g. `my-skin`.
2. Open `skin.json` and set `"name": "My skin"`.
3. Pick the skin for a project (right click on one of its tabs), then edit `skin.css` and watch it change.

A copy works as it is: in your skins Focus rewrites every `[data-skin="..."]` selector to the skin's own id.

## skin.json

```json
{
  "name": { "en": "My skin", "ru": "Мой скин" },
  "order": 100,
  "preview": "preview.png",
  "textures": { "window": "bg.jpg", "panel": "panel.png", "pattern": "pattern.png" }
}
```

| field | meaning |
|---|---|
| `name` | Name in the skin lists: a plain string, or `{ "en": "...", "ru": "..." }` (picked by the UI language). Built-in skins use translation keys such as `"skin.skin-9"`; your skins use plain text. |
| `order` | Sort order within its group (smaller first; default 100). Your skins always come after the built-in ones. |
| `preview` | Optional picture shown in the lists instead of the drawn mini-preview (about 40x24 px shown; give it 2-3x). |
| `textures.window` | Picture behind the whole window (default file name `bg.png`). See "Textures" below. |
| `textures.panel` | Picture laid over every card, the terminal and dialogs (default `panel.png`). Usually a subtle grain or noise with transparency. |
| `textures.pattern` | Picture tiled over the window picture (no default; only when named). |
| `light` | `true` for a light skin (dark words on light ground). The chat, the colours of code on the map, the terminal palette and the board then turn light by themselves; the skin sets the rest. |

A texture counts only when its file really exists, so the default names do nothing when there is no such file.

The skin id is `user-<folder name>` (characters other than letters, digits, `_`, `-` become `_`). The project
remembers the id: renaming the folder makes projects fall back to the default skin until you pick it again.

## skin.css

A skin sets CSS variables under its own selector and changes nothing else about the layout:

```css
[data-skin="user-my-skin"] {
  --bg: #0b0f14;
  --accent: #2bc8e0;
  /* ... */
}
```

Every variable has a default (the "Focus" look); set only what you change. A few decorative extra rules are fine, also
under the skin selector, e.g. `[data-skin="user-my-skin"] .gp-root { background: ...; }`, but keep to colors,
backgrounds, borders and shadows: layout (sizes, positions, display) must not depend on the skin.

Relative `url(...)` in your `skin.css` point into the skin folder (`url("grain.png")`). Pictures as
`data:image/svg+xml,...` work too and are what the built-in skins use for drawn art.

Colors may be any CSS color: `#rrggbb`, `#rrggbbaa`, `rgba()`, `color-mix()`. Values marked "background" accept any
CSS background value: colors, gradients, `url()`, several layers separated by commas.

### Type

| variable | affects |
|---|---|
| `--font-ui` | Font of the whole interface. |
| `--font-mono` | Font of the terminal, code and diffs. |
| `--font-size` | Base text size (default 13px). |
| `--title-weight` | Weight of panel titles. |
| `--part-title-case`, `--part-title-size`, `--part-title-spacing` | Small caption titles of the git parts: `text-transform`, size, letter spacing. |

### Window and background

| variable | affects |
|---|---|
| `--bg` | Base window color, under everything. |
| `--win-art` | Background (layers): drawn art over `--bg` behind the panels (gradients, glows, SVG). `none` by default. |
| `--tex-shade` | Color laid over the window picture to darken it so text stays readable (default `rgba(0,0,0,.35)`). Only with `textures.window`. |
| `--tex-blur` | How much the window picture is blurred under the cards (default 10px). Only with `textures.window`. |

`--tex-window`, `--tex-panel`, `--tex-pattern`, `--tex-scrim` are made by Focus from `skin.json` textures; do not set them.

### Cards and glass (git parts, terminal, input, the view on the right, file list)

| variable | affects |
|---|---|
| `--gap` | Space between cards. |
| `--card-bg` | Plain card color (used where a single color is needed: previews, fades). |
| `--card-fill` | Background of the cards. **With a window picture it must be a gradient or image, not a plain color** (see below). Default `linear-gradient(var(--card-bg), var(--card-bg))`. |
| `--card-active` | Background of the active (open) git part. |
| `--card-deco` | Background layer over the card fill (glows, stripes); `none` by default. |
| `--card-border`, `--card-active-border` | Card frame; frame of the active git part. |
| `--card-radius` | Corner radius of cards. |
| `--card-shadow` | `box-shadow` of cards (inset bevels and outer glow). |
| `--head-bg` | Background of card headers and the status strip. **Gradient or image** when the skin has a window picture. |
| `--term-bg` | Terminal background color. Its alpha sets how much the window picture shows through (see "Glass"). |
| `--term-deco` | Background layer over the terminal fill (e.g. a corner mark); `none` by default. |
| `--term-fg`, `--term-cursor`, `--term-sel` | Terminal text, cursor, selection. |
| `--term-black`, `--term-red`, `--term-green`, `--term-yellow`, `--term-blue`, `--term-magenta`, `--term-cyan`, `--term-white` and `--term-bright-<same>` | Optional terminal ANSI palette (needed for a light skin). |

### Text and accent

| variable | affects |
|---|---|
| `--text`, `--text-strong`, `--text-dim`, `--text-mute`, `--placeholder` | Main text; emphasized; secondary; faint; empty-field hint. |
| `--accent`, `--accent-text`, `--accent-soft`, `--accent-2` | Accent color (also the tab's marker); accent used as text; soft accent background; second accent. |
| `--link`, `--link-strong` | Links. |
| `--ok`, `--warn`, `--danger`, `--info`, `--err-text`, `--note-text` | State colors. |
| `--danger-fill`, `--danger-fill-hi` | Background of dangerous buttons and their hover. |
| `--split-hi` | Highlight of a divider being dragged. |

### Tabs and the tab bar

| variable | affects |
|---|---|
| `--bar-bg`, `--bar-art`, `--bar-border` | Tab bar color; background layer over it; its bottom line. |
| `--tab-text`, `--tab-on-bg`, `--tab-on-text`, `--tab-hover`, `--tab-sep` | Tab text; active tab background and text; hovered tab; separators. |

### Buttons, fields, lists, popups

| variable | affects |
|---|---|
| `--btn-bg`, `--btn-hover`, `--btn-text`, `--btn-border`, `--btn-radius` | Ordinary buttons (backgrounds may be gradients). |
| `--btn-primary`, `--btn-primary-hi`, `--btn-primary-text`, `--btn-primary-border`, `--btn-primary-glow` | Main action buttons: background, hover, text, frame, `box-shadow`. |
| `--field-bg`, `--field-border`, `--field-text` | Text fields and selects. |
| `--hover`, `--hover-solid` | Hovered list row (`--hover-solid` must be opaque: fades end in it). |
| `--sel`, `--sel-text`, `--sel-sub` | Selected row, its text and second line. |
| `--divider` | Thin lines between rows and parts. |
| `--count-bg`, `--count-text` | Small count badges. |
| `--scroll`, `--scroll-hi` | Scrollbar thumb and its hover. |
| `--pop-bg`, `--pop-border`, `--pop-shadow`, `--pop-radius` | Dialogs, menus, settings. |
| `--backdrop` | Dimming behind a dialog. |
| `--tip-bg`, `--tip-border` | Tooltips. |

### The view on the right (change map) and code

| variable | affects |
|---|---|
| `--view-bg` | Background (layers) of the map. Its alpha matters for glass, like `--card-fill`. |
| `--view-bg-solid` | Opaque color of the map (canvas, fades). |
| `--view-head-bg` | Map header. |
| `--view-line` | Lines and frames on the map. |
| `--view-text`, `--view-title`, `--view-sub`, `--view-label` | Map text, titles, secondary text, labels. |
| `--view-icon` | Icons on the map. |
| `--view-btn-bg`, `--view-btn-border`, `--view-btn-text` | Map buttons. |
| `--view-panel-bg` | Panels floating over the map. |
| `--view-chip-bg`, `--view-chip-border`, `--view-chip-glow`, `--view-chip-text` | Chips (small tags) on the map. |
| `--view-group-bg`, `--view-group-border` | Group frames around cards. |
| `--view-card-a`, `--view-card-b`, `--view-card-mix` | Change cards: gradient from `a` to `b`, each mixed with the card's own color by `--view-card-mix`. |
| `--view-card-text`, `--view-card-title`, `--view-card-why`, `--view-card-file` | Text on change cards: body, title, the "why" line, file name. |
| `--view-card-radius`, `--view-card-edge` | Change card corners; their light edge. |
| `--view-code-bg`, `--view-code-border` | Code blocks and diffs. |
| `--view-pop-bg` | Popups over the map. |
| `--view-diff-add`, `--view-diff-add-bg`, `--view-diff-del`, `--view-diff-del-bg` | Added / removed lines in diffs: text and background. |
| `--view-st-new`, `--view-st-mod`, `--view-st-del` | File status marks: new, modified, deleted. |

## Textures and the blurred window picture

With `textures.window` the picture covers the whole window (`center / cover`), darkened by `--tex-shade`, with
`textures.pattern` tiled on top. Under the cards Focus puts a still, blurred copy of the same picture (blurred by
`--tex-blur`, made once per window size), so the cards look like frosted glass over it. That copy is added as the
**last background layer** of every card, after `--card-fill` / `--head-bg`. CSS allows a plain color only as the last
layer, so in a skin with a window picture:

- `--card-fill`, `--card-active`, `--head-bg` must be gradients or images, never plain colors. For a flat color write
  `linear-gradient(#1b1b1c, #1b1b1c)` or `linear-gradient(rgba(18, 32, 40, .9), rgba(18, 32, 40, .9))`.
- Give fills some transparency, otherwise the picture never shows.

Pictures: JPG or PNG, about 1920x1080 for the window; panel and pattern textures small and seamless.

## Glass

How much of the blurred picture shows through is the alpha of the fills: `--term-bg` sets the terminal's transparency,
and Focus makes the git cards and the map let the picture through by the same amount (it reads the alpha of the last
layer of `--card-fill` and `--view-bg` and adjusts their opacity to match the terminal). So:

- more glass: lower the alpha of `--term-bg` (e.g. `rgba(8, 12, 16, .6)`);
- more solid: raise it towards 1;
- keep `--card-fill` and `--view-bg` semi-transparent gradients so the match has room to work.

Without a window picture there is nothing to show through and all fills are drawn as written.

## Checks before you are done

- Text stays readable on every card (contrast of `--text` against `--card-fill` and `--term-bg`).
- Hover and selection (`--hover`, `--sel`) are visible but do not hide text.
- Open a dialog (all earlier tabs), a menu, the settings: `--pop-*` and `--field-*` fit the skin.
- Look at the change map: `--view-*` match the rest.
