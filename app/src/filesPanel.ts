// The git panel: one card with the branch's name, and four parts one under another (changed / staged / the branch's
// commits / files of the picked commit or of the whole branch), each as tall as its list. Where they do not fit, each
// scrolls on its own (a virtual list); a click on a part makes it active: it gets the room, the others keep a few rows.

import { lang, t } from "./i18n.js";
import { cachePut } from "./cache.js";
import { diffPeek, dropPeekCache, type PeekApi, type PeekSource } from "./diffPeek.js";

/** add, del: +/- line counts (missing: not counted, a binary file). */
export interface FileEntry { path: string; status: string; add?: number; del?: number }
/** A file of a commit or of the whole branch. */
export interface RangeFile extends FileEntry { add: number; del: number }
export interface TreeCommit { sha: string; parent?: string; subject: string; body: string; author: string; time: number; pushed: boolean; lane: 0 | 1 }
export interface TreeRange { rev: string; baseRev: string; commits: number }
/** Commit tree of the branch (see git.ts branchTree). */
export interface BranchTree {
  branch: string; root: boolean; parentName: string; rows: TreeCommit[]; more: number;
  head?: string; origin?: string; base?: string; fork?: string; ours: TreeRange; theirs?: TreeRange;
}
export interface BranchParts {
  tree?: BranchTree; staged: FileEntry[]; unstaged: FileEntry[];
  hasUpstream: boolean; error?: string;
  /** The folder is on another branch (switched outside Focus): local parts are empty, a plate says so. */
  elsewhere?: string;
  /** Thin copy: the main folder already has this branch, nothing to jump to. */
  mainHere?: boolean;
}
export type Section = "branch" | "staged" | "unstaged";
export type PartId = "tree" | "picked" | "staged" | "unstaged";
export interface Hunk { at: number; add: number; del: string[] }
/** What "Changes" shows: baseRev..rev (pushed = it is on the server). */
export interface PickedRange { rev: string; baseRev: string; pushed: boolean }

export interface FilesApi extends PeekApi {
  branchFiles(tabId: string): Promise<BranchParts>;
  /** Files of baseRev..rev with +/- counts; undefined = git is busy with a write. */
  rangeFiles(tabId: string, rev: string, baseRev: string): Promise<RangeFile[] | { error: string } | undefined>;
  /** Hunks of one file between baseRev and rev. */
  rangeDiff(tabId: string, rev: string, baseRev: string, file: string): Promise<{ rev: string; baseRev: string; hunks: Hunk[] } | { error: string }>;
  fileAction(tabId: string, action: "stage" | "unstage" | "revert", section: string, files: FileEntry[]): Promise<string | undefined>;
  commit(tabId: string, message: string): Promise<string | undefined>;
  push(tabId: string): Promise<string | undefined>;
  prPage(tabId: string, title?: string, description?: string): Promise<{ link?: string; error?: string }>;
  openExternal(url: string): Promise<void>;
}

const h = (tag: string, cls?: string, text?: string) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
};

const ROW = 26, FILE_ROW = 38; // px, fixed row heights for the virtual lists: a commit, a file (its folder above its name)
const HEAD = 32; // px, a part's header

/** Cut the middle of a string to n chars. */
function middle(s: string, n: number): string {
  if (s.length <= n) return s;
  if (n < 5) return s.slice(0, Math.max(1, n - 1)) + "…";
  const head = Math.ceil((n - 1) / 2), tail = Math.floor((n - 1) / 2);
  return s.slice(0, head) + "…" + s.slice(s.length - tail);
}

// File lists: by kind of change (conflicts, changed, new, renamed, deleted), then scripts before other files (others
// grouped by extension), then by path.
const STATUS_ORDER = "UMA?RCD";
const SCRIPT_EXT = new Set(["cs", "ts", "tsx", "js", "jsx", "mjs", "cjs", "py", "gd", "c", "cc", "cpp", "h", "hpp", "java",
  "kt", "go", "rs", "swift", "lua", "shader", "hlsl", "cginc", "compute", "glsl"]);
const extOf = (p: string) => { const n = p.slice(p.lastIndexOf("/") + 1), d = n.lastIndexOf("."); return d > 0 ? n.slice(d + 1).toLowerCase() : ""; };
function sortFiles<T extends FileEntry>(list: T[]): T[] {
  const st = (f: T) => { const i = STATUS_ORDER.indexOf(f.status[0] ?? ""); return i < 0 ? STATUS_ORDER.length : i; };
  const ty = (f: T) => (SCRIPT_EXT.has(extOf(f.path)) ? "" : "~" + extOf(f.path));
  return [...list].sort((a, b) => st(a) - st(b) || ty(a).localeCompare(ty(b)) || a.path.localeCompare(b.path, undefined, { sensitivity: "base", numeric: true }));
}

// ---- branch tree geometry ----
type TreeItem = { kind: "top" } | { kind: "c"; c: TreeCommit } | { kind: "more"; n: number } | { kind: "base" };
/** Picked in the tree: a commit, or "all changes" of a line. */
type Pick = { lane: 0 | 1 } | { sha: string };
/** A lane's line runs from its "all changes" icon (one row above its head) down to `to`; lane 1 curves into lane 0 there. */
interface Lane { icon: number; from: number; to: number; curve: boolean }
interface TreeGeo { lanes: (Lane | undefined)[]; width: number }
const LX = [11, 25]; // px, x of lane 0 / lane 1 in the gutter

function treeGeo(tree: BranchTree | undefined, items: TreeItem[]): TreeGeo {
  if (!tree || !items.length) return { lanes: [], width: 0 };
  const last = items.length - 1;
  const baseIdx = items.findIndex((it) => it.kind === "base");
  const idx = (sha?: string) => sha ? items.findIndex((it) => it.kind === "c" && it.c.sha === sha) : -1;
  const lanes: (Lane | undefined)[] = [];
  let h0 = idx(tree.head);
  if (h0 < 0) h0 = baseIdx; // no commits of our own yet: the head is where the branch left its parent
  if (h0 > 0) lanes[0] = { icon: h0 - 1, from: h0 - 1, to: last, curve: false };
  const h1 = items.findIndex((it) => it.kind === "c" && it.c.lane === 1);
  if (h1 > 0) {
    let end = idx(tree.fork);
    if (end < 0) end = baseIdx >= 0 ? baseIdx : last;
    lanes[1] = { icon: h1 - 1, from: h1 - 1, to: end, curve: true };
  }
  return { lanes, width: lanes[1] ? 36 : 22 };
}

/** Commit time, short: "сейчас", "12 мин", "2 ч", "вчера", "3 дн", then the date. */
function ago(sec: number): string {
  const d = Date.now() / 1000 - sec;
  if (d < 60) return t("time.now");
  if (d < 3600) return t("time.min", { n: Math.floor(d / 60) });
  if (d < 86400) return t("time.hour", { n: Math.floor(d / 3600) });
  const then = new Date(sec * 1000), today = new Date();
  today.setHours(0, 0, 0, 0);
  const days = Math.ceil((today.getTime() - then.getTime()) / 86400000);
  if (days <= 1) return t("time.yesterday");
  if (days < 7) return t("time.days", { n: days });
  return then.toLocaleDateString(lang(), { day: "numeric", month: "short" });
}

// Monochrome 16 px icons (stroke = currentColor).
const ICONS = {
  stage: '<path d="M8 12.5V3.5M4.5 7 8 3.5 11.5 7"/><path d="M3.5 14h9"/>', // up: into "Staged" above
  unstage: '<path d="M8 2v9M4.5 7.5 8 11l3.5-3.5"/><path d="M3.5 14h9"/>', // down: back to "Changes"
  revert: '<path d="M3.6 6.8A4.8 4.8 0 1 1 4.2 10.8"/><path d="M3.2 2.9v3.9h3.9"/>',
  push: '<path d="M5 12.5H4.3a3 3 0 0 1-.5-6 4.4 4.4 0 0 1 8.5-.4 3 3 0 0 1-.1 6.4H11"/><path d="M8 14V8.2M6 10.2 8 8.2l2 2"/>',
  jump: "", // raster: static/jump.png (a branch walking into a lit door), see RASTER
  branch: '<path d="M4.5 6.2v3.8M11.5 6c0 3-4 2.5-6.5 4.6"/><circle cx="4.5" cy="4.2" r="1.8"/><circle cx="4.5" cy="11.8" r="1.8"/><circle cx="11.5" cy="4.2" r="1.8"/>',
  all: '<path d="M8 2.2 14 5 8 7.8 2 5Z"/><path d="M2 8l6 2.8L14 8"/><path d="M2 11l6 2.8 6-2.8"/>', // "a stack of sheets": all changes of a line
};
type IconName = keyof typeof ICONS;
// Colour icons drawn as pictures (48 px file shown at 16 px).
const RASTER: Partial<Record<IconName, string>> = { jump: "jump.png" };
const svg = (name: IconName) => RASTER[name] ? `<img class="ic-img" src="${RASTER[name]}" alt="" width="16" height="16">` :
  `<svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">${ICONS[name]}</svg>`;

// One floating tooltip for all icon buttons (fixed position: never clipped by the panel parts).
let tipEl: HTMLElement | undefined;
function tooltip(btn: HTMLElement, text: string) {
  btn.setAttribute("aria-label", text);
  btn.addEventListener("mouseenter", () => {
    tipEl ??= document.body.appendChild(h("div", "ic-tip"));
    tipEl.textContent = text;
    const r = btn.getBoundingClientRect();
    tipEl.style.left = Math.round(r.left + r.width / 2) + "px";
    tipEl.style.top = Math.round(r.bottom + 6) + "px";
    tipEl.classList.add("on");
  });
  btn.addEventListener("mouseleave", () => tipEl?.classList.remove("on"));
  btn.addEventListener("mousedown", () => tipEl?.classList.remove("on"));
}

/** Small icon button; "all" variant draws the icon doubled so it differs from per-file buttons. */
function iconButton(name: IconName, tip: string, fn: () => void, cls = "") {
  const b = h("button", "ic" + (cls ? " " + cls : ""));
  b.innerHTML = svg(name);
  tooltip(b, tip);
  b.addEventListener("click", (e) => { e.stopPropagation(); fn(); });
  return b;
}

/** Focus-style error: a plain sentence; git's own words folded under "Details". */
export function showError(message: string, details?: string): Promise<void> {
  return new Promise((resolve) => {
    const back = h("div", "dlg-back focus-confirm");
    const box = h("div", "dlg");
    box.appendChild(h("p", "dlg-msg", message));
    if (details) {
      const more = h("details", "dlg-details");
      more.append(h("summary", "", t("common.details")), h("pre", "", details));
      box.appendChild(more);
    }
    const bar = h("div", "confirm-bar");
    const ok = h("button", "dlg-primary", t("common.ok"));
    bar.appendChild(ok);
    box.appendChild(bar);
    back.appendChild(box);
    document.body.appendChild(back);
    requestAnimationFrame(() => back.classList.add("in"));
    const done = () => {
      document.removeEventListener("keydown", key, true);
      back.classList.remove("in");
      setTimeout(() => back.remove(), 160);
      resolve();
    };
    const key = (e: KeyboardEvent) => { if (e.key === "Escape" || e.key === "Enter") { e.preventDefault(); e.stopPropagation(); done(); } };
    document.addEventListener("keydown", key, true);
    ok.addEventListener("click", done);
    ok.focus();
  });
}

/** Focus-style question: title, a short explanation, Да / Нет; Esc or a click outside = Нет. */
export function confirmYesNo(title: string, text: string): Promise<boolean> {
  return new Promise((resolve) => {
    const back = h("div", "dlg-back focus-confirm");
    const box = h("div", "dlg");
    const bar = h("div", "confirm-bar");
    const yes = h("button", "dlg-primary", t("common.yes"));
    const no = h("button", "dlg-secondary", t("common.no"));
    bar.append(yes, no);
    box.append(h("h2", "", title), h("p", "dlg-note", text), bar);
    back.appendChild(box);
    document.body.appendChild(back);
    requestAnimationFrame(() => back.classList.add("in"));
    const done = (v: boolean) => {
      document.removeEventListener("keydown", key, true);
      back.classList.remove("in");
      setTimeout(() => back.remove(), 160);
      resolve(v);
    };
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); done(false); } };
    document.addEventListener("keydown", key, true);
    yes.addEventListener("click", () => done(true));
    no.addEventListener("click", () => done(false));
    back.addEventListener("mousedown", (e) => { if (e.target === back) done(false); });
    no.focus();
  });
}

/** Focus-style confirmation: list of files (new ones "будет удалён"), Да / Нет, Esc = Нет; peek gives a row its diff popup. */
export function confirmRevert(title: string, files: FileEntry[], peek?: (row: HTMLElement, f: FileEntry) => void): Promise<boolean> {
  return new Promise((resolve) => {
    const back = h("div", "dlg-back focus-confirm");
    const box = h("div", "dlg");
    box.appendChild(h("h2", "", title));
    const list = h("div", "confirm-list");
    for (const f of files.slice(0, 400)) {
      const row = h("div", "confirm-row");
      row.append(h("span", "confirm-path", f.path));
      peek?.(row, f);
      if (f.status === "?" || f.status === "A") row.append(h("span", "confirm-del", t("confirm.willDelete")));
      list.appendChild(row);
    }
    if (files.length > 400) list.appendChild(h("div", "confirm-more", t("confirm.more", { n: files.length - 400 })));
    const bar = h("div", "confirm-bar");
    const yes = h("button", "dlg-primary danger", t("common.yes"));
    const no = h("button", "dlg-secondary", t("common.no"));
    bar.append(yes, no);
    box.append(list, bar);
    back.appendChild(box);
    document.body.appendChild(back);
    requestAnimationFrame(() => back.classList.add("in"));
    const done = (v: boolean) => {
      document.removeEventListener("keydown", key, true);
      back.classList.remove("in");
      setTimeout(() => back.remove(), 160);
      resolve(v);
    };
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); done(false); }
    };
    document.addEventListener("keydown", key, true);
    yes.addEventListener("click", () => done(true));
    no.addEventListener("click", () => done(false));
    back.addEventListener("mousedown", (e) => { if (e.target === back) done(false); });
    no.focus();
  });
}

/** One part: header (title, count, buttons) + virtual list with its own scroll (+ optional footer). */
class Part<T = FileEntry> {
  readonly el = h("div", "gp");
  readonly head = h("div", "gp-head");
  readonly title: HTMLElement;
  readonly count = h("span", "gp-count", "0");
  readonly tools = h("div", "gp-tools");
  readonly scroller = h("div", "gp-list");
  private readonly spacer = h("div", "gp-spacer");
  private readonly rows = h("div", "gp-rows");
  private items: T[] = [];
  private raf = 0;

  constructor(readonly id: PartId, title: string, private readonly rowH: number, private readonly row: (f: T, i: number) => HTMLElement) {
    this.el.dataset.part = id;
    this.title = h("span", "gp-title", title);
    // Header: title, count and the part's icon buttons.
    this.head.append(this.title, this.count, this.tools);
    this.spacer.appendChild(this.rows);
    this.scroller.appendChild(this.spacer);
    this.el.append(this.head, this.scroller);
    this.scroller.addEventListener("scroll", () => this.schedule(), { passive: true });
    new ResizeObserver(() => this.schedule()).observe(this.scroller);
  }

  /** count: the number in the header (default = rows). */
  set(items: T[], count = items.length) {
    this.items = items;
    this.count.textContent = String(count);
    this.el.classList.toggle("empty", items.length === 0);
    this.spacer.style.height = items.length * this.rowH + "px";
    // pressed by the others it keeps its header and three rows (or all of them, when there are fewer)
    this.el.style.setProperty("--least", `${HEAD + Math.min(items.length, 3) * this.rowH}px`);
    this.draw();
  }

  /** Redraw the rows in view (selection changed). */
  redraw() { this.draw(); }

  get files() { return this.items; }
  /** Its list does not fit: only a piece of it shows. */
  get cut() { return this.scroller.scrollHeight > this.scroller.clientHeight + 2; }

  button(icon: IconName, tip: string, fn: () => void, cls = "") {
    const b = iconButton(icon, tip, fn, cls);
    this.tools.appendChild(b);
    return b;
  }

  private schedule() {
    if (this.raf) return;
    this.raf = requestAnimationFrame(() => { this.raf = 0; this.draw(); });
  }

  /** Only the rows in view (plus a margin) exist in the DOM: thousands of files scroll without lag. */
  private draw() {
    const top = this.scroller.scrollTop;
    const height = this.scroller.clientHeight || 200;
    const R = this.rowH, first = Math.max(0, Math.floor(top / R) - 8);
    const last = Math.min(this.items.length, Math.ceil((top + height) / R) + 8);
    this.rows.style.transform = `translateY(${first * R}px)`;
    const frag = document.createDocumentFragment();
    for (let i = first; i < last; i++) frag.appendChild(this.row(this.items[i], i));
    this.rows.replaceChildren(frag);
  }
}

// The most the commits' part takes, % of the parts' stack: the same in every tab, kept between runs.
const TREE_KEY = "focus.treeShare";
let treeShare = 35;
function setTreeShare(pct: number, save: boolean) {
  treeShare = Math.round(Math.min(50, Math.max(15, pct)) * 10) / 10;
  document.documentElement.style.setProperty("--tree-h", treeShare + "%");
  if (save) try { localStorage.setItem(TREE_KEY, String(treeShare)); } catch { /* private storage off: default next time */ }
}
setTreeShare(Number(localStorage.getItem(TREE_KEY)) || 35, false);

export class FilesPanel {
  readonly root = h("section", "files");
  private readonly stack = h("div", "gp-stack");
  private readonly rootPlate = h("div", "gp-root", t("git.rootPlate"));
  /** A tab that is in no project yet: one plate instead of the four parts. */
  private readonly nonePlate = h("div", "gp-none");
  private none = false;
  private readonly tree: Part<TreeItem>;
  private readonly picked: Part<RangeFile>;
  private readonly files: Record<"staged" | "unstaged", Part>;
  private readonly pickedSub = h("div", "gp-sub");
  private readonly branchName = h("b", "files-branch");
  private readonly prBtn = h("button", "files-pr", t("git.pr")) as HTMLButtonElement;
  private readonly pushBtn: HTMLElement;
  private readonly msg = h("textarea", "commit-msg") as HTMLTextAreaElement;
  private readonly commitBtn = h("button", "gp-commit", t("git.commit")) as HTMLButtonElement;
  /** Commit is off until something is staged and the message has text. */
  private updateCommit() { this.commitBtn.disabled = !this.files.staged.files.length || !this.msg.value.trim(); }
  private readonly note = h("div", "files-note");
  private active?: PartId;
  private isRoot = false;
  private timer = 0;
  private sig = "";
  /** The branch tree as last drawn, its lane geometry and what is picked in it. */
  private data?: BranchTree;
  private geo: TreeGeo = { lanes: [], width: 0 };
  private sel: Pick = { lane: 0 };
  private pickedKey = "";
  private pickedRange?: PickedRange;
  private pickToken = 0;

  /** Click on a file: the view reveals its block (if it is on the map); a file of "Changes" may open its diff of range. */
  onReveal?: (file: string, section: Section, range?: PickedRange) => void;
  onChange?: () => void;
  /** "Jump" in the panel head: this branch into the main folder (only a tab in a thin copy can). */
  onJump?: () => void;
  private readonly jumpBtn: HTMLButtonElement;
  /** Called whenever the parts are drawn (the first time = the panel is up). */
  onShow?: () => void;

  constructor(private readonly tabId: string, private readonly api: FilesApi) {
    const head = h("header", "files-head");
    this.jumpBtn = iconButton("jump", t("tab.jump"), () => this.onJump?.(), "jump") as HTMLButtonElement;
    this.jumpBtn.disabled = true;
    const tools = h("div", "files-tools");
    tools.append(this.jumpBtn);
    const mark = h("span", "fh-mark");
    mark.innerHTML = svg("branch");
    this.branchName.textContent = t("git.title");
    head.append(mark, this.branchName, tools);

    const mk = (id: "staged" | "unstaged", title: string) => new Part(id, title, FILE_ROW, (f) => this.fileRow(f, id, id));
    this.files = { staged: mk("staged", t("git.staged")), unstaged: mk("unstaged", t("git.changes")) };
    this.tree = new Part<TreeItem>("tree", t("git.branch"), ROW, (it, i) => this.treeRow(it, i));
    this.picked = new Part<RangeFile>("picked", t("git.allChanges"), FILE_ROW, (f) => this.fileRow(f, "picked", "branch"));
    this.picked.head.after(this.pickedSub);
    const P = this.files;
    this.prBtn.title = t("git.prTip");
    this.prBtn.hidden = true;
    this.prBtn.addEventListener("click", () => void this.pr());
    this.pushBtn = this.tree.button("push", t("git.push"), () => void this.run(() => this.api.push(this.tabId)), "accent push");
    P.staged.button("unstage", t("git.unstageAll"), () => void this.act("unstage", "staged", P.staged.files), "all");
    P.staged.button("revert", t("git.revertAllStaged"), () => void this.revert("staged", P.staged.files), "all danger");
    P.unstaged.button("stage", t("git.stageAll"), () => void this.act("stage", "unstaged", P.unstaged.files), "all");
    P.unstaged.button("revert", t("git.revertAllChanges"), () => void this.revert("unstaged", P.unstaged.files), "all danger");

    // Commit box lives at the bottom of "Застейджено"; shown only while that part is active (text is kept).
    this.msg.placeholder = t("git.commitPh");
    this.msg.addEventListener("input", () => { this.updateCommit(); this.onChange?.(); });
    this.msg.addEventListener("click", (e) => e.stopPropagation());
    this.commitBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      if (this.commitBtn.disabled) return;
      void this.run(() => this.api.commit(this.tabId, this.msg.value), () => { this.msg.value = ""; this.updateCommit(); this.onChange?.(); });
    });
    this.updateCommit();
    const box = h("div", "gp-commit-box");
    box.append(this.msg, this.commitBtn);
    P.staged.el.appendChild(box);

    this.rootPlate.title = t("git.rootTip");
    this.nonePlate.append(h("b", "", t("git.noProject")), h("small", "", t("git.noProjectNote")));
    this.stack.append(this.nonePlate, this.rootPlate, P.unstaged.el, P.staged.el, this.tree.el, this.treeSplit(), this.picked.el);
    for (const p of this.allParts()) {
      p.el.addEventListener("click", () => this.activate(p.id));
      // A click inside an inactive part that shows only a piece of its list opens it: no file is picked by that click
      // (the header and its buttons work as usual). Commits answer the first click.
      if (p !== this.tree) p.el.addEventListener("click", (e) => {
        if (this.active === p.id || !p.cut || p.head.contains(e.target as Node)) return;
        e.stopPropagation();
        e.preventDefault();
        this.activate(p.id);
      }, true);
      p.head.addEventListener("click", (e) => {
        if (this.active === p.id) { e.stopPropagation(); this.activate(undefined); } // header of the active part: back to equal
      });
    }
    this.root.addEventListener("keydown", (e) => { if (e.key === "Escape" && this.active) { e.stopPropagation(); this.activate(undefined); } });
    this.root.tabIndex = -1;
    this.root.append(head, this.stack, this.note, this.prBtn);
  }

  /** A card above the parts (a review's verdict, src/reviewVerdict.ts). */
  mountTop(card: HTMLElement) { this.root.insertBefore(card, this.stack); }

  private allParts(): Part<any>[] { return [this.tree, this.picked, this.files.staged, this.files.unstaged]; }

  /** Handle under the commits: the most they take is a share of the stack (default 35 %, 15-50 %), one for all tabs. */
  private treeSplit(): HTMLElement {
    const bar = h("div", "gp-tsplit");
    bar.addEventListener("mousedown", (e) => {
      if (e.button !== 0) return;
      e.preventDefault();
      e.stopPropagation();
      const box = this.stack.getBoundingClientRect(), top = this.tree.el.getBoundingClientRect().top;
      bar.classList.add("drag");
      this.stack.classList.add("tdrag");
      const move = (ev: MouseEvent) => setTreeShare(((ev.clientY - top) / Math.max(1, box.height)) * 100, false);
      const up = () => {
        bar.classList.remove("drag");
        this.stack.classList.remove("tdrag");
        window.removeEventListener("mousemove", move);
        window.removeEventListener("mouseup", up);
        setTreeShare(treeShare, true);
      };
      window.addEventListener("mousemove", move);
      window.addEventListener("mouseup", up);
    });
    bar.addEventListener("click", (e) => e.stopPropagation()); // not a click on a part
    return bar;
  }

  get message() { return this.msg.value; }
  set message(v: string) { this.msg.value = v; }

  /** The active part gets the room, the others give way down to a few rows; undefined = all alike. */
  activate(id: PartId | undefined) {
    this.active = id;
    this.stack.classList.toggle("has-active", !!id);
    for (const p of this.allParts()) p.el.classList.toggle("active", p.id === id);
    if (id === "staged") setTimeout(() => this.msg.focus({ preventScroll: true }), 300);
    else this.root.focus({ preventScroll: true });
  }

  /**
   * Poll only the shown panel while the window has focus; hidden ones refresh on map updates (hooks), after a background
   * fetch moved origin and once when shown again.
   */
  start() {
    void this.refresh();
    clearInterval(this.timer);
    this.timer = window.setInterval(() => { if (this.shown && document.hasFocus()) void this.refresh(); }, 4000);
  }

  stop() { clearInterval(this.timer); this.timer = 0; }

  private shown = false;
  setShown(on: boolean) {
    const was = this.shown;
    this.shown = on;
    if (on && !was && this.timer) void this.refresh();
  }

  /** The tab is in no project: a plate instead of the parts, nothing to ask git about; off = the parts. */
  setNone(on: boolean) {
    this.none = on;
    this.stack.classList.toggle("none", on);
    if (on) { this.branchName.textContent = t("git.title"); this.prBtn.hidden = true; }
    if (!on) return;
    this.stop();
    this.activate(undefined);
    this.onShow?.();
  }
  /** The tab looks at another folder: its parts are drawn anew even when they look the same. */
  folderChanged() { this.sig = ""; if (this.timer) void this.refresh(); }

  /** Jump is possible only from a thin copy (the tab in the main folder is already "live")... */
  private thin = false;
  /** The main folder is on this branch already (switched outside Focus): the jump just moves the tab there. */
  private mainHere = false;
  setJumpEnabled(on: boolean) { this.thin = on; this.updateJump(); }
  private updateJump() {
    this.jumpBtn.disabled = !this.thin;
    this.jumpBtn.title = this.thin && this.mainHere ? t("tab.jumpHere") : t("tab.jump");
  }

  async refresh() {
    if (this.none) return;
    let f: BranchParts;
    try { f = await this.api.branchFiles(this.tabId); if (!f) return; } // undefined: git is busy with a write, keep the list
    catch (e) { f = { staged: [], unstaged: [], hasUpstream: false, error: String(e) }; }
    dropPeekCache(this.tabId, "work"); // a changed file may change again without a new status: its hover diff is asked anew
    const sig = JSON.stringify(f);
    if (sig === this.sig) { if (this.pickedStale) void this.loadPicked(); return; }
    this.sig = sig;
    if (!f.error) cachePut(`files.${this.tabId}`, f);
    this.show(f);
  }

  /** Draw the four parts (also from the cache of the previous run before git answers). */
  show(f: BranchParts) {
    this.onShow?.();
    dropPeekCache(this.tabId);
    const tree = f.tree?.rows ? f.tree : undefined; // an old cache or an error: no tree
    this.isRoot = !!tree?.root;
    this.stack.classList.toggle("is-root", this.isRoot);
    this.showTree(tree);
    this.files.staged.set(sortFiles(f.staged ?? []));
    this.files.unstaged.set(sortFiles(f.unstaged ?? []));
    this.updateCommit();
    this.mainHere = !!f.mainHere;
    this.updateJump();
    if (f.error) this.say(f.error, true);
    // The branch went to the main folder outside Focus: not an error - the jump moves the tab after it.
    else if (f.elsewhere && f.mainHere) this.say(t("git.branchInMain"));
    else if (f.elsewhere) this.say(f.elsewhere === "HEAD" ? t("git.elsewhereDetached") : t("git.elsewhere", { branch: f.elsewhere }), true);
    else if (this.saidElsewhere) this.say("");
    this.saidElsewhere = !f.error && !!f.elsewhere;
  }
  private saidElsewhere = false;

  /** Draw the branch tree; keep the pick while it is still there; reload "Changes" only when its range changed. */
  private showTree(tree: BranchTree | undefined) {
    this.data = tree;
    const items: TreeItem[] = [];
    if (tree && (tree.rows.length || tree.base)) {
      items.push({ kind: "top" });
      for (const c of tree.rows) items.push({ kind: "c", c });
      if (tree.more > 0) items.push({ kind: "more", n: tree.more });
      if (tree.base && !tree.root) items.push({ kind: "base" });
    }
    this.geo = treeGeo(tree, items);
    this.branchName.textContent = this.branchName.title = tree?.branch || t("git.title");
    this.prBtn.hidden = !tree || tree.root;
    this.pushBtn.classList.toggle("dim", !tree?.rows.some((c) => c.lane === 0 && !c.pushed));
    // A picked commit that is gone, or origin's line that is merged: back to all changes of our line.
    const s = this.sel;
    if ("sha" in s ? !tree?.rows.some((c) => c.sha === s.sha) : s.lane === 1 && !tree?.theirs) this.sel = { lane: 0 };
    this.tree.set(items, tree?.ours.commits ?? 0);
    void this.loadPicked();
  }

  /** A click on a commit or a line's stack: "Changes" shows it and opens (becomes the active part). */
  private pick(p: Pick) {
    this.sel = p;
    this.tree.redraw();
    this.activate("picked");
    void this.loadPicked();
  }

  /** The picked commit (against its first parent) or a line's "all changes", with the header words of "Changes". */
  private rangeOf(): { r: PickedRange; title: string; sub: string } | undefined {
    const d = this.data, s = this.sel;
    if (!d) return undefined;
    if ("sha" in s) {
      const c = d.rows.find((x) => x.sha === s.sha);
      if (!c) return undefined;
      return { r: { rev: c.sha, baseRev: c.parent ?? "", pushed: c.pushed }, title: t("git.commitChanges"), sub: `${c.subject} · ${c.sha.slice(0, 7)} · ${ago(c.time)}` };
    }
    if (s.lane === 1 && d.theirs) {
      const n = d.theirs.commits;
      return { r: { rev: d.theirs.rev, baseRev: d.theirs.baseRev, pushed: true }, title: t("git.allChangesOrigin"),
        sub: d.root ? t("git.allSubOriginRoot", { n }) : t("git.allSubOrigin", { parent: d.parentName, n }) };
    }
    const n = d.ours.commits;
    return { r: { rev: d.ours.rev, baseRev: d.ours.baseRev, pushed: false }, title: t("git.allChanges"),
      sub: d.root ? t("git.allSubRoot", { n }) : t("git.allSub", { parent: d.parentName, n }) };
  }

  /** "git is busy" answered the last load: try again on the next poll. */
  private pickedStale = false;
  private async loadPicked() {
    const x = this.rangeOf();
    this.picked.title.textContent = x?.title ?? t("git.allChanges");
    // whose files these are: under the header for a picked commit, in its hint for the whole branch
    const one = "sha" in this.sel || this.sel.lane === 1;
    this.pickedSub.textContent = one ? x?.sub ?? "" : "";
    this.pickedSub.title = this.picked.title.title = x?.sub ?? "";
    const key = x ? `${x.r.baseRev}..${x.r.rev}` : "";
    if (key === this.pickedKey && !this.pickedStale) return;
    const token = ++this.pickToken;
    let list: RangeFile[] = [];
    if (x && x.r.rev && x.r.rev !== x.r.baseRev) {
      const r = await this.api.rangeFiles(this.tabId, x.r.rev, x.r.baseRev);
      if (token !== this.pickToken) return; // picked something else meanwhile
      if (r === undefined) { this.pickedStale = true; return; }
      if (Array.isArray(r)) list = r;
      else this.say(r.error, true);
    }
    this.pickedStale = false;
    this.pickedKey = key;
    this.pickedRange = x?.r;
    this.picked.set(sortFiles(list));
  }

  /** One row of the tree: its piece of the lines (each row draws its own: the list stays virtual), dot, words. */
  private treeRow(it: TreeItem, i: number): HTMLElement {
    const row = h("div", "files-row gt-row gt-" + it.kind);
    const gut = h("span", "gt-gut");
    gut.style.width = this.geo.width + "px";
    gut.innerHTML = this.gutterSvg(it, i);
    row.appendChild(gut);
    this.geo.lanes.forEach((L, lane) => {
      if (!L || L.icon !== i) return;
      const on = !("sha" in this.sel) && this.sel.lane === lane;
      const b = h("button", `gt-all l${lane}${on ? " on" : ""}`);
      b.innerHTML = svg("all");
      b.title = t(lane ? "git.allTipOrigin" : "git.allTip");
      b.style.left = LX[lane] - 8 + "px";
      b.addEventListener("click", (e) => { e.stopPropagation(); this.pick({ lane: lane as 0 | 1 }); });
      gut.appendChild(b);
    });
    const d = this.data;
    if (it.kind === "c") {
      const c = it.c;
      if ("sha" in this.sel && this.sel.sha === c.sha) row.classList.add("sel");
      row.append(h("span", "gt-msg", c.subject));
      if (c.sha === d?.head) row.append(h("span", "gt-chip head", "HEAD"));
      if (c.sha === d?.origin) row.append(h("span", "gt-chip org", "origin"));
      row.append(h("span", "gt-when", ago(c.time)));
      row.title = `${c.subject}${c.body ? "\n\n" + c.body : ""}\n\n${c.sha.slice(0, 10)} · ${c.author} · ${new Date(c.time * 1000).toLocaleString(lang())}`;
      row.addEventListener("click", (e) => { if ((e.target as HTMLElement).closest(".gt-all")) return; e.stopPropagation(); this.pick({ sha: c.sha }); });
    } else if (it.kind === "top") {
      // the first row: the whole branch at once (its own line; origin's has only the icon)
      const lane = this.geo.lanes.findIndex((L) => L?.icon === i);
      if (lane >= 0) {
        if (!("sha" in this.sel) && this.sel.lane === lane) row.classList.add("sel");
        row.append(h("span", "gt-msg", t("git.together")));
        row.addEventListener("click", (e) => { if ((e.target as HTMLElement).closest(".gt-all")) return; e.stopPropagation(); this.pick({ lane: lane as 0 | 1 }); });
      }
    } else if (it.kind === "base") {
      row.append(h("span", "gt-msg dim", t("git.branchedOff")), h("span", "gt-chip par", d?.parentName ?? ""));
      row.title = d?.base?.slice(0, 10) ?? "";
    } else if (it.kind === "more") row.append(h("span", "gt-msg dim", t("git.more", { n: it.n })));
    return row;
  }

  private gutterSvg(it: TreeItem, i: number): string {
    const m = ROW / 2;
    const dotLane = it.kind === "c" ? it.c.lane : it.kind === "base" ? 0 : -1;
    const r = it.kind === "c" ? 4 : 3.4;
    const seg = (x: number, a: number, b: number, lane: number) => `<path class="ln l${lane}" d="M${x} ${a}V${b}"/>`;
    let s = "";
    this.geo.lanes.forEach((L, lane) => {
      if (!L || i < L.from || i > L.to) return;
      const x = LX[lane];
      const top = i === L.from ? m + 7 : 0; // the icon row: the line starts under the stack
      const bottom = i === L.to ? m : ROW;
      if (L.curve && i === L.to) { s += `<path class="ln l${lane}" d="M${x} ${top}Q${x} ${m} ${LX[0] + r} ${m}"/>`; return; }
      // The line breaks around a dot: a hollow dot stays hollow on any background.
      if (dotLane === lane) {
        if (top < m - r) s += seg(x, top, m - r, lane);
        if (bottom > m + r) s += seg(x, m + r, bottom, lane);
      } else if (bottom > top) s += seg(x, top, bottom, lane);
    });
    if (it.kind === "c") s += `<circle class="dot l${it.c.lane}${it.c.pushed ? " full" : ""}" cx="${LX[it.c.lane]}" cy="${m}" r="${r}"/>`;
    if (it.kind === "base") s += `<circle class="dot base" cx="${LX[0]}" cy="${m}" r="${r}"/>`;
    return `<svg width="${this.geo.width}" height="${ROW}">${s}</svg>`;
  }

  private fileRow(e: FileEntry, part: PartId, sec: Section): HTMLElement {
    const row = h("div", "files-row file");
    const fresh = e.status === "?";
    const st = h("span", `st st-${fresh ? "u" : e.status.toLowerCase()}`, fresh ? "+" : e.status);
    // The folder (small, grey) above the name; what does not fit is cut in the middle, the full path is in the tooltip.
    const slash = e.path.lastIndexOf("/"), avail = Math.max(80, (this.root.clientWidth || 290) - 126);
    const what = h("span", "files-what");
    if (slash > 0) what.append(h("span", "files-dir", middle(e.path.slice(0, slash), Math.floor(avail / 6)) + "/"));
    what.append(h("span", "files-name", middle(e.path.slice(slash + 1), Math.floor(avail / 6.8))));
    row.title = e.path;
    row.append(st, what);
    if (e.add) row.append(h("span", "fc-add", `+${e.add}`));
    if (e.del) row.append(h("span", "fc-del", `−${e.del}`));
    const counts = part === "picked";
    // The click also activates the part (bubbles); a file of "Changes" carries its range (for the diff window).
    row.addEventListener("click", () => this.onReveal?.(e.path, sec, counts ? this.pickedRange : undefined));
    // Rest the mouse on the row: its diff in a bubble instead of the tooltip.
    const src: PeekSource | undefined = part === "picked"
      ? (this.pickedRange?.rev ? { kind: "range", rev: this.pickedRange.rev, baseRev: this.pickedRange.baseRev } : undefined)
      : this.peekSource(part === "staged" ? "staged" : "unstaged", e);
    if (src) diffPeek(row, this.api, this.tabId, e.path, src);
    const acts = h("span", "row-acts");
    row.appendChild(acts);
    const act = (icon: IconName, tip: string, fn: () => void, cls = "") => acts.appendChild(iconButton(icon, tip, fn, "row " + cls));
    if (part === "unstaged") {
      act("stage", t("git.stage"), () => void this.act("stage", "unstaged", [e]));
      act("revert", fresh ? t("git.revertNew") : t("git.revert"), () => void this.revert("unstaged", [e]), "danger");
    }
    if (part === "staged") {
      act("unstage", t("git.unstage"), () => void this.act("unstage", "staged", [e]));
      act("revert", t("git.revert"), () => void this.revert("staged", [e]), "danger");
    }
    return row;
  }

  /** The diff a file of "Staged" / "Changes" stands for (a new untracked file: the whole file as added). */
  private peekSource(section: "staged" | "unstaged", f: FileEntry): PeekSource {
    return section === "staged" ? { kind: "staged" } : { kind: "unstaged", untracked: f.status === "?" };
  }

  private act(action: "stage" | "unstage", section: string, files: FileEntry[]) {
    if (!files.length) return Promise.resolve();
    return this.run(() => this.api.fileAction(this.tabId, action, section, files));
  }

  private async revert(section: "staged" | "unstaged", files: FileEntry[]) {
    if (!files.length) return;
    const title = section === "staged"
      ? (files.length === 1 ? t("git.confirmStagedOne") : t("git.confirmStagedMany", { n: files.length }))
      : (files.length === 1 ? t("git.confirmChangesOne") : t("git.confirmChangesMany", { n: files.length }));
    const peek = (row: HTMLElement, f: FileEntry) => diffPeek(row, this.api, this.tabId, f.path, this.peekSource(section, f));
    if (!(await confirmRevert(title, files, peek))) return;
    await this.run(() => this.api.fileAction(this.tabId, "revert", section, files));
  }

  /** The hosting's page for a new pull request of this branch, prefilled, in the browser: the user creates it there.
   *  Also when an AI asks (create_pr). Returns what happened, for that AI. */
  async pr(title?: string, description?: string): Promise<string> {
    const r = await this.api.prPage(this.tabId, title, description);
    if (r.error) { this.say(r.error, true); return `Error: ${r.error}`; }
    this.note.replaceChildren();
    const a = h("a", "pr-link", r.link) as HTMLAnchorElement;
    a.href = "#";
    a.addEventListener("click", (e) => { e.preventDefault(); if (r.link) void this.api.openExternal(r.link); });
    this.note.append(t("pr.opened") + " ", a);
    this.note.classList.remove("err");
    this.note.classList.add("show");
    return `The page for a new pull request is open in the user's browser (${r.link}); the user creates it there.`;
  }

  private say(text: string, err = false) {
    this.note.textContent = text;
    this.note.classList.toggle("err", err);
    this.note.classList.toggle("show", !!text);
  }

  private async run(fn: () => Promise<string | undefined>, ok?: () => void) {
    this.say("…");
    const err = await fn();
    this.say(err ?? "", !!err);
    if (!err) ok?.();
    this.sig = "";
    await this.refresh();
  }
}
