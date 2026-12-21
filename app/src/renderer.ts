// Renderer (ES module). Tabs; each tab = claude in its own pty (left) + view host with its own change map (right).
// Globals from UMD bundles in index.html:
declare const Terminal: any;
declare const FitAddon: any;

import { InputPanel, type InputApi } from "./inputPanel.js";
import { t, format, setStrings, translatePage } from "./i18n.js";
import { chooseBranch, type ProjectsApi } from "./projectsDialog.js";
import { duoProjectMenu, fmtWhen, importDuo, type DuoProject, type DuoProjectHost } from "./duoProjects.js";
import { FilesPanel, confirmYesNo, showError, type FilesApi, type Hunk } from "./filesPanel.js";
import { addLoader } from "./loading.js";
import { StatusStrip, setLimits, type Limits, type ModelInfo } from "./statusStrip.js";
import { openSettings, type SettingsApi, type UpdateStatus } from "./settings.js";
import { initSkins, resolveSkin, skinAccent, terminalTheme, themeOf, onTabSkins, contrastReport, skinList, skinMenuAt, tabSkinsChanged, applyBackdrop, DEFAULT_SKIN, type SkinInfo } from "./skins.js";
import { MiniPlayer, type YtState } from "./youtube.js";
import { VerdictCard, toVerdict, type Verdict } from "./reviewVerdict.js";
import { TabStrip } from "./tabStrip.js";
import { ReportNotice } from "./reportDialog.js";
import { DuoPane, fitTerminal, DUO_SCROLLBACK, FIT_QUIET_MS, type DuoApi, type DuoMsg, type CodexInfo, type DuoAuto } from "./duoPane.js";
import type { ResultInfo } from "./duoResult.js";

/** The tab bar: two sets of tabs and "+", laid out by its own code (src/tabStrip.ts). */
const tabStrip = new TabStrip(document.getElementById("tabs")!, document.getElementById("plus-group")!);

interface ViewInfo {
  id: string; name: string; data: string[]; url: string; strings?: Record<string, string>;
  /** Variations of the view, switched from the right-click menu on it; the first is the default. */
  variants?: { id: string; name: string }[];
}
interface TabInfo {
  id: string; project: string; title: string; port: number; serverError?: string;
  repo?: string; branch?: string; parent?: string; thin?: boolean; starting?: boolean; skin?: string; find?: boolean;
  /** Talk tab ("+"): a conversation in the main folder; review_branch makes it a review tab, open_branch a branch tab. */
  talk?: boolean;
  review?: boolean; reviewBranch?: string; reviewRef?: string; reviewBase?: string;
  /** Focus Duo: Claude and Codex (ChatGPT) in one tab with a shared chat instead of the map. */
  duo?: boolean;
  /** A chat not in a project yet: Claude moves this same tab into a project (use_project). */
  free?: boolean;
}
/** A jump that did not happen: a plain sentence, git's own words under "Details". */
interface JumpError { message: string; details?: string }
/** The main folder's changes of no tab that a jump set aside in git stash: the stash commit, its label, how many files. */
interface JumpAside { sha: string; label: string; files: number }
/** Talk, branch search and review tabs: Claude reads the main folder; the tab owns no branch (a plate instead of the git parts). */
const readsMain = (i: TabInfo) => !!(i.talk || i.find || i.review);
/** Tabs without git parts of their own: a plate in the git column (a chat without a project has no git at all). */
const plated = (i: TabInfo) => readsMain(i) || !!i.free;
type StartMode = "new" | "continue" | "resume";
interface SavedTab {
  /** leftPct, inputH: older saves kept the frame sizes per tab; now they are one for the window (UiState). */
  key: string; project: string; title: string; sessionId?: string; draft?: string; leftPct?: number; inputH?: number;
  repo?: string; branch?: string; parent?: string; filesCollapsed?: boolean; commitMsg?: string; find?: boolean; talk?: boolean;
  review?: boolean; reviewBranch?: string; reviewRef?: string; reviewBase?: string; topic?: string;
  /** Review tab: Claude's last review_verdict (cleared when another branch is reviewed). */
  verdict?: Verdict;
  /** The tab's own skin ("" = default). */
  skin?: string;
  /** In the right set of tabs. */
  right?: boolean;
  duo?: boolean;
  free?: boolean;
}
interface UiState { mapLeft?: boolean; active?: number; tabs: SavedTab[]; filesW?: number; leftPct?: number; inputH?: number; termFont?: number; yt?: YtState }
interface CreateOpts {
  project?: string; pick?: boolean; mode?: StartMode; key?: string; title?: string; sessionId?: string;
  repo?: string; branch?: string; newBranch?: boolean; parent?: string; find?: boolean; talk?: boolean;
  review?: boolean; reviewBranch?: string; reviewRef?: string; reviewBase?: string;
  restored?: boolean; skin?: string; duo?: boolean; free?: boolean;
  /** open_chat: the message (headed with the sender tab) the new tab's Claude starts with. */
  message?: string;
}

interface LensApi extends InputApi, ProjectsApi, FilesApi, SettingsApi, DuoApi {
  getConfig(): Promise<{ views: ViewInfo[]; strings: Record<string, string>; skins: SkinInfo[] }>;
  startup(): Promise<{ project?: string; state?: UiState; recent: string[]; needProjects?: boolean }>;
  saveState(s: UiState): void;
  saveStateSync(s: UiState): void;
  getRecent(): Promise<string[]>;
  /** The jump button (after the yes): an error to show, or undefined - jumped, or waiting for Claude (onTabJump says so). */
  jumpTab(id: string): Promise<JumpError | undefined>;
  /** Claude's jump_here: the answer for Claude; error: the jump cannot happen (the person sees it too). */
  jumpAsk(id: string): Promise<{ text: string; error?: JumpError }>;
  /** Cancel on the bar of a waiting jump (false: it has started already). */
  jumpCancel(id: string): Promise<boolean>;
  /** The notice after a jump set aside the main folder's changes of no tab: take them into the tab, or drop them. */
  asideDo(id: string, sha: string, how: "take" | "drop"): Promise<JumpError | undefined>;
  /** A jump of the tab: "wait" (who: the other tab's name, "" = this tab's Claude), "run", "" (over; error: why not). */
  onTabJump(cb: (id: string, state: string, who: string, error: JumpError | null, agents: boolean) => void): void;
  /** A jump set aside the main folder's changes of no tab in git stash. */
  onTabAside(cb: (id: string, aside: JumpAside) => void): void;
  /** The reset button: the tab's Claude starts over with an empty conversation; onTabReset comes before its first output. */
  resetClaude(id: string): Promise<boolean>;
  /** A chat without a project: the projects for Claude, moving this tab into one, adding a repository from disk. */
  focusProjects(id: string): Promise<string>;
  useProject(id: string, project: string, branch?: string, create?: boolean, base?: string): Promise<string>;
  addProjectAt(id: string, dir: string): Promise<string>;
  onTabReset(cb: (id: string) => void): void;
  /** Claude's open_branch in a project's tab - branch, talk, branch search or review (create: a new branch from base):
   *  the answer for Claude, and a tab to switch to if the branch is open. */
  openBranch(id: string, branch: string, create?: boolean, base?: string, jump?: boolean): Promise<{ text: string; activate?: string }>;
  /** Right click on a tab: its project's skin; returns the skin of every open tab. */
  tabSetSkin(tabId: string, skin: string | null): Promise<Record<string, string>>;
  /** The skins changed on disk (a user skin edited, added or removed): the new list. */
  onSkinsChanged(cb: (list: SkinInfo[]) => void): void;
  /** Claude's review_branch in a review or talk tab: the answer for Claude and, on success, the resolved branch for the map. */
  reviewBranch(id: string, branch: string, base?: string): Promise<{ text: string; branch?: string; ref?: string; base?: string; title?: string }>;
  onTabMoved(cb: (info: TabInfo, inPlace?: boolean) => void): void;
  tabShown(id: string): void;
  onPanelsRefresh(cb: (ids: string[]) => void): void;
  onTabReady(cb: (info: TabInfo) => void): void;
  onTabStatus(cb: (id: string, text: string) => void): void;
  /** Claude's state from its hooks: "busy" | "wait" | "done" | "" (nothing yet). */
  onTabClaude(cb: (id: string, state: string) => void): void;
  /** Context share of a tab from Claude's status line (null: no messages yet). */
  onTabLine(cb: (id: string, ctx: number | null, model: ModelInfo | null) => void): void;
  /** Account limits (5 hours, week): one snapshot for the whole app. */
  onLimits(cb: (l: Limits) => void): void;
  limitsGet(): Promise<Limits | null>;
  createTab(opts: CreateOpts): Promise<(TabInfo & { error?: string }) | undefined>;
  closeTab(id: string): Promise<void>;
  readFile(id: string, file: string, rev?: string): Promise<string>;
  readBytes(id: string, file: string, rev?: string, fetch?: boolean): Promise<FileBytes>;
  codeQuery(id: string, what: string, args: Record<string, string | number>): Promise<unknown>;
  startPty(id: string, cols: number, rows: number): void;
  writePty(id: string, data: string): void;
  /** send_to_tab: typed into that tab's Claude now, or queued until it is up and its turn is over. */
  sendToTab(id: string, text: string): Promise<"sent" | "queued" | "gone">;
  /** report_focus_problem: Focus cleans the text and keeps it until the person's answer; reportSend sends it, reportDrop forgets it. */
  reportPrepare(text: string, kind: string, images: string[], extra: string[]):
    Promise<{ error: string } | { token: string; text: string; cut: number; thumbs: string[]; skipped: number }>;
  reportSend(token: string, withImages: boolean): Promise<string>;
  reportDrop(token: string): void;
  resizePty(id: string, cols: number, rows: number): void;
  onPtyData(cb: (id: string, d: string) => void): void;
  onPtyExit(cb: (id: string, code: number) => void): void;
  onServerStatus(cb: (s: any) => void): void;
  onSelftest(cb: (what: string, arg?: string) => void): void;
  setTitle(t: string): void;
  signalReady(id: string): void;
  onSelftestInput(cb: (msg: { tab: string; text: string; image?: string }) => void): void;
  onUpdateStatus(cb: (s: UpdateStatus) => void): void;
  /** Focus Duo: an agent's chat_post (the answer for the agent), chat_history, Codex's terminal and numbers, chat messages. */
  duoAgentPost(id: string, agent: string, text: string, re?: number, images?: string[], quiet?: boolean): Promise<string>;
  /** chat_history: after = a message number, last = the latest N; neither = what the agent has not read. */
  duoHistory(id: string, agent: string, after?: number, last?: number): Promise<string>;
  /** The "New in chat" line every Duo tool's answer ends with ("" when nothing is new for the agent). */
  duoNews(id: string, agent: string): Promise<string>;
  /** chat_media: a message's clips for an agent, as JSON for the server (text, frame files, sound files). */
  duoMedia(id: string, agent: string, n: number, start?: number): Promise<string>;
  onCodexData(cb: (id: string, d: string) => void): void;
  onCodexExit(cb: (id: string, code: number) => void): void;
  onCodexInfo(cb: (id: string, info: CodexInfo) => void): void;
  onDuoMsg(cb: (id: string, m: DuoMsg) => void): void;
  /** The Duo result: an agent's result_* tool (the answer for the agent); the page opened or changed on disk. */
  duoResultTool(id: string, agent: string, op: string, args: Record<string, unknown>): Promise<string>;
  onDuoResult(cb: (id: string, info: ResultInfo) => void): void;
  onDuoResultReload(cb: (id: string, files: string[]) => void): void;
  /** Focus Duo: an agent's duo_title (the answer for the agent), the user's rename, the name shown; the Duos to continue. */
  duoTitle(id: string, text: string): Promise<string>;
  duoSetTitle(id: string, text: string): void;
  onDuoTitle(cb: (id: string, title: string) => void): void;
  /** Which agents of a Duo the person disconnected from the chat (main's word, after every change). */
  onDuoPaused(cb: (id: string, paused: { claude?: boolean; codex?: boolean }) => void): void;
  onDuoAuto(cb: (id: string, auto: DuoAuto) => void): void;
  /** The 5 Duo projects worked on last. */
  duoRecent(): Promise<DuoProject[]>;
  /** duo_summary: the Duo's .duo/summary.md replaced (the answer for the agent). */
  duoSummary(id: string, text: string): Promise<string>;
}

// Open format: only id is required here, everything else belongs to the view.
interface AnyNode { id: string; label?: string; file?: string; line?: number; [k: string]: unknown }
interface AnyGraph { nodes?: AnyNode[]; edges?: unknown[]; [k: string]: unknown }

/** Bytes of a file for asset previews (see readFileBytes in git.ts). */
type FileBytes = { data: Uint8Array } | { missing: true } | { tooBig: number } | { lfs: { oid: string; size: number } } | { error: string };
interface Studio {
  select(nodeId: string): void;
  open(file: string, line?: number): void;
  ask(text: string): void;
  readFile(file: string, rev?: string): Promise<string>;
  /** File bytes for asset previews (no rev = the working copy); an LFS object not downloaded yet comes as { lfs } until fetch. */
  readBytes(file: string, rev?: string, fetch?: boolean): Promise<FileBytes>;
  /** Skin variables of this tab (colors resolved): for views that cannot inherit CSS (iframes). */
  theme(): Record<string, string>;
  /** UI string by key (app/i18n), with {name} substitutions and plural forms by vars.n. */
  t(key: string, vars?: Record<string, string | number>): string;
  /** The chosen variation of this view (view.json "variants"), undefined for a view without them. */
  variant?(): string | undefined;
  /** C# code questions for the tab's server ("at": what a click points at, "callers": call sites, paged). */
  codeQuery?(what: string, args: Record<string, string | number>): Promise<unknown>;
}
interface ViewInstance {
  update(graph: AnyGraph): void; destroy(): void; select?(id: string): void;
  theme?(vars: Record<string, string>): void; // optional: the tab's skin changed
  /** Optional: open the file's block; false = not on the view (the caller may open a diff instead). */
  reveal?(file: string, section: "unstaged" | "staged" | "branch"): boolean | void;
  /** Optional: the diff window of a file between baseRev and rev (the text is read with studio.readFile(file, rev)). */
  openDiff?(o: { file: string; section: "pushed" | "committed"; rev: string; baseRev: string; hunks: Hunk[] }): void;
  closeDiff?(): void;
  state?(): unknown;
  /** Optional: switch to another variation in place (keep camera and selection); without it the view is mounted anew. */
  variant?(id: string): void;
}

const lens = (window as any).lens as LensApi;
// Uncaught renderer errors go to the main log, and to Focus's crash reports (main decides whether one is sent).
window.addEventListener("error", (e) => {
  (lens as any).log?.(`error: ${e.message} at ${e.filename}:${e.lineno}`);
  const stack = e.error instanceof Error && e.error.stack ? e.error.stack : `${e.message}\n    at ${e.filename}:${e.lineno}:${e.colno}`;
  (lens as any).crash?.({ message: String(e.message ?? ""), stack: String(stack), how: "uncaught error" });
});
window.addEventListener("unhandledrejection", (e) => {
  (lens as any).log?.(`rejection: ${(e.reason && (e.reason.stack || e.reason.message)) || e.reason}`);
  // only real errors with a call stack: a rejected plain value says nothing about where it went wrong
  if (e.reason instanceof Error && e.reason.stack) (lens as any).crash?.({ message: e.reason.message, stack: e.reason.stack, how: "unhandled rejection" });
});
const cfg = await lens.getConfig();
setStrings(cfg.strings);
translatePage();
await initSkins(cfg.skins);
/** Window skin (tab bar, dialogs) = skin of the active tab. */
function setWindowSkin(id: string) { document.documentElement.dataset.skin = id; tabStrip.refresh(); }
// A new window size: every page gets its blurred picture for that size (once the resizing has settled).
let backdropTimer = 0;
window.addEventListener("resize", () => {
  clearTimeout(backdropTimer);
  backdropTimer = window.setTimeout(() => { for (const p of pages.values()) p.refreshBackdrop(); }, 250);
});
setWindowSkin(DEFAULT_SKIN);
const el = (tag: string, cls?: string, text?: string) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text) e.textContent = text;
  return e;
};
const empty = (): AnyGraph => ({ nodes: [], edges: [] });
const dataKey = (v: ViewInfo) => v.data[0] ?? "graph";

// ---------- view switcher: one view at a time, the others in a small menu ----------

/** Last used views, newest first (one list for all tabs, remembered). */
function recentViews(): string[] {
  try { const a = JSON.parse(localStorage.getItem("lens.views.recent") ?? "[]"); return Array.isArray(a) ? a.map(String) : []; } catch { return []; }
}
function touchRecent(id: string) {
  const a = [id, ...recentViews().filter((x) => x !== id)].slice(0, 16);
  try { localStorage.setItem("lens.views.recent", JSON.stringify(a)); } catch { /* full */ }
}
/** The chosen variation of a view (one for all tabs, remembered); the first one when none is chosen or it is gone. */
function variantOf(v: ViewInfo): string | undefined {
  if (!v.variants?.length) return undefined;
  const saved = localStorage.getItem(`lens.views.variant.${v.id}`);
  return v.variants.some((x) => x.id === saved) ? saved! : v.variants[0].id;
}

// ---------- small cache of the last map / git panel per tab (instant start) ----------

const cacheTimers = new Map<string, number>();
function cachePut(key: string, value: unknown) {
  clearTimeout(cacheTimers.get(key));
  cacheTimers.set(key, window.setTimeout(() => {
    try {
      const s = JSON.stringify(value);
      if (s.length < 3_000_000) localStorage.setItem("lens." + key, s); else localStorage.removeItem("lens." + key);
    } catch { /* quota: skip */ }
  }, 800));
}
function cacheGet(key: string): unknown {
  try { const s = localStorage.getItem("lens." + key); return s ? JSON.parse(s) : undefined; } catch { return undefined; }
}
(window as any).__lensCachePut = cachePut;

class TabPage {
  readonly root = el("div", "page");
  readonly tabEl = el("div", "tab");
  private readonly nameEl = el("span", "name");
  /** The ticket number at the name's start (ABC-123 and what is before it): it never gives way, the rest of the name does. */
  private readonly tkEl = el("span", "tk");
  private readonly topicEl = el("span", "topic");
  private readonly term: any;
  private readonly fit: any;
  private readonly viewHost = el("div", "view");
  private readonly switcher = el("nav", "views");
  private readonly statusEl = el("span", "status");
  /** Above the terminal: the branch tab's folder is on another branch (switched outside Focus). */
  private readonly elsewhereEl = el("div", "elsewhere-bar");
  /** That other branch as the server's git tick saw it ("HEAD" = detached); undefined = the folder is on the tab's branch. */
  private elsewhere?: string;
  /** Above the terminal: a jump waiting for Claude (with Cancel), or what a jump set aside in git stash (Take / Discard). */
  private readonly jumpEl = el("div", "jump-bar");
  /** The jump's state from Focus: "wait" (who: the other tab it waits for), "run" or "" - and the last set-aside notice. */
  private jumpWait: { state: string; who: string; agents?: boolean } = { state: "", who: "" };
  private aside?: JumpAside;
  private readonly selectionEl = el("footer", "selection", t("sel.none"));
  private readonly data: Record<string, AnyGraph | undefined> = {};
  /** seen = the graph object the view last got: showing it again with the same graph does not call update. */
  private readonly views = new Map<string, { info: ViewInfo; inst?: ViewInstance; host: HTMLElement; mount: HTMLElement; btn: HTMLElement; seen?: AnyGraph }>();
  private readonly moreBtn = el("button", "more", "▾");
  private menu?: HTMLElement;
  private menuOff?: (e: Event) => void;
  private activeView?: string;
  private seenData = false;
  private ws?: WebSocket;
  private closed = false;
  /** After a move Claude restarts in the new folder and draws the conversation again from a cleared screen: its output
   *  is held and written at once when it goes quiet, so the old picture stays until the new one is whole (no blink). */
  private hold?: { buf: string[]; size: number; cleared: boolean; quiet?: number; cap?: number };
  private ready = { pty: false, ws: false, view: false, sent: false };
  /** Claude's state icon on the tab label: working / waiting for you / finished. */
  private readonly claudeEl = el("span", "cl");
  claudeState = "";
  /** Loading rings of the parts until each is up: git panel, terminal (first claude output), view (first map/graph). */
  private loaded = { files: () => {}, term: () => {}, view: () => {} };
  private mounting: Promise<void> = Promise.resolve();
  private readonly studio: Studio;
  readonly input: InputPanel;
  /** Under the input panel: context, account limits, voice. */
  readonly strip: StatusStrip;
  readonly files: FilesPanel;
  /** Review tab: Claude's verdict above the git column's plate (review_verdict). */
  private verdict?: VerdictCard;
  /** Focus Duo tab: Codex's terminal under Claude's and the shared chat in place of the map. */
  readonly duo?: DuoPane;
  skin = DEFAULT_SKIN;
  private skinWanted?: string; // the project's skin id, even while it is missing (a user skin folder being edited)

  /** What the window remembers about this tab between runs. */
  saved(): SavedTab {
    return {
      key: this.info.id, project: this.info.project, title: this.title, draft: this.input.value,
      repo: this.info.repo, branch: this.info.branch, parent: this.info.parent, find: this.info.find || undefined,
      talk: this.info.talk || undefined, free: this.info.free || undefined, review: this.info.review || undefined, reviewBranch: this.info.reviewBranch, reviewRef: this.info.reviewRef, reviewBase: this.info.reviewBase,
      filesCollapsed: this.files.collapsed, commitMsg: this.files.message || undefined,
      topic: this.topicEl.textContent || undefined,
      verdict: this.verdict?.verdict, skin: this.skinWanted ?? "", right: tabStrip.isRight(this.tabEl) || undefined,
      duo: this.info.duo || undefined,
    };
  }

  restore(s: Partial<SavedTab>) {
    if (s.draft) this.input.value = s.draft;
    if (s.filesCollapsed) this.files.setCollapsed(true);
    if (s.commitMsg) this.files.message = s.commitMsg;
    if (s.topic) this.topicEl.textContent = s.topic;
    const v = this.info.review ? toVerdict(s.verdict) : undefined;
    if (v && (!v.ref || v.ref === this.info.reviewRef)) this.verdict?.set(v);
  }

  constructor(public info: TabInfo) {
    this.skinWanted = info.skin;
    this.skin = resolveSkin(info.skin);
    this.root.dataset.skin = this.skin;
    this.tabEl.dataset.skin = this.skin; // the tab's own card in the bar wears its skin too (the bar wears the active one)
    this.tabEl.style.setProperty("--tab-accent", skinAccent(this.skin));
    // Layout: terminal | splitter | panel.
    // Left column: terminal (output, still live for dialogs) | splitter | input panel.
    const left = el("section", "left");
    const termBox = el("div", "term");
    const hsplit = el("div", "hsplit");
    this.input = new InputPanel({ tabId: info.id, write: (d) => lens.writePty(info.id, d), reset: () => void this.resetClaude() }, lens);
    this.input.onChange = saveSoon;
    this.strip = new StatusStrip((d) => lens.writePty(info.id, d));
    left.append(this.elsewhereEl, this.jumpEl, termBox, hsplit, this.input.root, this.strip.root); // the status strip sits under the input field
    hsplit.addEventListener("mousedown", (e) => {
      e.preventDefault();
      const startY = e.clientY;
      const startH = this.input.root.getBoundingClientRect().height;
      const move = (ev: MouseEvent) => {
        setInputH(Math.min(window.innerHeight * 0.7, Math.max(70, startH + (startY - ev.clientY))));
      };
      const up = () => { window.removeEventListener("mousemove", move); window.removeEventListener("mouseup", up); saveSoon(); };
      window.addEventListener("mousemove", move);
      window.addEventListener("mouseup", up);
    });
    // Files dropped anywhere on the tab go to the input panel.
    this.root.addEventListener("dragover", (e) => e.preventDefault());
    this.root.addEventListener("drop", (e) => {
      e.preventDefault();
      const files = Array.from(e.dataTransfer?.files ?? []);
      if (files.length) void this.input.dropFiles(files).then(() => this.input.focus());
    });
    const splitter = el("div", "splitter");
    const right = el("section", "right");
    const head = el("header", "panel-head");
    const swap = el("button", "swap", "⇄");
    swap.title = t("view.swap");
    swap.addEventListener("click", () => setMapLeft(!mapLeft));
    head.append(this.switcher, swap, this.statusEl);
    new ResizeObserver(() => this.layoutSwitcher()).observe(head); // the panel's width decides how many view buttons fit
    // Left edge: files of the branch.
    this.files = new FilesPanel(info.id, lens);
    this.files.onChange = saveSoon;
    this.loaded.files = addLoader(this.files.root, t("load.git"));
    this.files.onShow = () => this.loaded.files();
    this.files.onJump = () => void this.jump();
    this.files.bottom.appendChild(player.frame()); // YouTube mini-player frame; the video itself is one for the window
    this.loaded.term = addLoader(termBox, t("load.claude"));
    this.loaded.view = addLoader(this.viewHost, t("load.view"));
    this.files.onReveal = async (file, section, range) => {
      let v = this.activeView ? this.views.get(this.activeView) : undefined;
      // A view without reveal and openDiff (both optional) cannot show a file: the main view does it instead.
      const main = cfg.views[0] ? this.views.get(cfg.views[0].id) : undefined;
      if (main && v !== main && !v?.inst?.reveal && !v?.inst?.openDiff) { await this.showView(main.info.id); v = main; }
      let shown: boolean | void = undefined;
      try { shown = v?.inst?.reveal?.(file, section); } catch (e) { console.error(e); }
      // "Changes" (a commit or a line's range): a file that is not on the view opens in the same diff window as local changes.
      if (!range || (v?.inst?.reveal && shown !== false) || !v?.inst?.openDiff) return;
      const d = await lens.rangeDiff(info.id, range.rev, range.baseRev, file);
      if ("error" in d) { console.error(d.error); return; }
      try { v.inst.openDiff({ file, section: range.pushed ? "pushed" : "committed", ...d }); } catch (e) { console.error(e); }
    };
    right.append(head, this.viewHost, this.selectionEl);
    // Git column width: dragged with this divider, one width for all tabs (remembered).
    const fsplit = el("div", "files-split");
    fsplit.addEventListener("mousedown", (e) => {
      e.preventDefault();
      const x0 = e.clientX, w0 = this.files.root.getBoundingClientRect().width;
      document.body.classList.add("resizing");
      const move = (ev: MouseEvent) => setFilesWidth(Math.min(600, Math.max(180, w0 + ev.clientX - x0)));
      const up = () => {
        window.removeEventListener("mousemove", move); window.removeEventListener("mouseup", up);
        document.body.classList.remove("resizing");
        saveSoon();
      };
      window.addEventListener("mousemove", move);
      window.addEventListener("mouseup", up);
    });
    this.root.append(this.files.root, fsplit, left, splitter, right);
    document.getElementById("pages")!.appendChild(this.root);
    applyBackdrop(this.root, this.skin); // the blurred picture under the cards (made once per skin and window size)

    // Tab header: name (double click renames), Claude's one-word topic (set_tab_topic), close cross on the right.
    this.setName(info.title);
    this.describe();
    const x = el("button", "close");
    x.innerHTML = '<svg viewBox="0 0 10 10" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"><path d="M1.8 1.8l6.4 6.4M8.2 1.8 1.8 8.2"/></svg>';
    // marks: .mark = this tab's kind (worktree / review / starting), .new = new changes; drawn by CSS from the tab's classes
    this.tabEl.append(this.claudeEl, el("span", "mark"), this.tkEl, this.nameEl, el("span", "new"), this.topicEl, x);
    tabStrip.add(this.tabEl);
    this.tabEl.addEventListener("mousedown", (e) => {
      if (e.button !== 0) return;
      // A click on a tab that is about to close keeps it (and does nothing else).
      if (this.closeTimer) { e.preventDefault(); this.cancelClose(); return; }
      activate(this);
      if (!(e.target as HTMLElement).closest(".close, .rename")) tabStrip.startDrag(this.tabEl, e);
    });
    this.tabEl.addEventListener("auxclick", (e) => { if (e.button === 1) this.askClose(); });
    // Right click: the skin of this tab alone (a new tab takes the last one set).
    this.tabEl.addEventListener("contextmenu", (e) => {
      e.preventDefault();
      if (this.duo) return void this.duoMenu(e.clientX, e.clientY); // a Duo tab: its project's actions (export…)
      const name = (this.info.repo ?? this.info.project).split(/[\\/]/).filter(Boolean).pop() ?? "";
      skinMenuAt(e.clientX, e.clientY, this.skin, t("skin.ofTab", { name }),
        (id) => void lens.tabSetSkin(this.info.id, id === DEFAULT_SKIN ? null : id).then(tabSkinsChanged));
    });
    x.addEventListener("mousedown", (e) => e.stopPropagation());
    x.addEventListener("click", () => this.askClose());
    this.nameEl.addEventListener("dblclick", () => this.rename());
    this.tkEl.addEventListener("dblclick", () => this.rename());

    splitter.addEventListener("mousedown", (e) => {
      e.preventDefault();
      // From where it was grabbed: the git column takes the window's left part, so the mouse's share of the window
      // is not the terminal column's share of the page (the divider jumped right by the git column's width).
      const cs = getComputedStyle(this.root); // flex-basis % is of the page's content box (inside its padding)
      const x0 = e.clientX, w0 = left.getBoundingClientRect().width;
      const page = this.root.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
      const move = (ev: MouseEvent) => {
        // The terminal column is on the right of the divider when the map is on the left (always in a Duo, where the
        // chat and the result come first): dragging right shrinks it. A Duo keeps its own share.
        const w = w0 + (mapLeft || this.duo ? x0 - ev.clientX : ev.clientX - x0);
        const pct = Math.min(85, Math.max(15, (w / page) * 100));
        if (this.duo) this.duo.panels.setTermsPct(pct); else setLeftPct(pct);
      };
      const up = () => { window.removeEventListener("mousemove", move); window.removeEventListener("mouseup", up); this.duo?.panels.save(); saveSoon(); };
      window.addEventListener("mousemove", move);
      window.addEventListener("mouseup", up);
    });

    // Terminal.
    this.term = new Terminal({
      fontFamily: "Cascadia Mono, Menlo, Consolas, monospace",
      fontSize: termFont,
      cursorBlink: true,
      // the whole session stays within reach of the scrollbar; in a Duo the chat holds it, a long one only slows reflows
      scrollback: info.duo ? DUO_SCROLLBACK : 50_000,
      allowProposedApi: true,
      allowTransparency: true, // the terminal card's fill shows through
      minimumContrastRatio: 4.5, // readable in every skin, also Claude's own colors on a light skin
      theme: terminalTheme(this.root),
    });
    this.fit = new FitAddon.FitAddon();
    this.term.loadAddon(this.fit);
    this.term.open(termBox);
    // Text size of the terminal: Ctrl+wheel, Ctrl+= / Ctrl+- / Ctrl+0; one size for all tabs, kept between runs.
    termBox.addEventListener("wheel", (e) => {
      if (!e.ctrlKey) return;
      e.preventDefault();
      e.stopPropagation();
      setTermFont(termFont + (e.deltaY < 0 ? 1 : -1));
    }, { capture: true, passive: false });
    this.term.attachCustomKeyEventHandler((e: KeyboardEvent) => {
      if (e.type !== "keydown" || !e.ctrlKey || e.altKey || e.metaKey) return true;
      // Ctrl+C (and Ctrl+Shift+C) with text selected: copy it; without a selection Ctrl+C goes to Claude (interrupt)
      if (e.code === "KeyC" && this.term.hasSelection()) {
        const text = this.term.getSelection();
        void navigator.clipboard.writeText(text).catch(() => undefined);
        this.term.clearSelection();
        return false;
      }
      if (e.code === "Equal" || e.code === "NumpadAdd") { setTermFont(termFont + 1); return false; }
      if (e.code === "Minus" || e.code === "NumpadSubtract") { setTermFont(termFont - 1); return false; }
      if (e.code === "Digit0" || e.code === "Numpad0") { setTermFont(TERM_FONT_DEFAULT); return false; }
      return true;
    });
    this.term.onData((d: string) => lens.writePty(info.id, d));
    this.term.onResize(({ cols, rows }: { cols: number; rows: number }) => lens.resizePty(info.id, cols, rows));
    new ResizeObserver(() => this.refit()).observe(termBox);
    if (info.duo) {
      // Duo: the chat with both agents' numbers | the Result pane | the terminals column: Claude's on top, Codex's under
      // it (both take typing; the column narrows with its divider or hides with the pane's ⇥)
      this.root.classList.add("duo");
      this.duo = new DuoPane(info.id, this.root, lens, termFont);
      this.duo.watchClaude(this.term); // Claude's menus (permission prompts, questions) become cards in the chat
      this.duo.onWait = (who, fresh) => this.duoWait(who, fresh);
      this.duo.onMenu = (x, y) => void this.duoMenu(x, y);
      left.insertBefore(this.duo.claudeHead, termBox);
      termBox.after(this.duo.codexHead, this.duo.codexBox);
      right.replaceChildren(this.duo.panels.root);
      this.root.append(this.duo.panels.strip); // the terminals' strip at the tab's right edge
      this.duo.panels.onTermsShown = () => this.refit(true);
      // Versions → "Open changes": the Duo folder as a normal tab (change map, git panel); one already open is shown
      this.duo.result.openChanges = () => {
        const dir = this.info.project, open = [...pages.values()].find((p) => !p.info.duo && samePath(p.info.project, dir));
        if (open) activate(open);
        else void openTab({ project: dir, title: t("duo.verChangesTitle", { title: this.info.title || "Duo" }) });
      };
    }
    if (info.serverError) this.term.write(`\x1b[31mFocus server failed: ${info.serverError}\x1b[0m\r\n`);

    this.studio = {
      select: (nodeId) => this.sendSelection(nodeId),
      open: (file, line) => this.status(t("view.open", { where: `${file}${line ? ":" + line : ""}` })),
      ask: (text) => this.input.insert(text), // into the input panel, not sent
      readFile: (file, rev) => lens.readFile(info.id, file, rev),
      readBytes: (file, rev, fetch) => lens.readBytes(info.id, file, rev, fetch),
      codeQuery: (what, args) => lens.codeQuery(info.id, what, args),
      t: (key: string, vars?: Record<string, string | number>) => t(key, vars), // UI strings for views (app/i18n)
      theme: () => themeOf(this.root),
    };

    for (const v of cfg.views) {
      const b = el("button", "", v.name);
      b.dataset.id = v.id;
      b.title = v.name;
      // the active view's button opens the list too: views replace one another, they are not tabs
      b.onclick = (e) => { if (v.id !== this.activeView) void this.showView(v.id); else { e.stopPropagation(); this.menu ? this.closeMenu() : this.openMenu(); } };
      this.switcher.appendChild(b);
      // host = the absolute frame the switcher shows/hides; mount = what the view gets. A view styling its root
      // (position: relative...) cannot pull its frame into the flow and push the other views out of the panel.
      const host = el("div", "view-host");
      const mount = el("div", "view-mount");
      host.appendChild(mount);
      this.viewHost.appendChild(host);
      this.views.set(v.id, { info: v, host, mount, btn: b });
      // Right click on a view with variations: a menu to switch them (a view using the right button itself
      // calls preventDefault in its own handler, then this menu stays away).
      if ((v.variants?.length ?? 0) > 1) host.addEventListener("contextmenu", (e) => {
        if (e.defaultPrevented) return;
        e.preventDefault();
        this.openVariantMenu(v.id, e.clientX, e.clientY);
      });
    }
    this.moreBtn.title = t("view.more");
    this.moreBtn.onclick = (e) => { e.stopPropagation(); this.menu ? this.closeMenu() : this.openMenu(); };
    this.switcher.appendChild(this.moreBtn);
    this.layoutSwitcher();
    // Last known map and git panel from the previous run: shown at once, replaced when the server answers.
    const map = cacheGet(`map.${info.id}`);
    if (map) this.data.changes = map as AnyGraph;
    const files = cacheGet(`files.${info.id}`);
    if (files) this.files.show(files as any);
    if (plated(info)) this.files.setFind(true, info.free ? "free" : info.review ? "review" : info.talk ? "talk" : "find");
    if (info.review) this.mountVerdict();
  }

  /** Review tab: the verdict card above the git column's plate. */
  private mountVerdict() {
    if (this.verdict) return;
    this.verdict = new VerdictCard();
    this.files.mountTop(this.verdict.root);
  }

  start() {
    this.refit(true);
    lens.startPty(this.info.id, this.term.cols, this.term.rows); // main starts claude once the tab is ready
    if (this.duo) { this.loaded.view(); this.mark("view"); }
    else if (cfg.views.length) void this.showView(cfg.views[0].id);
    else { this.viewHost.textContent = t("view.none"); this.loaded.view(); this.mark("view"); }
    if (this.info.starting) {
      this.tabEl.classList.add("starting");
      this.status(t("tab.starting"));
      return;
    }
    this.connect();
    if (this.duo) this.duo.start();
    else if (!plated(this.info)) this.files.start();
  }

  /** Folder, server and claude of the tab are up (they start in the background). */
  tabReady(info: TabInfo) {
    this.info = { ...this.info, ...info, starting: false };
    this.setSkin(info.skin);
    this.describe();
    this.tabEl.classList.remove("starting");
    if (info.serverError) this.term.write(`\x1b[31mFocus: ${info.serverError}\x1b[0m\r\n`);
    this.connect();
    if (this.duo) this.duo.start();
    else if (!plated(this.info)) this.files.start(); // a talk, branch search or review tab has no branch of its own: a plate instead of the parts
    saveSoon();
  }

  get title() { return (this.tkEl.textContent ?? "") + (this.nameEl.textContent ?? ""); }
  /** The tab's name: a ticket number in it (ABC-123) stands apart and is never cut; the rest shortens with "…". */
  private setName(text: string) {
    const m = /\b[A-Z][A-Z0-9]{1,9}-\d+/.exec(text), cut = m ? m.index + m[0].length : 0;
    this.tkEl.textContent = text.slice(0, cut);
    this.nameEl.textContent = text.slice(cut);
  }

  /** The name with Claude's topic word, as the tab shows them: messages from this tab are headed with it. */
  get label() { const w = this.topicEl.textContent; return w ? `${this.title} · ${w}` : this.title; }

  /** A tab opened in the background takes the shown terminal's size: a hidden one cannot measure itself. */
  sizeLike(o: TabPage) { if (o.term.cols > 0 && o.term.rows > 0) this.term.resize(o.term.cols, o.term.rows); }

  /** A message of this tab's Claude to another tab's: headed with this tab's name and id, so it can be answered. */
  private letter(text: string) { return `${t("tabs.msgFrom", { title: this.label, id: this.info.id })}\n${text.trim()}`; }

  /** Claude's open_chat: a new chat tab of this project opens in the background; its Claude starts with the message. */
  private async openChat(message: string, title: string): Promise<string> {
    if (!message.trim()) return "open_chat needs a message: the task for the new tab's Claude.";
    const i = this.info, name = title.replace(/\s+/g, " ").trim().slice(0, 40);
    const r = await openTab(i.repo
      ? { repo: i.repo, talk: true, title: name || t("talk.title"), message: this.letter(message) }
      : i.free ? { free: true, title: name || t("talk.title"), message: this.letter(message) }
      : { project: i.project, title: name || undefined, message: this.letter(message) }, undefined, true);
    if (!(r instanceof TabPage)) return `The tab was not opened${typeof r === "string" ? `: ${r}` : "."}`;
    return `Tab "${r.title}" (id ${r.info.id}) is open in the background; its Claude starts with your message as its ` +
      "first prompt - nothing to wait for. Its answers, if you asked for them, come here as messages headed with that id.";
  }

  /** Claude's send_to_tab: the target by its id or its name; typed in when that Claude is free. */
  private async sendTo(to: string, message: string): Promise<string> {
    if (!message.trim()) return "send_to_tab needs a message.";
    const q = to.trim().toLowerCase(), others = [...pages.values()].filter((p) => p !== this);
    if (q === this.info.id.toLowerCase()) return "That is this tab itself.";
    let hit = others.filter((p) => p.info.id.toLowerCase() === q);
    if (!hit.length && q) hit = others.filter((p) => p.label.toLowerCase() === q || p.title.toLowerCase() === q);
    if (!hit.length && q) hit = others.filter((p) => p.label.toLowerCase().includes(q));
    if (hit.length !== 1) {
      const list = others.map((p) => `${p.info.id} - "${p.label}"${p.claudeState === "busy" ? " (working)" : ""}`).join("\n");
      return (hit.length ? `"${to}" fits several tabs.` : `No tab "${to}".`) +
        (list ? ` Give the id. Open tabs:\n${list}` : " No other tabs are open.");
    }
    const p = hit[0], r = await lens.sendToTab(p.info.id, this.letter(message));
    return r === "gone" ? `Tab "${p.label}" is closed.`
      : r === "sent" ? `Delivered to tab "${p.label}" (${p.info.id}).`
      : `Tab "${p.label}" (${p.info.id}) is working or starting: the message waits and goes in when its Claude is free.`;
  }

  /** The Focus problem reports waiting in this tab for the person (a pill in the page, a badge on the tab). */
  private reports?: ReportNotice;

  /** Claude's report_focus_problem: cleaned by Focus and left in the tab as it will go; sent only on the person's click.
   *  Claude gets its answer at once and goes on: the report waits without popping up or taking the keyboard (one that
   *  did got closed by the next typed key). summary: Claude's one sentence for the person in their language (shown,
   *  never sent). pasted: how many of the latest images the person sent from this tab go along ([Image #N] to Claude). */
  private async report(text: string, summary: string, kind: string, images: string[], pasted: number): Promise<string> {
    const waits = "The report waits in the Focus window until the person decides (a bug badge on this tab); nothing is " +
      "sent without their yes. Do not wait for it and do not offer it again.";
    const notice = this.reports ??= new ReportNotice(this.root, this.tabEl, this.claudeEl,
      (token, a) => a === "no" ? (lens.reportDrop(token), Promise.resolve("")) : lens.reportSend(token, a === "yes"));
    if (!notice.reserve(text)) return waits; // the same report again: it already waits
    const defaults = new Set(["talk.title", "find.title", "review.title"].map((k) => t(k)));
    const extra = [...pages.values()].flatMap((p) => [p.title, p.topicEl.textContent ?? ""]).filter((w) => w && !defaults.has(w));
    const shots = this.input.sentImages, n = Math.max(0, Math.min(3, Math.floor(pasted) || 0));
    const r = await lens.reportPrepare(text, kind, [...(n ? shots.slice(-n) : []), ...images], extra);
    if ("error" in r) { notice.release(text); return r.error; }
    notice.add({ kind, tab: this.label, summary, text: r.text, cut: r.cut, thumbs: r.thumbs, skipped: r.skipped }, r.token, text);
    return waits;
  }

  private describe() {
    const i = this.info;
    this.tabEl.classList.toggle("review", !!i.review);
    this.tabEl.title = i.free ? t("free.tip") : i.find ? t("find.tip", { path: i.project }) : i.talk ? t("talk.tip", { path: i.project })
      : i.review ? t(i.reviewBranch ? "review.tipOf" : "review.tip", { branch: i.reviewBranch ?? "", path: i.project })
      : i.branch ? t(i.thin ? "tab.tipThin" : "tab.tipMain", { branch: i.branch, path: i.project }) : i.project;
    if (this.elsewhereEl.textContent) this.tabEl.title += "\n" + this.elsewhereEl.textContent;
    if (this.jumpWait.state === "wait") this.tabEl.title += "\n" + this.jumpWaitText();
    this.tabEl.classList.toggle("thin", !!i.thin);
    this.files.setJumpEnabled(!!i.thin);
  }

  /** The server's git tick: a branch tab's folder is on another branch ("HEAD" = detached; undefined = in order). The
   *  tab gets a warning mark, the tooltip and a line above the terminal say what happened and the way out. */
  private setElsewhere(at: string | undefined) {
    if (at === this.elsewhere) return;
    this.elsewhere = at;
    const own = this.info.branch ?? "";
    const text = at === undefined || !own ? "" : at === "HEAD" ? t("tab.elsewhereDetached", { own }) : t("tab.elsewhere", { own, branch: at });
    this.elsewhereEl.textContent = text;
    this.elsewhereEl.classList.toggle("show", !!text);
    this.tabEl.classList.toggle("elsewhere", !!text);
    this.describe();
    void this.files.refresh(); // its parts follow (a hidden tab's panel too)
  }

  private async jump() {
    if (!this.info.thin) return;
    // No question: the jump starts at once; a working Claude is waited for (the bar says so and has Cancel).
    const r = await lens.jumpTab(this.info.id).catch((e): JumpError => ({ message: String(e instanceof Error ? e.message : e) }));
    if (r) void showError(r.message, r.details);
  }

  /** Claude's jump_here (on the user's word): Focus answers Claude at once - the jump waits for the end of this answer,
   *  or why it cannot happen (the person sees that too). */
  private async jumpAsked(): Promise<string> {
    const r = await lens.jumpAsk(this.info.id).catch((e): { text: string; error?: JumpError } => {
      const error = { message: String(e instanceof Error ? e.message : e) };
      return { text: `The jump cannot happen: ${error.message}`, error };
    });
    if (r.error) void showError(r.error.message, r.error.details);
    return r.text;
  }

  private jumpWaitText() {
    const branch = this.info.branch ?? "";
    return (this.jumpWait.who ? t("tab.jumpWaitOther", { branch, who: this.jumpWait.who }) : t("tab.jumpWait", { branch })) +
      (this.jumpWait.agents ? " " + t("tab.jumpWaitAgents") : "");
  }

  /** Focus about this tab's jump: waiting for Claude (the bar with Cancel), starting (the terminal line), over (an error
   *  says why it did not happen). */
  jumpState(state: string, who: string, error: JumpError | null, agents = false) {
    if (state === "run" && this.jumpWait.state !== "run") this.term.write(`\r\n\x1b[90m[${t("tab.jumping")}]\x1b[0m\r\n`);
    this.jumpWait = { state, who, agents };
    if (state === "wait") this.aside = undefined; // an older notice gives way
    this.drawJumpBar();
    this.describe();
    if (error) void showError(error.message, error.details);
  }

  /** A jump set aside the main folder's changes of no tab: the bar says how many and the stash name, Take / Discard. */
  setAside(a: JumpAside) {
    this.aside = a;
    this.drawJumpBar();
  }

  private drawJumpBar() {
    const bar = this.jumpEl;
    bar.replaceChildren();
    bar.classList.remove("aside");
    const button = (text: string, fn: (b: HTMLButtonElement) => void, cls = "gp-btn") => {
      const b = el("button", cls, text) as HTMLButtonElement;
      b.addEventListener("click", () => fn(b));
      return b;
    };
    if (this.jumpWait.state === "wait") {
      bar.append(el("span", "jump-text", this.jumpWaitText()), button(t("common.cancel"), (b) => {
        b.disabled = true;
        void lens.jumpCancel(this.info.id).then((ok) => { if (!ok) b.disabled = false; });
      }));
    } else if (this.aside && this.jumpWait.state !== "run") {
      const a = this.aside;
      bar.classList.add("aside");
      const act = (how: "take" | "drop", b: HTMLButtonElement) => {
        b.disabled = true;
        void lens.asideDo(this.info.id, a.sha, how).then((r) => {
          if (r) { b.disabled = false; void showError(r.message, r.details); return; }
          if (this.aside === a) { this.aside = undefined; this.drawJumpBar(); }
          void this.files.refresh();
        });
      };
      // "Discard" asks once more on the button itself (no window): the changes would be gone for good
      let armed = 0;
      const hide = button("×", () => { this.aside = undefined; this.drawJumpBar(); }, "gp-btn jump-close");
      hide.title = t("tab.asideHide");
      bar.append(el("span", "jump-text", t("tab.asideText", { n: String(a.files), label: a.label })),
        button(t("tab.asideTake"), (b) => act("take", b)),
        button(t("tab.asideDrop"), (b) => {
          if (Date.now() - armed < 4000) { act("drop", b); return; }
          armed = Date.now();
          b.textContent = t("tab.asideDropSure");
          setTimeout(() => { if (b.isConnected && !b.disabled) b.textContent = t("tab.asideDrop"); }, 4000);
        }),
        hide);
    }
    bar.classList.toggle("show", bar.childElementCount > 0);
  }

  /** Claude's state from its hooks; "finished" goes away once the tab is looked at. */
  setClaude(state: string) {
    if (state === "done" && current === this) state = "";
    this.claudeState = state;
    this.duo?.setClaudeBusy(state === "busy");
    this.duo?.setClaudeWait(state === "wait");
    this.drawState();
  }

  /** A Duo's agents waiting for the person in their terminals (Claude or ChatGPT): the tab looks as a waiting Claude's. */
  private duoWaits: string[] = [];
  /** The state the tab shows: Claude's, or "wait" while an agent of a Duo waits for the person. */
  shownState() { return this.duoWaits.length ? "wait" : this.claudeState; }
  private drawState() {
    const state = this.shownState();
    this.claudeEl.className = "cl" + (state ? " cl-" + state : "");
    if (state) this.tabEl.dataset.cl = state; else delete this.tabEl.dataset.cl; // the tab's lower bar takes the state color
    this.claudeEl.title = this.duoWaits.length ? this.duoWaits.map((a) => t("duo.waitsYou", { who: t(a === "claude" ? "duo.claude" : "duo.codex") })).join("\n")
      : state ? t("cl." + state) : "";
    claudeSummary();
  }
  /** This Duo's project actions at (x, y): export, rename, folder… (the same menu as in the projects window). */
  private async duoMenu(x: number, y: number) {
    const dir = this.info.project;
    const all = await lens.duoProjects().catch(() => [] as DuoProject[]);
    const found = all.find((d) => samePath(d.dir, dir));
    const p: DuoProject = found ? { ...found, open: true }
      : { dir, title: this.info.title || "Duo", at: Date.now(), open: true, moved: false };
    duoProjectMenu(lens, p, x, y, duoHost);
  }
  /** A Duo agent began or stopped waiting; a new question with the window not in focus: a system notification. */
  private duoWait(who: string[], fresh?: { agent: string; text: string }) {
    this.duoWaits = who;
    this.drawState();
    if (!fresh || document.hasFocus()) return;
    try {
      const n = new Notification(t("duo.waitNotify", { who: t(fresh.agent === "claude" ? "duo.claude" : "duo.codex"), title: this.title || "Duo" }),
        { body: fresh.text, silent: false });
      n.onclick = () => { window.focus(); activate(this); };
    } catch { /* no notifications here */ }
  }

  /** Short status next to the view switcher (e.g. a jump waiting for claude). */
  note(text: string) { this.status(text || "connected"); }

  /** After a jump, open_branch or use_project: new folder and server; claude restarts there with --resume. In place
   *  (open_branch in the folder the tab already works in): only what the tab is changes, its Claude goes on. */
  moved(info: TabInfo, inPlace = false) {
    const wasReader = readsMain(this.info), wasFree = !!this.info.free;
    const other = !!info.branch && !readsMain(info) && info.branch !== this.info.branch; // another branch (open_branch)
    this.info = { ...this.info, ...info };
    this.setSkin(info.skin);
    this.setElsewhere(undefined); // the server of the new place tells it again
    this.describe();
    const where = other ? (info.thin ? "tab.branchThin" : "tab.branchMain") : info.thin ? "tab.movedThin" : "tab.movedMain";
    if (!inPlace) {
      this.term.write(`\r\n\x1b[90m[${t(where, { branch: info.branch ?? "", path: info.project })}]\x1b[0m\r\n`);
      this.release();
      this.hold = { buf: [], size: 0, cleared: false };
      setTimeout(() => { if (this.hold && !this.hold.buf.length) this.hold = undefined; }, 20_000); // nothing came: let go
      this.ws?.close(); // reconnects to the new port
    }
    if (wasFree && readsMain(info)) {
      // A chat without a project became a project's chat (use_project): its plate says so now.
      this.setName(info.title);
      this.files.setFind(true, "talk");
    } else if ((wasReader || wasFree) && !readsMain(info)) {
      // A talk, branch search or review tab became a branch's tab (open_branch): its name and its git panel.
      this.setName(info.title);
      this.verdict?.root.remove();
      this.verdict = undefined;
      this.files.setFind(false);
      this.files.start();
    } else {
      if (other) this.setName(info.title); // a branch tab became another branch's tab: its name follows
      void this.files.refresh();
    }
    saveSoon();
  }

  write(d: string) {
    this.loaded.term();
    const h = this.hold;
    if (h) {
      h.buf.push(d);
      h.size += d.length;
      h.cleared ||= /\x1b\[[23]J|\x1bc/.test(d);
      clearTimeout(h.quiet);
      // a cleared screen (or a lot drawn) and a quiet moment: the new picture is whole; at most 6 s after it began
      if (h.cleared || h.size > 4000) h.quiet = window.setTimeout(() => this.release(), 250);
      h.cap ??= window.setTimeout(() => this.release(), 6000);
    } else this.term.write(d);
    this.duo?.watchAsk(d);
    this.strip.feed(d);
    this.mark("pty");
  }

  /** The held output of a restarted Claude goes to the screen in one write. */
  private release() {
    const h = this.hold;
    if (!h) return;
    this.hold = undefined;
    clearTimeout(h.quiet);
    clearTimeout(h.cap);
    if (h.buf.length) this.term.write(h.buf.join(""));
  }

  /** The reset button: a working Claude is asked about first; the old conversation stays in Claude's history (/resume). */
  private async resetClaude() {
    if (this.claudeState === "busy" && !(await confirmYesNo(t("tab.resetTitle"), t("tab.resetBusy")))) return;
    await lens.resetClaude(this.info.id);
  }

  /** Claude started over: a clean terminal, no topic, no state from the old conversation. */
  wasReset() {
    this.term.reset();
    this.setTopic("");
    this.setClaude("");
    this.term.write(`\x1b[90m[${t("tab.wasReset")}]\x1b[0m\r\n`);
    saveSoon();
  }

  exited(code: number) {
    this.loaded.term();
    this.release();
    this.term.write(`\r\n\x1b[90m[claude exited: ${code}]\x1b[0m\r\n`);
  }

  /** Skin of the tab's project: the page, its terminal, its views and the tab's marker. */
  setSkin(id: string | undefined) {
    this.skinWanted = id;
    const s = resolveSkin(id);
    if (s === this.skin) return;
    this.skin = s;
    this.root.dataset.skin = s;
    this.tabEl.dataset.skin = s;
    tabStrip.refresh(); // its font may differ: the width too
    this.refreshBackdrop();
    this.tabEl.style.setProperty("--tab-accent", skinAccent(s));
    try { this.term.options.theme = terminalTheme(this.root); } catch { /* disposed */ }
    this.duo?.setTheme();
    const th = themeOf(this.root);
    for (const v of this.views.values()) { try { v.inst?.theme?.(th); } catch (e) { console.error(e); } }
    if (current === this) setWindowSkin(s);
  }

  /** The skins were reloaded: wear the project's skin again with its new values (a removed one falls back to the default
   *  and comes back with its folder). */
  refreshSkin() { this.skin = ""; this.setSkin(this.skinWanted); }

  /** The blurred picture of the skin under this page's cards, for the current window size. */
  refreshBackdrop() { applyBackdrop(this.root, this.skin); }

  /** fade: the page comes in over the previous one (tabs of different skins); leaving: stays under it meanwhile. */
  show(on: boolean, fade = false, leaving = false) {
    this.root.classList.toggle("on", on);
    this.tabEl.classList.toggle("on", on);
    this.root.classList.remove("fade-in");
    if (on && fade) { void this.root.offsetWidth; this.root.classList.add("fade-in"); }
    if (leaving) {
      this.root.classList.add("leaving");
      setTimeout(() => this.root.classList.remove("leaving"), 220);
    }
    this.files.setShown(on);
    if (on) {
      requestAnimationFrame(() => { this.refit(true); if (this.duo) this.duo.focus(); else this.input.focus(); });
      lens.setTitle(`${this.title} — ${this.info.project}`);
      lens.tabShown(this.info.id);
    }
  }

  /** claude shows "esc to interrupt" while it works. */
  busy(): boolean {
    const buf = this.term.buffer.active;
    for (let i = Math.max(0, buf.length - 40); i < buf.length; i++) {
      if (/esc to interrupt/i.test(buf.getLine(i)?.translateToString(true) ?? "")) return true;
    }
    return false;
  }

  /** × or middle click: a red wave runs over the tab for 5 s, then it closes; a click on the tab meanwhile keeps it. */
  private closeTimer = 0;
  askClose() {
    if (this.closeTimer) { this.cancelClose(); return; }
    this.tabEl.classList.add("closing");
    this.tabEl.title = t("tab.closing");
    this.closeTimer = window.setTimeout(() => { this.closeTimer = 0; void this.close(true); }, 5000);
  }

  private cancelClose() {
    clearTimeout(this.closeTimer);
    this.closeTimer = 0;
    this.tabEl.classList.remove("closing");
    this.describe(); // the tooltip back
  }

  /** Claude's one word about what this tab is doing (set_tab_topic), shown after the name. */
  setTopic(word: string) {
    const w = word.replace(/\s+/g, " ").trim().slice(0, 24);
    this.topicEl.textContent = w;
    saveSoon();
    return w;
  }

  /** A Duo's name (its first message, an agent's duo_title): the tab's name. */
  setDuoTitle(title: string) {
    if (!title || this.nameEl.isConnected === false) return;
    this.setName(title);
    if (current === this) lens.setTitle(`${this.title} — ${this.info.project}`);
    tabStrip.refresh();
    saveSoon();
  }

  /** warned: the red wave already warned (askClose), no second question even if Claude is working. */
  async close(warned = false) {
    clearTimeout(this.closeTimer);
    if (!warned && this.busy() && !confirm(t("tab.closeBusy", { title: this.title }))) return;
    this.closed = true;
    this.files.stop();
    this.strip.dispose();
    this.ws?.close();
    this.closeMenu();
    for (const v of this.views.values()) { try { v.inst?.destroy(); } catch { /* ignore */ } }
    this.term.dispose();
    this.duo?.dispose();
    this.root.remove();
    tabStrip.remove(this.tabEl);
    removeTab(this);
    await lens.closeTab(this.info.id);
  }

  /** Card badges on this tab's map, e.g. "changed x2, proposed x1" (self-test). */
  cardStatus(): string {
    const counts = new Map<string, number>();
    for (const n of this.data.changes?.nodes ?? []) {
      if (n.kind !== "change") continue;
      const s = String(n.status ?? "changed");
      counts.set(s, (counts.get(s) ?? 0) + 1);
    }
    return [...counts].map(([k, v]) => `${k} x${v}`).join(", ") || "none";
  }

  /** Number of change cards on this tab's map (self-test). */
  changeCards(): number {
    return (this.data.changes?.nodes ?? []).filter((n) => n.kind === "change").length;
  }

  // Test hook: select a node (or the first change card).
  selectForTest(id: string) {
    const g = this.activeData();
    const node = g?.nodes?.find((n) => String(n.id) === id) ?? g?.nodes?.find((n) => n.kind === "change") ?? g?.nodes?.[0];
    if (!node) return;
    this.views.get(this.activeView!)?.inst?.select?.(String(node.id));
    this.sendSelection(String(node.id));
  }

  // ---------- internals ----------

  /** now: at once (before starting claude, the tab or the terminals just shown); else once the box stops changing
   *  (a divider drag or a window resize would resize claude's pty on every step). */
  private refit(now = false) {
    clearTimeout(this.fitTimer);
    if (!now) { this.fitTimer = window.setTimeout(() => this.refit(true), FIT_QUIET_MS); return; }
    if (!this.root.classList.contains("on")) return; // hidden: keep size until shown again
    if (!this.duo || DuoPane.termsOut(this.root)) fitTerminal(this.term, this.fit); // hidden terminals keep their size
    this.duo?.refit(true);
  }
  private fitTimer = 0;

  /** Terminal text size; a hidden tab refits when it is shown. */
  setFont(px: number) {
    this.duo?.setFont(px);
    if (this.term.options.fontSize === px) return;
    this.term.options.fontSize = px;
    this.refit();
  }

  private rename() {
    const input = el("input", "rename") as HTMLInputElement;
    input.value = this.title;
    this.tkEl.hidden = true;
    this.nameEl.replaceWith(input);
    input.focus();
    input.select();
    let finished = false;
    const done = (save: boolean) => {
      if (finished) return;
      finished = true;
      if (save && input.value.trim()) this.setName(input.value.trim());
      if (save && this.info.duo && input.value.trim()) lens.duoSetTitle(this.info.id, input.value.trim()); // the Duo's name too
      input.replaceWith(this.nameEl);
      this.tkEl.hidden = false;
      if (current === this) lens.setTitle(`${this.title} — ${this.info.project}`);
      saveSoon();
    };
    input.addEventListener("keydown", (e) => { if (e.key === "Enter") done(true); if (e.key === "Escape") done(false); });
    input.addEventListener("blur", () => done(true));
  }

  private status(s: string) { this.statusEl.textContent = s; }

  private mark(what: "pty" | "ws" | "view") {
    this.ready[what] = true;
    if (!this.ready.sent && this.ready.pty && this.ready.ws && this.ready.view) {
      this.ready.sent = true;
      lens.signalReady(this.info.id);
    }
  }

  private activeData() {
    const v = this.activeView ? this.views.get(this.activeView) : undefined;
    return v ? this.data[dataKey(v.info)] : undefined;
  }

  private sendSelection(nodeId: string) {
    const node = this.activeData()?.nodes?.find((n) => String(n.id) === String(nodeId)) ?? { id: nodeId };
    this.selectionEl.textContent = t("sel.selected", { what: (node.label || node.id) + (node.file ? ` (${node.file}${node.line ? ":" + node.line : ""})` : "") });
    if (this.ws?.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify({ type: "select", nodes: [node] }));
  }

  /** Buttons: the main view, the active one and the last used; the rest wait in the "▾" menu (buttons keep their order). */
  /** One view at a time: the switcher shows only the active view's button and "▾" with the list of all views. */
  private layoutSwitcher() {
    const active = this.activeView ?? cfg.views[0]?.id;
    let freshHidden = false;
    for (const [vid, v] of this.views) {
      v.btn.hidden = vid !== active;
      if (v.btn.hidden && v.btn.classList.contains("fresh")) freshHidden = true;
    }
    this.moreBtn.hidden = cfg.views.length < 2;
    this.moreBtn.classList.toggle("fresh", freshHidden);
  }

  private openMenu() {
    const menu = el("div", "views-menu");
    for (const [vid, v] of this.views) {
      const cls = [vid === this.activeView ? "on" : "", v.btn.classList.contains("fresh") ? "fresh" : ""].filter(Boolean).join(" ");
      const b = el("button", cls, v.info.name);
      b.onclick = () => { this.closeMenu(); if (vid !== this.activeView) void this.showView(vid); };
      menu.appendChild(b);
    }
    const r = this.moreBtn.getBoundingClientRect();
    this.popMenu(menu, r.left, r.bottom + 4, this.moreBtn);
  }

  /** The variations of a view at the mouse; the current one is checked. */
  private openVariantMenu(viewId: string, x: number, y: number) {
    const v = this.views.get(viewId);
    if (!v?.info.variants) return;
    this.closeMenu();
    const menu = el("div", "views-menu variants");
    menu.appendChild(el("div", "head", v.info.name));
    const cur = variantOf(v.info);
    for (const o of v.info.variants) {
      const b = el("button", o.id === cur ? "on" : "", o.name);
      b.onclick = () => { this.closeMenu(); void this.setVariant(viewId, o.id); };
      menu.appendChild(b);
    }
    this.popMenu(menu, x, y);
  }

  /** Shows a menu at (x, y) inside the tab (wears its skin); closes on Esc or a press outside it (and outside `toggle`). */
  private popMenu(menu: HTMLElement, x: number, y: number, toggle?: HTMLElement) {
    this.root.appendChild(menu);
    const r = menu.getBoundingClientRect();
    menu.style.left = `${Math.max(4, Math.min(x, innerWidth - r.width - 4))}px`;
    menu.style.top = `${Math.max(4, Math.min(y, innerHeight - r.height - 4))}px`;
    this.menu = menu;
    this.menuOff = (e: Event) => {
      const t = e.target as Node;
      if (e instanceof KeyboardEvent ? e.key === "Escape" : !menu.contains(t) && !toggle?.contains(t)) this.closeMenu();
    };
    document.addEventListener("mousedown", this.menuOff, true);
    document.addEventListener("keydown", this.menuOff, true);
  }

  /** Remember the variation (for all tabs) and show it: in place if the view can, else the view is mounted anew. */
  private async setVariant(viewId: string, id: string) {
    const v = this.views.get(viewId);
    if (!v || variantOf(v.info) === id) return;
    try { localStorage.setItem(`lens.views.variant.${viewId}`, id); } catch { /* full */ }
    if (!v.inst) return;
    if (typeof v.inst.variant === "function") { try { v.inst.variant(id); } catch (e) { console.error(e); } return; }
    try { v.inst.destroy(); } catch (e) { console.error(e); }
    v.inst = undefined;
    await this.showView(viewId);
  }

  private closeMenu() {
    if (!this.menu) return;
    this.menu.remove();
    this.menu = undefined;
    if (this.menuOff) {
      document.removeEventListener("mousedown", this.menuOff, true);
      document.removeEventListener("keydown", this.menuOff, true);
    }
  }

  /** Views stay mounted per tab (state and scroll survive switching); inactive ones are hidden. */
  private showView(id: string): Promise<void> {
    this.mounting = this.mounting.then(async () => {
      const v = this.views.get(id);
      if (!v) return;
      this.activeView = id;
      this.closeMenu();
      if (id !== cfg.views[0]?.id) touchRecent(id);
      // Every view of this data shows the same graph: seeing it in one clears the "fresh" flag of all of them.
      const key = dataKey(v.info);
      for (const [vid, x] of this.views) {
        x.host.classList.toggle("on", vid === id);
        x.btn.classList.toggle("on", vid === id);
        if (dataKey(x.info) === key) x.btn.classList.remove("fresh");
      }
      this.layoutSwitcher();
      if (!v.inst) {
        try {
          const mod = await import(v.info.url);
          v.seen = this.data[key];
          v.mount.textContent = ""; // a retry after a failed render
          // A view with strings.json of its own looks its keys up there first, then in app/i18n.
          const own = v.info.strings, info = v.info;
          const studio: Studio = { ...this.studio, variant: () => variantOf(info) };
          if (own) studio.t = (k: string, vars?: Record<string, string | number>) => own[k] === undefined ? t(k, vars) : format(own[k], vars);
          v.inst = mod.render(v.mount, this.data[key] ?? empty(), studio) as ViewInstance;
          try { v.inst.theme?.(themeOf(this.root)); } catch (e) { console.error(e); }
        } catch (e) {
          v.inst = undefined;
          v.mount.textContent = t("view.failed", { name: v.info.name, err: String(e) });
          console.error(e);
        }
      } else {
        const g = this.data[key];
        if (g && g !== v.seen) { v.seen = g; try { v.inst.update(g); } catch (e) { console.error(e); } }
      }
      if (this.data[dataKey(v.info)] || !v.inst) this.loaded.view(); // shown from the cache, or failed: nothing to wait for
      this.mark("view");
    });
    return this.mounting;
  }

  private onData(key: string, graph: AnyGraph, replay: boolean) {
    if (key === "changes") cachePut(`map.${this.info.id}`, graph);
    if (!this.seenData) { this.seenData = true; (lens as any).mark?.(`first ${key} data ${this.info.id}`); }
    this.data[key] = graph;
    this.loaded.view();
    let shown = false;
    const active = this.activeView ? this.views.get(this.activeView) : undefined;
    const seenHere = !!active && dataKey(active.info) === key; // the user sees this data in the active view
    for (const [vid, v] of this.views) {
      if (dataKey(v.info) !== key) continue;
      if (vid === this.activeView && v.inst) {
        v.seen = graph;
        try { v.inst.update(graph); } catch (e) { console.error(e); }
        shown = true;
      } else if (!seenHere) {
        // Inactive views get the data when shown; flag their button (not when another view of it is on screen).
        v.btn.classList.add("fresh");
      }
    }
    this.layoutSwitcher();
    // An explicit diagram from Claude switches the panel; change-map updates only flag their view.
    if (!shown && key === "graph" && !replay) {
      const target = cfg.views.find((v) => dataKey(v) === key);
      if (target) void this.showView(target.id);
    }
    if (key === "changes" && current !== this) this.tabEl.classList.add("fresh");
  }

  private connect() {
    if (!this.info.port || this.closed) return;
    // A review tab's map follows the reviewed branch (its ref and base), never the folder's own work. A talk or branch
    // search tab has no work of its own (main=1): an empty map until it becomes a review or a branch tab. A talk tab
    // may become a review: it gets the review mark names too.
    const i = this.info, rv = !!i.review;
    const q = `tab=${encodeURIComponent(i.id)}&parent=${encodeURIComponent((rv ? i.reviewBase : i.parent) ?? "")}` +
      `&branch=${encodeURIComponent((rv ? i.reviewRef : i.branch) ?? "")}` + (rv ? "&review=1" : readsMain(i) || i.duo || i.free ? "&main=1" : "") +
      (rv || i.talk ? `&doubt=${encodeURIComponent(t("review.markDoubt"))}&issue=${encodeURIComponent(t("review.markIssue"))}` : "");
    const ws = new WebSocket(`ws://127.0.0.1:${i.port}/ws?${q}`);
    this.ws = ws;
    ws.onopen = () => { this.status("connected"); this.mark("ws"); };
    ws.onclose = () => { if (!this.closed) { this.status("disconnected"); setTimeout(() => this.connect(), 1000); } };
    ws.onmessage = (ev) => {
      const msg = JSON.parse(ev.data);
      if (msg.type === "graph" || msg.type === "changes")
        void this.mounting.then(() => this.onData(msg.type, msg.graph, !!msg.replay));
      if (msg.type === "changes") void this.files.refresh(); // edits arrive by hooks: the file list follows
      // the server's git tick: is the folder still on this tab's branch? (a message for the branch it had before a move is old)
      if (msg.type === "folder" && msg.own === (this.info.branch ?? null) && !readsMain(this.info))
        this.setElsewhere(typeof msg.branch === "string" ? msg.branch : undefined);
      if (msg.type === "request" && msg.action === "create_pr") {
        void this.files.pr(msg.title ?? undefined, msg.description ?? undefined)
          .then((text) => ws.readyState === WebSocket.OPEN && ws.send(JSON.stringify({ type: "response", id: msg.id, text })));
      }
      if (msg.type === "request" && (msg.action === "focus_projects" || msg.action === "use_project" || msg.action === "add_project")) {
        const id = this.info.id;
        const text = msg.action === "focus_projects" ? lens.focusProjects(id)
          : msg.action === "add_project" ? lens.addProjectAt(id, String(msg.path ?? ""))
          : lens.useProject(id, String(msg.project ?? ""), msg.branch ? String(msg.branch) : undefined, msg.create === true, msg.base ? String(msg.base) : undefined);
        void text.then((s) => ws.readyState === WebSocket.OPEN && ws.send(JSON.stringify({ type: "response", id: msg.id, text: s })));
      }
      if (msg.type === "request" && msg.action === "open_branch") {
        void lens.openBranch(this.info.id, String(msg.branch ?? ""), msg.create === true, msg.base ? String(msg.base) : undefined, msg.jump === true).then((r) => {
          const open = r.activate ? pages.get(r.activate) : undefined;
          if (open) activate(open);
          if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ type: "response", id: msg.id, text: r.text }));
        });
      }
      if (msg.type === "request" && (msg.action === "open_chat" || msg.action === "send_to_tab")) {
        const text = msg.action === "open_chat"
          ? this.openChat(String(msg.message ?? ""), String(msg.title ?? ""))
          : this.sendTo(String(msg.tab ?? ""), String(msg.message ?? ""));
        void text.then((s) => ws.readyState === WebSocket.OPEN && ws.send(JSON.stringify({ type: "response", id: msg.id, text: s })));
      }
      if (msg.type === "request" && msg.action === "report_problem") {
        void this.report(String(msg.text ?? ""), String(msg.summary ?? ""), String(msg.kind ?? ""), Array.isArray(msg.images) ? msg.images.map(String) : [], Number(msg.pasted ?? 0))
          .then((text) => ws.readyState === WebSocket.OPEN && ws.send(JSON.stringify({ type: "response", id: msg.id, text })));
      }
      if (msg.type === "request" && (msg.action === "chat_post" || msg.action === "chat_history" || msg.action === "chat_media" || msg.action === "chat_news")) {
        const agent = msg.agent === "codex" ? "codex" : "claude";
        const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : undefined);
        const text = !this.info.duo ? Promise.resolve(msg.action === "chat_news" ? "" : "The Duo chat exists only in a Focus Duo tab.")
          : msg.action === "chat_post"
            ? lens.duoAgentPost(this.info.id, agent, String(msg.text ?? ""), typeof msg.reply_to === "number" ? msg.reply_to : undefined,
              Array.isArray(msg.images) ? msg.images.map(String) : [], msg.quiet === true)
            : msg.action === "chat_media"
              ? lens.duoMedia(this.info.id, agent, Number(msg.n), Number(msg.start) || 0)
              : msg.action === "chat_news"
                ? lens.duoNews(this.info.id, agent)
                : lens.duoHistory(this.info.id, agent, num(msg.after), num(msg.last));
        void text.then((s) => ws.readyState === WebSocket.OPEN && ws.send(JSON.stringify({ type: "response", id: msg.id, text: s })));
      }
      if (msg.type === "request" && msg.action === "result") {
        const { type: _t, id: _i, action: _a, op, agent, ...args } = msg;
        const text = !this.info.duo ? Promise.resolve("The result exists only in a Focus Duo tab.")
          : lens.duoResultTool(this.info.id, agent === "codex" ? "codex" : "claude", String(op ?? ""), args);
        void text.then((s) => ws.readyState === WebSocket.OPEN && ws.send(JSON.stringify({ type: "response", id: msg.id, text: s })));
      }
      if (msg.type === "request" && msg.action === "board") {
        const { type: _t, id: _i, action: _a, op, agent, ...args } = msg;
        const text = !this.duo ? Promise.resolve("The board exists only in a Focus Duo tab.")
          : this.duo.board.tool(String(op ?? ""), args, agent === "codex" ? "codex" : "claude");
        void text.then((s) => ws.readyState === WebSocket.OPEN && ws.send(JSON.stringify({ type: "response", id: msg.id, text: s })));
      }
      if (msg.type === "request" && msg.action === "duo_title") {
        const text = !this.info.duo ? Promise.resolve("duo_title works only in a Focus Duo tab.") : lens.duoTitle(this.info.id, String(msg.text ?? ""));
        void text.then((s) => ws.readyState === WebSocket.OPEN && ws.send(JSON.stringify({ type: "response", id: msg.id, text: s })));
      }
      if (msg.type === "request" && msg.action === "duo_summary") {
        const text = !this.info.duo ? Promise.resolve("duo_summary works only in a Focus Duo tab.") : lens.duoSummary(this.info.id, String(msg.text ?? ""));
        void text.then((s) => ws.readyState === WebSocket.OPEN && ws.send(JSON.stringify({ type: "response", id: msg.id, text: s })));
      }
      if (msg.type === "request" && msg.action === "duo_version") {
        // the user's Result pane goes with it for the Duo's cover (when it is on the screen)
        const text = !this.info.duo ? Promise.resolve("duo_version works only in a Focus Duo tab.")
          : lens.duoVersion(this.info.id, msg.agent === "codex" ? "codex" : "claude", String(msg.message ?? ""), this.duo?.result.coverRect());
        void text.then((s) => ws.readyState === WebSocket.OPEN && ws.send(JSON.stringify({ type: "response", id: msg.id, text: s })));
      }
      if (msg.type === "request" && msg.action === "set_topic") {
        const w = this.setTopic(String(msg.word ?? ""));
        const text = w ? `Shown on the tab after its name: "${w}".` : "The tab's topic is cleared.";
        if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ type: "response", id: msg.id, text }));
      }
      if (msg.type === "request" && msg.action === "jump_here")
        void this.jumpAsked().then((text) => ws.readyState === WebSocket.OPEN && ws.send(JSON.stringify({ type: "response", id: msg.id, text })));
      if (msg.type === "request" && msg.action === "review_branch") {
        void lens.reviewBranch(this.info.id, String(msg.branch ?? ""), msg.base ? String(msg.base) : undefined).then((r) => {
          if (ws.readyState !== WebSocket.OPEN) return;
          if (r.ref && r.title) {
            // The map of this tab now shows that branch: the server first, then Claude's answer (the server waits for the cards).
            if (r.ref !== this.info.reviewRef) this.verdict?.set(undefined); // another branch: the old verdict is not its
            // a talk tab becomes this branch's review tab: its plate, its verdict card
            if (this.info.talk) { this.files.setFind(true, "review"); this.mountVerdict(); }
            this.info = { ...this.info, talk: false, review: true, reviewBranch: r.branch, reviewRef: r.ref, reviewBase: r.base, title: r.title };
            this.setName(r.title);
            this.describe();
            ws.send(JSON.stringify({ type: "review", branch: r.ref, parent: r.base, title: r.title }));
            saveSoon();
          }
          ws.send(JSON.stringify({ type: "response", id: msg.id, text: r.text }));
        });
      }
      if (msg.type === "request" && msg.action === "review_verdict") {
        const v = this.info.review && this.info.reviewRef ? toVerdict(msg.verdict, this.info.reviewRef) : undefined;
        if (v) { this.verdict?.set(v); if (this.files.collapsed) this.files.setCollapsed(false); saveSoon(); }
        const text = !this.info.review ? "review_verdict works only in a Focus review tab."
          : !this.info.reviewRef ? "Call review_branch first: the verdict belongs to the reviewed branch."
          : !v ? "The verdict was not understood: merge (true/false) is required."
          : "The verdict card is shown at the top of the tab's left panel. Now end your reply with the same verdict as short plain lines.";
        if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ type: "response", id: msg.id, text }));
      }
      if (msg.type === "commit-message") { this.files.message = String(msg.text ?? ""); if (this.files.collapsed) this.files.setCollapsed(false); this.files.activate("staged"); saveSoon(); }
    };
  }
}

// ---------- tab bar ----------

const pages = new Map<string, TabPage>();
// "tab-ready" can come before create-tab's answer (the project's server already runs, so the tab is ready at once):
// kept here until the tab's page exists, else the tab would wait in "starting" forever, its map never connected.
const earlyReady = new Map<string, TabInfo>();
let current: TabPage | undefined;

function activate(t: TabPage) {
  const prev = current;
  current = t;
  t.tabEl.classList.remove("fresh");
  if (t.claudeState === "done") t.setClaude("");
  // Another project's skin: a short cross-fade; same skin: instant as before.
  const fade = !!prev && prev !== t && pages.has(prev.info.id) && prev.skin !== t.skin;
  for (const p of pages.values()) p.show(p === t, fade && p === t, fade && p === prev);
  setWindowSkin(t.skin);
  player.show(t.files.bottom.firstElementChild as HTMLElement | null);
}
/** Tabs as the bar shows them: the left set, then the right one. */
function barOrder(): TabPage[] {
  const all = [...pages.values()];
  return tabStrip.order()
    .map((n) => all.find((p) => p.tabEl === n)).filter((p): p is TabPage => !!p);
}
// A tab dragged to a new place: the pages follow the bar's order (saved state, switching by keys, the next tab after
// a close); a move between the sets is saved even when the order stays.
tabStrip.onReorder = () => {
  const keyOf = new Map([...pages].map(([k, p]) => [p, k] as const));
  const order = barOrder();
  if (order.length === pages.size) {
    pages.clear();
    for (const p of order) pages.set(keyOf.get(p)!, p);
  }
  saveSoon();
};
// Ctrl+Tab / Ctrl+Shift+Tab and Ctrl+PageDown / Ctrl+PageUp: the next / previous tab in the bar's order, round.
// Caught before the terminal and text fields; Ctrl+arrows stay theirs (a word left / right in the text being typed).
function stepTab(dir: 1 | -1) {
  const order = barOrder();
  if (order.length < 2) return;
  const i = current ? order.indexOf(current) : -1;
  activate(order[(i + dir + order.length) % order.length]);
}
window.addEventListener("keydown", (e) => {
  if (!e.ctrlKey || e.altKey || e.metaKey) return;
  const dir = e.key === "Tab" ? (e.shiftKey ? -1 : 1)
    : !e.shiftKey && e.key === "PageDown" ? 1 : !e.shiftKey && e.key === "PageUp" ? -1 : 0;
  if (!dir) return;
  e.preventDefault();
  e.stopPropagation();
  stepTab(dir);
}, true);
// The projects window changed a project's skin: its open tabs follow at once.
onTabSkins((map) => { for (const [id, s] of Object.entries(map)) pages.get(id)?.setSkin(s); });
// A user skin changed on disk: reload the skins and wear them again, no restart.
lens.onSkinsChanged((list) => void initSkins(list).then(() => {
  for (const p of pages.values()) p.refreshSkin();
  setWindowSkin(current?.skin ?? DEFAULT_SKIN);
}));

function removeTab(t: TabPage) {
  pages.delete(t.info.id);
  if (current === t) {
    const next = [...pages.values()].pop();
    if (next) activate(next); else { current = undefined; setWindowSkin(DEFAULT_SKIN); player.show(undefined); }
  }
  void showEmpty();
  saveSoon();
}

/** background: Claude's open_chat - the tab comes up without taking the screen; an error is returned, not shown. */
async function openTab(opts: CreateOpts, restore?: Partial<SavedTab>, background = false): Promise<TabPage | string | undefined> {
  const info = await lens.createTab(opts);
  if (!info) return undefined;
  if (info.error) { if (background) return info.error; alert(info.error); return undefined; }
  const t = new TabPage(info);
  if (t.duo && lastLimits) t.duo.setClaudeLimits(lastLimits);
  if (restore) t.restore(restore);
  if (restore?.right) tabStrip.setRight(t.tabEl);
  pages.set(info.id, t);
  if (background && current) { t.sizeLike(current); t.tabEl.classList.add("fresh"); }
  else activate(t);
  t.start();
  const early = earlyReady.get(info.id);
  if (early) { earlyReady.delete(info.id); t.tabReady(early); }
  void showEmpty();
  saveSoon();
  return t;
}

// ---------- window state (tabs, sides, drafts) ----------

let mapLeft = true;
/** YouTube mini-player under the git column: one for the window (src/youtube.ts); on/off, link and title are kept. */
const player = new MiniPlayer();
player.onChange = () => saveSoon();
let filesW: number | undefined;
const TERM_FONT_DEFAULT = 15;
let termFont = TERM_FONT_DEFAULT;
function setTermFont(px: number, save = true) {
  termFont = Math.min(32, Math.max(9, Math.round(px)));
  for (const p of pages.values()) p.setFont(termFont);
  if (save) saveSoon();
}
function setFilesWidth(w: number) {
  filesW = Math.round(w);
  document.body.style.setProperty("--files-w", filesW + "px");
}
// The terminal column's share and the input field's height: one for all tabs, as the git column's width (dragged in
// any tab, every tab follows).
let leftPct: number | undefined, inputH: number | undefined;
function setLeftPct(p: number) {
  leftPct = Math.round(p * 100) / 100;
  document.body.style.setProperty("--left-pct", leftPct + "%");
}
function setInputH(h: number) {
  inputH = Math.round(h);
  document.body.style.setProperty("--input-h", inputH + "px");
}
let saveTimer: number | undefined;

function uiState(): UiState {
  const list = [...pages.values()];
  return { mapLeft, filesW, leftPct, inputH, termFont, yt: player.state, active: current ? list.indexOf(current) : 0, tabs: list.map((p) => p.saved()) };
}

function saveSoon() {
  clearTimeout(saveTimer);
  saveTimer = window.setTimeout(() => lens.saveState(uiState()), 400);
}
window.addEventListener("beforeunload", () => lens.saveStateSync(uiState()));

function setMapLeft(on: boolean, save = true) {
  mapLeft = on;
  document.body.classList.toggle("map-left", on);
  const b = menu.querySelector('button[data-act="side"]');
  if (b) b.textContent = t(on ? "menu.mapRight" : "menu.mapLeft");
  if (save) saveSoon();
}

// Settings window (⚙ in the tab bar).
document.getElementById("settings")!.addEventListener("click", () => openSettings(lens));
(window as any).__lensSettings = () => openSettings(lens);

// Update strip in the tab bar: "Version X is available" + "Download and install" (nothing is downloaded before the
// click) -> the click checks again: another version now -> only the text changes, the next click is awaited; the same ->
// download progress -> the tabs are saved the same way as on a normal close and come back after the update.
{
  const strip = document.getElementById("update")!;
  const txt = strip.querySelector<HTMLElement>(".txt")!;
  const go = strip.querySelector<HTMLButtonElement>(".go")!;
  let last: UpdateStatus = { state: "idle" };
  const show = (s: UpdateStatus) => {
    last = s;
    window.dispatchEvent(new CustomEvent("lens-update", { detail: s })); // Settings -> Updates follows too
    const v = { version: s.version ?? "", percent: s.percent ?? 0 };
    if (installing) { // after the click: the check, the download, then the restart
      txt.textContent = s.state === "downloading" ? t("upd.downloading", v) : s.state === "ready" ? t("upd.restarting") : t("upd.checking");
      return;
    }
    strip.hidden = s.state !== "available" && s.state !== "downloading" && s.state !== "ready";
    txt.textContent = s.state === "ready" ? t("upd.ready", v) : s.state === "available" ? t("upd.available", v) : s.state === "downloading" ? t("upd.downloading", v) : "";
    go.hidden = s.state !== "available";
  };
  // The button goes off at once: the check, the download and, before the installer starts, closing the terminals and
  // servers take a while, and the synchronous save would freeze the window before it repaints.
  let installing = false;
  const install = () => {
    if (installing) return;
    installing = true;
    go.disabled = true;
    strip.classList.add("installing");
    txt.textContent = t("upd.checking");
    window.dispatchEvent(new CustomEvent("lens-update-installing"));
    // Two frames and a pause: the dimmed button reaches the screen before anything synchronous runs.
    requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(async () => {
      lens.saveStateSync(uiState());
      const r = await lens.updateInstall();
      if (r === "ok") return;
      installing = false;
      go.disabled = false;
      strip.classList.remove("installing");
      show(last); // "changed": the new version (or none) is shown, the next click is awaited
      if (r === "changed") window.dispatchEvent(new CustomEvent("lens-update-install-back"));
      else { txt.textContent = t("upd.installFailed"); window.dispatchEvent(new CustomEvent("lens-update-install-failed")); }
    }, 150)));
  };
  go.addEventListener("click", install);
  window.addEventListener("lens-update-install", install);
  lens.onUpdateStatus(show);
}

// ---------- empty screen: no tabs ----------

async function showEmpty() {
  const box = document.getElementById("empty")!;
  const none = pages.size === 0;
  box.hidden = !none;
  if (!none) return;
  const list = document.getElementById("recent")!;
  list.innerHTML = "";
  const recent = await lens.getRecent();
  for (const p of recent) {
    const b = el("button", "", p);
    b.title = t("empty.openFolder", { path: p });
    b.addEventListener("click", () => void openTab({ project: p }));
    list.appendChild(b);
  }
  document.getElementById("recent-title")!.hidden = recent.length === 0;
}
document.getElementById("open-project")!.addEventListener("click", () => void newBranchTab());

lens.onPtyData((id, d) => pages.get(id)?.write(d));
lens.onTabMoved((info, inPlace) => pages.get(info.id)?.moved(info, inPlace === true));
// A background fetch or Claude's git moved refs: panels of that repository's tabs re-read git (hidden ones too).
lens.onPanelsRefresh((ids) => { for (const id of ids) void pages.get(id)?.files.refresh(); });
lens.onTabReady((info) => { const p = pages.get(info.id); if (p) p.tabReady(info); else earlyReady.set(info.id, info); });
lens.onTabStatus((id, text) => pages.get(id)?.note(text));
lens.onTabJump((id, state, who, error, agents) => {
  const p = pages.get(id);
  if (p) p.jumpState(state, who, error, agents);
  else if (error) void showError(error.message, error.details); // the tab is gone: the reason still reaches the person
});
lens.onTabAside((id, a) => pages.get(id)?.setAside(a));
lens.onTabClaude((id, state) => pages.get(id)?.setClaude(state));
lens.onTabLine((id, ctx, model) => {
  const p = pages.get(id);
  p?.strip.setContext(ctx); p?.strip.setModel(model); p?.duo?.setClaudeCtx(ctx);
  if (model) p?.duo?.setClaudeModel(model);
});
/** Claude's account limits: the status strips and every Duo chat (one snapshot for the app, kept for new Duo tabs). */
let lastLimits: Limits | null = null;
function gotLimits(l: Limits | null) {
  lastLimits = l;
  setLimits(l);
  if (l) for (const p of pages.values()) p.duo?.setClaudeLimits(l);
}
lens.onLimits((l) => gotLimits(l));
void lens.limitsGet().then((l) => gotLimits(l));
// Focus Duo: Codex's terminal and numbers, the chat's messages
lens.onCodexData((id, d) => pages.get(id)?.duo?.write(d));
lens.onCodexExit((id, code) => pages.get(id)?.duo?.exited(code));
lens.onCodexInfo((id, info) => pages.get(id)?.duo?.setCodex(info));
lens.onDuoMsg((id, m) => pages.get(id)?.duo?.message(m));
lens.onDuoResult((id, info) => pages.get(id)?.duo?.result.show(info));
lens.onDuoResultReload((id, files) => pages.get(id)?.duo?.result.reload(false, files));
lens.onDuoTitle((id, title) => pages.get(id)?.setDuoTitle(title));
lens.onDuoPaused((id, p) => pages.get(id)?.duo?.setPaused(p));
lens.onDuoAuto((id, a) => pages.get(id)?.duo?.setAuto(a));

/** Header summary: a yellow chip "1 waiting" (click - the next tab that waits for you), grey "2 working"; empty when idle. */
const claudeSum = document.createElement("div");
claudeSum.id = "claude-sum";
document.getElementById("tabbar")!.insertBefore(claudeSum, document.getElementById("update"));
const waitChip = document.createElement("button");
waitChip.className = "cs-wait";
waitChip.title = t("cl.goWait");
waitChip.addEventListener("click", () => {
  const all = [...pages.values()], waiting = all.filter((p) => p.shownState() === "wait");
  if (!waiting.length) return;
  // the next waiting tab after the current one (in tab order), so repeated clicks walk through all of them
  const from = current ? all.indexOf(current) : -1;
  const next = waiting.find((p) => all.indexOf(p) > from) ?? waiting[0];
  if (next !== current) activate(next);
});
const busySum = document.createElement("span");
function claudeSummary() {
  const all = [...pages.values()];
  const busy = all.filter((p) => p.shownState() === "busy").length, wait = all.filter((p) => p.shownState() === "wait").length;
  waitChip.textContent = wait ? t("cl.sumWait", { n: wait }) : "";
  busySum.textContent = busy ? t("cl.sumBusy", { n: busy }) : "";
  claudeSum.replaceChildren(...(wait ? [waitChip] : []), ...(busy ? [busySum] : []));
}
lens.onPtyExit((id, code) => pages.get(id)?.exited(code));
lens.onTabReset((id) => pages.get(id)?.wasReset());

// "+" = a talk tab of the current tab's project (no project yet: a chat that Claude moves into one); the arrow opens the menu.
const menu = document.getElementById("plus-menu")!;
const curProject = () => current?.info.project;
/** New tab = project + branch (the current tab's project first). */
async function newBranchTab(startRepo?: string, firstRun = false, onlyDuo = false) {
  const pick = await chooseBranch(lens, startRepo, firstRun, onlyDuo);
  if (pick?.duo) openDuoProject(pick.duo, pick.title);
  else if (pick?.folder) await openTab({ project: pick.folder }); // a plain Claude tab in a Duo project's folder
  else if (pick?.find) await openTab({ repo: pick.repo, find: true, title: t("find.title") });
  else if (pick?.review) await openTab({ repo: pick.repo, review: true, title: t("review.title") });
  else if (pick) await openTab({ repo: pick.repo, branch: pick.branch, newBranch: pick.newBranch });
}
// "+" asks what to open: a chat (a talk tab of the current project) or a Duo (Claude and ChatGPT with a shared chat).
const pickMenu = document.getElementById("plus-pick")!;
document.getElementById("plus")!.addEventListener("click", (e) => {
  e.stopPropagation();
  menu.hidden = true;
  pickMenu.hidden = !pickMenu.hidden;
  duoSub.hidden = true;
});
// "Duo" opens its own short list beside the menu: a new Duo, or one of the last Duos to continue (its chat, board,
// result and layout come back; the agents resume their conversations when they can).
const duoSub = document.getElementById("duo-sub")!;
const samePath = (a: string, b: string) => a.replace(/[\\/]+$/, "").toLowerCase() === b.replace(/[\\/]+$/, "").toLowerCase();
/** A Duo project: its tab when open, else it opens as a Duo (chat, board, result, layout and models come back). */
function openDuoProject(dir: string, title?: string) {
  const open = [...pages.values()].find((p) => p.info.duo && samePath(p.info.project, dir));
  if (open) activate(open); else void openTab({ duo: true, project: dir, title: title || "Duo" });
}
/** The actions of a Duo project from the "+" list (right click): the same menu as in the projects window. */
const duoHost: DuoProjectHost = {
  open: (p) => openDuoProject(p.dir, p.title),
  openClaude: (p) => void openTab({ project: p.dir }),
  changed: () => { /* the list is read anew the next time it opens */ },
};
async function openDuoSub(anchor: HTMLElement) {
  const list = await lens.duoRecent().catch(() => [] as DuoProject[]);
  if (pickMenu.hidden) return;
  const item = (title: string, note: string, go: () => void) => {
    const b = el("button");
    b.append(el("span", "ds-title", title), ...(note ? [el("span", "ds-note", note)] : []));
    b.title = title;
    b.addEventListener("click", () => { pickMenu.hidden = true; duoSub.hidden = true; go(); });
    return b;
  };
  duoSub.replaceChildren(item(t("menu.duoNew"), "", () => void openTab({ duo: true, title: "Duo" })));
  if (list.length) duoSub.append(el("div", "ds-head", t("menu.duoContinue")));
  for (const r of list) {
    const open = [...pages.values()].some((p) => p.info.duo && samePath(p.info.project, r.dir));
    const b = item(r.title, open ? t("menu.duoOpen") : fmtWhen(r.at), () => openDuoProject(r.dir, r.title));
    b.addEventListener("contextmenu", (e) => {
      e.preventDefault();
      pickMenu.hidden = true;
      duoSub.hidden = true;
      duoProjectMenu(lens, { ...r, open }, e.clientX, e.clientY, duoHost);
    });
    duoSub.append(b);
  }
  // every Duo project: the projects window showing just them
  const all = item(t("menu.duoAll"), "", () => void newBranchTab(undefined, false, true));
  all.classList.add("ds-all");
  // a Duo exported on another computer: unpacked as a new one, then it opens
  const imp = item(t("duo.import"), "", () => void importDuo(lens, duoHost));
  imp.title = t("duo.importTip");
  duoSub.append(all, imp);
  duoSub.style.top = `${pickMenu.offsetTop + anchor.offsetTop}px`;
  duoSub.style.left = `${pickMenu.offsetLeft + pickMenu.offsetWidth + 2}px`;
  duoSub.hidden = false;
}
duoSub.addEventListener("click", (e) => e.stopPropagation());
for (const b of Array.from(pickMenu.querySelectorAll("button"))) {
  const duo = (b as HTMLElement).dataset.act === "duo";
  b.addEventListener("mouseenter", () => { if (duo) void openDuoSub(b as HTMLElement); else duoSub.hidden = true; });
  b.addEventListener("click", (e) => {
    if (duo) { e.stopPropagation(); void openDuoSub(b as HTMLElement); return; }
    pickMenu.hidden = true;
    duoSub.hidden = true;
    const repo = current?.info.repo; // the project's main folder, also for a tab in a thin copy
    if (repo) void openTab({ repo, talk: true, title: t("talk.title") });
    else void openTab({ free: true, title: t("talk.title") }); // no project yet: Claude moves the chat into one by the talk
  });
}
document.getElementById("plus-more")!.addEventListener("click", (e) => { e.stopPropagation(); pickMenu.hidden = true; duoSub.hidden = true; menu.hidden = !menu.hidden; });
document.addEventListener("click", () => { menu.hidden = true; pickMenu.hidden = true; duoSub.hidden = true; });
for (const b of Array.from(menu.querySelectorAll("button"))) {
  b.addEventListener("click", () => {
    const act = (b as HTMLElement).dataset.act;
    menu.hidden = true;
    if (act === "new") void openTab({ project: curProject(), pick: !curProject() });
    if (act === "projects") void newBranchTab();
    if (act === "folder") void openTab({ pick: true });
    if (act === "continue") void openTab({ project: curProject(), pick: !curProject(), mode: "continue" });
    if (act === "resume") void openTab({ project: curProject(), pick: !curProject(), mode: "resume" });
    if (act === "side") setMapLeft(!mapLeft);
  });
}

// Self-test hooks (--screenshot).
lens.onSelftest((what, arg) => {
  if (what === "new-tab") void openTab({ project: curProject() });
  if (what === "activate" && arg) { const t = pages.get(arg); if (t) activate(t); }
});
(window as any).__lensSelect = (id: string) => current?.selectForTest(id);
(window as any).__lensProjects = () => void chooseBranch(lens);
(window as any).__lensCards = (id: string) => pages.get(id)?.changeCards() ?? -1;
lens.onSelftestInput((m) => void pages.get(m.tab)?.input.fillAndSend(m.text, m.image));
// Never navigate the window to a dropped file.
document.addEventListener("dragover", (e) => e.preventDefault());
document.addEventListener("drop", (e) => e.preventDefault());

// Self-test: the mini-player (open a link, show / hide the frame, read its state).
(window as any).__lensYt = { open: (u: string) => player.open(u), setOn: (on: boolean) => player.setOn(on), probe: () => player.probe() };
(window as any).__lensCardStatus =(id: string) => pages.get(id)?.cardStatus() ?? "";
// Self-test: wear a skin on the active tab; contrast of the main texts of the active page.
(window as any).__lensSkin = (id: string) => {
  if (!current || !skinList().some((s) => s.id === id)) return false;
  current.setSkin(id);
  setWindowSkin(current.skin);
  return true;
};
(window as any).__lensContrast = () => contrastReport(document, [
  ["tab", ".tab.on .name"], ["gitTitle", ".page.on .gp-title"], ["gitFile", ".page.on .gp .files-name"], ["gitDir", ".page.on .gp .files-dir"],
  ["gitHead", ".page.on .files-head span"], ["term", ".page.on .xterm-rows"], ["input", ".page.on .input-panel .prompt"],
  ["inputBtn", ".page.on .input-bar button"], ["sendBtn", ".page.on .input-bar button.primary"], ["viewBtn", ".page.on .views button.on"],
  ["status", ".page.on .status"], ["selection", ".page.on .selection"], ["mapTitle", ".page.on .lcm-title"], ["mapSub", ".page.on .lcm-sub"],
]);

// Start-up: restore the saved tabs, or open the folder from --project / the first-run dialog.
const start = await lens.startup();
setMapLeft(start.state?.mapLeft ?? true, false); // first start: the map on the left, Claude on the right; a saved window keeps its side
if (start.state) {
  player.restore(start.state.yt);
  if (start.state.filesW) setFilesWidth(start.state.filesW);
  // older saves: the sizes of the tab that was active
  const was = start.state.tabs[start.state.active ?? 0] ?? start.state.tabs[0];
  const lp = start.state.leftPct ?? was?.leftPct, ih = start.state.inputH ?? was?.inputH;
  if (lp) setLeftPct(lp);
  if (ih) setInputH(ih);
  if (start.state.termFont) setTermFont(start.state.termFont, false);
  (lens as any).mark?.("restoring tabs");
  for (const s of start.state.tabs)
    await openTab({ restored: true, skin: s.skin, ...(s.repo && s.branch
      ? { repo: s.repo, branch: s.branch, parent: s.parent, key: s.key, title: s.title, sessionId: s.sessionId }
      : s.repo && s.find ? { repo: s.repo, find: true, key: s.key, title: s.title, sessionId: s.sessionId }
      : s.repo && s.talk ? { repo: s.repo, talk: true, key: s.key, title: s.title, sessionId: s.sessionId }
      : s.repo && s.review ? { repo: s.repo, review: true, reviewBranch: s.reviewBranch, reviewRef: s.reviewRef, reviewBase: s.reviewBase,
        key: s.key, title: s.title, sessionId: s.sessionId }
      : s.duo ? { duo: true, project: s.project, key: s.key, title: s.title, sessionId: s.sessionId }
      : s.free ? { free: true, key: s.key, title: s.title, sessionId: s.sessionId }
      : { project: s.project, key: s.key, title: s.title, sessionId: s.sessionId }) }, s);
  const list = [...pages.values()];
  const act = list[start.state.active ?? 0];
  if (act) activate(act);
  else await openTab({ free: true, title: t("talk.title") }); // no tabs saved: a chat, the project is agreed with Claude
} else if (start.project) {
  await openTab({ project: start.project });
} else if (start.needProjects) {
  await openTab({ free: true, title: t("talk.title") }); // first start: a chat; the project is agreed with Claude
}
await showEmpty();
(lens as any).mark?.("all tabs created");
requestAnimationFrame(() => requestAnimationFrame(() => (lens as any).mark?.("first frame with tabs")));

export {};
