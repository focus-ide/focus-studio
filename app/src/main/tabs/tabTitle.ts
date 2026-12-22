// What a tab is called, and the summary of its task that its AIs keep (.duo/summary.md).
import { ipcMain } from "electron";
import * as fs from "fs";
import * as path from "path";
import { duoSave, duoState } from "../chat/chatState";
import { win } from "../core/appState";
import { tr } from "../core/strings";
import * as DG from "../git/duoGit";
import { duoGitHost } from "../git/tabVersions";
import { projectName } from "../projects/projects";
import { duoDirOf, duoOwn } from "./tabFolders";
import { type Tab, TAB_GONE, tabs } from "./tabs";

/** What the tab is called: the task's name, else where it looks. */
export const titleOf = (t: Tab): string => duoState(t.id).title || (t.review ? tr("main.reviewTitle", { branch: t.reviewBranch ?? "" }) : t.branch)
  || (t.repo ? projectName(t.repo) : tr("main.newTab"));

/** The task's name on its tab (and in the list of earlier tabs). */
export function duoSetTitle(id: string, text: string, fromWindow = false): string {
  const v = text.replace(/\s+/g, " ").trim().slice(0, 60);
  if (!v || !tabs.has(id)) return "";
  const st = duoState(id);
  st.title = v;
  duoSave(id);
  if (!fromWindow) win?.webContents.send("duo-title", id, v);
  return v;
}

/** The first user message, shortened to a title: its first line, cut at a word within 40 characters. */
export function duoTitleOf(text: string): string {
  const line = text.split(/\r?\n/).map((s) => s.trim()).find(Boolean) ?? "";
  if (line.length <= 40) return line;
  const cut = line.slice(0, 40), sp = cut.lastIndexOf(" ");
  return (sp > 20 ? cut.slice(0, sp) : cut).replace(/[\s,.;:!?-]+$/, "") + "…";
}

/** duo_summary: the task's summary (.duo/summary.md) replaced whole. */
function duoWriteSummary(id: string, text: string): string {
  const dir = duoDirOf(id);
  if (!dir || !tabs.has(id)) return TAB_GONE;
  const body = String(text ?? "").replace(/\r\n/g, "\n").trim();
  if (!body) return "Give the summary's text (Markdown): what the task is, what is done, decisions, what is left, where things are.";
  const file = path.join(duoOwn(dir), "summary.md"), tmp = `${file}.tmp`;
  try { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(tmp, body + "\n"); fs.renameSync(tmp, file); }
  catch (e) { return `The summary was not saved: ${e instanceof Error ? e.message : e}`; }
  if (duoGitHost) void DG.coverNow(duoGitHost, id, dir).catch(() => undefined); // the projects list's picture of it
  return `Saved .duo/summary.md (${body.split("\n").length} lines).`;
}

export function registerTitleIpc() {
  // the tab's name (an AI's duo_title, the user renaming the tab), the frames' layout
  ipcMain.handle("duo-title", (_e, id: string, text: string) => {
    const v = duoSetTitle(String(id), String(text ?? ""));
    return v ? `The tab is named "${v}".` : "Give a few words: the task's name.";
  });
  ipcMain.on("duo-set-title", (_e, id: string, text: string) => void duoSetTitle(String(id), String(text ?? ""), true));
  ipcMain.handle("duo-summary", (_e, id: string, text: string) => duoWriteSummary(String(id), String(text ?? "")));
}
