// The messages of a tab's chat: posting, the history the AIs read, likes.
import { ipcMain } from "electron";
import { win } from "../core/appState";
import { loadSettings, saveSettings } from "../core/settings";
import { memberSend } from "../members/terminalInput";
import { setTabTitle, titleFromText } from "../tabs/tabTitle";
import { type Member, memberOf, othersOf, TAB_GONE, tabs } from "../tabs/tabs";
import { noteTeam } from "../tabs/teams";
import { addressed, messageBody, messageLine, named } from "./chatAddressing";
import { wakeMember, withNews } from "./chatDelivery";
import { keepImages, imageSize } from "./chatImages";
import { keepClips } from "./chatMedia";
import { markRead } from "./chatReading";
import { type MemberId, type MessageFrom, type ChatMedia, type ChatMsg, saveTabState, tabState } from "./chatState";

interface PostOpts {
  re?: number; images?: string[]; media?: ChatMedia[]; quiet?: boolean; ask?: boolean; now?: boolean; knows?: string; help?: ChatMsg["help"];
  to?: string[]; alarm?: string; bell?: ChatMsg["bell"]; onScheme?: boolean; consult?: number;
}
/** A message into the chat: shown in the tab, typed into the AIs it is for when they are free (knows: the AI that has it
 *  already, from its tool's answer; to: whom Focus's own word is for, when not everyone). */
export function postToChat(id: string, from: MessageFrom, text: string, o: PostOpts = {}): ChatMsg | string {
  const tab = tabs.get(id);
  if (!tab) return TAB_GONE;
  const st = tabState(id), images = o.images ?? [], media = o.media ?? [];
  const n = (st.msgs.at(-1)?.n ?? 0) + 1, body = messageBody(id, n, text.trim());
  const pics = images.length ? keepImages(id, n, images, from === "user") : { kept: [], skipped: [] };
  const clips = media.length && from === "user" ? keepClips(id, n, media) : [];
  if (!body && !pics.kept.length && !clips.length)
    return pics.skipped.length ? `Not posted: not readable image files: ${pics.skipped.join(", ")}.` : "The message is empty.";
  const m: ChatMsg = { n, from, text: body, at: Date.now() };
  if (pics.kept.length) { m.images = pics.kept; m.dims = pics.kept.map(imageSize); }
  if (clips.length) m.media = clips;
  if (pics.skipped.length) skippedImages.set(m, pics.skipped);
  if (o.re != null && st.msgs.some((x) => x.n === Number(o.re))) m.re = Number(o.re);
  if (o.quiet && from !== "user") m.quiet = true; // the user's word always wakes them
  if (o.ask) m.ask = true;
  if (o.now) m.now = true;
  if (o.help) m.help = o.help;
  if (o.alarm) m.alarm = o.alarm;
  if (o.bell) m.bell = o.bell;
  if (o.onScheme) m.onScheme = true;
  if (o.consult) m.consult = o.consult;
  const to = o.to ?? (from === "focus" ? undefined : addressed(id, from, body));
  if (to) m.to = to;
  st.msgs.push(m);
  if (!st.title && from === "user" && body) setTabTitle(id, titleFromText(body)); // the task is named by its first message
  saveTabState(id);
  win?.webContents.send("chat-msg", id, m);
  if (from !== "user" && from !== "focus") {
    markRead(id, from, []); // its own message: its cursor steps over it
    const own = memberOf(id, from);
    if (own) own.heard = undefined;
    noteTeam(id);
  }
  if (o.knows) markRead(id, o.knows, [n]);
  if (!m.quiet || m.now) for (const x of othersOf(id, from)) if (!st.paused?.[x.id] && x.id !== o.knows) wakeMember(id, x.id);
  return m;
}

/** A turn is over. The user's message reached the AI, but it posted nothing: its last words, written only in its terminal
 *  (an old conversation held there goes on that way), come to the chat as its answer. */
export function postLastWords(m: Member, words: unknown, began = 0) {
  const h = m.heard;
  if (!h || m.gone || (Date.now() - h.at < 1500 && h.at > began)) return; // just typed in: it belongs to the next turn
  m.heard = undefined;
  if (typeof words !== "string" || !words.trim() || tabState(m.tab.id).paused?.[m.id]) return;
  m.unsaid = true;
  postToChat(m.tab.id, m.id, words, { re: h.n });
}
/** The user's messages came to an AI. One that names only others needs no answer of it: its last words stay in its terminal. */
export function noteHeard(m: Member, list: ChatMsg[]) {
  const n = Math.max(0, ...list.filter((x) => x.from === "user" && named(x, m.id)).map((x) => x.n));
  if (n) m.heard = { n, at: Date.now() };
}

/** Images an AI asked for that could not be attached (told to it in chat_post's answer). */
const skippedImages = new WeakMap<ChatMsg, string[]>();
export const notAttached = (m: ChatMsg): string[] => skippedImages.get(m) ?? [];

/** The user's like (1), dislike (-1) or neither (0) on an AI's message; the AI hears of a new one. */
function reactTo(id: string, n: number, like: 1 | -1 | 0) {
  const m = tabState(id).msgs.find((x) => x.n === n);
  if (!m || m.from === "user" || m.from === "focus" || (m.like ?? 0) === like) return;
  if (like) m.like = like; else delete m.like;
  saveTabState(id);
  win?.webContents.send("chat-msg", id, m);
  const author = memberOf(id, m.from);
  if (!like || !author || tabState(id).paused?.[m.from]) return; // disconnected: the chat does not reach it
  memberSend(author, `[Focus chat] the user ${like > 0 ? "👍 liked" : "👎 disliked"} your #${n}`);
}

/** The person put an AI's question aside: it is shown as waiting no more. The AI is not told, so it does not wake. */
function putAside(id: string, n: number) {
  const m = tabState(id).msgs.find((x) => x.n === n);
  if (!m?.ask || m.aside) return;
  m.aside = true;
  saveTabState(id);
  win?.webContents.send("chat-msg", id, m);
}

const HISTORY_MAX = 60;
/** chat_history: by default what the AI has not read (after its cursor), else what follows message #after, or the
 *  latest `last` for context. What it returns counts as read; viewing the end never skips what is unread before it
 *  (the answer's "New in chat" line names those). */
export function chatHistory(id: string, agent: MemberId, o: { after?: number; last?: number; helper?: boolean } = {}): string {
  const news = (text: string) => (o.helper ? text : withNews(id, agent, text)); // a helper only looks: nothing counts as read by its AI
  const st = tabState(id);
  if (!st.msgs.length) return "The chat is empty.";
  const top = st.msgs.at(-1)!.n;
  let list: ChatMsg[], more = 0;
  if (o.last && o.last > 0) list = st.msgs.slice(-Math.min(200, Math.floor(o.last)));
  else {
    const from = o.after != null && o.after >= 0 ? Math.floor(o.after) : undefined, after = from ?? st.read?.[agent] ?? 0;
    const has = new Set(from === undefined && !o.helper ? st.seen?.[agent] : []); // what came to it in full already is not told again
    const rest = st.msgs.filter((m) => m.n > after && !has.has(m.n));
    if (!rest.length) return news(`Nothing after #${after} (the chat has #1-#${top}); chat_history(last=10) shows the latest.`);
    list = rest.slice(0, HISTORY_MAX);
    more = rest.length - list.length;
  }
  if (!o.helper) markRead(id, agent, list.map((m) => m.n));
  const text = list.map((m) => messageLine(id, m, st, agent)).join("\n") +
    (more ? `\n(${more} more after #${list.at(-1)!.n}: call chat_history again)` : "");
  return more ? text : news(text);
}

/** A whole chat counts as read by the AI (one that starts anew reads its end itself). */
export function markAllRead(id: string, agent: MemberId) {
  const st = tabState(id), top = st.msgs.at(-1)?.n ?? 0;
  if ((st.read?.[agent] ?? 0) >= top) return;
  (st.read ??= {})[agent] = top;
  if (st.seen) st.seen[agent] = [];
  saveTabState(id);
}

/** A letter from another tab: a message in this tab's chat, its AIs wake to it. */
function sendToTab(id: string, text: string): "sent" | "gone" {
  return typeof postToChat(id, "focus", text) === "string" ? "gone" : "sent";
}

export function registerChatIpc() {
  ipcMain.handle("send-to-tab", (_e, id: string, text: string) => sendToTab(id, String(text ?? "")));
  // the tab's chat
  ipcMain.handle("chat-get", (_e, id: string) => tabState(String(id)).msgs);
  const strs = (a: unknown) => (Array.isArray(a) ? a.map(String) : []);
  ipcMain.handle("chat-post", (_e, id: string, text: string, re?: number, images?: string[], media?: ChatMedia[]) => {
    if (!loadSettings().started) saveSettings({ started: true });
    return postToChat(String(id), "user", String(text ?? ""), { re, images: strs(images), media: Array.isArray(media) ? media.filter((m) => m && typeof m === "object") : [] });
  });
  ipcMain.on("chat-react", (_e, id: string, n: number, like: number) => reactTo(String(id), Number(n), like > 0 ? 1 : like < 0 ? -1 : 0));
  ipcMain.on("chat-aside", (_e, id: string, n: number) => putAside(String(id), Number(n)));
  ipcMain.handle("tab-layout", (_e, id: string) => tabState(String(id)).layout ?? loadSettings().duoLayout ?? null);
  ipcMain.on("tab-set-layout", (_e, id: string, layout: unknown) => {
    if (!layout || typeof layout !== "object" || !tabs.has(String(id))) return;
    tabState(String(id)).layout = layout;
    saveTabState(String(id));
    // the next new tab has the same sizes and the chat at the same side, nothing shown yet
    saveSettings({ duoLayout: { ...layout, set: "none", by: "focus", yt: { ...(layout as { yt?: object }).yt, open: false } } });
  });
}
