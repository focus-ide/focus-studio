// open_branch: a branch gets its folder and the tab's tools look there from then on.
import { win } from "../core/appState";
import { projectKey } from "../core/folders";
import { log } from "../core/log";
import { tr } from "../core/strings";
import * as A from "../projects/accounts";
import { projectName } from "../projects/projects";
import { allSettled, leftWord, placeAnswer, placeFields, setPlace, settled, tellMoved } from "../tabs/tabPlace";
import { titleOf } from "../tabs/tabTitle";
import { memberOf, type Tab, TAB_GONE, tabs } from "../tabs/tabs";
import { folderElsewhere, placeBranch, tabOfBranch } from "./branchCopies";
import { onItsWay, stepIfLong, underWay } from "./branchWay";
import * as G from "./git";
import { shownTab } from "./gitFetch";
import { askJump, type MoveAnswer, waitsAnswer, waitTurn } from "./jump";
import { isNo, type JumpError, moveGhosts, takeMain } from "./mainMove";
import { answered, Dropped, dropWaits, Held, whenFree } from "./moveWaits";

/**
 * An AI's open_branch: the branch gets its place (the main folder when it is checked out there, else its own copy; an
 * origin-only branch gets a local one first) and the tab's tools look there from now on; the AIs work on. create: a new
 * branch from base (default: the project's main branch). jump: the main folder itself takes the branch. The branch the tab
 * leaves keeps its folder and uncommitted work. A jump that has to wait is answered at once and goes on later. toRepo: use_project's branch of another project.
 */
export async function openBranch(id: string, name: string, create = false, base?: string, jump = false, by?: string, toRepo?: string): Promise<MoveAnswer> {
  const x = tabs.get(id);
  if (!x) return { text: TAB_GONE };
  await settled(x);
  const repo = toRepo ?? x.repo;
  if (!repo) return { text: "This tab is not in a project yet: call use_project(project, branch) instead (focus_projects lists the projects)." };
  const has = async (ref: string) => (await G.git(repo, ["rev-parse", "--verify", "--quiet", ref])).code === 0;
  let branch = name.trim().replace(/^refs\/(heads|remotes)\//, "");
  if (branch.startsWith("origin/") && !(await has(`refs/heads/${branch}`))) branch = branch.slice(7);
  if (!branch || branch.startsWith("-")) return { text: tr("main.openNoBranch", { branch: name }) };
  const other = jump ? await underWay(repo, x) : undefined;
  if (other) return other;
  const here = !!x.repo && projectKey(x.repo) === projectKey(repo) && x.branch === branch;
  const at = here ? await folderElsewhere(x) : undefined; // its folder may be on another branch by now
  if (here && !create && jump && x.thin && !at) return askJump(id, by);
  if (here && !create && at === undefined) return { text: `This tab is on branch '${branch}' already: ${x.project}.` };
  await dropWaits(x, repo, jump ? branch : undefined);
  const m = by ? memberOf(id, by) : undefined;
  return answered(x, branch, (waits) => onItsWay(x, repo, branch, jump, () => openIt(x, repo, branch, { name, create, base, jump, here, by, waits }), (r) => !!r.there),
    (why) => `${create ? `Branch '${branch}' is created. ` : ""}${waitsAnswer(x, branch, why, m)}`);
}
async function openIt(x: Tab, repo: string, branch: string, o: { name: string; create: boolean; base?: string; jump: boolean; here: boolean; by?: string; waits: Parameters<typeof whenFree>[4] }): Promise<MoveAnswer> {
  const { name, create, base, jump, here, waits } = o;
  let { by } = o;
  const has = async (ref: string) => (await G.git(repo, ["rev-parse", "--verify", "--quiet", ref])).code === 0;
  const fetched = () => stepIfLong(x.id, "net", G.git(repo, ["fetch", "-q", "origin"], A.noPrompt));
  const exists = async () => (await has(`refs/heads/${branch}`)) || (await has(`refs/remotes/origin/${branch}`));
  if (!create && !(await exists())) {
    if (await G.hasOrigin(repo)) await fetched(); // pushed a moment ago
    if (!(await exists())) return { text: tr("main.openNoBranch", { branch: name }) };
  }
  if (create && (await exists())) return { text: tr("main.openExists", { branch }) };
  const open = tabOfBranch(repo, branch, x);
  if (open) return { text: tr(shownTab === x.id ? "main.openAlready" : "main.openElsewhere", { title: titleOf(open) }), activate: open.id };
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
    if (!from && (await G.hasOrigin(repo))) { await fetched(); from = await resolveBase(); }
    if (!from) return { text: tr("main.reviewNoBase", { base: b }) };
  }
  if (jump) await stepIfLong(x.id, "last", allSettled());
  const was = placeFields(x);
  let created = "", said = "", late = "";
  try {
    let parent: string;
    if (create) { parent = await G.createBranch(repo, branch, from); created = `Branch '${branch}' is created from ${parent}. `; }
    else { await G.ensureLocalBranch(repo, branch); parent = await G.parentRef(repo); }
    // (only this is done again when it had to wait: the branch is there by then)
    const no = await whenFree<JumpError | undefined>(x, repo, by, (caller) => waitTurn(x, repo, async () => { // the branch is the tab's before the next move of this project looks whose it is
      const place = { repo, branch, parent };
      if (!jump) {
        const its = await placeBranch(x, repo, branch);
        await setPlace(x, { ...place, project: its.folder, thin: its.thin });
        if (!its.thin) await moveGhosts(repo, x); // whose branch was there before somebody switched the folder
        return undefined;
      }
      const taken = tabOfBranch(repo, branch, x); // by a tab that asked a moment before
      if (taken) throw new Error(tr("main.branchOpen", { branch, title: titleOf(taken) }));
      by = caller;
      const took = await takeMain(x, repo, branch, by, (t) => {
        if (t.own) was.project = t.own;
        return setPlace(x, { ...place, project: repo, thin: false });
      });
      if (took instanceof Held || isNo(took)) return took;
      if (took.aside) {
        said = ` ${took.aside.files} changed files of the main folder that belonged to no tab were set aside in git stash "${took.aside.label}"; ` +
          "the user sees them in the tab and can take them into this branch.";
        win?.webContents.send("tab-aside", x.id, took.aside);
      }
      if (took.late.length) late = " " + tr("main.jumpLate", { path: took.from ?? "", files: took.late.slice(0, 8).join(", ") });
      if (took.late.length) said += ` While the branch moved, files were written into its former copy ${took.from}: ${took.late.slice(0, 8).join(", ")}; they are still there.`;
      return undefined;
    }), waits);
    if (no) return { text: `${created}The main folder did not take the branch: ${no.message} ${no.details ?? ""}`.trim(), error: no };
  } catch (e) {
    if (e instanceof Dropped) throw e;
    return { text: created + tr("main.openFailed", { branch, why: e instanceof Error ? e.message : String(e) }) };
  }
  tellMoved(x, tr(create ? "main.nowNewBranch" : "main.nowBranch", { branch, project: projectName(repo), path: x.project }) + (by === o.by ? "" : late), by); // (an AI that is not in its call any more reads it here)
  return { text: `${created}${placeAnswer(x)}${here ? "" : leftWord(was)}${said}`, there: true };
}
