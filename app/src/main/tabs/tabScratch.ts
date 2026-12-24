// The tab's folder for temporary things, .tmp: the AIs put there what may go at any moment (check shots, tries,
// intermediate builds). It stays out of the tab's versions and of an export, and what nobody touched for a week is
// deleted from it. No electron here (tabUpkeep.ts says when).
import * as fs from "fs";
import * as path from "path";

/** At the top of the tab's folder. */
export const SCRATCH = ".tmp";
/** When each folder in it was first seen (a folder moved in brings files with old dates: they get their week from then). */
export const SCRATCH_SEEN = "tmp-seen.json";
const LIFE = 7 * 24 * 3600_000;

/** Deletes from the tab's .tmp the files nobody touched for a week and the folders left empty. Links are not followed; a git
 *  repository in it is left alone (it may hold work that is nowhere else). */
export async function sweepScratch(tabFolder: string, now = Date.now()): Promise<{ files: number; bytes: number }> {
  const root = path.join(tabFolder, SCRATCH), seenFile = path.join(tabFolder, ".duo", SCRATCH_SEEN), gone = { files: 0, bytes: 0 };
  try { if (!(await fs.promises.lstat(root)).isDirectory()) return gone; } catch { return gone; }
  let was: Record<string, unknown> = {};
  try { was = JSON.parse(await fs.promises.readFile(seenFile, "utf8")) ?? {}; } catch { /* its first sweep */ }
  const seen: Record<string, number> = {};
  /** from: when the folder, or one it lies in, was first seen here. true: nothing is left in it. */
  const walk = async (dir: string, rel: string, from: number): Promise<boolean> => {
    const mine = Number(was[rel]) || now, since = Math.max(from, mine);
    let list: fs.Dirent[];
    try { list = await fs.promises.readdir(dir, { withFileTypes: true }); } catch { return false; }
    if (list.some((e) => e.name === ".git")) return false;
    let left = 0;
    for (const e of list) {
      const p = path.join(dir, e.name), r = rel ? `${rel}/${e.name}` : e.name;
      if (e.isDirectory()) {
        if (await walk(p, r, since)) try { await fs.promises.rmdir(p); delete seen[r]; continue; } catch { /* in use */ }
      } else if (e.isFile()) {
        try {
          const st = await fs.promises.lstat(p);
          if (now - Math.max(since, st.mtimeMs, st.ctimeMs, st.birthtimeMs || 0) > LIFE) {
            await fs.promises.rm(p, { force: true });
            gone.files++;
            gone.bytes += st.size;
            continue;
          }
        } catch { /* in use: the next sweep */ }
      }
      left++;
    }
    seen[rel] = mine;
    return !left && now - since > LIFE;
  };
  await walk(root, "", 0);
  try { await fs.promises.writeFile(seenFile, JSON.stringify(seen)); } catch { /* the week begins anew */ }
  return gone;
}
