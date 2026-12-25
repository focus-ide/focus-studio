// The tab's place: the folder its tools look at. It moves from project to project and branch to branch while the AIs work
// on where they are.
import * as fs from "fs";
import * as path from "path";
import { postToChat } from "../chat/chatMessages";
import { saveTabState, tabState } from "../chat/chatState";
import { win } from "../core/appState";
import { projectKey } from "../core/folders";
import { log } from "../core/log";
import { sleep } from "../core/processes";
import { tr } from "../core/strings";
import { placeBranch } from "../git/branchCopies";
import { undoCutMoves } from "../git/cutMoves";
import * as G from "../git/git";
import { lastParts, treeCache } from "../git/gitPause";
import { withRepoLock } from "../git/repoLock";
import { resolveReview } from "../git/reviewBranch";
import { projectName } from "../projects/projects";
import { acquireServer, releaseServer } from "../servers/servers";
import { addRecent, writeState } from "../window/windowState";
import * as TabArchive from "./tabArchive";
import { tabInfo } from "./openTab";
import { claudeHome } from "../members/subscriptions";
import { fullName, memberOf, type Place, presentIn, type Tab, tabs } from "./tabs";

/** A place as it can be taken now (a branch gets its folder), or an error in the person's words. */
export async function placeFor(t: Tab, w: Partial<Place>): Promise<Place> {
  if (!w.repo) return { project: w.project && fs.existsSync(w.project) ? path.resolve(w.project) : t.home, thin: false };
  const repo = path.resolve(w.repo);
  await undoCutMoves(); // a move the computer cut short: the main folder is put in order first
  if (!fs.existsSync(repo) || !(await G.isRepo(repo))) throw new Error(tr("main.repoGone", { path: repo }));
  if (w.branch) {
    const branch = w.branch;
    await G.ensureLocalBranch(repo, branch);
    const parent = w.parent ?? await G.parentRef(repo), at = await withRepoLock(repo, () => placeBranch(t, repo, branch));
    return { project: at.folder, repo, branch, parent, thin: at.thin };
  }
  const main: Place = { project: repo, repo, thin: false };
  if (!w.review || !w.reviewBranch) return main;
  const r = await resolveReview(repo, w.reviewBranch, w.reviewBase);
  if (typeof r === "string") throw new Error(r);
  return { ...main, review: true, reviewBranch: r.branch, reviewRef: r.ref, reviewBase: r.base };
}
/** The tab's fields of its place, all of them (what the new one has not is cleared). */
export const placeFields = (p: Place): Place => ({ project: p.project, repo: p.repo, branch: p.branch, parent: p.parent, thin: p.thin,
  review: p.review, reviewBranch: p.reviewBranch, reviewRef: p.reviewRef, reviewBase: p.reviewBase });
export function savePlace(t: Tab) {
  tabState(t.id).place = placeFields(t);
  saveTabState(t.id);
}

/** Where the tab looks, in the person's words. */
export const placeWord = (t: Tab) => (t.repo ? tr("main.placeMain", { project: projectName(t.repo) }) : tr("main.placeHome"));

/** The window follows the tab's place (its folder, its server). */
export const tellPlace = (t: Tab) => win?.webContents.send("tab-moved", tabInfo(t));

/** The tab looks at another place: that folder's server first, then the window and the state; the old server goes once
 *  nothing is asked of it. No AI is touched. */
export async function setPlace(t: Tab, p: Place) {
  await settled(t); // still coming up: its server first
  const was = t.project, had = !!t.port;
  if (projectKey(was) !== projectKey(p.project) || !had) {
    let port = 0, serverError: string | undefined;
    try { port = (await acquireServer(p.project)).port; }
    catch (e) { serverError = e instanceof Error ? e.message : String(e); log(`tab ${t.id}: ${serverError}`); }
    if (!tabs.has(t.id)) { if (port) releaseServer(p.project, true); return; } // closed meanwhile
    Object.assign(t, placeFields(p), { port, serverError });
    if (had) releaseServer(was);
  } else Object.assign(t, placeFields(p));
  t.placed = true;
  lastParts.delete(t.id);
  treeCache.delete(t.id);
  if (projectKey(t.project) !== projectKey(t.home)) addRecent(t.repo ?? t.project);
  savePlace(t);
  writeState();
  log(`tab ${t.id}: looks at ${t.project}${t.branch ? ` (${t.branch})` : t.review ? ` (review of ${t.reviewBranch})` : ""}`);
  tellPlace(t);
}

/** The tab's AIs hear that its place changed: a working one at once, an idle one with its next message; the one that did
 *  it (by) has it in its tool's answer. The person sees the line in the chat. */
export const tellMoved = (t: Tab, text: string, by?: string) => { hasHeard(t, by); return postToChat(t.id, "focus", text, { quiet: true, now: true, knows: by && t.byHelper?.has(by) ? undefined : by }); };
/** That AI knows where the tab is now: it has it in its answer (its helper's call: the helper has). */
export function hasHeard(t: Tab, by?: string) { if (by && !t.byHelper?.has(by)) memberOf(t.id, by)?.knows.set("", t.moves ?? 0); }

/** Moves of a tab go one after another, and only once it is up. */
export async function settled(t: Tab) {
  while (t.starting && tabs.has(t.id)) await sleep(150);
}

/** Every tab knows its place (or half a minute is over): before a move looks whose branch is where. */
export const allSettled = () => Promise.race([Promise.all([...tabs.values()].map(settled)), sleep(30_000)]);

/** The project's own rules, which an AI reads before it works there (its terminal stays in the tab's folder, so its program
 *  does not load them by itself). Claude's memory of the project is that of the subscription the tab's Claude works under;
 *  with several of them in the tab each is named with whose it is. */
export function readFirst(t: Tab, repo: string, dir: string): string {
  const claudes = presentIn(t).filter((m) => m.kind === "claude"), homes = [...new Set(claudes.length ? claudes.map((m) => m.sub) : [undefined])];
  const memories = homes.map((sub) => ({ sub, file: path.join(TabArchive.claudeProjectDir(path.join(claudeHome(sub), "projects"), repo), "memory", "MEMORY.md") }))
    .filter((x) => fs.existsSync(x.file))
    .map((x) => (homes.length > 1 ? `${x.file} (only for ${claudes.filter((m) => m.sub === x.sub).map(fullName).join(", ")})` : x.file));
  const files = [...["CLAUDE.md", "AGENTS.md", path.join(".claude", "CLAUDE.md")].map((f) => path.join(dir, f)).filter((f) => fs.existsSync(f)), ...memories];
  return files.length ? ` Before you work there read the project's own rules and notes (each AI for itself): ${files.join(", ")}.` : "";
}
/** What a move's answer says of the new place. */
export const placeAnswer = (t: Tab) => `Focus's tools look now at ${placeLine(t)}. Nothing restarted and your terminal is where it was: ` +
  `go on in this same answer with that path.${t.repo ? readFirst(t, t.repo, t.project) : ""}`;
/** What the tab leaves behind. */
export const leftWord = (was: Place) => (was.branch ? ` Branch '${was.branch}' stays as it is in ${was.project}, its uncommitted work included.` : "");

/** Where the tab's tools look now, in a sentence. */
export function placeLine(t: Tab): string {
  const p = t.repo ? projectName(t.repo) : "";
  if (t.branch) return `branch '${t.branch}' of project ${p}${t.parent ? ` (parent ${t.parent})` : ""}, in ` +
    `${t.thin ? "its own copy" : "the project's main folder"}: ${t.project}` + (t.thin ? `. ${THIN_HINT}` : "");
  if (t.review) return `a review of branch '${t.reviewBranch ?? ""}' of project ${p} (${t.reviewRef ?? ""}, base ${t.reviewBase ?? ""}); ` +
    `the project's main folder is ${t.repo}. review_branch('${t.reviewBranch ?? ""}') gives the review's steps`;
  if (t.repo) return `project ${p}, its main folder: ${t.repo}`;
  return projectKey(t.project) === projectKey(t.home) ? "this folder itself, no project yet" : `the folder ${t.project}`;
}
const THIN_HINT = "It is a thin copy: all code is there, but assets (prefab, asset, unity, png...) are checked out only when they are " +
  "asked for; to search assets use git: `git grep <text> HEAD -- '*.prefab'`, `git ls-files`, and to get one " +
  "`git sparse-checkout add '/<path>' '/<path>.meta'` (from the copy's root); move or delete a script together with its .meta";
