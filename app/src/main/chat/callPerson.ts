// The person is called to a tab: an AI at their word (call_user) or one that cannot go on without them. A system notification;
// a click on it brings Focus to the front with that tab.
import { ipcMain, Notification } from "electron";
import { win } from "../core/appState";
import { log } from "../core/log";
import { tr } from "../core/strings";
import { fullName, memberOf, TAB_GONE, tabs } from "../tabs/tabs";
import { postToChat } from "./chatMessages";

/** The last notification of each tab: held here, also when it has gone to the system's list, or its click is lost. */
const shown = new Map<string, Notification>();
/** Those of them that stay on the screen and are there still: another one of the tab does not take their place. */
const standing = new WeakSet<Notification>();
function drop(id: string) {
  const n = shown.get(id);
  shown.delete(id);
  n?.close();
}

/** stays: on the screen until the person clicks it or closes it. */
function notify(id: string, title: string, body: string, stays: boolean) {
  if (!Notification.isSupported()) { log("no system notifications here"); return; }
  const was = shown.get(id);
  if (!stays && was && standing.has(was)) return; // the person is called to this tab already
  drop(id);
  const n = new Notification({ title, body: body.slice(0, 300), timeoutType: stays ? "never" : "default" });
  n.on("click", () => {
    drop(id);
    if (!win || win.isDestroyed()) return;
    if (win.isMinimized()) win.restore();
    win.show();
    win.moveTop();
    win.focus();
    win.webContents.send("tab-show", id);
  });
  n.on("close", () => standing.delete(n));
  if (stays) standing.add(n);
  n.on("failed", (_e, why) => log(`notification: ${why}`));
  shown.set(id, n);
  n.show();
}

const line = (s: unknown) => String(s ?? "").replace(/\s+/g, " ").trim();

/** call_user, its line in the chat: "" or why nobody is called (request: the person's words that ask for it). */
export function callLine(id: string, by: string, text: unknown, request: unknown): string {
  const m = memberOf(id, by), words = line(text), said = line(request);
  if (!tabs.has(id) || !m) return TAB_GONE;
  if (!said) return "Nobody was called: the user is called only when they asked for it ('call me when it is done'), with their words in " +
    "request. Otherwise post in the chat; a question you cannot go on without goes with chat_post, needs_user=true.";
  if (!words) return "Nobody was called: text is empty. Say in one line why you call, the user reads it in the notification.";
  postToChat(id, "focus", tr("main.called", { name: fullName(m), text: words.length > 300 ? `${words.slice(0, 299)}…` : words }), { quiet: true });
  log(`call_user [${id}:${by}]`);
  return "";
}

export function registerCallIpc() {
  ipcMain.handle("call-line", (_e, id: string, by: string, text: unknown, request: unknown) => callLine(String(id), String(by), text, request));
  ipcMain.on("notify", (_e, id: string, title: string, body: string, stays: boolean) => notify(String(id), String(title), String(body), stays === true));
  ipcMain.on("notify-seen", (_e, id: string) => drop(String(id))); // the person is in the tab: nothing to call them to
}
