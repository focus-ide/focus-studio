// What each AI has read of the chat, and the person's pause: an AI disconnected from the chat for a while.
import { ipcMain } from "electron";
import { win } from "../core/appState";
import { tr } from "../core/strings";
import { AUTO_SOFT, autoWindows, autoShow } from "../members/autopause";
import { memberOn } from "../members/memberLifecycle";
import { isBusy } from "../members/memberState";
import { fullName, type Member, memberOf } from "../tabs/tabs";
import { wakes } from "./chatAddressing";
import { wakeMember } from "./chatDelivery";
import { markAllRead, postToChat } from "./chatMessages";
import { type MemberId, type ChatMsg, saveTabState, type TabState, tabState } from "./chatState";

/** What an AI has not taken yet: the others' messages after its read cursor that it does not have in full. */
export function unreadBy(st: TabState, agent: MemberId): ChatMsg[] {
  const read = st.read?.[agent] ?? 0, seen = new Set(st.seen?.[agent] ?? []);
  return st.msgs.filter((m) => m.n > read && m.from !== agent && !seen.has(m.n));
}

/** Messages an AI got in full (chat_history, a delivery, the user's text in a tool's answer): never delivered to it
 *  again. Its cursor moves over every one in a row that it has (and over its own messages). */
export function markRead(id: string, agent: MemberId, ns: number[]) {
  const st = tabState(id);
  const seen = new Set([...(st.seen?.[agent] ?? []), ...ns]), byN = new Map(st.msgs.map((m) => [m.n, m]));
  const was = st.read?.[agent] ?? 0;
  let cur = was;
  for (let next = byN.get(cur + 1); next && (next.from === agent || seen.has(next.n)); next = byN.get(cur + 1)) cur++;
  const rest = [...seen].filter((n) => n > cur).sort((a, b) => a - b);
  if (cur === was && rest.length === (st.seen?.[agent]?.length ?? 0)) return;
  (st.read ??= {})[agent] = cur;
  (st.seen ??= {})[agent] = rest;
  saveTabState(id);
}

/** The last message of a chat each AI was told of in its terminal (a notice; reset at Focus's start). A notice
 *  is never repeated: an agent that let it pass learns of those messages from the tools' "New in chat" line. */
export const toldUpTo = new Map<string, number>();
/** Unread messages the agent was not told of yet (none while the person keeps it disconnected from the chat). */
export function newsFor(id: string, agent: MemberId): ChatMsg[] {
  if (tabState(id).paused?.[agent]) return [];
  const told = toldUpTo.get(`${id}:${agent}`) ?? 0;
  return unreadBy(tabState(id), agent).filter((m) => m.n > told);
}
/** Something in the chat should be typed into the AI: a message that wakes it, while it works also Focus's word that the
 *  tab's folder moved, or the note on what it missed while disconnected. */
export function chatDue(m: Member): boolean {
  const id = m.tab.id, st = tabState(id);
  if (st.paused?.[m.id]) return false;
  return !!st.missed?.[m.id] || !!st.autoBack?.[m.id] || newsFor(id, m.id).some((x) => wakes(x, m.id) || (x.now && isBusy(m)));
}

/** The person (or the autopause) disconnects an AI from the chat (it works on; nothing of the chat reaches it) or
 *  connects it again. Back, what went by meanwhile is not typed in (it may be stale): its cursor moves to the end, and
 *  its next delivery names those messages in one line (missedNote); after an autopause the user's own words to it are
 *  delivered. The person's play during an autopause lets the AI go on: the windows that set it off are left alone until
 *  they renew. */
export function pauseMember(id: string, agent: MemberId, on: boolean, byAuto = false) {
  const m = memberOf(id, agent);
  if (!m) return;
  const st = tabState(id), held = byAuto || !!st.autoHold?.[agent];
  if (!on && !byAuto && st.autoHold?.[agent]) {
    const keys = autoWindows(m).filter((w) => w.pct >= AUTO_SOFT[w.kind]).map((w) => `${w.kind}:${w.resets}`), h = st.autoHold[agent]!;
    if (h.noted || h.stopped || h.off) (st.autoBack ??= {})[agent] = "The user has connected you to the chat again before your usage limit renewed: go on with the work you left.";
    (st.autoLet ??= {})[agent] = [...new Set([...(st.autoLet[agent] ?? []), ...keys])];
    delete st.autoHold[agent];
    saveTabState(id);
    autoShow(id);
    if (h.off) memberOn(m);
  }
  if (on !== !!st.paused?.[agent]) {
    if (on) (st.paused ??= {})[agent] = true;
    else {
      delete st.paused?.[agent];
      // after an autopause the user's words to it are still to be done: they are delivered as new ones
      const all = unreadBy(st, agent), keep = held ? all.filter((x) => x.from === "user" && wakes(x, agent)) : [];
      const gone = all.filter((x) => !keep.includes(x)), was = st.missed?.[agent];
      if (gone.length) (st.missed ??= {})[agent] = [Math.min(was?.[0] ?? Infinity, gone[0].n), gone.at(-1)!.n];
      if (keep.length) markRead(id, agent, gone.map((x) => x.n)); else markAllRead(id, agent);
    }
    saveTabState(id);
  }
  win?.webContents.send("members-paused", id, st.paused ?? {});
  if (!on && st.alarmOff?.[agent]) memberOn(m);
  if (!on) wakeMember(id, agent); // the note goes at once when it is free
}

/** The line an AI connected again gets once, with its next delivery: what went by while it was disconnected. told: it got
 *  the line, which is not repeated. */
export function missedNote(id: string, agent: MemberId): { line: string; told: () => void } {
  const st = tabState(id), r = st.missed?.[agent], back = st.autoBack?.[agent], aside = st.aside?.[agent];
  if ((!r && !back && !aside) || st.paused?.[agent]) return { line: "", told: () => {} };
  const told = () => { // (one that came meanwhile stays)
    if (r && st.missed?.[agent] === r) delete st.missed[agent];
    if (back && st.autoBack?.[agent] === back) delete st.autoBack[agent];
    if (aside && st.aside?.[agent] === aside) delete st.aside[agent];
    saveTabState(id);
  };
  const gone = r ? `While you were disconnected from the chat, ${r[0] === r[1] ? `message #${r[0]}` : `messages #${r[0]}-#${r[1]}`} ` +
    `went by; chat_history(after=${r[0] - 1}) shows them if you need them.` : "";
  return { line: [back, aside, gone].filter(Boolean).join(" "), told };
}

export function registerChatPauseIpc() {
  // the play/pause button of an AI's row: disconnected from the chat or connected again (kept with the tab)
  ipcMain.handle("members-paused", (_e, id: string) => tabState(String(id)).paused ?? {});
  ipcMain.on("member-pause", (_e, id: string, agent: string, paused: boolean) => {
    const m = memberOf(String(id), String(agent)), on = paused === true;
    if (!m) return;
    const was = !!tabState(m.tab.id).paused?.[m.id];
    pauseMember(m.tab.id, m.id, on);
    // the others do not wait for its answer
    if (on !== was) postToChat(m.tab.id, "focus", tr(on ? "main.paused" : "main.resumed", { names: fullName(m) }), { quiet: true, knows: m.id });
  });
}
