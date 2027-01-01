// An AI's tool that changes files waits while the folders of its project change hands: its hook asks here before the tool begins.
// One begun by an AI that has not heard yet of a move of its tab is not let through: what it means lies elsewhere now.
import { inFolder, projectKey } from "../core/folders";
import { sleep } from "../core/processes";
import type { Member, Tab } from "../tabs/tabs";
import { wayToMain } from "./branchWay";
import * as G from "./git";
import { moving } from "./repoLock";

const WRITES = /^(Edit|Write|MultiEdit|NotebookEdit|Bash|PowerShell|write_file|edit_file|run_command)$/;
const WAIT_MS = 45_000; // (the hook itself is given 55 s)
const STEP_MS = 1000;
/** Of the same answer as the call just refused: such calls come one right after the end of another. What the AI writes after it
 *  has read the refusal takes longer. (n: whatever it is, it does not go on for ever.) */
const sameStep = (m: Member, agent: string, came: number) => m.refused?.agent === agent && m.refused.n < 100 &&
  came - Math.max(m.refused.at, agent ? 0 : m.toolAt ?? 0) < STEP_MS;

/** The words of a command name that folder or something in it, in any of the ways the shells write a path. */
function names(text: string, dir: string): boolean {
  const plain = (s: string) => s.toLowerCase().replace(/[\\/]+/g, "/"), d = plain(dir).replace(/\/$/, ""), t = plain(text);
  return [d, ...(/^[a-z]:/.test(d) ? [`/${d[0]}${d.slice(2)}`] : [])].some((w) => { // (D:/x and /d/x)
    for (let i = t.indexOf(w); i >= 0; i = t.indexOf(w, i + 1)) if (!/[\w.-]/.test(t[i + w.length] ?? "")) return true;
    return false;
  });
}
/** Whether a call goes to the project's main folder. command: its text, with the folder it runs in. */
export const toMain = (t: Tab, file?: string, command?: string) => !!t.repo && (file ? inFolder(t.repo, file) : !!command && names(command, t.repo));

/** Where the project of the run lies in which this AI takes part, in words for it, when that is not the main folder (any more). */
export function runLies(m: Member): string | undefined {
  const w = m.worker, lost = w?.lost?.(), dir = w?.dirs?.()[0];
  if (lost) return `The project of your run is out of reach now, touch none of its files and do not go by what lies there: ${lost}`;
  return dir && m.tab.repo && projectKey(dir) !== projectKey(m.tab.repo) ? `The project of your run lies in ${dir} now: read and work there.` : undefined;
}

/** Undefined: go on. Else why the tool is not let begin. file: the one it is to change, whole path; a command names none.
 *  agent: the helper whose call it is. */
export async function holdWrite(m: Member, tool: string, file?: string, agent = "", command?: string): Promise<string | undefined> {
  const t = m.tab, repo = t.repo, came = Date.now();
  if (m.refused?.agent === agent && !sameStep(m, agent, came)) m.refused = undefined; // any tool of the next answer: it has read it
  if (!repo || !WRITES.test(tool)) return undefined;
  const inMain = toMain(t, file, command), key = projectKey(repo);
  if (file && !inMain && !inFolder(t.project, file) && !(t.formerly && inFolder(t.formerly, file))) return undefined; // the tab's own folder, somewhere else
  const unheard = () => (m.knows.get(agent) ?? m.knows.get("") ?? 0) !== (t.moves ?? 0);
  const waits = moving.has(key) && (!t.thin || inMain || unheard() || wayToMain(repo)?.tab === t.id); // (in another branch's copy nothing changes)
  if (waits) for (const end = Date.now() + WAIT_MS; moving.has(key); await sleep(100))
    if (Date.now() > end) return "Not done: a branch is being switched in this project and it is not over yet. Nothing was written or run. Try once more a little later.";
  const same = sameStep(m, agent, came);
  if (same || unheard()) {
    m.refused = { agent, at: Date.now(), n: same ? m.refused!.n + 1 : 1 };
    m.knows.set(agent, t.moves ?? 0);
    const run = runLies(m), said = "Nothing was written or run.";
    if (run) return `Not done: a branch was switched in this project. ${said} ${run}`;
    if (!t.branch && !t.thin) return `Not done: the project's main folder (${repo}) was switched to another branch, it is on '${(await G.currentBranch(repo)) ?? "no branch"}' now: ` +
      `other files lie there. ${said} If it is still needed, and not for the branch that was there, do it again.`;
    return `Not done: a branch was switched in this project, and this tab's folder is another one now: ${t.project}` +
      `${t.branch ? ` (branch '${t.branch}')` : ""}. ${said} If it is still needed, do it again there, by the new path.`;
  }
  if (waits && inMain && t.thin) return "Not done: a branch was being switched in the project's main folder at that moment, it is on " +
    `'${(await G.currentBranch(repo)) ?? "no branch"}' now. Nothing was written or run. This tab's own folder is ${t.project}.`;
  return undefined;
}
