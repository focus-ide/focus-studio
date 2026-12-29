# The mesh for the game
It is made from the same blockout as the high poly, with what the high poly added to the outline, so the two fit.
1. Every edge earns its place: it makes the outline, a bend, a seam or a border of materials. Take one away; nothing changes from any side - leave it out. Triangles go to the outline first, within the number of the task.
2. No long thin triangles and no fans of slivers from one corner: they flicker and cost. Even faces on curved places; on flat ones the layout does not matter.
3. Hard edges only where the surface really breaks, and every hard edge is also a seam of the UV layout. Hard edges strewn at random break the surface.
4. Holes only where they are meant; no faces turned inside out, none doubled. Do not build what is never seen.
5. Where cloth or leather bends, edge loops across the bend.
6. Fix the triangles before baking and do not change them afterwards.
7. UV: let the layout program cut and pack if there is one, then mend: cut along hard edges and where nobody looks; lay straight pieces straight, along the pixels, else the seams turn into stairs; density even, more for what is seen closest; lettering is never mirrored.
Give the number of triangles, and where the largest share went.
