// macOS and Linux: a program opened from the Finder or a menu gets a short PATH, without what the person's own shell adds
// to it (Homebrew, nvm, volta...). The AIs' programs and what those run are looked for along PATH, so it is asked of the shell.
import { execFile } from "child_process";
import { isWin } from "./env";
import { log } from "./log";

const MARK = "__focus_path__";

/** PATH as the person's terminal has it, before the one we were given. A shell that says nothing in 5 seconds is left. */
export function takeShellPath(): Promise<void> {
  if (isWin) return Promise.resolve();
  const shell = process.env.SHELL || "/bin/zsh", at = Date.now();
  return new Promise((done) => {
    const p = execFile(shell, ["-i", "-l", "-c", `printf '${MARK}%s${MARK}' "$PATH"`], { encoding: "utf8", timeout: 5000, killSignal: "SIGKILL",
      env: { ...process.env, TERM: "dumb", DISABLE_AUTO_UPDATE: "true" } }, (e, out) => {
      const theirs = String(out ?? "").split(MARK)[1]?.split(":").filter((d) => d.startsWith("/")) ?? [];
      if (theirs.length) process.env.PATH = [...new Set([...theirs, ...(process.env.PATH ?? "").split(":")])].filter(Boolean).join(":");
      log(`PATH of ${shell}: ${theirs.length ? `${theirs.length} folders` : `none (${e?.message.split("\n")[0].slice(0, 120) ?? "no answer"})`}, ${Date.now() - at} ms`);
      done();
    });
    p.stdin?.end(); // a question in the shell's own start files gets no answer and does not hold us
  });
}
