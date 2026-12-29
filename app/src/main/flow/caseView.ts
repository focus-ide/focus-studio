// The case of a run (case.ts) as the window shows it: what holds now, and all that happened, in its order. The words and the files stay where they are, in the run: here it is
// only told which of them. Plain rules over plain data.
import type { FlowCase, FlowCasePoint, FlowCaseWord, FlowEvent, FlowGiven, FlowPoint, FlowRemark, FlowRun, FlowScheme, FlowStep } from "../../flowTypes";
import { isUsers, kindOf, pointsFor, pointsOf, thingOf, type Version, versionsOf, type Word, wordsOf, worksOf } from "./case";
import { type Part, partsOf } from "./each";
import { callOf, castOf, givenOf, overtaken, parcelOf, squareOf } from "./engine";
import { CODE, EXPERT } from "./graph";
import { tr } from "../core/strings";
import { toolNamed } from "../tools/toolHost";

/** So many of the user's words stand under "now". */
const LAST = 2;
/** From here on a number is one that people name for its size (triangles, words); smaller ones may be anything: a version, a sketch. */
const COUNTED = 100;
/** So many letters before and after a number are looked at for what it counts. */
const NEAR = 24;
/** Beside these words, or as one side of "4096 x 4096", a number counts something else than a check does: pixels, seconds, a texture. In the language of the window; with a star: the beginning of a word. */
const others = () => { const l = tr("flow.otherMeasures").split(" "), pick = (stem: boolean) => l.filter((x) => x.endsWith("*") === stem).map((x) => x.replace("*", "")).join("|"); return new RegExp(`(?<!\\p{L})(?:(?:${pick(false)})(?!\\p{L})|${pick(true)})|[%°]|#\\s*[x\u0445×*]\\s*\\d|\\d\\s*[x\u0445×*]\\s*#`, "iu"); };

/** What is read of one run while its case is told: the versions and names are looked up once. */
interface Told { s: FlowScheme; r: FlowRun; words: Word[]; all: FlowPoint[]; parts: Part[]; versions(thing: string, parcel: string): Version[]; veiled(p: Part, g: FlowGiven): boolean; name(thing: string): string | undefined }

const own = (w: Word) => (w.quote || w.text).trim();
const standing = (l: FlowStep[]) => l.filter((y) => !y.late).at(-1)?.state;
const last = (x: FlowPoint, of: (y: FlowStep) => boolean) => x.steps.filter((y) => !y.late && of(y)).at(-1);

/** The numbers in a text, "5 000" and "5,000" too, with what stands around each in the same sentence. */
const numbers = (text: string) => [...text.matchAll(/\d+(?:[ \u00a0\u202f,.]\d{3})+(?!\d)|\d+/g)].map((m) => ({ n: Number(m[0].replace(/\D/g, "")), around: `${text.slice(Math.max(0, m.index - NEAR), m.index).split(/[.,;:!?\n]/).at(-1)}#${text.slice(m.index + m[0].length, m.index + m[0].length + NEAR).split(/[.,;:!?\n]/)[0]}` }));
/** The number of about this size that the user named last, of this thing or of all of them. It is shown beside the measured one with their words, nothing is decided by it. A number that counts something else is left
 *  out, unless one who judges went by these very words. */
function namedNear(t: Told, x: FlowPoint, words: Word[]): FlowCasePoint["said"] {
  const value = x.value, its = (x.item ?? t.name(x.thing))?.toLowerCase(), by = new Set(x.steps.map((y) => y.word)), other = others();
  if (value === undefined || value < COUNTED) return undefined;
  for (const w of [...words].reverse()) if (isUsers(w) && (!(w.called ?? w.item) || (w.called ?? w.item)!.toLowerCase() === its)) {
    const text = own(w), hit = numbers(text).find(({ n, around }) => n >= COUNTED && n > value / 2.5 && n < value * 2.5 && (by.has(w.no) || !other.test(around)));
    if (hit) return { value: hit.n, text };
  }
  return undefined;
}
/** The user's words by which a remark is let be, as they said them, and who took them so. */
function letBy(t: Told, x: FlowPoint): FlowCasePoint["let"] {
  const y = last(x, (z) => z.state === "allowed"), w = t.words.find((z) => z.no === y?.word);
  if (!y || (y.kind === "user" && !w?.by)) return { text: y?.why ?? "" };
  const by = y.kind === "user" ? w?.by : y.who, note = y.kind === "user" ? w?.text : y.why;
  return { text: w ? own(w) : "", ...(by ? { by } : {}), ...(note?.trim() && note.trim() !== (w && own(w)) ? { note } : {}) };
}
function pointIn(t: Told, x: FlowPoint, words: Word[]): FlowCasePoint {
  const newest = t.versions(x.thing, x.work).at(-1)?.no ?? 0, judged = last(x, (y) => y.kind === "judge" && !!y.why), why = x.state === "disputed" ? last(x, (y) => y.state === "disputed")?.why : undefined, said = namedNear(t, x, words), thing = t.name(x.thing);
  return { id: x.id, what: x.what, work: x.work, by: x.steps[0].who, state: x.state, version: x.version, ...(x.where ? { where: x.where } : {}), ...(x.item ? { item: x.item } : {}), ...(thing ? { thing } : {}), ...(x.value !== undefined ? { value: x.value } : {}), ...(x.limit !== undefined ? { limit: x.limit } : {}),
    ...(x.unit ? { unit: x.unit } : {}), ...(x.count && x.count > 1 ? { count: x.count } : {}), ...(x.hard ? { hard: true as const } : {}), ...(x.version < newest ? { old: true as const } : {}), ...(x.claim ? { claim: x.claim } : {}), ...(why ? { why } : {}), ...(x.state === "allowed" ? { let: letBy(t, x) } : {}),
    ...(judged ? { word: { who: judged.who, why: judged.why!, ...(judged.version < newest ? { version: judged.version } : {}) } } : {}), ...(said ? { said } : {}) };
}
const wordIn = (w: Word): FlowCaseWord => ({ no: w.no, at: w.at, text: own(w), ...(w.by ? { by: w.by } : {}), ...(w.quote && w.text.trim() && w.text.trim() !== w.quote.trim() ? { note: w.text } : {}), ...(w.square ? { square: w.square } : {}), ...(w.item ? { item: w.item } : {}), ...(w.files ? { files: w.files } : {}) });

/** What a parcel says of one remark. An author only claims; what a judge says against the user, or against another one who left it open, is an opinion. */
function saidOf(t: Told, p: Part, g: FlowGiven, m: FlowRemark): NonNullable<FlowEvent["points"]> {
  const x = t.all.find((y) => y.id === m.id), program = squareOf(p.s, g.from)?.who === CODE;
  if (!x) return [];
  const at = x.steps.findIndex((y) => y.from === g.from && y.at === g.at && y.state === m.state), step = x.steps[at], state = m.state ?? "open", was = x.seen.filter((y) => y.at < g.at).at(-1)?.value, quote = m.word === undefined ? undefined : t.words.find((w) => w.no === m.word);
  const now = program && standing(x.steps.filter((y) => y.at <= g.at)), stays = step?.late ? standing(x.steps.slice(0, at)) : now && now !== "fixed" ? now : undefined, held = stays === state ? undefined : stays;
  return [{ id: x.id, what: m.what ?? x.what, state, ...(m.why ? { why: m.why } : {}), ...(m.value !== undefined ? { value: m.value } : {}), ...(m.unit ? { unit: m.unit } : {}), ...(program && x.steps[0].at !== g.at ? { again: true as const, ...(was === undefined ? {} : { was }) } : {}),
    ...(state === "fixed" && !program && kindOf(p, g.from, x.work, !x.thing) === "author" ? { claim: true as const } : {}), ...(held ? { held } : {}), ...(quote ? { quote: own(quote) } : {}) }];
}
/** Did a program that checks really look? What it found before and says nothing of now was not looked at. */
function verdictOf(t: Told, p: Part, g: FlowGiven): FlowEvent["verdict"] {
  if (g.missed) return "part";
  if (!g.points?.length && !g.checked?.length) return g.files.length ? undefined : "none"; // (one that only takes pictures checks nothing)
  const left = t.all.some((x) => x.from === g.from && x.thing === thingOf(p) && x.steps[0].at < g.at && !g.points?.some((m) => m.id === x.id) && ["open", "disputed"].includes(standing(x.steps.filter((y) => y.at <= g.at)) ?? ""));
  const tool = squareOf(p.s, g.from)?.code?.tool;
  return left ? "part" : g.points?.length || (tool && toolNamed(tool.name)?.spec.shows) ? undefined : "clean";
}
type Entry = FlowEvent & { ord: number };
function givenEvents(t: Told, p: Part): Entry[] {
  const part = p.call ? { call: p.call.id, key: p.sub!.key } : undefined, works = worksOf(p.s), thing = thingOf(p);
  return p.r.givens.flatMap((g): Entry[] => {
    const q = squareOf(p.s, g.from), base = { at: g.at, ord: g.ord ?? 0, key: `${part ? `${part.call}.${part.key}.` : ""}${g.no}`, given: g.no, ...(part ? { part } : {}) };
    if (!q) return part ? [] : [{ ...base, kind: "task", who: [] }];
    if (q.code?.join || q.each || t.veiled(p, g)) return []; // (it only brings together what stands there already)
    const v = works.includes(g.parcel) ? t.versions(thing, g.parcel).find((x) => x.p.r === p.r && x.g.no === g.no) : undefined, word = g.word !== undefined ? t.words.find((w) => w.no === g.word) : undefined, code = q.who === CODE, checks = !!parcelOf(p.s, g.parcel)?.content.review || (code && !!(g.points || g.checked || g.missed));
    const mended = t.all.filter((x) => x.steps.some((y) => y.kind === "program" && y.state === "fixed" && y.from === g.from && y.at === g.at)).map((x) => x.what), points = (g.points ?? []).flatMap((m) => saidOf(t, p, g, m)), verdict = code && checks ? verdictOf(t, p, g) : undefined;
    return [{ ...base, kind: !q.who ? (word ? "word" : "gave") : v ? "work" : checks ? "review" : "gave", who: !q.who ? [] : code ? [CODE] : q.expert ? [`${EXPERT} ${q.expert}`] : castOf(q), square: p.call?.square ?? g.from, ...(g.term ? { term: true as const } : {}),
      ...(v ? { version: v.no, ...(v.again ? { same: true as const } : {}) } : {}), ...(word ? { word: wordIn(word) } : {}), ...(points.length ? { points } : {}), ...(mended.length ? { mended } : {}), ...(verdict ? { verdict } : {}) }];
  });
}
/** What the user said past the squares; of a decision with the remarks as they were measured then. */
function wordEvent(t: Told, w: Word): Entry {
  const n = t.r.notes?.find((x) => x.word === w.no), points = (n?.on ?? []).flatMap((o): NonNullable<FlowEvent["points"]> => {
    const x = t.all.find((y) => y.id === o.id), at = x?.steps.findIndex((y) => y.kind === "user" && !y.from && y.word === w.no) ?? -1, value = x?.seen.filter((y) => y.at <= w.at && y.version <= (o.version ?? Infinity)).at(-1)?.value, held = x?.steps[at]?.late ? standing(x.steps.slice(0, at)) : undefined;
    return x ? [{ id: x.id, what: x.what, state: o.state, ...(o.why ? { why: o.why } : {}), ...(value !== undefined ? { value } : {}), ...(x.unit ? { unit: x.unit } : {}), ...(held ? { held } : {}) }] : [];
  });
  return { key: `#${w.no}`, kind: points.length ? "let" : "word", at: w.at, ord: n?.ord ?? 0, who: [], word: wordIn(w), ...(w.square ? { square: w.square } : {}), ...(points.length ? { points } : {}) };
}
const historyOf = (t: Told): FlowEvent[] => [...t.parts.flatMap((p) => givenEvents(t, p)), ...t.words.filter((w) => w.given === undefined).map((w) => wordEvent(t, w))].sort((a, b) => a.at - b.at || a.ord - b.ord).map(({ ord: _, ...e }) => e);

/** Up to which of the user's words a work was made: a program knows only what those knew whose work it was given. */
function knew(t: Told, g: FlowGiven): number | undefined {
  if (squareOf(t.s, g.from)?.who !== CODE) return g.basis;
  const all = (callOf(t.r, g.call ?? 0)?.came ?? []).flatMap((c) => { const x = givenOf(t.r, c.given); return (x && x.no < g.no ? knew(t, x) : undefined) ?? []; });
  return all.length ? Math.max(...all) : undefined;
}
/** The work as it is now: what the scheme calls its main, whoever makes it; before that is there, or where nothing is called so, a version of what remarks are for, else the last thing with files that was made, by an AI rather
 *  than by a program. */
function workNow(t: Told): FlowCase["work"] {
  const { s, r } = t, root = t.parts[0], works = worksOf(s), made = r.givens.filter((g) => { const q = squareOf(s, g.from); return !!q?.who && !t.veiled(root, g); }), main = s.result?.main;
  const g = (main && made.filter((x) => x.parcel === main).at(-1)) || (made.filter((x) => works.includes(x.parcel)).at(-1) ?? made.filter((x) => x.files.length && squareOf(s, x.from)!.who !== CODE).at(-1));
  if (!g) return undefined;
  const basis = knew(t, g), sentBack = r.givens.some((x) => x.no > g.no && squareOf(s, x.from)?.who === "" && s.arrows.some((a) => a.from === x.from && a.parcel === x.parcel && a.back));
  const behind = sentBack || t.words.some((w) => isUsers(w) && (own(w) || w.files?.length) && !r.notes?.some((n) => n.word === w.no && n.on) && (basis !== undefined ? w.no > basis : w.at > g.at));
  return { given: g.no, version: t.versions("", g.parcel).find((x) => x.p.r === r && x.g.no === g.no)?.no ?? g.round, ...(behind ? { behind: true as const } : {}), ...(overtaken(s, r, g) ? { stale: true as const } : {}) };
}

/** past: with the history. */
export function caseView(s: FlowScheme, r: FlowRun, past = true): FlowCase {
  const veiled = (p: Part, g: FlowGiven) => r.state !== "done" && r.state !== "stopped" && !!parcelOf(p.s, g.parcel)?.content.hidden; // (the user is not to know of it before the end)
  const parts = partsOf(s, r), names = new Map(parts.flatMap((p) => (p.sub ? [[thingOf(p), p.sub.key] as const] : []))), had = new Map<string, Version[]>();
  const versions = (thing: string, parcel: string) => { const key = `${thing}|${parcel}`; let l = had.get(key); if (!l) had.set(key, l = versionsOf(s, r, thing, parcel)); return l; };
  const t: Told = { s, r, words: wordsOf(s, r), all: pointsOf(s, r, veiled), parts, versions, veiled, name: (thing) => names.get(thing) }, spoken = t.words.filter((w) => !r.notes?.some((n) => n.word === w.no && n.on));
  const open = t.all.filter((x) => x.state === "open" || x.state === "disputed" || x.state === "allowed"), yours: Record<number, number[]> = {}, work = workNow(t);
  for (const p of parts) for (const c of p.r.calls) if (c.state === "open" && squareOf(p.s, c.square)?.who === "") yours[c.id] = pointsFor(s, r, p, c).filter((x) => open.some((y) => y.id === x.id)).map((x) => x.id);
  return { points: open.map((x) => pointIn(t, x, spoken)), yours, words: spoken.filter((w) => isUsers(w) && own(w)).slice(-LAST).map(wordIn), ...(work ? { work } : {}), ...(past ? { events: historyOf(t) } : {}) };
}
