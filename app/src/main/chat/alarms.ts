// The alarms of a tab: at the set moment Focus writes to the chat (and wakes those on pause), pauses AIs, or adds one more.
// The person sets them in the window over the chat (window/alarms.ts); an AI only one that writes to itself, by set_alarm.
// They ring while Focus runs with their tab open; one that was due meanwhile waits in the chat as a question.
import { ipcMain } from "electron";
import type { AiPick, AlarmInfo } from "../../tabTypes";
import { win } from "../core/appState";
import { log } from "../core/log";
import { loadSettings } from "../core/settings";
import { tr, uiLang } from "../core/strings";
import { autoShow, autoStop } from "../members/autopause";
import { memberAdd, memberOff } from "../members/memberLifecycle";
import { freeName } from "../members/memberNames";
import { asksPerson, helpersOf, isBusy } from "../members/memberState";
import { hasSubs, isSubId, lastPick, subGone } from "../members/subscriptions";
import { typeIn } from "../members/terminalInput";
import { fullName, type Member, memberOf, presentIn, type Tab, TAB_GONE, tabs } from "../tabs/tabs";
import { addressed, mentions, renamed } from "./chatAddressing";
import { postToChat } from "./chatMessages";
import { markRead, pauseMember } from "./chatReading";
import { type MemberId, saveTabState, tabState } from "./chatState";

/** Up to this late it still rings; later it is a missed one. */
const LATE = 5 * 60_000;
/** The AIs hear of a pause this long before it, when there is still time to finish a step. */
const WARN = 2 * 60_000, WARN_LEAST = 15_000;
/** The timer looks again at least this often: the computer may have slept, or its clock been set. */
const EVERY = 30_000;
const MAX_SECS = 100 * 86400 - 1, TEXT_MAX = 20_000;
/** What an AI may set for itself. */
const AI_MOST = 5, AI_TEXT = 500, AI_MINUTES = 99 * 1440;

/** Since when this Focus runs: what was due before that was missed because it was closed. */
const runsSince = Date.now();

const alarmsOf = (id: string): AlarmInfo[] => { const st = tabState(id); return Array.isArray(st.alarms) ? st.alarms : (st.alarms = []); };

/** A moment as the chat and the AIs read it: "14:20", "Mon 14:20", past a week "3 Feb 14:20". */
function moment(at: number, lang = "en-GB"): string {
  const d = new Date(at), hm = d.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
  if (d.toDateString() === new Date().toDateString()) return hm;
  return `${d.toLocaleDateString(lang, Math.abs(at - Date.now()) < 6 * 86400_000 ? { weekday: "short" } : { day: "numeric", month: "short" })} ${hm}`;
}

/** The alarms of a tab changed: kept, shown, and the timer stands at the next moment. */
function changed(id: string) {
  saveTabState(id);
  win?.webContents.send("alarms", id, alarmsOf(id));
  arm();
}

// ---- when they ring ----

let timer: NodeJS.Timeout | undefined;
/** One timer for all the open tabs: at the nearest ring or warning. */
function arm() {
  clearTimeout(timer);
  const next = [...tabs.values()].filter((t) => !t.starting).flatMap((t) => alarmsOf(t.id)).filter((a) => a.at)
    .map((a) => (a.act === "pause" && a.warn && !a.warned ? a.at! - WARN : a.at!));
  timer = next.length ? setTimeout(look, Math.max(0, Math.min(EVERY, Math.min(...next) - Date.now()))) : undefined;
}
function look() {
  for (const t of tabs.values()) if (!t.starting) lookAt(t.id);
  arm();
}
/** What is due in a tab, in the order of its moments. A pause rings however late: the AIs that go on after the computer's
 *  sleep are those it was for. */
function lookAt(id: string) {
  for (const a of alarmsOf(id).filter((x) => x.at).sort((x, y) => x.at! - y.at!)) {
    const now = Date.now();
    if (a.at! <= now) { if (a.act !== "pause" && now - a.at! >= LATE) miss(id, a, "asleep"); else ring(id, a); }
    else if (a.act === "pause" && a.warn && !a.warned && a.at! - WARN <= now) warn(id, a);
  }
}

/** A tab is up: what was due while it was closed is asked about; a pause of that time has nobody left to stop. */
export function alarmsOpened(t: Tab) {
  for (const a of alarmsOf(t.id)) {
    if (!a.at || Date.now() - a.at < LATE) continue;
    if (a.act === "pause") { off(a); changed(t.id); } else miss(t.id, a, a.at < runsSince ? "closed" : "tab");
  }
  look();
}

function off(a: AlarmInfo) { delete a.at; delete a.warned; }
function miss(id: string, a: AlarmInfo, why: NonNullable<AlarmInfo["missed"]>["why"]) {
  a.missed = { at: a.at!, why };
  off(a);
  log(`alarm ${a.id} [${id}]: missed (${why})`);
  changed(id);
}
/** It rings: the person's stays in its place, switched off; an AI's is gone. */
function ring(id: string, a: AlarmInfo) {
  off(a);
  delete a.missed;
  if (a.by) drop(id, a);
  log(`alarm ${a.id} [${id}]: rings (${a.by ? "an AI's" : a.act})`);
  try { if (a.by) sayFor(id, a, a.by); else ({ say, pause, add })[a.act](id, a); }
  catch (e) { log(`alarm ${a.id} [${id}]: ${e}`); }
  changed(id);
}
const drop = (id: string, a: AlarmInfo) => { tabState(id).alarms = alarmsOf(id).filter((x) => x !== a); };

// ---- what they do ----

const names = (list: Member[]) => list.map(fullName).join(", ");
const line = (id: string, a: AlarmInfo, text: string) => postToChat(id, "focus", text, { quiet: true, alarm: a.id });
/** A line for an AI's next delivery, after what waits there already. */
function aside(id: string, mid: MemberId, text: string) {
  const all = (tabState(id).aside ??= {});
  all[mid] = all[mid] ? `${all[mid]} ${text}` : text;
}

/** The person's text goes to the chat as their own message; those on pause (when it names somebody, only them) are connected
 *  first. An AI held by its limits stays so: a pause of the person's own over it goes when they renew. Without a text it only wakes. */
function say(id: string, a: AlarmInfo) {
  const st = tabState(id), text = a.text.trim(), to = text ? addressed(id, "user", text) : undefined, woken: Member[] = [];
  if (a.wake) for (const m of presentIn(tabs.get(id)!)) {
    if (!st.paused?.[m.id] || (to && !to.includes(m.id))) continue;
    const h = st.autoHold?.[m.id];
    if (h) {
      h.paused = true;
      if (st.alarmOff?.[m.id]) { delete st.alarmOff[m.id]; h.off = true; }
      continue;
    }
    if (!text) (st.autoBack ??= {})[m.id] = "The user's alarm connected you to the chat again: if you left work unfinished, go on with it.";
    pauseMember(id, m.id, false);
    woken.push(m);
  }
  if (woken.length || !text) {
    const m = line(id, a, woken.length ? tr("main.resumed", { names: names(woken) }) : tr("main.alarmNobody"));
    if (typeof m !== "string") for (const x of woken) markRead(id, x.id, [m.n]);
  }
  if (text) postToChat(id, "user", text, { alarm: a.id });
}

/** An AI's own alarm: its text comes back to it, and to those the text names. */
function sayFor(id: string, a: AlarmInfo, by: MemberId) {
  const m = memberOf(id, by);
  if (m) postToChat(id, "focus", tr("main.alarmBy", { name: fullName(m), text: a.text }), { to: [by, ...(addressed(id, by, a.text) ?? [])], alarm: a.id, bell: { by, name: fullName(m), at: a.at ?? Date.now(), words: a.text, rang: true } });
}

const aimed = (id: string, a: AlarmInfo) => presentIn(tabs.get(id)!).filter((m) => !a.who.length || a.who.includes(m.id));
const works = (m: Member) => !!m.pty && !asksPerson(m) && (isBusy(m) || helpersOf(m) > 0);

/** Those at work are told that the pause is near. */
function warn(id: string, a: AlarmInfo) {
  a.warned = true;
  const at = a.at!, list = at - Date.now() >= WARN_LEAST ? aimed(id, a).filter(works) : [];
  for (const m of list) typeIn(m, `[Focus alarm] At ${moment(at)}, in ${Math.max(1, Math.round((at - Date.now()) / 60_000))} min, the user's alarm switches ` +
    "your program off, with the commands and helpers you have running. Finish the step you are on, leave the work so it can be picked up again, and end your turn - start nothing new.");
  if (list.length) line(id, a, a.who.length ? tr("main.alarmWarnOf", { time: moment(at, uiLang()), names: names(list) }) : tr("main.alarmWarn", { time: moment(at, uiLang()) }));
  changed(id);
}

/** The pause holds whatever happens: the AIs are disconnected from the chat and their programs switched off, until the person
 *  (or another alarm) connects them. One that only had its turn stopped could be woken again, by a command of its own that ended. */
function pause(id: string, a: AlarmInfo) {
  const st = tabState(id), done: Member[] = [];
  for (const m of aimed(id, a)) {
    const was = !!st.paused?.[m.id], ran = !!m.pty, h = st.autoHold?.[m.id];
    const own = !!st.off?.[m.id] && !h?.off && !st.alarmOff?.[m.id]; // the person switched it off themself: it stays so afterwards
    if (h) { delete h.paused; delete h.off; autoShow(id); } // the person's own from now on: renewed limits do not lift it
    if (!was) pauseMember(id, m.id, true);
    if (!own) switchOff(m);
    if (!was || ran) done.push(m);
  }
  line(id, a, done.length ? tr("main.alarmPaused", { names: names(done) }) : tr("main.alarmNoPause"));
}
/** How long a turn has to end after its stop; then the program goes with it. */
const STOP_MS = 8000;
/** An AI's program is switched off with everything it started; at work, its turn is stopped first, so that no file is left half
 *  written. Lifting the pause switches it on again (pauseMember). */
function switchOff(m: Member) {
  const id = m.tab.id, busy = works(m), asks = !!m.pty && asksPerson(m), till = Date.now() + STOP_MS;
  (tabState(id).alarmOff ??= {})[m.id] = true;
  if (m.pty) aside(id, m.id, `At ${moment(Date.now())} the user's alarm ${busy || asks ? "stopped your turn and " : ""}switched your program off: ` +
    `${asks ? "your question to the user is closed without an answer, " : ""}${busy || asks ? "the step you were on may be unfinished, " : ""}` +
    "the commands and helpers you had running are gone.");
  if (busy) autoStop(m);
  const look = () => {
    if (memberOf(id, m.id) !== m || !tabState(id).alarmOff?.[m.id]) return; // gone, or resumed meanwhile
    if (works(m) && Date.now() < till) setTimeout(look, 500);
    else memberOff(m);
  };
  if (busy) setTimeout(look, 1000); else look();
}

/** The AI joins under the name kept for it, the text is its first message; the alarm keeps a new name for the next one. */
function add(id: string, a: AlarmInfo) {
  if (a.ai && subGone(a.ai)) { line(id, a, tr("main.alarmSubGone")); return; } // never under another one
  if (!a.name || tabs.get(id)!.members.some((m) => m.name === a.name)) rename(id, a);
  const name = a.name!, text = a.text.trim();
  memberAdd(id, a.ai ?? usual(), { alarm: a.id, name });
  if (text) postToChat(id, "user", mentions(text, name) ? text : `${name}, ${text}`, { alarm: a.id });
  rename(id, a);
}
/** The AI the person took last. */
const usual = () => lastPick(loadSettings().lastKind ?? "claude");
/** A free name for the AI it adds, in its text too. */
function rename(id: string, a: AlarmInfo) {
  const was = a.name;
  a.name = freeName(tabs.get(id)!.members.map((m) => m.name));
  if (was) a.text = renamed(a.text, was, a.name);
}

// ---- the person's window ----

const newId = (list: AlarmInfo[]) => { for (let n = Date.now(); ; n++) { const id = `a${n.toString(36)}`; if (!list.some((a) => a.id === id)) return id; } };
const fresh = (id: string): AlarmInfo => ({ id: newId(alarmsOf(id)), secs: 0, act: "say", text: "", wake: true, warn: true, who: [] });

/** What the person changed in one. The time turned on a running one stops it; an AI's own keeps being a message to it. */
function change(id: string, a: AlarmInfo, p: Partial<AlarmInfo>) {
  if (typeof p.secs === "number" && Number.isFinite(p.secs)) {
    const secs = Math.max(0, Math.min(MAX_SECS, Math.round(p.secs)));
    if (secs !== a.secs) { a.secs = secs; off(a); }
  }
  if (typeof p.text === "string") a.text = p.text.slice(0, TEXT_MAX);
  if (a.by) return;
  if (p.act === "say" || p.act === "pause" || p.act === "add") { a.act = p.act; delete a.warned; }
  if (typeof p.wake === "boolean") a.wake = p.wake;
  if (typeof p.warn === "boolean") a.warn = p.warn;
  if (Array.isArray(p.who)) a.who = p.who.map(String).filter((mid) => memberOf(id, mid));
  const ai = pickOf(p.ai);
  if (ai) a.ai = ai;
  if (a.act === "add") { a.ai ??= usual(); if (!a.name) rename(id, a); }
}
function pickOf(v: unknown): AiPick | undefined {
  const x = v as AiPick | undefined;
  if (x?.kind !== "claude" && x?.kind !== "codex" && x?.kind !== "gemini") return undefined;
  return { kind: x.kind, ...(hasSubs(x.kind) && isSubId(x.sub) ? { sub: x.sub } : {}) };
}
/** On: from now, or for the moment it had before (ms). */
function run(a: AlarmInfo, on: boolean | number) {
  off(a);
  if (typeof on === "number") {
    if (on > Date.now() && on <= Date.now() + MAX_SECS * 1000) a.at = on;
    return;
  }
  if (!on || a.secs < 1) return;
  a.at = Date.now() + a.secs * 1000;
  delete a.missed;
}
/** Taken away by the person: an AI that counted on its own one hears so. */
function remove(id: string, a: AlarmInfo) {
  drop(id, a);
  if (a.by && memberOf(id, a.by)) aside(id, a.by, `The user took off your alarm "${a.text}".`);
}

/** An AI left the tab: its alarms go with it, those for it alone stop. */
export function alarmsWithout(id: string, mid: MemberId) {
  const st = tabState(id);
  if (!st.alarms?.length) return;
  st.alarms = st.alarms.filter((a) => a.by !== mid);
  for (const a of st.alarms) if (a.who.includes(mid)) { a.who = a.who.filter((x) => x !== mid); if (!a.who.length && a.act === "pause") off(a); }
  changed(id);
}

// ---- an AI's own ----

/** set_alarm: an AI's alarm for itself, one taken off, or (nothing given) the list of its own. */
export function alarmByAi(id: string, agent: MemberId, o: { minutes?: number; text?: unknown; cancel?: unknown }): string {
  const m = memberOf(id, agent);
  if (!m) return tabs.has(id) ? "You are not in this tab's chat any more." : TAB_GONE;
  const own = () => alarmsOf(id).filter((a) => a.by === agent);
  const list = () => (own().length ? `Your alarms: ${own().map((a) => `${a.id} ${a.at ? `at ${moment(a.at)}` : "(not running)"} "${a.text}"`).join("; ")}.` : "You have no alarms.");
  const text = String(o.text ?? "").replace(/\s+/g, " ").trim(), cancel = String(o.cancel ?? "").trim();
  if (cancel) {
    const a = own().find((x) => x.id === cancel);
    if (!a) return `You have no alarm "${cancel}". ${list()}`;
    drop(id, a);
    changed(id);
    return `The alarm ${a.id} is off. ${list()}`;
  }
  if (o.minutes === undefined && !text) return list();
  if (o.minutes === undefined || !(o.minutes >= 1 && o.minutes <= AI_MINUTES)) return `Not set: minutes = in how many minutes it rings, from 1 to ${AI_MINUTES} (99 days).`;
  if (!text || text.length > AI_TEXT) return `Not set: text = what to remind you of, up to ${AI_TEXT} characters.`;
  if (own().length >= AI_MOST) return `Not set: you have ${AI_MOST} alarms already, the most an AI may have. ${list()} Take one off with cancel=<its id>.`;
  const a: AlarmInfo = { ...fresh(id), secs: Math.round(o.minutes * 60), text, by: agent };
  run(a, true);
  alarmsOf(id).push(a);
  postToChat(id, "focus", tr("main.alarmSet", { name: fullName(m), time: moment(a.at!, uiLang()), text }), { quiet: true, knows: agent, alarm: a.id, bell: { by: agent, name: fullName(m), at: a.at!, words: text } });
  changed(id);
  return `Alarm ${a.id} rings at ${moment(a.at!)}: its text comes to you in the chat then, you need not wait for it. cancel="${a.id}" takes it off. It rings only while ` +
    "Focus runs with this tab open; the user sees it and may take it off.";
}

export function registerAlarmsIpc() {
  /** A call of the window about one alarm of an open tab; the answer: the tab's alarms as they are now. */
  const about = (name: string, fn: (id: string, a: AlarmInfo, v: unknown) => void) => ipcMain.handle(name, (_e, id: string, aid: string, v: unknown) => {
    const a = tabs.has(String(id)) ? alarmsOf(String(id)).find((x) => x.id === aid) : undefined;
    if (a) { fn(String(id), a, v); changed(String(id)); }
  });
  ipcMain.handle("alarms-get", (_e, id: string) => (tabs.has(String(id)) ? alarmsOf(String(id)) : []));
  ipcMain.handle("alarm-new", (_e, id: string) => {
    if (!tabs.has(String(id))) return undefined;
    const a = fresh(String(id));
    alarmsOf(String(id)).push(a);
    changed(String(id));
    return a.id;
  });
  about("alarm-set", (id, a, p) => change(id, a, (p ?? {}) as Partial<AlarmInfo>));
  about("alarm-run", (_id, a, on) => run(a, typeof on === "number" ? on : on === true));
  about("alarm-del", remove);
  /** A missed one: done now, or let be. */
  about("alarm-missed", (id, a, now) => {
    if (!a.missed) return;
    if (now === true) { ring(id, a); return; }
    delete a.missed;
    if (a.by) drop(id, a);
  });
  ipcMain.on("alarm-order", (_e, id: string, ids: unknown) => {
    if (!tabs.has(String(id)) || !Array.isArray(ids)) return;
    const at = (a: AlarmInfo) => { const n = ids.indexOf(a.id); return n < 0 ? ids.length : n; };
    alarmsOf(String(id)).sort((a, b) => at(a) - at(b));
    changed(String(id));
  });
}
