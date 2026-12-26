// A long recording goes to the model in pieces of up to half a minute (what these models are made for), so most of the text
// is ready before the person stops. Where to cut: in a pause of the speech, so that no word is torn.

/** Samples a second: what the models take and the window records. */
export const RATE = 16_000;
/** The loudness is looked at in steps of 20 ms. */
const STEP = RATE / 50;
/** In seconds. No cut before min; from then on in a pause this long, not before first; at max in the quietest place there is. */
export interface Cuts { min: number; pause: number; max: number; first: number }
/** The pieces the recording's text is made of. */
const PIECES: Cuts = { min: 12, pause: 0.6, max: 24, first: 4 };
/** The shorter ones shown while the person speaks: what is read again and again stays short, so the words come quickly. */
export const LIVE: Cuts = { min: 4, pause: 0.3, max: 9, first: 2 };
/** Nobody speaks where the loud moments are below SILENCE, or below FAINT of the recording's loudest piece, or no more than
 *  STEADY times as loud as the quiet ones (the hum of a fan); the models make words up of such a sound. */
const SILENCE = 0.0025, FAINT = 0.05, STEADY = 2.2, HUM = 0.05;

/** The loudness (root mean square) of each step. */
function loudness(x: Float32Array): Float32Array {
  const out = new Float32Array(Math.floor(x.length / STEP));
  for (let i = 0; i < out.length; i++) {
    let sum = 0;
    for (let k = i * STEP; k < (i + 1) * STEP; k++) sum += x[k] * x[k];
    out[i] = Math.sqrt(sum / STEP);
  }
  return out;
}

/** The sound's quiet and loud moments: one step in ten is quieter, one in twenty louder. */
function levels(loud: Float32Array): { low: number; high: number } {
  const sorted = Float32Array.from(loud).sort();
  return { low: sorted[Math.floor(sorted.length * 0.1)], high: sorted[Math.floor(sorted.length * 0.95)] };
}
/** How loud the speech in a piece is; 0: there is none. loudest: of the pieces before it. Looked for in every two seconds of
 *  the piece: one short word before a long silence is speech too. */
export function speech(x: Float32Array, loudest = 0): number {
  if (x.length < RATE / 5) return 0;
  const loud = loudness(x), { low } = levels(loud), part = 100;
  let high = 0;
  for (let i = 0; !i || i + part / 2 < loud.length; i += part / 2) high = Math.max(high, levels(loud.subarray(i, i + part)).high);
  return high < Math.max(SILENCE, loudest * FAINT) || (high < HUM && high < low * STEADY) ? 0 : high;
}

/** Where the first piece of what was said so far ends, in samples; 0: not yet. */
export function cutAt(x: Float32Array, { min, pause, max, first } = PIECES): number {
  if (x.length < min * RATE) return 0;
  const loud = loudness(x), { low, high } = levels(loud);
  const quiet = low + (high - low) * 0.12, need = pause * 50;
  // the last pause long enough: the piece before it is as long as it can be
  for (let i = loud.length - 1, run = 0; i >= first * 50; i--) {
    run = loud[i] <= quiet ? run + 1 : 0;
    if (run >= need && (i === first * 50 || loud[i - 1] > quiet)) return Math.round((i + run / 2) * STEP);
  }
  if (x.length < max * RATE) return 0;
  let best = 0, least = Infinity;
  for (let i = (min - 2) * 50; i + 10 <= loud.length; i++) {
    let sum = 0;
    for (let k = i; k < i + 10; k++) sum += loud[k];
    if (sum < least) { least = sum; best = i + 5; }
  }
  return best * STEP;
}
