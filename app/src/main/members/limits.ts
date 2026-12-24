// The usage limits of the accounts, as the AIs' programs report them.
import { app, ipcMain } from "electron";
import * as fs from "fs";
import * as path from "path";
import type { AiPick, AllLimits, LimitWin } from "../../tabTypes";
import { win } from "../core/appState";
import { newest, writeSafe } from "../core/safeFile";
import { autoCheckAll } from "./autopause";
import { aiKey } from "./subscriptions";

const limitsFile = () => path.join(app.getPath("userData"), "limits.json");
/** The accounts' usage: one snapshot per account (aiKey), whichever AI reported it last. */
export let limits: AllLimits = {};

export function loadLimits() {
  try {
    const j = JSON.parse(fs.readFileSync(newest(limitsFile()), "utf8"));
    limits = j?.five || j?.week ? { claude: j } : Object.fromEntries(Object.entries(j ?? {}).filter(([k]) => /^(claude|codex|gemini)(:[a-z0-9]+)?$/.test(k))) as AllLimits;
  } catch { limits = {}; }
}

export const limitWin = (w: any): LimitWin | undefined =>
  w && typeof w.used_percentage === "number" && typeof w.resets_at === "number" ? { pct: w.used_percentage, resets: w.resets_at } : undefined;

/** Of two snapshots of one limit window the fresher: a later window wins; within the same window (the same reset
 *  moment, give or take a minute) usage only grows, so the bigger number is the newer one. */
function fresherWin(old: LimitWin | undefined, w: LimitWin | undefined): LimitWin | undefined {
  if (!w) return old;
  if (!old || w.resets > old.resets + 60) return w;
  if (w.resets < old.resets - 60) return old;
  return w.pct >= old.pct ? w : old;
}

/** New numbers of an account. Every AI reports the limits of its own last answer: an idle one's are old, and some
 *  answers carry no 5-hour window. The fresher one of each window is kept, so the AIs do not take turns showing old and
 *  new numbers, and the 5-hour meter does not vanish (a plan without a 5-hour limit never sends one). */
export function takeLimits(ai: AiPick, five: LimitWin | undefined, week: LimitWin | undefined) {
  if (!five && !week) return; // before the first API answer, or no plan limits
  const key = aiKey(ai), was = limits[key], next = { five: fresherWin(was?.five, five), week: fresherWin(was?.week, week), at: Date.now() };
  const same = JSON.stringify({ ...was, at: 0 }) === JSON.stringify({ ...next, at: 0 });
  limits = { ...limits, [key]: next };
  if (same) return;
  win?.webContents.send("limits", limits);
  autoCheckAll(key);
  try { writeSafe(limitsFile(), JSON.stringify(limits)); } catch { /* next time */ }
}

/** A subscription is deleted: its numbers with it. */
export function dropLimits(ai: AiPick) {
  limits = { ...limits, [aiKey(ai)]: undefined };
  win?.webContents.send("limits", limits);
  try { writeSafe(limitsFile(), JSON.stringify(limits)); } catch { /* next time */ }
}

export function registerLimitsIpc() {
  ipcMain.handle("limits-get", () => limits);
}
