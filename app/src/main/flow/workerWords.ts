// What a participant of a workflow is told: its rules at the start, each call, a reminder.
import * as path from "path";
import type { FlowAi, FlowArrow, FlowCall, FlowCame, FlowFile, FlowGiven, FlowRun, FlowScheme } from "../../flowTypes";
import type { MemberKind } from "../../tabTypes";
import { givenOf, holds, squareOf, waysOut } from "./engine";
import { label } from "./words";

/** How each of them handles pictures. home: its program's own folder. */
const PICTURES: Record<MemberKind, (home: string) => string> = {
  claude: () => "PICTURES: open each one with Read by its full path before you judge it.",
  gemini: () => "PICTURES: open them with read_file by their full paths, MediaResolution high, several in one step so that you see them side by side.",
  codex: (home) => "PICTURES: open the ones that came with view_image by their full paths first. You draw with your built-in image_gen tool, one call of " +
    "it for each picture you are to give; pass the references as referenced_image_paths and say in the prompt what each one is for ('image 1: " +
    "the costume, keep its materials'). After each picture wait for the result, copy its file into the folder of the call at once and open the " +
    `copy. (Your program keeps what it drew in ${path.join(home, "generated_images")}, a folder for each conversation: yours only.) A picture ` +
    "seen in the terminal is not given yet. If you cannot tell which file is yours, say so with cannot, never take somebody else's.",
};

/** The rules of a participant for the whole run: they stand in place of those of an AI of the chat. mark: Focus knows its session by it. */
export function workerRules(ai: FlowAi, s: FlowScheme, o: { mark: string; home: string; program: string }): string {
  const pictures = s.parcels.some((p) => p.content.kind === "image" || p.content.kind === "any" || (p.content.files && !p.content.kind));
  return [
    `${o.mark} You work in Focus, a desktop app, as a participant of the workflow "${s.block}": AIs and the user hand named parcels to ` +
    `each other along its arrows. You are ${ai.name}. Your job, written by the workflow's author:`,
    ai.prompt,
    "HOW IT GOES: Focus types your calls into this terminal, each headed '[Focus workflow] Call N'. A call says what came to you (texts, " +
    "files by their full paths) and which parcels you may give. Names in [square brackets] are parcels. Do the work of the call and give " +
    "exactly ONE of those parcels with Focus's tool workflow_give(call, parcel, text, files): the whole result at once, nothing is " +
    "added later. If the answer says it is not taken, correct what it names and give again. Once it is taken, end your turn: no " +
    "summary, no further work; the next call comes by itself.",
    "NOBODY READS THIS TERMINAL. Do not ask questions here and do not end your turn before the parcel is given: only workflow_give passes " +
    "your work on. If the call cannot be done (something is missing, a tool fails), call workflow_give(call, cannot = what is wrong and " +
    "what you already have) and end your turn: the one who leads the workflow gets it and answers you here.",
    "MEMORY: this is one conversation from call to call. What you have opened in an earlier call you have already seen: open only what is new.",
    "FILES: those that came are read-only. Put yours into the folder the call names, under clear names; Focus keeps every version. You " +
    `work in ${o.home}. Do not start servers or anything else that goes on after your turn.`,
    ...(pictures ? [PICTURES[ai.kind](o.program)] : []),
    "TEXTS of your parcels are read by the others and by the user: write them in the language of your job above, short and to the point.",
    "Wait for the first call.",
  ].join("\n");
}

const files = (list: FlowFile[]) => list.map((f, i) => `  ${i + 1}. ${f.path}`).join("\n");
const from = (s: FlowScheme, g: FlowGiven) => (g.from === "start" ? "the task" : `from ${squareOf(s, g.from)?.who || "the user"}, round ${g.round}`);
const parcel = (s: FlowScheme, g: FlowGiven) => `[${g.parcel}], ${from(s, g)}${g.text ? `:\n${g.text}` : ""}${g.files.length ? `\n  files:\n${files(g.files)}` : ""}`;
const arrowOf = (s: FlowScheme, c: FlowCame): FlowArrow | undefined => s.arrows.find((a) => a.id === c.arrow);

/** A call as its participant reads it. note, refs: what the scheme's own code adds. dir: the folder for its files. */
export function callWords(s: FlowScheme, r: FlowRun, call: FlowCall, dir: string, note = "", refs: string[] = []): string {
  const q = squareOf(s, call.square)!, came = call.came.flatMap((c) => { const g = givenOf(r, c.given); return g ? [{ c, g }] : []; });
  const before = call.shows.flatMap((n) => (came.some((x) => x.g.no === n) ? [] : givenOf(r, n) ?? []));
  const again = came.flatMap(({ c }) => { const a = arrowOf(s, c); return a?.rounds && !c.over ? [`This is round ${(r.counts[a.id] ?? 0) + 1} of ${a.rounds}.`] : []; });
  const ways = waysOut(s, q.id).map(({ parcel: p }) => {
    const valve = s.arrows.find((a) => a.from === q.id && a.parcel === p.name && a.rounds), n = valve && (r.counts[valve.id] ?? 0) + 1;
    return `- [${p.name}]: ${holds(p)}.` + (valve ? ` It returns the work; this would be return ${n} of ${valve.rounds}${n! >= valve.rounds! ? `, the last one: it goes to ${label(s, valve.then!)} instead` : ""}.` : "");
  });
  return [`[Focus workflow] Call ${call.id}: ${q.what}.${again.length ? ` ${again.join(" ")}` : ""}`,
    ...came.map((x) => parcel(s, x.g)),
    ...(before.length ? ["Also before you:", ...before.map((g) => parcel(s, g))] : []),
    ...(note ? [note] : []), ...(refs.length ? [`Look at these too:\n${refs.map((f) => `  ${f}`).join("\n")}`] : []),
    `Give ${ways.length > 1 ? "ONE of these" : "this"} with workflow_give(call=${call.id}, parcel=...):`, ...ways,
    `The folder for your files of this call: ${dir}`].join("\n");
}

/** Its turn ended and the call is still open. */
export const nudgeWords = (s: FlowScheme, call: FlowCall) => `[Focus workflow] Call ${call.id} is still open: you ended your turn, but no parcel was given. ` +
  `What you wrote in the terminal reached nobody. Look at what is ready and give ${waysOut(s, call.square).map((w) => `[${w.parcel.name}]`).join(" or ")} with ` +
  `workflow_give(call=${call.id}, ...), or say with cannot what is in the way.`;
/** once: the call's own words again, for one that may have lost them. */
export const goOnWords = (call: FlowCall, why: string, once?: string) => `[Focus workflow] ${why} Call ${call.id} is still open: look at what is ready, ` +
  `finish it and give the parcel with workflow_give(call=${call.id}, ...).${once ? ` The call once more:\n\n${once}` : ""}`;
export const answerWords = (call: FlowCall, text: string) => `[Focus workflow] About call ${call.id}, from the one who leads the workflow:\n${text}\nGo on with the call: it is still open.`;
