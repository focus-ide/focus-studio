// The hint of a 3D view: one mouse, each of its buttons in the colour of what it does. Seen well for a moment, then pale; the button that is at
// work now is a little lighter than the rest, no more than that.
const ACTS = {
  turn: '<path d="M12 6.700l5 2.700v5.400l-5 2.700-5-2.700V9.400zM7 9.400l5 2.700 5-2.700M12 12.100v5.400"/><path d="M3.300 8.700A9.700 9.700 0 0 1 20 6.300M20.700 15.300A9.700 9.700 0 0 1 4 17.700"/><path d="M20.300 2.700v3.800h-3.800M3.700 21.300v-3.800h3.800"/>',
  light: '<path d="M9.500 21l-3.400-1.900v-3.700l3.400-1.900 3.400 1.900v3.700zM6.100 15.400l3.400 1.900 3.400-1.900M9.500 17.300V21"/><circle cx="17.500" cy="7" r="2.300"/><path d="M17.500 1.800v1.400M17.500 10.800v1.400M12.300 7h1.400M21.300 7h1.400M13.800 3.300l1 1M20.200 9.700l1 1M21.200 3.300l-1 1"/><path d="M10.600 5.300A9.500 9.500 0 0 0 2.300 12.600M20.600 14.200a9.500 9.500 0 0 1-3.800 5"/><path d="M1 9.800l1.200 3.100 3-1.300"/>',
  move: '<path d="M12 2.500v19M2.500 12h19M9 5.300l3-2.800 3 2.800M9 18.700l3 2.800 3-2.800M5.300 9l-2.800 3 2.800 3M18.700 9l2.800 3-2.800 3"/>',
  near: '<circle cx="10.500" cy="10.500" r="7"/><path d="M15.700 15.700l5.300 5.300M10.500 7.500v6M7.500 10.500h6"/>',
};
/** Seen well for so long at first; the wheel counts as at work for so long after its last step. */
const FRESH = 2600, WHEEL = 500;

/** hold: the button that works from now on: "turn", "light", "move", nothing: none; wheel: it is turned. */
export function mouseHint(box, t) {
  const el = document.createElement("div"), act = (name, tip, at) => `<g class="act ${name}" transform="${at}"><title>${tip}</title><rect class="hit" width="24" height="24"/>${ACTS[name]}</g>`;
  el.className = "mouse fresh";
  el.innerHTML = `<svg viewBox="0 0 92 46"><g transform="translate(37 14)"><path class="turn key" d="M9 1.200A7.800 7.800 0 0 0 1.200 9v2.300H9z"/><path class="light key" d="M9 1.200A7.800 7.800 0 0 1 16.800 9v2.300H9z"/>` +
    `<g class="body"><rect x="1.200" y="1.200" width="15.600" height="23.600" rx="7.800"/><path d="M1.200 11.300h15.600M9 1.200v10.100"/></g><rect class="wheel key" x="7.200" y="3.600" width="3.600" height="6.200" rx="1.800"/></g>` +
    act("turn", t.byLeft, "translate(8 13) scale(.92)") + act("light", t.byRight, "translate(62 13) scale(.92)") + act("move", t.byMiddle, "translate(28.500 0) scale(.5)") + act("near", t.byWheel, "translate(50 0) scale(.5)") + "</svg>";
  box.append(el);
  setTimeout(() => el.classList.remove("fresh"), FRESH);
  let held = "", timer = 0;
  const show = (what) => { el.dataset.on = what; };
  return {
    hold(what = "") { held = what; clearTimeout(timer); show(what); },
    wheel() { if (held) return; show("near"); clearTimeout(timer); timer = setTimeout(() => show(held), WHEEL); },
  };
}
