// Export and import of a tab: its own folder in one .zip, streamed both ways (a big folder never sits in memory),
// optionally with its AIs' conversations ("memory") and a small manifest under __focus/. No electron here: tabTransfer.ts gives
// the places (the tabs' root, Claude's and Codex's folders) and turns the error and note codes into words.
//
// The archive: <folder>/... = the tab's folder without its .tmp, Focus's temporary shots, version views, node_modules, the
// projects' branch copies and the heavy folders the person left out; its .duo/state.json keeps the paths inside the folder as "<duo>/..." (the new place fills them
// in); __focus/manifest.json = format, title, folder, when, the AIs' sessions and their last work; __focus/claude/<id>.jsonl
// (+ <id>/) = a Claude's conversation; __focus/codex/rollout-*.jsonl = a Codex's. Files of the tab that are the same are in it once, the manifest names the others.
import * as crypto from "crypto";
import { once } from "events";
import * as fs from "fs";
import * as path from "path";
import * as readline from "readline";
import { Readable, Transform } from "stream";
import { pipeline } from "stream/promises";
import { pathToFileURL } from "url";
import * as yauzl from "yauzl";
import { boardUses, BOARD_DIR, BOARD_OLD, BOARD_SCENE } from "../board/boardStore";
import { manyNamed } from "../core/folders";
import { newest } from "../core/safeFile";
import { RUNS, runsOf, settleRuns, unfinishedRuns } from "../flow/runsAlong";
import type { AiMemory, HeavyPart, MemberKind, PartChoice, RunsAlong, RunsChoice } from "../../tabTypes";
import { DOT_GIT, GitFolders, isNetwork, namesCopy, noProject, ownResult, withoutNetwork } from "./importGuards";
import { LongZip } from "./longZip";
import { alike, eachOnce, repeated, type SameFile, sameFiles } from "./sameFiles";
import { SCRATCH, SCRATCH_SEEN } from "./tabScratch";
import { goesAlong, heavyParts } from "./tabWeight";

/** The newest format that is read; an archive of a newer one is refused (a newer Focus made it). 2: it names files that are the same as others (same). */
const FORMAT = 2;
const MANIFEST = "__focus/manifest.json";
/** The root of the tab's own paths in an exported state.json. It is written in archives already made, as are the other
 *  marks below: they stay as they are. */
const ROOT_MARK = "<duo>";
/** Left out: the folder for temporary things, Focus's temporary shots, version views, the old shots folder and the chat's thumbnails (remade when missing),
 *  from the top of the tab's folder; node_modules anywhere. */
const SKIP_TOP = new Set([SCRATCH, ".duo/tmp", ".duo/versions", ".duo/shots", ".duo/chat/thumbs"]);
const SKIP_ANY = new Set(["node_modules"]);
/** Already compressed: stored as they are. */
const STORED = /\.(jpe?g|png|gif|webp|avif|heic|mp[34]|m4a|aac|webm|mov|mkv|ogg|opus|zip|7z|gz|tgz|bz2|xz|zst|rar|jar|pdf|woff2?|pack)$/i;

export interface AgentMemory { session: string; at: number; file: string }
export interface ArchiveManifest {
  format: number; app: string; focusVersion: string; title: string; folder: string; exportedAt: string; sourceDir: string;
  /** Every AI's conversation, those of the participants of unfinished workflow runs too; claude and codex: an archive with one of each. */
  memory?: (AgentMemory & { kind: Kind })[];
  claude?: AgentMemory; codex?: AgentMemory;
  /** The unfinished workflow runs that stayed where the archive was made: what they are about. */
  runsLeft?: string[];
  /** Files that are not in the archive: each is the same as another one of the tab. */
  same?: SameFile[];
  /** Files (besides state.json) whose paths into the tab's folder were written as "<duo>…" (the board's links, if any). */
  rebased?: string[];
}
type Kind = "claude" | "codex";
/** Where the AIs keep their conversations: Claude's projects folder (~/.claude/projects) and Codex's home (~/.codex). */
/** Where the AIs' programs keep their conversations. subs: the folder of each subscription added beside the computer's own login. */
export interface AgentHomes { claudeProjects: string; codexHome: string; subs?: Record<string, string> }
/** A note for the user after an import or export (tabTransfer.ts words it): claudeKept, codexKept, claudeFailed, ... */
export interface Note { code: string; vars?: Record<string, string | number> }
/** A refusal (tabTransfer.ts words it): notTab, newer, unsafe, encrypted, noSpace, badZip, notTabFolder. */
export class TransferError extends Error {
  constructor(public code: string, public vars: Record<string, string | number> = {}) { super(code); }
}

// ---------- the agents' conversations ----------

/** Claude keeps a folder's conversations in <projects>/<the folder's path with every other character as "-">. */
export const claudeProjectDir = (root: string, folder: string) => path.join(root, path.resolve(folder).replace(/[^a-zA-Z0-9]/g, "-"));

const validId = (v: unknown): string | undefined =>
  typeof v === "string" && /^[A-Za-z0-9][A-Za-z0-9._-]{3,100}$/.test(v) ? v : undefined;

/** Claude's conversation file by its id: the folder's own place first, else wherever Claude has it. */
function findClaudeSession(root: string, id: string, prefer?: string): string | undefined {
  const name = `${id}.jsonl`;
  if (prefer) { const p = path.join(claudeProjectDir(root, prefer), name); if (fs.existsSync(p)) return p; }
  try {
    for (const d of fs.readdirSync(root)) { const p = path.join(root, d, name); if (fs.existsSync(p)) return p; }
  } catch { /* no Claude data */ }
  return undefined;
}

/** Codex's session file by its id: sessions/YYYY/MM/DD/rollout-<time>-<id>.jsonl. */
export function findCodexRollout(codexHome: string, id: string): string | undefined {
  const walk = (d: string, depth: number): string | undefined => {
    let list: fs.Dirent[] = [];
    try { list = fs.readdirSync(d, { withFileTypes: true }); } catch { return undefined; }
    for (const e of list) {
      const p = path.join(d, e.name);
      if (e.isFile() && e.name.endsWith(`${id}.jsonl`)) return p;
      if (e.isDirectory() && depth < 3) { const r = walk(p, depth + 1); if (r) return r; }
    }
    return undefined;
  };
  return walk(path.join(codexHome, "sessions"), 0);
}

/** The AIs in a tab's state (those who left are not carried) and their conversations' ids. */
function aisOf(st: Record<string, unknown>): { kind: MemberKind; name: string; id?: string; sub?: string }[] {
  if (!Array.isArray(st.members)) return [{ kind: "claude", name: "", id: validId(st.claudeSession) }, { kind: "codex", name: "", id: validId(st.codexSession) }];
  return (st.members as Record<string, unknown>[]).filter((m) => m && !m.gone && (m.kind === "claude" || m.kind === "codex" || m.kind === "gemini" || m.kind === "grok"))
    .map((m) => ({ kind: m.kind as MemberKind, name: typeof m.name === "string" ? m.name : "", id: validId(m.session), ...(typeof m.sub === "string" ? { sub: m.sub } : {}) }));
}
/** The conversations an archive can carry: Claude's and Codex's are files of their own; Gemini's and Grok's stay with their programs. */
const carried = (kind: MemberKind): kind is Kind => kind === "claude" || kind === "codex";
function sessionsOf(st: Record<string, unknown>): { kind: Kind; id: string; sub?: string }[] {
  return aisOf(st).filter((x): x is { kind: Kind; name: string; id: string } => !!x.id && carried(x.kind));
}
/** ... and those of the participants of its unfinished workflow runs whom the work may still come to. */
const stillTalk = (runs: ReturnType<typeof runsOf>) => runs.talks.filter((x) => !x.done).filter((x): x is { kind: Kind; id: string; sub?: string } => !!validId(x.id) && carried(x.kind));
/** Finds the conversations' files. Where the AIs keep them is read through once, at the first that is not in the folder's own place: a tab may have dozens of participants. */
function sessionFinder(homes: AgentHomes, dir: string): (s: { kind: Kind; id: string; sub?: string }) => Promise<string | undefined> {
  const lists = new Map<string, Promise<string[]>>(), all = (root: string, deep: number) => {
    if (!lists.has(root)) lists.set(root, namesUnder(root, deep));
    return lists.get(root)!;
  };
  return async (s) => {
    const own = s.sub ? homes.subs?.[s.sub] : undefined;
    if (s.sub && !own) return undefined; // its subscription is deleted, its conversations with it
    if (s.kind === "codex") return (await all(path.join(own ?? homes.codexHome, "sessions"), 3)).find((f) => f.endsWith(`${s.id}.jsonl`));
    const root = own ? path.join(own, "projects") : homes.claudeProjects, name = `${s.id}.jsonl`, here = path.join(claudeProjectDir(root, dir), name);
    return fs.existsSync(here) ? here : (await all(root, 1)).find((f) => path.basename(f) === name);
  };
}
/** The .jsonl files so many folders deep under this one. */
async function namesUnder(root: string, deep: number): Promise<string[]> {
  let list: fs.Dirent[] = [];
  try { list = await fs.promises.readdir(root, { withFileTypes: true }); } catch { return []; }
  return (await Promise.all(list.map(async (e) => (e.isDirectory() ? (deep ? namesUnder(path.join(root, e.name), deep - 1) : []) : e.name.endsWith(".jsonl") ? [path.join(root, e.name)] : [])))).flat();
}

// ---------- the folder's own paths ----------

const winLike = process.platform === "win32" || process.platform === "darwin";
const key = (p: string) => (winLike ? path.resolve(p).toLowerCase() : path.resolve(p));

/** Paths inside the tab's folder become "<duo>/..." (messages' own words stay as written). */
function rebaseOut(v: unknown, from: string): unknown {
  if (typeof v === "string") {
    if (v.length > 1000 || /[\r\n]/.test(v) || !path.isAbsolute(v)) return v;
    const k = key(v), f = key(from);
    if (k === f) return ROOT_MARK;
    if (!k.startsWith(f + path.sep)) return v;
    return ROOT_MARK + "/" + path.resolve(v).slice(path.resolve(from).length + 1).split(path.sep).join("/");
  }
  if (Array.isArray(v)) return v.map((x) => rebaseOut(x, from));
  if (v && typeof v === "object")
    return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, k === "text" || k === "title" ? x : rebaseOut(x, from)]));
  return v;
}

/** "<duo>/..." becomes a path in the tab's new place. */
function rebaseIn(v: unknown, to: string): unknown {
  if (typeof v === "string") {
    if (v === ROOT_MARK) return to;
    if (!v.startsWith(ROOT_MARK + "/")) return v;
    const parts = v.slice(ROOT_MARK.length + 1).split("/").filter((p) => p && p !== "." && p !== "..");
    return path.join(to, ...parts);
  }
  if (Array.isArray(v)) return v.map((x) => rebaseIn(x, to));
  if (v && typeof v === "object")
    return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, k === "text" || k === "title" ? x : rebaseIn(x, to)]));
  return v;
}

/** Files kept as they are except for paths into the tab's folder (the board: its pictures are files in .duo/board/, or
 *  in an older export data inside the scene, written out when it opens; but an item's link may name a file of the tab). */
const TEXT_REBASED = new Set([".duo/board.excalidraw"]);
const reEsc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
/** The tab's folder as it is written in a JSON text: native (escaped), with "/", as a file URL. */
const textForms = (dir: string) => [
  { mark: "<duo>", text: JSON.stringify(dir).slice(1, -1) },
  { mark: "<duo/>", text: dir.split(path.sep).join("/") },
  { mark: "<duo-url>", text: pathToFileURL(dir).href },
];
/** In a JSON text: the tab's folder (followed by a separator, a quote or a URL's end) -> its mark; nothing else changes. */
function textOut(text: string, dir: string): string {
  for (const f of textForms(dir).reverse()) // the URL first: it holds the "/" form
    text = text.replace(new RegExp(reEsc(f.text) + "(?=[\"/#?]|\\\\\\\\)", winLike ? "gi" : "g"), f.mark);
  return text;
}
/** The marks -> the tab's new place. */
function textIn(text: string, dir: string): string {
  for (const f of textForms(dir)) text = text.split(f.mark).join(f.text);
  return text;
}

// ---------- export ----------

/** id: which file it is, of one that has several names. */
interface Item { rel: string; abs: string; size: number; mtime: Date; mode: number; id?: string }

/** So many questions to the disk at once. */
const AT_ONCE = 32;
function gate(free: number) {
  const wait: (() => void)[] = [];
  return async <T>(fn: () => Promise<T>): Promise<T> => {
    if (free) free--; else await new Promise<void>((go) => wait.push(go));
    try { return await fn(); } finally { const next = wait.shift(); if (next) next(); else free++; }
  };
}
/** stop: the walk ends with this signal's error; seen: a file more, of so many bytes. */
export interface WalkOptions { stop?: AbortSignal; seen?: (bytes: number) => void }
/** The files and folders of a tree (rel with "/"), links not followed; skip(rel, name, path) leaves a folder out. */
export async function walkTree(root: string, skip: (rel: string, name: string, abs: string) => boolean, o: WalkOptions = {}) {
  type Dir = { rel: string; mtime: Date };
  const ask = gate(AT_ONCE);
  const walk = async (abs: string, rel: string): Promise<{ files: Item[]; dirs: Dir[] }> => {
    o.stop?.throwIfAborted();
    let list: fs.Dirent[] = [];
    try { list = await ask(() => fs.promises.readdir(abs, { withFileTypes: true })); } catch { /* gone meanwhile */ }
    const all = await Promise.all(list.map(async (e): Promise<{ files: Item[]; dirs: Dir[] }> => {
      const r = rel ? `${rel}/${e.name}` : e.name, a = path.join(abs, e.name), dir = e.isDirectory();
      if (e.isSymbolicLink() || (!dir && !e.isFile())) return NOTHING; // a link (a junction) points outside the tab's own files
      o.stop?.throwIfAborted();
      let st: fs.Stats;
      try { st = await ask(() => fs.promises.stat(a)); } catch { return NOTHING; } // gone meanwhile
      if (dir) {
        if (skip(r, e.name, a)) return NOTHING;
        const in_ = await walk(a, r);
        return { files: in_.files, dirs: [{ rel: r, mtime: st.mtime }, ...in_.dirs] };
      }
      const id = await manyNamed(a, st).catch(() => undefined);
      o.seen?.(st.size);
      return { files: [{ rel: r, abs: a, size: st.size, mtime: st.mtime, mode: st.mode, ...(id ? { id } : {}) }], dirs: [] };
    }));
    return { files: all.flatMap((x) => x.files), dirs: all.flatMap((x) => x.dirs) };
  };
  const { files, dirs } = await walk(root, "");
  return { files, dirs, bytes: sizeOf(files) };
}
const NOTHING = { files: [], dirs: [] };

/** A project branch's copy (git's linked worktree: its .git is a file): it belongs to a repository of this computer. */
export const isCopy = (abs: string) => { try { return fs.statSync(path.join(abs, ".git")).isFile(); } catch { return false; } };
/** A run's copy of its scheme's folder goes whole: the run compares it with what it was. */
const RUNS_COPY = /^workflow\/runs\/\d+\/folder\//;
const leftOut = (rel: string, name: string, abs: string) => (SKIP_ANY.has(name) && !RUNS_COPY.test(rel)) || SKIP_TOP.has(rel) || (!rel.includes("/") && isCopy(abs));

const isRuns = (rel: string) => rel === RUNS || rel.startsWith(`${RUNS}/`);

/** The tab's files for an export: without the heavy folders left out, without the workflow runs if they are to stay; of the board's pictures (.duo/board/) only those its
 *  scene uses, and not the old-format copy of the scene kept when the board moved to picture files. */
async function tabTree(dir: string, choice: PartChoice[] = [], runs: RunsChoice = "all", o: WalkOptions = {}) {
  const part = goesAlong(choice), goes = (rel: string) => (isRuns(rel) ? runs === "all" : part(rel));
  const t = await walkTree(dir, leftOut, o), pics = `.duo/${BOARD_DIR}/`;
  let used = (_file: string) => false;
  try { used = boardUses(fs.readFileSync(path.join(dir, ".duo", BOARD_SCENE), "utf8")); } catch { /* no board */ }
  const files = t.files.filter((f) => goes(f.rel) && f.rel !== `.duo/${BOARD_OLD}` && f.rel !== `.duo/${SCRATCH_SEEN}` && !/^\.duo\/state\.json\../.test(f.rel) && // (its spare copies)
     (!f.rel.startsWith(pics) || used(f.rel.slice(pics.length))));
  return { files, dirs: t.dirs.filter((d) => goes(d.rel)), bytes: sizeOf(files) };
}
const sizeOf = (list: { size: number; id?: string }[]) => eachOnce(list).reduce((s, f) => s + f.size, 0);

/** The conversations' files as they go into the archive, each once: Claude's subagents' talks and big tool results lie beside its own, in a folder named by the id. */
async function memoryFiles(find: ReturnType<typeof sessionFinder>, list: { kind: Kind; id: string; sub?: string }[]) {
  const out: { memory: AgentMemory & { kind: Kind }; files: Item[] }[] = [];
  for (const s of list) {
    const file = await find(s);
    if (!file) continue;
    const st = fs.statSync(file), rel = s.kind === "claude" ? `__focus/claude/${s.id}.jsonl` : `__focus/codex/${path.basename(file)}`;
    if (out.some((x) => x.memory.file === rel)) continue;
    const files: Item[] = [{ rel, abs: file, size: st.size, mtime: st.mtime, mode: st.mode }], extra = path.join(path.dirname(file), s.id);
    if (s.kind === "claude" && fs.existsSync(extra)) for (const f of (await walkTree(extra, () => false)).files) files.push({ ...f, rel: `__focus/claude/${s.id}/${f.rel}` });
    out.push({ memory: { kind: s.kind, session: s.id, at: st.mtimeMs, file: rel }, files });
  }
  return out;
}

/** The subscriptions are this computer's: elsewhere the tab's AIs work under the login they find there. So are the marks of an
 *  autopause: another account has limits of its own (a pause of the person's stays). The alarms go switched off: the tab and its
 *  copy would ring both. */
const withoutSubs = (st: Record<string, unknown>) => {
  const { autoHold, autoLet: _let, ...rest } = st, auto = (autoHold ?? {}) as Record<string, { paused?: boolean; off?: boolean } | undefined>;
  const without = (v: unknown, fn: (mid: string) => boolean) => (v && typeof v === "object" ? Object.fromEntries(Object.entries(v).filter(([mid]) => !fn(mid))) : v);
  const each = (list: unknown, fn: (x: Record<string, unknown>) => object) => (Array.isArray(list) ? list.map((x) => (x && typeof x === "object" ? fn(x) : x)) : list);
  return { ...rest, paused: without(st.paused, (mid) => !!auto[mid]?.paused), off: without(st.off, (mid) => !!auto[mid]?.off), members: each(st.members, (m) => ({ ...m, sub: undefined })),
    alarms: each(st.alarms, (a) => ({ ...a, at: undefined, warned: undefined, missed: undefined, ...(a.ai ? { ai: { ...a.ai, sub: undefined } } : {}) })) };
};

/** What an export of the tab takes: its files' bytes and count with every heavy folder but without its workflow runs, these folders, the bytes of .tmp that stay
 *  here, each of its AIs: whether its conversation can go along, the bytes of these (memory), and its workflow runs. */
export interface ExportInfo { bytes: number; files: number; tmp: number; parts: HeavyPart[]; ais: AiMemory[]; memory: number; runs?: RunsAlong }
/** What is told while it is counted: how much has been seen, what the tab has at all (its AIs, its workflow runs that are not over; none: it has no runs), and every part of the answer once it is known. */
export type ExportSoFar = Partial<ExportInfo> & { seen?: { files: number; bytes: number }; has?: { ais: { kind: MemberKind; name: string }[]; runs?: string[] } };
export async function exportInfo(dir: string, homes: AgentHomes, o: { stop?: AbortSignal; tell?: (x: ExportSoFar) => void } = {}): Promise<ExportInfo> {
  dir = path.resolve(dir);
  let st: Record<string, unknown> = {};
  try { st = JSON.parse(fs.readFileSync(newest(path.join(dir, ".duo", "state.json")), "utf8")); } catch { throw new TransferError("notTabFolder"); }
  const tell = o.tell ?? (() => undefined), mine = runsOf(dir), all = aisOf(st), find = sessionFinder(homes, dir);
  tell({ has: { ais: all.map(({ kind, name }) => ({ kind, name })), ...(fs.existsSync(path.join(dir, RUNS)) ? { runs: mine.names } : {}) } });
  const seen = { files: 0, bytes: 0 };
  const talks = async () => {
    const ais = await Promise.all(all.map(async ({ kind, name, id, sub }) => ({ kind, name, memory: !!id && carried(kind) && !!await find({ kind, id, sub }) })));
    const own = await memoryFiles(find, sessionsOf(st)), others = (await memoryFiles(find, stillTalk(mine))).filter((x) => !own.some((y) => y.memory.file === x.memory.file));
    const weigh = (list: typeof own) => sizeOf(list.flatMap((x) => x.files)), goes = (await Promise.all(stillTalk(mine).map(find))).filter(Boolean).length;
    tell({ ais, memory: weigh(own) });
    return { ais, memory: weigh(own), goes, others: weigh(others) };
  };
  const files = async () => {
    const tree = await tabTree(dir, [], "all", { stop: o.stop, seen: (n) => { seen.files++; seen.bytes += n; tell({ seen }); } });
    const [list, inRuns] = [tree.files.filter((f) => !isRuns(f.rel)), tree.files.filter((f) => isRuns(f.rel))];
    const page = (st.result as { target?: unknown } | undefined)?.target, rel = typeof page === "string" && path.isAbsolute(page) ? path.relative(dir, page) : "";
    const keep = rel && !rel.startsWith("..") && !path.isAbsolute(rel) ? rel.split(path.sep).join("/") : undefined;
    const known = { bytes: sizeOf(list), files: list.length, parts: heavyParts(eachOnce(list), keep) };
    tell(known);
    const again = await repeated(inRuns, o.stop); // (the archive takes them once)
    return { known, inRuns: inRuns.length, runs: sizeOf(inRuns.filter((f) => !again.has(f))) };
  };
  const [talk, f, tmp] = await Promise.all([talks(), files(), walkTree(path.join(dir, SCRATCH), () => false, { stop: o.stop }).then((t) => t.bytes)]);
  const runs = f.inRuns ? { names: mine.names, bytes: f.runs, files: f.inRuns, all: mine.talks.filter((x) => !x.done).length, done: mine.talks.filter((x) => x.done).length, goes: talk.goes, memory: talk.others } : undefined;
  return { ...f.known, tmp, ais: talk.ais, memory: talk.memory, runs };
}

export interface ExportOptions {
  dir: string; out: string; title: string; withMemory: boolean; homes: AgentHomes; focusVersion: string;
  /** The heavy folders and whether each goes along; what is not named goes. */
  parts?: PartChoice[];
  /** The workflow runs; by itself all of them. */
  runs?: RunsChoice;
  /** Files from elsewhere that take a place in the tab's folder there. */
  more?: { rel: string; abs: string }[];
  /** done of total: how far it is (the effort, not the bytes). The files are listed (nothing of the whole yet), those of one size are compared, then all is packed. */
  onProgress?: (done: number, total: number, step: "list" | "compare" | "pack") => void;
  /** The export ends with this signal's error and leaves nothing behind. */
  stop?: AbortSignal;
}

/** One more file takes as long as so many bytes of a file; to compare is that much quicker than to pack. */
const PER_FILE = 64 * 1024, LOOK = 0.25;
/** The tab's folder (and with memory, the agents' conversations) into the .zip at out: written beside it first, the
 *  finished file takes its name only at the end. left: the unfinished workflow runs that stay here. */
export async function exportTab(o: ExportOptions): Promise<{ bytes: number; files: number; skipped: number; ais: AiMemory[]; left: string[] }> {
  const dir = path.resolve(o.dir), folder = path.basename(dir);
  let state: Record<string, unknown>;
  try { state = JSON.parse(fs.readFileSync(newest(path.join(dir, ".duo", "state.json")), "utf8")); } catch { throw new TransferError("notTabFolder"); }
  const stateBuf = Buffer.from(JSON.stringify(rebaseOut(withoutSubs(state), dir)));
  const runs = o.runs ?? "all", list = await tabTree(dir, o.parts, runs, { stop: o.stop, seen: () => o.onProgress?.(0, 1, "list") }), left = runs === "none" ? unfinishedRuns(dir) : [];
  for (const x of o.more ?? []) if (!list.files.some((f) => f.rel === x.rel)) { const { size, mtime, mode } = fs.statSync(x.abs); list.files.push({ ...x, size, mtime, mode }); }
  const manifest: ArchiveManifest = {
    format: 1, app: "Focus", focusVersion: o.focusVersion, title: o.title, folder, exportedAt: new Date().toISOString(), sourceDir: dir, ...(left.length ? { runsLeft: left } : {}),
  };
  const talks = o.withMemory ? await memoryFiles(sessionFinder(o.homes, dir), [...sessionsOf(state), ...(runs === "none" ? [] : stillTalk(runsOf(dir)))]) : [], memory = talks.flatMap((x) => x.files);
  if (talks.length) manifest.memory = talks.map((x) => x.memory);
  // the board goes byte for byte, unless it names files of the tab by their full path (those follow the new place)
  const rebased = new Map<string, Buffer>();
  for (const f of list.files) {
    if (!TEXT_REBASED.has(f.rel)) continue;
    try {
      const text = fs.readFileSync(f.abs, "utf8"), out = textOut(text, dir);
      if (out !== text) rebased.set(f.rel, Buffer.from(out));
    } catch { /* read with the rest */ }
  }
  if (rebased.size) manifest.rebased = [...rebased.keys()];
  const pairs = alike(list.files.filter((f) => f.rel !== ".duo/state.json" && !rebased.has(f.rel)));
  const effort = (all: Item[]) => all.reduce((n, f) => n + f.size + PER_FILE, 0), looks = LOOK * pairs.reduce((n, l) => n + sizeOf(l), 0);
  let total = looks + effort(list.files) + effort(memory), done = 0, skipped = 0, files = 0;
  const same = await sameFiles(pairs, (n) => { done += LOOK * n; o.onProgress?.(done, total, "compare"); }, o.stop), twice = new Set(same.map((x) => x.to));
  o.stop?.throwIfAborted();
  total -= effort(list.files.filter((f) => twice.has(f.rel)));
  done = looks;
  const packed = (n: number) => { done += n; o.onProgress?.(done, total, "pack"); };
  if (same.length) Object.assign(manifest, { format: 2, same });
  const part = `${o.out}.part`;
  const long = new LongZip(), zip = long.zip;
  const ws = fs.createWriteStream(part);
  let fail: (e: unknown) => void = () => undefined;
  const finished = new Promise<void>((resolve, reject) => {
    fail = reject;
    ws.on("close", resolve);
    ws.on("error", reject);
    zip.on("error", reject);
    zip.outputStream.on("error", reject);
  });
  zip.outputStream.pipe(ws);
  let reading: Readable | undefined;
  const stopped = () => { reading?.destroy(); fail(o.stop!.reason); };
  o.stop?.addEventListener("abort", stopped);
  /** A file's bytes, counted for the progress; a file gone meanwhile goes in empty. */
  const source = (abs: string): Readable => {
    let src: Readable;
    packed(PER_FILE);
    try { src = fs.createReadStream("", { fd: fs.openSync(abs, "r") }); }
    catch { skipped++; return new Readable({ read() { this.push(null); } }); }
    const count = new Transform({ transform(chunk: Buffer, _e, cb) { packed(chunk.length); cb(null, chunk); } });
    src.on("error", (e) => { count.destroy(e); fail(e); });
    reading = src;
    return src.pipe(count);
  };
  /** false: a name the zip refuses (left out). */
  const add = (fn: () => void) => { try { fn(); return true; } catch { skipped++; return false; } };
  try {
    // folders too: an empty one (git's refs/) must come back
    for (const d of list.dirs) add(() => long.folder(`${folder}/${d.rel}/`, { mtime: d.mtime }));
    for (const f of list.files) {
      const name = `${folder}/${f.rel}`;
      if (twice.has(f.rel)) { files++; continue; }
      const buf = f.rel === ".duo/state.json" ? stateBuf : rebased.get(f.rel);
      if (buf) { if (add(() => zip.addBuffer(buf, name, { mtime: f.mtime }))) files++; done += f.size + PER_FILE; continue; }
      const compress = !STORED.test(f.rel) && !f.rel.startsWith(".git/objects/"); // git's objects are compressed already
      if (add(() => long.file(name, { mtime: f.mtime, mode: f.mode, compress }, () => source(f.abs)))) files++;
    }
    for (const m of memory) long.file(m.rel, { mtime: m.mtime, compress: !STORED.test(m.rel) }, () => source(m.abs));
    long.end(MANIFEST, Buffer.from(JSON.stringify(manifest, null, 2)));
    await finished;
    fs.renameSync(part, o.out);
  } catch (e) {
    finished.catch(() => undefined);
    reading?.destroy();
    if (!ws.closed) await new Promise<void>((gone) => { ws.on("close", () => gone()); ws.destroy(); }); // (one that is open cannot be deleted)
    try { fs.rmSync(part, { force: true, maxRetries: 5, retryDelay: 100 }); } catch { /* stays */ }
    throw e;
  } finally { o.stop?.removeEventListener("abort", stopped); }
  let bytes = 0;
  try { bytes = fs.statSync(o.out).size; } catch { /* just written */ }
  const ais = aisOf(state).map(({ kind, name, id }) => ({ kind, name, memory: !!manifest.memory?.some((m) => m.kind === kind && m.session === id) }));
  return { bytes, files, skipped, ais, left };
}

// ---------- import ----------

async function openZip(file: string): Promise<yauzl.ZipFile> {
  try { return await yauzl.openPromise(file, { lazyEntries: true, autoClose: false, strictFileNames: true, validateEntrySizes: true }); }
  catch (e) { throw zipError(e); }
}
function zipError(e: unknown): TransferError {
  if (e instanceof TransferError) return e;
  const m = String(e instanceof Error ? e.message : e);
  return /relative path|absolute path|invalid characters/i.test(m) ? new TransferError("unsafe") : new TransferError("badZip", { error: m });
}
function readEntries(zf: yauzl.ZipFile): Promise<yauzl.Entry[]> {
  return new Promise((resolve, reject) => {
    const out: yauzl.Entry[] = [];
    zf.on("entry", (e: yauzl.Entry) => { out.push(e); zf.readEntry(); });
    zf.on("end", () => resolve(out));
    zf.on("error", (e) => reject(zipError(e)));
    zf.readEntry();
  });
}
async function readBuffer(zf: yauzl.ZipFile, e: yauzl.Entry, max: number): Promise<Buffer> {
  if (e.uncompressedSize > max) throw new TransferError("badZip", { error: `${e.fileName}: too big` });
  const parts: Buffer[] = [];
  for await (const c of await zf.openReadStreamPromise(e)) parts.push(c as Buffer);
  return Buffer.concat(parts);
}

/** A name in the archive that could reach outside the folder it goes to: refused whole. */
const unsafeName = (n: string) =>
  !n || n.length > 2000 || n.startsWith("/") || /^[A-Za-z]:/.test(n) || /[\\\u0000]/.test(n) ||
  n.replace(/\/$/, "").split("/").some((p) => !p || p === "." || p === "..");
/** A name this system can't have (a Mac's "a:b.txt" on Windows): that file is left out. */
const RESERVED = /^(con|prn|aux|nul|com\d|lpt\d)(\..*)?$/i;
const fitsHere = (rel: string) => process.platform !== "win32" ||
  rel.replace(/\/$/, "").split("/").every((p) => !/[<>:"|?*\u0001-\u001f]/.test(p) && !/[. ]$/.test(p) && !RESERVED.test(p));
/** The place of rel under root, or an error when it would land outside it. */
function inside(root: string, rel: string): string {
  const p = path.resolve(root, ...rel.replace(/\/$/, "").split("/"));
  const r = path.relative(root, p);
  if (!r || r.startsWith("..") || path.isAbsolute(r)) throw new TransferError("unsafe");
  return p;
}

/** The archive's manifest and entries; refuses what is not a tab's export or comes from a newer Focus. */
async function readHead(zf: yauzl.ZipFile): Promise<{ manifest: ArchiveManifest; entries: yauzl.Entry[] }> {
  const entries = await readEntries(zf);
  const me = entries.find((e) => e.fileName === MANIFEST);
  if (!me) throw new TransferError("notTab");
  let m: ArchiveManifest;
  try { m = JSON.parse((await readBuffer(zf, me, 1 << 26)).toString("utf8")); } catch { throw new TransferError("notTab"); }
  if (!m || typeof m.format !== "number" || m.format < 1) throw new TransferError("notTab");
  if (m.format > FORMAT) throw new TransferError("newer", { version: m.focusVersion || "?" });
  if (typeof m.folder !== "string" || unsafeName(m.folder) || m.folder.includes("/")) throw new TransferError("unsafe");
  if (typeof m.title !== "string") m.title = m.folder;
  for (const e of entries) if (unsafeName(e.fileName)) throw new TransferError("unsafe");
  if (entries.some((e) => e.isEncrypted())) throw new TransferError("encrypted");
  return { manifest: m, entries };
}

/** The conversations an archive carries. */
const memoryOf = (m: ArchiveManifest): (AgentMemory & { kind: Kind })[] => (Array.isArray(m.memory) ? m.memory.filter((x) => x && typeof x === "object")
  : [...(m.claude ? [{ ...m.claude, kind: "claude" as const }] : []), ...(m.codex ? [{ ...m.codex, kind: "codex" as const }] : [])]);

const GIT_ANY = /(^|\/)\.git(\/|$)/i;
/** The files that are the same as others in the archive, with what they weigh here; anything but a plain pair of files of the tab is refused with the archive. */
function sameIn(m: ArchiveManifest, entries: yauzl.Entry[]): (SameFile & { size: number })[] {
  if (!Array.isArray(m.same)) return [];
  const sizes = new Map(entries.filter((e) => !e.fileName.endsWith("/")).map((e) => [e.fileName, e.uncompressedSize]));
  return m.same.map((x) => {
    const size = sizes.get(`${m.folder}/${x?.from}`);
    if (typeof x?.to !== "string" || unsafeName(x.to) || GIT_ANY.test(x.to) || STATE_ANY.test(x.to) || size === undefined) throw new TransferError("unsafe");
    return { from: x.from, to: x.to, at: Number(x.at) || 0, size: x.link ? 0 : size, ...(x.link ? { link: true as const } : {}) };
  });
}
/** The state of the tab and its spare copies: no export has these, and one that is newer would be read in its place. */
const STATE_ANY = /^\.duo\/state\.json(\.|$)/i;

/** The archive's git folders, looked through before anything is written. links: the .git files of branches' copies and of submodules whose repository came along, and what they say here; copies: what names
 *  such a copy in its repository, and its .git file. Any other way from one folder to the settings of another is refused with the archive. */
async function gitIn(zf: yauzl.ZipFile, m: ArchiveManifest, entries: yauzl.Entry[], same: SameFile[]): Promise<{ git: GitFolders; links: Map<string, string>; copies: Map<string, string> }> {
  const prefix = `${m.folder}/`, all = entries.flatMap((e) => (e.fileName.startsWith(prefix) && e.fileName !== prefix ? [{ e, rel: e.fileName.slice(prefix.length) }] : []));
  const git = new GitFolders([...all.map((x) => x.rel), ...same.map((x) => x.to)]), links = new Map<string, string>(), copies = new Map<string, string>();
  const text = async (e: yauzl.Entry) => (await readBuffer(zf, e, 1 << 16)).toString("utf8");
  if (git.short || same.some(({ to }) => git.settings(to) || git.leads(to) || GIT_HOOKS.test(git.plain(to)))) throw new TransferError("unsafe");
  for (const { e, rel } of all) {
    const leads = git.leads(rel);
    if (leads === "stray" || (leads && (await text(e)).trim() !== "../..")) throw new TransferError("unsafe");
    if (!DOT_GIT.test(rel)) continue;
    const to = git.named(rel, await text(e), typeof m.sourceDir === "string" ? m.sourceDir : "");
    if (to === undefined) throw new TransferError("unsafe");
    if (!to) continue;
    links.set(rel, `gitdir: ${path.posix.relative(path.posix.dirname(rel), to)}\n`);
    if (namesCopy(git.plain(`${to}/gitdir`))) copies.set(`${to}/gitdir`, rel);
  }
  return { git, links, copies };
}

/** What the archive holds, read without unpacking: title, bytes unpacked, files, whether memory is in it. */
export async function peekTab(file: string): Promise<{ title: string; folder: string; bytes: number; files: number; memory: boolean; exportedAt: string }> {
  const zf = await openZip(file);
  try {
    const { manifest: m, entries } = await readHead(zf), same = sameIn(m, entries);
    await gitIn(zf, m, entries, same); // (one that is refused is refused at once)
    return {
      title: m.title, folder: m.folder, exportedAt: String(m.exportedAt ?? ""), memory: memoryOf(m).length > 0,
      bytes: entries.reduce((s, e) => s + e.uncompressedSize, 0) + sizeOf(same), files: entries.filter((e) => !e.fileName.endsWith("/")).length,
    };
  } finally { zf.close(); }
}

const GIT_HOOKS = /(^|\/)\.git\/(.+\/)?hooks\//i;
/** The folders a repository takes objects from besides its own. */
const GIT_BORROWS = /(^|\/)\.git\/(.+\/)?objects\/info\/alternates$/i;
/** A repository's settings from an archive, without those that name a program (ssh command, hooks, filters, file watcher,
 *  credential helpers, includes...) or a folder of another computer: only what the repository, its remotes and its branches need. */
function plainGitConfig(text: string): string {
  const keep: Record<string, RegExp> = {
    core: /^(repositoryformatversion|filemode|bare|symlinks|ignorecase|logallrefupdates|autocrlf|longpaths|sparsecheckout|sparsecheckoutcone)$/i,
    extensions: /^(objectformat|worktreeconfig)$/i, user: /^(name|email)$/i, remote: /^(url|fetch|pushurl)$/i, branch: /^(remote|merge|rebase)$/i, submodule: /^(url|active)$/i,
  };
  const out: string[] = [];
  let ok: RegExp | undefined;
  for (const l of text.split(/\r?\n/)) {
    const s = /^\s*\[\s*([\w-]+)(?:\s+"((?:[^"\\]|\\.)*)")?\s*\]\s*$/.exec(l);
    if (/^\s*\[/.test(l)) { ok = s ? keep[s[1].toLowerCase()] : undefined; if (ok) out.push(l.trim()); continue; }
    const v = /^\s*([A-Za-z][\w-]*)\s*=\s*(.*)$/.exec(l);
    if (!ok || !v || !ok.test(v[1]) || /\\$/.test(l) || /^"?\s*(ext::|-)/i.test(v[2]) || isNetwork(v[2].replace(/"/g, ""))) continue;
    out.push(`\t${v[1]} = ${v[2]}`);
  }
  return out.join("\n") + "\n";
}

/** A folder name for the tab: the archive's, without characters a folder can't have. */
const folderName = (name: string) =>
  name.replace(/[<>:"/\\|?*\u0000-\u001f]/g, " ").replace(/\s+/g, " ").trim().replace(/[. ]+$/, "").slice(0, 80) || "Focus";

async function renameRetry(from: string, to: string) {
  for (let i = 0; ; i++) {
    try { fs.renameSync(from, to); return; }
    catch (e) {
      const c = (e as NodeJS.ErrnoException).code;
      if (i >= 8 || (c !== "EPERM" && c !== "EBUSY" && c !== "EACCES")) throw e; // a virus scanner holds a new file a moment
      await new Promise((r) => setTimeout(r, 250 * (i + 1)));
    }
  }
}

/** Writes a stream to a new file (never over an existing one). */
async function writeNew(src: Readable, file: string, mode?: number, stop?: AbortSignal) {
  const fd = fs.openSync(file, "wx", mode);
  await pipeline(src, fs.createWriteStream("", { fd }), { signal: stop });
}

/** stop: the import ends with this signal's error and leaves nothing behind (once all is unpacked it is not stopped any more). */
export interface ImportOptions { zip: string; root: string; homes: AgentHomes; onProgress?: (done: number, total: number) => void; stop?: AbortSignal }

/** The archive unpacked as a new tab's folder in the tabs' root (its folder name; taken -> " 2", " 3"...), its paths moved to the
 *  new place; with memory, each agent's conversation where that agent finds it for the new folder, with its last work's
 *  time kept (so the one-day rule decides resume or a fresh start as it would have there). An existing folder or
 *  conversation is never written over. */
export async function importTab(o: ImportOptions): Promise<{ dir: string; title: string; notes: Note[] }> {
  const zf = await openZip(o.zip);
  const notes: Note[] = [];
  let staging: string | undefined;
  try {
    const { manifest: m, entries } = await readHead(zf);
    const prefix = `${m.folder}/`;
    const same = sameIn(m, entries), total = entries.reduce((s, e) => s + e.uncompressedSize, 0) + sizeOf(same);
    const { git, links, copies } = await gitIn(zf, m, entries, same);
    fs.mkdirSync(o.root, { recursive: true });
    try {
      const fsInfo = await fs.promises.statfs(o.root);
      const free = fsInfo.bavail * fsInfo.bsize;
      if (free < total + 64 * 1024 * 1024) throw new TransferError("noSpace", { need: total, free });
    } catch (e) { if (e instanceof TransferError) throw e; /* unknown: try anyway */ }
    let done = 0;
    const counted = (s: Readable) => s.pipe(new Transform({
      transform(chunk: Buffer, _e, cb) { done += chunk.length; o.onProgress?.(done, total); cb(staging && o.stop?.aborted ? o.stop.reason : null, chunk); },
    }));
    // unpacked beside the tabs' folders under a hidden name first: a failed import leaves nothing, the list never shows half a tab
    staging = path.join(o.root, `.import-${crypto.randomBytes(4).toString("hex")}`);
    fs.mkdirSync(staging);
    let left = 0;
    for (const e of entries) {
      o.stop?.throwIfAborted();
      if (!e.fileName.startsWith(prefix) || e.fileName === prefix) continue;
      const rel = e.fileName.slice(prefix.length);
      if (!fitsHere(rel)) { left++; continue; }
      const inGit = git.plain(rel), link = links.get(rel);
      if (GIT_HOOKS.test(inGit)) continue; // programs git would run by itself: never from an archive
      if (STATE_ANY.test(rel) && rel !== ".duo/state.json") continue;
      if (namesCopy(inGit) || (DOT_GIT.test(rel) && link === undefined)) continue; // (written below for the copies that came along; the files of one whose repository did not come without git)
      const target = inside(staging, rel);
      if (rel.endsWith("/")) { fs.mkdirSync(target, { recursive: true }); continue; }
      fs.mkdirSync(path.dirname(target), { recursive: true });
      if (rel === ".duo/state.json") { // as it came ("<duo>/..."): the real place is known after the move
        const buf = await readBuffer(zf, e, 1 << 30);
        try { JSON.parse(buf.toString("utf8")); } catch { throw new TransferError("notTab"); }
        fs.writeFileSync(target, buf, { flag: "wx" });
        done += buf.length;
      } else if (link !== undefined || git.settings(rel) || GIT_BORROWS.test(inGit)) {
        const buf = await readBuffer(zf, e, 1 << 20), text = buf.toString("utf8");
        fs.writeFileSync(target, link ?? (git.settings(rel) ? plainGitConfig(text) : text.split("\n").filter((l) => !isNetwork(l)).join("\n")), { flag: "wx" });
        done += buf.length;
      } else {
        const unixMode = (e.externalFileAttributes >>> 16) & 0o777;
        await writeNew(counted(await zf.openReadStreamPromise(e)), target, process.platform !== "win32" && unixMode ? unixMode | 0o600 : undefined, o.stop);
      }
      try { const t = e.getLastModDate(); fs.utimesSync(target, t, t); } catch { /* the time is not essential */ }
    }
    for (const x of same) {
      o.stop?.throwIfAborted();
      const source = inside(staging, x.from), target = inside(staging, x.to);
      if (!fitsHere(x.to) || !fs.existsSync(source)) { left++; continue; }
      fs.mkdirSync(path.dirname(target), { recursive: true });
      const at = x.at / 1000;
      if (!x.link || !await fs.promises.link(source, target).then(() => true, () => false)) { await fs.promises.copyFile(source, target, fs.constants.COPYFILE_EXCL); try { fs.utimesSync(target, at, at); } catch { /* the time is not essential */ } }
      done += x.size;
      o.onProgress?.(done, total);
    }
    // (none of them is to be written to, or they would no longer be the same: after all are there, for one source may have many)
    for (const x of same) if (x.link) try { fs.chmodSync(inside(staging, x.to), 0o444); } catch { /* a disk without such marks */ }
    const stateFile = path.join(staging, ".duo", "state.json");
    if (!fs.existsSync(stateFile)) throw new TransferError("notTab");
    if (left) notes.push({ code: "namesLeft", vars: { n: left } });
    const stayed = (Array.isArray(m.runsLeft) ? m.runsLeft : []).filter((x) => typeof x === "string").slice(0, 40).map((x) => x.slice(0, 80));
    if (stayed.length) notes.push({ code: "runsStayed", vars: { names: stayed.join(", ") } });
    // its place: the archive's folder name, never over an existing folder
    const base = path.join(o.root, folderName(m.folder));
    let dir = base;
    for (let i = 2; fs.existsSync(dir); i++) dir = `${base} ${i}`;
    await renameRetry(staging, dir);
    staging = undefined;
    for (const [at, rel] of copies) try { fs.writeFileSync(inside(dir, at), `${inside(dir, rel).split(path.sep).join("/")}\n`); } catch { /* git says so when it is asked for the copies */ }
    // the conversations first: an AI goes on only with one that came along, not with one another tab here has already
    const own = new Set<string>(), kept: string[] = [];
    for (const a of memoryOf(m)) {
      const said = await (a.kind === "claude" ? placeClaude : placeCodex)(zf, entries, a, dir, o.homes, counted);
      if (!said.length) own.add(a.session); else if (said.every((x) => x.code.endsWith("Kept"))) kept.push(a.session);
      notes.push(...said.filter((x) => !notes.some((y) => y.code === x.code && y.vars?.error === x.vars?.error))); // (a workflow has many participants)
    }
    const used = usedElsewhere(kept, o.root, dir, m.sourceDir);
    for (const id of kept) if (!used.has(id)) own.add(id);
    settleRuns(dir, own);
    // the chat's images and clips, the result's page: "<duo>/..." -> the new place (the state keeps its old time)
    const sf = path.join(dir, ".duo", "state.json");
    try {
      const at = fs.statSync(sf).mtime;
      const came = JSON.parse(fs.readFileSync(sf, "utf8")), st = rebaseIn({ ...(withoutNetwork(came) as object), result: came.result }, dir) as Record<string, unknown>; // (in this order: the tabs' own place may be on another computer)
      placeHere(st, dir);
      ownResult(st, dir);
      fs.writeFileSync(sf, JSON.stringify(onlyOwn(withoutSubs(st), own)));
      fs.utimesSync(sf, at, at);
    } catch (e) { notes.push({ code: "stateFailed", vars: { error: String(e instanceof Error ? e.message : e) } }); }
    for (const rel of Array.isArray(m.rebased) ? m.rebased : []) { // the board's links to the tab's files, if it had any
      if (typeof rel !== "string" || !TEXT_REBASED.has(rel)) continue;
      try {
        const f = inside(dir, rel), at = fs.statSync(f).mtime;
        fs.writeFileSync(f, textIn(fs.readFileSync(f, "utf8"), dir));
        fs.utimesSync(f, at, at);
      } catch (e) { notes.push({ code: "stateFailed", vars: { error: String(e instanceof Error ? e.message : e) } }); }
    }
    return { dir, title: m.title || path.basename(dir), notes };
  } catch (e) {
    if (staging) try { fs.rmSync(staging, { recursive: true, force: true, maxRetries: 3, retryDelay: 200 }); } catch { /* stays hidden */ }
    throw o.stop?.aborted ? o.stop.reason : zipError(e);
  } finally { zf.close(); }
}

/** An AI without a conversation of its own here starts from the chat's summary. */
function onlyOwn(st: Record<string, unknown>, own: Set<string>): Record<string, unknown> {
  const has = (v: unknown) => typeof v === "string" && own.has(v);
  for (const k of ["claudeSession", "codexSession"]) if (!has(st[k])) delete st[k];
  if (Array.isArray(st.members)) for (const x of st.members) if (x && typeof x === "object" && !has(x.session)) delete x.session;
  return st;
}
/** In which of these conversations another tab of this computer works, its chat or an unfinished run: two of them in one would write over each other. */
function usedElsewhere(ids: string[], root: string, dir: string, source: unknown): Set<string> {
  const used = new Set<string>();
  if (!ids.length) return used;
  let near: string[] = [];
  try { near = fs.readdirSync(root).map((d) => path.join(root, d)); } catch { /* none */ }
  for (const d of [...near, ...(typeof source === "string" && !isNetwork(source) ? [source] : [])]) {
    if (key(d) === key(dir)) continue;
    const talks = new Set(runsOf(d).talks.map((x) => x.id));
    let state = "";
    try { state = fs.readFileSync(path.join(d, ".duo", "state.json"), "utf8"); } catch { /* no tab */ }
    for (const id of ids) if (talks.has(id) || state.includes(`"${id}"`)) used.add(id);
  }
  return used;
}

/** A project the tab worked in that is not on this computer, or that is no project: the tab opens in its own folder. */
function placeHere(st: Record<string, unknown>, dir: string) {
  const p = st.place as { repo?: unknown; project?: unknown } | undefined, at = p?.repo ?? p?.project;
  if (p && (typeof at !== "string" || !path.isAbsolute(at) || noProject(at, dir) || !fs.existsSync(at))) delete st.place;
}

const errText = (e: unknown) => String(e instanceof Error ? e.message : e);
const timeOf = (a: AgentMemory, e: yauzl.Entry) => (Number.isFinite(a.at) && a.at > 0 ? new Date(a.at) : e.getLastModDate());

/** Claude's conversation into the new folder's place in Claude's projects (its subagents' folder beside it). */
async function placeClaude(zf: yauzl.ZipFile, entries: yauzl.Entry[], a: AgentMemory, dir: string, homes: AgentHomes,
  counted: (s: Readable) => Readable): Promise<Note[]> {
  const id = validId(a.session);
  const main = id && entries.find((e) => e.fileName === `__focus/claude/${id}.jsonl`);
  if (!id || !main) return [{ code: "claudeMissing" }];
  if (findClaudeSession(homes.claudeProjects, id)) return [{ code: "claudeKept" }];
  const made: string[] = [];
  try {
    const to = claudeProjectDir(homes.claudeProjects, dir);
    fs.mkdirSync(to, { recursive: true });
    const file = path.join(to, `${id}.jsonl`);
    made.push(file);
    await writeNew(counted(await zf.openReadStreamPromise(main)), file);
    const pre = `__focus/claude/${id}/`;
    for (const e of entries) {
      if (!e.fileName.startsWith(pre) || e.fileName.endsWith("/")) continue;
      const rel = e.fileName.slice(pre.length);
      if (!fitsHere(rel)) continue;
      const target = inside(path.join(to, id), rel);
      if (fs.existsSync(target)) continue;
      fs.mkdirSync(path.dirname(target), { recursive: true });
      made.push(target);
      await writeNew(counted(await zf.openReadStreamPromise(e)), target);
    }
    const t = timeOf(a, main);
    fs.utimesSync(file, t, t); // its last work: the one-day rule reads it
    return [];
  } catch (e) { // half a conversation would be taken for the whole one by the next import
    for (const f of made) try { fs.rmSync(f, { force: true }); } catch { /* stays */ }
    return [{ code: "claudeFailed", vars: { error: errText(e) } }];
  }
}

/** Codex's session into today's folder of Codex's sessions; the folder it was recorded in becomes the new one. */
async function placeCodex(zf: yauzl.ZipFile, entries: yauzl.Entry[], a: AgentMemory, dir: string, homes: AgentHomes,
  counted: (s: Readable) => Readable): Promise<Note[]> {
  const id = validId(a.session), name = path.posix.basename(String(a.file ?? ""));
  const main = id && /^rollout-[A-Za-z0-9._-]+\.jsonl$/.test(name) && name.endsWith(`${id}.jsonl`)
    ? entries.find((e) => e.fileName === `__focus/codex/${name}`) : undefined;
  if (!id || !main) return [{ code: "codexMissing" }];
  if (findCodexRollout(homes.codexHome, id)) return [{ code: "codexKept" }];
  const n = new Date(), p2 = (x: number) => String(x).padStart(2, "0");
  const day = path.join(homes.codexHome, "sessions", String(n.getFullYear()), p2(n.getMonth() + 1), p2(n.getDate()));
  const file = path.join(day, name);
  try {
    fs.mkdirSync(day, { recursive: true });
    const ws = fs.createWriteStream("", { fd: fs.openSync(file, "wx") });
    let werr: unknown;
    ws.on("error", (e) => { werr = e; });
    const rl = readline.createInterface({ input: counted(await zf.openReadStreamPromise(main)), crlfDelay: Infinity });
    let from: string | undefined;
    for await (const line of rl) {
      if (werr) throw werr;
      if (from === undefined) { // its first line names the folder it worked in
        try { const j = JSON.parse(line); from = j?.type === "session_meta" && typeof j.payload?.cwd === "string" ? j.payload.cwd : ""; }
        catch { from = ""; }
      }
      const out = from && (line.includes(`"type":"session_meta"`) || line.includes(`"type":"turn_context"`)) ? swapRoot(line, from, dir) : line;
      if (!ws.write(out + "\n")) await once(ws, "drain");
    }
    ws.end();
    if (!ws.closed) await once(ws, "close");
    if (werr) throw werr;
    const t = timeOf(a, main);
    fs.utimesSync(file, t, t); // its last work: the one-day rule reads it
    return [];
  } catch (e) {
    try { fs.rmSync(file, { force: true }); } catch { /* stays */ }
    return [{ code: "codexFailed", vars: { error: errText(e) } }];
  }
}

/** In a JSON line: string values that are the old folder (or start with it) start with the new one instead. */
function swapRoot(line: string, from: string, to: string): string {
  const a = JSON.stringify(from).slice(1, -1), b = JSON.stringify(to).slice(1, -1);
  return line.split(`"${a}"`).join(`"${b}"`).split(`"${a}\\\\`).join(`"${b}\\\\`).split(`"${a}/`).join(`"${b}/`);
}
