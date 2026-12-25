// Git LFS files left in a main folder as bare pointers get their real content back.
import { win } from "../core/appState";
import { projectKey } from "../core/folders";
import { log } from "../core/log";
import { tr } from "../core/strings";
import * as A from "../projects/accounts";
import { type Tab, tabs } from "../tabs/tabs";
import * as fs from "fs";
import * as path from "path";
import * as G from "./git";
import { between } from "./workState";

export const lfsHeals = new Map<string, Promise<void>>();
export const lfsChecked = new Set<string>(); // projects whose main folder was checked when a tab opened it

/** The content of the big files branch `to` has over `from` comes to this computer before the main folder is touched: laid
 *  there without it they would be bare pointers. Not to be had now (no network): the move goes on, healLfs tells of them. */
export async function fetchLfs(repo: string, from: string, to: string) {
  if ((await G.git(repo, ["grep", "-q", "filter=lfs", to, "--", ":(glob)**/.gitattributes"])).code !== 0) return;
  const blobs = (await between(repo, from, to)).flatMap((c) => (c.now && c.now.mode !== "160000" ? [c.now.sha] : []));
  if (!blobs.length) return;
  const small = (await G.gitOk(repo, ["cat-file", "--batch-check=%(objectname) %(objectsize)"], undefined, blobs.join("\n") + "\n"))
    .split(/\r?\n/).map((l) => l.split(" ")).filter((l) => Number(l[1]) > 0 && Number(l[1]) < 1024).map((l) => l[0]);
  if (!small.length) return;
  const oids = [...(await G.gitOk(repo, ["cat-file", "--batch"], undefined, small.join("\n") + "\n"))
    .matchAll(/^version https:\/\/git-lfs\.github\.com\/spec\/v1\r?\noid sha256:([0-9a-f]{64})/gm)].map((m) => m[1]);
  const store = path.join(path.resolve(repo, (await G.gitOk(repo, ["rev-parse", "--git-common-dir"])).trim()), "lfs", "objects");
  const missing = oids.filter((o) => !fs.existsSync(path.join(store, o.slice(0, 2), o.slice(2, 4), o)));
  if (!missing.length || !(await G.hasOrigin(repo))) return;
  const r = await G.git(repo, ["lfs", "fetch", "origin", to], A.noPrompt);
  log(`lfs: ${missing.length} files of ${to.slice(0, 8)} were not here: ${r.code === 0 ? "fetched" : `not fetched: ${r.err.trim().slice(0, 300)}`}`);
}

/**
 * Safety net for the main folder after a jump (and when a tab first opens it): Git LFS files left there as bare
 * pointers (a git step that skipped smudge; git status shows them clean, the editor breaks) get their real content
 * (G.lfsRepair). Runs in the background, one per project; a jump of that project waits for it. Pointers that stay
 * are logged and shown on the tab like a jump's problem.
 */
export function healLfs(repo: string, t?: Tab): Promise<void> {
  const key = projectKey(repo);
  const running = lfsHeals.get(key);
  if (running) return running;
  const job = (async () => {
    try {
      const r = await G.lfsRepair(repo, A.noPrompt);
      if (!r?.found) return;
      log(`lfs: ${r.found} LFS files were bare pointers in ${repo}; ${r.found - r.left.length} restored` +
        `${r.pulled ? " (git lfs pull)" : ""}${r.left.length ? `, still pointers: ${r.left.slice(0, 20).join(", ")}${r.left.length > 20 ? ` ... +${r.left.length - 20}` : ""}` : ""}`);
      if (r.left.length && t && tabs.has(t.id))
        win?.webContents.send("tab-jump", t.id, "", { message: tr("main.lfsPointers", { n: String(r.left.length) }), details: r.left.slice(0, 50).join("\n") });
    } catch (e) {
      log(`lfs: repair in ${repo} failed: ${e}`);
      if (t && tabs.has(t.id))
        win?.webContents.send("tab-jump", t.id, "", { message: tr("main.lfsRepairFailed"), details: e instanceof Error ? e.message : String(e) });
    } finally { lfsHeals.delete(key); }
  })();
  lfsHeals.set(key, job);
  return job;
}
