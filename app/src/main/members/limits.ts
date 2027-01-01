// The usage limits of the accounts, as the AIs' programs report them.
import { app, ipcMain } from "electron";
import * as fs from "fs";
import * as path from "path";
import type { AiPick, AllLimits, LimitWin } from "../../tabTypes";
import { win } from "../core/appState";
import { newest, writeSafe } from "../core/safeFile";
import type { Member } from "../tabs/tabs";
import { autoCheckAll } from "./autopause";
import { aiKey } from "./subscriptions";

const limitsFile = () => path.join(app.getPath("userData"), "limits.json");
/** The accounts' usage: one snapshot per account (aiKey), whichever AI reported it last. */
export let limits: AllLimits = {};

export function loadLimits() {
  try {
    const j = JSON.parse(fs.readFileSync(newest(limitsFile()), "utf8"));
    limits = j?.five || j?.week ? { claude: j } : Object.fromEntries(Object.entries(j ?? {}).filter(([k]) => /^(claude|codex|gemini|grok)(:[a-z0-9]+)?$/.test(k))) as AllLimits;
  } catch { limits = {}; }
}

export const limitWin = (w: any): LimitWin | undefined =>
  w && typeof w.used_percentage === "number" && typeof w.resets_at === "number" ? { pct: w.used_percentage, resets: w.resets_at } : undefined;

const SLIP = 3; // percent: answers given at the same time differ by so much; usage that fell by more was reset

/** Of two snapshots of one limit window the fresher: a later window wins; within the same window (the same reset moment,
 *  give or take a minute) usage grows, so the bigger number is the newer one. It falls only where the account's owner resets
 *  the limit before its time: a smaller number is taken when it is surely the later word (later). */
function fresherWin(old: LimitWin | undefined, w: LimitWin | undefined, later: boolean): LimitWin | undefined {
  if (!w) return old;
  if (!old || w.resets > old.resets + 60) return w;
  if (w.resets < old.resets - 60) return old;
  return w.pct >= old.pct || (later && w.pct < old.pct - SLIP) ? w : old;
}

/** New numbers of an account. Every AI reports the limits of its own last answer: an idle one's are old, and some
 *  answers carry no 5-hour window. The fresher one of each window is kept, so the AIs do not take turns showing old and
 *  new numbers, and the 5-hour meter does not vanish (a plan without a 5-hour limit never sends one). after, at: the answer
 *  was given between these moments. */
export function takeLimits(ai: AiPick, five: LimitWin | undefined, week: LimitWin | undefined, after = 0, at = Date.now()) {
  if (!five && !week) return; // before the first API answer, or no plan limits
  const key = aiKey(ai), was = limits[key], later = !was || after >= was.at;
  if (was && at < was.at && [[was.five, five], [was.week, week]].every(([a, b]) => !b || (a && b.resets < a.resets + 60))) return; // of the past
  const next = { five: fresherWin(was?.five, five, later), week: fresherWin(was?.week, week, later), at: Math.max(at, was?.at ?? 0) };
  const same = JSON.stringify({ ...was, at: 0 }) === JSON.stringify({ ...next, at: 0 });
  limits = { ...limits, [key]: next };
  if (same) return;
  win?.webContents.send("limits", limits);
  autoCheckAll(key);
  try { writeSafe(limitsFile(), JSON.stringify(limits)); } catch { /* next time */ }
}

const told = new WeakMap<Member, { five?: LimitWin; week?: LimitWin; at: number }>();
/** The numbers of an AI's status line, which says those of its last answer again and again: only changed ones are news, of an
 *  answer given since the line was last heard. Its own number that fell is a reset for certain. */
export function takeLineLimits(m: Member, five: LimitWin | undefined, week: LimitWin | undefined) {
  const was = told.get(m), now = Date.now(), numbers = (x?: { five?: LimitWin; week?: LimitWin }) => JSON.stringify([x?.five, x?.week]);
  told.set(m, { five, week, at: now });
  if (was && numbers(was) === numbers({ five, week })) return;
  const fell = (a?: LimitWin, b?: LimitWin) => !!a && !!b && Math.abs(a.resets - b.resets) <= 60 && b.pct < a.pct - SLIP;
  takeLimits(m, five, week, fell(was?.five, five) || fell(was?.week, week) ? now : was?.at ?? m.started, now);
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
