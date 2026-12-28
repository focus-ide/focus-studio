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

/** A stage folded into one card, or open. */
export class Fold {
  open = false;
  /** The user turned it over; that holds as long as its state is this one. */
  private held?: { open: boolean; was: string };
  private state?: string;

  /** What it is to be in this state, by itself: open. */
  see(state: string, open: boolean) {
    this.state = state;
    if (this.held?.was !== state) this.held = undefined;
    this.open = this.held?.open ?? open;
  }
  /** What the user made of it does not hold any more. */
  free() { this.held = undefined; }
  turn() {
    this.held = { open: !this.open, was: this.state ?? "" };
    this.open = !this.open;
  }
}
