// What moves smoothly in the Workflow frame: a square that grows with its chat, a stage that opens and folds. Each knows its way; the frame
// takes a step of all of them at once and places the whole scheme by what they are now (flowFrame.ts).

export const MOVE_MS = 340;
export const still = matchMedia("(prefers-reduced-motion: reduce)");
/** Slow at both ends, without going past them. */
export const ease = (x: number) => (x < 0.5 ? 4 * x ** 3 : 1 - (2 - 2 * x) ** 3 / 2);
/** So far on a way that began then, 0 to 1. */
export const along = (began: number, at: number) => (still.matches ? 1 : Math.min(1, Math.max(0, (at - began) / MOVE_MS)));
/** A step; true while there is more of it. */
export interface Moving { step(at: number): boolean }

/** A stage folded into its head, or open: k is how much of it is seen, 0 to 1. */
export class Fold implements Moving {
  k = 0;
  open = false;
  private way?: { from: number; at: number };
  /** The user turned it over; that holds as long as its state is this one. */
  private held?: { open: boolean; was: string };
  private state?: string;

  constructor(private readonly moves: (f: Fold) => void) {}

  /** What it is to be in this state, by itself: open. */
  see(state: string, open: boolean) {
    const first = this.state === undefined;
    this.state = state;
    if (this.held?.was !== state) this.held = undefined;
    this.go(this.held?.open ?? open, first);
  }
  /** What the user made of it does not hold any more. */
  free() { this.held = undefined; }
  turn() {
    this.held = { open: !this.open, was: this.state ?? "" };
    this.go(!this.open);
  }
  private go(open: boolean, atOnce = false) {
    if (atOnce) { this.open = open; this.k = Number(open); return; }
    if (open === this.open) return;
    this.open = open;
    this.way = { from: this.k, at: performance.now() };
    this.moves(this);
  }
  step(at: number): boolean {
    if (!this.way) return false;
    const x = along(this.way.at, at);
    this.k = this.way.from + (Number(this.open) - this.way.from) * ease(x);
    if (x === 1) this.way = undefined;
    return !!this.way;
  }
}
