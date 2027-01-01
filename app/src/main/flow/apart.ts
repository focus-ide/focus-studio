// The folder apart of a call that sees only what it was handed (sees: "only" in a scheme). Its AI starts there and not in the tab's folder: an empty folder among Focus's own data under a name
// that says nothing. What it was handed lies in it as copies under numbers, so that neither a path nor a name tells where they come from. What it gives is kept in the run's folder like
// everybody's (run.ts); once the call is over the rest of what it made goes there too and the folder is deleted. This keeps nobody out of the disk: Focus only shows no way to the rest.
import { app } from "electron";
import { randomBytes } from "crypto";
import * as fs from "fs";
import * as path from "path";
import type { FlowCall, FlowFile } from "../../flowTypes";
import { inFolder, projectKey } from "../core/folders";
import { log } from "../core/log";
import { writeSafe } from "../core/safeFile";
import { COPY } from "./microskills";
import { partsOf } from "./each";
import { unfinished } from "./runsAlong";
import { TRIES } from "./tidy";

const root = () => path.join(app.getPath("userData"), "apart");
/** The folder a call has; none: it has none yet, or what stands in the run is no name of Focus's own (it came from elsewhere, and a path would lead out of here). */
const there = (c: FlowCall): string | undefined => (c.apart && /^[0-9a-f]{10}$/.test(c.apart.name) ? path.join(root(), c.apart.name) : undefined);
/** Which run each of them belongs to, by its folder: beside them, where nobody who works in one sees it. One whose run was deleted goes after so long; when all around the run is gone too (the tab was deleted, or moved,
 *  or its disk is not here) much later. */
const listed = () => path.join(root(), "runs.json"), DAY = 24 * 3600_000, OLD_MS = 30 * DAY, GONE_MS = 180 * DAY;
/** undefined: the list cannot be read now. */
function runsOf(): Record<string, string> | undefined { try { return JSON.parse(fs.readFileSync(listed(), "utf8")); } catch (e) { return (e as NodeJS.ErrnoException).code === "ENOENT" ? {} : undefined; } }
let swept = false;
function sweepOld() {
  if (swept) return;
  swept = true;
  const runs = runsOf();
  if (!runs) return;
  try {
    for (const n of fs.readdirSync(root())) {
      const d = path.join(root(), n), st = fs.statSync(d), run = runs[n];
      if (st.isDirectory() && !(run && fs.existsSync(run)) && Date.now() - st.mtimeMs > (run && fs.existsSync(path.dirname(run)) ? OLD_MS : GONE_MS)) fs.rmSync(d, { recursive: true, force: true });
    }
    const left = Object.entries(runs).filter(([n]) => fs.existsSync(path.join(root(), n)));
    if (left.length < Object.keys(runs).length) writeSafe(listed(), JSON.stringify(Object.fromEntries(left)));
  } catch { /* none yet, or held: the next time */ }
}
/** The folder of this call belongs to the run that lies there. */
export function belongs(c: FlowCall, run: string) {
  const dir = apartDir(c), runs = runsOf();
  if (!runs || runs[path.basename(dir)] === run) return;
  try { writeSafe(listed(), JSON.stringify({ ...runs, [path.basename(dir)]: run })); } catch (e) { log(`workflow: the folder of call ${c.id} is not listed: ${e}`); }
}
/** The folder of a call; it is made when it is not there. */
export function apartDir(c: FlowCall): string {
  if (!there(c)) { sweepOld(); c.apart = { name: randomBytes(5).toString("hex"), files: [] }; }
  const dir = there(c)!;
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}
const its = (c: FlowCall, file: string) => c.apart?.files.find((x) => projectKey(x.path) === projectKey(file));
/** What a file of the run is called there. */
export const nameThere = (c: FlowCall, file: string): string | undefined => its(c, file)?.as;
const bare = (f: string) => path.parse(f).name;

/** A picture without the words that programs write into it: who made it, with what request, where. How a photo is turned stays. */
export function wordless(b: Buffer): Buffer {
  if (b.length > 8 && b.readUInt32BE(0) === 0x89504e47) {
    const out = [b.subarray(0, 8)];
    for (let at = 8; at + 12 <= b.length;) {
      const end = at + 12 + b.readUInt32BE(at);
      if (end > b.length) return b; // (cut, or no picture: as it is)
      if (!/^(tEXt|zTXt|iTXt|eXIf|tIME)$/.test(b.toString("latin1", at + 4, at + 8))) out.push(b.subarray(at, end));
      at = end;
    }
    return Buffer.concat(out);
  }
  if (b.length > 4 && b.readUInt16BE(0) === 0xffd8) {
    const out = [b.subarray(0, 2)];
    let at = 2;
    for (; at + 4 <= b.length && b[at] === 0xff && b[at + 1] !== 0xda; at += 2 + b.readUInt16BE(at + 2)) {
      const part = b.subarray(at, at + 2 + b.readUInt16BE(at + 2)), turned = b[at + 1] === 0xe1 ? turnOf(part) : 0;
      if (![0xe1, 0xed, 0xfe].includes(b[at + 1])) out.push(part);
      else if (turned > 1) out.push(Buffer.from([0xff, 0xe1, 0, 34, 0x45, 0x78, 0x69, 0x66, 0, 0, 0x4d, 0x4d, 0, 42, 0, 0, 0, 8, 0, 1, 1, 0x12, 0, 3, 0, 0, 0, 1, 0, turned, 0, 0, 0, 0, 0, 0]));
    }
    return Buffer.concat([...out, b.subarray(at)]);
  }
  return b;
}
/** Which way up a photo is, out of its Exif; 0: it does not say. */
function turnOf(part: Buffer): number {
  if (part.toString("latin1", 4, 8) !== "Exif" || part.length < 24) return 0;
  const t = part.subarray(10), le = t.toString("latin1", 0, 2) === "II", n16 = (o: number) => (le ? t.readUInt16LE(o) : t.readUInt16BE(o)), first = le ? t.readUInt32LE(4) : t.readUInt32BE(4);
  try { for (let i = 0; i < n16(first); i++) { const o = first + 2 + i * 12; if (n16(o) === 0x112) { const v = n16(o + 8); return v <= 8 ? v : 0; } } } catch { /* cut */ }
  return 0;
}
const copied = (from: string): Buffer | undefined => (/\.(png|jpe?g)$/i.test(from) ? wordless(fs.readFileSync(from)) : undefined);

const namesIn = (dir: string) => { try { return fs.readdirSync(dir); } catch { return []; } };
/** A number nothing there begins with, neither what it was handed nor what it made itself. */
const next = (c: FlowCall) => Math.max(0, ...[...c.apart!.files.map((x) => x.as), ...namesIn(apartDir(c))].map((n) => parseInt(n, 10) || 0)) + 1;
/** A fresh copy can be worked on (what was given once is read-only in the run) and bears the time of what it was made of: a later one tells that it was. */
function freed(from: string, to: string) { const { atime, mtime } = fs.statSync(from); fs.chmodSync(to, 0o666); fs.utimesSync(to, atime, mtime); }
/** A copy of a file, or of a folder with all that lies in it, under this name; the one that is there stays. */
function put(c: FlowCall, from: string, as: string): string {
  const had = its(c, from), to = path.join(apartDir(c), had?.as ?? as);
  if (had && fs.existsSync(to)) return to;
  try {
    fs.mkdirSync(path.dirname(to), { recursive: true });
    const plain = fs.statSync(from).isDirectory() ? undefined : copied(from);
    if (plain) fs.writeFileSync(to, plain); else {
      fs.cpSync(from, to, { recursive: true });
      if (!fs.statSync(to).isDirectory()) freed(from, to);
      else for (const f of filesIn(to)) { const b = copied(path.join(to, f)); freed(path.join(from, f), path.join(to, f)); if (b) fs.writeFileSync(path.join(to, f), b); }
    }
    if (!had) c.apart!.files.push({ path: from, as });
  } catch (e) { log(`workflow: a file does not come into the folder of call ${c.id}: ${e}`); }
  return to;
}
/** A file comes into the folder; where it lies there. */
export const bring = (c: FlowCall, file: string): string => { apartDir(c); return put(c, file, nameThere(c, file) ?? `${next(c)}${path.extname(file).toLowerCase()}`); };
/** ... one that Focus itself wrote for the call: under its own name. */
export const bringOwn = (c: FlowCall, file: string): string => put(c, file, path.basename(file));
const lies = (file: string, own: string) => { try { return fs.statSync(file).isFile() || (inFolder(own, file) && fs.existsSync(file)); } catch { return false; } };
/** How a folder may stand in words: with either slash. */
const spelt = (d: string) => (path.sep === "/" ? "/" : "") + path.resolve(d).split(/[\\/]+/).filter(Boolean).map((x) => x.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("[\\\\/]+");
/** Words in which a folder is called by another one's path, however its own was written. */
export const calledBy = (text: string, from: string, to: string): string => text.replace(new RegExp(`${spelt(from)}(?![\\w-])`, "gi"), () => to);
/** Words with every path into these folders taken out: what lies in the folder of the call is named by its place there, a file that does not is only said to be elsewhere. find: such words come from the scheme's author, or are
 *  meant for this very call, so the files they name come along, and the folders in this one, the scheme's own. home: from where a path that begins with workflow/ leads. */
export function noPaths(c: FlowCall, text: string, home: string, dirs: string[], find?: string): string {
  const roots = [...new Set([home, ...dirs])].sort((a, b) => b.length - a.length).map(spelt), at = new RegExp(`(?:file:/+)?((?:${roots.join("|")})(?![\\w-])|(?<![\\w.\\\\/-])workflow(?=[\\\\/]))((?:[\\\\/][^"'<>|*?\\r\\n\`]*)?)`, "gi");
  return text.replace(at, (_all, top: string, rest: string) => {
    // the longest beginning that is a file: what follows it are words again
    for (let r = rest; ; r = r.replace(/[\s,;:.)\]]*[^\s,;:.)\]]*$/, "")) {
      const file = path.resolve(home, top + r), there = nameThere(c, file);
      if (r && (there || (find !== undefined && lies(file, find)))) return bring(c, file) + rest.slice(r.length);
      if (!r) return `(a file elsewhere)${rest.replace(/^\S*/, "")}`;
    }
  });
}
/** The files of a parcel, as they lie there. A model that names other files comes with them into a folder of its own, where they find each other. */
export function bringAll(c: FlowCall, files: FlowFile[]): FlowFile[] {
  apartDir(c);
  const whole = files.length > 1 ? files.find((f) => /\.(gltf|obj)$/i.test(f.path) && !nameThere(c, f.path)) : undefined;
  if (whole) {
    const no = next(c), top = path.dirname(whole.path);
    for (const f of files) if (!nameThere(c, f.path)) put(c, f.path, `${no}/${f === whole ? `${no}${path.extname(f.path).toLowerCase()}` : inFolder(top, f.path) ? path.relative(top, f.path).replace(/\\/g, "/") : path.basename(f.path)}`);
  }
  return files.map((f) => {
    const to = bring(c, f.path), beside = (x: string, end: string) => { const had = nameThere(c, x), as = `${bare(to)}${end}`; return put(c, x, had ?? (fs.existsSync(path.join(apartDir(c), as)) ? `${next(c)}${end}` : as)); };
    return { ...f, name: path.basename(to), path: to, ...(f.frames ? { frames: { ...f.frames, path: beside(f.frames.path, "-frames") } } : {}), ...(f.sound ? { sound: { path: beside(f.sound.path, "-sound.wav") } } : {}) };
  });
}
/** What it gives, by the paths of the run: a copy it did not touch is the very file it was made of; of a series that came back (was) each takes its own name again, under which it is kept in the folder of the call. */
export function givenBack(c: FlowCall, list: string[], callDir: string, was: FlowFile[] = []): string[] {
  const dir = apartDir(c);
  return list.map((raw) => {
    const f = path.resolve(dir, raw.trim().replace(/^file:\/\/\/?/, "")), one = c.apart!.files.find((x) => projectKey(path.join(dir, x.as)) === projectKey(f)), old = was.find((x) => bare(nameThere(c, x.path) ?? "").toLowerCase() === bare(f).toLowerCase());
    try {
      if (one && fs.existsSync(one.path) && fs.statSync(f).isFile() && !changed(one.path, f)) return one.path;
      if (!old || !fs.statSync(f).isFile()) return f;
      const to = path.join(callDir, bare(old.name) + path.extname(f));
      fs.mkdirSync(callDir, { recursive: true });
      fs.rmSync(to, { force: true });
      fs.copyFileSync(f, to);
      return to;
    } catch { return f; } // (what is wrong with it is told by lookOver)
  });
}

/** The files of a folder and of all in it, by their ways from it. */
const filesIn = (dir: string, at = ""): string[] => fs.readdirSync(path.join(dir, at), { withFileTypes: true }).flatMap((e) => { const f = at ? `${at}/${e.name}` : e.name; return e.isDirectory() ? filesIn(dir, f) : [f]; });
/** Where an AI finds what it had kept beside its work the last time. */
export const BEFORE = "before";
/** So large a copy is not read through to learn whether it was changed: its size and its time tell. */
const READ = 64 * 1024 ** 2;
/** So exactly do all disks keep a file's time (ms). */
const CLOCK = 2000;
/** Has it worked on the copy it was handed? */
function changed(from: string, to: string): boolean {
  try {
    const a = fs.statSync(from), b = fs.statSync(to), plain = copied(from);
    if (a.isDirectory() || !b.isFile()) return false;
    if (b.size !== (plain?.length ?? a.size)) return true;
    return plain || b.size <= READ ? !(plain ?? fs.readFileSync(from)).equals(fs.readFileSync(to)) : Math.abs(b.mtimeMs - a.mtimeMs) > CLOCK;
  } catch { return false; }
}
/** What it made in its folder besides, by the names under which that is kept, and where it lies: all but its tries and what it was handed and left as it was. What it had from before counts with it, unless it made that anew.
 *  look: into the copies too, to see whether they were worked on. */
function own(c: FlowCall, look = true): Map<string, string> {
  const dir = there(c), out = new Map<string, string>();
  if (!dir) return out;
  const had = new Map(c.apart!.files.map((x) => [x.as.replace(/\\/g, "/").toLowerCase(), x.path])), tops = new Set([...had.keys()].map((x) => x.split("/")[0]));
  for (const n of namesIn(dir)) {
    if (n === TRIES || n === BEFORE) continue;
    if (!tops.has(n.toLowerCase())) { out.set(n, path.join(dir, n)); continue; }
    if (had.has(n.toLowerCase())) { if (look && changed(had.get(n.toLowerCase())!, path.join(dir, n))) out.set(n, path.join(dir, n)); continue; }
    for (const f of filesIn(dir, n)) { const from = had.get(f.toLowerCase()); if (!from || (look && changed(from, path.join(dir, f)))) out.set(f, path.join(dir, f)); }
  }
  for (const n of namesIn(path.join(dir, BEFORE))) if (!out.has(n)) out.set(n, path.join(dir, BEFORE, n));
  return out;
}
/** So many things it has made there so far. */
export const madeThere = (c: FlowCall): number => (c.apart ? [...own(c, false).values()].filter((f) => !inFolder(path.join(there(c)!, BEFORE), f)).length : 0);
/** What the same AI kept beside its work in an earlier call comes along when the work comes back to it. given: names of files that were given then. */
export function bringBefore(c: FlowCall, was: FlowCall, callDir: string, given: string[]): string | undefined {
  const to = path.join(apartDir(c), BEFORE), not = new Set(given.map((n) => n.toLowerCase()));
  if (fs.existsSync(to)) return to;
  const all = [...(was.apart ? own(was) : new Map(namesIn(callDir).filter((n) => n !== TRIES && n !== COPY).map((n) => [n, path.join(callDir, n)])))].filter(([n]) => !not.has(n.toLowerCase()));
  if (!all.length) return undefined;
  try { for (const [n, f] of all) fs.cpSync(f, path.join(to, n), { recursive: true }); } catch (e) { log(`workflow: what lay beside the work does not come into the folder of call ${c.id}: ${e}`); }
  return to;
}
/** Where what an AI kept beside its parcel lies in the folder of a call that came with an archive, until the call goes on. */
const KEPT = "apart";
/** What the AIs at unfinished calls of a tab have made in such folders so far, for its archive: the folders themselves are not the tab's. */
export function apartAlong(home: string): { rel: string; abs: string }[] {
  return unfinished(home).flatMap(({ at, d }) => partsOf(d.scheme, d.run).flatMap((p) => p.r.calls).filter((c) => c.state !== "done" && there(c)).flatMap((c) => {
    const its = { ...c, apart: { ...c.apart!, files: c.apart!.files.map((x) => ({ ...x, path: path.resolve(home, x.path) })) } };
    return [...own(its)].flatMap(([n, f]) => (fs.statSync(f).isDirectory() ? filesIn(f).map((x) => [`${n}/${x}`, path.join(f, x)]) : [[n, f]])).map(([n, f]) => ({ rel: `workflow/runs/${path.basename(at)}/call-${c.id}/${KEPT}/${n}`, abs: f }));
  }));
}
/** ... and comes back to them as the call goes on in the new place. */
export function comesBack(c: FlowCall, callDir: string) {
  const from = path.join(callDir, KEPT);
  if (there(c) || !fs.existsSync(from)) return;
  try { fs.cpSync(from, apartDir(c), { recursive: true }); fs.rmSync(from, { recursive: true, force: true }); } catch (e) { log(`workflow: what was made in call ${c.id} does not come into its folder: ${e}`); }
}
/** The very same lies there: a file, or a folder with all that is in this one. */
function same(from: string, to: string): boolean {
  try {
    if (fs.statSync(from).isDirectory()) return fs.statSync(to).isDirectory() && filesIn(from).every((f) => same(path.join(from, f), path.join(to, f)));
    const a = fs.statSync(from), b = fs.statSync(to);
    return b.isFile() && a.size === b.size && (a.size > READ ? Math.abs(a.mtimeMs - b.mtimeMs) <= CLOCK : fs.readFileSync(from).equals(fs.readFileSync(to)));
  } catch { return false; }
}
/** The call is over: what it made besides goes into its folder in the run, tries and copies are deleted with the folder. Nothing is deleted before the whole of it lies there. false: a program still holds it. */
export function dissolve(c: FlowCall, callDir: string): boolean {
  const dir = there(c);
  if (!dir) return true;
  try {
    for (const [n, from] of own(c)) {
      const { dir: sub, name, ext } = path.parse(n);
      let to = path.join(callDir, n);
      for (let no = 2; fs.existsSync(to) && !same(from, to); no++) to = path.join(callDir, sub, `${name}-${no}${ext}`); // (what was given may bear the name of another file it kept)
      if (!fs.existsSync(to)) {
        const part = `${to}.part`;
        fs.rmSync(part, { recursive: true, force: true });
        fs.cpSync(from, part, { recursive: true, preserveTimestamps: true });
        fs.renameSync(part, to);
      }
      fs.rmSync(from, { recursive: true, force: true });
    }
    fs.rmSync(dir, { recursive: true, force: true });
  } catch { return false; }
  return !fs.existsSync(dir);
}
