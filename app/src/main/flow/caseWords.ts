// The case of a run (case.ts) as its participants read it: the cover that every call begins with, and the whole of it, for a file they may open.
import type { FlowCall, FlowGiven, FlowPoint, FlowRun, FlowSay, FlowScheme } from "../../flowTypes";
import { byWatcher, hiddenFrom, isUsers, knewBefore, pointsFor, pointsOf, thingOf, type Version, versionsOf, type Word, wordsFor, wordsOf, workAt, worksFor, worksOf } from "./case";
import { type Part, partsOf } from "./each";
import { before, squareOf } from "./engine";
import { beside, textOf } from "./files";
import { doneBy } from "./graph";

/** What the user said of other parts of the work stands in a cover in full while all of it is no longer than this, above that in a line. */
const LONG = 8000;
const LINE = 160;
/** So many open remarks stand in a cover; all of them are in the case. */
const MOST = 60;
/** So much of the task and of the work's own words is told to one who does not have them. */
const TOLD = 4000;
const line = (t: string, n = LINE) => { const x = t.replace(/\s+/g, " ").trim(); return x.length > n ? `${x.slice(0, n - 1).trimEnd()}…` : x; };

/** Where something was said: `at "Turn the model" (Model)`. */
function place(s: FlowScheme, w: Word): string {
  const cut = w.thing.lastIndexOf("|"), inner = w.thing ? squareOf(s, w.thing.slice(0, cut))?.each?.scheme : s, q = w.square && inner ? squareOf(inner, w.square) : undefined;
  return [q ? `at "${q.what}"${w.stage ? ` (${w.stage})` : ""}` : w.thing ? "" : w.item ? `of "${w.item}"` : w.stage ? `as they went back to "${w.stage}"` : "to all", ...(w.thing ? [`of "${w.called ?? w.thing.slice(cut + 1)}"`] : [])].filter(Boolean).join(", ");
}
const speaker = (w: Word) => (!w.by ? "THE USER" : w.quote ? `THE USER, passed on by ${w.by}, who leads the run` : `${w.by}, who leads the run (not the user's own words)`);
const spoken = (w: Word) => [w.quote ? `"${w.quote}"${w.text.trim() && w.text.trim() !== w.quote.trim() ? ` - ${w.text}` : ""}` : w.text, w.files?.length ? `files with it:\n${beside(w.files)}` : ""].filter(Boolean).join("\n  ");

/** What a remark says, in a line or two. */
export function pointLine(x: FlowPoint): string {
  const num = x.value !== undefined ? ` (${x.value}${x.unit ? ` ${x.unit}` : ""}${x.limit !== undefined ? `, held against ${x.limit}` : ""})` : "";
  return `${x.item ? `"${x.item}": ` : ""}${x.what}${num}${x.count && x.count > 1 ? `, ${x.count} such places` : ""}${x.where ? `. Where: ${x.where}` : ""}`;
}
/** The same for the user: what it is, the number it is about. */
export const pointShort = (x: FlowPoint) => [`${x.item ? `${x.item}: ` : ""}${x.what.replace(/\s+/g, " ")}`, ...(x.value !== undefined ? [[x.value, x.unit].filter(Boolean).join(" ")] : [])].join(", ");
const FATE: Record<FlowPoint["state"], string> = { open: "open", disputed: "disputed by the author", fixed: "mended", allowed: "allowed by the user", nofault: "no fault" };

/** The words that hold for a call, for one who gets them in the middle of it. */
export const wordLines = (s: FlowScheme, words: Word[]) => words.map((w) => `  #${w.no}, ${speaker(w)}, ${place(s, w)}: ${spoken(w)}`).join("\n");
const cutAt = (t: string, n: number) => (t.length > n ? `${t.slice(0, n).trimEnd()}… (the rest is in the case)` : t);
const givenLines = (g: FlowGiven) => [cutAt(textOf(g), TOLD), g.files.map((f) => `  ${f.role ? `${f.role}: ` : ""}${f.path}`).join("\n")].filter(Boolean).join("\n");

/** How the case of a run stands, for the one who leads it: the user's words by their numbers, what is open, what is let be. */
export function caseLines(s: FlowScheme, r: FlowRun): string {
  const words = wordsOf(s, r), all = pointsOf(s, r), of = (x: FlowPoint) => (x.thing ? `${x.thing.slice(x.thing.lastIndexOf("|") + 1)}, ` : "");
  const list = (l: FlowPoint[], more: (x: FlowPoint) => string) => l.map((x) => `  ${x.id}. ${of(x)}[${x.work}] version ${x.version}, ${x.by}: ${pointLine(x)}${more(x)}`);
  const open = all.filter((x) => x.state === "open" || x.state === "disputed"), let_ = all.filter((x) => x.state === "allowed");
  return [...(words.length ? ["What the user said while it went on (by these numbers the participants speak of it):", ...words.map((w) => `  #${w.no}, ${speaker(w)}, ${place(s, w)}: ${line(w.quote ?? w.text)}`)] : []),
    ...(open.length ? ["Open remarks on the work:", ...list(open, (x) => (x.state === "disputed" ? ` - ${why(x, "disputed")}` : x.hard ? " [a fact]" : ""))] : []), ...(let_.length ? ["Let be by the user:", ...list(let_, (x) => allowedBy(x, words))] : [])].join("\n");
}
/** Those who judge together look at the work for themselves before they read what was said of it: the open remarks and the words of its maker then lie in the file of the case, not in the call. */
export const looksFirst = (s: FlowScheme, r: FlowRun, p: Part, c: FlowCall): boolean => !!squareOf(p.s, c.square)?.blind && pointsFor(s, r, p, c).some((x) => (x.state === "open" || x.state === "disputed") && (versionsOf(s, r, x.thing, x.work).at(-1)?.no ?? 0) > x.steps[0].version);
/** What every call begins with: what holds for everybody who works at it, however far from them it was said. Empty when there is nothing of that. who: the participant; anew: it begins a new
 *  conversation, so nothing is before it; news: what the call itself tells of the chat of its square; told: parcels it tells besides those that came; file: where the whole case lies. */
export function coverOf(s: FlowScheme, r: FlowRun, p: Part, c: FlowCall, who: string, { anew = false, file = "", news = [] as FlowSay[], told = [] as FlowGiven[] } = {}): string {
  const words = wordsFor(s, r, p), works = worksFor(p, c), points = pointsFor(s, r, p, c).filter((x) => !byWatcher(s, x)), knew = anew ? 0 : knewBefore(p.r, c, who), stage = squareOf(p.s, c.square)?.stage;
  const lies = [...before(p.r, c), ...told], laid = new Set(lies.map((g) => g.no)), heard = new Set(news.flatMap((x) => x.word ?? [])), here = (w: Word) => heard.has(w.no) || (w.thing === thingOf(p) && w.given !== undefined && laid.has(w.given));
  // what was said to all, of this thing and at this part of the work stands whole every time: the one who heard it may have it no more
  const held = !!file && looksFirst(s, r, p, c);
  const near = (w: Word) => !w.square || w.square === c.square || (!!stage && w.stage === stage), full = new Set(words.filter((w) => near(w) || w.no > knew));
  for (const w of words) if (!near(w) && [...full].reduce((n, x) => n + x.text.length + (x.quote?.length ?? 0), 0) > LONG) full.delete(w);
  const lines = words.map((w) => `  #${w.no}${w.no > knew && knew ? " NEW" : ""}, ${speaker(w)}, ${place(s, w)}: ${here(w) ? `(it lies in this call) ${line(w.quote ?? w.text, 80)}` : full.has(w) ? spoken(w) : line(w.quote ?? w.text)}`);
  const now = works.flatMap((w) => { const g = workAt(p.r, c, w); return (g && versionsOf(s, r, thingOf(p), w).find((x) => x.p.r === p.r && x.g.no === g.no)) ?? []; }), versions = now.flatMap((v) => [versionLine(s, v, words, laid.has(v.g.no) ? "" : anew && !held ? "whole" : "files"), ...earlier(s, r, p, lies, v)]);
  /** Its check has not looked at the version that lies here. */
  const unseen = (x: FlowPoint) => { const last = x.seen.at(-1)?.version, v = now.find((y) => y.g.parcel === x.work)?.no; return last !== undefined && v !== undefined && last < v && x.thing === thingOf(p) ? ` [found in version ${last}; this one was not checked for it]` : ""; };
  if (!words.length && !points.length && !versions.length) return "";
  const of = (state: FlowPoint["state"]) => points.filter((x) => x.state === state), open = points.filter((x) => x.state === "open" || x.state === "disputed"), ids = (l: FlowPoint[]) => l.map((x) => x.id).join(", ");
  const begun = [...(p.call ? [{ g: p.r.givens[0], what: `What is made here, "${p.sub!.key}"` }] : []), { g: r.givens[0], what: "The task the run began with" }].filter(({ g }) => anew && holds(g) && !lies.some((y) => y === g || (y.parcel === g.parcel && y.text === g.text)));
  return [
    "THE CASE. It goes with the work from the beginning to the end; this is what holds now.",
    ...begun.map(({ g, what }) => `${what}:\n${givenLines(g)}`),
    ...(lines.length ? ["What the user said, in this order. A later word outweighs an earlier one, and the task; one about a single place holds for that place alone; a soft one (\"a little more\") stays soft: do not make a number of it.", ...lines] : []),
    ...versions,
    ...(held ? [`There are ${open.length} open remarks from the rounds before: ${ids(open)}. Look at the work for yourself first, without them: what they say, and what its maker says is mended, lies in ${file}. Read it once you have said what you see, then answer each of them.`] : open.length ? ["Open remarks:", ...open.slice(0, MOST).map((x) => `  ${x.id}. ${x.by}: ${pointLine(x)}${x.hard ? " [a fact: only its check closes it, or the user]" : ""}${unseen(x)}${x.state === "disputed" ? `\n     ${why(x, "disputed")}` : x.claim ? `\n     The author says it is mended${x.claim === "-" ? "" : `: ${x.claim}`}. Nobody has looked yet.` : ""}`), ...(open.length > MOST ? [`  ... and ${open.length - MOST} more, they stand in the case.`] : [])] : []),
    ...(of("allowed").length ? ["The user lets these be, for as long as they get no worse; do not raise them again:", ...of("allowed").map((x) => `  ${x.id}. ${pointLine(x)}${allowedBy(x, words)}`)] : []),
    ...(of("nofault").length || of("fixed").length ? [`Settled, not to be raised again: ${(["nofault", "fixed"] as const).flatMap((f) => (of(f).length ? [`${FATE[f]}: ${ids(of(f))}`] : [])).join("; ")}.`] : []),
    ...((works.length || points.length) && !squareOf(p.s, c.square)?.watches ? [answers(p, c, open)] : []),
    ...(file && !held ? [`All of it, with every version and remark: ${file}. Open it when you need more than this.`] : []),
  ].filter(Boolean).join("\n");
}
const holds = (g?: FlowGiven): g is FlowGiven => !!g && (!!textOf(g) || !!g.files.length);
/** By which of the user's words a remark is let be: so that whoever reads it sees whether they say that. */
function allowedBy(x: FlowPoint, words: Word[]): string {
  const y = x.steps.filter((z) => z.state === "allowed" && !z.late).at(-1), w = words.find((z) => z.no === y?.word);
  return w ? ` - by #${w.no}: "${line(w.quote ?? w.text)}"` : y?.why ? ` - ${line(y.why)}` : "";
}
/** What lies there and speaks of another version of the work than the one that is looked at. */
const earlier = (s: FlowScheme, r: FlowRun, p: Part, lies: FlowGiven[], v: Version) => lies.flatMap((g) => {
  const on = g.of !== undefined && g.of !== v.g.no ? p.r.givens.find((x) => x.no === g.of && x.parcel === v.g.parcel) : undefined, no = on && versionsOf(s, r, thingOf(p), on.parcel).find((x) => x.p.r === p.r && x.g.no === on.no)?.no;
  return no && no !== v.no ? [`(What [${g.parcel}] says is of version ${no}, not of this one.)`] : [];
});
const why = (x: FlowPoint, state: FlowPoint["state"]) => { const y = x.steps.filter((z) => z.state === state && !z.late).at(-1); return y ? `${y.who || "The user"}, ${FATE[state]}${y.why ? `: ${y.why}` : ""}${y.word ? ` (by #${y.word})` : ""}` : ""; };
/** How remarks are answered, for the one who reads it. */
function answers(p: Part, c: FlowCall, open: FlowPoint[]): string {
  const own = p.s.arrows.some((a) => a.from === c.square && worksOf(p.s).includes(a.parcel)) || (!!p.call && !worksFor(p, c).length);
  if (own) return open.length ? "With your parcel say what you did about the remarks: points: [{ id, state: \"fixed\" or \"disputed\", why }]. You do not close them yourself: it is looked at again." : "";
  return "With your parcel, whichever it is, speak of the work in points: [{ what, where }] for a new remark, [{ id, state, why }] for one that is there: \"fixed\", \"nofault\", \"open\", or \"allowed\" with word: the number of what the user said that lets it be. " +
    (open.some((x) => x.hard) ? "Of a fact only \"open\", with your advice in why. " : "") + "What you do not name stays as it was.";
}
/** show: its files, or its words too, for one before whom it does not lie. */
function versionLine(s: FlowScheme, v: Version, words: Word[], show: "" | "files" | "whole"): string {
  const by = squareOf(v.p.s, v.g.from), late = v.g.basis !== undefined ? words.filter((w) => w.no > v.g.basis!).map((w) => `#${w.no}`) : [];
  return `The work now: [${v.g.parcel}], version ${v.no}${by ? `, by ${doneBy(by) || "the user"}` : ""}${v.again ? "; it was given again with the same files, nothing in them has changed" : ""}${late.length ? `; it was made before ${late.join(", ")} was said` : ""}.${show && holds(v.g) ? `\n${givenLines(show === "whole" ? v.g : { ...v.g, text: "", along: undefined })}` : ""}`.trimEnd();
}

const time = (at: number) => { const d = new Date(at); return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`; };
/** The whole case, as one of its participants may read it at a call (without a call: all of it). */
export function caseText(s: FlowScheme, r: FlowRun, p: Part = { s, r }, c?: FlowCall): string {
  const thing = thingOf(p), hide = c ? hiddenFrom(p, c) : undefined, runs = partsOf(s, r).filter((x) => thingOf(x) === thing), words = wordsFor(s, r, p), all = pointsOf(s, r, hide), mine = all.filter((x) => x.thing === thing || (!!thing && !x.thing && x.item?.toLowerCase() === p.sub!.key.toLowerCase()));
  const events = [...runs.flatMap((x) => x.r.givens.filter((g) => !hide?.(x, g)).map((g) => ({ at: g.at, text: givenText(s, r, x, g, all) }))),
    ...words.filter((w) => w.given === undefined || w.thing !== thing).map((w) => ({ at: w.at, text: `#${w.no}, ${speaker(w)}, ${place(s, w)}:\n${spoken(w)}` })),
    ...mine.flatMap((x) => x.steps.filter((y) => y.kind === "user" && !y.from).map((y) => ({ at: y.at, text: `The user on remark ${x.id}${y.word ? `, with #${y.word}` : ""}: ${y.late ? "nothing is changed by it" : FATE[y.state]}.` })))].sort((a, b) => a.at - b.at);
  const things = thing ? [] : [...new Set(partsOf(s, r).map(thingOf).filter(Boolean))].map((id) => thingLine(s, r, id, all));
  return [`# ${s.block}, run ${r.no}${thing ? `: "${p.sub!.key}"` : ""}`, ...events.map((e) => `## ${time(e.at)}  ${e.text}`), ...(things.length ? ["## The things, each has a case of its own", things.join("\n")] : []),
    ...(mine.length ? ["## The remarks", mine.map((x) => [`${x.id}. ${x.by}, version ${x.steps[0].version}: ${pointLine({ ...x, value: x.steps[0].value, count: x.steps[0].count })} - now: ${FATE[x.state]}${x.claim ? ", the author says it is mended" : ""}`,
      ...x.steps.slice(1).map((y) => `   version ${y.version}, ${y.who || "the user"}: ${FATE[y.state]}${y.kind === "program" && y.value !== undefined && y.state === "open" ? ` (${y.value})` : ""}${y.why ? `: ${y.why}` : ""}${y.word ? ` (by #${y.word})` : ""}${y.late ? " (it changed nothing: said of an earlier version, another judge left it open, or a fact is not for them to close)" : ""}`)].join("\n")).join("\n")] : [])].join("\n\n") + "\n";
}
function givenText(s: FlowScheme, r: FlowRun, p: Part, g: FlowGiven, all: FlowPoint[]): string {
  const q = squareOf(p.s, g.from), v = worksOf(p.s).includes(g.parcel) ? versionsOf(s, r, thingOf(p), g.parcel).find((x) => x.p.r === p.r && x.g.no === g.no) : undefined, on = g.of !== undefined ? p.r.givens.find((x) => x.no === g.of) : undefined;
  const of = on && worksOf(p.s).includes(on.parcel) ? versionsOf(s, r, thingOf(p), on.parcel).find((x) => x.p.r === p.r && x.g.no === on.no)?.no : undefined, who = g.from === "start" ? "The task" : q?.each ? "Of all the things together" : `${doneBy(q ?? { who: "" }) || (g.by ? `${g.by}, in the user's place` : "THE USER")}`;
  const points = (g.points ?? []).flatMap((m) => { const x = all.find((y) => y.id === m.id); return x ? [`  remark ${x.id}${m.state ? `: ${FATE[m.state]}${m.why ? `: ${m.why}` : ""}${m.word ? ` (by #${m.word})` : ""}` : `: ${pointLine({ ...x, ...m, id: x.id, what: m.what ?? x.what, state: x.state })}`}`] : []; });
  return [`${g.word ? `#${g.word}, ` : ""}${who}: [${g.parcel}]${v ? `, version ${v.no}${v.again ? ", given again: the same files" : ""}` : ""}${of ? `, of version ${of}` : ""}`, textOf(g), g.files.map((f) => `  ${f.path}`).join("\n"), points.join("\n")].filter(Boolean).join("\n");
}
function thingLine(s: FlowScheme, r: FlowRun, id: string, all: FlowPoint[]): string {
  const run = partsOf(s, r).filter((p) => thingOf(p) === id).at(-1)!, n = worksOf(run.s).map((w) => versionsOf(s, r, id, w).at(-1)?.no ?? 0).reduce((a, b) => Math.max(a, b), 0), open = all.filter((x) => x.thing === id && (x.state === "open" || x.state === "disputed")).length;
  const last = wordsFor(s, r, run).filter((w) => isUsers(w)).at(-1), late = run.r.state === "done" && last && last.at > (run.r.endAt ?? 0);
  return `- ${run.sub!.key}${gone(s, r, run) ? " (not in the newest list)" : ""}: ${run.r.state === "done" ? "through" : "at work"}${n ? `, version ${n}` : ""}${open ? `, ${open} open remark(s)` : ""}${late ? `; it was made before #${last.no} was said` : ""}`;
}
/** Its list was given anew since, and it is not in it. */
function gone(s: FlowScheme, r: FlowRun, p: Part): boolean {
  const of = squareOf(s, p.call!.square)!.each!.of, anew = r.calls.filter((c) => c.square === p.call!.square && c.subs && c.came.some((x) => r.givens.some((g) => g.no === x.given && g.parcel === of))).at(-1);
  return !!anew && anew.id > p.call!.id && !anew.subs!.some((x) => x.key.toLowerCase() === p.sub!.key.toLowerCase());
}
