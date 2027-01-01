// The experts as the AIs of the chat call them: expert_help, ask_expert, expert_answer, release_expert; and what the rules of an AI say of them. The calls come as those of the chat do (servers/toolAddress.ts).
import * as fs from "fs";
import * as path from "path";
import { inFolder, isPrivate, isWide, realPath } from "../core/folders";
import { MINUTES } from "../flow/graph";
import { answerForWorker, askByWorker, expertsFor, releaseByWorker } from "../flow/run";
import { aiOf, homeOf, type Member, projectDirs, TAB_GONE, tabs } from "../tabs/tabs";
import { card, isOn } from "./cards";
import { askExpert, ownAsk, type Put, release } from "./consults";
import { onlyThoughts, thoughts } from "./council";
import { expertList, expertsHere } from "./seats";

const QUESTION_MOST = 30_000, FILES_MOST = 30;
const said = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** The paragraph of an AI's rules; "": there is nobody to ask. */
export function expertWords(): string {
  const all = expertsHere();
  return !all.length ? "" : "EXPERTS: strong AIs that give advice: they read, think alone, talk it over among themselves and give you one answer; they change nothing. Ask at a fork that matters - a plan before it is built, a choice that is dear to undo, " +
    "a problem that does not give in - or when the user says so; not for every trifle: it is several strong AIs, minutes, and the user's limits. ask_expert(expert, question, files, minutes): they see neither the chat nor your work, so put in the whole question, the full paths, " +
    "what the user has already decided, what you lean to and why; files: what matters outside of your tab's folder and project, they do not see the rest; they can look into the git repositories there themselves, but fetch nothing: for a change to code name the branch or the commits; minutes, 2 to 25, when you need it soon (up to 5: no discussion). Then end your turn: a line in your terminal wakes you, expert_answer(number) gives the answer. The advice is yours to weigh, the user's word goes before it. They remember your earlier questions; " +
    `release_expert(expert) once the subject is closed. expert_help(name) tells more. There are: ${all.map((x) => `${x.id} - ${x.about}`).join("; ")}.`;
}

/** Which can be asked now, or all about one. Always as it is at this moment: what an AI's rules say may be old. only: of a participant of a workflow, those of its step; by: with what one asks. */
export async function help(id: string, only?: string[], by = "ask_expert"): Promise<string> {
  const all = (await expertList()).filter((x) => x.on && (!only || only.includes(x.id))), team = (x: (typeof all)[number]) => x.seats.map((s) => `${s.name}${s.effort ? `, ${s.effort}` : ""}${s.missing ? ` (cannot come: ${s.missing})` : ""}`).join("; ");
  const one = all.find((x) => x.id === id), can = all.filter((x) => !x.why), not = all.filter((x) => x.why);
  if (one) {
    return [`${one.id}: ${one.name}. ${one.about}`, ...(one.why ? [`Cannot be asked now: ${one.why}`] : []), `Who thinks: ${team(one) || "nobody"}.`,
      ...(one.skills.length ? [`Microskills: ${one.skills.map((s) => s.name).join(", ")}.`] : []), "Its instructions:", one.words].join("\n");
  }
  return [...(id ? [`There is no expert "${id}", or it is switched off.`] : []), can.length ? `Experts you can ask with ${by}:` : "There is no expert you could ask now.", ...can.map((x) => `- ${x.id}: ${x.name}. ${x.about} (${team(x)})`),
    ...(not.length ? ["Not now:", ...not.map((x) => `- ${x.id}: ${x.name}: ${x.why}`)] : [])].join("\n");
}

/** The files of a question by their full paths, or why it is not put. roots: where the work lies; hint: what to do with a file that is not found; near: where to put one whose folder is too wide. */
export function questionFiles(question: string, list: string[], minutes: number | undefined, roots: string[], hint: string, near: string): string[] | string {
  if (!question) return "Not asked: question is empty. They do not see the chat: put the whole question in.";
  if (question.length > QUESTION_MOST) return `Not asked: the question has ${question.length} characters, ${QUESTION_MOST} at most. Put what is long into a file and name it in files.`;
  if (minutes !== undefined && !(minutes >= MINUTES.least && minutes <= MINUTES.most)) return `Not asked: minutes is a number from ${MINUTES.least} to ${MINUTES.most}; leave it out for the usual time.`;
  if (list.length > FILES_MOST) return `Not asked: ${FILES_MOST} files at most. A folder may be named too.`;
  const files = list.map((f) => (path.isAbsolute(f) ? [path.resolve(f)] : roots.map((r) => path.resolve(r, f))).find((p) => fs.existsSync(p))), lost = list.filter((_f, i) => !files[i]);
  if (lost.length) return `Not asked: there is no such file: ${lost.join(", ")}. ${hint}`;
  // they may read the folder a file lies in: one that holds everything is not opened for the sake of a file
  const opened = (files as string[]).filter((f) => !roots.some((r) => inFolder(realPath(r), realPath(f)))).map((f) => ({ f, d: realPath(fs.statSync(f).isDirectory() ? f : path.dirname(f)) }));
  const wide = opened.filter((x) => isWide(x.d)).map((x) => x.f), closed = opened.filter((x) => isPrivate(x.d)).map((x) => x.f);
  if (wide.length) return `Not asked: ${wide.join(", ")} would open the whole disk or the user's whole folder to them. ${near}`;
  if (closed.length) return `Not asked: ${closed.join(", ")} would open a folder to them in which programs keep sign-ins and keys. ${near}`;
  return files as string[];
}
/** What the one who asked hears at once; files: how it names more. */
export function begun(r: Put, minutes?: number, files = "files"): string {
  const here = r.seats.filter((s) => !s.missing).map((s) => s.name), out = r.seats.filter((s) => s.missing).map((s) => `${s.name} (${s.missing})`);
  return `Asked as #${r.no}: ${r.name}${out.length ? `: begun, but NOT IN FULL: ${here.length} of ${r.seats.length} think - ${here.join(", ")}. Missing: ${out.join("; ")}. Weigh the answer accordingly; if the matter can wait and is worth all of them, ask once more later` : ` - ${here.join(", ")}`}.${r.waits ? " Another question goes first, this one waits for its turn." : ""} It takes minutes, up to ${minutes ?? MINUTES.most}. ` +
    `${r.dirs.length ? `They read in: ${r.dirs.join(", ")}. The rest they do not see` : "No folder is open to them: they see the question alone"}. If something that matters lies elsewhere, ask once more and name it in ${files}.`;
}
async function ask(m: Member, id: string, question: string, list: string[], minutes?: number): Promise<string> {
  const files = questionFiles(question, list, minutes, [homeOf(m), ...projectDirs(m)], `Give full paths, or paths from the tab's folder (${homeOf(m)}).`, "Copy it into the tab's folder and name it there.");
  if (typeof files === "string") return files;
  let r: Awaited<ReturnType<typeof askExpert>>;
  if (m.worker) { r = await askByWorker(m.tab.id, m.id, id, question, files, minutes); if (typeof r === "string") return `Not asked: ${r}.`.replace(/\.\.$/, "."); }
  else try { r = isOn(id) ? await askExpert(m, id, question, files, minutes) : ""; } catch (e) { r = said(e); }
  if (typeof r === "string") return `Not asked${r ? `: ${r}` : `: "${id}" is switched off`}\n\n${await help("")}`;
  return `${begun(r, minutes)} End your turn now, or do meanwhile what does not hang on the answer; do not wait and do not look again and again: a line in your terminal wakes you.`;
}

function answer(m: Member, no: number): string {
  const x = m.worker ? answerForWorker(m.tab.id, m.id, no) : ownAsk(m, no);
  if (!x) return `You have no question #${Number.isFinite(no) ? no : "?"}: an answer is given only to the one who asked, in the conversation it was asked in.`;
  const a = x.ask;
  if (a.state === "queued" || a.state === "thinking") return `#${no}: ${x.expert} ${a.state === "queued" ? "has not begun yet, another question goes first" : "is still thinking"}. End your turn: a line in your terminal wakes you.`;
  x.heard();
  return ended(x);
}
/** How a question that is over ended: the answer, or what each thought when nobody could write one, or why there is none. */
export function ended(x: NonNullable<ReturnType<typeof ownAsk>>): string {
  const a = x.ask, no = a.no, text = a.says.find((s) => s.k === "answer"), out = a.seats.flatMap((s) => (s.state === "out" ? [`${s.name} (${s.why ?? "?"})`] : []));
  if (onlyThoughts(a)) return [`${x.expert}, your question #${no}: there is NO COMMON ANSWER: ${a.why}. What follows is what each of them thought, as it was said; nobody has weighed it against the others or put it together. That is yours to do, and the user's word goes before it.`,
    ...(out.length ? [`Dropped out: ${out.join("; ")}.`] : []), "", thoughts(a)].join("\n");
  if (a.state !== "done" || !text) return `#${no}: there is no answer, ${a.state === "stopped" ? "it was stopped" : "it came to nothing"}: ${a.why}. Decide on your own and go on.`;
  const by = a.seats[text.seat].name, team = a.seats.length > 1;
  return [`${x.expert}, the answer to your question #${no}${team ? ` (${a.seats.filter((s) => s.state !== "out").map((s) => s.name).join(", ")}; written by ${by})` : ""}. It is advice: weigh it, the user's word goes before it.`,
    ...(out.length ? [`Without: ${out.join("; ")}.`] : []), "", text.text].join("\n");
}

export async function expertCall(id: string, msg: any): Promise<string> {
  const m = aiOf(id, String(msg?.agent ?? "")), name = String(msg?.name ?? "").trim();
  if (!tabs.has(id)) return TAB_GONE;
  if (!m || m.gone) return "You are not in this tab any more.";
  const its = m.worker ? expertsFor(id, m.id) : undefined; // (a participant of a workflow: the experts of the step it is at)
  if (typeof its === "string") return its;
  if (msg.action === "expert_help") return help(name, its?.map((x) => x.id));
  if (msg.action === "expert_ask") return ask(m, name, String(msg.question ?? "").trim(), (Array.isArray(msg.files) ? msg.files : []).map(String).filter((x: string) => x.trim()), msg.minutes == null ? undefined : Number(msg.minutes));
  if (msg.action === "expert_answer") return answer(m, Number(msg.number));
  if (msg.action === "expert_release" && m.worker) return releaseByWorker(id, m.id, name) ? `${name} is let go: what you asked it in this run is forgotten, the next question begins anew.` : "There is nothing to let go.";
  if (msg.action === "expert_release") return release(m, name) ? `${name} is let go: what you asked it is forgotten, the next question begins anew.` : `There is nothing to let go: you have not asked "${name}" in this conversation.`;
  return `Focus does not know the request "${msg.action}".`;
}
