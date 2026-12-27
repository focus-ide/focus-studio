// The window's calls about the tab's workflow: the Workflow frame, the user's answer at their square, "Stop".
import { ipcMain, shell } from "electron";
import type { FlowAnswer, FlowPut, FlowSlot } from "../../flowTypes";
import { inFolder } from "../core/folders";
import { tabs } from "../tabs/tabs";
import { prepareOwn } from "./places";
import { cutCalls, flowClose, flowHold, flowSeen, flowShot, flowShow, giveByPerson, resumeRun, sayByPerson, setPlaces, stopRun } from "./run";

/** Files put beside the user's words, as the window tells of them. */
const puts = (v: unknown): FlowPut[] => (Array.isArray(v) ? v as FlowPut[] : []).map((f) => ({ path: String(f?.path ?? ""), ...(Number(f?.sec) > 0 ? { sec: Number(f.sec) } : {}),
  ...(f?.frames?.length ? { frames: f.frames.map(String) } : {}), ...(f?.sound ? { sound: String(f.sound) } : {}) }));

export function registerFlowIpc() {
  prepareOwn();
  ipcMain.handle("flow-get", (_e, id: string, seen: boolean) => (seen ? flowSeen(String(id)) : flowShot(String(id))));
  ipcMain.handle("flow-give", (_e, id: string, call: number, a: FlowAnswer) => giveByPerson(String(id), Number(call), {
    parcel: String(a?.parcel ?? ""), text: String(a?.text ?? ""), files: (a?.files ?? []).map(String), picked: (a?.picked ?? []).map(Number), along: puts(a?.along),
  }));
  ipcMain.handle("flow-say", (_e, id: string, no: number, square: string, call: number | undefined, text: string, files: unknown) =>
    sayByPerson(String(id), Number(no), String(square), call === undefined ? undefined : Number(call), String(text ?? ""), puts(files)));
  ipcMain.on("flow-reveal", (_e, id: string, file: string) => { const t = tabs.get(String(id)); if (t && inFolder(t.home, String(file))) shell.showItemInFolder(String(file)); });
  ipcMain.on("flow-show", (_e, id: string, no: number) => flowShow(String(id), Number(no)));
  ipcMain.on("flow-close", (_e, id: string, no: number) => flowClose(String(id), Number(no)));
  ipcMain.on("flow-hold", (_e, id: string, ids: unknown) => flowHold(String(id), (Array.isArray(ids) ? ids : []).map(String)));
  ipcMain.on("flow-places", (_e, id: string, kind: FlowSlot, n: number) => { if (Number.isInteger(n)) setPlaces(String(id), { [kind]: n }); });
  // a run that Focus's end interrupted: what would be made again; "" or why it does not go on
  ipcMain.handle("flow-cut", (_e, id: string, no: number) => cutCalls(String(id), Number(no)));
  ipcMain.handle("flow-resume", async (_e, id: string, no: number) => { const t = tabs.get(String(id)), l = t && await resumeRun(t, "", Number(no)); return typeof l === "string" ? l : ""; });
  ipcMain.on("flow-stop", (_e, id: string, no: number) => { stopRun(String(id), undefined, Number(no)); });
}
