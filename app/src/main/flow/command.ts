// A program a workflow's square of code runs: one the user agreed to, word by word as the scheme names it, without a shell in between.
import { type ChildProcess, spawn } from "child_process";
import { createHash } from "crypto";
import * as fs from "fs";
import * as path from "path";
import type { FlowCode } from "../../flowTypes";
import { commonBinDirs, findExecutable, killAll } from "../core/processes";
import type { Ran } from "./build";
import { printsOf } from "./places";

/** So much of what a program says goes to the scheme's code; so much of that into a parcel; so much is kept in its file. */
const TAIL = 1_000_000, TOLD = 12_000, MOST_KEPT = 5_000_000;

/** A parcel's text with all that a program said in it: the end is enough, the whole lies in its file. */
export const told = (text: string, said: string) => (said.length > TOLD ? text.split(said).join(`(the beginning is in output.txt)\n${said.slice(-TOLD)}`) : text);

/** Its words with the places filled in: {dir}, {folder}, {file:Parcel}, {files:Parcel}. folder: the scheme's own; files: of the last parcel of that name. */
export function filled(argv: string[], dir: string, folder: string, files: (parcel: string) => string[]): string[] {
  return argv.flatMap((w) => {
    const all = /^\{files:([^}]*)\}$/.exec(w);
    if (all) return files(all[1]);
    return [w.replace(/\{dir\}/g, () => dir).replace(/\{folder\}/g, () => folder).replace(/\{files?:([^}]*)\}/g, (_m, p: string) => files(p)[0] ?? "")];
  });
}

/** It works with what lies in the scheme's own folder. */
export const usesFolder = (code?: FlowCode) => !!code?.argv?.some((w) => w.includes("{folder}"));
/** What the scripts it names hold (and those of package.json, when npm and its like run them; and all of the scheme's own folder, when it works with
 *  that): the user agreed to these very ones. */
export function sealOf(code: FlowCode, cwd: string, folder: string): string {
  const sum = createHash("sha1"), argv = code.argv ?? [];
  if (usesFolder(code)) try { sum.update(JSON.stringify(printsOf(folder))); } catch { /* there is none: the run does not begin */ }
  for (const w of argv) try { const f = path.resolve(cwd, w); if (!w.includes("{") && fs.statSync(f).isFile() && fs.statSync(f).size < 50_000_000) sum.update(`${w}\0`).update(fs.readFileSync(f)); } catch { /* not a file */ }
  if (/^(npm|npx|pnpm|yarn|bun)$/i.test(argv[0] ?? "")) try { sum.update(JSON.stringify(JSON.parse(fs.readFileSync(path.join(cwd, "package.json"), "utf8")).scripts ?? {})); } catch { /* none */ }
  return sum.digest("hex");
}

/** Runs it to the end or to its time limit. started: gets the process, to stop it with the run. out: where all it says is kept. */
export async function runCommand(argv: string[], cwd: string, seconds: number, out: string, started: (p: ChildProcess) => void): Promise<Ran> {
  const [name, ...args] = argv, exe = /[\\/]/.test(name) ? path.resolve(cwd, name) : findExecutable(name, commonBinDirs);
  if (!exe || !fs.existsSync(exe)) throw new Error(`There is no program "${name}" on this computer.`);
  const env = { ...process.env, CI: "1", NO_COLOR: "1", FORCE_COLOR: "0" } as NodeJS.ProcessEnv;
  delete env.ELECTRON_RUN_AS_NODE;
  const batch = /\.(cmd|bat)$/i.test(exe), odd = batch ? [exe, ...args].find((w) => /["%^&|<>!\r\n]/.test(w)) : undefined;
  if (odd) throw new Error(`"${name}" is a batch file: a word with one of " % ^ & | < > ! cannot be handed to it: ${odd}`);
  const p = batch ? spawn(process.env.ComSpec ?? "cmd.exe", ["/d", "/s", "/c", `"${[exe, ...args].map((w) => `"${w}"`).join(" ")}"`], { cwd, env, windowsHide: true, windowsVerbatimArguments: true, stdio: ["ignore", "pipe", "pipe"] })
    : spawn(exe, args, { cwd, env, windowsHide: true, stdio: ["ignore", "pipe", "pipe"] });
  started(p);
  const from = Date.now(), file = fs.createWriteStream(out);
  let tail = "", kept = 0, timedOut = false;
  const say = (d: Buffer) => { const s = d.toString("utf8"); tail = (tail + s).slice(-TAIL); if (kept < MOST_KEPT) { kept += d.length; file.write(d); } };
  p.stdout?.on("data", say);
  p.stderr?.on("data", say);
  const late = setTimeout(() => { timedOut = true; if (p.pid) killAll(p.pid, () => undefined); }, seconds * 1000);
  const code = await new Promise<number | null>((done, no) => { p.on("error", no); p.on("close", (c) => done(c)); }).finally(() => { clearTimeout(late); file.end(); });
  return { code, ok: code === 0 && !timedOut, timedOut, seconds: Math.round((Date.now() - from) / 100) / 10, text: tail.replace(/\x1b\[[0-9;]*[A-Za-z]/g, "").replace(/\r\n?/g, "\n").trim() };
}
