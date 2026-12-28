// Earlier tabs: every tab has a folder of its own that stays after it is closed. Its row (cover, title, last worked, folder
// size) and its actions - open, rename, open the folder, move to the user's projects, export, delete to the Recycle Bin -
// shared by the "+" menu, the window with all of them and the tab's own menu.
import { lang, t } from "./i18n.js";
import { confirmYesNo, showError } from "./confirmDialogs.js";
import { h, named } from "./helpers.js";
import { familyName, llmIcon } from "./llmIcons.js";
import type { AiMemory, HeavyPart, PartChoice, RunsAlong, RunsChoice } from "../tabTypes.js";

/** at: last worked on (ms); cover: file URL of .duo/cover.jpg; size: folder bytes when already known; open: has a tab. */
export interface EarlierTab { dir: string; title: string; at: number; cover?: string; size?: number; open: boolean; moved: boolean }

interface ExportInfo { bytes?: number; files?: number; tmp?: number; parts?: HeavyPart[]; ais?: AiMemory[]; memory?: number; runs?: RunsAlong; copies?: CopyWork[] }
/** A copy of a branch in the tab's folder with work that is not pushed: what it is, in words. */
interface CopyWork { branch: string; what: string }
const copyWords = (l: CopyWork[]) => l.map((c) => `${c.branch} (${c.what})`).join(", ");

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
  /** What an export takes: the files' bytes and count (without node_modules, temporary shots and the workflow runs), its heavy folders
   *  (counted in them), the bytes of the folder for temporary things that stay here, its AIs, the bytes of their conversations and the runs. */
  tabExportInfo(dir: string): Promise<ExportInfo & { error?: string }>;
  /** Asks for the place itself; {} = cancelled. job: the progress events' id. */
  tabExport(dir: string, withMemory: boolean, parts: PartChoice[], runs: RunsChoice, job: string): Promise<{ file?: string; bytes?: number; notes?: string[]; error?: string }>;
  /** Asks for the .zip and reads it (not unpacked); {} = cancelled. */
  tabImportPick(): Promise<{ file?: string; title?: string; bytes?: number; memory?: boolean; error?: string }>;
  tabImport(file: string, job: string): Promise<{ dir?: string; title?: string; notes?: string[]; error?: string }>;
  tabTransferReveal(file: string): Promise<void>;
  onTabTransfer(cb: (job: string, pct: number) => void): void;
}

/** What the menu's items do where it is shown. */
export interface EarlierTabHost {
  /** Its tab (gone to, when open). */
  open(p: EarlierTab): void;
  /** Its open tab closes, its programs end; the copies of branches in its folder that the user keeps. */
  close(p: EarlierTab): Promise<void>;
  /** Those at work in its open tab, for a question ("" = nobody). */
  busy(p: EarlierTab): string;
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
  item(t("transfer.export"), () => void exportTab(api, p), t("transfer.exportTip"));
  item(t("earlier.delete"), () => void (async () => {
    const size = p.size ?? (await api.earlierTabSize(p.dir)), runs = await api.earlierTabRuns(p.dir), copies = await api.earlierTabCopies(p.dir), busy = p.open ? host.busy(p) : "";
    const text = [t(p.open ? "earlier.deleteOpenText" : "earlier.deleteText", { size: fmtBytes(size), dir: p.dir }),
      runs.length ? t("earlier.deleteRuns", { n: runs.length, names: runs.join(", ") }) : "", copies.length ? t("earlier.deleteCopies", { list: copyWords(copies) }) : "", busy ? t("earlier.deleteBusy", { who: busy }) : ""];
    if (!(await confirmYesNo(t("earlier.deleteQ", { title: p.title }), text.filter(Boolean).join("\n")))) return;
    if (!await api.earlierTabMayGo(p.dir)) return; // (nothing of the tab was touched yet)
    if (p.open) await host.close(p);
    let card: HTMLElement | undefined; // (a program may hold the folder for a while: that is not to look as if nothing went on)
    const slow = setTimeout(() => { card = corner(h("div", "transfer-text", t("earlier.waits", { title: p.title }))); }, 1500);
    const r = await api.earlierTabDelete(p.dir).finally(() => { clearTimeout(slow); card?.remove(); });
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

// ---------- export / import: a tab's folder in one .zip, to go on with it on another computer ----------

/** Above this an export or import asks first (it takes a while and a lot of disk). */
const BIG = 2 * 1024 * 1024 * 1024;

/** The export's question: what goes in - which of the heavy folders (what programs make anew is left out unless ticked), with
 *  or without the AIs' memory (a line for each of them). undefined = cancelled. */
interface ExportChoice { memory: boolean; parts: PartChoice[]; runs: RunsChoice }
/** One of several texts in one place, as high as the highest of them: what stands under it does not move when another one is said. */
function oneOf(tag: "p" | "span", cls: string, texts: string[]): { el: HTMLElement; say(i: number, more?: string): void } {
  const el = h(tag, `${cls} one-of`.trim()), all = texts.map((x) => h("span", "", x));
  el.append(...all);
  return { el, say: (i, more = "") => all.forEach((x, k) => { x.className = k === i ? `on ${more}`.trim() : ""; x.setAttribute("aria-hidden", String(k !== i)); }) };
}
function askExport(p: EarlierTab, info: ExportInfo): Promise<ExportChoice | undefined> {
  return new Promise((resolve) => {
    const back = h("div", "dlg-back focus-confirm");
    const box = h("div", "dlg");
    const what = h("p", "dlg-note"), long = h("p", "dlg-err", t("transfer.exportBig")), heavy = h("div", "export-parts");
    const parts = (info.parts ?? []).map((x) => ({ ...x, on: !x.remade }));
    const runs = info.runs, names = runs?.names.join(", ") ?? "";
    /** A line with a tick: what it is of, a word beside it, its size. */
    const ticked = (on: boolean, text: string, size: number, set: (on: boolean) => void, note = "") => {
      const line = h("label", "export-part"), tick = h("input") as HTMLInputElement, name = h("span", "export-path", text);
      tick.type = "checkbox";
      tick.checked = on;
      tick.addEventListener("change", () => { set(tick.checked); draw(); });
      name.title = text;
      line.append(tick, name, h("small", "", note), h("span", "export-size", fmtBytes(size)));
      return line;
    };
    let take: RunsChoice = "all";
    const flows = h("div", "export-parts"), about = oneOf("p", "export-runs", names ? [t("transfer.runsOpen", { names }), t("transfer.runsStay", { names })] : []);
    about.el.hidden = !names;
    if (runs) flows.append(ticked(true, t("transfer.runs"), runs.bytes, (on) => { take = on ? "all" : "none"; }), about.el);
    const count = () => {
      const left = parts.filter((x) => !x.on), along = take === "all" ? runs : undefined, files = left.reduce((n, x) => n - x.files, info.files ?? 0) + (along?.files ?? 0);
      const bytes = left.reduce((n, x) => n - x.bytes, info.bytes ?? 0) + (along?.bytes ?? 0) + (mem.checked ? memory() : 0);
      what.textContent = t("transfer.exportWhat", { size: fmtBytes(bytes), n: files });
      what.style.minHeight = `${Math.max(parseFloat(what.style.minHeight) || 0, what.offsetHeight)}px`;
      long.style.visibility = bytes > BIG ? "" : "hidden";
    };
    for (const x of parts) heavy.append(ticked(x.on, x.path, x.bytes, (on) => { x.on = on; }, x.remade ? t("transfer.exportRemade") : ""));
    box.append(h("h2", "", t("transfer.exportQ", { title: p.title })), what);
    if (runs) box.append(flows);
    if (parts.length) box.append(h("p", "dlg-note", t("transfer.exportHeavy")), heavy);
    if (info.copies?.length) box.append(h("p", "dlg-err", t("transfer.exportCopies", { list: copyWords(info.copies) })));
    if (info.tmp) box.append(h("p", "dlg-note", t("transfer.exportTmp", { size: fmtBytes(info.tmp) })));
    if ((info.bytes ?? 0) + (runs?.bytes ?? 0) + (info.memory ?? 0) + (runs?.memory ?? 0) > BIG) box.append(long);
    const row = h("label", "upd-auto");
    const mem = h("input") as HTMLInputElement;
    mem.type = "checkbox";
    const ais = info.ais ?? [], has = ais.some((a) => a.memory) || !!runs?.goes, heft = h("span", "export-size");
    /** The bytes of the conversations; those of the participants of runs go with the runs. */
    const memory = () => (info.memory ?? 0) + (runs && take !== "none" ? runs.memory : 0);
    let want = mem.checked = has;
    /** Is there a conversation to take along with what is chosen? */
    const talks = () => ais.some((a) => a.memory) || (take !== "none" && !!runs?.goes);
    mem.disabled = !has;
    row.append(mem, h("span", "", t("transfer.exportMemory")), heft);
    const lines = h("div", "export-ais"), n = { n: runs?.names.length ?? 0, all: runs?.all ?? 0, goes: runs?.goes ?? 0 };
    const flow = oneOf("p", "dlg-note", runs ? [t("transfer.runsNone", n), t(runs.goes < runs.all ? "transfer.runsSome" : runs.done ? "transfer.runsGoOn" : "transfer.runsGo", n)] : []);
    const note = oneOf("p", "dlg-note", [...(has ? [t("transfer.exportMemoryNote"), t("transfer.exportMemoryOff")] : []), t("transfer.exportNoMemory")]);
    const each = ais.map((a) => ({ a, ...oneOf("span", "", a.memory ? [t("transfer.aiGoes"), t("transfer.aiWithout")] : [t(a.kind === "gemini" ? "transfer.aiCannot" : "transfer.aiNone")]) }));
    lines.append(...each.flatMap(({ a, el }) => [llmIcon(a.kind), h("b", "", a.name || familyName(a.kind)), el]));
    const draw = () => {
      const any = talks();
      mem.disabled = !any;
      mem.checked = any && want;
      for (const { a, say } of each) say(a.memory && !mem.checked ? 1 : 0, a.memory && mem.checked ? "" : "stays");
      heft.textContent = any ? fmtBytes(memory()) : "";
      flow.say(!runs?.all || take === "none" ? -1 : mem.checked && runs.goes ? 1 : 0);
      note.say(!any ? (has ? 2 : 0) : want ? 0 : 1);
      about.say(take === "none" ? 1 : 0, take === "none" ? "stays" : "");
      count();
    };
    draw();
    mem.addEventListener("change", () => { want = mem.checked; draw(); });
    box.append(row, lines, ...(runs?.all ? [flow.el] : []), note.el);
    const bar = h("div", "confirm-bar");
    const ok = h("button", "dlg-primary", t("transfer.exportSave"));
    const no = h("button", "dlg-secondary", t("common.cancel"));
    bar.append(ok, no);
    box.appendChild(bar);
    back.appendChild(box);
    document.body.appendChild(back);
    count(); // (its height is known only now)
    requestAnimationFrame(() => back.classList.add("in"));
    const done = (v?: ExportChoice) => {
      document.removeEventListener("keydown", key, true);
      back.classList.remove("in");
      setTimeout(() => back.remove(), 160);
      resolve(v);
    };
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); done(); } };
    document.addEventListener("keydown", key, true);
    ok.addEventListener("click", () => done({ memory: mem.checked, parts: parts.map(({ path, on }) => ({ path, on })), runs: take }));
    no.addEventListener("click", () => done());
    back.addEventListener("mousedown", (e) => { if (e.target === back) done(); });
    ok.focus();
  });
}

/** A card in the window's corner. */
function corner(...what: HTMLElement[]): HTMLElement {
  const el = h("div", "transfer-card"), host = document.getElementById("transfers") ?? document.body.appendChild(Object.assign(h("div"), { id: "transfers" }));
  el.append(...what);
  host.appendChild(el);
  return el;
}
/** A transfer's card in the window's corner: "Export… 40%" with a bar, then the result ("Show in folder") or the error. */
const cards = new Map<string, { label: HTMLElement; fill: HTMLElement; what: string }>();
let listening = false;
function transferCard(api: EarlierTabsApi, what: string) {
  if (!listening) {
    listening = true;
    api.onTabTransfer((job, pct) => {
      const c = cards.get(job);
      if (!c) return;
      c.label.textContent = `${c.what} ${pct}%`;
      c.fill.style.width = `${pct}%`;
    });
  }
  const job = `x${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
  const label = h("div", "transfer-text", `${what} 0%`);
  const track = h("div", "transfer-bar"), fill = h("i");
  track.appendChild(fill);
  const el = corner(label, track);
  cards.set(job, { label, fill, what });
  const close = () => { cards.delete(job); el.remove(); };
  /** The end: its text, notes under it, "Show in folder" for a file; it stays until closed (an error) or a while. */
  const end = (text: string, opts: { notes?: string[]; file?: string; error?: boolean } = {}) => {
    cards.delete(job);
    el.classList.toggle("err", !!opts.error);
    label.textContent = text;
    track.remove();
    for (const n of opts.notes ?? []) el.appendChild(h("div", "transfer-note", n));
    const bar = h("div", "transfer-acts");
    if (opts.file) {
      const show = h("button", "dlg-secondary small", t("transfer.reveal"));
      show.addEventListener("click", () => void api.tabTransferReveal(opts.file!));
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

/** It broke off without an answer: said on the card, which would stand still else. */
const failed = (e: unknown): { error: string; file?: string; dir?: string; bytes?: number; notes?: string[]; title?: string } => ({ error: String(e instanceof Error ? e.message : e) });

/** Export: what goes (the dialog), where (the system's Save), then the card with its progress and result. */
export async function exportTab(api: EarlierTabsApi, p: EarlierTab) {
  const info = await api.tabExportInfo(p.dir);
  if (info.error) return void showError(info.error);
  const choice = await askExport(p, info);
  if (!choice) return;
  const card = transferCard(api, t("transfer.exporting", { title: p.title }));
  const r = await api.tabExport(p.dir, choice.memory, choice.parts, choice.runs, card.job).catch(failed);
  if (r.error) card.end(r.error, { error: true });
  else if (!r.file) card.end(t("transfer.cancelled"));
  else card.end(t("transfer.exported", { title: p.title, size: fmtBytes(r.bytes) }), { notes: r.notes, file: r.file });
}

/** Import: the .zip (the system's Open), a question when it is big, then it unpacks as a new tab and opens. */
export async function importTab(api: EarlierTabsApi, host: EarlierTabHost) {
  const pick = await api.tabImportPick();
  if (pick.error) return void showError(pick.error);
  if (!pick.file) return;
  if ((pick.bytes ?? 0) > BIG &&
    !(await confirmYesNo(t("transfer.importBigQ", { title: pick.title ?? "" }), t("transfer.importBigText", { size: fmtBytes(pick.bytes) })))) return;
  const card = transferCard(api, t("transfer.importing", { title: pick.title ?? "" }));
  const r = await api.tabImport(pick.file, card.job).catch(failed);
  if (r.error || !r.dir) return card.end(r.error ?? "?", { error: true });
  card.end(t("transfer.imported", { title: r.title ?? "" }), { notes: r.notes, file: r.dir });
  host.changed();
  host.open({ dir: r.dir, title: r.title ?? "", at: Date.now(), open: false, moved: false });
}
