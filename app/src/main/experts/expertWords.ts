// What Focus says to the AIs of an expert: who they are and what they may do, the question, the words of the others.
import type { ConsultAsk, ConsultSay } from "../../expertTypes";
import { microskill, microskillWords } from "../flow/microskills";
import type { Card } from "./cards";
import { unseen } from "./council";

/** What holds for the whole conversation of one of them. seat: which of the names is its own; here: who takes part. */
export function roleWords(c: Card, names: string[], seat: number, here: boolean[]): string {
  const team = names.filter((_n, i) => i !== seat && here[i]);
  return [
    `You advise. An AI that works for a user has come to a fork and asks for advice. You are ${names[seat]}${team.length ? `, one of a team; over the same question think: ${team.join(", ")}` : ""}. ` +
    "You read and think, the work is done by others: you cannot change files, run what changes something or ask anybody anything, and whatever is not allowed is refused at once. What you lack to know, name in your answer. " +
    "Only your last message is taken: write it as the answer itself, in the language of the question, without a word on how you came to it.",
    c.words,
    microskillWords(c.microskills.map((id) => ({ id, text: microskill(id).text }))),
  ].filter(Boolean).join("\n\n");
}
const block = (head: string, text: string) => `=== ${head} ===\n${text}\n=== the end of: ${head} ===`;

const ALONE = "Think it over alone first: the others do not see your words before each has said its own, nor you theirs.";
const REPLY = "The others have thought it over too, their words are above. Weigh them: where do you agree, where not and why, what did they see that you did not, what did they miss? Change your mind for a reason only.\n" +
  "If you agree in all that matters, begin your message with a line that holds the one word AGREE; what is left to add may follow. Else say what you hold against it and what is new, without repeating yourself.";
const ANSWER = "Now write the one answer of the team to the one who asked: they read nothing else of what was said here. In this order: the decision; why; what breaks and how that will show; the first step; " +
  "a part of its own on where you did not agree - who holds what and why, as they said it and not smoothed over, or that all of you agree; what nobody has checked.";
const SOLO = "Write your answer to the one who asked: the decision; why; what breaks and how that will show; the first step; what you have not checked.";

const timeWords = (ms: number) => `You have ${ms >= 120_000 ? `${Math.floor(ms / 60_000)} minutes` : `${Math.max(1, Math.floor(ms / 10_000)) * 10} seconds`} for this turn, reading and thinking included. Say what you have by then: nobody waits for one who is late, it drops out and its words are lost.`;
/** Which way the work goes on is read out of the first line. */
const wayWords = (ways: string[]) => `THE FIRST LINE of your message holds one of these and nothing else, in its brackets; it decides where the work goes: ${ways.map((w) => `[${w}]`).join(" or ")}. Your answer begins in the line after it.`;
/** ... for one that did not write it so. ms: so long it may take. */
export const wayAgain = (ways: string[], ms: number) => `Your message does not begin with the line that decides where the work goes, so it cannot go on. Write the whole answer once more. ${timeWords(ms)} ${wayWords(ways)}`;

/** What one of them is told for a turn. dirs: where the work lies; anew: its conversation begins with this (its first one was lost, or there was none), so it is told all it has to know; before: what the same AI asked earlier; ways: the answer has to choose one of them; ms: so long it may take. */
export function turnWords(a: ConsultAsk, seat: number, k: ConsultSay["k"], o: { dirs: string[]; names: string[]; anew: boolean; before: ConsultAsk[]; ways?: string[]; ms: number }): string {
  const own = a.says.filter((s) => s.seat === seat), heard = o.anew ? a.says.filter((s) => s.seat !== seat && s.round < (own.at(-1)?.round ?? 0)) : [];
  const told = o.anew ? o.before.flatMap((x) => { const said = x.says.find((s) => s.k === "answer"); return said ? [block(`question #${x.no}, asked earlier`, x.question), block(`the answer to #${x.no}`, said.text)] : []; }).slice(-6) : [];
  const say = (s: ConsultSay) => block(`${o.names[s.seat]}${s.agrees ? ", agrees" : ""}`, s.text || "Nothing to add.");
  return [
    ...(told.length ? ["The same AI has asked before:", ...told] : []),
    ...(!own.length || o.anew ? [`QUESTION #${a.no}`, a.question, a.files.length ? `Look at these files:\n${a.files.map((f) => `- ${f}`).join("\n")}` : "",
      o.dirs.length ? `The work lies in: ${o.dirs.join(", ")}. You may read there, by full paths; a project's own rules are in its CLAUDE.md or AGENTS.md. Into the git repositories there you look with the tool git: history, branches, differences, who wrote a line. The web is open to you.` : "No folder is open to you, the question is all there is. The web is open to you."] : []),
    ...(o.anew ? [...heard, ...own].sort((x, y) => x.round - y.round).map((s) => (s.seat === seat ? block("what you said yourself", s.text || "You agreed.") : say(s))) : []),
    ...unseen(a, seat).map(say),
    k === "first" ? ALONE : k === "reply" ? REPLY : a.says.some((s) => s.seat !== seat) ? ANSWER : SOLO,
    timeWords(o.ms), k === "answer" && o.ways ? wayWords(o.ways) : "",
  ].filter(Boolean).join("\n\n");
}
