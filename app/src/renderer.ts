// The window's entry (ES module, loaded by static/index.html): wires the parts of src/window, then brings back the last
// run's tabs. Each tab = a chat with its AIs on one half and the frames the AIs open on the other (window/tabPage.ts).
import { api } from "./window/boot.js";
import { showEmpty, wireEmptyScreen } from "./window/emptyScreen.js";
import { wirePlusMenu } from "./window/plusMenu.js";
import { wireSelftest } from "./window/selftest.js";
import { openSettings, settingsAgain } from "./window/settings.js";
import { wireShortcuts } from "./window/shortcuts.js";
import { wireStateSummary } from "./window/stateSummary.js";
import { wireTabEvents } from "./window/tabEvents.js";
import { openTab, pages, wireSkins, wireTabBar } from "./window/tabs.js";
import { wireUpdateStrip } from "./window/updateStrip.js";
import { restoreTabs, tabsAreBack, wireWindowState } from "./window/windowState.js";
import { startBoardRest } from "./window/boardRest.js";

wireTabBar();
wireShortcuts();
wireSkins();
wireWindowState();
// Settings window (⚙ in the tab bar).
document.getElementById("settings")!.addEventListener("click", () => openSettings(api));
wireUpdateStrip();
wireEmptyScreen();
wireTabEvents();
wireStateSummary();
wirePlusMenu();
wireSelftest();
settingsAgain(api);
// Never navigate the window to a dropped file.
document.addEventListener("dragover", (e) => e.preventDefault());
document.addEventListener("drop", (e) => e.preventDefault());

// Start-up: the saved tabs come back, or the folder from --project opens; with neither, the start screen.
const start = await api.startup();
if (start.state) await restoreTabs(start.state);
tabsAreBack();
startBoardRest();
if (start.project && !pages.size) await openTab({ project: start.project });
await showEmpty();
api.mark("all tabs created");
requestAnimationFrame(() => requestAnimationFrame(() => api.mark("first frame with tabs")));
