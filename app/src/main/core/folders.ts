// Folders compared: the key a folder is known by, whether one lies inside another.
import * as fs from "fs";
import * as path from "path";
import { isWin } from "./env";

export const projectKey = (p: string) => (isWin || process.platform === "darwin" ? path.resolve(p).toLowerCase() : path.resolve(p));

/** p lies in the folder (or is it). */
export function inFolder(dir: string, p: string): boolean {
  const d = projectKey(dir), k = projectKey(p);
  return k === d || k.startsWith(d.endsWith(path.sep) ? d : d + path.sep);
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
