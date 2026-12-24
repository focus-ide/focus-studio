// Claude's conversations on disk (~/.claude/projects): when one was last worked in, taking one along to another folder.
import * as fs from "fs";
import * as path from "path";
import { projectKey } from "../core/folders";
import { log } from "../core/log";
import * as TabArchive from "../tabs/tabArchive";
import { claudeHome } from "./subscriptions";

// sub: the subscription the AI works under, each has its own conversations.

/** When an agent last worked in its conversation (its session file was written), if that conversation still exists. */
export function claudeSessionAt(sessionId: string, sub?: string): number | undefined {
  let at = 0;
  try {
    const root = path.join(claudeHome(sub), "projects");
    for (const d of fs.readdirSync(root)) {
      try { at = Math.max(at, fs.statSync(path.join(root, d, `${sessionId}.jsonl`)).mtimeMs); } catch { /* not in this folder */ }
    }
  } catch { /* no claude data */ }
  return at || undefined;
}
/** When its conversation was last written, its helpers' own files with it. */
export function claudeWroteAt(sessionId: string | undefined, sub?: string): number {
  let at = 0;
  if (!sessionId) return at;
  const root = path.join(claudeHome(sub), "projects");
  const look = (p: string) => { try { at = Math.max(at, fs.statSync(p).mtimeMs); } catch { /* gone */ } };
  try {
    for (const d of fs.readdirSync(root)) {
      const file = path.join(root, d, `${sessionId}.jsonl`), helpers = path.join(root, d, sessionId, "subagents");
      if (!fs.existsSync(file)) continue;
      look(file);
      try { for (const n of fs.readdirSync(helpers, { recursive: true })) if (String(n).endsWith(".jsonl")) look(path.join(helpers, String(n))); } catch { /* none */ }
    }
  } catch { /* no claude data */ }
  return at;
}
/** An AI resumes its conversation only within a day of its last work there; later it starts fresh and reads the summary
 *  and the end of the chat (a long-closed conversation would cost its whole context again). */
const RESUME_MS = 24 * 3600_000;
export const resumable = (at: number | undefined) => at !== undefined && Date.now() - at < RESUME_MS;

/** Does claude have this conversation anywhere? (An AI nobody talked to has an id but no conversation.) */
export const sessionExists = (sessionId: string, sub?: string) => claudeSessionAt(sessionId, sub) !== undefined;

/**
 * claude keeps conversations per folder (~/.claude/projects/<folder slug>/<id>.jsonl): one begun in another folder is copied
 * to the tab's own before it is resumed there (only this conversation; settings and trust are not touched). An older copy
 * at that place is overwritten, else claude would resume the old one and lose the last messages.
 */
export function ensureSessionIn(folder: string, sessionId: string, sub?: string) {
  try {
    const root = path.join(claudeHome(sub), "projects");
    const target = TabArchive.claudeProjectDir(root, folder), file = `${sessionId}.jsonl`;
    const copies = fs.readdirSync(root).map((d) => path.join(root, d)).flatMap((d) => {
      try { const s = fs.statSync(path.join(d, file)); return [{ d, at: s.mtimeMs, size: s.size }]; } catch { return []; }
    });
    if (!copies.length) { log(`resume: conversation ${sessionId} not found`); return; }
    const src = copies.reduce((a, b) => (b.at > a.at || (b.at === a.at && b.size > a.size) ? b : a));
    if (projectKey(src.d) === projectKey(target)) return; // the latest is there already
    fs.mkdirSync(target, { recursive: true });
    fs.copyFileSync(path.join(src.d, file), path.join(target, file));
    if (fs.existsSync(path.join(src.d, sessionId))) fs.cpSync(path.join(src.d, sessionId), path.join(target, sessionId), { recursive: true, force: true });
    log(`resume: conversation ${sessionId} copied to ${target} (from ${src.d}, ${src.size} bytes)`);
  } catch (e) { log(`resume: copy failed: ${e}`); }
}
