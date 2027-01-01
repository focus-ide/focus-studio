// What a participant of a workflow is told: its rules at the start, each call, a reminder.
import * as path from "path";
import type { FlowAi, FlowArrow, FlowCall, FlowCame, FlowFile, FlowGiven, FlowRun, FlowSay, FlowScheme, FlowSquare } from "../../flowTypes";
import type { LimitKind, MemberKind } from "../../tabTypes";
import { asked, before as laid, givenOf, holds, pickFrom, squareOf, thingAs, waysOut } from "./engine";
import { beside, textOf } from "./files";
import { mayStart } from "../tools/toolSpec";
import { BEFORE } from "./apart";
import { aiAt, doneBy, placesOf, watchedBy } from "./graph";
import { against, left, silent } from "./talk";
import { COPY } from "./microskills";
import { label } from "./words";
import { watchWords } from "./watch";

/** How each of them handles pictures. home: its program's own folder. */
const PICTURES: Record<MemberKind, (home: string) => string> = {
  claude: () => "PICTURES: open each one with Read by its full path before you judge it. You have no tool that paints: what you can make is a drawing by " +
    "code (SVG, a script). If the job needs a painted picture, say so with cannot.",
  gemini: () => "PICTURES: open them with read_file by their full paths, ImageOptions: { MediaResolution: \"high\" }, several in one step so that you see them " +
    "side by side (it opens png, jpeg, webp, heic). You draw with your built-in image-generator helper, not by code; copy its result into the folder " +
    "of the call and open the copy before you give it.",
  grok: () => "PICTURES: open each one with read_file by its full path before you judge it. You draw with your built-in tools that generate a picture from words or from " +
    "other pictures, not by code; the user is asked before each one, so draw no more of them than the job needs. Copy the result into the folder of the call and open the copy before you give it.",
  codex: (home) => "PICTURES: open the ones that came with view_image by their full paths first. You draw with your built-in image_gen tool, one call of " +
    "it for each picture you are to give; pass the references as referenced_image_paths and say in the prompt what each one is for ('image 1: " +
    "the costume, keep its materials'). After each picture wait for the result, copy its file into the folder of the call at once and open the " +
    `copy. (Your program keeps what it drew in ${path.join(home, "generated_images")}, a folder for each conversation: yours only.) A picture ` +
    "seen in the terminal is not given yet. If you cannot tell which file is yours, say so with cannot, never take somebody else's.",
};

/** Whom a participant asks. */
const ASK = "WHAT YOU DO NOT HAVE OR DO NOT UNDERSTAND, ASK FOR: never guess and never put something of your own in its place. The producer, the AI that leads this workflow, speaks with the user and can reach what you cannot: " +
  "other tabs and folders, earlier work, what the user meant. So when the task or the user's words name something that is not before you (a sample, a thing made in another tab, a file, a link), when what is asked contradicts itself, " +
  "when you are not sure what is meant, or a tool fails: call workflow_give(call, cannot = your question or what exactly you need, and what you have) BEFORE you do the work, and end your turn. That is no failure: the call stays open, the answer comes " +
  "here and you go on with it. What is only a matter of your craft or taste you decide yourself.";

const ONLY_ASK = "WHAT YOU CANNOT DO THE WORK WITHOUT, ASK FOR: when a file does not open, the job contradicts itself or a tool fails, call workflow_give(call, cannot = your question, and what you have) BEFORE you do the work, and end your turn. " +
  "The call stays open, the answer comes here and you go on with it. What is only a matter of your craft or taste you decide yourself.";

/** The rules of a participant for the whole run: they stand in place of those of an AI of the chat. name: of one of its copies with a number; block: the one it
 *  lives in, "": the outer one; mark: Focus knows its session by it; home: where it works. only: for a call that sees only what it was handed (its scheme says sees: "only"), prompt: its job as it is told there: of the workflow, its people and its places it is told nothing. */
export function workerRules(ai: FlowAi, s: FlowScheme, o: { name: string; block: string; mark: string; home: string; program: string; only?: boolean; prompt?: string }): string {
  const mine = placesOf(s, ai).filter((q) => !!q.sees === !!o.only), together = mine.some((q) => q.team);
  const pictures = s.parcels.some((p) => p.content.kind === "image" || p.content.kind === "any" || (p.content.files && !p.content.kind));
  return [
    o.only ? `${o.mark} You do one piece of work in Focus, a desktop app: it hands you material and takes what you make of it. Your job:` :
    `${o.mark} You work in Focus, a desktop app, as a participant of the workflow "${s.block}": AIs and the user hand named parcels to ` +
    `each other along its arrows. You are ${o.name}. ${o.block ? `You work in one part of it, "${o.block}": what is done elsewhere you know from your calls alone. ` : ""}Your job, written by the workflow's author:`,
    o.prompt ?? ai.prompt,
    ...(o.only ? ["WHAT YOU SEE is what you are handed, and that is meant so: you are not told where it comes from, what it is for and what others were told. Work with that alone. Do not look for the rest on this computer, do not guess it, and do not remark that it is missing."] : []),
    "HOW IT GOES: Focus types your calls into this terminal, each headed '[Focus workflow] Call N'; a long one lies in a file that is named there: read all of it. A call says what came to you (texts, " +
    "files by their full paths) and which parcels you may give. Names in [square brackets] are parcels. Do the work of the call and give " +
    "exactly ONE of those parcels with Focus's tool workflow_give(call, parcel, text, files, pick, points): the whole result at once, nothing is " +
    "added later; pick is for a parcel that chooses among files: their numbers; points are remarks on the work, a call that has to do with them says how. 'Not taken' names what to correct: correct it and give again. " +
    "'Taken', or 'the call is over': end your turn, no summary, no further work; the next call comes by itself.",
    ...(ai.kind === "gemini" ? ["Among your tools workflow_give is called mcp_focus_focus_workflow_give and workflow_say mcp_focus_focus_workflow_say, tool_help and tool_run" + (mine.some((q) => q.advice) ? ", ask_expert, expert_answer, expert_help and release_expert" : "") + " likewise: call them by those names directly."] : []),
    ...(ai.kind === "grok" ? ["Focus's tools are those of the MCP server focus: focus__workflow_give, focus__workflow_say, focus__tool_help, focus__tool_run" + (mine.some((q) => q.advice) ? ", focus__ask_expert, focus__expert_answer, focus__expert_help, focus__release_expert" : "") + "; the namespace to look them up in is focus."] : []),
    "THE CHAT: every square has one, the user sees it on the scheme and may write there to you. workflow_say(call, text) puts your words into it: a line or two in the language of your job, " +
    "only what matters (what you decided and why, what you doubt), not a report of every step; without a text it shows you the whole chat. What is written to you there is typed in here by itself. " +
    "The user's words in it weigh as much as the task: follow them in this call and, when they speak of the next time, from then on. " +
    (together
      ? "Some calls you do together with others: the call names them, you talk it over in that chat. Such a call is ONE task that all of you solve as a whole: nobody takes a part of it, each looks at every point " +
        "and at the whole. If your job above names what you know best, that is what you bring into the talk, not your share of the work. In the other calls you are alone there with the user." : "You are alone there with the user."),
    ...(mine.some((q) => q.microskills) ? [`MICROSKILLS: a call may bring short instructions on how such work is done well. If you have lost the thread of the conversation (your program shortens a long one), read ${COPY} in ${o.only ? "your folder" : "the folder of the call"} again before you go on and before you give.`] : []),
    "NOBODY READS THIS TERMINAL. Do not ask questions here and do not end your turn before the parcel is given (or, in a call done together, before you have spoken" + (mine.some((q) => q.advice) ? "; or an expert you have asked is still thinking" : "") + "): only workflow_give passes " +
    "your work on.",
    ...(o.only ? [ONLY_ASK, "MEMORY: each call is a new conversation. When a work comes back to you, the call holds what you had given and what was said to it.",
      `FILES: you work in ${o.home}, a folder of this call alone. What you were handed lies there under numbers, as copies. Save what you make there too, under names of your own, and give it by its path; Focus keeps what was given. What has not changed you give by the path it has. ` +
      `Tries, shots for yourself and caches go into tmp of that folder. The folder is gone after the call; what you may need if the work comes back leave in it outside of tmp, then it lies before you again in ${BEFORE}. Do not start servers or anything else that goes on after your turn.`] : [
    "THE CASE: when the user has said something on the way, or there are remarks on the work, a call begins with THE CASE: their words by numbers (#1, #2), whomever they were said to, the version of the work and what is open. It holds for you as the task does. " +
    "What they say to all while you work is typed in here; if they come just as you give, the answer is 'Not taken yet' with the words in it: change what they change and give again, or at once if you had them in mind already. " +
    "Remarks go with the parcel in points of workflow_give, each by itself: what is wrong and where; a number of a remark that is there already keeps it apart from new ones.",
    ASK,
    ai.memory === "call" ? "MEMORY: each call is a new conversation: you know nothing of the calls before it. All you need is in the call; open the files it names." :
    "MEMORY: this is one conversation from call to call. Do not open again what is still before you; what you no longer remember in detail " +
    "(a long conversation is shortened by your program) open again, the earlier files stay where they were.",
    "FILES: those that came, and whatever was given once, stay as they are: they are marked read-only on the disk, a program that saves into them says that it cannot. To change one, save it anew, into the folder the call names; " +
    "a copy of it carries the mark, take it off the copy first (attrib -R, chmod u+w). What has not changed you give by the path it has, without a copy: of a model with a new texture only the texture is a new file. " +
    "Put yours into the folder the call names, under clear names; Focus keeps every version that was given. Tries, shots for yourself and caches go into tmp of that folder: tmp is deleted for good once your parcel is taken. What you will need when changes are asked for keep outside of tmp, there it stays. What others are to see, give it. You " +
    `work in ${o.home}. If the job is to change a project, change its files where they are and give the changed files, by their paths there. ` +
    "Do not touch the scheme (workflow/*.ts and what it brings along) or the folders of other calls. Do not start servers or anything else that goes on after your turn."]),
    "PRECISE TOOLS: what can be measured is measured, not judged by eye: tool_help() of Focus tells which tools there are, tool_run runs one. " +
      "A 3D model is read with measure (size, parts, whether two files are the same thing, gaps, cuts, what is hidden), seen with photo, its mesh checked with mesh, its UV with uv and laid anew with unwrap, the relief of a heavy model taken onto a light one with bake, drawn pictures of materials made seamless and measured with swatch and laid on the model with lay, its materials and wear looked at map by map with layers. One place of a thing is seen close up on several pictures and from all sides of a model with closeup, a picture drawn anew is held against the accepted one with kept, a numbered sheet for a person is made with sheet. .blend and .fbx too: Blender is for changing a model, not for looking into it. " + (mayStart(ai.allow, "blender")
      ? "Your own scripts for Blender go through its tool \"blender\": that one is up already, do not start another for each step."
      : "A program your task tells you to start (Blender, say) you start as it says; put several steps into one script instead of starting it anew for each."),
    ...(pictures ? [PICTURES[ai.kind](o.program)] : []),
    `TEXTS of your parcels are read by ${o.only ? "somebody who does not see your terminal" : "the others and by the user"}: write them in the language of your job above, short and to the point.`,
    "Wait for the first call.",
  ].join("\n");
}

const files = (list: FlowFile[], fresh?: number[]) => list.map((f, i) => `  ${i + 1}. ${f.role ? `${f.role}: ` : ""}${f.path}${f.size ? "" : " (a folder: read in it what you need, change nothing)"}${fresh?.includes(i + 1) ? " (new)" : ""}`).join("\n");
const from = (s: FlowScheme, g: FlowGiven) => (g.from === "start" ? "the task" : `from ${doneBy(squareOf(s, g.from) ?? { who: "" }) || "the user"}, round ${g.round}`);
const parcel = (s: FlowScheme, g: FlowGiven) => `[${g.parcel}], ${from(s, g)}${g.unadvised ? ` (it had to be made with the advice of ${g.unadvised.map((x) => `${x.expert}, but there was none: ${x.why}`).join("; ")})` : ""}${g.absent ? ` (made without ${g.absent.join(", ")}, who could not take part)` : ""}${textOf(g) ? `:\n${textOf(g)}` : ""}${g.files.length ? `\n  files${g.fresh ? ", only the new ones have changed" : ""}:\n${files(g.files, g.fresh)}` : ""}`;
const arrowOf = (s: FlowScheme, c: FlowCame): FlowArrow | undefined => s.arrows.find((a) => a.id === c.arrow);

const KIND: Record<MemberKind, string> = { claude: "Claude", codex: "ChatGPT", gemini: "Gemini", grok: "Grok" };
/** Messages of a square's chat as an AI reads them. */
/** It comes to the limit of its account in the middle of a call. */
export const limitWords = (c: FlowCall, w: { kind: LimitKind; pct: number }, when: string, helpers: boolean) => `[Focus] Your ${w.kind === "five" ? "5-hour" : "weekly"} usage limit is at ${Math.round(w.pct)}%. Bring call ${c.id} to its end: finish what you are on and give its parcel. ` +
  `Begin nothing new in it that takes long${helpers ? ", and have your helpers finish" : ""}. If it cannot be brought to an end soon, leave the work in the folder of the call so that it can be taken up, with a note of where you are, and end your turn: about ${when}, when the limit renews, Focus calls you again in this conversation.`;
export const sayLines = (list: FlowSay[]) => list.map((x) => `  ${x.from || "THE USER"}${x.agrees ? " (agrees)" : ""}: ${x.text}${x.files ? `\n  files with it:\n${beside(x.files)}` : ""}`).join("\n");
/** What a team is told of doing a call together. all: the team, the one who gives first; me: whom it is told to. */
function togetherWords(whole: FlowScheme, s: FlowScheme, call: FlowCall, all: string[], me: string): string {
  const q = squareOf(s, call.square)!, who = (n: string) => { const ai = aiAt(whole, q, n, s === whole ? undefined : s); return ai ? `${n} (${KIND[ai.kind]})` : n; }, others = all.filter((n) => n !== me).map(who).join(", ");
  const how = "They got this very call too: it is ONE task, and each of you answers for the whole of it. Do not divide it among you, neither into parts nor into sides that one alone looks after. Everyone goes through every point and the whole at once, " +
    "with an opinion and a reason of their own on each, told in one message; the points you differ on you settle together, all of you, until they are settled. " +
    `Talk it over in its chat with workflow_say(call=${call.id}, text): they see nothing of you but that chat and the files in the folder of the call, so name files by their full paths. ` +
    `Speak to the point, about several points in one message; after you have spoken end your turn, the answers come here by themselves. At most ${q.says} messages of all of you together.`;
  const first = q.blind ? `Before that each of you looks alone: say your own first word there, all that you see, without waiting for anybody, and end your turn. Nobody reads it before all of you have spoken; then all of them come to everybody at once. ` : "";
  return me === all[0]
    ? `You do this together with ${others}. ${first}${how} You hand over the common result, and you alone write its files, so that nobody writes over another's; that is no share of the task: the others look at all of it as you do and tell you what to change. When it is clear what it is to be, say in the chat what exactly you are going to give and end your turn; give it once each of them has agreed. ` +
      "If the messages are used up before that, give what is best and say in its text where you differ."
    : `You do this together with ${others}. ${first}${who(all[0])} hands over the common result, not you, and writes its files: look at all of them and say in the chat what is to be changed, do not write into them yourself. ${how} When you have looked at all of what is going to be given yourself and stand behind it, say so, and why, with workflow_say(call=${call.id}, text, agree=true).`;
}

/** What lies before a call: the parcels that came, those that are shown, told in lines, and which round it is. held: the file in which one who looks for itself first finds what the makers say of the work. */
function laidBefore(s: FlowScheme, r: FlowRun, call: FlowCall, held = "") {
  const judged = held ? waysOut(s, call.square).flatMap((o) => o.parcel.content.review ?? []) : [], bare = (g: FlowGiven): FlowGiven => (judged.includes(g.parcel) && textOf(g) ? { ...g, text: `(what its maker says of it lies in ${held}: read it after your own first look)`, along: undefined } : g);
  const came = call.came.flatMap((c) => { const g = givenOf(r, c.given); return g ? [{ c, g: bare(g) }] : []; }), old = new Set(call.old), stale = new Set(call.stale);
  const before = call.shows.flatMap((n) => (came.some((x) => x.g.no === n) ? [] : givenOf(r, n) ?? [])).map(bare);
  const again = came.flatMap(({ c }) => { const a = arrowOf(s, c); return a?.rounds && !c.over ? [`This is round ${(r.counts[a.id] ?? 0) + 1} of ${a.rounds}.`] : []; });
  const lies = before.length ? ["Also before you:", ...before.map((g) => `${parcel(s, g)}${stale.has(g.no) ? `\n  (NOT of the newest work: that did not get as far as [${g.parcel}]. Nobody may take this for it; say so with what you give.)` : old.has(g.no) ? "\n  (from an earlier round, the work has changed since)" : ""}`)] : [];
  return { came, before, again, lies };
}
/** The step of an expert as a question to it. Of several ways out it names one in the first line of its answer (../experts/council.ts, readWay). */
export function questionWords(s: FlowScheme, r: FlowRun, call: FlowCall, { cover = "", place = "" } = {}): string {
  const q = squareOf(s, call.square)!, { came, again, lies } = laidBefore(s, r, call), outs = waysOut(s, q.id).map((o) => o.parcel), many = outs.length > 1;
  const ways = outs.map((p) => {
    const all = s.arrows.filter((a) => a.from === q.id && a.parcel === p.name), valve = all.find((a) => a.rounds), n = valve && (r.counts[valve.id] ?? 0) + 1;
    return `- [${p.name}]: goes to ${all.map((a) => label(s, a.to)).join(" and ")}${p.content.review ? `, it is what you hold against [${p.content.review}]` : ""}.${all.some((a) => a.back) ? ` It returns the work: say exactly what is to be changed and why.${n ? ` This would be return ${n} of ${valve!.rounds}.` : ""}` : ""}`;
  });
  return [`This is a step of a workflow, "${s.block}": AIs and the user hand work to one another, and this step is yours: ${q.what}. What you answer goes on by itself, the one who gets it reads nothing else of yours.${again.length ? ` ${again.join(" ")}` : ""}`,
    ...(cover ? [cover] : []), "WHAT CAME TO YOU:", ...came.map((x) => parcel(s, x.g)), ...lies, ...(place ? [place] : []),
    ...(many ? ["YOUR ANSWER DECIDES where the work goes, ONE of these ways:", ...ways] : ["Your answer goes on as this:", ...ways])].join("\n");
}

const watches = (s: FlowScheme, q: FlowSquare, called = (p: string) => p) => (q.watches ? [watchWords(called(watchedBy(s, q)))] : []);
/** A call as its participant reads it. dir: the folder for its files; note, refs: what the scheme's own code and the one who leads add; past:
 *  for one that remembers nothing of the run; skills: the microskills of the square, whole; all, me: those who do it and the one who reads this; news: what was written in the chat before the call; cover: what holds for everybody (caseWords.ts); place: where the project lies; advice: of the experts it may ask (advice.ts). */
export function callWords(s: FlowScheme, r: FlowRun, call: FlowCall, dir: string, { note = "", refs = [], past = [], all = [], me = "", news = [], cover = "", place = "", skills = "", advice = "", held = "", again: anew = "" }:
  { cover?: string; advice?: string; held?: string; /** What the user went back for, and what those who look on noted (goBack.ts). */ again?: string; skills?: string; place?: string; note?: string; refs?: string[]; past?: FlowGiven[]; all?: string[]; me?: string; news?: FlowSay[] } = {}, whole = s): string {
  const q = squareOf(s, call.square)!, { came, before, again, lies } = laidBefore(s, r, call, held);
  const lost = past.filter((g) => !came.some((x) => x.g.no === g.no) && !before.some((x) => x.no === g.no));
  const ways = waysOut(s, q.id).map(({ parcel: p }) => {
    const valve = s.arrows.find((a) => a.from === q.id && a.parcel === p.name && a.rounds), n = valve && (r.counts[valve.id] ?? 0) + 1;
    const again = asked(s, r, p, call), of = pickFrom(s, r, call, p), more = !!of && laid(r, call).some((g) => g.parcel === of.parcel && g !== of);
    return `- [${p.name}]: ${again ? `${again.keys.length} file(s), those that were returned, named as they were: ${again.keys.join(", ")}. The other ${again.was.files.length - again.keys.length} stand: give one of them anew only when what the user said holds for it too` : holds(p)}.${more ? ` The numbers are those of the newest [${of.parcel}], round ${of.round}.` : ""}` + (valve ? ` It returns the work; this would be return ${n} of ${valve.rounds}${n! >= valve.rounds! ? `, the last one: it goes to ${[valve.then!, ...(valve.thenAlso ?? [])].map((x) => label(s, x)).join(" and ")} instead` : ""}.` : "");
  });
  return [`[Focus workflow] Call ${call.id}: ${q.what}.${again.length ? ` ${again.join(" ")}` : ""}`,
    ...(anew ? [anew] : []), ...(skills ? [skills] : []), ...(cover ? [cover] : []), ...(anew || skills || cover ? ["THE CALL:"] : []),
    ...(lost.length ? ["Your earlier conversation of this run is lost. What it was about, the task and the last thing you gave:", ...lost.map((g) => parcel(s, g)), "What came now:"] : []),
    ...came.map((x) => parcel(s, x.g)),
    ...lies,
    ...(note ? [note] : []), ...(refs.length ? [`Look at these too:\n${refs.map((f) => `  ${f}`).join("\n")}`] : []),
    ...(news.length ? [`Written in the chat of this square since you were here last:\n${sayLines(news)}`] : []),
    ...(all.length > 1 ? [togetherWords(whole, s, call, all, me)] : []),
    ...(advice ? [advice] : []), ...watches(s, q),
    ...(all.length > 1 && me !== all[0] ? [`${all[0]} gives ${ways.length > 1 ? "ONE of these" : "this"}:`] : [`Give ${ways.length > 1 ? "ONE of these" : "this"} with workflow_give(call=${call.id}, parcel=...):`]), ...ways,
    ...(place ? [place] : []), `The folder for your files of this call: ${dir}`, "Tries, shots for yourself and caches go into tmp of this folder, it is gone once the parcel is taken; what you will need for changes later keep beside it, outside of tmp."].join("\n");
}

/** A call as one reads it who sees only what it was handed. stuff: that, in its order, with the words and the copies as it gets them, named: the parcel's name, when its own job speaks of it by that; own: its last work, when it is
 *  called again, before: where lies what it had kept beside it; said: what the user said to it; news: of a team, what the others wrote. */
export function onlyWords(s: FlowScheme, r: FlowRun, call: FlowCall, dir: string, o: { stuff: OnlyPart[]; own?: OnlyPart; before?: string; said: FlowSay[]; news: FlowSay[]; note: string; refs: string[]; all: string[]; me: string; skills?: string; again?: string }, whole = s): string {
  const q = squareOf(s, call.square)!, part = (x: OnlyPart) => [x.text, x.files.length ? `  files:\n${files(x.files)}` : ""].filter(Boolean).join("\n") || "(it holds nothing but its name)", called = (parcel: string) => { const i = o.stuff.map((x) => x.g.parcel).lastIndexOf(parcel); return i >= 0 ? `MATERIAL ${i + 1}` : o.own?.g.parcel === parcel ? "your work so far" : "the work"; };
  const ways = waysOut(s, q.id).map(({ parcel: p }) => {
    const again = asked(s, r, p, call), names = again?.keys.map((k) => thingAs(s, call, again.was, k));
    return `- [${p.name}]: ${names ? `${names.length} file(s), those that came back, named as they are here: ${names.join(", ")}. The others stand: give one of them anew only when what the user said holds for it too` : holds(p, called)}.`;
  });
  return [`[Focus workflow] Call ${call.id}: ${q.what}.`,
    ...(o.again ? [o.again] : []), ...(o.skills ? [o.skills] : []), ...(o.again || o.skills ? ["THE CALL:"] : []),
    ...(o.own ? [`YOUR WORK so far, you made it in an earlier call; it came back to you:\n${part(o.own)}`, ...(o.before ? [`  What you had kept beside it lies in ${o.before}`] : [])] : []),
    ...o.stuff.map((x, i) => `MATERIAL ${i + 1}${x.named ? `, [${x.g.parcel}]` : ""}:\n${part(x)}`),
    ...(o.note ? [o.note] : []), ...(o.refs.length ? [`Look at these too:\n${o.refs.map((f) => `  ${f}`).join("\n")}`] : []),
    ...(o.said.length ? [`What the user said to you, in this order; a later word outweighs an earlier one and the job:\n${sayLines(o.said)}`] : []), ...(o.news.length ? [`Written in the chat of this call:\n${sayLines(o.news)}`] : []),
    ...(o.all.length > 1 ? [togetherWords(whole, s, call, o.all, o.me)] : []), ...watches(s, q, called),
    ...(o.all.length > 1 && o.me !== o.all[0] ? [`${o.all[0]} gives ${ways.length > 1 ? "ONE of these" : "this"}:`] : [`Give ${ways.length > 1 ? "ONE of these" : "this"} with workflow_give(call=${call.id}, parcel=...):`]), ...ways,
    `Your folder: ${dir}`].join("\n");
}
export interface OnlyPart { g: Pick<FlowGiven, "parcel">; text: string; files: FlowFile[]; named?: boolean }
/** Names in [brackets], as a job speaks of parcels. */
export const spokenOf = (text: string) => new Set([...text.matchAll(/\[([^\[\]\n]{1,60})\]/g)].map((m) => m[1].trim()));

/** What came to the chat while a call is open, and what the user said elsewhere that holds for it (words, since when). */
export function chatWords(s: FlowScheme, r: FlowRun, call: FlowCall, all: string[], me: string, news: FlowSay[], words = "", since = 0): string {
  const q = squareOf(s, call.square)!, first = me === all[0], no = against(r, call, all, since), n = left(r, q, call), quiet = silent(r, q, call, all);
  const next = all.length < 2 ? "Go on with the call and take it into account; answer with workflow_say only if an answer is needed."
    : quiet.includes(me) ? firstWord(call) : quiet.length ? waitWord(quiet)
    : !first ? (n ? "Answer with workflow_say, with agree=true once you have looked at all of what is going to be given and stand behind it; then end your turn." : "The messages are used up: end your turn.")
      : !no.length ? `All of them agree: give the parcel with workflow_give(call=${call.id}, ...).`
        : !n ? `The messages are used up: give what is best now with workflow_give(call=${call.id}, ...) and say in its text where you differ.` : "Go on: answer with workflow_say, or make what was agreed.";
  const ask = words || news.some((x) => !x.from) ? ` If the user speaks of something you do not have or cannot tell what they mean, do not guess: ask the producer, workflow_give(call=${call.id}, cannot = what you need).` : "";
  return [...(news.length ? [`[Focus workflow] The chat of call ${call.id}:\n${sayLines(news)}`] : []),
    ...(words ? [`${news.length ? "This was said too" : `[Focus workflow] About call ${call.id}: this was said while you are at it`}. It holds for this call:\n${words}`] : []), `${next}${ask}`].join("\n");
}
const firstWord = (call: FlowCall) => `Say first what you see yourself, all of it, with workflow_say(call=${call.id}, text), without waiting for the others; then end your turn.`;
const waitWord = (quiet: string[]) => `What you said is written down. The others' words come here by themselves once all have spoken (not yet: ${quiet.join(", ")}): end your turn.`;
/** Of a team that speaks blind first: to one who has not spoken, and to one who has. */
export const aloneWords = (call: FlowCall, quiet: string[], me: string) => `[Focus workflow] Call ${call.id} is still open. ${quiet.includes(me) ? firstWord(call) : waitWord(quiet)}`;
/** Why a parcel is not taken, or that one agrees to it (agree): something was said of which they could not know. says: in the chat of the call; words: what the user said elsewhere that holds for it; other: at other
 *  parts of the work. */
export const lateWords = (says: FlowSay[], words: string, other = "", agree = false) => [agree ? "Not said yet: what you agree to was made without this." : "Not taken yet.", ...(says.length ? [`This was written in the chat of the call meanwhile:\n${sayLines(says)}`] : []), ...(words ? [`This was said while you were at it, it holds for your work:\n${words}`] : []), ...(other ? [`At other parts of the work was said meanwhile, for you to know:\n${other}`] : []),
  agree ? "Look whether you still stand behind it with this, then say so once more, or say what is to be changed." : "Change in your work what it changes, the rest stays, then give. If you had it in mind already, give again at once."].join("\n");

/** Its turn ended and the call is still open. */
export const nudgeWords = (s: FlowScheme, call: FlowCall) => `[Focus workflow] Call ${call.id} is still open: you ended your turn, but no parcel was given. ` +
  `What you wrote in the terminal reached nobody. Look at what is ready and give ${waysOut(s, call.square).map((w) => `[${w.parcel.name}]`).join(" or ")} with ` +
  `workflow_give(call=${call.id}, ...), or say with cannot what is in the way.`;
/** ... and of a team nobody works and nobody has spoken. */
export const silentWords = (call: FlowCall, no: string[], news: FlowSay[], used: boolean) => `[Focus workflow] Call ${call.id} is still open and nobody works on it.${news.length ? ` New in its chat:\n${sayLines(news)}\n` : " "}` +
  `${used ? `The messages of its chat are used up: give what is best now with workflow_give(call=${call.id}, ...)` : no.length ? `${no.join(", ")} ha${no.length > 1 ? "ve" : "s"} not agreed yet. Say in the chat with workflow_say what is to be done next or what exactly you are going to give` : `All of them agree: give the parcel with workflow_give(call=${call.id}, ...)`}, or say with cannot what is in the way.`;
/** once: the call's own words again, for one that may have lost them. */
export const goOnWords = (call: FlowCall, why: string, once?: string) => `[Focus workflow] ${why} Call ${call.id} is still open: look at what is ready, ` +
  `finish it and give the parcel with workflow_give(call=${call.id}, ...).${once ? ` The call once more:\n\n${once}` : ""}`;
export const answerWords = (call: FlowCall, text: string, once?: string) => `[Focus workflow] About call ${call.id}, from the one who leads the workflow:\n${text}\nGo on with the call: it is still open.${once ? ` The call once more:\n\n${once}` : ""}`;
