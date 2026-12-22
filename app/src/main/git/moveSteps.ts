// The steps a move of branches is made of, and how a failed one is undone.
import { projectKey } from "../core/folders";
import { log } from "../core/log";
import { tr } from "../core/strings";
import { tellMoved } from "../tabs/tabPlace";
import { titleOf } from "../tabs/tabTitle";
import { type Tab, tabs } from "../tabs/tabs";
import * as G from "./git";
import type { JumpError } from "./jump";

export interface UndoStep { what: string; fn: () => Promise<unknown> }
/** A move of branches failed: its steps are undone, the last first. What the person is told: everything is as it was, or it is
 *  not; the stash commits (kept) stay either way. */
export async function undone(undo: UndoStep[], kept: string[], err: string): Promise<JumpError> {
  let whole = true;
  for (const u of undo.reverse()) {
    try { await u.fn(); } catch (e) { whole = false; log(`undo "${u.what}" failed: ${e}`); }
  }
  for (const sha of kept) log(`work kept in stash commit ${sha}`);
  const list = kept.map((s) => s.slice(0, 8)).join(", ");
  if (whole && /another program holds files/.test(err)) return { message: tr("main.jumpFailedHeld") + (kept.length ? tr("main.jumpKept", { list }) : ""), details: err };
  if (!whole) return { message: tr(kept.length ? "main.jumpHalf" : "main.jumpHalfClean", { list }), details: err };
  return { message: tr(/index\.lock/i.test(err) ? "main.jumpFailedLock" : "main.jumpFailedHuman") + (kept.length ? tr("main.jumpKept", { list }) : ""), details: err };
}
/** The main folder back on its branch after a checkout of another one, done or stopped half way, and whatever of the stash (sha)
 *  was laid there: only what the move brought goes, files git ignored or nobody told it of stay. */
export async function backTo(repo: string, branch: string, from: string, sha: string | undefined) {
  await G.switchTo(repo, branch, true, from); // in one step: a file held all the while has this branch's text already
  if (sha) await G.dropStashFiles(repo, sha);
  await G.dropBranchFiles(repo, branch, from);
}
/** A copy a move has given a branch lets it go again, with what was laid there of the stash. */
export async function letGo(dir: string, sha: string | undefined) {
  await G.gitOk(dir, ["checkout", "-q", "-f", "--detach"], { GIT_LFS_SKIP_SMUDGE: "1" });
  if (sha) await G.dropStashFiles(dir, sha);
}
/** Tabs that work in the project's main folder without a branch of their own hear that another tab's branch took it. */
export function tellMainTaken(repo: string, x: Tab, branch: string, label?: string) {
  for (const t of tabs.values()) {
    if (t === x || t.thin || t.branch || t.review || !t.repo || projectKey(t.repo) !== projectKey(repo)) continue;
    tellMoved(t, tr("main.mainTaken", { branch, title: titleOf(x) }) + (label ? " " + tr("main.mainTakenStash", { label }) : ""));
  }
}
