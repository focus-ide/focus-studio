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
  })(), t("duo.moveTip"));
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
