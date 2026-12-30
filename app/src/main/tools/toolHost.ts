// The precise tools at work: one is called by its name with files and settings, it measures, one and the same answer comes back (toolReport.ts). Called by the squares
// of a workflow (flow/run.ts), by the AIs (toolCalls.ts), and from the command line while a tool is being written (cli.ts).
import * as fs from "fs";
import * as path from "path";
import { pathToFileURL } from "url";
import { log } from "../core/log";
import { builtinPluginsDir, viewRoots } from "../core/paths";
import { findBlender, inBlender, NO_BLENDER } from "./envBlender";
import { inNode } from "./envNode";
import { Line } from "./line";
import { inPage } from "./envPage";
import { type Raw, report, type Report } from "./toolReport";
import { readTool, type Settings, settle, sorted, type Tool, toolsIn, word } from "./toolSpec";

/** What the code of a tool is handed (plugins/tools/_lib). op "samples", "make": its samples are told, one of them is made (cli.ts). */
/** calm: without the graphics card. */
export interface Order { calm?: boolean; id: number; op: "run" | "samples" | "make"; dir: string; code: string; lib: string; views: string; out: string; lang: string; files: Record<string, string[]>; settings: Settings; name?: string }
/** files: full paths, "role=path" for one whose role its end does not tell. sheets: files with the settings of the project, by the tools' names; the later one is stronger; set: what the caller says, the
 *  strongest of all. out: a folder for the answer; report: another one for report.json. */
export interface Wanted { tool: string; files: string[]; set?: Record<string, unknown>; sheets?: string[]; out: string; report?: string; lang: string; stop?: AbortSignal; waits?: (why?: { free?: number }) => void }

/** The file with the settings of a project: { "mesh": { … }, "lods": { … } }, in the project's folder; one in a scheme's own folder goes over it. */
export const SHEET = "focus-tools.json";
const own = () => path.join(builtinPluginsDir(), "tools"), LIMIT = 300;
/** The words all tools have in common. */
const shared = (): Record<string, Record<string, string>> => JSON.parse(fs.readFileSync(path.join(own(), "_lib", "texts.json"), "utf8"));
const ourWord = (key: string, lang: string) => { const all = shared(); return all[lang]?.[key] ?? all.en[key]; };
export const unitWord = (unit: string, lang: string) => ourWord(`unit.${unit}`, lang) ?? unit;
/** Of the folder a tool is being written in too, that one first. */
const roots = () => [process.env.FOCUS_TOOLS_DIR, own()].filter((x): x is string => !!x);
export function tools(): Tool[] {
  const all = roots().flatMap((r) => toolsIn(r, (id, why) => log(`tools: ${id} is left out: ${why}`)));
  return all.filter((t, i) => all.findIndex((x) => x.spec.id === t.spec.id) === i);
}
export const toolNamed = (id: string): Tool | undefined => { const dir = roots().map((r) => path.join(r, id)).find((d) => /^[a-z][a-z0-9-]*$/.test(id) && fs.existsSync(path.join(d, "tool.json"))); return dir ? readTool(dir) : undefined; };
const none = (id: string) => `There is no tool "${id}". There are: ${tools().map((t) => t.spec.id).join(", ") || "none"}.`;

/** The words for a tool: when to take it, what can be set in it. Without an id: which there are. may: is it one the asker can call; the others are not named. */
export function toolHelp(id: string | undefined, lang: string, may: (id: string) => boolean = () => true): string {
  if (!id) return ["Precise tools: each measures or makes one thing, the same way every time. tool_help(name) tells how one is used.", ...["instead", ...(may("blender") ? ["blender"] : [])].map((k) => ourWord(`help.${k}`, lang)), ...tools().filter((t) => may(t.spec.id)).map((t) => `- ${t.spec.id}: ${word(t, lang, "about") ?? word(t, lang, "name") ?? ""}`)].join("\n");
  const t = toolNamed(id);
  if (!t) return none(id);
  const { spec } = t, say = (k: string) => word(t, lang, k) ?? "", blender = spec.env === "blender";
  const knob = (at: string, k: string, x: { value: unknown; unit?: string; min?: number; max?: number; of?: string[] }) => `${k} = ${JSON.stringify(x.value)}${x.unit ? ` ${x.unit}` : ""}${x.of ? ` (${x.of.join(", ")})` : x.min !== undefined || x.max !== undefined ? ` (${x.min ?? "…"} to ${x.max ?? "…"})` : ""}${say(`${at}${k}`) ? `: ${say(`${at}${k}`)}` : ""}`;
  let text = "";
  try { text = fs.readFileSync(path.join(t.dir, "TOOL.md"), "utf8").trim(); } catch { /* it has none yet */ }
  return [text || `# ${spec.id}: ${say("name")}\n${say("about")}`, "", `Files: ${spec.takes.map((x) => `${x.role} (${x.ext.join(", ")}; ${x.count[0] === x.count[1] ? x.count[0] : `${x.count[0]} to ${x.count[1]}`})${say(`take.${x.role}`) ? ` - ${say(`take.${x.role}`)}` : ""}`).join("; ") || "none"}. "role=path" says what a file is.`,
    ...(Object.keys(spec.checks).length ? ["Checks. In set each is false, true, \"fault\", \"look\", \"fact\", or { on, as, <its numbers> }; { only: [\"…\"] } leaves these alone:",
      ...Object.entries(spec.checks).map(([k, c]) => `- ${k} (${c.on === false ? "off" : "on"}, ${c.as ?? "fault"}): ${say(k)}${say(`${k}.about`) ? `. ${say(`${k}.about`)}` : ""}${Object.entries(c.set ?? {}).map(([n, x]) => `\n    ${knob(`${k}.`, n, x)}`).join("")}`)] : []),
    ...(Object.keys(spec.set ?? {}).length ? ["Settings:", ...Object.entries(spec.set!).map(([k, x]) => `- ${knob("set.", k, x)}`)] : []),
    ...(Object.keys(spec.presets ?? {}).length ? [`Presets, { preset: "…" }: ${Object.keys(spec.presets!).map((p) => `${p}${say(`preset.${p}`) ? ` (${say(`preset.${p}`)})` : ""}`).join(", ")}.`] : []),
    "The answer: fault, look, partly (nothing found, but not all could be checked) or clean, each thing with its place, number, limit and picture; report.json holds all of it exactly.",
    ...(blender ? [`It works in Blender${findBlender() ? "" : ` (${NO_BLENDER})`}. Focus starts Blender once, keeps it for the calls that follow and closes it three minutes after the last: call the tool as often as you need, and do not start a Blender of your own for each step.`] : [])].join("\n");
}

/** Why a square of a scheme cannot call a tool so; "": it can. */
export function wrongCall(id: string, set?: Record<string, unknown>): string {
  const t = toolNamed(id);
  if (!t) return none(id);
  const s = settle(t, [{ from: "set", set }]);
  return typeof s === "string" ? `The tool "${id}" cannot be set so.\n${s}` : "";
}
function sheet(file: string, id: string): Record<string, unknown> | undefined {
  if (!fs.existsSync(file)) return undefined;
  try { return JSON.parse(fs.readFileSync(file, "utf8").replace(/^\uFEFF/, ""))[id]; } catch (e) { throw new Error(`${file} cannot be read: ${e instanceof Error ? e.message : e}`); }
}

/** The time a tool may take: it begins with its turn, and stands still while the tool waits for others (why: free - so little memory is left). */
export type Clock = (goes?: boolean, why?: { free?: number }) => void;

let orders = 0;
/** Two windows of tools at most at once. */
const windows = new Line();
let open = 0;
async function taken<T>(stop: AbortSignal, begun: Clock, what: () => Promise<T>): Promise<T> {
  while (open >= 2) { begun(false, {}); await windows.wait(stop); }
  open++;
  try { if (stop.aborted) throw new Error("stopped"); return await what(); } finally { open--; windows.next(); }
}
/** One order to the code of a tool, in its place. begun: its turn has come. */
export async function order(t: Tool, m: Partial<Order> & Pick<Order, "op" | "out">, env: "node" | "page" | "blender", stop: AbortSignal, begun: Clock = () => {}): Promise<unknown> {
  const views = viewRoots().map((r) => path.join(r, "compare")).find((d) => fs.existsSync(d)), slash = (p: string) => p.replace(/\\/g, "/");
  const whole: Order = { id: ++orders, dir: slash(t.dir), code: t.spec.code, lib: slash(path.join(own(), "_lib")), views: env === "page" ? pathToFileURL(path.dirname(views ?? own())).href : slash(path.dirname(views ?? own())), lang: "en", files: {}, settings: { checks: {}, set: {}, said: [] }, ...m, out: slash(m.out) };
  if (stop.aborted) throw new Error("stopped");
  if (env === "node") { begun(); return inNode(whole, stop, begun); }
  return env === "page" ? taken(stop, begun, () => { begun(); return inPage(whole, stop, begun); }) : inBlender(whole, stop, begun);
}

/** Calls a tool. What was asked wrongly, and what went wrong in it, is thrown in words for the one who called. */
export async function runTool(w: Wanted): Promise<Report> {
  const t = toolNamed(w.tool);
  if (!t) throw new Error(none(w.tool));
  const settings = settle(t, [...(w.sheets ?? []).map((f) => ({ from: path.basename(f), set: sheet(f, w.tool) })), { from: "the call", set: w.set }]);
  if (typeof settings === "string") throw new Error(`The tool "${w.tool}" cannot be set so.\n${settings}`);
  for (const f of w.files) { const p = f.replace(/^[a-z][a-z0-9]*=(?=.)/, (m) => (fs.existsSync(f) ? m : "")); if (!fs.existsSync(p)) throw new Error(`There is no file ${p}.`); }
  const files = sorted(t, w.files);
  if (typeof files === "string") throw new Error(`The tool "${w.tool}": ${files}`);
  for (const d of [w.out, w.report ?? w.out]) fs.mkdirSync(d, { recursive: true });
  const from = Date.now(), off = new AbortController(), seconds = t.spec.timeout ?? LIMIT;
  let late = false, timer: NodeJS.Timeout | undefined, left = seconds * 1000, since = 0, over = false;
  const clock: Clock = (goes = true, why) => {
    if (over) return;
    if (goes || why) w.waits?.(goes ? undefined : why);
    if (goes === !!timer) return;
    if (goes) { since = Date.now(); timer = setTimeout(() => { late = true; off.abort(); }, left); } else { clearTimeout(timer); timer = undefined; left -= Date.now() - since; }
  };
  const end = () => off.abort();
  if (w.stop?.aborted) off.abort(); else w.stop?.addEventListener("abort", end, { once: true });
  try {
    const raw = await order(t, { op: "run", out: w.out, lang: w.lang, files, settings }, t.spec.env, off.signal, clock) as Raw;
    const r = report(t, raw, settings, Math.round((Date.now() - from) / 100) / 10, w.lang, shared(), files);
    fs.writeFileSync(path.join(w.report ?? w.out, "report.json"), JSON.stringify(r, null, 1));
    return r;
  } catch (e) { throw new Error(late ? `The tool "${w.tool}" did not end in ${seconds} seconds.` : `The tool "${w.tool}" failed: ${e instanceof Error ? e.message : e}`); } finally { over = true; clearTimeout(timer); w.stop?.removeEventListener("abort", end); }
}
