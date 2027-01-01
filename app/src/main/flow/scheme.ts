// A scheme's file and its process: built, asked while a run goes, ended with it.
import { type ChildProcess, fork } from "child_process";
import * as fs from "fs";
import * as path from "path";
import type { FlowBuild, FlowCall, FlowFault, FlowGiven, FlowRun } from "../../flowTypes";
import { inFolder } from "../core/folders";
import { log } from "../core/log";
import { wrongCall } from "../tools/toolHost";
import type { Report } from "../tools/toolReport";
import type { Ran } from "./build";
import { givenOf } from "./engine";
import { allSquares, doneBy } from "./graph";
import { microskill } from "./microskills";
import { folderOf, isDir, shownFile, strangers } from "./places";
import type { SchemeOrder, SchemeReply } from "./schemeWorker";

/** A file that builds longer than this has a loop without an end. */
const BUILD_MS = 8000;
/** The scheme's own code on a call; on a given parcel (the AI that gave it waits, and its program for no more than a minute). */
const CODE_MS = { call: 120_000, give: 45_000, run: 120_000 };
/** One whose turn in that process never comes waits no longer than this. */
const TURN_MS = 300_000;

export interface Scheme extends FlowBuild {
  file: string;
  source: string;
  /** Runs onCall, onGive on what was given, or the work of a square of code (ran: what its program did): what it returned, or what is wrong in it. */
  code(on: "call" | "give" | "run", r: FlowRun, call: FlowCall, given?: FlowGiven, ran?: Ran | Report): Promise<{ value?: unknown; fault?: FlowFault }>;
  end(): void;
  /** What the last finished run of it gave (call.before). */
  before?: FlowGiven[];
}

/** A sandboxed Node: it reads its own code, the tab's folder and that of the scheme, writes nothing, starts nothing, has no network (schemeWorker.ts). */
function start(home: string, folder: string): ChildProcess {
  const here = __dirname.replace(/\bapp\.asar\b(?!\.unpacked)/, "app.asar.unpacked"); // (packed files are read past the permission)
  const env: NodeJS.ProcessEnv = process.env.SystemRoot ? { SystemRoot: process.env.SystemRoot } : {};
  return fork(path.join(here, "schemeWorker.js"), [], {
    cwd: home, env, stdio: ["ignore", "ignore", "pipe", "ipc"], execArgv: ["--no-warnings", "--permission", `--allow-fs-read=${here}`, `--allow-fs-read=${home}`, ...(!inFolder(home, folder) && isDir(folder) ? [`--allow-fs-read=${folder}`] : [])],
    ...({ windowsHide: true } as object),
  });
}

const errors = (b: FlowBuild) => b.faults.some((f) => !f.warn);

/** as: the file's text as a run began with it, instead of what is there now; folder: where what it brings along lies for that run, else beside the file. */
export async function openScheme(home: string, file: string, as?: string, folder = folderOf(file)): Promise<Scheme> {
  const wrong = (text: string, source = ""): Scheme => ({ file, source, faults: [{ text }], code: async () => ({}), end: () => undefined });
  let source: string;
  if (as !== undefined) source = as; else try { source = fs.readFileSync(file, "utf8").replace(/^\uFEFF/, ""); } catch (e) { return wrong(`The file cannot be read: ${e instanceof Error ? e.message : e}`); }
  const name = path.basename(file).replace(/\.ts$/i, "");
  let ended = false, n = 0, now = await raise(home, source, name, folder), again: Promise<Raised> | undefined;
  const end = () => { ended = true; now.p.kill(); };
  // whether there are such tools and microskills, and whether the tools can be set so: the process that builds sees nothing of them
  const tools = now.built.scheme ? allSquares(now.built.scheme).flatMap((q): FlowFault[] => { const why = q.code?.tool && wrongCall(q.code.tool.name, q.code.tool.set); return why ? [{ ...q.at, text: `"Focus: ${q.what}": ${why.replace(/\n/g, " ")}` }] : []; }) : [];
  if (now.built.scheme) for (const q of allSquares(now.built.scheme)) for (const id of q.microskills ?? []) try { microskill(id, folder); } catch (e) { tools.push({ ...q.at, text: `"${doneBy(q)}: ${q.what}": ${e instanceof Error ? e.message : e}` }); }
  if (tools.length) now.built = { faults: [...tools, ...now.built.faults] };
  // no code of its own: its process has nothing more to do
  if (errors(now.built) || !now.built.scheme || !allSquares(now.built.scheme).some((q) => q.asks || q.checks || (q.code && !q.code.join && !q.code.tool?.pass))) end();
  const line = (n: string) => source.slice(0, Math.max(0, source.search(new RegExp(`workflow[\\\\/]+${n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`)))).split("\n").length;
  const far = strangers(home, file, source).map((n): FlowFault => ({ line: line(n), col: 1, warn: true, text: `workflow/${n}/ does not go with this scheme: a run works with whatever lies there at the moment, in another tab it is missing. ` +
    `Move what the scheme needs into workflow/${name}/ and name it by flow.folder, in a command by {folder}.` }));
  const me: Scheme = {
    ...now.built, faults: [...now.built.faults, ...far], file, source, end,
    code: async (on, r, call, given, ran) => {
      const a = await once(on, r, call, given, ran);
      return "again" in a ? once(on, r, call, given, ran).then((x) => ("again" in x ? { fault: x.fault } : x)) : a;
    },
  };
  /** again: it did not come to an end because the code of another call hung, and that took the process with it. */
  async function once(on: "call" | "give" | "run", r: FlowRun, call: FlowCall, given?: FlowGiven, ran?: Ran | Report): Promise<{ value?: unknown; fault?: FlowFault; again?: true }> {
      if (!ended && !now.p.connected) now = await (again ??= raise(home, source, name, folder).finally(() => { again = undefined; })); // the last code hung or broke it: a fresh one
      if (ended) { now.p.kill(); return { fault: { text: "The scheme's process is gone." } }; }
      const { p, waiting } = now, id = ++n;
      if (!p.connected) return { fault: now.built.faults[0] ?? { text: "The scheme's process is gone." } };
      return new Promise((done) => {
        const hangs = (ms: number) => setTimeout(() => {
          waiting.delete(id);
          done({ fault: { text: `${{ call: "onCall", give: "onGive", run: "The code" }[on]} of "${call.square}" did not answer in ${ms / 1000} seconds.` } });
          p.kill(); // it may be in a loop without an end
        }, ms);
        let late = hangs(TURN_MS);
        waiting.set(id, { begun: () => { clearTimeout(late); late = hangs(CODE_MS[on]); }, over: (a) => { clearTimeout(late); done(a); } }); // (all of them share one thread: its time counts from its turn)
        p.send({ op: "code", id, on, square: call.square, call, came: call.came.flatMap((c) => givenOf(r, c.given) ?? []), givens: [...(r.above ?? []), ...r.givens], given, ran, before: me.before } satisfies SchemeOrder);
      });
  }
  return me;
}

interface Raised { p: ChildProcess; built: FlowBuild; waiting: Map<number, { begun(): void; over(r: { value?: unknown; fault?: FlowFault; again?: true }): void }> }
/** A process with the file built in it. */
function raise(home: string, source: string, name: string, folder: string): Promise<Raised> {
  const p = start(home, folder), waiting: Raised["waiting"] = new Map();
  let said = "";
  p.stderr?.on("data", (d) => { said = (said + d).slice(-2000); });
  return new Promise((ready) => {
    const done = (built: FlowBuild) => { clearTimeout(late); ready({ p, built, waiting }); };
    const late = setTimeout(() => { p.kill(); done({ faults: [{ text: `The file did not end in ${BUILD_MS / 1000} seconds: a loop without an end?` }] }); }, BUILD_MS);
    p.on("message", (r: SchemeReply) => {
      if (r.op === "built") { done(r.build); return; }
      if (r.op === "begun") { waiting.get(r.id)?.begun(); return; }
      waiting.get(r.id)?.over(r);
      waiting.delete(r.id);
    });
    p.on("error", (e) => { log(`workflow: the scheme's process: ${e}`); done({ faults: [{ text: `The scheme's process did not start: ${e.message}` }] }); });
    p.on("exit", (code) => {
      if (code && said.trim()) log(`workflow: the scheme's process ended (${code}): ${said.trim()}`);
      done({ faults: [{ text: `The scheme's process ended by itself (${code}).` }] });
      for (const x of [...waiting.values()]) x.over({ fault: { text: `The scheme's process ended (${code ?? "stopped"}).` }, again: true });
      waiting.clear();
    });
    if (p.connected) p.send({ op: "build", source, name, folder: shownFile(home, folder).replace(/\\/g, "/") } satisfies SchemeOrder);
  });
}
