// A square that calls one of the precise tools (../tools): by the answer Focus itself says which parcel goes on, and with which files.
import * as fs from "fs";
import * as path from "path";
import type { FlowChecked, FlowContent, FlowFile, FlowRemark, FlowTool } from "../../flowTypes";
import type { Found, Report } from "../tools/toolReport";
import { type Tool, word } from "../tools/toolSpec";
import { EVERY } from "./case";
import { kindOf } from "./files";

/** Something is to be mended: fault, with the pictures of the places. Nothing: pass, with what the tool made, else with what it was given. When somebody has to look, or not
 *  all could be checked: look, where the square has such a way, else pass; the words say it in any case. dir: where the answer lies; given: the files of the parcels it was handed. */
export function byAnswer(t: FlowTool, r: Report, holds: (parcel: string) => FlowContent, dir: string, given: string[]): { parcel: string; text?: string; files: string[]; along: FlowFile[] } {
  const bad = r.verdict === "fault", parcel = bad ? t.fault! : r.verdict === "clean" ? t.pass! : t.look ?? t.pass!, c = holds(parcel);
  const its = (l: string[]) => l.map((f) => path.join(dir, f)), shots = its(r.images), made = its(r.files), [least, most] = c.files ?? [0, 0];
  const groups = (bad ? [shots, made, given] : [made, given, shots]).map((l) => l.filter((f) => !c.kind || c.kind === "any" || kindOf(f) === c.kind));
  const files = (groups.find((l) => l.length >= Math.max(1, least)) ?? groups.flat()).slice(0, most);
  const along = c.text ? shots.filter((f) => !files.includes(f)).map((f): FlowFile => ({ name: path.basename(f), path: f, kind: "image", size: fs.statSync(f).size })) : [];
  return { parcel, ...(c.text ? { text: r.text } : {}), files, along };
}

/** What the scheme's own code says of a work: points - what it found, checked - the names of its checks that were really done. Points without checked: all were done, so what is not named any more is
 *  mended; neither of them: nothing was looked at. At a gate each is a fact, but one with hard: false. */
export function foundBy(v: { points?: unknown; checked?: unknown }, gate = false): { points: FlowRemark[]; checked: FlowChecked[] } {
  const list = (x: unknown): any[] => (Array.isArray(x) ? x : []).filter((y) => y !== undefined && y !== null), num = (x: unknown) => (typeof x === "number" && Number.isFinite(x) ? x : undefined);
  const points = list(v.points).map((m): FlowRemark => (typeof m === "string" ? { what: m, ...(gate ? { hard: true } : {}) } : JSON.parse(JSON.stringify({ what: String(m.what ?? m.key ?? ""), where: m.where && String(m.where), item: m.item && String(m.item), check: m.check && String(m.check), key: m.key === undefined ? undefined : String(m.key),
    value: num(m.value), limit: num(m.limit), unit: m.unit && String(m.unit), worse: m.worse === "more" || m.worse === "less" ? m.worse : undefined, cause: m.cause && String(m.cause), hard: gate && m.hard !== false ? true : undefined }))));
  const checked = Array.isArray(v.checked) ? list(v.checked).map((x): FlowChecked => (typeof x === "string" ? { check: x } : { check: String(x.check ?? ""), ...(x.item ? { item: String(x.item) } : {}), ...(x.key !== undefined ? { key: String(x.key) } : {}) })) : Array.isArray(v.points) ? [{ check: EVERY }] : [];
  return { points, checked };
}

/** One finding of a tool in words, for a remark: the check and what it says, or that alone when it is a sentence (it begins with a capital letter). */
export const foundWords = (t: Tool | undefined, lang: string) => (f: Found): string => {
  const say = (key: string) => (t ? word(t, lang, key) : undefined), vars: Record<string, unknown> = { ...(f.n !== undefined ? { n: f.n } : {}), ...f.vars };
  const said = (say(f.say ?? `${f.check}.say`) ?? "").replace(/\{(\w+)\}/g, (m, k: string) => (vars[k] === undefined ? m : [vars[k]].flat().join(", ")));
  return /^\p{Lu}/u.test(said) ? said : [say(f.check) ?? f.check, said].filter(Boolean).join(": ");
};

/** What a tool would answer when all is well, for a try in which nothing is run. */
export const standIn = (t: FlowTool): Report => ({ tool: t.name, v: 0, verdict: "clean", found: [], unchecked: [], facts: [], files: [], images: [], seen: {}, off: [], settings: { checks: {}, set: {}, said: [] }, seconds: 1, text: "(the tool is not run in a try)" });
