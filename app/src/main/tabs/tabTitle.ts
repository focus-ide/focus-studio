// What a tab is called, and the summary of its task that its AIs keep (.duo/summary.md).
import { ipcMain } from "electron";
import * as fs from "fs";
import * as path from "path";
import { saveTabState, tabState } from "../chat/chatState";
import { win } from "../core/appState";
import { tr } from "../core/strings";
import * as Versions from "../git/versions";
import { versionsHost } from "../git/tabVersions";
import { projectName } from "../projects/projects";
import { tabFolderOf, tabDataDir } from "./tabFolders";
import { type Tab, TAB_GONE, tabs } from "./tabs";

const begunAs = ({ template, flow }: { template?: string; flow?: string }) => (template !== undefined ? template || tr("template.newTitle") : flow ? `Workflow: ${flow}` : undefined);
/** What the tab is called: the task's name, else where it looks, else its template or workflow. */
export const titleOf = (t: Tab): string => tabState(t.id).title || (t.review ? tr("main.reviewTitle", { branch: t.reviewBranch ?? "" }) : t.branch)
  || (t.repo ? projectName(t.repo) : begunAs(tabState(t.id)) ?? tr("main.newTab"));

/** The task's name on its tab (and in the list of earlier tabs). */
export function setTabTitle(id: string, text: string, fromWindow = false): string {
  const v = text.replace(/\s+/g, " ").trim().slice(0, 60);
  if (!v || !tabs.has(id)) return "";
  const st = tabState(id);
  st.title = v;
  saveTabState(id);
  if (!fromWindow) win?.webContents.send("tab-title", id, v);
  return v;
}

/** The first user message, shortened to a title: its first line, cut at a word within 40 characters. */
export function titleFromText(text: string): string {
  const line = text.split(/\r?\n/).map((s) => s.trim()).find(Boolean) ?? "";
  if (line.length <= 40) return line;
  const cut = line.slice(0, 40), sp = cut.lastIndexOf(" ");
  return (sp > 20 ? cut.slice(0, sp) : cut).replace(/[\s,.;:!?-]+$/, "") + "…";
}

/** duo_summary: the task's summary (.duo/summary.md) replaced whole. */
function writeSummary(id: string, text: string): string {
  const dir = tabFolderOf(id);
  if (!dir || !tabs.has(id)) return TAB_GONE;
  const body = String(text ?? "").replace(/\r\n/g, "\n").trim();
  if (!body) return "Give the summary's text (Markdown): what the task is, what is done, decisions, what is left, where things are.";
  const file = path.join(tabDataDir(dir), "summary.md"), tmp = `${file}.tmp`;
  try { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(tmp, body + "\n"); fs.renameSync(tmp, file); }
  catch (e) { return `The summary was not saved: ${e instanceof Error ? e.message : e}`; }
  if (versionsHost) void Versions.coverNow(versionsHost, id, dir).catch(() => undefined); // the projects list's picture of it
  return `Saved .duo/summary.md (${body.split("\n").length} lines).`;
}

export function registerTitleIpc() {
  // the tab's name (an AI's duo_title, the user renaming the tab), the frames' layout
  ipcMain.handle("tab-title", (_e, id: string, text: string) => {
    const v = setTabTitle(String(id), String(text ?? ""));
    return v ? `The tab is named "${v}".` : "Give a few words: the task's name.";
  });
  ipcMain.on("tab-set-title", (_e, id: string, text: string) => void setTabTitle(String(id), String(text ?? ""), true));
  ipcMain.handle("tab-summary", (_e, id: string, text: string) => writeSummary(String(id), String(text ?? "")));
}
