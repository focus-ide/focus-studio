// Experts in a run: whom the AIs of a step may ask for advice and whom they have to, what they are told of it, whether a parcel may be given yet. Plain rules over plain data: run.ts asks and wakes
// (../experts/consults.ts holds the consultation), so they can be looked at without any AI.
import type { FlowAsked, FlowCall, FlowExpert, FlowGiven, FlowSquare } from "../../flowTypes";

/** Its last question to an expert in this call. */
const lastTo = (c: FlowCall, expert: string): FlowAsked | undefined => c.advice?.filter((x) => x.expert === expert).at(-1);
const heardOf = (c: FlowCall, expert: string) => !!c.advice?.some((x) => x.expert === expert && x.state === "heard");
/** Whom they had to ask and have no answer from: that of an earlier call is no answer here, one that is there and was not read neither. An expert that has no answer to give (it was stopped, too few of it came) holds nobody up. */
export function owed(q: FlowSquare, c: FlowCall): { expert: string; last?: FlowAsked } | undefined {
  for (const { expert, must } of q.advice ?? []) if (must && !heardOf(c, expert)) { const last = lastTo(c, expert); if (last?.state !== "none") return { expert, ...(last ? { last } : {}) }; }
  return undefined;
}
/** ... of these those without an answer: the parcel says so to everybody who gets it. */
export const unadvised = (q: FlowSquare, c: FlowCall): Pick<FlowGiven, "unadvised"> => {
  const all = (q.advice ?? []).flatMap(({ expert, must }) => { const last = lastTo(c, expert); return must && !heardOf(c, expert) && last?.state === "none" ? [{ expert, why: last.why ?? "" }] : []; });
  return all.length ? { unadvised: all } : {};
};

type Named = Pick<FlowExpert, "id" | "name" | "about">;
const HOW = "ask_expert(expert, question, files, minutes): they see neither this call nor your work, so put in the whole question, the full paths, what the user has decided, what you lean to and why; files: what matters outside of the tab's folder and the project, they do not see the rest; minutes, 2 to 25, when you need it soon. Then end your turn - here that is right, though nothing is given yet: " +
  "a line in this terminal wakes you, expert_answer(number) gives the answer. It is advice: weigh it, the call and the user's word go before it.";
/** What a call tells its AIs of the experts; "": they have none. */
export function adviceWords(q: FlowSquare, c: FlowCall, who: (expert: string) => Named): string {
  const line = ({ expert, must }: NonNullable<FlowSquare["advice"]>[number]) => { const x = who(expert), name = `${x.id} (${[x.name, x.about].filter(Boolean).join(". ")})`; return must ? `- You HAVE TO ask ${name} before you give: without its answer to a question put in this very call your parcel is not taken.` : `- You may ask ${name}: at a fork that matters, not for trifles.`; };
  return !q.advice ? "" : ["EXPERTS, strong AIs that read and think and change nothing:", ...q.advice.map(line), HOW, ...(c.advice ?? []).flatMap((x) => (x.no ? [`Your question #${x.no} to ${who(x.expert).id}: ${stands(x)}.`] : []))].join("\n");
}
const stands = (x: FlowAsked) => (x.state === "asked" ? "not answered yet, end your turn if you have nothing else to do: you will be woken" : x.state === "answered" ? `answered, read it with expert_answer(${x.no})` : x.state === "heard" ? `answered, you have read it (expert_answer(${x.no}) shows it again)` : `there is no answer: ${x.why}. Decide on your own`);
/** Why nothing is taken yet. */
export function owedWords({ expert, last }: NonNullable<ReturnType<typeof owed>>, who: (expert: string) => Named): string {
  const { id } = who(expert);
  return `Not taken yet. In this call you have to hear ${id} first${!last ? `: ask_expert("${id}", question, files), then end your turn, you will be woken. What you asked it in an earlier call does not count here` : last.state === "asked" ? `, and your question #${last.no} is not answered yet: end your turn, a line here wakes you. Then weigh the answer and give`
    : `: the answer to your question #${last.no} is there, read it with expert_answer(${last.no}), change what it changes, then give`}.`;
}
