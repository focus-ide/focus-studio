// The tab bar's own layout. Every tab stands where this code puts it (translateX + width), so every move glides: a
// tab dragged along the bar, from one set to the other, the neighbours making room, a close. No native flow and no
// native scroll: nothing shows a scroll bar, nothing jumps.
//
// Two sets share the bar: the left one with "+" after it, the right one pressed to the right edge. While they fit,
// every tab has its natural width; when they do not, all tabs give way to one common cap (the wide ones first), so
// both sets always fit side by side with a gap between them. No tab gets narrower than its name needs: those with no
// room wait in a list behind a button before "+" (moreTabs.ts). The tab on top is always in the bar.

const PAD_L = 4; // before the first card (it is cut upright 8 px further left)
const PAD_R = 8; // the last card's slanted top leans this far past its tab
const GAP = 8; // the least room between "+" and the right set
const MIN_W = 44; // a tab never gets narrower
const TINY_W = 84; // narrower: an inactive tab hides its cross
const READ_W = 118; // a name can still be read: when the tabs would get narrower, the last ones go into the list
const MORE_W = 74; // the list's button, and the room before it
const MORE_GAP = 4;
const HOLD_MS = 500; // after a close everyone stays put this long, then glides
const SLOT_STICK = 4; // a new slot must be this much nearer than the current one: no flicker at the boundary

/** Classes that do not change a tab's natural width (the cache key ignores them). */
const WIDTHLESS = new Set(["on", "closing", "dragging", "narrow", "tiny", "packed", "moved-err"]);

interface Slot { right: boolean; i: number; c: number }

export class TabStrip {
  private left: HTMLElement[] = [];
  private right: HTMLElement[] = [];
  private nat = new Map<HTMLElement, { key: string; w: number }>();
  private placed = new WeakSet<HTMLElement>();
  private readonly meas = document.createElement("div");
  private holdT = 0;
  private raf = 0;
  private drag?: { el: HTMLElement; slot: Slot };
  /** A tab taken from the list: it stands in its set's last place until another one is taken. */
  private guest?: HTMLElement;
  /** The bar's order changed by a drag (left set, then right). */
  onReorder?: () => void;
  /** The tabs in the list now (none: no button): its words are put on the button before the bar is laid out. */
  onPacked?: (list: HTMLElement[]) => void;

  constructor(private readonly box: HTMLElement, private readonly plus: HTMLElement, private readonly more: HTMLElement) {
    this.meas.className = "tab-meas";
    (box.parentElement ?? document.body).appendChild(this.meas); // outside the box: measuring is not a change of it
    box.append(more, plus);
    new ResizeObserver(() => this.layout(true)).observe(box);
    new MutationObserver(() => this.schedule()).observe(box, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ["class"] });
    void document.fonts?.ready.then(() => this.refresh());
  }

  /** Tabs as the bar shows them: the left set, then the right one. */
  order(): HTMLElement[] { return [...this.left, ...this.right]; }
  isRight(el: HTMLElement) { return this.right.includes(el); }

  /** A new tab at the end of the left set ("+" moves on to make room). */
  add(el: HTMLElement) {
    this.left.push(el);
    this.box.appendChild(el);
    this.unhold();
    this.layout();
  }

  /** A restored tab that was in the right set: it appears there at once. */
  setRight(el: HTMLElement) {
    if (this.right.includes(el)) return;
    this.left = this.left.filter((x) => x !== el);
    this.right.push(el);
    this.placed.delete(el);
    this.layout();
  }

  /** A tab leaves: the rest stay where they are for half a second, then glide together. The next click right after a
   *  close lands where the user aimed, not on a tab or a "+" that jumped under the mouse. */
  remove(el: HTMLElement) {
    this.left = this.left.filter((x) => x !== el);
    this.right = this.right.filter((x) => x !== el);
    this.nat.delete(el);
    el.remove();
    clearTimeout(this.holdT);
    this.holdT = window.setTimeout(() => { this.holdT = 0; this.layout(); }, HOLD_MS);
  }

  /** The font may have changed (skin): measure every tab again. */
  refresh() { this.nat.clear(); this.layout(); }

  private unhold() { if (this.holdT) { clearTimeout(this.holdT); this.holdT = 0; } }
  private schedule() { if (!this.raf) this.raf = requestAnimationFrame(() => { this.raf = 0; this.layout(); }); }

  /** Natural widths (the CSS min/max applied), measured on copies: the tabs themselves keep their transitions. */
  private measure() {
    const todo: [HTMLElement, string][] = [];
    for (const el of this.order()) {
      const key = Array.from(el.classList).filter((c) => !WIDTHLESS.has(c)).join(" ") + "\u0001" + el.textContent
        + "\u0001" + (el.querySelector(".rename") ? "r" : "");
      if (this.nat.get(el)?.key !== key) todo.push([el, key]);
    }
    if (!todo.length) return;
    const copies = todo.map(([el]) => {
      const c = el.cloneNode(true) as HTMLElement;
      c.removeAttribute("style");
      for (const k of WIDTHLESS) c.classList.remove(k);
      return c;
    });
    this.meas.replaceChildren(...copies);
    todo.forEach(([el, key], i) => this.nat.set(el, { key, w: Math.ceil(copies[i].getBoundingClientRect().width) }));
    this.meas.replaceChildren();
  }

  /** One cap for the tabs so that they fit the room (Infinity: they fit as they are). */
  private cap(list: HTMLElement[], room: number): number {
    const ws = list.map((el) => this.nat.get(el)?.w ?? 0).sort((a, b) => a - b);
    if (ws.reduce((a, b) => a + b, 0) <= room) return Infinity;
    let rest = room;
    for (let i = 0; i < ws.length; i++) {
      const c = rest / (ws.length - i);
      if (ws[i] >= c) return Math.max(MIN_W, Math.floor(c));
      rest -= ws[i];
    }
    return MIN_W;
  }

  /** The tabs of each set that stand in the bar, and those in the list. */
  private split(room: number): { L: HTMLElement[]; R: HTMLElement[]; packed: HTMLElement[] } {
    const { left, right } = this, all = this.order();
    if (all.length < 2 || all.reduce((s, el) => s + Math.min(this.nat.get(el)?.w ?? 0, READ_W), 0) <= room) {
      this.guest = undefined;
      return { L: left, R: right, packed: [] };
    }
    const n = Math.max(1, Math.floor((room - MORE_GAP - MORE_W) / READ_W));
    const nr = Math.min(right.length, Math.max(n - left.length, Math.floor(n / 2))), nl = n - nr; // half for the right set, if it needs it
    const first = [...left.slice(0, nl), ...right.slice(0, nr)];
    const take = () => {
      const g = this.guest;
      if (!g || !all.includes(g) || first.includes(g)) return { L: left.slice(0, nl), R: right.slice(0, nr) };
      if (left.includes(g)) return { L: [...left.slice(0, nl - 1), g], R: right.slice(0, nr) };
      const r = Math.max(1, nr); // room for one tab only: it is this one
      return { L: left.slice(0, n - r), R: [...right.slice(0, r - 1), g] };
    };
    const on = all.find((el) => el.classList.contains("on"));
    let { L, R } = take();
    if (on && !L.includes(on) && !R.includes(on)) {
      this.guest = first.includes(on) ? undefined : on;
      ({ L, R } = take());
    }
    return { L, R, packed: all.filter((el) => !L.includes(el) && !R.includes(el)) };
  }

  private geometry() {
    this.measure();
    const W = this.box.clientWidth, P = this.plus.offsetWidth, room = W - PAD_L - PAD_R - P - GAP;
    const { L, R, packed } = this.split(room);
    this.onPacked?.(packed);
    const M = packed.length ? MORE_GAP + this.more.offsetWidth : 0;
    const cap = this.cap([...L, ...R], room - M);
    const wOf = (el: HTMLElement) => Math.min(this.nat.get(el)?.w ?? 0, cap);
    return { W, M, wOf, L, R, packed };
  }

  /** Where a dragged tab of width w with its middle at c would go: the nearest slot of either set. */
  private slotAt(c: number): Slot {
    const d = this.drag!;
    const { W, wOf, L, R } = this.geometry();
    const w = wOf(d.el);
    const lo = L.filter((x) => x !== d.el), ro = R.filter((x) => x !== d.el);
    const slots: Slot[] = [];
    let x = PAD_L;
    for (let i = 0; i <= lo.length; i++) { slots.push({ right: false, i, c: x + w / 2 }); if (i < lo.length) x += wOf(lo[i]); }
    x = W - PAD_R - w - ro.reduce((s, el) => s + wOf(el), 0);
    for (let i = 0; i <= ro.length; i++) { slots.push({ right: true, i, c: x + w / 2 }); if (i < ro.length) x += wOf(ro[i]); }
    let best = slots[0];
    for (const s of slots) if (Math.abs(s.c - c) < Math.abs(best.c - c)) best = s;
    const cur = slots.find((s) => s.right === d.slot.right && s.i === d.slot.i);
    return cur && Math.abs(cur.c - c) - Math.abs(best.c - c) < SLOT_STICK ? cur : best;
  }

  /** Puts every tab and "+" in place. instant: no glide (the window is being resized). */
  private layout(instant = false) {
    if (this.holdT) return; // the hold's end lays out
    if (!this.box.clientWidth) return;
    const g = this.geometry(), { W, M, wOf } = g;
    const d = this.drag;
    // the sets as they will be: a dragged tab leaves a room of its width at its slot
    const seq = (list: HTMLElement[], right: boolean) => {
      if (!d) return list;
      const s = list.filter((x) => x !== d.el);
      if (d.slot.right === right) s.splice(d.slot.i, 0, d.el);
      return s;
    };
    const L = seq(g.L, false), R = seq(g.R, true);
    for (const el of g.packed) { toggle(el, "packed", true); this.placed.delete(el); }
    if (!M) this.placed.delete(this.more);
    const put = (el: HTMLElement, x: number, w: number) => {
      const first = !this.placed.has(el);
      if (first || instant) el.style.transition = "none";
      if (d?.el !== el) el.style.transform = `translateX(${x}px)`;
      if (el !== this.plus && el !== this.more) {
        toggle(el, "packed", false);
        el.style.width = `${w}px`;
        const n = this.nat.get(el)?.w ?? w;
        toggle(el, "narrow", w < n - 0.5); // squeezed: the topic gives its room to the name
        toggle(el, "tiny", w < TINY_W);
        toggle(el, "edge", el === L[0] && d?.el !== el); // the first card stands upright at the bar's left edge
      }
      if (first || instant) { void el.offsetWidth; if (d?.el !== el) el.style.transition = ""; }
      this.placed.add(el);
    };
    let x = PAD_L;
    for (const el of L) { const w = wOf(el); put(el, x, w); x += w; }
    if (M) put(this.more, x + MORE_GAP, 0);
    put(this.plus, x + M, 0);
    x = W - PAD_R - R.reduce((s, el) => s + wOf(el), 0);
    for (const el of R) { const w = wOf(el); put(el, x, w); x += w; }
  }

  /** Mouse down on a tab: past 6 px it follows the mouse along the whole bar; the others make room at the nearest
   *  slot of either set and glide there; let go, it glides into its slot. */
  startDrag(el: HTMLElement, e: MouseEvent) {
    const x0 = e.clientX;
    let grab = 0;
    const move = (ev: MouseEvent) => {
      if (!this.drag) {
        if (Math.abs(ev.clientX - x0) < 6) return;
        this.unhold();
        this.layout();
        grab = x0 - el.getBoundingClientRect().left;
        const right = this.right.includes(el), { L, R } = this.geometry();
        this.drag = { el, slot: { right, i: (right ? R : L).indexOf(el), c: 0 } };
        el.classList.add("dragging");
        document.body.classList.add("tab-dragging");
        el.style.transition = "none";
      }
      const { W, wOf } = this.geometry();
      const w = wOf(el);
      const x = Math.max(0, Math.min(W - w, ev.clientX - this.box.getBoundingClientRect().left - grab));
      el.style.transform = `translateX(${x}px)`;
      const s = this.slotAt(x + w / 2);
      if (s.right !== this.drag.slot.right || s.i !== this.drag.slot.i) { this.drag.slot = s; this.layout(); }
    };
    const up = () => {
      window.removeEventListener("mousemove", move);
      window.removeEventListener("mouseup", up);
      const d = this.drag;
      if (!d) return;
      this.drag = undefined;
      // the bar as it is seen is the order from now on; the tabs of the list come after, in theirs
      const { L, R, packed } = this.geometry(), sets = [L, R].map((s) => s.filter((x) => x !== el));
      sets[d.slot.right ? 1 : 0].splice(d.slot.i, 0, el);
      this.left = [...sets[0], ...packed.filter((x) => this.left.includes(x))];
      this.right = [...sets[1], ...packed.filter((x) => this.right.includes(x))];
      this.guest = undefined;
      el.style.transition = ""; // the CSS glide takes it from under the mouse into its slot
      this.layout();
      document.body.classList.remove("tab-dragging");
      window.setTimeout(() => el.classList.remove("dragging"), 260);
      this.onReorder?.();
    };
    window.addEventListener("mousemove", move);
    window.addEventListener("mouseup", up);
  }
}

function toggle(el: HTMLElement, cls: string, on: boolean) {
  if (el.classList.contains(cls) !== on) el.classList.toggle(cls, on);
}
