// Autopause: an AI near the end of its account's limits is paused, told to wrap up, stopped, and let go again once they renew.
import { ipcMain } from "electron";
import type { AiPick, LimitKind, PauseLine, PauseLines } from "../../tabTypes";
import { postToChat } from "../chat/chatMessages";
import { pauseMember } from "../chat/chatReading";
import { saveTabState, tabState } from "../chat/chatState";
import { win } from "../core/appState";
import { log } from "../core/log";
import { loadSettings, saveSettings } from "../core/settings";
import { tr, uiLang } from "../core/strings";
import { flowLimits } from "../flow/run";
import { fullName, type Member, presentIn, tabs } from "../tabs/tabs";
import { claudeWroteAt } from "./claudeSessions";
import { limits } from "./limits";
import { memberOff, memberOn, startOver } from "./memberLifecycle";
import { asksPerson, helpersOf, isBusy, showMember, spinnerFresh, subagentsRun } from "./memberState";
import { aiKey } from "./subscriptions";
import { typeIn } from "./terminalInput";

/** Percent of a usage window at which the autopause pauses an AI and tells it to wrap up its step (soft), at which it
 *  stops its turn (hard), and at which it switches off an AI that works on all the same (off): the 5-hour window and the
 *  weekly one, of the AI's own account. The person moves them in the settings; these are the usual ones. */
const USUAL: PauseLines = { five: { on: true, at: [85, 95, 99] }, week: { on: true, at: [95, 98, 99] } };
const LEAST = 20; // percent: no line is lower
const KINDS: LimitKind[] = ["five", "week"];

/** The percents in order: none is below the one before it. */
const goodAt = (at: unknown): at is PauseLine["at"] => Array.isArray(at) && at.length === 3 &&
  at.every((n, i) => Number.isInteger(n) && n >= LEAST && n <= 100 && (!i || n >= at[i - 1]));

/** The lines as the person set them, for the whole Focus: on where nothing else is said. */
export function pauseLines(): PauseLines {
  const s = loadSettings(), line = (k: LimitKind): PauseLine => {
    const p = s.pauses?.[k];
    return { on: p ? p.on !== false : s.autoPause !== false, at: goodAt(p?.at) ? p.at : USUAL[k].at };
  };
  return { five: line("five"), week: line("week") };
}
/** What the autopause did to an AI: the window that holds it longest (its percent), until when (unix seconds: the
 *  latest reset of the windows over the line), and whether it put the pause on (not one of the person's), told the AI
 *  to wrap up, stopped its turn, switched it off. */
export interface AutoHold { kind: LimitKind; pct: number; until: number; paused?: true; noted?: true; stopped?: true; off?: true }
const AUTO_KIND_NAME: Record<LimitKind, string> = { five: "5-hour", week: "weekly" };

/** The usage windows of an account still running (a window past its reset is renewed). */
export function autoWindows(ai: AiPick): { kind: LimitKind; pct: number; resets: number }[] {
  const l = limits[aiKey(ai)], now = Date.now() / 1000;
  return KINDS.flatMap((k) => (l?.[k] ? [{ kind: k, ...l[k]! }] : [])).filter((w) => w.resets > now);
}
/** Those of them where the AI is to pause. */
export function overSoft(ai: AiPick, lines = pauseLines()) {
  return autoWindows(ai).filter((w) => lines[w.kind].on && w.pct >= lines[w.kind].at[0]);
}

/** Its turn runs right now: by Claude's hooks or its spinner, by the turn of the others. */
const autoWorking = (m: Member) => !!m.pty && (m.kind === "claude" ? m.state === "busy" || spinnerFresh(m, 3000) : !!m.busy || Date.now() - (m.spinnerAt ?? 0) < 3000);
/** The same usage window: the moment it renews is told with some seconds' difference. */
const sameWindow = (key: string, w: { kind: LimitKind; resets: number }) => { const [k, at] = key.split(":"); return k === w.kind && Math.abs(Number(at) - w.resets) < 120; };

/** A moment, for the AIs or in the interface's language: "14:20", or "Mon 14:20" when it is not today. */
export function autoWhen(unix: number, lang = "en-GB"): string {
  const d = new Date(unix * 1000), hm = d.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
  return d.toDateString() === new Date().toDateString() ? hm : `${d.toLocaleDateString(lang, { weekday: "short" })} ${hm}`;
}

/** Stops Grok's turn: Ctrl+C, which would end its program when it is free. With a message waiting in it the first one only takes that up. */
function stopGrok(m: Member) {
  const p = m.pty, press = () => { if (m.pty === p && m.busy) p?.write("\x03"); };
  press();
  setTimeout(press, 1500);
}
/** Stops an AI's turn (Esc) and its helpers: Claude's by its own "stop all agents" keys, pressed twice as it asks. */
export function stopTurn(m: Member, sure = false) {
  const p = m.pty;
  if (!p) return;
  const works = autoWorking(m) || m.state === "busy";
  if (m.kind === "grok") stopGrok(m);
  else if (works || (sure && (m.kind === "claude" || !helpersOf(m)))) p.write("\x1b"); // (a free one of the others takes Esc for "edit the last message")
  if (m.kind !== "claude" && helpersOf(m)) setTimeout(() => { if (m.pty === p && !autoWorking(m) && helpersOf(m)) stopHelpers(m); }, works ? 4500 : 0); // once its own turn has ended
  if (m.kind !== "claude" || !subagentsRun(m)) return;
  for (const ms of [600, 1100]) setTimeout(() => { if (m.pty === p) p.write("\x18\x0b"); }, ms);
  // a stopped helper may say nothing of its end; one that lives on counts again with its next step
  setTimeout(() => { if (m.pty === p) { m.subagents = m.helperRuns = undefined; showMember(m); } }, 4000);
}

/** The helpers of the others have no stop from outside: the key reaches only the conversation on the screen. They end with
 *  its program, and being free itself it loses nothing by that: it starts again at once with its conversation. */
function stopHelpers(m: Member) {
  const id = m.tab.id;
  log(`${m.kind} [${id}:${m.id}]: ${helpersOf(m)} helpers stopped, its program starts again`);
  (tabState(id).aside ??= {})[m.id] = "Your helpers (sub-agents) were stopped before they finished: Focus restarted your program with this conversation, " +
    "so the commands you had running in the background are gone too. Do not wait for them.";
  saveTabState(id);
  void startOver(m, true);
}

/** When the autopause last stopped an AI ("<tab>:<id>"): a second Esc soon after the first opens Claude's rewind. */
export const autoStoppedAt = new Map<string, number>();
export function autoStop(m: Member, sure = false): boolean {
  const key = `${m.tab.id}:${m.id}`;
  if (!m.pty || Date.now() - (autoStoppedAt.get(key) ?? 0) < 15_000) return false;
  autoStoppedAt.set(key, Date.now());
  stopTurn(m, sure);
  return true;
}

/** It works, whatever its state says: its screen moves without a pause or its conversation's files grow, a helper's too.
 *  For the last resort only, which must not trust what failed before it. */
export function worksInFact(m: Member): boolean {
  if (!m.pty) return false;
  const now = Date.now(), out = m.outAt ?? 0;
  if ((autoWorking(m) && !asksPerson(m)) || helpersOf(m) > 0) return true;
  if (now - m.started > 15_000 && now - out < 2500 && out - (m.outSince ?? out) > 4000) return true; // (its start draws for long too)
  // the end of a turn is written too: only what comes after it counts
  const after = Math.max(now - 30_000, (m.stopAt ?? 0) + 5000, (autoStoppedAt.get(`${m.tab.id}:${m.id}`) ?? 0) + 4000);
  return (m.kind === "claude" ? claudeWroteAt(m.session, m.sub) : Math.max(m.eventAt, ...[...(m.kids?.values() ?? [])].map((k) => k.at))) > after;
}

/** The next look at an AI just told to stop at the very end of a limit. */
const autoLooks = new Map<string, NodeJS.Timeout>();
/** The last resort, at the very end of a limit: an AI at work gets one more stop; one that works on a moment after a stop
 *  is switched off with everything it started, until the limit renews. */
function autoLast(m: Member, h: AutoHold) {
  const key = `${m.tab.id}:${m.id}`, since = Date.now() - (autoStoppedAt.get(key) ?? 0);
  if (h.stopped && since > 8000) {
    h.off = true;
    log(`autopause [${key}]: works on at ${h.pct}% after a stop, switched off`);
    memberOff(m);
    postToChat(m.tab.id, "focus", tr("main.autoOff", { names: fullName(m), time: autoWhen(h.until, uiLang()) }), { quiet: true });
    return;
  }
  if (!h.stopped && autoStop(m, true)) h.stopped = true;
  clearTimeout(autoLooks.get(key));
  autoLooks.set(key, setTimeout(() => { autoLooks.delete(key); autoCheckAll(aiKey(m)); }, 9000));
}

/** One look at an AI's limits (every minute, and whenever new numbers come): over the soft line it is paused and, while it
 *  works, told to finish its step; over the hard line its turn is stopped (again if it starts working); at the very end it
 *  is switched off if it works on all the same; once the windows renew the pause goes and it is told to go on. moved: the
 *  person has just moved the lines, so a pause goes too when its window is under them now. The answer says what changed: the
 *  others hear it once for all. */
export function autoCheck(m: Member, moved = false): "held" | "back" | undefined {
  const id = m.tab.id, agent = m.id;
  const st = tabState(id), now = Date.now() / 1000, was = JSON.stringify([st.autoHold?.[agent], st.autoLet?.[agent]]);
  const lines = pauseLines(), soft = overSoft(m, lines);
  // a renewed window is watched again, and so is one under the line: the person moved the line, or reset the limit
  const let_ = (st.autoLet?.[agent] ?? []).filter((k) => soft.some((w) => sameWindow(k, w)));
  if (let_.length) (st.autoLet ??= {})[agent] = let_; else delete st.autoLet?.[agent];
  let h = st.autoHold?.[agent];
  const over = soft.filter((w) => !let_.some((k) => sameWindow(k, w)));
  if (!over.length) {
    if (h && (moved || !lines[h.kind].on)) return autoLift(m, false) ? "back" : undefined;
    const w = h && limits[aiKey(m)]?.[h.kind]; // the window that held it is another one now, or its usage fell: renewed before its time
    if (h && (now >= h.until + (m.limitAt ? 90 : 20) || // a moment after it: the account's server renews it too, Claude goes on by itself
       (w && (w.resets > h.until + 60 || (w.resets > now && w.pct < lines[h.kind].at[0]))))) return autoLift(m, true) ? "back" : undefined;
    if (JSON.stringify([h, st.autoLet?.[agent]]) !== was) saveTabState(id);
    return undefined;
  }
  const top = over.reduce((a, b) => (b.resets > a.resets ? b : a)), hard = over.some((w) => w.pct >= lines[w.kind].at[1]);
  let held = false;
  if (!h) {
    h = { kind: top.kind, pct: Math.round(top.pct), until: Math.max(...over.map((w) => w.resets)) };
    (st.autoHold ??= {})[agent] = h;
    if (!st.paused?.[agent]) {
      h.paused = held = true;
      pauseMember(id, agent, true, true);
    }
    log(`autopause [${id}] ${agent}: ${h.kind} ${h.pct}% until ${new Date(h.until * 1000).toISOString()}`);
  } else Object.assign(h, { kind: top.kind, pct: Math.round(top.pct), until: Math.max(...over.map((w) => w.resets)) });
  const helpers = !!m.pty && (m.kind === "claude" ? subagentsRun(m) : helpersOf(m) > 0), working = autoWorking(m) || helpers;
  if (over.some((w) => w.pct >= lines[w.kind].at[2]) && worksInFact(m)) autoLast(m, h);
  else if (hard && working) { if (autoStop(m)) h.stopped = true; }
  else if (working && !h.noted && !asksPerson(m)) {
    typeIn(m, `[Focus autopause] Your ${AUTO_KIND_NAME[h.kind]} usage limit is at ${h.pct}%: ` +
      `you are disconnected from the chat until it renews (about ${autoWhen(h.until)}). Finish the step you are on, leave ` +
      `the work so it can be picked up again, and end your turn - start nothing new${helpers ? ", and have your helpers finish too" : ""}. ` +
      "When the limit renews Focus connects you again and tells you to go on.");
    h.noted = true;
  }
  if (JSON.stringify([st.autoHold?.[agent], st.autoLet?.[agent]]) !== was) { saveTabState(id); autoShow(id); }
  return held ? "held" : undefined;
}

/** The autopause is over: its pause goes (not one of the person's), and with renewed limits the AI is told to go on.
 *  (Claude goes on by itself after a limit that ran out: one that did needs no word.) Turned off by the person or its line
 *  moved up, the pause just goes. true: it is in the chat again. */
function autoLift(m: Member, renewed: boolean): boolean {
  const id = m.tab.id, st = tabState(id), h = st.autoHold?.[m.id], mine = !!h?.paused && !!st.paused?.[m.id];
  if (!h) return false;
  delete st.autoHold![m.id];
  if (mine) {
    if (renewed && !isBusy(m) && (m.wentOnAt ?? 0) / 1000 < h.until) (st.autoBack ??= {})[m.id] = `Focus autopause: your usage limits renewed${h.off ? " (your program was " +
      `switched off when the ${AUTO_KIND_NAME[h.kind]} limit ran out: your step, your helpers and the commands you had running are gone)` :
      h.stopped ? ` (your turn was stopped when the ${AUTO_KIND_NAME[h.kind]} limit ran low)` : ""} - you are connected to the chat again; go on with the work you left.`;
    pauseMember(id, m.id, false, true);
  }
  log(`autopause [${id}] ${m.id}: over (${renewed ? "limits renewed" : "by the settings"})`);
  saveTabState(id);
  if (h.off) memberOn(m);
  autoShow(id);
  return mine;
}

/** Whom the autopause holds, for the window. */
const autoView = (id: string) => tabState(id).autoHold ?? {};
export function autoShow(id: string) { win?.webContents.send("auto-holds", id, autoView(id)); }

/** Every tab's AIs, one look each (only: of the account, by its aiKey, whose numbers came; moved: see autoCheck). The chat hears of a pause once: the AIs left in
 *  it do not wait for the held ones. */
export function autoCheckAll(only?: string, moved = false) {
  for (const t of tabs.values()) {
    if (t.starting) continue;
    const did = presentIn(t).filter((m) => !only || aiKey(m) === only).map((m) => ({ m, what: autoCheck(m, moved) }));
    const names = (what: string) => did.filter((x) => x.what === what).map((x) => fullName(x.m)).join(", ");
    const back = names("back"), held = new Map<string, string[]>(); // each time and who waits for it
    for (const x of did) if (x.what === "held") {
      const time = autoWhen(tabState(t.id).autoHold?.[x.m.id]?.until ?? Date.now() / 1000, uiLang());
      held.set(time, [...(held.get(time) ?? []), fullName(x.m)]);
    }
    for (const [time, who] of held) postToChat(t.id, "focus", tr("main.autoHeld", { names: who.join(", "), time }));
    if (back) postToChat(t.id, "focus", tr("main.autoBack", { names: back }), { quiet: true });
  }
  flowLimits();
}

export function registerAutopauseIpc() {
  ipcMain.handle("auto-holds", (_e, id: string) => autoView(String(id)));
  ipcMain.handle("pause-lines-get", () => ({ lines: pauseLines(), usual: USUAL, least: LEAST }));
  ipcMain.handle("pause-lines-set", (_e, kind: LimitKind, line: PauseLine) => {
    if (!KINDS.includes(kind) || !goodAt(line?.at)) return;
    saveSettings({ pauses: { ...pauseLines(), [kind]: { on: line.on === true, at: line.at } } });
    autoCheckAll(undefined, true); // a look at once: pauses go and come by the new lines
  });
}
