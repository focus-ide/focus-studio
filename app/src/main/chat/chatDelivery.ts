// Delivery: what is typed into an AI when something came for it, and when it is woken.
import { ipcMain } from "electron";
import { duoBoardNote } from "../board/board";
import { isBusy } from "../members/memberState";
import { flush } from "../members/terminalInput";
import { type Member, memberOf } from "../tabs/tabs";
import { duoLine, wakes } from "./chatAddressing";
import { duoHeard } from "./chatMessages";
import { duoFresh, duoMarkRead, duoMissed, duoTold, duoUnread } from "./chatReading";
import { type DuoAgent, duoState, nameOf } from "./chatState";

/** AIs of a tab whose CLI shows a menu or question for the person (read from its screen by the window). */
export const duoAsks = new Map<string, Set<DuoAgent>>();
/** The person's new word in the chat goes into a WORKING AI at once, with whatever else waits for it (one go, order
 *  kept), and so does Focus's word that the tab's folder moved: both CLIs take typed input mid-turn and hand it to the
 *  model at its next step. (flush never types into a menu or question waiting for the person.) */
export const duoSteer = (m: Member) => duoFresh(m.tab.id, m.id).some((x) => (x.from === "user" && wakes(x, m.id)) || x.now);

/** What is typed into an AI's terminal: everything that came meanwhile in ONE go, the user's messages first. Claude gets
 *  a single line naming them (their text comes with chat_history, the authors set by Focus, not as typed text; a short
 *  one-line message of the user or Focus alone comes whole); Codex gets them in full. */
export function duoTake(m: Member): string | undefined {
  const id = m.tab.id, sep = m.kind === "claude" ? " | " : "\n"; // Claude's notice stays one line
  if (duoState(id).paused?.[m.id]) return undefined;
  const chat = duoTakeChat(m), back = duoMissed(id, m.id);
  // what it missed while disconnected rides along as a line, or goes alone when nothing new came
  const text = !back ? chat : chat === undefined ? `[Focus chat] ${back}` : `${chat}${sep}${back}`;
  if (text === undefined) return undefined;
  const unsaid = m.unsaid ? "Your last answer was only in your terminal, Focus put it into the chat: answer with chat_post." : "";
  m.unsaid = undefined;
  // the user's board edits and the open frames ride along (they never wake an AI by themselves)
  return [text, unsaid, duoBoardNote(id, m.id), framesNote(m)].filter(Boolean).join(sep);
}
function duoTakeChat(m: Member): string | undefined {
  const id = m.tab.id, agent = m.id, fresh = duoFresh(id, agent);
  if (!fresh.some((x) => wakes(x, agent) || (x.now && isBusy(m)))) return undefined;
  const st = duoState(id);
  duoHeard(m, fresh);
  const order = [...fresh.filter((x) => x.from === "user"), ...fresh.filter((x) => x.from !== "user")];
  if (m.kind === "codex") {
    duoMarkRead(id, agent, order.map((x) => x.n));
    return `[Focus chat] ${order.length === 1 ? "A new message" : `${order.length} new messages, the user's first`}:\n` +
      order.map((x) => duoLine(id, x, st, agent)).join("\n");
  }
  duoTold.set(`${id}:${agent}`, Math.max(...fresh.map((x) => x.n)));
  const one = order.length === 1 ? order[0] : undefined;
  if (one && (one.from === "user" || one.from === "focus") && !one.images?.length && !one.media?.length && one.text.length <= 240 && !/[\r\n]/.test(one.text)) {
    duoMarkRead(id, agent, [one.n]);
    return `[Focus chat] ${duoLine(id, one, st, agent)}`;
  }
  const all = duoUnread(st, agent).length;
  return `[Focus chat] new: ${order.map((x) => `#${x.n} ${nameOf(id, x.from)}${x.to?.includes(agent) ? " to you" : ""}`).join(", ")}` +
    `${all > order.length ? ` (${all} unread in all)` : ""} - read them with chat_history`;
}

/** The set of frames in the AIs' half, told to an AI when it changed since it last heard: "" else. */
function framesNote(m: Member): string {
  const f = m.tab.frames;
  if (!f) return "";
  const by = f.locked ? ", chosen by the user themself: leave it" : f.by === m.id || f.by === "focus" || f.by === "user" ? "" : `, chosen by ${nameOf(m.tab.id, f.by)}`;
  const now = `set "${f.set}": ${f.frames.join(", ") || "empty"}${by}`;
  const told = (m.tab.framesTold ??= new Map()), was = told.get(m.id);
  if (was === now || (was === undefined && f.set === "none" && !f.locked)) return "";
  told.set(m.id, now);
  return `Frames now: ${now}.`;
}

/** New messages wake an AI (a moment later, so what comes together goes in together); a working one gets them when its
 *  turn is over - or at once, with the user's new word (duoSteer). */
const duoWakeTimers = new Map<string, NodeJS.Timeout>();
export function duoWake(id: string, agent: DuoAgent) {
  const k = `${id}:${agent}`;
  clearTimeout(duoWakeTimers.get(k));
  duoWakeTimers.set(k, setTimeout(() => { duoWakeTimers.delete(k); const m = memberOf(id, agent); if (m) flush(m); }, 600));
}

/** The line every tool's answer ends with when the chat has news for the AI: how many and whose, and in full each message
 *  of the user to it and Focus's word that the folder moved (they count as read: they reach a working AI mid-turn). ""
 *  when nothing is new. The server adds it to its tools' answers, the chat's answers get it here. */
export function duoNews(id: string, agent: DuoAgent): string {
  const m = memberOf(id, agent);
  if (!m) return "";
  const st = duoState(id), notes = [duoBoardNote(id, agent), framesNote(m)];
  if (st.paused?.[agent]) return notes.filter(Boolean).join("\n"); // disconnected from the chat: nothing of it comes (chat_history still works)
  const list = duoUnread(st, agent), tail = [duoMissed(id, agent), ...notes].filter(Boolean).join("\n");
  if (!list.length) return tail;
  const full = list.filter((x) => (x.from === "user" && wakes(x, agent)) || x.now);
  if (full.length) duoMarkRead(id, agent, full.map((x) => x.n));
  duoHeard(m, full);
  return `New in chat: ${list.length} (${list.map((x) => `#${x.n} ${nameOf(id, x.from)}`).join(", ")})` +
    (list.length > full.length ? " - chat_history shows them" : "") +
    full.map((x) => `\n${duoLine(id, x, st, agent)}`).join("") + (tail ? `\n${tail}` : "");
}
export const duoWithNews = (id: string, agent: DuoAgent, answer: string) => {
  const news = duoNews(id, agent);
  return news ? `${answer}\n\n${news}` : answer;
};

export function registerDeliveryIpc() {
  // the "New in chat" line of the board's and result's answers (the server's DuoNews asks for it)
  ipcMain.handle("duo-news", (_e, id: string, agent?: string) => duoNews(String(id), String(agent ?? "")));
  // which AIs show a menu for the person on their screens: nothing is typed into them; once answered, news goes on
  ipcMain.on("duo-waits", (_e, id: string, who: unknown) => {
    id = String(id);
    const now = new Set((Array.isArray(who) ? who : []).map(String).filter((a) => memberOf(id, a)));
    const was = duoAsks.get(id);
    if (now.size) duoAsks.set(id, now); else duoAsks.delete(id);
    for (const a of was ?? []) { const m = now.has(a) ? undefined : memberOf(id, a); if (m) flush(m); }
  });
}
