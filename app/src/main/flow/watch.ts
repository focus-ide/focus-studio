// Those who look on beside the way of the work: what they are told of it, and what a remark of theirs has to be - a flag in a few words for the user, all the rest for the one who mends it.

/** What one who looks on is told of its part. */
export const WATCH_WORDS = 6;
export const watchWords = (of: string) => `You only look on: the work goes on without you, nobody waits for you, and you send nothing back. Each thing that is wrong with [${of}] is one remark, points: [{ what, where, why }]. what is a flag for the user, at most ${WATCH_WORDS} words that anybody understands ("square steering wheel", ` +
  `"no dirt"), in the language of the task. why is for the one who mends it, should the user want that: all that is needed to do it right, with numbers and places. Name what matters to the thing as a whole, the worst first; of a trifle say nothing. Nothing wrong: no points, and the text says so in a few words.`;
/** Why a remark of one who looks on is not taken. */
export function wrongFlag(what = "", why = ""): string | undefined {
  const n = what.trim().split(/\s+/).filter(Boolean).length;
  if (!n) return "A remark says what is wrong: points: [{ what, where, why }].";
  if (n > WATCH_WORDS) return `"${what}" has ${n} words. what is a flag for the user, at most ${WATCH_WORDS} words ("square steering wheel"); all the rest goes into why.`;
  return why.trim() ? undefined : `"${what}": why is missing. It is for the one who mends it: what exactly is wrong, where, and how it is to be.`;
}
