// The case of a run (case.ts) as its participants read it: the cover that every call begins with, and the whole of it, for a file they may open.
import type { FlowCall, FlowGiven, FlowPoint, FlowRun, FlowScheme } from "../../flowTypes";
import { hiddenFrom, isUsers, knewBefore, pointsFor, pointsOf, thingOf, type Version, versionsOf, type Word, wordsFor, workAt, worksFor, worksOf } from "./case";
import { type Part, partsOf } from "./each";
import { before, squareOf } from "./engine";
import { beside, textOf } from "./files";
import { doneBy } from "./graph";

/** So many characters of the user's words stand in a cover in full; above that the older ones of other parts of the work are told in a line. */
const LONG = 8000;
const LINE = 160;
const line = (t: string, n = LINE) => { const x = t.replace(/\s+/g, " ").trim(); return x.length > n ? `${x.slice(0, n - 1).trimEnd()}…` : x; };

/** Where something was said: `at "Turn the model" (Model)`. */
function place(s: FlowScheme, w: Word): string {
  const cut = w.thing.lastIndexOf("|"), inner = w.thing ? squareOf(s, w.thing.slice(0, cut))?.each?.scheme : s, q = w.square && inner ? squareOf(inner, w.square) : undefined;
  return [q ? `at "${q.what}"${w.stage ? ` (${w.stage})` : ""}` : w.item ? `of "${w.item}"` : "to all", ...(w.thing ? [`of "${w.thing.slice(cut + 1)}"`] : [])].join(", ");
}
const speaker = (w: Word) => (!w.by ? "THE USER" : w.quote ? `THE USER, passed on by ${w.by}, who leads the run` : `${w.by}, who leads the run (not the user's own words)`);
const spoken = (w: Word) => [w.quote ? `"${w.quote}"${w.text.trim() && w.text.trim() !== w.quote.trim() ? ` - ${w.text}` : ""}` : w.text, w.files?.length ? `files with it:\n${beside(w.files)}` : ""].filter(Boolean).join("\n  ");

/** What a remark says, in a line or two. */
export function pointLine(x: FlowPoint): string {
  const num = x.value !== undefined ? ` (${x.value}${x.unit ? ` ${x.unit}` : ""}${x.limit !== undefined ? `, held against ${x.limit}` : ""})` : "";
  return `${x.item ? `"${x.item}": ` : ""}${x.what}${num}${x.where ? `. Where: ${x.where}` : ""}`;
}
const FATE: Record<FlowPoint["state"], string> = { open: "open", disputed: "disputed by the author", fixed: "mended", allowed: "allowed by the user", nofault: "no fault" };

/** What every call begins with: what holds for everybody who works at it, however far from them it was said. Empty when there is nothing of that. who: the participant; anew: it begins a new
 *  conversation, so nothing is before it; file: where the whole case lies. */
export function coverOf(s: FlowScheme, r: FlowRun, p: Part, c: FlowCall, who: string, { anew = false, file = "" } = {}): string {
  const words = wordsFor(s, r, p), works = worksFor(p, c), points = pointsFor(s, r, p, c), knew = anew ? 0 : knewBefore(p.r, c, who), stage = squareOf(p.s, c.square)?.stage;
  if (!words.length && !works.length) return "";
  const laid = new Set(before(p.r, c).map((g) => g.no)), here = (w: Word) => w.thing === thingOf(p) && ((w.given !== undefined && laid.has(w.given)) || (w.given === undefined && !!w.square && w.square === c.square));
  const near = (w: Word) => !w.square || w.square === c.square || (w.stage ?? "") === (stage ?? ""), full = new Set(words.filter((w) => w.no > knew && !here(w)));
  for (const w of words) if (!near(w) && [...full].reduce((n, x) => n + x.text.length, 0) > LONG) full.delete(w);
  const told = words.map((w) => `  #${w.no}${w.no > knew && knew ? " NEW" : ""}, ${speaker(w)}, ${place(s, w)}: ${full.has(w) ? spoken(w) : here(w) ? `(it lies in this call) ${line(w.quote ?? w.text, 80)}` : line(w.quote ?? w.text)}`);
  const open = points.filter((x) => x.state === "open" || x.state === "disputed"), done = points.filter((x) => !open.includes(x)), ids = (state: FlowPoint["state"]) => done.filter((x) => x.state === state).map((x) => x.id);
  return [
    "THE CASE. It goes with the work from the beginning to the end; this is what holds now.",
    ...(told.length ? ["What the user said, in this order. A later word outweighs an earlier one, and the task; one about a single place holds for that place alone; a soft one (\"a little more\") stays soft: do not make a number of it.", ...told] : []),
    ...works.flatMap((w) => { const g = workAt(p.r, c, w), v = g && versionsOf(s, r, thingOf(p), w).find((x) => x.p.r === p.r && x.g.no === g.no); return v ? [versionLine(s, v, words, !laid.has(v.g.no))] : []; }),
    ...(open.length ? ["Open remarks:", ...open.map((x) => `  ${x.id}. ${x.by}: ${pointLine(x)}${x.hard ? " [a fact]" : ""}${x.state === "disputed" ? `\n     ${why(x, "disputed")}` : x.claim ? `\n     The author says it is mended${x.claim === "-" ? "" : `: ${x.claim}`}. Nobody has looked yet.` : ""}`)] : []),
    ...(done.length ? [`Settled, not to be raised again: ${(["allowed", "nofault", "fixed"] as const).flatMap((f) => (ids(f).length ? [`${FATE[f]}: ${ids(f).join(", ")}`] : [])).join("; ")}.`] : []),
    ...(works.length ? [answers(p, c, open)] : []),
    ...(file ? [`All of it, with every version and remark: ${file}. Open it when you need more than this.`] : []),
  ].filter(Boolean).join("\n");
}
const why = (x: FlowPoint, state: FlowPoint["state"]) => { const y = x.steps.filter((z) => z.state === state && !z.late).at(-1); return y ? `${y.who || "The user"}, ${FATE[state]}${y.why ? `: ${y.why}` : ""}${y.word ? ` (by #${y.word})` : ""}` : ""; };
/** How remarks are answered, for the one who reads it. */
function answers(p: Part, c: FlowCall, open: FlowPoint[]): string {
  const own = p.s.arrows.some((a) => a.from === c.square && worksOf(p.s).includes(a.parcel));
  if (own) return open.length ? "With your parcel say what you did about the remarks: points: [{ id, state: \"fixed\" or \"disputed\", why }]. You do not close them yourself: it is looked at again." : "";
  return "With your parcel, whichever it is, speak of the work in points: [{ what, where }] for a new remark, [{ id, state, why }] for one that is there: \"fixed\", \"nofault\", \"open\", or \"allowed\" with word: the number of what the user said that lets it be. " +
    "What you do not name stays as it was.";
}
function versionLine(s: FlowScheme, v: Version, words: Word[], files: boolean): string {
  const by = squareOf(v.p.s, v.g.from), late = v.g.basis !== undefined ? words.filter((w) => w.no > v.g.basis!).map((w) => `#${w.no}`) : [];
  return `The work now: [${v.g.parcel}], version ${v.no}${by ? `, by ${doneBy(by) || "the user"}` : ""}${v.again ? "; it was given again with the same files, nothing in them has changed" : ""}${late.length ? `; it was made before ${late.join(", ")} was said` : ""}.${files && v.g.files.length ? `\n${v.g.files.map((f) => `  ${f.role ? `${f.role}: ` : ""}${f.path}`).join("\n")}` : ""}`;
}

const time = (at: number) => { const d = new Date(at); return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`; };
/** The whole case, as one of its participants may read it at a call (without a call: all of it). */
export function caseText(s: FlowScheme, r: FlowRun, p: Part = { s, r }, c?: FlowCall): string {
  const thing = thingOf(p), hide = c ? hiddenFrom(p, c) : undefined, runs = partsOf(s, r).filter((x) => thingOf(x) === thing), words = wordsFor(s, r, p), all = pointsOf(s, r, hide), mine = all.filter((x) => x.thing === thing || (!!thing && !x.thing && x.item?.toLowerCase() === p.sub!.key.toLowerCase()));
  const events = [...runs.flatMap((x) => x.r.givens.filter((g) => !hide?.(x, g)).map((g) => ({ at: g.at, text: givenText(s, r, x, g, all) }))),
    ...words.filter((w) => w.given === undefined || w.thing !== thing).map((w) => ({ at: w.at, text: `#${w.no}, ${speaker(w)}, ${place(s, w)}:\n${spoken(w)}` })),
    ...(r.notes ?? []).flatMap((n) => { const x = n.on && mine.find((y) => y.id === n.on!.id); return x ? [{ at: n.at, text: `The user on remark ${x.id}: ${FATE[n.on!.state]}.` }] : []; })].sort((a, b) => a.at - b.at);
  const things = thing ? [] : [...new Set(partsOf(s, r).map(thingOf).filter(Boolean))].map((id) => thingLine(s, r, id, all));
  return [`# ${s.block}, run ${r.no}${thing ? `: "${p.sub!.key}"` : ""}`, ...events.map((e) => `## ${time(e.at)}  ${e.text}`), ...(things.length ? ["## The things, each has a case of its own", things.join("\n")] : []),
    ...(mine.length ? ["## The remarks", mine.map((x) => [`${x.id}. ${x.by}, version ${x.steps[0].version}: ${pointLine(x)} - ${FATE[x.state]}${x.claim ? ", the author says it is mended" : ""}`,
      ...x.steps.slice(1).map((y) => `   version ${y.version}, ${y.who || "the user"}: ${FATE[y.state]}${y.kind === "program" && y.value !== undefined && y.state === "open" ? ` (${y.value})` : ""}${y.why ? `: ${y.why}` : ""}${y.word ? ` (by #${y.word})` : ""}${y.late ? " (it changed nothing: said of an earlier version, or another judge left it open)" : ""}`)].join("\n")).join("\n")] : [])].join("\n\n") + "\n";
}
function givenText(s: FlowScheme, r: FlowRun, p: Part, g: FlowGiven, all: FlowPoint[]): string {
  const q = squareOf(p.s, g.from), v = worksOf(p.s).includes(g.parcel) ? versionsOf(s, r, thingOf(p), g.parcel).find((x) => x.p.r === p.r && x.g.no === g.no) : undefined, on = g.of !== undefined ? p.r.givens.find((x) => x.no === g.of) : undefined;
  const of = on && worksOf(p.s).includes(on.parcel) ? versionsOf(s, r, thingOf(p), on.parcel).find((x) => x.p.r === p.r && x.g.no === on.no)?.no : undefined, who = g.from === "start" ? "The task" : `${doneBy(q ?? { who: "" }) || (g.by ? `${g.by}, in the user's place` : "THE USER")}`;
  const points = (g.points ?? []).flatMap((m) => { const x = all.find((y) => y.id === m.id); return x ? [`  remark ${x.id}${m.state ? `: ${FATE[m.state]}${m.why ? `: ${m.why}` : ""}${m.word ? ` (by #${m.word})` : ""}` : `: ${pointLine({ ...x, ...m, id: x.id, what: m.what ?? x.what, state: x.state })}`}`] : []; });
  return [`${g.word ? `#${g.word}, ` : ""}${who}: [${g.parcel}]${v ? `, version ${v.no}${v.again ? ", given again: the same files" : ""}` : ""}${of ? `, of version ${of}` : ""}`, textOf(g), g.files.map((f) => `  ${f.path}`).join("\n"), points.join("\n")].filter(Boolean).join("\n");
}
function thingLine(s: FlowScheme, r: FlowRun, id: string, all: FlowPoint[]): string {
  const run = partsOf(s, r).filter((p) => thingOf(p) === id).at(-1)!, n = worksOf(run.s).map((w) => versionsOf(s, r, id, w).at(-1)?.no ?? 0).reduce((a, b) => Math.max(a, b), 0), open = all.filter((x) => x.thing === id && (x.state === "open" || x.state === "disputed")).length;
  const last = wordsFor(s, r, run).filter((w) => isUsers(w)).at(-1), late = run.r.state === "done" && last && last.at > (run.r.endAt ?? 0);
  return `- ${id.slice(id.lastIndexOf("|") + 1)}: ${run.r.state === "done" ? "through" : "at work"}${n ? `, version ${n}` : ""}${open ? `, ${open} open remark(s)` : ""}${late ? `; it was made before #${last.no} was said` : ""}`;
}
