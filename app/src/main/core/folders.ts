// Folders compared: the key a folder is known by, whether one lies inside another.
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { home } from "./processes";

export const projectKey = (p: string) => (process.platform === "win32" || process.platform === "darwin" ? path.resolve(p).toLowerCase() : path.resolve(p));

/** p lies in the folder (or is it). */
export function inFolder(dir: string, p: string): boolean {
  const d = projectKey(dir), k = projectKey(p);
  return k === d || k.startsWith(d.endsWith(path.sep) ? d : d + path.sep);
}
/** A place on another computer: to look there may take long when that one does not answer. */
export const onNetwork = (p: string) => /^[\\/]{2}(?![?.][\\/])/.test(p);
/** A folder that holds everything: a disk, the user's own folder or what it lies in. */
export const isWide = (d: string) => path.dirname(d) === d || inFolder(d, home) || projectKey(d) === projectKey(home);
/** Where programs keep sign-ins and keys: what begins with a dot right in the user's own folder (.ssh), and the folder of the programs' data, but for the temporary files in it. */
export function isPrivate(d: string): boolean {
  const real = realPath(d), at = path.relative(realPath(home), real), top = at.split(path.sep)[0];
  return !!at && top !== ".." && !path.isAbsolute(at) && (top.startsWith(".") || (/^(AppData|Library)$/i.test(top) && !inFolder(realPath(os.tmpdir()), real)));
}
/** The path with its links followed as far as it exists. */
export function realPath(p: string): string {
  for (let d = p, rest = ""; ; ) {
    try { return path.join(fs.realpathSync.native(d), rest); } catch { /* not there yet: its parent */ }
    const up = path.dirname(d);
    if (up === d) return p;
    rest = path.join(path.basename(d), rest);
    d = up;
  }
}

/** A file with several names (hard links) takes its room once. Of one that has more than one name: which file it is. */
export async function manyNamed(file: string, st: fs.Stats): Promise<string | undefined> {
  if (st.nlink < 2) return undefined;
  const { dev, ino } = await fs.promises.stat(file, { bigint: true });
  return `${dev}:${ino}`;
}
