// A tab's own folder: where such folders are made, those moved elsewhere, which tab has which, the files Focus
// keeps in them (.duo) and the sweep of their temporary ones.
import { app } from "electron";
import * as fs from "fs";
import * as path from "path";
import { duoStateFile } from "../chat/chatState";
import { projectKey } from "../core/folders";
import { log } from "../core/log";
import { writeSafe } from "../core/safeFile";
import { loadSettings } from "../core/settings";
import { workRoot } from "../projects/workFolder";
import { tabs } from "./tabs";

/** Where the tabs' own folders are made: one folder in Focus's work folder, a subfolder per tab. The CLIs ask about
 *  trust per folder and take a trusted parent for its subfolders, so its name does not change. */
export function homesRoot(): string {
  const d = path.join(workRoot(), "duo");
  fs.mkdirSync(d, { recursive: true });
  return d;
}

/** A new tab's own folder, named by its start: <root>/<yyyy-mm-dd-hhmm> (a second one in the same minute gets "-2"). */
export function newHome(): string {
  const n = new Date(), p2 = (x: number) => String(x).padStart(2, "0");
  const base = path.join(homesRoot(), `${n.getFullYear()}-${p2(n.getMonth() + 1)}-${p2(n.getDate())}-${p2(n.getHours())}${p2(n.getMinutes())}`);
  for (let i = 1; ; i++) {
    const d = i === 1 ? base : `${base}-${i}`;
    if (fs.existsSync(d)) continue;
    fs.mkdirSync(path.join(d, ".duo"), { recursive: true });
    return d;
  }
}

/** Tabs' folders moved elsewhere by the person (Focus's data, not the projects list - they are no git projects). */
const duoPlacesFile = () => path.join(app.getPath("userData"), "duo-projects.json");
export function duoPlaces(): string[] {
  try {
    const v = JSON.parse(fs.readFileSync(duoPlacesFile(), "utf8").replace(/^﻿/, ""));
    return Array.isArray(v?.places) ? v.places.filter((x: unknown) => typeof x === "string") : [];
  } catch { return []; }
}
export function saveDuoPlaces(list: string[]) {
  const uniq = [...new Map(list.map((d) => [projectKey(d), path.resolve(d)])).values()];
  try { writeSafe(duoPlacesFile(), JSON.stringify({ places: uniq }, null, 2)); } catch (e) { log(`duo places: ${e}`); }
}
/** A tab's own folder (its .duo/state.json). */
export const isDuoDir = (dir: string) => fs.existsSync(duoStateFile(dir));

/** Every folder of a tab, open or closed, wherever it lies. */
export function homeDirs(): { dir: string; moved: boolean }[] {
  const dirs = new Map<string, { dir: string; moved: boolean }>();
  const root = homesRoot();
  for (const n of fs.readdirSync(root)) if (!n.startsWith(".")) dirs.set(projectKey(path.join(root, n)), { dir: path.join(root, n), moved: false }); // "." - an import being unpacked
  for (const d of duoPlaces()) if (!dirs.has(projectKey(d))) dirs.set(projectKey(d), { dir: path.resolve(d), moved: true });
  return [...dirs.values()];
}

/** The person has said to trust the tabs' folders, and this is one Focus made itself: not one unpacked from an archive,
 *  whose files are somebody's. */
export function tabTrusted(dir: string): boolean {
  return loadSettings().trustTabs === true && projectKey(path.dirname(path.resolve(dir))) === projectKey(homesRoot()) && !fs.existsSync(path.join(dir, ".duo", "imported"));
}

/** The own folder of a tab (kept after its tab is gone, so the last save still finds it). */
export const duoDirs = new Map<string, string>();
export const duoDirOf = (id: string): string | undefined => tabs.get(id)?.home ?? duoDirs.get(id);
/** Focus's own files of a tab: its chat, board, picks and layout (hidden from the AIs' work). */
export const duoOwn = (dir: string) => path.join(dir, ".duo");

/** A file of a tab as its AIs get it: relative to the tab's folder (short; chat_post and the board take it so). */
export function duoRel(id: string, p: string): string {
  const dir = duoDirOf(id);
  const r = dir ? path.relative(dir, p) : "";
  return r && !r.startsWith("..") && !path.isAbsolute(r) ? r.replace(/\\/g, "/") : p;
}

/** A tab's temp folder (.duo/tmp): the pictures Focus makes for the AIs (result shots, frames, contact sheets,
 *  board shots). Each file goes 30 minutes after it was made (duoTmpSweep); posting it to the chat (a copy) or putting
 *  it on the board (embedded) keeps the picture. */
function duoTmpDir(duoFolder: string): string {
  const d = path.join(duoOwn(duoFolder), "tmp");
  fs.mkdirSync(d, { recursive: true });
  return d;
}
/** Shots of a tab (the result's and the board's): its temp folder. */
export function duoShotsDir(id: string): string {
  return duoTmpDir(duoDirOf(id) ?? homesRoot());
}
const DUO_TMP_LIFE = 30 * 60_000, FOCUS_START = Date.now();
/** Once a minute: files in the .duo/tmp folder of every tab's folder (closed ones too) older than 30 minutes go - counted
 *  from when they were made, or from Focus's start (after a restart each gets its 30 minutes anew). Nothing else. */
function duoTmpSweep() {
  const dirs = homeDirs().map((x) => x.dir);
  const now = Date.now();
  for (const dir of dirs) {
    const tmp = path.join(duoOwn(dir), "tmp");
    let names: fs.Dirent[] = [];
    try { names = fs.readdirSync(tmp, { withFileTypes: true }); } catch { continue; }
    for (const e of names) {
      if (!e.isFile()) continue;
      const f = path.join(tmp, e.name);
      try {
        const st = fs.statSync(f);
        if (now - Math.max(st.birthtimeMs || 0, st.mtimeMs, FOCUS_START) > DUO_TMP_LIFE) fs.rmSync(f, { force: true });
      } catch { /* in use or gone: the next sweep */ }
    }
  }
}

export function startTmpSweep() {
  void app.whenReady().then(() => { setTimeout(duoTmpSweep, 10_000); setInterval(duoTmpSweep, 60_000); });
}
