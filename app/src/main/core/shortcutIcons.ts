// Windows' shortcuts and icon cache after an update of Focus.
import { app, shell } from "electron";
import { execFile } from "child_process";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { systemFolder } from "./downloads";
import { APP_ID } from "./env";
import { log } from "./log";
import { loadSettings, saveSettings } from "./settings";

/** Windows keeps showing the old exe icon (taskbar pin, shortcuts) after an in-place update: once per new version
 *  ask it to refresh its icon cache (ie4uinit -show). */
export function refreshIconCache() {
  if (process.platform !== "win32" || !app.isPackaged || loadSettings().iconVersion === app.getVersion()) return;
  saveSettings({ iconVersion: app.getVersion() });
  // Shortcuts made while Focus.exe still had Electron's icon (start menu, desktop, pinned to the taskbar) keep that
  // picture in the shell's cache, keyed by the exe. Point them at our own .ico (a new key: the shell loads it afresh)
  // and give them our app id, so the window groups with them however Focus was started.
  const ico = path.join(process.resourcesPath, "focus.ico");
  if (fs.existsSync(ico)) {
    const roaming = process.env.APPDATA ?? path.join(os.homedir(), "AppData", "Roaming");
    const dirs = [path.join(roaming, "Microsoft", "Windows", "Start Menu", "Programs"),
      path.join(roaming, "Microsoft", "Internet Explorer", "Quick Launch", "User Pinned", "TaskBar"), systemFolder("desktop") ?? ""].filter(Boolean);
    const me = path.resolve(process.execPath).toLowerCase();
    for (const dir of dirs) {
      let names: string[] = [];
      try { names = fs.readdirSync(dir).filter((n) => n.toLowerCase().endsWith(".lnk")); } catch { continue; }
      for (const n of names) {
        const lnk = path.join(dir, n);
        try {
          if (path.resolve(shell.readShortcutLink(lnk).target).toLowerCase() !== me) continue;
          const ok = shell.writeShortcutLink(lnk, "update", { target: process.execPath, icon: ico, iconIndex: 0, appUserModelId: APP_ID });
          log(`icon: shortcut ${lnk} ${ok ? "updated" : "not updated"}`);
        } catch (e) { log(`icon: shortcut ${lnk}: ${(e as Error).message}`); }
      }
    }
  }
  const exe = path.join(process.env.SystemRoot ?? "C:\\Windows", "System32", "ie4uinit.exe");
  execFile(exe, ["-show"], { timeout: 15000, windowsHide: true }, (err) => { if (err) log(`icon cache refresh: ${err.message}`); });
}
