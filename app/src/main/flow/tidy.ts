// Every call has a folder of its own in that of its run, and in it one for tries, tmp: it is deleted once the parcel of the call was taken, unless something leads into it. Nothing else of a run is deleted, however old. In doubt a tmp
// stays: when a file cannot be read now, when a word may mean it. No electron here.
import { createHash } from "crypto";
import * as fs from "fs";
import * as path from "path";
import { pipeline } from "stream/promises";
import * as zlib from "zlib";
import type { FlowFile, FlowRun, FlowScheme } from "../../flowTypes";
import { inFolder, manyNamed, projectKey } from "../core/folders";
import { newest } from "../core/safeFile";
import { filesOf, withGone } from "./each";
import { carryTo } from "./putAway";
import { becomes, lockedNow, seal } from "./store";

/** The folder in a call's own for tries. */
export const TRIES = "tmp";
interface Lying { at: string; size: number; mtime: number }
interface Tmp { at: string; files: Lying[] }
/** free: the folders for tries that nothing leads into; held: so many that something does; same: files that are equal to one that was given before (of), by hand they become names of it; unread: this file could not be read, so
 *  nothing is free; stamp: the files of the run as they were then. */
export interface Tidy { stamp: string; free: Tmp[]; held: number; same: { at: string; of: string; size: number }[]; unread?: string }

/** What the runs of a tab speak of: files by their paths, folders whose every file counts, and all words as one text. */
export interface Spoken { files: Set<string>; folders: string[]; words: string }
/** As words and names are compared: "/" between folders, small letters; what stands in an address (%20) or among signs of Markdown (\_, _so_) once more as it is meant. */
function plain(text: string): string {
  const own = text.normalize("NFC"), meant = own.replace(/(?:%[0-9a-f]{2})+/gi, (m) => { try { return decodeURIComponent(m); } catch { return m; } }).normalize("NFC"), bare = meant.replace(/\\([_*~`[\]()#+.!-])/g, "$1"), clear = bare.replace(/(?<![\p{L}\d])[_*~]+|[_*~]+(?![\p{L}\d])/gu, "");
  return [...new Set([own, meant, bare, clear])].join("\n").replace(/\\+/g, "/").toLowerCase();
}
export function spokenIn(runs: FlowRun[], texts: string[]): Spoken {
  const files = new Set<string>(), folders: string[] = [];
  const walk = (v: unknown) => {
    if (Array.isArray(v)) return v.forEach(walk);
    if (!v || typeof v !== "object") return;
    const x = v as Partial<FlowFile>;
    if (typeof x.path === "string") { files.add(projectKey(x.path)); if (!x.size) folders.push(x.path); } // (a folder that was given, the frames of a clip, what the scheme's code named to an AI)
    Object.values(v).forEach(walk);
  };
  runs.forEach(walk);
  return { files, folders, words: plain(texts.join("\n")) };
}
/** Whether a file or a folder (rel, from the run's folder) stands in the words: by a path that ends as its own does, or goes on inside of the folder; by its name alone too, but for tmp itself. */
function says(words: string, rel: string, folder = false): boolean {
  const parts = rel.normalize("NFC").toLowerCase().split("/"), name = parts.pop()!, letter = (i: number) => /[\p{L}\d_-]/u.test(words[i] ?? "");
  for (let i = words.indexOf(name); i >= 0; i = words.indexOf(name, i + 1)) {
    const end = i + name.length, next = words.slice(end, end + 2);
    if (letter(i - 1) || /^\.?[\p{L}\d_-]/u.test(next) || (!folder && /^\/[^\s"'`),;]/.test(next))) continue; // a part of another name, a path that goes on
    let at = i, n = parts.length;
    while (n && words[at - 1] === "/" && words.slice(0, at - 1).endsWith(parts[n - 1]) && !letter(at - 2 - parts[n - 1].length)) at -= parts[--n].length + 1;
    if (n && words[at - 1] === "/" && !/(^|[\s"'`(/])\.{1,2}\/$/.test(words.slice(Math.max(0, at - 4), at))) continue; // a path from somewhere else
    if (!folder || name !== TRIES || n < parts.length || words[end] === "/") return true;
  }
  return false;
}
/** Something that lies in it, or the folder itself or one in it, was given or spoken of. dir: the folder of the run. */
function meant(dir: string, tmp: Tmp, told: Spoken): boolean {
  const rel = (f: string) => path.relative(dir, f).split(path.sep).join("/"), folders = new Set([tmp.at]);
  for (const { at } of tmp.files) for (let d = path.dirname(at); d !== tmp.at && inFolder(tmp.at, d); d = path.dirname(d)) folders.add(d);
  return tmp.files.some(({ at }) => told.files.has(projectKey(at)) || told.folders.some((d) => inFolder(d, at)) || says(told.words, rel(at))) || told.folders.some((d) => inFolder(tmp.at, d)) || [...folders].some((d) => says(told.words, rel(d), true));
}

/** What is not there is not there; what cannot be read ends the look: nothing is deleted without having seen all. */
const ifNone = <T>(none: T) => (e: NodeJS.ErrnoException): T => { if (e.code === "ENOENT") return none; throw e; };
async function lying(dir: string): Promise<Lying[]> {
  const out: Lying[] = [];
  for (const e of await fs.promises.readdir(dir, { withFileTypes: true }).catch(ifNone([] as fs.Dirent[]))) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) out.push(...await lying(p));
    else if (e.isFile()) { const st = await fs.promises.stat(p).catch(ifNone(undefined)); if (st) out.push({ at: p, size: st.size, mtime: st.mtimeMs }); }
  }
  return out;
}

const stampOf = (dir: string, there: Lying[]) => createHash("sha1").update(there.filter((f) => !/^run\.json/.test(path.relative(dir, f.at))).map((f) => `${f.at} ${f.size} ${f.mtime}`).sort().join("\n")).digest("hex");
/** Another one than that of a plan: something was written since, and may lead into a tmp. */
export const stampNow = async (dir: string): Promise<string> => stampOf(dir, await lying(dir));

/** Into the tmp of which calls a file leads (0: of its own), by its path, for as long as it is the same one. */
export type Known = Record<string, { size: number; mtime: number; tmp: number[] }>;
const LEADS = /(?:(?<![\w.-])|(?<=\\[nrt]|%2f|%5c))tmp(?:["']?(?:[\\/]|%2f|%5c)|["'])|(?<!\w)(?:cd|pushd)\s+["']?tmp(?!\w)/i, INSIDE = /(?<!\.)tmp[\\/]/i, CALLS = /call-(\d+)/gi;
/** So much a packed file may hold. */
const MOST = 8 * 1024 ** 3;
/** A file with a way into a tmp may put it together of pieces: that of every call it names counts. It is read piece by piece, a packed one (.blend) opened. undefined: it cannot be read now, or not at all. */
async function tmpOf(f: Lying, known: Known): Promise<number[] | undefined> {
  const was = known[f.at];
  if (was && was.size === f.size && was.mtime === f.mtime) return was.tmp;
  try {
    const h = await fs.promises.open(f.at), b = Buffer.alloc(4), calls = new Set<number>([0]);
    try { await h.read(b, 0, 4, 0); } finally { await h.close(); }
    const open = b.readUInt32LE(0) === 0xfd2fb528 ? [zlib.createZstdDecompress()] : b[0] === 0x1f && b[1] === 0x8b ? [zlib.createGunzip()] : [];
    let rest = "", all = 0, leads = false;
    await pipeline([fs.createReadStream(f.at, { highWaterMark: 1 << 20 }), ...open, async (parts: AsyncIterable<Buffer>) => {
      for await (const part of parts) {
        if ((all += part.length) > MOST) throw new Error("too much is packed in it");
        const text = rest + part.toString("latin1");
        const odd = text.includes("\0"); // (no text: anything may stand before a path; some programs of Windows write a zero after each letter)
        for (const x of odd ? [text, text.replace(/\0/g, "")] : [text]) { leads ||= LEADS.test(x) || (odd && INSIDE.test(x)); for (const m of x.matchAll(CALLS)) calls.add(Number(m[1])); }
        rest = text.slice(-128);
      }
    }] as never);
    known[f.at] = { size: f.size, mtime: f.mtime, tmp: leads ? [...calls] : [] };
    return known[f.at].tmp;
  } catch { return undefined; }
}

/** Which folders for tries of a run (dir) may go now: of calls whose parcel was taken. known: what was read in the files before. copies: with what is one more copy of a given file (at one's word only: in what an author works with a
 *  name of another file is not to be written to). */
export async function planTidy(dir: string, s: FlowScheme, r: FlowRun, told: Spoken, copies = false, known: Known = {}): Promise<Tidy> {
  const there = await lying(dir), plan: Tidy = { stamp: stampOf(dir, there), free: [], held: 0, same: [] }, tmps = new Map<number, Tmp>();
  for (const p of withGone(s, r)) for (const c of p.r.calls) if (c.state === "done" && (c.gave !== undefined || c.off)) { const at = path.join(dir, `call-${c.id}`, TRIES), files = there.filter((f) => inFolder(at, f.at)); if (files.length) tmps.set(c.id, { at, files }); }
  const free = new Map([...tmps].filter(([, x]) => !meant(dir, x, told))), callOf = (f: string) => Number(/^call-(\d+)[\\/]/.exec(path.relative(dir, f))?.[1] ?? 0);
  // all that stays is looked into, what stays because of that too
  const left = new Set(there.filter((f) => !/^run\.json/.test(path.relative(dir, f.at))));
  for (let more = true; more && free.size;) {
    more = false;
    for (const f of left) if (![...free.values()].some((x) => inFolder(x.at, f.at))) {
      left.delete(f);
      const into = await tmpOf(f, known);
      if (!into) { plan.unread = f.at; free.clear(); break; }
      for (const no of into) if (free.delete(no || callOf(f.at))) more = true;
    }
  }
  plan.free = [...free.values()];
  plan.held = tmps.size - free.size;
  if (!copies) return plan;
  // equal ones among what was given, the first of them keeps its place
  const sizes = new Map<number, { f: FlowFile; id?: string }[]>(), its = new Set<string>();
  for (const f of filesOf(s, r)) if (f.size >= 4096 && inFolder(dir, f.path) && !its.has(projectKey(f.path))) try {
    its.add(projectKey(f.path));
    const st = await fs.promises.stat(f.path);
    sizes.set(st.size, [...(sizes.get(st.size) ?? []), { f, id: await manyNamed(f.path, st) }]);
  } catch { /* it is not there */ }
  for (const f of there) if (callOf(f.at) && f.size >= 4096 && sizes.has(f.size) && !plan.free.some((x) => inFolder(x.at, f.at)) && !its.has(projectKey(f.at))) try {
    sizes.get(f.size)!.push({ f: { name: path.basename(f.at), path: f.at, kind: "any", size: f.size }, id: await manyNamed(f.at, await fs.promises.stat(f.at)) });
  } catch { /* gone meanwhile */ }
  for (const [size, group] of sizes) if (group.length > 1) {
    const sums = new Map<string, { f: FlowFile; id?: string }>();
    for (const x of group) try {
      const sum = (lockedNow(x.f.path) && x.f.print) || await sumOf(x.f.path), first = sums.get(sum);
      if (!first) { if (its.has(projectKey(x.f.path))) sums.set(sum, x); } else if (!x.id || x.id !== first.id) plan.same.push({ at: x.f.path, of: first.f.path, size });
    } catch { /* held */ }
  }
  return plan;
}

async function sumOf(file: string): Promise<string> { const h = createHash("sha1"); for await (const part of fs.createReadStream(file)) h.update(part as Buffer); return h.digest("hex"); }

/** Of what was found free that of which nobody has spoken meanwhile either. */
export const stillFree = (plan: Tidy, dir: string, told: Spoken): Tidy => ({ ...plan, free: plan.free.filter((x) => !meant(dir, x, told)) });
/** So many files are deleted in one go: the window waits that long. */
const AT_ONCE = 40;
/** Deletes what is free. still: nobody has said anything since that was looked at last, asked before each handful; else the rest is for another time, as what a program holds or wrote meanwhile (held). files: what was given. */
export async function sweep(plan: Tidy, files: FlowFile[], dir: string, still: () => boolean = () => true): Promise<{ files: number; bytes: number; held: number }> {
  const out = { files: 0, bytes: 0, held: plan.unread ? 1 : 0 };
  let n = 0;
  for (const x of plan.free) if (/^call-\d+[\\/]tmp$/.test(path.relative(dir, x.at))) {
    if (!still()) { out.held++; break; }
    for (const f of x.files) {
      if (++n % AT_ONCE === 0) { await new Promise((go) => setImmediate(go)); if (!still()) { out.held++; break; } }
      try { const st = fs.lstatSync(f.at); if (st.size !== f.size || st.mtimeMs !== f.mtime) throw new Error("another one by now"); fs.unlinkSync(f.at); out.files++; out.bytes += f.size; } catch { if (fs.existsSync(f.at)) out.held++; }
    }
    noEmpty(x);
  }
  if (out.files) seal(files, dir); // (one name of a read-only file is deleted: the mark may be lost with its other names)
  return out;
}
/** The folders that are empty now go. */
function noEmpty(x: Tmp) { for (const f of x.files) try { for (let d = path.dirname(f.at); inFolder(x.at, d); d = path.dirname(d)) fs.rmdirSync(d); } catch { /* one that is not empty stays */ } }

/** The runs of a tab as their folders keep them, and what is said in the tab. home: its folder; live, more: its runs on view as they are now, and other words. */
export async function tabSpoken(home: string, live: FlowRun[] = [], more: string[] = []): Promise<Spoken & { runs: Map<string, { scheme: FlowScheme; run: FlowRun }> }> {
  const root = path.join(home, "workflow", "runs"), full = (p: string) => path.resolve(home, path.sep === "/" ? p.replace(/\\/g, "/") : p), texts = [...more], runs = new Map<string, { scheme: FlowScheme; run: FlowRun }>();
  const read = (f: string) => fs.promises.readFile(f, "utf8").catch(ifNone(undefined));
  for (const no of (await fs.promises.readdir(root).catch(ifNone([] as string[]))).filter((n) => /^\d+$/.test(n))) {
    const t = await read(newest(path.join(root, no, "run.json"))), chat = path.join(root, no, "chat");
    if (t === undefined) continue;
    const d = JSON.parse(t, (k, v) => (k === "path" && typeof v === "string" ? full(v) : v));
    runs.set(no, d);
    texts.push(said(d.run), wordsIn([d.asks, d.notes]));
    for (const f of (await fs.promises.readdir(chat).catch(ifNone([] as string[]))).filter((n) => /^words.*\.md$/.test(n))) texts.push(await read(path.join(chat, f)) ?? ""); // (long words lie there whole, files.ts)
  }
  for (const f of ["state.json", "board.excalidraw", "summary.md"]) { const t = await read(path.join(home, ".duo", f)); if (t) texts.push(f.endsWith(".md") ? t : wordsIn(JSON.parse(t))); }
  return { ...spokenIn([...[...runs.values()].map((x) => x.run), ...live], [...texts, ...live.map(said)]), runs };
}
/** The words of a run: of its parcels, its chats, its remarks, of what its AIs were told; not the paths of its files. */
export const said = (r: FlowRun): string => wordsIn(r, ["path", "name", "print", "square", "arrow"]);
/** All that is written in some data, but for the fields named in not. */
export const wordsIn = (data: unknown, not: string[] = []): string => { const out: string[] = []; JSON.stringify(data, (k, v) => { if (typeof v === "string" && !not.includes(k)) out.push(v); return v; }); return out.join("\n"); };

/** The folder of a run (<tab>/workflow/runs/N) is put in order at one's word, Focus may be open: the run itself is not written to. What goes is carried to a folder elsewhere (to), copies of what was given become names of it; without
 *  one it is only said what would be done. */
export async function tidyRun(dir: string, to?: string): Promise<{ plan: Tidy; done: number; free: number }> {
  dir = path.resolve(dir);
  const home = path.resolve(dir, "..", "..", ".."), told = await tabSpoken(home), its = told.runs.get(path.basename(dir));
  if (!its) throw new Error(`Not a run's folder: ${dir}`);
  const plan = await planTidy(dir, its.scheme, its.run, told, true), files = filesOf(its.scheme, its.run);
  if (!to) return { plan, done: 0, free: 0 };
  seal(files, dir);
  const gone = await carryTo(home, plan.free.flatMap((x) => x.files), path.resolve(to)), same: number[] = [];
  plan.free.forEach(noEmpty);
  for (const x of plan.same) if (lockedNow(x.of) && await becomes(x.at, x.of).catch(() => false)) same.push(x.size);
  return { plan, done: gone.length + same.length, free: [...gone.map((f) => f.size), ...same].reduce((a, b) => a + b, 0) };
}
