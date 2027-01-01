// The window's calls about the tab's workflow: the Workflow frame, the user's answer at their square, "Stop".
import { ipcMain, shell } from "electron";
import * as fs from "fs";
import type { FlowAnswer, FlowFate, FlowLet, FlowPut, FlowReturn, FlowSlot } from "../../flowTypes";
import { inFolder } from "../core/folders";
import { tabs } from "../tabs/tabs";
import { takeOver } from "../experts/cards";
import { expertsChanged } from "../experts/expertIpc";
import { carriedWords } from "./flowExperts";
import { prepareOwn } from "./places";
import { answerStrange, answerBegun, cutCalls, flowClose, flowFolder, flowHold, flowMicroskill, flowPast, flowSeen, flowShot, flowShow, giveByPerson, letByPerson, openByPerson, resumeRun, returnByPerson, sayByPerson, setPlaces, stopRun, swapExpert, tellByPerson } from "./run";

/** Files put beside the user's words, as the window tells of them. */
const puts = (v: unknown): FlowPut[] => (Array.isArray(v) ? v as FlowPut[] : []).map((f) => ({ path: String(f?.path ?? ""), ...(Number(f?.sec) > 0 ? { sec: Number(f.sec) } : {}),
  ...(f?.frames?.length ? { frames: f.frames.map(String) } : {}), ...(f?.sound ? { sound: String(f.sound) } : {}) }));

/** What a text begins with: a few lines of it. */
async function firstLines(file: string): Promise<string[]> {
  try {
    const f = await fs.promises.open(file);
    try { const { buffer, bytesRead } = await f.read(Buffer.alloc(3000), 0, 3000, 0), text = buffer.toString("utf8", 0, bytesRead); return text.includes("\0") ? [] : text.split(/\r?\n/).filter((l) => l.trim()).slice(0, 9); } finally { await f.close(); }
  } catch { return []; }
}

export function registerFlowIpc() {
  prepareOwn();
  ipcMain.handle("flow-get", (_e, id: string, seen: boolean) => (seen ? flowSeen(String(id)) : flowShot(String(id))));
  ipcMain.handle("flow-give", (_e, id: string, call: number, a: FlowAnswer) => giveByPerson(String(id), Number(call), {
    parcel: String(a?.parcel ?? ""), text: String(a?.text ?? ""), files: (a?.files ?? []).map(String), picked: (a?.picked ?? []).map(Number), along: puts(a?.along),
  }));
  ipcMain.on("flow-begun", (_e, id: string, call: number, begun: boolean) => answerBegun(String(id), Number(call), !!begun));
  ipcMain.handle("flow-say", (_e, id: string, no: number, square: string, call: number | undefined, text: string, files: unknown) =>
    sayByPerson(String(id), Number(no), String(square), call === undefined ? undefined : Number(call), String(text ?? ""), puts(files)));
  // to all who work in these runs; a remark is let be, or taken up again
  ipcMain.handle("flow-tell", (_e, id: string, runs: unknown, text: string, files: unknown) => tellByPerson(String(id), (Array.isArray(runs) ? runs : []).map(Number), String(text ?? ""), puts(files)));
  ipcMain.handle("flow-let", (_e, id: string, a: FlowLet) => letByPerson(String(id), { run: Number(a?.run), point: Number(a?.point), state: String(a?.state) as FlowFate, version: Number(a?.version), value: a?.value === undefined ? undefined : Number(a.value), count: a?.count === undefined ? undefined : Number(a.count), allow: a?.allow === true, why: String(a?.why ?? "") }));
  // back to an earlier part of the work
  ipcMain.handle("flow-back", (_e, id: string, a: FlowReturn) => returnByPerson(String(id), { run: Number(a?.run), to: String(a?.to ?? ""), text: String(a?.text ?? ""), files: puts(a?.files), must: (a?.must ?? []).map(Number), words: (a?.words ?? []).map(Number), forget: a?.forget === true, seek: a?.seek === true }));
  ipcMain.on("flow-past", (_e, id: string, on: boolean) => flowPast(String(id), on === true));
  // the first lines of a text of the tab, for its small picture in a step
  ipcMain.handle("flow-lines", (_e, id: string, file: string) => { const t = tabs.get(String(id)); return t && inFolder(t.home, String(file)) ? firstLines(String(file)) : []; });
  ipcMain.handle("flow-microskill", (_e, id: string, name: string) => flowMicroskill(String(id), String(name)));
  // the experts of the scheme: the card one came with, for the user to read; it becomes theirs; another one takes the place of one
  ipcMain.handle("flow-expert-card", (_e, id: string, expert: string) => carriedWords(flowFolder(String(id)), String(expert)));
  ipcMain.handle("flow-expert-add", (_e, id: string, expert: string, print: string) => { const why = takeOver(flowFolder(String(id)), String(expert), String(print)); expertsChanged(); return why; });
  ipcMain.handle("flow-expert-swap", (_e, id: string, expert: string, by?: string) => swapExpert(String(id), String(expert), by ? String(by) : undefined));
  ipcMain.on("flow-reveal", (_e, id: string, file: string) => { const t = tabs.get(String(id)); if (t && inFolder(t.home, String(file))) shell.showItemInFolder(String(file)); });
  ipcMain.on("flow-strange", (_e, id: string, yes: boolean) => answerStrange(String(id), yes === true));
  ipcMain.on("flow-open", (_e, id: string, name: string) => openByPerson(String(id), String(name)));
  ipcMain.on("flow-show", (_e, id: string, no: number) => flowShow(String(id), Number(no)));
  ipcMain.on("flow-close", (_e, id: string, no: number) => flowClose(String(id), Number(no)));
  ipcMain.on("flow-hold", (_e, id: string, ids: unknown) => flowHold(String(id), (Array.isArray(ids) ? ids : []).map(String)));
  ipcMain.on("flow-places", (_e, id: string, kind: FlowSlot, n: number) => { if (Number.isInteger(n)) setPlaces(String(id), { [kind]: n }); });
  // a run that Focus's end interrupted: what would be made again; "" or why it does not go on
  ipcMain.handle("flow-cut", (_e, id: string, no: number) => cutCalls(String(id), Number(no)));
  ipcMain.handle("flow-resume", async (_e, id: string, no: number) => { const t = tabs.get(String(id)), l = t && await resumeRun(t, "", Number(no)); return typeof l === "string" ? l : ""; });
  ipcMain.on("flow-stop", (_e, id: string, no: number) => { stopRun(String(id), undefined, Number(no)); });
}
