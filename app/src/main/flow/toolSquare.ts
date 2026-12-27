// A square that calls one of the precise tools (../tools): by the answer Focus itself says which parcel goes on, and with which files.
import * as fs from "fs";
import * as path from "path";
import type { FlowContent, FlowFile, FlowTool } from "../../flowTypes";
import type { Found, Report } from "../tools/toolReport";
import { type Tool, word } from "../tools/toolSpec";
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

/** One finding of a tool in words, for a remark. */
export const foundWords = (t: Tool | undefined, lang: string) => (f: Found): string => {
  const say = (key: string) => (t ? word(t, lang, key) : undefined), vars: Record<string, unknown> = { ...(f.n !== undefined ? { n: f.n } : {}), ...f.vars };
  const said = (say(f.say ?? `${f.check}.say`) ?? "").replace(/\{(\w+)\}/g, (m, k: string) => (vars[k] === undefined ? m : [vars[k]].flat().join(", ")));
  return [say(f.check) ?? f.check, said].filter(Boolean).join(": ");
};

/** What a tool would answer when all is well, for a try in which nothing is run. */
export const standIn = (t: FlowTool): Report => ({ tool: t.name, v: 0, verdict: "clean", found: [], unchecked: [], facts: [], files: [], images: [], seen: {}, off: [], settings: { checks: {}, set: {}, said: [] }, seconds: 1, text: "(the tool is not run in a try)" });
