// The consultations: an AI of a tab asks an expert, its AIs think and talk it over out of sight (turn.ts, council.ts), the one who asked gets one answer. The words between them are carried by Focus. They are no
// members of the tab: nobody waits for them, a move of branches does not see them. Each one who asks has a set of its own of each expert, which remembers its earlier questions until it is let go. All of it is kept
// in .duo/experts of the tab; what is asked from outside of Focus lies in its own data.
import { app } from "electron";
import * as fs from "fs";
import * as path from "path";
import type { Consult, ConsultAsk } from "../../expertTypes";
import type { AiPick, MemberKind } from "../../tabTypes";
import { postToChat } from "../chat/chatMessages";
import { markRead } from "../chat/chatReading";
import { win } from "../core/appState";
import { inFolder } from "../core/folders";
import { log } from "../core/log";
import { freeMemory, LEAST_FREE } from "../core/memory";
import { readJson, writeSafe } from "../core/safeFile";
import { tr, uiLang } from "../core/strings";
import { autoWhen, overSoft } from "../members/autopause";
import { lastPick, subGone } from "../members/subscriptions";
import { memberSend } from "../members/terminalInput";
import { fullName, homeOf, type Member, memberOf, presentIn, projectDirs, type Tab, tabs } from "../tabs/tabs";
import { type Card, card, cardTexts, isOn } from "./cards";
import { next, onlyThoughts, present, readReply, readWay } from "./council";
import { roleWords, turnWords, wayAgain } from "./expertWords";
import { nobody, type Seat, seatsOf, seatsSoon } from "./seats";
import { think, type Thinking } from "./turn";

/** One turn may take so long, the whole consultation so long; the last part of it is kept for the answer. */
export const TIMES = { turn: 10 * 60_000, all: 25 * 60_000, answer: 5 * 60_000, minute: 60_000 };
/** The one who asks may say in how many minutes it needs the answer (MINUTES). In so few there is no time to answer each other: the first thoughts, then the answer. */
const SHORT = 5;
function timesOf({ minutes }: ConsultAsk): { turn: number; all: number; answer: number; talk: boolean } {
  if (!minutes) return { ...TIMES, talk: true };
  const all = minutes * TIMES.minute, talk = minutes > SHORT, answer = all * (talk ? 0.3 : 0.5);
  return { all, answer, talk, turn: Math.min(TIMES.turn, talk ? all * 0.4 : all - answer) };
}
/** Of the time that is left the one who writes the answer gets this part: when it is not done by then, the next one still can. */
const WRITES = 0.6;
/** So many consultations at the same time in the whole Focus (of a tab one), so many questions of a tab may wait, so many of a tab are kept. */
const MOST = 2, WAIT_MOST = 5, KEEP = 50;
const TICK_MS = 3000;

/** Whose questions they are: a tab's, or those of the AIs outside of Focus. These have no terminal to be told in, no chat, and no conversation Focus knows of: they come for the answer themselves. dir: where the questions are kept. */
export interface Host { id: string; dir: string; tab?: Tab }
/** An AI outside of Focus that asks, by the name it gives itself: each name has its own set. dirs: what may be read for its question. */
export interface Outsider { host: Host; id: string; name: string; dirs: string[] }
export const OUTSIDE = "outside";
export const outside = (): Host => ({ id: OUTSIDE, dir: path.join(app.getPath("userData"), "experts", OUTSIDE) });
const ofTab = (t: Tab): Host => ({ id: t.id, dir: path.join(t.home, ".duo", "experts"), tab: t });
const hostOf = (m: Member | Outsider): Host => ("host" in m ? m.host : ofTab(m.tab));

/** told: the one who asked knows how it ended; dirs: of a question from outside, what may be read for it; ways: the answer chooses one of them. */
type Ask = ConsultAsk & { told?: true; dirs?: string[]; ways?: string[] };
/** What the experts take from the one who asked: its subscription, where its work lies. */
interface Like { kind?: MemberKind; sub?: string; dirs: string[] }
/** In a run of the tab's workflow: of a participant, or a step an expert does itself (no mid: which of the tab's AIs it is now). */
interface InFlow { run: number; mid?: string }
/** The experts of one who asked: session - its conversation then, talks - theirs, by their seats; flow, like: of a workflow, there the run says how long they are kept (flow/run.ts) and looks itself how a question ended. */
interface Kept { by: { id: string; name: string }; session?: string; flow?: InFlow; like?: Like; expert: { id: string; name: string }; asks: Ask[]; talks: Record<string, { id: string; sub?: string }>; gone?: true }
interface Book { host: Host; last: number; sets: Kept[] }
interface Run { ask: Ask; turns: Set<Thinking>; over?: true }

const books = new Map<string, Book>(), runs = new Map<string, Run>(); // by the host
const typed = new WeakMap<Ask, string>(); // the line that says it is over, on its way into the terminal
const isOpen = (a: Ask) => a.state === "queued" || a.state === "thinking";
const asksIn = (b: Book) => b.sets.flatMap((set) => set.asks.map((ask) => ({ b, set, ask })));
const fileOf = (o: Host) => path.join(o.dir, "consults.json");

/** What is kept of them. What was at work when Focus closed is over: it does not begin a second time by itself, the one who asked is told. */
function bookOf(o: Host): Book {
  const has = books.get(o.id);
  if (has) return has;
  const kept = readJson<{ last: number; sets: Kept[] }>(fileOf(o), (v) => Array.isArray(v?.sets)).value, b: Book = { host: o, last: kept?.last ?? 0, sets: kept?.sets ?? [] };
  books.set(o.id, b);
  const open = asksIn(b).filter((x) => isOpen(x.ask));
  for (const { set, ask } of open) ends(b, set, ask, "failed", tr("expertWhy.restart"));
  if (open.length) keep(b);
  return b;
}
function keep(b: Book) {
  const over = asksIn(b).filter((x) => !isOpen(x.ask) && x.ask.told).sort((x, y) => x.ask.no - y.ask.no);
  for (const { set, ask } of over.slice(0, Math.max(0, asksIn(b).length - KEEP))) set.asks.splice(set.asks.indexOf(ask), 1);
  b.sets = b.sets.filter((s) => s.asks.length);
  try { fs.mkdirSync(b.host.dir, { recursive: true }); writeSafe(fileOf(b.host), JSON.stringify({ last: b.last, sets: b.sets })); } catch (e) { log(`experts [${b.host.id}]: not kept: ${e}`); }
}
/** For the window: without what is Focus's own. */
const viewOf = (b: Book): Consult[] => b.sets.map(({ by, expert, asks, gone, flow }) => ({ by: { ...by, ...(flow && !flow.mid ? { step: true as const } : {}) }, expert, asks: asks.map(({ told: _told, dirs: _dirs, ways: _ways, ...a }) => a), ...(gone ? { gone } : {}) }));
export const consultsOf = (id: string): Consult[] => { const t = tabs.get(id), o = id === OUTSIDE ? outside() : t && ofTab(t); return o ? viewOf(bookOf(o)) : []; };
function changed(b: Book) { keep(b); win?.webContents.send("consults", b.host.id, viewOf(b)); }

/** A question is over (done with a why: there is no one answer, only what each thought): a quiet line in the chat for the user, by whom and for whom, without a word of the answer. The AIs do not get it: the one who asked is told in its terminal. */
function ends(b: Book, s: Kept, a: Ask, state: "done" | "stopped" | "failed", why?: string) {
  Object.assign(a, { state, endAt: Date.now(), ...(why ? { why } : {}) });
  for (const x of a.seats) if (x.state === "thinks") x.state = a.says.some((y) => a.seats[y.seat] === x) ? "said" : "waits";
  if (!b.host.tab) { a.told = true; return; } // (it asks for the answer itself)
  const id = b.host.id, key = (s.flow && !s.flow.mid ? ["main.expertStep", "main.expertStepThoughts", "main.expertStepNone"] : ["main.expertAnswered", "main.expertThoughts", "main.expertSilent"])[why === undefined ? 0 : state === "done" ? 1 : 2], line = postToChat(id, "focus", tr(key, { expert: s.expert.name, name: s.by.name }), { quiet: true, consult: a.no });
  if (typeof line !== "string") for (const m of presentIn(b.host.tab)) markRead(id, m.id, [line.n]);
}
/** Ends a question that is open, with the programs that think about it. */
function cut(b: Book, s: Kept, a: Ask, why: string) {
  const r = runs.get(b.host.id);
  if (r?.ask === a) { r.over = true; runs.delete(b.host.id); for (const t of r.turns) t.stop(); }
  ends(b, s, a, "stopped", why);
}

// ---- who asked ----

/** The conversation that asked is there no more: the AI left, or began a new one, which knows nothing of the question. */
function strange(b: Book, s: Kept): boolean {
  if (!b.host.tab || s.flow) return false;
  const m = memberOf(b.host.id, s.by.id);
  if (m && !s.session && m.session) s.session = m.session; // (it was not known yet when it asked)
  return !m || (!!s.session && s.session !== m.session);
}
/** Its experts forget it. quiet: nobody is there to be told how an open question ended. */
function letGo(b: Book, s: Kept, why: string, quiet: boolean) {
  for (const a of s.asks) { if (isOpen(a)) cut(b, s, a, why); if (quiet) a.told = true; }
  s.gone = true;
  s.talks = {};
}
const setOf = (b: Book, m: Member | Outsider, expert: string) => b.sets.find((s) => !s.gone && s.by.id === m.id && s.expert.id === expert && !strange(b, s));

/** The one line that wakes the one who asked, in its terminal: the others of the tab do not see it. */
const lineOf = (s: Kept, a: Ask) => (onlyThoughts(a) ? `[Focus experts] ${s.expert.name} came to no common answer to your question #${a.no}, but what each thought is there: read it with expert_answer(${a.no}).`
  : a.state === "done" ? `[Focus experts] ${s.expert.name} answered your question #${a.no}: read it with expert_answer(${a.no}).`
  : a.state === "stopped" ? `[Focus experts] Your question #${a.no} to ${s.expert.name} was stopped, there is no answer: ${a.why}. Do not ask it again by yourself: decide on your own and go on.`
  : `[Focus experts] Your question #${a.no} to ${s.expert.name} came to nothing: ${a.why}. Decide on your own and go on.`);
function tell(b: Book): boolean {
  let news = false;
  for (const { set, ask } of asksIn(b)) {
    if (isOpen(ask) || ask.told || set.flow) continue;
    const m = memberOf(b.host.id, set.by.id), line = typed.get(ask);
    if (!m || strange(b, set)) { ask.told = news = true; continue; }
    if (line && !m.inbox.includes(line)) { ask.told = news = true; continue; } // its Enter is in
    if (line || !m.pty || !m.up) continue;
    typed.set(ask, lineOf(set, ask));
    memberSend(m, lineOf(set, ask));
  }
  return news;
}
/** It has heard how it ended by a tool: no line about it any more. */
function toldBy(b: Book, m: Member, a: Ask) {
  const at = m.inbox.indexOf(typed.get(a) ?? "");
  if (at > 0 || (at === 0 && Date.now() - (m.sentAt ?? 0) > 1000)) m.inbox.splice(at, 1); // (the first one may be going in right now)
  if (a.told) return;
  a.told = true;
  keep(b);
}

/** An AI of the tab waits for advice: cut off now, it would get none. */
export const waitsForAdvice = (m: Member) => { const b = books.get(m.tab.id); return !!b && b.sets.some((s) => (s.flow ? s.flow.mid : s.by.id) === m.id && s.asks.some(isOpen)); };
/** Steps of a workflow that experts are at now. */
export const stepsNow = (id: string) => (books.get(id)?.sets ?? []).flatMap((s) => (s.flow && !s.flow.mid && s.asks.some(isOpen) ? [{ kind: s.asks.find(isOpen)!.seats[0].kind, name: s.expert.name }] : []));

/** A look at all open tabs: who has gone, who is to be told, what may begin. */
export function sweep() {
  for (const b of books.values()) {
    let news = false;
    for (const s of b.sets) if (!s.gone && strange(b, s)) { letGo(b, s, tr("expertWhy.askerGone"), true); news = true; }
    if (tell(b) || news) changed(b);
  }
  pump();
}
let clock: NodeJS.Timeout | undefined;
/** A tab is open: what was answered while its AIs were away is told now. */
export function wakeConsults(t: Tab) {
  const o = ofTab(t);
  if (fs.existsSync(o.dir)) bookOf(o);
  startClock();
}
function startClock() {
  if (!clock) { clock = setInterval(sweep, TICK_MS); clock.unref(); }
}
/** The tab closes (at the quit of Focus also what is asked from outside). atQuit: Focus too, the next start says that they were interrupted. */
export function consultsClosed(id: string, atQuit: boolean) {
  const b = books.get(id), r = runs.get(id);
  if (!b) return;
  if (atQuit) { if (r) { r.over = true; runs.delete(id); for (const t of r.turns) t.stop(); } }
  else if (b.sets.some((s) => !s.gone)) { // (a run may go on when the tab is open again: its experts remember as long as its participants do)
    for (const s of b.sets) if (s.flow) { for (const a of s.asks) if (isOpen(a)) cut(b, s, a, tr("expertWhy.tabClosed")); } else if (!s.gone) letGo(b, s, tr("expertWhy.tabClosed"), false);
    keep(b);
  }
  books.delete(id);
  if (!atQuit) pump();
}

// ---- the consultation ----

/** Those that wait, in the order they were asked: one of a tab, one from outside, two in all; beside another one only while there is memory for more programs. */
function pump() {
  for (const w of [...books.values()].flatMap(asksIn).filter((x) => x.ask.state === "queued").sort((x, y) => x.ask.at - y.ask.at)) {
    if (runs.size >= MOST || (runs.size && freeMemory() < LEAST_FREE)) return;
    if (!runs.has(w.b.host.id)) void consult(w.b, w.set, w.ask);
  }
}
/** The subscription of an adviser: that of the one who asked if they are of one kind, else the one a new tab would take. */
function pickOf(kind: MemberKind, m: Pick<Like, "kind" | "sub">): AiPick { const own: AiPick | undefined = m.kind === kind ? { kind, sub: m.sub } : undefined; return own && !subGone(own) ? own : lastPick(kind); }
const limitOf = (ai: AiPick) => { const over = overSoft(ai); if (!over.length) return undefined; const top = over.reduce((a, b) => (b.resets > a.resets ? b : a)); return tr("expertWhy.limit", { pct: Math.round(top.pct), time: autoWhen(top.resets, uiLang()) }); };
/** Who can come now: its program, its model, and that the limits of its subscription are not at the line where the AIs of a tab are paused. */
const seatsNow = async (c: Card, m: Pick<Like, "kind" | "sub">): Promise<Seat[]> => (await seatsOf(c, (k) => pickOf(k, m).sub)).map((s) => { const full = s.missing ? undefined : limitOf(pickOf(s.kind, m)); return full ? { ...s, missing: full } : s; });
/** The team as it is known at once, for what is shown: with its limits, under the subscriptions a run would take. */
export const teamNow = (c: Card): Seat[] => seatsSoon(c).map((s) => ({ ...s, missing: s.missing ?? limitOf(pickOf(s.kind, {})) }));
/** Till when nobody of a team can think because of the limits, in seconds of the clock; undefined: somebody can, or it is not the limits that hold them. */
export function limitTill(id: string): number | undefined {
  const tills = seatsSoon(card(id)).flatMap((s) => (s.missing ? [] : [Math.max(0, ...overSoft(pickOf(s.kind, {})).map((w) => w.resets))]));
  return tills.length && tills.every(Boolean) ? Math.min(...tills) : undefined;
}
const talkKey = (i: number, s: Seat) => `${i}:${s.kind}:${s.model ?? ""}`;
/** Where the work of the one who asked lies, and the folders of the files it named elsewhere. */
function dirsOf(own: string[], files: string[]): string[] {
  const dirs = own.filter((d) => fs.existsSync(d));
  for (const f of files) { const d = isDir(f) ? f : path.dirname(f); if (fs.existsSync(d) && !dirs.some((x) => inFolder(x, d))) dirs.push(d); }
  return dirs.filter((d, i) => !dirs.some((x, j) => j !== i && inFolder(x, d) && (j < i || !inFolder(d, x)))); // (one within another is there already)
}
const like = (m: Member): Like => ({ kind: m.kind, sub: m.sub, dirs: [homeOf(m), ...projectDirs(m)] });
const likeOf = (b: Book, s: Kept, a: Ask): Like => { const m = s.like || !b.host.tab ? undefined : memberOf(b.host.id, s.by.id); return s.like ?? (m ? like(m) : { dirs: b.host.tab ? [b.host.tab.home] : a.dirs ?? [] }); };
const isDir = (f: string) => { try { return fs.statSync(f).isDirectory(); } catch { return false; } };

async function consult(b: Book, set: Kept, ask: Ask) {
  const r: Run = { ask, turns: new Set() }, asker = () => likeOf(b, set, ask), name = `experts [${b.host.id}] #${ask.no}`;
  let from = Date.now();
  runs.set(b.host.id, r);
  Object.assign(ask, { state: "thinking", startedAt: from });
  log(`${name}: ${set.expert.id} begins, asked by ${set.by.id}`);
  changed(b);
  let why: string | undefined;
  const time = timesOf(ask);
  try {
    const c = card(set.expert.id), seats = await seatsNow(c, asker());
    if (r.over) return;
    from = Date.now(); // (who can come was asked of the programs themselves: that is not their time to think)
    ask.seats = seats.map((s) => ({ kind: s.kind, name: s.name, state: s.missing ? "out" : "waits", ...(s.missing ? { why: s.missing } : {}) }));
    for (;;) {
      const left = from + time.all - Date.now(), talkTill = left - time.answer, n = next(ask, !time.talk || talkTill < time.turn / 3); // (a round there is hardly time for would only make them drop out)
      if ("over" in n) { if (n.over === "nobody") why = nobody(ask.seats.map((s) => ({ kind: s.kind, name: s.name, missing: s.why ?? "?" }))); break; }
      if (left <= 0) { why = tr("expertWhy.timeout", { min: Math.round(time.all / 60_000) }); break; }
      const ms = n.k !== "answer" ? Math.min(time.turn, talkTill) : Math.min(TIMES.turn, present(ask).length > 1 ? left * WRITES : left);
      await Promise.all(n.seats.map((i) => turn(b, set, r, c, seats, i, n.k, n.round, ms, asker)));
      if (r.over) return;
    }
  } catch (e) { why = e instanceof Error ? e.message : String(e); }
  if (r.over) return;
  runs.delete(b.host.id);
  ends(b, set, ask, why === undefined || ask.says.some((s) => s.text) ? "done" : "failed", why);
  log(`${name}: ${ask.state}${why ? `, ${why}` : ""}, ${Math.round((Date.now() - from) / 1000)} s`);
  tell(b);
  changed(b);
  pump();
}
/** One of them speaks, or drops out. */
async function turn(b: Book, set: Kept, r: Run, c: Card, seats: Seat[], i: number, k: "first" | "reply" | "answer", round: number, ms: number, asker: () => Like) {
  const s = seats[i], a = r.ask, shown = a.seats[i], ai = pickOf(s.kind, asker()), key = talkKey(i, s), out = (why: string) => { Object.assign(shown, { state: "out", why }); delete set.talks[key]; changed(b); };
  const full = limitOf(ai), till = Date.now() + ms;
  if (full) { out(full); return; }
  if (set.talks[key] && set.talks[key].sub !== ai.sub) delete set.talks[key]; // (another login does not have it)
  shown.state = "thinks";
  changed(b);
  const names = a.seats.map((x) => x.name), dirs = dirsOf(asker().dirs, a.files), before = set.asks.filter((x) => x.no < a.no);
  let again = 0; // its answer did not say which way the work goes
  for (;;) {
    const talk = set.talks[key]?.id, ms = Math.max(1000, till - Date.now()), t = think({ kind: s.kind, sub: ai.sub, model: s.model, effort: s.effort, talk, rules: roleWords(c, names, i, a.seats.map((x) => x.state !== "out")), text: again && talk ? wayAgain(a.ways!, ms) : turnWords(a, i, k, { dirs, names, anew: !talk, before, ways: a.ways, ms }), dirs, ms });
    r.turns.add(t);
    const said = await t.done;
    r.turns.delete(t);
    if (r.over) return;
    if ("why" in said) {
      if (said.lost && talk) { delete set.talks[key]; continue; } // its conversation is gone: it is told all of it in a new one
      out(said.why);
      return;
    }
    if (said.talk) set.talks[key] = { id: said.talk, ...(ai.sub ? { sub: ai.sub } : {}) };
    if (k === "answer" && a.ways && !readWay(said.text, a.ways)) { if (again++) { out(tr("expertWhy.noWay")); return; } continue; }
    a.says.push({ seat: i, k, round, at: Date.now(), ...(k === "reply" ? readReply(said.text) : { text: said.text }) });
    shown.state = "said";
    changed(b);
    return;
  }
}

// ---- what the AIs and the user do ----

/** A question is put. The number, or why it was not taken. */
export async function askExpert(m: Member | Outsider, id: string, question: string, files: string[], minutes?: number): Promise<Put | string> {
  const b = bookOf(hostOf(m)), own = "host" in m ? undefined : m;
  if (asksIn(b).filter((x) => x.ask.state === "queued" && !x.set.flow).length >= WAIT_MOST) return tr("expertWhy.queue", { n: WAIT_MOST });
  return put(b, id, question, files, own ? like(own) : { dirs: (m as Outsider).dirs }, (name) => {
    if (own?.gone) return undefined;
    let set = setOf(b, m, id);
    if (!set) b.sets.push((set = { by: { id: m.id, name: "host" in m ? m.name : fullName(m) }, ...(own?.session ? { session: own.session } : {}), expert: { id, name }, asks: [], talks: {} }));
    return set;
  }, { ...(minutes ? { minutes } : {}), ...("host" in m ? { dirs: m.dirs } : {}) });
}
/** One of a workflow asks. key: stays the same as long as it is to be remembered; here: false when nobody waits for it any more; ways: the answer has to choose one of them. */
export interface FlowAsker extends InFlow { key: string; name: string; like: Like; here(): boolean; ways?: string[] }
/** The questions of a workflow all come to their turn, however many wait. */
export function askInFlow(t: Tab, who: FlowAsker, id: string, question: string, files: string[], minutes?: number): Promise<Put | string> {
  const b = bookOf(ofTab(t));
  return put(b, id, question, files, who.like, (name) => {
    if (!who.here()) return undefined;
    let set = b.sets.find((s) => !s.gone && s.flow?.run === who.run && s.by.id === who.key && s.expert.id === id);
    if (!set) b.sets.push((set = { by: { id: who.key, name: who.name }, expert: { id, name }, asks: [], talks: {} }));
    return Object.assign(set, { flow: { run: who.run, ...(who.mid ? { mid: who.mid } : {}) }, like: who.like });
  }, { ...(minutes ? { minutes } : {}), ...(who.ways ? { ways: who.ways } : {}) });
}
/** dirs: where they may read for it. */
export interface Put { no: number; name: string; seats: Seat[]; waits: boolean; dirs: string[] }
/** set: the experts of the one who asks; undefined: it is there no more. */
async function put(b: Book, id: string, question: string, files: string[], from: Like, setFor: (name: string) => Kept | undefined, more: Pick<Ask, "ways" | "dirs" | "minutes">): Promise<Put | string> {
  const c = card(id), { name } = cardTexts(c);
  if (!isOn(id)) return tr("expertWhy.off");
  const seats = await seatsNow(c, from), none = nobody(seats);
  if (none) return none;
  const set = books.get(b.host.id) === b ? setFor(name) : undefined;
  if (!set) return tr("expertWhy.askerGone");
  const no = ++b.last;
  set.asks.push({ no, ...more, question, files, at: Date.now(), state: "queued", says: [], seats: seats.map((s) => ({ kind: s.kind, name: s.name, state: s.missing ? "out" : "waits", ...(s.missing ? { why: s.missing } : {}) })) });
  startClock();
  pump();
  const waits = set.asks.find((a) => a.no === no)?.state === "queued";
  if (waits) changed(b);
  return { no, name, seats, waits, dirs: dirsOf(from.dirs, files) };
}
/** A question of this very AI, of the conversation it is in now; nobody else's. */
export function ownAsk(m: Member | Outsider, no: number): { ask: ConsultAsk; expert: string; heard(): void } | undefined {
  const b = bookOf(hostOf(m)), x = asksIn(b).find((y) => y.ask.no === no && y.set.by.id === m.id && !strange(b, y.set));
  return x && { ask: x.ask, expert: x.set.expert.name, heard: () => { if (!("host" in m)) toldBy(b, m, x.ask); } };
}
/** A question of a workflow, for the run that waits for its answer. heard: it knows how it ended. */
export function flowAsk(t: Tab, no: number): { ask: ConsultAsk; expert: string; ways?: string[]; over: boolean; heard(): void } | undefined {
  const b = bookOf(ofTab(t)), x = asksIn(b).find((y) => y.ask.no === no && !!y.set.flow);
  return x && { ask: x.ask, expert: x.set.expert.name, ways: x.ask.ways, over: !isOpen(x.ask), heard: () => { if (!x.ask.told) { x.ask.told = true; keep(b); } } };
}
/** Nobody waits for this answer any more. */
export function dropFlowAsk(t: Tab, no: number, why: string) {
  const b = bookOf(ofTab(t)), x = asksIn(b).find((y) => y.ask.no === no && !!y.set.flow);
  if (!x || (x.ask.told && !isOpen(x.ask))) return;
  if (isOpen(x.ask)) cut(b, x.set, x.ask, why);
  x.ask.told = true;
  changed(b);
  pump();
}
/** The experts of a run forget: all of them, or those of one who asked, or one of these. */
export function releaseFlow(id: string, run: number, why: string, key?: string, expert?: string) {
  const b = books.get(id), all = b?.sets.filter((s) => !s.gone && s.flow?.run === run && (key === undefined || s.by.id === key) && (expert === undefined || s.expert.id === expert)) ?? [];
  if (!b || !all.length) return;
  for (const s of all) letGo(b, s, why, true);
  changed(b);
  pump();
}
/** Its experts forget what it asked. false: it has none by this id. */
export function release(m: Member | Outsider, id: string): boolean {
  const b = bookOf(hostOf(m)), set = setOf(b, m, id);
  if (!set) return false;
  const open = set.asks.filter(isOpen);
  letGo(b, set, tr("expertWhy.released"), false);
  for (const a of open) a.told = true; // (it does it itself)
  changed(b);
  pump();
  return true;
}
/** The user's "Stop"; with other words that of the one who asked. */
export function stopConsult(id: string, no: number, why = tr("expertWhy.byUser")) {
  const b = books.get(id), x = b && asksIn(b).find((y) => y.ask.no === no && isOpen(y.ask));
  if (!b || !x) return;
  cut(b, x.set, x.ask, why);
  log(`experts [${id}] #${no}: ${why}`);
  tell(b);
  changed(b);
  pump();
}
