// A program a workflow's square of code runs: word by word as the scheme names it, without a shell in between.
import { type ChildProcess, spawn } from "child_process";
import * as fs from "fs";
import * as path from "path";
import type { FlowCode, FlowTool } from "../../flowTypes";
import { log } from "../core/log";
import { commonBinDirs, findExecutable, isWin, killAll } from "../core/processes";
import type { Ran } from "./build";
import { TRIES } from "./tidy";

/** So much of what a program says goes to the scheme's code; so much of that into a parcel; so much is kept in its file. */
const TAIL = 1_000_000, TOLD = 12_000, MOST_KEPT = 5_000_000;
/** A program that is over may leave one behind that holds its output open (a build server): so long after its last word it is not waited for. */
const GRACE_MS = 2000;

/** A parcel's text with all that a program said in it: the end is enough, the whole lies in its file. */
export const told = (text: string, said: string, file: string) => (said.length > TOLD ? text.split(said).join(`(the beginning is in ${file})\n${said.slice(-TOLD)}`) : text);

/** Its words with the places filled in: {dir}, {folder}, {file:Parcel}, {files:Parcel}. folder: the scheme's own; files: of the last parcel of that name. */
export function filled(argv: string[], dir: string, folder: string, files: (parcel: string) => string[]): string[] {
  return argv.flatMap((w) => {
    const all = /^\{files:([^}]*)\}$/.exec(w);
    if (all) return files(all[1]);
    return [w.replace(/\{dir\}/g, () => dir).replace(/\{folder\}/g, () => folder).replace(/\{files?:([^}]*)\}/g, (_m, p: string) => files(p)[0] ?? "")];
  });
}

/** The files a tool is handed, "role=" kept before each. */
export const handed = (t: FlowTool, folder: string, files: (parcel: string) => string[]): string[] => t.files.flatMap((w) => {
  const m = /^([a-z][a-z0-9]*=)?\{(files?):([^}]*)\}$/.exec(w);
  return m ? files(m[3]).slice(0, m[2] === "file" ? 1 : undefined).map((f) => `${m[1] ?? ""}${f}`) : [w.replace("{folder}", () => folder)];
});

/** It works with what lies in the scheme's own folder. */
export const usesFolder = (code?: FlowCode) => !!(code?.argv ?? code?.tool?.files)?.some((w) => w.includes("{folder}"));
/** Runs it to the end or to its time limit. started: gets the process, to stop it with the run. out: where all it says is kept. */
export async function runCommand(argv: string[], cwd: string, seconds: number, out: string, started: (p: ChildProcess) => void): Promise<Ran> {
  const [name, ...args] = argv, exe = /[\\/]/.test(name) ? path.resolve(cwd, name) : findExecutable(name, commonBinDirs);
  if (!exe || !fs.existsSync(exe)) throw new Error(`There is no program "${name}" on this computer.`);
  const env = { ...process.env, CI: "1", NO_COLOR: "1", FORCE_COLOR: "0", PYTHONPYCACHEPREFIX: path.join(path.dirname(out), TRIES, "pycache") } as NodeJS.ProcessEnv;
  delete env.ELECTRON_RUN_AS_NODE;
  const batch = /\.(cmd|bat)$/i.test(exe), odd = batch ? [exe, ...args].find((w) => /["%^&|<>!\r\n]/.test(w)) : undefined;
  if (odd) throw new Error(`"${name}" is a batch file: a word with one of " % ^ & | < > ! cannot be handed to it: ${odd}`);
  const p = batch ? spawn(process.env.ComSpec ?? "cmd.exe", ["/d", "/s", "/c", `"${[exe, ...args].map((w) => `"${w}"`).join(" ")}"`], { cwd, env, windowsHide: true, windowsVerbatimArguments: true, stdio: ["ignore", "pipe", "pipe"] })
    : spawn(exe, args, { cwd, env, windowsHide: true, detached: !isWin, stdio: ["ignore", "pipe", "pipe"] });
  started(p);
  const from = Date.now(), file = fs.createWriteStream(out);
  file.on("error", (e) => { kept = MOST_KEPT; log(`workflow: what a command says is not kept whole in ${out}: ${e}`); });
  let tail = "", kept = 0, all = 0, timedOut = false, late: NodeJS.Timeout | undefined, grace: NodeJS.Timeout | undefined;
  const code = await new Promise<number | null>((done, no) => {
    let over: { code: number | null } | undefined;
    const soon = () => { clearTimeout(grace); grace = setTimeout(() => done(over!.code), GRACE_MS); };
    const say = (s: string) => { all += s.length; tail = (tail + s).slice(-TAIL); if (kept < MOST_KEPT) { kept += s.length; file.write(s); } if (over && !timedOut) soon(); };
    for (const out_ of [p.stdout, p.stderr]) out_?.setEncoding("utf8").on("data", say); // (a letter may come in two pieces)
    p.on("error", no);
    p.on("exit", (c) => { over = { code: c }; soon(); });
    p.on("close", (c) => done(c));
    late = setTimeout(() => { if (over) return done(over.code); timedOut = true; over = { code: null }; if (p.pid) killAll(p.pid, () => undefined); soon(); }, seconds * 1000);
  }).finally(() => { clearTimeout(late); clearTimeout(grace); p.stdout?.destroy(); p.stderr?.destroy(); file.end(); });
  return { code, ok: code === 0 && !timedOut, timedOut, seconds: Math.round((Date.now() - from) / 100) / 10, text: tail.replace(/\x1b\[[0-9;]*[A-Za-z]/g, "").replace(/\r\n?/g, "\n").trim(), ...(all > TAIL ? { cut: true as const } : {}) };
}
