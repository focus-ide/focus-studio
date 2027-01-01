// Updates of Focus as the window sees them: the settings' switch, the check, "Update" (updater.ts finds and downloads), and
// the installation: at the start of Focus, or by the button. Both show the small window of updateCard.ts.
import { app, ipcMain } from "electron";
import { repoWorkOver } from "../git/repoLock";
import { servers } from "../servers/servers";
import { stepsNow, waitsForAdvice } from "../experts/consults";
import { outsideAtWork } from "../experts/outside";
import { isBusy } from "../members/memberState";
import { cleanup, closeTab } from "../tabs/closeTab";
import { everyoneIn, tabs } from "../tabs/tabs";
import { titleOf } from "../tabs/tabTitle";
import { savedWindowBounds, uiState, writeState } from "../window/windowState";
import { setQuitting, win } from "./appState";
import { screenshotPath } from "./env";
import { log } from "./log";
import { sleep } from "./processes";
import { saveSettings } from "./settings";
import { type Card, dropCard, openCard, runInstaller } from "./updateCard";
import * as U from "./updater";
import { newer } from "./versionOrder";
import { dropWaiting, keepWaiting, TRIES, waitingUpdate, whole } from "./waitingUpdate";

/** The installer starts the old version again with this word when it could not replace it. */
const FAILED = "--update-failed";

let card: Card | undefined;
/** Installs the downloaded version: true - the installer goes on, Focus must end. */
async function install(near?: Electron.Rectangle): Promise<boolean> {
  const u = waitingUpdate();
  if (!u) return false;
  if (!(await whole(u))) { log("update: the downloaded installer is damaged"); dropWaiting(); return false; }
  keepWaiting({ ...u, tries: (u.tries ?? 0) + 1 });
  log(`update: installing ${u.version}`);
  try {
    card = await openCard(u, near);
    win?.hide();
    return await runInstaller(u.file, card);
  } catch (e) { log(`update: ${(e as Error)?.stack ?? e}`); return false; }
}

/** Another Focus that is just closing (the person starts it again at once) is waited for. */
const CLOSING_MS = 3000;
/**
 * No other Focus with the same data runs: an installation would cut off its tabs. Several may run, the lock only counts
 * them; the one that did not get it asks again from time to time, to be counted when the first has ended.
 */
async function alone(waitMs: number): Promise<boolean> {
  const end = Date.now() + waitMs;
  while (!app.requestSingleInstanceLock()) {
    if (Date.now() < end) { await sleep(200); continue; }
    const again = setInterval(() => { if (app.requestSingleInstanceLock()) clearInterval(again); }, 30_000);
    return false;
  }
  return true;
}

/**
 * At the start, before the window: a version downloaded earlier is installed now. true: the installer goes on, this Focus
 * ends.
 */
export async function installAtStart(): Promise<boolean> {
  if (!U.supported() || screenshotPath) return false;
  const u = waitingUpdate(), fresh = !!u && newer(u.version, app.getVersion());
  if (u && !fresh) dropWaiting(); // installed
  const now = fresh && U.auto() && !process.argv.includes(FAILED) && (u.tries ?? 0) < TRIES;
  return (await alone(now ? CLOSING_MS : 0)) && now && install(savedWindowBounds());
}

/** Focus's window is on the screen: the small one of the update goes, ours and the installer's. */
export function updateShown() {
  card?.close();
  card = undefined;
  dropCard();
}

export function registerUpdateIpc() {
  // Updates: Settings -> General and the strip in the tab bar (updater.ts).
  U.initUpdater({ win: () => win, log, check: !screenshotPath });
  ipcMain.handle("update-get", () => ({ version: app.getVersion(), auto: U.auto(), status: U.updateStatus() }));
  ipcMain.handle("update-set-auto", (_e, on: boolean) => { saveSettings({ autoUpdate: !!on }); if (on) U.autoOn(); });
  ipcMain.handle("update-check", () => U.checkNow());
  // who would be cut off by an installation now
  ipcMain.handle("update-busy", () => [...[...tabs.values()].flatMap((t) => [...everyoneIn(t).filter((m) => (m.pty && isBusy(m)) || waitsForAdvice(m)), ...stepsNow(t.id)].map((m) => ({ kind: m.kind, name: m.name, tab: titleOf(t) }))), ...outsideAtWork()]);
  // "Update": "changed" = another version is on the server now (the strip shows it, the next click is
  // awaited); "failed" = no answer or a broken download; "ok" = the installer starts.
  ipcMain.handle("update-install", async () => {
    const got = await U.fetchPromised(); // the tabs keep working while it downloads
    if (got !== "ready") return got;
    if (uiState) writeState();
    await repoWorkOver();
    // The installer first removes the old program folder: our servers (resources/server) and terminals must be gone,
    // or the removal fails ("Failed to uninstall old application files"). Tabs come back from the saved state.
    const pids = [...[...servers.values()].map((s) => s.proc.pid), ...[...tabs.values()].flatMap(everyoneIn).map((m) => m.pty?.pid)].filter((p): p is number => !!p);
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
    const near = win?.getBounds();
    const go = await install(near);
    // the installer did not start: the tabs are closed already, so Focus opens again as it was
    if (!go) app.relaunch({ args: [...process.argv.slice(1).filter((a) => a !== FAILED), FAILED] });
    app.quit();
    return "ok";
  });
}
