// Delivery: what is typed into an AI when something came for it, and when it is woken.
import { ipcMain } from "electron";
import { boardEdits, boardNote } from "../board/board";
import { isBusy } from "../members/memberState";
import { flush } from "../members/terminalInput";
import { type Member, memberOf } from "../tabs/tabs";
import { messageLine, wakes } from "./chatAddressing";
import { noteHeard } from "./chatMessages";
import { newsFor, markRead, missedNote, toldUpTo, unreadBy } from "./chatReading";
import { type MemberId, tabState, nameOf } from "./chatState";

/** AIs of a tab whose CLI shows a menu or question for the person (read from its screen by the window). */
export const screenAsks = new Map<string, Set<MemberId>>();
/** The person's new word in the chat goes into a WORKING AI at once, with whatever else waits for it (one go, order
 *  kept), and so does Focus's word that the tab's folder moved: both CLIs take typed input mid-turn and hand it to the
 *  model at its next step. (flush never types into a menu or question waiting for the person.) */
export const steersNow = (m: Member) => newsFor(m.tab.id, m.id).some((x) => (x.from === "user" && wakes(x, m.id)) || x.now);

/** What is typed into an AI's terminal: everything that came meanwhile in ONE go, the user's messages first. Claude gets
 *  a single line naming them (their text comes with chat_history, the authors set by Focus, not as typed text; a short
 *  one-line message of the user or Focus alone comes whole); the others get them in full. over: whether its Enter went to
 *  the terminal the text was put into; only then it counts as read, else all of it still waits. */
export function takeNews(m: Member): { text: string; over: (sent: boolean) => void } | undefined {
  const id = m.tab.id, sep = m.kind === "claude" ? " | " : "\n"; // Claude's notice stays one line
  if (tabState(id).paused?.[m.id]) return undefined;
  const chat = takeChat(m), back = missedNote(id, m.id);
  // what it missed while disconnected rides along as a line, or goes alone when nothing new came
  const text = !back.line ? chat?.text : !chat ? `[Focus chat] ${back.line}` : `${chat.text}${sep}${back.line}`;
  if (text === undefined) return undefined;
  const unsaid = m.unsaid ? "Your last answer was only in your terminal, Focus put it into the chat: answer with chat_post." : "";
  // the user's board edits and the open frames ride along (they never wake an AI by themselves)
  const edits = [...(boardEdits.get(id)?.get(m.id) ?? [])], frames = m.tab.framesTold?.get(m.id);
  const all = [text, unsaid, boardNote(id, m.id), framesNote(m)].filter(Boolean).join(sep);
  goingIn.add(m);
  const over = (sent: boolean) => {
    goingIn.delete(m);
    if (sent) {
      chat?.told();
      back.told();
      if (unsaid) m.unsaid = undefined;
      return;
    }
    boardEdits.get(id)?.get(m.id)?.unshift(...edits);
    if (frames === undefined) m.tab.framesTold?.delete(m.id); else m.tab.framesTold?.set(m.id, frames);
  };
  return { text: all, over };
}
/** AIs whose news is being typed in at this moment (its Enter is still to come): a tool's answer does not bring it too. */
const goingIn = new WeakSet<Member>();
function takeChat(m: Member): { text: string; told: () => void } | undefined {
  const id = m.tab.id, agent = m.id, fresh = newsFor(id, agent);
  if (!fresh.some((x) => wakes(x, agent) || (x.now && isBusy(m)))) return undefined;
  const st = tabState(id);
  const order = [...fresh.filter((x) => x.from === "user"), ...fresh.filter((x) => x.from !== "user")];
  if (m.kind !== "claude") {
    return {
      text: `[Focus chat] ${order.length === 1 ? "A new message" : `${order.length} new messages, the user's first`}:\n` +
        order.map((x) => messageLine(id, x, st, agent)).join("\n"),
      told: () => { noteHeard(m, fresh); markRead(id, agent, order.map((x) => x.n)); },
    };
  }
  const told = () => { noteHeard(m, fresh); toldUpTo.set(`${id}:${agent}`, Math.max(...fresh.map((x) => x.n))); };
  const one = order.length === 1 ? order[0] : undefined;
  if (one && (one.from === "user" || one.from === "focus") && !one.images?.length && !one.media?.length && one.text.length <= 240 && !/[\r\n]/.test(one.text)) {
    return { text: `[Focus chat] ${messageLine(id, one, st, agent)}`, told: () => { told(); markRead(id, agent, [one.n]); } };
  }
  const all = unreadBy(st, agent).length;
  const text = `[Focus chat] new: ${order.map((x) => `#${x.n} ${nameOf(id, x.from)}${x.from !== "user" && x.to?.includes(agent) ? " to you" : ""}`).join(", ")}` +
    `${all > order.length ? ` (${all} unread in all)` : ""} - read them with chat_history`;
  return { text, told };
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
 *  turn is over - or at once, with the user's new word (steersNow). */
const wakeTimers = new Map<string, NodeJS.Timeout>();
export function wakeMember(id: string, agent: MemberId) {
  const k = `${id}:${agent}`;
  clearTimeout(wakeTimers.get(k));
  wakeTimers.set(k, setTimeout(() => { wakeTimers.delete(k); const m = memberOf(id, agent); if (m) flush(m); }, 600));
}

/** The line every tool's answer ends with when the chat has news for the AI: how many and whose, and in full each message
 *  of the user to it and Focus's word that the folder moved (they count as read: they reach a working AI mid-turn). ""
 *  when nothing is new. The server adds it to its tools' answers, the chat's answers get it here. */
export function chatNews(id: string, agent: MemberId): string {
  const m = memberOf(id, agent);
  if (!m || goingIn.has(m)) return "";
  const st = tabState(id), notes = [boardNote(id, agent), framesNote(m)];
  if (st.paused?.[agent]) return notes.filter(Boolean).join("\n"); // disconnected from the chat: nothing of it comes (chat_history still works)
  const list = unreadBy(st, agent), missed = missedNote(id, agent), tail = [missed.line, ...notes].filter(Boolean).join("\n");
  missed.told();
  if (!list.length) return tail;
  const full = list.filter((x) => (x.from === "user" && wakes(x, agent)) || x.now);
  if (full.length) markRead(id, agent, full.map((x) => x.n));
  noteHeard(m, full);
  return `New in chat: ${list.length} (${list.map((x) => `#${x.n} ${nameOf(id, x.from)}`).join(", ")})` +
    (list.length > full.length ? " - chat_history shows them" : "") +
    full.map((x) => `\n${messageLine(id, x, st, agent)}`).join("") + (tail ? `\n${tail}` : "");
}
export const withNews = (id: string, agent: MemberId, answer: string) => {
  const news = chatNews(id, agent);
  return news ? `${answer}\n\n${news}` : answer;
};

export function registerDeliveryIpc() {
  // the "New in chat" line of the board's and result's answers (the server's ChatNews asks for it)
  ipcMain.handle("chat-news", (_e, id: string, agent?: string) => chatNews(String(id), String(agent ?? "")));
  // which AIs show a menu for the person on their screens: nothing is typed into them; once answered, news goes on
  ipcMain.on("members-waiting", (_e, id: string, who: unknown) => {
    id = String(id);
    const now = new Set((Array.isArray(who) ? who : []).map(String).filter((a) => memberOf(id, a)));
    const was = screenAsks.get(id);
    if (now.size) screenAsks.set(id, now); else screenAsks.delete(id);
    for (const a of was ?? []) { const m = now.has(a) ? undefined : memberOf(id, a); if (m) flush(m); }
  });
}
