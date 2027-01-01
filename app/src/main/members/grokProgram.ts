// Grok Build (xAI's Grok in a terminal): where it is, its conversations, the models it offers, how much of its plan is used.
import * as crypto from "crypto";
import { app } from "electron";
import * as fs from "fs";
import * as path from "path";
import { log } from "../core/log";
import { askProgram, commonBinDirs, findExecutable, home } from "../core/processes";
import { writeSafe } from "../core/safeFile";
import type { CodexModel } from "./codexProgram";
import { takeLimits } from "./limits";

/** grok where its installer puts it (that folder comes into PATH only with the next sign-in to the system), else in PATH. */
export const findGrok = (): string | undefined => findExecutable("grok", [path.join(grokHome(), "bin"), ...commonBinDirs]);

/** Its own folder: settings, sign-in, conversations. Focus only reads there (keepOwnModel aside). */
const grokHome = () => process.env.GROK_HOME || path.join(home, ".grok");

const talks = new Map<string, string>(); // a conversation's id -> its log
/** The log of a conversation: it lies under the folder the conversation was begun in. */
function talkFile(id: string): string | undefined {
  const known = talks.get(id);
  if (known && fs.existsSync(known)) return known;
  const all = path.join(grokHome(), "agent-host", "projects");
  let dirs: string[] = [];
  try { dirs = fs.readdirSync(all); } catch { /* none yet */ }
  const at = dirs.map((d) => path.join(all, d, "agent-transcripts", id, `${id}.jsonl`)).find((f) => fs.existsSync(f));
  if (at) talks.set(id, at);
  return at;
}
/** When a conversation was last written to; undefined: it is not on this computer. */
export function grokSessionAt(id: string): number | undefined {
  if (!/^[\w-]+$/.test(id)) return undefined;
  const f = talkFile(id);
  try { return f ? fs.statSync(f).mtimeMs : undefined; } catch { return undefined; }
}

/** Where the pictures it drew in a conversation lie: for all of those begun in one folder the same. */
export function grokPictures(id: string | undefined): string | undefined {
  const f = id && /^[\w-]+$/.test(id) ? talkFile(id) : undefined;
  return f && path.join(path.dirname(f), "..", "..", "assets");
}

/** Its own ones of those the program offers: other makers' models in it are paid for apart from the plan. */
const OWN = /^(grok|composer)-/;
/** The models as the program keeps their list. */
export function modelsFrom(cache: unknown): CodexModel[] {
  const list = (cache as { models?: unknown })?.models, all: any[] = Array.isArray(list) ? list : list && typeof list === "object" ? Object.values(list) : [];
  return all.filter((x) => x && typeof x.name === "string" && OWN.test(x.name)).map((x): CodexModel => {
    const p = (Array.isArray(x.parameterDefinitions) ? x.parameterDefinitions : []).find((d: any) => /^(reasoning_)?effort$/.test(String(d?.id)))?.parameterType?.enumParameter;
    const efforts = (Array.isArray(p?.values) ? p.values : []).map((v: any) => v?.value).filter((v: unknown): v is string => typeof v === "string");
    return { slug: x.name, name: String(x.clientDisplayName || x.name), efforts: efforts.length ? efforts : ["auto"], input: [] };
  });
}
let modelList: Promise<CodexModel[]> | undefined;
/** The models it offers, asked once per app start: "grok models" brings its list up to date, the efforts of each stand in the file it keeps it in.
 *  None before the sign-in: asked again. */
export function grokModels(): Promise<CodexModel[]> {
  return (modelList ??= new Promise<CodexModel[]>((resolve) => {
    const exe = findGrok();
    if (!exe) { modelList = undefined; resolve([]); return; }
    askProgram(exe, ["models"], { timeout: 60_000, env: quiet() }, (err) => {
      let list: CodexModel[] = [];
      try { list = modelsFrom(JSON.parse(fs.readFileSync(path.join(grokHome(), "agent-host", "models_cache.json"), "utf8"))); } catch { /* none yet */ }
      if (!list.length) { modelList = undefined; if (err) log(`grok models: ${err.message.split("\n")[0]}`); }
      resolve(list);
    });
  }));
}

/** The person's own model and effort as their settings name them. */
const OWN_MODEL = /^(default|default_reasoning_effort)[ \t]*=.*(?:\r?\n|$)/gm;
const HEAD = /^\[models\][ \t]*(?:\r?\n|$)/m;
/** What of the person's settings names their model, and a print of all the rest: nothing else of that file is kept. */
export interface OwnModel { lines: string[]; head: boolean; rest: string }
export function ownModelOf(text: string): OwnModel {
  return { lines: (text.match(OWN_MODEL) ?? []).map((l) => l.trim()), head: HEAD.test(text), rest: crypto.createHash("sha256").update(text.replace(OWN_MODEL, "").replace(HEAD, "").trim()).digest("hex") };
}
/** Their settings with their own model in them again, when nothing but that is another one now; undefined: they stay as they are. */
export function ownModelBack(was: OwnModel, text: string): string | undefined {
  const now = ownModelOf(text);
  if (now.rest !== was.rest || (now.head === was.head && now.lines.join("\n") === was.lines.join("\n"))) return undefined;
  const bare = text.replace(OWN_MODEL, "");
  return !was.head ? `${bare.replace(HEAD, "").trimEnd()}\n` : now.head ? bare.replace(HEAD, () => `[models]\n${was.lines.map((l) => `${l}\n`).join("")}`) : `${bare.trimEnd()}\n\n[models]\n${was.lines.join("\n")}\n`;
}
/** So long after a launch the program has read its flags and kept them. */
const KEPT_MS = 20_000;
let own: OwnModel | undefined, back: NodeJS.Timeout | undefined;
const config = () => path.join(grokHome(), "config.toml"), ownFile = () => path.join(app.getPath("userData"), "grok", "own-model.json"), read = (f: string) => { try { return fs.readFileSync(f, "utf8"); } catch { return ""; } };
/** A conversation that goes on takes another model only by the flags of its launch, and the program keeps those as the person's own choice for everything: theirs is put back once the last of such launches is
 *  through, at Focus's end, or at its next start. */
export function keepOwnModel() {
  if (!own) {
    own = ownModelOf(read(config()));
    try { fs.mkdirSync(path.dirname(ownFile()), { recursive: true }); writeSafe(ownFile(), JSON.stringify(own)); } catch (e) { log(`grok: the person's own model is not noted: ${e}`); }
  }
  clearTimeout(back);
  back = setTimeout(giveOwnModel, KEPT_MS);
}
export function giveOwnModel() {
  clearTimeout(back);
  let was = own;
  own = undefined;
  if (!was) try { was = JSON.parse(read(ownFile())) as OwnModel; } catch { return; } // nothing is to be put back
  try { const text = ownModelBack(was, read(config())); if (text !== undefined) writeSafe(config(), text); fs.rmSync(ownFile(), { force: true }); } catch (e) { log(`grok: the person's own model is not put back: ${e}`); }
}

/** For a question to the program itself: it ends by itself and leaves nothing running behind. */
const quiet = () => ({ ...process.env, GROK_SHARED_DAEMON: "0", GROK_DISABLE_AUTOUPDATER: "1" });

/** What "grok usage" says of the plan: its window, as a limit. undefined: nothing, or no window of a plan. */
export function usageFrom(out: string): { k: "five" | "week"; pct: number; resets: number } | undefined {
  let j: any;
  try { j = JSON.parse(out); } catch { return undefined; }
  const resets = Math.round(Date.parse(j?.resetsAt) / 1000);
  if (typeof j?.usedPercent !== "number" || !resets) return undefined;
  return { k: /week/i.test(String(j.period ?? "week")) ? "week" : "five", pct: Math.min(100, Math.max(0, j.usedPercent)), resets };
}
/** So often at most: each question starts the program for some seconds. */
const USAGE_MS = 60_000;
let usageAt = 0;
/** How much of the plan is used, asked of the program: the terminal does not show it. */
export function askUsage(every = USAGE_MS) {
  const exe = findGrok(), now = Date.now();
  if (!exe || now - usageAt < every) return;
  usageAt = now;
  askProgram(exe, ["usage", "--json"], { timeout: 60_000, env: quiet() }, (_err, out) => {
    const w = usageFrom(out), win = w && { pct: w.pct, resets: w.resets };
    if (w) takeLimits({ kind: "grok" }, w.k === "five" ? win : undefined, w.k === "week" ? win : undefined, now);
  });
}
