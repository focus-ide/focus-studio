// Earlier tabs: every tab's own folder stays on disk and can be opened again, renamed, moved, deleted.
import { dialog, ipcMain, shell } from "electron";
import * as fs from "fs";
import * as path from "path";
import { pathToFileURL } from "url";
import { readTabState, type TabState, tabStateFile } from "../chat/chatState";
import { win } from "../core/appState";
import { inFolder, manyNamed, projectKey } from "../core/folders";
import { log } from "../core/log";
import { writeSafe } from "../core/safeFile";
import { tr } from "../core/strings";
import { ownPlugins } from "../flow/places";
import { unfinishedRuns } from "../flow/runsAlong";
import { dropCopyData } from "../git/branchCopies";
import * as G from "../git/git";
import { defaultParent } from "../projects/newProject";
import { copiesIn } from "./copiesIn";
import { tabDataDir, movedFolders, homeDirs, homesRoot, isTabFolder, saveMovedFolders } from "./tabFolders";
import { nameOf, setTabTitle, titleOf } from "./tabTitle";
import { tabs } from "./tabs";
import { teamMoved } from "./teams";
import { copiesWithWork, copyToKeep, forgetCopies, forgetGiven, projectsOf } from "./tidyCopy";
import { backFromAside, Held, toBin } from "./toBin";

/** A tab's folder as the window lists it. at: when it was last worked on (its state's last save); cover: its picture
 *  (.duo/cover.jpg) as a file URL; size: the folder's bytes when known (earlierTabSize computes it); moved: it lives
 *  outside Focus's own folder of tabs (Move to my projects). */
interface EarlierTab { dir: string; title: string; at: number; cover?: string; size?: number; open: boolean; moved: boolean }

/** The tab open on this folder, if any. */
export const tabOfFolder = (dir: string) => [...tabs.values()].find((t) => projectKey(t.home) === projectKey(dir));
/** What the tab of this folder is called: as it stands on the tab; a closed one without any name by its folder. */
export function titleAt(dir: string, st = readTabState(dir)): string { const t = tabOfFolder(dir); return t ? titleOf(t) : nameOf(st) || path.basename(dir); }
/** Some tab works in this folder (its own, or its tools look into it): it can't move or go now. */
const tabInDir = (dir: string) => [...tabs.values()].some((t) => inFolder(dir, t.home) || inFolder(dir, t.project));
/** Folders that are on their way to another place, where from and where to. */
const moves = new Set<string>();
/** This folder is being moved: no tab opens in it, for what its AIs wrote there would be left behind. */
export const onTheMove = (dir: string) => [...moves].some((m) => inFolder(m, dir));
/** Why the folder of a tab cannot move or go now; "": it can. */
const taken = (dir: string) => (onTheMove(dir) ? tr("earlier.moving") : tabInDir(dir) ? tr("earlier.isOpen") : "");
/** A folder is a tab's Focus knows: in its folder of tabs or a moved one. */
export const isEarlierTab = (dir: string) => isTabFolder(dir) &&
  (projectKey(path.dirname(path.resolve(dir))) === projectKey(homesRoot()) || movedFolders().some((p) => projectKey(p) === projectKey(dir)));

/** The tabs to open again, newest first. One opened and left without a word and without files is not listed (nothing to
 *  continue). */
function earlierTabs(): EarlierTab[] {
  const out: EarlierTab[] = [];
  for (const { dir, moved } of homeDirs()) {
    let at = 0;
    try { at = fs.statSync(tabStateFile(dir)).mtimeMs; } catch { continue; }
    const st = readTabState(dir);
    if (!st || homeEmpty(dir, st)) continue;
    let cover: string | undefined;
    try { const f = path.join(tabDataDir(dir), "cover.jpg"); cover = `${pathToFileURL(f).href}?v=${Math.round(fs.statSync(f).mtimeMs)}`; }
    catch { /* no cover yet */ }
    const sz = folderSizes.get(projectKey(dir));
    out.push({ dir, title: titleAt(dir, st), at,
      cover, size: sz && Date.now() - sz.at < SIZE_TTL ? sz.bytes : undefined, open: !!tabOfFolder(dir), moved });
  }
  return out.sort((a, b) => b.at - a.at);
}
/** Nothing was ever said or made in this tab's folder: no word in the chat, no name, no alarm, no files, no board. */
export function homeEmpty(dir: string, st: TabState): boolean {
  if (st.msgs.some((m) => m.from !== "focus") || st.title || st.alarms?.length) return false;
  try { return !fs.readdirSync(dir).some((n) => !/^\.(duo|git|gitignore)$/.test(n)) && !fs.readdirSync(tabDataDir(dir)).some((n) => /^board/.test(n)); }
  catch { return false; } // unreadable: not known to be empty
}

/** Folder sizes of the tabs, computed in the background and kept a while (a folder may hold node_modules). */
const SIZE_TTL = 10 * 60_000;
const folderSizes = new Map<string, { bytes: number; at: number }>();
const folderSizing = new Map<string, Promise<number>>();
/** skip(rel, name, path) leaves a folder out. */
/** (A file with several names counts once.) */
export async function dirBytes(dir: string, skip?: (rel: string, name: string, abs: string) => boolean): Promise<number> {
  let sum = 0;
  const stack = [dir], seen = new Set<string>();
  while (stack.length) {
    const d = stack.pop()!;
    let list: fs.Dirent[] = [];
    try { list = await fs.promises.readdir(d, { withFileTypes: true }); } catch { continue; }
    for (const e of list) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) { if (!skip?.(path.relative(dir, p).split(path.sep).join("/"), e.name, p)) stack.push(p); }
      else if (e.isFile()) try {
        const st = await fs.promises.stat(p), id = await manyNamed(p, st);
        if (!id || !seen.has(id)) sum += st.size;
        if (id) seen.add(id);
      } catch { /* gone meanwhile */ }
    }
  }
  return sum;
}
function earlierTabSize(dir: string): Promise<number> {
  const k = projectKey(dir), sz = folderSizes.get(k);
  if (sz && Date.now() - sz.at < SIZE_TTL) return Promise.resolve(sz.bytes);
  let job = folderSizing.get(k);
  if (!job) {
    job = dirBytes(dir).then((bytes) => { folderSizes.set(k, { bytes, at: Date.now() }); return bytes; })
      .finally(() => folderSizing.delete(k));
    folderSizing.set(k, job);
  }
  return job;
}

/** Rename = the tab's title (it shows it when open). */
function renameEarlierTab(dir: string, title: string): string | undefined {
  const v = title.replace(/\s+/g, " ").trim().slice(0, 60);
  if (!v) return undefined;
  if (!isEarlierTab(dir)) return tr("earlier.gone");
  if (onTheMove(dir)) return tr("earlier.moving");
  const t = tabOfFolder(dir);
  if (t) { setTabTitle(t.id, v); return undefined; }
  const st = readTabState(dir);
  if (!st) return tr("earlier.gone");
  st.title = v;
  try { writeSafe(tabStateFile(dir), JSON.stringify(st)); return undefined; }
  catch (e) { return String(e instanceof Error ? e.message : e); }
}

/** The paths a tab keeps (chat images, clips, the result's page, a branch's copy) follow its folder to the new place. */
function rebasePaths(v: unknown, from: string, to: string): unknown {
  if (typeof v === "string") {
    if (v.length > 1000 || /[\r\n]/.test(v) || !path.isAbsolute(v)) return v;
    const k = projectKey(v), f = projectKey(from);
    return k === f ? to : k.startsWith(f + path.sep) ? to + path.resolve(v).slice(path.resolve(from).length) : v;
  }
  if (Array.isArray(v)) return v.map((x) => rebasePaths(x, from, to));
  if (v && typeof v === "object") // messages' own words stay as written
    return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, k === "text" || k === "title" ? x : rebasePaths(x, from, to)]));
  return v;
}

/** A folder name for a moved tab: its title without characters a folder can't have. */
export const folderNameFor = (title: string, fallback: string) =>
  title.replace(/[<>:"/\\|?*\u0000-\u001f]/g, " ").replace(/\s+/g, " ").trim().replace(/[. ]+$/, "").slice(0, 60) || fallback;

/** Move to my projects: the folder goes to a place the user picks (by default where their projects are); the tab keeps
 *  working from there and stays in the list. Never while it is open. */
async function moveEarlierTab(dir: string): Promise<{ dir?: string; error?: string }> {
  const from = path.resolve(dir), why = taken(from);
  if (why) return { error: why };
  if (!isEarlierTab(from)) return { error: tr("earlier.gone") };
  const r = await dialog.showOpenDialog(win!, { title: tr("earlier.moveTitle"), defaultPath: defaultParent(), properties: ["openDirectory", "createDirectory"] });
  const parent = r.canceled ? undefined : r.filePaths[0];
  if (!parent) return {};
  const since = taken(from); // (while the place was chosen)
  if (since) return { error: since };
  const pk = projectKey(parent), fk = projectKey(from);
  if (pk === fk || pk.startsWith(fk + path.sep)) return { error: tr("earlier.moveInside") };
  if (pk === projectKey(path.dirname(from))) return { dir: from }; // already there
  const base = path.join(path.resolve(parent), folderNameFor(titleAt(from), path.basename(from)));
  let to = base;
  for (let i = 2; fs.existsSync(to); i++) to = `${base} ${i}`;
  moves.add(from).add(to);
  try { return await carry(from, to); } finally { moves.delete(from); moves.delete(to); }
}
async function carry(from: string, to: string): Promise<{ dir?: string; error?: string }> {
  const fk = projectKey(from), drop = async () => { try { await fs.promises.rm(to, { recursive: true, force: true, maxRetries: 3, retryDelay: 300 }); } catch (e) { log(`a tab's folder does not move: its copy stays: ${to}: ${e}`); } };
  try { fs.renameSync(from, to); }
  catch (e) {
    if ((e as NodeJS.ErrnoException).code !== "EXDEV") return { error: tr("earlier.moveFailed", { error: String(e instanceof Error ? e.message : e) }) };
    // another drive: copied whole first, the old folder goes only after the copy is complete
    try { await fs.promises.cp(from, to, { recursive: true, errorOnExist: true, force: false }); }
    catch (e2) {
      await drop();
      return { error: tr("earlier.moveFailed", { error: String(e2 instanceof Error ? e2.message : e2) }) };
    }
    if (tabInDir(from)) { await drop(); return { error: tr("earlier.isOpen") }; } // (some tab looks there by now: what it has is the folder)
    try { await fs.promises.rm(from, { recursive: true, force: true, maxRetries: 3, retryDelay: 300 }); } // (rmSync leaves what is read-only)
    catch (e3) { log(`a tab's folder moves: the old folder stays: ${e3}`); }
  }
  // the chat's images and clips, the result's page: kept as full paths, they follow the folder
  const moved = readTabState(to);
  if (moved) try { writeSafe(tabStateFile(to), JSON.stringify(rebasePaths(moved, from, to))); } catch (e) { log(`a tab's folder moves: state: ${e}`); }
  for (const d of copiesIn(to)) await G.git(d, ["worktree", "repair"]).catch((e) => log(`move: ${d}: ${e}`)); // git finds the branches' copies again
  const inRoot = projectKey(path.dirname(to)) === projectKey(homesRoot());
  saveMovedFolders([...movedFolders().filter((p) => projectKey(p) !== fk), ...(inRoot ? [] : [to])]);
  const sz = folderSizes.get(fk);
  if (sz) { folderSizes.delete(fk); folderSizes.set(projectKey(to), sz); }
  dropCopyData(from); // the code index of the old place
  teamMoved(from, to);
  log(`a tab's folder moved: ${from} -> ${to}`);
  return { dir: to };
}

/** Before a tab is closed to be deleted: false when the person keeps a copy of a branch in its folder. */
const mayGo = async (dir: string): Promise<boolean> => !isEarlierTab(dir) || !await copyToKeep(path.resolve(dir));
/** Delete: the folder goes to the Recycle Bin (the window asked first and closed the tab). Never while a tab works in it, nor with a branch's copy in it that the person keeps, nor while some program holds it. */
const deleteEarlierTab = (dir: string) => deleted(dir).finally(() => forgetGiven(path.resolve(dir)));
async function deleted(dir: string): Promise<{ error?: string }> {
  const d = path.resolve(dir), why = taken(d);
  if (why) return { error: why };
  if (!fs.existsSync(d)) return {}; // an empty one went as its tab closed
  if (!isEarlierTab(d)) return { error: tr("earlier.gone") };
  const stays = await copyToKeep(d);
  if (stays) return { error: tr("earlier.copyKept", { list: `${stays.branch}: ${stays.dir}` }) };
  const copies = copiesIn(d), repos = await projectsOf(d);
  const since = taken(d);
  if (since) return { error: since };
  try { await toBin(d); }
  catch (e) { log(`a tab is not deleted: ${d}: ${e}`); return { error: e instanceof Held ? tr("earlier.held", { tab: titleAt(d), dir: d }) : tr("earlier.deleteFailed", { error: String(e instanceof Error ? e.message : e) }) }; }
  saveMovedFolders(movedFolders().filter((p) => projectKey(p) !== projectKey(d)));
  folderSizes.delete(projectKey(d));
  for (const x of [...copies, d]) dropCopyData(x);
  await forgetCopies(repos);
  log(`a tab deleted (to the Recycle Bin): ${d}`);
  return {};
}

export function registerEarlierTabsIpc() {
  // (the tabs, the copies of branches in them, the experts: all that goes to the Recycle Bin by way of another name)
  backFromAside([homesRoot(), ...homeDirs().map((x) => x.dir), path.join(ownPlugins(), "expert")], movedFolders());
  // earlier tabs: the list, folder sizes, rename, the folder, move, delete
  ipcMain.handle("earlier-tabs", () => earlierTabs());
  ipcMain.handle("earlier-tab-size", (_e, dir: string) => earlierTabSize(String(dir)).catch(() => -1));
  ipcMain.handle("earlier-tab-runs", (_e, dir: string) => (isEarlierTab(String(dir)) ? unfinishedRuns(String(dir)) : []));
  ipcMain.handle("earlier-tab-copies", (_e, dir: string) => (isEarlierTab(String(dir)) ? copiesWithWork(String(dir)).catch(() => []) : []));
  ipcMain.handle("earlier-tab-may-go", (_e, dir: string) => mayGo(String(dir)));
  ipcMain.handle("earlier-tab-rename", (_e, dir: string, title: string) => renameEarlierTab(String(dir), String(title ?? "")));
  ipcMain.handle("earlier-tab-reveal", async (_e, dir: string) => { if (isEarlierTab(String(dir))) await shell.openPath(String(dir)); });
  ipcMain.handle("earlier-tab-move", (_e, dir: string) => moveEarlierTab(String(dir)));
  ipcMain.handle("earlier-tab-delete", (_e, dir: string) => deleteEarlierTab(String(dir)));
}
