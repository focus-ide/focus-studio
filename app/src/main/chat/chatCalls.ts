// The chat's own calls of the AIs (chat_post, chat_history, chat_media, set_alarm and the news their other tools' answers end with).
// The tab's server asks Focus itself for them (toolAddress.ts), not the window: that may be starting, busy or connecting
// again, and the chat is kept here anyway.
import { memberOf, TAB_GONE, tabs } from "../tabs/tabs";
import { alarmByAi } from "./alarms";
import { chatNews, withNews } from "./chatDelivery";
import { chatMedia } from "./chatMedia";
import { chatHistory, notAttached, postToChat } from "./chatMessages";

const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : undefined);

/** One call, answered in words for the AI (chat_media: JSON with the files' paths). */
export function chatCall(id: string, msg: any): string {
  const agent = String(msg?.agent ?? ""), helper = msg?.helper === true;
  if (!tabs.has(id)) return TAB_GONE;
  switch (msg?.action) {
    case "chat_post": {
      if (!memberOf(id, agent)) return "You are not in this tab's chat any more.";
      const images = Array.isArray(msg.images) ? msg.images.map(String) : [];
      const m = postToChat(id, agent, String(msg.text ?? ""), { re: num(msg.reply_to), images, quiet: msg.quiet === true, ask: msg.ask === true });
      if (typeof m === "string") return m;
      const skipped = notAttached(m), answer = `Posted to the chat as #${m.n}` + (m.images?.length ? ` with ${m.images.length} image(s)` : "") +
        (m.quiet ? " (quiet: it wakes nobody)" : "") + (skipped.length ? `; not attached (not readable image files): ${skipped.join(", ")}` : "") + ".";
      return helper ? answer : withNews(id, agent, answer);
    }
    case "chat_history": return chatHistory(id, agent, { after: num(msg.after), last: num(msg.last), helper });
    case "chat_media": return chatMedia(id, agent, Number(msg.n), Math.max(0, Number(msg.start) || 0), helper);
    case "set_alarm": {
      const answer = alarmByAi(id, agent, { minutes: num(msg.minutes), text: msg.text, cancel: msg.cancel });
      return helper ? answer : withNews(id, agent, answer);
    }
    case "chat_news": return chatNews(id, agent);
    default: return `Focus does not know the request "${msg?.action}".`;
  }
}
