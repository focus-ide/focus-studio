// A tab in one .zip, to go on with it on another computer (tabArchive.ts packs and unpacks).
import { app, dialog, ipcMain, shell } from "electron";
import * as fs from "fs";
import * as path from "path";
import { readTabState, saveTimers, tabStates, writeTabState } from "../chat/chatState";
import { win } from "../core/appState";
import { projectKey } from "../core/folders";
import { log } from "../core/log";
import { apartAlong } from "../flow/apart";
import { expertsAlong } from "../flow/flowExperts";
import { goAlong } from "../flow/microskills";
import { keepRuns } from "../flow/run";
import { downloads } from "../core/downloads";
import { tr } from "../core/strings";
import type { PartChoice, RunsChoice } from "../../tabTypes";
import { claudeHome, codexHome, subDir, subs } from "../members/subscriptions";
import * as TabArchive from "./tabArchive";
import { folderNameFor, tabOfFolder, isEarlierTab, titleAt } from "./earlierTabs";
import { tabDataDir, homesRoot } from "./tabFolders";
import { copiesWithWork } from "./tidyCopy";
import { nameOf } from "./tabTitle";

const agentHomes = (): TabArchive.AgentHomes => ({ claudeProjects: path.join(claudeHome(), "projects"), codexHome: codexHome(),
  subs: Object.fromEntries(subs().filter((x) => x.id).map((x) => [x.id, subDir(x.id)])) });
/** Files an export or import made: "Show in folder" reveals only these. */
const transferFiles = new Set<string>();
/** The counts, exports and imports under way (by the window's own id of each), to be stopped by it. */
const jobs = new Map<string, AbortController>();
async function stoppable<T>(job: string, fn: (stop: AbortSignal) => Promise<T>): Promise<T> {
  const it = new AbortController(), broke = (e: unknown) => { if (e instanceof Error && PACKERS.test(e.stack ?? "")) it.abort(e); };
  jobs.set(job, it);
  process.on("uncaughtException", broke);
  try { return await fn(it.signal); } finally { jobs.delete(job); process.off("uncaughtException", broke); }
}
/** An error in these that nobody caught (it fell in the middle of a stream) ends the work: it would stand still for good, without a word. */
const PACKERS = /[\\/](?:yazl|yauzl|longZip|tabArchive|sameFiles)\b/;
const stopTransfer = (job: string) => jobs.get(job)?.abort(new TabArchive.TransferError(STOPPED));
/** At the end of Focus: none of them may leave half an archive behind. */
export async function stopTransfers() {
  for (const job of jobs.keys()) stopTransfer(job);
  for (let i = 0; jobs.size && i < 20; i++) await new Promise((r) => setTimeout(r, 100));
}
export const transfersGo = () => jobs.size > 0;
const STOPPED = "stopped";
const isStopped = (e: unknown) => e instanceof TabArchive.TransferError && e.code === STOPPED;
/** Where the archive of an export goes: the place the person chose for it. */
const places = new Map<string, string>();
/** The time left is told after so long, and by how it went over the last while (ms). */
const LEARN = 6000, WHILE = 20_000;
/** A transfer's progress to the window, at most a few times a second. */
function transferProgress(job: string) {
  let sent = -1, at = 0, step: string | undefined, from = 0;
  const past: { at: number; done: number }[] = [];
  return (done: number, total: number, now?: "list" | "compare" | "pack") => {
    const time = Date.now(), pct = total > 0 ? Math.min(99, Math.floor((done / total) * 100)) : 0;
    if (now !== step || !from) { step = now; from = time; past.length = 0; sent = -1; }
    if (time - at < 200 || (pct === sent && time - at < 1000)) return;
    sent = pct; at = time;
    past.push({ at: time, done });
    while (time - past[0].at > WHILE) past.shift();
    const speed = (done - past[0].done) / (time - past[0].at), left = now !== "compare" && time - from > LEARN && speed > 0 ? Math.round((total - done) / speed / 1000) : undefined;
    win?.webContents.send("tab-transfer", job, pct, { step: now, left });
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

/** What an export takes, for its dialog: the parts come to the window as they are counted (tab-export-count), the whole at the end. {} = stopped. */
async function countExport(dir: string, job: string): Promise<Partial<TabArchive.ExportInfo> & { copies?: { branch: string; what: string }[]; error?: string }> {
  const d = path.resolve(dir);
  if (!isEarlierTab(d)) return { error: tr("earlier.gone") };
  flushState(d);
  let at = 0;
  const tell = (x: TabArchive.ExportSoFar) => {
    if (x.seen && Date.now() - at < 80) return;
    if (x.seen) at = Date.now();
    win?.webContents.send("tab-export-count", job, x);
  };
  try {
    return await stoppable(job, async (stop) => {
      const [info, copies] = await Promise.all([TabArchive.exportInfo(d, agentHomes(), { stop, tell }), copiesWithWork(d).catch(() => [])]);
      return { ...info, copies };
    });
  } catch (e) { return isStopped(e) ? {} : { error: transferError(e) }; }
}

/** Export, step 1: the place is asked (Downloads, "<title>.zip"). {} = cancelled. */
async function askPlace(dir: string, job: string): Promise<{ file?: string; error?: string }> {
  const d = path.resolve(dir);
  if (!isEarlierTab(d)) return { error: tr("earlier.gone") };
  const r = await dialog.showSaveDialog(win!, {
    title: tr("transfer.exportTitle"), defaultPath: path.join(downloads(), `${folderNameFor(titleAt(d), "Focus")}.zip`),
    filters: [{ name: "Zip", extensions: ["zip"] }],
  });
  if (r.canceled || !r.filePath) return {};
  const out = /\.zip$/i.test(r.filePath) ? r.filePath : `${r.filePath}.zip`;
  if (projectKey(out).startsWith(projectKey(d) + path.sep)) return { error: tr("transfer.exportInside") };
  places.set(job, out);
  return { file: out };
}

/** Export, step 2: the tab's folder goes into the archive; an open one too (it is only read). {} = stopped. */
async function exportToZip(dir: string, withMemory: boolean, parts: PartChoice[], runs: RunsChoice, job: string): Promise<{ file?: string; bytes?: number; notes?: string[]; error?: string }> {
  const d = path.resolve(dir), out = places.get(job);
  places.delete(job);
  if (!isEarlierTab(d) || !out) return { error: tr("earlier.gone") };
  const title = titleAt(d);
  for (let left = flushState(d); left.length && runs !== "none"; left = flushState(d)) { // (else an old question would go along in the place of the answer)
    const again = await dialog.showMessageBox(win!, { type: "warning", buttons: [tr("main.tryAgain"), tr("common.cancel")], defaultId: 0, cancelId: 1, noLink: true, message: tr("flow.notKept", { title: left.join(", ") }), detail: tr("flow.notKeptWhy") });
    if (again.response) return {};
  }
  try {
    const more = [...goAlong(d), ...await expertsAlong(d), ...(runs === "none" ? [] : apartAlong(d))];
    const x = await stoppable(job, (stop) => TabArchive.exportTab({ dir: d, out, title, withMemory, parts, runs, more, homes: agentHomes(), focusVersion: app.getVersion(), onProgress: transferProgress(job), stop }));
    transferFiles.add(out);
    const notes: string[] = [];
    if (x.left.length) notes.push(tr("transfer.runsLeft", { names: x.left.join(", ") }));
    if (x.skipped) notes.push(tr("transfer.skipped", { n: x.skipped }));
    const left = x.ais.filter((a) => !a.memory).map((a) => `${{ claude: "Claude", codex: "GPT", gemini: "Gemini", grok: "Grok" }[a.kind]} ${a.name}`.trim());
    if (withMemory && left.length) notes.push(tr("transfer.noMemoryOf", { who: left.join(", ") }));
    log(`a tab exported: ${d} -> ${out} (${x.bytes} bytes, ${x.files} files${parts.some((p) => !p.on) ? `, without ${parts.filter((p) => !p.on).map((p) => p.path).join(", ")}` : ""}, workflow runs: ${runs}${withMemory ? `, memory: ${x.ais.map((a) => `${a.kind} ${a.memory}`).join(", ")}` : ""})`);
    return { file: out, bytes: x.bytes, notes };
  } catch (e) {
    if (isStopped(e)) { log(`a tab's export stopped: ${d}`); return {}; }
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
 *  find them for it. {} = stopped. */
async function importFromZip(file: string, job: string): Promise<{ dir?: string; title?: string; notes?: string[]; error?: string }> {
  try {
    const r = await stoppable(job, (stop) => TabArchive.importTab({ zip: path.resolve(file), root: homesRoot(), homes: agentHomes(), onProgress: transferProgress(job), stop }));
    transferFiles.add(r.dir);
    fs.writeFileSync(path.join(tabDataDir(r.dir), "imported"), ""); // its files came from elsewhere (tabTrusted)
    log(`a tab imported: ${file} -> ${r.dir}${r.notes.length ? ` (${r.notes.map((n) => n.code).join(", ")})` : ""}`);
    return { dir: r.dir, title: nameOf(readTabState(r.dir)) || r.title, notes: r.notes.map((n) => tr(`transfer.${n.code}`, n.vars)) };
  } catch (e) {
    if (isStopped(e)) return {};
    log(`a tab's import failed: ${e}`);
    return { error: transferError(e) };
  }
}

export function registerTransferIpc() {
  ipcMain.handle("tab-export-info", (_e, dir: string, job: string) => countExport(String(dir), String(job)));
  ipcMain.handle("tab-export-place", (_e, dir: string, job: string) => askPlace(String(dir), String(job)));
  ipcMain.on("tab-transfer-stop", (_e, job: string) => stopTransfer(String(job)));
  ipcMain.handle("tab-export", (_e, dir: string, withMemory: boolean, parts: unknown, runs: unknown, job: string) => exportToZip(String(dir), !!withMemory,
    (Array.isArray(parts) ? parts : []).map((x) => ({ path: String(x?.path ?? ""), on: x?.on === true })).filter((x) => x.path), runs === "none" ? "none" : "all", String(job)));
  ipcMain.handle("tab-import-pick", () => pickArchive());
  ipcMain.handle("tab-import", (_e, file: string, job: string) => importFromZip(String(file), String(job)));
  ipcMain.handle("tab-transfer-reveal", (_e, file: string) => { if (transferFiles.has(String(file))) shell.showItemInFolder(String(file)); });
}
