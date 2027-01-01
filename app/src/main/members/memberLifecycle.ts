// The AIs of a tab: joining and leaving, start and stop, switched off and on, a new conversation, a restart.
import * as fs from "fs";
import type { AiPick, MemberKind } from "../../tabTypes";
import { alarmsWithout } from "../chat/alarms";
import { screenAsks } from "../chat/chatDelivery";
import { postToChat, markAllRead } from "../chat/chatMessages";
import { saveTabState, tabState, saveMembers } from "../chat/chatState";
import { win } from "../core/appState";
import { log } from "../core/log";
import { killAll, killTree } from "../core/processes";
import { tr } from "../core/strings";
import { waitGone } from "../git/branchCopies";
import { closeCopy } from "../result/resultCopies";
import { tabResults } from "../result/resultPage";
import * as TabArchive from "../tabs/tabArchive";
import { fullName, type Member, memberInfo, memberOf, newMember, presentIn, type Tab, TAB_GONE, tabs } from "../tabs/tabs";
import { autoCheck } from "./autopause";
import { claudeSessionAt, resumable } from "./claudeSessions";
import { geminiSessionAt } from "./geminiProgram";
import { grokSessionAt } from "./grokProgram";
import { freeName } from "./memberNames";
import { asksPerson, helpersOf, isBusy, setMemberState, showMember, subagentsRun } from "./memberState";
import { startClaude } from "./startClaude";
import { startCodex } from "./startCodex";
import { cannotStart } from "./startCommon";
import { startGemini } from "./startGemini";
import { startGrok } from "./startGrok";
import { codexHome, lastPick, noteLast, subGone, subOf, subs } from "./subscriptions";

/** Processes Focus stopped itself: their exit is not shown. */
export const quietExit = new WeakSet<object>();
export const toMember = (m: Member, d: string) => win?.webContents.send("member-data", m.tab.id, m.id, d);

/** An AI's process stops; what it is stays: its name, conversation, the letters waiting for it. Its process id, to wait for. */
export function stopMember(m: Member): number[] {
  clearInterval(m.poll); clearInterval(m.again); clearTimeout(m.upTimer); clearTimeout(m.flushTimer);
  const p = m.pty, pid = p?.pid;
  if (p) quietExit.add(p);
  Object.assign(m, { again: undefined, pty: undefined, up: false, busy: false, blocked: false, ask: undefined, update: undefined, subagents: undefined, helperRuns: undefined, subCalls: undefined, ownCalls: undefined, onScreen: undefined, kids: undefined,
    subEnd: undefined, stopAt: undefined, limitAt: undefined, wentOnAt: undefined, queued: undefined, spinnerAt: undefined, sentAt: undefined, sentCmd: undefined, byHand: undefined, transcript: undefined, team: undefined, toolsAt: undefined, linking: undefined, output: "" });
  setMemberState(m, "");
  try { p?.kill(); } catch { /* gone */ }
  killTree(pid);
  if (m.tmpDir) {
    try { fs.rmSync(m.tmpDir, { recursive: true, force: true }); } catch { /* ignore */ }
    m.tmpDir = undefined;
  }
  return pid ? [pid] : [];
}

/** Starts an AI in the tab's own folder. keep: its conversation goes on whatever its age (the person's restart). */
export function startMember(m: Member, keep = false) {
  m.want = false;
  if (m.pty || m.gone) return;
  if (tabState(m.tab.id).off?.[m.id]) { showMember(m); return; } // switched off: the window hears so
  if (subGone(m)) { cannotStart(m, tr("main.subGone")); return; } // never under another one: its work may not belong there
  ({ claude: startClaude, codex: startCodex, gemini: startGemini, grok: startGrok })[m.kind](m, keep);
}

/** When its conversation was last worked in; undefined: it has none, or its program does not have it (deleted, left on another computer). */
export function conversationAt(m: Member): number | undefined {
  if (!m.session) return undefined;
  if (m.kind === "claude") return claudeSessionAt(m.session, m.sub);
  if (m.kind === "gemini") return geminiSessionAt(m.session);
  if (m.kind === "grok") return grokSessionAt(m.session);
  const f = TabArchive.findCodexRollout(codexHome(m.sub), m.session);
  try { return f ? fs.statSync(f).mtimeMs : undefined; } catch { return undefined; } // gone
}

/** Whether its conversation goes on: only within a day of its last work there, or when the tab has no chat to start from;
 *  otherwise it starts fresh, and its rules send it to the summary and the end of the chat first (goesOn). */
export function conversationOf(m: Member, keep: boolean): { resume?: string; goesOn: boolean } {
  if (m.worker) return { resume: keep ? m.session : undefined, goesOn: false };
  const talked = tabState(m.tab.id).msgs.some((x) => x.from !== "focus"), at = conversationAt(m);
  const resume = at !== undefined && (keep || !talked || resumable(at)) ? m.session : undefined;
  return { resume, goesOn: !resume && talked };
}

/** The person's "restart with the update": once the AI is free (its background agents too) it starts again and its
 *  conversation goes on; what waits for it in the chat goes to the new one. "" or why not. */
export function memberRestart(id: string, mid: string): string {
  const m = memberOf(id, mid);
  if (!m) return tr("main.noTab");
  if (!m.pty) { memberOn(m); return ""; }
  if (m.again) return "";
  let calm = 0;
  m.again = setInterval(() => {
    const working = isBusy(m) || asksPerson(m) || (m.kind === "claude" ? subagentsRun(m) : (m.kind === "gemini" || m.kind === "grok") && helpersOf(m) > 0) || Date.now() - (m.sentAt ?? 0) < 4000;
    calm = working ? 0 : calm + 1;
    if (calm < 2) return;
    log(`${m.kind} [${id}:${mid}]: restarted by the person, for its update`);
    void startOver(m, true);
  }, 1000);
  return "";
}

/** Stops an AI and starts it anew: with its conversation (keep) or an empty one. */
export async function startOver(m: Member, keep: boolean) {
  await waitGone(stopMember(m), 5000);
  if (m.gone || !tabs.has(m.tab.id)) return;
  win?.webContents.send("member-reset", m.tab.id, m.id); // before the new one's first output: the terminal is cleared
  startMember(m, keep);
}

/** Switches an AI off with everything it started (helpers, commands, servers): the plug out of the socket, for one that no
 *  stop reaches. Its conversation stays; the step it was on is lost. It is off until it is switched on. */
export function memberOff(m: Member) {
  const id = m.tab.id, p = m.pty;
  (tabState(id).off ??= {})[m.id] = true;
  saveTabState(id);
  log(`${m.kind} [${id}:${m.id}]: switched off`);
  if (!p) { showMember(m); return; }
  quietExit.add(p);
  // the whole tree while its head stands: without it the rest would not be found
  killAll(p.pid, () => { if (m.pty === p) stopMember(m); });
}
/** Switched on again: its conversation goes on. */
export function memberOn(m: Member) {
  const st = tabState(m.tab.id);
  if (st.off?.[m.id] || st.alarmOff?.[m.id]) { delete st.off?.[m.id]; delete st.alarmOff?.[m.id]; saveTabState(m.tab.id); }
  void startOver(m, true);
}

/** The person starts an AI's conversation over: an empty one (the old one stays in its CLI's own history). */
export async function memberReset(id: string, mid: string): Promise<boolean> {
  const m = memberOf(id, mid);
  if (!m) return false;
  const st = tabState(id);
  delete st.off?.[mid];
  delete st.alarmOff?.[mid];
  delete st.aside?.[mid];
  delete st.autoHold?.[mid]?.off;
  m.session = undefined;
  Object.assign(m, { inbox: [], switchTo: undefined, ctx: undefined, rollout: undefined });
  log(`${m.kind} [${id}:${mid}]: reset, a new conversation`);
  await startOver(m, false);
  saveMembers(m.tab);
  return true;
}

/** An AI joins the tab: with its own name, the chat so far behind it (it reads the summary and the chat's end itself). What the
 *  person wrote while no AI was there nobody has read: the first to come gets it. */
function join(t: Tab, { kind, sub }: AiPick, name = freeName(t.members.map((x) => x.name))): Member {
  const n = Math.max(0, ...t.members.map((m) => Number(/^m(\d+)$/.exec(m.id)?.[1]) || 0)) + 1;
  const tints = presentIn(t).filter((m) => m.kind === kind).map((m) => m.tint);
  let tint = 0;
  while (tints.includes(tint)) tint++;
  const st = tabState(t.id), read = Math.max(0, ...t.members.map((x) => st.read?.[x.id] ?? 0));
  const waits = !presentIn(t).length && st.msgs.some((x) => x.n > read && x.from === "user");
  const m = newMember(t, { id: `m${n}`, kind, name, tint, sub });
  t.members.push(m);
  if (waits) (st.read ??= {})[m.id] = read;
  saveMembers(t);
  if (!waits) markAllRead(t.id, m.id);
  win?.webContents.send("members", t.id, t.members.map(memberInfo));
  log(`member ${m.id} (${kind}${sub ? `, subscription ${sub}` : ""}) joined ${t.id}`);
  return m;
}

/** The person's "+", or their alarm (the name it kept for the AI). */
export function memberAdd(id: string, ai: AiPick, by?: { alarm: string; name: string }): string {
  const t = tabs.get(id);
  if (!t) return tr("main.noTab");
  const m = join(t, subGone(ai) ? { kind: ai.kind } : ai, by?.name);
  if (!by) noteLast(m);
  postToChat(id, "focus", tr("main.joined", { name: fullName(m) }), { quiet: true, knows: m.id, alarm: by?.alarm });
  autoCheck(m); // its account may be at its limit already
  return "";
}

/** The subscription of an AI that another AI brings: the same as its own when they are of one kind, else that of the AI of this
 *  kind in the tab, else the person's last choice. */
export function pickFor(kind: MemberKind, id?: string, by?: string): AiPick {
  const here = (tabs.has(id ?? "") ? presentIn(tabs.get(id!)!) : []).filter((m) => m.kind === kind && !subGone(m));
  const near = here.find((m) => m.id === by) ?? here[0];
  return near ? { kind, sub: near.sub } : lastPick(kind);
}

/** Past this many AIs in a tab only the person adds more. */
const INVITE_TILL = 6;
/** add_ai: an AI brings others into its tab, at the person's word only (request: their words, shown in the chat). */
export function memberInvite(id: string, by: string, asked: unknown, request: string): string {
  const t = tabs.get(id), host = memberOf(id, by);
  if (!t || !host) return TAB_GONE;
  const kinds = kindsOf(asked), said = request.replace(/\s+/g, " ").trim();
  if (!kinds) return "Nobody was added. kinds: one entry for each AI, claude, codex, gemini or grok.";
  if (!said) return "Nobody was added: the user decides who joins. Ask in the chat (chat_post with needs_user=true: which AI and why); " +
    "after their yes call add_ai again with their words in request.";
  const room = INVITE_TILL - presentIn(t).length;
  if (kinds.length > room) return `Nobody was added: ${room > 0 ? `there is room for ${room} more` : "the tab is full"} (an AI can bring a tab ` +
    `up to ${INVITE_TILL} of them). More are added by the user themself, with "+" beside the AIs.`;
  const joined = kinds.map((k) => join(t, pickFor(k, id, by))), names = joined.map(fullName).join(", ");
  postToChat(id, "focus", tr("main.joinedBy", { names, by: fullName(host), said: said.length > 160 ? `${said.slice(0, 159)}…` : said }), { quiet: true });
  for (const m of joined) { markAllRead(id, m.id); autoCheck(m); }
  const under = joined.filter((m) => subs().filter((x) => x.kind === m.kind).length > 1).map((m) => `${fullName(m)} - "${subOf(m.kind, m.sub)?.name}"`);
  return `In the chat now: ${names}. They start by themselves and wait: give each its part with chat_post, by name.` +
    (under.length ? ` The subscriptions they work under: ${under.join(", ")}; an AI under another one is added by the user, with "+" beside the AIs.` : "");
}
/** The kinds an AI named in a tool's call; undefined: none, or a word that is not a kind. */
function kindsOf(list: unknown): MemberKind[] | undefined {
  const words = (Array.isArray(list) ? list : []).map((x) => String(x).trim().toLowerCase());
  return words.length && words.every((x): x is MemberKind => x === "claude" || x === "codex" || x === "gemini" || x === "grok") ? words : undefined;
}

/** An AI leaves the tab: its process stops, its messages stay. */
export function memberRemove(id: string, mid: string) {
  const t = tabs.get(id), m = memberOf(id, mid);
  if (!t || !m) return;
  stopMember(m);
  m.gone = true;
  const st = tabState(id), r = tabResults.get(id);
  for (const k of ["paused", "missed", "autoHold", "off", "alarmOff", "aside", "autoLet", "autoBack", "seen", "models"] as const) delete st[k]?.[mid];
  screenAsks.get(id)?.delete(mid);
  alarmsWithout(id, mid);
  if (r) closeCopy(r, mid);
  saveMembers(t);
  win?.webContents.send("members", id, t.members.map(memberInfo));
  postToChat(id, "focus", tr("main.left", { name: fullName(m) }), { quiet: true });
  log(`member ${mid} left ${id}`);
}
