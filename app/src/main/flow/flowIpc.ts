// The window's calls about the tab's workflow: the Workflow frame, the user's answer at their square, "Stop".
import { ipcMain, shell } from "electron";
import type { FlowAnswer, FlowPut } from "../../flowTypes";
import { inFolder } from "../core/folders";
import { tabs } from "../tabs/tabs";
import { prepareOwn } from "./places";
import { cutCalls, flowConsent, flowSeen, flowShot, giveByPerson, resumeRun, sayByPerson, stopRun } from "./run";

/** Files put beside the user's words, as the window tells of them. */
const puts = (v: unknown): FlowPut[] => (Array.isArray(v) ? v as FlowPut[] : []).map((f) => ({ path: String(f?.path ?? ""), ...(Number(f?.sec) > 0 ? { sec: Number(f.sec) } : {}),
  ...(f?.frames?.length ? { frames: f.frames.map(String) } : {}), ...(f?.sound ? { sound: String(f.sound) } : {}) }));

export function registerFlowIpc() {
  prepareOwn();
  ipcMain.handle("flow-get", (_e, id: string, seen: boolean) => (seen ? flowSeen(String(id)) : flowShot(String(id))));
  ipcMain.handle("flow-give", (_e, id: string, call: number, a: FlowAnswer) => giveByPerson(String(id), Number(call), {
    parcel: String(a?.parcel ?? ""), text: String(a?.text ?? ""), files: (a?.files ?? []).map(String), picked: (a?.picked ?? []).map(Number), along: puts(a?.along),
  }));
  ipcMain.handle("flow-say", (_e, id: string, square: string, call: number | undefined, text: string, files: unknown) =>
    sayByPerson(String(id), String(square), call === undefined ? undefined : Number(call), String(text ?? ""), puts(files)));
  ipcMain.on("flow-reveal", (_e, id: string, file: string) => { const t = tabs.get(String(id)); if (t && inFolder(t.home, String(file))) shell.showItemInFolder(String(file)); });
  ipcMain.on("flow-consent", (_e, id: string, yes: boolean, no: number) => void flowConsent(String(id), yes === true, Number(no)));
  // a run that Focus's end interrupted: what would be made again; "" or why it does not go on
  ipcMain.handle("flow-cut", (_e, id: string) => cutCalls(String(id)));
  ipcMain.handle("flow-resume", async (_e, id: string) => { const t = tabs.get(String(id)), l = t && await resumeRun(t); return typeof l === "string" ? l : ""; });
  ipcMain.on("flow-stop", (_e, id: string, no: number) => { stopRun(String(id), undefined, Number(no)); });
}
