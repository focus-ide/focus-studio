// Earlier tabs: every tab's own folder stays on disk and can be opened again, renamed, moved, deleted.
import { dialog, ipcMain, shell } from "electron";
import * as fs from "fs";
import * as path from "path";
import { pathToFileURL } from "url";
import { duoReadState, type DuoState, duoStateFile } from "../chat/chatState";
import { win } from "../core/appState";
import { inFolder, projectKey } from "../core/folders";
import { log } from "../core/log";
import { writeSafe } from "../core/safeFile";
import { tr } from "../core/strings";
import { dropCopyData } from "../git/branchCopies";
import * as G from "../git/git";
import { defaultParent } from "../projects/newProject";
import { duoOwn, duoPlaces, homeDirs, homesRoot, isDuoDir, saveDuoPlaces } from "./tabFolders";
import { duoSetTitle, duoTitleOf } from "./tabTitle";
import { tabs } from "./tabs";

/** A tab's folder as the window lists it. at: when it was last worked on (its state's last save); cover: its picture
 *  (.duo/cover.jpg) as a file URL; size: the folder's bytes when known (duoProjectSize computes it); moved: it lives
 *  outside Focus's own folder of tabs (Move to my projects). */
interface DuoProject { dir: string; title: string; at: number; cover?: string; size?: number; open: boolean; moved: boolean }

/** The tab open on this folder, if any. */
export const duoTabOf = (dir: string) => [...tabs.values()].find((t) => projectKey(t.home) === projectKey(dir));
/** Some tab works in this folder (its own, or its tools look into it): it can't move or go now. */
const tabInDir = (dir: string) => [...tabs.values()].some((t) => inFolder(dir, t.home) || inFolder(dir, t.project));
/** A folder is a tab's Focus knows: in its folder of tabs or a moved one. */
export const isDuoProject = (dir: string) => isDuoDir(dir) &&
  (projectKey(path.dirname(path.resolve(dir))) === projectKey(homesRoot()) || duoPlaces().some((p) => projectKey(p) === projectKey(dir)));

/** The tabs to open again, newest first. One opened and left without a word and without files is not listed (nothing to
 *  continue). */
function duoProjects(): DuoProject[] {
  const out: DuoProject[] = [];
  for (const { dir, moved } of homeDirs()) {
    let at = 0;
    try { at = fs.statSync(duoStateFile(dir)).mtimeMs; } catch { continue; }
    const st = duoReadState(dir);
    if (!st || homeEmpty(dir, st)) continue;
    let cover: string | undefined;
    try { const f = path.join(duoOwn(dir), "cover.jpg"); cover = `${pathToFileURL(f).href}?v=${Math.round(fs.statSync(f).mtimeMs)}`; }
    catch { /* no cover yet */ }
    const sz = duoSizes.get(projectKey(dir));
    out.push({ dir, title: st.title || duoTitleOf(st.msgs.find((m) => m.from === "user")?.text ?? "") || st.place?.branch || path.basename(dir), at,
      cover, size: sz && Date.now() - sz.at < DUO_SIZE_TTL ? sz.bytes : undefined, open: !!duoTabOf(dir), moved });
  }
  return out.sort((a, b) => b.at - a.at);
}
/** Nothing was ever said or made in this tab's folder: no word in the chat, no name, no files, no board. */
export function homeEmpty(dir: string, st: DuoState): boolean {
  if (st.msgs.some((m) => m.from !== "focus") || st.title) return false;
  try { return !fs.readdirSync(dir).some((n) => !/^\.(duo|git|gitignore)$/.test(n)) && !fs.readdirSync(duoOwn(dir)).some((n) => /^board/.test(n)); }
  catch { return false; } // unreadable: not known to be empty
}
/** Branch copies inside a tab's folder: git's linked worktrees (a .git file). */
export function copiesIn(dir: string): string[] {
  try {
    return fs.readdirSync(dir, { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => path.join(dir, e.name))
      .filter((d) => { try { return fs.statSync(path.join(d, ".git")).isFile(); } catch { return false; } });
  } catch { return []; }
}

/** Folder sizes of the tabs, computed in the background and kept a while (a folder may hold node_modules). */
const DUO_SIZE_TTL = 10 * 60_000;
const duoSizes = new Map<string, { bytes: number; at: number }>();
const duoSizing = new Map<string, Promise<number>>();
async function dirBytes(dir: string): Promise<number> {
  let sum = 0;
  const stack = [dir];
  while (stack.length) {
    const d = stack.pop()!;
    let list: fs.Dirent[] = [];
    try { list = await fs.promises.readdir(d, { withFileTypes: true }); } catch { continue; }
    for (const e of list) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) stack.push(p);
      else if (e.isFile()) { try { sum += (await fs.promises.stat(p)).size; } catch { /* gone meanwhile */ } }
    }
  }
  return sum;
}
function duoProjectSize(dir: string): Promise<number> {
  const k = projectKey(dir), sz = duoSizes.get(k);
  if (sz && Date.now() - sz.at < DUO_SIZE_TTL) return Promise.resolve(sz.bytes);
  let job = duoSizing.get(k);
  if (!job) {
    job = dirBytes(dir).then((bytes) => { duoSizes.set(k, { bytes, at: Date.now() }); return bytes; })
      .finally(() => duoSizing.delete(k));
    duoSizing.set(k, job);
  }
  return job;
}

/** Rename = the tab's title (it shows it when open). */
function duoProjectRename(dir: string, title: string): string | undefined {
  const v = title.replace(/\s+/g, " ").trim().slice(0, 60);
  if (!v) return undefined;
  if (!isDuoProject(dir)) return tr("duo.projGone");
  const t = duoTabOf(dir);
  if (t) { duoSetTitle(t.id, v); return undefined; }
  const st = duoReadState(dir);
  if (!st) return tr("duo.projGone");
  st.title = v;
  try { writeSafe(duoStateFile(dir), JSON.stringify(st)); return undefined; }
  catch (e) { return String(e instanceof Error ? e.message : e); }
}

/** The paths a tab keeps (chat images, clips, the result's page, a branch's copy) follow its folder to the new place. */
function duoRebase(v: unknown, from: string, to: string): unknown {
  if (typeof v === "string") {
    if (v.length > 1000 || /[\r\n]/.test(v) || !path.isAbsolute(v)) return v;
    const k = projectKey(v), f = projectKey(from);
    return k === f ? to : k.startsWith(f + path.sep) ? to + path.resolve(v).slice(path.resolve(from).length) : v;
  }
  if (Array.isArray(v)) return v.map((x) => duoRebase(x, from, to));
  if (v && typeof v === "object") // messages' own words stay as written
    return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, k === "text" || k === "title" ? x : duoRebase(x, from, to)]));
  return v;
}

/** A folder name for a moved tab: its title without characters a folder can't have. */
export const duoFolderName = (title: string, fallback: string) =>
  title.replace(/[<>:"/\\|?*\u0000-\u001f]/g, " ").replace(/\s+/g, " ").trim().replace(/[. ]+$/, "").slice(0, 60) || fallback;

/** Move to my projects: the folder goes to a place the user picks (by default where their projects are); the tab keeps
 *  working from there and stays in the list. Never while it is open. */
async function duoProjectMove(dir: string): Promise<{ dir?: string; error?: string }> {
  const from = path.resolve(dir);
  if (tabInDir(from)) return { error: tr("duo.projIsOpen") };
  if (!isDuoProject(from)) return { error: tr("duo.projGone") };
  const r = await dialog.showOpenDialog(win!, { title: tr("duo.moveTitle"), defaultPath: defaultParent(), properties: ["openDirectory", "createDirectory"] });
  const parent = r.canceled ? undefined : r.filePaths[0];
  if (!parent) return {};
  const pk = projectKey(parent), fk = projectKey(from);
  if (pk === fk || pk.startsWith(fk + path.sep)) return { error: tr("duo.moveInside") };
  if (pk === projectKey(path.dirname(from))) return { dir: from }; // already there
  const st = duoReadState(from);
  const base = path.join(path.resolve(parent), duoFolderName(st?.title ?? "", path.basename(from)));
  let to = base;
  for (let i = 2; fs.existsSync(to); i++) to = `${base} ${i}`;
  try { fs.renameSync(from, to); }
  catch (e) {
    if ((e as NodeJS.ErrnoException).code !== "EXDEV") return { error: tr("duo.moveFailed", { error: String(e instanceof Error ? e.message : e) }) };
    // another drive: copied whole first, the old folder goes only after the copy is complete
    try { await fs.promises.cp(from, to, { recursive: true, errorOnExist: true, force: false }); }
    catch (e2) {
      try { fs.rmSync(to, { recursive: true, force: true }); } catch { /* partial copy stays */ }
      return { error: tr("duo.moveFailed", { error: String(e2 instanceof Error ? e2.message : e2) }) };
    }
    try { fs.rmSync(from, { recursive: true, force: true, maxRetries: 3, retryDelay: 300 }); }
    catch (e3) { log(`duo move: the old folder stays: ${e3}`); }
  }
  // the chat's images and clips, the result's page: kept as full paths, they follow the folder
  const moved = duoReadState(to);
  if (moved) try { writeSafe(duoStateFile(to), JSON.stringify(duoRebase(moved, from, to))); } catch (e) { log(`duo move: state: ${e}`); }
  for (const d of copiesIn(to)) await G.git(d, ["worktree", "repair"]).catch((e) => log(`move: ${d}: ${e}`)); // git finds the branches' copies again
  const inRoot = projectKey(path.dirname(to)) === projectKey(homesRoot());
  saveDuoPlaces([...duoPlaces().filter((p) => projectKey(p) !== fk), ...(inRoot ? [] : [to])]);
  const sz = duoSizes.get(fk);
  if (sz) { duoSizes.delete(fk); duoSizes.set(projectKey(to), sz); }
  dropCopyData(from); // the code index of the old place
  log(`duo moved: ${from} -> ${to}`);
  return { dir: to };
}

/** Delete: the folder goes to the Recycle Bin (the window asked first). Never while its tab is open. */
async function duoProjectDelete(dir: string): Promise<{ error?: string }> {
  const d = path.resolve(dir);
  if (tabInDir(d)) return { error: tr("duo.projIsOpen") };
  if (!isDuoProject(d)) return { error: tr("duo.projGone") };
  try { await shell.trashItem(d); }
  catch (e) { return { error: tr("duo.deleteFailed", { error: String(e instanceof Error ? e.message : e) }) }; }
  saveDuoPlaces(duoPlaces().filter((p) => projectKey(p) !== projectKey(d)));
  duoSizes.delete(projectKey(d));
  dropCopyData(d);
  log(`duo deleted (to the Recycle Bin): ${d}`);
  return {};
}

export function registerEarlierTabsIpc() {
  // earlier tabs (the projects window): the list, folder sizes, rename, the folder, move, delete
  ipcMain.handle("duo-projects", () => duoProjects());
  ipcMain.handle("duo-project-size", (_e, dir: string) => duoProjectSize(String(dir)).catch(() => -1));
  ipcMain.handle("duo-project-rename", (_e, dir: string, title: string) => duoProjectRename(String(dir), String(title ?? "")));
  ipcMain.handle("duo-project-reveal", async (_e, dir: string) => { if (isDuoProject(String(dir))) await shell.openPath(String(dir)); });
  ipcMain.handle("duo-project-move", (_e, dir: string) => duoProjectMove(String(dir)));
  ipcMain.handle("duo-project-delete", (_e, dir: string) => duoProjectDelete(String(dir)));
}
