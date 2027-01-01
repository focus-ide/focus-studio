// The Workflow frame: the scheme that is open in the tab, drawn as its file builds it, and its run on the same drawing - who works,
// what went where, how often the work came back, the user's square with its buttons. Main sends everything anew at each change; here
// it is only drawn. A click on a parcel's name shows what is in it, one on an AI its prompt, model and console.
import type { FlowAi, FlowCall, FlowCasePoint, FlowGiven, FlowLet, FlowRun, FlowScheme, FlowShot, FlowSquare, FlowSub, FlowTime } from "../../flowTypes.js";
import type { AiPick, MemberInfo, MemberState } from "../../tabTypes.js";
import { confirmYesNo, showError } from "../confirmDialogs.js";
import { refsRead } from "../boardRefs.js";
import { cacheGet, cachePut } from "../cache.js";
import { h, named, words } from "../helpers.js";
import { t } from "../i18n.js";
import { familyName } from "../llmIcons.js";
import { doingText, familyClass, menuRows, popup } from "../members.js";
import { type Desk, withLine } from "../remarks.js";
import { aiMark } from "../subs.js";
import type { FlowApi } from "./flowApi.js";
import { CaseBox, programNodes } from "./flowCase.js";
import type { CodeEyes, CodeThing } from "./flowCode.js";
import { type CodeAt, FlowCodeView } from "./flowCodeView.js";
import { CopyTabs } from "./flowCopies.js";
import { EXPERT, FlowExperts, GOLD, RED } from "./flowExperts.js";
import { allAis, type Hand, handAt, handOf, type Inside, stagesAround } from "./flowHomes.js";
import { aiDisc, CODE, DONE, expertMark, type Hue, hueOf, signDisc, STAGE_HUE, YOU, youDisc } from "./flowDiscs.js";
import { type Draft, Drafts } from "./flowDrafts.js";
import { type Disc, type FlowPlan, Plans, type Size, type Stroke } from "./flowLayout.js";
import { lookAt, slide } from "./flowSlide.js";
import { Made } from "./flowMade.js";
import { Fold, MOVE_MS, type Moving, still } from "./flowMoves.js";
import { fileTile, givensView, holdsLine, openThing, packOf, parcelChip, parcelColors, sign, took } from "./flowParts.js";
import { panByHand } from "../pan.js";
import { PersonSquare } from "./flowPerson.js";
import { ResultBox } from "./flowResult.js";
import { mainAt } from "./flowOutcome.js";
import { BackList, type BackDeeds, watchCards } from "./flowWatch.js";
import { FlowField } from "./flowField.js";
import { bundles, type Head, type Line, type Name, roadsOf, type Scene, sceneOf } from "./flowScene.js";
import { Places, waitsFor } from "./flowSlots.js";
import { reasonOf } from "./flowRemarks.js";
import { cameOut, lately, type Level, openCalls, overtaken, STAGE, type Stage, stagesOf, type StageState, stateOf } from "./flowStages.js";
import { TalkBox } from "./flowTalk.js";
import { hearLine, shutIn, TellStrip } from "./flowTell.js";

/** The scheme is not drawn smaller than that: it is scrolled then. */
const LEAST = 0.68;
/** So long a step that comes into view is held to while everything is still drawn anew. */
const SOUGHT_MS = 1200;
/** A scheme inside of a square is drawn smaller. */
const INSIDE = 0.84;
/** How the parts are laid out, by how wide the frame is, the first that fits: the least and the most of a card at work and of the others, and their share of
 *  the frame; whether a line has room beside its name; how wide what comes back swings out; the share of steps side by side. */
const WAYS: { from: number; big: [number, number, number]; mid: [number, number, number]; wide: boolean; far: number; row: number }[] = [
  { from: 1180, big: [600, 700, 0.46], mid: [480, 560, 0.38], wide: true, far: 0.3, row: 0.7 },
  { from: 900, big: [540, 640, 0.52], mid: [430, 520, 0.43], wide: true, far: 0.22, row: 0.69 },
  { from: 760, big: [470, 560, 0.5], mid: [390, 470, 0.41], wide: true, far: 0.1, row: 0.64 },
  { from: 0, big: [470, 640, 0.66], mid: [400, 520, 0.54], wide: false, far: 0.14, row: 0.76 },
  { from: 0, big: [440, 440, 0], mid: [370, 370, 0], wide: false, far: 0.06, row: 0 },
];
const WAY_INSIDE: (typeof WAYS)[number] = { from: 0, big: [430, 430, 0], mid: [360, 360, 0], wide: false, far: 0.12, row: 0 };
/** The same in points. */
interface How { view: number; big: number; mid: number; row: number; wide: boolean; far: number }
/** The glow of a ribbon: how broad its strokes are, how strong each is. */
const GLOW = [[40, 0.016], [34, 0.02], [28, 0.026], [22.5, 0.035], [17.5, 0.05], [13, 0.075], [9.5, 0.12]], GLOW_BACK = [[13, 0.04], [9, 0.07], [6, 0.12]];
/** Side by side: so many at most, how wide each is at least, what lies between them; in a scheme inside of a step. */
const ABREAST = 4, SIDE_LEAST = 240, SIDE_APART = 74, INNER_WIDE = 560;
/** For how high a card what was made is drawn. */
const BIG_HIGH = 158, MID_HIGH = 112, FOLD_HIGH = 84, LOW_HIGH = 44;
/** A card that has nothing to show yet is as wide as its words, all of them alike, between these. */
const CALM = [250, 400];
/** So high is a step of a run from its first words or picture on: two lines of its words, who and which round. (Till then it is as large as it was before: at work it glows, it does not grow.) */
const STEP_HIGH = 118;
/** ... and so much under it for the row of its microskills, with what lies between. */
const MICROS_GAP = 8;
/** So many letters said there are not worth a larger one. */
const FEW = 36;
/** What comes back: warm, a tint for each road that runs beside another. (Where something has come back it is a whole line, not dots.) */
const BACK = ["#ffd07a", "#ff9a6b", "#f58fb8", "#d5e27c", "#f4e3c1"], LIGHT_MS = 1100;
/** big: it waits for the user; mid; low: a program; end: the result. (At work a step is no larger than before and after: the scheme stands still while the work goes through it.) */
type Kind = "big" | "mid" | "low" | "end";
interface Manners { kind: Kind; of: number }
interface StageLook { state: StageState; tells: string; why?: string; gave?: FlowGiven; past: boolean }
/** What comes into view from its beginning leaves so much of what is over it. */
const ABOVE = 34;
let hueNo = 0;
/** Where the words of a card begin: after its discs. */
const wordsFrom = (el: HTMLElement) => { const b = el.querySelector<HTMLElement>(":scope > .flow-top > .flow-body"); return b ? parseFloat(getComputedStyle(b).paddingLeft) : 0; };
const tick = () => { const el = h("i", "flow-tick"); el.innerHTML = sign("pick"); return el; };
/** The beginning of what was said, without its marks, up to so many letters; whole sentences when they fit. */
function quote(text: string, most: number): string {
  const plain = text.replace(/```[\s\S]*?```/g, " ").replace(/^\s*(?:#+|[-*•]|\d+[.)])\s+/gm, "").replace(/\*\*|__|`/g, "").replace(/\s+/g, " ").trim();
  if (plain.length <= most) return plain.replace(/[.\s]+$/, "");
  const cut = plain.slice(0, most), end = Math.max(cut.lastIndexOf(". "), cut.lastIndexOf("! "), cut.lastIndexOf("? "));
  return end > most * 0.45 ? cut.slice(0, end + 1).replace(/\.$/, "") : `${cut.replace(/[\s,.:;–—-]+\S*$/, "")}…`;
}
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

interface Eye { x: number; y: number }

/** The draft of why the work is to go back, written in the card of those who look on; without a part: of all such cards of a run. */
const backOf = (run: number, to?: string) => `back ${run} ${to ?? ""}`;
/** So many schemes of a tab stand side by side in the head at most. */
const NAMES = 4;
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
  /** The schemes of the tab side by side, when there are several: in place of the name. */
  private readonly namesEl = h("span", "flow-looks flow-names");
  private namesAre = "";
  private readonly stateEl = h("span", "flow-state");
  private readonly changedEl = h("span", "flow-changed", t("flow.changed"));
  private readonly stopBtn = h("button", "flow-stop", t("chat.stop"));
  private readonly goOnBtn = h("button", "flow-goon", t("flow.goOn"));
  /** The scheme as squares or as code: the user's choice, kept for the tab. Its eye: where the squares were looked at when the code came in their place. */
  private readonly looks = h("div", "flow-looks");
  private readonly code: FlowCodeView;
  private asCode: boolean;
  private lookedAt?: Eye;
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
  /** Where what an AI does is told: one alone with its name, several with a dot in the colour of their discs. All of them have one line together, whatever
   *  is told: a card at work does not grow by it. */
  private readonly doings = new Map<string, { el: HTMLElement; name: string; alone: boolean }>();
  /** The small discs of those who live in the scheme and in its stages. */
  private discs: { el: HTMLElement; hand: Hand }[] = [];
  /** Arrows by which something has just gone. */
  private readonly lights = new Set<string>();
  /** The lights that run there, by their lines: they go on when the scheme is drawn anew. */
  private readonly sparks = new Map<string, HTMLElement>();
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
  private readonly copies: CopyTabs;
  private readonly places = new Places((kind, n) => this.api.flowPlaces(this.id, kind, n));
  /** The experts of the scheme: their steps and the cards of those that others ask. */
  readonly experts: FlowExperts;
  /** Under the tabs: the case of the run that is looked at and the word to all who work in it. */
  private readonly strip: TellStrip;
  private readonly kase: CaseBox;
  private readonly moving = new Set<Moving>();
  /** What is done when the heights have changed. */
  private settled?: () => void;
  /** The user's step that is coming into view: what is drawn anew meanwhile, its pictures as they load, does not stop it half way. */
  private sought?: { until: number; show: () => void };
  private frame = 0;
  /** Places the parts of the drawing by their heights as they are now. all: false: only a chat grows. */
  private place: (all?: boolean) => void = () => undefined;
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
    this.experts = new FlowExperts(id, api);
    this.copies = new CopyTabs(id, api, (no) => { if (no !== this.at) api.flowShow(id, no); }, (no) => api.flowClose(id, no));
    this.stopBtn.addEventListener("click", () => {
      const no = this.shot?.run?.no, name = this.shot?.copies.find((c) => c.no === no)?.title ?? this.shot?.name ?? "";
      if (no) void confirmYesNo(t("flow.stopQ", { name }), t("flow.stopText")).then((yes) => { if (yes) api.flowStop(id, no); });
    });
    this.goOnBtn.addEventListener("click", () => void this.goOn());
    const nameBox = h("span", "flow-namebox");
    nameBox.append(this.nameEl);
    const key = `flow.look.${home.toLowerCase()}`;
    this.asCode = cacheGet(key) === "code";
    for (const code of [false, true]) {
      const b = h("button", "", t(code ? "flow.asCode" : "flow.asScheme"));
      b.title = t(code ? "flow.asCodeTip" : "flow.asSchemeTip");
      b.addEventListener("click", () => { if (this.asCode === code) return; cachePut(key, code ? "code" : "scheme", 0); this.turnLook(code); });
      this.looks.append(b);
    }
    this.code = new FlowCodeView({
      card: (at) => this.codeCard(at), shut: () => this.grow(undefined), atWork: (id) => !!this.shot?.run?.calls.some((c) => c.square === id && c.state !== "done"),
      parcel: (name, each, at) => { const x = this.partOf(each); if (x) this.openParcel(x.s, x.r, name, at); },
      ai: (ais, each, at) => { const x = this.handOfLine(ais, each); if (x) this.openAi(x, at); },
      thing: (each, thing) => { const c = this.shot?.run?.calls.filter((x) => x.square === each).at(-1); if (c) { this.looked.set(c.id, thing); this.fit(); } },
      picture: (given, no) => fileTile(id, page, api, given.files[no], packOf(this.shot!.scheme!, given, this.shot!.run!.givens)),
    });
    this.code.root.addEventListener("click", () => this.closeCard());
    this.head.append(h("span", "frame-title", "Workflow"), this.stateEl, this.namesEl, nameBox, this.places.root, this.changedEl, this.looks, this.goOnBtn, this.stopBtn);
    this.ground.append(this.canvas);
    this.scroll.append(this.ground);
    this.strip = new TellStrip(id, page, api, this.drafts, () => this.showCase(this.kase.root.hidden));
    this.kase = new CaseBox(id, page, api, { let: this.letBe, drafts: this.drafts, begun: this.reasonBegun, who: (names, square) => this.named(names, square), goTo: (square) => this.goTo(square), close: () => this.showCase(false) });
    this.root.append(this.head, this.copies.root, this.strip.root, this.faults, this.scroll, this.code.root, this.strip.card, this.kase.root, this.aside, this.toNow);
    panByHand(this.scroll);
    for (const e of ["wheel", "pointerdown", "keydown"]) this.scroll.addEventListener(e, () => { this.sought = undefined; }, { passive: true, capture: true });
    this.scroll.addEventListener("scroll", () => { this.last = this.eye; this.tellNow(); }, { passive: true });
    this.toNow.innerHTML = `${sign("up")}<span></span>`;
    this.toNow.hidden = true;
    new ResizeObserver(() => { this.root.style.setProperty("--under", `${this.strip.root.offsetTop + this.strip.root.offsetHeight}px`); }).observe(this.strip.root);
    // a name that was lit when all was drawn anew may lie elsewhere now
    this.scroll.addEventListener("pointerover", (e) => { if (this.lit && !this.lit.el.contains(e.target as Node)) { this.lit.off(); this.lit = undefined; } });
    new ResizeObserver(() => { if (!this.shown || this.coded) return; if (Math.abs(this.scroll.clientWidth - this.wide) > 1) this.draw(); else if (!this.stale) this.place(); }).observe(this.scroll);
    this.canvas.addEventListener("click", () => this.closeCard());
    document.addEventListener("pointerdown", this.outside, true);
    void api.flowGet(id, false).then((s) => { if (!this.shot && s) this.set(s); }).catch(() => undefined);
    this.drawHead();
  }

  /** The person sees the frame or not. */
  setShown(on: boolean) {
    const came = on && !this.shown;
    this.shown = on;
    if (!on) { this.code.setShown(false); this.closeCard(); this.places.close(); this.grow(undefined); this.strip.open(false); }
    if (!came) return;
    if (!this.shot) void this.api.flowGet(this.id, true).then((s) => { if (s && !this.shot) this.set(s); }).catch(() => undefined);
    if (this.stale || !this.canvas.childElementCount) this.draw();
    // a step that began to wait for them while they looked at something else
    const fresh = this.yours().map(({ c }) => `${this.at}.${c.id}`).filter((k) => !this.seen.has(k));
    for (const k of fresh) this.seen.add(k);
    if (fresh.length) this.showYours();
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
    this.tellDiscs();
    if (this.coded && asks !== (st.state === "wait") && !this.shot!.scheme!.stages) this.draw();
    this.onChange?.();
  }
  /** The stages around a square open, whatever the user made of them before. */
  private unfold(square?: string) { const s = this.shot!.scheme!; for (const name of stagesAround(s, s.squares.find((q) => q.id === square)?.stage)) { const f = this.folds.get(name) ?? new Fold(); this.folds.set(name, f); f.need(); } }
  /** What is told of a consultation is another by now. */
  consultsChanged() { this.experts.tick(); if (this.experts.fell()) { this.cardKey = ""; this.draw(); } }
  /** The user has this console open, or none. */
  setConsole(mid?: string) { this.console = mid; this.keepHeld(); }
  /** Main hears whose console is open and to whom the user writes: these are not closed. */
  private keepHeld() {
    const ids = [...new Set([...(this.console ? [this.console] : []), ...[...this.casts].flatMap(([key, l]) => ((key === this.grown && !this.coded) || this.talks.get(key)?.written ? l : []))])], now = ids.join();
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
      const key = `${c.no}.${w.call}`, mine = c.no === this.at ? open.find((o) => o.c.id === w.call) : undefined, at = mine ? { x: mine.s, q: mine.q } : find(s, w.square ?? w.what);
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
  /** An answer is begun at a step of the user: at the step itself, in words that are written or just being said, or a reason at one of its remarks. */
  private begunAt(key: string, call: number): boolean { return this.backSpoken || this.drafts.some(backOf(this.at)) || this.drafts.has(key) || !!this.you.get(key)?.begun || this.pointsOf(call).some((p) => this.drafts.has(reasonOf(this.at, p.id))); }
  /** Something is being said into the card of those who look on: why the work is to go back. */
  private backSpoken = false;
  /** The time of a step of the user stands while an answer is begun there. */
  private readonly timeStands = () => { for (const { q, c, r } of this.yours()) if (q.wait) { const begun = this.begunAt(`${r.no}.${c.id}`, c.id); if (!!c.term?.held !== begun) this.api.flowBegun(this.id, c.id, begun); } };
  /** A reason was begun at a remark, or taken back. Where the one who leads would answer in the user's place the first word of it counts as their coming to the step: from then on it waits for them alone. */
  private readonly reasonBegun = () => {
    this.timeStands();
    for (const { q, c, r } of this.yours()) if (q.lead && !c.term?.held && this.begunAt(`${r.no}.${c.id}`, c.id)) this.api.flowBegun(this.id, c.id, true);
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
    if (shot?.run?.time) this.times.set(shot.run.no, shot.run.time);
    const first = !this.shot, ended = this.running && shot?.run?.state === "done" && shot.run.no === this.shot?.run?.no;
    const from = this.at, other = shot?.name !== this.shot?.name, moved = !first && (other || (shot?.run?.no ?? 0) !== from);
    if (moved) { this.closeCard(); this.left.set(from, { eye: this.eye, grown: this.grown }); this.grown = undefined; }
    if (other) { this.foldsOf.clear(); this.left.clear(); }
    if (moved) this.sparks.clear();
    this.lights.clear();
    if (!first && !moved && shot?.run && this.shot?.run) { const had = this.travelled(this.shot.scheme!, this.shot.run, true); for (const x of this.travelled(shot.scheme!, shot.run, true)) if (!had.has(x)) this.lights.add(x.slice(0, x.lastIndexOf(" "))); }
    this.shot = shot;
    if (shot?.run && ["done", "stopped"].includes(shot.run.state)) for (const x of Object.values(shot.experts)) { x.state = "ok"; for (const s of x.seats) delete s.missing; } // (nothing of it is asked for any more)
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
      if (this.moving.size) this.settled = this.showYours; else this.showYours();
    }
    if (ended && this.shown) { // what it came to
      const show = () => { if (this.coded) { if (!this.code.shown) this.code.openCard({}); } else if (this.result) this.bring(this.result.el, "start"); };
      if (this.moving.size) this.settled = show; else show();
    }
    this.onChange?.(called && !first ? { name: [shot!.scheme?.block ?? shot!.name, ...(shot!.copies.length > 1 ? [called.c.title] : [])].join(": "), what: called.what } : undefined);
  }

  /** The step that waits for the user comes into view: one that is higher than the view, from its beginning. */
  private readonly showYours = () => {
    if (this.coded) { // (what the user has open there stays)
      const [first] = this.yours();
      if (first && !this.code.shown) this.code.goTo(first.q.id, false);
      return;
    }
    const el = this.canvas.querySelector<HTMLElement>(".flow-sq.wait");
    this.sought ??= { until: Date.now() + SOUGHT_MS, show: this.showYours };
    if (el) this.bring(el, el.getBoundingClientRect().height > this.scroll.clientHeight - this.covered ? "start" : "center");
  };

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
    if (all[0].startsWith(`${EXPERT} `)) { const one = h("span", "flow-one"); one.append(expertMark(), h("b", "", this.shot!.experts[all[0].slice(EXPERT.length + 1)]?.name ?? t("flow.expert"))); return { nodes: [one], cls: "code" }; }
    if (all[0] === "code" || all[0] === "Focus") return { nodes: programNodes(), cls: "code" };
    const q = s.squares.find((x) => x.id === square), hands = all.map((n) => { const ai = allAis(s).find((a) => a.name === n); return (q && handAt(s, q, n)) ?? (ai && handOf(ai)); });
    return { nodes: hands.flatMap((x, i) => { const one = h("span", `flow-one ${x ? this.who(x).cls : ""}`.trim()); one.append(...(x ? [aiMark(this.who(x).info)] : []), h("b", "", all[i])); return [one]; }), cls: hands[0] ? this.who(hands[0]).cls : "" };
  }
  /** The scheme shows this square, its stages open; the case goes aside when it lies over it. */
  private goTo(square: string) {
    this.unfold(square);
    if (this.coded) { this.showCase(false); this.code.goTo(square); return; }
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
    const no = this.at, again = await this.api.flowCut(this.id, no).catch((e) => { void showError(t("flow.goOnFailed"), words(e)); return undefined; });
    if (!again) return; // (what would be made and paid a second time is not known)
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
    this.nameEl.textContent = f && !f.schemes ? f.name : "";
    this.nameEl.title = f?.file ?? "";
    this.drawNames();
    this.stateEl.className = `flow-state ${cls}`.trim();
    this.stateEl.textContent = this.stateEl.title = text ? t(text) : "";
    this.changedEl.hidden = !f?.changed;
    this.places.set(f?.places ?? []);
    this.stopBtn.hidden = r?.state !== "running" && r?.state !== "cut";
    this.goOnBtn.hidden = r?.state !== "cut" || wakes;
    this.copies.set(f?.copies ?? [], f?.scheme?.stages?.map((x) => x.name) ?? [], this.at, (c) => c.state === "running" && c.workers.some(asks));
    this.root.classList.toggle("running", r?.state === "running");
    this.drawCase();
  }

  private drawNames() {
    const f = this.shot, all = f?.schemes ?? [], key = JSON.stringify([all, f?.name, f?.held, f?.file]);
    if (key === this.namesAre) return;
    this.namesAre = key;
    this.namesEl.hidden = !f || !all.length;
    if (!f) return;
    // as many as stand there without crowding the rest, the open one among them; the others in a menu
    const near = all.length > NAMES ? [...new Set([...all.slice(0, NAMES - 1), f.name])].slice(-(NAMES - 1)) : all, rest = all.filter((n) => !near.includes(n)), tip = (n: string) => (n === f.name ? f.file : t(f.held ? "flow.schemeHeld" : "flow.schemeTip", { name: f.held ? f.name : n }));
    const open = (n: string) => { if (n !== f.name && !f.held) this.api.flowOpen(this.id, n); };
    this.namesEl.replaceChildren(...near.map((n) => {
      const b = h("button", n === f.name ? "on" : f.held ? "held" : "", n);
      b.title = tip(n);
      b.setAttribute("aria-pressed", String(n === f.name));
      b.setAttribute("aria-disabled", String(n !== f.name && !!f.held));
      b.addEventListener("click", () => open(n));
      return b;
    }));
    if (!rest.length) return;
    const more = named(h("button", "", `+${rest.length}`), t("flow.schemesMore"));
    more.addEventListener("click", () => { const at = more.getBoundingClientRect(); popup(at.left, at.bottom + 4, (close) => menuRows(rest.map((n) => ({ text: n, tip: tip(n), grey: !!f.held, run: () => open(n) })), close)); });
    this.namesEl.append(more);
  }

  /** So many steps stand side by side at most, for a drawing of these parts in a frame of this width; are: so many do. */
  private abreast = { of: "", most: ABREAST, are: 0, found: false };
  private draw() {
    const f = this.shot, s = f?.scheme, { coded } = this;
    this.looks.hidden = !s;
    for (const [i, b] of Array.from(this.looks.children).entries()) { b.classList.toggle("on", !!i === this.asCode); b.setAttribute("aria-pressed", String(!!i === this.asCode)); }
    this.code.root.hidden = !coded;
    this.code.setShown(coded && this.shown);
    this.scroll.hidden = coded;
    this.stale = !this.shown || !this.root.isConnected; // nobody sees it, nothing can be measured
    if (this.stale) return;
    if (!coded) this.wide = this.scroll.clientWidth;
    const bad = (f?.faults ?? []).filter((x) => !x.warn).map((x) => (x.line ? `${t("flow.line", { no: x.line })}: ` : "") + x.text); // (a warning is for the AI that writes the file: it is told of it)
    if (f?.run?.state === "cut" && f.run.why) bad.push(t("flow.cutWhy", { why: f.run.why }));
    if (!f?.run) for (const x of Object.values(f?.experts ?? {})) if (x.state !== "ok") bad.push(`${this.experts.kicker(x)}: ${x.name}. ${t("flow.xNoRun")}`);
    this.faults.replaceChildren(...bad.map((x) => h("div", "", x)));
    this.faults.hidden = !bad.length;
    if (coded) { this.stale = true; this.drawCode(s!); return; } // (the squares are drawn when they are seen again)
    for (const { root } of this.you.values()) if (root.isConnected) moveTo(this.aside, root);
    if (!s) {
      for (const el of [this.canvas, this.ground]) el.removeAttribute("style");
      this.home = undefined;
      this.place = () => undefined;
      this.canvas.replaceChildren(h("div", "flow-empty", t(f ? "flow.notBuilt" : "flow.empty")));
      return;
    }
    // fewer side by side where the lines around them would not fit into the frame any more; what was found holds while the drawing is of the same parts
    const of = `${this.at} ${this.wide} ${s.squares.length} ${s.arrows.length} ${[...this.folds].filter(([, x]) => x.open).map(([name]) => name).join("\n")}`;
    if (this.abreast.of !== of) this.abreast = { of, most: ABREAST, are: 0, found: false };
    let place: (view: number, all?: boolean) => Size & { own?: number };
    while (this.abreast.most > 2 && this.misfit("all")) this.abreast.most--;
    for (;;) {
      this.doings.clear();
      this.experts.begin(!!f!.run);
      this.grew.disconnect();
      this.other = [];
      this.discs = [];
      this.slots = [];
      this.heres = [];
      place = this.lay(this.canvas, s, f!.run);
      const { w, own = w } = this.abreast.found ? { w: 0 } : place(this.wide);
      if (this.abreast.found || this.abreast.are <= 2 || own <= this.wide + 1) break;
      this.misfit("all", true);
      this.abreast.most = this.abreast.are - 1;
      this.abreast.are = 0;
    }
    this.abreast.found = true;
    for (const { el, root } of this.slots) moveTo(el, root);
    this.aside.replaceChildren();
    this.place = (all) => {
      const { w, h: height } = place(this.wide, all), width = Math.max(w, this.wide);
      const fit = w > this.wide ? Math.max(LEAST, this.wide / w) : 1; // a narrow frame: smaller, down to where it is still read
      const { clientWidth: vw, clientHeight: vh } = this.scroll, gw = 2 * Math.ceil((w * fit) / 2), gh = Math.ceil(height * fit), eye = this.eye, across = w * fit < vw + 1, down = gh <= vh, is = (cls: string) => this.scroll.classList.contains(cls);
      // what is seen whole now and was not before stands in the middle again
      if (across && !is("fits-x")) eye.x = 0;
      if (down && !is("fits-y")) eye.y = 0;
      this.ground.style.cssText = `width:${gw + vw}px;height:${Math.max(gh, Math.round(vh / 2)) + vh}px`; // (a low one rests at the upper edge all the same)
      this.canvas.style.cssText = `width:${width}px;height:${height}px;position:absolute;left:${(gw + vw - width * fit) / 2}px;top:${Math.round(vh / 2)}px${fit < 1 ? `;transform:scale(${fit})` : ""}`;
      this.scroll.classList.toggle("fits-x", across);
      this.scroll.classList.toggle("fits-y", down);
      this.home = { x: across ? gw / 2 : Math.round(vw / 2), y: Math.round(vh / 2) };
      this.view = { w: vw, h: vh };
      this.high = gh;
      this.look(eye);
      this.last = this.eye;
      this.tellNow();
    };
    this.place();
    for (const x of this.talks.values()) x.keepEnd();
  }

  // ---- the scheme as code ----

  /** It is looked at as code: there has to be a scheme for that. */
  private get coded() { return this.asCode && !!this.shot?.scheme; }
  private turnLook(code: boolean) {
    this.closeCard();
    this.grow(undefined);
    if (code) this.lookedAt = this.eye;
    this.asCode = code;
    this.cardKey = "";
    this.draw();
    if (!code && this.lookedAt) this.look(this.lookedAt);
    if (code && !this.code.shown && this.yours().length) this.showYours();
  }
  private drawCode(s: FlowScheme) {
    const r = this.shot!.run;
    this.code.set(s, r, this.eyes);
    const at = this.code.shown;
    if (!at) return;
    const key = this.keyOf(at);
    if (key !== this.cardKey) { this.cardKey = key; this.code.renew(); }
    else { const talk = this.code.root.querySelector<HTMLElement>(".flow-sq[data-talk]")?.dataset.talk; if (talk) this.grow(talk, true); }
  }
  /** Of what the open card was made: while that is the same, it is not made anew. */
  private cardKey = "";
  private keyOf({ square, each }: CodeAt): string {
    const f = this.shot!, x = this.partOf(each), r = x?.r, calls = r?.calls.filter((c) => c.square === square) ?? [];
    if (!square) return `${this.at} ${r?.state}`;
    return JSON.stringify([this.at, square, each, x?.inside?.key, x?.s.squares.filter((q) => q.id === square && q.each).map((q) => this.thingsOf(q, r).at?.key), f.run?.state, r?.state, calls, r?.givens.filter((g) => g.from === square), r?.chats?.[square], calls.map((c) => this.pointsOf(c.id)), f.hears[this.at], f.workers, f.experts, f.leads, [...this.asking.keys()]]);
  }
  private readonly eyes: CodeEyes = {
    thing: (q) => this.thingsOf(q, this.shot?.run).at, things: (q) => this.thingsOf(q, this.shot?.run).all,
    asks: (q, c, inside) => this.asksAt(inside ? inside.q.each!.scheme : this.shot!.scheme!, c, inside && { id: inside.q.id, s: inside.q.each!.scheme, key: inside.sub.key, by: inside.sub.by }),
  };
  /** The scheme and the run a line belongs to: of a "for each" those of the thing that is looked at. */
  private partOf(each?: string): { s: FlowScheme; r?: FlowRun; inside?: Inside } | undefined {
    const s = this.shot?.scheme, r = this.shot?.run, q = each && s?.squares.find((x) => x.id === each);
    if (!s || !each) return s && { s, r };
    if (!q || !q.each) return undefined;
    const sub = this.thingsOf(q, r).at;
    return { s: q.each.scheme, r: sub?.run, inside: { id: q.id, s: q.each.scheme, key: sub?.key ?? "", by: sub?.by } };
  }
  /** Whom of these a line means: the one at work, else one who was called, else the first. */
  private handOfLine(ais: FlowAi[], each?: string): Hand | undefined {
    const { workers, scheme } = this.shot!, outer = each && scheme!.squares.find((q) => q.id === each), all = ais.flatMap((a) => { const own = allAis(scheme!).find((x) => x.name === a.name && x.home === a.home); return own ? [outer ? handAt(scheme!, outer, a.name, this.partOf(each)?.inside) ?? handOf(own) : handOf(own)] : []; });
    const busy = (x: Hand) => { const st = this.states.get(workers[x.seat]?.id ?? ""); return !!st?.running && st.state !== "done" && st.state !== ""; };
    return all.find(busy) ?? all.find((x) => workers[x.seat]) ?? all[0];
  }
  /** The card of a square beside the code: the one that stands on the scheme, as wide as there is room; its chat is open from the beginning. */
  private codeCard({ square, each }: CodeAt): { el: HTMLElement; placed(width: number): void } | undefined {
    const x = this.partOf(each), q = square && x?.s.squares.find((y) => y.id === square);
    this.cardKey = this.keyOf({ square, each });
    if (!square) { const el = this.finish(this.shot!.scheme!, this.shot!.run); return { el, placed: () => undefined }; }
    if (!x || !q) return undefined;
    this.doings.clear();
    this.experts.begin(!!this.shot!.run);
    this.discs = [];
    this.slots = [];
    for (const { root } of this.you.values()) if (root.isConnected) moveTo(this.aside, root);
    const { el, kind } = this.step(x.s, q, x.r, x.inside), inner = q.each && this.layInside(el, q, x.r), waits = this.slots.length > 0;
    let first = true;
    return { el, placed: (width) => {
      const talk = el.dataset.talk, w = Math.max(200, width - 62);
      el.style.width = `${w}px`;
      el.classList.toggle("slim", kind !== "low" && !waits && w < 350);
      if (inner) el.style.minWidth = `${inner()}px`;
      this.fill(el, kind, w, kind === "low" ? 0 : wordsFrom(el));
      if (!first) return;
      first = false;
      for (const { el: to, root } of this.slots) moveTo(to, root);
      this.aside.replaceChildren();
      el.style.setProperty("--share", talk ? "1" : "0");
      if (talk) this.grow(talk, true); else this.grow(undefined);
      el.classList.toggle("grown", !!talk);
      for (const y of this.talks.values()) y.keepEnd();
    } };
  }

  /** Puts a scheme and its run into an element. Answers with what places its parts in a frame of this width, by the heights they have at that moment, and
   *  tells how much the whole takes. sub: the one of a thing of a "for each", drawn inside of its step. */
  private lay(canvas: HTMLElement, s: FlowScheme, r: FlowRun | undefined, { sub, thing }: { sub?: FlowSub | null; thing?: Inside } = {}): (view: number, all?: boolean) => Size & { own?: number } {
    const inner = sub !== undefined, went = this.travelled(s, r), now_ = lately(s, r, went), over = (ids: string[]) => ids.some((id) => now_.has(id));
    const states = inner ? new Map<string, never>() : this.turnStages(s, r);
    // so many side by side as the frame holds
    const sc = sceneOf(s, (stage) => !!this.folds.get(stage)?.open, (ids) => {
      const room = ids.length <= this.abreast.most && ids.length * SIDE_LEAST + (ids.length - 1) * SIDE_APART <= (inner ? INNER_WIDE : Math.max(620, this.wide * 0.84));
      if (room && !inner) this.abreast.are = Math.max(this.abreast.are, ids.length);
      return room;
    }, went);
    const parts = new Map<string, HTMLElement>(), names = new Map<string, HTMLElement>(), titles = new Map<string, HTMLElement>(), hues = new Map<string, Hue>(), sizes = new Map<string, Manners>();
    for (const x of sc.items.values()) {
      let el: HTMLElement, hue: Hue, kind: Kind = "mid";
      if (x.id === "start") { el = this.begin(s, r, sub); hue = YOU; kind = inner ? "low" : "mid"; }
      else if (x.id === "end") { el = inner ? this.endIn(r) : this.finish(s, r); hue = DONE; kind = inner ? "low" : "end"; }
      else if (x.stage) { el = this.foldedStage(x.stage, s, r, states.get(x.stage.name)!); hue = STAGE_HUE; }
      else { const y = this.step(s, x.q!, r, thing); ({ el, hue, kind } = y); }
      el.dataset.part = x.id;
      parts.set(x.id, el);
      hues.set(x.id, hue);
      sizes.set(x.id, { kind, of: x.of });
    }
    const roads = roadsOf(s), tint = (l: Line) => BACK[(roads.get(l.ids[0].replace(/!$/, "")) ?? 0) % BACK.length];
    const used = (a: FlowScheme["arrows"][number]) => (r?.state === "running" ? r.counts[a.id] ?? 0 : r?.calls.reduce((n, c) => n + c.came.filter((y) => y.arrow === a.id).length, 0) ?? 0);
    for (const g of sc.tags) for (const n of g.names) {
      const line = sc.lines.find((l) => l.key === g.lines[0])!, a = n.a, back = line.go === "back";
      const el = n.all ? this.oneOf(s, r, n.all, over) : parcelChip(s.parcels.find((p) => p.name === n.parcel)!, (at) => this.openParcel(s, r, n.parcel, at), back && a.rounds && !n.past ? { gone: Math.min(used(a), a.rounds), of: a.rounds } : undefined);
      el.style.setProperty("--c", back ? tint(line) : hues.get(line.from)![0]);
      if (a.rounds && !n.all) el.title = n.past ? t("flow.after", { no: a.rounds }) : t("flow.valve", { n: Math.min(used(a), a.rounds), no: a.rounds, to: this.valveTo(s, a.id) });
      el.classList.toggle("dim", !!r && !over(n.ids));
      el.dataset.name = n.key;
      names.set(n.key, el);
    }
    for (const x of sc.heads) titles.set(x.stage.name, this.stageTitle(x, s, r, states.get(x.stage.name)!));
    const zones = new Map(sc.heads.map((x) => [x.stage.name, this.groundOf(x)])), grounds = [...zones.values()];
    const top = inner ? undefined : this.crewOf(s), lines = svg("svg", { class: "flow-lines" });
    // (the result is not taken out and put in again: a page in it would load anew)
    const sides = inner ? undefined : this.experts.sides(s, r, sc, this.shot!.experts, s.watchers ? watchCards(s, r, sc, this.shot!.flags ?? [], (w, c) => this.watcherDisc(w, c), (at, all) => this.openWatch(at, all)) : undefined);
    const all = [...grounds.map((x) => x.el), ...(sides ? [sides.svg] : []), lines, ...(top ? [top] : []), ...titles.values(), ...parts.values(), ...(sides?.els ?? []), ...names.values(), ...grounds.map((x) => x.side), ...(inner ? [] : this.sparks.values())], stays = inner ? undefined : this.result?.el;
    for (const x of Array.from(canvas.childNodes)) if (x !== stays) x.remove();
    if (stays?.parentNode === canvas) { const at = all.indexOf(stays); stays.before(...all.slice(0, at)); stays.after(...all.slice(at + 1)); } else canvas.append(...all);

    // the small schemes inside first: their steps are as large as they need
    const least = new Map<string, number>(), inside = s.squares.flatMap((q) => (q.each && parts.has(q.id) ? [{ id: q.id, place: this.layInside(parts.get(q.id)!, q, r) }] : []));
    const waits = new Map(this.yours().filter((x) => x.r === r).map((x) => [x.q.id, `${x.r.no}.${x.c.id}`])), grown = (id: string) => this.talks.get(parts.get(id)?.dataset.talk ?? "")?.share ?? 0;
    /** How wide the cards with nothing to show are now. Alike are those of one block, one under another, and those side by side: as wide as the longest
     *  words among them need. (Where one of a row has more to show, the row is as wide as the frame allows.) */
    const calm = new Map<string, number>();
    /** A step of a run that goes on keeps the room it had: what is said there and shown gets longer and shorter with every round, the scheme does not. */
    const goes = !inner && !!r && r.state !== "done" && r.state !== "stopped", begun = new Set(goes ? r.calls.map((c) => c.square) : []);
    const fills = (id: string, el: HTMLElement) => { // (once it had something to show in this run, it keeps the room for it)
      const key = `${this.at} shown ${id}`, has = this.mades.has(el) || Array.from(el.querySelectorAll<HTMLElement>(".flow-saying")).some((x) => this.said.get(x)!.trim().length > FEW);
      if (has && begun.has(id)) this.rooms.set(key, { w: 0, h: 0 });
      return has || (begun.has(id) && this.rooms.has(key));
    };
    const quiet = new Set([...parts].filter(([id, el]) => sizes.get(id)!.kind === "mid" && !["each", "now"].some((x) => el.classList.contains(x)) && !fills(id, el)).map(([id]) => id));
    for (const id of quiet) parts.get(id)!.classList.add("calm");
    // (a folded stage only while something goes on in it)
    const keeps = (id: string) => goes && !waits.has(id) && !grown(id) && !least.has(id) && id !== "end" && (!parts.get(id)!.classList.contains("fold") || parts.get(id)!.classList.contains("now"));
    const roomOf = (id: string, how: How) => `${this.at} ${Math.round(how.mid)} ${sizes.get(id)!.kind} ${id}`;
    const measure = (el: HTMLElement): Size => ({ w: el.offsetWidth, h: el.offsetHeight }), put = (el: HTMLElement, x: number, y: number) => { el.style.left = `${Math.round(x)}px`; el.style.top = `${Math.round(y)}px`; };
    const draws = this.lines(lines, sc, hues, tint, names, !r ? undefined : (l) => over(l.ids));
    /** The way it is laid out now: how, and what of it does not change while a chat grows. */
    let now: { how: How; view: number; card: Map<string, Size>; names: Map<string, Size>; heads: Map<string, Size>; discs: Map<string, Disc | undefined>; rises: Map<string, number>; more: Map<number, number>; top?: Size } | undefined;
    const widthOf = (id: string, how: How, share: number) => {
      const { kind, of } = sizes.get(id)!, row = Math.min(how.mid, Math.max(SIDE_LEAST, (how.row - (of - 1) * SIDE_APART) / of)), own = of > 1 ? Math.min(calm.get(id) ?? row, row) : kind === "end" ? (parts.get(id)!.classList.contains("done") ? how.big * 1.16 : how.mid) : kind === "big" ? how.big : quiet.has(id) ? Math.min(calm.get(id)!, how.mid) : how.mid;
      return Math.max(waits.has(id) ? this.you.get(waits.get(id)!)?.room(how.view, how.big) ?? how.big : 0, least.get(id) ?? 0, own + Math.max(0, how.big - own) * share);
    };
    /** Every part as large as it is to be, measured. */
    const size = (how: How, view: number) => {
      for (const id of quiet) { const { style } = parts.get(id)!; style.minHeight = ""; style.width = "max-content"; }
      const blocks = new Map<string, string[]>(), own = new Map([...quiet].map((id) => [id, parts.get(id)!.offsetWidth + 1]));
      for (const [id] of sc.rows.filter((row) => row.length === 1)) { const at = sc.heads.filter((x) => x.steps.includes(id)).at(-1)?.stage.name ?? ""; blocks.set(at, [...(blocks.get(at) ?? []), id]); }
      for (const [of, row] of [...blocks, ...sc.rows.filter((x) => x.length > 1 && x.every((id) => quiet.has(id))).map((x) => [x.join(), x] as const)]) { const all = row.filter((id) => quiet.has(id)), key = `${this.at} ${Math.round(how.mid)} like ${of}`, wide = Math.min(CALM[1], Math.max(CALM[0], this.rooms.get(key)?.w ?? 0, ...all.map((id) => own.get(id)!))); this.rooms.set(key, { w: wide, h: 0 }); for (const id of all) calm.set(id, wide); }
      const wide = new Map([...parts.keys()].map((id) => [id, widthOf(id, how, grown(id))]));
      for (const [id, el] of parts) {
        const { kind, of } = sizes.get(id)!, w = wide.get(id)!, low = kind === "low";
        el.style.width = low && of === 1 ? "max-content" : `${w}px`;
        el.style.maxWidth = low ? `${how.mid}px` : "";
        el.style.minHeight = "";
        el.style.minWidth = "";
        el.style.setProperty("--share", String(grown(id)));
        el.classList.toggle("slim", !low && w < 350);
        el.classList.toggle("tight", !low && w < 430);
      }
      // (asked of all of them at once: a question after every change would lay out the whole drawing each time)
      const begins = new Map([...parts].map(([id, el]) => [id, sizes.get(id)!.kind === "low" ? 0 : wordsFrom(el)]));
      for (const [id, el] of parts) {
        this.fill(el, sizes.get(id)!.kind, wide.get(id)!, begins.get(id)!);
      }
      for (const el of titles.values()) el.style.maxWidth = `${how.mid}px`;
      if (goes) {
        const own_ = new Map([...parts].filter(([id]) => keeps(id)).map(([id, el]) => [id, { ...measure(el), micros: el.querySelector<HTMLElement>(":scope > .flow-top .flow-micros")?.offsetHeight ?? 0 }]));
        for (const [id, x] of own_) {
          const key = roomOf(id, how), was = this.rooms.get(key), low = sizes.get(id)!.kind === "low", room = { w: Math.max(x.w, was?.w ?? 0), h: Math.max(x.h, was?.h ?? 0, !low && begun.has(id) && !quiet.has(id) ? STEP_HIGH + (x.micros && x.micros + MICROS_GAP) : 0) };
          this.rooms.set(key, room);
          if (room.h > x.h) parts.get(id)!.style.minHeight = `${room.h}px`;
          if (low && room.w > x.w) parts.get(id)!.style.minWidth = `${room.w}px`;
        }
      }
      // side by side they are of one height, but for those that hold more: a grown chat, what the user is asked, a scheme inside
      for (const row of sc.rows) if (row.length > 1) {
        const even = row.filter((id) => !grown(id) && !waits.has(id) && !least.has(id)).map((id) => parts.get(id)!), high = Math.max(0, ...even.map((el) => el.offsetHeight));
        for (const el of even) el.style.minHeight = `${high}px`;
      }
      const sized = (all: Map<string, HTMLElement>) => new Map([...all].map(([key, el]) => [key, measure(el)]));
      const discs = new Map([...parts].map(([id, el]): [string, Disc | undefined] => { const d = el.querySelector<HTMLElement>(":scope > .flow-top > .flow-discs"), one = d?.firstElementChild as HTMLElement | null; return [id, d && one ? { out: -d.offsetLeft, r: one.offsetWidth / 2, y: d.parentElement!.offsetTop + one.offsetTop + one.offsetHeight / 2 } : undefined]; }));
      now = { how, view, card: sized(parts), names: now?.names ?? sized(names), heads: sized(titles), discs, rises: new Map([...parts].map(([id, el]) => [id, this.mades.get(el)?.rise(el.querySelector<HTMLElement>(":scope > .flow-top")?.offsetHeight ?? 0) ?? 0])), more: new Map(), ...(top ? { top: measure(top) } : {}) };
    };
    const plan = (most?: number): FlowPlan => {
      const { how, view, card, names: labels, heads, discs, rises, more, top: whole } = now!;
      return this.plans.lie(sc, { card: (id) => card.get(id)!, name: (key) => labels.get(key)!, head: (stage) => heads.get(stage)!, disc: (id) => discs.get(id), rise: (id) => rises.get(id)!, view: inner ? 0 : view, wide: how.wide, far: how.far, ...(whole ? { top: whole } : {}), ...(inner ? {} : { center: this.middles.get(`${this.at} ${view} ${how.wide} ${how.big}`) }) }, more, most);
    };
    for (const el of parts.values()) this.grew.observe(el);
    this.other.push(() => !!now && [...parts].some(([id, el]) => { const was = now!.card.get(id)!; return el.offsetWidth > 0 && (Math.abs(el.offsetWidth - was.w) > 1 || Math.abs(el.offsetHeight - was.h) > 1); }));
    return (view, all = true) => {
      let p: FlowPlan | undefined;
      if (!all && now?.view === view) { // a chat grows: only its own card is of another size
        for (const [id, el] of parts) {
          const share = grown(id), was = el.style.getPropertyValue("--share");
          if (String(share) === was && !share) continue;
          el.style.setProperty("--share", String(share));
          el.style.width = `${widthOf(id, now.how, share)}px`;
          now.card.set(id, measure(el));
        }
        p = plan();
      } else {
        for (const x of inside) least.set(x.id, x.place());
        // as large as the frame allows: where it is too narrow for that the steps are smaller, then the stages' names go above them
        const ways = inner ? [WAY_INSIDE] : WAYS.filter((w) => view >= w.from);
        for (const x of ways) {
          if (!inner && x !== ways.at(-1) && this.misfit(x)) continue;
          const of = ([lo, hi, share]: readonly [number, number, number]) => Math.min(hi, Math.max(lo, view * share));
          size({ view, big: of(x.big), mid: of(x.mid), row: Math.min(1120, Math.max(560, view * x.row)), wide: x.wide, far: x.far }, view);
          p = plan(x === ways.at(-1) ? undefined : view);
          if (p.w <= view + 1) break;
          if (!inner) this.misfit(x, true);
        }
      }
      for (const [id, b] of p!.boxes) put(parts.get(id)!, b.x, b.y);
      for (const [key, at] of p!.names) { const { w, h: high } = now!.names.get(key)!; put(names.get(key)!, at.x - w / 2, at.y - high / 2); }
      for (const [stage, at] of p!.heads) put(titles.get(stage)!, at.x, at.y);
      for (const [stage, b] of p!.zones) { const { el, side } = zones.get(stage)!; put(el, b.x, b.y); put(side, b.x + b.w - 40, b.y); el.style.width = `${Math.round(b.w)}px`; el.style.height = side.style.height = `${Math.round(b.h)}px`; }
      if (top) put(top, p!.top.x, p!.top.y);
      draws(p!);
      if (!inner) this.middles.set(`${this.at} ${view} ${now!.how.wide} ${now!.how.big}`, p!.center);
      if (!sides) return { w: p!.w, h: p!.h };
      return { ...sides.place(p!, view, [...p!.names].map(([key, at]) => { const { w, h: high } = now!.names.get(key)!; return { x: at.x - w / 2, y: at.y - high / 2, w, h: high }; }), lines), own: p!.w };
    };
  }
  private readonly plans = new Plans();
  /** What was too wide for a frame of this width: laid out in which way ("all": in none), so many side by side, with which stages open. */
  private readonly misfits: { of: string; way: (typeof WAYS)[number] | "all"; open: string[] }[] = [];
  /** Whether it would be too wide in this way: it was so with less of it open. is: it has just been found so. */
  private misfit(way: (typeof WAYS)[number] | "all", is = false): boolean {
    const { squares, arrows } = this.shot!.scheme!, of = `${this.at} ${this.wide} ${squares.length} ${arrows.length} ${this.abreast.most}`, open = [...this.folds].filter(([, x]) => x.open).map(([name]) => name);
    const known = this.misfits.some((x) => x.of === of && x.way === way && x.open.every((name) => open.includes(name)));
    if (is && !known) { this.misfits.push({ of, way, open }); if (this.misfits.length > 60) this.misfits.shift(); }
    return known;
  }
  /** Where the line down the middle stood last, for a run in a frame of this width, by how it was laid out: it does not go aside when something grows. */
  private readonly middles = new Map<string, number>();
  /** The most room each step of a run took so far, by how wide the frame is. */
  private readonly rooms = new Map<string, Size>();
  /** What a card shows, by its width: what was made there, and as much of the words as has room - two lines of them, three where the user is waited for. from: where its words begin. */
  private fill(el: HTMLElement, kind: Kind, w: number, from: number) {
    const made = this.mades.get(el), line = el.querySelector<HTMLElement>(":scope > .flow-top .flow-saying");
    made?.fit(kind === "low" ? 220 : w, from);
    if (line) { const row = (w - from - (made ? made.width + 18 : 0) - 26) / (kind === "big" ? 9 : w < 350 ? 7.4 : 7.9); line.textContent = `«${quote(this.said.get(line)!, Math.max(20, Math.floor(row * (kind === "big" ? 2.75 : 1.8) - Math.max(0, 34 - row) * 0.6) - (line.previousSibling?.textContent?.length ?? 0)))}»`; }
  }
  /** What the steps made last, by their cards. */
  private readonly mades = new WeakMap<HTMLElement, Made>();

  /** Which thing of a "for each" is looked at, by its call: the one that was clicked. */
  private readonly looked = new Map<number, string>();
  /** The things of a "for each" in this run; at: the one that is looked at. */
  private thingsOf(q: FlowSquare, r: FlowRun | undefined): { c?: FlowCall; at?: FlowSub; all: CodeThing[] } {
    const c = r?.calls.filter((x) => x.square === q.id).at(-1), subs = c?.subs ?? [], open = new Set(this.yours().flatMap((x) => (x.sub ? [x.sub] : []))), stuck = (x: FlowSub) => !!x.run?.calls.some((y) => y.state !== "done" && y.trouble);
    const writes = (x: FlowSub) => !!x.run && !!this.grown?.startsWith(`${this.shot!.run!.no}|${x.run.first}|`) && (!this.coded || !!this.talks.get(this.grown)?.written); // the user is in one of its chats
    const at = subs.find(writes) ?? subs.find((x) => x.key === this.looked.get(c!.id)) ?? subs.find((x) => open.has(x)) ?? subs.find(stuck) ?? subs.find((x) => x.run?.state === "running") ?? subs.filter((x) => x.run).at(-1);
    return { c, at, all: subs.map((x) => ({ key: x.key, at: x === at, cls: open.has(x) ? "you" : stuck(x) ? "stuck" : x.run?.state === "done" ? "done" : x.run ? "on" : "", tip: x.run ? x.key : `${x.key}: ${t("flow.eachWaits")}` })) };
  }
  /** The square of a "for each": its things and, once for all of them, the scheme each goes through. Answers with what places it and tells how wide
   *  the square has to be. */
  private layInside(el: HTMLElement, q: FlowSquare, r: FlowRun | undefined): () => number {
    const each = q.each!, { c, at, all } = this.thingsOf(q, r), subs = c?.subs ?? [], row = h("div", "flow-things"), inside = h("div", "flow-inside"), room = h("div", "flow-room");
    for (const x of all) {
      const b = h("button", `flow-thing ${x.cls}${x.at ? " at" : ""}`, x.key);
      b.title = x.tip;
      b.addEventListener("click", (e) => { e.stopPropagation(); this.looked.set(c!.id, x.key); this.fit(); });
      row.append(b);
    }
    const note = h("span", "flow-n", subs.length ? t("flow.through", { no: subs.filter((x) => x.run?.state === "done").length, all: subs.length }) : [t("flow.eachOf", { of: each.of }), ...(each.atOnce > 1 ? [t("flow.eachAtOnce", { no: each.atOnce })] : [])].join(", "));
    el.querySelector(".flow-body")!.append(note);
    note.classList.add("flow-q", "plain");
    room.append(inside);
    // those that every thing has for itself: of the one that is looked at
    const thing: Inside = { id: q.id, s: each.scheme, key: at?.key ?? "", by: at?.by }, crew = this.crew(each.scheme.ais.flatMap((a) => handAt(this.shot!.scheme!, q, a.name, thing) ?? []));
    el.append(...(crew ? [crew] : []), ...(subs.length ? [row] : []), room);
    const place = this.lay(inside, each.scheme, at?.run, { sub: at ?? null, thing });
    return () => {
      const { w, h: height } = place(0);
      inside.style.cssText = `width:${w}px;height:${height}px;transform:scale(${INSIDE})`;
      room.style.cssText = `width:${Math.ceil(w * INSIDE)}px;height:${Math.ceil(height * INSIDE)}px`;
      return Math.ceil(w * INSIDE) + 34;
    };
  }

  /** The arrows by which something went in this run ("<id>!": past a full valve). each: every time anew, with the number of what went. */
  private travelled(s: FlowScheme, r: FlowRun | undefined, each = false): Set<string> {
    const out = new Set<string>();
    if (!r) return out;
    for (const c of [...r.calls.flatMap((x) => x.came), ...Object.values(r.boxes).flat()]) out.add(`${c.arrow}${c.over ? "!" : ""}${each ? ` ${c.given}` : ""}`);
    const last = r.givens.at(-1);
    if (r.state === "done" && last) for (const a of s.arrows) if (a.from === last.from && a.parcel === last.parcel) { if (a.to === "end") out.add(a.id); else if (a.then === "end") out.add(`${a.id}!`); }
    return out;
  }

  /** The ribbons: from the colour of the one who gives to the colour of the one who takes, glowing where something has gone, and what comes back. went:
   *  whether something has gone there; without a run there is no such difference. All of them are made here once; the answer draws them where they lie now. */
  private lines(box: SVGElement, sc: Scene, hues: Map<string, Hue>, tint: (l: Line) => string, names: Map<string, HTMLElement>, went?: (l: Line) => boolean): (plan: FlowPlan) => void {
    const defs = svg("defs", {}), lit = (l: Line) => went?.(l) ?? false, made = new Map<string, { g: SVGElement; ways: SVGElement[]; grad?: SVGElement; tips: SVGElement[]; d: string }>();
    box.append(defs);
    // (a glow of a few broad pale strokes: a blur would be worked out anew at every step of a chat that grows)
    const glowing = (back: boolean) => (back ? GLOW_BACK : GLOW).map(([w, o]) => svg("path", { "stroke-width": w, opacity: o }));
    // lines that share a trunk glow together: one glow over the other would grow with every line
    const shared = sc.trunks.flatMap((t) => { const all = t.lines.filter(lit), back = t.lines[0].go === "back"; return all.length > 1 ? [{ keys: new Set(all.map((l) => l.key)), ways: glowing(back), hue: back ? tint(t.lines[0]) : hues.get(t.hub)![0], d: "" }] : []; });
    // what has not been gone lies under the others
    const all = [...sc.lines].sort((a, b) => Number(lit(a)) - Number(lit(b))), first = all.find(lit), pale = new Map<Line, SVGElement>();
    // of a run those that nothing went along are pale together: one pale line over the other would be a bright one
    if (went) for (const x of bundles(sc)) { const own = x.filter((l) => !lit(l)); if (own.length > 1) { const g = svg("g", { class: `flow-pale ${own[0].go}` }); for (const l of own) pale.set(l, g); box.append(g); } }
    for (const l of all) {
      if (l === first) for (const x of shared) { const g = svg("g", { class: "flow-line on", stroke: x.hue, "data-line": `glow ${[...x.keys].join(" ")}` }); g.append(...x.ways); box.append(g); }
      const on = lit(l), back = l.go === "back", g = svg("g", { class: `flow-line ${l.go}${on ? " on" : went ? " off" : ""}${l.over ? " over" : ""}${l.faint ? " faint" : ""}` });
      let grad: SVGElement | undefined;
      if (back) g.setAttribute("stroke", tint(l));
      else {
        const id = `flow-hue-${++hueNo}`;
        grad = svg("linearGradient", { id, gradientUnits: "userSpaceOnUse" });
        grad.append(svg("stop", { "stop-color": hues.get(l.from)![0] }), svg("stop", { offset: 1, "stop-color": hues.get(l.to)![0] }));
        defs.append(grad);
        g.setAttribute("stroke", `url(#${id})`);
      }
      const halo = () => svg("path", { class: "halo" }), way = () => svg("path", { class: "way" }), tip = () => (l.go === "down" ? [] : [svg("path", { d: "M-8,-7L1,0L-8,7", class: "tip", stroke: back ? tint(l) : hues.get(l.to)![0] })]);
      const ways = [...(on && !shared.some((x) => x.keys.has(l.key)) ? glowing(back) : []), way()], tips = tip(), group = pale.get(l);
      let light = g;
      if (group) { // (it lights up over the others that are pale together with it)
        light = g.cloneNode() as SVGElement;
        light.classList.add("alone");
        const own = [halo(), way()], ends = tip();
        light.append(...own, ...ends);
        g.append(...ways, ...tips);
        group.append(g);
        ways.push(...own);
        tips.push(...ends);
      } else { const x = halo(); g.append(x, ...ways, ...tips); ways.push(x); }
      box.append(light);
      light.dataset.line = l.key;
      if (group) g.dataset.line = `${l.key} pale`;
      made.set(l.key, { g: light, ways, grad, tips, d: "" });
    }
    // under the mouse a name lights up a little, and with it the ribbons it is the name of
    for (const tag of sc.tags) for (const n of tag.names) {
      const el = names.get(n.key)!, of = box.parentElement === this.canvas ? n.key : `${n.key} inside`, show = (yes: boolean) => { el.classList.toggle("near", yes); for (const key of tag.lines) made.get(key)?.g.classList.toggle("near", yes); };
      const light = (yes: boolean) => () => { this.lit?.off(); this.lit = yes ? { of, el, off: () => show(false) } : undefined; show(yes); };
      // drawn anew under the mouse: it is lit from the first moment on
      if (this.lit?.of === of) { this.lit = { of, el, off: () => show(false) }; show(true); }
      for (const e of ["pointerenter", "focus"]) el.addEventListener(e, light(true));
      for (const e of ["pointerleave", "blur"]) el.addEventListener(e, light(false));
    }
    return (plan) => {
      box.setAttribute("width", String(plan.w));
      box.setAttribute("height", String(plan.h));
      for (const { line: l, d, run, from, to, tip } of plan.strokes) {
        const x = made.get(l.key)!;
        if (x.d === d) continue;
        x.d = d;
        const spark = box.parentElement === this.canvas && this.sparks.get(l.key);
        if (spark) spark.style.offsetPath = `path("${run ?? d}")`;
        for (const w of x.ways) w.setAttribute("d", d);
        if (x.grad) for (const [k, v] of [["x1", from.x], ["y1", from.y], ["x2", to.x], ["y2", to.y]] as const) x.grad.setAttribute(k, String(v));
        if (tip) for (const y of x.tips) y.setAttribute("transform", `translate(${tip.x} ${tip.y}) rotate(${tip.turn})`);
      }
      for (const x of shared) { const d = plan.strokes.filter((y) => x.keys.has(y.line.key)).map((y) => y.d).join(""); if (d !== x.d) { x.d = d; for (const w of x.ways) w.setAttribute("d", d); } }
      const fresh = this.lights.size && box.parentElement === this.canvas ? plan.strokes.filter((x) => lit(x.line) && x.line.ids.some((id) => this.lights.has(id))) : [];
      if (fresh.length) this.shine(fresh, hues, tint);
    };
  }
  /** The name that is under the mouse. */
  private lit?: { of: string; el: HTMLElement; off(): void };

  /** Something has just been handed over: a light runs along its ribbon. */
  private shine(all: Stroke[], hues: Map<string, Hue>, tint: (l: Line) => string) {
    this.lights.clear();
    if (still.matches) return;
    for (const x of all) {
      const spark = h("i", "flow-spark");
      spark.style.cssText = `opacity:0;offset-path:path("${x.run ?? x.d}");--c:${x.line.go === "back" ? tint(x.line) : hues.get(x.line.from)![0]}`;
      this.sparks.get(x.line.key)?.remove();
      this.sparks.set(x.line.key, spark);
      this.canvas.append(spark);
      void spark.animate([{ offsetDistance: "0%", opacity: 0 }, { offsetDistance: "12%", opacity: 1 }, { offsetDistance: "88%", opacity: 1 }, { offsetDistance: "100%", opacity: 0 }], { duration: LIGHT_MS, delay: MOVE_MS, easing: "cubic-bezier(.35, 0, .65, 1)" }).finished.catch(() => undefined).then(() => { spark.remove(); if (this.sparks.get(x.line.key) === spark) this.sparks.delete(x.line.key); });
    }
  }
  private valveTo(s: FlowScheme, id: string) { const then = s.arrows.find((a) => a.id === id)?.then; return s.squares.find((q) => q.id === then)?.what ?? t("flow.end"); }

  // ---- the stages ----

  /** How each stage stands, and whether it is open: as the user turned it, by itself only where the user is needed. */
  private turnStages(s: FlowScheme, r: FlowRun | undefined): Map<string, StageLook> {
    const out = new Map<string, StageLook>(), mine = this.yours();
    const see = (level?: Level) => {
      for (const x of level?.stages ?? []) {
        const { state, why } = stateOf(x, s, r, (c) => mine.some((y) => y.c === c || (!!y.sub && !!c.subs?.includes(y.sub))) || this.asksAt(s, c));
        let fold = this.folds.get(x.name);
        if (!fold) this.folds.set(x.name, fold = new Fold());
        // the user is in one of its chats, or has left something in its field
        const ids = x.squares.flatMap((q) => [q.id, ...(q.each?.scheme.squares.map((y) => y.id) ?? [])]), here = (key: string) => ids.some((id) => key.endsWith(`|${id}`));
        const written = (!!this.grown && here(this.grown)) || [...this.talks].some(([key, y]) => y.written && here(key));
        fold.see(written || state === "you" || x.squares.some((q) => [q.expert, ...(q.advice ?? []).map((y) => y.expert)].some((y) => y && this.shot!.experts[y]?.state !== "ok")), ["done", "old", "off", "none", "later"].includes(state));
        const gone = r && (state === "done" || state === "old") ? cameOut(x, s, r) : undefined, rounds = Math.max(1, ...(r?.calls ?? []).filter((c) => x.squares.some((q) => q.id === c.square)).map((c) => c.n));
        const TELLS: Record<StageState, string> = { none: t("flow.squares", { n: x.squares.length }), later: t("flow.stageLater"), work: t("flow.runs"), you: t("flow.waitsYou"), stuck: t("flow.stands"), off: t(r?.state === "cut" ? "flow.isCut" : "flow.isStopped"), old: t("flow.stageOld"),
          done: gone?.over ? t("flow.stagePast", { no: gone.over }) : t("flow.isDone") };
        const tells = [TELLS[state], ...(rounds > 1 && state !== "none" && state !== "later" ? [t(state === "work" ? "flow.round" : "flow.rounds", { no: rounds, n: rounds })] : [])].join(" · ");
        out.set(x.name, { state, tells, why, gave: gone?.given, past: !!gone?.over });
        see(x.level);
      }
    };
    see(stagesOf(s));
    return out;
  }
  /** deep: all the stages that lie in it are folded or opened with it. */
  private turnStage(name: string, deep: boolean) {
    const s = this.shot!.scheme!, fold = this.folds.get(name);
    if (!fold) return;
    fold.turn();
    if (deep) for (const [x, f] of this.folds) if (x !== name && f.open !== fold.open && stagesAround(s, x).includes(name)) f.turn();
    this.fit(`${STAGE}/${name}`);
  }
  /** The name of an open stage, with its number, how it stands and who lives there; a click folds it. */
  private stageTitle({ stage: x, deep }: Head, s: FlowScheme, r: FlowRun | undefined, { state, tells, why, past }: StageLook): HTMLElement {
    const el = h("div", `flow-title ${state}${past ? " past" : ""}${deep ? " deep" : ""}`), text = h("div", "flow-tword"), crew = this.crew(s.ais.filter((a) => a.home === x.name).map(handOf));
    text.append(h("b", "", x.name), ...(r ? [this.ticks(h("small", ""), () => [tells, this.spentIn(r, x.name)].filter(Boolean).join(" · "))] : []), ...(crew ? [crew] : []));
    el.append(h("i", "flow-no", x.no), text);
    el.title = [tells, ...(why ? [why] : [])].join("\n");
    el.dataset.part = x.id;
    el.addEventListener("click", (e) => { e.stopPropagation(); this.turnStage(x.name, e.altKey); });
    return el;
  }
  /** The ground an open stage stands on: a click on its upper edge folds it, or on the button at its right, which goes along with the view. The button lies over
   *  all else, in a part of its own: what goes along with the view gets a layer, and all that lies over it would get one too. */
  private groundOf({ stage: x, deep }: Head): { el: HTMLElement; side: HTMLElement } {
    const cls = deep ? " deep" : "", el = h("div", `flow-zone${cls}`), edge = h("div", "flow-zedge"), side = h("div", `flow-zside${cls}`), b = named(h("button", "flow-zfold"), t("flow.stageFold", { name: x.name }));
    el.dataset.zone = side.dataset.side = x.name;
    b.innerHTML = sign("fold");
    b.setAttribute("aria-expanded", "true");
    edge.title = b.title;
    for (const y of [edge, b]) y.addEventListener("click", (e) => { e.stopPropagation(); this.turnStage(x.name, e.altKey); });
    for (const [e, on] of [["pointerenter", true], ["pointerleave", false]] as const) edge.addEventListener(e, () => b.classList.toggle("near", on));
    el.append(edge);
    side.append(b);
    return { el, side };
  }
  /** Those who live in the scheme itself, over its first step (its name is said at the top of the frame). */
  private crewOf(s: FlowScheme): HTMLElement | undefined {
    const crew = this.crew(s.ais.filter((a) => !a.home).map(handOf));
    if (!crew) return undefined;
    const el = h("div", "flow-title whole");
    el.append(crew);
    return el;
  }
  /** A folded stage, one calm card: who works there, how it stands, what came out of it. */
  private foldedStage(x: Stage, s: FlowScheme, r: FlowRun | undefined, { state, tells, why, gave, past }: StageLook): HTMLElement {
    const el = h("div", `flow-sq fold mid ${state}${past ? " past" : ""}`), discs = h("div", "flow-discs"), all = x.squares.flatMap((q) => (q.each ? q.each.scheme.squares.flatMap((y) => this.castAt(y, undefined, { id: q.id, s: q.each!.scheme, key: "" })) : this.castAt(q, undefined)));
    const faces = [...new Map(all.map((n) => { const w = this.who(n); return [`${w.info.kind} ${w.info.sub ?? ""}`, { ...w, info: { ...w.info, tint: 0 }, names: all.filter((y) => { const o = this.who(y); return o.info.kind === w.info.kind && o.info.sub === w.info.sub; }).map((y) => this.called(y)) }]; })).values()];
    discs.append(...faces.slice(0, 5).map((w) => aiDisc(w.info, [...new Set(w.names)].join(", "))), ...(faces.length > 5 ? [h("small", "", `+${faces.length - 5}`)] : []), ...(x.squares.some((q) => q.who === "") ? [youDisc()] : []));
    if (!discs.childElementCount && x.squares.some((q) => q.expert)) discs.append(signDisc("expert", GOLD, t("flow.expert")));
    if (!discs.childElementCount) discs.append(signDisc("program", CODE));
    if (state === "done" && !past) discs.append(tick());
    const body = h("div", "flow-body"), title = h("div", "flow-t"), turn = named(h("button", "flow-turn"), t("flow.stageOpen", { name: x.name }));
    title.append(h("i", "flow-no", x.no), x.name);
    turn.innerHTML = sign("fold");
    turn.setAttribute("aria-expanded", "false");
    // the one where something is going on is found at a glance: it is lit in the colour of who works there, and says what is being done
    const on = ["work", "you", "stuck"].includes(state) ? r!.calls.filter((c) => c.state !== "done" && x.squares.some((q) => q.id === c.square)) : [], what = [...new Set(on.map((c) => x.squares.find((q) => q.id === c.square)!.what))].join(", ");
    const spent = on.length ? "" : this.spentIn(r, x.name);
    body.append(title, h("div", "flow-q plain", why ? `${tells}. ${why}` : what ? `${tells}: ${what}` : [tells, spent].filter(Boolean).join(" · ")));
    if (on.length) {
      const q = x.squares.find((y) => y.id === on[0].square)!, who = this.castAt(q, on[0]), [a, b] = state === "you" || (!who.length && !q.code && !q.expert) ? YOU : q.expert ? GOLD : who.length ? hueOf(this.who(who[0]).info) : CODE, line = h("div", "flow-does");
      el.classList.add("now", ...(state === "work" ? ["busy"] : state === "you" ? ["asks"] : []));
      const open = on.find((c) => c.state === "open");
      if (open) {
        el.append(this.hereNow(open, state === "you", x.name));
      }
      el.style.setProperty("--a", a);
      el.style.setProperty("--b", b);
      if (state === "work") {
        const crew = on.flatMap((c) => this.castAt(x.squares.find((y) => y.id === c.square)!, c)).filter((n) => this.shot!.workers[n.seat]);
        line.append(...crew.map((n) => this.doing(this.shot!.workers[n.seat].id, n, crew.length === 1)));
        body.append(line);
      }
    }
    // (a mere sign that it is done shows nothing: then the newest thing that was made there)
    const ids = new Set(x.squares.map((q) => q.id)), shows = (g: FlowGiven) => g.files.length > 0 && !(s.parcels.find((p) => p.name === g.parcel)?.content.hidden && r!.state !== "done" && r!.state !== "stopped"), made = r?.givens.filter((g) => ids.has(g.from) && shows(g)) ?? [];
    this.dress(el, discs, body, gave && shows(gave) ? gave : made.filter((g) => g.files.some((f) => f.kind === "model")).at(-1) ?? made.at(-1), s, r, FOLD_HIGH);
    el.append(turn);
    el.classList.toggle("dim", state === "later");
    el.addEventListener("click", (e) => { e.stopPropagation(); this.turnStage(x.name, e.altKey); });
    return el;
  }
  /** Puts a card together: the discs over its left edge, the words, at the right what was made. */
  private dress(el: HTMLElement, discs: HTMLElement, body: HTMLElement, made: FlowGiven | undefined, s: FlowScheme, r: FlowRun | undefined, high: number) {
    const top = h("div", "flow-top");
    discs.style.setProperty("--n", String(discs.querySelectorAll(".flow-disc").length));
    top.style.setProperty("--n", discs.style.getPropertyValue("--n"));
    top.append(body);
    if (made?.files.length) {
      const pack = packOf(s, made, r?.givens ?? [made]), x = new Made(this.id, this.api, made.files, high, (thing) => openThing(this.id, this.page, this.api, thing, pack), () => this.settle());
      if (!x.empty) { this.mades.set(el, x); top.append(x.el); }
    }
    top.prepend(discs);
    el.append(top);
  }
  /** A picture has come and takes another place than thought: placed anew, once for all that come together. */
  private settle() {
    if (this.coded) { requestAnimationFrame(() => this.code.refit()); return; }
    if (!this.settling) this.settling = requestAnimationFrame(() => {
      this.settling = 0;
      const more = this.slides - performance.now(); // (not while its parts are on their way)
      if (more > 0) { this.settling = 1; window.setTimeout(() => { this.settling = 0; this.settle(); }, more); return; }
      if (this.stale || !this.canvas.isConnected) return;
      // a picture above has come or gone: what is looked at stays where it is, before all the step that waits for the user
      const was = this.standing(), yours = new Set(this.yours().map((x) => x.q.id)), keep = this.nearest(was, (id) => yours.has(id)) ?? this.nearest(was);
      this.place();
      const now = keep && this.standing().get(keep), off = now ? now.top - was.get(keep)!.top : 0;
      if (Math.abs(off) >= 1) this.scroll.scrollTop += off;
      if (this.sought && Date.now() < this.sought.until) this.sought.show();
    });
  }
  /** The part that is looked at: the one that lies at the upper edge of the view, else the nearest to it. */
  private nearest(was: Map<string, DOMRect>, of: (id: string) => boolean = () => true): string | undefined {
    const view = this.scroll.getBoundingClientRect(), line = view.top + 60, far = (b: DOMRect) => Math.max(0, b.top - line, line - b.bottom);
    return [...was].filter(([id, b]) => id !== "end" && of(id) && b.bottom > view.top + 40 && b.top < view.bottom).sort((a, b) => far(a[1]) - far(b[1]))[0]?.[0];
  }
  private settling = 0;
  /** Whether a card is of another size than it was laid out with, of the scheme and of those inside its steps: its words change while it works. */
  private other: (() => boolean)[] = [];
  private readonly grew = new ResizeObserver(() => { if (this.shown && !this.stale && !this.frame && this.other.some((is) => is())) this.settle(); });
  /** Which run is drawn now. */
  private drawnAt?: number;
  /** Until then the parts slide to their places. */
  private slides = 0;

  /** The AIs at a call of a square. */
  private castAt(q: FlowSquare, c: FlowCall | undefined, thing?: Inside): Hand[] {
    const names = q.team?.map((n, i) => (i ? thing?.by?.[n] : c?.by) ?? n) ?? (q.who && !q.each && !q.code && !q.expert ? [c?.by ?? q.who] : []);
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
  /** Where a part will stand once it has slid to its place. */
  private atRest(el: HTMLElement): DOMRect {
    const all: Animation[] = [];
    for (let x: Element | null = el; x && x !== this.scroll; x = x.parentElement) all.push(...x.getAnimations());
    const was = all.map((a) => a.currentTime);
    for (const a of all) a.currentTime = a.effect?.getComputedTiming().endTime ?? a.currentTime;
    const b = el.getBoundingClientRect();
    all.forEach((a, i) => { a.currentTime = was[i]; });
    return b;
  }
  /** This part comes into view, smoothly. Only the hand takes the scheme off the edges of the view: here it stays as far as it fills it. */
  private bring(el: HTMLElement, block: "start" | "center") {
    const { x, y } = this.home ?? { x: 0, y: 0 }, s = this.scroll, a = this.atRest(el), b = s.getBoundingClientRect(), vh = s.clientHeight - this.covered;
    const lx = a.left - b.left, side = lx < 0 || a.width > s.clientWidth ? lx : Math.max(0, lx + a.width - s.clientWidth), most = (whole: number, view: number, from: number, to: number) => Math.max(from, Math.min(to, from + whole - view));
    const top = s.scrollTop + a.top - b.top - (block === "center" ? Math.max(0, (vh - a.height) / 2) : ABOVE), left = s.scrollLeft + side;
    s.scrollTo({ top: most(this.high, vh, y, top), left: s.classList.contains("fits-x") ? x : most(s.scrollWidth - s.clientWidth, s.clientWidth, x, left), behavior: "smooth" });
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
  /** The AIs who live in a stage, in the scheme, or in that of a thing: small discs. */
  private crew(all: Hand[]): HTMLElement | undefined {
    if (!all.length) return undefined;
    const el = h("div", "flow-crew");
    el.append(...all.map((x) => { const w = this.who(x), d = aiDisc(w.info, w.name, (at) => this.openAi(x, at), "small"); this.discs.push({ el: d, hand: x }); return d; }));
    this.tellDiscs();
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
  private tellDiscs() {
    const { asked, waits } = this.calledNow, runs = this.shot?.run?.state === "running";
    for (const { el, hand } of this.discs) {
      const w = runs ? this.shot!.workers[hand.seat] : undefined, on = !!w && !!this.states.get(w.id)?.running, past = !!w && !on && asked.has(hand.seat), soon = runs && waits.has(hand.seat), name = this.called(hand);
      el.classList.toggle("alive", on);
      el.classList.toggle("past", past && !soon);
      el.title = on || soon || past ? `${name}\n${t(on ? "flow.aiAlive" : soon ? "flow.aiWaits" : "flow.aiPast")}` : name;
    }
  }

  /** The start: the task with its pictures. */
  private begin(s: FlowScheme, r: FlowRun | undefined, sub?: FlowSub | null): HTMLElement {
    const g = r?.givens[0], el = h("div", "flow-sq begin"), discs = h("div", "flow-discs"), body = h("div", "flow-body"), says = g?.text.trim() ? this.saying(g.text) : undefined;
    if (sub !== undefined) {
      el.classList.add("low");
      discs.append(signDisc("each", YOU));
      body.append(h("div", "flow-t", sub?.key ?? s.input));
      el.append(discs, body);
    } else {
      el.classList.add("mid");
      discs.append(signDisc("text", YOU));
      const line = h("div", `flow-q ${says ? "" : "plain"}`.trim(), says ? "" : g ? t("flow.files", { n: g.files.length }) : holdsLine(s.parcels.find((p) => p.name === s.input)!));
      if (says) line.append(says);
      body.append(h("div", "flow-t", t("flow.start")), line);
      this.dress(el, discs, body, g, s, r, MID_HIGH);
    }
    if (g) { el.classList.add("click"); el.addEventListener("click", (e) => { e.stopPropagation(); this.openParcel(s, r, g.parcel, el); }); }
    return el;
  }
  /** The end of the scheme inside of a step: what came out. */
  private endIn(r: FlowRun | undefined): HTMLElement {
    const g = r?.state === "done" ? r.givens.at(-1) : undefined, el = h("div", `flow-sq low${r && !g ? " dim" : ""}`), discs = h("div", "flow-discs"), body = h("div", "flow-body");
    discs.append(signDisc("pick", DONE));
    body.append(h("div", "flow-t", g ? g.parcel : t("flow.end")));
    el.append(discs, body);
    if (g) { const s = this.shot!.scheme!.squares.find((q) => q.each?.scheme.parcels.some((p) => p.name === g.parcel))?.each?.scheme; el.classList.add("click"); el.addEventListener("click", (e) => { e.stopPropagation(); if (s) this.openParcel(s, r, g.parcel, el); }); }
    return el;
  }
  private finish(s: FlowScheme, r: FlowRun | undefined): HTMLElement {
    this.result ??= new ResultBox(this.id, this.page, this.api, (name, at) => { const f = this.shot; if (f?.scheme) this.openParcel(f.scheme, f.run, name, at); });
    this.result.set(s, r, this.shot?.copies.find((c) => c.no === r?.no)?.title);
    return this.result.el;
  }

  // ---- those who look on, and the way back ----

  private watcherDisc(w: FlowSquare, c?: FlowCall): HTMLElement { const [x] = this.castAt(w, c), y = this.who(x); return aiDisc(y.info, `${y.name}: ${w.what}`, (at) => this.openAi(x, at), "small"); }
  private get backDeeds(): Omit<BackDeeds, "onSize"> {
    const s = this.shot!.scheme!, no = this.at;
    return { me: () => youDisc("small"), mark: (from) => { const w = s.watchers?.find((x) => x.id === from); return w ? this.watcherDisc(w) : signDisc("micro", CODE, "", "small"); }, send: (a) => this.api.flowBack(this.id, { run: no, ...a }) };
  }
  /** What those at one step found, whole; while the run goes on the user may go back there from here. */
  private openWatch(at: HTMLElement, all: FlowSquare[]) {
    const passed = this.shot!.passed ?? [], ids = new Set(all.map((w) => w.id)), part = passed.find((p) => p.points.some((x) => ids.has(x.from))), points = part?.points.filter((x) => ids.has(x.from)) ?? [];
    if (this.shot!.run?.state !== "running" || !points.length) {
      const said = all.flatMap((w) => { const g = this.shot!.run!.givens.filter((x) => x.from === w.id).at(-1); return g ? [{ w, g }] : []; }), body: HTMLElement[] = [];
      for (const { w, g } of said) { const own = points.filter((x) => x.from === w.id), one = h("div", "flow-came"); one.append(h("div", "flow-by", `${this.called(this.castAt(w, undefined)[0])}: ${w.what}`), ...(g.text ? [h("div", "flow-text", g.text)] : []), ...own.map((x) => h("div", "flow-text", [x.what, x.where, x.why].filter(Boolean).join("\n")))); body.push(one); }
      this.openCard(at, h("b", "", t("flow.wSaid")), body);
      return;
    }
    const key = backOf(this.at, part!.to), field = new FlowField(this.api, this.page, 2, 160, (x) => { why.textContent = x; why.hidden = !x; }), why = h("div", "flow-why"), list = new BackList(field, { ...this.backDeeds, send: async (a) => { const no = await this.backDeeds.send(a); if (!no && !a.seek) { this.drafts.set(key, undefined); this.closeCard(); } return no; }, onSize: () => undefined }, part!.to);
    why.hidden = true;
    field.input.placeholder = t("flow.backText");
    field.restore(this.drafts.get(key) ?? {});
    field.onChange = () => { this.drafts.set(key, field.draft); this.timeStands(); };
    field.onSpeak = () => { this.backSpoken = field.speaks; this.timeStands(); };
    list.set(passed);
    this.openCard(at, h("b", "", part!.name), [...field.parts, why, list.root], "back");
    for (const { q, c } of this.yours()) if (q.lead && !c.term?.held) this.api.flowBegun(this.id, c.id, true); // (they are there: from now on it waits for them alone)
    const { close } = this.card!;
    this.card!.close = () => { field.dispose(); this.backSpoken = false; close(); this.timeStands(); };
    requestAnimationFrame(() => field.fit());
  }

  /** What was said, in quotes: so much of it as the card has room for (tell). */
  private readonly said = new WeakMap<HTMLElement, string>();
  private saying(text: string): HTMLElement { const el = h("span", "flow-saying"); this.said.set(el, refsRead(text)); return el; }
  /** thing: the one of a "for each" it is drawn for. */
  private step(s: FlowScheme, q: FlowSquare, r: FlowRun | undefined, thing?: Inside): { el: HTMLElement; hue: Hue; kind: Kind } {
    const calls = r?.calls.filter((c) => c.square === q.id) ?? [], c = calls.at(-1), on = this.shot?.run?.state === "running" && r?.state === "running" && c && c.state !== "done" ? c : undefined, waits = !q.who && on?.state === "open";
    const cast = this.castAt(q, c, thing), looks = cast.map((n) => this.who(n)), low = !!q.code && !on?.trouble, kind: Kind = low ? "low" : waits ? "big" : "mid", expert = q.expert ? this.shot!.experts[q.expert] : undefined, lacks = !!expert && expert.state !== "ok", hue = q.each ? STAGE_HUE : q.code ? CODE : expert ? (lacks ? RED : GOLD) : looks.length ? hueOf(looks[0].info) : YOU;
    const asked = expert && [...calls].reverse().flatMap((x) => [...(x.advice ?? [])].reverse()).find((x) => x.no)?.no; // the last question of an expert's step
    const el = h("div", `flow-sq ${kind} ${q.each ? "each" : q.code ? "code" : expert ? `expert${lacks ? " lacks" : ""}` : q.team ? "team" : cast.length ? looks[0].cls : "you"}`), discs = h("div", "flow-discs"), body = h("div", "flow-body"), meta = h("div", "flow-meta-line");
    el.dataset.square = q.id;
    el.style.setProperty("--a", hue[0]);
    el.style.setProperty("--b", hue[1]);
    discs.append(...(q.each ? [signDisc("each", STAGE_HUE)] : q.code ? [signDisc(q.code.join ? "join" : "program", CODE, "Focus")] : expert ? (lacks || !expert.seats.length ? [signDisc("expert", hue)] : this.experts.discs(expert, on?.state === "waiting" ? undefined : asked)) : cast.length ? cast.map((n, i) => aiDisc(looks[i].info, looks[i].name, (at) => this.openAi(n, at))) : [youDisc()]));
    const old = !!c && !!r && overtaken(s, r).has(q.id);
    el.classList.toggle("old", old);
    if (c?.state === "done" && !on && !old) discs.append(tick());
    if (on && on.state === "open") el.append(this.hereNow(on, waits, undefined, r));
    body.append(h("div", "flow-t", q.what));
    el.classList.toggle("dim", !!r && !c);
    if (q.code?.argv) el.title = this.command(q.code.argv.join(" "));
    if (q.code?.tool) el.title = [q.code.tool.name, ...(q.code.tool.set ? [JSON.stringify(q.code.tool.set)] : [])].join(" ");
    // the last words said there, of a chat or in what was given
    const says = r?.chats?.[q.id]?.says ?? [], mine = r?.givens.filter((g) => g.from === q.id) ?? [], hidden = (g: FlowGiven) => !!s.parcels.find((p) => p.name === g.parcel)?.content.hidden && !this.over;
    const about = !q.who && c ? mainAt(s, r!, q, c) : undefined, say = says.filter((x) => x.from && x.text.trim()).at(-1), gave = mine.filter((g) => g.text.trim() && !hidden(g)).at(-1);
    const part = q.code && mine.at(-1)?.missed; // a check that could not look at all it had to
    if (part) { const x = h("div", "flow-q plain part", typeof part === "string" ? `${t("flow.checkedPart")}: ${part}` : t("flow.checkedPart")); x.title = x.textContent!; body.append(x); }
    const words_ = !low && !waits ? say?.text ?? gave?.text : undefined;
    if (words_?.trim()) { const line = h("div", "flow-q"); line.append(this.saying(words_)); if (say && cast.length > 1) line.prepend(h("b", "", `${this.who(this.hand(q, say.from, thing)).name}: `)); body.append(line); }
    else if (!q.who && mine.length && !waits) { const g = mine.at(-1)!; body.append(h("div", "flow-q plain", [s.arrows.find((a) => a.from === q.id && a.parcel === g.parcel && a.button)?.button ?? g.parcel, ...(g.term ? [t(g.by ? "flow.byLead" : "flow.byTerm")] : [])].join(" · "))); }
    else if (!q.who && !q.each && r && !c) body.append(h("div", "flow-q plain", t("flow.youLater")));
    // (what the user decided upon stands at their step when they gave no files themselves)
    const made = mine.filter((g) => g.files.length && !hidden(g)).at(-1) ?? (about?.files.length ? about : undefined);
    if (low) { const x = made && new Made(this.id, this.api, made.files.filter((f) => f.kind === "image").slice(0, 3), LOW_HIGH, (thing_) => openThing(this.id, this.page, this.api, thing_, packOf(s, made, r!.givens)), () => this.settle()); el.append(discs, body); if (x && !x.empty) { this.mades.set(el, x); el.append(x.el); } }
    else this.dress(el, discs, body, waits ? undefined : made, s, r, kind === "big" ? BIG_HIGH : MID_HIGH);
    if (expert) {
      const no = asked;
      const kick = h("span", "flow-xkick", `${expert.name} · `);
      kick.append(h("small", "", this.experts.kicker(expert)));
      meta.append(kick, ...this.experts.instead(q.expert!, expert));
      if (lacks) body.append(...this.experts.mends(q.expert!, expert));
      else if (c?.state !== "done") body.append(...this.experts.without(expert, on?.state === "waiting" ? undefined : no));
      if (no) { el.classList.add("click"); el.addEventListener("click", (e) => { e.stopPropagation(); this.experts.talks?.open(no); }); }
    }
    for (const x of mine.at(-1)?.unadvised ?? []) { const y = h("div", "flow-q plain part", `${t("flow.xNoAdvice")} (${this.shot!.experts[x.expert]?.name ?? x.expert}): ${x.why}`); y.title = y.textContent!; body.append(y); }
    // who, which round it is, how much was said
    if (cast.length) meta.append(h("span", "flow-names", looks.map((x) => x.name).join(", ")));
    if (q.sees) { const lock = named(h("i", "flow-lock"), t("flow.seesOnly")); lock.innerHTML = sign("lock"); meta.append(lock); }
    if (old) meta.append(h("span", "", t("flow.oldRound"))); else if (c && c.n > 1) meta.append(h("span", "", t("flow.round", { no: c.n })));
    const spent = r && !on && this.timeOf(r)?.steps[q.id]; // (at work its sign tells it)
    if (spent && spent >= 60_000) { const el_ = h("span", "flow-spent", took(spent)); el_.title = t("flow.workedTip"); meta.append(el_); }
    // (how long they waited for the user stands at the user's step alone, it goes into no sum)
    const waited = !q.who && !q.each && !waits ? calls.reduce((n, x) => n + Math.max(0, (x.doneAt ?? 0) - (x.askedAt ?? x.doneAt ?? 0)), 0) : 0;
    if (waited >= 60_000) meta.append(h("span", "flow-spent", t("flow.waitedYou", { time: took(waited) })));
    if (waits) meta.append(h("span", "flow-now", t("flow.waitsYou")));
    const line = h("div", "flow-doing"), shows: HTMLElement[] = [];
    if (on && !waits && (!q.each || on.trouble || on.place)) {
      if (on.trouble) { el.classList.add("stuck"); line.textContent = on.trouble.k === "limit" ? t("flow.limitTill", { time: on.trouble.text }) : t("flow.standsWhy", { why: on.trouble.text }); line.title = on.trouble.text; if (on.trouble.k !== "limit") shows.push(h("div", "flow-mends", this.shot!.leads ? t("flow.mends", { who: this.shot!.leads }) : t("flow.mendsNone"))); }
      else if (on.place?.kind === "memory" || on.queue?.free !== undefined) line.append(h("span", "flow-soon", waitsFor("memory", on.place?.free ?? on.queue?.free)), ` ${t("flow.beginsItself")}`);
      else if (expert && on.state !== "waiting") { el.classList.add("busy"); const open = on.advice?.find((x) => x.state === "asked"); if (open) line.append(this.experts.going(open.no)); }
      else if (on.advice?.some((x) => x.by && x.state === "asked") && !cast.some((n) => { const st = this.states.get(this.shot!.workers[n.seat]?.id ?? ""); return !!st?.running && st.state !== "wait" && st.state === "busy"; })) {
        el.classList.add("advised");
        for (const x of on.advice) if (x.by && x.state === "asked") line.append(this.experts.going(x.no, t("flow.xWaits", { name: this.shot!.experts[x.expert]?.name ?? x.expert })));
      }
      else if (q.code && on.state !== "waiting") { el.classList.add("busy"); if (on.queue) line.textContent = waitsFor("program"); }
      else if (on.state === "waiting") { const late = cast.filter((n) => { const st = this.states.get(this.shot!.workers[n.seat]?.id ?? ""); return !!st?.running && st.state === "busy"; }).map((n) => this.called(n)); line.textContent = on.place ? waitsFor(on.place.kind) : late.length ? t("flow.lastTurn", { who: late.join(", ") }) : t("flow.queued"); }
      else {
        el.classList.add(cast.some((n) => this.asking.has(this.shot!.workers[n.seat]?.id ?? "")) ? "asks" : "busy");
        const now = h("span", "flow-does");
        for (const n of cast) {
          const w = this.shot!.workers[n.seat];
          if (!w) continue;
          const asks = this.asking.get(w.id);
          if (asks) {
            const one = q.team ? h("span", "") : line;
            if (q.team) line.append(one);
            const b = h("button", "flow-show", t("flow.showConsole"));
            b.addEventListener("click", (e) => { e.stopPropagation(); this.onConsole?.(w.id); });
            one.append(asks.el = h("span", "flow-soon"));
            shows.push(b);
            continue;
          }
          now.append(this.doing(w.id, n, cast.length === 1));
        }
        if (now.childElementCount) meta.querySelector(".flow-names")?.replaceWith(now);
      }
      if (!q.code || on.trouble || line.childNodes.length) body.append(line, ...shows);
    }
    if (!low) body.append(meta);
    if (cast.length) body.append(this.micros(q));
    if (cast.length && r) this.talk(el, meta, q, r, on, cast, thing);
    if (!meta.childElementCount) meta.remove();
    if (waits) {
      const key = `${r!.no}.${on!.id}`;
      let y = this.you.get(key);
      if (!y) { y = new PersonSquare(this.id, this.page, this.api, s, r!, q, on!, this.drafts.get(key), (d) => this.keepAnswer(key, on!.id, d)); y.onBegun = () => this.api.flowBegun(this.id, on!.id, this.begunAt(key, on!.id)); this.you.set(key, y); } else y.renew(on!);
      y.points(this.at, this.pointsOf(on!.id), { let: this.letBe, drafts: this.drafts, begun: this.reasonBegun, by: (who) => this.named([who]).nodes });
      if (!thing && this.shot!.passed?.some((p) => !p.now || p.points.length)) y.back(this.shot!.passed, this.backDeeds);
      y.onSize = () => { if (!this.coded) this.fit(); }; // (beside the code it takes the room it needs)
      el.classList.add("wait");
      el.classList.toggle("timed", !!q.wait);
      this.slots.push({ el, root: y.root });
    }
    this.tellDoings();
    this.tellAsked();
    return { el, hue, kind };
  }
  /** The sign on a step where the run stands now: no other step has one. It tells how long the user is waited for; else how long there was work, at this step or in this stage. */
  private hereNow(c: FlowCall, yours: boolean, stage?: string, r = this.shot?.run): HTMLElement {
    const el = h("div", `flow-here${yours ? " yours" : ""}`), since = c.askedAt ?? c.at;
    el.append(h("i", ""), this.ticks(h("span", ""), () => {
      if (yours) return `${t("flow.waitsYou")} · ${took(Date.now() - since)}`;
      const x = r && this.timeOf(r), step = took(x?.go[c.square]?.[0] === c.id ? x.go[c.square][1] : 0), all = took((stage ? x?.stages[stage] : x?.steps[c.square]) ?? 0);
      return !x ? t("flow.hereNow") : `${t("flow.hereNow")} · ${step === all || !stage && x.steps[c.square] === undefined ? all : t(stage ? "flow.hereStage" : "flow.hereStep", { stage: all, step, all })}`;
    }));
    return el;
  }
  /** What tells a time that goes on: told anew from time to time, as long as it is seen. */
  private heres: { el: HTMLElement; text: () => string }[] = [];
  private readonly hereClock = window.setInterval(() => this.tellHeres(), 20_000);
  private ticks(el: HTMLElement, text: () => string): HTMLElement { this.heres.push({ el, text }); el.textContent = text(); return el; }
  private tellHeres() { this.copies.tell(); for (const { el, text } of this.heres) { const now = text(); if (el.textContent !== now) el.textContent = now; } }
  /** How long there was work in each run, by its number: main tells it anew every few seconds. */
  private readonly times = new Map<number, FlowTime>();
  worked(no: number, time: FlowTime) { this.times.set(no, time); this.copies.worked(no, time.all); if (no === this.at) this.tellHeres(); }
  /** (what goes on inside of a "for each" is counted at its step) */
  private timeOf(r: FlowRun): FlowTime | undefined { return r === this.shot?.run ? this.times.get(r.no) ?? r.time : undefined; }
  private spentIn(r: FlowRun | undefined, stage: string): string { const ms = r && this.timeOf(r)?.stages[stage]; return ms ? took(ms) : ""; }
  /** Where the run stands when that is out of sight: a press goes there. It stands at the edge it lies behind. */
  private readonly toNow = h("button", "flow-tonow");
  private tellNow() {
    const all = this.coded ? [] : Array.from(this.canvas.querySelectorAll<HTMLElement>(":scope > .flow-sq:has(> .flow-here)")), view = this.scroll.getBoundingClientRect(), b = this.toNow;
    const at = all.map((el) => ({ el, box: el.getBoundingClientRect() })), low = view.bottom - this.covered - 40, seen = at.some(({ box }) => box.bottom > view.top + 40 && box.top < low), to = (at.find(({ el }) => el.classList.contains("wait")) ?? at[0]);
    b.hidden = seen || !to || !view.height;
    if (b.hidden) return;
    const what = to.el.querySelector(".flow-t")?.lastChild?.textContent ?? "", up = to.box.bottom <= view.top + 40, yours = to.el.classList.contains("wait") || to.el.classList.contains("asks"), text = `${t(yours ? "flow.waitsYou" : "flow.hereNow")}: ${what[0]?.toUpperCase() ?? ""}${what.slice(1)}`;
    b.classList.toggle("up", up);
    b.classList.toggle("yours", yours);
    b.style.setProperty("--a", to.el.style.getPropertyValue("--a"));
    b.style.top = up ? `${this.scroll.offsetTop + 12}px` : "";
    b.style.bottom = up ? "" : `${this.covered + 16}px`;
    if (b.lastElementChild!.textContent !== text) b.lastElementChild!.textContent = text;
    b.onclick = () => this.bring(to.el, to.el.getBoundingClientRect().height > this.scroll.clientHeight - this.covered ? "start" : "center");
  }
  /** The microskills an AI's square is handed, under the names of its AIs: a click opens the text of one. Without any: an empty place. */
  private micros(q: FlowSquare): HTMLElement {
    const row = h("div", "flow-micros");
    for (const id of q.microskills ?? []) {
      const { name, about } = this.shot!.microskills[id] ?? { name: id, about: "" }, b = h("button", "flow-micro");
      b.innerHTML = sign("micro");
      b.append(h("span", "", name));
      b.title = `${t("flow.micro", { name })}${about ? `\n${about}` : ""}`;
      b.addEventListener("click", (e) => { e.stopPropagation(); void this.api.flowMicroskill(this.id, id).then((text) => { if (b.isConnected) this.openCard(b, h("b", "", name), [...(about ? [h("div", "flow-by", about)] : []), h("div", "flow-text prompt", text)]); }); });
      row.append(b);
    }
    if (!row.childElementCount) { const none = h("i", "flow-micro none"); none.title = t("flow.microNone"); row.append(none); }
    return row;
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
  /** A place for what this one does. */
  private doing(mid: string, n: Hand, alone: boolean): HTMLElement {
    const el = h("span", "");
    el.style.setProperty("--h", hueOf(this.who(n).info)[0]);
    this.doings.set(mid, { el, name: this.called(n), alone });
    return el;
  }
  /** What the AIs at work do now, in a few words. */
  private tellDoings() {
    for (const [mid, { el, name, alone }] of this.doings) {
      const st = this.states.get(mid), does = st?.running ? doingText(st, false, true, false) : t("member.starting"), rests = st?.running && st.state !== "busy";
      // (of several only the first word, "thinking", "running": there is room for no more, all of it stands under the mouse)
      const text = rests ? (alone ? name : "") : alone ? `${name}: ${does}` : (st?.running && st.doing ? doingText({ ...st, doing: { k: st.doing.k } }, false, true, false) : does).split(" ")[0];
      if (el.textContent === text) continue;
      el.textContent = text;
      el.title = rests ? name : `${name}: ${does}`;
    }
  }

  // ---- the chats of the squares ----

  /** The chat of a square of AIs: a few lines while it is at work; a click on the square lets it grow, a click past it makes it small. */
  private talk(el: HTMLElement, meta: HTMLElement, q: FlowSquare, r: FlowRun, on: FlowCall | undefined, cast: Hand[], thing?: Inside) {
    const says = r.chats?.[q.id]?.says ?? [], no = this.at, live = this.shot!.run!.state === "running" && r.state === "running", key = `${this.shot!.run!.no}|${r.first ?? 0}|${q.id}`;
    let x = this.talks.get(key);
    const held = this.grown === key && !!x?.written; // what is being written does not go from under the hands, even when the work there is over
    if (!live && !says.length && !held) return;
    if (!x) {
      const box = x = new TalkBox(this.id, this.page, this.api, {
        draft: this.drafts.get(key), keep: (d) => this.drafts.set(key, d),
        send: (text, files) => this.api.flowSay(this.id, no, q.id, this.calls.get(key), text, files),
        moves: () => { this.moving.add(box); this.move(); }, less: () => (this.coded ? this.code.close() : this.grow(undefined)), room: () => (this.coded ? this.code.room : this.scroll.clientHeight) - this.covered,
      });
      this.talks.set(key, box);
    }
    this.casts.set(key, cast.flatMap((n) => this.shot!.workers[n.seat]?.id ?? []));
    this.calls.set(key, r.calls.filter((c) => c.square === q.id).at(-1)?.id ?? (r.first ? r.calls.at(-1)?.id : undefined));
    const next = !on || on.state !== "open", hears = next ? [] : cast.flatMap((n) => { const w = this.shot!.workers[n.seat]; return w && this.shot!.hears[no]?.includes(w.id) ? [w] : []; });
    x.set({ says, who: (n) => this.who(this.hand(q, n, thing)), writes: live || held,
      hears: hears.length && cast.length === 1 ? h("div", "") : hearLine(hears, t(!live ? "flow.hearDone" : on ? "flow.hearStands" : r.calls.some((c) => c.square === q.id) ? "flow.hearOver" : "flow.hearLater")),
      hint: t(next ? "flow.sayNext" : cast.length > 1 ? "flow.sayThem" : "flow.sayIt", { who: this.called(cast[0]) }) });
    const mark = h("i", "flow-chatmark");
    mark.innerHTML = sign("chat");
    mark.append(says.length ? String(says.length) : "");
    meta.append(mark);
    el.dataset.talk = key;
    el.append(x.root);
    el.classList.toggle("grown", this.grown === key);
    // (beside the code its chat is open from the beginning; one inside of a "for each" gets a card of its own)
    el.addEventListener("click", () => { if (!this.coded) this.grow(key); else if (!el.parentElement?.classList.contains("flow-cside")) this.code.goTo(q.id); });
    if (!live) return;
    // files dropped on the square go into its field
    const chat = x;
    el.addEventListener("dragover", (e) => { e.preventDefault(); e.stopPropagation(); });
    el.addEventListener("drop", (e) => { e.preventDefault(); e.stopPropagation(); this.grow(key); chat.drop(Array.from(e.dataTransfer?.files ?? [])); });
  }
  /** calm: the keyboard stays where it is. */
  private grow(key: string | undefined, calm = false) {
    if (this.grown === key) return;
    const was = this.grown;
    this.grown = key;
    for (const el of Array.from(this.canvas.querySelectorAll<HTMLElement>(".flow-sq[data-talk]"))) el.classList.toggle("grown", el.dataset.talk === key);
    if (was) this.talks.get(was)?.grow(false);
    if (key) { this.closeCard(); this.talks.get(key)?.grow(true, calm); }
    this.keepHeld();
  }
  /** A press past the grown square makes it small again; what was opened from it (a picture, the voice models) lies over everything. */
  private readonly outside = (e: PointerEvent) => {
    if (this.coded) return; // (there its card is open until another one is, or it is closed)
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
        this.place(false);
        const el = this.grown && this.canvas.querySelector<HTMLElement>(".flow-sq.grown");
        if (el) { const a = el.getBoundingClientRect(), b = this.scroll.getBoundingClientRect(), low = a.bottom + 14 + this.covered - b.bottom; if (low > 0) this.scroll.scrollTop += Math.min(low, Math.max(0, a.top - b.top - 14)); }
      }
      if (more.length) { this.frame = requestAnimationFrame(step); return; }
      const then = this.settled;
      this.settled = undefined;
      then?.();
    };
    this.frame = requestAnimationFrame(step);
  }

  /** Something is new, or a step became higher or lower: everything is drawn anew, the keyboard stays in its field, what is looked at keeps its place, and
   *  the parts that stand elsewhere now slide there. by: the part whose place is kept. */
  private fit(by?: string) {
    if (this.coded) { this.draw(); return; }
    const at = document.activeElement as HTMLElement | null, eye = this.eye, sel = at instanceof HTMLTextAreaElement ? [at.selectionStart, at.selectionEnd] as const : undefined;
    const lines = Array.from(this.canvas.querySelectorAll<HTMLElement>("textarea, .voice-ghost"), (x) => [x, x.scrollTop] as const).filter(([, y]) => y);
    const s = getSelection(), marked = s?.type === "Range" && s.anchorNode && s.focusNode && this.canvas.contains(s.anchorNode) && !sel ? [s.anchorNode, s.anchorOffset, s.focusNode, s.focusOffset] as const : undefined;
    const look = this.stale ? undefined : lookAt(this.canvas), was = this.stale ? new Map<string, DOMRect>() : this.standing(), keep = by ?? this.nearest(was);
    const other = this.drawnAt !== this.at;
    this.drawnAt = this.at;
    // (what breathes and beats goes on where it was, also in a card made anew)
    this.scroll.style.setProperty("--beat", `${-(performance.now() % 22400)}ms`);
    this.draw();
    if (marked?.[0].isConnected && marked[2].isConnected) s!.setBaseAndExtent(...marked);
    this.look(eye);
    const now = this.standing(), ground = by?.startsWith(`${STAGE}/`) ? by.slice(STAGE.length + 1) : undefined, zone = ground && this.canvas.querySelector<HTMLElement>(`:scope > [data-zone="${CSS.escape(ground)}"]`);
    // (of a stage its ground and its card are one and the same thing; what became small while its beginning was far above stays in sight)
    const from = (ground && look?.zones.get(ground)?.box) || (keep && was.get(keep)), to = zone ? zone.getBoundingClientRect() : keep && now.get(keep), view = this.scroll.getBoundingClientRect();
    if (from && to && (ground || !this.scroll.classList.contains("fits-y"))) {
      const off = to.top - Math.max(from.top, Math.min(view.top + 12, from.bottom - to.height));
      if (Math.abs(off) > 1) this.scroll.scrollTop += off;
    }
    // another run is another picture: it comes into sight, nothing of the one before it goes over
    if (look && other) { if (!still.matches) this.canvas.animate([{ opacity: 0 }, {}], { duration: 240, easing: "ease-out" }); } else if (look && slide(this.canvas, view, look)) this.slides = performance.now() + MOVE_MS + 40;
    // (the user's step that comes into view is held to while its pictures still load)
    if (this.sought && Date.now() < this.sought.until) this.sought.show(); else this.sought = undefined;
    for (const [x, y] of lines) x.scrollTop = y;
    if (at?.isConnected && at !== document.activeElement && this.canvas.contains(at)) { at.focus({ preventScroll: true }); if (sel) (at as HTMLTextAreaElement).setSelectionRange(...sel); }
  }
  /** Where the parts are seen now. */
  private standing() { return new Map(Array.from(this.canvas.querySelectorAll<HTMLElement>(":scope > [data-part]"), (el) => [el.dataset.part!, el.getBoundingClientRect()] as const)); }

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
    const key = (e: KeyboardEvent) => { if (e.key === "Escape" && !this.page.querySelector(".chat-view, .mark-window")) { e.stopPropagation(); this.closeCard(); } };
    const close = () => { el.remove(); document.removeEventListener("keydown", key, true); if (this.card?.el === el) this.card = undefined; };
    x.addEventListener("click", () => this.closeCard()); // (whatever its owner does at the end: what is being said into it ends too)
    document.addEventListener("keydown", key, true);
    this.card = { el, close };
    const place = this.root.getBoundingClientRect(), a = at.getBoundingClientRect(), b = el.getBoundingClientRect(), under = a.bottom + 8 - place.top;
    el.style.left = `${Math.max(8, Math.min(a.left + a.width / 2 - b.width / 2 - place.left, place.width - b.width - 8))}px`;
    const least = this.head.offsetHeight + 8, most = place.height - b.height - 8;
    el.style.top = `${Math.max(least, Math.min(most, under <= most ? under : a.top - place.top - b.height - 8))}px`;
  }

  /** Several names of one line, of which one goes at a time: the one that went last with how many others there are, or only how many. A click shows them all, and of each what is in it. */
  private oneOf(s: FlowScheme, r: FlowRun | undefined, all: Name[], over: (ids: string[]) => boolean): HTMLButtonElement {
    const gone = r && all.filter((n) => over(n.ids)).map((n) => ({ n, no: r.givens.filter((g) => g.parcel === n.parcel && n.a.from === g.from).at(-1)?.no ?? 0 })).sort((a, b) => b.no - a.no)[0]?.n, b = h("button", "flow-par many") as HTMLButtonElement;
    b.append(h("i", ""), h("span", "", gone ? gone.parcel : t("flow.oneOf", { n: all.length })), h("small", "", gone ? `+${all.length - 1}` : ""));
    b.title = all.map((n) => n.parcel).join("\n");
    b.addEventListener("click", (e) => {
      e.stopPropagation();
      const list = h("div", "flow-names-all");
      list.append(...all.map((n) => { const x = parcelChip(s.parcels.find((p) => p.name === n.parcel)!, () => this.openParcel(s, r, n.parcel, b)); x.style.setProperty("--c", b.style.getPropertyValue("--c")); x.classList.toggle("dim", !!r && n !== gone); return x; }));
      this.openCard(b, h("b", "", t("flow.oneOf", { n: all.length })), [list], "names");
    });
    return b;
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

  dispose() { clearInterval(this.clock); clearInterval(this.hereClock); this.code.dispose(); this.kase.dispose(); this.result?.dispose(); this.experts.dispose(); for (const x of [...this.you.values(), ...this.talks.values()]) x.dispose(); this.closeCard(); this.places.close(); this.strip.dispose(); cancelAnimationFrame(this.frame); document.removeEventListener("pointerdown", this.outside, true); }
}
