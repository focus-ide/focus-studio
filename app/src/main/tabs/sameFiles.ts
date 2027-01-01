// Files of a tab that are the same: names of one file, or equal ones. An archive takes each once and names the others. No electron here.
import { createHash } from "crypto";
import * as fs from "fs";

/** A file that is the same as another one (paths from the tab's folder, with "/"); at: its own time; link: nobody is to write to either of them, so one file with both names will do. */
export interface SameFile { from: string; to: string; at: number; link?: true }
/** id: which file it is, of one that has several names. */
export interface Weighed { rel: string; abs: string; size: number; mtime: Date; mode: number; id?: string }

/** Files as they weigh: one with several names at the first of them. */
export function eachOnce<T extends { size: number; id?: string }>(files: T[]): T[] {
  const seen = new Set<string>();
  return files.map((f) => (f.id && (seen.has(f.id) || !seen.add(f.id)) ? { ...f, size: 0 } : f));
}

/** Smaller ones are not worth a line. */
const LEAST = 32 * 1024;
/** One written so lately may be written again before it is packed. */
const STILL_MS = 5 * 60_000;
const shut = (f: Weighed) => !(f.mode & 0o200);
const worth = (f: Weighed) => f.size >= LEAST && (shut(f) || Date.now() - f.mtime.getTime() > STILL_MS) && !/(^|\/)\.git\//.test(f.rel);
/** Those that may be the same: of one size. */
export function alike<T extends Weighed>(files: T[]): T[][] {
  const sizes = new Map<number, T[]>();
  for (const f of files) if (worth(f)) sizes.set(f.size, [...(sizes.get(f.size) ?? []), f]);
  return [...sizes.values()].filter((l) => l.length > 1);
}
async function firsts<T extends Weighed>(groups: T[][], sum: (f: T) => Promise<string>, same: (f: T, first: T) => void, stop?: AbortSignal) {
  for (const group of groups) {
    const ids = new Map<string, T>(), sums = new Map<string, T>();
    for (const f of group) try {
      if (stop?.aborted) break;
      const twin = f.id && ids.get(f.id);
      if (twin) { same(f, twin); continue; }
      const s = await sum(f), first = sums.get(s);
      if (first) same(f, first); else sums.set(s, f);
      if (f.id) ids.set(f.id, first ?? f);
    } catch { /* gone, or held: it is one by itself */ }
    stop?.throwIfAborted();
  }
}
const LOOKS = 64;
/** So many sizes are looked through side by side. */
const LANES = 8;
/** Which files repeat an earlier one of the list, seen quickly: of one size, and the same at many places from the beginning to the end. For a size that is told, not for what is packed. */
export async function repeated<T extends Weighed>(files: T[], stop?: AbortSignal): Promise<Set<T>> {
  const out = new Set<T>(), groups = alike(files);
  await Promise.all(Array.from({ length: LANES }, (_, lane) => {
    const at = Buffer.alloc(4096);
    return firsts(groups.filter((_g, i) => i % LANES === lane), async (f) => {
      const h = createHash("sha1"), file = await fs.promises.open(f.abs);
      try { for (let i = 0; i <= LOOKS; i++) { const from = Math.floor(((f.size - at.length) * i) / LOOKS); const { bytesRead } = await file.read(at, 0, at.length, from); h.update(at.subarray(0, bytesRead)); } } finally { await file.close(); }
      return h.digest("hex");
    }, (f) => out.add(f), stop);
  }));
  return out;
}
/** The same ones among them, by their content. seen: so many bytes more were read. */
export async function sameFiles(groups: Weighed[][], seen: (bytes: number) => void, stop?: AbortSignal): Promise<SameFile[]> {
  const out: SameFile[] = [];
  await firsts(groups, async (f) => {
    const h = createHash("sha256");
    for await (const part of fs.createReadStream(f.abs, { signal: stop })) { h.update(part as Buffer); seen((part as Buffer).length); }
    return h.digest("hex");
  }, (f, first) => out.push({ from: first.rel, to: f.rel, at: f.mtime.getTime(), ...(shut(f) && shut(first) ? { link: true as const } : {}) }), stop);
  return out;
}
