// The projects list (projects.json): reading it safely, saving, a project's skin and review instructions.
import { app, ipcMain } from "electron";
import * as fs from "fs";
import * as path from "path";
import { projectKey } from "../core/folders";
import { log } from "../core/log";
import { keepCopy, newest, writeSafe } from "../core/safeFile";
import { saveSettings } from "../core/settings";
import * as G from "../git/git";
import { isTabFolder } from "../tabs/tabFolders";

// account: for pull requests; reviewInstructions: added to a review tab's prompt (what else to assess, impact rows)
export interface Project { id: string; name: string; path: string; account?: string; skin?: string; reviewInstructions?: string }

const projectsFile = () => path.join(app.getPath("userData"), "projects.json");

function readProjects(file: string): Project[] | undefined {
  try { const v = JSON.parse(fs.readFileSync(file, "utf8").replace(/^\uFEFF/, "")); return Array.isArray(v) ? (v as Project[]) : undefined; }
  catch { return undefined; }
}

/** The last list read or saved well in this run. */
let projectsGood: Project[] | undefined;
let projectsBrokenKept = false;
let projectsLastLog = "";
/** The last loadProjects got the file itself (or there is none yet), not a stand-in list. */
let projectsReadOk = true;

/**
 * The projects list. A file held for a moment (antivirus, backup) is read again; a missing, empty or broken file
 * answers with the last good list (this run, else the .bak of the last save) - never with "no projects", which the
 * next save would write over the real list.
 */
export function loadProjects(): Project[] {
  const file = projectsFile();
  for (let i = 0; i < 3; i++) {
    const list = readProjects(newest(file));
    if (list) { projectsReadOk = true; return (projectsGood = list); }
    if (!fs.existsSync(file)) break;
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 40);
  }
  const back = projectsGood ?? readProjects(`${file}.bak`);
  // Safe to write over: no file, an empty one, or a broken one whose copy is kept. One that can't be read at all is
  // held by someone (antivirus, backup) - left alone, the stand-in list is only shown.
  let safe = true;
  if (fs.existsSync(file)) {
    let raw: string | undefined;
    try { raw = fs.readFileSync(file, "utf8"); } catch { safe = false; }
    if (raw?.trim() && !projectsBrokenKept) {
      try { fs.writeFileSync(`${file}.broken-${Date.now()}`, raw); projectsBrokenKept = true; } catch { safe = false; }
    }
    const msg = `projects.json ${raw === undefined ? "held" : raw.trim() ? "broken" : "empty"}; ${back ? `${back.length} projects from the last good list` : "no good list"}`;
    if (msg !== projectsLastLog) log((projectsLastLog = msg));
  }
  projectsReadOk = safe;
  return back ?? [];
}

export function saveProjects(list: Project[]) {
  const file = projectsFile();
  fs.mkdirSync(path.dirname(file), { recursive: true });
  if (readProjects(file)?.length) keepCopy(file); // the previous good list
  writeSafe(file, JSON.stringify(list, null, 2));
  projectsGood = list;
}

/** A folder with a tab is in the projects list: tabs opened as a plain folder or kept from older versions were not. */
export function ensureProject(dir: string) {
  try {
    if (!fs.existsSync(path.join(dir, ".git"))) return;
    if (isTabFolder(dir)) return; // a tab's own folder with its versions, not a project
    const list = loadProjects();
    // Not read this time: adding to a stand-in could write over the real list - next tab will try again.
    if (!projectsReadOk || list.some((p) => projectKey(p.path) === projectKey(dir))) return;
    saveProjects([...list, { id: `p${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`, name: path.basename(dir), path: path.resolve(dir) }]);
    log(`project added from an open tab: ${dir}`);
  } catch (e) { log(`project from a tab ${dir}: ${e}`); }
}

/** A project's name as Focus lists it. */
export const projectName = (repo: string) => loadProjects().find((p) => projectKey(p.path) === projectKey(repo))?.name ?? path.basename(repo);

/** Skin of the project the folder belongs to ("" = default). */
export function skinOf(repo: string | undefined): string {
  if (!repo) return "";
  return loadProjects().find((p) => projectKey(p.path) === projectKey(repo))?.skin ?? "";
}

export function registerProjectsIpc() {
  // Review instructions of a project (projects window): kept in projects.json, never in the project folder.
  ipcMain.handle("project-set-review", (_e, projectId: string, text: string) => {
    const v = String(text ?? "").trim().slice(0, 4000);
    saveProjects(loadProjects().map((p) => (p.id === projectId ? { ...p, reviewInstructions: v || undefined } : p)));
  });
  ipcMain.handle("project-set-skin", (_e, projectId: string, skin: string | null) => {
    saveProjects(loadProjects().map((p) => (p.id === projectId ? { ...p, skin: skin || undefined } : p)));
    // Open tabs keep their own skins; the next new tab takes this one.
    saveSettings({ lastSkin: skin || "" });
    return {};
  });
  ipcMain.handle("projects-list", () => loadProjects());
  ipcMain.handle("projects-remove", (_e, id: string) => {
    const list = loadProjects().filter((p) => p.id !== id);
    saveProjects(list);
    return list;
  });
  ipcMain.handle("branches", async (_e, repo: string) => {
    try {
      const b = await G.listBranches(repo);
      return { ...b, default: await G.defaultBranch(repo), parent: await G.parentRef(repo) };
    } catch (e) { return { local: [], remote: [], error: String(e) }; }
  });
}
