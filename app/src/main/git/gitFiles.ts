// What git's own files tell without git being started: where a folder's git folder is, its branch, a commit, the project's
// copies. Undefined: it is kept there in some other way (or is not there), git is to be asked.
import * as fs from "fs";
import * as path from "path";

const read = (...p: string[]) => { try { return fs.readFileSync(path.join(...p), "utf8"); } catch { return undefined; } };
const SHA = /^([0-9a-f]{40}|[0-9a-f]{64})\s*$/;

/** Of a folder that is the top of a repository or of a copy. */
export function gitDirAt(dir: string): string | undefined {
  if (process.env.GIT_DIR) return undefined;
  let at: string | undefined = path.join(path.resolve(dir), ".git");
  try { if (!fs.statSync(at).isDirectory()) { const to = /^gitdir: (.+?)\s*$/.exec(read(at) ?? "")?.[1]; at = to && path.resolve(dir, to); } } catch { return undefined; }
  return at && fs.existsSync(path.join(at, "HEAD")) ? at : undefined;
}
/** The project's git folder, which those of its copies lie in. */
export function commonOf(gd: string): string {
  const to = read(gd, "commondir")?.trim();
  return to ? path.resolve(gd, to) : gd;
}
/** "": on no branch. */
function headOf(gd: string): string | undefined {
  const head = read(gd, "HEAD") ?? "", on = /^ref: refs\/heads\/(.+?)\s*$/.exec(head)?.[1];
  return on ? (on === ".invalid" ? undefined : on) : SHA.test(head) ? "" : undefined;
}
export function branchAt(dir: string): string | undefined {
  const gd = gitDirAt(dir);
  return gd && headOf(gd);
}
/** ref: HEAD or a full name. */
export function commitAt(gd: string, ref: string): string | undefined {
  const common = commonOf(gd);
  for (let i = 0; i < 5; i++) {
    const text = read(ref === "HEAD" ? gd : common, ref);
    const to = text && /^ref: (.+?)\s*$/.exec(text)?.[1];
    if (to) { ref = to; continue; }
    if (text !== undefined) return SHA.exec(text)?.[1];
    const all = "\n" + (read(common, "packed-refs") ?? ""), end = all.indexOf(` ${ref}\n`);
    return end < 0 ? undefined : SHA.exec(all.slice(all.lastIndexOf("\n", end) + 1, end))?.[1];
  }
  return undefined;
}
/** Of a copy: only the code of its branch is checked out there. False: not said in its own settings. */
export const thinAt = (dir: string) => { const gd = gitDirAt(dir); return !!gd && /^\s*sparseCheckout\s*=\s*true\s*$/im.test(read(gd, "config.worktree") ?? ""); };
/** The main folder first, then the copies ("": on no branch), as `git worktree list` has them. */
export function worktreesAt(dir: string): { dir: string; branch: string }[] | undefined {
  const gd = gitDirAt(dir), common = gd && commonOf(gd);
  if (!common || path.basename(common) !== ".git") return undefined;
  const out: { dir: string; branch: string }[] = [], add = (its: string, folder: string) => { const branch = headOf(its); if (branch !== undefined) out.push({ dir: folder, branch }); return branch !== undefined; };
  if (!add(common, path.dirname(common))) return undefined;
  let names: string[] = [];
  try { names = fs.readdirSync(path.join(common, "worktrees")); } catch { /* none */ }
  for (const n of names) {
    const its = path.join(common, "worktrees", n), at = read(its, "gitdir")?.trim();
    if (!at || !add(its, path.dirname(path.resolve(its, at)))) return undefined;
  }
  return out;
}
