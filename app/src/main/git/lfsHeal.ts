// Git LFS files left in a main folder as bare pointers get their real content back.
import { win } from "../core/appState";
import { projectKey } from "../core/folders";
import { log } from "../core/log";
import { tr } from "../core/strings";
import * as A from "../projects/accounts";
import { type Tab, tabs } from "../tabs/tabs";
import * as G from "./git";

export const lfsHeals = new Map<string, Promise<void>>();
export const lfsChecked = new Set<string>(); // projects whose main folder was checked when a tab opened it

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
