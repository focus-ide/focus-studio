# Archipelago

The branch's changes as an archipelago at night, seen from above (light skins: a day sea chart).

- **Island**: a meaning group (`group` without a parent group). Nested groups are **regions** inside it: a dashed
  border with an italic name, joined to the rest of the island by an isthmus. Changes outside any group sit on
  small **islets**, one per folder (`module`).
- **Plot**: a class. Plots are cells of the island (a power diagram of the plots, with roads between them).
- **Light / house**: a change on its plot. Colour: its first mark, else the file state (new, changed). A deleted
  file is a dim **ruin**. `proposed` has a dashed ring, `past` is dimmed, `code` is neutral.
- **Sea routes**: edges between changes (or their class / group). `calls` solid, `field` dotted, `event` dashed
  (it runs only while you hover its end), `inspector` a thin double line. Edges inside one file are not drawn.
- **Stable layout**: positions come from id hashes and are kept between updates (the first layout spreads the
  islands along the panel: wide or tall); a new card takes the first free
  spot at the edge of its plot / island and drifts in from the sea ("washed ashore"), nothing else moves.
  The layout is saved with `studio.saveViewState` when the window has it, else in `localStorage`
  (`archipelago.layout.<sheet title>`).
- **Zoom shows more**: far: island names and counts; closer: region and plot names; near: card titles (label + why).

## Variations

A right click on the view picks one (view.json `variants`); the switch is in place, the camera and the selection stay.
All three use the same model and stable layout, so a change sits at the same spot in each of them and across updates.

- **Islands** (`islands`, default): the archipelago above.
- **Countries** (`countries`): a political map with no sea. Groups are countries filling the whole map: a power
  diagram of the islands' discs (the discs never overlap, so every change stays inside its country), clipped by a thin
  double frame shaped to the panel. Nested groups are provinces (dashed borders), classes are districts (hairlines
  around their towns, at closer zoom), changes are towns coloured by first mark or file state. Big calm country names;
  roads (links) only for the hovered / selected town. Double-click a country flies to it, again: everything.
- **Relief** (`relief`): a topographic map of the work. Every change raises a hill (a wide swell, a broad hill and a
  summit, higher for more changed lines from its hunks), so busy places read as mountains. Contours (marching squares
  on a modest grid, joined into smooth lines), a soft hypsometric tint with hill shading (low = calm, high = warm),
  groups as faint dashed outlines with names, changes as peaks. Computed once per update, never per frame.

## Controls

- Drag: move. Wheel: zoom to the cursor.
- Hover: a tooltip (label, file:line, why, state, marks); the card's routes light up, the rest dim.
  Hovering an island lights its coast and routes.
- Click a light: select it (`studio.select`). Double-click a light: open the file at its line (`studio.open`).
- Double-click an island: fly to it. Double-click the sea or the ⤢ button: show everything. `i`: legend.

## Files

- `view.js`: drawing of Islands, camera, input, tooltip, legend, the switch between variations. One canvas, frames
  only while something moves.
- `countries.js`, `relief.js`: the other two variations (geometry on update, drawing, labels, hit areas, legend).
- `layout.js`: graph to islands / clusters / plots / lights, stable placement, coast shapes (metaball field and
  marching squares) and plot cells.
- `strings.json`: UI strings (en, ru).
