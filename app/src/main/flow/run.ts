// The workflows of the tabs: the scheme that is open in each, its run, the participants at work. The rules of the course are in
// engine.ts; here the AIs are started and called, their limits and failures are seen to, the parcels are kept in the tab's folder.
import type { ChildProcess } from "child_process";
import * as fs from "fs";
import * as path from "path";
import type { FlowAi, FlowAnswer, FlowCall, FlowChecked, FlowFile, FlowGiven, FlowLet, FlowLetAnswer, FlowPlaces, FlowPoint, FlowPut, FlowRemark, FlowReturn, FlowRun, FlowSay, FlowScheme, FlowShot, FlowSlot, FlowSquare, FlowTime, FlowTold } from "../../flowTypes";
import { boardRefs, offBoard, withoutRefs } from "../board/boardHand";
import { postToChat } from "../chat/chatMessages";
import { saveTabState, tabState } from "../chat/chatState";
import { win } from "../core/appState";
import { inFolder, projectKey } from "../core/folders";
import { log } from "../core/log";
import { freeMemory, LEAST_FREE } from "../core/memory";
import { lookAtClock, onWake } from "../core/asleep";
import { commonBinDirs, findExecutable, killAll, sleep } from "../core/processes";
import { newest, writeSafe } from "../core/safeFile";
import { tr, uiLang } from "../core/strings";
import { commandAt } from "../git/commandsAt";
import { worktrees } from "../git/branchCopies";
import { commitAt, gitDirAt, worktreesAt } from "../git/gitFiles";
import { moving } from "../git/repoLock";
import { memberMark } from "../members/agentRules";
import { autoStop, autoWhen, autoWindows, overSoft, pauseLines, worksInFact } from "../members/autopause";
import { findCodex } from "../members/codexProgram";
import { findGemini } from "../members/geminiProgram";
import { findGrok } from "../members/grokProgram";
import { conversationAt, pickFor, startMember, stopMember } from "../members/memberLifecycle";
import { asksPerson, helpersOf, isBusy } from "../members/memberState";
import { after, reckoned, spend } from "./clock";
import { codexHome } from "../members/subscriptions";
import { askInFlow, dropFlowAsk, flowAsk, limitTill, releaseFlow } from "../experts/consults";
import { onlyThoughts, readWay, thoughts } from "../experts/council";
import { projectName } from "../projects/projects";
import { flush, memberSend, typeIn } from "../members/terminalInput";
import { runTool, SHEET, toolNamed, unitWord } from "../tools/toolHost";
import type { Report } from "../tools/toolReport";
import type { AiPick, MemberKind } from "../../tabTypes";
import { drawnBy, elsewhere } from "../tabs/elsewhere";
import { tabDataDir } from "../tabs/tabFolders";
import { fullName, type Member, memberInfo, memberOf, newMember, presentIn, type Tab, tabs } from "../tabs/tabs";
import { adviceWords, owed, owedWords, unadvised } from "./advice";
import { apartDir, belongs, bring, bringAll, bringBefore, bringOwn, calledBy, comesBack, dissolve, givenBack, madeThere, noPaths } from "./apart";
import { asked, begin, behindJoin, callOf, castOf, cut, give, givenOf, type Gift, goOn, handed as handedTo, made, parcelOf, pass, pickFrom, refusal, restsAt, roundOf, seesOnly, squareOf, stop, toAsk, waysOut, wrongIn } from "./engine";
import { tellTitle, titleOf as titleOf_ } from "../tabs/tabTitle";
import { closedAt } from "../window/windowState";
import { entered, gateWay, judged, knows, lookedAt, newsFor, pointsOf, reaches, remarksOf, saidThere, tell as noted, thingOf, type Word, wordsAt, wordsFor, wordsOf as numbered, wrongPoints } from "./case";
import { caseView } from "./caseView";
import { caseText, coverOf, looksFirst, pointLine, pointShort, wordLines } from "./caseWords";
import { filled, handed, runCommand, told, usesFolder } from "./command";
import { copyOf, freeNumber, nameIn, onlyWaits, titleOf, waitsOf } from "./copies";
import { callIn, feed, filesOf, gathered, openEach, type Part, partOf, partsOf, readWith, withGone } from "./each";
import { beside, drop, dropMade, keep, keepAlong, kindOf, lookOver, wholeWords } from "./files";
import { expertNow, expertsAway, expertsNow, lacking as lackingExperts, lackWords, setSwap, swapped, type Swaps, swapsOf } from "./flowExperts";
import { aiAt, aiOfSeat, allAis, allSquares, CODE, EACH, EXPERT, expertsIn, placesOf, seatOf, seatsIn } from "./graph";
import { againWords, goBack, handsUp, partNames, passedIn } from "./goBack";
import { joined } from "./join";
import { away, calledSo, COPY, microskill, microskillsOf, microskillWords, textsOf } from "./microskills";
import { byAnswer, foundBy, foundWords } from "./toolSquare";
import { findFlow, folderOf, freeze, isDir, melt, mended, ofTab, putTypes, shownFile, tabRoot } from "./places";
import { openScheme, type Scheme } from "./scheme";
import { once, seal } from "./store";
import { type Known, stampNow, sweep, wordsIn } from "./tidy";
import { planAside } from "./tidyAside";
import { type Asks, earlier, lacks, MOST, mostOf, type Needs, needsOf, SORTS, sum, type Takes, takesOf, together } from "./slots";
import { against, hear, left, readable, say, saysOf, silent, unhear, unheard, unseal, wakes } from "./talk";
import { faultLine, SORT } from "./words";
import { toolsOver } from "../tools/toolCalls";
import { aloneWords, answerWords, callWords, chatWords, goOnWords, lateWords, limitWords, nudgeWords, type OnlyPart, onlyWords, questionWords, sayLines, silentWords, spokenOf, workerRules } from "./workerWords";

/** at: the folder the paths of the run lead into the project by. */
interface RunPlace { project: string; repo?: string; branch?: string; commit?: string; name?: string; at?: string }
/** A run on view: under way, interrupted, or over. Several of one scheme may be, side by side: its copies. */
export interface Live {
  tab: Tab; name: string; dir: string; scheme: Scheme; s: FlowScheme; r: FlowRun;
  /** The AI of the chat that started it: it leads, and is told of what happens. */
  by: string;
  /** Its AIs that were started, by their seats (graph.ts, seatOf). */
  workers: Map<string, Member>;
  asks: Map<number, Ask>;
  /** Calls in which something is being taken; what the one who leads added to a call; calls whose trouble it could not hear of. */
  taking: Set<number>; notes: Map<number, string>; unheard: Set<number>;
  /** Words of the user whose files are still being copied: what is given waits for them. */
  coming: Set<Promise<unknown>>;
  unsaved?: true;
  /** The run as it was before the user's answer: that is on view until the answer is on the disk. */
  before?: FlowRun;
  /** What was given last is not gone on with yet: it is not written down, or what follows from it is not. */
  behind?: true;
  /** The conversations its participants had before Focus was closed: a run that goes on takes them up. */
  talks?: Record<string, { session?: string; sub?: string }>;
  /** It began with a Focus that keeps its folders in order (tidy.ts); those of before are left as they are. calm: when they are looked over next; known: what was read in its files; tidied: how much was deleted in them. */
  tidies?: true; calm?: NodeJS.Timeout; known?: Known; tidied?: { files: number; bytes: number };
  /** Where it works: what the tab looked at when it began. The tab may look elsewhere since. name: of the project, by it that is found again on another computer. */
  place: RunPlace;
  /** Programs that run for its squares of code. */
  procs: Set<ChildProcess>;
  /** Ends the precise tools that work for them. */
  off: AbortController;
  /** Ends what runs for one call: its program, its tool. */
  ends: Map<number, () => void>;
  /** It goes on by itself once its tab is open again (wakeRuns). woke: when it did, for as long as it is not sure that Focus stands that. */
  sleeps?: true; woke?: number;
  /** Which copy it is, the number its AIs have after their names, and what it is about. closed: the user took it off the view. */
  copy: number; title: string; closed?: true;
  /** What the scheme brings along, as it was when the run began: a copy in the run's folder, its files with a print of each. */
  folder?: Record<string, string>;
  /** The microskills its squares are handed, by their names: their texts out of that copy. */
  skills?: Record<string, string>;
  timer?: NodeJS.Timeout; soon?: NodeJS.Timeout;
  /** Its working clock (clock.ts): when it was looked at last, told to the window, written down. */
  clock?: { at: number; told: number; kept: number };
  /** The user is asked whether the workflows of a tab out of an archive may begin anything (firstAsks). */
  asksFirst?: true;
}
// a call belongs to the scheme itself or to one thing of a "for each"
readWith(() => ({ thing: tr("flow.thingWords"), count: tr("flow.countWords"), much: tr("flow.muchWords") }));
const at = (l: Live, c: FlowCall) => partOf(l.s, l.r, c);
const squareOfCall = (l: Live, c: FlowCall): FlowSquare => squareOf(at(l, c).s, c.square)!;
const whoOf = (l: Live, c: FlowCall) => squareOfCall(l, c).who;
/** All the AIs that do it, the one who gives first: of a participant with several copies one of them. */
const allOf = (l: Live, c: FlowCall): string[] => { const p = at(l, c); return castOf(squareOf(p.s, c.square)!).map((who, i) => (i ? p.sub?.by?.[who] ?? who : c.by ?? who)).filter((n) => !c.without?.includes(n)); };
const doerOf = (l: Live, c: FlowCall) => allOf(l, c)[0] ?? whoOf(l, c);
/** The seat of one of those who do a square of the run, or of one thing of it. */
const seatIn = (l: Live, p: Part, square: string, name: string) => seatOf(l.s, squareOf(p.s, square)!, name, p.sub && { id: p.call!.square, s: p.s, key: p.sub.key });
const seatsOf = (l: Live, c: FlowCall) => { const p = at(l, c); return allOf(l, c).map((n) => seatIn(l, p, c.square, n)); };
const isHis = (l: Live, c: FlowCall, m: Member) => seatsOf(l, c).includes(m.worker!.seat);
/** Those who do it and were started. */
const castNow = (l: Live, c: FlowCall): Member[] => seatsOf(l, c).flatMap((x) => l.workers.get(x) ?? []);
/** So long after its start a program that works is one that came up, whatever was before. */
const STANDS_MS = 10 * 60_000;
const allCalls = (l: Live) => partsOf(l.s, l.r).flatMap((p) => p.r.calls);
const isAi = (who: string) => !!who && ![CODE, EACH, EXPERT].includes(who);
/** It is called to one who only looks on. */
const looksOn = (l: Live, c: FlowCall) => !!squareOfCall(l, c).watches;
/** The calls to make now, of all that goes on: an AI does one at a time, a thing stays with the copy that began it. Who only looks on comes after all others. */
function todo(l: Live): FlowCall[] {
  const taken = new Set(allCalls(l).filter((c) => c.state === "open").flatMap((c) => seatsOf(l, c))), out: FlowCall[] = [];
  for (const p of partsOf(l.s, l.r)) for (const c of toAsk(p.s, p.r)) {
    const q = squareOf(p.s, c.square)!, cast = castOf(q), busy = (x: string) => taken.has(seatIn(l, p, c.square, x)), now = cast.map((who) => {
      const n = aiAt(l.s, q, who, p.sub && p.s)?.copies ?? 1, all = Array.from({ length: p.sub ? n : 1 }, (_x, i) => (i ? `${who} ${i + 1}` : who));
      return p.sub?.by?.[who] ?? all.find((x) => !busy(x) && !l.r.calls.some((y) => y.subs?.some((z) => z.run?.state === "running" && z !== p.sub && z.by?.[who] === x))) ?? all.find((x) => !busy(x)) ?? all[0];
    });
    if (now.length) c.by = now[0];
    if (now.some((x) => !c.without?.includes(x) && busy(x))) continue;
    for (const [i, x] of now.entries()) { taken.add(seatIn(l, p, c.square, x)); if (p.sub && !p.sub.by?.[cast[i]]) p.sub.by = { ...p.sub.by, [cast[i]]: x }; }
    out.push(c);
  }
  return l.s.watchers ? out.sort((a, b) => Number(looksOn(l, a)) - Number(looksOn(l, b))) : out;
}
/** What was done about a call: note, refs - what the scheme's code added to it; nudged - its participant was told that its turn ended
 *  with nothing given; restarted - whose programs were started again; anew - who began a new conversation, for its program did not come up with the one it had; until - its program itself said that the limit is used up, no look
 *  before then; more - words that wait for that; away - it waits for an expert and holds no place; told - up to which of the user's words each of them was typed. */
interface Ask { told?: Record<string, number>; note?: string; refs?: string[]; nudged?: true; restarted?: string[]; anew?: string[]; until?: number; more?: string; away?: true }
/** lives: its runs on view, in the order of their copies; at: the one that is looked at, by its number, 0: the scheme itself. */
interface Flow { name: string; file: string; draft: Scheme; good?: FlowScheme; lives: Live[]; at: number; watch?: fs.FSWatcher; again?: NodeJS.Timeout; list?: NodeJS.Timeout; past?: boolean }

const flows = new Map<string, Flow>();
const LOOK_MS = 2000;
/** The working time is told to the window and written down so often while there is work. */
const TELL_MS = 10_000, KEEP_MS = 60_000;
/** Focus that ended without a word so soon after a run went on by itself: that run may be the reason, it waits for the user the next time. */
const SURE_MS = 2 * 60_000;
/** So long nothing moves: a call typed in whose turn never showed is looked at as ended, a program that does not come up as failed, a
 *  turn that goes on after its parcel was taken is stopped. */
const LOST_MS = 150_000;
/** So long the turn in which an AI gave may go on when the work has left the block it lives in: then its program is closed. */
const GAVE_MS = 30_000;
/** So long an AI has nothing to do before its program is closed: the next call opens it again, in the same conversation. */
const REST_MS = 5 * 60_000;
/** So long after a parcel was taken the folders of its run are put in order (programs let go of their files); so long later once more, when some were still held. */
export const CALM = { ms: 3_000, held: 60_000 };
/** The AIs whose consoles are open before the user, or to whom they write, by tabs: these are not closed. */
const inHands = new Map<string, Set<string>>();
export const flowHold = (id: string, ids: string[]) => { inHands.set(id, new Set(ids)); };
/** Silence before this moment is not counted: the computer slept. */
let wokeAt = 0;
onWake(() => {
  wokeAt = Date.now();
  for (const f of flows.values()) for (const l of running(f)) { // the user was away with it: they get their time anew
    const all = allCalls(l).filter((c) => c.state === "open" && squareOfCall(l, c).wait);
    for (const c of all) c.term = { ...c.term, from: wokeAt };
    const led = allCalls(l).filter((c) => c.state === "open" && c.opinion);
    for (const c of led) c.opinion!.at = wokeAt;
    if (all.length || led.length) { save(l); show(l.tab.id); }
  }
});

/** Over runs that stay on view, and how many of them with their AIs' consoles; that much later than the user's answer another copy that waits for them comes into view. */
const MOST_OVER = 12, WITH_CONSOLES = 3, FOLLOW_MS = 900;

/** Where the scheme lies now; one that is nowhere is expected in the tab's folder. */
const fileOf = (t: Tab, name: string) => findFlow(t.home, name)?.file ?? path.join(tabRoot(t.home), `${name}.ts`);
const runsDir = (t: Tab) => path.join(tabRoot(t.home), "runs");

// ---- what the window shows ----

const running = (f?: Flow): Live[] => f?.lives.filter((l) => l.r.state === "running") ?? [];
/** ... and those that are about to go on by themselves: they have their places already. */
const atWork = (f?: Flow): Live[] => f?.lives.filter((l) => l.r.state === "running" || l.sleeps) ?? [];
const ended = (l: Live) => l.r.state === "done" || l.r.state === "stopped";
const looked = (f: Flow) => f.lives.find((l) => l.r.no === f.at);
/** A participant's own name in the scheme, and what it is called in this copy. */
const as = (m: Member) => m.worker!.as;
const shownAs = (l: Live, name: string) => nameIn(l.s, name, l.copy);
/** The run at work in which this AI is, or that has this call. */
const ofWorker = (id: string, by: string): [Live?, Member?] => { for (const l of running(flows.get(id))) for (const m of l.workers.values()) if (m.id === by) return [l, m]; return []; };
function withCall(id: string, call: number): Live | undefined {
  const f = flows.get(id), all = running(f).filter((l) => callIn(l.s, l.r, call));
  return all.find((l) => l.r.no === f!.at) ?? all.find((l) => callIn(l.s, l.r, call)!.state !== "done") ?? all[0];
}
const seenOf = (l: Live): FlowRun => (l.unsaved && l.before) || l.r;
export function flowShot(id: string): FlowShot | undefined {
  const t = tabs.get(id), f = flows.get(id);
  if (!t || !f) return undefined;
  const l = looked(f), goes = !!l && !ended(l), scheme = l?.s ?? f.draft.scheme ?? f.good, infoOf = (m: Member) => { const { gone: _over, ...info } = memberInfo(m); return info; };
  const account = (seat: string, a: FlowAi): AiPick => { const { kind, sub } = l?.workers.get(seat) ?? pickFor(a.kind, id, (l ?? f.lives.at(-1))?.by); return { kind, sub }; };
  const mine = ofTab(t.home).map((x) => x.name), schemes = mine.includes(f.name) ? mine : [f.name, ...mine];
  return {
    name: f.name, file: shownFile(t.home, goes ? l.scheme.file : f.file), scheme, faults: l ? [] : f.draft.faults,
    ...(schemes.length > 1 ? { schemes, ...(stays(f) ? { held: true as const } : {}) } : {}), ...(firstAsks.has(id) ? { strange: firstAsks.get(id)!.rows } : {}),
    microskills: Object.fromEntries((scheme ? microskillsOf(scheme) : []).map((x) => [x, calledSo(x, uiLang(), skillsAt(f))])),
    experts: scheme ? expertsNow(scheme, swapsIn(f), skillsAt(f)) : {},
    accounts: Object.fromEntries((scheme ? seatsIn(scheme) : []).map(([seat, a]) => [seat, account(seat, a)])),
    ...(l ? { run: seenOf(l), copy: l.copy, case: caseView(l.s, seenOf(l), !!f.past), ...(l.s.watchers ? { passed: passedIn(l.s, seenOf(l)), flags: handsUp(l.s, seenOf(l)).map(({ id: no, from, what }) => ({ id: no, from, what })) } : {}) } : {}), hears: Object.fromEntries(running(f).map((x) => [x.r.no, hearsNow(x).map((m) => m.id)])), deaf: Object.fromEntries(running(f).map((x) => [x.r.no, deafNow(x).map((m) => m.id)])), heard: Object.fromEntries(running(f).map((x) => [x.r.no, heardBy(x)])), ...(l && leader(l) ? { leads: leader(l)!.name } : {}), ...(goes && l.scheme.source !== f.draft.source ? { changed: true as const } : {}),
    workers: l ? Object.fromEntries([...l.workers].map(([seat, m]) => [seat, infoOf(m)])) : {}, places: placesNow(id),
    others: f.lives.filter((x) => x !== l).flatMap((x) => [...x.workers.values()].map(infoOf)),
    copies: f.lives.map((x) => ({ ...copyOf(x.s, seenOf(x), x.copy, x.title, [...x.workers.values()].map((m) => m.id)), ...(x.sleeps ? { wakes: true as const } : {}) })),
  };
}
/** The folder of the scheme that is looked at: that of the run, or the one beside its file. */
const skillsAt = (f: Flow) => { const l = looked(f); return l ? ownFolder(l) : folderOf(f.file); };
/** The text of a microskill of the scheme that is looked at, or why it cannot be read. */
export function flowMicroskill(id: string, name: string): string { const f = flows.get(id); try { return f ? microskill(name, skillsAt(f)).text : ""; } catch (e) { return e instanceof Error ? e.message : String(e); } }
/** The microskills and the user's own experts of the open scheme that do not lie in its folder, for a copy of it that is to be whole. */
export function flowAway(id: string): Record<string, string> { const f = flows.get(id), t = tabs.get(id), s = f?.draft.scheme ?? f?.good; return f && t && s ? { ...away(s, folderOf(f.file)), ...expertsAway(s, swapsOf(t.home, f.file)) } : {}; }
/** Whom the user put in the place of whom: in the run that is looked at, else in the scheme. */
const swapsIn = (f: Flow): Swaps => { const l = looked(f), t = [...flows].find(([, x]) => x === f)?.[0]; return l ? l.r.swaps ?? {} : t ? swapsOf(tabs.get(t)!.home, f.file) : {}; };
/** The folder of the scheme that is looked at, with the cards of experts it brought along. */
export const flowFolder = (id: string): string => { const f = flows.get(id); return f ? skillsAt(f) : ""; };
/** The user puts an expert in the place of one the scheme names, by: none - it itself again. It holds for the runs to come and for the one that is looked at. "" or what did not work. */
export function swapExpert(id: string, expert: string, by?: string): string {
  const f = flows.get(id), t = tabs.get(id);
  if (!f || !t) return tr("flow.over");
  const why = setSwap(t.home, f.file, expert, by), l = looked(f);
  if (l && !ended(l)) { const { [expert]: _was, ...rest } = l.r.swaps ?? {}; l.r.swaps = { ...rest, ...(by && by !== expert ? { [expert]: by } : {}) }; save(l); }
  show(id);
  return why;
}
/** An expert was added, changed, switched, or its program came or went: the schemes that name one show it. */
export function flowExpertsNew() { for (const [id, f] of flows) { const s = looked(f)?.s ?? f.draft.scheme ?? f.good; if (s && expertsIn(s).length) show(id); } }
/** The window shows the history of the run that is looked at, or does not any more. */
export function flowPast(id: string, on: boolean) { const f = flows.get(id); if (!f || !!f.past === on) return; f.past = on; if (on) show(id); }
/** front: the frame comes to the front (an AI opened the scheme or started a run). */
function show(id: string, front = false) { win?.webContents.send("flow", id, flowShot(id), front); }

/** The run as it is kept in its folder: paths from the tab's folder, which may be moved. "running": it is at work, or was when Focus closed; v: a file without it
 *  is of a Focus that put every run down as interrupted at its end. */
function save(l: Live) {
  const talks = { ...l.talks, ...Object.fromEntries([...l.workers].map(([seat, m]) => [seat, { session: m.session, sub: m.sub }])) };
  const home = l.tab.home, data = { v: 2, name: l.name, by: l.by, source: l.scheme.source, scheme: l.s, run: l.sleeps && l.r.state === "cut" ? { ...l.r, state: "running" } : l.r, woke: l.woke, talks,
    asks: [...l.asks].map(([no, { note, refs, until, more, told }]) => [no, { note, refs: refs?.map((f) => path.relative(home, f)), until, more, told }]), notes: [...l.notes], ...(l.folder ? { folder: l.folder } : {}), ...(l.tidies ? { tidies: true } : {}), ...(l.tidied ? { tidied: l.tidied } : {}), place: { ...l.place, at: undefined, project: inFolder(home, l.place.project) ? path.relative(home, l.place.project) : l.place.project }, copy: l.copy, title: l.title, ...(l.closed ? { closed: true } : {}) };
  try { writeSafe(path.join(l.dir, "run.json"), JSON.stringify(data, (k, v) => (k === "path" && typeof v === "string" ? keptPath(l, v) : v), 1)); l.unsaved = l.before = undefined; }
  catch (e) { notKept(l, e); }
}
function notKept(l: Live, e: unknown) {
  log(`workflow [${l.tab.id}]: the run is not saved: ${e}`);
  if (!l.unsaved) { l.unsaved = true; tell(l, "flow.notSaved", { why: e instanceof Error ? e.message : String(e) }, { quiet: true, chat: true }); }
}
/** What is known of the runs at work goes into their folders now, and which one is looked at: the tab is about to be put into an archive. What comes back: the titles of those that cannot be written. */
export function keepRuns(id: string): string[] {
  const f = flows.get(id);
  for (const l of new Set([...atWork(f), ...unkept(f)])) save(l);
  if (f) tabState(id).flowAt = f.at;
  return unkept(f).map((l) => l.title);
}
/** Runs whose last word is not on the disk: they are held here, and nothing else of them is, until it is. */
const unkept = (f?: Flow): Live[] => f?.lives.filter((l) => l.unsaved) ?? [];
/** Before a path that leads from the project's folder, not from the tab's. */
const IN_PROJECT = "{project}";
function keptPath(l: Live, p: string): string { const { home } = l.tab, at = l.place.at ?? l.place.project; return l.place.repo && inFolder(at, p) && !inFolder(l.dir, p) ? path.join(IN_PROJECT, path.relative(at, p)) : path.relative(home, p); }
/** A path as a run keeps it, from the tab's folder; it may have been written on a computer of another kind. */
const fromHome = (t: Tab, p: string) => path.resolve(t.home, path.sep === "/" ? p.replace(/\\/g, "/") : p);
/** A run as its folder keeps it. */
function keptRun(t: Tab, no: number): any {
  try { return JSON.parse(fs.readFileSync(newest(path.join(runsDir(t), String(no), "run.json")), "utf8"), (k, v) => (k === "path" && typeof v === "string" ? fromHome(t, v) : v)); } catch { return undefined; } // not a run's folder, or cut
}
/** So many runs that are over are looked through for what the tab had on view. */
const OVER_SEEN = 40;
/** The runs of a tab that may have been on view, the newest first: of those that are over the last ones, of the others every one, however long ago it began. */
function* lastRuns(t: Tab): Generator<[no: number, kept: any]> {
  let over = 0;
  for (const no of runNumbers(t).reverse()) {
    if (over >= OVER_SEEN && looksOver(t, no)) continue;
    const d = keptRun(t, no);
    if (!d?.run) continue;
    if (d.run.state === "done" || d.run.state === "stopped") over++;
    yield [no, d];
  }
}
/** By a glance at its file, as save() writes it: to read hundreds of them whole takes long. */
function looksOver(t: Tab, no: number): boolean { try { return /\n {2}"state": "(?:done|stopped)"/.test(fs.readFileSync(newest(path.join(runsDir(t), String(no), "run.json")), "utf8")); } catch { return true; } }
/** It was at work when Focus closed. (Of a file without v, which says "cut" then too: it was interrupted at that end, or little before.) */
const wasAtWork = (d: any): boolean => d?.run?.state === "running" || (!d?.v && d?.run?.state === "cut" && Number(d.run.endAt ?? 0) > closedAt - 30 * 60_000);
/** The runs of a scheme that were on view when Focus or the tab was closed, from their folders. (Of those from before there were copies the last one.) Those that only wait for the user
 *  are about to go on (wakeRuns) wherever the tab comes from, an archive too; those at which others were at work only when the tab was open as Focus closed, else they are interrupted. */
function pastRunsOnView(t: Tab, name: string, scheme: Scheme): Live[] {
  const out: Live[] = [];
  for (const [no, d] of lastRuns(t)) {
    if (d?.name !== name || !d.run || d.closed || out.some((l) => l.copy === (d.copy ?? 1))) continue;
    const r = d.run as FlowRun, worked = wasAtWork(d);
    cut(r, r.endAt ?? savedAt(t, no)); // (none: Focus ended without a word)
    if (d.run.state === "queued") r.state = "cut"; // (of a Focus in which whole runs waited for one another)
    r.time ??= timeOf(t, d);
    const sleeps = onlyWaits(d.scheme, r) || (!!t.restored && !d.woke && worked);
    if (t.restored && worked && d.woke) r.why = tr("flow.cutCrash");
    const l: Live = { tab: t, name, dir: path.join(runsDir(t), String(no)), scheme: { ...scheme, source: String(d.source), code: async () => ({}), end: () => undefined }, s: d.scheme, r, by: String(d.by ?? ""), ...idle(),
      asks: new Map((d.asks ?? []).map(([n, a]: [number, Ask]) => [n, { ...a, refs: a.refs?.map((f) => fromHome(t, f)) }])), notes: new Map(d.notes ?? []), talks: d.talks ?? {}, ...(d.folder ? { folder: d.folder } : {}), ...(d.tidies ? { tidies: true as const } : {}), ...(d.tidied?.files > 0 ? { tidied: d.tidied } : {}), place: typeof d.place?.project === "string" ? { ...d.place, project: fromHome(t, d.place.project) } : placeNow(t), copy: d.copy ?? 1, title: d.title ?? titleOf("", r.givens[0]?.text ?? "", r.givens[0]?.files.map((f) => f.name) ?? [], no), ...(sleeps ? { sleeps: true } : {}) };
    rebase(l, path.join(t.home, IN_PROJECT), l.place.project);
    follows(l);
    out.push(l);
    if (worked && !sleeps) save(l); // the next start is not to take it for one that was at work
    if (!d.copy) break;
  }
  return out.sort((a, b) => a.copy - b.copy);
}
/** The working time of a run from before it was counted, as its calls tell it, with that of the unfinished ones about the same it went on from. */
function timeOf(t: Tab, d: any): FlowTime {
  let was: FlowTime | undefined;
  for (const no of runNumbers(t).filter((n) => n < d.run.no).slice(-40)) {
    const x = keptRun(t, no);
    if (x?.name !== d.name || !x.run || !x.title || x.title !== d.title) continue;
    was = x.run.state === "done" ? undefined : x.run.time ?? after(was, reckoned(x.scheme, x.run));
  }
  return after(was, reckoned(d.scheme, d.run));
}
function savedAt(t: Tab, no: number): number { try { return fs.statSync(newest(path.join(runsDir(t), String(no), "run.json"))).mtimeMs; } catch { return Date.now(); } }
/** The last run of a scheme that came to its end. */
function finished(t: Tab, name: string): FlowRun | undefined {
  for (const no of runNumbers(t).reverse().slice(0, 40)) { const d = keptRun(t, no); if (d?.name === name && d.run?.state === "done") return d.run; }
  return undefined;
}
/** What the earlier runs of a scheme came to, for the one who is to say what the next will cost. */
export function pastRuns(t: Tab, name: string): string {
  const all = runNumbers(t).slice(-40).flatMap((no) => { const d = keptRun(t, no); return d?.name === name && d.run?.state === "done" ? [{ s: d.scheme as FlowScheme, r: d.run as FlowRun }] : []; });
  if (!all.length) return "";
  const calls = all.map(({ s, r }) => partsOf(s, r).reduce((n, p) => n + p.r.calls.reduce((k, c) => k + (squareOf(p.s, c.square) ? castOf(squareOf(p.s, c.square)!).length : 0), 0), 0)), mins = all.map(({ r }) => Math.max(1, Math.round(((r.endAt ?? r.at) - r.at) / 60_000)));
  const span = (l: number[]) => (Math.min(...l) === Math.max(...l) ? `${l[0]}` : `${Math.min(...l)} to ${Math.max(...l)}`);
  return `Finished runs of it in this tab: ${all.length}; calls of its AIs: ${span(calls)}; minutes, the user's answers included: ${span(mins)}.`;
}
const idle = () => ({ workers: new Map<string, Member>(), asks: new Map<number, Ask>(), taking: new Set<number>(), coming: new Set<Promise<unknown>>(), notes: new Map<number, string>(), unheard: new Set<number>(), procs: new Set<ChildProcess>(), off: new AbortController(), ends: new Map<number, () => void>() });
const runNumbers = (t: Tab): number[] => {
  try { return fs.readdirSync(runsDir(t)).filter((n) => /^\d+$/.test(n)).map(Number).sort((a, b) => a - b); } catch { return []; }
};

// ---- a scheme is open ----

/** Each tab's last opening, and how many are under way: a file that takes long to build does not come over what was opened after it. */
const openings = new Map<string, { last: number; now: number }>();

/** Builds the scheme's file and shows it. While runs go on the frame stays with them: another scheme is built and told of only.
 *  stay: its process stays, for the run that begins with this very build. */
export async function openFlow(t: Tab, name: string, front = true, stay = false): Promise<Scheme> {
  const id = t.id, all = openings.get(id) ?? { last: 0, now: 0 }, no = ++all.last;
  openings.set(id, all);
  all.now++;
  const draft = await openScheme(t.home, fileOf(t, name)).finally(() => { all.now--; });
  if (!stay) draft.end();
  if (tabs.get(id) !== t || all.last !== no) return draft;
  const now = flows.get(id);
  if (!now || now.name === name || !stays(now)) adopt(t, name, draft, front);
  return draft;
}
/** Its runs are at work, or not kept yet: the tab stays with it. */
const stays = (f: Flow) => atWork(f).length + unkept(f).length > 0;
/** The user takes another scheme of the tab. */
export function openByPerson(id: string, name: string) {
  const t = tabs.get(id), now = flows.get(id);
  if (t && now && !stays(now) && now.name !== name && ofTab(t.home).some((x) => x.name === name)) void openFlow(t, name);
}
/** A scheme becomes the one that is open in the tab. */
function adopt(t: Tab, name: string, draft: Scheme, front: boolean): Flow {
  const id = t.id, file = draft.file, was = flows.get(id);
  const same = was?.name === name ? was : undefined;
  if (was && !same) closeWatch(was);
  const f: Flow = same ?? { name, file, draft, lives: [], at: 0 };
  if (f.file !== file) { closeWatch(f); f.file = file; } // now another folder has it
  f.draft = draft;
  f.good = draft.scheme ?? f.good;
  if (!same) {
    t.workers = [];
    f.lives = pastRunsOnView(t, name, draft);
    const at = tabState(id).flowAt; // (what was looked at when the tab was closed or put into an archive; that counts once)
    tabState(id).flowAt = undefined;
    f.at = at !== undefined && (!at || f.lives.some((l) => l.r.no === at)) ? at : (f.lives.find((l) => l.r.state === "cut") ?? [...f.lives].sort((a, b) => b.r.no - a.r.no)[0])?.r.no ?? 0;
  }
  const seen = looked(f); // one that is over gives way to the scheme that was changed since
  if (seen && ended(seen) && seen.scheme.source !== draft.source) f.at = 0;
  flows.set(id, f);
  if (path.dirname(file) === tabRoot(t.home)) putTypes(tabRoot(t.home));
  watch(t, f);
  const st = tabState(id), first = [...f.lives].sort((a, b) => a.r.no - b.r.no)[0];
  if (st.flow !== name || (!st.flowTask && first && about(first))) { st.flowTask = (st.flow === name && st.flowTask) || (first && about(first)); st.flow = name; saveTabState(id); tellTitle(t); }
  show(id, front);
  if (!same && !t.starting && f.lives.some((l) => l.sleeps)) void wakeRuns(t); // (the runs of a tab that is just coming up: at the end of that)
  return f;
}
function closeWatch(f: Flow) { f.watch?.close(); f.watch = undefined; clearTimeout(f.again); clearTimeout(f.list); }
/** An edit of the open scheme shows by itself. */
function watch(t: Tab, f: Flow) {
  if (f.watch) return;
  try {
    f.watch = fs.watch(path.dirname(f.file), (e, file) => {
      if (e === "rename" && /(?<!\.d)\.ts$/i.test(String(file))) { clearTimeout(f.list); f.list = setTimeout(() => { if (flows.get(t.id) === f) show(t.id); }, 600); } // one more scheme, or one less
      if (file && String(file).normalize("NFC") !== path.basename(f.file).normalize("NFC")) return;
      const look = () => {
        if (flows.get(t.id) !== f) return;
        if (openings.get(t.id)?.now) { f.again = setTimeout(look, 400); return; }
        let now = "";
        try { now = fs.readFileSync(fileOf(t, f.name), "utf8").replace(/^\uFEFF/, ""); } catch { /* being written, or gone */ }
        if (now !== f.draft.source) void openFlow(t, f.name, false);
      };
      clearTimeout(f.again);
      f.again = setTimeout(look, 400);
    });
    f.watch.on("error", () => closeWatch(f));
  } catch (e) { log(`workflow [${t.id}]: its folder is not watched: ${e}`); }
}
/** The frame came onto the page: what was open in the tab before. */
export async function flowSeen(id: string): Promise<FlowShot | undefined> {
  const t = tabs.get(id), name = tabState(id).flow;
  // (the scheme may be gone, or lie in the user's folder of another computer: its runs have it with them)
  if (t && name && !flows.has(id) && (findFlow(t.home, name) || runNumbers(t).some((no) => keptRun(t, no)?.name === name))) await openFlow(t, name, false);
  return flowShot(id);
}

// ---- a run ----

const program = { claude: () => findExecutable("claude", commonBinDirs), codex: () => findCodex(), gemini: () => findGemini(), grok: () => findGrok() }, PROGRAMS = Object.keys(program) as MemberKind[];
export const installed = (): MemberKind[] => PROGRAMS.filter((k) => !!program[k]());
/** Which of these AIs have no program on this computer, by their names; "": none. */
const notHere = (of: Takes) => PROGRAMS.filter((k) => of[k] && !program[k]()).map((k) => SORT[k]).join(", ");

const headAt = (dir: string) => { const gd = gitDirAt(dir); return gd && commitAt(gd, "HEAD"); };
/** The folders of a project with their branches; when git's files do not tell it (kept in a way Focus does not read), as git itself said before the last step. */
const byGit = new Map<string, { dir: string; branch: string }[]>();
const treesOf = (repo: string) => worktreesAt(repo) ?? byGit.get(projectKey(repo)) ?? [];
async function askGit(repo?: string) { if (repo && !worktreesAt(repo)) byGit.set(projectKey(repo), fs.existsSync(repo) ? await worktrees(repo).catch(() => []) : []); }
/** Where a run that begins now works: the folder the tab looks at, and what lies in it, a branch or, on none, a commit. */
function placeNow(t: Tab): RunPlace {
  if (!t.repo) return { project: t.project || t.home };
  const now = treesOf(t.repo).find((w) => projectKey(w.dir) === projectKey(t.project))?.branch, branch = now === undefined ? undefined : t.branch || now, commit = now === undefined || branch ? undefined : headAt(t.project);
  return { project: t.project, repo: t.repo, name: projectName(t.repo), ...(branch ? { branch } : {}), ...(commit ? { commit } : {}) };
}
/** The folder of a project in which what the run began with lies now; the one it lay in first, when it has it still. */
function whereNow(repo: string, p: RunPlace): string | undefined {
  const all = treesOf(repo);
  return [...all.filter((w) => projectKey(w.dir) === projectKey(p.project)), ...all].find((w) => (p.branch ? w.branch === p.branch : !!p.commit && !w.branch && headAt(w.dir) === p.commit) && fs.existsSync(w.dir))?.dir;
}
/** The folder of the project a run works in: that of its branch, wherever this one lies now. Throws in the user's words when it is not there: nothing is done in another one instead. */
function projectOf(l: Live): string {
  const p = l.place, t = l.tab;
  if (!p.repo) return p.project;
  const project = p.name ?? path.basename(p.repo), came = !fs.existsSync(p.repo), repo = came ? t.repo : p.repo; // (the tab came from another computer: the project of this name that is open in it now)
  if (!repo || (came && projectName(repo).toLowerCase() !== p.name?.toLowerCase())) throw new Error(tr("flow.projectGone", { project, dir: p.repo }));
  const at = whereNow(repo, p), now = at ? undefined : branchNow(l);
  // (a tab that came by an archive of one that is still here: two tabs do not write into one folder)
  const other = at && [...tabs.values()].find((x) => x !== t && inFolder(x.home, at));
  if (other) { const next = branchNow(l); throw new Error(tr(next ? "flow.branchElsewhereNow" : "flow.branchElsewhere", { project, branch: p.branch ?? p.commit!.slice(0, 8), title: titleOf_(other), dir: p.project, ...(next ? { now: next } : {}) })); }
  if (!at) throw new Error(now ? tr("flow.branchOther", { project, branch: p.branch ?? p.commit!.slice(0, 8), dir: p.project, now }) : (p.branch || p.commit) && treesOf(repo).length ? tr("flow.branchGone", { project, branch: p.branch ?? p.commit!.slice(0, 8) }) : tr(fs.existsSync(p.project) ? "flow.branchUnknown" : "flow.projectGone", { project, dir: p.project }));
  if (came) l.place = { ...p, repo, project: at };
  return at;
}
/** The other branch that lies in the folder of the run now. */
const branchNow = (l: Live): string | undefined => { const { repo, project } = l.place, now = repo && fs.existsSync(repo) ? treesOf(repo).find((w) => projectKey(w.dir) === projectKey(project))?.branch : undefined; return now && now !== l.place.branch ? now : undefined; };
/** Whether a run of this tab is at work in that branch in the project's main folder. (An interrupted one asks for its branch when it goes on.) */
export const runsOn = (t: Tab, repo: string, branch: string): boolean => atWork(flows.get(t.id)).some((l) => l.place.branch === branch && projectKey(dirsOf(l)[0] ?? "") === projectKey(repo));
const lostOf = (l: Live): string => { try { projectOf(l); return ""; } catch (e) { return e instanceof Error ? e.message : String(e); } };
/** Every path in the data of a run that lies in one folder leads into another one now. */
function rebase(l: Live, from: string, to: string) { const walk = (v: any): void => { if (v && typeof v === "object") { if (typeof v.path === "string" && inFolder(from, v.path) && !inFolder(l.dir, v.path)) v.path = path.join(to, path.relative(from, v.path)); Object.values(v).forEach(walk); } }; walk(l.r); }
/** A folder of the project that was given is read where it lies: when the branch has moved, its path follows. */
function follows(l: Live) {
  const now = dirsOf(l)[0], was = l.place.at ?? l.place.project;
  if (!l.place.repo || !now || projectKey(now) === projectKey(was)) return;
  rebase(l, was, now);
  l.place.at = now;
}
/** Of the project, in words for an AI: where its branch lies now. "": the run has none. */
const placeWords = (l: Live): string => { const { repo, branch, commit } = l.place, at = dirsOf(l)[0]; return !repo ? "" : at ? `The project of this run lies in ${at} now, ${branch ? `branch ${branch}` : `commit ${commit}`}. Work there and nowhere else in it: another folder of the project you remember may have another branch by now.` : `The project of this run is out of reach now, touch none of its files: ${lostOf(l)}`; };
/** Why a file of the project is not to be taken by the path an AI names, in words for it: it lies in the folder of another branch, or only there. "": nothing speaks against it. */
function awayOf(l: Live, word: string): string {
  const { repo } = l.place, at = dirsOf(l)[0];
  if (!repo || !at) return "";
  const file = path.resolve(at, word), top = treesOf(repo).map((w) => w.dir).filter((d) => inFolder(d, file)).sort((a, b) => b.length - a.length)[0], rel = top && path.relative(top, file), other = !!top && projectKey(top) !== projectKey(at);
  if (!rel || inFolder(l.dir, file)) return "";
  if (other && fs.existsSync(path.join(at, rel))) return `${file} lies in the folder of another branch. The file of this run is ${path.join(at, rel)}.`;
  const there = other ? file : path.join(repo, rel);
  return fs.existsSync(path.join(at, rel)) || !fs.existsSync(there) ? "" : `This run's branch has no ${rel} in its folder (${at}): git leaves large and ignored files out of a copy, or the branch has none. There is one at ${there}, where another branch lies, so it is not taken by itself. ` +
    "If it is the right one, the user gives it as an input: say so with workflow_give(call, cannot = which file is missing and where one lies).";
}
/** The program of a participant has the rights to the folder it began with. When the branch lies in another one by now, or nowhere, it is closed, and begins anew with what comes next, in the same conversation. */
function resettle(l: Live, m: Member, now = dirsOf(l)[0] ?? "") {
  const w = m.worker!;
  if (w.home) now = ""; // (it has no project)
  if (m.pty && w.at !== undefined && projectKey(w.at) !== projectKey(now)) { log(`workflow [${l.tab.id}]: the project of run ${l.r.no} lies in another folder now, the program of ${m.name} begins anew`); stopMember(m); w.rested = true; }
  if (!m.pty || w.at === undefined) w.at = now;
}
/** ... where its participants work, and give files from; none when it is not there (a step that needs it says so). Not the main folder beside a copy: another branch lies there. */
const dirsOf = (l: Live): string[] => { try { return [projectOf(l)]; } catch { return []; } };
const cwdOf = (l: Live, q: FlowSquare, dir: string) => (q.code!.in === "call" ? dir : q.code!.in === "tab" ? l.tab.home : projectOf(l));
/** The copy of the scheme's own folder a run works with; one that has none, or began before there were copies: beside its file. */
const frozen = (dir: string) => path.join(dir, "folder");
const ownFolder = (l: Live) => (l.folder ? frozen(l.dir) : folderOf(l.scheme.file));
/** One start after another in a tab: each finds what the one before it has made. */
const turns = new Map<string, Promise<unknown>>();
function inTurn<T>(id: string, what: () => Promise<T>): Promise<T> {
  const now = (turns.get(id) ?? Promise.resolve()).then(what), kept = now.catch(() => undefined);
  turns.set(id, kept);
  void kept.then(() => { if (turns.get(id) === kept) turns.delete(id); });
  return now;
}

// ---- how many are at work at once, over all the runs of the tab (slots.ts) ----

const needsKept = new WeakMap<FlowScheme, Needs>();
const needsIn = (s: FlowScheme) => { const n = needsKept.get(s) ?? needsOf(s); needsKept.set(s, n); return n; };
/** What the scheme that is open and those of the runs at work need. */
const needsNow = (f: Flow) => together([f.draft.scheme ?? f.good, ...atWork(f).map((l) => l.s)].flatMap((s) => (s ? [needsIn(s)] : [])));
const takes = (l: Live, c: FlowCall): Takes => { const p = at(l, c); return takesOf(l.s, squareOf(p.s, c.square)!, p.sub && p.s, c.without?.length ? allOf(l, c) : undefined); };
/** It has its places. One that stands gives them back, but for one at its limit: that goes on by itself. (A word sets one that stands going at once, without a wait.) */
const works = (l: Live, c: FlowCall) => l.asks.has(c.id) && c.state !== "done" && (!c.trouble || c.trouble.k === "limit") && !waitsAdvice(l, c);
/** Its AIs have asked an expert, their turns are over: the answer wakes them. Their places are free till then - the expert's own programs, or another call, may be of the same sort. */
const waitsAdvice = (l: Live, c: FlowCall) => c.state === "open" && !!c.advice?.some((x) => x.by && x.state === "asked") && castNow(l, c).every(free);
const callsNow = (f: Flow) => atWork(f).flatMap((l) => allCalls(l).map((c) => ({ l, c })));
/** Of which sort there is no place for a call now. since: it has been asking so long; without it: it is only coming. */
function lacking(l: Live, c: FlowCall, since?: number): FlowSlot | undefined {
  const mine = takes(l, c), f = flows.get(l.tab.id);
  if (!f || !Object.keys(mine).length) return undefined;
  // who only looks on leaves the work its places: it takes none of them, and waits for as long as a call of the work does
  const on = looksOn(l, c), all = callsNow(f).filter((x) => on || !looksOn(x.l, x.c)), needs = needsNow(f), set = tabState(l.tab.id).flowMost ?? {}, me: Asks = { since, no: l.r.no, id: c.id };
  const before = all.filter((x) => x.c !== c && x.c.place && castNow(x.l, x.c).every(free) && (on && !looksOn(x.l, x.c)) || x.c !== c && x.c.place && castNow(x.l, x.c).every(free) && earlier({ since: x.c.place.since, no: x.l.r.no, id: x.c.id }, me));
  return lacks(mine, (k) => mostOf(k, set, needs), sum(all.filter((x) => works(x.l, x.c)).map((x) => takes(x.l, x.c))), before.map((x) => takes(x.l, x.c)));
}
/** Somebody is at work in a run, of any tab, who gives memory back when done. (One that waits for the user, or stands, may take long.) */
const someWork = () => [...flows.values()].some((f) => callsNow(f).some(({ l, c }) => c.state === "open" && !c.trouble && !looksOn(l, c) && works(l, c) && whoOf(l, c) !== EACH && !castNow(l, c).some(asksPerson)));
/** Why a call is not made now: no place of a sort, or too little memory for one more beside those at work (beside). What goes alone goes, all that begins together with it too; so does one whose programs are open already. */
function hinders(l: Live, c: FlowCall, since: number | undefined, beside: boolean): Pick<NonNullable<FlowCall["place"]>, "kind" | "free"> | undefined {
  const kind = lacking(l, c, since), cast = castNow(l, c);
  if (kind) return { kind };
  const free = beside && !(cast.length && cast.every((m) => m.pty)) ? freeMemory() : LEAST_FREE;
  return free < LEAST_FREE ? { kind: "memory", free } : undefined;
}
/** The places of the sorts the open scheme and the runs need. */
export function placesNow(id: string): FlowPlaces[] {
  const f = flows.get(id);
  if (!f) return [];
  const needs = needsNow(f), set = tabState(id).flowMost ?? {}, all = callsNow(f), busy = sum(all.filter((x) => works(x.l, x.c)).map((x) => takes(x.l, x.c)));
  return SORTS.flatMap((kind) => (needs[kind] ? [{ kind, most: mostOf(kind, set, needs), ...needs[kind], busy: busy[kind] ?? 0, waits: all.filter((x) => x.c.place?.kind === kind).length }] : []));
}
/** So many of a sort from now on. Fewer than the schemes need cannot be: those are given back, nothing is changed for them. */
export function setPlaces(id: string, want: Takes): FlowSlot[] {
  const f = flows.get(id), needs = f ? needsNow(f) : {}, few = SORTS.filter((k) => want[k] !== undefined && want[k]! < (needs[k]?.least ?? 1)), ok = SORTS.filter((k) => want[k] !== undefined && !few.includes(k));
  if (ok.length) {
    tabState(id).flowMost = { ...tabState(id).flowMost, ...Object.fromEntries(ok.map((k) => [k, Math.min(MOST, want[k]!)])) };
    saveTabState(id);
    for (const l of running(f)) look(l);
    show(id);
  }
  return few;
}

/** What the references to the board in these words name lies beside them in a folder of the run, as it is now: those at work do not see the board. A string: why it cannot. */
async function fromBoard(t: Tab, texts: string[], dir: string): Promise<FlowFile[] | string> {
  if (!texts.some((x) => boardRefs(x).length)) return [];
  const has = await offBoard(t.id, texts);
  if (typeof has === "string") return has;
  const kept = await keep(has.files, dir).finally(has.end);
  return typeof kept === "string" ? kept : kept.files;
}
/** Files the one who leads may not bring into a run by its word alone, in words; its own program, which asks the user about such places, can copy them into the tab. "": all may come. */
function far(t: Tab, files: string[], dirs: string[]): string {
  const bad = elsewhere(t, files, [t.home, ...dirs]);
  return bad.length ? `From elsewhere: ${bad.join(", ")}. By your word come files of this tab's folder and of the project, pictures an AI of this chat drew, and what the user named in the chat with its path. Copy the file into the tab's folder with your own program and give the copy, or ask the user to name it.` : "";
}
/** The work begins. most: so many calls of the AIs at most; title: what it is about; had: what an earlier run with this task had off the board. A string: why it does not. */
export const startRun = (t: Tab, name: string, by: string, input: { text: string; files: string[]; had?: FlowFile[] }, most?: number, o: { title?: string } = {}): Promise<Live | string> => { const place = placeNow(t); return inTurn(t.id, () => start(t, name, by, input, most, o, place)); };
async function start(t: Tab, name: string, by: string, input: { text: string; files: string[]; had?: FlowFile[] }, most: number | undefined, o: { title?: string }, place: RunPlace): Promise<Live | string> {
  const was = flows.get(t.id), busy = was && was.name !== name ? atWork(was) : [], kept_ = was && was.name !== name ? unkept(was) : [];
  if (kept_.length && !busy.length) return `Not started: what was given last in "${was!.name}", run ${kept_.map((l) => l.r.no).join(", ")}, is not written to the disk yet, Focus goes on trying. Another workflow starts here after that.`;
  if (busy.length) return `"${was!.name}" is at work in this tab, run ${busy.map((l) => l.r.no).join(", ")}: another workflow starts here when that is over. workflow_state shows where it is.`;
  let scheme: Scheme | undefined, dir = "", l: Live | undefined;
  if (place.repo && t.repo === place.repo && !worktreesAt(place.repo)) { await askGit(place.repo); place = placeNow(t); }
  try {
    scheme = await openFlow(t, name, true, true); // the run stays with the very build that is looked at here
    let s = scheme.scheme;
    const unbuilt = (b: Scheme) => [`Not started: the scheme is not built.`, ...b.faults.map((f) => faultLine(f, shownFile(t.home, b.file)))].join("\n");
    if (!s) return unbuilt(scheme);
    const missing = [...new Set(allAis(s).filter((a) => !program[a.kind]()).map((a) => a.kind))];
    const swaps = swapsOf(t.home, scheme.file), lost = await lackingExperts(s, swaps, folderOf(scheme.file));
    if (lost.length) return `Not started. ${lackWords(lost)}`;
    if (missing.length) return `Not started: these programs are not on this computer: ${missing.join(", ")}. Installed: ${installed().join(", ") || "none"}. Give those participants another AI in the scheme.`;
    const no = (runNumbers(t).at(-1) ?? 0) + 1, alien = far(t, input.files, [place.project]);
    if (alien) return `Not started. ${alien}`;
    const files = await lookOver(t.home, input.files, path.join(runsDir(t), String(no), "input"), undefined, !!parcelOf(s, s.input)!.content.folder);
    if (typeof files === "string") return `Not started. ${files}`;
    const wrong = wrongIn(parcelOf(s, s.input)!, { text: input.text, files });
    if (wrong) return `Not started. The input ${wrong} Ask the user for what is missing, do not make it up.`;
    // what it brings along is taken as it is now, and the scheme built upon that very copy: nothing that is changed later reaches this run
    const own = folderOf(scheme.file), to = path.join(runsDir(t), String(no));
    let folder: Record<string, string> | undefined, skills: Record<string, string> | undefined;
    if (!isDir(own) && allSquares(s).some((q) => usesFolder(q.code))) return `Not started. A command of the scheme names {folder}, but the scheme has no folder: ${own}.`;
    if (isDir(own) || microskillsOf(s).length) {
      dir = to;
      try { folder = await freeze(own, frozen(to), away(s, own)); skills = textsOf(s, frozen(to)); } catch (e) { return `Not started. The scheme's folder cannot be taken along: ${e instanceof Error ? e.message : e}`; }
      scheme.end();
      scheme = await openScheme(t.home, scheme.file, scheme.source, frozen(to));
      s = scheme.scheme;
      if (!s) return unbuilt(scheme);
    }
    dir = to;
    const kept = await keep(files, path.join(dir, "input"));
    if (typeof kept === "string") return `Not started. ${kept}`;
    let along = await fromBoard(t, [input.text], path.join(dir, "input"));
    if (typeof along === "string" && input.had?.length) { const was = await keep(input.had, path.join(dir, "input")); if (typeof was !== "string") along = was.files; } // (the same task once more: the board has gone on since)
    if (typeof along === "string") return `Not started. ${along}`;
    if (tabs.get(t.id) !== t) return "Not started: the tab was closed.";
    fs.mkdirSync(dir, { recursive: true });
    const now = flows.get(t.id), f = now?.name === name ? now : adopt(t, name, scheme, true); // (another one may have been opened meanwhile)
    scheme.before = finished(t, name)?.givens;
    // one that is over and was about the same gives its place; so do the oldest when there are too many
    const title = titleOf(o.title ?? "", withoutRefs(input.text), files.map((x) => x.name), no), past = f.lives.filter(ended).sort((a, b) => (a.r.endAt ?? 0) - (b.r.endAt ?? 0)), again = past.find((x) => x.title.toLowerCase() === title.toLowerCase() && (!title.endsWith("…") || x.r.givens[0]?.text.trim() === input.text.trim())); // (what was cut off may be another task)
    for (const x of again ? [again] : past.slice(0, Math.max(0, past.length + 1 - MOST_OVER))) takeOff(f, x);
    const live: Live = { tab: t, name, dir, scheme, s, r: { ...begin(s, no, { text: input.text.trim(), files: kept.files, along }), ...(most ? { most } : {}), ...(Object.keys(swaps).length ? { swaps } : {}) }, by, ...idle(), ...(folder ? { folder, skills } : {}), tidies: true, place, copy: again?.copy ?? freeNumber(f.lives.map((x) => x.copy)), title };
    if (again?.r.time && again.r.state !== "done") live.r.time = { ...structuredClone(again.r.time), go: {} }; // (it goes on with the same work)
    const seen = looked(f);
    seal([...kept.files, ...along], dir);
    f.lives = [...f.lives, l = live].sort((a, b) => a.copy - b.copy);
    if (seen?.r.state !== "running") f.at = no;
    live.timer = setInterval(() => look(live), LOOK_MS);
    if (!tabState(t.id).flowTask && about(live)) { tabState(t.id).flowTask = title; saveTabState(t.id); tellTitle(t); }
    log(`workflow [${t.id}]: run ${no} of "${name}" begins`);
    step(live);
    show(t.id, true);
    return live;
  } finally {
    if (!l) { scheme?.end(); if (dir) { melt(frozen(dir)); fs.rmSync(dir, { recursive: true, force: true }); } }
  }
}
/** It goes off the view, its files stay. One whose last word cannot be written stays on it. */
function takeOff(f: Flow, l: Live) {
  if (l.behind) settled(l); else if (l.unsaved) save(l);
  if (l.unsaved || l.behind) return;
  l.closed = true;
  save(l);
  if (l.unsaved) { l.closed = undefined; return; }
  forget(l);
  f.lives = f.lives.filter((x) => x !== l);
  if (f.at === l.r.no) f.at = 0;
}
/** Its AIs, long ended, and their consoles are kept no more. */
function forget(l: Live) {
  const mine = new Set(l.workers.values());
  l.tab.workers = l.tab.workers?.filter((m) => !mine.has(m));
  l.workers.clear();
}
/** What the user looks at: a run by its number, 0: the scheme. */
export function flowShow(id: string, no: number) { const f = flows.get(id); if (f && (!no || f.lives.some((l) => l.r.no === no))) { f.at = no; show(id); } }
/** The user takes a run that is over off the view: the next one that is at work comes into it. */
export function flowClose(id: string, no: number) {
  const f = flows.get(id), l = f?.lives.find((x) => x.r.no === no);
  if (!f || !l || !ended(l)) return;
  const here = f.at === no;
  takeOff(f, l);
  if (f.lives.includes(l)) return show(id);
  if (here) f.at = running(f)[0]?.r.no ?? 0;
  show(id);
}

/** Which calls were under way when Focus was closed, and how many files they had made by then: the user hears it before they are made again. */
export function cutCalls(id: string, no?: number): { what: string; files: number }[] {
  const l = flows.get(id)?.lives.find((x) => x.r.state === "cut" && (no === undefined || x.r.no === no));
  if (!l) return [];
  return allCalls(l).filter((c) => c.state === "open" && isAi(whoOf(l, c)) || (c.state === "open" && whoOf(l, c) === CODE)).map((c) => {
    let files = 0;
    try { files = only(l, c) ? madeThere(c) : fs.readdirSync(callDir(l, c)).filter((n) => n !== COPY).length; } catch { /* none */ }
    return { what: squareName(l, c), files };
  });
}
/** Runs in a few words, for the AI that has to name one of them. */
/** What a run is about in its few words; one that was not named and began without words has only its number. */
const about = (l: Live) => (l.title === String(l.r.no) ? undefined : l.title);
const listed = (all: Live[]) => all.map((l) => `${l.r.no} ("${l.title}")`).join(", ");
/** A run that Focus's end interrupted goes on. no: which one, when there are several. A string: why not. */
export const resumeRun = (t: Tab, by = "", no?: number): Promise<Live | string> => inTurn(t.id, async () => {
  const f = flows.get(t.id), all = f?.lives.filter((l) => l.r.state === "cut") ?? [], l = no === undefined && all.length === 1 ? all[0] : all.find((x) => x.r.no === no);
  if (!f || !all.length) return "There is no interrupted run of the open workflow in this tab.";
  if (!l) return `Which run? Interrupted: ${listed(all)}. Call it once for each that is to go on, with its number.`;
  const live = await wake(t, f, l, by);
  if (typeof live === "string") return live;
  if (looked(f)?.r.state !== "running") f.at = live.r.no;
  show(t.id, true);
  return live;
});
/** The tab is open again: its runs go on by themselves, one after another (which of them: pastRunsOnView). Those that wait for the user wait on, nobody is started for them, and
 *  nobody of the chat is woken. */
export const wakeRuns = (t: Tab): Promise<void> => (waking = waking.then(() => wakeAll(t)).catch((e) => log(`workflow [${t.id}]: its runs do not go on: ${e}`)));
let waking: Promise<void> = Promise.resolve();
async function wakeAll(t: Tab) {
  const name = tabState(t.id).flow, there = () => tabs.get(t.id) === t;
  if (there() && name && !flows.has(t.id)) for (const [, d] of lastRuns(t)) if (d.name === name && !d.closed && (wasAtWork(d) || onlyWaits(d.scheme, d.run))) { await flowSeen(t.id); break; }
  t.restored = undefined;
  const f = flows.get(t.id), all = f?.lives.filter((l) => l.sleeps) ?? [];
  for (const l of all.sort((a, b) => Number(b.r.no === f!.at) - Number(a.r.no === f!.at))) await inTurn(t.id, async () => { // (the one that is looked at first)
    const here = () => there() && flows.get(t.id) === f;
    if (!here() || !l.sleeps || l.r.state !== "cut" || !f!.lives.includes(l)) return; // the user was faster
    if (allCalls(l).some((c) => c.state !== "done" && ![EACH, ""].includes(whoOf(l, c)))) l.woke = Date.now(); // (one that only waits for the user starts nothing)
    save(l);
    const live = await wake(t, f!, l, "", true).catch((e) => (e instanceof Error ? e.message : String(e)));
    if (!here()) return;
    if (typeof live === "string") {
      log(`workflow [${t.id}]: run ${l.r.no} does not go on by itself: ${live}`);
      if (!f!.lives.includes(l)) return;
      l.sleeps = l.woke = undefined;
      l.r.why = live;
      save(l);
    } else if (live.woke) setTimeout(() => { live.woke = undefined; if (flows.get(t.id) === f && live.r.state === "running") save(live); }, SURE_MS).unref?.();
    show(t.id);
  });
}
/** A tab out of an archive (tabTransfer.ts) has this mark; the user's yes is written into it. */
const LET = "its workflows may begin";
const markOf = (t: Tab) => path.join(tabDataDir(t.home), "imported");
/** What the workflows of this tab start is somebody else's, and the user has not let them yet. */
const strange = (t: Tab): boolean => { try { return fs.readFileSync(markOf(t), "utf8").trim() !== LET; } catch { return false; } };
/** What begins when it goes on, not the user's own step. */
const starts = (who: string) => !!who && who !== EACH;
const firstAsks = new Map<string, { rows: [what: string, text: string][]; answer: (yes: boolean) => void; asked: Promise<boolean> }>();
/** The user has answered in the window. */
export function answerStrange(id: string, yes: boolean) { firstAsks.get(id)?.answer(yes); }
/** Before the first program or AI that a workflow of such a tab starts the user is asked, once for the tab, in the window (FlowShot.strange): every command stands there whole, every tool with its settings, every AI with
 *  what it may do without a question. */
function mayBegin(l: Live): Promise<boolean> {
  const t = l.tab, was = firstAsks.get(t.id);
  if (was) return was.asked;
  const codes = allSquares(l.s).flatMap((q) => q.code ?? []), rows: [string, string][] = [
    ...codes.flatMap((c): [string, string][] => (c.argv ? [[tr("flow.strangeProgram"), c.argv.join(" ")]] : [])),
    ...codes.flatMap((c): [string, string][] => (c.tool ? [[tr("flow.strangeTool"), [c.tool.name, ...c.tool.files, ...(c.tool.set ? [JSON.stringify(c.tool.set)] : [])].join(" ")]] : [])),
    ...[...new Map(allAis(l.s).map((a) => [`${a.name} ${a.kind} ${a.allow}`, a])).values()].map((a): [string, string] => [tr("flow.strangeAi"), `${a.name} (${SORT[a.kind]})${a.allow?.length ? `. ${tr("flow.strangeAllow")} ${a.allow.join(", ")}` : ""}`]),
  ];
  let answer = (_yes: boolean) => { /* set below */ };
  const asked = new Promise<boolean>((ok) => { answer = ok; }).then((yes) => {
    log(`workflow [${t.id}]: out of an archive, its programs ${yes ? "may begin" : "are not let begin"}`);
    firstAsks.delete(t.id);
    if (yes) writeSafe(markOf(t), LET);
    show(t.id);
    return yes;
  });
  firstAsks.set(t.id, { rows: [...new Map(rows.map((x) => [x.join(" "), x])).values()], answer, asked });
  show(t.id, true);
  return asked;
}
/** ... for the calls whose time has come: with a yes they are made, else they stand until somebody has them made again, which asks once more. */
function askFirst(l: Live) {
  if (l.asksFirst) return;
  l.asksFirst = true;
  void mayBegin(l).catch(() => false).then((yes) => {
    l.asksFirst = undefined;
    if (l.r.state !== "running") return;
    if (yes) return step(l);
    for (const c of todo(l)) if (starts(whoOf(l, c)) && !l.asks.has(c.id) && c.trouble?.k !== "failed") trouble(l, c, "failed", tr("flow.strangeKept"));
  });
}
/** What was given stays, the calls that were under way are taken up by their participants in the conversations they had. itself: nobody asked for it, so what stood goes on
 *  standing, and nobody is told of it a second time. */
async function wake(t: Tab, f: Flow, l: Live, by = "", itself = false): Promise<Live | string> {
  const missing = notHere(sum(allCalls(l).filter((c) => c.state !== "done").map((c) => takes(l, c)))); // (of the others it is told when their turn comes)
  if (missing) return tr("flow.cutPrograms", { names: missing });
  if (strange(t) && allCalls(l).some((c) => c.state === "open" && starts(whoOf(l, c))) && (itself || !await mayBegin(l))) return tr("flow.strangeKept");
  await askGit(l.place.repo);
  follows(l);
  // (besides the parcels of the run itself what the calls at hand have before them: inside of a "for each", along with a parcel)
  const before = partsOf(l.s, l.r).flatMap((p) => p.r.calls.filter((c) => c.state !== "done").flatMap((c) => [...c.came.flatMap((x) => { const g = givenOf(p.r, x.given); return g ? [...g.files, ...(g.along ?? [])] : []; }), ...(c.subs ?? []).flatMap((x) => (x.run ? [] : x.files))]));
  const gone = [...new Map([...l.r.givens.flatMap((g) => g.files), ...before].map((x) => [x.path, x])).values()].filter((x) => { try { return fs.statSync(x.path).size !== x.size && x.size > 0; } catch { return true; } });
  if (gone.length) return tr("flow.cutFiles", { files: gone.map((x) => shownFile(t.home, x.path)).join(", ") });
  const other = otherFolder(l);
  if (other) return other;
  let skills: Record<string, string>;
  try { skills = textsOf(l.s, ownFolder(l)); } catch (e) { return e instanceof Error ? e.message : String(e); }
  const scheme = await openScheme(t.home, l.scheme.file, l.scheme.source, ownFolder(l));
  if (!scheme.scheme) { scheme.end(); return tr("flow.cutScheme", { why: scheme.faults[0]?.text ?? "" }); }
  if (flows.get(t.id) !== f || !f.lives.includes(l) || ended(l)) { scheme.end(); return tr("flow.over"); }
  const closed = l.r.endAt ?? Date.now(), live: Live = { ...l, ...idle(), sleeps: undefined, scheme, skills, by: memberOf(t.id, by) ? by : l.by, coming: l.coming, asks: l.asks, notes: l.notes };
  f.lives = f.lives.map((x) => (x === l ? live : x));
  goOn(live.r);
  live.timer = setInterval(() => look(live), LOOK_MS);
  log(`workflow [${t.id}]: run ${live.r.no} goes on`);
  for (const c of allCalls(live)) {
    const who = whoOf(live, c);
    if (who === EACH) { if (c.state === "open") things(live, c); continue; } // (Focus may have closed as the last of them was through)
    if (c.state !== "open") { if (c.state === "waiting") { live.asks.delete(c.id); if (!itself && c.trouble?.k !== "failed") c.trouble = undefined; } continue; }
    if (!who) { if (squareOfCall(live, c).wait) c.term = { ...c.term, from: Date.now() }; if (c.opinion) c.opinion.at = Date.now(); continue; } // (they get their time anew: Focus was closed)
    if (who === CODE) { c.state = "waiting"; c.trouble = undefined; live.asks.delete(c.id); continue; } // worked out anew
    // (what became of its question look() hears; it is not put a second time by itself)
    if (who === EXPERT) { if (c.advice?.at(-1)?.state === "asked") live.asks.set(c.id, live.asks.get(c.id) ?? {}); else { c.state = "waiting"; live.asks.delete(c.id); } continue; }
    const a: Ask = live.asks.get(c.id) ?? {};
    live.asks.set(c.id, a);
    const all = allOf(live, c).map((n) => workerOf(live, c, n));
    for (const m of all) seated(live, c, m);
    if (itself && c.trouble) { // their programs come up with the word it waits for
      for (const m of all) m.worker!.rested = true;
      if (c.trouble.k !== "limit" && paused(live)) live.unheard.add(c.id);
      continue;
    }
    c.askedAt = Date.now();
    c.trouble = undefined;
    const full = all.find((m) => heldTill(m, 1)); // its limit was used up meanwhile
    if (full) { for (const m of all) m.worker!.rested = true; held(live, c, full, heldTill(full, 1)!); continue; }
    const p = at(live, c), quiet = silent(p.r, squareOf(p.s, c.square)!, c, all.map(as));
    for (const m of all) {
      if (quiet.length && !quiet.includes(as(m)) && conversationAt(m) !== undefined) write(live, c, m, aloneWords(c, quiet, as(m)));
      else write(live, c, m, goOnWords(c, "Focus was closed and is open again. Look into the folder of the call first: what you had made by then lies there, do not make it a second time.", wordsOf(live, c, m, a)));
      startMember(m, true);
    }
  }
  settled(live);
  return live;
}
/** The task of the last run of a scheme, to do it again. */
export function lastInput(t: Tab, name: string): { text: string; files: string[]; along?: FlowFile[]; title?: string } | undefined {
  for (const no of runNumbers(t).reverse()) { const d = keptRun(t, no), g = d?.name === name ? (d.run as FlowRun).givens[0] : undefined; if (g) return { text: g.text, files: g.files.map((f) => f.path), along: g.along, title: d.title }; }
  return undefined;
}

/** Who leads the run: the AI that started it; if it left, the next one of the chat. */
const leader = (l: Live): Member | undefined => memberOf(l.tab.id, l.by) ?? presentIn(l.tab)[0];
export const nameOf = (l: Live) => { const m = leader(l); return m ? fullName(m) : "nobody"; };
/** A word on the run in the chat, for the AI that leads it, it wakes to it; quiet: for the record. chat: the user reads it there too, else they see it
 *  on the scheme. */
function tell(l: Live, key: string, vars: Record<string, string | number>, o: { quiet?: boolean; chat?: true; images?: string[] } = {}) {
  const to = leader(l);
  postToChat(l.tab.id, "focus", tr(key, { name: calledIn(l), ...vars }), { quiet: o.quiet || !to, onScheme: !o.chat && (o.quiet || !!to), ...(to && !o.quiet ? { to: [to.id] } : {}), images: o.images });
}
/** The workflow and which of its runs: "Costume part: Boots". */
const calledIn = (l: Live) => `${l.s.block}: ${l.title}`;
const squareName = (l: Live, c: FlowCall) => { const q = squareOfCall(l, c), thing = at(l, c).sub?.key; return `${isAi(q.who) ? `${allOf(l, c).map((n) => shownAs(l, n)).join(" + ")}: ${q.what}` : q.who === CODE ? `Focus: ${q.what}` : q.what}${thing ? ` (${thing})` : ""}`; };

/** The AI of a participant: made at its first call. Its program runs while there is work in the block it lives in (rest), its conversation goes on through the run. */
function workerOf(l: Live, c: FlowCall, name: string): Member {
  const p = at(l, c), seat = seatIn(l, p, c.square, name), has = l.workers.get(seat);
  if (has) return has;
  const t = l.tab, ai = aiAt(l.s, squareOf(p.s, c.square)!, name, p.sub && p.s)!, thing = p.sub && p.s.ais.includes(ai) ? { id: p.call!.square, key: p.sub.key } : undefined;
  const home = thing ? `${p.s.block} · ${thing.key}` : ai.home, talk = l.talks?.[seat], sub = talk ? talk.sub : pickFor(ai.kind, t.id, l.by).sub, usual = ai.tier ? TIERS[ai.kind][ai.tier] : {};
  const m = newMember(t, { id: `w${workerSeq++}`, kind: ai.kind, name: shownAs(l, name), tint: [...l.workers.values()].filter((x) => x.kind === ai.kind).length, sub, ...(home ? { home } : {}), ...(talk?.session && (ai.memory !== "call" || (c.state === "open" && only(l, c))) ? { session: talk.session } : {}) });
  m.knows.set("", t.moves ?? 0);
  m.worker = {
    as: name, ai, seat, model: ai.model ?? usual.model, effort: ai.effort ?? usual.effort, rules: "", dir: l.dir, dirs: () => (m.worker!.home ? [] : dirsOf(l)), lost: () => (m.worker!.home ? "" : lostOf(l)), away: (file) => (m.worker!.home ? "" : awayOf(l, file)), callDir: () => { const c = openOf(l, m); return c && (only(l, c) ? apartDir(c) : callDir(l, c)); }, allow: ai.allow ?? [], ...(placesOf(l.s, ai).some((q) => q.advice) ? { asks: true as const } : {}), ...(ai.bare ? { bare: true as const } : {}),
    moved: () => { clearTimeout(l.soon); l.soon = setTimeout(() => look(l), 300); },
    failed: (why) => { for (const c of allCalls(l)) if (isHis(l, c, m) && c.state !== "done" && (c.state === "open" || l.asks.has(c.id))) trouble(l, c, "failed", why, m); },
    talk: talkOf(l, m),
    rests: thing ? () => !partsOf(l.s, l.r).some((x) => x.sub?.key === thing.key && x.call!.square === thing.id && x.r.state === "running") : () => !!ai.home && restsAt(l.s, l.r, ai.home),
  };
  seated(l, c, m);
  l.workers.set(seat, m);
  (t.workers ??= []).push(m);
  return m;
}
let workerSeq = 1;
/** A call whose AIs see only what they were handed (sees: "only"). */
const only = (l: Live, c: FlowCall) => seesOnly(at(l, c).s, c);
/** Where a participant is at work in a call, and by which rules: its program starts with both. */
function seated(l: Live, c: FlowCall, m: Member) {
  if (only(l, c)) comesBack(c, callDir(l, c));
  const w = m.worker!, apart = only(l, c) ? apartDir(c) : undefined;
  if (w.rules && !apart && !w.home) return;
  if (apart) belongs(c, l.dir);
  w.home = apart;
  w.rules = workerRules(w.ai, l.s, { name: w.as, block: m.home ?? "", mark: memberMark(m), home: apart ?? l.tab.home, program: codexHome(m.sub), ...(apart ? { only: true, prompt: named(l, c, w.ai.prompt) } : {}) });
}
/** What is typed to a participant in a call. To one that sees only what it was handed no path is told: the last look at everything Focus says to it. */
const write = (l: Live, c: FlowCall, m: Member, text: string) => memberSend(m, plainTo(l, c, text));
const plainTo = (l: Live, c: FlowCall, text: string) => (only(l, c) ? noPaths(c, text, l.tab.home, dirsOf(l)) : text);
/** Words of the scheme's author, or such as are meant for this very call: the files they name come along. */
const named = (l: Live, c: FlowCall, text: string) => noPaths(c, text, l.tab.home, dirsOf(l), ownFolder(l));
/** What "fast", "balanced" and "strong" are in each program: Claude has a model for each, the others think less or more with their usual one. */
const TIERS: Record<MemberKind, Record<NonNullable<FlowAi["tier"]>, { model?: string; effort?: string }>> = {
  claude: { fast: { model: "haiku" }, balanced: { model: "sonnet" }, strong: { model: "opus" } },
  codex: { fast: { effort: "low" }, balanced: { effort: "medium" }, strong: { effort: "high" } },
  gemini: { fast: { effort: "low" }, balanced: { effort: "medium" }, strong: { effort: "high" } },
  grok: { fast: { effort: "low" }, balanced: { effort: "medium" }, strong: { effort: "high" } },
};

/** The usage windows of an AI's account that are over a line, those of the AIs of the chat: 0 - they pause, 1 - they are stopped in the middle of a turn, 2 - they are switched off. */
function overLine(m: Member, line: 0 | 1 | 2 = 0) {
  const lines = pauseLines();
  return line ? autoWindows(m).filter((w) => w.pct >= (lines[w.kind].on ? lines[w.kind].at[line] : 100)) : overSoft(m, lines);
}
/** Until when these hold it (unix seconds); undefined: they do not. */
function heldTill(m: Member, line: 0 | 1 | 2 = 0): number | undefined {
  const over = overLine(m, line);
  return over.length ? Math.max(...over.map((w) => w.resets)) : undefined;
}
/** So long after a stop a participant that works on is switched off: at the last line, and before it, when no stop reaches it. */
const OFF_MS = 8_000, DEAF_MS = 40_000;
/** A participant that comes to its limit, in the three steps of the AIs of the chat (autopause.ts): over the first line it is told, once, to bring its call to an end and begin nothing new; over the second its turn is stopped; when it
 *  works on all the same its program ends, until the limit renews. c: the call it is at. true: it was over the second line and at work. */
function curb(m: Member, c?: FlowCall): boolean {
  const w = m.worker!, last = !!heldTill(m, 2);
  if (!m.pty) return false;
  if (heldTill(m, 1)) {
    if (!isBusy(m) && !(last && worksInFact(m))) { w.stopped = undefined; return false; }
    if (w.stopped && Date.now() - w.stopped > (last ? OFF_MS : DEAF_MS)) { log(`workflow [${m.tab.id}]: ${m.name} works on after a stop at its limit, switched off`); stopMember(m); w.stopped = undefined; return true; }
    if (autoStop(m, last)) w.stopped ??= Date.now();
    return true;
  }
  w.stopped = undefined;
  const till = c && isBusy(m) && !asksPerson(m) ? heldTill(m) : undefined;
  if (till && Math.abs((w.warned ?? 0) - till) > 120) { // (the moment a window renews is told with some seconds' difference)
    const top = overLine(m).reduce((a, b) => (b.resets > a.resets ? b : a));
    w.warned = till;
    typeIn(m, limitWords(c!, top, autoWhen(till), helpersOf(m) > 0));
    log(`workflow [${m.tab.id}]: ${m.name} is at ${Math.round(top.pct)}% of its limit, told to bring call ${c!.id} to an end`);
  }
  return false;
}
/** How it is told of to the user: "Ann-1 (Sketch)", by the block it lives in. */
const inWords = (m: Member) => (m.home ? `${m.name} (${m.home})` : m.name);
const free = (m: Member) => !m.inbox.length && !isBusy(m) && !asksPerson(m) && !helpersOf(m);

function trouble(l: Live, c: FlowCall, k: NonNullable<FlowCall["trouble"]>["k"], text: string, m?: Member) {
  c.trouble = { k, text, at: Date.now(), ...(m && allOf(l, c).length > 1 ? { who: as(m) } : {}) };
  log(`workflow [${l.tab.id}]: run ${l.r.no}, call ${c.id} stands: ${k}`);
  if (k !== "limit") tellStuck(l, c);
  save(l);
  show(l.tab.id);
}
const paused = (l: Live) => { const m = leader(l); return !!m && !!tabState(l.tab.id).paused?.[m.id]; };
/** One that is paused does not hear: it is told again once it is back, if the call stands still. */
function tellStuck(l: Live, c: FlowCall) {
  const why = c.trouble!.text;
  if (paused(l)) l.unheard.add(c.id); else l.unheard.delete(c.id);
  tell(l, "flow.stuck", { square: squareName(l, c), why: `${why.length > 700 ? `${why.slice(0, 699)}…` : why}${only(l, c) ? ` ${tr("flow.stuckOnly")}` : ""}` }, { quiet: looksOn(l, c) });
}
/** So long (seconds) a team waits for one of its own at the limit, when the scheme says that the others do. */
const SPARE_S = 600;
/** Those of a team without whom a call goes on: at their limits for long, while enough of the others are left (block.team, enough). at: one who is known to be. */
function spared(l: Live, c: FlowCall, all: Member[], at?: { m: Member; till: number }): Member[] {
  const enough = squareOfCall(l, c).enough, now = Date.now() / 1000;
  if (!enough) return [];
  const out = all.filter((m) => ((m === at?.m ? at.till : heldTill(m)) ?? 0) - now > SPARE_S);
  if (!out.length || all.length - out.length < enough) return [];
  tell(l, "flow.spared", { who: out.map(inWords).join(", "), square: squareName(l, c) }, { quiet: true });
  return out;
}
function held(l: Live, c: FlowCall, m: Member, till: number) {
  if (c.trouble?.k === "limit") return;
  const out = l.asks.has(c.id) ? spared(l, c, castNow(l, c), { m, till }) : [];
  if (out.length) { log(`workflow [${l.tab.id}]: ${goWithout(l, c, out.map(as), "")}`); save(l); show(l.tab.id); return; }
  const time = autoWhen(till, uiLang());
  tell(l, "flow.limit", { who: inWords(m), time }, { quiet: true });
  trouble(l, c, "limit", time, m);
}

/** Every call whose time has come is made. */
function step(l: Live) {
  if (l.r.state !== "running") return;
  if (l.unsaved) save(l); // what is not written down cannot be gone on with: no new call before that
  if (l.unsaved) return;
  for (const c of allCalls(l)) if (c.off && l.asks.has(c.id)) ceased(l, c, castNow(l, c).filter((m) => !openOf(l, m))); // (one who looked on and came to grief: engine.watch)
  const next = todo(l), beside = someWork();
  for (const c of allCalls(l)) if (!next.includes(c)) c.place = undefined;
  for (const c of next) {
    const who = whoOf(l, c), since = c.place?.since;
    c.place = undefined;
    /** There are places for it; else it asks for them from now on, or as it did. */
    const placed = () => { const no = hinders(l, c, since, beside); if (no) c.place = { ...no, since: since ?? Date.now() }; return !no; };
    if (!who) { Object.assign(c, { state: "open", askedAt: Date.now() }); const q = squareOfCall(l, c); tell(l, q.lead ? "flow.yourOpinion" : "flow.yourTurn", { square: squareName(l, c), ...(q.lead ? { call: c.id, parcels: waysOut(at(l, c).s, q.id).map((o) => `[${o.parcel.name}]`).join(", ") } : {}) }, { quiet: !q.tells && !q.lead }); continue; }
    if (l.asks.has(c.id) || c.trouble?.k === "failed") continue;
    if (starts(who) && strange(l.tab)) { askFirst(l); continue; }
    const failed = (a: Ask) => (e: unknown) => {
      if (l.r.state !== "running" || l.asks.get(c.id) !== a) return;
      // the call is made again when the one who leads says so (answerByAi)
      l.asks.delete(c.id);
      c.state = "waiting";
      trouble(l, c, "failed", e instanceof Error ? e.message : String(e));
    };
    if (who === EACH) {
      const why = openEach(l.s, l.r, c);
      if (why) { l.asks.set(c.id, {}); failed(l.asks.get(c.id)!)(new Error(why)); continue; }
      Object.assign(c, { state: "open", askedAt: Date.now(), trouble: undefined });
      through(l, c);
      continue;
    }
    if (who === EXPERT) {
      if (expertHeld(l, c)) continue;
      const a: Ask = {};
      l.asks.set(c.id, a);
      Object.assign(c, { state: "open", askedAt: Date.now(), trouble: undefined });
      void consult(l, c, a).catch(failed(a));
      continue;
    }
    if (who === CODE) {
      if (!placed()) continue;
      const a: Ask = {};
      l.asks.set(c.id, a);
      Object.assign(c, { state: "open", askedAt: Date.now(), trouble: undefined });
      void compute(l, c, a).catch(failed(a));
      continue;
    }
    let all = allOf(l, c).map((n) => workerOf(l, c, n));
    const out = spared(l, c, all);
    if (out.length) { c.without = [...(c.without ?? []), ...out.map(as)]; c.trouble = undefined; all = all.filter((m) => !out.includes(m)); }
    const over = all.find((m) => heldTill(m));
    if (!all.every(free)) continue; // their turns' end comes back here
    if (over) { held(l, c, over, heldTill(over)!); continue; }
    const made = madeCalls(l);
    if (l.r.most && made >= l.r.most) { if (c.trouble?.k !== "most") trouble(l, c, "most", tr("flow.most", { no: made })); continue; }
    c.trouble = undefined;
    if (!placed()) continue;
    const none = notHere(takes(l, c)); // (a run may have come from another computer)
    if (none) { trouble(l, c, "failed", tr("flow.noProgram", { names: none })); continue; }
    const a: Ask = {};
    l.asks.set(c.id, a);
    void ask(l, c, all, a).catch((e) => { if (l.asks.get(c.id) === a) for (const m of all) m.inbox = []; failed(a)(e); });
  }
  save(l);
  show(l.tab.id);
}
/** (Those who look on are not of the work, however many versions they see.) */
const madeCalls = (l: Live) => allCalls(l).reduce((n, c) => n + (c.askedAt && !looksOn(l, c) ? allOf(l, c).length : 0), 0);

/** What was given is written down first, what follows from it comes after that. When it cannot be written nobody is called: look() tries again. */
function settled(l: Live) {
  l.behind = true;
  save(l);
  if (l.unsaved) return;
  const all = allCalls(l).filter((c) => c.state === "open" && whoOf(l, c) === EACH);
  if (!all.every((c) => things(l, c))) return;
  if (all.length) save(l); // what came out of them, before anybody is called with it
  if (l.unsaved) return;
  l.behind = undefined;
  if (l.r.state === "done") finish(l); else step(l);
}
/** The things of a "for each" go on: the next ones begin; when all are through what came out of them is given. */
function through(l: Live, c: FlowCall) {
  if (!things(l, c)) return;
  if (l.r.state !== "running") settled(l); else setImmediate(() => { if (l.r.state === "running") settled(l); });
}
/** false: what came out of them cannot be written, look() tries again. */
function things(l: Live, c: FlowCall): boolean {
  feed(l.s, l.r, c);
  try {
    const all = gathered(l.s, l.r, c, (key, text) => {
      const file = path.join(callDir(l, c), `${key}.md`);
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, `${text}\n`);
      return { name: path.basename(file), path: file, kind: "code", size: fs.statSync(file).size };
    });
    if (all) pass(l.s, l.r, c, all);
    return true;
  } catch (e) { l.behind = true; notKept(l, e); return false; }
}

/** A square without an AI: its program or its tool runs, if it has one, then the scheme's code says what is given; of a tool Focus may know it by the answer. */
async function compute(l: Live, c: FlowCall, a: Ask) {
  const q = squareOfCall(l, c), r = at(l, c).r, t = l.tab, dir = callDir(l, c), gone = () => l.r.state !== "running" || l.asks.get(c.id) !== a;
  fs.mkdirSync(dir, { recursive: true });
  c.queue = undefined;
  await askGit(l.place.repo);
  if (gone()) return;
  follows(l);
  const project = l.place.at ?? l.place.project, lost = q.code!.join ? "" : lostOf(l);
  if (lost && filesOf(l.s, l.r).some((f) => !f.size && inFolder(project, f.path) && !inFolder(l.dir, f.path))) throw new Error(lost); // (a folder of the project was given, and it is not that one now)
  knows(l.s, l.r, at(l, c), c, CODE);
  let ran: Awaited<ReturnType<typeof runCommand>> | Report | undefined;
  if (!q.code!.join) { const other = otherFolder(l); if (other) throw new Error(other); }
  const newest_ = (name: string) => [...(r.above ?? []), ...r.givens].filter((g) => g.parcel === name).at(-1)?.files, colon = (name: string) => name.lastIndexOf(":");
  const last = (name: string) => (newest_(name) ?? newest_(name.slice(0, colon(name)))?.filter((x) => x.role === name.slice(colon(name) + 1)) ?? []).map((x) => x.path);
  if (q.code!.argv) {
    let p: ChildProcess | undefined;
    const none = q.gate || q.code!.gives ? [...new Set(q.code!.argv.flatMap((w) => [...w.matchAll(/\{files?:([^}]*)\}/g)].map((x) => x[1])).filter((x) => !last(x).length))] : [];
    if (none.length) throw new Error(`${none.map((x) => `[${x}]`).join(", ")} ${none.length > 1 ? "hold" : "holds"} no file for this command, so it was not started: it would have checked nothing.`);
    if (l.place.repo) while (moving.has(projectKey(l.place.repo))) { await sleep(500); if (gone()) return; } // (branches change their folders right now)
    const cwd = cwdOf(l, q, dir), done = commandAt(cwd, titleOf_(t), `Workflow (${q.what})`);
    ran = await runCommand(filled(q.code!.argv, dir, ownFolder(l), last), cwd, q.code!.timeout!, path.join(dir, "output.txt"), (x) => { p = x; l.procs.add(x); l.ends.set(c.id, () => { if (x.pid) killAll(x.pid, () => undefined); }); }).finally(() => { done(); if (p) l.procs.delete(p); l.ends.delete(c.id); });
    if (gone()) return;
    if (q.gate && ran.timedOut) throw new Error(tr("flow.gateLate", { seconds: q.code!.timeout! })); // it says nothing of the work, so that is not sent back
  }
  if (q.code!.tool) {
    const x = q.code!.tool, own = ownFolder(l), its_ = new AbortController(), of = (words: string[]) => handed({ ...x, files: words }, own, last);
    // the numbers of the project, then those that go with the scheme, then what the square says
    l.ends.set(c.id, () => its_.abort());
    ran = await runTool({ tool: x.name, files: of(x.files), set: x.set, sheets: [path.join(projectOf(l), SHEET), path.join(own, SHEET)], out: dir, lang: uiLang(), stop: AbortSignal.any([l.off.signal, its_.signal]), waits: (why) => { if (!gone()) { c.queue = why; show(t.id); } } }).finally(() => l.ends.delete(c.id));
    if (gone()) return;
    if (x.pass) {
      const given = of(x.files.filter((w) => !w.includes("{folder}"))).map((f) => f.replace(/^[a-z][a-z0-9]*=/, "")), { along, ...g } = byAnswer(x, ran, (n) => parcelOf(at(l, c).s, n)?.content ?? {}, dir, given);
      const its: Pick<Gift, "points" | "checked" | "missed"> = judged(at(l, c), c, g.parcel) ? remarksOf({ ...ran, found: ran.found.map((f) => (f.unit ? { ...f, unit: unitWord(f.unit, uiLang()) } : f)) }, foundWords(toolNamed(x.name), uiLang()), given, !!q.gate) : {};
      if (q.gate && !its.points?.length && !its.checked?.length) throw new Error(tr("flow.gateNothing", { why: ran.text }));
      const why = await take(l, c, { ...g, ...its, ...(ran.missed ? { missed: ran.missed } : {}) }, { along, program: true });
      if (why && !gone()) throw new Error(why);
      return;
    }
  }
  if (q.code!.join) {
    const { along, ...g } = joined(at(l, c).s, r, c), why = await take(l, c, g, { along, program: true });
    if (why && !gone()) throw new Error(why);
    return;
  }
  const x = await l.scheme.code("run", r, c, undefined, ran);
  if (gone()) return;
  if (x.fault) throw new Error(faultLine(x.fault, shownFile(t.home, l.scheme.file)));
  const v = x.value as { parcel?: unknown; text?: unknown; files?: unknown; pick?: unknown; points?: unknown; checked?: unknown } | undefined, name = q.gate?.on ?? q.code!.gives ?? (typeof v?.parcel === "string" ? v.parcel : (v?.parcel as { name?: string } | undefined)?.name);
  if (!v || !name) throw new Error("The square's code returned no parcel: it must return { parcel, text, files }.");
  if (v.files !== undefined && v.files !== null && !Array.isArray(v.files)) throw new Error(`The square's code returned files that are no list: ${JSON.stringify(v.files).slice(0, 80)}.`);
  const files = ((v.files ?? []) as unknown[]).map((one: unknown) => {
    if (typeof one === "string") return path.resolve(dir, one);
    const o = one as { name?: unknown; text?: unknown }, to = path.join(dir, path.basename(String(o?.name ?? "").replace(/[<>:"|?*\x00-\x1f]/g, "_")));
    if (!o?.name || typeof o.text !== "string" || to === dir) throw new Error("files: names of files that lie in the call's folder, or { name, text } for new ones.");
    fs.writeFileSync(to, o.text);
    return to;
  });
  const its: Pick<Gift, "points" | "checked"> = q.gate || q.code!.gives ? foundBy(v, !!q.gate) : {}, none = !its.points?.length && !its.checked?.length, said = typeof v.text === "string" && v.text.trim() ? told(v.text, ran?.text ?? "", path.join(dir, "output.txt")) : "";
  if (q.gate && none) throw new Error(tr("flow.gateNothing", { why: said }));
  const text = said || (its.checked && !its.points?.length ? tr(none ? "flow.checkedNothing" : "flow.foundNothing") : undefined);
  const why = await take(l, c, { parcel: name, text, files, picked: Array.isArray(v.pick) ? v.pick.map(Number) : undefined,
    ...its }, { only: [t.home, ...dirsOf(l)], program: true });
  if (why && !gone()) throw new Error(why);
}

// ---- the experts: a step of their own, and the questions of a participant (advice.ts; ../experts/consults.ts holds the consultation) ----

/** An expert of the scheme as it is now, under the name of the one who stands in for it. */
const expertOf = (l: Live) => (expert: string) => expertNow(expert, l.r.swaps ?? {}, ownFolder(l));
/** What the experts of a run may look at: the tab's folder and the run's project. */
const dirsFor = (l: Live) => [l.tab.home, ...dirsOf(l)];
/** Whose question it is, for as long as those experts remember: a seat, or a step of theirs, of one thing its own. */
const askerKey = (l: Live, seat: string) => `run ${l.r.no}: ${seat}`;
/** Till when nobody of the expert of a step can think, all of them being at their limits. */
const expertTill = (l: Live, c: FlowCall) => { try { return limitTill(swapped(squareOfCall(l, c).expert!, l.r.swaps)); } catch { return undefined; } };
/** The step waits then as a participant at its limit does, and begins by itself (ready). */
function expertHeld(l: Live, c: FlowCall): boolean {
  const till = expertTill(l, c), time = till && autoWhen(till, uiLang());
  if (!time) return false;
  if (c.trouble?.k === "limit") { c.trouble.text = time; return true; }
  tell(l, "flow.limit", { who: expertOf(l)(squareOfCall(l, c).expert!).name, time }, { quiet: true });
  trouble(l, c, "limit", time);
  return true;
}
/** A step an expert does itself: what came is its question, its answer the parcel (hearAdvice). */
async function consult(l: Live, c: FlowCall, a: Ask) {
  const other = otherFolder(l), gone = () => l.r.state !== "running" || l.asks.get(c.id) !== a;
  if (other) throw new Error(other);
  await askGit(l.place.repo);
  if (gone()) return;
  follows(l);
  const p = at(l, c), q = squareOf(p.s, c.square)!, outs = [...new Set(p.s.arrows.flatMap((x) => (x.from === q.id ? [x.parcel] : [])))], file = caseFile(l, c), cover = coverOf(l.s, l.r, p, c, EXPERT, { anew: true, file });
  if (cover) try { fs.writeFileSync(file, caseText(l.s, l.r, p, c)); } catch (e) { log(`workflow [${l.tab.id}]: the case is not written: ${e}`); }
  knows(l.s, l.r, p, c, EXPERT);
  const files = [...new Set([...c.came.map((x) => x.given), ...c.shows].flatMap((n) => givenOf(p.r, n)?.files.map((f) => f.path) ?? []))], thing = p.sub ? ` # ${p.sub.key}` : "";
  const r = await askInFlow(l.tab, { key: askerKey(l, `${p.call?.square ?? ""} ${q.id}${thing}`), name: squareOf(p.s, c.square)!.what + (p.sub ? ` (${p.sub.key})` : ""), run: l.r.no, like: { dirs: dirsFor(l) }, here: () => !gone(), ...(outs.length > 1 ? { ways: outs } : {}) },
    swapped(q.expert!, l.r.swaps), questionWords(p.s, p.r, c, { cover, place: placeWords(l) }), files, q.minutes);
  if (gone()) { if (typeof r !== "string") dropFlowAsk(l.tab, r.no, tr("expertWhy.runOver")); return; }
  if (typeof r === "string") {
    if (!expertTill(l, c)) throw new Error(tr("flow.expertNone", { name: expertOf(l)(q.expert!).name, why: r }));
    l.asks.delete(c.id);
    c.state = "waiting";
    expertHeld(l, c);
    return;
  }
  (c.advice ??= []).push({ no: r.no, expert: q.expert!, at: Date.now(), state: "asked" });
  save(l);
  show(l.tab.id);
}
/** What became of the questions of a call: an expert's step gives its answer, a participant is woken by a line as by the user's word. */
function hearAdvice(l: Live, c: FlowCall) {
  for (const x of c.advice ?? []) if (x.state === "asked" && !l.taking.has(c.id)) {
    const had = flowAsk(l.tab, x.no), text = had?.ask.says.find((s) => s.k === "answer")?.text ?? "", name = expertOf(l)(x.expert).name;
    if (had && !had.over) continue;
    const apart = !!had && onlyThoughts(had.ask), done = had?.ask.state === "done" && !(apart && had.ways), why = done ? "" : had?.ask.why ?? tr("expertWhy.restart");
    Object.assign(x, done ? { state: x.by ? "answered" : "heard" } : { state: "none", why });
    had?.heard();
    if (x.by) { wakeAsker(l, c, l.workers.get(x.by), `[Focus workflow] About call ${c.id}: ${done ? `${name} ${apart ? `came to no common answer to your question #${x.no}, but what each thought is there` : `answered your question #${x.no}`}: read it with expert_answer(${x.no}), then go on with the call.` : `your question #${x.no} to ${name} came to nothing: ${why}. Do not ask it again by yourself: decide on your own, say in the text of your parcel that there was no advice, and go on with the call.`}`); continue; }
    const stands = (why_: string) => { if (l.r.state !== "running" || c.state === "done") return; l.asks.delete(c.id); c.state = "waiting"; trouble(l, c, "failed", tr("flow.expertNone", { name, why: why_ })); };
    if (!done && had?.ask.state !== "stopped" && expertTill(l, c)) { l.asks.delete(c.id); c.state = "waiting"; expertHeld(l, c); continue; } // (their limits came to an end over it)
    if (!done) { stands(why); continue; } // (thoughts alone choose no way: with several the step stands too)
    const out = had!.ask.seats.flatMap((s) => (s.state === "out" ? [`${s.name} (${s.why ?? "?"})`] : [])).join("; "), p = at(l, c), words = apart ? `${tr("flow.expertApart", { why: had!.ask.why ?? "?" })}\n\n${thoughts(had!.ask)}` : text, way = had!.ways ? readWay(text, had!.ways) : { way: p.s.arrows.find((y) => y.from === c.square)!.parcel, text: words };
    void take(l, c, { parcel: way?.way ?? "", text: [way?.text ?? text, ...(out && !apart ? [tr("flow.expertWithout", { who: out })] : [])].filter(Boolean).join("\n\n") }, { by: EXPERT }).then((no) => { if (no) stands(no); }, (e) => stands(e instanceof Error ? e.message : String(e)));
  }
}
function wakeAsker(l: Live, c: FlowCall, m: Member | undefined, line: string) {
  const a = l.asks.get(c.id);
  if (!m || !a) return;
  a.nudged = a.away = undefined;
  if (c.trouble?.k === "limit") a.more = [a.more, line].filter(Boolean).join("\n");
  else {
    write(l, c, m, !m.pty && conversationAt(m) === undefined ? goOnWords(c, line, wordsOf(l, c, m, a)) : line);
    m.worker!.rested = undefined;
    startMember(m, true);
  }
  save(l);
  show(l.tab.id);
}
/** The call is over: an answer that comes now is nobody's, and who remembers nothing of it has experts who do not either. */
function adviceOver(l: Live, c: FlowCall) {
  for (const x of c.advice ?? []) if (x.by && ["asked", "answered"].includes(x.state)) dropFlowAsk(l.tab, x.no, tr("expertWhy.callOver"));
  for (const m of castNow(l, c)) if (m.worker!.ai.memory === "call") forgets(l, m);
}
/** It begins a new conversation, or none any more: so do its experts. */
const forgets = (l: Live, m: Member) => { if (m.worker!.asks) releaseFlow(l.tab.id, l.r.no, tr("expertWhy.callOver"), askerKey(l, m.worker!.seat)); };
/** The call a participant is at and whom it may ask there. A string: why nobody. */
function askerIn(id: string, by: string): { l: Live; m: Member; c: FlowCall; q: FlowSquare } | string {
  const [l, m] = ofWorker(id, by), c = l && m && openOf(l, m);
  if (!l || !m) return "The run is over. End your turn.";
  if (!c) return "You are at no call now: experts are asked in a call.";
  const q = squareOfCall(l, c), [first] = allOf(l, c);
  if (q.advice && as(m) !== first) return `In this call ${first} asks the experts, once for all of you: say in its chat what is to be asked, workflow_say(call=${c.id}, text).`;
  return q.advice ? { l, m, c, q } : "At this step there are no experts: do the call yourself, or ask the producer with cannot what you need to know.";
}
/** Whom it may ask at its call, by the ids they have here now. */
export function expertsFor(id: string, by: string): { id: string; must: boolean }[] | string {
  const x = askerIn(id, by);
  return typeof x === "string" ? x : x.q.advice!.map((y) => ({ id: swapped(y.expert, x.l.r.swaps), must: !!y.must }));
}
/** A participant puts a question. When the expert cannot come at all, that is its answer: the call is not held up by it. */
export async function askByWorker(id: string, by: string, expert: string, question: string, files: string[], minutes?: number): Promise<Awaited<ReturnType<typeof askInFlow>>> {
  const x = askerIn(id, by);
  if (typeof x === "string") return x;
  const { l, m, c, q } = x, may = q.advice!.find((y) => [y.expert, swapped(y.expert, l.r.swaps)].includes(expert)), key = askerKey(l, m.worker!.seat);
  if (!may) return `At this step you may ask ${q.advice!.map((y) => `"${swapped(y.expert, l.r.swaps)}"`).join(", ")}, not "${expert}".`;
  const open = c.advice?.find((y) => y.by === m.worker!.seat && y.expert === may.expert && ["asked", "answered"].includes(y.state));
  if (open) return open.state === "asked" ? `your question #${open.no} to it is not answered yet: end your turn, you will be woken` : `the answer to your question #${open.no} to it is there: read it first, expert_answer(${open.no})`;
  const here = () => l.r.state === "running" && c.state === "open", put = (y: Pick<NonNullable<FlowCall["advice"]>[number], "no" | "state" | "why">) => { (c.advice ??= []).push({ ...y, expert: may.expert, by: m.worker!.seat, at: Date.now() }); save(l); show(id); };
  let r: Awaited<ReturnType<typeof askInFlow>>;
  try { r = await askInFlow(l.tab, { key, name: m.name, run: l.r.no, mid: m.id, like: { kind: m.kind, sub: m.sub, dirs: dirsFor(l) }, here }, swapped(may.expert, l.r.swaps), question, files, minutes); } catch (e) { r = e instanceof Error ? e.message : String(e); }
  if (!here()) { if (typeof r !== "string") dropFlowAsk(l.tab, r.no, tr("expertWhy.callOver")); return "The call is over."; }
  if (typeof r !== "string") { put({ no: r.no, state: "asked" }); return r; }
  put({ no: 0, state: "none", why: r });
  return `${r}.${may.must ? " So you may give without its advice: say in the text of your parcel that there was none and why." : ""} Decide on your own and go on`;
}
/** The answer to a question of this very participant; read, it counts for the call it was put in. */
export function answerForWorker(id: string, by: string, no: number): { ask: NonNullable<ReturnType<typeof flowAsk>>["ask"]; expert: string; heard(): void } | undefined {
  const [l, m] = ofWorker(id, by), c = l && allCalls(l).find((y) => y.advice?.some((x) => x.no === no && x.by === m!.worker!.seat)), x = c?.advice!.find((y) => y.no === no), had = l && x && flowAsk(l.tab, no);
  return !had ? undefined : { ask: had.ask, expert: had.expert, heard: () => {
    const line = m!.inbox.findIndex((y) => y.includes(`question #${no}`) && y.startsWith("[Focus workflow]"));
    if (line > 0 || (line === 0 && Date.now() - (m!.sentAt ?? 0) > 1000)) m!.inbox.splice(line, 1); // (it read it before the line about it was typed)
    if (x!.state === "heard" || x!.state === "none") return;
    Object.assign(x!, had.ask.state === "done" ? { state: "heard" } : { state: "none", why: had.ask.why });
    had.heard();
    save(l!);
    show(id);
  } };
}
/** Its experts forget what it asked in this run; a question that is open is stopped. */
export function releaseByWorker(id: string, by: string, expert: string): boolean {
  const x = askerIn(id, by);
  if (typeof x === "string") return false;
  x.c.advice = x.c.advice?.filter((y) => y.state !== "asked" || swapped(y.expert, x.l.r.swaps) !== expert); // (it is as if it had not asked)
  releaseFlow(id, x.l.r.no, tr("expertWhy.released"), askerKey(x.l, x.m.worker!.seat), expert);
  return true;
}

/** The run's copy of the scheme's folder is what it began with, or is made so again. What cannot be: which files, and what is to be done about them. */
function otherFolder(l: Live): string {
  if (!l.folder) return "";
  try {
    const { lost, more } = mended(frozen(l.dir), l.folder, folderOf(l.scheme.file)), dir = shownFile(l.tab.home, frozen(l.dir));
    return [lost.length ? tr("flow.folderChanged", { files: lost.join(", "), dir, own: shownFile(l.tab.home, folderOf(l.scheme.file)) }) : "", more.length ? tr("flow.folderMore", { files: more.join(", "), dir }) : ""].filter(Boolean).join(" ");
  } catch (e) { return e instanceof Error ? e.message : String(e); }
}
const callDir = (l: Live, c: FlowCall) => path.join(l.dir, `call-${c.id}`);
/** The whole case, as the participants of a call may read it then. (Not in the folder of the call: that is theirs.) */
const caseFile = (l: Live, c: FlowCall) => path.join(l.dir, `case-${c.id}.md`);

async function ask(l: Live, c: FlowCall, all: Member[], a: Ask) {
  const other = otherFolder(l);
  if (other) throw new Error(other);
  await askGit(l.place.repo);
  if (l.r.state !== "running" || l.asks.get(c.id) !== a) return;
  if (squareOfCall(l, c).asks) {
    const x = await l.scheme.code("call", at(l, c).r, c), v = x.value as { note?: unknown; refs?: unknown } | string | undefined;
    if (l.r.state !== "running" || l.asks.get(c.id) !== a) return;
    // what the code would have added is missing, the work itself can be done: the one who leads hears of it
    if (x.fault) tell(l, "flow.codeFailed", { square: squareName(l, c), why: `onCall: ${faultLine(x.fault, shownFile(l.tab.home, l.scheme.file))}` }, { chat: true });
    a.note = typeof v === "string" ? v : typeof v?.note === "string" ? v.note : undefined;
    const refs = typeof v === "object" && Array.isArray(v?.refs) ? v.refs.map(String) : [], strays = [...new Set([...elsewhere(l.tab, refs, [l.tab.home, ...dirsOf(l), ownFolder(l)], true), ...refs.filter((f) => !isOne(path.resolve(l.tab.home, f), !only(l, c)))])];
    a.refs = refs.length ? refs.filter((f) => !strays.includes(f)).map((f) => path.resolve(l.tab.home, f)) : undefined;
    if (strays.length) tell(l, "flow.codeFailed", { square: squareName(l, c), why: `onCall, refs: ${strays.join(", ")}: no file of the tab's folder, of the project or of the scheme's folder` }, { chat: true });
    const over = all.find((m) => heldTill(m)); // the code may have taken long
    if (over) { l.asks.delete(c.id); held(l, c, over, heldTill(over)!); return; }
  }
  fs.mkdirSync(callDir(l, c), { recursive: true });
  Object.assign(c, { state: "open", askedAt: Date.now() });
  tells(c, [a.note, l.notes.get(c.id)], a.refs);
  for (const m of all) {
    resettle(l, m);
    // a new conversation for this call, or for another thing than the one before
    const memory = m.worker!.ai.memory, thing = at(l, c).sub?.key, before = allCalls(l).filter((x) => x !== c && x.askedAt && isHis(l, x, m)).sort((x, y) => x.askedAt! - y.askedAt!).at(-1);
    if ((memory === "call" || (memory === "item" && before && at(l, before).sub?.key !== thing)) && (m.pty || m.session)) { stopMember(m); m.session = undefined; forgets(l, m); }
    seated(l, c, m);
    write(l, c, m, wordsOf(l, c, m, a));
    startMember(m, true); // one whose program has ended meanwhile goes on with its conversation
  }
  save(l);
  show(l.tab.id);
}
/** A file is there, or a folder where one will do. */
const isOne = (f: string, folder: boolean) => { try { const s = fs.statSync(f); return s.isFile() || (folder && s.isDirectory()); } catch { return false; } };
/** What an AI is told in a call beside the parcels stays with the call: the files that were named to it are not deleted. */
function tells(c: FlowCall, words: (string | undefined)[], refs: string[] = []) { const all = [c.told?.note, ...words].filter(Boolean).join("\n"), files = [...c.told?.refs ?? [], ...refs.map((f) => ({ path: f }))]; if (all || files.length) c.told = { ...(all ? { note: all } : {}), ...(files.length ? { refs: files } : {}) }; }
/** The microskills of a call, whole, with a copy of them in its folder: every time the call is told, so that no lost conversation takes them away. */
function skillsFor(l: Live, c: FlowCall): string {
  const text = microskillWords((squareOfCall(l, c).microskills ?? []).map((id) => ({ id, text: l.skills![id] }))), file = path.join(callDir(l, c), COPY);
  if (text) try { fs.mkdirSync(callDir(l, c), { recursive: true }); fs.writeFileSync(file, `${text}\n`); if (only(l, c)) bringOwn(c, file); } catch (e) { log(`workflow [${l.tab.id}]: call ${c.id} has no copy of its microskills: ${e}`); }
  return text;
}
/** What it is told of a return, and of what those who look on noted. */
const againOf = (l: Live, p: Part, c: FlowCall) => againWords(l.s, l.r, p.call ?? c, { only: only(l, c), ...(p.call ? { one: c } : {}) });
/** A call in words. One whose conversation is lost gets the task and its own last work along: it knows nothing of them. */
function wordsOf(l: Live, c: FlowCall, m: Member, a: Ask): string {
  follows(l);
  if (!m.pty && m.session && conversationAt(m) === undefined) {
    log(`workflow [${l.tab.id}]: run ${l.r.no}: the conversation of ${inWords(m)} is not there, it begins a new one`);
    m.session = undefined;
  }
  if (only(l, c)) return handedWords(l, c, m, a);
  const p = at(l, c), { ai } = m.worker!, mine = p.r.givens.filter((g) => { const q = squareOf(p.s, g.from); return q && aiAt(l.s, q, q.who, p.sub && p.s) === ai; }).at(-1), past = !m.pty && !m.session && mine && ai.memory !== "call" ? [p.r.givens[0], mine] : [];
  if (!m.pty && !m.session) unhear(p.r, c.square, as(m), c.id);
  const news = unheard(p.r, c.square, as(m)), dir = callDir(l, c), file = caseFile(l, c), cover = (at?: string) => coverOf(l.s, l.r, p, c, as(m), { anew: !m.pty && !m.session, news, told: past, file: at });
  let its = cover(file);
  if (its) try { fs.writeFileSync(file, caseText(l.s, l.r, p, c)); } catch (e) { log(`workflow [${l.tab.id}]: the case is not written: ${e}`); its = cover(); }
  hear(p.r, c.square, as(m));
  knows(l.s, l.r, p, c, as(m));
  return callWords(p.s, p.r, c, dir, { note: [a.note, l.notes.get(c.id)].filter(Boolean).join("\n"), refs: a.refs, past, all: allOf(l, c), me: as(m), news, cover: its, place: placeWords(l), held: its.includes(file) && looksFirst(l.s, l.r, p, c) ? file : "", skills: skillsFor(l, c), again: againOf(l, p, c), advice: as(m) === allOf(l, c)[0] ? adviceWords(squareOf(p.s, c.square)!, c, expertOf(l)) : "" }, l.s);
}

/** A call in words for one that sees only what it was handed: all that it is told of the run is put together here. */
function handedWords(l: Live, c: FlowCall, m: Member, a: Ask): string {
  if (!m.pty && !m.session) unhear(at(l, c).r, c.square, as(m), c.id);
  const p = at(l, c), { stuff, own } = handedTo(p.r, c), job = spokenOf(`${m.worker!.ai.prompt}\n${squareOf(p.s, c.square)!.what}`), part = (g: FlowGiven): OnlyPart => ({ g, files: bringAll(c, g.files), text: textFor(l, p, c, g), named: job.has(g.parcel) });
  const news = unheard(p.r, c.square, as(m)).filter((x) => x.from), lies = stuff.map(part), was = own && callOf(p.r, own.call ?? 0), note = [a.note, l.notes.get(c.id)].filter(Boolean).join("\n");
  const said = wordsAt(l.s, l.r, p, c).map((w): FlowSay => ({ n: 0, from: "", at: w.at, text: w.text, ...(w.files ? { files: w.files } : {}) }));
  const text = onlyWords(p.s, p.r, c, apartDir(c), { stuff: lies, ...(own ? { own: part(own) } : {}), before: own && was && bringBefore(c, was, callDir(l, was), own.files.map((f) => f.name)), said: shown(l, c, said), news: shown(l, c, news), note: named(l, c, note), refs: (a.refs ?? []).map((f) => bring(c, f)), all: allOf(l, c), me: as(m), skills: skillsFor(l, c), again: againOf(l, p, c) }, l.s);
  hear(p.r, c.square, as(m));
  knows(l.s, l.r, p, c, as(m));
  return text;
}
/** Files are called as they lie in its folder, in words about them too. */
const renamed = (text: string, was: FlowFile[], now: FlowFile[]) => was.reduce((t, f, i) => t.split(f.name).join(now[i].name), text);
/** The words of a parcel for it, without who gave them and who passed them on; remarks that came with them, without their numbers; of what was brought together from several what each of them said. */
function textFor(l: Live, p: Part, c: FlowCall, g: FlowGiven): string {
  // (what brings the votes together without any words hands on none)
  const has = parcelOf(p.s, g.parcel)?.content, list = (has?.text || has?.review ? behindJoin(p.s, p.r, g) : undefined) ?? [g], all = list.some((x) => x.points?.some((y) => !y.what)) ? pointsOf(l.s, l.r) : [];
  return list.map((x) => {
    const quote = x.quote?.trim(), text = x.text.trim(), along = bringAll(c, x.along ?? []), points = (x.points ?? []).filter((y) => !y.state || y.state === "open").flatMap((y) => { const z = y.what ? y as FlowPoint : all.find((q) => q.id === y.id); return z ? [`- ${pointLine(z)}${y.why ? ` (${y.why})` : ""}`] : []; });
    const words = [...(quote && quote !== text ? [`"${quote}"`] : []), ...(text ? [text] : []), ...points].join("\n");
    return [renamed(renamed(words, x.along ?? [], along), g.files, bringAll(c, g.files)), ...(along.length ? [`  files that go with it:\n${beside(along)}`] : [])].filter(Boolean).join("\n");
  }).filter(Boolean).join("\n\n");
}
/** Messages with their files as a participant of a call finds them. */
const shown = (l: Live, c: FlowCall, list: FlowSay[]): FlowSay[] => (!only(l, c) ? list : list.map((x) => { const files = x.files && bringAll(c, x.files), text = x.from ? x.text : named(l, c, x.text); return { ...x, text: files ? renamed(text, x.files!, files) : text, ...(files ? { files } : {}) }; }));

// ---- the user's words, wherever they were said ----

/** Said in the chat of the very square of a call: that is typed as the talk there. */
const saidHere = (l: Live, c: FlowCall, w: Word) => saidThere(at(l, c), c, w);
/** What was said to all while a call is under way, and its participant was not typed yet. */
const toType = (l: Live, c: FlowCall, m: Member): Word[] => newsFor(l.s, l.r, at(l, c), c, as(m)).filter((w) => w.no > (l.asks.get(c.id)?.told?.[as(m)] ?? 0) && reaches(at(l, c), c, w) && !saidHere(l, c, w));
/** The number of what was said to all last that holds for a call: what its team agreed on without knowing it does not count any more. */
const sinceOf = (l: Live, c: FlowCall) => wordsFor(l.s, l.r, at(l, c)).filter((w) => reaches(at(l, c), c, w) && !saidHere(l, c, w)).reduce((n, w) => Math.max(n, w.no), 0);
/** What a participant could not know as it gave: it is told so once, and with it what was said elsewhere meanwhile, though that alone does not hold the parcel up. "": there is nothing. */
function late(l: Live, c: FlowCall, who: string): string {
  const p = at(l, c), q = squareOf(p.s, c.square)!, was = c.basis?.[who] ?? 0, words = newsFor(l.s, l.r, p, c, who), holds = words.filter((w) => reaches(p, c, w)), says = unheard(p.r, q.id, who), lines = (list: Word[]) => wordLines(l.s, list.filter((w) => !says.some((x) => x.word === w.no)));
  if (!holds.length && !says.some((x) => (x.from ? !x.agrees : (x.word ?? Infinity) > was))) return "";
  hear(p.r, q.id, who);
  knows(l.s, l.r, p, c, who);
  return lateWords(shown(l, c, says), lines(holds), lines(words.filter((w) => !holds.includes(w))));
}
/** One agrees and the user has said something meanwhile that has not come to it: it hears that first. "": there is nothing. */
function early(l: Live, c: FlowCall, m: Member): string {
  const p = at(l, c), says = unheard(p.r, c.square, as(m)), words = toType(l, c, m), a = l.asks.get(c.id);
  if (!words.length && !says.some((x) => !x.from)) return "";
  hear(p.r, c.square, as(m));
  if (a && words.length) (a.told ??= {})[as(m)] = words.at(-1)!.no;
  return lateWords(shown(l, c, says), wordLines(l.s, words), "", true);
}
/** Why the one who gives for a team has to wait: not all of the others agree, and there is still something to be said. */
function notAgreed(l: Live, c: FlowCall): string {
  const p = at(l, c), no = against(p.r, c, allOf(l, c), sinceOf(l, c)), n = left(p.r, squareOf(p.s, c.square)!, c);
  return no.length && n ? `Not taken yet. ${no.join(", ")} ha${no.length > 1 ? "ve" : "s"} not agreed. Say in the chat what exactly you are going to give (workflow_say) and end your turn: the answers come to you. Without their agreement it is taken once the messages are used up, ${n} are left.` : "";
}
/** Why nothing is taken yet: they have to hear an expert in this very call. "": nothing speaks against it. */
const notHeard = (l: Live, c: FlowCall): string => { const x = owed(squareOfCall(l, c), c); return x ? owedWords(x, expertOf(l)) : ""; };
/** Words come to a run, their files are copied first, one after another: what was said last is the last in the run too. Nothing is taken in it meanwhile: whoever gives could not know of them. */
async function bringing<T>(l: Live, job: () => Promise<T>): Promise<T> {
  const p = Promise.allSettled([...l.coming]).then(job);
  l.coming.add(p);
  try { return await p; } finally { l.coming.delete(p); }
}
const flat = (t: string) => t.replace(/\s+/g, " ").trim();
/** Words that come to a run, whole: of long ones the beginning and a file with all of them. */
const inFull = (l: Live, text: string) => wholeWords(text, path.join(l.dir, "chat"), (file) => tr("flow.wordsInFile", { file }));
/** workflow_tell: words to runs that are not over, of the user or of the one who leads; without numbers to those at work. quote: the user's own, word for word; allow: the remarks they let be with them - the
 *  one who leads says that they mean this, the user sees it beside their words; item: of one thing alone. */
export async function tellRuns(id: string, by: string, a: { runs: number[]; text: string; quote: string; files: string[]; item: string; allow: number[] }): Promise<string> {
  const f = flows.get(id), all = f?.lives.filter((l) => !ended(l)) ?? [], to = a.runs.length ? all.filter((l) => a.runs.includes(l.r.no)) : atWork(f), cut = a.runs.length ? [] : all.filter((l) => !to.includes(l)), none = a.runs.filter((no) => !to.some((l) => l.r.no === no)), m = memberOf(id, by)!;
  if (!all.length) return "No run is going on in this tab.";
  if (none.length) return `Nobody was told anything. Not at work: run ${none.join(", ")}. There are ${listed(all)}.`;
  if (!to.length) return `Nobody was told anything: interrupted are ${listed(cut)}. Name in runs those it is for, they get it when they go on.`;
  if (!a.text && !a.quote && !a.files.length) return "Nothing is said: give text, or quote - the user's own words.";
  const said = a.quote ? tabState(id).msgs.filter((x) => x.from === "user" && flat(x.text).includes(flat(a.quote))).at(-1) : undefined;
  if (a.quote && !said) return "Nobody was told anything: the user has not written that in this chat. quote is what they wrote, word for word; in your own words say it in text, that guides the participants but allows nothing.";
  if (a.allow.length && (!said || to.length !== 1)) return "Nobody was told anything: allow goes with quote, the user's own words that let these remarks be, and with one run.";
  const points = a.allow.length ? pointsOf(to[0].s, to[0].r) : [], let_ = points.filter((x) => a.allow.includes(x.id)), missing = a.allow.filter((no) => !points.some((x) => x.id === no));
  if (missing.length) return `Nobody was told anything: run ${to[0].r.no} has no remark ${missing.join(", ")}. workflow_state shows them.`;
  const thing = (x: typeof points[number]) => x.item ?? x.thing.slice(x.thing.lastIndexOf("|") + 1), other = a.item ? let_.find((x) => thing(x) && thing(x).toLowerCase() !== a.item.toLowerCase()) : undefined;
  if (other) return `Nobody was told anything: remark ${other.id} is of "${thing(other)}", not of "${a.item}".`;
  const has = (l: Live) => allCalls(l).flatMap((c) => c.subs ?? []).map((x) => x.key), alien = a.item ? to.filter((l) => !has(l).some((k) => k.toLowerCase() === a.item.toLowerCase())) : [];
  if (alien.length) return `Nobody was told anything: run ${alien.map((l) => l.r.no).join(", ")} has no "${a.item}". Its things: ${[...new Set(has(alien[0]))].slice(0, 40).join(", ") || "none"}.`;
  const not = far(to[0].tab, a.files, to.flatMap(dirsOf));
  if (not) return `Nobody was told anything. ${not}`;
  const told_: Live[] = [], lines = await Promise.all(to.map((l) => bringing(l, async () => {
    const files = a.files.length ? await keepAlong(l.tab.home, a.files.map((x) => ({ path: x })), path.join(l.dir, "chat")) : [], name = `Run ${l.r.no} ("${l.title}")`;
    if (typeof files === "string") return `${name}: NOT told. ${files}`;
    const shown = await fromBoard(l.tab, [a.text, said ? a.quote : ""], path.join(l.dir, "chat"));
    if (typeof shown === "string") return `${name}: NOT told. ${shown}`;
    files.push(...shown);
    const [text, quote] = [await inFull(l, a.text), await inFull(l, said ? a.quote : "")];
    files.push(...text.files, ...quote.files);
    if (ended(l)) return `${name}: it is over by now.`;
    const on = let_.map((x) => ({ id: x.id, state: "allowed" as const, version: lookedAt(l.s, l.r, x.id, said!.at) }));
    const no = noted(l.s, l.r, { by: fullName(m), text: text.text, ...(said ? { quote: quote.text } : {}), ...(files.length ? { files } : {}), ...(a.item ? { item: a.item } : {}), ...(on.length ? { on } : {}) });
    const now = l.r.state !== "running" ? [] : [...new Set(allCalls(l).filter((c) => c.state === "open" && l.asks.has(c.id)).flatMap((c) => castNow(l, c).filter((x) => toType(l, c, x).length)).map((x) => x.name))];
    spread(l);
    told_.push(l);
    return `${name}: it is #${no} there. ${now.length ? `At work now, told at once: ${now.join(", ")}. ` : ""}${shutOf(l.s).length ? `It does not reach the steps that see only what they are handed: ${shutOf(l.s).map((q) => `"${q.what}"`).join(", ")}. ` : ""}All the others get it with their next call.${l.unsaved ? ` It is not written to the disk${l.r.state === "running" ? " yet, Focus goes on trying" : ""}.` : ""}`;
  })));
  const what = { runs: told_.map((l) => l.title).join(", "), text: (a.quote || a.text).slice(0, 300) };
  if (told_.length) postToChat(id, "focus", let_.length ? tr("flow.letBe", { ...what, points: let_.map((x) => `${x.id}. ${pointShort(x)}`).join("; ") }) : tr("flow.told", what), { quiet: true, knows: by });
  return [...lines, ...(cut.length ? [`Interrupted, so not told: ${listed(cut)}. Name them in runs if it is for them too.`] : [])].join("\n");
}
const typeAll = (l: Live) => { if (l.r.state === "running") for (const c of allCalls(l)) if (c.state === "open") for (const m of castNow(l, c)) flush(m); };
/** Who hears at once what is said to all: those at a call that goes on. */
const hearsNow = (l: Live): Member[] => [...new Set(allCalls(l).filter((c) => c.state === "open" && l.asks.has(c.id) && !c.trouble).flatMap((c) => castNow(l, c)))];
/** ... and those of them who do not, for they see only what they were handed. */
const deafNow = (l: Live): Member[] => [...new Set(allCalls(l).filter((c) => c.state === "open" && only(l, c)).flatMap((c) => castNow(l, c)))];
const shutOf = (s: FlowScheme) => allSquares(s).filter((q) => q.sees);
/** Up to which of the user's words each AI at a call has them: with the call that was typed to it, or in the middle of it. */
const heardBy = (l: Live): Record<string, number> => Object.fromEntries(allCalls(l).filter((c) => c.state === "open" && l.asks.has(c.id)).flatMap((c) => castNow(l, c).filter((m) => (m.sentAt ?? 0) >= (c.askedAt ?? 0)).map((m) => [m.id, Math.max(l.asks.get(c.id)!.told?.[as(m)] ?? 0, c.basis?.[as(m)] ?? 0)])));
/** What the user wrote, whole, and what lies beside it, in the folder of a run. The window's own files for it stay: they are needed once more when it does not get to the disk. A string: why it did not work. */
async function brought(l: Live, text: string, put: FlowPut[] = []): Promise<{ text: string; files: FlowFile[] } | string> {
  const files = put.length ? await keepAlong(l.tab.home, put, path.join(l.dir, "chat"), true) : [];
  if (typeof files === "string") return files;
  const shown = await fromBoard(l.tab, [text], path.join(l.dir, "chat"));
  if (typeof shown === "string") return shown;
  const words = await inFull(l, text.trim());
  return { text: words.text, files: [...files, ...shown, ...words.files] };
}
/** The user says something to all of these runs: what became of it in each. It is said when it is on the disk. */
export async function tellByPerson(id: string, runs: number[], text: string, put: FlowPut[] = []): Promise<FlowTold[]> {
  const all = atWork(flows.get(id)), out: FlowTold[] = [];
  for (const no of runs) {
    const l = all.find((x) => x.r.no === no);
    out.push(!l ? { no, why: tr("flow.over") } : await bringing(l, async (): Promise<FlowTold> => {
      const has = await brought(l, text, put);
      if (typeof has === "string") return { no, why: has };
      if (ended(l)) return { no, why: tr("flow.over") };
      const word = noted(l.s, l.r, { by: "", text: has.text, ...(has.files.length ? { files: has.files } : {}) });
      spread(l);
      return { no, word };
    }).catch((e): FlowTold => ({ no, why: e instanceof Error ? e.message : String(e) })));
  }
  for (const x of out) if (x.word !== undefined) { const why = await written(all.find((l) => l.r.no === x.no)!); if (why) Object.assign(x, { word: undefined, why }); }
  if (out.every((x) => !x.why)) await dropMade(put); // (else it is said once more)
  return out;
}
/** The user lets a remark be as it stood before them, or takes it up again. When it stands otherwise by now nothing is decided: the answer says how. What only its check may close is let be with a reason alone. */
export async function letByPerson(id: string, a: FlowLet): Promise<FlowLetAnswer> {
  const l = atWork(flows.get(id)).find((x) => x.r.no === a.run);
  if (!l) return { why: tr("flow.over") };
  const got = await bringing(l, () => letIn(l, a)), why = got.why || got.now ? "" : await written(l);
  return why ? { why } : got;
}
async function letIn(l: Live, a: FlowLet): Promise<FlowLetAnswer> {
  const has = await brought(l, a.why), x = pointsOf(l.s, l.r).find((y) => y.id === a.point);
  if (typeof has === "string" || !x || ended(l)) return { why: typeof has === "string" ? has : tr("flow.over") };
  if (x.state !== a.state || x.version !== a.version || x.value !== a.value || (x.count ?? 1) !== (a.count ?? 1)) return { now: { state: x.state, version: x.version, value: x.value, count: x.count, unit: x.unit } };
  if (a.allow && x.hard && !has.text) return { why: tr("flow.letNeeds") };
  const thing = x.thing ? partsOf(l.s, l.r).find((p) => thingOf(p) === x.thing)?.sub?.key : undefined;
  noted(l.s, l.r, { by: "", text: [tr(a.allow ? "flow.letWords" : "flow.openWords", { no: a.point, what: pointShort(x) }), has.text].filter(Boolean).join("\n"), ...(has.files.length ? { files: has.files } : {}), ...(thing ? { thing: x.thing, item: thing } : x.item ? { item: x.item } : {}),
    on: [{ id: a.point, state: a.allow ? "allowed" : "open", version: a.version, why: has.text }] });
  spread(l);
  return {};
}
/** Something was said: it is written down, and all whom it concerns are typed it. */
function spread(l: Live) {
  typeAll(l);
  save(l);
  show(l.tab.id);
}

// ---- the chats of the squares ----

/** What the terminal of a participant is typed of the chat of the square it is at, and when (terminalInput.ts asks). */
function talkOf(l: Live, m: Member): NonNullable<NonNullable<Member["worker"]>["talk"]> {
  const now = () => {
    const c = l.r.state === "running" ? openOf(l, m) : undefined;
    if (!c || !l.asks.has(c.id) || (c.trouble && c.trouble.k !== "failed") || (m.sentAt ?? 0) < (c.askedAt ?? 0)) return undefined; // the call itself comes first
    const p = at(l, c), q = squareOf(p.s, c.square)!, all = allOf(l, c);
    return { c, p, q, all, news: unheard(p.r, q.id, as(m)), words: toType(l, c, m), since: sinceOf(l, c) };
  };
  return {
    due: () => { const x = now(); return !!x && (x.words.length > 0 || wakes(x.p.r, x.q, x.c, x.all, as(m), x.since)) && !heldTill(m); },
    now: () => { const x = now(); return !!x && (x.words.length > 0 || x.news.some((y) => !y.from)); },
    take: () => {
      const x = now();
      if (!x?.news.length && !x?.words.length) return undefined;
      const text = plainTo(l, x.c, chatWords(x.p.s, x.p.r, x.c, x.all, as(m), shown(l, x.c, x.news), wordLines(l.s, x.words), x.since)), upTo = x.news.at(-1)?.n ?? 0, last = x.words.at(-1)?.no ?? 0, a = l.asks.get(x.c.id)!;
      return { text, over: (sent) => { if (sent) { hear(x.p.r, x.q.id, as(m), upTo); if (last) (a.told ??= {})[as(m)] = last; save(l); if (last) show(l.tab.id); } } };
    },
  };
}
/** Something was said in a square's chat: those it wakes are typed it, the frame shows it. */
function said(l: Live, c: FlowCall | undefined) {
  const a = c && l.asks.get(c.id);
  if (a) a.nudged = undefined;
  numbered(l.s, l.r);
  spread(l);
}
const MOST_SAID = 4000;
/** workflow_say of a participant: its words, or with none of them the chat as it stands. */
export function sayByWorker(id: string, by: string, call: number, text: string, agrees: boolean): string {
  const [l] = ofWorker(id, by), c = l && callIn(l.s, l.r, call), said = sayIt(id, by, call, text, agrees);
  return l && c ? plainTo(l, c, said) : said;
}
function sayIt(id: string, by: string, call: number, text: string, agrees: boolean): string {
  const [l, m] = ofWorker(id, by), c = l && callIn(l.s, l.r, call);
  if (!l || !m) return "The run is over. End your turn.";
  if (!c || !isHis(l, c, m)) return `Call ${call} is not yours.`;
  if (c.state !== "open") return `Call ${call} is over: nothing more is said in it. End your turn.`;
  if (text.length > MOST_SAID) return `Not said: a message holds ${MOST_SAID} characters, yours has ${text.length}. Say what matters in it and put the rest into a file in the folder of the call, naming its path.`;
  const { s, r } = at(l, c), q = squareOf(s, c.square)!, all = allOf(l, c), news = shown(l, c, unheard(r, q.id, as(m))), alone = all.length < 2, yet = silent(r, q, c, all);
  if (!text && !agrees) {
    hear(r, q.id, as(m));
    const last = shown(l, c, readable(r, q.id, as(m)).slice(-40));
    return last.length ? `The chat of this square${last[0].n > 1 ? ", its end" : ""}:\n${sayLines(last)}` : "Nothing has been written in it yet.";
  }
  // of a team that speaks blind first each has one word before all have spoken, and it says something
  if (yet.length && (!yet.includes(as(m)) || !text)) return `${yet.includes(as(m)) ? "Not said: it is empty." : "Not said: your first word is there already, more can be said when all have spoken."} ${aloneWords(c, yet, as(m))}`;
  if (!yet.length && !left(r, q, c)) return `Not said: the ${saysOf(q)} messages of this call are used up. ${alone ? "Go on with the work." : as(m) === all[0] ? "Give what is best now and say in its text where you differ." : `End your turn: ${all[0]} gives now.`}`;
  const yes = agrees && !alone && as(m) !== all[0], unknown = yes && !yet.length ? early(l, c, m) : "";
  if (unknown) return unknown;
  hear(r, q.id, as(m));
  const mine = say(r, q.id, as(m), text, c.id, yes, [], q.blind && !alone ? all : []);
  if (mine.agrees) mine.upTo = sinceOf(l, c);
  const no = against(r, c, all, sinceOf(l, c)), rest = left(r, q, c), quiet = silent(r, q, c, all);
  said(l, c);
  if (yet.length) return quiet.length ? aloneWords(c, quiet, as(m)) : "Said. All have spoken now: what each of them said comes here by itself. End your turn.";
  return [`Said${alone ? ": the user sees it on the scheme" : ""}. Messages left in this call: ${rest}.`, ...(news.length ? [`New in the chat meanwhile:\n${sayLines(news)}`] : []),
    alone ? "Go on with the call." : as(m) === all[0] && !no.length ? "All of them agree: give the parcel." : as(m) === all[0] && !rest ? "Give what is best now and say in its text where you differ."
      : news.length ? "Answer if it needs one; else end your turn, the others' words come by themselves." : "End your turn: the others' words come by themselves."].join("\n");
}
/** The user writes in a square's chat. no: of which run; call: one of the square (inside a "for each" it tells of which thing); "" when it was said, else why not. */
export async function sayByPerson(id: string, no: number, square: string, call: number | undefined, text: string, put: FlowPut[] = []): Promise<string> {
  const l = running(flows.get(id)).find((x) => x.r.no === no);
  const why = l ? await bringing(l, () => sayIn(l, square, call, text, put)) || await written(l) : tr("flow.over");
  if (!why) await dropMade(put);
  return why;
}
async function sayIn(l: Live, square: string, call: number | undefined, text: string, put: FlowPut[]): Promise<string> {
  const has = await brought(l, text, put), was = call !== undefined ? callIn(l.s, l.r, call) : undefined;
  if (typeof has === "string") return has;
  const p = was ? at(l, was) : { s: l.s, r: l.r }, q = squareOf(p.s, square);
  if (!q || !castOf(q).length || p.r.state !== "running" || l.r.state !== "running") return tr("flow.over");
  const c = p.r.calls.find((x) => x.square === square && x.state === "open");
  say(p.r, square, "", has.text, c?.id, false, has.files);
  const back = c?.trouble?.k === "cannot" || c?.trouble?.k === "silent"; // it stood: the user's word sets it going
  if (back) { c!.trouble = undefined; l.unheard.delete(c!.id); }
  said(l, c);
  return "";
}

/** A look at the calls under way: limits, programs that stopped, turns that ended with nothing given. */
/** The time since the last look is counted where somebody works: not where the user is waited for, at their own step or by an AI that asks them, nor what stands. */
function spent(l: Live) {
  const now = Date.now(), k = l.clock ??= { at: now, told: 0, kept: now }, on = new Map<string, number>();
  if (!paused(l)) for (const p of partsOf(l.s, l.r)) for (const c of p.r.calls) {
    const who = c.state === "open" && !c.trouble ? squareOf(p.s, c.square)!.who : "";
    if (!who || who === EACH || looksOn(l, c)) continue;
    const cast = castNow(l, c);
    if (cast.some(asksPerson) && !cast.some((m) => isBusy(m) && !asksPerson(m))) continue;
    on.set(p.call?.square ?? c.square, p.call?.id ?? c.id);
  }
  spend(l.s, l.r, on, k.at, now);
  k.at = now;
  if (!on.size) return;
  if (l.r.time && now - k.told >= TELL_MS) { k.told = now; win?.webContents.send("flow-time", l.tab.id, l.r.no, l.r.time); }
  if (now - k.kept >= KEEP_MS && !l.unsaved && !l.behind) { k.kept = now; save(l); }
}
/** So many times one after another a step of the user is answered without them while that sends the work round again. */
const ALONE = 3;
/** ... then it stands until they come: with nobody there the work would go round for ever. */
function roundAlone(l: Live, c: FlowCall, parcel: string): boolean {
  const p = at(l, c), its = p.r.calls.filter((x) => x.square === c.square && x.state === "done" && !x.off).slice(-ALONE);
  if (!p.s.arrows.some((a) => a.from === c.square && a.parcel === parcel && a.back && !a.context && a.rounds === undefined) || its.length < ALONE || !its.every((x) => givenOf(p.r, x.gave ?? 0)?.term)) return false;
  c.term = { ...c.term, held: true };
  tell(l, "flow.roundAlone", { square: squareName(l, c), n: ALONE }, { quiet: true, chat: true });
  save(l);
  show(l.tab.id);
  return true;
}
function look(l: Live) {
  if ((l.unsaved || l.behind) && ["running", "done"].includes(l.r.state)) settled(l); // (the last parcel of a run may be what is not written yet)
  if (l.r.state !== "running") return;
  lookAtClock();
  spent(l);
  if (!paused(l)) for (const id of [...l.unheard]) { const c = callIn(l.s, l.r, id); if (c?.trouble && c.trouble.k !== "limit" && c.state !== "done") tellStuck(l, c); else l.unheard.delete(id); }
  const place = dirsOf(l)[0] ?? "";
  for (const m of l.workers.values()) if (!m.pty || (free(m) && !inHands.get(l.tab.id)?.has(m.id))) resettle(l, m, place);
  for (const m of l.workers.values()) if (!openOf(l, m)) curb(m); // it goes on after its parcel
  for (const c of allCalls(l)) { // the user did not answer for as long as the scheme waits
    const w = c.state === "open" ? squareOfCall(l, c).wait : undefined;
    if (!w || c.term?.no !== undefined || c.term?.held || l.taking.has(c.id) || Date.now() - (c.term?.from ?? c.askedAt ?? 0) <= w.ms) continue;
    if (roundAlone(l, c, w.then)) continue;
    const square = squareName(l, c), parcel = onButton(at(l, c).s, c.square, w.then), not = (why: string) => { if (c.state !== "open" || l.r.state !== "running") return; c.term = { ...c.term, no: why }; tell(l, "flow.waitedNot", { square, parcel, why }, { quiet: true, chat: true }); save(l); show(l.tab.id); };
    void take(l, c, { parcel: w.then, term: true }, { taken: () => tell(l, "flow.waited", { square, parcel }, { quiet: true, chat: true }) }).then((why) => { if (why) not(why); }, (e) => not(e instanceof Error ? e.message : String(e)));
  }
  for (const c of allCalls(l)) { // nobody came to the square: the opinion of the one who leads goes in their place
    const ms = c.state === "open" ? squareOfCall(l, c).lead?.ms : undefined, o = c.opinion;
    if (ms && l.r.seeks && !c.term?.held) { c.term = { ...c.term, held: true }; save(l); show(l.tab.id); } // (they are there: they have just sent the one who leads to look for the mistake)
    if (!ms || !o || c.term?.held || c.term?.no !== undefined || l.taking.has(c.id) || Date.now() - o.at <= ms) continue;
    if (roundAlone(l, c, o.parcel)) continue;
    const square = squareName(l, c), parcel = `${onButton(at(l, c).s, c.square, o.parcel)}${o.picked?.length ? `: ${o.picked.join(", ")}` : ""}`, not = (why: string) => { if (c.state !== "open" || l.r.state !== "running") return; c.term = { ...c.term, no: why }; tell(l, "flow.waitedNot", { square, parcel, why }, { quiet: true, chat: true }); save(l); show(l.tab.id); };
    void take(l, c, { parcel: o.parcel, text: o.text, picked: o.picked, by: o.by, term: true }, { taken: () => tell(l, "flow.leadChose", { square, parcel }, { quiet: true, chat: true }) }).then((why) => { if (why) not(why); }, (e) => not(e instanceof Error ? e.message : String(e)));
  }
  for (const c of allCalls(l)) if (c.state === "open" && l.asks.has(c.id)) hearAdvice(l, c);
  if (l.r.state !== "running") return;
  const next = todo(l);
  for (const c of next) hurry(l, c);
  for (const c of allCalls(l)) {
    const all = c.state === "open" ? castNow(l, c) : [], a = l.asks.get(c.id);
    if (!all.length || !a || l.taking.has(c.id)) continue;
    if (c.trouble?.k === "limit") {
      const m = all.find((x) => as(x) === c.trouble!.who) ?? all[0];
      if (heldTill(m) || (a.until ?? 0) > Date.now() / 1000) {
        curb(m);
        continue;
      }
      c.trouble = undefined;
      resettle(l, m);
      write(l, c, m, goOnWords(c, `Your usage limit renewed.${a.more ? ` The one who leads the workflow adds: ${a.more}\n` : ""}`, afresh(l, c, m, a)));
      a.nudged = a.until = a.more = undefined;
      startMember(m, true);
      show(l.tab.id);
      continue;
    }
    const [hard] = all.filter((m) => curb(m, c));
    if (hard) { held(l, c, hard, heldTill(hard, 1)!); continue; }
    if (c.trouble) continue; // the one who leads was told
    if (waitsAdvice(l, c)) { a.nudged = undefined; if (!a.away) { a.away = true; show(l.tab.id); } continue; } // (its place is free from now on)
    if (all.filter((m) => !atIt(l, c, m, a)).length) continue;
    // their turns with this call have ended: each was typed in after the call was made, began and is over
    if (all.some((m) => !free(m) || ((m.turns ?? 0) - (m.sentTurns ?? 0) < 2 && Date.now() - m.sentAt! < LOST_MS))) continue;
    const p = at(l, c), q = squareOf(p.s, c.square)!, names = all.map(as), since = sinceOf(l, c), over = all.find((m) => m.limitAt) ?? all.find((m) => heldTill(m) && (all.length < 2 || wakes(p.r, q, c, names, as(m), since)));
    if (over?.limitAt) a.until = Math.max(Date.now() / 1000 + 900, ...autoWindows(over).filter((w) => w.pct > 90).map((w) => w.resets));
    const till = over && (heldTill(over) ?? a.until);
    if (till) { held(l, c, over, till); continue; }
    if (names.some((n) => wakes(p.r, q, c, names, n, since)) || all.some((m) => toType(l, c, m).length)) { for (const m of all) flush(m); continue; } // it is just being typed in
    if (a.nudged) { trouble(l, c, "silent", tr("flow.silent")); continue; }
    a.nudged = true;
    if (all.length < 2) { write(l, c, all[0], nudgeWords(p.s, c)); continue; }
    const quiet = silent(p.r, q, c, names);
    if (quiet.length) { for (const m of all) if (quiet.includes(as(m))) write(l, c, m, aloneWords(c, quiet, as(m))); continue; }
    const news = shown(l, c, unheard(p.r, q.id, names[0]));
    hear(p.r, q.id, names[0]);
    write(l, c, all[0], silentWords(c, against(p.r, c, names, since), news, !left(p.r, q, c)));
  }
  if (next.some((c) => c.trouble?.k !== "failed" && c.trouble?.k !== "most" && !l.asks.has(c.id) && ready(l, c))) step(l);
  rest(l);
}
/** Whoever has nothing to do has its program closed: once the work has left the block it lives in, it had nothing for long, or another call asks for a place of its sort, or for memory. Its conversation stays, the next
 *  call goes on with it. Not under the user's hands. */
function rest(l: Live) {
  let some = false;
  const wanted = new Set(callsNow(flows.get(l.tab.id)!).flatMap((x) => x.c.place?.kind ?? []));
  for (const m of l.workers.values()) {
    const w = m.worker!;
    if (!m.pty || m.inbox.length || inHands.get(l.tab.id)?.has(m.id) || (!m.session && w.ai.memory !== "call")) continue;
    const his = allCalls(l).filter((c) => isHis(l, c, m)), stands = (c: FlowCall) => !!c.trouble || waitsAdvice(l, c), apart = !!w.home && his.every((c) => c.state !== "open"), since = Math.max(m.started, wokeAt, ...his.map((c) => c.doneAt ?? c.trouble?.at ?? c.advice?.at(-1)?.at ?? c.at)), idle = Date.now() - since;
    if (his.some((c) => c.state !== "done" && !stands(c)) || (!free(m) && idle < (apart || (w.rests() && his.every((c) => c.state === "done")) ? GAVE_MS : LOST_MS))) continue; // (the turn in which it gave ends first)
    if (!apart && idle < REST_MS && !wanted.has(m.kind) && !wanted.has("memory") && (his.some((c) => c.state !== "done") || !w.rests())) continue;
    w.rested = some = true;
    stopMember(m);
    log(`workflow [${l.tab.id}]: run ${l.r.no}: ${inWords(m)} has nothing to do, its program is closed`);
  }
  if (clearApart(l) || some) { save(l); show(l.tab.id); }
}
/** The folders apart of calls that are over are deleted, once no program stands in them; what was made there beside the parcel is kept in the folder of the call. */
function clearApart(l: Live): boolean {
  let some = false;
  for (const c of withGone(l.s, l.r).flatMap((p) => p.r.calls)) {
    if (!c.apart || (c.state !== "done" && !ended(l)) || l.taking.has(c.id)) continue;
    const dir = apartDir(c);
    if ([...l.workers.values()].some((m) => m.pty && m.worker!.home === dir) || !dissolve(c, callDir(l, c))) continue;
    c.apart = undefined;
    some = true;
  }
  return some;
}
/** ... of a run that has ended: its programs let go of them in a moment. */
function clearLast(l: Live, times = 20) {
  if (clearApart(l)) save(l);
  if (times && withGone(l.s, l.r).some((p) => p.r.calls.some((c) => c.apart))) setTimeout(() => clearLast(l, times - 1), 1500).unref?.();
}
/** The program of a participant runs and has got the call; else that is seen to. */
function atIt(l: Live, c: FlowCall, m: Member, a: Ask): boolean {
  if (!m.pty) {
    if (m.worker!.rested) { // the call stood, the user's word set it going
      m.worker!.rested = undefined;
      write(l, c, m, goOnWords(c, "It goes on.", wordsOf(l, c, m, a)));
      startMember(m, true);
      return false;
    }
    if (a.restarted?.includes(as(m))) {
      if (!m.session || a.anew?.includes(as(m))) { trouble(l, c, "failed", tr("flow.programStopped", { who: inWords(m) }), m); return false; }
      // its program does not come up with the conversation it had: once with a new one, that gets the call whole
      a.anew = [...(a.anew ?? []), as(m)];
      m.session = undefined;
      m.inbox = [];
    } else a.restarted = [...(a.restarted ?? []), as(m)];
    if (!m.inbox.length) write(l, c, m, goOnWords(c, "Your program stopped and was started again. What you had made by then lies in the folder of the call.", wordsOf(l, c, m, a)));
    startMember(m, true);
    return false;
  }
  m.worker!.rested = undefined;
  if (m.sentAt && m.sentAt >= (c.askedAt ?? 0)) {
    if (a.restarted?.includes(as(m)) && m.sentAt >= m.started && Date.now() - m.started > STANDS_MS) { a.restarted = a.restarted.filter((n) => n !== as(m)); a.anew = a.anew?.filter((n) => n !== as(m)); } // (when it stops again it is started again, with its conversation)
    return true;
  }
  // not typed in yet: its program comes up, or stands at something of its own
  if (!isBusy(m) && !asksPerson(m) && Date.now() - Math.max(c.askedAt ?? 0, m.started ?? 0, wokeAt) > LOST_MS) trouble(l, c, "failed", tr("flow.notReady", { who: inWords(m) }), m);
  return false;
}
const openOf = (l: Live, m: Member) => allCalls(l).find((c) => c.state === "open" && isHis(l, c, m));
/** A call waits for its participant to end the turn in which it gave the last parcel. Nothing of that turn counts any more: it is
 *  stopped, and if that does not help the one who leads hears of it. */
function hurry(l: Live, c: FlowCall) {
  if (c.trouble || l.asks.has(c.id)) return;
  for (const m of castNow(l, c)) {
    if (!m.pty || openOf(l, m) || !isBusy(m) || asksPerson(m)) continue;
    const gave = allCalls(l).filter((x) => isHis(l, x, m)).reduce((at, x) => Math.max(at, x.doneAt ?? 0), Math.max(c.at, wokeAt));
    if (Date.now() - gave > 2 * LOST_MS) { trouble(l, c, "silent", tr("flow.notFree", { who: inWords(m) }), m); return; }
    if (Date.now() - gave > LOST_MS) autoStop(m);
  }
}
/** A waiting call may be made: its participant is free, its limit does not hold it, there is a place for it (or that is not said yet). */
function ready(l: Live, c: FlowCall): boolean {
  if (whoOf(l, c) === EXPERT) return !expertTill(l, c);
  if (!castNow(l, c).every((m) => free(m) && (c.trouble?.k !== "limit" || !heldTill(m)))) return false;
  const no = hinders(l, c, c.place?.since, someWork());
  return !no || c.place?.kind !== no.kind || (no.free !== undefined && Math.abs(no.free - (c.place.free ?? 0)) > 100 * 1024 ** 2);
}
/** New numbers of the accounts' limits came, or the person moved the lines. */
export function flowLimits() { for (const f of flows.values()) for (const l of running(f)) look(l); }

/** So many more calls when the one who leads lets a run go on past its limit. */
const MORE_CALLS = 5;
const CHECKED = "What was given in this call is being checked right now: wait for that answer.";
/** Something is given in a call. "" when it was taken, else why not. taken: before anything follows from it; only: the folders its files
 *  may come from, from: the one it works in, when that is not the tab's; along: files of the run that go beside the words as they lie; who: the AI that gives it - it must know all that the user said, and have the advice it had to ask for; program: one of the scheme's own; by: EXPERT, of a step of theirs. */
async function take(l: Live, c: FlowCall | undefined, g: Pick<Gift, "term" | "by" | "quote" | "points" | "checked" | "missed"> & { parcel: string; text?: string; files?: string[]; picked?: number[]; along?: FlowPut[] }, o: { taken?: () => void; only?: string[]; along?: FlowFile[]; who?: string; program?: true; by?: string; from?: string } = {}): Promise<string> {
  if (c && l.taking.has(c.id)) return CHECKED;
  const p = c ? at(l, c) : { s: l.s, r: l.r }, no0 = l.r.state !== "running" ? "The run is over: nothing more is taken." : undefined;
  const folder = !!parcelOf(p.s, g.parcel)?.content.folder; // it is read where it lies
  const plain = (list: string[] = [], dir = false): FlowFile[] => list.map((f) => ({ name: path.basename(f), path: f, kind: dir ? "any" : kindOf(f), size: dir ? 0 : 1 })), along = [...o.along ?? [], ...plain(g.along?.map((f) => f.path))];
  const wrong = (x: Gift) => refusal(p.s, p.r, c, x) ?? wrongPoints(l.s, l.r, p, c!, g.points ?? [], { parcel: g.parcel, quoted: !g.by || !!g.quote });
  const early = no0 ?? wrong({ ...g, files: plain(g.files, folder), along });
  if (early || !c) return early ?? "There is no such call.";
  l.taking.add(c.id);
  let gift: Gift;
  try {
    const files = await lookOver(o.from ?? l.tab.home, g.files ?? [], o.from ?? callDir(l, c), o.only, folder), bad = typeof files === "string" ? files : wrong({ ...g, files, along });
    if (bad) return bad;
    const kept = await keep(files as FlowFile[], callDir(l, c), { given: filesOf(l.s, l.r) });
    if (typeof kept === "string") return kept;
    gift = { parcel: g.parcel, text: g.text, files: kept.files, picked: g.picked, along, term: g.term, by: g.by, quote: g.quote, points: g.points, checked: g.checked, missed: g.missed };
    const over = () => (l.r.state !== "running" ? "The run is over: nothing more is taken." : wrong(gift)); // (it may have been stopped meanwhile)
    let no = over();
    if (!no && squareOf(p.s, c.square)!.checks) {
      const x = await l.scheme.code("give", p.r, c, { ...made(p.s, p.r, c, gift), no: 0, round: roundOf(p.r, g.parcel, c.square), at: Date.now() });
      const gone = over();
      if (x.fault && !gone) trouble(l, c, "failed", `onGive: ${faultLine(x.fault, shownFile(l.tab.home, l.scheme.file))}`);
      no = gone ?? (x.fault ? `the scheme's own check failed: ${x.fault.text}` : typeof x.value === "string" ? x.value.trim() : "");
    }
    if (!no && g.along?.length) {
      const own = await keepAlong(l.tab.home, g.along, callDir(l, c));
      if (typeof own === "string") no = own; else { gift.along = [...o.along ?? [], ...own]; no = over(); }
    }
    while (!no && l.coming.size) { await Promise.allSettled([...l.coming]); no = over(); }
    // from here to the giving nothing is waited for: no word and no other parcel comes in between
    if (!no && o.who !== undefined) no = late(l, c, o.who) || notAgreed(l, c) || notHeard(l, c);
    if (!no && o.who !== undefined) Object.assign(gift, unadvised(squareOf(p.s, c.square)!, c), c.without?.length ? { absent: c.without.map((n) => shownAs(l, n)) } : {});
    if (!no) {
      gift = entered(l.s, l.r, p, c, gift, o.who !== undefined ? c.basis?.[o.who] : o.by ? c.basis?.[o.by] : o.program ? c.basis?.[CODE] : undefined);
      if (squareOf(p.s, c.square)!.gate) { gift.parcel = gateWay(l.s, l.r, p, c, gift).parcel; no = refusal(p.s, p.r, c, gift); }
    }
    if (no) { drop(kept.copied); return no; }
    const before = filesOf(l.s, l.r), now = [...(gift.files ?? []), ...(gift.along ?? [])];
    if (!whoOf(l, c) && !(l.unsaved && l.before)) l.before = structuredClone(l.r);
    give(p.s, p.r, c, gift);
    seal(now, l.dir);
    void once(now, before, l.dir).catch((e) => log(`workflow [${l.tab.id}]: run ${l.r.no}: the same files are not kept as one: ${e}`));
  } finally { l.taking.delete(c.id); }
  l.asks.delete(c.id);
  adviceOver(l, c);
  numbered(l.s, l.r);
  save(l);
  log(`workflow [${l.tab.id}]: run ${l.r.no}, call ${c.id} gave a parcel${l.unsaved ? ", it is not written yet" : ""}`);
  o.taken?.();
  tidyUp(l);
  if (l.unsaved) { l.behind = true; show(l.tab.id); return ""; } // look() goes on once it is
  const outer = p.call;
  if (outer && p.r.state === "done") { through(l, outer); return ""; }
  if (l.r.state !== "running") { finish(l); return ""; }
  step(l);
  return "";
}

/** What was tried in calls that are over goes for good (tidy.ts): after every parcel that was taken, one run after another. again: how many times some of it was held. */
function tidyUp(l: Live, ms = CALM.ms, again = 0) {
  if (!l.tidies) return;
  clearTimeout(l.calm);
  l.calm = setTimeout(() => { tidying = tidying.then(() => tidyNow(l, again)).catch((e) => log(`workflow [${l.tab.id}]: run ${l.r.no}: its folders are left as they are: ${e}`)); }, ms);
  l.calm.unref?.();
}
let tidying: Promise<unknown> = Promise.resolve();
/** (One that was stopped keeps all it made: that was promised. One that is interrupted may go on.) */
const settledIn = (l: Live) => !l.unsaved && !l.behind && !!flows.get(l.tab.id)?.lives.includes(l) && (l.r.state === "running" || l.r.state === "done");
/** All that is said and given in the tab now, by its length: another one, and something came. undefined: something is on its way this moment, a word, a parcel, what the scheme's code adds to a call. */
const wordsNow = (id: string): string | undefined => { const all = flows.get(id)?.lives ?? []; return all.some((l) => l.coming.size || l.taking.size || allCalls(l).some((c) => c.state === "waiting" && l.asks.has(c.id))) ? undefined : JSON.stringify([wordsIn(tabState(id).msgs).length, all.map((l) => [l.r.no, l.r.state, l.r.givens.length, wordsIn(l.r).length, partsOf(l.s, l.r).length])]); };
async function tidyNow(l: Live, again: number) {
  if (!settledIn(l)) return;
  if (!wordsNow(l.tab.id)) { tidyUp(l, CALM.ms, again); return; }
  const { id, home } = l.tab, all = () => (flows.get(id)?.lives ?? [l]).map((x) => x.r), more = () => [wordsIn(tabState(id).msgs), ...(flows.get(id)?.lives ?? []).map((x) => wordsIn([[...x.asks.values()], [...x.notes.values()]]))], a = await planAside({ home, dir: l.dir, s: l.s, r: l.r, live: all(), more: more(), known: l.known ?? {} });
  if (!a.plan) throw new Error(a.error);
  l.known = a.known;
  if (a.plan.unread) log(`workflow [${id}]: run ${l.r.no}: its folders are left as they are, a file cannot be read now: ${a.plan.unread}`);
  if (a.plan.free.length) { // what was said and given while that went on, in whichever run of the tab, counts too
    const now = wordsNow(id), last = await planAside({ home, dir: l.dir, s: l.s, r: l.r, live: all(), more: more(), known: {}, again: a.plan }), same = await stampNow(l.dir) === a.plan.stamp;
    if (!last.plan) throw new Error(last.error);
    if (!settledIn(l)) return;
    if (!same) { tidyUp(l, CALM.held, again); return; } // somebody writes: what they wrote is looked into the next time
    if (!now || wordsNow(id) !== now) { tidyUp(l, CALM.ms, again); return; }
    const { files, bytes, held } = await sweep(last.plan, filesOf(l.s, l.r), l.dir, () => settledIn(l) && wordsNow(id) === now);
    if (files) { l.tidied = { files: (l.tidied?.files ?? 0) + files, bytes: (l.tidied?.bytes ?? 0) + bytes }; save(l); log(`workflow [${id}]: run ${l.r.no}: ${files} files in tmp of calls that are over are deleted, ${(bytes / 1024 ** 2).toFixed(0)} MB`); }
    if (held && again < 5) tidyUp(l, CALM.held, again + 1);
  } else if (a.plan.unread && again < 5) tidyUp(l, CALM.held, again + 1);
}

const UNSAVED = " It is not written to the disk yet, Focus goes on trying: do not give it again.";
/** workflow_give of a participant. */
export async function giveByWorker(id: string, by: string, call: number, g: { parcel: string; text: string; files: string[]; picked: number[]; cannot: string; points?: FlowRemark[] }): Promise<string> {
  const [l] = ofWorker(id, by), c = l && callIn(l.s, l.r, call), said = await giveIt(id, by, call, g);
  return l && c?.apart ? plainTo(l, c, said) : said;
}
async function giveIt(id: string, by: string, call: number, g: Parameters<typeof giveByWorker>[3]): Promise<string> {
  const [l, m] = ofWorker(id, by);
  if (!l || !m) return "The run is over: nothing more is taken. End your turn.";
  const c = callIn(l.s, l.r, call), mine = allCalls(l).filter((x) => x.state === "open" && isHis(l, x, m));
  const yours = `Yours now: ${mine.map((x) => x.id).join(", ") || "none, end your turn"}.`;
  if (!c || !isHis(l, c, m)) return `Call ${call} is not yours. ${yours}`;
  if (c.off) return `Call ${call} was called off: the user went back to an earlier part of the work. Nothing of it is taken. ${yours}`;
  if (c.state === "done") return `Call ${call} is over: [${givenOf(at(l, c).r, c.gave ?? 0)?.parcel ?? "?"}] was taken. Nothing more is to be done in it. ${yours}`;
  if (c.state !== "open") return `Call ${call} has not been made yet: it comes by itself. ${yours}`;
  if (g.cannot) {
    if (l.taking.has(c.id)) return CHECKED;
    trouble(l, c, "cannot", g.cannot, m);
    return "The one who leads the workflow is told. The call stays open: end your turn, the answer comes here.";
  }
  if (l.taking.has(c.id)) return CHECKED; // (one that comes beside it is told nothing the first one does not know)
  const p = at(l, c), q = squareOf(p.s, c.square)!, all = allOf(l, c);
  if (as(m) !== all[0]) return `Not taken. ${all[0]} hands over the common result of this call. Say what you think in its chat: workflow_say(call=${c.id}, text), with agree=true if you agree with what is going to be given.`;
  const quiet = silent(p.r, q, c, all);
  if (quiet.length) return `Not taken yet. In this call each of you first says what it sees itself. ${aloneWords(c, quiet, as(m))}`;
  const unknown = late(l, c, as(m)) || notAgreed(l, c) || notHeard(l, c); // nothing is given past what was just said
  if (unknown) return unknown;
  const { home } = l.tab, apart = only(l, c) ? apartDir(c) : undefined, x = apart ? parcelOf(p.s, g.parcel) : undefined;
  // (what it gives out of its folder apart is kept in the folder of the call: its words name it there)
  const gift = !apart ? g : { ...g, text: calledBy(g.text, apart, callDir(l, c)), files: givenBack(c, g.files, callDir(l, c), x && asked(p.s, p.r, x, c)?.was.files) };
  const why = await take(l, c, gift, { only: [...(apart ? [apart, callDir(l, c), ...c.apart!.files.map((f) => f.path)] : [home, ...dirsOf(l)]), ...drawnBy(m)], who: as(m), ...(apart ? { from: apart } : {}) });
  return why ? (why.startsWith("Not taken") ? why : `Not taken. ${why}`) : `Taken: [${g.parcel}].${l.unsaved ? UNSAVED : ""} End your turn now, without a summary.`;
}
/** A parcel of the user's square as they know it: by its button. */
const onButton = (s: FlowScheme, square: string, parcel: string) => s.arrows.find((a) => a.from === square && a.parcel === parcel && a.button)?.button ?? parcel;
/** The user has begun to answer at their square, or took all of it back: the time for the answer stands meanwhile, and begins anew then. */
export function answerBegun(id: string, call: number, begun: boolean) {
  const l = withCall(id, call), c = l && callIn(l.s, l.r, call);
  if (!l || !c || c.state !== "open" || !!c.term?.held === begun) return;
  const { wait, lead } = squareOfCall(l, c);
  if (lead && begun) { c.term = { ...c.term, held: true }; save(l); show(id); } // (they are there: from now on it waits for them alone)
  if (!wait) return;
  const { held: _was, ...term } = c.term ?? {};
  c.term = begun ? { ...term, held: true } : { ...term, from: Date.now() };
  save(l);
  show(id);
}
/** The user's answer at their square, by a button of the frame. */
export async function giveByPerson(id: string, call: number, g: FlowAnswer): Promise<string> {
  const l = withCall(id, call), c = l && callIn(l.s, l.r, call);
  if (!l || !c) return tr("flow.over");
  if (whoOf(l, c) !== "" || c.state === "done") return tr("flow.answered");
  const shown = await fromBoard(l.tab, [g.text ?? ""], path.join(l.dir, "chat")), why = typeof shown === "string" ? shown : await take(l, c, g, { along: shown });
  if (why) return why;
  const lost = await written(l);
  if (!lost) setTimeout(() => follow(l), FOLLOW_MS).unref?.();
  return lost;
}
/** What the user gave or said stays where they wrote it until it is on the disk. "" when it is, else that it never came there. */
async function written(l: Live): Promise<string> {
  while (l.unsaved && flows.get(l.tab.id)?.lives.includes(l)) await sleep(300);
  return l.unsaved ? tr("flow.notKept", { title: l.title }) : "";
}
/** The user has decided, nothing more waits for them in this run, but in another one: that one comes into view. One that has come to its end stays, its result is
 *  there to look at. */
function follow(l: Live) {
  const f = flows.get(l.tab.id);
  if (!f || f.at !== l.r.no || l.r.state !== "running" || waitsOf(l.s, l.r).length) return;
  const next = running(f).find((x) => waitsOf(x.s, x.r).length);
  if (next) flowShow(l.tab.id, next.r.no);
}
/** workflow_answer: the user's decision told in the chat (message: its number), or the leader's word to a participant that stands. */
export async function answerByAi(id: string, by: string, a: { call: number; message?: number; parcel: string; text: string; files: string[]; picked: number[]; without?: string[] }): Promise<string> {
  const its_ = withCall(id, a.call), word_ = tabState(id).msgs.find((x) => x.n === a.message && x.from === "user")?.text ?? "", shown = its_ ? await fromBoard(its_.tab, [a.text, word_], path.join(its_.dir, "chat")) : [];
  if (typeof shown === "string") return `Nothing was passed on. ${shown}`;
  const all = running(flows.get(id)), l = withCall(id, a.call), c = l && callIn(l.s, l.r, a.call);
  if (!all.length) return "No run is going on in this tab.";
  if (!l || !c || c.state === "done") return `Call ${a.call} ${c ? "is closed already" : "is not there"}. Open: ${all.flatMap((x) => allCalls(x).filter((y) => y.state === "open" && whoOf(x, y) !== EACH).map((y) => y.id)).join(", ") || "none"}.`;
  const who = whoOf(l, c), m = l.workers.get(seatIn(l, at(l, c), c.square, c.trouble?.who ?? doerOf(l, c)));
  if (who === EACH) return `Call ${c.id} goes through its things: answer the calls inside of it (workflow_state).`;
  if (a.without?.length) return goWithout(l, c, a.without, a.text.trim());
  if (who) {
    const byItself = who === CODE || who === EXPERT, word = a.text.trim(), moves = !!word && (!byItself || c.trouble?.k === "failed") && word === branchNow(l) && !!lostOf(l);
    if (moves) { l.place = { ...l.place, branch: word, commit: undefined }; log(`workflow [${id}]: run ${l.r.no} goes on in branch ${word}`); }
    const text = moves && !byItself ? `Go on in branch ${word}. ${placeWords(l)}` : word && shown.length ? `${word}\n  files that go with these words:\n${beside(shown)}` : word, ask = l.asks.get(c.id), till = m && heldTill(m);
    if (!text && !byItself) return "text is empty: say what the participant needs to go on.";
    if (byItself) {
      if (c.trouble?.k === "limit") return `All of that expert are at their limits until ${c.trouble.text}: call ${c.id} begins by itself then. Sooner only with another expert in its place: the user chooses it with "Replace" in the frame, for the next run.`;
      if (c.trouble?.k !== "failed") return `Call ${c.id} is ${who === EXPERT ? "with the expert" : "being worked out"}: nothing is to be said to it.`;
      c.trouble = undefined;
      step(l);
      return `Call ${c.id} is made again.`;
    }
    if (l.taking.has(c.id)) return `What ${who} gave in call ${c.id} is being checked right now: look again in a minute.`;
    if (c.state !== "open" || !m || !ask) {
      l.notes.set(c.id, text); // it goes along when the call is made
      if (c.trouble?.k === "most") {
        l.r.most = madeCalls(l) + MORE_CALLS;
        c.trouble = undefined;
        step(l);
        return `The run may make ${MORE_CALLS} more calls; call ${c.id} is made.`;
      }
      if (c.trouble?.k !== "failed") return `Call ${c.id} waits for its turn; ${who} gets your words with it.`;
      c.trouble = undefined;
      step(l);
      return `Call ${c.id} is made again, ${who} gets your words with it.`;
    }
    if (c.trouble?.k === "limit" || till) {
      ask.more = [ask.more, text].filter(Boolean).join("\n");
      tells(c, [text]);
      if (till) held(l, c, m, till);
      return `${who} is at its usage limit until ${c.trouble?.text ?? "it renews"}: it gets your words then and goes on with call ${c.id}.`;
    }
    c.trouble = undefined;
    ask.nudged = ask.restarted = ask.anew = undefined;
    answered(l, c, m, ask, text);
    show(id);
    return `${who} got your words and goes on with call ${c.id}.`;
  }
  const said = tabState(id).msgs.find((x) => x.n === a.message);
  if (!said || said.from !== "user") return "Not answered: this square is the user's. message is the number of the user's own chat message with their decision; without one ask them, or leave it to the buttons in the Workflow frame.";
  if (said.at < (c.askedAt ?? 0)) return `Not answered: the user wrote #${said.n} before this square began to wait, so it is not about what lies there now. Ask them.`;
  const not = far(l.tab, a.files, dirsOf(l));
  if (not) return `Not taken. ${not}`;
  const p = at(l, c), pick = pickFrom(p.s, p.r, c, parcelOf(p.s, a.parcel) ?? { name: "", content: {}, at: { line: 0, col: 0 } });
  const { text, files, pick: picks } = parcelOf(p.s, a.parcel)?.content ?? {}, alone = !!text && !files && !picks; // (a parcel of words alone: files go along with them)
  const what = a.picked.length && pick ? `: ${a.picked.join(", ")}` : "";
  const { message: _, without: _w, call: _c, ...its } = a, own = { ...its, by: fullName(memberOf(id, by)!), quote: said.text.trim() };
  const why = await take(l, c, alone ? { ...own, files: [], along: a.files.map((x) => ({ path: x })) } : own, { along: shown, taken: () => postToChat(id, "focus", tr("flow.byWords", { name: calledIn(l), msg: said.n, parcel: onButton(at(l, c).s, c.square, a.parcel) }) + what, { quiet: true, knows: by }) });
  if (why) return `Not taken. ${why}`;
  return `Taken as the user's answer: [${a.parcel}]${what}.${l.unsaved ? UNSAVED : ""}`;
}

// ---- back to an earlier part of the work, and the choice of the one who leads ----

/** A call was called off: those at it stop, what runs for it ends, what it asked is dropped. One that stands at a question of its program does not hear a stop: it is switched off, the next call starts it again. */
function ceased(l: Live, c: FlowCall, cast: Member[]) {
  for (const m of cast) { m.inbox = []; if (asksPerson(m)) stopMember(m); else if (isBusy(m)) autoStop(m); }
  for (const y of c.advice ?? []) if (y.state === "asked" || (y.by && y.state === "answered")) dropFlowAsk(l.tab, y.no, tr("expertWhy.callOver"));
  l.ends.get(c.id)?.();
  for (const x of [l.ends, l.asks, l.notes, l.unheard]) x.delete(c.id);
}
/** Everything from a part of the work on is made once more. "" or why not. */
function returned(l: Live, to: string, o: Parameters<typeof goBack>[3]): string {
  const cast = new Map(allCalls(l).filter((c) => c.state === "open").map((c) => [c.id, castNow(l, c)])), x = goBack(l.s, l.r, to, o);
  if (typeof x === "string") return x;
  for (const c of x.off) ceased(l, c, cast.get(c.id) ?? []);
  if (o?.forget) { // who works there begins with a clean memory
    const on = new Set(x.squares), ais = new Set([...l.s.squares, ...(l.s.watchers ?? [])].filter((q) => on.has(q.id)).flatMap((q) => [...castOf(q).map((n) => aiAt(l.s, q, n)), ...(q.each?.scheme.squares ?? []).flatMap((y) => castOf(y).map((n) => aiAt(l.s, q, n, q.each!.scheme)))]));
    for (const [, m] of l.workers) if (ais.has(m.worker!.ai) && !openOf(l, m)) { stopMember(m); m.session = undefined; forgets(l, m); }
    for (const seat of Object.keys(l.talks ?? {})) if (ais.has(aiOfSeat(l.s, seat)) && !(l.workers.get(seat) && openOf(l, l.workers.get(seat)!))) delete l.talks![seat]; // (those of before Focus was closed: not all of them sit here again)
    for (const q of l.s.squares) if (on.has(q.id)) {
      const inside = l.r.gone!.calls.filter((c) => c.square === q.id).flatMap((c) => c.subs ?? []).flatMap((y) => q.each!.scheme.squares.filter((z) => z.expert).map((z) => `${q.id} ${z.id} # ${y.key}`));
      for (const seat of new Set([...(q.expert ? [` ${q.id}`] : []), ...inside])) releaseFlow(l.tab.id, l.r.no, tr("expertWhy.callOver"), askerKey(l, seat));
    }
  }
  log(`workflow [${l.tab.id}]: run ${l.r.no} goes back to "${to}"${o?.forget ? ", what came after is forgotten" : ""}: ${x.off.length} call(s) off`);
  numbered(l.s, l.r);
  save(l);
  if (l.unsaved) l.behind = true; else step(l);
  show(l.tab.id);
  return "";
}
/** How a part of the work is called. */
const partName = (l: Live, to: string) => (l.s.stages?.some((x) => x.name === to) ? to : squareOf(l.s, to)?.what ?? to);
/** The user goes back in a run, or leaves it to the one who leads to find where to. "" when it is done. */
export async function returnByPerson(id: string, a: FlowReturn): Promise<string> {
  const l = running(flows.get(id)).find((x) => x.r.no === a.run);
  if (!l) return tr("flow.over");
  const why = await bringing(l, async () => {
    const has = await brought(l, a.text, a.files);
    if (typeof has === "string") return has;
    if (l.r.state !== "running") return tr("flow.over");
    const some = !!has.text || !!has.files.length;
    if (a.seek) {
      if (!some) return tr("flow.seekNothing");
      const word = noted(l.s, l.r, { by: "", text: has.text, ...(has.files.length ? { files: has.files } : {}) });
      l.r.seeks = { at: Date.now(), word };
      save(l);
      tell(l, "flow.seek", { text: [has.text, ...has.files.map((f) => f.path)].join("\n"), run: l.r.no, parts: partNames(l.s, l.r) }, { chat: true });
      show(id);
      return "";
    }
    if (!passedIn(l.s, l.r).some((p) => p.to === a.to)) return tr("flow.backNone", { part: partName(l, a.to) });
    const word = some ? noted(l.s, l.r, { by: "", text: has.text, ...(has.files.length ? { files: has.files } : {}), stage: partName(l, a.to) }) : undefined;
    const no = returned(l, a.to, { must: a.must, words: a.words, word, forget: a.forget });
    if (!no) tell(l, a.forget ? "flow.wentBackClean" : "flow.wentBack", { part: partName(l, a.to) }, { quiet: true, chat: true });
    return no;
  });
  const lost = why || await written(l);
  if (!lost) await dropMade(a.files);
  return lost;
}
/** workflow_back: the one who leads goes back at the user's word - a message of theirs in the chat, or when they left it to it to find the place. */
export async function returnByAi(id: string, by: string, a: { run?: number; to: string; message?: number; text: string; must: number[]; forget: boolean }): Promise<string> {
  const all = running(flows.get(id)), l = a.run ? all.find((x) => x.r.no === a.run) : all.length === 1 ? all[0] : undefined, m = memberOf(id, by)!;
  if (!l) return all.length ? `Which run? There are ${listed(all)}.` : "No run is going on in this tab.";
  const said = tabState(id).msgs.find((x) => x.n === a.message && x.from === "user"), seeks = l.r.seeks, asked_ = seeks && l.r.notes?.find((n) => n.word === seeks.word);
  if (!said && !asked_) return "Not done: only the user sends the work back. message is the number of their chat message that says so; if nothing like it was said, tell them in the chat what you would do and wait for their word.";
  if (said && said.at < l.r.at) return `Not done: the user wrote #${said.n} before run ${l.r.no} began, so it is not about its work. Ask them.`;
  if (said && l.r.backs?.some((x) => x.msg === said.n)) return `Not done: the work has gone back by #${said.n} already. Once more only by a new word of the user.`;
  const parts = passedIn(l.s, l.r), part = parts.find((p) => [p.to, p.name, p.no].some((y) => y.toLowerCase() === a.to.toLowerCase()));
  if (!part) return `There is no part "${a.to}" behind the work. The parts one may go back to: ${partNames(l.s, l.r)}.`;
  const points = parts.flatMap((p) => p.points.map((x) => x.id)), no = a.must.filter((x) => !points.includes(x));
  if (no.length) return `There is no open remark ${no.join(", ")} of those who look on. There are: ${points.join(", ") || "none"}.`;
  const shown = await fromBoard(l.tab, [a.text, said?.text ?? ""], path.join(l.dir, "chat"));
  if (typeof shown === "string") return `Not done. ${shown}`;
  if (l.r.state !== "running") return "Not done: the run is over.";
  const beside_ = [...(!said && asked_?.files ? asked_.files : []), ...shown], word = noted(l.s, l.r, { by: fullName(m), text: a.text, quote: said?.text.trim() ?? asked_!.text, ...(beside_.length ? { files: beside_ } : {}), stage: partName(l, part.to) });
  const why = returned(l, part.to, { must: a.must, words: part.words.map((w) => w.no), word, msg: said?.n, forget: a.forget });
  if (why) return `Not done. ${why}`;
  tell(l, a.forget ? "flow.wentBackClean" : "flow.wentBack", { part: partName(l, part.to) }, { quiet: true, chat: true });
  return `The work goes back to "${part.to}": from there on everything is made once more.${a.forget ? " What was made and said there since is forgotten for all who work at it." : ""}${l.unsaved ? UNSAVED : ""}`;
}
/** workflow_suggest: what the one who leads would answer at the user's square. */
export function suggestByAi(id: string, by: string, a: { call: number; parcel: string; text: string; picked: number[] }): string {
  const l = withCall(id, a.call), c = l && callIn(l.s, l.r, a.call);
  if (!l || !c || c.state !== "open") return `Call ${a.call} is not open: the user has answered, or it is over. Nothing more is to be done.`;
  const q = squareOfCall(l, c), p = at(l, c);
  if (q.who || !q.lead) return "No opinion is asked for there. The user decides at their square; what they tell you in the chat you pass on with workflow_answer.";
  const why = refusal(p.s, p.r, c, { parcel: a.parcel, text: a.text, files: [], picked: a.picked });
  if (why) return `Not kept. ${why}`;
  c.opinion = { parcel: a.parcel, text: a.text, ...(a.picked.length ? { picked: a.picked } : {}), by: fullName(memberOf(id, by)!), kind: memberOf(id, by)!.kind, at: Date.now() };
  save(l);
  show(id);
  return c.term?.held ? "Kept. The user is at the square: your opinion stands beside it, they decide." : `Kept. The user sees it at their square; if nobody touches it, it goes in their place in ${Math.round(q.lead.ms / 1000)} seconds. End your turn.`;
}

/** The whole call, for one that is switched off and has no conversation to go on with. */
const afresh = (l: Live, c: FlowCall, m: Member, a: Ask) => (!m.pty && conversationAt(m) === undefined ? wordsOf(l, c, m, a) : undefined);
/** The word of the one who leads to a participant that stands; one that has no conversation any more gets the whole call with it. */
function answered(l: Live, c: FlowCall, m: Member, a: Ask, text: string) {
  tells(c, [text]);
  resettle(l, m);
  write(l, c, m, answerWords(c, only(l, c) ? named(l, c, text) : text, afresh(l, c, m, a)));
  m.worker!.rested = undefined;
  startMember(m, true);
}
/** A team goes on without some of its own: they cannot work now, or say nothing. What the others said first is opened to them. */
function goWithout(l: Live, c: FlowCall, names: string[], text: string): string {
  const all = allOf(l, c), out = all.filter((n) => names.some((x) => [n, shownAs(l, n)].some((y) => y.toLowerCase() === x.toLowerCase()))), rest = all.filter((n) => !out.includes(n)), p = at(l, c);
  if (all.length < 2 || !out.length || !rest.length) return all.length < 2 ? `Call ${c.id} is not done by a team.` : `without: some of ${all.join(", ")}, not all of them.`;
  if (l.taking.has(c.id) || (c.state !== "open" && l.asks.has(c.id))) return `Something goes on in call ${c.id} right now: look again in a minute.`;
  for (const m of castNow(l, c)) if (out.includes(as(m))) { m.inbox = []; if (isBusy(m)) autoStop(m); }
  c.without = [...(c.without ?? []), ...out];
  const a = l.asks.get(c.id), quiet = silent(p.r, squareOf(p.s, c.square)!, c, rest), gone = out.join(", "), done = `Call ${c.id} goes on without ${gone}: ${rest.join(", ")}.`;
  if (!quiet.length) unseal(p.r, c.square, c.id);
  c.trouble = undefined;
  l.unheard.delete(c.id);
  if (!a) { if (text) l.notes.set(c.id, text); step(l); return done; } // it was not called yet
  a.nudged = a.restarted = a.anew = a.until = undefined;
  const words = [`${gone} cannot take part, go on without them; ${rest[0]} hands over the result${out.includes(all[0]) ? ` now, and writes its files: look first at what ${gone} left in the folder of the call` : ""}.`, text].filter(Boolean).join("\n");
  for (const m of castNow(l, c)) {
    if (quiet.length && !quiet.includes(as(m))) continue; // it has spoken, the others have not: it waits on
    const till = heldTill(m), news = shown(l, c, unheard(p.r, c.square, as(m)));
    if (till) { held(l, c, m, till); a.more = words; continue; }
    hear(p.r, c.square, as(m));
    answered(l, c, m, a, [words, ...(news.length ? [`What was said in the chat of the call:\n${sayLines(news)}`] : [])].join("\n"));
  }
  spread(l);
  return done;
}

/** The work left the block: the AIs' programs end, what they wrote stays on view. */
function finish(l: Live) {
  over(l, true);
  const last = l.r.givens.at(-1)!;
  tell(l, "flow.done", { no: l.r.no }, { chat: true, images: last.files.filter((f) => f.kind === "image").slice(0, 6).map((f) => f.path) });
}
function over(l: Live, end: boolean) {
  clearInterval(l.timer);
  clearTimeout(l.soon);
  l.scheme.end();
  for (const p of l.procs) if (p.pid) killAll(p.pid, () => undefined);
  l.off.abort();
  for (const m of l.workers.values()) { m.inbox = []; if (end) stopMember(m); m.gone = true; toolsOver(l.tab.id, m.id); } // (nothing starts it again)
  if (ended(l)) releaseFlow(l.tab.id, l.r.no, tr("expertWhy.runOver"));
  log(`workflow [${l.tab.id}]: run ${l.r.no} is ${l.r.state}`);
  save(l);
  if (l.unsaved) l.timer = setInterval(() => { save(l); if (!l.unsaved) clearInterval(l.timer); }, LOOK_MS);
  if (l.r.state === "done") tidyUp(l);
  if (ended(l)) clearLast(l);
  if (end) for (const x of (flows.get(l.tab.id)?.lives ?? []).filter(ended).sort((a, b) => (b.r.endAt ?? 0) - (a.r.endAt ?? 0)).slice(WITH_CONSOLES)) if (x.workers.size) forget(x);
  show(l.tab.id);
}
/** by: the AI that stops it; none: the user, by the button. no: which one, when there are several. */
export function stopRun(id: string, by?: string, no?: number): string {
  const all = flows.get(id)?.lives.filter((x) => !ended(x)) ?? [], l = no === undefined ? all[all.length === 1 ? 0 : -1] : all.find((x) => x.r.no === no);
  if (!l) return all.length ? `Which run? There are ${listed(all)}. Give its number, one call for each.` : "No run is going on in this tab.";
  const m = by ? memberOf(id, by) : undefined;
  stop(l.r, m ? `by ${fullName(m)}` : "by the user");
  l.sleeps = l.behind = undefined; // (what was given last leads nowhere any more)
  over(l, true);
  tell(l, "flow.stopped", { no: l.r.no }, { quiet: !!m && m === leader(l) });
  return `Run ${l.r.no} is stopped. Its files stay in ${path.relative(l.tab.home, l.dir).replace(/\\/g, "/")}.`;
}
/** An AI takes runs that are over off the view, at the user's word. What became of each, in words. */
export function closeRuns(id: string, runs: number[]): string {
  const f = flows.get(id), said = (l: Live) => `run ${l.r.no}, "${l.title}"`;
  if (!f) return "No workflow is open in this tab.";
  if (!runs.length) return `Name the runs. On view: ${f.lives.map((l) => `${said(l)}: ${l.r.state}`).join("; ") || "none"}.`;
  const all = [...new Set(runs)].map((no) => ({ no, l: f.lives.find((x) => x.r.no === no) })), gone = all.flatMap(({ l }) => (l && ended(l) ? [l] : []));
  const on = all.flatMap(({ l }) => (l && !ended(l) ? [l] : [])), none = all.flatMap(({ no, l }) => (l ? [] : [no]));
  for (const l of gone) flowClose(id, l.r.no);
  const stays = gone.filter((l) => f.lives.includes(l)), off = gone.filter((l) => !stays.includes(l));
  return [off.length ? `Off the view: ${off.map(said).join("; ")}. Their files stay in workflow/runs.` : "", stays.length ? `Still on view: ${stays.map(said).join("; ")}: what was given last is not written to the disk yet, Focus goes on trying.` : "", on.length ? `Not over yet, so left as they are: ${on.map(said).join("; ")}. workflow_stop(run) ends one first, if the user wants that.` : "",
    none.length ? `Not on view: ${none.join(", ")}.` : ""].filter(Boolean).join(" ");
}
/** The tab closes, its AIs are stopped there. atQuit: Focus closes with it, what was at work goes on by itself once Focus is open again. again: asks the user, when the last word of a run cannot be written, whether to try once more. */
export function flowClosed(id: string, atQuit = false, again: (title: string) => boolean = () => false) {
  const f = flows.get(id);
  if (!f) return;
  const work = atWork(f);
  for (const l of f.lives) if (l.unsaved && !work.includes(l)) { if (l.behind) over(l, false); else save(l); } // (what came to its end and could not be written yet)
  for (const l of work) { cut(l.r); l.sleeps = atQuit || undefined; l.woke = undefined; over(l, false); }
  for (const l of f.lives) { while (l.unsaved && again(l.title)) save(l); clearInterval(l.timer); }
  if (tabState(id).flowAt !== f.at) { tabState(id).flowAt = f.at; saveTabState(id); }
  closeWatch(f);
  answerStrange(id, false);
  flows.delete(id);
  openings.delete(id);
  inHands.delete(id);
}

/** The open scheme and its runs on view, for the AIs' tools. */
export const flowNow = (id: string) => { const f = flows.get(id); return f && { name: f.name, lives: f.lives }; };
