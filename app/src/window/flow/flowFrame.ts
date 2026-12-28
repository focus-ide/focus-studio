// The Workflow frame: the scheme that is open in the tab, drawn as its file builds it, and its run on the same drawing - who works,
// what went where, how often the work came back, the user's square with its buttons. Main sends everything anew at each change; here
// it is only drawn. A click on a parcel's name shows what is in it, one on an AI its prompt, model and console.
import type { FlowCall, FlowCasePoint, FlowGiven, FlowLet, FlowRun, FlowScheme, FlowShot, FlowSquare, FlowSub } from "../../flowTypes.js";
import type { AiPick, MemberInfo, MemberState } from "../../tabTypes.js";
import { confirmYesNo, showError } from "../confirmDialogs.js";
import { h, named, words } from "../helpers.js";
import { t } from "../i18n.js";
import { familyName } from "../llmIcons.js";
import { doingText, familyClass } from "../members.js";
import { type Desk, withLine } from "../remarks.js";
import { aiMark } from "../subs.js";
import { thingsIn } from "../things.js";
import type { FlowApi } from "./flowApi.js";
import { CaseBox, programNodes } from "./flowCase.js";
import { CopyTabs } from "./flowCopies.js";
import { allAis, type Hand, handAt, handOf, type Inside, stagesAround } from "./flowHomes.js";
import { across, CLEAR, type Door, down, type FlowLine, type FlowPlan, type HeadLine, OPEN_WIDE, wire } from "./flowLayout.js";
import { type Draft, Drafts } from "./flowDrafts.js";
import { along, ease, Fold, type Moving } from "./flowMoves.js";
import { focusMark, givensView, holdsLine, openThing, packOf, parcelChip, parcelColors, sign, thingPicture, took } from "./flowParts.js";
import { panByHand } from "../pan.js";
import { PersonSquare } from "./flowPerson.js";
import { ResultBox } from "./flowResult.js";
import { mainAt } from "./flowOutcome.js";
import { Places, waitsFor } from "./flowSlots.js";
import { reasonOf } from "./flowRemarks.js";
import { cameOut, doorOf, type Drawn, openCalls, STAGE, type Stage, stagesOf, type StageState, stateOf } from "./flowStages.js";
import { TalkBox } from "./flowTalk.js";
import { hearLine, shutIn, TellStrip } from "./flowTell.js";

/** The scheme is not drawn smaller than that: it is scrolled then. */
const LEAST = 0.68;
/** So long a step that comes into view is held to while everything is still drawn anew. */
const SOUGHT_MS = 1200;
/** A scheme inside of a square is drawn smaller. */
const INSIDE = 0.84;
/** Around what is inside of a stage; the least width of one; its head; where those who live in it stand under that, and the way from them. */
const AROUND = 14, STAGE_LEAST = 470, HEAD = 58, CREW = { x: 15, y: 15 }, ASIDE = 14;
/** More than two lines of what a square does. */
const PILE = 50;
const NS = "http://www.w3.org/2000/svg";
const svg = (tag: string, at: Record<string, string | number>) => {
  const e = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(at)) e.setAttribute(k, String(v));
  return e;
};

/** Into another place of the page without a break: a frame in it does not load anew. */
function moveTo(to: HTMLElement & { moveBefore?(x: Node, before: Node | null): void }, el: HTMLElement) {
  if (el.isConnected && to.isConnected && to.moveBefore) to.moveBefore(el, null); else to.append(el);
}

/** A scheme that has its places: how much it takes, where its middle line is. */
interface Placed { w: number; h: number; c: number; plan: FlowPlan }
interface Eye { x: number; y: number }

export class FlowFrame {
  readonly root = h("section", "flow-pane");
  private readonly head = h("div", "frame-head flow-head");
  private readonly scroll = h("div", "flow-scroll");
  private readonly faults = h("div", "flow-faults");
  private readonly canvas = h("div", "flow-canvas");
  /** What the scheme lies on: around it there is half a view on every side, so that the middle of the view never leaves the scheme, whatever moves it. */
  private readonly ground = h("div", "flow-ground");
  /** Where the view begins to look: the upper edge of the scheme, across its middle, or its left edge when it is wider than the view. */
  private home?: { x: number; y: number };
  /** How large the view was when that was worked out, where it looked last: one that grows is scrolled by the browser before anybody hears of it. */
  private view = { w: 0, h: 0 };
  private last: Eye = { x: 0, y: 0 };
  /** The scheme's height as it is seen. */
  private high = 0;
  private readonly nameEl = h("span", "flow-name");
  private readonly stateEl = h("span", "flow-state");
  private readonly changedEl = h("span", "flow-changed", t("flow.changed"));
  private readonly stopBtn = h("button", "flow-stop", t("chat.stop"));
  private readonly goOnBtn = h("button", "flow-goon", t("flow.goOn"));
  private shot?: FlowShot;
  private readonly states = new Map<string, MemberState>();
  private shown = false;
  private stale = false;
  /** The user's open squares, kept while they wait: what is typed and chosen there stays. Between two drawings they lie aside, still in the page: a model
   *  that is turned there goes on. */
  private readonly you = new Map<string, PersonSquare>();
  private readonly aside = h("div", "flow-aside");
  /** What the user wrote and has not sent, by the step; remarks for a square that is not on the view too: they come into its field with it. */
  private readonly drafts: Drafts;
  private slots: { el: HTMLElement; root: HTMLElement }[] = [];
  /** Where what an AI does is told; of a team with its name, and only while it works. */
  private readonly doings = new Map<string, { el: HTMLElement; name?: string }>();
  /** The AIs' ovals, each in the head of the block it lives in. */
  private ovals: { el: HTMLElement; hand: Hand }[] = [];
  /** The chats of the squares, kept from one drawing to the next; the one that is grown; those whose height is on its way. */
  private readonly talks = new Map<string, TalkBox>();
  private grown?: string;
  /** Whose console is open; the AIs of each chat: whom the user looks at or writes to stays open (hold). */
  private console?: string;
  private readonly casts = new Map<string, string[]>();
  private holds = "";
  /** A call by which main knows where a chat belongs. */
  private readonly calls = new Map<string, number | undefined>();
  /** The stages of each run, folded or open, by their names; how each was left when another one came into view: where it was scrolled to, the chat that was grown. */
  private readonly foldsOf = new Map<number, Map<string, Fold>>();
  private readonly left = new Map<number, { eye: Eye; grown?: string }>();
  private readonly copies = new CopyTabs((no) => { if (no !== this.at) this.api.flowShow(this.id, no); }, (no) => this.api.flowClose(this.id, no));
  private readonly places = new Places((kind, n) => this.api.flowPlaces(this.id, kind, n));
  /** Under the tabs: the case of the run that is looked at and the word to all who work in it. */
  private readonly strip: TellStrip;
  private readonly kase: CaseBox;
  private readonly moving = new Set<Moving>();
  /** The stage whose head keeps its place in the view while the heights change, or comes into it (bring); what is done when they have changed. */
  private still?: { of: string; at: number; bring: boolean; from?: number };
  private settled?: () => void;
  /** The user's step that is coming into view: what is drawn anew meanwhile, its pictures as they load, does not stop it half way. */
  private sought?: { until: number; show: () => void };
  private frame = 0;
  /** Places the parts of the drawing by their heights as they are now. */
  private place: () => void = () => undefined;
  private card?: { el: HTMLElement; close(): void };
  /** The end of the scheme with what the run came to; it stays from one drawing to the next. */
  private result?: ResultBox;
  /** The calls that wait for the user, of all the runs; those they had before their eyes. */
  private asked = new Set<string>();
  private readonly seen = new Set<string>();
  private wide = 0;

  /** The console of a participant comes out. */
  onConsole?: (mid: string) => void;
  /** The words with which a participant waits for the user in its console, "" - they are not known; undefined: it does not wait. */
  question?: (mid: string) => string | undefined;
  /** Those that wait so: since when, and where it is told. */
  private readonly asking = new Map<string, { since: number; el?: HTMLElement }>();
  private clock = 0;
  /** The run or its AIs changed; fresh: a square of the user began to wait. */
  onChange?: (fresh?: { name: string; what: string }) => void;

  constructor(private readonly id: string, home: string, private readonly page: HTMLElement, private readonly api: FlowApi) {
    this.drafts = new Drafts(home);
    this.stopBtn.addEventListener("click", () => {
      const no = this.shot?.run?.no, name = this.shot?.copies.find((c) => c.no === no)?.title ?? this.shot?.name ?? "";
      if (no) void confirmYesNo(t("flow.stopQ", { name }), t("flow.stopText")).then((yes) => { if (yes) api.flowStop(id, no); });
    });
    this.goOnBtn.addEventListener("click", () => void this.goOn());
    const nameBox = h("span", "flow-namebox");
    nameBox.append(this.nameEl);
    this.head.append(h("span", "frame-title", "Workflow"), this.stateEl, nameBox, this.places.root, this.changedEl, this.goOnBtn, this.stopBtn);
    this.ground.append(this.canvas);
    this.scroll.append(this.ground);
    this.strip = new TellStrip(id, page, api, this.drafts, () => this.showCase(this.kase.root.hidden));
    this.kase = new CaseBox(id, page, api, { let: this.letBe, drafts: this.drafts, begun: this.timeStands, who: (names, square) => this.named(names, square), goTo: (square) => this.goTo(square), close: () => this.showCase(false) });
    this.root.append(this.head, this.copies.root, this.strip.root, this.faults, this.scroll, this.strip.card, this.kase.root, this.aside);
    panByHand(this.scroll);
    for (const e of ["wheel", "pointerdown", "keydown"]) this.scroll.addEventListener(e, () => { this.sought = undefined; }, { passive: true, capture: true });
    this.scroll.addEventListener("scroll", () => { this.last = this.eye; }, { passive: true });
    new ResizeObserver(() => { this.root.style.setProperty("--under", `${this.strip.root.offsetTop + this.strip.root.offsetHeight}px`); }).observe(this.strip.root);
    new ResizeObserver(() => { if (!this.shown) return; if (Math.abs(this.scroll.clientWidth - this.wide) > 1) this.draw(); else if (!this.stale) this.place(); }).observe(this.scroll);
    this.canvas.addEventListener("click", () => this.closeCard());
    document.addEventListener("pointerdown", this.outside, true);
    void api.flowGet(id, false).then((s) => { if (!this.shot && s) this.set(s); }).catch(() => undefined);
    this.drawHead();
  }

  /** The person sees the frame or not. */
  setShown(on: boolean) {
    const came = on && !this.shown;
    this.shown = on;
    if (!on) { this.closeCard(); this.places.close(); this.grow(undefined); this.strip.open(false); }
    if (!came) return;
    if (!this.shot) void this.api.flowGet(this.id, true).then((s) => { if (s && !this.shot) this.set(s); }).catch(() => undefined);
    if (this.stale || !this.canvas.childElementCount) this.draw();
  }

  /** The AIs of the run, as the tab's consoles and questions know them. */
  get workers(): MemberInfo[] { return [...this.here, ...(this.shot?.others ?? [])]; }
  /** Those of the run that is looked at; its number, 0: none, the scheme itself. */
  private get here(): MemberInfo[] { return Object.values(this.shot?.workers ?? {}); }
  private get at() { return this.shot?.run?.no ?? 0; }
  /** The run came to its end: what was to be hidden till then may be seen. */
  private get over() { const s = this.shot?.run?.state; return s === "done" || s === "stopped"; }
  private get folds(): Map<string, Fold> { let x = this.foldsOf.get(this.at); if (!x) this.foldsOf.set(this.at, x = new Map()); return x; }
  /** Whose limits its AIs spend; on: that AI is started and its run goes on. */
  get accounts(): { ai: AiPick; on: boolean }[] {
    const on = (ai: AiPick) => this.running && this.workers.some((m) => m.kind === ai.kind && m.sub === ai.sub && !!this.states.get(m.id)?.running);
    return Object.values(this.shot?.accounts ?? {}).map((ai) => ({ ai, on: on(ai) }));
  }
  state(mid: string): MemberState | undefined { return this.states.get(mid); }
  setState(mid: string, st: MemberState) {
    const asks = this.states.get(mid)?.state === "wait";
    this.states.set(mid, st);
    if (asks !== (st.state === "wait") && this.shot?.scheme?.stages) { // its stage calls the user, or does not any more
      const s = this.shot.scheme, seat = Object.entries(this.shot.workers).find(([, m]) => m.id === mid)?.[0];
      if (st.state === "wait") for (const c of this.shot.run?.calls ?? []) if (this.asksAt(s, c, undefined, (x) => x === seat)) this.unfold(c.square);
      this.fit();
    }
    this.drawHead();
    this.tellDoings();
    this.tellOvals();
    this.onChange?.();
  }
  /** The stages around a square open, whatever the user made of them before. */
  private unfold(square?: string) { const s = this.shot!.scheme!; for (const name of stagesAround(s, s.squares.find((q) => q.id === square)?.stage)) this.folds.get(name)?.free(); }
  /** The user has this console open, or none. */
  setConsole(mid?: string) { this.console = mid; this.keepHeld(); }
  /** Main hears whose console is open and to whom the user writes: these are not closed. */
  private keepHeld() {
    const ids = [...new Set([...(this.console ? [this.console] : []), ...[...this.casts].flatMap(([key, l]) => (key === this.grown || this.talks.get(key)?.written ? l : []))])], now = ids.join();
    if (now !== this.holds) { this.holds = now; this.api.flowHold(this.id, ids); }
  }
  /** Works on: one of its AIs is at it. */
  get busy() { return this.running && this.workers.some((m) => { const s = this.states.get(m.id); return !!s?.running && s.state === "busy"; }); }
  get running() { return !!this.shot?.copies.some((c) => c.state === "running"); }
  /** The squares that wait for the user, in all the runs. */
  get waits(): string[] { return this.shot?.copies.flatMap((c) => c.waits.map((w) => (this.shot!.copies.length > 1 ? `${c.title}: ${w.what}` : w.what))) ?? []; }
  /** The squares of all the runs that wait for the user and take words, for remarks put right on what is seen. */
  desks(): Desk[] {
    const s = this.shot?.scheme, all = this.shot?.copies ?? [], open = this.yours();
    if (!s) return [];
    const find = (x: FlowScheme, what: string): { x: FlowScheme; q: FlowSquare } | undefined => { const q = x.squares.find((y) => !y.who && y.what === what); return q ? { x, q } : x.squares.flatMap((y) => (y.each && find(y.each.scheme, what)) || [])[0]; };
    return all.flatMap((c) => c.waits.flatMap((w): Desk[] => {
      const key = `${c.no}.${w.call}`, mine = c.no === this.at ? open.find((o) => o.c.id === w.call) : undefined, at = mine ? { x: mine.s, q: mine.q } : find(s, w.what);
      if (!at || !at.x.arrows.some((a) => a.from === at.q.id && at.x.parcels.find((p) => p.name === a.parcel)?.content.text)) return [];
      // what it is about: the parcels before it, in every round
      const givens = mine ? [...(mine.r.above ?? []), ...mine.r.givens] : [], nos = mine ? [...mine.c.shows, ...mine.c.came.map((x) => x.given)] : [];
      const names = new Set([...givens.filter((g) => nos.includes(g.no)).map((g) => g.parcel), ...(mine ? [mainAt(mine.s, mine.r, mine.q, mine.c)?.parcel ?? ""] : [])]);
      const you = this.you.get(key), was = this.drafts.get(key) ?? {}, notes = was.remarks ?? [];
      return [{ key, name: all.length > 1 ? `${c.title}: ${w.what}` : w.what, paths: new Set(givens.filter((g) => names.has(g.parcel)).flatMap((g) => g.files.map((f) => f.path))),
        next: (you ? you.marks : notes.reduce((n, r) => n + r.marks, 0)) + 1, count: you ? you.remarked : notes.length, put: (r) => {
          if (you) return you.remark(r);
          this.keepAnswer(key, w.call, { ...was, text: withLine(was.text ?? "", r.line), files: [...was.files ?? [], { path: r.path }], remarks: [...notes, r] });
          return true;
        } }];
    }));
  }
  /** What the user has written at a step and not sent; it may be a step of a run that is not on the view. */
  private keepAnswer(key: string, call: number, d?: Draft) {
    const was = this.drafts.has(key);
    this.drafts.set(key, d);
    if (!was && this.drafts.has(key)) this.api.flowBegun(this.id, call, true); else this.timeStands();
  }
  /** The time of a step of the user stands while an answer is begun there: at the step itself, or a reason at one of its remarks. */
  private readonly timeStands = () => {
    for (const { q, c, r } of this.yours()) if (q.wait) {
      const begun = this.drafts.has(`${r.no}.${c.id}`) || this.pointsOf(c.id).some((p) => this.drafts.has(reasonOf(this.at, p.id)));
      if (!!c.term?.held !== begun) this.api.flowBegun(this.id, c.id, begun);
    }
  };
  private yours(): { q: FlowSquare; c: FlowCall; s: FlowScheme; r: FlowRun; sub?: FlowSub }[] {
    const s = this.shot?.scheme, r = this.shot?.run;
    const of = (s_: FlowScheme, r_: FlowRun, sub?: FlowSub): { q: FlowSquare; c: FlowCall; s: FlowScheme; r: FlowRun; sub?: FlowSub }[] => r_.calls.flatMap((c) => {
      const q = s_.squares.find((x) => x.id === c.square);
      return !q || c.state !== "open" ? [] : q.each ? (c.subs ?? []).flatMap((x) => (x.run?.state === "running" ? of(q.each!.scheme, x.run, x) : [])) : q.who ? [] : [{ q, c, s: s_, r: r_, sub }];
    });
    return !s || r?.state !== "running" ? [] : of(s, r);
  }

  set(shot: FlowShot | undefined) {
    const first = !this.shot, ended = this.running && shot?.run?.state === "done" && shot.run.no === this.shot?.run?.no;
    const from = this.at, other = shot?.name !== this.shot?.name, moved = !first && (other || (shot?.run?.no ?? 0) !== from);
    if (moved) { this.closeCard(); this.left.set(from, { eye: this.eye, grown: this.grown }); this.grown = undefined; }
    if (other) { this.foldsOf.clear(); this.left.clear(); }
    this.shot = shot;
    const runs = new Set([0, ...(shot?.copies ?? []).map((c) => c.no)]), gone = (key: string) => !runs.has(Number(key.split("|")[0]));
    for (const map of [this.foldsOf, this.left]) for (const no of [...map.keys()]) if (!runs.has(no)) map.delete(no);
    const here = new Set(this.workers.map((m) => m.id));
    for (const mid of [...this.states.keys()]) if (!here.has(mid)) this.states.delete(mid);
    const key = (c: FlowCall) => `${this.at}.${c.id}`, open = this.yours(), all = open.filter((x) => !this.asked.has(key(x.c))), fresh = all[0];
    const asks = (shot?.copies ?? []).flatMap((c) => c.waits.map((w) => ({ key: `${c.no}.${w.call}`, c, what: w.what }))), called = asks.find((x) => !this.asked.has(x.key));
    for (const { q, sub } of all) this.unfold(sub ? shot!.run!.calls.find((c) => c.subs?.includes(sub))?.square : q.id);
    this.asked = new Set(asks.map((x) => x.key));
    const unseen = open.some((x) => !this.seen.has(key(x.c)));
    for (const k of [...this.seen]) if (!this.asked.has(k)) this.seen.delete(k);
    if (this.shown) for (const x of open) this.seen.add(key(x.c));
    for (const [k, x] of [...this.you]) if (!this.asked.has(k)) { x.dispose(); this.you.delete(k); }
    for (const [k, x] of [...this.talks]) if (gone(k)) { x.dispose(); this.talks.delete(k); this.casts.delete(k); this.moving.delete(x); if (this.grown === k) this.grown = undefined; }
    const back = moved ? this.left.get(this.at) : undefined;
    if (back?.grown && this.talks.has(back.grown)) this.grown = back.grown;
    this.drawHead();
    this.fit();
    this.keepHeld();
    this.timeStands(); // (what is begun came by an archive, or was there before Focus was closed)
    if (moved) for (const x of open) this.you.get(key(x.c))?.rest();
    if (moved) {
      this.look(back?.eye);
      if (this.shown && !matchMedia("(prefers-reduced-motion: reduce)").matches) this.canvas.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 240, easing: "ease-out" });
    }
    if ((fresh || (moved && unseen)) && this.shown) {
      const show = () => { // one that is higher than the view, from its beginning
        const el = this.canvas.querySelector<HTMLElement>(".flow-sq.wait");
        this.sought ??= { until: Date.now() + SOUGHT_MS, show };
        if (el) this.bring(el, el.getBoundingClientRect().height > this.scroll.clientHeight - this.covered ? "start" : "center");
      };
      if (this.moving.size) this.settled = show; else show();
    }
    if (ended && this.shown) { // what it came to
      const show = () => { if (this.result) this.bring(this.result.el, "start"); };
      if (this.moving.size) this.settled = show; else show();
    }
    this.onChange?.(called && !first ? { name: [shot!.scheme?.block ?? shot!.name, ...(shot!.copies.length > 1 ? [called.c.title] : [])].join(": "), what: called.what } : undefined);
  }

  // ---- the case of the run, the word to all ----

  /** What the strip and the case show, as things are now. */
  private drawCase() {
    const f = this.shot, r = f?.run, c = f?.case, on = r?.state === "running", who = (no: number) => (f?.hears[no] ?? []).flatMap((mid) => (f?.deaf[no]?.includes(mid) ? [] : this.workers.find((m) => m.id === mid) ?? []));
    const runs = (f?.copies ?? []).filter((x) => x.state === "running" || x.wakes), all = (f?.copies ?? []).map((x) => x.no), title = f?.copies.find((x) => x.no === r?.no)?.title ?? f?.name ?? "";
    this.strip.set(r && c ? { no: r.no, open: c.points.filter((p) => p.state !== "allowed").length, writes: on, here: who(r.no), runs: runs.map((x) => ({ no: x.no, title: x.title, who: who(x.no), heard: f?.heard[x.no] ?? {} })), all, shut: shutIn(f!.scheme), deaf: Object.values(f!.deaf).some((x) => x.length) } : undefined);
    if (!r || !c || !f?.scheme) this.showCase(false); else if (!this.kase.root.hidden) this.kase.set({ no: r.no, title, s: f.scheme, r, c, still: !on, all });
  }
  private showCase(on: boolean) {
    if (this.kase.root.hidden === !on) return;
    this.kase.root.hidden = !on;
    this.api.flowPast(this.id, on);
    this.strip.caseBtn.classList.toggle("on", on);
    this.strip.caseBtn.setAttribute("aria-expanded", String(on));
    if (on) { this.closeCard(); this.drawCase(); this.kase.toTop(); }
  }
  private readonly letBe = (a: FlowLet) => this.api.flowLet(this.id, a);
  /** Names in the case as they stand on the scheme: none - the user. */
  private named(names: string[], square?: string): { nodes: Node[]; cls: string } {
    const s = this.shot!.scheme!, all = names.flatMap((n) => n.split(" + ")).filter(Boolean);
    if (!all.length) return { nodes: [h("i", "flow-me", t("flow.you"))], cls: "you" };
    if (all[0] === "code" || all[0] === "Focus") return { nodes: programNodes(), cls: "code" };
    const q = s.squares.find((x) => x.id === square), hands = all.map((n) => { const ai = allAis(s).find((a) => a.name === n); return (q && handAt(s, q, n)) ?? (ai && handOf(ai)); });
    return { nodes: hands.flatMap((x, i) => { const one = h("span", `flow-one ${x ? this.who(x).cls : ""}`.trim()); one.append(...(x ? [aiMark(this.who(x).info)] : []), h("b", "", all[i])); return [one]; }), cls: hands[0] ? this.who(hands[0]).cls : "" };
  }
  /** The scheme shows this square, its stages open; the case goes aside when it lies over it. */
  private goTo(square: string) {
    this.unfold(square);
    this.fold(square);
    const show = () => {
      const el = this.canvas.querySelector<HTMLElement>(`[data-square="${CSS.escape(square)}"]`);
      if (!el) return;
      const a = el.getBoundingClientRect(), b = this.kase.root.getBoundingClientRect(); // (none while it is closed)
      if (b.width && a.right > b.left && a.left < b.right) this.showCase(false);
      this.bring(el, a.height > this.scroll.clientHeight - this.covered ? "start" : "center");
      if (!matchMedia("(prefers-reduced-motion: reduce)").matches) el.animate([{ outline: "3px solid var(--accent)", outlineOffset: "3px" }, { outline: "3px solid transparent", outlineOffset: "9px" }], { duration: 1300, delay: 250, easing: "ease-out", fill: "backwards" });
    };
    if (this.moving.size) this.settled = show; else show();
  }
  /** The stages around a square come open, whatever they were. */
  private fold(square: string) {
    const s = this.shot!.scheme!;
    for (const name of stagesAround(s, s.squares.find((q) => q.id === square)?.stage)) { const f = this.folds.get(name); if (f && !f.open) f.turn(); }
    this.fit();
  }

  /** The run that Focus's end interrupted goes on, once the user has seen what is made again. */
  private async goOn() {
    const no = this.at, again = await this.api.flowCut(this.id, no).catch(() => []);
    const list = again.map((x) => `• ${x.what}${x.files ? ` (${t("flow.goOnFiles", { n: x.files })})` : ""}`).join("\n");
    if (!await confirmYesNo(t("flow.goOnQ"), list ? `${t("flow.goOnAgain")}\n${list}` : t("flow.goOnNone"))) return;
    const why = await this.api.flowResume(this.id, no).catch(words);
    if (why) void showError(t("flow.goOnFailed"), why);
  }

  // ---- drawing ----

  private drawHead() {
    const f = this.shot, r = f?.run, wakes = !!f?.copies.some((c) => c.no === r?.no && c.wakes), stuck = !!r && openCalls(r).some((c) => c.trouble), asks = (mid: string) => { const s = this.states.get(mid); return !!s?.running && s.state === "wait"; }, mine = this.yours().length > 0 || this.here.some((m) => asks(m.id));
    const [cls, text] = !f ? ["", ""] : r?.state === "running" ? (mine ? ["you", "flow.waitsYou"] : stuck ? ["stuck", "flow.stands"] : ["on", "flow.runs"])
      : wakes ? ["", "flow.wakes"] : r?.state === "cut" ? ["stuck", "flow.isCut"] : f.faults.some((x) => !x.warn) ? ["bad", "flow.bad"] : r ? [r.state === "done" ? "done" : "off", r.state === "done" ? "flow.isDone" : "flow.isStopped"] : ["", ""];
    this.nameEl.textContent = f?.name ?? "";
    this.nameEl.title = f?.file ?? "";
    this.stateEl.className = `flow-state ${cls}`.trim();
    this.stateEl.textContent = this.stateEl.title = text ? t(text) : "";
    this.changedEl.hidden = !f?.changed;
    this.places.set(f?.places ?? []);
    this.stopBtn.hidden = r?.state !== "running" && r?.state !== "cut";
    this.goOnBtn.hidden = r?.state !== "cut" || wakes;
    this.copies.set(f?.copies ?? [], this.at, (c) => c.state === "running" && c.workers.some(asks));
    this.root.classList.toggle("running", r?.state === "running");
    this.drawCase();
  }

  private draw() {
    this.stale = !this.shown || !this.root.isConnected; // nobody sees it, nothing can be measured
    if (this.stale) return;
    const f = this.shot, s = f?.scheme;
    this.wide = this.scroll.clientWidth;
    const bad = (f?.faults ?? []).filter((x) => !x.warn).map((x) => (x.line ? `${t("flow.line", { no: x.line })}: ` : "") + x.text); // (a warning is for the AI that writes the file: it is told of it)
    if (f?.run?.state === "cut" && f.run.why) bad.push(t("flow.cutWhy", { why: f.run.why }));
    this.faults.replaceChildren(...bad.map((x) => h("div", "", x)));
    this.faults.hidden = !bad.length;
    this.doings.clear();
    this.ovals = [];
    this.slots = [];
    for (const { root } of this.you.values()) if (root.isConnected) moveTo(this.aside, root);
    if (!s) {
      for (const el of [this.canvas, this.ground]) el.removeAttribute("style");
      this.home = undefined;
      this.place = () => undefined;
      this.canvas.replaceChildren(h("div", "flow-empty", t(f ? "flow.notBuilt" : "flow.empty")));
      return;
    }
    const level = stagesOf(s), place = this.lay(this.canvas, level?.outer ?? s, f!.run, this.wide, { stages: level?.stages });
    for (const { el, root } of this.slots) moveTo(el, root);
    this.aside.replaceChildren();
    this.place = () => {
      const { w, h: height } = place(), width = Math.max(w, this.wide);
      const fit = w > this.wide ? Math.max(LEAST, this.wide / w) : 1; // a narrow frame: smaller, down to where it is still read
      const { clientWidth: vw, clientHeight: vh } = this.scroll, gw = 2 * Math.ceil((w * fit) / 2), gh = Math.ceil(height * fit), eye = this.eye, across = w * fit < vw + 1, down = gh <= vh, is = (cls: string) => this.scroll.classList.contains(cls);
      // what is seen whole now and was not before stands in the middle again
      if (across && !is("fits-x")) eye.x = 0;
      if (down && !is("fits-y") && !this.still) eye.y = 0;
      this.ground.style.cssText = `width:${gw + vw}px;height:${Math.max(gh, Math.round(vh / 2)) + vh}px`; // (a low one rests at the upper edge all the same)
      this.canvas.style.cssText = `width:${width}px;height:${height}px;position:absolute;left:${(gw + vw - width * fit) / 2}px;top:${Math.round(vh / 2)}px${fit < 1 ? `;transform:scale(${fit})` : ""}`;
      this.scroll.classList.toggle("fits-x", across);
      this.scroll.classList.toggle("fits-y", down);
      this.home = { x: across ? gw / 2 : Math.round(vw / 2), y: Math.round(vh / 2) };
      this.view = { w: vw, h: vh };
      this.high = gh;
      this.look(eye);
      this.last = this.eye;
    };
    this.place();
    for (const x of this.talks.values()) x.keepEnd();
  }

  /** Puts a scheme and its run into an element as wide as wide at least. Answers with what places its parts, by the heights they have at that
   *  moment, and tells how much the whole takes and where its middle line is. sub: the one of a thing of a "for each", drawn inside of its square;
   *  stages: those of the squares that are stages; edge: it is drawn inside of one of them, shade: under those who stand at its left side so far down. */
  private lay(canvas: HTMLElement, s: Drawn, r: FlowRun | undefined, wide: number, { sub, thing, stages, edge }: { sub?: FlowSub | null; thing?: Inside; stages?: Stage[]; edge?: boolean } = {}): (avail?: number, shade?: number) => Placed {
    const inner = sub !== undefined || !!edge, whole = s.whole ?? s, colors = parcelColors(whole), parcel = (name: string) => s.parcels.find((p) => p.name === name)!;
    const chip = (name: string) => parcelChip(parcel(name), colors.get(name)!, (at) => this.openParcel(whole, r, name, at));

    // the parts, put in first so that they can be measured
    const lit = this.travelled(whole, r), over = (key: string) => !!r && !(s.of?.get(key) ?? [key]).some((x) => lit.has(x)), names = new Map<string, HTMLElement>(), parts = new Map<string, HTMLElement>();
    const block = h("div", "flow-block"), head = h("div", "flow-bhead"), veil = svg("svg", { class: "flow-veil" }), crew = inner ? undefined : this.crew(whole.ais.filter((a) => !a.home).map(handOf));
    const title = h("div", "flow-btitle");
    if (inner) block.hidden = head.hidden = true; else {
      title.append(h("h3", "", s.block));
      head.append(title);
    }
    for (const a of s.arrows) {
      const pasts = a.past ? s.of?.get(a.id) ?? [] : [], full = pasts.length === 1 ? whole.arrows.find((x) => `${x.id}!` === pasts[0])?.rounds : undefined;
      names.set(a.id, s.quiet?.has(a.id) ? h("i", "flow-quiet") : a.past ? h("span", "flow-par flow-then", full ? t("flow.after", { no: full }) : t("flow.afterAll")) : chip(a.parcel));
      if (a.then) names.set(`${a.id}!`, h("span", "flow-par flow-then", t("flow.after", { no: a.rounds! })));
    }
    for (const el of names.values()) el.classList.add("on-line");
    for (const id of inner ? ["start", "end"] as const : ["start"] as const) parts.set(id, edge ? h("i", "flow-edge") : this.pill(id, whole, r, sub));
    if (!inner) {
      this.result ??= new ResultBox(this.id, this.page, this.api, (name, at) => { const f = this.shot; if (f?.scheme) this.openParcel(f.scheme, f.run, name, at); });
      this.result.set(whole, r, this.shot?.copies.find((c) => c.no === r?.no)?.title);
      parts.set("end", this.result.el);
    }
    const open = stages?.map((x, i) => ({ x, ...this.stage(x, whole, r, stages[i + 1]) })) ?? [];
    for (const o of open) parts.set(o.x.id, o.el);
    for (const q of s.squares) if (q.who !== STAGE) parts.set(q.id, this.square(whole, q, r, thing));
    const lines = svg("svg", { class: "flow-lines" });
    // (the result is not taken out and put in again: a page in it would load anew)
    const all = [block, ...(inner ? [] : [veil]), head, lines, ...(crew ? [crew] : []), ...parts.values(), ...names.values()], stays = inner ? undefined : this.result?.el;
    for (const x of Array.from(canvas.childNodes)) if (x !== stays) x.remove();
    if (stays?.parentNode === canvas) { const at = all.indexOf(stays); stays.before(...all.slice(0, at)); stays.after(...all.slice(at + 1)); } else canvas.append(...all);

    // what is inside of a stage is laid out as wide as there is room
    const insides = open.map((o) => ({ ...o, place: this.lay(o.inside, o.x.level?.outer ?? o.x.scheme, r, 0, { edge: true, stages: o.x.level?.stages }) }));
    // the small schemes inside first: their squares are as large as they need
    const least = new Map<string, number>(), inside = s.squares.flatMap((q) => (q.each ? [{ id: q.id, place: this.layInside(parts.get(q.id)!, q, r) }] : []));
    for (const x of this.yours()) if (x.r === r) least.set(x.q.id, OPEN_WIDE);
    let sizes: Map<string, { w: number; h: number }> | undefined; // the names' own do not change, and some of them are taken away
    const size = (key: string) => sizes!.get(key)!, grown = (id: string) => this.talks.get(parts.get(id)?.dataset.talk ?? "")?.share ?? 0;
    return (avail = wide, shade = 0) => {
      sizes ??= new Map([...names].map(([key, e]) => [key, s.quiet?.has(key) ? { w: 0, h: 0 } : { w: e.offsetWidth, h: e.offsetHeight }]));
      for (const x of inside) least.set(x.id, x.place());
      // (a border is as wide as the points of the screen allow)
      const border = insides.length ? parseFloat(getComputedStyle(insides[0].el).borderTopWidth) || 0 : 0;
      // the line down goes through all the stages at one place
      const through = (within: number) => {
        const laid = insides.map((o) => {
          const down = o.crew ? CREW.y + o.crew.offsetHeight : 0, at = o.place(within, down);
          // what lies beside those who live there goes aside, just so far
          return { o, ...at, need: Math.max(AROUND, o.crew ? border + CREW.x + o.crew.offsetWidth + ASIDE - at.plan.near(down + CLEAR) : 0) };
        }), c = Math.max(0, ...laid.map((l) => l.c + l.need));
        return { laid, c, w: Math.max(STAGE_LEAST, c + Math.max(0, ...laid.map((l) => l.w - l.c)) + AROUND) };
      };
      const lives = crew ? CREW.y + crew.offsetHeight : 0, high = (id: string) => (id === "head" ? head.offsetHeight : id === "crew" ? lives : parts.get(id)!.offsetHeight);
      const lie = (aside: number) => {
        const room = avail - 2 * AROUND - 70 - aside;
        let all = through(room);
        const excess = insides.length ? all.w - room - 2 * AROUND : 0;
        if (excess > 0) all = through(Math.max(0, room - excess)); // the squares inside give up what they have beyond their least
        const { laid } = all, frame = laid.length ? { c: all.c, w: all.w } : undefined;
        const doors = new Map<string, Door>();
        for (const { o, w, h: height, c: own, plan } of laid) {
          const aside = frame!.c - own, room = Math.round(height * o.fold.k);
          o.el.style.width = `${frame!.w}px`;
          o.inside.style.cssText = `width:${w}px;height:${height}px;left:${aside - border}px;top:0`;
          o.veil.style.left = o.veil.style.top = `${-border}px`;
          o.room.style.height = `${room}px`;
          o.room.style.visibility = o.fold.k ? "" : "hidden";
          doors.set(o.x.id, doorOf(s, o.x.level?.outer ?? o.x.scheme, plan, aside, border + HEAD, { head: HEAD + 2 * border, room, k: o.fold.k }));
        }
        const x = across(s, avail, (key) => size(key).w, (id) => least.get(id) ?? 0, { broad: !inner, edge, frame, doors: (id) => doors.get(id), grown, aside });
        for (const [id, el] of parts) { el.style.width = `${x.widths.get(id)}px`; el.classList.remove("under"); }
        // no room for the longest word beside the name, or a narrow pile of words there: what it does gets a line of its own
        for (const el of [...parts.values()].filter((el) => { const what = el.querySelector<HTMLElement>(".flow-row > .flow-what"); return !!what && (what.scrollWidth > what.clientWidth + 1 || what.offsetHeight > PILE); })) el.classList.add("under");
        // side by side they are of one height, but for those that hold more: a grown chat, what the user is asked, a scheme inside
        for (const row of x.rows) if (row.length > 1) {
          const even = row.filter((id) => !grown(id) && !least.has(id)).map((id) => parts.get(id)!);
          for (const el of even) el.style.minHeight = "";
          const high = Math.max(...even.map((el) => el.offsetHeight));
          for (const el of even) el.style.minHeight = `${high}px`;
        }
        head.style.width = `${x.block.w - 2}px`;
        title.style.maxWidth = `${x.center - x.block.x - 34}px`;
        return { x, laid, frame, plan: down(s, x, high, size, edge && { shade }) };
      };
      let aside = 0, lies = lie(aside);
      // what lies beside those who live there goes aside, just so far
      for (let k = 0; crew && k < 4; k++) {
        const { x, plan } = lies, under = plan.block.y + head.offsetHeight, lack = x.block.x + CREW.x + crew.offsetWidth + ASIDE - plan.near(under + lives + CLEAR, under);
        if (lack < 1) break;
        lies = lie(aside += lack);
      }
      const { x, laid, frame, plan } = lies, width = edge ? x.width : Math.max(x.width, wide), dx = edge ? 0 : Math.max(0, (wide - x.width) / 2);
      const put = (el: HTMLElement, left: number, top: number) => { el.style.left = `${left + dx}px`; el.style.top = `${top}px`; };
      for (const [id, b] of plan.boxes) put(parts.get(id)!, b.x, b.y);
      put(block, plan.block.x, plan.block.y);
      block.style.width = `${plan.block.w}px`;
      block.style.height = `${plan.block.h}px`;
      put(head, plan.block.x + 1, plan.block.y + 1);
      if (crew) put(crew, plan.block.x + CREW.x, plan.block.y + head.offsetHeight + CREW.y);
      const cls = (l: Pick<FlowLine, "ids" | "parcel" | "dash">) => `flow-line ${l.dash ? "then" : colors.get(l.parcel) ?? "pk-many"}${l.ids.every(over) ? " dim" : ""}`;
      if (!inner) { put(veil as unknown as HTMLElement, plan.block.x + 1, plan.block.y + 1); this.drawVeil(veil, plan.heads.get("head") ?? [], x.block.w - 2, head.offsetHeight, 1, cls); }
      for (const { o } of laid) this.drawVeil(o.veil, plan.heads.get(o.x.id) ?? [], frame!.w, HEAD + border, o.fold.k, cls);
      for (const [key, at] of plan.labels) if (!s.quiet?.has(key)) { const { w, h: hh } = size(key); put(names.get(key)!, at.x - w / 2, at.y - hh / 2); }
      // one name for the arrows that share a line
      for (const [key, el] of names) {
        const others = plan.lines.find((l) => l.ids[0] === key)?.ids.filter((id) => id !== key && !plan.labels.has(id)) ?? [];
        if (plan.labels.has(key) && !s.quiet?.has(key)) el.classList.toggle("dim", [key, ...others].every(over)); else el.remove();
      }
      this.drawLines(s, r, plan, lines, dx, width, colors, over, cls);
      return { w: x.width, h: plan.h, c: x.center + dx, plan };
    };
  }

  /** Which thing of a "for each" is looked at, by its call: the one that was clicked. */
  private readonly looked = new Map<number, string>();
  /** The square of a "for each": its things and, once for all of them, the scheme each goes through. Answers with what places it and tells how wide
   *  the square has to be. */
  private layInside(el: HTMLElement, q: FlowSquare, r: FlowRun | undefined): () => number {
    const each = q.each!, c = r?.calls.filter((x) => x.square === q.id).at(-1), subs = c?.subs ?? [], row = h("div", "flow-things"), inside = h("div", "flow-inside"), room = h("div", "flow-room");
    const open = new Set(this.yours().flatMap((x) => (x.sub ? [x.sub] : []))), stuck = (x: FlowSub) => !!x.run?.calls.some((y) => y.state !== "done" && y.trouble);
    const writes = (x: FlowSub) => !!x.run && !!this.grown?.startsWith(`${this.shot!.run!.no}|${x.run.first}|`); // the user is in one of its chats
    const at = subs.find(writes) ?? subs.find((x) => x.key === this.looked.get(c!.id)) ?? subs.find((x) => open.has(x)) ?? subs.find(stuck) ?? subs.find((x) => x.run?.state === "running") ?? subs.filter((x) => x.run).at(-1);
    for (const x of subs) {
      const b = h("button", `flow-thing ${open.has(x) ? "you" : stuck(x) ? "stuck" : x.run?.state === "done" ? "done" : x.run ? "on" : ""}${x === at ? " at" : ""}`.trim(), x.key);
      b.title = x.run ? x.key : `${x.key}: ${t("flow.eachWaits")}`;
      b.addEventListener("click", (e) => { e.stopPropagation(); this.looked.set(c!.id, x.key); this.fit(); });
      row.append(b);
    }
    const note = h("span", "flow-n", subs.length ? t("flow.through", { no: subs.filter((x) => x.run?.state === "done").length, all: subs.length }) : [t("flow.eachOf", { of: each.of }), ...(each.atOnce > 1 ? [t("flow.eachAtOnce", { no: each.atOnce })] : [])].join(", "));
    el.querySelector(".flow-row")!.append(note);
    room.append(inside);
    // those that every thing has for itself: of the one that is looked at
    const thing: Inside = { id: q.id, s: each.scheme, key: at?.key ?? "", by: at?.by }, crew = this.crew(each.scheme.ais.flatMap((a) => handAt(this.shot!.scheme!, q, a.name, thing) ?? []));
    el.append(...(crew ? [crew] : []), ...(subs.length ? [row] : []), room);
    const place = this.lay(inside, each.scheme, at?.run, 0, { sub: at ?? null, thing });
    return () => {
      const { w, h: height } = place();
      inside.style.cssText = `width:${w}px;height:${height}px;transform:scale(${INSIDE})`;
      room.style.cssText = `width:${Math.ceil(w * INSIDE)}px;height:${Math.ceil(height * INSIDE)}px`;
      return Math.ceil(w * INSIDE) + 34;
    };
  }

  /** The arrows by which something went in this run ("<id>!": past a full valve). */
  private travelled(s: FlowScheme, r: FlowRun | undefined): Set<string> {
    const out = new Set<string>();
    if (!r) return out;
    for (const c of [...r.calls.flatMap((x) => x.came), ...Object.values(r.boxes).flat()]) out.add(c.over ? `${c.arrow}!` : c.arrow);
    const last = r.givens.at(-1);
    if (r.state === "done" && last) for (const a of s.arrows) if (a.from === last.from && a.parcel === last.parcel) { if (a.to === "end") out.add(a.id); else if (a.then === "end") out.add(`${a.id}!`); }
    return out;
  }

  private drawLines(s: FlowScheme, r: FlowRun | undefined, plan: FlowPlan, box: SVGElement, dx: number, width: number, colors: Map<string, string>, dim: (key: string) => boolean, cls: (l: FlowLine) => string) {
    box.setAttribute("width", String(width));
    box.setAttribute("height", String(plan.h));
    const all = svg("g", { transform: `translate(${dx} 0)` });
    // the lines of what has not come yet lie under the others
    for (const l of [...plan.lines].sort((a, b) => Number(b.ids.every(dim)) - Number(a.ids.every(dim)))) {
      const g = svg("g", { class: cls(l) });
      g.append(svg("path", { d: l.d, class: "way" }));
      if (l.tip) g.append(svg("path", { d: l.tip.right ? `M${l.tip.x},${l.tip.y}l-11,-6.5v13z` : `M${l.tip.x},${l.tip.y}l-6.5,-11h13z`, class: "tip", ...(l.tip.fade !== undefined ? { opacity: l.tip.fade } : {}) }));
      if (l.joint) g.append(svg("circle", { cx: l.joint.x, cy: l.joint.y, r: 4.5, class: "tip" }));
      all.append(g);
    }
    for (const [id, at] of plan.valves) {
      const a = s.arrows.find((x) => x.id === id)!, n = Math.min(r?.counts[id] ?? 0, a.rounds!), R = 20, C = 2 * Math.PI * R;
      const g = svg("g", { class: `flow-valve ${colors.get(a.parcel)}${dim(id) && dim(`${id}!`) ? " dim" : ""}`, transform: `translate(${at.x} ${at.y})` });
      const tip = svg("title", {});
      tip.textContent = t("flow.valve", { n, no: a.rounds!, to: this.valveTo(s, a.id) });
      const text = svg("text", { "text-anchor": "middle", y: 4.5 });
      text.textContent = `${n}/${a.rounds}`;
      g.append(tip, svg("circle", { r: 24, class: "ground" }), svg("circle", { r: R, class: "ring" }),
        ...(n ? [svg("circle", { r: R, class: "count", "stroke-dasharray": `${(C * n) / a.rounds!} ${C}`, transform: "rotate(-90)" })] : []), text);
      all.append(g);
    }
    box.replaceChildren(all);
  }

  /** The lines that go through the head of a block, as if they went under it: softly. k: how much of the block is open. */
  private drawVeil(box: SVGElement, all: HeadLine[], w: number, height: number, k: number, cls: (l: HeadLine) => string) {
    box.setAttribute("width", String(w));
    box.setAttribute("height", String(height));
    box.style.opacity = String(k);
    // (beyond both edges: they are cut off there, and stay as strong as the line that goes on)
    box.replaceChildren(...all.map((l) => {
      const g = svg("g", { class: cls(l) });
      g.append(svg("path", { d: `M${l.x},-14L${l.x},0${wire({ x: l.x, y: 0 }, { x: l.to, y: height }).replace(/^M[^LC]*/, "")}L${l.to},${height + 14}`, class: "way" }));
      return g;
    }));
  }

  private valveTo(s: Drawn, id: string) { const all = s.whole ?? s, then = all.arrows.find((a) => a.id === id)?.then; return all.squares.find((q) => q.id === then)?.what ?? t("flow.end"); }

  /** A stage: its head tells who works there and how it stands, under it opens, while the work is there, who lives in it and what is inside. A click turns it
   *  over. next: the one under it. */
  private stage(x: Stage, s: FlowScheme, r: FlowRun | undefined, next?: Stage): { el: HTMLElement; room: HTMLElement; inside: HTMLElement; veil: SVGElement; crew?: HTMLElement; fold: Fold } {
    const mine = this.yours(), { state, why } = stateOf(x, s, r, (c) => mine.some((y) => y.c === c || (!!y.sub && !!c.subs?.includes(y.sub))) || this.asksAt(s, c));
    let fold = this.folds.get(x.name);
    if (!fold) { fold = new Fold((f) => { this.moving.add(f); this.move(); }); this.folds.set(x.name, fold); }
    const f = fold, was = f.open;
    // the user is in one of its chats, or has left something in its field
    const ids = x.squares.flatMap((q) => [q.id, ...(q.each?.scheme.squares.map((y) => y.id) ?? [])]), here = (key: string) => ids.some((id) => key.endsWith(`|${id}`));
    const written = (!!this.grown && here(this.grown)) || [...this.talks].some(([key, y]) => y.written && here(key));
    f.see(state, written || ["work", "you", "stuck", "off"].includes(state)); // where the run stopped stays in sight
    if (f.open && !was) this.still = { of: x.id, at: performance.now(), bring: true };
    else if (!f.open && was && !this.still) { // what the user looks at stays where it is: this stage, or the one under it when its head is out of the view
      const seen = this.canvas.querySelector(`.flow-stage[data-stage="${CSS.escape(x.id)}"]`);
      this.still = { of: !next || (seen && seen.getBoundingClientRect().top >= this.scroll.getBoundingClientRect().top) ? x.id : next.id, at: performance.now(), bring: false };
    }
    const out = r && (state === "done" || state === "old") ? cameOut(x, s, r) : undefined;
    const el = h("div", `flow-stage ${state}${out?.over ? " past" : ""}`), head = h("div", "flow-shead"), turn = h("button", "flow-turn"), room = h("div", "flow-sroom"), inside = h("div", "flow-inside"), veil = svg("svg", { class: "flow-veil" }), faces = h("span", "flow-faces");
    el.dataset.stage = x.id;
    const rounds = Math.max(1, ...(r?.calls ?? []).filter((c) => x.squares.some((q) => q.id === c.square)).map((c) => c.n));
    const crew = this.crew(s.ais.filter((a) => a.home === x.name).map(handOf)), all = x.squares.flatMap((q) => (q.each ? q.each.scheme.squares.flatMap((y) => this.castAt(y, undefined, { id: q.id, s: q.each!.scheme, key: "" })) : this.castAt(q, undefined)));
    faces.append(...[...new Map(all.map((n) => [n.ai, n])).values()].map((n) => { const m = aiMark(this.who(n).info); m.title = this.called(n); return m; }));
    if (x.squares.some((q) => q.who === "")) faces.append(h("i", "flow-me", t("flow.you")));
    if (x.squares.some((q) => q.code)) faces.append(focusMark());
    const TELLS: Record<StageState, string> = { none: t("flow.squares", { n: x.squares.length }), later: t("flow.stageLater"), work: t("flow.runs"), you: t("flow.waitsYou"), stuck: t("flow.stands"), off: t(r?.state === "cut" ? "flow.isCut" : "flow.isStopped"), old: t("flow.stageOld"),
      done: out?.over ? t("flow.stagePast", { no: out.over }) : [t("flow.isDone"), ...(rounds > 1 ? [t("flow.rounds", { n: rounds })] : [])].join(" · ") };
    const tells = h("span", "flow-sstate", why ? `${TELLS[state]}: ${why}` : TELLS[state]), gave = out && this.gaveOut(out.given, s, r!);
    if (why) tells.title = why;
    turn.innerHTML = sign("fold");
    head.append(h("i", "flow-sno", x.no), h("b", "", x.name), faces, tells, ...(gave ? [gave] : []), turn);
    const told = () => { el.classList.toggle("open", f.open); named(turn, t(f.open ? "flow.stageFold" : "flow.stageOpen", { name: x.name })).setAttribute("aria-expanded", String(f.open)); };
    told();
    head.addEventListener("click", (e) => { e.stopPropagation(); this.still = { of: x.id, at: performance.now(), bring: false }; f.turn(); told(); });
    room.append(inside, ...(crew ? [crew] : []));
    el.append(veil, head, room);
    return { el, room, inside, veil, crew, fold: f };
  }
  /** What went on from a stage, in its head: a picture, any other file by its name, else the first line of the words. A click opens that. */
  private gaveOut(g: FlowGiven, s: FlowScheme, r: FlowRun): HTMLElement | undefined {
    const all = thingsIn(g.files), x = all.find((y) => y.model) ?? all.find((y) => y.main.kind === "image") ?? all[0], f = x?.main, line = g.text.split("\n").find((y) => y.trim())?.trim(), pic = x && thingPicture(this.id, this.api, x);
    if ((!f && !line) || (s.parcels.find((p) => p.name === g.parcel)?.content.hidden && !this.over)) return undefined;
    const el = h("button", `flow-sout ${pic ? "pic" : ""} ${x?.model ? "model" : ""}`.trim());
    if (pic) el.append(pic);
    else { if (f) el.innerHTML = sign("file"); el.append(h("span", "", f ? f.name : line)); }
    el.title = f ? t("flow.see", { file: f.name }) : `${g.parcel}: ${line}`;
    el.addEventListener("click", (e) => { e.stopPropagation(); if (x) openThing(this.id, this.page, this.api, x, packOf(s, g, r.givens)); else this.openParcel(s, r, g.parcel, el); });
    return el;
  }
  /** The AIs at a call of a square. */
  private castAt(q: FlowSquare, c: FlowCall | undefined, thing?: Inside): Hand[] {
    const names = q.team?.map((n, i) => (i ? thing?.by?.[n] : c?.by) ?? n) ?? (q.who && !q.each && !q.code ? [c?.by ?? q.who] : []);
    return names.map((n) => this.hand(q, n, thing));
  }
  private hand(q: FlowSquare, name: string, thing?: Inside): Hand { return handAt(this.shot!.scheme!, q, name, thing)!; }
  /** An AI that is at this call, or at something inside of it, asks for a permission. asks: which of them count. */
  private asksAt(s: FlowScheme, c: FlowCall, thing?: Inside, asks = (_seat: string) => true): boolean {
    const q = c.state === "open" ? s.squares.find((x) => x.id === c.square) : undefined;
    if (q?.each) return !!c.subs?.some((x) => x.run?.state === "running" && x.run.calls.some((y) => this.asksAt(q.each!.scheme, y, { id: q.id, s: q.each!.scheme, key: x.key, by: x.by }, asks)));
    return !!q && this.castAt(q, c, thing).some(({ seat }) => { const w = this.shot!.workers[seat], st = w && this.states.get(w.id); return asks(seat) && !!st?.running && st.state === "wait"; });
  }
  /** A command as the user reads it: the scheme's own folder by its name. */
  private command(words: string) { return words.replace(/\{folder\}/g, () => `workflow/${this.shot!.name}`); }
  /** Where the view looks, from where it begins to. */
  private get eye(): Eye {
    const s = this.scroll;
    if (!this.home) return { x: 0, y: 0 };
    return s.clientWidth === this.view.w && s.clientHeight === this.view.h ? { x: s.scrollLeft - this.home.x, y: s.scrollTop - this.home.y } : this.last;
  }
  private look({ x, y }: Eye = { x: 0, y: 0 }) {
    const left = x + (this.home?.x ?? 0), top = y + (this.home?.y ?? 0);
    if (Math.abs(this.scroll.scrollLeft - left) >= 1) this.scroll.scrollLeft = left; // (a smooth way there is not broken off for nothing)
    if (Math.abs(this.scroll.scrollTop - top) >= 1) this.scroll.scrollTop = top;
  }
  /** This part comes into view, smoothly. Only the hand takes the scheme off the edges of the view: here it stays as far as it fills it. */
  private bring(el: HTMLElement, block: "start" | "center") {
    const { x, y } = this.home ?? { x: 0, y: 0 }, s = this.scroll, a = el.getBoundingClientRect(), b = s.getBoundingClientRect(), vh = s.clientHeight - this.covered;
    const lx = a.left - b.left, side = lx < 0 || a.width > s.clientWidth ? lx : Math.max(0, lx + a.width - s.clientWidth), most = (whole: number, view: number, from: number, to: number) => Math.max(from, Math.min(to, from + whole - view));
    const top = s.scrollTop + a.top - b.top - (block === "center" ? Math.max(0, (vh - a.height) / 2) : 0), left = s.scrollLeft + side;
    s.scrollTo({ top: most(this.high, vh, y, top), left: s.classList.contains("fits-x") ? x : most(s.scrollWidth - s.clientWidth, s.clientWidth, x, left), behavior: "smooth" });
  }
  /** Scrolls so that the stage that opens or folds stays where it was, or comes to the upper part of the view. */
  private hold(at: number) {
    const s = this.still, el = s && this.canvas.querySelector<HTMLElement>(`.flow-stage[data-stage="${CSS.escape(s.of)}"]`);
    if (!s || !el) return;
    const view = this.scroll.getBoundingClientRect(), y = el.getBoundingClientRect().top - view.top, from = s.from ??= y;
    const to = s.bring ? Math.max(14, Math.min(from, view.height * 0.3)) : from;
    this.scroll.scrollTop += y - (from + (to - from) * ease(along(s.at, at)));
  }

  /** A participant's look: of its own shade in the run, before it by its place among those of its kind. */
  private who(x: Hand): { info: Pick<MemberInfo, "kind" | "tint" | "sub">; cls: string; name: string } {
    const info = this.shot!.workers[x.seat] ?? { kind: x.ai.kind, tint: allAis(this.shot!.scheme!).filter((a) => a.kind === x.ai.kind).indexOf(x.ai) };
    return { info, cls: familyClass(info), name: this.called(x) };
  }
  /** What a participant is called: in a run with the number of its copy, "Ann-2" (and of several of one participant "Ann-2.3"). */
  private called({ name, seat, ai }: Hand): string {
    const { workers, copy } = this.shot!;
    return copy === undefined ? name : workers[seat]?.name ?? (name === ai.name ? `${name}-${copy}` : `${ai.name}-${copy}.${name.slice(ai.name.length + 1)}`);
  }
  private oval(x: Hand): HTMLElement {
    const { info, cls } = this.who(x), b = h("button", `flow-ai ${cls}`);
    b.append(aiMark(info), h("span", "", this.called(x)));
    b.addEventListener("click", (e) => { e.stopPropagation(); this.openAi(x, b); });
    this.ovals.push({ el: b, hand: x });
    this.tellOvals();
    return b;
  }
  /** Those who live in a stage, or in the scheme of a thing: a row under its head. */
  private crew(all: Hand[]): HTMLElement | undefined {
    if (!all.length) return undefined;
    const el = h("div", "flow-crew");
    el.append(...all.map((x) => this.oval(x)));
    return el;
  }
  /** The seats of a run that were called, and those whose call waits for a place or for memory. */
  private get calledNow(): { asked: Set<string>; waits: Set<string> } {
    const asked = new Set<string>(), waits = new Set<string>(), s = this.shot?.scheme, r = this.shot?.run;
    const walk = (s_: FlowScheme, calls: FlowCall[], q?: FlowSquare, x?: FlowSub) => { for (const c of calls) {
      const own = s_.squares.find((y) => y.id === c.square);
      if (own?.each) { for (const sub of c.subs ?? []) walk(own.each.scheme, sub.run?.calls ?? [], own, sub); continue; }
      if (own) for (const hand of this.castAt(own, c, q && x && { id: q.id, s: s_, key: x.key, by: x.by })) { if (c.askedAt) asked.add(hand?.seat); else if (c.state === "waiting" && c.place) waits.add(hand?.seat); }
    } };
    if (s && r) walk(s, r.calls);
    return { asked, waits };
  }
  /** While a run goes on: whose program is open now, who has done its part, who waits to begin, who was not called yet. */
  private tellOvals() {
    const { asked, waits } = this.calledNow;
    for (const { el, hand } of this.ovals) {
      const w = this.shot?.run?.state === "running" ? this.shot.workers[hand.seat] : undefined, on = !!w && !!this.states.get(w.id)?.running;
      el.classList.toggle("alive", on);
      const past = !!w && !on && asked.has(hand.seat);
      el.classList.toggle("past", past && !waits.has(hand.seat));
      el.title = on ? t("flow.aiAlive") : this.shot?.run?.state === "running" && waits.has(hand.seat) ? t("flow.aiWaits") : past ? t("flow.aiPast") : "";
    }
  }

  /** The start with the task, the end with what came out. */
  private pill(id: "start" | "end", s: FlowScheme, r: FlowRun | undefined, sub?: FlowSub | null): HTMLElement {
    const el = h("div", `flow-pill ${id}`);
    const g = id === "start" ? r?.givens[0] : r?.state === "done" ? r.givens.at(-1) : undefined;
    el.append(h("b", "", sub !== undefined && id === "start" ? sub?.key ?? s.input : t(id === "start" ? "flow.start" : "flow.end")));
    const say = (text: string) => { const c = h("button", "flow-chip", text); c.addEventListener("click", (e) => { e.stopPropagation(); this.openParcel(s, r, g!.parcel, c); }); el.append(c); };
    if (g?.text) say(t(id === "start" ? "flow.task" : "flow.words"));
    if (g?.files.length) say(t("flow.files", { n: g.files.length }));
    if (id === "end" && g && !g.text && !g.files.length) say(g.parcel);
    if (id === "start" && !g) el.append(h("span", "flow-dim", holdsLine(s.parcels.find((p) => p.name === s.input)!)));
    el.classList.toggle("dim", id === "end" && !!r && !g);
    return el;
  }

  /** thing: the one of a "for each" it is drawn for. */
  private square(s: FlowScheme, q: FlowSquare, r: FlowRun | undefined, thing?: Inside): HTMLElement {
    const calls = r?.calls.filter((c) => c.square === q.id) ?? [], c = calls.at(-1), on = this.shot?.run?.state === "running" && r?.state === "running" && c && c.state !== "done" ? c : undefined; // (what is inside a "for each" stands with the run around it)
    const cast = this.castAt(q, c, thing), el = h("div", `flow-sq ${q.each ? "each" : q.code ? "code" : q.team ? "team" : cast.length ? this.who(cast[0]).cls : "you"}`), row = h("div", "flow-row");
    el.dataset.square = q.id;
    if (q.each) row.append(h("b", "flow-what", q.what));
    else if (q.code) row.append(focusMark(), h("b", "", "Focus"), h("span", "flow-what", q.what));
    else if (q.team) {
      // everyone of the team in their colour, and the colours of all of them behind
      const under = h("div", "flow-under");
      under.append(...cast.map((n) => h("i", this.who(n).cls)));
      el.append(under);
      row.append(...cast.map((n) => { const m = h("span", `flow-one ${this.who(n).cls}`); m.append(aiMark(this.who(n).info), h("b", "", this.called(n))); return m; }), h("i", "flow-gap"));
    }
    else if (q.who) row.append(aiMark(this.who(cast[0]).info), h("b", "", this.called(cast[0])), h("span", "flow-what", q.what));
    else row.append(h("i", "flow-me", t("flow.you")), h("b", "flow-what", q.what));
    // at the right end, one over the other: which round it is, how much was said
    const side = h("span", "flow-side");
    if (c && c.n > 1) side.append(h("span", "flow-n", t("flow.round", { no: c.n })));
    if (q.sees) { const lock = named(h("i", "flow-lock"), t("flow.seesOnly")); lock.innerHTML = sign("lock"); side.append(lock); }
    row.append(side);
    el.append(row);
    if (q.team) el.append(h("div", "flow-what together", q.what));
    if (cast.length && r) this.talk(el, row, q, r, on, cast, thing);
    if (q.code?.argv) { const cmd = h("code", "flow-cmd", this.command(q.code.argv.join(" "))); cmd.title = cmd.textContent!; el.append(cmd); }
    if (q.code?.tool) { const x = q.code.tool, tool = h("code", "flow-cmd", x.name); tool.title = [x.name, ...(x.set ? [JSON.stringify(x.set)] : [])].join(" "); el.append(tool); }
    el.classList.toggle("dim", !!r && !c);
    if (!on || (q.each && !on.trouble)) return el;
    if (!q.who && on.state === "open") {
      const key = `${r!.no}.${on.id}`;
      let y = this.you.get(key);
      if (!y) { y = new PersonSquare(this.id, this.page, this.api, s, r!, q, on, this.drafts.get(key), (d) => this.keepAnswer(key, on.id, d)); this.you.set(key, y); } else y.renew(on);
      y.onSize = () => this.fit();
      y.points(this.at, this.pointsOf(on.id), { let: this.letBe, drafts: this.drafts, begun: this.timeStands, by: (who) => this.named([who]).nodes });
      el.classList.add("wait");
      el.classList.toggle("timed", !!q.wait);
      row.append(h("span", "flow-now", t("flow.waitsYou")));
      this.slots.push({ el, root: y.root });
      return el;
    }
    const line = h("div", "flow-doing"), shows: HTMLElement[] = [], talk = el.querySelector(".flow-talk");
    if (on.trouble) { el.classList.add("stuck"); line.textContent = on.trouble.k === "limit" ? t("flow.limitTill", { time: on.trouble.text }) : t("flow.standsWhy", { why: on.trouble.text }); line.title = on.trouble.text; if (on.trouble.k !== "limit") shows.push(h("div", "flow-mends", this.shot!.leads ? t("flow.mends", { who: this.shot!.leads }) : t("flow.mendsNone"))); }
    else if (on.place?.kind === "memory" || on.queue?.free !== undefined) line.append(h("span", "flow-soon", waitsFor("memory", on.place?.free ?? on.queue?.free)), ` ${t("flow.beginsItself")}`);
    else if (q.code && on.state !== "waiting") { el.classList.add("busy"); line.textContent = on.queue ? waitsFor("program") : t("flow.computes"); }
    else if (on.state === "waiting") { const late = cast.filter((n) => { const st = this.states.get(this.shot!.workers[n.seat]?.id ?? ""); return !!st?.running && st.state === "busy"; }).map((n) => this.called(n)); line.textContent = on.place ? waitsFor(on.place.kind) : late.length ? t("flow.lastTurn", { who: late.join(", ") }) : t("flow.queued"); }
    else {
      el.classList.add(cast.some((n) => this.asking.has(this.shot!.workers[n.seat]?.id ?? "")) ? "asks" : "busy");
      for (const n of cast) {
        const w = this.shot!.workers[n.seat];
        if (!w) continue;
        const one = q.team ? h("span", "") : line;
        if (q.team) line.append(one);
        const asks = this.asking.get(w.id);
        if (asks) {
          const b = h("button", "flow-show", t("flow.showConsole"));
          b.addEventListener("click", (e) => { e.stopPropagation(); this.onConsole?.(w.id); });
          one.append(asks.el = h("span", "flow-soon"));
          shows.push(b);
          continue;
        }
        this.doings.set(w.id, { el: one, ...(q.team ? { name: this.called(n) } : {}) });
      }
    }
    if (talk) talk.before(line, ...shows); else el.append(line, ...shows);
    this.tellDoings();
    this.tellAsked();
    return el;
  }
  /** Who of them waits for the user in its console: its square says so, for how long and with what, and brings the console out. */
  tellAsks() {
    const now = this.workers.map((m) => m.id).filter((mid) => this.question?.(mid) !== undefined), was = [...this.asking.keys()];
    for (const mid of was) if (!now.includes(mid)) this.asking.delete(mid);
    for (const mid of now) if (!was.includes(mid)) this.asking.set(mid, { since: Date.now() });
    clearInterval(this.clock);
    if (now.length) this.clock = window.setInterval(() => this.tellAsked(), 20_000);
    if (now.length !== was.length || now.some((mid) => !was.includes(mid))) this.fit(); else this.tellAsked();
  }
  private tellAsked() {
    for (const [mid, { since, el }] of this.asking) if (el) el.textContent = [t("flow.asksYou", { time: took(Date.now() - since) }), this.question?.(mid)].filter(Boolean).join(": ");
  }
  /** The remarks that belong to a call of the user. */
  private pointsOf(call: number): FlowCasePoint[] { const c = this.shot?.case, ids = c?.yours[call] ?? []; return c?.points.filter((p) => ids.includes(p.id)) ?? []; }
  /** What the AIs at work do now, in a few words. */
  private tellDoings() {
    for (const [mid, { el, name }] of this.doings) {
      const st = this.states.get(mid), does = st?.running ? doingText(st, false, true, false) : t("member.starting"), text = !name ? does : st?.running && st.state !== "busy" ? "" : `${name}: ${does}`;
      if (el.textContent !== text) el.textContent = text;
    }
  }

  // ---- the chats of the squares ----

  /** The chat of a square of AIs: a few lines while it is at work; a click on the square lets it grow, a click past it makes it small. */
  private talk(el: HTMLElement, row: HTMLElement, q: FlowSquare, r: FlowRun, on: FlowCall | undefined, cast: Hand[], thing?: Inside) {
    const says = r.chats?.[q.id]?.says ?? [], no = this.at, live = this.shot!.run!.state === "running" && r.state === "running", key = `${this.shot!.run!.no}|${r.first ?? 0}|${q.id}`;
    let x = this.talks.get(key);
    const held = this.grown === key && !!x?.written; // what is being written does not go from under the hands, even when the work there is over
    if (!live && !says.length && !held) return;
    if (!x) {
      const box = x = new TalkBox(this.id, this.page, this.api, {
        draft: this.drafts.get(key), keep: (d) => this.drafts.set(key, d),
        send: (text, files) => this.api.flowSay(this.id, no, q.id, this.calls.get(key), text, files),
        moves: () => { this.moving.add(box); this.move(); }, less: () => this.grow(undefined), room: () => this.scroll.clientHeight - this.covered,
      });
      this.talks.set(key, box);
    }
    this.casts.set(key, cast.flatMap((n) => this.shot!.workers[n.seat]?.id ?? []));
    this.calls.set(key, r.calls.filter((c) => c.square === q.id).at(-1)?.id ?? (r.first ? r.calls.at(-1)?.id : undefined));
    const next = !on || on.state !== "open", hears = next ? [] : cast.flatMap((n) => { const w = this.shot!.workers[n.seat]; return w && this.shot!.hears[no]?.includes(w.id) ? [w] : []; });
    x.set({ says, who: (n) => this.who(this.hand(q, n, thing)), works: !!on && on.state === "open", writes: live || held,
      hears: hears.length && cast.length === 1 ? h("div", "") : hearLine(hears, t(!live ? "flow.hearDone" : on ? "flow.hearStands" : r.calls.some((c) => c.square === q.id) ? "flow.hearOver" : "flow.hearLater")),
      hint: t(next ? "flow.sayNext" : cast.length > 1 ? "flow.sayThem" : "flow.sayIt", { who: this.called(cast[0]) }) });
    const mark = h("i", "flow-chatmark");
    mark.innerHTML = sign("chat");
    mark.append(says.length ? String(says.length) : "");
    row.querySelector(".flow-side")!.append(mark);
    el.dataset.talk = key;
    el.append(x.root);
    el.classList.toggle("grown", this.grown === key);
    el.addEventListener("click", () => this.grow(key));
    if (!live) return;
    // files dropped on the square go into its field
    const chat = x;
    el.addEventListener("dragover", (e) => { e.preventDefault(); e.stopPropagation(); });
    el.addEventListener("drop", (e) => { e.preventDefault(); e.stopPropagation(); this.grow(key); chat.drop(Array.from(e.dataTransfer?.files ?? [])); });
  }
  private grow(key: string | undefined) {
    if (this.grown === key) return;
    this.still = undefined;
    const was = this.grown;
    this.grown = key;
    for (const el of Array.from(this.canvas.querySelectorAll<HTMLElement>(".flow-sq[data-talk]"))) el.classList.toggle("grown", el.dataset.talk === key);
    if (was) this.talks.get(was)?.grow(false);
    if (key) { this.closeCard(); this.talks.get(key)?.grow(true); }
    this.keepHeld();
  }
  /** A press past the grown square makes it small again; what was opened from it (a picture, the voice models) lies over everything. */
  private readonly outside = (e: PointerEvent) => {
    if (e.target === this.scroll && (e.offsetX >= this.scroll.clientWidth || e.offsetY >= this.scroll.clientHeight)) return; // the frame is scrolled by its bar
    if (this.grown && !(e.target as Element).closest?.(".voice-pop, .chat-view, .mark-window, .flow-copies, .flow-strip-bar, .flow-tellcard, .flow-case") && (e.target as Element).closest?.<HTMLElement>(".flow-sq[data-talk]")?.dataset.talk !== this.grown) this.grow(undefined);
  };
  /** So much of its lower edge lies under the folded video (frames.ts). */
  private get covered() { return parseFloat(this.root.style.getPropertyValue("--covered")) || 0; }
  /** Heights on their way: a step of each, then the whole scheme by them; the grown square is kept in view. */
  private move() {
    if (this.frame) return;
    const step = (at: number) => {
      this.frame = 0;
      const more = [...this.moving].filter((x) => x.step(at) || (this.moving.delete(x), false));
      if (!this.stale && this.canvas.isConnected) {
        this.place();
        this.hold(at);
        const el = this.grown && this.canvas.querySelector<HTMLElement>(".flow-sq.grown");
        if (el) { const a = el.getBoundingClientRect(), b = this.scroll.getBoundingClientRect(), low = a.bottom + 14 + this.covered - b.bottom; if (low > 0) this.scroll.scrollTop += Math.min(low, Math.max(0, a.top - b.top - 14)); }
      }
      if (more.length) { this.frame = requestAnimationFrame(step); return; }
      const then = this.settled;
      this.still = this.settled = undefined;
      then?.();
    };
    this.frame = requestAnimationFrame(step);
  }

  /** The user's square became higher or lower, or there is something new: everything is drawn anew, the keyboard stays in its field. */
  private fit() {
    const at = document.activeElement as HTMLElement | null, eye = this.eye, sel = at instanceof HTMLTextAreaElement ? [at.selectionStart, at.selectionEnd] as const : undefined;
    const lines = Array.from(this.canvas.querySelectorAll<HTMLElement>("textarea, .voice-ghost"), (x) => [x, x.scrollTop] as const).filter(([, y]) => y);
    const s = getSelection(), marked = s?.type === "Range" && s.anchorNode && s.focusNode && this.canvas.contains(s.anchorNode) && !sel ? [s.anchorNode, s.anchorOffset, s.focusNode, s.focusOffset] as const : undefined;
    this.draw();
    if (marked?.[0].isConnected && marked[2].isConnected) s!.setBaseAndExtent(...marked);
    this.look(eye);
    if (this.sought && Date.now() < this.sought.until) this.sought.show(); else this.sought = undefined;
    for (const [x, y] of lines) x.scrollTop = y;
    if (at?.isConnected && at !== document.activeElement && this.canvas.contains(at)) { at.focus({ preventScroll: true }); if (sel) (at as HTMLTextAreaElement).setSelectionRange(...sel); }
  }

  // ---- what a click opens ----

  private closeCard() { this.card?.close(); }
  /** A card over the scheme, by what was clicked. */
  private openCard(at: HTMLElement, title: Node, body: Node[], cls = "") {
    this.closeCard();
    const el = h("div", `flow-card ${cls}`.trim()), top = h("header"), x = named(h("button", "flow-x", "×"), t("flow.close"));
    top.append(title, x);
    const inner = h("div", "flow-cbody");
    inner.append(...body);
    el.append(top, inner);
    this.root.append(el);
    const key = (e: KeyboardEvent) => { if (e.key === "Escape" && !this.page.querySelector(".chat-view, .mark-window")) { e.stopPropagation(); close(); } };
    const close = () => { el.remove(); document.removeEventListener("keydown", key, true); if (this.card?.el === el) this.card = undefined; };
    x.addEventListener("click", close);
    document.addEventListener("keydown", key, true);
    this.card = { el, close };
    const place = this.root.getBoundingClientRect(), a = at.getBoundingClientRect(), b = el.getBoundingClientRect(), under = a.bottom + 8 - place.top;
    el.style.left = `${Math.max(8, Math.min(a.left + a.width / 2 - b.width / 2 - place.left, place.width - b.width - 8))}px`;
    const least = this.head.offsetHeight + 8, most = place.height - b.height - 8;
    el.style.top = `${Math.max(least, Math.min(most, under <= most ? under : a.top - place.top - b.height - 8))}px`;
  }

  private openParcel(s: FlowScheme, r: FlowRun | undefined, name: string, at: HTMLElement) {
    const p = s.parcels.find((x) => x.name === name)!;
    this.openCard(at, h("b", "", name), [givensView(this.id, this.page, this.api, s, p, r?.givens ?? [], r?.calls, this.over)], parcelColors(s).get(name));
  }
  private openAi(x: Hand, at: HTMLElement) {
    const { ai } = x, { info, cls } = this.who(x), w = this.shot!.workers[x.seat], st = w && this.states.get(w.id);
    const title = h("b", "flow-who"), model = st?.model?.name ?? ai.model ?? "", effort = st?.model?.effort ?? ai.effort ?? "";
    title.append(aiMark(info), this.called(x));
    const con = h("button", "flow-console", t("member.console")) as HTMLButtonElement;
    con.disabled = !w;
    if (!w) con.title = t("flow.noConsole");
    con.addEventListener("click", () => { this.closeCard(); this.onConsole?.(w!.id); });
    this.openCard(at, title, [h("div", "flow-by", [familyName(ai.kind), model || t("flow.ownModel"), effort].filter(Boolean).join(" · ")), ...(x.home ? [h("div", "flow-by", t("flow.livesIn", { block: x.home }))] : []), h("div", "flow-text prompt", ai.prompt), con], cls);
  }

  dispose() { clearInterval(this.clock); for (const x of [...this.you.values(), ...this.talks.values()]) x.dispose(); this.closeCard(); this.places.close(); this.strip.dispose(); cancelAnimationFrame(this.frame); document.removeEventListener("pointerdown", this.outside, true); }
}
