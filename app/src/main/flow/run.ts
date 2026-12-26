// The workflows of the tabs: the scheme that is open in each, its run, the participants at work. The rules of the course are in
// engine.ts; here the AIs are started and called, their limits and failures are seen to, the parcels are kept in the tab's folder.
import * as fs from "fs";
import * as path from "path";
import type { FlowCall, FlowFile, FlowGiven, FlowKind, FlowRun, FlowScheme, FlowShot } from "../../flowTypes";
import { postToChat } from "../chat/chatMessages";
import { saveTabState, tabState } from "../chat/chatState";
import { win } from "../core/appState";
import { inFolder } from "../core/folders";
import { log } from "../core/log";
import { commonBinDirs, findExecutable } from "../core/processes";
import { writeSafe } from "../core/safeFile";
import { tr, uiLang } from "../core/strings";
import { memberMark } from "../members/agentRules";
import { autoStop, autoWhen, autoWindows, overSoft, pauseLines } from "../members/autopause";
import { findCodex } from "../members/codexProgram";
import { findGemini } from "../members/geminiProgram";
import { pickFor, startMember, stopMember } from "../members/memberLifecycle";
import { asksPerson, helpersOf, isBusy } from "../members/memberState";
import { codexHome } from "../members/subscriptions";
import { memberSend } from "../members/terminalInput";
import type { MemberKind } from "../../tabTypes";
import { fullName, type Member, memberInfo, memberOf, newMember, presentIn, type Tab, tabs } from "../tabs/tabs";
import { begin, callOf, give, type Gift, made, parcelOf, pickFrom, refusal, squareOf, stop, toAsk, wrongIn } from "./engine";
import { findFlow, shownFile, tabRoot } from "./places";
import { openScheme, type Scheme } from "./scheme";
import { faultLine } from "./words";
import { answerWords, callWords, goOnWords, nudgeWords, workerRules } from "./workerWords";

/** A run under way, or the last one, still on view. */
interface Live {
  tab: Tab; name: string; dir: string; scheme: Scheme; s: FlowScheme; r: FlowRun;
  /** The AI of the chat that started it: it leads, and is told of what happens. */
  by: string;
  workers: Map<string, Member>;
  asks: Map<number, Ask>;
  timer?: NodeJS.Timeout; soon?: NodeJS.Timeout;
}
/** What was done about a call: words - what its participant was told; nudged - told that its turn ended with nothing given; restarted -
 *  its program was started again;
 *  taking - what it gave is being checked; until - its program itself said that the limit is used up, no look before then. */
interface Ask { words?: string; nudged?: true; restarted?: true; taking?: true; until?: number }
interface Flow { name: string; file: string; draft: Scheme; good?: FlowScheme; live?: Live; watch?: fs.FSWatcher; again?: NodeJS.Timeout }

const flows = new Map<string, Flow>();
const LOOK_MS = 2000;
/** A call typed in whose turn never showed: looked at as ended then. */
const LOST_MS = 150_000;

/** Where the scheme lies now; one that is nowhere is expected in the tab's folder. */
const fileOf = (t: Tab, name: string) => findFlow(t.home, name)?.file ?? path.join(tabRoot(t.home), `${name}.ts`);
const runsDir = (t: Tab) => path.join(tabRoot(t.home), "runs");

const KINDS: [FlowKind, RegExp][] = [["image", /\.(png|jpe?g|webp|gif|bmp|avif|svg|heic|heif|tiff?|tga|psd)$/i], ["model", /\.(fbx|glb|gltf|obj|stl|ply|blend|dae|usdz?)$/i],
  ["video", /\.(mp4|webm|mov|mkv|avi)$/i], ["audio", /\.(wav|mp3|ogg|m4a|flac|opus)$/i],
  ["code", /\.(ts|tsx|js|jsx|mjs|cs|py|cpp|cc|c|h|hpp|java|kt|go|rs|rb|php|swift|lua|gd|shader|hlsl|glsl|css|html?|json|ya?ml|xml|toml|sql|sh|ps1|patch|diff|md|txt|csv)$/i]];
const kindOf = (file: string): FlowKind => KINDS.find(([, x]) => x.test(file))?.[0] ?? "any";
const MOST_BYTES = 500 * 1024 * 1024;

/** Files into a folder of the run, under names of their own there; those that lie in it already stay. text: why it did not work. */
function keep(t: Tab, list: string[], dir: string): { files: FlowFile[]; copied: string[] } | string {
  const files: FlowFile[] = [], copied: string[] = [];
  const undo = (why: string) => { drop(copied); return why; };
  for (const raw of list) {
    const src = path.resolve(t.home, raw.trim().replace(/^file:\/\/\/?/, ""));
    let size: number;
    try {
      const st = fs.statSync(src);
      if (!st.isFile()) return undo(`Not a file: ${raw}`);
      size = st.size;
    } catch { return undo(`There is no such file: ${raw}`); }
    if (!size) return undo(`The file is empty: ${raw}`);
    if (size > MOST_BYTES) return undo(`The file is over 500 MB: ${raw}`);
    if (files.some((f) => f.path === src)) return undo(`The same file twice: ${raw}`);
    let to = src;
    if (!inFolder(dir, src)) {
      const { name, ext } = path.parse(src);
      for (let n = 1; ; n++) { to = path.join(dir, n === 1 ? name + ext : `${name}-${n}${ext}`); if (!fs.existsSync(to)) break; }
      try { fs.mkdirSync(dir, { recursive: true }); fs.copyFileSync(src, to); copied.push(to); } catch (e) { return undo(`The file was not copied: ${raw}: ${e instanceof Error ? e.message : e}`); }
    }
    files.push({ name: path.basename(to), path: to, kind: kindOf(to), size });
  }
  return { files, copied };
}
const drop = (list: string[]) => { for (const f of list) try { fs.rmSync(f, { force: true }); } catch { /* it stays */ } };

// ---- what the window shows ----

const running = (f?: Flow) => (f?.live?.r.state === "running" ? f.live : undefined);
export function flowShot(id: string): FlowShot | undefined {
  const t = tabs.get(id), f = flows.get(id);
  if (!t || !f) return undefined;
  const l = f.live, on = running(f), same = !!l && l.scheme.source === f.draft.source;
  return {
    name: on?.name ?? f.name, file: shownFile(t.home, on?.scheme.file ?? f.file), scheme: on?.s ?? f.draft.scheme ?? f.good, faults: on && same ? [] : f.draft.faults,
    ...(l && (on || same) ? { run: l.r } : {}), ...(on && !same ? { changed: true as const } : {}),
    workers: l ? Object.fromEntries([...l.workers].map(([name, m]) => [name, memberInfo(m)])) : {},
  };
}
/** front: the frame comes to the front (an AI opened the scheme or started a run). */
function show(id: string, front = false) { win?.webContents.send("flow", id, flowShot(id), front); }

/** The run as it is kept in its folder: paths from the tab's folder, which may be moved. */
function save(l: Live) {
  const home = l.tab.home, data = { name: l.name, by: l.by, source: l.scheme.source, scheme: l.s, run: l.r };
  try { writeSafe(path.join(l.dir, "run.json"), JSON.stringify(data, (k, v) => (k === "path" && typeof v === "string" ? path.relative(home, v) : v), 1)); }
  catch (e) { log(`workflow [${l.tab.id}]: the run is not saved: ${e}`); }
}
/** The last run of a scheme, from its folder: its results are there to see after Focus was closed. */
function lastRun(t: Tab, name: string, scheme: Scheme): Live | undefined {
  for (const no of runNumbers(t).reverse()) try {
    const dir = path.join(runsDir(t), String(no)), d = JSON.parse(fs.readFileSync(path.join(dir, "run.json"), "utf8"), (k, v) => (k === "path" && typeof v === "string" ? path.resolve(t.home, v) : v));
    if (d.name !== name) continue;
    const r = d.run as FlowRun;
    stop(r, "Focus was closed");
    return { tab: t, name, dir, scheme: { ...scheme, source: String(d.source), code: async () => ({}), end: () => undefined }, s: d.scheme, r, by: String(d.by ?? ""), workers: new Map(), asks: new Map() };
  } catch { /* not a run's folder, or cut */ }
  return undefined;
}
const runNumbers = (t: Tab): number[] => {
  try { return fs.readdirSync(runsDir(t)).filter((n) => /^\d+$/.test(n)).map(Number).sort((a, b) => a - b); } catch { return []; }
};

// ---- a scheme is open ----

/** Builds the scheme's file and shows it. While a run goes on the frame stays with it: another scheme is built and told of only. */
export async function openFlow(t: Tab, name: string, front = true): Promise<Scheme> {
  const id = t.id, file = fileOf(t, name), draft = await openScheme(t.home, file);
  draft.end(); // a run builds it anew, for itself
  if (tabs.get(id) !== t) return draft;
  const was = flows.get(id), on = running(was);
  if (on && on.name !== name) return draft;
  const same = was?.name === name ? was : undefined;
  if (was && !same) closeWatch(was);
  const f: Flow = same ?? { name, file, draft, live: undefined };
  if (f.file !== file) { closeWatch(f); f.file = file; } // now another folder has it
  f.draft = draft;
  f.good = draft.scheme ?? f.good;
  f.live ??= lastRun(t, name, draft);
  flows.set(id, f);
  watch(t, f);
  if (tabState(id).flow !== name) { tabState(id).flow = name; saveTabState(id); }
  show(id, front);
  return draft;
}
function closeWatch(f: Flow) { f.watch?.close(); f.watch = undefined; clearTimeout(f.again); }
/** An edit of the open scheme shows by itself. */
function watch(t: Tab, f: Flow) {
  if (f.watch) return;
  try {
    f.watch = fs.watch(path.dirname(f.file), (_e, file) => {
      if (file && String(file).normalize("NFC") !== path.basename(f.file).normalize("NFC")) return;
      clearTimeout(f.again);
      f.again = setTimeout(() => {
        if (flows.get(t.id) !== f) return;
        let now = "";
        try { now = fs.readFileSync(fileOf(t, f.name), "utf8").replace(/^\uFEFF/, ""); } catch { /* being written, or gone */ }
        if (now !== f.draft.source) void openFlow(t, f.name, false);
      }, 400);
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

/** The work begins. A string: why it does not. */
export async function startRun(t: Tab, name: string, by: string, input: { text: string; files: string[] }): Promise<Live | string> {
  const busy = running(flows.get(t.id));
  if (busy) return `Run ${busy.r.no} of "${busy.name}" is going on in this tab, led by ${nameOf(busy)}: one at a time. workflow_state shows where it is.`;
  if (starting.has(t.id)) return "Another run is just being started in this tab.";
  starting.add(t.id);
  try {
    const shown = await openFlow(t, name);
    if (!shown.scheme) return [`Not started: the scheme is not built.`, ...shown.faults.map((f) => faultLine(f, shownFile(t.home, shown.file)))].join("\n");
    const missing = [...new Set(shown.scheme.ais.filter((a) => !program[a.kind]()).map((a) => a.kind))];
    if (missing.length) return `Not started: these programs are not on this computer: ${missing.join(", ")}. Installed: ${installed().join(", ") || "none"}. Give those participants another AI in the scheme.`;
    const no = (runNumbers(t).at(-1) ?? 0) + 1, dir = path.join(runsDir(t), String(no));
    const kept = keep(t, input.files, path.join(dir, "input"));
    if (typeof kept === "string") { fs.rmSync(dir, { recursive: true, force: true }); return `Not started. ${kept}`; }
    const wrong = wrongIn(parcelOf(shown.scheme, shown.scheme.input)!, { text: input.text, files: kept.files });
    const scheme = wrong ? undefined : await openScheme(t.home, fileOf(t, name)); // the build this run stays with, its process with it
    if (wrong || !scheme?.scheme || tabs.get(t.id) !== t) {
      scheme?.end();
      fs.rmSync(dir, { recursive: true, force: true });
      return wrong ? `Not started. The input ${wrong} Ask the user for what is missing, do not make it up.` : "Not started: the file has just changed.";
    }
    fs.mkdirSync(dir, { recursive: true });
    const f = flows.get(t.id)!;
    Object.assign(f, { draft: scheme, good: scheme.scheme });
    t.workers = [];
    const l: Live = { tab: t, name, dir, scheme, s: scheme.scheme, r: begin(scheme.scheme, no, { text: input.text.trim(), files: kept.files }), by, workers: new Map(), asks: new Map() };
    f.live = l;
    l.timer = setInterval(() => look(l), LOOK_MS);
    log(`workflow [${t.id}]: run ${no} of "${name}" begins`);
    step(l);
    show(t.id, true);
    return l;
  } finally { starting.delete(t.id); }
}
const starting = new Set<string>();
/** The task of the last run of a scheme, to do it again. */
export function lastInput(t: Tab, name: string): { text: string; files: string[] } | undefined {
  const l = flows.get(t.id)?.live, r = (l?.name === name ? l : lastRun(t, name, { faults: [], file: "", source: "", code: async () => ({}), end: () => undefined }))?.r.givens[0];
  return r && { text: r.text, files: r.files.map((f) => f.path) };
}

/** Who leads the run: the AI that started it; if it left, the next one of the chat. */
const leader = (l: Live): Member | undefined => memberOf(l.tab.id, l.by) ?? presentIn(l.tab)[0];
const nameOf = (l: Live) => { const m = leader(l); return m ? fullName(m) : "nobody"; };
/** A line in the chat: for the one who leads the run, it wakes to it; quiet: for the record. */
function tell(l: Live, key: string, vars: Record<string, string | number>, o: { quiet?: boolean; images?: string[] } = {}) {
  const to = leader(l);
  postToChat(l.tab.id, "focus", tr(key, { name: l.s.block, ...vars }), { quiet: o.quiet || !to, ...(to && !o.quiet ? { to: [to.id] } : {}), images: o.images });
}
const squareName = (l: Live, c: FlowCall) => { const q = squareOf(l.s, c.square)!; return q.who ? `${q.who}: ${q.what}` : q.what; };

/** The AI of a participant: made at its first call, it lives to the end of the run. */
function workerOf(l: Live, name: string): Member {
  const has = l.workers.get(name);
  if (has) return has;
  const t = l.tab, ai = l.s.ais.find((a) => a.name === name)!, sub = pickFor(ai.kind, t.id, l.by).sub;
  const m = newMember(t, { id: `w${workerSeq++}`, kind: ai.kind, name: ai.name, tint: [...l.workers.values()].filter((x) => x.kind === ai.kind).length, sub });
  m.knows.set("", t.moves ?? 0);
  m.worker = {
    model: ai.model, effort: ai.effort, rules: "",
    moved: () => { clearTimeout(l.soon); l.soon = setTimeout(() => look(l), 300); },
    failed: (why) => { for (const c of l.r.calls) if (squareOf(l.s, c.square)!.who === name && c.state !== "done" && (c.state === "open" || l.asks.has(c.id))) trouble(l, c, "failed", why); },
  };
  m.worker.rules = workerRules(ai, l.s, { mark: memberMark(m), home: t.home, program: codexHome(sub) });
  l.workers.set(name, m);
  (t.workers ??= []).push(m);
  return m;
}
let workerSeq = 1;

/** Until when its account's limit holds an AI (unix seconds): before a call from the line where the AIs of the chat pause too; hard:
 *  in the middle of one, from the line where they are stopped. */
function heldTill(m: Member, hard = false): number | undefined {
  const lines = pauseLines(), over = hard ? autoWindows(m).filter((w) => w.pct >= (lines[w.kind].on ? lines[w.kind].at[1] : 100)) : overSoft(m, lines);
  return over.length ? Math.max(...over.map((w) => w.resets)) : undefined;
}
const free = (m: Member) => !m.inbox.length && !isBusy(m) && !asksPerson(m) && !helpersOf(m);

function trouble(l: Live, c: FlowCall, k: NonNullable<FlowCall["trouble"]>["k"], text: string) {
  c.trouble = { k, text, at: Date.now() };
  log(`workflow [${l.tab.id}]: run ${l.r.no}, call ${c.id} stands: ${k}`);
  if (k !== "limit") tell(l, "flow.stuck", { square: squareName(l, c), why: text.length > 700 ? `${text.slice(0, 699)}…` : text });
  save(l);
  show(l.tab.id);
}
function held(l: Live, c: FlowCall, m: Member, till: number) {
  if (c.trouble?.k === "limit") return;
  const time = autoWhen(till, uiLang());
  tell(l, "flow.limit", { who: m.name, time }, { quiet: true });
  trouble(l, c, "limit", time);
}

/** Every call whose time has come is made. */
function step(l: Live) {
  if (l.r.state !== "running") return;
  for (const c of toAsk(l.s, l.r)) {
    const who = squareOf(l.s, c.square)!.who;
    if (!who) { Object.assign(c, { state: "open", askedAt: Date.now() }); tell(l, "flow.yourTurn", { square: squareName(l, c) }, { quiet: true }); continue; }
    if (l.asks.has(c.id) || c.trouble?.k === "failed") continue;
    const m = workerOf(l, who), till = heldTill(m);
    if (!free(m)) continue; // its turn's end comes back here
    if (till) { held(l, c, m, till); continue; }
    c.trouble = undefined;
    l.asks.set(c.id, {});
    void ask(l, c, m);
  }
  save(l);
  show(l.tab.id);
}
const callDir = (l: Live, c: FlowCall) => path.join(l.dir, `call-${c.id}`);

async function ask(l: Live, c: FlowCall, m: Member) {
  let note = "", refs: string[] = [];
  if (squareOf(l.s, c.square)!.asks) {
    const a = await l.scheme.code("call", l.r, c), v = a.value as { note?: unknown; refs?: unknown } | string | undefined;
    if (l.r.state !== "running") return;
    if (a.fault) { trouble(l, c, "failed", `onCall: ${faultLine(a.fault, shownFile(l.tab.home, l.scheme.file))}`); return; }
    note = typeof v === "string" ? v : typeof v?.note === "string" ? v.note : "";
    refs = typeof v === "object" && Array.isArray(v?.refs) ? v.refs.map((f) => path.resolve(l.tab.home, String(f))) : [];
  }
  const dir = callDir(l, c);
  fs.mkdirSync(dir, { recursive: true });
  Object.assign(c, { state: "open", askedAt: Date.now() });
  const words = callWords(l.s, l.r, c, dir, note, refs), a = l.asks.get(c.id);
  if (a) a.words = words;
  memberSend(m, words);
  if (!m.pty) startMember(m);
  save(l);
  show(l.tab.id);
}

/** A look at the calls under way: limits, programs that stopped, turns that ended with nothing given. */
function look(l: Live) {
  if (l.r.state !== "running") return;
  for (const c of l.r.calls) {
    const who = squareOf(l.s, c.square)!.who, m = l.workers.get(who), a = l.asks.get(c.id);
    if (c.state !== "open" || !who || !m || !a || a.taking) continue;
    if (c.trouble?.k === "limit") {
      if (heldTill(m) || (a.until ?? 0) > Date.now() / 1000) {
        if (!heldTill(m, true) || !isBusy(m)) continue;
        if (Date.now() - c.trouble.at < 40_000) autoStop(m); else stopMember(m); // no stop reaches it: its program ends
        continue;
      }
      c.trouble = undefined;
      a.nudged = a.until = undefined;
      memberSend(m, goOnWords(c, "Your usage limit renewed."));
      if (!m.pty) startMember(m, true);
      show(l.tab.id);
      continue;
    }
    const hard = heldTill(m, true);
    if (hard && m.pty && isBusy(m)) { autoStop(m); held(l, c, m, hard); continue; }
    if (c.trouble) continue; // the one who leads was told
    if (!m.pty) {
      if (a.restarted) { trouble(l, c, "failed", tr("flow.programStopped", { who: m.name })); continue; }
      a.restarted = true;
      if (!m.inbox.length) memberSend(m, goOnWords(c, "Your program stopped and was started again.", a.words));
      startMember(m, true);
      continue;
    }
    // its turn with this call has ended: it was typed in after the call was made, began and is over
    if (!m.sentAt || m.sentAt < (c.askedAt ?? 0) || !free(m)) continue;
    if ((m.turns ?? 0) - (m.sentTurns ?? 0) < 2 && Date.now() - m.sentAt < LOST_MS) continue;
    if (m.limitAt) a.until = Math.max(Date.now() / 1000 + 900, ...autoWindows(m).filter((w) => w.pct > 90).map((w) => w.resets));
    const till = heldTill(m) ?? a.until;
    if (till) { held(l, c, m, till); continue; }
    if (a.nudged) { trouble(l, c, "silent", tr("flow.silent")); continue; }
    a.nudged = true;
    memberSend(m, nudgeWords(l.s, c));
  }
  if (toAsk(l.s, l.r).some((c) => c.trouble?.k !== "failed" && !l.asks.has(c.id) && ready(l, c))) step(l);
}
/** A waiting call may be made: its participant is free, and its limit does not hold it (or that is not said yet). */
function ready(l: Live, c: FlowCall): boolean {
  const m = l.workers.get(squareOf(l.s, c.square)!.who);
  return !m || (free(m) && (c.trouble?.k !== "limit" || !heldTill(m)));
}
/** New numbers of the accounts' limits came, or the person moved the lines. */
export function flowLimits() { for (const f of flows.values()) if (running(f)) look(f.live!); }

/** Something is given in a call. "" when it was taken, else why not. taken: before anything follows from it. */
async function take(l: Live, c: FlowCall | undefined, g: { parcel: string; text?: string; files?: string[]; picked?: number[] }, taken?: () => void): Promise<string> {
  const a = c && l.asks.get(c.id);
  if (a?.taking) return "What you gave in this call is being checked already: wait for that answer.";
  const early = refusal(l.s, l.r, c, { ...g, files: (g.files ?? []).map((f) => ({ name: path.basename(f), path: f, kind: kindOf(f), size: 1 })) });
  if (early || !c) return early ?? "There is no such call.";
  const kept = keep(l.tab, g.files ?? [], callDir(l, c));
  if (typeof kept === "string") return kept;
  const gift: Gift = { parcel: g.parcel, text: g.text, files: kept.files, picked: g.picked };
  if (squareOf(l.s, c.square)!.checks) {
    if (a) a.taking = true;
    const given: FlowGiven = { ...made(l.s, l.r, c, gift), no: 0, round: l.r.givens.filter((x) => x.parcel === g.parcel).length + 1, at: Date.now() };
    const x = await l.scheme.code("give", l.r, c, given);
    if (a) a.taking = undefined;
    const no = x.fault ? `the scheme's own check failed: ${x.fault.text}` : typeof x.value === "string" ? x.value.trim() : "";
    const late = refusal(l.s, l.r, c, gift); // the run may have been stopped, the call answered from the other side
    if (no || late) drop(kept.copied);
    if (x.fault && !late) trouble(l, c, "failed", `onGive: ${faultLine(x.fault, shownFile(l.tab.home, l.scheme.file))}`);
    if (no || late) return no || late!;
  }
  give(l.s, l.r, c, gift);
  l.asks.delete(c.id);
  log(`workflow [${l.tab.id}]: run ${l.r.no}, call ${c.id} gave a parcel`);
  taken?.();
  if (l.r.state !== "running") finish(l); else step(l);
  return "";
}

/** workflow_give of a participant. */
export async function giveByWorker(id: string, by: string, call: number, g: { parcel: string; text: string; files: string[]; picked: number[]; cannot: string }): Promise<string> {
  const l = running(flows.get(id)), m = l && [...l.workers.values()].find((x) => x.id === by);
  if (!l || !m) return "The run is over: nothing more is taken. End your turn.";
  const c = callOf(l.r, call), mine = l.r.calls.filter((x) => x.state === "open" && squareOf(l.s, x.square)!.who === m.name);
  if (!c || squareOf(l.s, c.square)!.who !== m.name) return `Call ${call} is not yours. Yours now: ${mine.map((x) => x.id).join(", ") || "none, end your turn"}.`;
  if (g.cannot) {
    if (c.state !== "open") return `Call ${call} is closed already. End your turn.`;
    trouble(l, c, "cannot", g.cannot);
    return "The one who leads the workflow is told. The call stays open: end your turn, the answer comes here.";
  }
  const why = await take(l, c, g);
  return why ? `Not taken. ${why}` : `Taken: [${g.parcel}]. End your turn now, without a summary.`;
}
/** The user's answer at their square, by a button of the frame. */
export async function giveByPerson(id: string, call: number, g: { parcel: string; text?: string; files?: string[]; picked?: number[] }): Promise<string> {
  const l = running(flows.get(id)), c = l && callOf(l.r, call);
  if (!l) return tr("flow.over");
  if (!c || squareOf(l.s, c.square)!.who !== "") return tr("flow.answered");
  return c.state === "done" ? tr("flow.answered") : take(l, c, g);
}
/** workflow_answer: the user's decision told in the chat (message: its number), or the leader's word to a participant that stands. */
export async function answerByAi(id: string, by: string, a: { call: number; message?: number; parcel: string; text: string; files: string[]; picked: number[] }): Promise<string> {
  const l = running(flows.get(id)), c = l && callOf(l.r, a.call);
  if (!l) return "No run is going on in this tab.";
  if (!c || c.state === "done") return `Call ${a.call} ${c ? "is closed already" : "is not there"}. Open: ${l.r.calls.filter((x) => x.state === "open").map((x) => x.id).join(", ") || "none"}.`;
  const who = squareOf(l.s, c.square)!.who, m = l.workers.get(who);
  if (who) {
    if (c.state !== "open" || !m) return `Call ${a.call} has not reached ${who}: ${c.trouble?.text ?? "it waits for its turn"}. Correct the scheme and start the run again.`;
    if (!a.text.trim()) return "text is empty: say what the participant needs to go on.";
    c.trouble = undefined;
    const ask = l.asks.get(c.id);
    if (ask) ask.nudged = undefined;
    memberSend(m, answerWords(c, a.text.trim()));
    if (!m.pty) startMember(m, true);
    show(id);
    return `${who} got your words and goes on with call ${c.id}.`;
  }
  const said = tabState(id).msgs.find((x) => x.n === a.message);
  if (!said || said.from !== "user") return "Not answered: this square is the user's. message is the number of the user's own chat message with their decision; without one ask them, or leave it to the buttons in the Workflow frame.";
  if (said.at < (c.askedAt ?? 0)) return `Not answered: the user wrote #${said.n} before this square began to wait, so it is not about what lies there now. Ask them.`;
  const pick = pickFrom(l.s, l.r, c, parcelOf(l.s, a.parcel) ?? { name: "", content: {}, at: { line: 0, col: 0 } });
  const what = a.picked.length && pick ? `: ${a.picked.join(", ")}` : "";
  const why = await take(l, c, a, () => postToChat(id, "focus", tr("flow.byWords", { name: l.s.block, msg: said.n, parcel: a.parcel }) + what, { quiet: true, knows: by }));
  if (why) return `Not taken. ${why}`;
  return `Taken as the user's answer: [${a.parcel}]${what}.`;
}

/** The work left the block: the AIs' programs end, what they wrote stays on view. */
function finish(l: Live) {
  over(l, true);
  const last = l.r.givens.at(-1)!;
  tell(l, "flow.done", { no: l.r.no }, { images: last.files.filter((f) => f.kind === "image").slice(0, 6).map((f) => f.path) });
}
function over(l: Live, end: boolean) {
  clearInterval(l.timer);
  clearTimeout(l.soon);
  l.scheme.end();
  for (const m of l.workers.values()) { m.inbox = []; if (end) stopMember(m); }
  log(`workflow [${l.tab.id}]: run ${l.r.no} is ${l.r.state}`);
  save(l);
  show(l.tab.id);
}
/** by: the AI that stops it; none: the user, by the button. */
export function stopRun(id: string, by?: string): string {
  const l = running(flows.get(id));
  if (!l) return "No run is going on in this tab.";
  const m = by ? memberOf(id, by) : undefined;
  stop(l.r, m ? `by ${fullName(m)}` : "by the user");
  over(l, true);
  tell(l, "flow.stopped", { no: l.r.no }, { quiet: !!m });
  return `Run ${l.r.no} is stopped. Its files stay in ${path.relative(l.tab.home, l.dir).replace(/\\/g, "/")}.`;
}
/** The tab closes (its AIs are stopped there). */
export function flowClosed(id: string) {
  const f = flows.get(id), l = running(f);
  if (!f) return;
  if (l) { stop(l.r, "Focus was closed"); over(l, false); }
  closeWatch(f);
  flows.delete(id);
}

/** The scheme and the run on view, for the AIs' tools. */
export const flowNow = (id: string) => { const f = flows.get(id); return f && { name: f.live && running(f) ? f.live.name : f.name, live: f.live, leader: f.live && nameOf(f.live) }; };
