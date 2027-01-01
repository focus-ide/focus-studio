// Focus's main process: the start, its steps in order, and the quit. The work itself is in main/, a folder per subject.
import { app } from "electron";
import * as path from "path";
import { argValue, screenshotPath } from "./main/core/env";
import { log, mark } from "./main/core/log";
import { installAtStart, updateShown } from "./main/core/updates";
import { appRoot } from "./main/core/paths";
import { killsGo } from "./main/core/processes";
import { takeShellPath } from "./main/core/shellPath";
import { refreshIconCache } from "./main/core/shortcutIcons";
import { tr } from "./main/core/strings";
import { ownTemp } from "./main/core/temp";
import { undoCutMoves } from "./main/git/cutMoves";
import { checkStaleLocks } from "./main/git/indexLock";
import { repoWork, repoWorkOver } from "./main/git/repoLock";
import { startOutside } from "./main/experts/outside";
import { giveOwnModel } from "./main/members/grokProgram";
import { registerIpc } from "./main/ipc";
import { autoCheckAll } from "./main/members/autopause";
import { loadLimits } from "./main/members/limits";
import { checkUpdates, claudeVersionNow } from "./main/members/programs";
import * as A from "./main/projects/accounts";
import { keepMarker, watchUncaughtErrors } from "./main/reports/crashReports";
import { startScreenshotSelftest } from "./main/selftest/selftest";
import { runReposSelftest } from "./main/selftest/selftestRepos";
import { startStatusServer } from "./main/servers/toolAddress";
import { cleanup } from "./main/tabs/closeTab";
import { startTmpSweep } from "./main/tabs/tabFolders";
import { stopTransfers, transfersGo } from "./main/tabs/tabTransfer";
import { startUpkeep } from "./main/tabs/tabUpkeep";
import { syncGuideSkill } from "./main/window/guide";
import { createWindow } from "./main/window/mainWindow";
import { watchUserSkins } from "./main/window/skinStore";

watchUncaughtErrors();
ownTemp();
startTmpSweep();
startUpkeep();

async function main() {
  let project = argValue("--project");
  if (project) project = path.resolve(project);

  mark("app ready");
  if (await installAtStart()) { app.quit(); return; }
  const win = createWindow();
  win.once("ready-to-show", updateShown);
  await takeShellPath(); // before anything looks for a program
  A.init({ tr, log });
  A.startCredentialServer();
  await startStatusServer();
  startOutside();
  giveOwnModel(); // (Focus ended before it could)
  claudeVersionNow(); // known by the time the first Claude starts
  refreshIconCache();
  loadLimits();
  setInterval(() => autoCheckAll(), 60_000); // the autopause's look at every tab (resets come by the clock)
  setInterval(() => void checkUpdates(), 5 * 60_000); // a new version of an AI's program: it runs from its next start
  syncGuideSkill();
  watchUserSkins();
  registerIpc(project);
  if (screenshotPath) startScreenshotSelftest(screenshotPath);

  await win.loadFile(path.join(appRoot, "static", "index.html"));
  mark("page loaded");
  if (!screenshotPath) void undoCutMoves().then(checkStaleLocks);
  await runReposSelftest(win);
}

let waited = false, stopped = false;
app.on("before-quit", (e) => {
  if (transfersGo() && !stopped) { // half an archive is not to be left behind
    e.preventDefault();
    stopped = true;
    void stopTransfers().then(() => app.quit());
    return;
  }
  if (repoWork > 0 && !waited) { // a branch is on the move: its work is in the stash until the end
    e.preventDefault();
    waited = true;
    log("quit: waits for a move of branches");
    void repoWorkOver().then(() => app.quit());
    return;
  }
  cleanup();
});

/** The process ends after its terminals. Each one is read by a thread of its own, which goes about a second after the terminal is closed.
 *  A process that ends in between may hang for good: the thread waits for us to read the last words, we wait for the thread to end.
 *  Such a leftover holds the lock on a second Focus, so no update would be installed at the start. The programs that are being ended (killsGo) are waited for as well: that takes Windows seconds. */
const READERS_MS = 2500, KILLS_MS = 8000;
let ending = false;
app.on("will-quit", (e) => {
  const from = Date.now(), readers = () => (killsGo() && Date.now() < from + KILLS_MS) || (process.getActiveResourcesInfo().includes("MessagePort") && Date.now() < from + READERS_MS);
  if (ending || !readers()) return;
  ending = true;
  e.preventDefault();
  const look = setInterval(() => {
    if (readers()) return;
    clearInterval(look);
    app.quit();
  }, 50);
});

app.on("window-all-closed", () => app.quit());
app.whenReady().then(main).catch((e) => {
  log(`fatal: ${e instanceof Error ? e.stack ?? e : e}`);
  keepMarker();
  cleanup();
  app.quit();
});
