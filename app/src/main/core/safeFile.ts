// Focus's own files of state (chats, tabs, settings, accounts). A write goes beside the file and is renamed in: one cut short
// (power, a full disk, a killed process) leaves the former file whole. A file held for a moment by another program
// (antivirus, backup) is read again; a broken one is kept aside, and its last good copy (.bak) answers.
import * as fs from "fs";

const HELD = new Set(["EPERM", "EBUSY", "EACCES"]);
const codeOf = (e: unknown) => (e as NodeJS.ErrnoException)?.code ?? "";
const pause = (ms: number) => void Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

/** Writes the whole text or nothing. Throws when neither way worked. */
export function writeSafe(file: string, text: string) {
  const tmp = `${file}.tmp`;
  const fd = fs.openSync(tmp, "w");
  try { fs.writeFileSync(fd, text); fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
  for (let i = 0; ; i++) {
    try { fs.renameSync(tmp, file); return; }
    catch (e) {
      if (!HELD.has(codeOf(e))) throw e;
      if (i < 5) { pause(30 * (i + 1)); continue; }
      fs.writeFileSync(file, text); // renaming is refused, writing may not be
      fs.rmSync(tmp, { force: true });
      return;
    }
  }
}

/** What a file holds as JSON. missing: there is none; held: it is there and cannot be read now - not to be written over;
 *  copy: the value is of the last good copy. */
export interface ReadJson<T> { value?: T; missing?: true; held?: true; copy?: true }

const keptBroken = new Set<string>(); // broken files whose copy is kept already in this run

export function readJson<T>(file: string, good: (v: any) => boolean = (v) => !!v && typeof v === "object"): ReadJson<T> {
  const parse = (f: string): T | undefined => {
    try { const v = JSON.parse(fs.readFileSync(f, "utf8").replace(/^\uFEFF/, "")); return good(v) ? (v as T) : undefined; } catch { return undefined; }
  };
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
