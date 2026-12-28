// A tab in one .zip, to go on with it on another computer (tabArchive.ts packs and unpacks).
import { app, dialog, ipcMain, shell } from "electron";
import * as fs from "fs";
import * as path from "path";
import { readTabState, saveTimers, tabStates, writeTabState } from "../chat/chatState";
import { win } from "../core/appState";
import { projectKey } from "../core/folders";
import { log } from "../core/log";
import { keepRuns } from "../flow/run";
import { downloads } from "../core/downloads";
import { tr } from "../core/strings";
import type { PartChoice, RunsChoice } from "../../tabTypes";
import { claudeHome, codexHome, subDir, subs } from "../members/subscriptions";
import * as TabArchive from "./tabArchive";
import { folderNameFor, tabOfFolder, isEarlierTab } from "./earlierTabs";
import { tabDataDir, homesRoot } from "./tabFolders";
import { copiesWithWork } from "./tidyCopy";
import { titleFromText } from "./tabTitle";

const agentHomes = (): TabArchive.AgentHomes => ({ claudeProjects: path.join(claudeHome(), "projects"), codexHome: codexHome(),
  subs: Object.fromEntries(subs().filter((x) => x.id).map((x) => [x.id, subDir(x.id)])) });
/** Files an export or import made: "Show in folder" reveals only these. */
const transferFiles = new Set<string>();
/** A transfer's progress to the window (job: the window's own id for it), at most a few times a second. */
function transferProgress(job: string) {
  let sent = -1, at = 0;
  return (done: number, total: number) => {
    const pct = total > 0 ? Math.min(99, Math.floor((done / total) * 100)) : 0;
    if (pct === sent || Date.now() - at < 200) return;
    sent = pct; at = Date.now();
    win?.webContents.send("tab-transfer", job, pct);
  };
}
const gb = (n: number) => (n / 1073741824).toFixed(1);
function transferError(e: unknown): string {
  if (e instanceof TabArchive.TransferError) {
    const v = e.code === "noSpace" ? { need: gb(Number(e.vars.need)), free: gb(Number(e.vars.free)) } : e.vars;
    return tr(`transfer.${e.code}`, v);
  }
  return tr("transfer.failed", { error: String(e instanceof Error ? e.message : e) });
}
/** An open tab's chat, picks and runs go to its folder now (its next save would come only after a pause). What comes back: the runs that cannot be written. */
function flushState(dir: string): string[] {
  const t = tabOfFolder(dir), left = t ? keepRuns(t.id) : [];
  if (!t || !tabStates.has(t.id)) return left;
  clearTimeout(saveTimers.get(t.id));
  saveTimers.delete(t.id);
  writeTabState(t.id);
  return left;
}

/** What an export takes (shown in its dialog before the place is asked). */
async function earlierTabExportInfo(dir: string): Promise<Partial<TabArchive.ExportInfo> & { copies?: { branch: string; what: string }[]; error?: string }> {
  const d = path.resolve(dir);
  if (!isEarlierTab(d)) return { error: tr("earlier.gone") };
  flushState(d);
  try { return { ...await TabArchive.exportInfo(d, agentHomes()), copies: await copiesWithWork(d).catch(() => []) }; } catch (e) { return { error: transferError(e) }; }
}

/** Export: the place is asked (Downloads, "<title>.zip"), then the tab's folder goes into it; an open one too (it is only
 *  read). {} = cancelled. */
async function exportToZip(dir: string, withMemory: boolean, parts: PartChoice[], runs: RunsChoice, job: string): Promise<{ file?: string; bytes?: number; notes?: string[]; error?: string }> {
  const d = path.resolve(dir);
  if (!isEarlierTab(d)) return { error: tr("earlier.gone") };
  flushState(d);
  const st = readTabState(d);
  const title = st?.title || titleFromText(st?.msgs.find((m) => m.from === "user")?.text ?? "") || path.basename(d);
  const r = await dialog.showSaveDialog(win!, {
    title: tr("transfer.exportTitle"), defaultPath: path.join(downloads(), `${folderNameFor(title, "Focus")}.zip`),
    filters: [{ name: "Zip", extensions: ["zip"] }],
  });
  if (r.canceled || !r.filePath) return {};
  const out = /\.zip$/i.test(r.filePath) ? r.filePath : `${r.filePath}.zip`;
  if (projectKey(out).startsWith(projectKey(d) + path.sep)) return { error: tr("transfer.exportInside") };
  for (let left = flushState(d); left.length && runs !== "none"; left = flushState(d)) { // (else an old question would go along in the place of the answer)
    const again = await dialog.showMessageBox(win!, { type: "warning", buttons: [tr("main.tryAgain"), tr("common.cancel")], defaultId: 0, cancelId: 1, noLink: true, message: tr("flow.notKept", { title: left.join(", ") }), detail: tr("flow.notKeptWhy") });
    if (again.response) return {};
  }
  try {
    const x = await TabArchive.exportTab({ dir: d, out, title, withMemory, parts, runs, homes: agentHomes(), focusVersion: app.getVersion(), onProgress: transferProgress(job) });
    transferFiles.add(out);
    const notes: string[] = [];
    if (x.left.length) notes.push(tr("transfer.runsLeft", { names: x.left.join(", ") }));
    if (x.skipped) notes.push(tr("transfer.skipped", { n: x.skipped }));
    const left = x.ais.filter((a) => !a.memory).map((a) => `${{ claude: "Claude", codex: "GPT", gemini: "Gemini" }[a.kind]} ${a.name}`.trim());
    if (withMemory && left.length) notes.push(tr("transfer.noMemoryOf", { who: left.join(", ") }));
    log(`a tab exported: ${d} -> ${out} (${x.bytes} bytes, ${x.files} files${parts.some((p) => !p.on) ? `, without ${parts.filter((p) => !p.on).map((p) => p.path).join(", ")}` : ""}, workflow runs: ${runs}${withMemory ? `, memory: ${x.ais.map((a) => `${a.kind} ${a.memory}`).join(", ")}` : ""})`);
    return { file: out, bytes: x.bytes, notes };
  } catch (e) {
    log(`a tab's export failed: ${e}`);
    return { error: transferError(e) };
  }
}

/** Import, step 1: the .zip is asked and read (not unpacked yet): its title, size, whether memory is in it. {} = cancelled. */
async function pickArchive(): Promise<{ file?: string; title?: string; bytes?: number; memory?: boolean; error?: string }> {
  const r = await dialog.showOpenDialog(win!, {
    title: tr("transfer.importTitle"), defaultPath: downloads(),
    filters: [{ name: "Focus (.zip)", extensions: ["zip"] }], properties: ["openFile"],
  });
  const file = r.canceled ? undefined : r.filePaths[0];
  if (!file) return {};
  try { const p = await TabArchive.peekTab(file); return { file, title: p.title, bytes: p.bytes, memory: p.memory }; }
  catch (e) { return { error: transferError(e) }; }
}

/** Import, step 2: unpacked as a new tab's folder (never over an existing one); its AIs' conversations go where they
 *  find them for it. */
async function importFromZip(file: string, job: string): Promise<{ dir?: string; title?: string; notes?: string[]; error?: string }> {
  try {
    const r = await TabArchive.importTab({ zip: path.resolve(file), root: homesRoot(), homes: agentHomes(), onProgress: transferProgress(job) });
    transferFiles.add(r.dir);
    fs.writeFileSync(path.join(tabDataDir(r.dir), "imported"), ""); // its files came from elsewhere (tabTrusted)
    log(`a tab imported: ${file} -> ${r.dir}${r.notes.length ? ` (${r.notes.map((n) => n.code).join(", ")})` : ""}`);
    return { dir: r.dir, title: r.title, notes: r.notes.map((n) => tr(`transfer.${n.code}`, n.vars)) };
  } catch (e) {
    log(`a tab's import failed: ${e}`);
    return { error: transferError(e) };
  }
}

export function registerTransferIpc() {
  ipcMain.handle("tab-export-info", (_e, dir: string) => earlierTabExportInfo(String(dir)));
  ipcMain.handle("tab-export", (_e, dir: string, withMemory: boolean, parts: unknown, runs: unknown, job: string) => exportToZip(String(dir), !!withMemory,
    (Array.isArray(parts) ? parts : []).map((x) => ({ path: String(x?.path ?? ""), on: x?.on === true })).filter((x) => x.path), runs === "none" ? "none" : "all", String(job)));
  ipcMain.handle("tab-import-pick", () => pickArchive());
  ipcMain.handle("tab-import", (_e, file: string, job: string) => importFromZip(String(file), String(job)));
  ipcMain.handle("tab-transfer-reveal", (_e, file: string) => { if (transferFiles.has(String(file))) shell.showItemInFolder(String(file)); });
}
