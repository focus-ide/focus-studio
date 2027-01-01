// The git Focus starts. On Windows the one in PATH is only a launcher (Git\cmd\git.exe): it sets a few variables, starts the
// real program and waits for it, which makes every command half as long again. The real one is started at once, with the same.
import { execFile, type ExecFileException } from "child_process";
import * as fs from "fs";
import * as path from "path";
import { isWin } from "../core/env";
import { home } from "../core/processes";

interface Git { file: string; dirs: string[]; env: Record<string, string> }
const plain: Git = { file: "git", dirs: [], env: {} };
let found: Promise<Git> | undefined;

function find(): Promise<Git> {
  return new Promise((resolve) => execFile("git", ["--exec-path"], { windowsHide: true, encoding: "utf8" }, (err, out) => {
    if (err) { found = undefined; return resolve(plain); } // not installed (yet)
    const prefix = path.resolve(out.trim(), "..", ".."), root = path.dirname(prefix), file = path.join(prefix, "bin", "git.exe"), tools = path.join(root, "usr", "bin");
    if (!fs.existsSync(file) || !fs.existsSync(tools)) return resolve(plain);
    resolve({ file, dirs: [path.join(prefix, "bin"), tools, path.join(home, "bin")], env: { MSYSTEM: path.basename(prefix).toUpperCase(), PLINK_PROTOCOL: "ssh" } });
  }));
}

/** For every call: a repository's settings may name a program that tells git which files have changed, and git would start it at each look. */
const NO_WATCHER = ["-c", "core.fsmonitor=false"];
/** Runs git once; env: the whole of it, Focus's own by default. */
export async function runGit<T extends string | Buffer>(args: string[], o: {
  cwd: string; env?: NodeJS.ProcessEnv; maxBuffer?: number; timeout?: number; encoding: "utf8" | "buffer"; input?: string | Buffer;
}): Promise<{ err: ExecFileException | null; out: T; errOut: T }> {
  const g = await (isWin ? (found ??= find()) : plain), env: NodeJS.ProcessEnv = { ...g.env, ...process.env, ...o.env };
  if (g.dirs.length) {
    const key = Object.keys(env).find((k) => /^path$/i.test(k)) ?? "PATH";
    env[key] = [...g.dirs, env[key]].filter(Boolean).join(path.delimiter);
  }
  for (const [k, v] of Object.entries(o.env ?? {})) if (v === undefined) delete env[k];
  const r = await new Promise<{ err: ExecFileException | null; out: T; errOut: T }>((resolve) => {
    const child = execFile(g.file, [...NO_WATCHER, ...args], { cwd: o.cwd, env, maxBuffer: o.maxBuffer, timeout: o.timeout, windowsHide: true, encoding: o.encoding } as { encoding: "utf8" },
      (err, out, errOut) => resolve({ err, out: out as T, errOut: errOut as T }));
    if (o.input !== undefined) child.stdin?.end(o.input);
  });
  if (r.err && g !== plain && String(r.err.code) === "ENOENT" && !fs.existsSync(g.file)) { found = undefined; return runGit(args, o); } // Git was updated or moved
  return r;
}
