// An AI's tool that changes files waits while the folders of its project change hands: its hook asks here before the tool begins.
import { inFolder, projectKey } from "../core/folders";
import { sleep } from "../core/processes";
import type { Member } from "../tabs/tabs";
import { wayToMain } from "./branchWay";
import * as G from "./git";
import { moving } from "./repoLock";

const WRITES = /^(Edit|Write|MultiEdit|NotebookEdit|Bash|PowerShell|write_file|edit_file|run_command)$/;
const WAIT_MS = 45_000; // (the hook itself is given 55 s)

/** Undefined: go on. Else why the tool is not let begin: what it was called for may lie elsewhere now. file: the one it is to
 *  change, whole path; a command names none. */
export async function holdWrite(m: Member, tool: string, file?: string): Promise<string | undefined> {
  const t = m.tab, repo = t.repo;
  if (!repo || !WRITES.test(tool) || !moving.has(projectKey(repo))) return undefined;
  if (t.thin && wayToMain(repo)?.tab !== t.id) return undefined; // another branch's copy: nothing changes there
  if (file && !inFolder(repo, file) && !inFolder(t.project, file)) return undefined; // the tab's own folder, somewhere else
  const place = async () => `${projectKey(t.project)}|${await G.currentBranch(t.project)}`, was = await place();
  for (const end = Date.now() + WAIT_MS; moving.has(projectKey(repo)); await sleep(100))
    if (Date.now() > end) return "Not done: a branch is being switched in this project and it is not over yet. Nothing was written or run. Try once more a little later.";
  if ((await place()) === was) return undefined;
  return `Not done: a branch was being switched in this project at that moment, and this tab's folder is another one now: ${t.project}` +
    `${t.branch ? ` (branch '${t.branch}')` : ""}. Nothing was written or run. If it is still needed, do it again there, by the new path.`;
}
