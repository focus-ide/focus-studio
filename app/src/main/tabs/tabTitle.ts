// What a tab is called, and the summary of its task that its AIs keep (.duo/summary.md).
import { ipcMain } from "electron";
import * as fs from "fs";
import * as path from "path";
import { saveTabState, tabState, type TabState } from "../chat/chatState";
import { win } from "../core/appState";
import { tr } from "../core/strings";
import * as Versions from "../git/versions";
import { versionsHost } from "../git/tabVersions";
import { projectName } from "../projects/projects";
import { tabFolderOf, tabDataDir } from "./tabFolders";
import { type Place, type Tab, TAB_GONE, tabs } from "./tabs";

/** By its template or workflow, and what it is about there: several tabs may have the same. */
function begunAs(st: TabState): string | undefined {
  const { template, flow } = st, from = template !== undefined ? template || tr("template.newTitle") : flow, about = (flow && st.flowTask) || firstWords(st);
  return !from ? undefined : about ? `${from}: ${about}` : template === undefined ? `Workflow: ${from}` : from;
}
const firstWords = (st: TabState | undefined) => titleFromText(st?.msgs.find((m) => m.from === "user")?.text ?? "");
/** What a tab is called, open or closed, wherever it is named: the task's name, else its template or workflow with what it is about, else its first words, and only then where it looks. "": there is nothing to call it by. */
export const nameOf = (st: TabState | undefined, at: Partial<Place> = st?.place ?? {}): string => st?.title || (at.review ? tr("main.reviewTitle", { branch: at.reviewBranch ?? "" }) : "")
  || (st && begunAs(st)) || firstWords(st) || at.branch || (at.repo ? projectName(at.repo) : "");
/** The same of an open one. */
export const titleOf = (t: Tab): string => nameOf(tabState(t.id), t) || tr("main.newTab");
/** The window hears what the tab is called now. */
export const tellTitle = (t: Tab) => win?.webContents.send("tab-title", t.id, titleOf(t));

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
