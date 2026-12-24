// Jump: a tab's branch moves into the project's main folder, the one that was there into a copy of its own.
import { ipcMain } from "electron";
import { win } from "../core/appState";
import { screenshotPath } from "../core/env";
import { projectKey } from "../core/folders";
import { log } from "../core/log";
import { tr } from "../core/strings";
import { placeAnswer, setPlace, settled, tellMoved } from "../tabs/tabPlace";
import { titleOf } from "../tabs/tabTitle";
import { type Tab, TAB_GONE, tabs } from "../tabs/tabs";
import { copyDirFor, restoreThinCopy, worktrees } from "./branchCopies";
import * as G from "./git";
import { refreshPanels } from "./gitFetch";
import { pauseGit, resumeGit, withGitPaused } from "./gitPause";
import { freeIndexLock } from "./indexLock";
import { healLfs, lfsHeals } from "./lfsHeal";
import { backTo, letGo, tellMainTaken, undone, type UndoStep } from "./moveSteps";
import { noteMove, withRepoLock } from "./repoLock";

/** A jump error for the window: a plain sentence, git's own words under "Details". */
export type JumpError = { message: string; details?: string };
type JumpResult = JumpError | undefined;
/** A move's answer for the AI that asked; error: the person sees it too; activate: the tab that has the branch already. */
export type MoveAnswer = { text: string; error?: JumpError; activate?: string };

/** The tab whose branch is in the project's main folder: a jump moves that branch into a copy of its own. */
export function liveIn(repo: string, head?: string): Tab | undefined {
  const list = [...tabs.values()].filter((t) => t.repo && projectKey(t.repo) === projectKey(repo) && !t.thin && t.branch);
  return list.find((t) => t.branch === head) ?? list[0];
}

/**
 * Checks without side effects before anything is touched: index locks, merge conflicts, whether git can stash the work,
 * whether the branch is free. Any "no" = the jump does not start.
 */
async function jumpCheck(x: Tab, repo: string, already: boolean): Promise<JumpResult> {
  for (const d of [repo, x.project]) { const why = await canStash(d); if (why) return why; }
  const sub = already ? undefined : await submoduleBlocks(repo, x.branch!);
  if (sub) return sub;
  const other = (await worktrees(repo)).find((w) => w.branch === x.branch && projectKey(w.dir) !== projectKey(x.project)
    && !(already && projectKey(w.dir) === projectKey(repo)));
  return other ? { message: tr("main.jumpNotStarted", { why: tr("main.jumpBranchBusy", { branch: x.branch ?? "", dir: other.dir }) }) } : undefined;
}
/** The main folder has a submodule where the branch has ordinary files: no checkout until the submodule is out of the way. */
export async function submoduleBlocks(repo: string, branch: string): Promise<JumpResult> {
  const p = await G.submoduleInTheWay(repo, branch);
  return p ? { message: tr("main.jumpNotStarted", { why: tr("main.jumpSubmodule", { path: p, branch }) }) } : undefined;
}
/** Git can set this folder's work aside now, or why not. */
export async function canStash(d: string): Promise<JumpResult> {
  const locked = await freeIndexLock(d);
  if (locked) return { message: tr("main.jumpNotStarted", { why: locked }) };
  if ((await G.git(d, ["ls-files", "-u"])).out.trim()) return { message: tr("main.jumpNotStarted", { why: tr("main.jumpConflicts", { dir: d }) }) };
  if (await G.unfinished(d)) return { message: tr("main.jumpNotStarted", { why: tr("main.jumpUnfinished", { dir: d }) }) };
  const sc = await G.git(d, ["stash", "create"]); // writes only loose objects, refs and files stay as they are
  return sc.code !== 0 ? { message: tr("main.jumpNotStarted", { why: tr("main.jumpCantStash", { dir: d }) }), details: (sc.err || sc.out).trim() } : undefined;
}

/** Where a jump of X goes: the main folder, its tab and branch, whether X's branch is already there. */
type JumpPlace = { repo: string; live?: Tab; mainBranch: string; already: boolean };
async function jumpPlace(x: Tab | undefined): Promise<JumpPlace | JumpError> {
  if (!x || !x.repo || !x.branch) return { message: tr("main.notBranchTab") };
  if (!x.thin) return { message: tr("main.jumpInMain") };
  const repo = x.repo, mainBranch = await G.currentBranch(repo);
  if (!mainBranch) return { message: tr("main.detached") };
  // Switched outside Focus: the main folder already has this branch (by an IDE, a terminal...) - then the jump only moves
  // the tab there (its copy's work comes along, the main folder's changes stay: they are on this branch now).
  // Otherwise the main folder must still have the branch of its own tab.
  const live = liveIn(repo, mainBranch), already = mainBranch === x.branch;
  if (!already && live?.branch && live.branch !== mainBranch)
    return { message: tr("main.jumpNotStarted", { why: tr("main.mainSwitched", { branch: mainBranch, own: live.branch, title: titleOf(live) }) }) };
  return { repo, live, mainBranch, already };
}
const jumpBlocked = (p: JumpPlace | JumpError): p is JumpError => "message" in p;

/** The jump button (after the person's yes in the window): undefined = done, else why not. */
export async function jumpTo(id: string): Promise<JumpResult> {
  const x = tabs.get(id);
  if (!x) return { message: tr("main.noTab") };
  await settled(x);
  return x.repo ? withRepoLock(x.repo, () => runJump(x)) : { message: tr("main.notBranchTab") };
}

/** An AI's jump_here (on the user's word). */
export async function askJump(id: string): Promise<MoveAnswer> {
  const x = tabs.get(id);
  if (!x) return { text: TAB_GONE };
  await settled(x);
  if (x.repo && x.branch && !x.thin) return { text: `This tab already works in the project's main folder (${x.repo}): nothing to jump.` };
  const old = x.project, by = x.mover;
  const error = x.repo ? await withRepoLock(x.repo, () => runJump(x, by)) : { message: tr("main.notBranchTab") };
  if (error) return { text: `The jump did not happen: ${error.message} ${error.details ?? ""}`.trim() + " The user sees the same message.", error };
  return { text: `Done: the project's main folder is on branch '${x.branch}' now, its uncommitted work came along. ${placeAnswer(x)} ` +
    `The copy it was in (${old}) is not the branch's any more: do not work there.` };
}

/**
 * Jump of tab X: uncommitted work of the main folder's tab goes to its branch's copy, the main folder checks out X's
 * branch and gets X's uncommitted work. Everything moves through stash commits that are dropped only after success; on
 * failure the steps are undone and the stash commits stay (their hashes are logged and shown). No AI is stopped: the
 * folders' new roles are told to all of them (by: the one that asked has it in its answer). The copy X leaves stays,
 * detached, until its tab closes.
 */
async function runJump(x: Tab, by?: string): Promise<JumpResult> {
  const over = (r: JumpResult) => { win?.webContents.send("tab-jump", x.id, "", null); return r; }; // the error, if any, is the call's answer
  const place = await jumpPlace(x);
  if (jumpBlocked(place)) { log(`jump [${x.id}] not started: ${place.message}`); return place; }
  const { repo, live, mainBranch, already } = place, from = x.project, branch = x.branch!;
  win?.webContents.send("tab-jump", x.id, "run", null);
  await lfsHeals.get(projectKey(repo)); // an LFS repair still writing the main folder ends first

  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  const undo: UndoStep[] = [];
  const kept: string[] = []; // stash commits holding work until success
  const aside: { sha?: string; label?: string } = {};
  let liveDir = "", late: string[] = [];

  // Changes in the main folder that no tab owns (mostly an editor's own rewrites of its files) are set aside in git stash
  // without a question; then the tab says how many files and under what name, with "Take into this tab" and "Discard"
  // (asideDo).
  const foreignFiles = !live && !already ? (await G.dirtyFiles(repo)).length : 0;

  await pauseGit(repo); // the project's background git reads wait
  try {
    const problem = await jumpCheck(x, repo, already);
    if (problem) { log(`jump not started: ${problem.message} ${problem.details ?? ""}`); return over(problem); }

    // Main folder: stash its tab's work (or the changes of no tab).
    let mainSha: string | undefined;
    noteMove({ repo, stamp, branch });
    if (!already) { // on X's branch already: its changes stay there
      const label = live ? tr("main.stashTab", { branch: live.branch ?? "", title: titleOf(live), stamp }) : tr("main.stashForeignLabel", { branch, stamp });
      mainSha = await G.stashPush(repo, label);
      if (mainSha) {
        kept.push(mainSha);
        undo.push({ what: "restore main folder changes", fn: () => G.stashApply(repo, mainSha!) });
        if (!live) Object.assign(aside, { sha: mainSha, label });
      }
    }

    // X's thin copy: stash its work, then release the branch (one branch can't be in two worktrees). The copy only
    // detaches: a program may still hold files in it.
    const xSha = await G.stashPush(from, tr("main.stashTab", { branch, title: titleOf(x), stamp }));
    if (xSha) {
      kept.push(xSha);
      undo.push({ what: "restore the copy's changes", fn: () => G.stashApply(from, xSha) });
    }
    if ((await G.currentBranch(from)) === branch) { // already let go when the branch was taken into the main folder outside Focus
      await G.gitOk(from, ["checkout", "-q", "--detach"], { GIT_LFS_SKIP_SMUDGE: "1" });
      if (!already) undo.push({ what: "give the branch back to the copy", fn: () => restoreThinCopy(repo, branch, from) });
    }

    // Main folder takes X's branch and X's work.
    if (!already) {
      undo.push({ what: `main folder back to ${mainBranch}`, fn: () => backTo(repo, mainBranch, branch, xSha) });
      await G.switchTo(repo, branch);
    }
    // the main folder had the branch already: its own changes stay there, with a spare copy while X's join them
    const own = already && xSha ? (await G.git(repo, ["stash", "create"])).out.trim() : "";
    if (already && xSha) {
      if (own) { await G.gitOk(repo, ["stash", "store", "-m", tr("main.stashTab", { branch, title: titleOf(x), stamp }), own]); kept.push(own); }
      undo.push({ what: "main folder as it was", fn: async () => {
        await G.gitOk(repo, ["reset", "-q", "--hard", "HEAD"]);
        await G.dropStashFiles(repo, xSha);
        if (own) await G.stashApply(repo, own);
      } });
    }
    if (xSha) await G.stashApply(repo, xSha);
    if (own) await G.stashDrop(repo, own);
    if (screenshotPath && process.env.FOCUS_SELFTEST_JUMP_FAIL === "after-checkout") throw new Error("test failure after checkout");

    // The branch of the main folder's tab gets a copy with its work.
    if (live) {
      liveDir = await copyDirFor(live, repo, live.branch!);
      await restoreThinCopy(repo, live.branch!, liveDir); // reuses a detached copy from an earlier jump
      undo.push({ what: "release the branch in the copy", fn: () => letGo(liveDir, mainSha) });
      if (mainSha) await G.stashApply(liveDir, mainSha);
    }

    // Success: the work is in place, the stash entries can go (one set aside stays).
    if (xSha) await G.stashDrop(repo, xSha);
    if (mainSha && live) await G.stashDrop(repo, mainSha);
    log(`jump: ${branch} -> main folder${live ? `, ${live.branch} -> ${liveDir}` : ""}`);
    late = await G.dirtyFiles(from).catch(() => []); // written there by an AI while the branch moved
  } catch (e) {
    const err = e instanceof Error ? e.message : String(e);
    log(`jump failed: ${err}; undoing`);
    return over(await undone(undo, kept, err));
  } finally { noteMove({ repo, stamp, branch }, true); resumeGit(repo); }

  if (live) {
    await setPlace(live, { ...live, project: liveDir, thin: true });
    tellMoved(live, tr("main.jumpedOut", { branch: live.branch ?? "", path: liveDir, other: branch, title: titleOf(x) }));
  }
  await setPlace(x, { ...x, project: repo, thin: false });
  tellMoved(x, tr("main.jumpedHere", { branch, path: repo, old: from }) + (late.length ? " " + tr("main.jumpLate", { path: from, files: late.slice(0, 8).join(", ") }) : ""),
    late.length ? undefined : by);
  over(undefined);
  if (aside.sha) {
    log(`jump: ${foreignFiles} changed files of the main folder that no tab owns set aside in git stash ${aside.sha} "${aside.label}"`);
    win?.webContents.send("tab-aside", x.id, { sha: aside.sha, label: aside.label ?? "", files: foreignFiles });
  }
  if (!already && !live) tellMainTaken(repo, x, branch, aside.label);
  void healLfs(repo, x); // the jump has succeeded already: this only repairs and warns
  return undefined;
}

/**
 * The tab's notice after a jump set aside the main folder's changes of no tab: "take" applies them in the main folder
 * (the tab's folder now) and drops the stash entry, "drop" throws them away. Undefined = done, else why not.
 */
async function asideDo(id: string, sha: string, how: "take" | "drop"): Promise<JumpResult> {
  const x = tabs.get(id);
  const repo = x?.repo;
  if (!x || !repo || x.thin) return { message: tr("main.asideMoved") };
  if (!/^[0-9a-f]{40}$/i.test(sha) || !(await G.git(repo, ["stash", "list", "--format=%H"])).out.split(/\r?\n/).includes(sha))
    return { message: tr("main.asideGone") };
  try {
    await withGitPaused(repo, async () => {
      if (how === "take") await G.stashApply(repo, sha);
      await G.stashDrop(repo, sha);
    });
  } catch (e) {
    log(`set-aside ${sha.slice(0, 8)} (${how}): ${e}`);
    return { message: tr(how === "take" ? "main.asideTakeFailed" : "main.asideDropFailed"), details: e instanceof Error ? e.message : String(e) };
  }
  log(`set-aside ${sha.slice(0, 8)}: ${how === "take" ? `taken into the main folder (tab ${titleOf(x)})` : "dropped"}`);
  refreshPanels([x.id]);
  return undefined;
}

// A jump never ends in silence: an exception before its steps (nothing touched) comes back as the reason.
const jumpErr = (e: unknown): JumpError => ({ message: tr("main.jumpNotStarted", { why: e instanceof Error ? e.message : String(e) }) });

export function registerJumpIpc() {
  ipcMain.handle("jump-tab", (_e, id: string) => jumpTo(String(id)).catch((e) => { log(`jump [${id}]: ${e}`); return jumpErr(e); }));
  ipcMain.handle("jump-ask", (_e, id: string) => askJump(String(id)).catch((e) => {
    log(`jump_here [${id}]: ${e}`);
    const error = jumpErr(e);
    return { text: `The jump cannot happen: ${error.message}`, error };
  }));
  ipcMain.handle("aside-do", (_e, id: string, sha: string, how: string) =>
    asideDo(String(id), String(sha), how === "take" ? "take" : "drop").catch((e) => ({ message: String(e instanceof Error ? e.message : e) })));
}
