// The folders of a run kept in order. Every version that was given stays, whatever becomes of the run, and so does what the run, the case and the chats speak of. What nobody was given and a program can
// make again (renders, caches, exports) goes when the same square has done its next call. What is in doubt stays. No electron here.
import { createHash } from "crypto";
import * as fs from "fs";
import * as path from "path";
import { promisify } from "util";
import * as zlib from "zlib";
import type { FlowCall, FlowFile, FlowRun, FlowScheme } from "../../flowTypes";
import { inFolder, manyNamed, projectKey } from "../core/folders";
import { newest, writeSafe } from "../core/safeFile";
import { castOf, squareOf } from "./engine";
import { filesOf, partsOf } from "./each";
import { kindOf } from "./files";
import { CODE } from "./graph";
import { lockedNow } from "./places";
import { becomes, seal } from "./store";

/** The folder in a call's own for what may go when it is over. */
export const TRIES = "tmp";
export type Kind = "tries" | "renders" | "caches" | "exports" | "sources";
interface Lying { at: string; size: number; mtime: number }
/** gone: files that go, by what they are; same: given files that are equal to one that was given before (of) and become names of it; stays: what nobody was given and stays all the same, by the reason. */
export interface Tidy { gone: (Lying & { kind: Kind })[]; same: { at: string; of: string; size: number }[]; stays: Record<string, { files: number; bytes: number }> }

const TEXT = /\.(py|js|mjs|cjs|ts|ps1|sh|bat|cmd|cs|lua|gd|json|jsonl|md|txt|log|csv|tsv|ya?ml|toml|ini|xml|html?|css|mtl|patch|diff)$/i, TEXT_MOST = 1024 * 1024;
const CACHE = /\.(npz|npy|pyc|blend\d+|blend@|exr\.cache)$/i, EXPORT = /\.(glb|gltf|fbx|obj|stl|ply|dae|usdz?|abc)$/i;
const SOURCE = /\.(blend|psd|psb|kra|xcf|clip|afdesign|afphoto|ai|max|ma|mb|c4d|ztl|zpr|spp|sbs|hip|aep|prproj)$/i, SCRIPT = /\.(py|js|mjs|ts|ps1|sh|bat|cs)$/i;
/** Files that name no others. */
const ALONE = /\.(png|jpe?g|webp|gif|bmp|avif|heic|heif|tiff?|tga|exr|hdr|stl|ply|mp4|webm|mov|mkv|avi|wav|mp3|ogg|m4a|flac|opus|npy|npz)$/i;

/** What the runs of a tab speak of: files by their paths, folders whose every file counts, and all words as one text with "/" and small letters. */
export interface Spoken { files: Set<string>; folders: string[]; words: string }
export function spokenIn(runs: FlowRun[], texts: string[]): Spoken {
  const files = new Set<string>(), folders: string[] = [];
  const walk = (v: unknown) => {
    if (Array.isArray(v)) return v.forEach(walk);
    if (!v || typeof v !== "object") return;
    const x = v as Partial<FlowFile> & { n?: unknown };
    if (typeof x.path === "string") { files.add(projectKey(x.path)); if (x.size === 0 || x.size === undefined) folders.push(x.path); } // (a folder that was given, the frames of a clip)
    Object.values(v).forEach(walk);
  };
  runs.forEach(walk);
  return { files, folders, words: texts.join("\n").replace(/\\+/g, "/").toLowerCase() };
}
/** Whether a file or a folder (rel, from the run's folder) stands in the words: by its name alone, or by a path that leads to it and nowhere else. */
function says(words: string, rel: string): boolean {
  const name = rel.slice(rel.lastIndexOf("/") + 1);
  for (let i = words.indexOf(name); i >= 0; i = words.indexOf(name, i + 1)) {
    if (/[\p{L}\d_-]/u.test(words[i - 1] ?? "") || /^(\.?[\p{L}\d_-]|\/[^\s"'`),;])/u.test(words.slice(i + name.length, i + name.length + 2))) continue; // a part of another name, or a path that goes on
    let from = i;
    while (from && !/[\s"'`(),;<>|*]/.test(words[from - 1])) from--;
    const way = words.slice(from, i + name.length).replace(/^(\.{0,2}\/)+/, "");
    if (way === name || rel.endsWith(`/${way}`) || way === rel || way.endsWith(`/${rel}`)) return true;
  }
  return false;
}

const unzstd = promisify(zlib.zstdDecompress), ungzip = promisify(zlib.gunzip);
/** What is in a file, a packed one (.blend) opened. undefined: that cannot be seen. */
async function bodyOf(file: string): Promise<Buffer | undefined> {
  try {
    if (fs.statSync(file).size > 300 * 1024 * 1024) return undefined;
    const b = await fs.promises.readFile(file);
    return b.length > 4 && b.readUInt32LE(0) === 0xfd2fb528 ? await unzstd(b) : b[0] === 0x1f && b[1] === 0x8b ? await ungzip(b) : b;
  } catch { return undefined; }
}
/** Whether what is in a file calls for another one beside it: it names it and does not hold it. */
async function needs(body: Buffer | undefined, file: string): Promise<boolean> {
  if (!body) return true;
  const name = path.basename(file);
  if (![name, encodeURI(name), Buffer.from(name, "utf16le")].some((n) => body.includes(n))) return false;
  try {
    const h = await fs.promises.open(file);
    try { const { size } = await h.stat(), part = Buffer.alloc(Math.min(256, size)); await h.read(part, 0, part.length, Math.floor((size - part.length) / 2)); return part.length < 64 || !body.includes(part); } finally { await h.close(); }
  } catch { return true; }
}
/** A picture that a generator painted carries a mark of its origin. */
async function painted(file: string): Promise<boolean> {
  try { const h = await fs.promises.open(file); try { const b = Buffer.alloc(256 * 1024), { bytesRead } = await h.read(b, 0, b.length, 0), head = b.subarray(0, bytesRead); return ["c2pa", "caBX", "jumb", "OpenAI", "Google AI"].some((x) => head.includes(x)); } finally { await h.close(); } }
  catch { return true; }
}

/** A square picture of 512, 1024, 2048... is more likely a surface of a model than a shot of it. */
async function surface(file: string): Promise<boolean> {
  try {
    const h = await fs.promises.open(file), b = Buffer.alloc(64 * 1024);
    let n = 0;
    try { n = (await h.read(b, 0, b.length, 0)).bytesRead; } finally { await h.close(); }
    let wide = 0, high = 0;
    if (b.readUInt32BE(0) === 0x89504e47) [wide, high] = [b.readUInt32BE(16), b.readUInt32BE(20)];
    else if (b.readUInt16BE(0) === 0xffd8) { for (let i = 2; i + 9 < n && b[i] === 0xff; i += 2 + b.readUInt16BE(i + 2)) if (b[i + 1] >= 0xc0 && b[i + 1] <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(b[i + 1])) { high = b.readUInt16BE(i + 5); wide = b.readUInt16BE(i + 7); break; } }
    return !wide || (wide === high && wide >= 512 && (wide & (wide - 1)) === 0);
  } catch { return true; }
}

async function lying(dir: string): Promise<Lying[]> {
  const out: Lying[] = [];
  for (const e of await fs.promises.readdir(dir, { withFileTypes: true }).catch(() => [] as fs.Dirent[])) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) out.push(...await lying(p));
    else if (e.isFile()) try { const st = await fs.promises.stat(p); out.push({ at: p, size: st.size, mtime: st.mtimeMs }); } catch { /* gone meanwhile */ }
  }
  return out;
}

/** What weighs less is not counted among the many tries of one thing; so many of these stay. */
const HEAVY = 64 * 1024, NEWEST = 2;
/** What may go of a run's folder now (dir), and which given files are the same. A call's folder tmp may go as soon as it is over; the rest once the same square has done a later call for the same thing, for its
 *  last folder is where one goes on from (of many tries of one thing there, the same name in several folders, the two newest stay), or once the run has come to its end. copies: what nobody was given and stays, but is equal to a given file, becomes a name of that one too (then it is not to be
 *  written to either: not while its author is at work). */
export async function planTidy(dir: string, s: FlowScheme, r: FlowRun, told: Spoken, copies = false): Promise<Tidy> {
  const plan: Tidy = { gone: [], same: [], stays: {} }, end = r.state === "done";
  const keep = (why: string, f: Lying) => { const x = (plan.stays[why] ??= { files: 0, bytes: 0 }); x.files++; x.bytes += f.size; };
  const all = partsOf(s, r).flatMap((p) => p.r.calls.map((c) => ({ p, c, key: `${p.call?.id ?? ""} ${p.sub?.key ?? ""} ${c.square}` })));
  const given = (f: string) => told.files.has(projectKey(f)) || told.folders.some((d) => inFolder(d, f));
  const inCall = (c: FlowCall) => path.join(dir, `call-${c.id}`), lies = new Map<FlowCall, Lying[]>();
  for (const { c } of all) if (c.state === "done") lies.set(c, await lying(inCall(c)));
  // the newest working file of each sort a square has stays
  const fresh = new Map<string, Lying>();
  for (const { c, key } of all) for (const f of lies.get(c) ?? []) if (SOURCE.test(f.at) && !given(f.at)) { const k = `${key} ${path.extname(f.at).toLowerCase()}`; if (f.mtime > (fresh.get(k)?.mtime ?? 0)) fresh.set(k, f); }
  const newestOf = new Set(fresh.values());
  for (const { p, c, key } of all) {
    const list = lies.get(c);
    if (!list?.length) continue;
    const q = squareOf(p.s, c.square), next = end || all.some((x) => x.key === key && x.c.id > c.id && x.c.state === "done"), tries = path.join(inCall(c), TRIES), its = list.filter((f) => given(f.at));
    const paints = !!q && castOf(q).length > 0 && its.some((f) => kindOf(f.at) === "image") && !its.some((f) => kindOf(f.at) === "model"), made = q?.who === CODE || list.some((f) => SCRIPT.test(f.at) || kindOf(f.at) === "model");
    const may: (Lying & { kind: Kind })[] = [], many = new Map<string, (Lying & { kind: Kind })[]>();
    for (const f of list) {
      if (its.includes(f)) continue;
      const image = kindOf(f.at) === "image" && !SOURCE.test(f.at), trial = inFolder(tries, f.at), rel = path.relative(dir, f.at).split(path.sep).join("/").toLowerCase();
      const up = CACHE.test(f.at) ? [] : rel.split("/").slice(0, -1).map((_x, i, l) => l.slice(0, i + 1).join("/")); // ("all pictures in .../call-12/" speaks of what one can look at)
      if (says(told.words, rel) || up.some((d) => says(told.words, d))) { keep("spoken of", f); continue; }
      if (image && (paints || await painted(f.at))) { keep("painted", f); continue; }
      if (trial) { may.push({ ...f, kind: "tries" }); continue; }
      if (!end && !(f.mtime <= (c.doneAt ?? 0))) { keep("changed after its call", f); continue; }
      if (!next) { // the same thing under one name in several folders: tries of it, the newest stay
        const kind = f.size < HEAVY ? undefined : CACHE.test(f.at) ? "caches" : EXPORT.test(f.at) ? "exports" : SOURCE.test(f.at) ? "sources" : image && made && !await surface(f.at) ? "renders" : undefined;
        if (kind) { const k = path.basename(f.at).toLowerCase(); many.set(k, [...(many.get(k) ?? []), { ...f, kind }]); } else keep("the last folder of a square", f);
        continue;
      }
      if (TEXT.test(f.at) && f.size <= TEXT_MOST) { keep("texts and scripts", f); continue; }
      if (newestOf.has(f)) { keep("the newest working files", f); continue; }
      if (image && made && await surface(f.at)) { keep("a picture that may be a surface", f); continue; }
      const kind: Kind | undefined = CACHE.test(f.at) ? "caches" : EXPORT.test(f.at) ? "exports" : SOURCE.test(f.at) ? "sources" : image && made ? "renders" : undefined;
      if (kind) may.push({ ...f, kind }); else keep("of an unknown sort", f);
    }
    for (const l of many.values()) for (const [i, f] of l.sort((a, b) => b.mtime - a.mtime).entries()) if (i < NEWEST) keep("the last folder of a square", f); else may.push({ ...f, kind: "tries" });
    // what a file that stays calls for stays with it, and what that one calls for
    const speakers = list.filter((f) => !ALONE.test(f.at) && !may.some((x) => x.at === f.at) && (its.includes(f) || f.size <= TEXT_MOST && /\.(mtl|gltf)$/i.test(f.at)));
    for (let g = speakers.shift(); g && may.length; g = speakers.shift()) {
      const body = await bodyOf(g.at);
      for (const f of [...may]) if (await needs(body, f.at)) { may.splice(may.indexOf(f), 1); keep("needed by a file that was given", f); if (!ALONE.test(f.at)) speakers.push(f); }
    }
    plan.gone.push(...may);
  }
  // equal ones among what was given, the first of them keeps its place
  const sizes = new Map<number, { f: FlowFile; id?: string }[]>(), seen = new Set<string>();
  for (const f of filesOf(s, r)) if (f.size >= 4096 && inFolder(dir, f.path) && !seen.has(projectKey(f.path))) try {
    seen.add(projectKey(f.path));
    const st = await fs.promises.stat(f.path);
    sizes.set(st.size, [...(sizes.get(st.size) ?? []), { f, id: await manyNamed(f.path, st) }]);
  } catch { /* it is not there */ }
  const going = new Set(plan.gone.map((f) => f.at));
  if (copies) for (const f of [...lies.values()].flat()) if (f.size >= 4096 && sizes.has(f.size) && !going.has(f.at) && !seen.has(projectKey(f.at))) try {
    sizes.get(f.size)!.push({ f: { name: path.basename(f.at), path: f.at, kind: "any", size: f.size }, id: await manyNamed(f.at, await fs.promises.stat(f.at)) });
  } catch { /* gone meanwhile */ }
  for (const [size, group] of sizes) if (group.length > 1) {
    const sums = new Map<string, { f: FlowFile; id?: string }>();
    for (const x of group) try {
      const sum = (lockedNow(x.f.path) && x.f.print) || await sumOf(x.f.path), first = sums.get(sum);
      if (!first) { if (seen.has(projectKey(x.f.path))) sums.set(sum, x); } else if (!x.id || x.id !== first.id) plan.same.push({ at: x.f.path, of: first.f.path, size });
    } catch { /* held */ }
  }
  return plan;
}

async function sumOf(file: string): Promise<string> { const h = createHash("sha1"); for await (const part of fs.createReadStream(file)) h.update(part as Buffer); return h.digest("hex"); }

/** The list beside files that were carried away: from where, and each of them. */
const LIST = "moved.json";
interface Moved { home: string; files: { rel: string; size: number; sum: string }[] }
/** Files of a tab (home) go to a folder elsewhere, under the paths they had, and are listed there: carryBack brings them home. */
async function carry(home: string, to: string, file: string): Promise<boolean> {
  const rel = path.relative(home, file), there = path.join(to, rel), list = path.join(to, LIST), sum = await sumOf(file);
  await fs.promises.mkdir(path.dirname(there), { recursive: true });
  await fs.promises.copyFile(file, there);
  const st = await fs.promises.stat(file);
  if (await sumOf(there) !== sum) return false;
  if (!lockedNow(there)) await fs.promises.utimes(there, st.atime, st.mtime);
  const has: Moved = fs.existsSync(list) ? JSON.parse(fs.readFileSync(list, "utf8")) : { home, files: [] };
  if (projectKey(has.home) !== projectKey(home)) throw new Error(`${to} holds files of another tab: ${has.home}`);
  if (!writeSafe(list, JSON.stringify({ home, files: [...has.files.filter((x) => x.rel !== rel), { rel, size: st.size, sum }] }, null, 1))) return false;
  await fs.promises.unlink(file); // (only now, that the other one is whole and on the list)
  return true;
}
/** What was carried away comes home, each file to its place; one that has another file there by now stays away. */
export async function carryBack(to: string): Promise<{ back: number; stays: string[] }> {
  const { home, files } = JSON.parse(fs.readFileSync(path.join(to, LIST), "utf8")) as Moved, stays: string[] = [];
  let back = 0;
  for (const f of files) try {
    const there = path.join(to, f.rel), place = path.join(home, f.rel);
    if (fs.existsSync(place)) { if (await sumOf(place) === f.sum) back++; else stays.push(f.rel); continue; }
    await fs.promises.mkdir(path.dirname(place), { recursive: true });
    await fs.promises.copyFile(there, place, fs.constants.COPYFILE_EXCL);
    const st = await fs.promises.stat(there);
    if (!lockedNow(place)) await fs.promises.utimes(place, st.atime, st.mtime);
    if (await sumOf(place) === f.sum) back++; else stays.push(f.rel);
  } catch { stays.push(f.rel); }
  return { back, stays }; // (the files away are left there: they are deleted by hand)
}

/** Does it. What is held by a program stays for the next time. files: what was given; away: nothing is deleted, what goes is carried there from the tab's folder (home); free: the bytes. */
export async function doTidy(plan: Tidy, files: FlowFile[], dir: string, away?: { home: string; to: string }): Promise<{ files: number; free: number }> {
  let n = 0, free = 0;
  seal(files, dir);
  for (const x of plan.same) if (lockedNow(x.of) && await becomes(x.at, x.of).catch(() => false)) { n++; free += x.size; }
  for (const f of plan.gone) try {
    if (!/^call-\d+[\\/]/.test(path.relative(dir, f.at)) || fs.lstatSync(f.at).size !== f.size) continue; // (another one by now)
    if (!away) await fs.promises.unlink(f.at); else if (!await carry(away.home, away.to, f.at)) continue;
    n++; free += f.size;
    for (let d = path.dirname(f.at); /^call-\d+[\\/]/.test(path.relative(dir, d)); d = path.dirname(d)) await fs.promises.rmdir(d); // (one that is not empty stays, that ends it)
  } catch { /* held, or not empty */ }
  return { files: n, free };
}

/** The runs of a tab as their folders keep them, and what is said in the tab. home: its folder. */
export async function tabSpoken(home: string, live: FlowRun[] = [], more: string[] = []): Promise<Spoken & { runs: Map<string, { scheme: FlowScheme; run: FlowRun }> }> {
  const root = path.join(home, "workflow", "runs"), full = (p: string) => path.resolve(home, path.sep === "/" ? p.replace(/\\/g, "/") : p), texts = [...more], runs = new Map<string, { scheme: FlowScheme; run: FlowRun }>();
  const read = async (f: string) => { try { const t = await fs.promises.readFile(f, "utf8"); texts.push(t); return t; } catch { return undefined; } };
  for (const no of (await fs.promises.readdir(root).catch(() => [] as string[])).filter((n) => /^\d+$/.test(n))) {
    const t = await read(newest(path.join(root, no, "run.json")));
    if (t === undefined) continue;
    runs.set(no, JSON.parse(t, (k, v) => (k === "path" && typeof v === "string" ? full(v) : v)));
    texts[texts.length - 1] = said(runs.get(no)!.run);
  }
  for (const f of ["state.json", "board.excalidraw", "summary.md"]) await read(path.join(home, ".duo", f));
  return { ...spokenIn([...[...runs.values()].map((x) => x.run), ...live], [...texts, ...live.map(said)]), runs };
}
/** The words of a run: of its parcels, its chats, its remarks; not the paths of its files. */
export const said = (r: FlowRun): string => { const out: string[] = []; JSON.stringify(r, (k, v) => { if (typeof v === "string" && !["path", "name", "print", "square", "arrow"].includes(k)) out.push(v); return v; }); return out.join("\n"); };

/** The folder of a run (<tab>/workflow/runs/N) is put in order at one's word, Focus may be open: the run itself is not written to. dry: it is only said what would be done; to: a folder elsewhere what goes is
 *  carried to instead of being deleted. */
export async function tidyRun(dir: string, o: { dry?: boolean; to?: string } = {}): Promise<{ plan: Tidy; files: number; free: number }> {
  dir = path.resolve(dir);
  const home = path.resolve(dir, "..", "..", ".."), told = await tabSpoken(home), its = told.runs.get(path.basename(dir));
  if (!its) throw new Error(`Not a run's folder: ${dir}`);
  const plan = await planTidy(dir, its.scheme, its.run, told, true);
  return { plan, ...(o.dry ? { files: 0, free: 0 } : await doTidy(plan, filesOf(its.scheme, its.run), dir, o.to ? { home, to: path.resolve(o.to) } : undefined)) };
}
