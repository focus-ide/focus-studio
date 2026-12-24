// open_branch: a branch gets its folder and the tab's tools look there from then on.
import { win } from "../core/appState";
import { projectKey } from "../core/folders";
import { log } from "../core/log";
import { tr } from "../core/strings";
import * as A from "../projects/accounts";
import { projectName } from "../projects/projects";
import { leftWord, placeAnswer, placeFields, setPlace, settled, tellMoved } from "../tabs/tabPlace";
import { titleOf } from "../tabs/tabTitle";
import { type Tab, TAB_GONE, tabs } from "../tabs/tabs";
import {
  copyDirFor, folderElsewhere, placeBranch, releaseCopyBranch, restoreThinCopy, tabOfBranch,
} from "./branchCopies";
import * as G from "./git";
import { shownTab } from "./gitFetch";
import { pauseGit, resumeGit } from "./gitPause";
import { askJump, canStash, type JumpError, liveIn, type MoveAnswer, submoduleBlocks } from "./jump";
import { healLfs, lfsHeals } from "./lfsHeal";
import { backTo, letGo, tellMainTaken, undone, type UndoStep } from "./moveSteps";
import { noteMove, withRepoLock } from "./repoLock";

/**
 * An AI's open_branch: the branch gets its place (the main folder when it is checked out there, else its own copy; an
 * origin-only branch gets a local one first) and the tab's tools look there from now on; the AIs work on. create: a new
 * branch from base (default: the project's main branch). jump: the main folder itself takes the branch. The branch the tab
 * leaves keeps its folder and uncommitted work. toRepo: use_project's branch of another project.
 */
export async function openBranch(id: string, name: string, create = false, base?: string, jump = false, toRepo?: string): Promise<MoveAnswer> {
  const x = tabs.get(id);
  if (!x) return { text: TAB_GONE };
  await settled(x);
  const repo = toRepo ?? x.repo, by = x.mover;
  if (!repo) return { text: "This tab is not in a project yet: call use_project(project, branch) instead (focus_projects lists the projects)." };
  const has = async (ref: string) => (await G.git(repo, ["rev-parse", "--verify", "--quiet", ref])).code === 0;
  let branch = name.trim().replace(/^refs\/(heads|remotes)\//, "");
  if (branch.startsWith("origin/") && !(await has(`refs/heads/${branch}`))) branch = branch.slice(7);
  if (!branch || branch.startsWith("-")) return { text: tr("main.openNoBranch", { branch: name }) };
  const exists = async () => (await has(`refs/heads/${branch}`)) || (await has(`refs/remotes/origin/${branch}`));
  if (!create && !(await exists())) {
    if (await G.hasOrigin(repo)) await G.git(repo, ["fetch", "-q", "origin"], A.noPrompt); // pushed a moment ago
    if (!(await exists())) return { text: tr("main.openNoBranch", { branch: name }) };
  }
  if (create && (await exists())) return { text: tr("main.openExists", { branch }) };
  const here = !!x.repo && projectKey(x.repo) === projectKey(repo) && x.branch === branch;
  if (here && jump && x.thin) return askJump(id);
  if (here && (await folderElsewhere(x)) === undefined) return { text: `This tab is on branch '${branch}' already: ${x.project}.` };
  const open = tabOfBranch(repo, branch, x);
  if (open) return { text: tr(shownTab === id ? "main.openAlready" : "main.openElsewhere", { title: titleOf(open) }), activate: open.id };
  // a new branch starts from the given base (origin's one when it is there: fresh after the fetch), else from the main branch
  let from: string | undefined;
  const b = base?.trim().replace(/^refs\/(heads|remotes)\//, "");
  if (create && b) {
    if (b.startsWith("-")) return { text: tr("main.reviewNoBase", { base: b }) };
    const resolveBase = async () => {
      const remote = b.startsWith("origin/") ? b : `origin/${b}`;
      return (await has(`${remote}^{commit}`)) ? remote : (await has(`${b}^{commit}`)) ? b : undefined;
    };
    from = await resolveBase();
    if (!from && (await G.hasOrigin(repo))) { await G.git(repo, ["fetch", "-q", "origin"], A.noPrompt); from = await resolveBase(); }
    if (!from) return { text: tr("main.reviewNoBase", { base: b }) };
  }
  const was = placeFields(x);
  let created = "", said = "";
  try {
    let parent: string;
    if (create) { parent = await G.createBranch(repo, branch, from); created = `Branch '${branch}' is created from ${parent}. `; }
    else { await G.ensureLocalBranch(repo, branch); parent = await G.parentRef(repo); }
    let at: { folder: string; thin: boolean };
    if (jump) {
      const took = await withRepoLock(repo, () => takeMain(repo, branch, x));
      if ("message" in took) return { text: `${created}The main folder did not take the branch: ${took.message} ${took.details ?? ""}`.trim(), error: took };
      if (took.aside) {
        said = ` ${took.aside.files} changed files of the main folder that belonged to no tab were set aside in git stash "${took.aside.label}"; ` +
          "the user sees them in the tab and can take them into this branch.";
        win?.webContents.send("tab-aside", x.id, took.aside);
      }
      if (took.own) was.project = took.own;
      at = { folder: repo, thin: false };
    } else at = await withRepoLock(repo, () => placeBranch(x, repo, branch));
    await setPlace(x, { project: at.folder, repo, branch, parent, thin: at.thin });
  } catch (e) {
    return { text: created + tr("main.openFailed", { branch, why: e instanceof Error ? e.message : String(e) }) };
  }
  tellMoved(x, tr(create ? "main.nowNewBranch" : "main.nowBranch", { branch, project: projectName(repo), path: x.project }), by);
  return { text: `${created}${placeAnswer(x)}${here ? "" : leftWord(was)}${said}` };
}

/**
 * open_branch with jump: the project's main folder takes branch B for tab X. The branch that is there and belongs to a tab
 * (another one's, or the one X leaves) gets a copy with its uncommitted work; changes of the main folder that belong to no
 * tab are set aside in git stash; then the main folder checks out B. A failed check changes nothing; a failed step undoes
 * the steps done. own: where the branch X left is now.
 */
async function takeMain(repo: string, branch: string, x: Tab): Promise<JumpError | { own?: string; aside?: { sha: string; label: string; files: number } }> {
  const cur = await G.currentBranch(repo);
  if (!cur) return { message: tr("main.detached") };
  if (cur === branch) { await releaseCopyBranch(repo, branch); return {}; }
  const holder = liveIn(repo, cur), hb = holder?.branch;
  if (hb && hb !== cur)
    return { message: tr("main.jumpNotStarted", { why: tr("main.mainSwitched", { branch: cur, own: hb, title: titleOf(holder!) }) }) };
  const why = (await canStash(repo)) ?? (await submoduleBlocks(repo, branch));
  if (why) return why;
  await lfsHeals.get(projectKey(repo));
  await releaseCopyBranch(repo, branch); // a copy left holding B lets it go: one branch, one folder
  const stamp = new Date().toISOString().replace(/[:.]/g, "-"), files = (await G.dirtyFiles(repo)).length;
  const label = holder ? tr("main.stashTab", { branch: hb ?? "", title: titleOf(holder), stamp }) : tr("main.stashForeignLabel", { branch, stamp });
  const undo: UndoStep[] = [];
  let sha: string | undefined, hDir = "";
  await pauseGit(repo);
  noteMove({ repo, stamp, branch });
  try {
    sha = await G.stashPush(repo, label);
    if (sha) undo.push({ what: "restore main folder changes", fn: () => G.stashApply(repo, sha!) });
    undo.push({ what: `main folder back to ${cur}`, fn: () => backTo(repo, cur, branch, undefined) });
    await G.switchTo(repo, branch);
    if (holder && hb) {
      hDir = await copyDirFor(holder, repo, hb);
      await restoreThinCopy(repo, hb, hDir);
      undo.push({ what: "release the branch in the copy", fn: () => letGo(hDir, sha) });
      if (sha) { await G.stashApply(hDir, sha); await G.stashDrop(repo, sha); }
    }
  } catch (e) {
    const err = e instanceof Error ? e.message : String(e);
    log(`take main folder for ${branch} failed: ${err}; undoing`);
    return await undone(undo, sha ? [sha] : [], err);
  } finally { noteMove({ repo, stamp, branch }, true); resumeGit(repo); }
  log(`take main folder: ${cur} -> ${branch}${hDir ? `, ${hb} -> ${hDir}` : ""}`);
  if (holder && holder !== x) {
    await setPlace(holder, { ...holder, project: hDir, thin: true });
    tellMoved(holder, tr("main.jumpedOut", { branch: hb ?? "", path: hDir, other: branch, title: titleOf(x) }));
  }
  if (!holder) tellMainTaken(repo, x, branch, sha ? label : undefined);
  void healLfs(repo, x); // the switch has succeeded: this only repairs and warns
  return { own: holder === x ? hDir : undefined, aside: !holder && sha ? { sha, label, files } : undefined };
}
