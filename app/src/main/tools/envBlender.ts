// Blender for the tools, and for the scripts of the AIs: started when it is needed first, kept while there is work, closed when none has come for a while. Two at most
// work side by side, one when little memory is left; the others wait in the order they came.
import { type ChildProcess, spawn } from "child_process";
import { app } from "electron";
import * as fs from "fs";
import * as path from "path";
import { isWin } from "../core/env";
import { log } from "../core/log";
import { freeMemory, LEAST_FREE } from "../core/memory";
import { commonBinDirs, findExecutable, home, killAll } from "../core/processes";
import { Line } from "./line";
import type { Clock, Order } from "./toolHost";

const ENDED = "Blender ended by itself";
const MOST = 2, IDLE_MS = 3 * 60_000, UP_MS = 90_000;
/** After so many jobs a fresh one: what the scripts left in its memory goes. */
const JOBS = 60;
export const NO_BLENDER = "Blender is not found on this computer: it has to be installed (blender.org), or the variable BLENDER has to name its program.";

/** The newest one that is installed: BLENDER, the PATH, the usual places. */
export function findBlender(): string | undefined {
  const own = process.env.BLENDER;
  if (own && fs.existsSync(own)) return own;
  const roots = isWin ? [process.env.ProgramFiles, process.env["ProgramFiles(x86)"]].flatMap((p) => (p ? [path.join(p, "Blender Foundation"), p, path.join(p, "Steam", "steamapps", "common")] : [])).concat(process.env.LOCALAPPDATA ? [path.join(process.env.LOCALAPPDATA, "Programs")] : [])
    : ["/Applications", path.join(home, "Applications")];
  const all = roots.flatMap((r) => { try { return fs.readdirSync(r).filter((n) => /^blender/i.test(n)).map((n) => path.join(r, n, ...(isWin ? ["blender.exe"] : ["Contents", "MacOS", "Blender"]))); } catch { return []; } }).filter((p) => fs.existsSync(p));
  const version = (p: string) => (/(\d+)\.(\d+)(?:\.(\d+))?/.exec(p)?.slice(1) ?? []).reduce((a, x) => a * 1000 + Number(x ?? 0), 0);
  return findExecutable("blender", commonBinDirs) ?? all.sort((a, b) => version(b) - version(a))[0];
}

class Blender {
  private p?: ChildProcess;
  private said = "";
  private line = "";
  private on?: (o: { up?: string; done?: number }) => void;
  private gone?: (e: Error) => void;
  private timer?: NodeJS.Timeout;
  jobs = 0;
  busy = false;
  constructor(private readonly exe: string, private readonly lib: string, private readonly left: (b: Blender) => void) {}

  /** (Blender itself takes no heed of PYTHON…: blender.py sets the same for it; the variable is for a Python that a script starts. A cache written beside the tools would
   *  break the signature of the program on a Mac.) Until it says it is up; what it says goes line by line to whoever waits. */
  private async up() {
    if (this.p) return;
    try { await this.start(); } catch (e) { this.end(); throw e; } // (one that hangs at its start, or never was: the next job gets another)
  }
  private async start() {
    const from = Date.now(), p = spawn(this.exe, ["-b", "--factory-startup", "--python", path.join(this.lib, "blender.py")], { windowsHide: true, stdio: ["pipe", "pipe", "pipe"], env: { ...process.env, PYTHONUTF8: "1", PYTHONDONTWRITEBYTECODE: "1" } });
    this.p = p;
    const hear = (d: Buffer) => {
      const text = d.toString("utf8");
      this.said = (this.said + text).slice(-200_000);
      this.line += text;
      for (let i = this.line.indexOf("\n"); i >= 0; i = this.line.indexOf("\n")) {
        const one = this.line.slice(0, i).trim();
        this.line = this.line.slice(i + 1);
        if (one.startsWith("@@focus ")) try { this.on?.(JSON.parse(one.slice(8))); } catch { /* cut by another line */ }
      }
    };
    p.stdout!.on("data", hear);
    p.stderr!.on("data", (d: Buffer) => { this.said = (this.said + d.toString("utf8")).slice(-200_000); });
    p.on("error", (e) => this.gone?.(e));
    p.on("exit", (code) => { if (this.p && this.p !== p) return; this.p = undefined; this.left(this); this.gone?.(new Error(`${ENDED} (${code}).\n${this.tail()}`)); });
    p.stdin!.on("error", () => undefined); // (it is gone: exit tells)
    await new Promise<void>((ok, no) => {
      const late = setTimeout(() => no(new Error(`Blender did not come up in ${UP_MS / 1000} seconds.\n${this.tail()}`)), UP_MS);
      this.gone = (e) => { clearTimeout(late); no(e); };
      this.on = (o) => { if (o.up) { clearTimeout(late); log(`tools: Blender ${o.up} is up in ${((Date.now() - from) / 1000).toFixed(1)} s`); ok(); } };
    });
  }
  /** The end of what it said, without its own marks. */
  private tail() { return this.said.split(/\r?\n/).filter((l) => l.trim() && !l.startsWith("@@focus ")).slice(-40).join("\n"); }

  async run(m: Order, stop: AbortSignal): Promise<unknown> {
    clearTimeout(this.timer);
    this.busy = true;
    const answer = path.join(m.out, `.answer-${m.id}.json`), off = () => this.end();
    stop.addEventListener("abort", off, { once: true });
    try {
      await this.up();
      this.jobs++;
      this.said = "";
      fs.rmSync(answer, { force: true });
      await new Promise<void>((ok, no) => {
        this.gone = no;
        this.on = (o) => { if (o.done === m.id) ok(); };
        this.p!.stdin!.write(`${JSON.stringify({ ...m, answer })}\n`);
      });
      const r = JSON.parse(fs.readFileSync(answer, "utf8")) as { ok?: unknown; error?: string };
      fs.rmSync(answer, { force: true });
      if (r.error !== undefined) throw new Error(`${r.error.trim()}\n${this.tail()}`.trim());
      return r.ok;
    } catch (e) { if (stop.aborted) throw new Error("stopped"); throw e; } finally {
      stop.removeEventListener("abort", off);
      this.on = this.gone = undefined;
      this.busy = false;
      if (this.jobs >= JOBS) this.end(); else { this.timer = setTimeout(() => { log("tools: Blender has had nothing to do, it is closed"); this.end(); }, IDLE_MS); this.timer.unref?.(); }
    }
  }
  end() { clearTimeout(this.timer); const p = this.p; if (p?.pid) killAll(p.pid, () => undefined); this.p = undefined; this.left(this); const gone = this.gone; this.gone = undefined; gone?.(new Error("Blender was closed.")); }
}

const all = new Set<Blender>(), waiting = new Line();
let quits = false;
export async function inBlender(m: Order, stop: AbortSignal, begun: Clock): Promise<unknown> {
  const exe = findBlender();
  if (!exe) throw new Error(NO_BLENDER);
  if (!quits) { quits = true; app.on("will-quit", endBlenders); }
  let b: Blender | undefined;
  for (let called = false; ; called = true) {
    if (stop.aborted) { if (called) waiting.next(); throw new Error("stopped"); }
    b = [...all].find((x) => !x.busy);
    const free = b || !all.size || all.size >= MOST ? undefined : freeMemory(), tight = free !== undefined && free < LEAST_FREE; // (the first one always comes up)
    if (!b && all.size < MOST && !tight) all.add(b = new Blender(exe, m.lib, (x) => all.delete(x)));
    if (b) break;
    begun(false, tight ? { free } : {});
    await waiting.wait(stop);
  }
  begun();
  try { return await b.run(m, stop); } catch (e) {
    // the driver of a graphics card that several programs work on takes Blender down with it: the same once more, without the card
    if (m.calm || stop.aborted || !(e instanceof Error && e.message.startsWith(ENDED))) throw e;
    log(`tools: ${ENDED} in the middle of its work, it is done again without the graphics card. ${e.message.slice(-600)}`);
  } finally { waiting.next(); }
  return inBlender({ ...m, calm: true }, stop, begun);
}
export function endBlenders() { for (const b of all) b.end(); }
