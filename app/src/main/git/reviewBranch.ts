// Review of a branch (review_branch): which commits it is about, the tab on it, the steps told to the AI.
import { ipcMain } from "electron";
import { projectKey } from "../core/folders";
import { tr } from "../core/strings";
import * as A from "../projects/accounts";
import { loadProjects, projectName } from "../projects/projects";
import { leftWord, placeFields, readFirst, setPlace, settled, tellMoved } from "../tabs/tabPlace";
import { titleOf } from "../tabs/tabTitle";
import { TAB_GONE, tabs } from "../tabs/tabs";
import * as G from "./git";
import type { MoveAnswer } from "./jump";
import { openBranch } from "./openBranch";
import { reviewNotesPrompt, reviewSteps } from "./reviewSteps";

/** A branch to review: local or only on origin (fetched if it is not found), and the base (given, or the project's main
 *  branch); a string says why not. */
export async function resolveReview(repo: string, name: string, base?: string): Promise<string | { branch: string; ref: string; base: string; mb: string; files: number }> {
  const has = async (ref: string) => (await G.git(repo, ["rev-parse", "--verify", "--quiet", `${ref}^{commit}`])).code === 0;
  let branch = name.trim().replace(/^refs\/(heads|remotes)\//, "");
  if (branch.startsWith("origin/") && !(await has(`refs/heads/${branch}`))) branch = branch.slice(7);
  if (!branch || branch.startsWith("-")) return tr("main.openNoBranch", { branch: name });
  // Local and origin both: the local one only if it holds everything pushed (else it is stale, origin is the PR).
  const resolve = async (): Promise<string | undefined> => {
    const local = `refs/heads/${branch}`, remote = `refs/remotes/origin/${branch}`;
    const l = await has(local), r = await has(remote);
    if (l && r) return (await G.git(repo, ["merge-base", "--is-ancestor", remote, local])).code === 0 ? local : remote;
    return l ? local : r ? remote : undefined;
  };
  let ref = await resolve();
  if (!ref && (await G.hasOrigin(repo))) {
    await G.git(repo, ["fetch", "-q", "origin"], A.noPrompt);
    ref = await resolve();
  }
  if (!ref) return tr("main.openNoBranch", { branch: name });
  let parent: string;
  const b = base?.trim();
  if (b) {
    if (b.startsWith("-")) return tr("main.reviewNoBase", { base: b });
    parent = (await has(b)) ? b : (await has(`origin/${b}`)) ? `origin/${b}` : "";
    if (!parent) return tr("main.reviewNoBase", { base: b });
  } else parent = await G.parentRef(repo);
  const mb = await G.git(repo, ["merge-base", parent, ref]);
  if (mb.code !== 0) return tr("main.reviewNoMergeBase", { branch, base: parent });
  const files = (await G.git(repo, ["diff", "--name-only", mb.out.trim(), ref])).out.split(/\r?\n/).filter(Boolean).length;
  return { branch, ref, base: parent, mb: mb.out.trim(), files };
}

/**
 * An AI's review_branch: the tab's map shows the branch against its base (the window points the map at it); the tab's tools
 * look at the project's main folder, whose files are not touched. The answer has the steps of a review and the project's own
 * review instructions as they are now.
 */
async function reviewBranch(id: string, name: string, base?: string, by?: string): Promise<MoveAnswer & { branch?: string; ref?: string; base?: string; title?: string }> {
  const x = tabs.get(id);
  if (!x) return { text: TAB_GONE };
  await settled(x);
  const repo = x.repo;
  if (!repo) return { text: "This tab is not in a project yet: call use_project(project) first (focus_projects lists them), then review_branch again." };
  const r = await resolveReview(repo, name, base);
  if (typeof r === "string") return { text: r };
  const was = placeFields(x), again = !!x.review && x.reviewRef === r.ref;
  await setPlace(x, { project: repo, repo, thin: false, review: true, reviewBranch: r.branch, reviewRef: r.ref, reviewBase: r.base });
  if (!again) tellMoved(x, tr("main.nowReview", { branch: r.branch, base: r.base, project: projectName(repo) }), by);
  const notes = reviewNotesOf(repo);
  return {
    text: `The map shows branch '${r.branch}' (${r.ref}) against ${r.base}: merge-base ${r.mb.slice(0, 10)}, ${r.files} changed files. ` +
      `The project's main folder: ${repo}.${leftWord(was)}${readFirst(x, repo, repo)}\n${reviewSteps}${notes ? `\n${reviewNotesPrompt(notes)}` : ""}`,
    branch: r.branch, ref: r.ref, base: r.base, title: titleOf(x),
  };
}

/** The project's review instructions (Settings -> Projects): what else Claude assesses in a review; "" if none. */
function reviewNotesOf(repo: string | undefined): string {
  if (!repo) return "";
  return (loadProjects().find((p) => projectKey(p.path) === projectKey(repo))?.reviewInstructions ?? "").trim();
}

export function registerBranchIpc() {
  ipcMain.handle("open-branch", (_e, id: string, branch: string, create?: boolean, base?: string, jump?: boolean, by?: string) =>
    openBranch(String(id), String(branch ?? ""), create === true, base ? String(base) : undefined, jump === true, by ? String(by) : undefined));
  ipcMain.handle("review-branch", (_e, id: string, branch: string, base?: string, by?: string) =>
    reviewBranch(String(id), String(branch ?? ""), base ? String(base) : undefined, by ? String(by) : undefined));
}
