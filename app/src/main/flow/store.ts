// What a run was given stays as it was given: nobody writes to it, and the same file takes its room on the disk once, however many times it is given (its places are names of one file, hard links:
// every path stays, so does what lies beside it). No electron here.
import * as fs from "fs";
import type { FlowFile } from "../../flowTypes";
import { inFolder } from "../core/folders";

/** Smaller ones are not worth a link. */
const LEAST = 4096;
const twins = async (a: string, b: string) => { const [x, y] = await Promise.all([a, b].map((f) => fs.promises.stat(f, { bigint: true }))); return x.ino === y.ino && x.dev === y.dev; };

/** Nobody is to write to it, or it may be written to again. */
export const lock = (file: string, on: boolean) => { const { mode } = fs.statSync(file); fs.chmodSync(file, on ? mode & ~0o222 : mode | 0o200); };
export const lockedNow = (file: string) => !(fs.statSync(file).mode & 0o200);
/** Another name for a file that was given. false: there is none to be had (another drive, a disk without such names). */
export const alsoNamed = (file: string, to: string): Promise<boolean> => fs.promises.link(file, to).then(() => true, () => false);

/** What was given is not to be written to any more. dir: the folder of the run; what lies elsewhere is not Focus's to lock. */
export function seal(files: FlowFile[], dir: string) {
  for (const f of files) if (f.size && inFolder(dir, f.path)) try { lock(f.path, true); } catch { /* gone, or a disk without such marks */ }
}
/** A file becomes one more name of an equal one. The names it had before stay with what it was. false: it is held by a program, or there are no such names here: it stays as it is. */
export async function becomes(file: string, of: string): Promise<boolean> {
  const beside = `${file}.once`;
  if (await twins(file, of).catch(() => true)) return true;
  if (!await alsoNamed(of, beside)) return false;
  const shut = lockedNow(file);
  try { if (shut) lock(file, false); fs.renameSync(beside, file); return true; } // (a file that is not to be written to is not replaced either)
  catch { try { fs.unlinkSync(beside); if (shut) lock(file, true); } catch { /* the next look */ } return false; }
}
/** Of what was given now, each file that is the same as one given before becomes a name of that one. The bytes that are free by it. */
export async function once(now: FlowFile[], before: FlowFile[], dir: string): Promise<number> {
  let free = 0;
  for (const f of now) {
    if (f.size < LEAST || !f.print || !inFolder(dir, f.path)) continue;
    for (const x of before) if (x.size === f.size && x.print === f.print && x.path !== f.path && inFolder(dir, x.path)) {
      if (await twins(f.path, x.path).catch(() => true)) break;
      const st = [f.path, x.path].map((p) => fs.statSync(p, { throwIfNoEntry: false }));
      if (st.some((s) => s?.size !== f.size) || !lockedNow(x.path)) continue; // (one that can be written to may be another by now)
      if (await becomes(f.path, x.path)) { free += f.size; break; }
    }
  }
  return free;
}
