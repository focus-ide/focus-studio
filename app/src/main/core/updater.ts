// Auto-update (Windows, NSIS install): electron-updater against our own server (publish: generic, see docs/release.md).
// No code signing: the download is checked by the sha512 from latest.yml (no publisherName -> no signature check).
// "Update automatically" (Settings -> General, on by default): a found version is downloaded quietly and waits
// (waitingUpdate.ts); it is installed at the next start of Focus, or at once by "Update" in the tab bar (updates.ts).
// Off: the window shows "Version X is available" and "Download and install"; nothing is downloaded before the click, and
// the click checks again: a different version now -> only the text changes and the click is awaited again.
// What's new: latest.yml carries app/release-notes.json whole (build.releaseInfo); the status gets the entries between
// the installed version and the offered one, so a jump over several releases lists all of them.
// Trial builds: a computer whose settings.json names their folder (trialUpdates) is offered them too (updatePlaces.ts).

import { app, BrowserWindow } from "electron";
import * as fs from "fs";
import * as path from "path";
import { loadSettings } from "./settings";
import { isTrial, newer } from "./versionOrder";
import { dropWaiting, keepWaiting } from "./waitingUpdate";

export type UpdateState = "idle" | "checking" | "none" | "available" | "downloading" | "ready" | "error" | "unsupported";
export interface ReleaseNote { version: string; en?: string[]; ru?: string[] }
/** quiet: downloaded by itself, the tab bar says nothing until it is ready. */
export interface UpdateStatus { state: UpdateState; version?: string; percent?: number; error?: string; notes?: ReleaseNote[]; quiet?: boolean }

const FIRST_CHECK_MS = 10_000;
const EVERY_MS = 6 * 60 * 60 * 1000;

let status: UpdateStatus = { state: "idle" };
let updater: import("electron-updater").AppUpdater | undefined;
let getWin: () => BrowserWindow | undefined = () => undefined;
let log: (m: string) => void = () => {};
let notes: ReleaseNote[] = [];
let byHand = false; // "Download and install" is at work: it downloads itself

/** A found version is downloaded without asking. */
export const auto = () => loadSettings().autoUpdate !== false;

/** Entries of the release notes after the installed version up to `to`, newest first (a trial build: the entry of the
 *  release it goes before is among them). */
function takeNotes(raw: unknown, to: string) {
  notes = [];
  if (typeof raw !== "string") return;
  try {
    const all = JSON.parse(raw);
    if (!Array.isArray(all)) return;
    const from = app.getVersion(), last = to.split("-")[0];
    notes = all.filter((n): n is ReleaseNote => !!n && typeof n.version === "string" && newer(n.version, from) && !newer(n.version, last))
      .sort((a, b) => (newer(a.version, b.version) ? -1 : 1));
  } catch (e) { log(`update: release notes: ${(e as Error)?.message ?? e}`); }
}

/** Installed by the NSIS installer (resources/app-update.yml); a plain "dir" build cannot update itself. */
export function supported(): boolean {
  return app.isPackaged && process.platform === "win32" && !process.env.FOCUS_NO_UPDATE
    && fs.existsSync(path.join(process.resourcesPath, "app-update.yml"));
}

function set(s: UpdateStatus) {
  if (s.state === "available" || s.state === "downloading" || s.state === "ready") s.notes = notes;
  status = s;
  getWin()?.webContents.send("update-status", status);
}

/** A line of resources/app-update.yml, which electron-builder puts into the installed program. */
export function builtIn(key: string): string | undefined {
  const yml = fs.readFileSync(path.join(process.resourcesPath, "app-update.yml"), "utf8");
  return new RegExp(`^${key}:\\s*(\\S+)`, "m").exec(yml)?.[1];
}

/** The folder of the trial builds, with "/" at the end; "" when the settings name none. */
export function trialPlace(raw: unknown = loadSettings().trialUpdates): string {
  if (!raw) return "";
  try {
    const u = new URL(String(raw));
    if (!u.pathname.endsWith("/")) u.pathname += "/";
    if (u.protocol === "https:") return u.href;
  } catch { /* said below */ }
  log("update: trialUpdates in settings.json is not an https address");
  return "";
}

let aimed: string | undefined; // the trial folder asked now; undefined: the updater asks the built-in place by itself
/** Asks for the newest version where it can be: the built-in place, and the folder of the trial builds if the settings name
 *  one. A trial build must be sent to the releases: by itself it would look for the next trial there (dev.yml). */
function check(u: import("electron-updater").AppUpdater) {
  const trial = trialPlace();
  if (trial !== (aimed ?? "") || (aimed === undefined && isTrial(app.getVersion()))) try {
    const { UpdatePlaces } = require("./updatePlaces") as typeof import("./updatePlaces");
    u.setFeedURL({ provider: "custom", updateProvider: UpdatePlaces as any, usual: builtIn("url"), trial, current: app.getVersion(), log });
    aimed = trial;
  } catch (e) { log(`update: where to look: ${(e as Error)?.message ?? e}`); }
  return u.checkForUpdates();
}

function ensure() {
  if (updater || !supported()) return updater;
  // Loaded lazily: keeps it off the start-up path.
  const { autoUpdater } = require("electron-updater") as typeof import("electron-updater");
  updater = autoUpdater;
  dropOldCache();
  autoUpdater.autoDownload = false; // fetchQuietly does it, or the button
  autoUpdater.autoInstallOnAppQuit = false; // only by the button: the state is saved first
  autoUpdater.disableWebInstaller = true;
  autoUpdater.logger = { info: (m: unknown) => log(`update: ${m}`), warn: (m: unknown) => log(`update warn: ${m}`), error: (m: unknown) => log(`update error: ${m}`), debug: () => {} } as any;
  // A periodic check keeps the strip of a found version on screen (no "checking" flicker, a failed check hides nothing).
  const holds = () => status.state === "available" || status.state === "downloading" || status.state === "ready";
  autoUpdater.on("checking-for-update", () => { if (!holds()) set({ state: "checking" }); });
  autoUpdater.on("update-not-available", () => { dropWaiting(); set({ state: "none" }); }); // (a version taken back is not installed either)
  autoUpdater.on("update-available", (i) => {
    if (status.state === "downloading" || (status.state === "ready" && status.version === i.version)) return;
    takeNotes(i.releaseNotes, i.version);
    set({ state: "available", version: i.version, percent: 0 });
    if (auto() && !byHand) void fetchQuietly();
  });
  autoUpdater.on("download-progress", (p) => set({ ...status, state: "downloading", percent: Math.floor(p.percent) }));
  autoUpdater.on("update-downloaded", (i) => {
    keepWaiting({ version: i.version, file: i.downloadedFile, sha512: i.files?.[0]?.sha512 ?? i.sha512, notes });
    set({ state: "ready", version: i.version });
  });
  autoUpdater.on("error", (e) => {
    log(`update: ${e?.message ?? e}`);
    if (!holds()) set({ state: "error", error: String(e?.message ?? e).split("\n")[0].slice(0, 200) });
  });
  return updater;
}

/**
 * The updater cache keeps the blockmap of the last DOWNLOAD next to installer.exe of the last INSTALL (the NSIS
 * installer copies itself there, also when run by hand). After a manual install, or a download not installed yet, they
 * belong to different versions: the differential download fails its checksum and the whole installer is downloaded
 * again (the progress runs to 100% twice). Without the cached blockmap electron-updater fetches the installed version's
 * blockmap from the server, which matches installer.exe.
 */
function dropCachedBlockmap() {
  try {
    const dir = builtIn("updaterCacheDirName");
    if (dir && process.env.LOCALAPPDATA) fs.rmSync(path.join(process.env.LOCALAPPDATA, dir, "current.blockmap"), { force: true });
  } catch (e) { log(`update: cached blockmap: ${(e as Error)?.message ?? e}`); }
}

/** The updater's cache under the program's former name (before 0.1.80): installers of 150 MB nobody reads any more.
 *  Right after the update the installer may still run from there: then it goes at the next start. */
function dropOldCache() {
  if (!process.env.LOCALAPPDATA) return;
  fs.rm(path.join(process.env.LOCALAPPDATA, "lens-updater"), { recursive: true, force: true }, (e) => { if (e) log(`update: old cache: ${e.message}`); });
}

export function checkNow() {
  const u = ensure();
  if (!u) { set({ state: "unsupported" }); return; }
  if (status.state === "downloading") { set(status); return; }
  check(u).catch((e) => log(`update check: ${e?.message ?? e}`));
}

/** The found version comes in the background; it did not: it is offered as with the switch off, the next check tries again. */
async function fetchQuietly() {
  const u = updater, version = status.version;
  if (!u || status.state !== "available") return;
  dropCachedBlockmap();
  set({ state: "downloading", version, percent: 0, quiet: true });
  try { await u.downloadUpdate(); }
  catch (e) {
    log(`update download: ${(e as Error)?.message ?? e}`);
    set({ state: "available", version });
  }
}

/** "Update automatically" was switched on: what is already found is downloaded. */
export function autoOn() { if (status.state === "available") void fetchQuietly(); }

/** check: looks ~10 s after the start (off the start-up path), then every 6 hours. */
export function initUpdater(opts: { win: () => BrowserWindow | undefined; log: (m: string) => void; check: boolean }) {
  getWin = opts.win;
  log = opts.log;
  if (!supported()) { status = { state: "unsupported" }; return; }
  if (!opts.check) return;
  setTimeout(checkNow, FIRST_CHECK_MS);
  setInterval(checkNow, EVERY_MS);
}

export function updateStatus(): UpdateStatus { return status; }

/**
 * "Download and install": check again first. Another version on the server now (or none): only the shown version
 * changes ("changed") and the next click is awaited. The same: download it (the strip shows the progress); "ready" =
 * downloaded, the caller installs. "failed": no answer or the download broke, the button comes back. Already downloaded:
 * "ready" at once.
 */
export async function fetchPromised(): Promise<"ready" | "changed" | "failed"> {
  const u = updater;
  if (status.state === "ready") return "ready";
  if (!u || status.state !== "available" || !status.version) return "failed";
  const promised = status.version;
  byHand = true;
  try {
    const r = await Promise.race([check(u), new Promise<null>((res) => setTimeout(() => res(null), 15_000))]);
    if (!r) { set({ state: "available", version: promised }); return "failed"; }
    if (!r.isUpdateAvailable || r.updateInfo.version !== promised) {
      if (r.isUpdateAvailable) { takeNotes(r.updateInfo.releaseNotes, r.updateInfo.version); set({ state: "available", version: r.updateInfo.version, percent: 0 }); }
      return "changed";
    }
    dropCachedBlockmap();
    set({ state: "downloading", version: promised, percent: 0 });
    await u.downloadUpdate();
    return updateStatus().state === "ready" ? "ready" : "failed"; // events changed it meanwhile
  } catch (e) {
    log(`update download: ${(e as Error)?.message ?? e}`);
    set({ state: "available", version: promised }); // the button comes back
    return "failed";
  } finally { byHand = false; }
}
