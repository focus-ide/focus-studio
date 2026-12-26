// The key held over the result for "Frame to chat" (Settings -> Shortcuts): the window hears when it goes down and when it is let
// go. Listened to here, for a page that has the keyboard is a frame of another origin, out of the window's reach.
import { type BrowserWindow, ipcMain } from "electron";
import type { GrabKey } from "../../tabTypes";
import { loadSettings, saveSettings } from "../core/settings";
import { tabResults, unlockPointer } from "./resultPage";

const KEYS: Record<string, GrabKey> = { Alt: "alt", Control: "ctrl" };
const grabKey = (): GrabKey => { const k = loadSettings().grabKey; return k === "ctrl" || k === "off" ? k : "alt"; };

export function watchGrabKey(win: BrowserWindow) {
  let held = false;
  const tell = (on: boolean) => {
    if (on === held) return;
    held = on;
    if (on) unlockPointer(); // a game that has the mouse gives it back for the click
    if (!win.isDestroyed()) win.webContents.send("grab-key", on);
  };
  win.webContents.on("before-input-event", (_e, input) => {
    const key = KEYS[input.key];
    if (input.type === "keyUp") { if (key) tell(false); return; }
    // alone: with any other key it is a shortcut (Alt+Tab, Alt+Shift, Ctrl+C)
    if (!key || (key === "alt" ? input.control : input.alt) || input.shift || input.meta) tell(false);
    else if (!input.isAutoRepeat && tabResults.size && key === grabKey()) tell(true);
  });
  win.on("blur", () => tell(false));
}

export function registerGrabKeyIpc() {
  ipcMain.handle("grab-key-get", () => grabKey());
  ipcMain.handle("grab-key-set", (_e, k: GrabKey) => saveSettings({ grabKey: k === "ctrl" || k === "off" ? k : "alt" }));
}
