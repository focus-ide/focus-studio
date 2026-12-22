// The messages of a tab's chat: posting, the history the AIs read, likes.
import { ipcMain } from "electron";
import { win } from "../core/appState";
import { loadSettings, saveSettings } from "../core/settings";
import { memberSend } from "../members/terminalInput";
import { duoSetTitle, duoTitleOf } from "../tabs/tabTitle";
import { type Member, memberOf, othersOf, TAB_GONE, tabs } from "../tabs/tabs";
import { addressed, duoBody, duoLine, wakes } from "./chatAddressing";
import { duoWake, duoWithNews } from "./chatDelivery";
import { duoImages, duoImageSize } from "./chatImages";
import { duoMediaKeep } from "./chatMedia";
import { duoMarkRead } from "./chatReading";
import { type DuoAgent, type DuoFrom, type DuoMedia, type DuoMsg, duoSave, duoState } from "./chatState";

interface PostOpts { re?: number; images?: string[]; media?: DuoMedia[]; quiet?: boolean; ask?: boolean; now?: boolean; knows?: string }
/** A message into the chat: shown in the tab, typed into the AIs it is for when they are free (knows: the AI that has it
 *  already, from its tool's answer). */
export function duoPost(id: string, from: DuoFrom, text: string, o: PostOpts = {}): DuoMsg | string {
  const tab = tabs.get(id);
  if (!tab) return TAB_GONE;
  const st = duoState(id), images = o.images ?? [], media = o.media ?? [];
  const n = (st.msgs.at(-1)?.n ?? 0) + 1, body = duoBody(id, n, text.trim());
  const pics = images.length ? duoImages(id, n, images) : { kept: [], skipped: [] };
  const clips = media.length && from === "user" ? duoMediaKeep(id, n, media) : [];
  if (!body && !pics.kept.length && !clips.length)
    return pics.skipped.length ? `Not posted: not readable image files: ${pics.skipped.join(", ")}.` : "The message is empty.";
  const m: DuoMsg = { n, from, text: body, at: Date.now() };
  if (pics.kept.length) { m.images = pics.kept; m.dims = pics.kept.map(duoImageSize); }
  if (clips.length) m.media = clips;
  if (pics.skipped.length) duoSkipped.set(m, pics.skipped);
  if (o.re != null && st.msgs.some((x) => x.n === Number(o.re))) m.re = Number(o.re);
  if (o.quiet && from !== "user") m.quiet = true; // the user's word always wakes them
  if (o.ask) m.ask = true;
  if (o.now) m.now = true;
  const to = from === "focus" ? undefined : addressed(id, from, body);
  if (to) m.to = to;
  st.msgs.push(m);
  if (!st.title && from === "user" && body) duoSetTitle(id, duoTitleOf(body)); // the task is named by its first message
  duoSave(id);
  win?.webContents.send("duo-msg", id, m);
  if (from !== "user" && from !== "focus") {
    duoMarkRead(id, from, []); // its own message: its cursor steps over it
    const own = memberOf(id, from);
    if (own) own.heard = undefined;
  }
  if (o.knows) duoMarkRead(id, o.knows, [n]);
  if (!m.quiet || m.now) for (const x of othersOf(id, from)) if (!st.paused?.[x.id] && x.id !== o.knows) duoWake(id, x.id);
  return m;
}

/** A turn is over. The user's message reached the AI, but it posted nothing: its last words, written only in its terminal
 *  (an old conversation held there goes on that way), come to the chat as its answer. */
export function duoLastWord(m: Member, words: unknown) {
  const h = m.heard;
  if (!h || m.gone || Date.now() - h.at < 1500) return; // just typed in: it belongs to the next turn
  m.heard = undefined;
  if (typeof words !== "string" || !words.trim() || duoState(m.tab.id).paused?.[m.id]) return;
  m.unsaid = true;
  duoPost(m.tab.id, m.id, words, { re: h.n });
}
/** The user's messages that wake an AI came to it. */
export function duoHeard(m: Member, list: DuoMsg[]) {
  const n = Math.max(0, ...list.filter((x) => x.from === "user" && wakes(x, m.id)).map((x) => x.n));
  if (n) m.heard = { n, at: Date.now() };
}

/** Images an AI asked for that could not be attached (told to it in chat_post's answer). */
const duoSkipped = new WeakMap<DuoMsg, string[]>();

/** The user's like (1), dislike (-1) or neither (0) on an AI's message; the AI hears of a new one. */
function duoReact(id: string, n: number, like: 1 | -1 | 0) {
  const m = duoState(id).msgs.find((x) => x.n === n);
  if (!m || m.from === "user" || m.from === "focus" || (m.like ?? 0) === like) return;
  if (like) m.like = like; else delete m.like;
  duoSave(id);
  win?.webContents.send("duo-msg", id, m);
  const author = memberOf(id, m.from);
  if (!like || !author || duoState(id).paused?.[m.from]) return; // disconnected: the chat does not reach it
  memberSend(author, `[Focus chat] the user ${like > 0 ? "👍 liked" : "👎 disliked"} your #${n}`);
}

const DUO_HISTORY_MAX = 60;
/** chat_history: by default what the AI has not read (after its cursor), else what follows message #after, or the
 *  latest `last` for context. What it returns counts as read; viewing the end never skips what is unread before it
 *  (the answer's "New in chat" line names those). */
function duoHistory(id: string, agent: DuoAgent, o: { after?: number; last?: number; helper?: boolean } = {}): string {
  const news = (text: string) => (o.helper ? text : duoWithNews(id, agent, text)); // a helper only looks: nothing counts as read by its AI
  const st = duoState(id);
  if (!st.msgs.length) return "The chat is empty.";
  const top = st.msgs.at(-1)!.n;
  let list: DuoMsg[], more = 0;
  if (o.last && o.last > 0) list = st.msgs.slice(-Math.min(200, Math.floor(o.last)));
  else {
    const after = o.after != null && o.after >= 0 ? Math.floor(o.after) : st.read?.[agent] ?? 0;
    const rest = st.msgs.filter((m) => m.n > after);
    if (!rest.length) return news(`Nothing after #${after} (the chat has #1-#${top}); chat_history(last=10) shows the latest.`);
    list = rest.slice(0, DUO_HISTORY_MAX);
    more = rest.length - list.length;
  }
  if (!o.helper) duoMarkRead(id, agent, list.map((m) => m.n));
  const text = list.map((m) => duoLine(id, m, st, agent)).join("\n") +
    (more ? `\n(${more} more after #${list.at(-1)!.n}: call chat_history again)` : "");
  return more ? text : news(text);
}

/** A whole chat counts as read by the AI (one that starts anew reads its end itself). */
export function duoReadAll(id: string, agent: DuoAgent) {
  const st = duoState(id), top = st.msgs.at(-1)?.n ?? 0;
  if ((st.read?.[agent] ?? 0) >= top) return;
  (st.read ??= {})[agent] = top;
  if (st.seen) st.seen[agent] = [];
  duoSave(id);
}

/** A letter from another tab: a message in this tab's chat, its AIs wake to it. */
function sendToTab(id: string, text: string): "sent" | "gone" {
  return typeof duoPost(id, "focus", text) === "string" ? "gone" : "sent";
}

export function registerChatIpc() {
  ipcMain.handle("send-to-tab", (_e, id: string, text: string) => sendToTab(id, String(text ?? "")));
  // the tab's chat
  ipcMain.handle("duo-chat", (_e, id: string) => duoState(String(id)).msgs);
  const strs = (a: unknown) => (Array.isArray(a) ? a.map(String) : []);
  ipcMain.handle("duo-post", (_e, id: string, text: string, re?: number, images?: string[], media?: DuoMedia[]) =>
    duoPost(String(id), "user", String(text ?? ""), { re, images: strs(images), media: Array.isArray(media) ? media.filter((m) => m && typeof m === "object") : [] }));
  ipcMain.handle("duo-agent-post", (_e, id: string, agent: string, text: string, re?: number, images?: string[], quiet?: boolean, ask?: boolean, helper?: boolean) => {
    if (!memberOf(String(id), String(agent))) return tabs.has(String(id)) ? "You are not in this tab's chat any more." : TAB_GONE;
    const m = duoPost(String(id), String(agent), String(text ?? ""), { re, images: strs(images), quiet: quiet === true, ask: ask === true });
    if (typeof m === "string") return m;
    const skipped = duoSkipped.get(m);
    return (helper ? (x: string) => x : (x: string) => duoWithNews(String(id), String(agent), x))(`Posted to the chat as #${m.n}` +
      (m.images?.length ? ` with ${m.images.length} image(s)` : "") + (m.quiet ? " (quiet: it wakes nobody)" : "") +
      (skipped?.length ? `; not attached (not readable image files): ${skipped.join(", ")}` : "") + ".");
  });
  ipcMain.handle("duo-history", (_e, id: string, agent?: string, after?: number, last?: number, helper?: boolean) =>
    duoHistory(String(id), String(agent ?? ""), {
      after: typeof after === "number" && Number.isFinite(after) ? after : undefined,
      last: typeof last === "number" && Number.isFinite(last) ? last : undefined, helper: helper === true,
    }));
  ipcMain.on("duo-react", (_e, id: string, n: number, like: number) => duoReact(String(id), Number(n), like > 0 ? 1 : like < 0 ? -1 : 0));
  ipcMain.handle("duo-layout", (_e, id: string) => duoState(String(id)).layout ?? loadSettings().duoLayout ?? null);
  ipcMain.on("duo-set-layout", (_e, id: string, layout: unknown) => {
    if (!layout || typeof layout !== "object" || !tabs.has(String(id))) return;
    duoState(String(id)).layout = layout;
    duoSave(String(id));
    // the next new tab has the same sizes and the chat at the same side, nothing shown yet
    saveSettings({ duoLayout: { ...layout, set: "none", by: "focus", locked: false, yt: { ...(layout as { yt?: object }).yt, open: false } } });
  });
}
