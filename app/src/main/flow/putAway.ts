// What goes from the folders of a run by hand (tidy.ts, tidyRun) is not deleted: it is carried to a folder elsewhere, with a list, and can be brought back from there. No electron here.
import { createHash } from "crypto";
import * as fs from "fs";
import * as path from "path";
import { projectKey } from "../core/folders";
import { newest, writeSafe } from "../core/safeFile";
import { lockedNow } from "./store";

/** The list beside files that were carried away: from where, and each of them. */
const LIST = "moved.json";
interface Moved { home: string; files: { rel: string; size: number; sum: string }[] }
async function sumOf(file: string): Promise<string> { const h = createHash("sha1"); for await (const part of fs.createReadStream(file)) h.update(part as Buffer); return h.digest("hex"); }
/** A copy with the same dates; the print of what it was made from, undefined: it is not whole. */
async function copyWhole(from: string, to: string, mode = 0): Promise<string | undefined> {
  const sum = await sumOf(from), st = await fs.promises.stat(from);
  await fs.promises.mkdir(path.dirname(to), { recursive: true });
  await fs.promises.copyFile(from, to, mode);
  if (!lockedNow(to)) await fs.promises.utimes(to, st.atime, st.mtime);
  return await sumOf(to) === sum ? sum : undefined;
}
const listIn = (dir: string): Moved | undefined => { try { return JSON.parse(fs.readFileSync(newest(path.join(dir, LIST)), "utf8")); } catch { return undefined; } };

/** Files of a tab (home) go to a folder elsewhere, under the paths they had, and are listed there: bringBack brings them home. */
export async function carryTo<T extends { at: string; size: number }>(home: string, files: T[], to: string): Promise<T[]> {
  const had = listIn(to), gone: T[] = [];
  if (had && projectKey(had.home) !== projectKey(home)) throw new Error(`${to} holds files of another tab: ${had.home}`);
  const rows = had?.files ?? [];
  await fs.promises.mkdir(to, { recursive: true });
  for (const f of files) try {
    const rel = path.relative(home, f.at), sum = await copyWhole(f.at, path.join(to, rel));
    if (!sum) continue;
    rows.splice(0, rows.length, ...rows.filter((x) => x.rel !== rel), { rel, size: f.size, sum });
    if (!writeSafe(path.join(to, LIST), JSON.stringify({ home, files: rows }, null, 1))) continue;
    await fs.promises.unlink(f.at); // (only now, that the other one is whole and on the list)
    gone.push(f);
  } catch { /* held */ }
  return gone;
}
/** What was carried away comes home, each file to its place; one that has another file there by now stays away. */
export async function bringBack(from: string): Promise<{ back: number; stays: string[] }> {
  const l = listIn(from), stays: string[] = [];
  if (!l) throw new Error(`There is no list in ${from}`);
  for (const f of l.files) try {
    const place = path.join(l.home, f.rel), sum = fs.existsSync(place) ? await sumOf(place) : await copyWhole(path.join(from, f.rel), place, fs.constants.COPYFILE_EXCL);
    if (sum !== f.sum) stays.push(f.rel);
  } catch { stays.push(f.rel); }
  return { back: l.files.length - stays.length, stays }; // (the files away are left there: they are deleted by hand)
}
