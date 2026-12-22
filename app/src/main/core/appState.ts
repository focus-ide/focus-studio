// The window and whether Focus is quitting: the two things nearly every module asks about.
import { BrowserWindow } from "electron";

export let win: BrowserWindow | undefined;
export function setWin(w: BrowserWindow | undefined) { win = w; }

export let quitting = false;
export function setQuitting() { quitting = true; }
