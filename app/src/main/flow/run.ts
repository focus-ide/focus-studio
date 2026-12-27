// The workflows of the tabs: the scheme that is open in each, its run, the participants at work. The rules of the course are in
// engine.ts; here the AIs are started and called, their limits and failures are seen to, the parcels are kept in the tab's folder.
import type { ChildProcess } from "child_process";
import { createHash } from "crypto";
import * as fs from "fs";
import * as path from "path";
import type { FlowAi, FlowAnswer, FlowCall, FlowFile, FlowGiven, FlowPut, FlowRights, FlowRun, FlowScheme, FlowShot, FlowSquare } from "../../flowTypes";
import { postToChat } from "../chat/chatMessages";
import { saveTabState, tabState } from "../chat/chatState";
import { win } from "../core/appState";
import { log } from "../core/log";
import { lookAtClock, onWake } from "../core/asleep";
import { commonBinDirs, findExecutable, killAll } from "../core/processes";
import { newest, writeSafe } from "../core/safeFile";
import { loadSettings, saveSettings } from "../core/settings";
import { tr, uiLang } from "../core/strings";
import { memberMark } from "../members/agentRules";
import { autoStop, autoWhen, autoWindows, overSoft, pauseLines } from "../members/autopause";
import { findCodex } from "../members/codexProgram";
import { findGemini } from "../members/geminiProgram";
import { pickFor, startMember, stopMember } from "../members/memberLifecycle";
import { asksPerson, helpersOf, isBusy } from "../members/memberState";
import { codexHome } from "../members/subscriptions";
import { flush, memberSend } from "../members/terminalInput";
import type { AiPick, MemberKind } from "../../tabTypes";
import { fullName, type Member, memberInfo, memberOf, newMember, presentIn, type Tab, tabs } from "../tabs/tabs";
import { begin, castOf, cut, give, givenOf, type Gift, goOn, made, parcelOf, pass, pickFrom, refusal, roundOf, squareOf, stop, toAsk, wrongIn } from "./engine";
import { filled, runCommand, sealOf, told, usesFolder } from "./command";
import { callIn, feed, gathered, openEach, partOf, partsOf } from "./each";
import { drop, keep, keepAlong, kindOf, lookOver } from "./files";
import { allSquares, CODE, EACH } from "./graph";
import { joined } from "./join";
import { findFlow, folderOf, freeze, isDir, melt, mended, putTypes, shownFile, tabRoot } from "./places";
import { openScheme, type Scheme } from "./scheme";
import { against, chatOf, hear, left, say, saysOf, unheard, wakes } from "./talk";
import { faultLine } from "./words";
import { answerWords, callWords, chatWords, goOnWords, nudgeWords, sayLines, silentWords, workerRules } from "./workerWords";

/** A run under way, or the last one, still on view. */
interface Live {
  tab: Tab; name: string; dir: string; scheme: Scheme; s: FlowScheme; r: FlowRun;
  /** The AI of the chat that started it: it leads, and is told of what happens. */
  by: string;
  workers: Map<string, Member>;
  asks: Map<number, Ask>;
  /** Calls in which something is being taken; what the one who leads added to a call; calls whose trouble it could not hear of. */
  taking: Set<number>; notes: Map<number, string>; unheard: Set<number>;
  unsaved?: true;
  /** The conversations its participants had before Focus was closed: a run that goes on takes them up. */
  talks?: Record<string, { session?: string; sub?: string }>;
  /** Programs that run for its squares of code. */
  procs: Set<ChildProcess>;
  /** What the scheme brings along, as it was when the run began: a copy in the run's folder, its files with a print of each. */
  folder?: Record<string, string>;
  timer?: NodeJS.Timeout; soon?: NodeJS.Timeout;
}
// a call belongs to the scheme itself or to one thing of a "for each"
const at = (l: Live, c: FlowCall) => partOf(l.s, l.r, c);
const squareOfCall = (l: Live, c: FlowCall): FlowSquare => squareOf(at(l, c).s, c.square)!;
const whoOf = (l: Live, c: FlowCall) => squareOfCall(l, c).who;
/** Which AI does it: one of the copies of its participant, when there are several; of a team the one who gives. */
const doerOf = (l: Live, c: FlowCall) => c.by ?? whoOf(l, c);
/** All the AIs that do it, that one first. */
const allOf = (l: Live, c: FlowCall): string[] => { const p = at(l, c); return castOf(squareOf(p.s, c.square)!).map((who, i) => (i ? p.sub?.by?.[who] ?? who : c.by ?? who)); };
const allCalls = (l: Live) => partsOf(l.s, l.r).flatMap((p) => p.r.calls);
const isAi = (who: string) => !!who && who !== CODE && who !== EACH;
/** The calls to make now, of all that goes on: an AI does one at a time, a thing stays with the copy that began it. */
function todo(l: Live): FlowCall[] {
  const taken = new Set(allCalls(l).filter((c) => c.state === "open").flatMap((c) => allOf(l, c))), out: FlowCall[] = [];
  for (const p of partsOf(l.s, l.r)) for (const c of toAsk(p.s, p.r)) {
    const cast = castOf(squareOf(p.s, c.square)!), now = cast.map((who) => {
      const n = l.s.ais.find((a) => a.name === who)?.copies ?? 1, all = Array.from({ length: p.sub ? n : 1 }, (_x, i) => (i ? `${who} ${i + 1}` : who));
      return p.sub?.by?.[who] ?? all.find((x) => !taken.has(x) && !l.r.calls.some((y) => y.subs?.some((z) => z.run?.state === "running" && z !== p.sub && z.by?.[who] === x))) ?? all.find((x) => !taken.has(x)) ?? all[0];
    });
    if (now.length) c.by = now[0];
    if (now.some((x) => taken.has(x))) continue;
    for (const [i, x] of now.entries()) { taken.add(x); if (p.sub && !p.sub.by?.[cast[i]]) p.sub.by = { ...p.sub.by, [cast[i]]: x }; }
    out.push(c);
  }
  return out;
}
/** What was done about a call: note, refs - what the scheme's code added to it; nudged - its participant was told that its turn ended
 *  with nothing given; restarted - whose programs were started again; until - its program itself said that the limit is used up, no look
 *  before then; more - words that wait for that. */
interface Ask { note?: string; refs?: string[]; nudged?: true; restarted?: string[]; until?: number; more?: string }
/** A start that waits for the user's word about what the AIs may do without a question and which programs run. call: not a start but a
 *  call of the run under way, whose script is not the one they agreed to any more. */
interface Wish { no: number; by: string; input: { text: string; files: string[] }; most?: number; rights: FlowRights[]; call?: number }
interface Flow { wish?: Wish; name: string; file: string; draft: Scheme; good?: FlowScheme; live?: Live; watch?: fs.FSWatcher; again?: NodeJS.Timeout }

const flows = new Map<string, Flow>();
let wishes = 0;
const LOOK_MS = 2000;
/** So long nothing moves: a call typed in whose turn never showed is looked at as ended, a program that does not come up as failed, a
 *  turn that goes on after its parcel was taken is stopped. */
const LOST_MS = 150_000;
/** Silence before this moment is not counted: the computer slept. */
let wokeAt = 0;
onWake(() => { wokeAt = Date.now(); });

/** Where the scheme lies now; one that is nowhere is expected in the tab's folder. */
const fileOf = (t: Tab, name: string) => findFlow(t.home, name)?.file ?? path.join(tabRoot(t.home), `${name}.ts`);
const runsDir = (t: Tab) => path.join(tabRoot(t.home), "runs");

// ---- what the window shows ----

const running = (f?: Flow) => (f?.live?.r.state === "running" ? f.live : undefined);
export function flowShot(id: string): FlowShot | undefined {
  const t = tabs.get(id), f = flows.get(id);
  if (!t || !f) return undefined;
  const l = f.live, on = running(f) ?? (l?.r.state === "cut" ? l : undefined), same = !!l && l.scheme.source === f.draft.source, scheme = on?.s ?? f.draft.scheme ?? f.good;
  const account = (a: FlowAi): AiPick => { const { kind, sub } = (on || same ? l?.workers.get(a.name) : undefined) ?? pickFor(a.kind, id, on?.by); return { kind, sub }; };
  return {
    name: on?.name ?? f.name, file: shownFile(t.home, on?.scheme.file ?? f.file), scheme, faults: on && same ? [] : f.draft.faults,
    accounts: Object.fromEntries((scheme?.ais ?? []).map((a) => [a.name, account(a)])), ...(f.wish ? { consent: { no: f.wish.no, rights: f.wish.rights } } : {}),
    ...(l && (on || same) ? { run: l.r } : {}), ...(on && !same ? { changed: true as const } : {}),
    workers: l ? Object.fromEntries([...l.workers].map(([name, m]) => { const { gone: _over, ...info } = memberInfo(m); return [name, info]; })) : {},
  };
}
/** front: the frame comes to the front (an AI opened the scheme or started a run). */
function show(id: string, front = false) { win?.webContents.send("flow", id, flowShot(id), front); }

/** The run as it is kept in its folder: paths from the tab's folder, which may be moved. */
function save(l: Live) {
  const talks = { ...l.talks, ...Object.fromEntries([...l.workers].map(([name, m]) => [name, { session: m.session, sub: m.sub }])) };
  const home = l.tab.home, data = { name: l.name, by: l.by, source: l.scheme.source, scheme: l.s, run: l.r, talks, asks: [...l.asks].map(([no, { note, refs }]) => [no, { note, refs }]), notes: [...l.notes], ...(l.folder ? { folder: l.folder } : {}) };
  try { writeSafe(path.join(l.dir, "run.json"), JSON.stringify(data, (k, v) => (k === "path" && typeof v === "string" ? path.relative(home, v) : v), 1)); l.unsaved = undefined; }
  catch (e) {
    log(`workflow [${l.tab.id}]: the run is not saved: ${e}`);
    if (!l.unsaved) { l.unsaved = true; tell(l, "flow.notSaved", { why: e instanceof Error ? e.message : String(e) }, { quiet: true, chat: true }); }
  }
}
/** The last run of a scheme, from its folder: its results are there to see after Focus was closed. */
function lastRun(t: Tab, name: string, scheme: Scheme): Live | undefined {
  for (const no of runNumbers(t).reverse()) try {
    const dir = path.join(runsDir(t), String(no)), d = JSON.parse(fs.readFileSync(newest(path.join(dir, "run.json")), "utf8"), (k, v) => (k === "path" && typeof v === "string" ? path.resolve(t.home, v) : v));
    if (d.name !== name) continue;
    const r = d.run as FlowRun;
    cut(r); // (Focus ended without a word)
    return { tab: t, name, dir, scheme: { ...scheme, source: String(d.source), code: async () => ({}), end: () => undefined }, s: d.scheme, r, by: String(d.by ?? ""), ...idle(),
      asks: new Map(d.asks ?? []), notes: new Map(d.notes ?? []), talks: d.talks ?? {}, ...(d.folder ? { folder: d.folder } : {}) };
  } catch { /* not a run's folder, or cut */ }
  return undefined;
}
/** The last run of a scheme that came to its end. */
function finished(t: Tab, name: string): FlowRun | undefined {
  for (const no of runNumbers(t).reverse().slice(0, 40)) try {
    const d = JSON.parse(fs.readFileSync(path.join(runsDir(t), String(no), "run.json"), "utf8"), (k, v) => (k === "path" && typeof v === "string" ? path.resolve(t.home, v) : v));
    if (d.name === name && d.run.state === "done") return d.run;
  } catch { /* not a run's folder */ }
  return undefined;
}
/** What the earlier runs of a scheme came to, for the one who is to say what the next will cost. */
export function pastRuns(t: Tab, name: string): string {
  const all = runNumbers(t).slice(-40).flatMap((no) => { try { const d = JSON.parse(fs.readFileSync(path.join(runsDir(t), String(no), "run.json"), "utf8")); return d.name === name && d.run.state === "done" ? [{ s: d.scheme as FlowScheme, r: d.run as FlowRun }] : []; } catch { return []; } });
  if (!all.length) return "";
  const calls = all.map(({ s, r }) => partsOf(s, r).reduce((n, p) => n + p.r.calls.reduce((k, c) => k + (squareOf(p.s, c.square) ? castOf(squareOf(p.s, c.square)!).length : 0), 0), 0)), mins = all.map(({ r }) => Math.max(1, Math.round(((r.endAt ?? r.at) - r.at) / 60_000)));
  const span = (l: number[]) => (Math.min(...l) === Math.max(...l) ? `${l[0]}` : `${Math.min(...l)} to ${Math.max(...l)}`);
  return `Finished runs of it in this tab: ${all.length}; calls of its AIs: ${span(calls)}; minutes, the user's answers included: ${span(mins)}.`;
}
const idle = () => ({ workers: new Map<string, Member>(), asks: new Map<number, Ask>(), taking: new Set<number>(), notes: new Map<number, string>(), unheard: new Set<number>(), procs: new Set<ChildProcess>() });
const runNumbers = (t: Tab): number[] => {
  try { return fs.readdirSync(runsDir(t)).filter((n) => /^\d+$/.test(n)).map(Number).sort((a, b) => a - b); } catch { return []; }
};

// ---- a scheme is open ----

/** Each tab's last opening, and how many are under way: a file that takes long to build does not come over what was opened after it. */
const openings = new Map<string, { last: number; now: number }>();

/** Builds the scheme's file and shows it. While a run goes on the frame stays with it: another scheme is built and told of only.
 *  stay: its process stays, for the run that begins with this very build. */
export async function openFlow(t: Tab, name: string, front = true, stay = false): Promise<Scheme> {
  const id = t.id, all = openings.get(id) ?? { last: 0, now: 0 }, no = ++all.last;
  openings.set(id, all);
  all.now++;
  const draft = await openScheme(t.home, fileOf(t, name)).finally(() => { all.now--; });
  if (!stay) draft.end();
  if (tabs.get(id) !== t || all.last !== no) return draft;
  const on = running(flows.get(id));
  if (!on || on.name === name) adopt(t, name, draft, front);
  return draft;
}
/** A scheme becomes the one that is open in the tab. */
function adopt(t: Tab, name: string, draft: Scheme, front: boolean): Flow {
  const id = t.id, file = draft.file, was = flows.get(id);
  const same = was?.name === name ? was : undefined;
  if (was && !same) closeWatch(was);
  const f: Flow = same ?? { name, file, draft, live: undefined };
  if (f.file !== file) { closeWatch(f); f.file = file; } // now another folder has it
  f.draft = draft;
  f.good = draft.scheme ?? f.good;
  f.live ??= lastRun(t, name, draft);
  flows.set(id, f);
  if (path.dirname(file) === tabRoot(t.home)) putTypes(tabRoot(t.home));
  watch(t, f);
  if (tabState(id).flow !== name) { tabState(id).flow = name; saveTabState(id); }
  show(id, front);
  return f;
}
function closeWatch(f: Flow) { f.watch?.close(); f.watch = undefined; clearTimeout(f.again); }
/** An edit of the open scheme shows by itself. */
function watch(t: Tab, f: Flow) {
  if (f.watch) return;
  try {
    f.watch = fs.watch(path.dirname(f.file), (_e, file) => {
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
  if (t && name && !flows.has(id) && findFlow(t.home, name)) await openFlow(t, name, false);
  return flowShot(id);
}

// ---- a run ----

const program = { claude: () => findExecutable("claude", commonBinDirs), codex: findCodex, gemini: findGemini };
export const installed = (): MemberKind[] => (["claude", "codex", "gemini"] as const).filter((k) => !!program[k]());

/** Where a square of code runs its program. */
const cwdOf = (t: Tab, q: FlowSquare, dir: string) => (q.code!.in === "call" ? dir : q.code!.in === "tab" ? t.home : t.project || t.home);
/** The copy of the scheme's own folder a run works with; one that has none, or began before there were copies: beside its file. */
const frozen = (dir: string) => path.join(dir, "folder");
const ownFolder = (l: Live) => (l.folder ? frozen(l.dir) : folderOf(l.scheme.file));
/** What the user is asked about: the rights of its AIs, and every program that runs, those for the things of a "for each" too. Where the scheme's folder
 *  lies is not said ({folder} stays): another run of the same scheme does not ask anew. */
const rightsOf = (t: Tab, s: FlowScheme, folder: string): FlowRights[] => [...s.ais.flatMap((a) => (a.allow ? [{ who: a.name, kind: a.kind, what: a.allow }] : [])),
  ...allSquares(s).flatMap((q) => (q.code?.argv ? [{ who: q.what, kind: CODE as "code", what: [q.code.argv.join(" ")], seal: sealOf(q.code, cwdOf(t, q, ""), folder) }] : []))];
/** What the user agreed to: this scheme's list as it is. Another name or another list is asked about anew. */
const consentKey = (name: string, rights: FlowRights[]) => createHash("sha1").update(JSON.stringify([name, rights])).digest("hex");
const agreed = (name: string, rights: FlowRights[]) => !rights.length || !!loadSettings().flowConsents?.includes(consentKey(name, rights));
/** The user's word about what the AIs may do without a question. no: the request they saw; another one that came meanwhile is not answered by it. */
export async function flowConsent(id: string, yes: boolean, no: number) {
  const t = tabs.get(id), f = flows.get(id), w = f?.wish;
  if (!t || !f || !w || w.no !== no) return;
  f.wish = undefined;
  const say = (key: string, why?: string) => { const to = memberOf(id, w.by) ?? presentIn(t)[0]; postToChat(id, "focus", tr(key, { name: f.name, why: why ?? "" }), { onScheme: why === undefined, ...(to ? { to: [to.id] } : { quiet: true }) }); };
  if (w.call !== undefined) {
    const l = running(f), c = l && callIn(l.s, l.r, w.call);
    if (yes) saveSettings({ flowConsents: [...(loadSettings().flowConsents ?? []), consentKey(f.name, w.rights)].slice(-200) });
    if (yes && l && c?.trouble) { c.trouble = undefined; step(l); }
  } else if (yes) {
    saveSettings({ flowConsents: [...(loadSettings().flowConsents ?? []), consentKey(f.name, w.rights)].slice(-200) });
    const l = await startRun(t, f.name, w.by, w.input, w.most);
    if (typeof l === "string") say("flow.notBegun", l); else say("flow.begun");
  } else say("flow.refused");
  show(id);
}

/** The work begins. most: so many calls of the AIs at most. A string: why it does not. */
export async function startRun(t: Tab, name: string, by: string, input: { text: string; files: string[] }, most?: number): Promise<Live | string> {
  const busy = running(flows.get(t.id));
  if (busy) return `Run ${busy.r.no} of "${busy.name}" is going on in this tab, led by ${nameOf(busy)}: one at a time. workflow_state shows where it is.`;
  if (starting.has(t.id)) return "Another run is just being started in this tab.";
  starting.add(t.id);
  let scheme: Scheme | undefined, dir = "", l: Live | undefined;
  try {
    scheme = await openFlow(t, name, true, true); // the run stays with the very build that is looked at here
    let s = scheme.scheme;
    const unbuilt = (b: Scheme) => [`Not started: the scheme is not built.`, ...b.faults.map((f) => faultLine(f, shownFile(t.home, b.file)))].join("\n");
    if (!s) return unbuilt(scheme);
    const missing = [...new Set(s.ais.filter((a) => !program[a.kind]()).map((a) => a.kind))];
    if (missing.length) return `Not started: these programs are not on this computer: ${missing.join(", ")}. Installed: ${installed().join(", ") || "none"}. Give those participants another AI in the scheme.`;
    const no = (runNumbers(t).at(-1) ?? 0) + 1;
    const files = await lookOver(t.home, input.files, path.join(runsDir(t), String(no), "input"), undefined, !!parcelOf(s, s.input)!.content.folder);
    if (typeof files === "string") return `Not started. ${files}`;
    const wrong = wrongIn(parcelOf(s, s.input)!, { text: input.text, files });
    if (wrong) return `Not started. The input ${wrong} Ask the user for what is missing, do not make it up.`;
    // what it brings along is taken as it is now, and the scheme built upon that very copy: nothing that is changed later reaches this run
    const own = folderOf(scheme.file), to = path.join(runsDir(t), String(no));
    let folder: Record<string, string> | undefined;
    if (isDir(own)) {
      dir = to;
      try { folder = await freeze(own, frozen(to)); } catch (e) { return `Not started. The scheme's folder cannot be taken along: ${e instanceof Error ? e.message : e}`; }
      scheme.end();
      scheme = await openScheme(t.home, scheme.file, scheme.source, frozen(to));
      s = scheme.scheme;
      if (!s) return unbuilt(scheme);
    } else if (allSquares(s).some((q) => usesFolder(q.code))) return `Not started. A command of the scheme names {folder}, but the scheme has no folder: ${own}.`;
    const rights = rightsOf(t, s, folder ? frozen(to) : own);
    if (!agreed(name, rights)) {
      const f = flows.get(t.id)?.name === name ? flows.get(t.id)! : adopt(t, name, scheme, true);
      f.wish = { no: ++wishes, by, input, most, rights };
      show(t.id, true);
      return `Not started yet: the Workflow frame asks the user whether this may be done without a question: ${rights.map((x) => `${x.who}: ${x.what.join(", ")}`).join("; ")}. When they agree it starts by itself and you are told. ` +
        "Say in the chat in a few words that their word is needed there and what for.";
    }
    dir = to;
    const kept = await keep(files, path.join(dir, "input"));
    if (typeof kept === "string") return `Not started. ${kept}`;
    if (tabs.get(t.id) !== t) return "Not started: the tab was closed.";
    fs.mkdirSync(dir, { recursive: true });
    const now = flows.get(t.id), f = now?.name === name ? now : adopt(t, name, scheme, true); // (another one may have been opened meanwhile)
    t.workers = [];
    f.wish = undefined;
    scheme.before = finished(t, name)?.givens;
    const live: Live = { tab: t, name, dir, scheme, s, r: { ...begin(s, no, { text: input.text.trim(), files: kept.files }), ...(most ? { most } : {}) }, by, ...idle(), ...(folder ? { folder } : {}) };
    f.live = l = live;
    l.timer = setInterval(() => look(live), LOOK_MS);
    log(`workflow [${t.id}]: run ${no} of "${name}" begins`);
    step(l);
    show(t.id, true);
    return l;
  } finally {
    starting.delete(t.id);
    if (!l) { scheme?.end(); if (dir) { melt(frozen(dir)); fs.rmSync(dir, { recursive: true, force: true }); } }
  }
}
const starting = new Set<string>();

/** Which calls were under way when Focus was closed, and how many files they had made by then: the user hears it before they are made again. */
export function cutCalls(id: string): { what: string; files: number }[] {
  const l = flows.get(id)?.live;
  if (l?.r.state !== "cut") return [];
  return allCalls(l).filter((c) => c.state === "open" && whoOf(l, c) && whoOf(l, c) !== EACH).map((c) => {
    let files = 0;
    try { files = fs.readdirSync(callDir(l, c)).length; } catch { /* none */ }
    return { what: squareName(l, c), files };
  });
}
/** A run that Focus's end interrupted goes on: what was given stays, the calls that were under way are taken up by their participants in
 *  the conversations they had. A string: why not. */
export async function resumeRun(t: Tab, by = ""): Promise<Live | string> {
  const f = flows.get(t.id), l = f?.live;
  if (!f || l?.r.state !== "cut") return "There is no interrupted run of the open workflow in this tab.";
  if (starting.has(t.id)) return "Another run is just being started in this tab.";
  starting.add(t.id);
  try {
    const missing = [...new Set(l.s.ais.filter((a) => !program[a.kind]()).map((a) => a.kind))];
    if (missing.length) return `It cannot go on: these programs are not on this computer: ${missing.join(", ")}.`;
    const gone = l.r.givens.flatMap((g) => g.files).filter((x) => { try { return fs.statSync(x.path).size !== x.size; } catch { return true; } });
    if (gone.length) return `It cannot go on: files of the run are missing or were changed since: ${gone.map((x) => shownFile(t.home, x.path)).join(", ")}.`;
    const other = otherFolder(l);
    if (other) return `It cannot go on. ${other}`;
    const scheme = await openScheme(t.home, l.scheme.file, l.scheme.source, ownFolder(l));
    if (!scheme.scheme) { scheme.end(); return `It cannot go on: its scheme is not built any more. ${scheme.faults[0]?.text ?? ""}`; }
    if (flows.get(t.id)?.live !== l) { scheme.end(); return "Another run took its place."; }
    const live: Live = { ...l, ...idle(), scheme, by: memberOf(t.id, by) ? by : l.by, asks: l.asks, notes: l.notes };
    f.live = live;
    t.workers = [];
    goOn(live.r);
    live.timer = setInterval(() => look(live), LOOK_MS);
    log(`workflow [${t.id}]: run ${live.r.no} goes on`);
    for (const c of allCalls(live)) {
      const who = whoOf(live, c);
      if (who === EACH) { if (c.state === "open") feed(live.s, live.r, c); continue; }
      if (c.state !== "open") { if (c.state === "waiting") { live.asks.delete(c.id); if (c.trouble?.k !== "failed") c.trouble = undefined; } continue; }
      c.askedAt = Date.now();
      if (!who) continue;
      if (who === CODE) { c.state = "waiting"; c.trouble = undefined; live.asks.delete(c.id); continue; } // worked out anew
      const a: Ask = live.asks.get(c.id) ?? {};
      live.asks.set(c.id, a);
      c.trouble = undefined;
      for (const m of allOf(live, c).map((n) => workerOf(live, n))) {
        memberSend(m, goOnWords(c, "Focus was closed and is open again. Look into the folder of the call first: what you had made by then lies there, do not make it a second time.", wordsOf(live, c, m, a)));
        startMember(m, true);
      }
    }
    step(live);
    show(t.id, true);
    return live;
  } finally { starting.delete(t.id); }
}
/** The task of the last run of a scheme, to do it again. */
export function lastInput(t: Tab, name: string): { text: string; files: string[] } | undefined {
  const l = flows.get(t.id)?.live, r = (l?.name === name ? l : lastRun(t, name, { faults: [], file: "", source: "", code: async () => ({}), end: () => undefined }))?.r.givens[0];
  return r && { text: r.text, files: r.files.map((f) => f.path) };
}

/** Who leads the run: the AI that started it; if it left, the next one of the chat. */
const leader = (l: Live): Member | undefined => memberOf(l.tab.id, l.by) ?? presentIn(l.tab)[0];
const nameOf = (l: Live) => { const m = leader(l); return m ? fullName(m) : "nobody"; };
/** A word on the run in the chat, for the AI that leads it, it wakes to it; quiet: for the record. chat: the user reads it there too, else they see it
 *  on the scheme. */
function tell(l: Live, key: string, vars: Record<string, string | number>, o: { quiet?: boolean; chat?: true; images?: string[] } = {}) {
  const to = leader(l);
  postToChat(l.tab.id, "focus", tr(key, { name: l.s.block, ...vars }), { quiet: o.quiet || !to, onScheme: !o.chat && (o.quiet || !!to), ...(to && !o.quiet ? { to: [to.id] } : {}), images: o.images });
}
const squareName = (l: Live, c: FlowCall) => { const q = squareOfCall(l, c), thing = at(l, c).sub?.key; return `${isAi(q.who) ? `${allOf(l, c).join(" + ")}: ${q.what}` : q.who === CODE ? `Focus: ${q.what}` : q.what}${thing ? ` (${thing})` : ""}`; };

/** The AI of a participant: made at its first call, it lives to the end of the run. */
function workerOf(l: Live, name: string): Member {
  const has = l.workers.get(name);
  if (has) return has;
  const t = l.tab, ai = l.s.ais.find((a) => a.name === name) ?? l.s.ais.find((a) => (a.copies ?? 1) > 1 && name.startsWith(`${a.name} `))!, talk = l.talks?.[name], sub = talk ? talk.sub : pickFor(ai.kind, t.id, l.by).sub, usual = ai.tier ? TIERS[ai.kind][ai.tier] : {};
  const m = newMember(t, { id: `w${workerSeq++}`, kind: ai.kind, name, tint: [...l.workers.values()].filter((x) => x.kind === ai.kind).length, sub, ...(talk?.session && ai.memory !== "call" ? { session: talk.session } : {}) });
  m.knows.set("", t.moves ?? 0);
  m.worker = {
    model: ai.model ?? usual.model, effort: ai.effort ?? usual.effort, rules: "", dir: l.dir, allow: ai.allow ?? [], ...(ai.bare ? { bare: true as const } : {}),
    moved: () => { clearTimeout(l.soon); l.soon = setTimeout(() => look(l), 300); },
    failed: (why) => { for (const c of allCalls(l)) if (allOf(l, c).includes(name) && c.state !== "done" && (c.state === "open" || l.asks.has(c.id))) trouble(l, c, "failed", why, m); },
    talk: talkOf(l, m),
  };
  m.worker.rules = workerRules({ ...ai, name }, l.s, { mark: memberMark(m), home: t.home, program: codexHome(sub) });
  l.workers.set(name, m);
  (t.workers ??= []).push(m);
  return m;
}
let workerSeq = 1;
/** What "fast", "balanced" and "strong" are in each program: Claude has a model for each, the other two think less or more with their usual one. */
const TIERS: Record<MemberKind, Record<NonNullable<FlowAi["tier"]>, { model?: string; effort?: string }>> = {
  claude: { fast: { model: "haiku" }, balanced: { model: "sonnet" }, strong: { model: "opus" } },
  codex: { fast: { effort: "low" }, balanced: { effort: "medium" }, strong: { effort: "high" } },
  gemini: { fast: { effort: "low" }, balanced: { effort: "medium" }, strong: { effort: "high" } },
};

/** Until when its account's limit holds an AI (unix seconds): before a call from the line where the AIs of the chat pause too; hard:
 *  in the middle of one, from the line where they are stopped. */
function heldTill(m: Member, hard = false): number | undefined {
  const lines = pauseLines(), over = hard ? autoWindows(m).filter((w) => w.pct >= (lines[w.kind].on ? lines[w.kind].at[1] : 100)) : overSoft(m, lines);
  return over.length ? Math.max(...over.map((w) => w.resets)) : undefined;
}
const free = (m: Member) => !m.inbox.length && !isBusy(m) && !asksPerson(m) && !helpersOf(m);

function trouble(l: Live, c: FlowCall, k: NonNullable<FlowCall["trouble"]>["k"], text: string, m?: Member) {
  c.trouble = { k, text, at: Date.now(), ...(m && allOf(l, c).length > 1 ? { who: m.name } : {}) };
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
  tell(l, "flow.stuck", { square: squareName(l, c), why: why.length > 700 ? `${why.slice(0, 699)}…` : why });
}
function held(l: Live, c: FlowCall, m: Member, till: number) {
  if (c.trouble?.k === "limit") return;
  const time = autoWhen(till, uiLang());
  tell(l, "flow.limit", { who: m.name, time }, { quiet: true });
  trouble(l, c, "limit", time, m);
}

/** Every call whose time has come is made. */
function step(l: Live) {
  if (l.r.state !== "running") return;
  if (l.unsaved) save(l); // what is not written down cannot be gone on with: no new call before that
  if (l.unsaved) return;
  for (const c of todo(l)) {
    const who = whoOf(l, c);
    if (!who) { Object.assign(c, { state: "open", askedAt: Date.now() }); tell(l, "flow.yourTurn", { square: squareName(l, c) }, { quiet: true }); continue; }
    if (l.asks.has(c.id) || c.trouble?.k === "failed") continue;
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
    if (who === CODE) {
      const a: Ask = {};
      l.asks.set(c.id, a);
      Object.assign(c, { state: "open", askedAt: Date.now(), trouble: undefined });
      void compute(l, c, a).catch(failed(a));
      continue;
    }
    const all = allOf(l, c).map((n) => workerOf(l, n)), over = all.find((m) => heldTill(m));
    if (!all.every(free)) continue; // their turns' end comes back here
    if (over) { held(l, c, over, heldTill(over)!); continue; }
    const made = madeCalls(l);
    if (l.r.most && made >= l.r.most) { if (c.trouble?.k !== "most") trouble(l, c, "most", tr("flow.most", { no: made })); continue; }
    c.trouble = undefined;
    const a: Ask = {};
    l.asks.set(c.id, a);
    void ask(l, c, all, a).catch((e) => { if (l.asks.get(c.id) === a) for (const m of all) m.inbox = []; failed(a)(e); });
  }
  save(l);
  show(l.tab.id);
}
const madeCalls = (l: Live) => allCalls(l).reduce((n, c) => n + (c.askedAt ? allOf(l, c).length : 0), 0);

/** The things of a "for each" go on: the next ones begin; when all are through what came out of them is given. */
function through(l: Live, c: FlowCall) {
  feed(l.s, l.r, c);
  const all = gathered(l.s, l.r, c, (key, text) => {
    const file = path.join(callDir(l, c), `${key}.md`);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, `${text}\n`);
    return { name: path.basename(file), path: file, kind: "code", size: fs.statSync(file).size };
  });
  if (all) pass(l.s, l.r, c, all);
  if (l.r.state !== "running") finish(l); else setImmediate(() => step(l));
}

/** A square without an AI: its program runs, if it has one, then the scheme's code says what is given. */
async function compute(l: Live, c: FlowCall, a: Ask) {
  const q = squareOfCall(l, c), r = at(l, c).r, t = l.tab, dir = callDir(l, c), cwd = cwdOf(t, q, dir), gone = () => l.r.state !== "running" || l.asks.get(c.id) !== a;
  fs.mkdirSync(dir, { recursive: true });
  let ran: Awaited<ReturnType<typeof runCommand>> | undefined;
  if (!q.code!.join) { const other = otherFolder(l); if (other) throw new Error(other); }
  if (q.code!.argv) {
    const rights = rightsOf(t, l.s, ownFolder(l)), f = flows.get(t.id)!;
    if (!rights.some((x) => x.kind === CODE && x.who === q.what && x.what[0] === q.code!.argv!.join(" "))) throw new Error(`"${q.what}" stands in no list the user agreed to.`);
    if (!agreed(l.name, rights)) { // an AI of the run, or anybody else, changed the script meanwhile
      f.wish = { no: ++wishes, by: l.by, input: { text: "", files: [] }, rights, call: c.id };
      throw new Error(tr("flow.scriptChanged"));
    }
    const last = (name: string) => [...(r.above ?? []), ...r.givens].filter((g) => g.parcel === name).at(-1)?.files.map((x) => x.path) ?? [];
    let p: ChildProcess | undefined;
    ran = await runCommand(filled(q.code!.argv, dir, ownFolder(l), last), cwd, q.code!.timeout!, path.join(dir, "output.txt"), (x) => { p = x; l.procs.add(x); }).finally(() => { if (p) l.procs.delete(p); });
    if (gone()) return;
  }
  if (q.code!.join) {
    const { along, ...g } = joined(at(l, c).s, r, c), why = await take(l, c, g, { along });
    if (why && !gone()) throw new Error(why);
    return;
  }
  const x = await l.scheme.code("run", r, c, undefined, ran);
  if (gone()) return;
  if (x.fault) throw new Error(faultLine(x.fault, shownFile(t.home, l.scheme.file)));
  const v = x.value as { parcel?: unknown; text?: unknown; files?: unknown; pick?: unknown } | undefined, name = typeof v?.parcel === "string" ? v.parcel : (v?.parcel as { name?: string } | undefined)?.name;
  if (!v || !name) throw new Error("The square's code returned no parcel: it must return { parcel, text, files }.");
  const files = (Array.isArray(v.files) ? v.files : []).map((one: unknown) => {
    if (typeof one === "string") return path.resolve(dir, one);
    const o = one as { name?: unknown; text?: unknown }, to = path.join(dir, path.basename(String(o?.name ?? "").replace(/[<>:"|?*\x00-\x1f]/g, "_")));
    if (!o?.name || typeof o.text !== "string" || to === dir) throw new Error("files: names of files that lie in the call's folder, or { name, text } for new ones.");
    fs.writeFileSync(to, o.text);
    return to;
  });
  const why = await take(l, c, { parcel: name, text: typeof v.text === "string" ? told(v.text, ran?.text ?? "") : undefined, files, picked: Array.isArray(v.pick) ? v.pick.map(Number) : undefined }, { only: [t.home, t.project, t.repo ?? ""].filter(Boolean) });
  if (why && !gone()) throw new Error(why);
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

async function ask(l: Live, c: FlowCall, all: Member[], a: Ask) {
  const other = otherFolder(l);
  if (other) throw new Error(other);
  if (squareOfCall(l, c).asks) {
    const x = await l.scheme.code("call", at(l, c).r, c), v = x.value as { note?: unknown; refs?: unknown } | string | undefined;
    if (l.r.state !== "running" || l.asks.get(c.id) !== a) return;
    // what the code would have added is missing, the work itself can be done: the one who leads hears of it
    if (x.fault) tell(l, "flow.codeFailed", { square: squareName(l, c), why: `onCall: ${faultLine(x.fault, shownFile(l.tab.home, l.scheme.file))}` }, { chat: true });
    a.note = typeof v === "string" ? v : typeof v?.note === "string" ? v.note : undefined;
    a.refs = typeof v === "object" && Array.isArray(v?.refs) ? v.refs.map((f) => path.resolve(l.tab.home, String(f))) : undefined;
    const over = all.find((m) => heldTill(m)); // the code may have taken long
    if (over) { l.asks.delete(c.id); held(l, c, over, heldTill(over)!); return; }
  }
  fs.mkdirSync(callDir(l, c), { recursive: true });
  Object.assign(c, { state: "open", askedAt: Date.now() });
  for (const m of all) {
    // a new conversation for this call, or for another thing than the one before
    const memory = aiOf(l, m).memory, thing = at(l, c).sub?.key, before = allCalls(l).filter((x) => x !== c && x.askedAt && allOf(l, x).includes(m.name)).sort((x, y) => x.askedAt! - y.askedAt!).at(-1);
    if ((memory === "call" || (memory === "item" && before && at(l, before).sub?.key !== thing)) && (m.pty || m.session)) { stopMember(m); m.session = undefined; }
    memberSend(m, wordsOf(l, c, m, a));
    startMember(m, true); // one whose program has ended meanwhile goes on with its conversation
  }
  save(l);
  show(l.tab.id);
}
const aiOf = (l: Live, m: Member) => l.s.ais.find((a) => a.name === m.name) ?? l.s.ais.find((a) => m.name.startsWith(`${a.name} `))!;
/** A call in words. One whose conversation is lost gets the task and its own last work along: it knows nothing of them. */
function wordsOf(l: Live, c: FlowCall, m: Member, a: Ask): string {
  const p = at(l, c), ai = aiOf(l, m), mine = p.r.givens.filter((g) => squareOf(p.s, g.from)?.who === ai.name).at(-1), past = !m.pty && !m.session && mine && ai.memory !== "call" ? [p.r.givens[0], mine] : [];
  const news = unheard(p.r, c.square, m.name);
  hear(p.r, c.square, m.name);
  return callWords(p.s, p.r, c, callDir(l, c), { note: [a.note, l.notes.get(c.id)].filter(Boolean).join("\n"), refs: a.refs, past, all: allOf(l, c), me: m.name, news }, l.s);
}

// ---- the chats of the squares ----

/** What the terminal of a participant is typed of the chat of the square it is at, and when (terminalInput.ts asks). */
function talkOf(l: Live, m: Member): NonNullable<NonNullable<Member["worker"]>["talk"]> {
  const now = () => {
    const c = l.r.state === "running" ? openOf(l, m) : undefined;
    if (!c || !l.asks.has(c.id) || (c.trouble && c.trouble.k !== "failed") || (m.sentAt ?? 0) < (c.askedAt ?? 0)) return undefined; // the call itself comes first
    const p = at(l, c), q = squareOf(p.s, c.square)!, all = allOf(l, c);
    return { c, p, q, all, news: unheard(p.r, q.id, m.name) };
  };
  return {
    due: () => { const x = now(); return !!x && wakes(x.p.r, x.q, x.c, x.all, m.name) && !heldTill(m); },
    now: () => !!now()?.news.some((x) => !x.from),
    take: () => {
      const x = now();
      if (!x?.news.length) return undefined;
      const text = chatWords(x.p.s, x.p.r, x.c, x.all, m.name, x.news), upTo = x.news.at(-1)!.n;
      return { text, over: (sent) => { if (sent) { hear(x.p.r, x.q.id, m.name, upTo); save(l); } } };
    },
  };
}
/** Something was said in a square's chat: those it wakes are typed it, the frame shows it. */
function said(l: Live, c: FlowCall | undefined) {
  if (c) { const a = l.asks.get(c.id); if (a) a.nudged = undefined; for (const n of allOf(l, c)) { const m = l.workers.get(n); if (m) flush(m); } }
  save(l);
  show(l.tab.id);
}
/** workflow_say of a participant: its words, or with none of them the chat as it stands. */
export function sayByWorker(id: string, by: string, call: number, text: string, agrees: boolean): string {
  const l = running(flows.get(id)), m = l && [...l.workers.values()].find((x) => x.id === by), c = l && callIn(l.s, l.r, call);
  if (!l || !m) return "The run is over. End your turn.";
  if (!c || !allOf(l, c).includes(m.name)) return `Call ${call} is not yours.`;
  if (c.state !== "open") return `Call ${call} is over: nothing more is said in it. End your turn.`;
  const { s, r } = at(l, c), q = squareOf(s, c.square)!, all = allOf(l, c), news = unheard(r, q.id, m.name), alone = all.length < 2;
  if (!text && !agrees) {
    hear(r, q.id, m.name);
    const last = chatOf(r, q.id).says.slice(-40);
    return last.length ? `The chat of this square${last[0].n > 1 ? ", its end" : ""}:\n${sayLines(last)}` : "Nothing has been written in it yet.";
  }
  if (!left(r, q, c)) return `Not said: the ${saysOf(q)} messages of this call are used up. ${alone ? "Go on with the work." : m.name === all[0] ? "Give what is best now and say in its text where you differ." : `End your turn: ${all[0]} gives now.`}`;
  say(r, q.id, m.name, text.slice(0, 4000), c.id, agrees && !alone && m.name !== all[0]);
  hear(r, q.id, m.name);
  const no = against(r, c, all), rest = left(r, q, c);
  said(l, c);
  return [`Said${alone ? ": the user sees it on the scheme" : ""}. Messages left in this call: ${rest}.`, ...(news.length ? [`New in the chat meanwhile:\n${sayLines(news)}`] : []),
    alone ? "Go on with the call." : m.name === all[0] && !no.length ? "All of them agree: give the parcel." : m.name === all[0] && !rest ? "Give what is best now and say in its text where you differ."
      : news.length ? "Answer if it needs one; else end your turn, the others' words come by themselves." : "End your turn: the others' words come by themselves."].join("\n");
}
/** The user writes in a square's chat. call: one of the square (inside a "for each" it tells of which thing); "" when it was said, else why not. */
export async function sayByPerson(id: string, square: string, call: number | undefined, text: string, put: FlowPut[] = []): Promise<string> {
  const l = running(flows.get(id));
  if (!l) return tr("flow.over");
  const files = put.length ? await keepAlong(l.tab.home, put, path.join(l.dir, "chat")) : [], was = call !== undefined ? callIn(l.s, l.r, call) : undefined;
  if (typeof files === "string") return files;
  const p = was ? at(l, was) : { s: l.s, r: l.r }, q = squareOf(p.s, square);
  if (!q || !castOf(q).length || p.r.state !== "running" || l.r.state !== "running") return tr("flow.over");
  const c = p.r.calls.find((x) => x.square === square && x.state === "open");
  say(p.r, square, "", text.trim().slice(0, 8000), c?.id, false, files);
  const back = c?.trouble?.k === "cannot" || c?.trouble?.k === "silent"; // it stood: the user's word sets it going
  if (back) { c!.trouble = undefined; l.unheard.delete(c!.id); }
  said(l, c);
  return "";
}

/** A look at the calls under way: limits, programs that stopped, turns that ended with nothing given. */
function look(l: Live) {
  if (l.r.state !== "running") return;
  lookAtClock();
  if (l.unsaved) step(l);
  if (!paused(l)) for (const id of [...l.unheard]) { const c = callIn(l.s, l.r, id); if (c?.trouble && c.trouble.k !== "limit" && c.state !== "done") tellStuck(l, c); else l.unheard.delete(id); }
  for (const m of l.workers.values()) if (m.pty && isBusy(m) && !openOf(l, m) && heldTill(m, true)) autoStop(m); // it goes on after its parcel
  for (const c of allCalls(l)) { // the user did not answer for as long as the scheme waits
    const w = c.state === "open" ? squareOfCall(l, c).wait : undefined;
    if (w && Date.now() - (c.askedAt ?? 0) > w.ms && !l.taking.has(c.id)) { tell(l, "flow.waited", { square: squareName(l, c), parcel: w.then }, { quiet: true, chat: true }); void take(l, c, { parcel: w.then }); return; }
  }
  const next = todo(l);
  for (const c of next) hurry(l, c);
  for (const c of allCalls(l)) {
    const all = c.state === "open" ? allOf(l, c).flatMap((n) => l.workers.get(n) ?? []) : [], a = l.asks.get(c.id);
    if (!all.length || !a || l.taking.has(c.id)) continue;
    if (c.trouble?.k === "limit") {
      const m = all.find((x) => x.name === c.trouble!.who) ?? all[0];
      if (heldTill(m) || (a.until ?? 0) > Date.now() / 1000) {
        if (!heldTill(m, true) || !isBusy(m)) continue;
        if (Date.now() - c.trouble.at < 40_000) autoStop(m); else stopMember(m); // no stop reaches it: its program ends
        continue;
      }
      c.trouble = undefined;
      memberSend(m, goOnWords(c, `Your usage limit renewed.${a.more ? ` The one who leads the workflow adds: ${a.more}\n` : ""}`));
      a.nudged = a.until = a.more = undefined;
      startMember(m, true);
      show(l.tab.id);
      continue;
    }
    const hard = all.find((m) => m.pty && isBusy(m) && heldTill(m, true));
    if (hard) { autoStop(hard); held(l, c, hard, heldTill(hard, true)!); continue; }
    if (c.trouble) continue; // the one who leads was told
    if (all.filter((m) => !atIt(l, c, m, a)).length) continue;
    // their turns with this call have ended: each was typed in after the call was made, began and is over
    if (all.some((m) => !free(m) || ((m.turns ?? 0) - (m.sentTurns ?? 0) < 2 && Date.now() - m.sentAt! < LOST_MS))) continue;
    const p = at(l, c), q = squareOf(p.s, c.square)!, names = all.map((m) => m.name), over = all.find((m) => m.limitAt) ?? all.find((m) => heldTill(m) && (all.length < 2 || wakes(p.r, q, c, names, m.name)));
    if (over?.limitAt) a.until = Math.max(Date.now() / 1000 + 900, ...autoWindows(over).filter((w) => w.pct > 90).map((w) => w.resets));
    const till = over && (heldTill(over) ?? a.until);
    if (till) { held(l, c, over, till); continue; }
    if (names.some((n) => wakes(p.r, q, c, names, n))) { for (const m of all) flush(m); continue; } // it is just being typed in
    if (a.nudged) { trouble(l, c, "silent", tr("flow.silent")); continue; }
    a.nudged = true;
    if (all.length < 2) { memberSend(all[0], nudgeWords(p.s, c)); continue; }
    const news = unheard(p.r, q.id, names[0]);
    hear(p.r, q.id, names[0]);
    memberSend(all[0], silentWords(c, against(p.r, c, names), news, !left(p.r, q, c)));
  }
  if (next.some((c) => c.trouble?.k !== "failed" && c.trouble?.k !== "most" && !l.asks.has(c.id) && ready(l, c))) step(l);
}
/** The program of a participant runs and has got the call; else that is seen to. */
function atIt(l: Live, c: FlowCall, m: Member, a: Ask): boolean {
  if (!m.pty) {
    if (a.restarted?.includes(m.name)) { trouble(l, c, "failed", tr("flow.programStopped", { who: m.name }), m); return false; }
    a.restarted = [...(a.restarted ?? []), m.name];
    if (!m.inbox.length) memberSend(m, goOnWords(c, "Your program stopped and was started again.", wordsOf(l, c, m, a)));
    startMember(m, true);
    return false;
  }
  if (m.sentAt && m.sentAt >= (c.askedAt ?? 0)) return true;
  // not typed in yet: its program comes up, or stands at something of its own
  if (!isBusy(m) && !asksPerson(m) && Date.now() - Math.max(c.askedAt ?? 0, m.started ?? 0, wokeAt) > LOST_MS) trouble(l, c, "failed", tr("flow.notReady", { who: m.name }), m);
  return false;
}
const openOf = (l: Live, m: Member) => allCalls(l).find((c) => c.state === "open" && allOf(l, c).includes(m.name));
/** A call waits for its participant to end the turn in which it gave the last parcel. Nothing of that turn counts any more: it is
 *  stopped, and if that does not help the one who leads hears of it. */
function hurry(l: Live, c: FlowCall) {
  if (c.trouble || l.asks.has(c.id)) return;
  for (const m of allOf(l, c).flatMap((n) => l.workers.get(n) ?? [])) {
    if (!m.pty || openOf(l, m) || !isBusy(m) || asksPerson(m)) continue;
    const gave = allCalls(l).filter((x) => allOf(l, x).includes(m.name)).reduce((at, x) => Math.max(at, x.doneAt ?? 0), Math.max(c.at, wokeAt));
    if (Date.now() - gave > 2 * LOST_MS) { trouble(l, c, "silent", tr("flow.notFree", { who: m.name }), m); return; }
    if (Date.now() - gave > LOST_MS) autoStop(m);
  }
}
/** A waiting call may be made: its participant is free, and its limit does not hold it (or that is not said yet). */
function ready(l: Live, c: FlowCall): boolean {
  return allOf(l, c).flatMap((n) => l.workers.get(n) ?? []).every((m) => free(m) && (c.trouble?.k !== "limit" || !heldTill(m)));
}
/** New numbers of the accounts' limits came, or the person moved the lines. */
export function flowLimits() { for (const f of flows.values()) if (running(f)) look(f.live!); }

/** So many more calls when the one who leads lets a run go on past its limit. */
const MORE_CALLS = 5;
const CHECKED = "What was given in this call is being checked right now: wait for that answer.";
/** Something is given in a call. "" when it was taken, else why not. taken: before anything follows from it; only: the folders its files
 *  may come from; along: files of the run that go beside the words as they lie. */
async function take(l: Live, c: FlowCall | undefined, g: { parcel: string; text?: string; files?: string[]; picked?: number[]; along?: FlowPut[] }, o: { taken?: () => void; only?: string[]; along?: FlowFile[] } = {}): Promise<string> {
  if (c && l.taking.has(c.id)) return CHECKED;
  const p = c ? at(l, c) : { s: l.s, r: l.r }, no0 = l.r.state !== "running" ? "The run is over: nothing more is taken." : undefined;
  const folder = !!parcelOf(p.s, g.parcel)?.content.folder; // it is read where it lies
  const plain = (list: string[] = [], dir = false): FlowFile[] => list.map((f) => ({ name: path.basename(f), path: f, kind: dir ? "any" : kindOf(f), size: dir ? 0 : 1 })), along = o.along ?? plain(g.along?.map((f) => f.path));
  const early = no0 ?? refusal(p.s, p.r, c, { ...g, files: plain(g.files, folder), along });
  if (early || !c) return early ?? "There is no such call.";
  l.taking.add(c.id);
  let gift: Gift;
  try {
    const files = await lookOver(l.tab.home, g.files ?? [], callDir(l, c), o.only, folder), wrong = typeof files === "string" ? files : refusal(p.s, p.r, c, { ...g, files, along });
    if (wrong) return wrong;
    const kept = await keep(files as FlowFile[], callDir(l, c));
    if (typeof kept === "string") return kept;
    gift = { parcel: g.parcel, text: g.text, files: kept.files, picked: g.picked, along };
    const over = () => (l.r.state !== "running" ? "The run is over: nothing more is taken." : refusal(p.s, p.r, c, gift)); // (it may have been stopped meanwhile)
    let no = over();
    if (!no && squareOf(p.s, c.square)!.checks) {
      const x = await l.scheme.code("give", p.r, c, { ...made(p.s, p.r, c, gift), no: 0, round: roundOf(p.r, g.parcel, c.square), at: Date.now() });
      const late = over();
      if (x.fault && !late) trouble(l, c, "failed", `onGive: ${faultLine(x.fault, shownFile(l.tab.home, l.scheme.file))}`);
      no = late ?? (x.fault ? `the scheme's own check failed: ${x.fault.text}` : typeof x.value === "string" ? x.value.trim() : "");
    }
    if (!no && g.along?.length) {
      const own = await keepAlong(l.tab.home, g.along, callDir(l, c));
      if (typeof own === "string") no = own; else { gift.along = own; no = over(); }
    }
    if (no) { drop(kept.copied); return no; }
  } finally { l.taking.delete(c.id); }
  give(p.s, p.r, c, gift);
  l.asks.delete(c.id);
  log(`workflow [${l.tab.id}]: run ${l.r.no}, call ${c.id} gave a parcel`);
  o.taken?.();
  const outer = at(l, c).call;
  if (outer && p.r.state === "done") { through(l, outer); return ""; }
  if (l.r.state !== "running") finish(l); else step(l);
  return "";
}

/** workflow_give of a participant. */
export async function giveByWorker(id: string, by: string, call: number, g: { parcel: string; text: string; files: string[]; picked: number[]; cannot: string }): Promise<string> {
  const l = running(flows.get(id)), m = l && [...l.workers.values()].find((x) => x.id === by);
  if (!l || !m) return "The run is over: nothing more is taken. End your turn.";
  const c = callIn(l.s, l.r, call), mine = allCalls(l).filter((x) => x.state === "open" && allOf(l, x).includes(m.name));
  const yours = `Yours now: ${mine.map((x) => x.id).join(", ") || "none, end your turn"}.`;
  if (!c || !allOf(l, c).includes(m.name)) return `Call ${call} is not yours. ${yours}`;
  if (c.state === "done") return `Call ${call} is over: [${givenOf(at(l, c).r, c.gave ?? 0)?.parcel ?? "?"}] was taken. Nothing more is to be done in it. ${yours}`;
  if (c.state !== "open") return `Call ${call} has not been made yet: it comes by itself. ${yours}`;
  if (g.cannot) {
    if (l.taking.has(c.id)) return CHECKED;
    trouble(l, c, "cannot", g.cannot, m);
    return "The one who leads the workflow is told. The call stays open: end your turn, the answer comes here.";
  }
  const p = at(l, c), q = squareOf(p.s, c.square)!, all = allOf(l, c);
  if (m.name !== all[0]) return `Not taken. ${all[0]} hands over the common result of this call. Say what you think in its chat: workflow_say(call=${c.id}, text), with agree=true if you agree with what is going to be given.`;
  const news = unheard(p.r, q.id, m.name);
  if (news.some((x) => !x.from || !x.agrees)) { // nothing is given past what was just said
    hear(p.r, q.id, m.name);
    return `Not taken yet. This was written in the chat of the call meanwhile, take it into account first, then give:\n${sayLines(news)}`;
  }
  const no = against(p.r, c, all);
  if (no.length && left(p.r, q, c)) return `Not taken yet. ${no.join(", ")} ha${no.length > 1 ? "ve" : "s"} not agreed. Say in the chat what exactly you are going to give (workflow_say) and end your turn: the answers come to you. Without their agreement it is taken once the messages are used up, ${left(p.r, q, c)} are left.`;
  const { home, project, repo } = l.tab;
  const why = await take(l, c, g, { only: [home, project, ...(repo ? [repo] : []), ...(m.kind === "codex" ? [path.join(codexHome(m.sub), "generated_images")] : [])].filter(Boolean) });
  return why ? `Not taken. ${why}` : `Taken: [${g.parcel}]. End your turn now, without a summary.`;
}
/** The user's answer at their square, by a button of the frame. */
export async function giveByPerson(id: string, call: number, g: FlowAnswer): Promise<string> {
  const l = running(flows.get(id)), c = l && callIn(l.s, l.r, call);
  if (!l) return tr("flow.over");
  if (!c || whoOf(l, c) !== "") return tr("flow.answered");
  return c.state === "done" ? tr("flow.answered") : take(l, c, g);
}
/** workflow_answer: the user's decision told in the chat (message: its number), or the leader's word to a participant that stands. */
export async function answerByAi(id: string, by: string, a: { call: number; message?: number; parcel: string; text: string; files: string[]; picked: number[] }): Promise<string> {
  const l = running(flows.get(id)), c = l && callIn(l.s, l.r, a.call);
  if (!l) return "No run is going on in this tab.";
  if (!c || c.state === "done") return `Call ${a.call} ${c ? "is closed already" : "is not there"}. Open: ${allCalls(l).filter((x) => x.state === "open" && whoOf(l, x) !== EACH).map((x) => x.id).join(", ") || "none"}.`;
  const who = whoOf(l, c), m = l.workers.get(c.trouble?.who ?? doerOf(l, c));
  if (who === EACH) return `Call ${c.id} goes through its things: answer the calls inside of it (workflow_state).`;
  if (who) {
    const text = a.text.trim(), ask = l.asks.get(c.id), till = m && heldTill(m);
    if (!text && who !== CODE) return "text is empty: say what the participant needs to go on.";
    if (who === CODE) {
      if (c.trouble?.k !== "failed") return `Call ${c.id} is being worked out: nothing is to be said to it.`;
      if (flows.get(id)?.wish) return "Its script was changed: the Workflow frame asks the user about it.";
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
      if (till) held(l, c, m, till);
      return `${who} is at its usage limit until ${c.trouble?.text ?? "it renews"}: it gets your words then and goes on with call ${c.id}.`;
    }
    c.trouble = undefined;
    ask.nudged = ask.restarted = undefined;
    memberSend(m, answerWords(c, text));
    startMember(m, true);
    show(id);
    return `${who} got your words and goes on with call ${c.id}.`;
  }
  const said = tabState(id).msgs.find((x) => x.n === a.message);
  if (!said || said.from !== "user") return "Not answered: this square is the user's. message is the number of the user's own chat message with their decision; without one ask them, or leave it to the buttons in the Workflow frame.";
  if (said.at < (c.askedAt ?? 0)) return `Not answered: the user wrote #${said.n} before this square began to wait, so it is not about what lies there now. Ask them.`;
  const p = at(l, c), pick = pickFrom(p.s, p.r, c, parcelOf(p.s, a.parcel) ?? { name: "", content: {}, at: { line: 0, col: 0 } });
  const { text, files, pick: picks } = parcelOf(p.s, a.parcel)?.content ?? {}, beside = !!text && !files && !picks; // (a parcel of words alone: files go along with them)
  const what = a.picked.length && pick ? `: ${a.picked.join(", ")}` : "";
  const why = await take(l, c, beside ? { ...a, files: [], along: a.files.map((x) => ({ path: x })) } : a, { taken: () => postToChat(id, "focus", tr("flow.byWords", { name: l.s.block, msg: said.n, parcel: a.parcel }) + what, { quiet: true, knows: by }) });
  if (why) return `Not taken. ${why}`;
  return `Taken as the user's answer: [${a.parcel}]${what}.`;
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
  for (const m of l.workers.values()) { m.inbox = []; if (end) stopMember(m); m.gone = true; } // (nothing starts it again)
  log(`workflow [${l.tab.id}]: run ${l.r.no} is ${l.r.state}`);
  save(l);
  show(l.tab.id);
}
/** by: the AI that stops it; none: the user, by the button. no: the run they saw when they were asked. */
export function stopRun(id: string, by?: string, no?: number): string {
  const f = flows.get(id), l = running(f) ?? (f?.live?.r.state === "cut" ? f.live : undefined);
  if (f?.wish) { f.wish = undefined; show(id); if (!l) return "The start is taken back."; }
  if (!l || (no !== undefined && l.r.no !== no)) return "No run is going on in this tab.";
  const m = by ? memberOf(id, by) : undefined;
  stop(l.r, m ? `by ${fullName(m)}` : "by the user");
  over(l, true);
  tell(l, "flow.stopped", { no: l.r.no }, { quiet: !!m && m === leader(l) });
  return `Run ${l.r.no} is stopped. Its files stay in ${path.relative(l.tab.home, l.dir).replace(/\\/g, "/")}.`;
}
/** The tab closes (its AIs are stopped there). */
export function flowClosed(id: string) {
  const f = flows.get(id), l = running(f);
  if (!f) return;
  if (l) { cut(l.r); over(l, false); }
  closeWatch(f);
  flows.delete(id);
  openings.delete(id);
}

/** The scheme and the run on view, for the AIs' tools. */
export const flowNow = (id: string) => { const f = flows.get(id); return f && { name: f.live && running(f) ? f.live.name : f.name, live: f.live, leader: f.live && nameOf(f.live) }; };
