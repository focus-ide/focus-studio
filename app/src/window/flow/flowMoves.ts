// What moves in the Workflow frame: a step that grows with its chat knows its way, the frame takes a step of all of them at once and places the whole
// scheme by what they are now (flowFrame.ts); a stage that opens or folds: the parts slide to their new places there.

export const MOVE_MS = 340;
export const still = matchMedia("(prefers-reduced-motion: reduce)");
/** Slow at both ends, without going past them. */
export const ease = (x: number) => (x < 0.5 ? 4 * x ** 3 : 1 - (2 - 2 * x) ** 3 / 2);
/** So far on a way that began then, 0 to 1. */
export const along = (began: number, at: number) => (still.matches ? 1 : Math.min(1, Math.max(0, (at - began) / MOVE_MS)));
/** A step; true while there is more of it. */
export interface Moving { step(at: number): boolean }

/** A stage folded into one card, or open: as the user turned it. By itself it opens only where the user is needed, and folds when that is over. */
export class Fold {
  open = false;
  private held = false;
  private own = false;

  /** needed: the user has something to do in it; over: nothing is going on there any more. */
  see(needed: boolean, over: boolean) {
    if (this.held) return;
    if (needed && !this.open) this.open = this.own = true;
    else if (!needed && over && this.own) this.open = this.own = false;
  }
  /** Something in it is to be seen now, whatever the user made of it. */
  need() { this.held = false; if (!this.open) this.open = this.own = true; }
  turn() {
    this.open = !this.open;
    this.held = true;
    this.own = false;
  }
}
