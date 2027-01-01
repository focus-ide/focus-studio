// How a consultation goes. Round 1: each thinks alone and sees nobody. Then each is given the words of the others and says where it agrees and where not; those who have an objection
// to answer then speak once more, no third time. Then the first of the team writes the one answer. One who is alone from the beginning answers at once. Whoever drops out is gone on without. Plain rules over plain data: consults.ts starts the programs.
import type { ConsultAsk, ConsultSay } from "../../expertTypes";

/** So many times they answer each other at most. */
const REPLIES = 2;
/** What comes next: who speaks now, side by side; or that it is over - with the answer, or because nobody is left (onlyThoughts). */
export type Next = { k: ConsultSay["k"]; round: number; seats: number[] } | { over: "done" | "nobody" };
type Talk = Pick<ConsultAsk, "seats" | "says">;

/** Those who have not dropped out. */
export const present = (a: Talk): number[] => a.seats.flatMap((s, i) => (s.state === "out" ? [] : [i]));
/** One is enough to go on. hurry: there is no time for one more round, the answer is written out of what was said. */
export function next(a: Talk, hurry = false): Next {
  const here = present(a), said = (seat: number, round: number) => a.says.find((s) => s.seat === seat && s.round === round);
  if (a.says.some((s) => s.k === "answer")) return { over: "done" };
  if (!here.length) return { over: "nobody" };
  if (here.length === 1 && !a.says.length) return { k: "answer", round: 1, seats: here };
  const first = here.filter((i) => !said(i, 1));
  if (first.length) return { k: "first", round: 1, seats: first };
  for (let round = 2; round <= 1 + REPLIES && here.length > 1 && !hurry; round++) {
    // once more only those who have an objection of somebody else to answer: the one who alone does not agree has heard them all
    const hears = round === 2 ? here : here.filter((i) => here.some((j) => j !== i && !said(j, round - 1)?.agrees));
    const wait = hears.filter((i) => !said(i, round));
    if (wait.length) return { k: "reply", round, seats: wait };
  }
  return { k: "answer", round: Math.max(...a.says.map((s) => s.round)) + 1, seats: here.slice(0, 1) };
}
/** Nobody was left to write the one answer, but some have said what they think: that is what the one who asked gets then. */
export const onlyThoughts = (a: Pick<ConsultAsk, "state" | "says">) => a.state === "done" && !a.says.some((s) => s.k === "answer");
/** The words of each as they are, round by round. */
export const thoughts = (a: Talk): string => a.says.filter((s) => s.k !== "answer" && s.text).sort((x, y) => x.round - y.round || x.seat - y.seat).map((s) => `## ${a.seats[s.seat].name}${s.k === "reply" ? `, ${s.round}` : ""}\n\n${s.text}`).join("\n\n");
/** The words of the others that one has not been given yet: with its own last word it answered those of the rounds before. Those of one who has dropped out since are among them. */
export function unseen(a: Talk, seat: number): ConsultSay[] {
  const own = Math.max(0, ...a.says.filter((s) => s.seat === seat).map((s) => s.round));
  return own ? a.says.filter((s) => s.seat !== seat && s.round >= own).sort((x, y) => x.round - y.round || x.seat - y.seat) : [];
}
/** Of several ways the answer has to choose one: its first line holds nothing but that one's name in [brackets]. undefined: it does not say which. */
export function readWay(text: string, ways: string[]): { way: string; text: string } | undefined {
  const [first, ...rest] = text.trim().split(/\r?\n/), said = /^[\s*_`#>"']*\[([^\[\]]+)\][\s*_`"'.:]*$/.exec(first)?.[1].trim().toLowerCase(), way = ways.find((w) => w.toLowerCase() === said);
  return way === undefined ? undefined : { way, text: rest.join("\n").trim() };
}
/** "AGREE" alone in the first line: it goes along with the others, what follows is all it adds. */
export function readReply(text: string): { text: string; agrees?: true } {
  const [first, ...rest] = text.trim().split(/\r?\n/);
  return /^[\s*_`#"']*AGREE[\s*_`"'.!:]*$/.test(first) ? { text: rest.join("\n").trim(), agrees: true } : { text: text.trim() };
}
