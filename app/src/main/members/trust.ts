// The question of the AIs' programs whether to trust a folder, for the tabs' own folders: Focus makes each of them itself,
// empty. The person answers once for all of them (the question's card, Settings -> General); from then on the answer is given
// where each CLI keeps it: Claude's in its settings file, Codex's and Gemini's with their launch. Nothing here decides by itself.
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { subDir } from "./subscriptions";

const claudeFile = (sub?: string) => path.join(sub ? subDir(sub) : process.env.CLAUDE_CONFIG_DIR || os.homedir(), ".claude.json");
const pause = (ms: number) => { Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms); };
const STALE_MS = 10_000; // Claude's own: an older lock is one left behind

function readClaude(file: string): any {
  const v = JSON.parse(fs.readFileSync(file, "utf8"));
  if (!v || typeof v !== "object" || Array.isArray(v)) throw new Error("not Claude's settings");
  return v;
}

/** Claude's record of a trusted folder. sub: the subscription it works under. "" or why it was not written (then Claude asks). */
export function trustForClaude(dir: string, sub?: string): string {
  let real = dir;
  try { real = fs.realpathSync.native(dir); } catch { /* as it is */ }
  const key = real.replace(/\\/g, "/");
  return editClaude(claudeFile(sub), (v) => v.projects?.[key]?.hasTrustDialogAccepted === true ? undefined
    : { ...v, projects: { ...v.projects, [key]: { ...v.projects?.[key], hasTrustDialogAccepted: true } } });
}

/** Claude's first-run pages (colours, what to mind) were gone through under the computer's own login: they do not come again
 *  under one added beside it. */
export function firstRunDone(sub: string): string {
  let own: any;
  try { own = readClaude(claudeFile()); } catch { return ""; } // no Claude of the computer's own yet: they come once
  if (own.hasCompletedOnboarding !== true) return "";
  return editClaude(claudeFile(sub), (v) => v.hasCompletedOnboarding === true ? undefined : { ...v, hasCompletedOnboarding: true,
    ...(own.lastOnboardingVersion ? { lastOnboardingVersion: own.lastOnboardingVersion } : {}), ...(own.theme && !v.theme ? { theme: own.theme } : {}) });
}

/** Claude's settings file, written as Claude itself writes it: under its lock, whole, by a rename. change: the new words, none:
 *  it is as it should be. "" or why it was not written. */
function editClaude(file: string, change: (v: any) => any): string {
  const lock = `${file}.lock`;
  try { if (!change(readClaude(file))) return ""; }
  catch (e) { return `${file}: ${e instanceof Error ? e.message : e}`; } // none yet, or not readable now: left alone
  for (let i = 0; ; i++) {
    try { fs.mkdirSync(lock); break; } catch { /* held */ }
    if (i >= 30) return "Claude's settings are held by another program";
    try { if (Date.now() - fs.statSync(lock).mtimeMs > STALE_MS) fs.rmdirSync(lock); } catch { /* let go just now */ }
    pause(40);
  }
  const tmp = `${file}.tmp.focus${process.pid}`;
  try {
    const v = readClaude(file);
    fs.writeFileSync(tmp, JSON.stringify(change(v) ?? v, null, 2), { mode: fs.statSync(file).mode });
    for (let i = 0; ; i++) {
      try { fs.renameSync(tmp, file); return ""; } catch (e) { if (i >= 6) throw e; pause(30); }
    }
  } catch (e) {
    return String(e instanceof Error ? e.message : e);
  } finally {
    try { fs.rmSync(tmp, { force: true }); } catch { /* renamed */ }
    try { fs.rmdirSync(lock); } catch { /* gone */ }
  }
}

/** The same for one launch of Codex: its own config is not touched. */
export function trustForCodex(dir: string): string[] {
  return ["-c", `projects={${JSON.stringify(dir)}={trust_level="trusted"}}`];
}
