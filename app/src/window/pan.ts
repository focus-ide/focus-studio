// What is larger than its frame goes along with the hand while the middle button is held, wherever it was taken. The browser's own scrolling by that button
// is off there.

/** A page inside of it hears the mouse alone (modelBox.ts): it tells by this event where on the screen the hand is, null: it let go. */
const HAND = "pan-hand";
type Hand = { x: number; y: number } | null;
export const panFrom = (el: HTMLElement, at: Hand) => el.dispatchEvent(new CustomEvent<Hand>(HAND, { bubbles: true, detail: at }));

/** Points of the screen in one of the page, which the user may have made larger. (The window's own borders are no zoom.) */
const zoom = () => { const k = outerWidth / innerWidth; return Math.abs(k - 1) < .04 ? 1 : k; };

export function panByHand(box: HTMLElement) {
  let from: { x: number; y: number; left: number; top: number; id?: number } | undefined;
  const go = (x: number, y: number, id?: number) => {
    if (!from) { from = { x, y, left: box.scrollLeft, top: box.scrollTop, id }; box.classList.add("panned"); return; }
    const left = from.left + from.x - x, top = from.top + from.y - y;
    box.scrollLeft = left;
    box.scrollTop = top;
    // at the end of the way it is held anew: back it goes at once
    if (Math.abs(box.scrollLeft - left) > 2) Object.assign(from, { x, left: box.scrollLeft });
    if (Math.abs(box.scrollTop - top) > 2) Object.assign(from, { y, top: box.scrollTop });
  };
  const drop = () => { from = undefined; box.classList.remove("panned"); };
  box.addEventListener("mousedown", (e) => { if (e.button === 1) e.preventDefault(); }, true);
  box.addEventListener("pointerdown", (e) => {
    if (e.button !== 1) return;
    e.stopPropagation();
    drop();
    box.setPointerCapture(e.pointerId);
    go(e.clientX, e.clientY, e.pointerId);
  }, true);
  box.addEventListener("pointermove", (e) => { if (from && e.pointerId === from.id) go(e.clientX, e.clientY); });
  for (const type of ["pointerup", "pointercancel", "lostpointercapture"] as const) box.addEventListener(type, (e) => { if (from && e.pointerId === from.id) drop(); });
  box.addEventListener(HAND, (e) => {
    const at = (e as CustomEvent<Hand>).detail, k = zoom();
    if (at) go(at.x / k, at.y / k); else drop();
  });
}
