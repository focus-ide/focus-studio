// Duo projects: every Duo is a project of its own. Its row (cover, title, last worked, folder size) and its actions -
// open, open a Claude tab in it, rename, open the folder, move to the user's projects, delete to the Recycle Bin - shared
// by the projects window and the "+" -> Duo list.
import { t } from "./i18n.js";
import { confirmYesNo, showError } from "./filesPanel.js";

/** at: last worked on (ms); cover: file URL of .duo/cover.jpg; size: folder bytes when already known; open: has a tab. */
export interface DuoProject { dir: string; title: string; at: number; cover?: string; size?: number; open: boolean; moved: boolean }

export interface DuoProjectsApi {
  duoProjects(): Promise<DuoProject[]>;
  /** The folder's bytes (computed in the background, kept a while); -1 = unreadable. */
  duoProjectSize(dir: string): Promise<number>;
  duoProjectRename(dir: string, title: string): Promise<string | undefined>;
  duoProjectReveal(dir: string): Promise<void>;
  /** Asks for the place itself; {} = cancelled. */
  duoProjectMove(dir: string): Promise<{ dir?: string; error?: string }>;
  duoProjectDelete(dir: string): Promise<{ error?: string }>;
  /** What an export takes: the files' bytes and count (without node_modules and temporary shots), each agent's memory there. */
  duoProjectExportInfo(dir: string): Promise<{ bytes?: number; files?: number; claude?: boolean; codex?: boolean; error?: string }>;
  /** Asks for the place itself; {} = cancelled. job: the progress events' id. */
  duoProjectExport(dir: string, withMemory: boolean, job: string): Promise<{ file?: string; bytes?: number; notes?: string[]; error?: string }>;
  /** Asks for the .zip and reads it (not unpacked); {} = cancelled. */
  duoImportPick(): Promise<{ file?: string; title?: string; bytes?: number; memory?: boolean; error?: string }>;
  duoImport(file: string, job: string): Promise<{ dir?: string; title?: string; notes?: string[]; error?: string }>;
  duoTransferReveal(file: string): Promise<void>;
  onDuoTransfer(cb: (job: string, pct: number) => void): void;
}

/** What the menu's items do where it is shown. */
export interface DuoProjectHost {
  /** As a Duo tab (its tab, when open). */
  open(p: DuoProject): void;
  /** A plain Claude tab in its folder. */
  openClaude(p: DuoProject): void;
  /** Renamed, moved or deleted: show the list again. */
  changed(): void;
}

const h = (tag: string, cls?: string, text?: string) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
};

export function fmtBytes(n?: number): string {
  if (n === undefined) return "…";
  if (n < 0) return "?";
  if (n < 1024 * 1024) return t("duo.sizeKB", { n: Math.max(1, Math.round(n / 1024)) });
  if (n < 1024 * 1024 * 1024) return t("duo.sizeMB", { n: (n / 1048576).toFixed(n < 10 * 1048576 ? 1 : 0) });
  return t("duo.sizeGB", { n: (n / 1073741824).toFixed(1) });
}

export function fmtWhen(ms: number): string {
  const d = new Date(ms);
  return `${d.toLocaleDateString(undefined, { day: "numeric", month: "short" })} ${d.toTimeString().slice(0, 5)}`;
}

/** A Duo project's row for a list: cover, title, "Duo" badge, last worked and size (the size fills in when computed). */
export function duoProjectRow(api: DuoProjectsApi, p: DuoProject, host: DuoProjectHost): HTMLElement {
  const row = h("div", "dlg-row duo-proj");
  const item = h("button", "dlg-item duo-item");
  const pic = h("span", "duo-cover");
  if (p.cover) pic.style.backgroundImage = `url("${p.cover}")`;
  const text = h("span", "duo-text");
  const info = h("small", "", `${p.open ? t("menu.duoOpen") : fmtWhen(p.at)} · ${fmtBytes(p.size)}`);
  text.append(h("b", "", p.title), info);
  item.append(pic, text, h("span", "duo-badge", "Duo"));
  item.title = p.dir;
  item.addEventListener("click", () => host.open(p));
  item.addEventListener("contextmenu", (e) => { e.preventDefault(); duoProjectMenu(api, p, e.clientX, e.clientY, host); });
  const more = h("button", "dlg-x", "⋯");
  more.title = t("duo.actions");
  more.addEventListener("click", (e) => {
    e.stopPropagation();
    const r = more.getBoundingClientRect();
    duoProjectMenu(api, p, r.left, r.bottom + 2, host);
  });
  row.append(item, more);
  if (p.size === undefined) void api.duoProjectSize(p.dir).then((n) => {
    p.size = n;
    info.textContent = `${p.open ? t("menu.duoOpen") : fmtWhen(p.at)} · ${fmtBytes(n)}`;
  });
  return row;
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

/** The actions of a Duo project at (x, y): open, open a Claude tab in it, rename, folder, move, delete. */
export function duoProjectMenu(api: DuoProjectsApi, p: DuoProject, x: number, y: number, host: DuoProjectHost) {
  closeMenu();
  const menu = h("div", "views-menu duo-menu");
  menu.appendChild(h("div", "head", p.title));
  const item = (label: string, fn: () => void, tip?: string) => {
    const b = h("button", "", label);
    if (tip) b.title = tip;
    b.addEventListener("click", (e) => { e.stopPropagation(); closeMenu(); fn(); });
    menu.appendChild(b);
  };
  const refuseOpen = () => { void showError(t("duo.projIsOpenUi", { title: p.title })); };
  item(p.open ? t("duo.toTab") : t("duo.open"), () => host.open(p));
  item(t("duo.openClaude"), () => host.openClaude(p), t("duo.openClaudeTip"));
  item(t("duo.rename"), () => void (async () => {
    const v = await askText(t("duo.renameTitle"), p.title);
    if (v === undefined || v === p.title) return;
    const err = await api.duoProjectRename(p.dir, v);
    if (err) await showError(err);
    host.changed();
  })());
  item(t("duo.reveal"), () => void api.duoProjectReveal(p.dir));
  item(t("duo.move"), () => void (async () => {
    if (p.open) return refuseOpen();
    const r = await api.duoProjectMove(p.dir);
    if (r.error) await showError(r.error);
    if (r.dir) host.changed();
  })(), t("duo.projMoveTip"));
  item(t("duo.export"), () => void exportDuo(api, p), t("duo.exportTip"));
  item(t("duo.delete"), () => void (async () => {
    if (p.open) return refuseOpen();
    const size = p.size ?? (await api.duoProjectSize(p.dir));
    if (!(await confirmYesNo(t("duo.deleteQ", { title: p.title }), t("duo.deleteText", { size: fmtBytes(size), dir: p.dir })))) return;
    const r = await api.duoProjectDelete(p.dir);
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

/** A line of text (the Duo's name): Enter or OK = the text, Esc or a click outside = undefined. */
function askText(title: string, value: string): Promise<string | undefined> {
  return new Promise((resolve) => {
    const back = h("div", "dlg-back lens-confirm");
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
      if (e.key === "Enter") { e.preventDefault(); e.stopPropagation(); done(input.value.trim() || undefined); }
    };
    document.addEventListener("keydown", key, true);
    ok.addEventListener("click", () => done(input.value.trim() || undefined));
    no.addEventListener("click", () => done());
    back.addEventListener("mousedown", (e) => { if (e.target === back) done(); });
    input.focus();
    input.select();
  });
}

// ---------- export / import: a Duo in one .zip, to go on with it on another computer ----------

/** Above this an export or import asks first (it takes a while and a lot of disk). */
const BIG = 2 * 1024 * 1024 * 1024;

/** The export's question: what goes in, with or without both agents' memory. true / false = go, undefined = cancelled. */
function askExport(p: DuoProject, info: { bytes?: number; files?: number; claude?: boolean; codex?: boolean }): Promise<boolean | undefined> {
  return new Promise((resolve) => {
    const back = h("div", "dlg-back lens-confirm");
    const box = h("div", "dlg");
    box.append(h("h2", "", t("duo.exportQ", { title: p.title })),
      h("p", "dlg-note", t("duo.exportWhat", { size: fmtBytes(info.bytes), n: info.files ?? 0 })));
    if ((info.bytes ?? 0) > BIG) box.appendChild(h("p", "dlg-err", t("duo.exportBig")));
    const row = h("label", "upd-auto");
    const mem = h("input") as HTMLInputElement;
    mem.type = "checkbox";
    const has = !!(info.claude || info.codex);
    mem.checked = has;
    mem.disabled = !has;
    row.append(mem, h("span", "", t("duo.exportMemory")));
    const note = !has ? t("duo.exportNoMemory") : !info.claude ? t("duo.exportOnlyCodex") : !info.codex ? t("duo.exportOnlyClaude") : "";
    box.append(row, h("p", "dlg-note", t("duo.exportMemoryNote") + (note ? " " + note : "")));
    const bar = h("div", "confirm-bar");
    const ok = h("button", "dlg-primary", t("duo.exportSave"));
    const no = h("button", "dlg-secondary", t("common.cancel"));
    bar.append(ok, no);
    box.appendChild(bar);
    back.appendChild(box);
    document.body.appendChild(back);
    requestAnimationFrame(() => back.classList.add("in"));
    const done = (v?: boolean) => {
      document.removeEventListener("keydown", key, true);
      back.classList.remove("in");
      setTimeout(() => back.remove(), 160);
      resolve(v);
    };
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); done(); } };
    document.addEventListener("keydown", key, true);
    ok.addEventListener("click", () => done(mem.checked));
    no.addEventListener("click", () => done());
    back.addEventListener("mousedown", (e) => { if (e.target === back) done(); });
    ok.focus();
  });
}

/** A transfer's card in the window's corner: "Export… 40%" with a bar, then the result ("Show in folder") or the error. */
const cards = new Map<string, { label: HTMLElement; fill: HTMLElement; what: string }>();
let listening = false;
function transferCard(api: DuoProjectsApi, what: string) {
  if (!listening) {
    listening = true;
    api.onDuoTransfer((job, pct) => {
      const c = cards.get(job);
      if (!c) return;
      c.label.textContent = `${c.what} ${pct}%`;
      c.fill.style.width = `${pct}%`;
    });
  }
  const job = `x${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
  const el = h("div", "duo-xfer");
  const label = h("div", "duo-xfer-text", `${what} 0%`);
  const track = h("div", "duo-xfer-bar"), fill = h("i");
  track.appendChild(fill);
  el.append(label, track);
  const host = document.getElementById("duo-xfers") ?? document.body.appendChild(Object.assign(h("div"), { id: "duo-xfers" }));
  host.appendChild(el);
  cards.set(job, { label, fill, what });
  const close = () => { cards.delete(job); el.remove(); };
  /** The end: its text, notes under it, "Show in folder" for a file; it stays until closed (an error) or a while. */
  const end = (text: string, opts: { notes?: string[]; file?: string; error?: boolean } = {}) => {
    cards.delete(job);
    el.classList.toggle("err", !!opts.error);
    label.textContent = text;
    track.remove();
    for (const n of opts.notes ?? []) el.appendChild(h("div", "duo-xfer-note", n));
    const bar = h("div", "duo-xfer-acts");
    if (opts.file) {
      const show = h("button", "dlg-secondary small", t("duo.xferReveal"));
      show.addEventListener("click", () => void api.duoTransferReveal(opts.file!));
      bar.appendChild(show);
    }
    const x = h("button", "dlg-secondary small", t("common.ok"));
    x.addEventListener("click", close);
    bar.appendChild(x);
    el.appendChild(bar);
    if (!opts.error && !opts.notes?.length) setTimeout(close, 20_000);
  };
  return { job, end };
}

/** Export: what goes (the dialog), where (the system's Save), then the card with its progress and result. */
export async function exportDuo(api: DuoProjectsApi, p: DuoProject) {
  const info = await api.duoProjectExportInfo(p.dir);
  if (info.error) return void showError(info.error);
  const withMemory = await askExport(p, info);
  if (withMemory === undefined) return;
  const card = transferCard(api, t("duo.exporting", { title: p.title }));
  const r = await api.duoProjectExport(p.dir, withMemory, card.job);
  if (r.error) card.end(r.error, { error: true });
  else if (!r.file) card.end(t("duo.xferCancelled"));
  else card.end(t("duo.exported", { title: p.title, size: fmtBytes(r.bytes) }), { notes: r.notes, file: r.file });
}

/** Import: the .zip (the system's Open), a question when it is big, then it unpacks as a new Duo and opens. */
export async function importDuo(api: DuoProjectsApi, host: DuoProjectHost) {
  const pick = await api.duoImportPick();
  if (pick.error) return void showError(pick.error);
  if (!pick.file) return;
  if ((pick.bytes ?? 0) > BIG &&
    !(await confirmYesNo(t("duo.importBigQ", { title: pick.title ?? "" }), t("duo.importBigText", { size: fmtBytes(pick.bytes) })))) return;
  const card = transferCard(api, t("duo.importing", { title: pick.title ?? "" }));
  const r = await api.duoImport(pick.file, card.job);
  if (r.error || !r.dir) return card.end(r.error ?? "?", { error: true });
  card.end(t("duo.imported", { title: r.title ?? "" }), { notes: r.notes, file: r.dir });
  host.changed();
  host.open({ dir: r.dir, title: r.title ?? "Duo", at: Date.now(), open: false, moved: false });
}
