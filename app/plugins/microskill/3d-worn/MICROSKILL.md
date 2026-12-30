# Is the thing worn or held
Decide it before anything is built: a thing for a body is built round that body.
1. Look at the task and the chosen picture: does somebody put it on, hold it in the hands, sit in it, or does it stand by itself?
2. By itself: say so and why, in one line, and go on. Do not ask for a body to be on the safe side.
3. Worn or held: were a body and its skeleton given? If not, ask the lead for them, and say what for. Do not make up a body and do not take one from elsewhere.
4. **Whose eyes?** Also for a thing that stands by itself: from where is it looked at closest?
   - held: the eyes of the one who holds it;
   - worn: not the wearer's eyes, they are inside the helmet, but the nearest camera that looks at it: the equipment screen, another player;
   - standing: the one who works at it. This goes into `seen.json` with the blockout: `{ "eye": [x, y, z], "look": [x, y, z], "side": "left", "why": "..." }`, in **millimetres**, not metres, y up, in the coordinates of the .glb; `side` is the side of the thing turned to the eyes. Take it from the task, the game's camera or the head of the body, else by the way it is used, and write in `why` what it rests on. The sheets, the layout and the painter go by it.
5. With the body in hand: is it the right one (which sex, which size, how many different ones must it fit), in which pose does it stand, in which units? Name for each part the bone it goes with: hard parts exactly one, with full weight, or metal bends like cloth; soft parts the bones of what lies under them. A plate over a joint belongs to one side of it.
6. **What else is worn or held with it?** The layers under and over it and their order (shirt, collar, shoulder plate, strap), the neighbours it must not run into. For the hands: both of them if it takes two, and in the thickest glove it will meet; the room inside a guard, a ring or a handle is measured with that glove. How much of the view does it cover when carried, and when used?
7. **What moves on it?** For every part that is `loose` in the plan settle axis and way before building: how far may it go before it meets body, neighbour or shell? This goes into `moves.json` with the blockout.
8. Say what has to be left free: eyes, mouth, neck, fingers, the way of the arms, and what will be hidden under it: hair, ears.
