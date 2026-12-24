// The window: how it is made, its size on screen, and its small calls that belong to no subject.
import { app, BrowserWindow, dialog, ipcMain, Menu, shell } from "electron";
import * as path from "path";
import { quitting, setWin, win } from "../core/appState";
import { log, mark } from "../core/log";
import { appRoot } from "../core/paths";
import { loadSettings } from "../core/settings";
import { loadStrings, tr } from "../core/strings";
import { loadProjects } from "../projects/projects";
import { initCrashReports } from "../reports/crashReports";
import { watchGrabKey } from "../result/grabKey";
import { unlockPointer, tabResults, stopResult } from "../result/resultPage";
import { listSkins } from "./skinStore";
import { listViews } from "./views";
import { savedWindowBounds, trackWindowBounds, uiState, writeState } from "./windowState";
import { installYoutubeGuard } from "./ytGuard";

/** Focus's window, still empty: the page is loaded once everything it may ask for is ready. */
export function createWindow(): BrowserWindow {
  const place = savedWindowBounds();
  const win = new BrowserWindow({
    ...(place ? { x: place.x, y: place.y, width: place.width, height: place.height } : { width: 1600, height: 950 }),
    title: "Focus",
    icon: path.join(appRoot, "static", "icon.png"),
    backgroundColor: "#1e1e1e",
    webPreferences: {
      preload: path.join(appRoot, "out", "preload.js"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });
  setWin(win);
  // The menu is never seen on Windows, its shortcuts work: the page's size and the whole screen. Reload and close are not
  // among them: a key pressed by habit must not end the work of every tab. macOS shows it, and copy and paste need it there.
  const mac = process.platform === "darwin";
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    ...(mac ? [{ role: "appMenu" as const }, { role: "editMenu" as const }] : []),
    { label: "View", submenu: [
      { role: "resetZoom" }, { role: "zoomIn" }, { role: "zoomOut" }, { role: "togglefullscreen" },
      ...(app.isPackaged ? [] : [{ role: "reload" as const }, { role: "toggleDevTools" as const }]),
    ] },
    ...(mac ? [{ role: "windowMenu" as const }] : []),
  ]));
  win.setMenuBarVisibility(false);
  // A page that died comes back with the tabs that are open (not over and over).
  let revivedAt = 0;
  win.webContents.on("render-process-gone", (_e, d) => {
    if (quitting || d.reason === "clean-exit" || Date.now() - revivedAt < 60_000) return;
    revivedAt = Date.now();
    setTimeout(() => { if (win && !win.isDestroyed()) win.webContents.reload(); }, 500);
  });
  initCrashReports(win); // the window's crashes, the previous run's end, what is still to send
  installYoutubeGuard(win); // mini-player under the git column: Referer for the embed, its links in the browser
  if (place?.maximized) win.maximize();
  trackWindowBounds(win);
  win.on("closed", () => { setWin(undefined); for (const id of [...tabResults.keys()]) stopResult(id); }); // hidden copies would keep the app alive
  // Renderer errors go to the log (otherwise a broken view or module fails silently).
  win.webContents.on("console-message", (e: any, level: any, message: any, line: any, source: any) => {
    const lv = e?.level ?? level, msg = e?.message ?? message;
    if (lv === "error" || lv === "warning" || lv >= 2) log(`renderer: ${msg} (${e?.sourceId ?? source}:${e?.lineNumber ?? line})`);
  });
  // The Result frame's game may take the mouse on a click (pointer lock: Electron allows it, no permission handler is
  // set); Esc gives it back. The page is a frame of another origin, out of the window's reach, so it is asked here.
  win.webContents.on("before-input-event", (_e, input) => {
    if (input.type === "keyDown" && input.key === "Escape" && tabResults.size) unlockPointer();
  });
  watchGrabKey(win);
  win.once("ready-to-show", () => mark("window ready-to-show"));
  return win;
}

export async function pickFolder(): Promise<string | undefined> {
  const r = await dialog.showOpenDialog(win!, { title: tr("main.pickFolder"), properties: ["openDirectory"] });
  return r.canceled ? undefined : r.filePaths[0];
}

export function registerWindowIpc() {
  ipcMain.handle("get-config", () => ({ views: listViews(), strings: loadStrings(), skins: listSkins(), firstTime: !loadSettings().started && !loadProjects().length }));
  ipcMain.handle("relaunch", () => { if (uiState) writeState(); app.relaunch(); app.quit(); });
  ipcMain.handle("pick-dir", async (_e, start: string) => {
    const r = await dialog.showOpenDialog(win!, { title: tr("main.pickFolder"), defaultPath: start, properties: ["openDirectory", "createDirectory"] });
    return r.canceled ? undefined : r.filePaths[0];
  });
  ipcMain.handle("open-external", (_e, url: string) => { if (/^https?:\/\//.test(url)) void shell.openExternal(url); });
  ipcMain.on("set-title", (_e, title: string) => win?.setTitle(title ? `Focus - ${title}` : "Focus"));
  ipcMain.on("renderer-log", (_e, msg: string) => log(`renderer: ${msg}`));
  ipcMain.on("mark", (_e, what: string) => mark(`renderer: ${what}`));
}
