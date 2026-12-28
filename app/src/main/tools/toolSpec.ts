// The precise tools (plugins/tools): what each takes, what it looks at, what can be turned on, off and set in it. One folder is one tool: tool.json (this
// shape), texts.json (its words in the languages of Focus), TOOL.md (its instruction), the code. Plain rules over plain data.
import * as fs from "fs";
import * as path from "path";

/** What a found thing means: it must be mended; somebody has to look; a mere number. */
export type Level = "fault" | "look" | "fact";
export type Value = number | string | boolean | number[] | string[];
/** A number or a word that can be set. of: the only words it may be. */
export interface Knob { value: Value; unit?: string; min?: number; max?: number; of?: string[] }
/** on, as: what it is when nobody said otherwise (on: true, as: "fault"). */
export interface Check { on?: boolean; as?: Level; set?: Record<string, Knob> }
/** A sort of files it takes: ext: known by their ends, "*" - any; count: the least and the most. */
export interface Takes { role: string; ext: string[]; count: [number, number] }
/** env: where its code runs - "node": a process of its own; "page": a hidden window of Focus (reads pictures, sound, clips, draws in 3D); "blender": in a
 *  Blender that Focus keeps running. timeout: seconds. runs: the program whose script it is handed and starts, "*" - any command it is handed; an AI may call it by itself only when it was allowed
 *  that program, a square of a workflow always. makes: files to work on with come out of it, not only an answer. */
export interface ToolSpec {
  id: string; v: number; runs?: string; makes?: boolean; env: "node" | "page" | "blender"; code: string; timeout?: number; takes: Takes[]; checks: Record<string, Check>; set?: Record<string, Knob>;
  presets?: Record<string, Record<string, unknown>>;
  /** It takes pictures of a work for others to look at: when it finds nothing, that says nothing of the work. */
  shows?: true;
}
export type Texts = Record<string, Record<string, string>>;
export interface Tool { dir: string; spec: ToolSpec; texts: Texts }

/** How a check stands for one job, all the layers put together. */
export interface SetCheck { on: boolean; as: Level; set: Record<string, Value>; /** Somebody named it: the call or a sheet, not a preset. */ asked?: true }
export interface Settings { checks: Record<string, SetCheck>; set: Record<string, Value>; /** What differs from the tool's own, in words: who said it. */ said: string[] }

const LEVELS: Level[] = ["fault", "look", "fact"];
const plain = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);

/** Was one with these rights allowed to start that program? allow: as a scheme names them, "blender.exe" for "blender" too. */
export const mayStart = (allow: string[] | undefined, program: string): boolean => !!allow?.some((x) => x.toLowerCase().split(/[ .]/)[0] === program);

/** Every tool of a folder of tools; one that is not whole is left out, why: told by broken. */
export function toolsIn(root: string, broken?: (id: string, why: string) => void): Tool[] {
  let names: string[] = [];
  try { names = fs.readdirSync(root).filter((n) => /^[a-z][a-z0-9-]*$/.test(n)); } catch { /* there are none */ }
  return names.sort().flatMap((n) => { try { return [readTool(path.join(root, n))]; } catch (e) { broken?.(n, e instanceof Error ? e.message : String(e)); return []; } });
}
export function readTool(dir: string): Tool {
  const read = (f: string) => JSON.parse(fs.readFileSync(path.join(dir, f), "utf8").replace(/^\uFEFF/, "")), spec = read("tool.json") as ToolSpec, texts = read("texts.json") as Texts, id = path.basename(dir);
  if (spec.id !== id) throw new Error(`tool.json: id is "${spec.id}", its folder "${id}"`);
  if (!["node", "page", "blender"].includes(spec.env) || !fs.existsSync(path.join(dir, spec.code ?? ""))) throw new Error("tool.json: env or code is wrong");
  spec.takes ??= []; spec.checks ??= {}; spec.set ??= {};
  return { dir, spec, texts };
}
/** Its words; the English ones where another language has none. */
export const word = (t: Tool, lang: string, key: string): string | undefined => t.texts[lang]?.[key] ?? t.texts.en?.[key];

/** A value that may stand there, or why not. */
function fit(k: Knob, v: unknown): { v: Value } | string {
  const list = Array.isArray(k.value), want = list ? "a list" : `a ${typeof k.value}`;
  if (list !== Array.isArray(v) || (!list && typeof v !== typeof k.value)) return `it is ${want}`;
  if (typeof v === "number" && (!Number.isFinite(v) || v < (k.min ?? -Infinity) || v > (k.max ?? Infinity))) return `it lies between ${k.min ?? "any"} and ${k.max ?? "any"}`;
  if (k.of && !(list ? (v as unknown[]) : [v]).every((x) => k.of!.includes(String(x)))) return `it is ${list ? "of" : "one of"} ${k.of.join(", ")}`;
  return { v: v as Value };
}

/** The tool's own settings, then each layer over them in turn: a preset, the sheet of the project, what the caller said. A layer: a check by its name - false or true,
 *  "fault", "look", "fact", or { on, as, <its numbers> }; a setting by its name; preset: a name or several; only: the checks that stay on. Everything that cannot be is
 *  told at once: a word that nobody knows would else pass for a check that was made. */
export function settle(t: Tool, layers: { from: string; set?: Record<string, unknown> }[]): Settings | string {
  const { spec } = t, wrong: string[] = [], said: string[] = [];
  const out: Settings = { checks: Object.fromEntries(Object.entries(spec.checks).map(([id, c]) => [id, { on: c.on ?? true, as: c.as ?? "fault", set: Object.fromEntries(Object.entries(c.set ?? {}).map(([k, x]) => [k, x.value])) }])),
    set: Object.fromEntries(Object.entries(spec.set ?? {}).map(([k, x]) => [k, x.value])), said };
  const lay = (from: string, set: Record<string, unknown>, own = true) => {
    for (const name of [set.preset ?? []].flat()) {
      const p = spec.presets?.[String(name)];
      if (p) { said.push(`preset ${name} (${from})`); lay(`preset ${name}`, p, false); } else wrong.push(`${from}: there is no preset "${name}"; there are ${Object.keys(spec.presets ?? {}).join(", ") || "none"}`);
    }
    if (set.only !== undefined) {
      const keep = [set.only].flat().map(String);
      for (const x of keep) if (!spec.checks[x]) wrong.push(`${from}, only: there is no check "${x}"`);
      for (const [id, c] of Object.entries(out.checks)) { c.on = keep.includes(id); if (own && c.on) c.asked = true; }
      said.push(`only ${keep.join(", ")} (${from})`);
    }
    for (const [k, v] of Object.entries(set)) {
      if (k === "preset" || k === "only") continue;
      const c = out.checks[k], its = spec.checks[k];
      if (!c) {
        const knob = spec.set?.[k], r = knob ? fit(knob, v) : `the tool has no "${k}". Its checks: ${Object.keys(spec.checks).join(", ") || "none"}; its settings: ${Object.keys(spec.set ?? {}).join(", ") || "none"}`;
        if (typeof r === "string") wrong.push(`${from}: ${knob ? `${k}: ${r}` : r}`); else { out.set[k] = r.v; said.push(`${k} = ${JSON.stringify(r.v)} (${from})`); }
        continue;
      }
      if (own && v !== false && !(plain(v) && v.on === false)) c.asked = true;
      if (typeof v === "boolean") { c.on = v; said.push(`${k} ${v ? "on" : "off"} (${from})`); continue; }
      if (LEVELS.includes(v as Level)) { c.on = true; c.as = v as Level; said.push(`${k} as ${v} (${from})`); continue; }
      if (!plain(v)) { wrong.push(`${from}: ${k} is true, false, "fault", "look", "fact" or { on, as, ${Object.keys(its.set ?? {}).join(", ")} }`); continue; }
      for (const [x, y] of Object.entries(v)) {
        if (x === "on" && typeof y === "boolean") { c.on = y; said.push(`${k} ${y ? "on" : "off"} (${from})`); }
        else if (x === "as" && LEVELS.includes(y as Level)) { c.as = y as Level; said.push(`${k} as ${y} (${from})`); }
        else {
          const knob = its.set?.[x], r = knob ? fit(knob, y) : `${k} has no "${x}"; it has on, as${Object.keys(its.set ?? {}).map((n) => `, ${n}`).join("")}`;
          if (typeof r === "string") wrong.push(`${from}: ${knob ? `${k}.${x}: ${r}` : r}`); else { c.set[x] = r.v; said.push(`${k}.${x} = ${JSON.stringify(r.v)} (${from})`); }
        }
      }
    }
  };
  for (const { from, set } of layers) if (set !== undefined) { if (plain(set)) lay(from, set); else wrong.push(`${from}: the settings are an object`); }
  return wrong.length ? wrong.join("\n") : out;
}

/** The files by what they are to it. "role=path" says it; the others go by their ends, each role takes as many as it may. A string: what is wrong. */
export function sorted(t: Tool, list: string[]): Record<string, string[]> | string {
  const out: Record<string, string[]> = Object.fromEntries(t.spec.takes.map((x) => [x.role, []])), rest: string[] = [];
  const fits = (x: Takes, f: string) => x.ext.includes("*") || x.ext.includes(path.extname(f).toLowerCase());
  for (const f of list) {
    const m = /^([a-z][a-z0-9]*)=(.+)$/s.exec(f), role = m && t.spec.takes.find((x) => x.role === m[1]);
    if (!role) { rest.push(f); continue; }
    if (!fits(role, m![2])) return `${path.basename(m![2])} cannot be the ${role.role}: that is ${role.ext.join(", ")}.`;
    out[role.role].push(m![2]);
  }
  for (const f of rest) {
    const role = t.spec.takes.find((x) => fits(x, f) && out[x.role].length < x.count[1]);
    if (role) out[role.role].push(f); // (one it has no use for is left out: a parcel may hold more than the tool needs)
  }
  for (const x of t.spec.takes) if (out[x.role].length < x.count[0] || out[x.role].length > x.count[1])
    return `It needs ${x.count[0] === x.count[1] ? x.count[0] : `${x.count[0]} to ${x.count[1]}`} file(s) as "${x.role}" (${x.ext.join(", ")}), there are ${out[x.role].length}.`;
  return out;
}
