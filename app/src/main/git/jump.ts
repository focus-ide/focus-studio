// Jump: a tab's branch moves into the project's main folder, the one that was there into a copy of its own.
import { ipcMain } from "electron";
import { win } from "../core/appState";
import { projectKey } from "../core/folders";
import { log } from "../core/log";
import { tr } from "../core/strings";
import { allSettled, hasHeard, placeAnswer, setPlace, settled, tellMoved } from "../tabs/tabPlace";
import { titleOf } from "../tabs/tabTitle";
import { type Member, memberOf, type Tab, TAB_GONE, tabs } from "../tabs/tabs";
import { folderElsewhere, tabOfBranch } from "./branchCopies";
import { onItsWay, stepIfLong, underWay, wayStep, wayToMain } from "./branchWay";
import * as G from "./git";
import { refreshPanels } from "./gitFetch";
import { withGitPaused } from "./gitPause";
import { isNo, type JumpError, takeMain } from "./mainMove";
import { answered, Dropped, droppedWord, dropWaits, Held, whenFree } from "./moveWaits";
import { repoBusy, withRepoLock } from "./repoLock";
import { fromStash, HeldFiles, holdFolder, joinTrees, layState, putBack, readState, showStaged } from "./workState";

type JumpResult = JumpError | undefined;
/** A move's answer for the AI that asked; error: the person sees it too; activate: the tab that has the branch already; there: the
 *  branch is where it was asked to be. */
export type MoveAnswer = { text: string; error?: JumpError; activate?: string; there?: boolean };

/** The jump button (after the person's yes in the window): undefined = done, else why not. */
export async function jumpTo(id: string): Promise<JumpResult> {
  const x = tabs.get(id);
  if (!x) return { message: tr("main.noTab") };
  if (!x.repo) return { message: tr("main.notBranchTab") };
  const other = wayToMain(x.repo), branch = await jumps(x);
  if (other) return { message: tr("main.jumpUnderWay", { branch: other.branch }) };
  return jumpShown(x, x.repo, branch).catch((e) => { if (!(e instanceof Dropped)) throw e; droppedWord(x, branch, e, false); return undefined; });
}
/** The branch a jump of the tab is of. */
const jumps = async (x: Tab) => (x.thin && (await folderElsewhere(x))) || x.branch || "";
async function jumpShown(x: Tab, repo: string, branch: string, by?: string, waits?: Parameters<typeof whenFree>[4]): Promise<JumpResult> {
  await dropWaits(x, repo, branch);
  return onItsWay(x, repo, branch, true, async () => {
    await stepIfLong(x.id, "last", allSettled());
    return whenFree<JumpError | undefined>(x, repo, by, (caller) => waitTurn(x, repo, () => runJump(x, caller)), waits);
  }, (e) => !e);
}
/** After whatever goes on in the project's folders already. */
export const waitTurn = <T>(x: Tab, repo: string, fn: () => Promise<T>) => {
  if (repoBusy(repo)) wayStep(x.id, "last");
  return withRepoLock(repo, () => { wayStep(x.id, ""); return fn(); });
};

/** An AI's jump_here (on the user's word). */
export async function askJump(id: string, by?: string): Promise<MoveAnswer> {
  const x = tabs.get(id);
  if (!x) return { text: TAB_GONE };
  await settled(x);
  const other = x.repo && (await underWay(x.repo, x));
  if (other) return other;
  if (x.repo && x.branch && !x.thin && (await folderElsewhere(x)) === undefined) return { text: `This tab already works in the project's main folder (${x.repo}): nothing to jump.` };
  const repo = x.repo, branch = await jumps(x);
  if (!repo) return jumpAnswer(x, x.project, { message: tr("main.notBranchTab") });
  const old = x.project, m = by ? memberOf(id, by) : undefined;
  return answered(x, branch, async (waits) => jumpAnswer(x, old, await jumpShown(x, repo, branch, by, waits)), (why) => waitsAnswer(x, branch, why, m));
}
/** The answer to an AI whose move has to wait. */
export const waitsAnswer = (x: Tab, branch: string, why: string, m?: Member) =>
  `The project's main folder is NOT on branch '${branch}' yet: the move waits, ${why}. Nothing has moved. It goes on by itself as soon as that is over, and a line in the chat says so then. ` +
  `Until then this tab works where it did: ${x.project}. Do not ask again, do not wait for it in this answer and do not do it with git: tell the user what it waits for (over the chat they see it too, with buttons to stop that or to cancel the move)` +
  `${m?.kind === "codex" ? " and end your turn, the move waits for the end of that as well" : ""}.`;
function jumpAnswer(x: Tab, old: string, error: JumpResult): MoveAnswer {
  if (error) return { text: `The jump did not happen: ${error.message} ${error.details ?? ""}`.trim() + " The user sees the same message.", error };
  return { there: true, text: `Done: the project's main folder is on branch '${x.branch}' now, its uncommitted work came along. ${placeAnswer(x)} ` +
    (projectKey(old) === projectKey(x.project) ? "" : `The copy it was in (${old}) is not the branch's any more: do not work there.`) };
}

/**
 * Jump of tab X: the main folder takes its branch (mainMove.ts). No AI is stopped: the folders' new roles are told to all of
 * them (by: the one that asked has it in its answer). The copy X leaves stays, on no branch, until its tab closes.
 */
async function runJump(x: Tab, by?: string): Promise<JumpResult | Held> {
  const no = (message: string): JumpResult => { log(`jump [${x.id}] not started: ${message}`); return { message }; };
  if (!x.repo || !x.branch) return no(tr("main.notBranchTab"));
  const at = await folderElsewhere(x);
  if (!x.thin && at === undefined) return no(tr("main.jumpInMain"));
  const repo = x.repo, from = x.thin ? x.project : undefined;
  const branch = (x.thin && at) || x.branch; // its copy was switched to another branch outside Focus: that is what the tab works on
  if (branch !== x.branch) {
    const other = tabOfBranch(repo, branch, x);
    if (other) return no(tr("main.jumpNotStarted", { why: tr("main.copySwitched", { branch, title: titleOf(other) }) }));
  }
  const took = await takeMain(x, repo, branch, by, () => setPlace(x, { ...x, branch, project: repo, thin: false }), from);
  if (took instanceof Held) return took;
  if (isNo(took)) { log(`jump [${x.id}]: ${took.message} ${took.details ?? ""}`); return took; }
  const old = from ?? took.from, late = took.late;
  tellMoved(x, tr(old ? "main.jumpedHere" : "main.jumpedBack", { branch, path: repo, old: old ?? "" }) + (late.length ? " " + tr("main.jumpLate", { path: old ?? "", files: late.slice(0, 8).join(", ") }) : ""),
    late.length ? undefined : by);
  hasHeard(x, by);
  if (took.aside) win?.webContents.send("tab-aside", x.id, took.aside);
  return undefined;
}

/**
 * The tab's notice after a jump set aside the main folder's changes: "take" brings them into the main folder (the tab's
 * folder now) and drops the stash entry, "drop" throws them away. Undefined = done, else why not.
 */
async function asideDo(id: string, sha: string, how: "take" | "drop"): Promise<JumpResult> {
  const x = tabs.get(id);
  const repo = x?.repo;
  if (!x || !repo || x.thin) return { message: tr("main.asideMoved") };
  const entry = /^[0-9a-f]{40}$/i.test(sha) ? (await G.git(repo, ["stash", "list", "--format=%H %gs"])).out.split(/\r?\n/).find((l) => l.startsWith(sha)) : undefined;
  if (!entry) return { message: tr("main.asideGone") };
  let left: string[] = [];
  try {
    await withRepoLock(repo, () => withGitPaused(repo, async () => {
      if (how === "take") left = await takeAside(repo, sha);
      if (!left.length) await G.stashDrop(repo, sha);
    }));
  } catch (e) {
    log(`set-aside ${sha.slice(0, 8)} (${how}): ${e}`);
    return { message: tr(how === "take" ? "main.asideTakeFailed" : "main.asideDropFailed"), details: e instanceof Error ? e.message : String(e) };
  }
  log(`set-aside ${sha.slice(0, 8)}: ${how === "take" ? `taken into the main folder (tab ${titleOf(x)})${left.length ? `, all but ${left.length} files` : ""}` : "dropped"}`);
  refreshPanels([x.id]);
  return left.length ? { message: tr("main.asidePartly", { n: left.length, label: entry.slice(41).replace(/^On [^:]*: /, "") }), details: left.slice(0, 200).join("\n") } : undefined;
}
/** What of it goes together with the folder's own changes is laid there, staged what was staged; the files that do not are
 *  returned, not touched. */
async function takeAside(repo: string, sha: string): Promise<string[]> {
  if ((await G.git(repo, ["ls-files", "-u"])).out.trim() || (await G.unfinished(repo))) throw new Error(tr("main.jumpUnfinished", { dir: repo }));
  const f = await holdFolder(repo);
  if (typeof f === "string") throw new Error(f);
  try {
    const now = await readState(f), s = await fromStash(repo, sha), { tree, clash } = await joinTrees(repo, s.base, now.tree, s.tree), staged = await joinTrees(repo, s.base, now.index, s.index);
    const r = await layState(f, now.tree, tree, { stay: true });
    if (r.held.length) { await putBack(f, now.tree, tree); throw new HeldFiles(repo, r.held); }
    await showStaged(f, tree, staged.clash.length || r.strays.length ? now.index : staged.tree);
    await f.swap();
    return [...new Set([...clash, ...staged.clash, ...r.strays])];
  } finally { f.release(); }
}

// A jump never ends in silence: an exception before its steps (nothing touched) comes back as the reason.
const jumpErr = (e: unknown): JumpError => ({ message: tr("main.jumpNotStarted", { why: e instanceof Error ? e.message : String(e) }) });

export function registerJumpIpc() {
  ipcMain.handle("jump-tab", (_e, id: string) => jumpTo(String(id)).catch((e) => { log(`jump [${id}]: ${e}`); return jumpErr(e); }));
  ipcMain.handle("jump-ask", (_e, id: string, by?: string) => askJump(String(id), by ? String(by) : undefined).catch((e) => {
    log(`jump_here [${id}]: ${e}`);
    const error = jumpErr(e);
    return { text: `The jump cannot happen: ${error.message}`, error };
  }));
  ipcMain.handle("aside-do", (_e, id: string, sha: string, how: string) =>
    asideDo(String(id), String(sha), how === "take" ? "take" : "drop").catch((e) => ({ message: String(e instanceof Error ? e.message : e) })));
}
