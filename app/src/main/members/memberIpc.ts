// The window's calls about the AIs of a tab and their terminals.
import { ipcMain } from "electron";
import { postToChat } from "../chat/chatMessages";
import { pauseMember } from "../chat/chatReading";
import { tabState } from "../chat/chatState";
import { tr } from "../core/strings";
import { aiOf, everyoneIn, fullName, type Member, memberOf, tabs } from "../tabs/tabs";
import { stopTurn } from "./autopause";
import {
  memberAdd, memberInvite, memberOff, memberOn, memberRemove, memberReset, memberRestart, startMember,
} from "./memberLifecycle";
import { memberState } from "./memberState";
import type { GrokScreen } from "../../grokScreen";
import { takeGrokScreen } from "./grokState";
import { isSubId } from "./subscriptions";

export function registerMemberIpc() {
  // the AIs of a tab
  const size = (m: Member, cols: number, rows: number) => {
    if (!(cols > 0 && rows > 0)) return;
    m.cols = Math.round(cols); m.rows = Math.round(rows);
    try { m.pty?.resize(m.cols, m.rows); } catch { /* exited */ }
  };
  ipcMain.handle("member-add", (_e, id: string, kind: string, sub?: string) =>
    memberAdd(String(id), { kind: kind === "codex" || kind === "gemini" || kind === "grok" ? kind : "claude", ...(isSubId(sub) ? { sub } : {}) }));
  ipcMain.handle("member-invite", (_e, id: string, by: string, kinds: string[], request: string) => memberInvite(String(id), String(by), kinds, String(request ?? "")));
  ipcMain.handle("member-remove", (_e, id: string, mid: string) => memberRemove(String(id), String(mid)));
  ipcMain.handle("member-states", (_e, id: string) => {
    const t = tabs.get(String(id));
    return Object.fromEntries((t ? everyoneIn(t) : []).map((m) => [m.id, memberState(m)]));
  });
  ipcMain.on("member-start", (_e, id: string, mid: string, cols: number, rows: number) => {
    const m = aiOf(String(id), String(mid));
    if (!m) return;
    size(m, cols, rows);
    if (m.worker) return; // it starts with its first call
    if (m.tab.starting) m.want = true; // starts when the tab is ready
    else startMember(m);
  });
  ipcMain.on("member-input", (_e, id: string, mid: string, data: string) => {
    const m = aiOf(String(id), String(mid));
    if (!m) return;
    if (!m.up) m.recent = ""; // the person answered its start question (folder trust): judge only what comes next
    m.inputAt = Date.now();
    m.pty?.write(String(data ?? ""));
  });
  ipcMain.on("grok-screen", (_e, id: string, mid: string, s: GrokScreen) => { const m = aiOf(String(id), String(mid)); if (m && s && typeof s === "object") takeGrokScreen(m, s); });
  ipcMain.on("member-resize", (_e, id: string, mid: string, cols: number, rows: number) => { const m = aiOf(String(id), String(mid)); if (m) size(m, cols, rows); });
  ipcMain.handle("member-reset", (_e, id: string, mid: string) => memberReset(String(id), String(mid)));
  ipcMain.handle("member-restart", (_e, id: string, mid: string) => memberRestart(String(id), String(mid)));
  ipcMain.on("member-stop", (_e, id: string, mid: string) => { const m = aiOf(String(id), String(mid)); if (m) stopTurn(m); });
  ipcMain.on("member-off", (_e, id: string, mid: string) => {
    const m = memberOf(String(id), String(mid));
    if (!m?.pty) return;
    memberOff(m);
    postToChat(m.tab.id, "focus", tr("main.switchedOff", { names: fullName(m) }), { quiet: true });
  });
  ipcMain.on("member-on", (_e, id: string, mid: string) => {
    const m = memberOf(String(id), String(mid));
    if (!m || m.pty) return;
    const st = tabState(m.tab.id);
    if (st.autoHold?.[m.id]?.off || st.alarmOff?.[m.id]) pauseMember(m.tab.id, m.id, false); // before its limit renewed, or paused by an alarm: as with "Resume"
    else memberOn(m);
    postToChat(m.tab.id, "focus", tr("main.switchedOn", { names: fullName(m) }), { quiet: true });
  });
}
