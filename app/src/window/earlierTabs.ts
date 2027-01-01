// Earlier tabs: every tab has a folder of its own that stays after it is closed. Its row (cover, title, last worked, folder
// size) and its actions - open, rename, open the folder, move to the user's projects, export, delete to the Recycle Bin -
// shared by the "+" menu, the window with all of them and the tab's own menu.
import { lang, t } from "./i18n.js";
import { confirmYesNo, showError } from "./confirmDialogs.js";
import { h, named } from "./helpers.js";
import { BIG, ExportWindow, failed, newJob, stopExportsOf, withSteps, type ExportPage } from "./exportWindow.js";
import { transfer, type Transfer, type TransferStep } from "./transfers.js";
import type { AiMemory, HeavyPart, MemberKind, PartChoice, RunsAlong, RunsChoice } from "../tabTypes.js";

/** at: last worked on (ms); cover: file URL of .duo/cover.jpg; size: folder bytes when already known; open: has a tab. */
export interface EarlierTab { dir: string; title: string; at: number; cover?: string; size?: number; open: boolean; moved: boolean }

/** What an export takes: the files' bytes and count (without node_modules, temporary shots and the workflow runs), its heavy folders (counted in them), the bytes
 *  of the folder for temporary things that stay here, its AIs, the bytes of their conversations and the runs. */
export interface ExportInfo { bytes?: number; files?: number; tmp?: number; parts?: HeavyPart[]; ais?: AiMemory[]; memory?: number; runs?: RunsAlong; copies?: CopyWork[] }
/** The same while it is counted: what is known by now. seen: how much has been counted; has: what the tab has at all, runs: the names of those that are not over (none: it has no runs). */
export type ExportSoFar = ExportInfo & { seen?: { files: number; bytes: number }; has?: { ais: { kind: MemberKind; name: string }[]; runs?: string[] } };
/** A copy of a branch in the tab's folder with work that is not pushed: what it is, in words. */
interface CopyWork { branch: string; what: string }
export const copyWords = (l: CopyWork[]) => l.map((c) => `${c.branch} (${c.what})`).join(", ");

export interface EarlierTabsApi {
  earlierTabs(): Promise<EarlierTab[]>;
  /** The folder's bytes (computed in the background, kept a while); -1 = unreadable. */
  earlierTabSize(dir: string): Promise<number>;
  /** Its workflow runs that are not over. */
  earlierTabRuns(dir: string): Promise<string[]>;
  earlierTabCopies(dir: string): Promise<CopyWork[]>;
  /** Asks about each copy of a branch with work of its own: false when one of them stays, and the tab with it. */
  earlierTabMayGo(dir: string): Promise<boolean>;
  earlierTabRename(dir: string, title: string): Promise<string | undefined>;
  earlierTabReveal(dir: string): Promise<void>;
  /** Asks for the place itself; {} = cancelled. */
  earlierTabMove(dir: string): Promise<{ dir?: string; error?: string }>;
  earlierTabDelete(dir: string): Promise<{ error?: string }>;
  /** job: the name under which its parts come, and by which it is stopped; {} = stopped. */
  tabExportInfo(dir: string, job: string): Promise<ExportInfo & { error?: string }>;
  onTabExportCount(cb: (job: string, x: ExportSoFar) => void): void;
  /** Asks where the archive goes; {} = cancelled. */
  tabExportPlace(dir: string, job: string): Promise<{ file?: string; error?: string }>;
  /** Writes it to the place asked under this job; {} = stopped. */
  tabExport(dir: string, withMemory: boolean, parts: PartChoice[], runs: RunsChoice, job: string): Promise<{ file?: string; bytes?: number; notes?: string[]; error?: string }>;
  tabTransferStop(job: string): void;
  /** Asks for the .zip and reads it (not unpacked); {} = cancelled. */
  tabImportPick(): Promise<{ file?: string; title?: string; bytes?: number; memory?: boolean; error?: string }>;
  tabImport(file: string, job: string): Promise<{ dir?: string; title?: string; notes?: string[]; error?: string }>;
  tabTransferReveal(file: string): Promise<void>;
  onTabTransfer(cb: (job: string, pct: number, more: TransferStep) => void): void;
}

/** What the menu's items do where it is shown. */
export interface EarlierTabHost {
  /** Its tab (gone to, when open). */
  open(p: EarlierTab): void;
  /** Its open tab closes, its programs end; the copies of branches in its folder that the user keeps. */
  close(p: EarlierTab): Promise<void>;
  /** Those at work in its open tab, for a question ("" = nobody). */
  busy(p: EarlierTab): string;
  /** The page of its open tab, for its export. */
  page(p: EarlierTab): ExportPage | undefined;
  /** Renamed, moved or deleted: show the list again. */
  changed(): void;
}

export function fmtBytes(n?: number): string {
  if (n === undefined) return "…";
  if (n < 0) return "?";
  if (n < 1024 * 1024) return t("earlier.sizeKB", { n: Math.max(1, Math.round(n / 1024)) });
  if (n < 1024 * 1024 * 1024) return t("earlier.sizeMB", { n: (n / 1048576).toFixed(n < 10 * 1048576 ? 1 : 0) });
  return t("earlier.sizeGB", { n: (n / 1073741824).toFixed(1) });
}

export function fmtWhen(ms: number): string {
  const d = new Date(ms);
  return `${d.toLocaleDateString(lang(), { day: "numeric", month: "short" })} ${d.toTimeString().slice(0, 5)}`;
}

/** An earlier tab's row for a list: cover, title, last worked and size (the size fills in when computed). */
export function earlierTabRow(api: EarlierTabsApi, p: EarlierTab, host: EarlierTabHost): HTMLElement {
  const row = h("div", "dlg-row earlier-row");
  const item = h("button", "dlg-item earlier-item");
  const pic = h("span", "earlier-cover");
  if (p.cover) pic.style.backgroundImage = `url("${p.cover}")`;
  const text = h("span", "earlier-text");
  const info = h("small", "", `${p.open ? t("menu.earlierOpen") : fmtWhen(p.at)} · ${fmtBytes(p.size)}`);
  text.append(h("b", "", p.title), info);
  item.append(pic, text);
  item.title = p.dir;
  item.addEventListener("click", () => host.open(p));
  item.addEventListener("contextmenu", (e) => { e.preventDefault(); earlierTabMenu(api, p, e.clientX, e.clientY, host); });
  const more = h("button", "dlg-x", "⋯");
  named(more, t("earlier.actions"));
  more.addEventListener("click", (e) => {
    e.stopPropagation();
    const r = more.getBoundingClientRect();
    earlierTabMenu(api, p, r.left, r.bottom + 2, host);
  });
  row.append(item, more);
  if (p.size === undefined) void api.earlierTabSize(p.dir).then((n) => {
    p.size = n;
    info.textContent = `${p.open ? t("menu.earlierOpen") : fmtWhen(p.at)} · ${fmtBytes(n)}`;
  });
  return row;
}

/** All of them in a window of their own; one opened from it closes it. */
export function showEarlierTabs(api: EarlierTabsApi, host: EarlierTabHost) {
  const back = h("div", "dlg-back"), box = h("div", "dlg");
  back.append(box);
  document.body.append(back);
  const close = () => { document.removeEventListener("keydown", key); back.remove(); };
  const key = (e: KeyboardEvent) => { if (e.key === "Escape") close(); };
  document.addEventListener("keydown", key);
  back.addEventListener("mousedown", (e) => { if (e.target === back) close(); });
  const here: EarlierTabHost = { ...host, open: (p) => { close(); host.open(p); }, changed: () => void draw() };
  const draw = async () => {
    const all = await api.earlierTabs().catch(() => [] as EarlierTab[]);
    const list = h("div", "dlg-list"), bar = h("div", "dlg-actions"), imp = h("button", "dlg-secondary", t("transfer.import"));
    list.append(...(all.length ? all.map((p) => earlierTabRow(api, p, here)) : [h("p", "dlg-note", t("earlier.none"))]));
    imp.title = t("transfer.importTip");
    imp.addEventListener("click", () => void importTab(api, here));
    bar.append(imp);
    const at = box.scrollTop;
    box.replaceChildren(h("h2", "", t("earlier.all")), list, bar);
    box.scrollTop = at;
  };
  void draw();
}

let menuEl: HTMLElement | undefined;
let menuOff: ((e: Event) => void) | undefined;
function closeMenu() {
  menuEl?.remove();
  menuEl = undefined;
  if (menuOff) {
    document.removeEventListener("mousedown", menuOff, true);
    document.removeEventListener("keydown", menuOff, true);
    menuOff = undefined;
  }
}

/** The actions of a tab's folder at (x, y): open, rename, folder, move, export, delete. own: the menu of its open tab,
 *  with items of that tab first. */
export function earlierTabMenu(api: EarlierTabsApi, p: EarlierTab, x: number, y: number, host: EarlierTabHost, own?: [string, () => void][]) {
  closeMenu();
  const menu = h("div", "views-menu earlier-menu");
  menu.appendChild(h("div", "head", p.title));
  const item = (label: string, fn: () => void, tip?: string) => {
    const b = h("button", "", label);
    if (tip) b.title = tip;
    b.addEventListener("click", (e) => { e.stopPropagation(); closeMenu(); fn(); });
    menu.appendChild(b);
  };
  for (const [label, fn] of own ?? []) item(label, fn);
  if (!own) item(p.open ? t("earlier.toTab") : t("earlier.open"), () => host.open(p));
  item(t("earlier.rename"), () => void (async () => {
    const v = await askText(t("earlier.renameTitle"), p.title);
    if (v === undefined || v === p.title) return;
    const err = await api.earlierTabRename(p.dir, v);
    if (err) await showError(err);
    host.changed();
  })());
  item(t("earlier.reveal"), () => void api.earlierTabReveal(p.dir));
  if (!p.open) item(t("earlier.move"), () => void (async () => {
    const r = await api.earlierTabMove(p.dir);
    if (r.error) await showError(r.error);
    if (r.dir) host.changed();
  })(), t("earlier.moveTip"));
  item(t("transfer.export"), () => exportTab(api, p, host), t("transfer.exportTip"));
  item(t("earlier.delete"), () => void (async () => {
    const size = p.size ?? (await api.earlierTabSize(p.dir)), runs = await api.earlierTabRuns(p.dir), copies = await api.earlierTabCopies(p.dir), busy = p.open ? host.busy(p) : "";
    const text = [t(p.open ? "earlier.deleteOpenText" : "earlier.deleteText", { size: fmtBytes(size), dir: p.dir }),
      runs.length ? t("earlier.deleteRuns", { n: runs.length, names: runs.join(", ") }) : "", copies.length ? t("earlier.deleteCopies", { list: copyWords(copies) }) : "", busy ? t("earlier.deleteBusy", { who: busy }) : ""];
    if (!(await confirmYesNo(t("earlier.deleteQ", { title: p.title }), text.filter(Boolean).join("\n")))) return;
    if (!await api.earlierTabMayGo(p.dir)) return; // (nothing of the tab was touched yet)
    stopExportsOf(api, p.dir);
    if (p.open) await host.close(p);
    let wait: Transfer | undefined; // (a program may hold the folder for a while: that is not to look as if nothing went on)
    const slow = setTimeout(() => { wait = transfer(t("earlier.waits", { title: p.title }), () => t("transfer.pillDelete")); }, 1500);
    const r = await api.earlierTabDelete(p.dir).finally(() => { clearTimeout(slow); wait?.gone(); });
    if (r.error) await showError(r.error);
    host.changed();
  })());
  document.body.appendChild(menu);
  const r = menu.getBoundingClientRect();
  menu.style.left = `${Math.max(4, Math.min(x, innerWidth - r.width - 4))}px`;
  menu.style.top = `${Math.max(4, Math.min(y, innerHeight - r.height - 4))}px`;
  menuEl = menu;
  menuOff = (e: Event) => {
    if (e instanceof KeyboardEvent) { if (e.key === "Escape") { e.stopPropagation(); closeMenu(); } return; }
    if (!menu.contains(e.target as Node)) closeMenu();
  };
  document.addEventListener("mousedown", menuOff, true);
  document.addEventListener("keydown", menuOff, true);
}

/** A line of text (the tab's name): Enter or OK = the text, Esc or a click outside = undefined. */
function askText(title: string, value: string): Promise<string | undefined> {
  return new Promise((resolve) => {
    const back = h("div", "dlg-back focus-confirm");
    const box = h("div", "dlg");
    const input = h("input", "dlg-input") as HTMLInputElement;
    input.value = value;
    input.maxLength = 60;
    const bar = h("div", "confirm-bar");
    const ok = h("button", "dlg-primary", t("common.ok"));
    const no = h("button", "dlg-secondary", t("common.cancel"));
    bar.append(ok, no);
    box.append(h("h2", "", title), input, bar);
    back.appendChild(box);
    document.body.appendChild(back);
    requestAnimationFrame(() => back.classList.add("in"));
    const done = (v?: string) => {
      document.removeEventListener("keydown", key, true);
      back.classList.remove("in");
      setTimeout(() => back.remove(), 160);
      resolve(v);
    };
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); done(); }
      if (e.key === "Enter" && document.activeElement === input) { e.preventDefault(); e.stopPropagation(); done(input.value.trim() || undefined); } // on a button it is that button
    };
    document.addEventListener("keydown", key, true);
    ok.addEventListener("click", () => done(input.value.trim() || undefined));
    no.addEventListener("click", () => done());
    back.addEventListener("mousedown", (e) => { if (e.target === back) done(); });
    input.focus();
    input.select();
  });
}

// ---------- export / import: a tab's folder in one .zip, to go on with it on another computer ----------

/** An open tab is exported on its own page, which comes to the front; one whose export goes on just comes. */
function exportTab(api: EarlierTabsApi, p: EarlierTab, host: EarlierTabHost) {
  const page = p.open ? host.page(p) : undefined;
  if (page) host.open(p);
  if (!page?.window) new ExportWindow(api, p, page);
}

/** Import: the .zip (the system's Open), a question when it is big, then it unpacks as a new tab and opens. */
export async function importTab(api: EarlierTabsApi, host: EarlierTabHost) {
  const pick: Awaited<ReturnType<EarlierTabsApi["tabImportPick"]>> = await api.tabImportPick().catch(failed);
  if (pick.error) return void showError(pick.error);
  if (!pick.file) return;
  const title = pick.title ?? "", job = newJob();
  if ((pick.bytes ?? 0) > BIG && !(await confirmYesNo(t("transfer.importBigQ", { title }), t("transfer.importBigText", { size: fmtBytes(pick.bytes) })))) return;
  const it = transfer(t("transfer.importing", { title }), (n) => t("transfer.pillImport", { n: n ?? 0 }), { stop: () => api.tabTransferStop(job), reveal: (f) => void api.tabTransferReveal(f) });
  const r: Awaited<ReturnType<EarlierTabsApi["tabImport"]>> = await withSteps(api, job, (pct, more) => it.progress(pct, more), () => api.tabImport(pick.file!, job)).catch(failed);
  if (r.error) return it.end({ text: r.error, short: t("transfer.importNot"), error: true });
  if (!r.dir) return it.gone(); // stopped
  if (r.notes?.length) it.end({ text: t("transfer.imported", { title: r.title ?? "" }), short: t("transfer.importDone"), notes: r.notes, file: r.dir });
  else it.gone(); // (it opens: that says it)
  host.changed();
  host.open({ dir: r.dir, title: r.title ?? "", at: Date.now(), open: false, moved: false });
}
