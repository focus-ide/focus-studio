// What a tool answers: one shape for all of them. The same data make the words for the AIs and the user, so both read of one thing.
import type { Level, Settings, Texts, Tool, Value } from "./toolSpec";
import { word } from "./toolSpec";

/** One thing that was found. say, vars: its words, by a key of texts.json (without it "<check>.say"); measured, limit: against what it was held; n: how many of them;
 *  where: exactly - points, faces, a cell, a time, a selector; place: the same in words; shot: a picture of it, a file of the answer. */
export interface Found { check: string; as?: Level; say?: string; vars?: Record<string, Value>; measured?: number; limit?: number; unit?: string; n?: number; where?: Record<string, unknown>; place?: string; shot?: string }
/** What its code gives back (plugins/tools/_lib/job.js, job.py). unchecked: what could not be looked at, and why; facts: numbers without a judgement. */
export interface Raw { found: Found[]; unchecked: { check: string; why: string }[]; facts: { key: string; vars?: Record<string, Value>; value?: Value; unit?: string }[]; files: string[]; images: string[]; seen?: Record<string, { of: number; done: number }> }
/** fault: something must be mended; look: somebody has to look; partly: nothing was found, but not all could be looked at; clean. */
export type Verdict = "fault" | "look" | "partly" | "clean";
export interface Report extends Raw { tool: string; v: number; verdict: Verdict; off: string[]; settings: Settings; seconds: number; text: string }

/** Of each check the words tell so many. */
const FEW = 10;
const num = (v: Value) => (typeof v === "number" ? String(Number.isInteger(v) ? v : Number(v.toPrecision(4))) : Array.isArray(v) ? v.map((x) => (typeof x === "number" ? Number(x.toPrecision(4)) : x)).join(", ") : String(v));
const put = (s: string, vars: Record<string, Value> = {}) => s.replace(/\{(\w+)\}/g, (m, k: string) => (vars[k] === undefined ? m : num(vars[k])));

/** shared: the words all tools have in common (plugins/tools/_lib/texts.json). */
export function report(t: Tool, raw: Raw, settings: Settings, seconds: number, lang: string, shared: Texts): Report {
  const on = (id: string) => settings.checks[id]?.on ?? true, found = raw.found.filter((f) => on(f.check)).map((f) => ({ ...f, as: f.as && settings.checks[f.check]?.as !== "fact" && rank(f.as) > rank(settings.checks[f.check]?.as ?? "fault") ? f.as : settings.checks[f.check]?.as ?? f.as ?? "fault" }));
  const unchecked = raw.unchecked.filter((u) => on(u.check)), off = Object.entries(settings.checks).filter(([, c]) => !c.on).map(([id]) => id);
  const verdict: Verdict = found.some((f) => f.as === "fault") ? "fault" : found.some((f) => f.as === "look") ? "look" : unchecked.length || Object.values(raw.seen ?? {}).some((s) => s.done < s.of) ? "partly" : "clean";
  const r: Report = { tool: t.spec.id, v: t.spec.v, verdict, ...raw, found, unchecked, off, settings, seconds, text: "" };
  r.text = inWords(t, r, lang, shared);
  return r;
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
  const facts = r.facts.map((f) => `- ${put(word(t, lang, f.key) ?? w(f.key) ?? f.key, f.vars)}${f.value !== undefined ? `: ${num(f.value)}${unit(f.unit)}` : ""}`), few = Object.entries(r.seen ?? {}).filter(([, s]) => s.done < s.of);
  return [`${called("name")}: ${w(`verdict.${r.verdict}`)}.`, ...(r.off.length ? [`${w("off")}: ${r.off.map(called).join(", ")}.`] : []), ...part("fault"), ...part("look"),
    ...(r.unchecked.length || few.length ? [w("partly"), ...r.unchecked.map((u) => `- ${called(u.check)}: ${put(word(t, lang, u.why) ?? w(u.why) ?? u.why)}`), ...few.map(([id, s]) => `- ${called(id)}: ${put(w("seen"), { ...s })}`)] : []),
    ...(facts.length || r.found.some((f) => f.as === "fact") ? [w("fact"), ...few_(r.found.filter((f) => f.as === "fact")), ...facts] : []), ...(r.settings.said.length ? [`${w("set")}: ${r.settings.said.join("; ")}.`] : [])].join("\n");
}
