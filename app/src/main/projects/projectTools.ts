// Projects by an AI's word: focus_projects, use_project, add_project.
import { ipcMain } from "electron";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { projectKey } from "../core/folders";
import { log } from "../core/log";
import { home } from "../core/processes";
import { tr } from "../core/strings";
import { folderElsewhere } from "../git/branchCopies";
import * as G from "../git/git";
import type { MoveAnswer } from "../git/jump";
import { openBranch } from "../git/openBranch";
import { leftWord, placeAnswer, placeFields, setPlace, settled, tellMoved } from "../tabs/tabPlace";
import { TAB_GONE, tabs } from "../tabs/tabs";
import * as A from "./accounts";
import { addProject } from "./newProject";
import { setProjectAccount } from "./projectAccounts";
import { loadProjects, type Project } from "./projects";

/** focus_projects: the projects Focus knows, so an AI can match what the user names; the open tabs as they really are
 *  (this tab too; a tab whose folder was switched to another branch outside Focus says so). */
async function focusProjects(id: string): Promise<string> {
  const x = tabs.get(id);
  const list = loadProjects().filter((p) => fs.existsSync(p.path));
  if (!list.length)
    return "Focus has no projects yet. A git repository on disk becomes one with add_project(path); to clone, clone it " +
      "with git into a folder the user agrees to, then add_project.";
  const lines = await Promise.all(list.map(async (p) => {
    let main = "";
    try { main = await G.defaultBranch(p.path); } catch { /* not readable now */ }
    const open = await Promise.all([...tabs.values()].filter((t) => t.repo && projectKey(t.repo) === projectKey(p.path)).map(async (t) => {
      const at = await folderElsewhere(t);
      const what = t.branch ? t.branch + (at === undefined ? "" : ` (its folder ${t.project} is now on ${at || "detached HEAD"}, switched outside Focus)`)
        : t.review ? `review of ${t.reviewBranch}` : "its main folder";
      return what + (t.id === id ? " - this tab" : "");
    }));
    return `- ${p.name}: ${p.path}${main ? `, main branch ${main}` : ""}${open.length ? `; open in tabs: ${[...new Set(open)].join(", ")}` : ""}`;
  }));
  return `Focus projects:\n${lines.join("\n")}\nOpen one in this tab with use_project(project, branch?)` +
    `${x?.repo ? "; another branch of this tab's project: open_branch(branch)" : ""}.`;
}

/** The project the user named: by name or folder, then by part of them; several or none - a sentence for Claude. */
function findProject(name: string): Project | string {
  const q = name.trim(), lc = q.toLowerCase();
  const list = loadProjects().filter((p) => fs.existsSync(p.path));
  if (!q) return "use_project needs the project: its name or folder from focus_projects.";
  let hit = list.filter((p) => p.name.toLowerCase() === lc || p.path.toLowerCase() === lc || path.basename(p.path).toLowerCase() === lc);
  if (!hit.length) hit = list.filter((p) => p.name.toLowerCase().includes(lc) || p.path.toLowerCase().includes(lc));
  if (hit.length === 1) return hit[0];
  const show = (l: Project[]) => l.map((p) => `${p.name} (${p.path})`).join("; ");
  return hit.length ? `"${q}" fits several projects: ${show(hit)}. Ask the user which one.`
    : `No Focus project "${q}". Projects: ${show(list) || "none"}. A git repository on disk becomes a project with add_project(path).`;
}

/** use_project: the tab's tools look at the project (its main folder) or straight at a branch of it; the AIs work on. */
async function useProject(id: string, name: string, branch?: string, create = false, base?: string, by?: string): Promise<MoveAnswer> {
  const x = tabs.get(id);
  if (!x) return { text: TAB_GONE };
  await settled(x);
  const p = findProject(name);
  if (typeof p === "string") return { text: p };
  const repo = path.resolve(p.path);
  if (!(await G.isRepo(repo))) return { text: `The folder of project ${p.name} (${repo}) is not a git repository any more.` };
  if (branch?.trim()) return openBranch(id, branch, create, base, false, by, repo);
  if (x.repo && !x.branch && !x.review && projectKey(x.repo) === projectKey(repo)) return { text: `This tab is in ${p.name} already: ${repo}.` };
  const was = placeFields(x);
  await setPlace(x, { project: repo, repo, thin: false });
  tellMoved(x, tr("main.nowProject", { project: p.name, path: repo }), by);
  return { text: `${placeAnswer(x)}${leftWord(was)} Its main folder is on branch '${(await G.currentBranch(repo)) ?? "detached HEAD"}': ` +
    "before you change files there, open a branch for the work (open_branch), unless the user wants it done right there." };
}

/** add_project: a git repository on disk joins Focus's projects (as "Add from disk" in Settings -> Projects). */
async function addProjectAt(id: string, dir: string): Promise<string> {
  const raw = dir.trim().replace(/^["']|["']$/g, "");
  if (!raw) return "add_project needs the folder of a git repository.";
  const d = path.resolve(tabs.get(id)?.home ?? home, raw.replace(/^~(?=$|[\\/])/, os.homedir()));
  if (!fs.existsSync(d)) return `No folder ${d}.`;
  if (!(await G.isRepo(d))) return `${d} is not a git repository: Focus projects are git repositories (clone or init one first, with the user's yes).`;
  const known = loadProjects().find((p) => projectKey(p.path) === projectKey(d));
  if (known) return `Already a Focus project: ${known.name} (${known.path}). Open it in this tab with use_project.`;
  const found = await A.detectAccount(d);
  const p = addProject(d);
  const err = found.account ? await setProjectAccount(d, found.account.id) : undefined;
  log(`add project (AI) [${id}]: ${d}`);
  return `Added to Focus projects: ${p.name} (${p.path})` +
    (found.account ? `, account "${found.account.label}"${err ? ` (not applied: ${err})` : ""}` : "; no Focus account fits its origin yet (pull requests need one: Settings, Accounts)") +
    ". Open it in this tab with use_project.";
}

export function registerProjectToolsIpc() {
  ipcMain.handle("focus-projects", (_e, id: string) => focusProjects(String(id)));
  ipcMain.handle("use-project", (_e, id: string, name: string, branch?: string, create?: boolean, base?: string, by?: string) =>
    useProject(String(id), String(name ?? ""), branch ? String(branch) : undefined, create === true, base ? String(base) : undefined, by ? String(by) : undefined));
  ipcMain.handle("add-project-at", (_e, id: string, dir: string) => addProjectAt(String(id), String(dir ?? "")));
}
