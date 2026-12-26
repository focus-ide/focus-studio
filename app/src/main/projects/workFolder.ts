// The work folder, where tabs' folders and branches' copies are made: Settings -> Projects, else the installer's choice, else
// the default.
import { app, dialog, ipcMain } from "electron";
import * as fs from "fs";
import * as path from "path";
import { win } from "../core/appState";
import { isWin } from "../core/env";
import { home } from "../core/processes";
import { loadSettings, saveSettings } from "../core/settings";
import { tr } from "../core/strings";

/**
 * Default folder for thin copies: D:\FocusWork (when there is a D: drive), else %LOCALAPPDATA%\Focus\work.
 * Never next to the exe: the build cleans build/win-unpacked and the installer/updater clean the program folder.
 */
function defaultWorkRoot(): string {
  if (isWin) {
    if (fs.existsSync("D:\\")) return "D:\\FocusWork";
    return path.join(process.env.LOCALAPPDATA ?? path.join(home, "AppData", "Local"), "Focus", "work");
  }
  return path.join(app.getPath("userData"), "work");
}

/** Folder chosen in the installer (HKCU\Software\Focus\WorkDir), read once. */
let installerWorkDir: string | undefined | null = null;
function workDirFromInstaller(): string | undefined {
  if (installerWorkDir !== null) return installerWorkDir;
  installerWorkDir = undefined;
  if (isWin) try {
    const out = require("child_process").execFileSync("reg", ["query", "HKCU\\Software\\Focus", "/v", "WorkDir"], { encoding: "utf8", windowsHide: true, timeout: 5000 }) as string;
    installerWorkDir = /WorkDir\s+REG_(?:EXPAND_)?SZ\s+(.+)/.exec(out)?.[1].trim() || undefined;
    if (installerWorkDir && /[^\x20-\x7e]/.test(installerWorkDir)) // reg writes other letters in the console's own code page
      installerWorkDir = (require("child_process").execFileSync("powershell", ["-NoProfile", "-NonInteractive", "-Command",
        "[Console]::OutputEncoding=[Text.Encoding]::UTF8; (Get-ItemProperty HKCU:\\Software\\Focus).WorkDir"], { encoding: "utf8", windowsHide: true, timeout: 15_000 }) as string).trim() || undefined;
  } catch { /* not installed by the installer or no choice made */ }
  return installerWorkDir;
}

/** Folder for new thin copies: Settings -> Projects, else the installer's choice, else the default. Existing copies stay. */
export function workRoot(): string {
  if (process.env.FOCUS_WORK_DIR) return process.env.FOCUS_WORK_DIR;
  for (const next of [() => loadSettings().workDir, workDirFromInstaller, defaultWorkRoot]) {
    const dir = next();
    if (!dir) continue;
    try {
      fs.mkdirSync(dir, { recursive: true });
      const probe = path.join(dir, `.probe-${process.pid}`);
      fs.writeFileSync(probe, "");
      fs.rmSync(probe);
      return dir;
    } catch { /* not writable: next choice */ }
  }
  return path.join(app.getPath("userData"), "work");
}

export function registerWorkFolderIpc() {
  // Work folder for new thin copies (Settings -> Projects); existing copies stay where they are.
  ipcMain.handle("work-dir-get", () => workRoot());
  ipcMain.handle("work-dir-pick", async () => {
    const r = await dialog.showOpenDialog(win!, { title: tr("set.workDir"), defaultPath: workRoot(), properties: ["openDirectory", "createDirectory"] });
    if (!r.canceled && r.filePaths[0]) saveSettings({ workDir: r.filePaths[0] });
    return workRoot();
  });
}
