// Programs and ports of this computer: finding a CLI, a free port, ending a process with its children.
import { execFile, type ExecFileOptions } from "child_process";
import * as fs from "fs";
import * as net from "net";
import * as os from "os";
import * as path from "path";

export const isWin = process.platform === "win32"; // (not from env: that one needs Electron's app, and the process that looks over the folders of the runs has none)

export function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const s = net.createServer();
    s.unref();
    s.on("error", reject);
    s.listen(0, "127.0.0.1", () => {
      const port = (s.address() as net.AddressInfo).port;
      s.close(() => resolve(port));
    });
  });
}

/** Find an executable: known install dirs first, then PATH; real binaries (.exe) win over shims (.cmd). */
export function findExecutable(name: string, extraDirs: string[]): string | undefined {
  const exts = isWin ? [".exe", ".cmd", ".bat", ""] : [""];
  const dirs = [...extraDirs, ...(process.env.PATH ?? "").split(path.delimiter)].filter(Boolean);
  for (const e of exts) {
    for (const d of dirs) {
      const p = path.join(d, name + e);
      try {
        if (fs.statSync(p).isFile()) return p;
      } catch { /* not here */ }
    }
  }
  return undefined;
}

export const home = os.homedir();
// GUI apps on macOS get a short PATH, so look in the usual install dirs too.
export const commonBinDirs = [
  path.join(home, ".local", "bin"),
  path.join(home, ".claude", "local"),
  path.join(home, ".dotnet"),
  "/opt/homebrew/bin",
  "/usr/local/bin",
  "/usr/local/share/dotnet",
  "/usr/bin",
];

/** taskkill at work. Windows ends it together with Focus, and what the process had started would live on: the quit waits for it (main.ts). */
let kills = 0;
export const killsGo = () => kills > 0;
function taskkill(pid: number, done: () => void) {
  kills++;
  let over = false;
  const end = () => { if (over) return; over = true; kills--; done(); };
  try { execFile("taskkill", ["/PID", String(pid), "/T", "/F"], { timeout: 8000, windowsHide: true }, end); } catch { end(); }
}
/** A process with everything it started, at once. done: when they are gone (or could not be reached). */
export function killAll(pid: number, done: () => void) {
  if (isWin) { taskkill(pid, done); return; }
  // a terminal's program leads its group; group 0 would be our own
  if (pid > 0) for (const p of [-pid, pid]) try { process.kill(p, "SIGKILL"); } catch { /* already gone */ }
  done();
}

export function killTree(pid: number | undefined) {
  if (!pid) return;
  try {
    if (isWin) taskkill(pid, () => undefined);
    else process.kill(pid, "SIGTERM");
  } catch { /* already gone */ }
}

/** How a program is started with its arguments: what npm put there on Windows is a .cmd, which only the command line starts. */
export function launched(exe: string, args: string[]): { file: string; args: string[]; windowsVerbatimArguments?: true } {
  if (!isWin || !/\.(cmd|bat)$/i.test(exe)) return { file: exe, args };
  const odd = [exe, ...args].find((a) => /[%\r\n]/.test(a) || (a.includes('"') && /[&|<>^]/.test(a)));
  if (odd !== undefined) throw new Error(`${path.basename(exe)} is a batch file, this cannot be handed to it: ${odd.slice(0, 80)}`);
  return { file: process.env.ComSpec || "cmd.exe", args: ["/d", "/s", "/c", `"${[exe, ...args].map((a) => `"${a.replace(/"/g, '\\"')}"`).join(" ")}"`], windowsVerbatimArguments: true };
}
/** A question to a program that answers and ends. It never throws: what does not start is an error in the answer, as all else that goes wrong. */
export function askProgram(exe: string, args: string[], o: ExecFileOptions, done: (err: Error | null, out: string) => void) {
  try { const x = launched(exe, args); execFile(x.file, x.args, { windowsHide: true, ...o, encoding: "utf8", ...(x.windowsVerbatimArguments ? { windowsVerbatimArguments: true } : {}) }, (err, out) => done(err, String(out ?? ""))); }
  catch (e) { setImmediate(() => done(e instanceof Error ? e : new Error(String(e)), "")); }
}

export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
