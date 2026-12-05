# Ripples («Круги на воде»)

What does this edit touch? One change sits in the center as a card (label, why, file:line). Every other change of
the sheet sits on an oval ring by its link distance from it:

- ring 1 — linked to the focus by an edge; ring 2 — two steps; … ring 4 holds everything further ("4+ steps");
- the same class / method counts as a weak step (dotted grey line, the chip a bit fainter);
- changes with no path to the focus rest in the outer "not linked" band, small and dim (dots in 2–3 rows when many).

Angles follow the meaning groups: each group is a sector (tint, a colored arc at the rim, the group name and its
outer group / type above it). Without groups the sectors are folders. Edges keep the map's colors: calls solid,
field dotted, event dashed, inspector double line; edges between chips far apart in angle stay faint until hovered.
The ring labels on the left say "1 step · 4", "2 steps · 3", "not linked · 21".

A new focus sends one ripple outward (each ring and its chips light up as it passes) and the chips glide to their new
rings; then everything stops. At rest nothing animates.

## Controls

- click a change — it becomes the focus (and is selected in the window); "← name" at the top left goes back;
- double-click a change or the card — open the file at its line; click the card's file line — open;
- hover — tooltip (label, file:line, why, its links, the way to the focus) and the shortest path lights up;
- wheel — zoom to the cursor; drag — move; double-click empty space — fit.

Default focus: the most linked change; the focus is kept in the view state (`studio.saveViewState`).
