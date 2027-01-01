// The precise tools as the AIs call them: tool_help tells what there is and how it is set, tool_run measures; and microskill_help, of the microskills. They come as the chat's calls do (servers/toolAddress.ts), from
// the AIs of the chat and from the participants of a workflow alike.
import * as fs from "fs";
import * as path from "path";
import { tabState } from "../chat/chatState";
import { inFolder, realPath } from "../core/folders";
import { builtinPluginsDir, guideDir } from "../core/paths";
import { uiLang } from "../core/strings";
import { aiOf, homeOf, type Member, projectDirs, TAB_GONE, tabs } from "../tabs/tabs";
import { microskillHelp } from "../flow/microskills";
import { findFlow, folderOf } from "../flow/places";
import { TRIES } from "../flow/tidy";
import { elsewhere } from "../tabs/elsewhere";
import { SCRATCH } from "../tabs/tabScratch";
import { runTool, SHEET, toolHelp, toolNamed } from "./toolHost";
import { mayStart } from "./toolSpec";

/** So long a call waits for its answer: the AIs' programs give up after a minute. So many jobs of one tab go on at the same time. */
const WAIT_MS = 45_000, MOST = 8;
/** So long an answer that is there waits to be fetched. */
const KEPT_MS = 10 * 60_000;
interface Job { tab: string; by: string; tool: string; from: number; answer: Promise<string>; off: AbortController; over?: true }
const jobs = new Map<number, Job>();
let last = 0, folders = 0;

/** The tab is closed, or one of its AIs is gone for good: what it had begun ends, and nobody will fetch what came of it. */
export function toolsOver(tab: string, by?: string) { for (const [no, j] of jobs) if (j.tab === tab && (by === undefined || j.by === by)) { j.off.abort(); jobs.delete(no); } }

const roots = (m: Member) => [homeOf(m), ...projectDirs(m)];
/** A file as an AI names it: a full path, or one from the folder it works in (the tab's), else from the project's; "role=" stays before it. */
function found(ai: Member, word: string): string | undefined {
  const m = /^([a-z][a-z0-9]*=)?(.+)$/s.exec(word.trim()), dirs = roots(ai);
  const at = (p: string) => dirs.map((d) => path.resolve(d, p)).find((f) => fs.existsSync(f)), whole = at(word.trim());
  if (whole || !m) return whole;
  const f = at(m[2]);
  return f && `${m[1] ?? ""}${f}`;
}
/** Without the "role=" before it. */
const bare = (word: string) => (fs.existsSync(word) ? word : word.trim().replace(/^[a-z][a-z0-9]*=/, ""));
/** Focus writes there for an AI that may write only into its own folders. Without a word of a participant pictures and reports go into tmp of its call, what a tool makes is work and lies in the folder
 *  of the call (what its own script saves in Blender right there), apart from its report. */
function answerDir(m: Member, out: string, tool: string): { out: string; report?: string } | undefined {
  const home = homeOf(m), call = m.worker?.callDir(), its = `${tool}-${Date.now().toString(36)}-${++folders}`, makes = !!call && !!toolNamed(tool)?.spec.makes, dir = out ? path.resolve(home, out) : !call ? path.join(home, SCRATCH, "tools", its) : !makes ? path.join(call, TRIES, its) : tool === "blender" ? call : path.join(call, its);
  let there = dir;
  while (!fs.existsSync(there) && path.dirname(there) !== there) there = path.dirname(there);
  return roots(m).some((d) => inFolder(d, dir) && inFolder(realPath(d), realPath(there))) ? { out: dir, ...(makes && !out ? { report: path.join(call!, TRIES, its) } : {}) } : undefined;
}
/** Settings as an object, or as its JSON. */
function settings(v: unknown): Record<string, unknown> | undefined | string {
  if (v === undefined || v === null || v === "") return undefined;
  try { const o = typeof v === "string" ? JSON.parse(v) : v; if (o && typeof o === "object" && !Array.isArray(o)) return o; } catch { /* no JSON */ }
  return `set is a JSON object, e.g. {"only": ["holes"]}; got ${String(v).slice(0, 80)}.`;
}
/** A tool that starts what it is handed goes past the questions the user is asked before an AI runs something: only for one that was allowed that very program. The words for
 *  the others; "": it may. A participant's task may well have a way of its own to start the program: that one stays open, the refusal must not stop the work. */
function barred(m: Member, name: string): string {
  const runs = toolNamed(name)?.spec.runs;
  if (!runs || mayStart(m.worker?.allow, runs)) return "";
  if (m.worker) return `"${name}" is not for you: it starts what it is handed, and that takes a right your job does not name. This stops nothing else: do it the way your task says, with the program, script or command it names for this. ` +
    "Only if your task names no way at all, ask: workflow_give(call, cannot = what you need it for).";
  return `"${name}" starts what you hand it, and what an AI starts the user has to allow: run the program in your terminal, where the user is asked. In a workflow a square may call it, block.code.does("…", { tool: "${name}", … })` +
    `${runs === "*" ? "" : `, and a participant with allow: ["${runs}"]`}.`;
}

async function waited(id: number, j: Job): Promise<string> {
  const text = await Promise.race([j.answer, new Promise<undefined>((ok) => setTimeout(ok, WAIT_MS, undefined))]);
  if (text === undefined) return `Job ${id} (${j.tool}) is still at work, ${Math.round((Date.now() - j.from) / 1000)} s so far. Wait for it with tool_run(job=${id}): the answer comes the moment it is there. Do not start it a second time.`;
  jobs.delete(id);
  return text;
}

export async function toolCall(id: string, msg: any): Promise<string> {
  const t = tabs.get(id), m = aiOf(id, String(msg?.agent ?? "")), name = String(msg?.name ?? "").trim();
  if (!t) return TAB_GONE;
  if (!m) return "You are not in this tab any more.";
  if (msg.action === "microskill_help") {
    const open = tabState(id).flow, flow = open ? findFlow(t.home, open) : undefined; // (those of the scheme that is open too)
    return microskillHelp(name || undefined, uiLang(), flow && folderOf(flow.file));
  }
  if (msg.action === "tool_help") {
    const no = name && barred(m, name);
    return no && m.worker ? no : (no ? `${no}\n\n` : "") + toolHelp(name || undefined, uiLang(), m.worker ? (id) => !barred(m, id) : undefined);
  }
  if (msg.action !== "tool_run") return `Focus does not know the request "${msg.action}".`;
  if (Number(msg.job) > 0) {
    const j = jobs.get(Number(msg.job));
    return j?.tab === id ? waited(Number(msg.job), j) : `There is no job ${msg.job}: its answer was given already, or Focus was started anew.`;
  }
  const tool = toolNamed(name), set = settings(msg.set);
  if (!tool) return toolHelp(name || undefined, uiLang());
  if (typeof set === "string") return set;
  const no = barred(m, name);
  if (no) return `Not run: ${no}`;
  const lost_ = m.worker?.lost(); // (the numbers of another project, or of another branch, are not to be taken for its own)
  if (lost_) return `Not run. ${lost_}`;
  const list = (Array.isArray(msg.files) ? msg.files : []).map(String).filter((x: string) => x.trim()), files = list.map((x: string) => found(m, x)), lost = list.filter((_x: string, i: number) => !files[i]);
  const away = m.worker ? list.flatMap((x: string, i: number) => m.worker!.away(bare(files[i] ?? x)) || []) : [];
  if (away.length) return `Not run. ${away.join(" ")}`;
  if (lost.length) return `Not run: there is no such file: ${lost.join(", ")}. Give full paths, or paths from ${m.worker?.home ? "your" : "the tab's"} folder (${homeOf(m)}).`;
  const far = elsewhere(t, files.map((f: string | undefined) => bare(f!)), m.worker?.home ? roots(m) : [t.home, ...roots(m), guideDir(), builtinPluginsDir()], !!m.worker?.home);
  if (far.length) return `Not run: ${far.join(", ")} ${far.length > 1 ? "lie" : "lies"} outside of ${roots(m).join(" and ")}. ${m.worker ? "A tool reads what you were handed and what lies there." : "Copy it into the tab's folder with your own program, or ask the user to name it in the chat with its path."}`;
  const out = answerDir(m, String(msg.out ?? "").trim(), name);
  if (!out) return `Not run: out is a folder inside of ${roots(m).join(" or ")}.`;
  if ([...jobs.values()].filter((j) => j.tab === id && !j.over).length >= MOST) return `Not run: ${MOST} jobs of this tab are at work already. Wait for one of them.`;
  const nr = ++last, j: Job = { tab: id, by: m.id, tool: name, from: Date.now(), answer: Promise.resolve(""), off: new AbortController() };
  j.answer = runTool({ tool: name, files, set, sheets: [path.join(projectDirs(m)[0] || homeOf(m), SHEET)], ...out, lang: uiLang(), stop: j.off.signal }).then(
    (r) => { const all = [...r.files, ...r.images], beside = all.length > 0 && !out.report; return `${r.text}\n\n${all.length ? `Files in ${out.out}: ${[...all, ...(beside ? ["report.json"] : [])].join(", ")}. ` : ""}${beside ? "" : `All of it exactly: ${path.join(out.report ?? out.out, "report.json")}. `}${r.seconds} s.`; },
    (e) => `Not done. ${e instanceof Error ? e.message : e}`).finally(() => { j.over = true; setTimeout(() => jobs.delete(nr), KEPT_MS).unref?.(); });
  jobs.set(nr, j);
  return waited(nr, j);
}
