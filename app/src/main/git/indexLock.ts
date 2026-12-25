// .git/index.lock left by somebody: waited for, and a stale one offered to be removed.
import { dialog } from "electron";
import { execFile } from "child_process";
import * as fs from "fs";
import * as path from "path";
import { win } from "../core/appState";
import { isWin } from "../core/env";
import { log } from "../core/log";
import { sleep } from "../core/processes";
import { tr } from "../core/strings";
import { loadProjects } from "../projects/projects";
import * as G from "./git";
import { gitDirAt } from "./gitFiles";

/** .git/index.lock of a folder (a thin copy has its own under .git/worktrees/<name>). */
async function indexLockOf(dir: string): Promise<string | undefined> {
  const gd = gitDirAt(dir) ?? (await G.git(dir, ["rev-parse", "--absolute-git-dir"])).out.trim();
  return gd ? path.join(gd, "index.lock") : undefined;
}

/** Running git processes whose command line names this folder (cwd of other programs cannot be read). */
export function gitProcessesOn(dir: string): Promise<number> {
  const needles = [path.resolve(dir).toLowerCase(), path.resolve(dir).toLowerCase().split(path.sep).join("/")];
  // one that writes and names no folder may work in this one
  const writes = /\bgit(\.exe)?["']?\s+(?!.*\s-C\s)(.*\s)?(add|commit|checkout|switch|merge|rebase|stash|reset|pull|cherry-pick|revert|restore|rm|mv|am|apply|gc|lfs)\b/i;
  const count = (text: string) => text.split(/\r?\n/).filter((l) => /git/i.test(l) && (needles.some((n) => l.toLowerCase().includes(n)) || writes.test(l))).length;
  return new Promise((resolve) => {
    if (isWin) {
      execFile("powershell", ["-NoProfile", "-Command", "Get-CimInstance Win32_Process -Filter \"Name='git.exe'\" | ForEach-Object { $_.CommandLine }"],
        { timeout: 10000, windowsHide: true }, (_e, out) => resolve(count(String(out ?? ""))));
    } else execFile("ps", ["-ax", "-o", "command"], { timeout: 5000 }, (_e, out) => resolve(count(String(out ?? ""))));
  });
}

/**
 * Wait (growing pauses, ~10 s) until the folder's index.lock is gone - Unity, an IDE or SourceTree take it for a
 * moment. Still there: if it is older than minAgeMs and no git process works on the folder, ask to remove it.
 * Returns undefined when free, else the reason the lock stays.
 */
export async function freeIndexLock(dir: string, minAgeMs = 10_000): Promise<string | undefined> {
  const lock = await indexLockOf(dir);
  if (!lock) return undefined;
  for (const ms of [0, 200, 400, 800, 1600, 3200, 3800]) {
    if (ms) await sleep(ms);
    if (!fs.existsSync(lock)) return undefined;
  }
  let age = 0;
  try { age = Date.now() - fs.statSync(lock).mtimeMs; } catch { return undefined; }
  if (age >= minAgeMs && !(await gitProcessesOn(dir)) && (await offerStaleLock(lock, dir))) return undefined;
  return tr("main.lockBusy", { dir });
}

/** "Looks like a stale git lock file: remove it and go on?" - never removed silently. */
async function offerStaleLock(lock: string, dir: string): Promise<boolean> {
  log(`stale lock offered: ${lock}`);
  const answer = testAnswer("FOCUS_TEST_STALE_LOCK_ANSWER"); // "yes" | "no" in a test profile
  const r = answer ? { response: answer === "yes" ? 0 : 1 } : await dialog.showMessageBox(win!, {
    type: "warning", buttons: [tr("common.yes"), tr("common.no")], defaultId: 1, cancelId: 1,
    message: tr("main.staleLock"), detail: tr("main.staleLockDetail", { dir, file: lock }),
  });
  if (r.response !== 0) return false;
  try { fs.rmSync(lock, { force: true }); log(`stale lock removed: ${lock}`); return true; } catch (e) { log(`stale lock: ${e}`); return false; }
}

/** At start: a project whose index.lock is older than a minute and no git works on it - offer to remove it. */
export async function checkStaleLocks() {
  for (const p of loadProjects()) {
    const lock = fs.existsSync(p.path) ? await indexLockOf(p.path) : undefined;
    if (!lock || !fs.existsSync(lock)) continue;
    let age = 0;
    try { age = Date.now() - fs.statSync(lock).mtimeMs; } catch { continue; }
    if (age >= 60_000 && !(await gitProcessesOn(p.path))) await offerStaleLock(lock, p.path);
  }
}

/** Automatic answer to a question, only in a test profile (FOCUS_USER_DATA): native dialogs cannot be clicked by a test. */
const testAnswer = (name: string) => (process.env.FOCUS_USER_DATA ? process.env[name] : undefined);
