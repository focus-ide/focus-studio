// Renderer (ES module). Tabs; each tab = a chat with its AIs on one half and the frames the AIs open on the other.
import type { ChatMsg, CreateOpts, JumpAnswer, JumpAside, JumpError, FocusApi, SavedTab, UiState } from "./bridge.js";
import type { AllLimits, FrameKind, FrameSet, MemberInfo, MemberKind, MemberState, TabInfo } from "./tabTypes.js";
import { t, setStrings, translatePage } from "./window/i18n.js";
import { chooseBranch } from "./window/projectsDialog.js";
import { duoProjectMenu, fmtWhen, importDuo, type DuoProject, type DuoProjectHost } from "./window/duoProjects.js";
import { FilesPanel, confirmYesNo, showError } from "./window/filesPanel.js";
import { addLoader } from "./window/loading.js";
import { openSettings, type UpdateStatus } from "./window/settings.js";
import { initSkins, resolveSkin, skinAccent, onTabSkins, contrastReport, skinList, skinMenuAt, tabSkinsChanged, applyBackdrop, DEFAULT_SKIN } from "./window/skins.js";
import { MiniPlayer, parseYoutube } from "./window/youtube.js";
import { VerdictCard, toVerdict } from "./window/reviewVerdict.js";
import { TabStrip } from "./window/tabStrip.js";
import { ReportNotice } from "./window/reportDialog.js";
import { Members, fullName, menuRows, popup } from "./window/members.js";
import { whoLine } from "./window/llmIcons.js";
import { Consoles, type FontControl } from "./window/consoles.js";
import { Asks } from "./window/asks.js";
import { ChatPane } from "./window/chatPane.js";
import { Frames, SETS, SET_IDS } from "./window/frames.js";
import { setsMenu } from "./window/setsMenu.js";
import { MapFrame, type AnyGraph } from "./window/mapFrame.js";
import { DuoResult } from "./window/duoResult.js";
import { DuoBoard } from "./window/duoBoard.js";
import { cacheGet, cacheKeep, cachePut, cacheTake } from "./window/cache.js";

/** The tab bar: two sets of tabs and "+", laid out by its own code (src/window/tabStrip.ts). */
const tabStrip = new TabStrip(document.getElementById("tabs")!, document.getElementById("plus-group")!);

const api = (window as any).focusApi as FocusApi;
// Uncaught renderer errors go to the main log, and to Focus's crash reports (main decides whether one is sent).
window.addEventListener("error", (e) => {
  api.log(`error: ${e.message} at ${e.filename}:${e.lineno}`);
  const stack = e.error instanceof Error && e.error.stack ? e.error.stack : `${e.message}\n    at ${e.filename}:${e.lineno}:${e.colno}`;
  api.crash({ message: String(e.message ?? ""), stack: String(stack), how: "uncaught error" });
});
window.addEventListener("unhandledrejection", (e) => {
  api.log(`rejection: ${(e.reason && (e.reason.stack || e.reason.message)) || e.reason}`);
  // only real errors with a call stack: a rejected plain value says nothing about where it went wrong
  if (e.reason instanceof Error && e.reason.stack) api.crash({ message: e.reason.message, stack: e.reason.stack, how: "unhandled rejection" });
});
const cfg = await api.getConfig();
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

/** A connection to the tab's server. A tab that moves to another folder opens a new one; the old one lives until every
 *  request that came by it is answered. */
interface Socket { ws: WebSocket; url: string; port: number; open: number; retired?: boolean }
const samePath = (a: string, b: string) => a.replace(/[\\/]+$/, "").toLowerCase() === b.replace(/[\\/]+$/, "").toLowerCase();
const words = (e: unknown) => String(e instanceof Error ? e.message : e);
/** Where a closed tab's unsent message is kept. */
const draftKey = (home: string) => `draft.${home.toLowerCase()}`;
/** The programs' question whether to trust a folder, not any talk with the word in it. */
const TRUST_ASK = /\b(do you|one you|I) trust\b|\btrust (the|this) (files|contents|folder|directory|project)\b/i;

class TabPage {
  readonly root = el("div", "page");
  readonly tabEl = el("div", "tab");
  private readonly nameEl = el("span", "name");
  /** The ticket number at the name's start (ABC-123 and what is before it): it never gives way, the rest of the name does. */
  private readonly tkEl = el("span", "tk");
  private readonly topicEl = el("span", "topic");
  /** Above the chat: the branch tab's folder is on another branch (switched outside Focus). */
  private readonly elsewhereEl = el("div", "elsewhere-bar");
  /** That other branch as the server's git tick saw it ("HEAD" = detached); undefined = the folder is on the tab's branch. */
  private elsewhere?: string;
  /** Above the chat: what a jump set aside in git stash (Take / Discard). */
  private readonly asideEl = el("div", "jump-bar");
  private aside?: JumpAside;
  private sock?: Socket;
  /** Requests taken, by the server's port and their id: with two connections to one server a request comes by both. */
  private readonly taken = new Set<string>();
  private closed = false;
  private ready = { console: false, ws: false, sent: false };
  /** The AIs' state icon on the tab label: working / waiting for you / finished. */
  private readonly stateEl = el("span", "cl");
  /** An AI finished while the tab was not looked at. */
  private done = false;
  /** Loading rings of the parts until each is up: git panel, map. */
  private loaded = { files: () => {}, map: () => {} };
  readonly members: Members;
  readonly consoles: Consoles;
  private readonly asks: Asks;
  readonly chat: ChatPane;
  readonly frames: Frames;
  readonly map: MapFrame;
  readonly files: FilesPanel;
  readonly board: DuoBoard;
  readonly result: DuoResult;
  /** The YouTube frame of this tab (the video itself is one for the window). */
  readonly video: HTMLElement;
  /** A review's verdict above the git panel's parts (review_verdict). */
  private verdict?: VerdictCard;
  skin = DEFAULT_SKIN;
  private skinWanted?: string; // the tab's skin id, even while it is missing (a user skin folder being edited)

  /** What the window remembers about this tab between runs. */
  saved(): SavedTab {
    return {
      key: this.info.id, title: this.title, draft: this.chat.value || undefined, commitMsg: this.files.message || undefined,
      commitAi: (!!this.files.message && this.files.message === this.files.aiMessage) || undefined,
      topic: this.topicEl.textContent || undefined, verdict: this.verdict?.verdict, right: tabStrip.isRight(this.tabEl) || undefined,
    };
  }

  restore(s: Partial<SavedTab>) {
    if (s.draft) this.chat.value = s.draft;
    if (s.commitMsg) this.files.message = s.commitMsg;
    if (s.commitAi) this.files.aiMessage = this.files.message;
    if (s.topic && s.topic !== this.title) this.topicEl.textContent = s.topic;
    const v = this.info.review ? toVerdict(s.verdict) : undefined;
    if (v && (!v.ref || v.ref === this.info.reviewRef)) this.verdict?.set(v);
  }

  constructor(public info: TabInfo) {
    const id = info.id;
    this.skinWanted = info.skin;
    this.skin = resolveSkin(info.skin);
    this.root.dataset.skin = this.skin;
    this.tabEl.dataset.skin = this.skin; // the tab's own card in the bar wears its skin too (the bar wears the active one)
    this.tabEl.style.setProperty("--tab-accent", skinAccent(this.skin));

    // the AIs: their list above the chat, their consoles at the chat's edge, their questions as cards in the chat
    this.members = new Members(id, api);
    this.consoles = new Consoles(id, this.root, api, font);
    this.asks = new Asks(id, api, this.members, (mid) => this.consoles.screen(mid), (mid) => this.consoles.open(mid));
    this.board = new DuoBoard(id, api);
    this.result = new DuoResult(id, this.root, api);
    this.chat = new ChatPane(id, this.root, api, this.members, this.asks, this.board, [this.members.root, this.elsewhereEl, this.asideEl]);
    this.members.waits = (mid) => this.asks.waiting(mid);
    this.members.asked = (mid) => this.chat.asking().includes(mid);
    this.members.question = (mid) => this.asks.question(mid) ?? this.chat.question(mid);
    this.members.onAddress = (m) => this.chat.address(m);
    this.members.onConsole = (mid) => this.consoles.toggle(mid);
    this.members.onChange = () => { this.chat.drawTyping(); this.drawState(); };
    this.members.setLimits(limits);
    this.consoles.onChange = (mid) => { this.frames.setConsole(!!mid, this.consoles.width); this.members.setOpen(mid); if (!mid && current === this) this.chat.focus(); };
    this.consoles.onScreen = (mid) => { this.asks.scanSoon(mid); this.members.alive(mid); };
    // a question about trust at an AI's start that did not become a card is answered in its console; the keyboard stays
    // where the person types
    this.consoles.onTrust = (mid) => window.setTimeout(() => {
      if (!this.closed && !this.asks.waiting(mid) && TRUST_ASK.test(this.consoles.screen(mid).join(" ").replace(/\s+/g, " "))) this.consoles.open(mid, false);
    }, 1500);
    this.asks.onDraw = () => { this.chat.drawTyping(); this.members.redraw(); };
    this.asks.onWait = (_who, fresh) => { this.drawState(); if (fresh) this.needsPerson(fresh.mid, fresh.text); };
    this.asks.onWords = (mid, text) => this.chat.insert(`${this.members.name(mid)}, ${text}`); // back to the person, to send
    this.chat.onChange = saveSoon;
    this.chat.onAsked = (m) => { this.drawState(); this.members.redraw(); if (m) this.needsPerson(m.from, m.text); };
    // a command goes to that AI's console, and the console comes out: many of them show something there
    this.chat.onCommand = (mid, text) => { this.members.command(mid, text); this.consoles.open(mid); };
    this.chat.onBoard = () => this.frames.open("board", "user");
    this.board.onRef = (items) => this.chat.insertRef(items);

    // the frames
    this.map = new MapFrame(id, this.root, api, cfg.views, (text) => this.chat.insert(text));
    this.map.onSelect = (node) => this.send({ type: "select", nodes: [node] });
    this.map.onDiagram = () => this.frames.open("map", this.by);
    this.files = new FilesPanel(id, api);
    this.files.onChange = saveSoon;
    this.files.onShow = () => this.loaded.files();
    this.files.onJump = () => void this.jump();
    this.files.onReveal = (file, section, range) => { if (this.frames.has("map")) void this.map.reveal(file, section, range); };
    this.video = player.frame();
    this.frames = new Frames(this.chat.root, this.consoles.root,
      { map: this.map.root, git: this.files.root, youtube: this.video, board: this.board.root, result: this.result.root },
      (layout) => api.duoSetLayout(id, layout));
    this.frames.onShown = (k, on) => {
      if (k !== "youtube") this.seen();
      else if (current === this) player.show(on ? this.video : null);
    };
    this.frames.setProject(!!info.repo);
    this.frames.onChange = (now) => { api.tabFrames(id, now); this.unseen.clear(); drawSwap(); };
    this.frames.onMoved = () => this.coverVideo();
    this.consoles.onMoved = () => this.coverVideo();
    this.consoles.onSize = () => this.frames.setConsole(!!this.consoles.current, this.consoles.width);
    this.consoles.onWidth = () => { this.frames.consoleWidth = this.consoles.width; };
    this.loaded.files = addLoader(this.files.root, t("load.git"));
    this.loaded.map = addLoader(this.map.host, t("load.view"));
    this.map.loaded = () => this.loaded.map();
    this.root.append(this.frames.root);
    document.getElementById("pages")!.appendChild(this.root);
    applyBackdrop(this.root, this.skin); // the blurred picture under the cards (made once per skin and window size)
    // Files dropped anywhere on the tab go to the chat's input.
    this.root.addEventListener("dragover", (e) => e.preventDefault());
    this.root.addEventListener("drop", (e) => {
      e.preventDefault();
      const files = Array.from(e.dataTransfer?.files ?? []);
      if (files.length) void this.chat.addFiles(files).then(() => this.chat.focus());
    });

    // Tab header: name (double click renames), the AIs' one-word topic (set_tab_topic), close cross on the right.
    this.setName(info.title);
    this.describe();
    const x = el("button", "close");
    x.innerHTML = '<svg viewBox="0 0 10 10" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"><path d="M1.8 1.8l6.4 6.4M8.2 1.8 1.8 8.2"/></svg>';
    // marks: .mark = this tab's kind (worktree / review / starting), .new = new changes; drawn by CSS from the tab's classes
    this.tabEl.append(this.stateEl, el("span", "mark"), this.tkEl, this.nameEl, el("span", "new"), this.topicEl, x);
    tabStrip.add(this.tabEl);
    this.tabEl.addEventListener("mousedown", (e) => {
      if (e.button !== 0) return;
      // A click on a tab that is about to close keeps it (and does nothing else).
      if (this.closeTimer) { e.preventDefault(); this.cancelClose(); return; }
      activate(this);
      if (!(e.target as HTMLElement).closest(".close, .rename")) tabStrip.startDrag(this.tabEl, e);
    });
    this.tabEl.addEventListener("auxclick", (e) => { if (e.button === 1) void this.askClose(); });
    this.tabEl.addEventListener("contextmenu", (e) => { e.preventDefault(); void this.tabMenu(e.clientX, e.clientY); });
    x.addEventListener("mousedown", (e) => e.stopPropagation());
    x.addEventListener("click", () => void this.askClose());
    this.nameEl.addEventListener("dblclick", () => this.rename());
    this.tkEl.addEventListener("dblclick", () => this.rename());

    // Last known map and git panel from the previous run: shown at once, replaced when the server answers.
    const map = cacheGet(`map.${id}`);
    if (map) this.map.data.changes = map as AnyGraph;
    const files = cacheGet(`files.${id}`);
    if (files) this.files.show(files as any);
    this.setMembers(info.members);
    this.place();
    void api.duoLayout(id).catch(() => undefined).then((l) => {
      this.frames.apply(l);
      if (this.frames.consoleWidth) this.consoles.setWidth(this.frames.consoleWidth);
    });
    void api.memberStates(id).catch(() => ({})).then((all) => { for (const [mid, st] of Object.entries(all ?? {})) this.setMember(mid, st); });
  }

  // ---------- the AIs ----------

  setMembers(list: MemberInfo[]) {
    this.info.members = list;
    this.members.set(list);
    this.board.setMembers(list);
    this.asks.left();
    if (this.started) this.consoles.sync(list, true);
  }
  setMember(mid: string, st: MemberState) {
    const was = this.members.state(mid)?.state; // none: the first word about it, nothing finished just now
    if (st.state === "done" && was !== undefined && was !== "done" && current !== this) this.done = true;
    if (st.state === "busy") this.done = false;
    this.members.setState(mid, st);
    this.asks.scan(mid);
    this.drawState();
  }
  memberData(mid: string, d: string) {
    this.consoles.write(mid, d);
    this.mark("console");
  }
  memberExit(mid: string, code: number) {
    this.consoles.say(mid, t("member.exited", { code }));
    this.asks.scanSoon(mid);
  }
  memberReset(mid: string) {
    this.consoles.reset(mid);
    this.asks.scanSoon(mid);
  }

  /** The state the tab shows: an AI waits for the person (a question in its console or in the chat), someone works, or
   *  something was finished while the tab was not looked at. */
  state(): "" | "busy" | "wait" | "done" {
    if (this.waiting().length) return "wait";
    if (this.members.here().some((m) => this.members.busy(m.id))) return "busy";
    return this.done ? "done" : "";
  }
  private waiting(): string[] {
    const asking = this.chat.asking();
    return this.members.here().map((m) => m.id).filter((mid) => this.asks.waiting(mid) || asking.includes(mid));
  }
  private drawState() {
    const state = this.state();
    this.stateEl.className = "cl" + (state ? " cl-" + state : "");
    if (state) this.tabEl.dataset.cl = state; else delete this.tabEl.dataset.cl; // the tab's lower bar takes the state color
    this.stateEl.title = state === "wait" ? this.waiting().map((mid) => t("duo.waitsYou", { who: this.members.name(mid) })).join("\n")
      : state ? t("cl." + state) : "";
    stateSummary();
  }
  /** An AI cannot go on without the person: the video pauses; with the window not in focus a system notification. */
  private needsPerson(mid: string, text: string) {
    player.pause();
    if (document.hasFocus()) return;
    try {
      const n = new Notification(t("duo.waitNotify", { who: this.members.name(mid), title: this.title }), { body: text.slice(0, 300), silent: false });
      n.onclick = () => { window.focus(); if (!this.closed) activate(this); };
    } catch { /* no notifications here */ }
  }

  message(m: ChatMsg) { this.chat.message(m); this.drawState(); }

  // ---------- the tab's life ----------

  private started = false;
  start() {
    this.started = true;
    this.consoles.sync(this.info.members, true); // main starts their programs once the tab is ready
    if (this.info.starting) { this.tabEl.classList.add("starting"); return; }
    this.up();
    this.consoles.redraw(); // up from the start: the tab was open before this page, its AIs run
  }

  /** The tab's folder and server are up (they start in the background). */
  tabReady(info: TabInfo) {
    this.info = { ...info, starting: false };
    this.frames.setProject(!!info.repo);
    this.setSkin(info.skin);
    this.setName(info.title);
    this.setMembers(info.members);
    this.tabEl.classList.remove("starting");
    this.up();
    saveSoon();
  }
  private up() {
    this.place();
    if (this.info.serverError) void showError(t("tab.serverFailed"), this.info.serverError);
    this.connect();
  }

  /** What the tab's place says about its parts: the git panel, the verdict card, the tooltip. */
  private place() {
    const i = this.info;
    this.files.setNone(!i.repo);
    if (i.repo && !i.starting) this.files.start();
    if (i.review && !this.verdict) {
      this.verdict = new VerdictCard();
      this.files.mountTop(this.verdict.root);
    } else if (!i.review && this.verdict) { this.verdict.root.remove(); this.verdict = undefined; }
    this.describe();
  }

  /** The tab's tools look at another folder or branch now; its AIs work on, nothing on the page starts over. */
  moved(info: TabInfo) {
    const was = this.info;
    this.info = info;
    this.frames.setProject(!!info.repo);
    this.setSkin(info.skin);
    if (was.title !== info.title) this.setName(info.title);
    if (was.reviewRef !== info.reviewRef) this.verdict?.set(undefined); // another branch: the old verdict is not its
    this.setElsewhere(undefined); // the server of the new place tells it again
    this.place();
    if (was.project !== info.project || was.branch !== info.branch) { this.chat.folderChanged(); this.files.folderChanged(); }
    this.setMembers(info.members);
    this.connect();
    saveSoon();
  }

  get title() { return (this.tkEl.textContent ?? "") + (this.nameEl.textContent ?? ""); }
  /** The tab's name: a ticket number in it (ABC-123) stands apart and is never cut; the rest shortens with "…". */
  private setName(text: string) {
    const m = /\b[A-Z][A-Z0-9]{1,9}-\d+/.exec(text), cut = m ? m.index + m[0].length : 0;
    this.tkEl.textContent = text.slice(0, cut);
    this.nameEl.textContent = text.slice(cut);
  }

  /** The name with its topic word, as the tab shows them: messages from this tab are headed with it. */
  get label() { const w = this.topicEl.textContent; return w ? `${this.title} · ${w}` : this.title; }

  /** A message from this tab to another: headed with this tab's name and id, so it can be answered. */
  private letter(text: string, agent: string) {
    return `${t("tabs.msgFrom", { title: this.label, id: this.info.id, who: this.members.name(agent) })}\n${text.trim()}`;
  }

  /** open_chat: a new tab of this project opens in the background; its chat starts with the message. */
  private async openChat(message: string, title: string, agent: string, kind: unknown): Promise<string> {
    if (!message.trim()) return "open_chat needs a message: the task for the new tab.";
    const name = title.replace(/\s+/g, " ").trim().slice(0, 40);
    const r = await openTab({ message: this.letter(message, agent), ...(this.info.repo ? { repo: this.info.repo } : {}),
      ...(kind === "claude" || kind === "codex" ? { kind } : {}) }, undefined, true);
    if (!(r instanceof TabPage)) return `The tab was not opened${typeof r === "string" ? `: ${r}` : "."}`;
    if (name) { r.setName(name); api.duoSetTitle(r.info.id, name); }
    return `Tab "${r.title}" (id ${r.info.id}) is open in the background; its AI starts with your message - nothing to wait ` +
      "for. Its answers, if you asked for them, come here as messages headed with that id.";
  }

  /** send_to_tab: the target by its id or its name; it comes into that tab's chat. */
  private async sendTo(to: string, message: string, agent: string): Promise<string> {
    if (!message.trim()) return "send_to_tab needs a message.";
    const q = to.trim().toLowerCase(), others = [...pages.values()].filter((p) => p !== this);
    if (q === this.info.id.toLowerCase()) return "That is this tab itself.";
    let hit = others.filter((p) => p.info.id.toLowerCase() === q);
    if (!hit.length && q) hit = others.filter((p) => p.label.toLowerCase() === q || p.title.toLowerCase() === q);
    if (!hit.length && q) hit = others.filter((p) => p.label.toLowerCase().includes(q));
    if (hit.length !== 1) {
      const list = others.map((p) => `${p.info.id} - "${p.label}"${p.state() === "busy" ? " (working)" : ""}`).join("\n");
      return (hit.length ? `"${to}" fits several tabs.` : `No tab "${to}".`) +
        (list ? ` Give the id. Open tabs:\n${list}` : " No other tabs are open.");
    }
    const p = hit[0], r = await api.sendToTab(p.info.id, this.letter(message, agent));
    return r === "gone" ? `Tab "${p.label}" is closed.`
      : r === "sent" ? `Delivered to tab "${p.label}" (${p.info.id}).`
      : `Tab "${p.label}" (${p.info.id}) is starting: the message waits and goes in when it is up.`;
  }

  /** The Focus problem reports waiting in this tab for the person (a pill in the page, a badge on the tab). */
  private reports?: ReportNotice;

  /** report_focus_problem: cleaned by Focus and left in the tab as it will go; sent only on the person's click.
   *  The AI gets its answer at once and goes on: the report waits without popping up or taking the keyboard (one that
   *  did got closed by the next typed key). summary: its one sentence for the person in their language (shown,
   *  never sent). pasted: how many of the latest images the person sent in this tab go along. */
  private async report(text: string, summary: string, kind: string, images: string[], pasted: number): Promise<string> {
    const waits = "The report waits in the Focus window until the person decides (a bug badge on this tab); nothing is " +
      "sent without their yes. Do not wait for it and do not offer it again.";
    const notice = this.reports ??= new ReportNotice(this.root, this.tabEl, this.stateEl,
      (token, a) => a === "no" ? (api.reportDrop(token), Promise.resolve("")) : api.reportSend(token, a === "yes"));
    if (!notice.reserve(text)) return waits; // the same report again: it already waits
    const extra = [...pages.values()].flatMap((p) => [p.title, p.topicEl.textContent ?? ""]).filter((w) => w && w !== t("main.newTab"));
    const shots = this.chat.sentImages(Math.max(0, Math.min(3, Math.floor(pasted) || 0)));
    const r = await api.reportPrepare(text, kind, [...shots, ...images], extra);
    if ("error" in r) { notice.release(text); return r.error; }
    notice.add({ kind, tab: this.label, summary, text: r.text, cut: r.cut, thumbs: r.thumbs, skipped: r.skipped }, r.token, text);
    return waits;
  }

  private describe() {
    const i = this.info;
    this.tabEl.classList.toggle("review", i.review);
    this.tabEl.title = i.review ? t(i.reviewBranch ? "review.tipOf" : "review.tip", { branch: i.reviewBranch ?? "", path: i.project })
      : i.branch ? t(i.thin ? "tab.tipThin" : "tab.tipMain", { branch: i.branch, path: i.project })
      : i.repo ? t("tab.tipProject", { path: i.project }) : t("tab.tipHome", { path: i.home });
    if (this.elsewhereEl.textContent) this.tabEl.title += "\n" + this.elsewhereEl.textContent;
    this.tabEl.classList.toggle("thin", i.thin);
    this.files.setJumpEnabled(i.thin && !this.jumping);
  }

  /** The server's git tick: a branch tab's folder is on another branch ("HEAD" = detached; undefined = in order). The
   *  tab gets a warning mark, the tooltip and a line above the chat say what happened and the way out. */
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

  private jumping = false;
  /** The Jump button: this tab's branch goes to the project's main folder; its AIs work on. */
  private async jump() {
    if (!this.info.thin || this.jumping) return;
    const r = await api.jumpTab(this.info.id).catch((e): JumpError => ({ message: words(e) }));
    if (r) void showError(r.message, r.details);
  }
  /** Focus about this tab's jump: "run" while it moves, "" once over (an error says why it did not happen). */
  jumpState(state: string, error: JumpError | null) {
    this.jumping = state === "run";
    this.describe();
    if (error) void showError(error.message, error.details);
  }

  /** A jump set aside the main folder's changes of no tab: the bar says how many and the stash name, Take / Discard. */
  setAside(a: JumpAside) { this.aside = a; this.drawAside(); }

  private drawAside() {
    const bar = this.asideEl, a = this.aside;
    bar.replaceChildren();
    bar.classList.toggle("show", !!a);
    if (!a) return;
    const button = (text: string, fn: (b: HTMLButtonElement) => void, cls = "gp-btn") => {
      const b = el("button", cls, text) as HTMLButtonElement;
      b.addEventListener("click", () => fn(b));
      return b;
    };
    const act = (how: "take" | "drop", b: HTMLButtonElement) => {
      b.disabled = true;
      void api.asideDo(this.info.id, a.sha, how).then((r) => {
        if (r) { b.disabled = false; void showError(r.message, r.details); return; }
        if (this.aside === a) { this.aside = undefined; this.drawAside(); }
        void this.files.refresh();
      });
    };
    // "Discard" asks once more on the button itself (no window): the changes would be gone for good
    let armed = 0;
    const hide = button("×", () => { this.aside = undefined; this.drawAside(); }, "gp-btn jump-close");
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

  /** The tab's own menu at (x, y): its look and its folder's actions (export, rename, folder…). */
  private async tabMenu(x: number, y: number) {
    const home = this.info.home;
    const all = await api.duoProjects().catch(() => [] as DuoProject[]);
    const found = all.find((d) => samePath(d.dir, home));
    const p: DuoProject = found ? { ...found, open: true } : { dir: home, title: this.title, at: Date.now(), open: true, moved: false };
    duoProjectMenu(api, p, x, y, tabHost, [[t("tab.skin"), () => skinMenuAt(x, y, this.skin, t("skin.ofTab", { name: this.title }),
      (id) => void api.tabSetSkin(this.info.id, id === DEFAULT_SKIN ? null : id).then(tabSkinsChanged))]]);
  }

  /** Skin of the tab: the page, its consoles, its views and the tab's marker. */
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
    this.consoles.setTheme();
    this.board.setTheme();
    this.map.setTheme();
    if (current === this) setWindowSkin(s);
  }

  /** The skins were reloaded: wear the tab's skin again with its new values (a removed one falls back to the default
   *  and comes back with its folder). */
  refreshSkin() { this.skin = ""; this.setSkin(this.skinWanted); }

  /** The blurred picture of the skin under this page's cards, for the current window size. */
  refreshBackdrop() { applyBackdrop(this.root, this.skin); }

  /** Which frames the person sees now (the set's, while the tab is in front): only those load, are drawn and poll git. */
  private seen() {
    const sees = (k: FrameKind) => current === this && this.frames.has(k);
    this.files.setShown(sees("git"));
    this.map.setShown(sees("map"));
    this.result.setShown(sees("result"));
    if (sees("board")) this.board.wake();
  }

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
    this.seen();
    if (on) {
      requestAnimationFrame(() => { this.consoles.refit(true); this.chat.focus(); });
      api.setTitle(`${this.title} — ${this.info.project}`);
      api.tabShown(this.info.id);
    }
  }

  /** The tab came to the front: what was finished in it is seen, the video lies over its frame. */
  looked() {
    this.done = false;
    this.drawState();
    player.show(this.frames.has("youtube") ? this.video : null);
    this.coverVideo();
  }
  /** The console that is out covers the video too (the video's window lies over the page). */
  private coverVideo() {
    if (current !== this) return;
    player.cover(this.consoles.box());
    player.moved();
  }

  /** × or middle click: a red wave runs over the tab for 5 s, then it closes; a click on the tab meanwhile keeps it. With
   *  an AI at work it asks first. */
  private closeTimer = 0;
  async askClose() {
    if (this.closeTimer) { this.cancelClose(); return; }
    const busy = this.members.here().filter((m) => this.members.busy(m.id));
    if (busy.length && !(await confirmYesNo(whoLine(t("tab.closeBusyQ", { who: busy.map(fullName).join(", ") }), busy), ""))) return;
    if (this.closed || this.closeTimer) return;
    this.tabEl.classList.add("closing");
    this.tabEl.title = t("tab.closing");
    this.closeTimer = window.setTimeout(() => { this.closeTimer = 0; void this.close(); }, 5000);
  }

  private cancelClose() {
    clearTimeout(this.closeTimer);
    this.closeTimer = 0;
    this.tabEl.classList.remove("closing");
    this.describe(); // the tooltip back
  }

  /** The AIs' one word about what this tab is doing (set_tab_topic), shown after the name. */
  setTopic(word: string) {
    const w = word.replace(/\s+/g, " ").trim().slice(0, 24);
    this.topicEl.textContent = w;
    saveSoon();
    return w;
  }

  /** The tab's name as Focus gives it (its first message, an AI's duo_title). */
  setTitle(title: string) {
    if (!title || !this.nameEl.isConnected) return; // being renamed by hand
    this.info.title = title;
    this.setName(title);
    if (current === this) api.setTitle(`${this.title} — ${this.info.project}`);
    tabStrip.refresh();
    saveSoon();
  }

  async close() {
    clearTimeout(this.closeTimer);
    this.closed = true;
    if (this.chat.value.trim()) cachePut(draftKey(this.info.home), this.chat.value, 0); // the tab opened again has it
    this.reports?.dispose();
    this.files.stop();
    this.sock?.ws.close();
    this.map.dispose();
    this.asks.dispose();
    this.consoles.dispose();
    this.chat.dispose();
    this.result.dispose();
    this.board.dispose();
    this.root.remove();
    tabStrip.remove(this.tabEl);
    removeTab(this);
    await api.closeTab(this.info.id);
  }

  /** Card badges on this tab's map, e.g. "changed x2, proposed x1" (self-test). */
  cardStatus(): string {
    const counts = new Map<string, number>();
    for (const n of this.map.data.changes?.nodes ?? []) {
      if (n.kind !== "change") continue;
      const s = String(n.status ?? "changed");
      counts.set(s, (counts.get(s) ?? 0) + 1);
    }
    return [...counts].map(([k, v]) => `${k} x${v}`).join(", ") || "none";
  }

  /** Number of change cards on this tab's map (self-test). */
  changeCards(): number {
    return (this.map.data.changes?.nodes ?? []).filter((n) => n.kind === "change").length;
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
      if (save && input.value.trim()) api.duoSetTitle(this.info.id, input.value.trim());
      input.replaceWith(this.nameEl);
      this.tkEl.hidden = false;
      if (current === this) api.setTitle(`${this.title} — ${this.info.project}`);
      saveSoon();
    };
    input.addEventListener("keydown", (e) => { if (e.key === "Enter") done(true); if (e.key === "Escape") done(false); });
    input.addEventListener("blur", () => done(true));
  }

  private mark(what: "console" | "ws") {
    this.ready[what] = true;
    if (this.ready.sent || !this.ready.console || !this.ready.ws) return;
    this.ready.sent = true;
    api.signalReady(this.info.id);
  }

  // ---------- the tab's server ----------

  private send(msg: object) {
    const ws = this.sock?.ws;
    if (ws?.readyState === WebSocket.OPEN) ws.send(JSON.stringify(msg));
  }

  /** Connects to the server of the folder the tab looks at (nothing to do when it is connected so already). */
  private connect() {
    const i = this.info;
    if (!i.port || this.closed) return;
    // the map of a review follows the reviewed branch (its ref and base); a tab without a branch of its own has no work of
    // its own to show (main=1)
    const q = `tab=${encodeURIComponent(i.id)}&parent=${encodeURIComponent((i.review ? i.reviewBase : i.parent) ?? "")}` +
      `&branch=${encodeURIComponent((i.review ? i.reviewRef : i.branch) ?? "")}` + (i.review ? "&review=1" : i.branch ? "" : "&main=1") +
      `&doubt=${encodeURIComponent(t("review.markDoubt"))}&issue=${encodeURIComponent(t("review.markIssue"))}`;
    const url = `ws://127.0.0.1:${i.port}/ws?${q}`, old = this.sock;
    if (old && old.url === url && old.ws.readyState <= WebSocket.OPEN) return;
    const s: Socket = { ws: new WebSocket(url), url, port: i.port, open: 0 };
    this.sock = s;
    const retire = () => { if (old && !old.retired) { old.retired = true; if (!old.open) old.ws.close(); } };
    s.ws.onopen = () => {
      this.map.status("");
      this.mark("ws");
      retire();
    };
    s.ws.onclose = () => {
      retire(); // the new place's server did not answer: the old connection is of no use either
      if (this.closed || this.sock !== s) return;
      this.map.status(t("tab.disconnected"));
      setTimeout(() => { if (this.sock === s) this.connect(); }, 1000);
    };
    s.ws.onmessage = (ev) => {
      const msg = JSON.parse(ev.data);
      if (msg.type === "request") { this.request(s, msg); return; }
      if (this.sock === s) this.event(msg);
    };
  }

  /** Something the server tells by itself. */
  private event(msg: any) {
    if (msg.type === "graph" || msg.type === "changes") {
      this.by = String(msg.agent ?? "") || this.by;
      this.map.onData(msg.type, msg.graph, !!msg.replay);
      if (msg.type === "changes" && current !== this) this.tabEl.classList.add("fresh");
      if (msg.type === "changes") void this.files.refresh(); // edits arrive by hooks: the file list follows
    }
    // the server's git tick: is the folder still on this tab's branch? (a message for the branch it had before a move is old)
    if (msg.type === "folder" && msg.own === (this.info.branch ?? null) && !this.info.review)
      this.setElsewhere(typeof msg.branch === "string" ? msg.branch : undefined);
    if (msg.type === "commit-message") {
      this.files.offer(String(msg.text ?? ""));
      this.frames.open("git", String(msg.agent ?? "focus"));
      this.files.activate("staged", false);
      saveSoon();
    }
  }
  /** Whose diagram or map comes (the server may not say it). */
  private by = "focus";

  /** A request of the server: answered by the connection it came by, which stays open for that. */
  private request(s: Socket, msg: any) {
    const key = `${s.port}:${msg.id}`;
    if (this.taken.has(key)) return;
    this.taken.add(key);
    if (this.taken.size > 2000) this.taken.delete(this.taken.values().next().value!);
    s.open++;
    void Promise.resolve().then(() => this.act(msg, s)).catch((e) => `Focus failed: ${words(e)}`).then((text) => {
      if (s.ws.readyState === WebSocket.OPEN) s.ws.send(JSON.stringify({ type: "response", id: msg.id, text }));
      if (!--s.open && s.retired) s.ws.close();
    });
  }

  /** What an AI asked for; the answer for it. */
  private async act(msg: any, s: Socket): Promise<string> {
    const id = this.info.id, agent = String(msg.agent ?? ""), str = (v: unknown) => (v ? String(v) : undefined);
    const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : undefined);
    const list = (v: unknown) => (Array.isArray(v) ? v.map(String) : []);
    /** The answer of a move or a project's action; the person hears of an error too. */
    const told = (r: string | JumpAnswer) => {
      if (typeof r === "string") return r;
      if (r.error) void showError(r.error.message, r.error.details);
      return r.text;
    };
    switch (msg.action) {
      case "frames": return this.framesTool(msg, agent);
      case "youtube": return this.youtube(msg, agent);
      case "create_pr": return this.files.pr(msg.title ?? undefined, msg.description ?? undefined);
      case "focus_projects": return told(await api.focusProjects(id));
      case "add_project": return told(await api.addProjectAt(id, String(msg.path ?? "")));
      case "use_project": case "open_branch": {
        const was = this.info, wanted = String(msg.branch ?? "");
        const r = msg.action === "use_project"
          ? await api.useProject(id, String(msg.project ?? ""), str(msg.branch), msg.create === true, str(msg.base))
          : await api.openBranch(id, wanted, msg.create === true, str(msg.base), msg.jump === true);
        const other = typeof r === "object" && "activate" in r && r.activate ? pages.get(String(r.activate)) : undefined;
        if (other && other !== this) { if (current === this) activate(other); } // the person is in another tab: they stay there
        else if (wanted && this.info.branch && (this.info !== was || this.info.branch === wanted)) this.frames.open("git", agent);
        return told(r);
      }
      case "open_chat": return this.openChat(String(msg.message ?? ""), String(msg.title ?? ""), agent, msg.kind);
      case "send_to_tab": return this.sendTo(String(msg.tab ?? ""), String(msg.message ?? ""), agent);
      case "report_problem":
        return this.report(String(msg.text ?? ""), String(msg.summary ?? ""), String(msg.kind ?? ""), list(msg.images), Number(msg.pasted ?? 0));
      case "chat_post":
        return api.duoAgentPost(id, agent, String(msg.text ?? ""), num(msg.reply_to), list(msg.images), msg.quiet === true, msg.ask === true, msg.helper === true);
      case "chat_media": return api.duoMedia(id, agent, Number(msg.n), Number(msg.start) || 0, msg.helper === true);
      case "chat_news": return api.duoNews(id, agent);
      case "chat_history": return api.duoHistory(id, agent, num(msg.after), num(msg.last), msg.helper === true);
      case "result": {
        const { type: _t, id: _i, action: _a, op, agent: _g, ...args } = msg;
        const text = await api.duoResultTool(id, agent, String(op ?? ""), args);
        return op === "open" && (await api.duoResultState(id).catch(() => undefined))?.url ? text + this.bring("result", agent) : text;
      }
      case "board": {
        const { type: _t, id: _i, action: _a, op, agent: _g, ...args } = msg;
        const unseen = op !== "get" && op !== "shot" ? this.bring("board", agent) : ""; // it draws, or shows something to the person
        return (await this.board.tool(String(op ?? ""), args, agent)) + unseen;
      }
      case "duo_title": return api.duoTitle(id, String(msg.text ?? ""));
      case "duo_summary": return api.duoSummary(id, String(msg.text ?? ""));
      // the person's result frame goes with it for the tab's cover (when it is on the screen)
      case "duo_version": return api.duoVersion(id, agent, String(msg.message ?? ""), this.result.coverRect());
      case "set_topic": {
        const w = this.setTopic(String(msg.word ?? ""));
        return w ? `Shown on the tab after its name: "${w}".` : "The tab's topic is cleared.";
      }
      case "jump_here": return told(await api.jumpAsk(id).catch((e): JumpAnswer => {
        const error = { message: words(e) };
        return { text: `The jump cannot happen: ${error.message}`, error };
      }));
      case "review_branch": {
        const r = await api.reviewBranch(id, String(msg.branch ?? ""), str(msg.base));
        if (r.ref && r.title) {
          // The map of this tab now shows that branch: the server first, then the AI's answer (the server waits for the cards).
          this.moved({ ...this.info, review: true, reviewBranch: r.branch, reviewRef: r.ref, reviewBase: r.base, title: r.title });
          const unseen = this.bring("map", agent);
          if (s.ws.readyState === WebSocket.OPEN) s.ws.send(JSON.stringify({ type: "review", branch: r.ref, parent: r.base, title: r.title }));
          return told(r) + unseen;
        }
        return told(r);
      }
      case "review_verdict": {
        const v = this.info.review && this.info.reviewRef ? toVerdict(msg.verdict, this.info.reviewRef) : undefined;
        if (!this.info.review) return "review_verdict works only for a review: call review_branch first.";
        if (!this.info.reviewRef) return "Call review_branch first: the verdict belongs to the reviewed branch.";
        if (!v) return "The verdict was not understood: merge (true/false) is required.";
        this.verdict?.set(v);
        const unseen = this.bring("git", agent);
        saveSoon();
        return "The verdict card stands at the top of the tab's git panel. Now end your reply with the same verdict as short plain lines." + unseen;
      }
      default: return `Focus does not know the request "${msg.action}".`;
    }
  }

  /** The frames tool: a set chosen by an AI; the answer is what the page shows now. */
  private framesTool(msg: any, agent: string): string {
    const set = String(msg.set ?? "") as FrameSet;
    if (msg.op === "set") {
      if (!SET_IDS.includes(set)) return `No set "${set}". Sets: ${SET_IDS.join(", ")}.`;
      if (!this.frames.choose(set, agent, msg.agreed === true))
        return `${this.framesNow()} It stays: say in the chat what you would like to show and why, and when they agree call frames_set again with user_agreed=true.`;
    }
    return this.framesNow();
  }
  private framesNow(): string {
    const { set, frames, by, locked } = this.frames.info;
    const who = locked ? "the user themself" : by === "user" ? "the user" : by === "focus" ? "Focus" : this.members.name(by);
    return `On the page now: set "${set}" (${frames.join(", ") || "nothing beside the chat"}), chosen by ${who}.` +
      (SETS[set].git && !frames.includes("git") ? " Git has no place there: the tab is in no project yet." : "") +
      ` YouTube is ${this.frames.has("youtube") ? "open" : "folded"}.`;
  }
  /** A frame an AI has put something in comes onto the page. When the person's own set has no place for it, the AI hears so
   *  (once until the set changes): the words for its tool's answer. */
  private bring(k: FrameKind, agent: string): string {
    if (this.frames.open(k, agent) || this.unseen.has(agent + k)) return "";
    this.unseen.add(agent + k);
    return `\n\nThe ${k} is not on the user's page: they chose the set "${this.frames.info.set}" themself and it stays. If they should see it, propose it in the chat, then frames_set with user_agreed=true.`;
  }
  private readonly unseen = new Set<string>();

  private youtube(msg: any, agent: string): string {
    if (msg.op === "open") {
      const url = String(msg.url ?? "").trim();
      if (url && !parseYoutube(url)) return `Not a link to a YouTube video or playlist: ${url}`;
      this.frames.open("youtube", agent);
      if (url) player.open(url);
      return url ? `The video opens in the user's tab and plays: ${url}` : `The YouTube frame is open. ${player.describe()}`;
    }
    if (msg.op === "fold") { this.frames.video(false); return `The YouTube frame is folded into its bar. ${player.describe()}`; }
    if (msg.op === "pause") player.pause();
    if (msg.op === "play") player.play();
    return player.describe();
  }
}

// ---------- tab bar ----------

const pages = new Map<string, TabPage>();
// "tab-ready" can come before create-tab's answer (the project's server already runs, so the tab is ready at once):
// kept here until the tab's page exists, else the tab would wait in "starting" forever, never connected.
const earlyReady = new Map<string, TabInfo>();
let current: TabPage | undefined;

function activate(t: TabPage) {
  const prev = current;
  current = t;
  t.tabEl.classList.remove("fresh");
  // Another project's skin: a short cross-fade; same skin: instant as before.
  const fade = !!prev && prev !== t && pages.has(prev.info.id) && prev.skin !== t.skin;
  for (const p of pages.values()) p.show(p === t, fade && p === t, fade && p === prev);
  setWindowSkin(t.skin);
  t.looked();
  drawSwap();
}
/** The buttons of the shown tab's page: the sets of frames, and the chat to the other side. */
const setsBtn = document.getElementById("sets")!, swapBtn = document.getElementById("swap")!;
function drawSwap() {
  setsBtn.hidden = swapBtn.hidden = !current;
  if (current) swapBtn.title = t(current.frames.chatLeft ? "frames.chatRight" : "frames.chatLeft");
}
setsMenu(setsBtn, () => current?.frames);
swapBtn.addEventListener("click", () => current?.frames.swap());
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
// Caught before the consoles and text fields; Ctrl+arrows stay theirs (a word left / right in the text being typed).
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
// A tab's skin was changed: it follows at once.
onTabSkins((map) => { for (const [id, s] of Object.entries(map)) pages.get(id)?.setSkin(s); });
// A user skin changed on disk: reload the skins and wear them again, no restart.
api.onSkinsChanged((list) => void initSkins(list).then(() => {
  for (const p of pages.values()) p.refreshSkin();
  setWindowSkin(current?.skin ?? DEFAULT_SKIN);
}));

function removeTab(t: TabPage) {
  pages.delete(t.info.id);
  if (current === t) {
    const next = [...pages.values()].pop();
    if (next) activate(next); else { current = undefined; drawSwap(); setWindowSkin(DEFAULT_SKIN); player.show(null); player.cover(undefined); }
  }
  void showEmpty();
  dropCaches();
  saveSoon();
}
/** The cache keeps only what belongs to a tab of the window (or to one that did not open this time). */
function dropCaches() { if (!restoring) cacheKeep(new Set([...pages.keys(), ...unopened.map((s) => s.key)])); }

/** background: open_chat, or the last run's tabs - an error is returned, not shown; keep: the shown tab stays in front. */
async function openTab(opts: CreateOpts, restore?: Partial<SavedTab>, background = false, keep = background): Promise<TabPage | string | undefined> {
  const info = await api.createTab(opts);
  if (!info) return undefined;
  if ("error" in info && info.error || !("id" in info)) {
    const why = String((info as { error?: string }).error ?? "?");
    if (background) return why;
    void showError(why);
    return undefined;
  }
  const t = new TabPage(info as TabInfo);
  const draft = restore ? undefined : cacheTake(draftKey(t.info.home));
  if (restore) t.restore(restore); else if (typeof draft === "string") t.restore({ draft });
  if (restore?.right) tabStrip.setRight(t.tabEl);
  pages.set(t.info.id, t);
  if (!keep || (!current && !restoring)) activate(t);
  else if (!restoring) t.tabEl.classList.add("fresh");
  t.start();
  const early = earlyReady.get(t.info.id);
  if (early) { earlyReady.delete(t.info.id); t.tabReady(early); }
  void showEmpty();
  saveSoon();
  return t;
}

// ---------- window state (tabs, drafts) ----------

/** YouTube: one player for the window (src/window/youtube.ts); its link, title and recent list are kept. */
const player = new MiniPlayer();
player.onChange = () => saveSoon();
/** The consoles' text size: one for all tabs, kept between runs. */
const TERM_FONT_DEFAULT = 15;
let termFont = TERM_FONT_DEFAULT;
function setTermFont(px: number, save = true) {
  termFont = Math.min(32, Math.max(9, Math.round(px)));
  for (const p of pages.values()) p.consoles.setFont(termFont);
  if (save) saveSoon();
}
const font: FontControl = { get: () => termFont, set: (px) => setTermFont(px), reset: () => setTermFont(TERM_FONT_DEFAULT) };
let limits: AllLimits = {};
let saveTimer: number | undefined;
/** The last run's tabs are still coming back: the list is not whole, nothing is saved meanwhile. */
let restoring = true;
/** Tabs of the last run that did not open: they stay in the list for the next start, until their folder has a tab. */
let unopened: SavedTab[] = [];

function uiState(): UiState {
  const list = barOrder();
  unopened = unopened.filter((s) => !s.home || !list.some((p) => samePath(p.info.home, s.home!)));
  return { termFont, yt: player.state, active: current ? list.indexOf(current) : 0, tabs: [...list.map((p) => p.saved()), ...unopened] };
}

function saveSoon() {
  clearTimeout(saveTimer);
  if (!restoring) saveTimer = window.setTimeout(() => api.saveState(uiState()), 400);
}
const saveNow = () => { if (!restoring) api.saveStateSync(uiState()); };
window.addEventListener("beforeunload", saveNow);

// Settings window (⚙ in the tab bar).
document.getElementById("settings")!.addEventListener("click", () => openSettings(api));
(window as any).__focusSettings = () => openSettings(api);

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
    window.dispatchEvent(new CustomEvent("focus-update", { detail: s })); // Settings -> Updates follows too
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
    window.dispatchEvent(new CustomEvent("focus-update-installing"));
    // Two frames and a pause: the dimmed button reaches the screen before anything synchronous runs.
    requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(async () => {
      saveNow();
      const r = await api.updateInstall();
      if (r === "ok") return;
      installing = false;
      go.disabled = false;
      strip.classList.remove("installing");
      show(last); // "changed": the new version (or none) is shown, the next click is awaited
      if (r === "changed") window.dispatchEvent(new CustomEvent("focus-update-install-back"));
      else { txt.textContent = t("upd.installFailed"); window.dispatchEvent(new CustomEvent("focus-update-install-failed")); }
    }, 150)));
  };
  go.addEventListener("click", install);
  window.addEventListener("focus-update-install", install);
  api.onUpdateStatus(show);
}

// ---------- empty screen: no tabs ----------

async function showEmpty() {
  const box = document.getElementById("empty")!;
  const none = pages.size === 0;
  box.hidden = !none;
  if (!none) return;
  const list = document.getElementById("recent")!;
  list.innerHTML = "";
  const recent = await api.getRecent();
  for (const p of recent) {
    const b = el("button", "", p);
    b.title = t("empty.openFolder", { path: p });
    b.addEventListener("click", () => void openTab({ project: p }));
    list.appendChild(b);
  }
  document.getElementById("recent-title")!.hidden = recent.length === 0;
}
document.getElementById("open-project")!.addEventListener("click", () => void projectTab());

api.onTabMoved((info) => pages.get(info.id)?.moved(info));
// A background fetch or an AI's git moved refs: panels of that repository's tabs re-read git (hidden ones too).
api.onPanelsRefresh((ids) => { for (const id of ids) void pages.get(id)?.files.refresh(); });
api.onTabReady((info) => { const p = pages.get(info.id); if (p) p.tabReady(info); else earlyReady.set(info.id, info); });
api.onTabStatus((id, text) => pages.get(id)?.map.status(text));
api.onTabJump((id, state, error) => {
  const p = pages.get(id);
  if (p) p.jumpState(state, error);
  else if (error) void showError(error.message, error.details); // the tab is gone: the reason still reaches the person
});
api.onTabAside((id, a) => pages.get(id)?.setAside(a));
/** The accounts' limits: one snapshot for the app. */
function gotLimits(l: AllLimits | null) {
  limits = l ?? {};
  for (const p of pages.values()) p.members.setLimits(limits);
}
api.onLimits((l) => gotLimits(l));
void api.limitsGet().then((l) => gotLimits(l));
// the AIs, their consoles, the chat, the result
api.onMembers((id, list) => pages.get(id)?.setMembers(list));
api.onMemberState((id, mid, st) => pages.get(id)?.setMember(mid, st));
api.onMemberData((id, mid, d) => pages.get(id)?.memberData(mid, d));
api.onMemberExit((id, mid, code) => pages.get(id)?.memberExit(mid, code));
api.onMemberReset((id, mid) => pages.get(id)?.memberReset(mid));
api.onDuoMsg((id, m) => pages.get(id)?.message(m));
api.onDuoResult((id, info) => pages.get(id)?.result.show(info));
api.onDuoResultReload((id, files) => pages.get(id)?.result.reload(false, files));
api.onDuoTitle((id, title) => pages.get(id)?.setTitle(title));
api.onDuoPaused((id, p) => pages.get(id)?.members.setPaused(p));
api.onDuoAuto((id, a) => pages.get(id)?.members.setHolds(a));

/** Header summary: a yellow chip "1 waiting" (click - the next tab that waits for you), grey "2 working"; empty when idle. */
const stateSum = document.createElement("div");
stateSum.id = "claude-sum";
document.getElementById("tabbar")!.insertBefore(stateSum, document.getElementById("update"));
const waitChip = document.createElement("button");
waitChip.className = "cs-wait";
waitChip.title = t("cl.goWait");
waitChip.addEventListener("click", () => {
  const all = [...pages.values()], waiting = all.filter((p) => p.state() === "wait");
  if (!waiting.length) return;
  // the next waiting tab after the current one (in tab order), so repeated clicks walk through all of them
  const from = current ? all.indexOf(current) : -1;
  const next = waiting.find((p) => all.indexOf(p) > from) ?? waiting[0];
  if (next !== current) activate(next);
});
const busySum = document.createElement("span");
function stateSummary() {
  const all = [...pages.values()];
  const busy = all.filter((p) => p.state() === "busy").length, wait = all.filter((p) => p.state() === "wait").length;
  waitChip.textContent = wait ? t("cl.sumWait", { n: wait }) : "";
  busySum.textContent = busy ? t("cl.sumBusy", { n: busy }) : "";
  stateSum.replaceChildren(...(wait ? [waitChip] : []), ...(busy ? [busySum] : []));
}
// ---------- "+": whom to settle in a new tab, a project or a branch, an earlier tab ----------

/** A new tab in a project, on a branch, as a review, or an earlier tab - chosen in the projects window. */
async function projectTab(onlyEarlier = false) {
  const pick = await chooseBranch(api, onlyEarlier ? undefined : current?.info.repo, false, onlyEarlier);
  if (pick?.home) openHome(pick.home);
  else if (pick?.repo) await openTab({ repo: pick.repo, branch: pick.branch, newBranch: pick.newBranch, review: pick.review || undefined });
}
/** An earlier tab by its folder: gone to when open, else opened again (its chat, board, frames and AIs come back). */
function openHome(home: string) {
  const open = [...pages.values()].find((p) => samePath(p.info.home, home));
  if (open) activate(open); else void openTab({ home });
}
/** The actions of a tab's folder from a tab's own menu and the "+" list: the same as in the projects window. */
const tabHost: DuoProjectHost = { open: (p) => openHome(p.dir), changed: () => { /* the list is read anew the next time it opens */ } };
const EARLIER = 6; // rows of earlier tabs in the menu
const plusBtn = document.getElementById("plus")!;
plusBtn.addEventListener("click", () => {
  const r = plusBtn.getBoundingClientRect();
  popup(r.left, r.bottom + 4, (close) => {
    const box = el("div"), kind = (k: MemberKind) => () => void openTab({ kind: k });
    const list = el("div", "plus-earlier");
    list.append(el("div", "head", t("menu.earlier")));
    const row = (title: string, note: string, go: () => void, menu?: (x: number, y: number) => void) => {
      const b = el("button");
      b.append(el("span", "ds-title", title), ...(note ? [el("span", "ds-note", note)] : []));
      b.title = title;
      b.addEventListener("click", () => { close(); go(); });
      if (menu) b.addEventListener("contextmenu", (e) => { e.preventDefault(); close(); menu(e.clientX, e.clientY); });
      list.append(b);
    };
    box.append(menuRows([
      { kind: "claude", text: t("menu.claude"), tip: t("menu.claudeTip"), run: kind("claude") },
      { kind: "codex", text: t("menu.codex"), tip: t("menu.codexTip"), run: kind("codex") },
      { text: t("menu.projects"), tip: t("menu.projectsTip"), run: () => void projectTab() },
    ], close), list);
    void api.duoProjects().catch(() => [] as DuoProject[]).then((all) => {
      if (!box.isConnected) return;
      for (const p of [...all].sort((a, b) => b.at - a.at).slice(0, EARLIER)) {
        const open = [...pages.values()].some((x) => samePath(x.info.home, p.dir));
        row(p.title, open ? t("menu.duoOpen") : fmtWhen(p.at), () => openHome(p.dir), (x, y) => duoProjectMenu(api, { ...p, open }, x, y, tabHost));
      }
      if (all.length > EARLIER) row(t("menu.duoAll"), "", () => void projectTab(true));
      row(t("duo.import"), "", () => void importDuo(api, tabHost)); // a tab exported on another computer
    });
    return box;
  }, "plus-menu");
});

// Self-test hooks (--screenshot).
api.onSelftest((what, arg) => {
  if (what === "new-tab") void openTab(current?.info.repo ? { repo: current.info.repo } : {});
  if (what === "activate" && arg) { const t = pages.get(arg); if (t) activate(t); }
});
(window as any).__focusSelect = (id: string) => { current?.frames.open("map", "focus"); return current?.map.selectForTest(id); };
(window as any).__focusProjects = () => void chooseBranch(api);
(window as any).__focusCards = (id: string) => pages.get(id)?.changeCards() ?? -1;
/** Opens a frame on the active tab (the panel tool without an AI). */
(window as any).__focusPanel = (kind: FrameKind) => current?.frames.open(kind, "focus");
(window as any).__focusSet = (set: FrameSet, by = "focus") => current?.frames.choose(set, by);
api.onSelftestInput((m) => void pages.get(m.tab)?.chat.fillAndSend(m.text, m.image));
// Never navigate the window to a dropped file.
document.addEventListener("dragover", (e) => e.preventDefault());
document.addEventListener("drop", (e) => e.preventDefault());

// Self-test: the YouTube player (open a link, read its state).
(window as any).__focusYt = { open: (u: string) => player.open(u), probe: () => player.probe() };
(window as any).__focusCardStatus = (id: string) => pages.get(id)?.cardStatus() ?? "";
// Self-test: wear a skin on the active tab; contrast of the main texts of the active page.
(window as any).__focusSkin = (id: string) => {
  if (!current || !skinList().some((s) => s.id === id)) return false;
  current.setSkin(id);
  setWindowSkin(current.skin);
  return true;
};
(window as any).__focusContrast = () => contrastReport(document, [
  ["tab", ".tab.on .name"], ["gitTitle", ".page.on .gp-title"], ["gitFile", ".page.on .gp .files-name"], ["gitDir", ".page.on .gp .files-dir"],
  ["gitHead", ".page.on .files-head span"], ["member", ".page.on .mem-cell .mem-name"], ["limits", ".page.on .mem-limits .lim"],
  ["input", ".page.on .duo-input"], ["sendBtn", ".page.on .duo-send"], ["msgUser", ".page.on .from-user .duo-text"], ["msgAi", ".page.on .from-ai .duo-text"],
  ["viewBtn", ".page.on .views button.on"], ["status", ".page.on .status"], ["selection", ".page.on .selection"], ["mapTitle", ".page.on .lcm-title"], ["mapSub", ".page.on .lcm-sub"],
]);

// Start-up: restore the saved tabs, or open the folder from --project, or a new tab.
const start = await api.startup();
if (start.state) {
  player.restore(start.state.yt);
  if (start.state.termFont) setTermFont(start.state.termFont, false);
  api.mark("restoring tabs");
  // only the tab that was in front is shown: the others load what the person sees when they come to them
  const lost: string[] = [], front = start.state.tabs[start.state.active ?? 0]?.key;
  for (const s of start.state.tabs) {
    const r = await openTab({ restored: true, key: s.key }, s, true, !!current || s.key !== front).catch(words);
    if (typeof r === "string") { lost.push(`${s.title ?? s.key}: ${r}`); unopened.push(s); }
  }
  const act = current ?? [...pages.values()][0];
  if (act && act !== current) activate(act);
  if (lost.length) void showError(t("tab.notRestored"), lost.join("\n"));
}
restoring = false;
dropCaches();
saveSoon();
if (!pages.size) await openTab(start.project ? { project: start.project } : {});
await showEmpty();
api.mark("all tabs created");
requestAnimationFrame(() => requestAnimationFrame(() => api.mark("first frame with tabs")));

export {};
