// A tab: its page (the chat with its AIs on one half, the frames the AIs open on the other) and its card in the tab bar.
// It owns the parts and passes the news between them; its server and the AIs' requests are in tabServer.ts and
// tabRequests.ts.
import type { BranchWay, ChatMsg, JumpError, SavedTab } from "../bridge.js";
import type { FlowShot } from "../flowTypes.js";
import type { FrameKind, MemberInfo, MemberState, TabInfo } from "../tabTypes.js";
import { Alarms } from "./alarms.js";
import { AsideBar } from "./asideBar.js";
import { WayBar } from "./wayBar.js";
import { Asks } from "./asks.js";
import { api, cfg, setWindowSkin, tabStrip } from "./boot.js";
import { cacheGet, cachePut } from "./cache.js";
import { ChatPane } from "./chatPane.js";
import { Consoles } from "./consoles.js";
import { Consults } from "./consults.js";
import { BoardFrame } from "./boardFrame.js";
import { earlierTabMenu, type EarlierTab } from "./earlierTabs.js";
import type { ExportPage } from "./exportWindow.js";
import { ResultFrame } from "./resultFrame.js";
import { confirmYesNo, showError } from "./confirmDialogs.js";
import { FilesPanel } from "./filesPanel.js";
import { FlowFrame } from "./flow/flowFrame.js";
import { Frames } from "./frames.js";
import { h, samePath, words } from "./helpers.js";
import { t } from "./i18n.js";
import { whoLine } from "./llmIcons.js";
import { addLoader } from "./loading.js";
import { MapFrame, type AnyGraph } from "./mapFrame.js";
import { setMarkHost } from "./marking.js";
import { Members, fullName } from "./members.js";
import { tabHost } from "./plusMenu.js";
import { VerdictCard, toVerdict } from "./reviewVerdict.js";
import { DEFAULT_SKIN, applyBackdrop, resolveSkin, skinAccent, skinMenuAt, tabSkinsChanged, wear } from "./skins.js";
import { stateSummary } from "./stateSummary.js";
import { limits } from "./tabEvents.js";
import { TabRequests } from "./tabRequests.js";
import { TabServer } from "./tabServer.js";
import { activate, current, drawSwap, removeTab } from "./tabs.js";
import { font, player, saveSoon } from "./windowState.js";

/** Where a closed tab's unsent message is kept. */
export const draftKey = (home: string) => `draft.${home.toLowerCase()}`;
/** The programs' question whether to trust a folder, not any talk with the word in it. */
/** The signs of an export's end on the tab's card. */
const MOVED = { ok: "✓", err: "!" };
const TRUST_ASK = /\b(do you|one you|I) trust\b|\btrust (the|this) (files|contents|folder|directory|project)\b/i;

export class TabPage {
  readonly root = h("div", "page");
  readonly tabEl = h("div", "tab");
  private readonly nameEl = h("span", "name");
  /** The ticket number at the name's start (ABC-123 and what is before it): it never gives way, the rest of the name does. */
  private readonly tkEl = h("span", "tk");
  readonly topicEl = h("span", "topic");
  /** Above the chat: the branch tab's folder is on another branch (switched outside Focus). */
  private readonly elsewhereEl = h("div", "elsewhere-bar");
  /** That other branch as the server's git tick saw it ("HEAD" = detached); undefined = the folder is on the tab's branch. */
  private elsewhere?: string;
  /** Above the chat: what a jump set aside in git stash (Take / Discard). */
  readonly asideBar = new AsideBar(this);
  /** Over the top of the chat: a branch on its way. */
  private readonly wayBar: WayBar;
  /** The connection to the tab's server and what the AIs ask for by it. */
  private readonly server = new TabServer(this);
  readonly requests = new TabRequests(this);
  closed = false;
  private ready = { console: false, ws: false, sent: false };
  /** The AIs' state icon on the tab label: working / waiting for you / finished. */
  readonly stateEl = h("span", "cl");
  /** How far its export is: the card fills, the percents stand where the cross is (which comes under the mouse). */
  private readonly movedEl = h("span", "moved");
  /** Its page for its export (exportWindow.ts). */
  readonly exporting: ExportPage = {
    root: this.root,
    hold: (on) => { this.frames.root.inert = on; this.coverVideo(); if (!on && current === this) this.chat.focus(); },
    mark: (what) => {
      const seen = typeof what === "string" && current === this && document.hasFocus();
      const said = what === undefined || seen ? "" : typeof what === "number" ? `${what}%` : MOVED[what];
      if (said) this.tabEl.dataset.moved = this.movedEl.dataset.moved = said; else delete this.tabEl.dataset.moved;
      this.tabEl.style.setProperty("--moved", String(typeof what === "number" ? what / 100 : 1));
      this.tabEl.classList.toggle("moved-err", what === "err" && !seen);
      if (typeof what !== "number") tabStrip.refresh(); // (the list of the tabs without room tells of its end)
    },
    busy: () => this.atWork().length > 0,
  };
  /** An AI finished while the tab was not looked at. */
  private done = false;
  private called = ""; // the AI that has called the person here, until they come
  /** Loading rings of the parts until each is up: git panel, map. */
  private loaded = { files: () => {}, map: () => {} };
  readonly members: Members;
  readonly alarms: Alarms;
  /** What its AIs asked the experts. */
  readonly consults: Consults;
  readonly consoles: Consoles;
  private readonly asks: Asks;
  readonly chat: ChatPane;
  readonly frames: Frames;
  readonly map: MapFrame;
  readonly files: FilesPanel;
  readonly board: BoardFrame;
  readonly result: ResultFrame;
  readonly flow: FlowFrame;
  /** The YouTube frame of this tab (the video itself is one for the window). */
  readonly video: HTMLElement;
  /** A review's verdict above the git panel's parts (review_verdict). */
  verdict?: VerdictCard;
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
    wear(this.root, this.skin);
    wear(this.tabEl, this.skin); // the tab's own card in the bar wears its skin too (the bar wears the active one)
    this.tabEl.style.setProperty("--tab-accent", skinAccent(this.skin));

    // the AIs: their list above the chat, their consoles at the chat's edge, their questions as cards in the chat
    this.members = new Members(id, api);
    this.alarms = new Alarms(id, api, this.members);
    this.members.root.append(this.alarms.bell);
    this.consults = new Consults(id, this.root, this.members);
    this.consoles = new Consoles(id, this.root, api, font);
    this.flow = new FlowFrame(id, info.home, this.root, api);
    const all = () => this.everyone();
    this.asks = new Asks(id, api, {
      get list() { return all(); }, here: () => all().filter((m) => !m.gone), get: (mid) => all().find((m) => m.id === mid),
      state: (mid) => this.members.state(mid) ?? this.flow.state(mid), name: (mid) => this.nameOf(mid),
    }, (mid) => this.consoles.screen(mid), (mid) => this.consoles.open(mid));
    this.board = new BoardFrame(id, api);
    this.result = new ResultFrame(id, this.root, api);
    setMarkHost(this.root, { id, api, desks: () => this.flow.desks() });
    this.wayBar = new WayBar(id, { stop: (key) => api.wayStop(id, key), cancel: () => api.wayCancel(id) });
    const over = h("div", "way-over");
    over.append(this.wayBar.root);
    this.chat = new ChatPane(id, this.root, api, this.members, this.asks, this.alarms, this.board, [this.members.root, this.elsewhereEl, this.asideBar.root, over]);
    this.wireAis();

    // the frames
    this.map = new MapFrame(id, this.root, api, cfg.views, (text) => this.chat.insert(text));
    this.files = new FilesPanel(id, api);
    this.video = player.frame();
    this.frames = new Frames(this.chat.root, this.consoles.root,
      { map: this.map.root, git: this.files.root, youtube: this.video, board: this.board.root, result: this.result.root, workflow: this.flow.root },
      (layout) => api.tabSetLayout(id, layout));
    this.wireFrames();
    this.root.append(this.frames.root);
    document.getElementById("pages")!.appendChild(this.root);
    applyBackdrop(this.root, this.skin); // the blurred picture under the cards (made once per skin and window size)
    this.takeDrops();
    this.buildTab();
    this.showCached();
    this.setMembers(info.members);
    this.place();
    void api.tabLayout(id).catch(() => undefined).then((l) => {
      this.frames.apply(l);
      if (this.frames.consoleWidth) this.consoles.setWidth(this.frames.consoleWidth);
      this.chat.inputHeight = this.frames.inputHeight;
    });
    void api.memberStates(id).catch(() => ({})).then((all) => { for (const [mid, st] of Object.entries(all ?? {})) this.setMember(mid, st); });
  }

  /** The AIs' list, consoles, questions and chat work together. */
  private wireAis() {
    this.flow.onConsole = (mid) => this.consoles.toggle(mid);
    this.flow.question = (mid) => (this.asks.waiting(mid) ? this.asks.question(mid) ?? "" : undefined);
    this.flow.onChange = (fresh) => {
      this.drawState();
      this.members.setFlow(this.flow.accounts);
      if (!fresh) return;
      this.frames.open("workflow", "focus"); // the answer is given there
      this.callAttention(t("flow.waitNotify", { name: fresh.name, title: this.title }), fresh.what);
    };
    this.root.addEventListener("show-result", () => this.frames.open("result", "user")); // files of the workflow opened there by a click
    this.chat.flowAis = () => this.flow.workers;
    this.members.waits = (mid) => this.asks.waiting(mid);
    this.members.asked = (mid) => this.chat.asking().includes(mid);
    this.members.question = (mid) => this.asks.question(mid) ?? this.chat.question(mid);
    this.members.onAddress = (m) => this.chat.address(m);
    this.members.onConsole = (mid) => this.consoles.toggle(mid);
    this.members.onChange = () => { this.chat.drawTyping(); this.drawState(); };
    this.members.setLimits(limits);
    this.members.advice = (mid) => this.consults.waits(mid)?.expert.name;
    this.members.advised = (mid) => this.consults.has(mid);
    this.members.onAdvice = (mid) => this.consults.openOf(mid);
    this.consults.onChange = () => { this.members.redraw(); this.flow.consultsChanged(); this.drawState(); };
    this.flow.experts.talks = this.consults;
    this.chat.onConsult = (no) => this.consults.open(no);
    this.alarms.onChange = () => this.chat.alarmsChanged();
    this.alarms.onClosed = () => { if (current === this) this.chat.focus(); };
    this.consoles.onChange = (mid) => { this.frames.setConsole(!!mid, this.consoles.width); this.members.setOpen(mid); this.flow.setConsole(mid); if (!mid && current === this) this.chat.focus(); };
    this.consoles.onScreen = (mid) => { this.asks.scanSoon(mid); if (this.members.get(mid)) this.members.alive(mid); };
    // a question about trust at an AI's start that did not become a card is answered in its console; the keyboard stays
    // where the person types
    this.consoles.onTrust = (mid) => window.setTimeout(() => {
      if (!this.closed && !this.asks.waiting(mid) && TRUST_ASK.test(this.consoles.screen(mid).join(" ").replace(/\s+/g, " "))) this.consoles.open(mid, false);
    }, 1500);
    this.asks.onDraw = () => { this.chat.drawTyping(); this.members.redraw(); };
    this.asks.onWait = (_who, fresh) => { this.drawState(); this.flow.tellAsks(); if (fresh) this.needsPerson(fresh.mid, fresh.text); };
    this.asks.onWords = (mid, text) => this.chat.insert(`${this.nameOf(mid)}, ${text}`); // back to the person, to send
    this.chat.onChange = saveSoon;
    this.chat.onAsked = (m) => { this.drawState(); this.members.redraw(); if (m) this.needsPerson(m.from, m.text); };
    // a command goes to that AI's console, and the console comes out: many of them show something there
    this.chat.onCommand = (mid, text) => { this.members.command(mid, text); this.consoles.open(mid); };
    this.chat.onBoard = () => this.frames.open("board", "user");
    this.board.onRef = (items) => this.chat.insertRef(items);
  }

  private wireFrames() {
    this.map.onSelect = (node) => this.server.send({ type: "select", nodes: [node] });
    this.map.onDiagram = () => this.frames.open("map", this.server.by);
    this.files.onChange = saveSoon;
    this.files.onShow = () => this.loaded.files();
    this.files.onJump = () => void this.jump();
    this.files.onReveal = (file, section, range) => { if (this.frames.has("map")) void this.map.reveal(file, section, range); };
    this.frames.onShown = (k, on) => {
      if (k !== "youtube") this.seen();
      else if (current === this) player.show(on ? this.video : null);
    };
    this.frames.setProject(!!this.info.repo);
    this.frames.onChange = (now) => { api.tabFrames(this.info.id, now); drawSwap(); };
    this.frames.onMoved = () => this.coverVideo();
    this.chat.onHeight = (px) => { this.frames.inputHeight = px; };
    this.consoles.onMoved = () => this.coverVideo();
    this.consoles.onSize = () => this.frames.setConsole(!!this.consoles.current, this.consoles.width);
    this.consoles.onWidth = () => { this.frames.consoleWidth = this.consoles.width; };
    this.loaded.files = addLoader(this.files.root, t("load.git"));
    this.loaded.map = addLoader(this.map.host, t("load.view"));
    this.map.loaded = () => this.loaded.map();
  }

  /** Files dropped anywhere on the tab go to the chat's input. */
  private takeDrops() {
    this.root.addEventListener("dragover", (e) => e.preventDefault());
    this.root.addEventListener("drop", (e) => {
      e.preventDefault();
      const files = Array.from(e.dataTransfer?.files ?? []);
      if (files.length) void this.chat.addFiles(files).then(() => this.chat.focus());
    });
  }

  /** Tab header: name (double click renames), the AIs' one-word topic (set_tab_topic), close cross on the right. */
  private buildTab() {
    this.setName(this.info.title);
    this.describe();
    const x = h("button", "close");
    x.setAttribute("aria-label", t("tab.close"));
    x.innerHTML = '<svg viewBox="0 0 10 10" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"><path d="M1.8 1.8l6.4 6.4M8.2 1.8 1.8 8.2"/></svg>';
    // marks: .mark = this tab's kind (worktree / review / starting), .new = new changes; drawn by CSS from the tab's classes
    const light = ["say", "say line"].map((c) => { const s = h("span", c); s.append(h("i")); return s; }); // drawn by CSS while an AI has something to say
    this.tabEl.append(...light, this.stateEl, h("span", "mark"), this.tkEl, this.nameEl, h("span", "new"), this.topicEl, x, h("i", "moved-fill"), this.movedEl);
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
  }

  /** Last known map and git panel from the previous run: shown at once, replaced when the server answers. */
  private showCached() {
    const map = cacheGet(`map.${this.info.id}`);
    if (map) this.map.data.changes = map as AnyGraph;
    const files = cacheGet(`files.${this.info.id}`);
    if (files) this.files.show(files as any);
  }

  // ---------- the AIs ----------

  /** The AIs of the chat and those of the workflow's run: their consoles and questions are kept alike. */
  private everyone(): MemberInfo[] { return [...this.members.list, ...this.flow.workers]; }
  private nameOf(mid: string) { const m = this.everyone().find((x) => x.id === mid); return m ? fullName(m) + (m.home ? ` (${m.home})` : "") : mid; }

  /** The tab's workflow as main has it now; front: an AI opened it or started its run. */
  setFlow(shot: FlowShot | undefined, front: boolean) {
    this.flow.set(shot);
    this.asks.left();
    if (this.started) this.consoles.sync(this.everyone(), true);
    if (front) this.frames.open("workflow", "focus");
  }
  setMembers(list: MemberInfo[]) {
    this.info.members = list;
    this.members.set(list);
    this.alarms.membersChanged();
    this.board.setMembers(list);
    this.asks.left();
    if (this.started) this.consoles.sync(this.everyone(), true);
  }
  setMember(mid: string, st: MemberState) {
    if (/^w\d/.test(mid)) { this.flow.setState(mid, st); this.asks.scan(mid); this.flow.tellAsks(); return; } // of the workflow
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
    if (this.called || this.waiting().length || this.flow.waits.length) return "wait";
    if (this.flow.busy || this.members.here().some((m) => this.members.busy(m.id)) || this.consults.going) return "busy";
    return this.done ? "done" : "";
  }
  private waiting(): string[] {
    const asking = this.chat.asking();
    return this.everyone().filter((m) => !m.gone).map((m) => m.id).filter((mid) => this.asks.waiting(mid) || asking.includes(mid));
  }
  private drawState() {
    const state = this.state();
    this.stateEl.className = "cl" + (state ? " cl-" + state : "");
    if (state) this.tabEl.dataset.cl = state; else delete this.tabEl.dataset.cl; // the tab's lower bar takes the state color
    this.stateEl.title = state === "wait"
      ? [...(this.called ? [t("chat.callsYou", { who: this.members.name(this.called) })] : []),
        ...this.flow.waits.map((square) => t("flow.waitsAt", { square })), ...this.waiting().map((mid) => t("chat.waitsYou", { who: this.nameOf(mid) }))].join("\n")
      : state ? [t("cl." + state), ...(state === "busy" ? this.members.here().flatMap((m) => { const c = this.consults.waits(m.id); return c ? [t("cl.advice", { who: fullName(m), expert: c.expert.name })] : []; }) : [])].join("\n") : "";
    stateSummary();
  }
  /** An AI cannot go on without the person: the video pauses; with the window not in focus a system notification. */
  private needsPerson(mid: string, text: string) { this.callAttention(t("chat.waitNotify", { who: this.nameOf(mid), title: this.title }), text); }
  private callAttention(title: string, text: string) {
    player.pause();
    if (!document.hasFocus()) api.notify(this.info.id, title, text, false);
  }
  /** call_user: an AI calls the person, at their word. The chat keeps the line; unless they look at this very tab, it is
   *  marked until they come and a notification stays on the screen. */
  async callPerson(mid: string, text: string, request: string): Promise<string> {
    if (this.called) return "The user has been called to this tab already and has not come yet: they are not called twice.";
    const why = await api.callLine(this.info.id, mid, text, request);
    if (why) return why;
    if (current === this && document.hasFocus()) return "The user is looking at this tab: the call is a line in the chat, no notification was needed.";
    this.called = mid;
    this.drawState();
    player.pause();
    api.notify(this.info.id, t("chat.callNotify", { who: this.members.name(mid), title: this.title }), text, true);
    return "The user is called: a notification with your words is on their screen, the tab is marked until they come. Once is enough.";
  }
  /** The person is at the window with this tab in front: the call is answered. */
  came() {
    if (!this.called || !document.hasFocus()) return;
    this.called = "";
    api.notifySeen(this.info.id);
    this.drawState();
  }

  message(m: ChatMsg) { this.chat.message(m); this.drawState(); }

  // ---------- the tab's life ----------

  private started = false;
  start() {
    this.started = true;
    this.consoles.sync(this.everyone(), true); // main starts their programs once the tab is ready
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
    this.server.connect();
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
    this.server.connect();
    saveSoon();
  }

  get title() { return (this.tkEl.textContent ?? "") + (this.nameEl.textContent ?? ""); }
  /** The tab's name: a ticket number in it (ABC-123) stands apart and is never cut; the rest shortens with "…". */
  setName(text: string) {
    const m = /\b[A-Z][A-Z0-9]{1,9}-\d+/.exec(text), cut = m ? m.index + m[0].length : 0;
    this.tkEl.textContent = text.slice(0, cut);
    this.nameEl.textContent = text.slice(cut);
  }

  /** The name with its topic word, as the tab shows them: messages from this tab are headed with it. */
  get label() { const w = this.topicEl.textContent; return w ? `${this.title} · ${w}` : this.title; }

  private describe() {
    const i = this.info;
    this.tabEl.classList.toggle("review", i.review);
    this.tabEl.title = i.review ? t(i.reviewBranch ? "review.tipOf" : "review.tip", { branch: i.reviewBranch ?? "", path: i.project })
      : i.branch ? t(i.thin ? "tab.tipThin" : "tab.tipMain", { branch: i.branch, path: i.project })
      : i.repo ? t("tab.tipProject", { path: i.project }) : t("tab.tipHome", { path: i.home });
    if (this.elsewhereEl.textContent) this.tabEl.title += "\n" + this.elsewhereEl.textContent;
    this.tabEl.classList.toggle("thin", i.thin);
    this.files.setJumpEnabled(i.thin);
  }

  /** The server's git tick: a branch tab's folder is on another branch ("HEAD" = detached; undefined = in order). The
   *  tab gets a warning mark, the tooltip and a line above the chat say what happened and the way out. */
  setElsewhere(at: string | undefined) {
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

  /** The Jump button: this tab's branch goes to the project's main folder; its AIs work on. */
  private async jump() {
    const way = this.ownWay();
    if (!this.info.thin || (way && way.step !== "wait")) return; // (one that waits is asked for anew)
    const r = await api.jumpTab(this.info.id).catch((e): JumpError => ({ message: words(e) }));
    if (r) void showError(r.message, r.details);
  }
  private readonly ways = new Map<number, BranchWay>(); // branches on their way that this tab has to do with
  private ownWay() { return [...this.ways.values()].find((w) => w.tab === this.info.id); }
  /** The chat and the git panel show one: the tab's own first. */
  branchWay(way: BranchWay, over: "" | "done" | "not") {
    if (over) this.ways.delete(way.id); else this.ways.set(way.id, way);
    const now = this.ownWay() ?? [...this.ways.values()][0];
    for (const bar of [this.wayBar, this.files.wayBar]) if (now) bar.set(now); else bar.over(over === "done");
    this.files.setMoving(!!now && now.step !== "wait" && (now.tab === this.info.id || !this.info.thin)); // (another branch's copy stays as it is)
    if (over) void this.files.refresh(); // git was not asked while it went on
  }

  /** The tab's own menu at (x, y): its look and its folder's actions (export, rename, folder…). */
  private async tabMenu(x: number, y: number) {
    const home = this.info.home;
    const all = await api.earlierTabs().catch(() => [] as EarlierTab[]);
    const found = all.find((d) => samePath(d.dir, home));
    const p: EarlierTab = found ? { ...found, open: true } : { dir: home, title: this.title, at: Date.now(), open: true, moved: false };
    earlierTabMenu(api, p, x, y, tabHost, [[t("tab.skin"), () => skinMenuAt(x, y, this.skin, t("skin.ofTab", { name: this.title }),
      (id) => void api.tabSetSkin(this.info.id, id === DEFAULT_SKIN ? null : id).then(tabSkinsChanged))]]);
  }

  /** Skin of the tab: the page, its consoles, its views and the tab's marker. */
  setSkin(id: string | undefined) {
    this.skinWanted = id;
    const s = resolveSkin(id);
    if (s === this.skin) return;
    this.skin = s;
    wear(this.root, s);
    wear(this.tabEl, s);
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
    this.flow.setShown(sees("workflow"));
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
    if (!on) this.alarms.close();
    if (on) {
      requestAnimationFrame(() => { this.consoles.refit(true); if (this.exporting.window) this.exporting.window.focus(); else this.chat.focus(); });
      api.setTitle(`${this.title} — ${this.info.project}`);
      api.tabShown(this.info.id);
    }
  }

  /** The tab came to the front: what was finished in it is seen, the video lies over its frame. */
  looked() {
    this.done = false;
    if (this.exporting.window && !this.exporting.window.writing) this.exporting.mark();
    this.came();
    this.drawState();
    player.show(this.frames.has("youtube") ? this.video : null);
    this.coverVideo();
  }
  /** The console that is out covers the video too (the video's window lies over the page), the export's window all of it. */
  private coverVideo() {
    if (current !== this) return;
    player.cover(this.exporting.window ? this.root.getBoundingClientRect() : this.consoles.box());
    player.moved();
  }

  /** × or middle click: a red wave runs over the tab for 5 s, then it closes; a click on the tab meanwhile keeps it. With
   *  an AI at work it asks first. */
  private closeTimer = 0;
  private atWork = () => this.everyone().filter((m) => !m.gone && (this.members.busy(m.id) || !!this.consults.waits(m.id) || (this.flow.running && this.flow.state(m.id)?.state === "busy")));
  busyNames = () => this.atWork().map(fullName).join(", ");
  async askClose() {
    if (this.closeTimer) { this.cancelClose(); return; }
    if (this.exporting.window?.writing && !(await confirmYesNo(t("transfer.closeQ"), t("transfer.closeText")))) return;
    const busy = this.atWork();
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

  /** The copies of branches in its folder that the user keeps. whole: its folder is about to be deleted. */
  async close(whole = false) {
    clearTimeout(this.closeTimer);
    this.closed = true;
    if (this.chat.value.trim()) cachePut(draftKey(this.info.home), this.chat.value, 0); // the tab opened again has it
    this.exporting.window?.close();
    this.alarms.close();
    this.requests.dispose();
    this.files.stop();
    this.server.close();
    this.map.dispose();
    this.asks.dispose();
    this.consoles.dispose();
    this.chat.dispose();
    this.result.dispose();
    this.flow.dispose();
    this.board.dispose();
    this.root.remove();
    tabStrip.remove(this.tabEl);
    removeTab(this);
    return api.closeTab(this.info.id, whole);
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
    const input = h("input", "rename") as HTMLInputElement;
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
      if (save && input.value.trim()) api.tabSetTitle(this.info.id, input.value.trim());
      input.replaceWith(this.nameEl);
      this.tkEl.hidden = false;
      if (current === this) api.setTitle(`${this.title} — ${this.info.project}`);
      saveSoon();
    };
    input.addEventListener("keydown", (e) => { if (e.key === "Enter") done(true); if (e.key === "Escape") done(false); });
    input.addEventListener("blur", () => done(true));
  }

  mark(what: "console" | "ws") {
    this.ready[what] = true;
    if (this.ready.sent || !this.ready.console || !this.ready.ws) return;
    this.ready.sent = true;
    api.signalReady(this.info.id);
  }
}
