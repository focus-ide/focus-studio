// The C# servers (map, code index, git): one per project folder, shared by the tabs that look at it.
import { ChildProcess, spawn } from "child_process";
import * as fs from "fs";
import * as path from "path";
import { quitting } from "../core/appState";
import { isWin } from "../core/env";
import { projectKey } from "../core/folders";
import { log, mark } from "../core/log";
import { serverDir } from "../core/paths";
import { commonBinDirs, findExecutable, freePort, killTree } from "../core/processes";
import { crashServer } from "../reports/crashReports";
import { tabs } from "../tabs/tabs";
import { serverOf } from "./toolAddress";

/** flying: requests of the AIs going through it now (the proxy counts them); drop: it goes once they are answered. */
export interface Server { project: string; port: number; proc: ChildProcess; users: number; ready: Promise<void>; flying: number; drop?: NodeJS.Timeout }
export const servers = new Map<string, Server>();
const crashedAt = new Map<string, number>(); // folder -> when its server last ended by itself

const launching = new Map<string, Promise<Server>>();
export async function acquireServer(project: string): Promise<Server> {
  const key = projectKey(project);
  const s = servers.get(key);
  if (s) {
    s.users++;
    clearTimeout(s.drop);
    try { await s.ready; } catch (e) { s.users--; throw e; }
    return s;
  }
  const other = launching.get(key);
  if (other) { await other.catch(() => undefined); return acquireServer(project); } // another tab of the folder starts it
  const job = launchServer(project, key);
  launching.set(key, job);
  try { return await job; } finally { launching.delete(key); }
}

async function launchServer(project: string, key: string): Promise<Server> {
  const port = await freePort();
  const dir = serverDir();
  const common = ["--port", String(port), "--project", project, "--parent-pid", String(process.pid)];
  const exeName = isWin ? "Focus.Server.exe" : "Focus.Server";
  // Explicit or packaged exe first; in development the freshest build wins (Debug vs Release).
  const fixed = [process.env.FOCUS_SERVER_EXE, path.join(dir, exeName)].find((p): p is string => !!p && fs.existsSync(p));
  const exe = fixed ?? [path.join(dir, "bin", "Release", "net9.0", exeName), path.join(dir, "bin", "Debug", "net9.0", exeName)]
    .filter((p) => fs.existsSync(p))
    .sort((a, b) => fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs)[0];

  let proc: ChildProcess;
  if (exe) {
    log(`server: ${exe} (${project})`);
    proc = spawn(exe, common, { cwd: dir, stdio: ["ignore", "pipe", "pipe"] });
  } else {
    // Dev fallback without a build.
    const dotnet = findExecutable("dotnet", commonBinDirs) ?? "dotnet";
    log(`server: dotnet run in ${dir}`);
    proc = spawn(dotnet, ["run", "--project", path.join(dir, "Focus.Server.csproj"), "--", ...common], { cwd: dir, stdio: ["ignore", "pipe", "pipe"] });
  }
  proc.stdout?.on("data", (d) => {
    process.stdout.write(`[server] ${d}`);
    if (/Code index/.test(String(d))) mark(`server ${path.basename(project)}: ${String(d).trim().slice(0, 120)}`);
  });
  // the last lines of its stderr: a .NET crash prints its stack there, kept for a crash report
  const errTail: string[] = [];
  proc.stderr?.on("data", (d) => {
    process.stderr.write(`[server] ${d}`);
    errTail.push(...String(d).split(/\r?\n/).filter((l) => l.trim()).map((l) => l.slice(0, 400)));
    if (errTail.length > 40) errTail.splice(0, errTail.length - 40);
  });
  proc.on("error", (e) => log(`server ${project}: ${e.message}`)); // it did not start: "ready" below gives up on it
  proc.on("exit", (code, signal) => {
    log(`server exited (${code}) ${project}`);
    // still in the list = nobody stopped it (a closed tab or the quit takes it out first)
    if (quitting || servers.get(key)?.proc !== proc) return;
    servers.delete(key);
    crashServer(code, signal, errTail);
    // its tabs get a new one, unless it dies again and again
    const again = Date.now() - (crashedAt.get(key) ?? 0) > 60_000, t = [...tabs.values()].find((x) => !x.starting && projectKey(x.project) === key);
    crashedAt.set(key, Date.now());
    if (again && t) setTimeout(() => void serverOf(t), 1000);
  });

  const ready = (async () => {
    const deadline = Date.now() + 120_000;
    while (Date.now() < deadline) {
      try {
        if ((await fetch(`http://127.0.0.1:${port}/health`)).ok) {
          log(`server ready on ${port}, pid ${proc.pid}`);
          mark(`server ready ${path.basename(project)}`);
          return;
        }
      } catch { /* not yet */ }
      if (proc.exitCode !== null || !proc.pid) throw new Error("Focus server exited during start");
      await new Promise((r) => setTimeout(r, 250));
    }
    throw new Error("Focus server did not start in time");
  })();
  const s: Server = { project, port, proc, users: 1, ready, flying: 0 };
  servers.set(key, s);
  try { await ready; } catch (e) { if (servers.get(key) === s) servers.delete(key); killTree(proc.pid); throw e; }
  return s;
}

/** A tab looks elsewhere (or closes): the folder's server goes when nobody else uses it - after the last request on it
 *  is answered (open_branch's own answer still comes through the old folder's server), or at once (now). */
export function releaseServer(project: string, now = false): Server | undefined {
  const key = projectKey(project);
  const s = servers.get(key);
  if (!s) return undefined;
  if (--s.users > 0) return undefined;
  const stop = () => {
    if (servers.get(key) !== s || s.users > 0) return;
    if (!now && s.flying > 0) { s.drop = setTimeout(stop, 1000); return; }
    servers.delete(key);
    // the change maps go to their files first; a server that does not answer is stopped all the same
    void fetch(`http://127.0.0.1:${s.port}/save`, { method: "POST", signal: AbortSignal.timeout(1000) }).catch(() => undefined).finally(() => killTree(s.proc.pid));
  };
  clearTimeout(s.drop);
  if (now) stop(); else s.drop = setTimeout(stop, 3000);
  return s;
}
