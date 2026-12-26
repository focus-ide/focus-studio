// The time the computer slept. Programs were silent then because nothing ran, so whoever counts silence by the clock is told how long it was
// and leaves it out. No event of the system is needed: a clock that is looked at every second or two jumps.
import { log } from "./log";

const JUMP_MS = 15_000;
let last = Date.now();
const heard: ((gap: number) => void)[] = [];

/** A look at the clock. Whoever is about to judge a silence calls it first: after a sleep nobody knows whose timer comes first. */
export function lookAtClock() {
  const now = Date.now(), gap = now - last;
  last = now;
  if (gap < JUMP_MS) return;
  log(`the computer slept, or nothing ran: ${Math.round(gap / 1000)} s`);
  for (const f of heard) f(gap);
}
setInterval(lookAtClock, 2000).unref();
/** gap: so many milliseconds were slept through. */
export const onWake = (f: (gap: number) => void) => { heard.push(f); };
