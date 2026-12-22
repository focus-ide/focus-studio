// A tab in one .zip, to go on with it on another computer (duoTransfer.ts packs and unpacks).
import { app, dialog, ipcMain, shell } from "electron";
import * as fs from "fs";
import * as path from "path";
import { duoReadState, duoSaveTimers, duoStates, duoWrite } from "../chat/chatState";
import { win } from "../core/appState";
import { projectKey } from "../core/folders";
import { log } from "../core/log";
import { home } from "../core/processes";
import { tr } from "../core/strings";
import { codexHome } from "../members/codexProgram";
import * as DT from "./duoTransfer";
import { duoFolderName, duoTabOf, isDuoProject } from "./earlierTabs";
import { duoOwn, homesRoot } from "./tabFolders";
import { duoTitleOf } from "./tabTitle";

const agentHomes = (): DT.AgentHomes => ({ claudeProjects: path.join(home, ".claude", "projects"), codexHome: codexHome() });
/** Files an export or import made: "Show in folder" reveals only these. */
const duoTransferFiles = new Set<string>();
/** A transfer's progress to the window (job: the window's own id for it), at most a few times a second. */
function duoTransferProgress(job: string) {
  let sent = -1, at = 0;
  return (done: number, total: number) => {
    const pct = total > 0 ? Math.min(99, Math.floor((done / total) * 100)) : 0;
    if (pct === sent || Date.now() - at < 200) return;
    sent = pct; at = Date.now();
    win?.webContents.send("duo-transfer", job, pct);
  };
}
const gb = (n: number) => (n / 1073741824).toFixed(1);
function duoTransferError(e: unknown): string {
  if (e instanceof DT.TransferError) {
    const v = e.code === "noSpace" ? { need: gb(Number(e.vars.need)), free: gb(Number(e.vars.free)) } : e.vars;
    return tr(`duo.xfer.${e.code}`, v);
  }
  return tr("duo.xfer.failed", { error: String(e instanceof Error ? e.message : e) });
}
/** An open tab's chat and picks go to its folder now (its next save would come only after a pause). */
function duoFlush(dir: string) {
  const t = duoTabOf(dir);
  if (!t || !duoStates.has(t.id)) return;
  clearTimeout(duoSaveTimers.get(t.id));
  duoSaveTimers.delete(t.id);
  duoWrite(t.id);
}

/** What an export takes (shown in its dialog before the place is asked). */
async function duoProjectExportInfo(dir: string): Promise<{ bytes?: number; files?: number; claude?: boolean; codex?: boolean; error?: string }> {
  const d = path.resolve(dir);
  if (!isDuoProject(d)) return { error: tr("duo.projGone") };
  duoFlush(d);
  try { return await DT.exportInfo(d, agentHomes()); } catch (e) { return { error: duoTransferError(e) }; }
}

/** Export: the place is asked (Downloads, "<title>.zip"), then the tab's folder goes into it; an open one too (it is only
 *  read). {} = cancelled. */
async function duoProjectExport(dir: string, withMemory: boolean, job: string): Promise<{ file?: string; bytes?: number; notes?: string[]; error?: string }> {
  const d = path.resolve(dir);
  if (!isDuoProject(d)) return { error: tr("duo.projGone") };
  duoFlush(d);
  const st = duoReadState(d);
  const title = st?.title || duoTitleOf(st?.msgs.find((m) => m.from === "user")?.text ?? "") || path.basename(d);
  const r = await dialog.showSaveDialog(win!, {
    title: tr("duo.exportTitle"), defaultPath: path.join(app.getPath("downloads"), `${duoFolderName(title, "Focus")}.zip`),
    filters: [{ name: "Zip", extensions: ["zip"] }],
  });
  if (r.canceled || !r.filePath) return {};
  const out = /\.zip$/i.test(r.filePath) ? r.filePath : `${r.filePath}.zip`;
  if (projectKey(out).startsWith(projectKey(d) + path.sep)) return { error: tr("duo.exportInside") };
  duoFlush(d);
  try {
    const x = await DT.exportDuo({ dir: d, out, title, withMemory, homes: agentHomes(), focusVersion: app.getVersion(), onProgress: duoTransferProgress(job) });
    duoTransferFiles.add(out);
    const notes: string[] = [];
    if (x.skipped) notes.push(tr("duo.xfer.skipped", { n: x.skipped }));
    if (withMemory && (!x.claude || !x.codex)) notes.push(tr(!x.claude && !x.codex ? "duo.xfer.noMemory" : !x.claude ? "duo.xfer.noClaude" : "duo.xfer.noCodex"));
    log(`duo exported: ${d} -> ${out} (${x.bytes} bytes, ${x.files} files${withMemory ? `, memory: claude ${x.claude}, codex ${x.codex}` : ""})`);
    return { file: out, bytes: x.bytes, notes };
  } catch (e) {
    log(`duo export failed: ${e}`);
    return { error: duoTransferError(e) };
  }
}

/** Import, step 1: the .zip is asked and read (not unpacked yet): its title, size, whether memory is in it. {} = cancelled. */
async function duoImportPick(): Promise<{ file?: string; title?: string; bytes?: number; memory?: boolean; error?: string }> {
  const r = await dialog.showOpenDialog(win!, {
    title: tr("duo.importTitle"), defaultPath: app.getPath("downloads"),
    filters: [{ name: "Focus (.zip)", extensions: ["zip"] }], properties: ["openFile"],
  });
  const file = r.canceled ? undefined : r.filePaths[0];
  if (!file) return {};
  try { const p = await DT.peekDuo(file); return { file, title: p.title, bytes: p.bytes, memory: p.memory }; }
  catch (e) { return { error: duoTransferError(e) }; }
}

/** Import, step 2: unpacked as a new tab's folder (never over an existing one); its AIs' conversations go where they
 *  find them for it. */
async function duoImport(file: string, job: string): Promise<{ dir?: string; title?: string; notes?: string[]; error?: string }> {
  try {
    const r = await DT.importDuo({ zip: path.resolve(file), root: homesRoot(), homes: agentHomes(), onProgress: duoTransferProgress(job) });
    duoTransferFiles.add(r.dir);
    fs.writeFileSync(path.join(duoOwn(r.dir), "imported"), ""); // its files came from elsewhere (tabTrusted)
    log(`duo imported: ${file} -> ${r.dir}${r.notes.length ? ` (${r.notes.map((n) => n.code).join(", ")})` : ""}`);
    return { dir: r.dir, title: r.title, notes: r.notes.map((n) => tr(`duo.xfer.${n.code}`, n.vars)) };
  } catch (e) {
    log(`duo import failed: ${e}`);
    return { error: duoTransferError(e) };
  }
}

export function registerTransferIpc() {
  ipcMain.handle("duo-project-export-info", (_e, dir: string) => duoProjectExportInfo(String(dir)));
  ipcMain.handle("duo-project-export", (_e, dir: string, withMemory: boolean, job: string) => duoProjectExport(String(dir), !!withMemory, String(job)));
  ipcMain.handle("duo-import-pick", () => duoImportPick());
  ipcMain.handle("duo-import", (_e, file: string, job: string) => duoImport(String(file), String(job)));
  ipcMain.handle("duo-transfer-reveal", (_e, file: string) => { if (duoTransferFiles.has(String(file))) shell.showItemInFolder(String(file)); });
}
