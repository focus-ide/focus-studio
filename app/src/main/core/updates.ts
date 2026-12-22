// Updates of Focus as the window sees them: the settings' switch, the check, "Download and install" (updater.ts does the work).
import { app, ipcMain } from "electron";
import { repoWorkOver } from "../git/repoLock";
import { servers } from "../servers/servers";
import { cleanup, closeTab } from "../tabs/closeTab";
import { tabs } from "../tabs/tabs";
import { uiState, writeState } from "../window/windowState";
import { setQuitting, win } from "./appState";
import { screenshotPath } from "./env";
import { log } from "./log";
import { sleep } from "./processes";
import { loadSettings, saveSettings } from "./settings";
import * as U from "./updater";

export function registerUpdateIpc() {
  // Updates: Settings -> General and the strip in the tab bar (updater.ts).
  U.initUpdater({ win: () => win, log, auto: loadSettings().autoUpdate !== false && !screenshotPath });
  ipcMain.handle("update-get", () => ({ version: app.getVersion(), auto: loadSettings().autoUpdate !== false, status: U.updateStatus() }));
  ipcMain.handle("update-set-auto", (_e, on: boolean) => { saveSettings({ autoUpdate: !!on }); U.schedule(!!on); });
  ipcMain.handle("update-check", () => U.checkNow());
  // "Download and install": "changed" = another version is on the server now (the strip shows it, the next click is
  // awaited); "failed" = no answer or a broken download; "ok" = the installer starts.
  ipcMain.handle("update-install", async () => {
    const got = await U.fetchPromised(); // the tabs keep working while it downloads
    if (got !== "ready") return got;
    if (uiState) writeState();
    await repoWorkOver();
    // The installer first removes the old program folder: our servers (resources/server) and terminals must be gone,
    // or the removal fails ("Failed to uninstall old application files"). Tabs come back from the saved state.
    const pids = [...[...servers.values()].map((s) => s.proc.pid), ...[...tabs.values()].flatMap((t) => t.members).map((m) => m.pty?.pid)].filter((p): p is number => !!p);
    // One terminal per turn of the event loop: closing a console can hold the main process for a moment,
    // and the window must keep answering meanwhile.
    setQuitting();
    for (const id of [...tabs.keys()]) { void closeTab(id, true); await new Promise((r) => setImmediate(r)); }
    cleanup();
    const alive = (pid: number) => { try { process.kill(pid, 0); return true; } catch { return false; } };
    const end = Date.now() + 15_000;
    while (Date.now() < end && pids.some(alive)) await sleep(200);
    await sleep(1000); // console hosts of the terminals close after them
    log(`update: children stopped (${pids.filter(alive).length} still alive)`);
    return U.installNow() ? "ok" : "failed";
  });
}
