// What a tool answers: one shape for all of them. The same data make the words for the AIs and the user, so both read of one thing.
import type { Level, Settings, Texts, Tool, Value } from "./toolSpec";
import { word } from "./toolSpec";

/** One thing that was found. say, vars: its words, by a key of texts.json (without it "<check>.say"); measured, limit: against what it was held; n: how many of them;
 *  where: exactly - points, faces, a cell, a time, a selector; place: the same in words; shot: a picture of it, a file of the answer.
 *  key: by what it is known again when the next version of the work is looked at: which thing, without numbers and paths; several with one key are a group. worse: whether
 *  more or less of its number is worse. A tool names them where it knows better than what the answer makes of the place and the limit. */
export interface Found { check: string; as?: Level; say?: string; vars?: Record<string, Value>; measured?: number; limit?: number; unit?: string; n?: number; where?: Record<string, unknown>; place?: string; shot?: string; key?: string; worse?: "more" | "less" }
/** One in an answer: what it counts as and its key are always there. The key begins with the check: "holes | Visor, high, left". */
export interface Kept extends Found { as: Level; key: string }
/** What its code gives back (plugins/tools/_lib/job.js, job.py). unchecked: what could not be looked at, and why; facts: numbers without a judgement. */
export interface Raw { found: Found[]; unchecked: { check: string; why: string }[]; facts: { key: string; vars?: Record<string, Value>; value?: Value; unit?: string }[]; files: string[]; images: string[]; seen?: Record<string, { of: number; done: number }> }
/** fault: something must be mended; look: somebody has to look; partly: nothing was found, but not all could be looked at; clean. */
export type Verdict = "fault" | "look" | "partly" | "clean";
/** missed: what could not be looked at and why, in a line. */
export interface Report extends Raw { tool: string; v: number; found: Kept[]; verdict: Verdict; off: string[]; settings: Settings; seconds: number; text: string; missed?: string }

/** Of each check the words tell so many. */
const FEW = 10;
const num = (v: Value) => (typeof v === "number" ? String(Number.isInteger(v) ? v : Number(v.toPrecision(4))) : Array.isArray(v) ? v.map((x) => (typeof x === "number" ? Number(x.toPrecision(4)) : x)).join(", ") : String(v));
const put = (s: string, vars: Record<string, Value> = {}) => s.replace(/\{(\w+)\}/g, (m, k: string) => (vars[k] === undefined ? m : num(vars[k])));

const bare = (p: string) => p.replace(/^.*[\\/]/, "");
const textsIn = (v: unknown): string[] => (typeof v === "string" ? [v] : v && typeof v === "object" ? Object.values(v).flatMap(textsIn) : []);
/** Words without what is another one in each version: coordinates, sizes, numbers that stand alone with their unit (a letter or two). The digits of a name (Strap.001, LOD1, 07.png) stay. */
const steady = (s: string) => s.replace(/-?\d+(?:\.\d+)?(?:\s*[,×x]\s*-?\d+(?:\.\d+)?)+(?:\s*px)?/g, "").replace(/(?<![\p{L}\p{N}_.-])[-+]?\d+(?:[.,]\d+)?(?![\p{L}\p{N}_]|[.-]\p{L})(?:\s*(?:%|°|\p{L}{1,2}²?)(?![\p{L}\p{N}]))?/gu, "")
  .replace(/\(\s*[,·/]*\s*\)|\[\s*\]/g, "").replace(/\s+/g, " ").replace(/^[\s:,.;()·/#–—-]+|[\s:,.;(·/#–—-]+$/g, "");
/** files: what the tool was handed, by role. The only file of a role may be called anything: it is the same work under a new name. */
function keyOf(f: Found, files: Record<string, string[]>): string {
  const only = Object.values(files).filter((l) => l.length === 1).map((l) => bare(l[0])), unnamed = (s: string) => only.reduce((x, n) => x.split(n).join(""), s);
  const from = [f.place ?? "", [...new Set(textsIn(f.where).map(bare))].join(", "), bare(String(f.vars?.file ?? ""))];
  const own = unnamed(f.key ?? "").trim(), at = own || from.map((s) => steady(unnamed(s))).find(Boolean);
  return at && at !== f.check ? `${f.check} | ${at}` : f.check;
}
const worseOf = (f: Found): Found["worse"] => f.worse ?? (f.measured === undefined ? (f.n === undefined ? undefined : "more") : f.limit === undefined || f.measured === f.limit ? undefined : f.measured > f.limit ? "more" : "less");
/** Findings of one key are one thing: the worst of them stands for all, n tells how many there are. */
export function grouped(found: Kept[]): Kept[] {
  const out = new Map<string, Kept>();
  for (const f of found) {
    const was = out.get(f.key), n = (was ? was.n ?? 1 : 0) + (f.n ?? 1), a = f.measured, b = was?.measured;
    const first = !was || (rank(f.as) - rank(was.as) || (a === undefined || b === undefined ? 0 : f.worse === "less" ? a - b : b - a)) < 0;
    out.set(f.key, { ...(first ? f : was), ...(was || f.n !== undefined ? { n } : {}) });
  }
  return [...out.values()];
}

/** shared: the words all tools have in common (plugins/tools/_lib/texts.json); files: what it was handed, by role. */
export function report(t: Tool, raw: Raw, settings: Settings, seconds: number, lang: string, shared: Texts, files: Record<string, string[]> = {}): Report {
  const on = (id: string) => settings.checks[id]?.on ?? true, found = raw.found.filter((f) => on(f.check)).map((f) => ({ ...f, as: f.as && settings.checks[f.check]?.as !== "fact" && rank(f.as) > rank(settings.checks[f.check]?.as ?? "fault") ? f.as : settings.checks[f.check]?.as ?? f.as ?? "fault", key: keyOf(f, files), ...(worseOf(f) ? { worse: worseOf(f) } : {}) }));
  const unchecked = raw.unchecked.filter((u) => on(u.check)), off = Object.entries(settings.checks).filter(([, c]) => !c.on).map(([id]) => id);
  const verdict: Verdict = found.some((f) => f.as === "fault") ? "fault" : found.some((f) => f.as === "look") ? "look" : unchecked.length || Object.values(raw.seen ?? {}).some((s) => s.done < s.of) ? "partly" : "clean";
  const r: Report = { tool: t.spec.id, v: t.spec.v, verdict, ...raw, found, unchecked, off, settings, seconds, text: "" };
  const left = [...unlooked(t, r, lang, shared)];
  r.text = inWords(t, r, lang, shared);
  return left.length ? { ...r, missed: left.map(([text, ids]) => `${ids.join(", ")}: ${text}`).join("; ") } : r;
}
/** What was not looked at: checks with one reason together. */
function unlooked(t: Tool, r: Report, lang: string, shared: Texts): Map<string, string[]> {
  const w = (k: string) => shared[lang]?.[k] ?? shared.en[k], called = (id: string) => word(t, lang, id) ?? id, few = Object.entries(r.seen ?? {}).filter(([, s]) => s.done < s.of);
  const why = new Map<string, string[]>(), left = Object.fromEntries(few.map(([id, s]) => [id, put(w("seen"), { ...s })]));
  for (const [id, text] of [...r.unchecked.map((u): [string, string] => [u.check, put(word(t, lang, u.why) ?? w(u.why) ?? u.why) + (left[u.check] ? ` (${left[u.check]})` : "")]), ...few.filter(([id]) => !r.unchecked.some((u) => u.check === id)).map(([id]): [string, string] => [id, left[id]])])
    if (!why.get(text)?.includes(called(id))) why.set(text, [...(why.get(text) ?? []), called(id)]);
  return why;
}
/** The code may take a thing for less than the check is set to ("only a look: it is hidden"), never for more. */
const rank = (l: Level) => ["fault", "look", "fact"].indexOf(l);

function inWords(t: Tool, r: Report, lang: string, shared: Texts): string {
  const w = (k: string) => shared[lang]?.[k] ?? shared.en[k], unit = (u?: string) => (u ? ` ${w(`unit.${u}`) ?? u}` : ""), called = (id: string) => word(t, lang, id) ?? id;
  const line = (f: Found) => {
    const say = put(word(t, lang, f.say ?? `${f.check}.say`) ?? (f.n !== undefined ? "{n}" : ""), { ...(f.n !== undefined ? { n: f.n } : {}), ...f.vars });
    const against = f.measured !== undefined ? ` (${num(f.measured)}${unit(f.unit)}${f.limit !== undefined ? `, ${w("limit")} ${num(f.limit)}` : ""})` : "";
    return `- ${called(f.check)}${say ? `: ${say}` : ""}${against}${f.place ? `. ${f.place}` : ""}${f.shot ? ` [${w("shot")}: ${f.shot}]` : ""}`;
  };
  /** Of each check the first few: whoever mends them needs no hundred of one sort, and all of them lie in the file. */
  const few_ = (l: Found[]) => [...new Set(l.map((f) => f.check))].flatMap((id) => { const all = l.filter((f) => f.check === id); return [...all.slice(0, FEW).map(line), ...(all.length > FEW ? [`- ${called(id)}: ${put(w("more"), { n: all.length - FEW })}`] : [])]; });
  const part = (as: Level) => { const l = few_(r.found.filter((f) => f.as === as)); return l.length ? [w(as), ...l] : []; };
  const facts = r.facts.map((f) => `- ${put(word(t, lang, f.key) ?? w(f.key) ?? f.key, f.vars)}${f.value !== undefined ? `: ${num(f.value)}${unit(f.unit)}` : ""}`);
  const why = unlooked(t, r, lang, shared);
  return [`${called("name")}: ${w(`verdict.${r.verdict}`)}.`, ...(r.off.length ? [`${w("off")}: ${r.off.map(called).join(", ")}.`] : []), ...part("fault"), ...part("look"),
    ...(why.size ? [w("partly"), ...[...why].map(([text, ids]) => `- ${ids.join(", ")}: ${text}`)] : []),
    ...(facts.length || r.found.some((f) => f.as === "fact") ? [w("fact"), ...few_(r.found.filter((f) => f.as === "fact")), ...facts] : []), ...(r.settings.said.length ? [`${w("set")}: ${r.settings.said.join("; ")}.`] : [])].join("\n");
}
