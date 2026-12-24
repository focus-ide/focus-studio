// Focus's own files of state (chats, tabs, settings, accounts). A write goes beside the file and is renamed in: one cut short
// (power, a full disk, a killed process) leaves the former file whole. A file held for a moment by another program
// (antivirus, backup) is read again; a broken one is kept aside, and its last good copy (.bak) answers. A finished write that
// could not take the file's place waits beside it (.tmp) and is what the next reading gets.
import * as fs from "fs";

const HELD = new Set(["EPERM", "EBUSY", "EACCES"]);
const codeOf = (e: unknown) => (e as NodeJS.ErrnoException)?.code ?? "";
const pause = (ms: number) => void Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

/** Writes the whole text or nothing; the file itself is never written into. false: it is held, the whole text waits beside it
 *  (newest finds it there). Throws when the text could not be written at all. */
export function writeSafe(file: string, text: string): boolean {
  const tmp = `${file}.tmp`, part = `${file}.new`; // a finished write that waits is not written into either
  const fd = fs.openSync(part, "w");
  try { fs.writeFileSync(fd, text); fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
  for (let i = 0; ; i++) {
    try { fs.renameSync(part, file); fs.rmSync(tmp, { force: true }); return true; }
    catch (e) {
      if (!HELD.has(codeOf(e))) throw e;
      if (i >= 5) { fs.renameSync(part, tmp); return false; }
      pause(30 * (i + 1));
    }
  }
}

const aThing = (v: any) => !!v && typeof v === "object";
/** Where a file's newest whole text is: in the file, or in a finished write waiting beside it (it takes its place now if it
 *  can). One cut short or older than the file does not count. */
export function newest(file: string, good: (v: any) => boolean = aThing): string {
  const tmp = `${file}.tmp`, at = (f: string) => fs.statSync(f, { throwIfNoEntry: false })?.mtimeMs ?? 0;
  try { if (at(tmp) <= at(file) || !good(JSON.parse(fs.readFileSync(tmp, "utf8")))) return file; } catch { return file; }
  try { fs.renameSync(tmp, file); return file; } catch { return tmp; }
}

/** What a file holds as JSON. missing: there is none; held: it is there and cannot be read now - not to be written over;
 *  copy: the value is not of the file itself (its last good copy, or a finished write waiting beside it). */
export interface ReadJson<T> { value?: T; missing?: true; held?: true; copy?: true }

const keptBroken = new Set<string>(); // broken files whose copy is kept already in this run

export function readJson<T>(file: string, good: (v: any) => boolean = aThing): ReadJson<T> {
  const parse = (f: string): T | undefined => {
    try { const v = JSON.parse(fs.readFileSync(f, "utf8").replace(/^\uFEFF/, "")); return good(v) ? (v as T) : undefined; } catch { return undefined; }
  };
  const from = newest(file, good), waiting = from === file ? undefined : parse(from);
  if (waiting !== undefined) return { value: waiting, copy: true };
  let raw: string | undefined;
  for (let i = 0; i < 4 && raw === undefined; i++) {
    try { raw = fs.readFileSync(file, "utf8"); }
    catch (e) { if (codeOf(e) === "ENOENT") break; pause(40); }
  }
  if (raw !== undefined) {
    try { const v = JSON.parse(raw.replace(/^\uFEFF/, "")); if (good(v)) return { value: v as T }; } catch { /* broken */ }
    if (raw.trim() && !keptBroken.has(file)) {
      keptBroken.add(file);
      try { fs.writeFileSync(`${file}.broken-${Date.now()}`, raw, { flag: "wx" }); } catch { /* no copy of it */ }
    }
  } else if (fs.existsSync(file)) return { held: true };
  const copy = parse(`${file}.bak`);
  return copy !== undefined ? { value: copy, copy: true } : raw === undefined ? { missing: true } : {};
}

/** The file as it is becomes its last good copy. */
export function keepCopy(file: string) {
  try { fs.copyFileSync(file, `${file}.bak`); } catch { /* the older copy stays */ }
}
