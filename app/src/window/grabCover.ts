// What is looked at while the key of "Frame to chat" is held (marking.ts): a cover over it, so that it gets no click. A click marks a
// spot, a rectangle drawn with the mouse marks what is in it. The picture is taken at the press and stands still meanwhile.
import { h } from "./helpers.js";

/** A mark in pixels of the window; a spot has no size. */
export interface Mark { x: number; y: number; w: number; h: number }
/** The mouse moved less than this between the press and the release: a click, not a rectangle. */
export const LEAST = 6;

export const boxOf = (a: { x: number; y: number }, b: { x: number; y: number }): Mark =>
  ({ x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), w: Math.abs(a.x - b.x), h: Math.abs(a.y - b.y) });

const frame = () => new Promise((r) => requestAnimationFrame(r));

export class GrabCover {
  private readonly root = h("div", "grab-cover");
  private readonly rect = h("div", "mark-rect");
  private from?: { x: number; y: number };
  /** The mark is made: the cover goes by itself once the picture is there. */
  private made = false;

  /** over: the page's box; grab: the window's picture; done: it with the first mark. */
  constructor(over: HTMLElement, private readonly grab: () => Promise<HTMLCanvasElement | undefined>, private readonly done: (full: HTMLCanvasElement, first: Mark) => void) {
    const { root, rect } = this;
    rect.dataset.n = "1";
    rect.hidden = true;
    root.append(rect);
    over.append(root);
    for (const e of ["pointerdown", "pointermove", "pointerup", "click", "dblclick", "wheel"]) root.addEventListener(e, (x) => x.stopPropagation()); // what lies under it is not moved, turned or closed
    let picture: Promise<HTMLCanvasElement | undefined> | undefined;
    root.addEventListener("pointerdown", (e) => {
      if (e.button !== 0 || this.from) return;
      e.preventDefault(); // the keyboard stays where it is until the note takes it
      this.from = { x: e.clientX, y: e.clientY };
      root.setPointerCapture(e.pointerId);
      picture = this.shoot();
    });
    root.addEventListener("pointermove", (e) => { if (this.from) this.draw(boxOf(this.from, this.inside(e))); });
    root.addEventListener("pointerup", async (e) => {
      if (!this.from || !picture) return;
      this.made = true;
      const b = boxOf(this.from, this.inside(e)), first = b.w < LEAST && b.h < LEAST ? { ...this.from, w: 0, h: 0 } : b;
      const full = await picture;
      if (full) this.done(full, first);
      this.end();
    });
    // the button's release may never come (Alt+Tab while a rectangle is drawn): the page is not left under the cover
    for (const e of ["pointercancel", "lostpointercapture"]) root.addEventListener(e, this.lost);
    window.addEventListener("blur", this.lost);
  }
  private readonly lost = () => { if (!this.made) this.end(); };
  private end() { this.root.remove(); window.removeEventListener("blur", this.lost); }

  /** The key is let go: the cover goes, unless a mark is being made. */
  release() { if (!this.from) this.end(); }

  /** The window as it is, without the cover's own frame; then that picture lies over the page. */
  private async shoot() {
    this.root.classList.add("clear");
    await frame(); await frame();
    const full = await this.grab();
    if (full) {
      const at = this.root.getBoundingClientRect(), k = this.scale(at);
      full.style.cssText = `left:${-at.left / k}px;top:${-at.top / k}px;width:${innerWidth / k}px;height:${innerHeight / k}px`;
      this.root.prepend(full);
    }
    this.root.classList.remove("clear");
    return full;
  }

  /** It may lie in something that is drawn smaller. */
  private scale(at: DOMRect) { return at.width / (this.root.offsetWidth || at.width) || 1; }
  private inside(e: MouseEvent) {
    const b = this.root.getBoundingClientRect();
    return { x: Math.max(b.left, Math.min(b.right, e.clientX)), y: Math.max(b.top, Math.min(b.bottom, e.clientY)) };
  }
  private draw(b: Mark) {
    const { rect } = this, at = this.root.getBoundingClientRect(), k = this.scale(at);
    rect.hidden = b.w < LEAST && b.h < LEAST;
    rect.style.cssText = `left:${(b.x - at.left) / k}px;top:${(b.y - at.top) / k}px;width:${b.w / k}px;height:${b.h / k}px`;
  }
}
