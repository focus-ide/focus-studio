// The window's calls about the tab's workflow: the Workflow frame, the user's answer at their square, "Stop".
import { ipcMain, shell } from "electron";
import type { FlowAnswer } from "../../flowTypes";
import { inFolder } from "../core/folders";
import { tabs } from "../tabs/tabs";
import { openOwn, own, prepareOwn, ready } from "./places";
import { cutCalls, flowConsent, flowSeen, flowShot, giveByPerson, resumeRun, sayByPerson, stopRun } from "./run";

export function registerFlowIpc() {
  prepareOwn();
  // the "+" menu: which there are, looked for each time it opens
  ipcMain.handle("flow-list", () => { const mine = own().map((x) => x.name); return { ready: ready().map((x) => x.name).filter((n) => !mine.includes(n)), own: mine }; });
  ipcMain.on("flow-folder", openOwn);
  ipcMain.handle("flow-get", (_e, id: string, seen: boolean) => (seen ? flowSeen(String(id)) : flowShot(String(id))));
  ipcMain.handle("flow-give", (_e, id: string, call: number, a: FlowAnswer) => giveByPerson(String(id), Number(call), {
    parcel: String(a?.parcel ?? ""), text: String(a?.text ?? ""), files: (a?.files ?? []).map(String), picked: (a?.picked ?? []).map(Number),
  }));
  ipcMain.handle("flow-say", (_e, id: string, square: string, call: number | undefined, text: string) => sayByPerson(String(id), String(square), call === undefined ? undefined : Number(call), String(text ?? "")));
  ipcMain.on("flow-reveal", (_e, id: string, file: string) => { const t = tabs.get(String(id)); if (t && inFolder(t.home, String(file))) shell.showItemInFolder(String(file)); });
  ipcMain.on("flow-consent", (_e, id: string, yes: boolean) => void flowConsent(String(id), yes === true));
  // a run that Focus's end interrupted: what would be made again; "" or why it does not go on
  ipcMain.handle("flow-cut", (_e, id: string) => cutCalls(String(id)));
  ipcMain.handle("flow-resume", async (_e, id: string) => { const t = tabs.get(String(id)), l = t && await resumeRun(t); return typeof l === "string" ? l : ""; });
  ipcMain.on("flow-stop", (_e, id: string, no: number) => { stopRun(String(id), undefined, Number(no)); });
}
