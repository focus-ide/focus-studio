// Git LFS files left in a main folder as bare pointers get their real content back.
import { win } from "../core/appState";
import { projectKey } from "../core/folders";
import { log } from "../core/log";
import { sleep } from "../core/processes";
import { tr } from "../core/strings";
import * as A from "../projects/accounts";
import { type Tab, tabs } from "../tabs/tabs";
import * as fs from "fs";
import * as path from "path";
import * as G from "./git";
import { commonOf } from "./gitFiles";
import { wayToMain } from "./branchWay";
import { between, type BigFiles, gitDirOf } from "./workState";

const heals = new Map<string, Promise<void>>(), writing = new Map<string, Promise<void>>(), again = new Set<string>();
/** A repair that is writing the main folder's files now. One that only looks at them does not hold up a move of branches: it
 *  writes nothing while the move goes on, and looks once more after it. */
export const lfsWriting = (repo: string) => writing.get(projectKey(repo));
export const lfsChecked = new Set<string>(); // projects whose main folder was checked when a tab opened it

/** The big files branch `to` has over `from`. here: those whose content is on this computer (the blob git has -> its file);
 *  lack: how many are not and may be had. */
export async function bigFiles(repo: string, from: string, to: string): Promise<{ here: BigFiles; lack: number }> {
  const here: BigFiles = new Map(), none = { here, lack: 0 };
  const [has, differ] = await Promise.all([G.git(repo, ["grep", "-q", "filter=lfs", to, "--", ":(glob)**/.gitattributes"]), between(repo, from, to)]);
  if (has.code !== 0) return none;
  const blobs = [...new Set(differ.flatMap((c) => (c.now && c.now.mode !== "160000" ? [c.now.sha] : [])))];
  if (!blobs.length) return none;
  const small = (await G.gitOk(repo, ["cat-file", "--batch-check=%(objectname) %(objectsize)"], undefined, blobs.join("\n") + "\n"))
    .split(/\r?\n/).map((l) => l.split(" ")).filter((l) => Number(l[1]) > 0 && Number(l[1]) < 1024).map((l) => l[0]);
  if (!small.length) return none;
  const store = path.join(commonOf(await gitDirOf(repo)), "lfs", "objects");
  let lack = 0;
  for (const m of (await G.gitOk(repo, ["cat-file", "--batch"], undefined, small.join("\n") + "\n"))
    .matchAll(/^([0-9a-f]{40,64}) blob \d+\nversion https:\/\/git-lfs\.github\.com\/spec\/v1\r?\noid sha256:([0-9a-f]{64})\r?\nsize (\d+)\r?$/gm)) {
    const at = path.join(store, m[2].slice(0, 2), m[2].slice(2, 4), m[2]);
    let size = -1;
    try { size = fs.statSync(at).size; } catch { /* not here */ }
    if (size === Number(m[3])) here.set(m[1], at); else lack++;
  }
  return { here, lack: lack && (await G.hasOrigin(repo)) ? lack : 0 };
}
/** Their content comes to this computer before the main folder is touched: laid there without it they would be bare pointers.
 *  Not to be had now (no network): the move goes on, healLfs tells of them. */
export async function fetchLfs(repo: string, to: string, lack: number) {
  const r = await G.git(repo, ["lfs", "fetch", "origin", to], A.noPrompt);
  log(`lfs: ${lack} files of ${to.slice(0, 8)} were not here: ${r.code === 0 ? "fetched" : `not fetched: ${r.err.trim().slice(0, 300)}`}`);
}

/**
 * Safety net for the main folder after a jump (and when a tab first opens it): Git LFS files left there as bare
 * pointers (a git step that skipped smudge; git status shows them clean, the editor breaks) get their real content
 * (G.lfsRepair). Runs in the background, one per project. Pointers that stay
 * are logged and shown on the tab like a jump's problem.
 */
export function healLfs(repo: string, t?: Tab): Promise<void> {
  const key = projectKey(repo);
  const running = heals.get(key);
  if (running) { again.add(key); return running; }
  let over = () => {};
  const mayWrite = () => { if (wayToMain(repo)) { again.add(key); return false; } writing.set(key, new Promise((r) => { over = r; })); return true; };
  const look = async () => {
    while (wayToMain(repo)) await sleep(500);
    try {
      const r = await G.lfsRepair(repo, mayWrite, A.noPrompt);
      if (!r?.found) return;
      log(`lfs: ${r.found} LFS files were bare pointers in ${repo}; ${r.found - r.left.length} restored` +
        `${r.pulled ? " (git lfs pull)" : ""}${r.left.length ? `, still pointers: ${r.left.slice(0, 20).join(", ")}${r.left.length > 20 ? ` ... +${r.left.length - 20}` : ""}` : ""}`);
      if (r.left.length && t && tabs.has(t.id))
        win?.webContents.send("tab-jump", t.id, { message: tr("main.lfsPointers", { n: String(r.left.length) }), details: r.left.slice(0, 50).join("\n") });
    } catch (e) {
      log(`lfs: repair in ${repo} failed: ${e}`);
      if (t && tabs.has(t.id))
        win?.webContents.send("tab-jump", t.id, { message: tr("main.lfsRepairFailed"), details: e instanceof Error ? e.message : String(e) });
    } finally { writing.delete(key); over(); }
  };
  const job = (async () => { do { again.delete(key); await look(); if (again.has(key)) await sleep(1500); } while (again.has(key)); heals.delete(key); })();
  heals.set(key, job);
  return job;
}
