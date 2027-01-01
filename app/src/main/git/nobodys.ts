// What lies in the project's main folder and no tab made. It is nobody's to decide about: changes stay with the branch they were made on, new files with the folder.
import * as fs from "fs";
import * as path from "path";
import * as G from "./git";

const MARK = /^(?:On [^:]*: )?focus: left on (.+), \d{4}-\d\d-\d\dT[\d-]+Z$/;
/** The name of such changes in git stash. Not translated: Focus knows the branch by it. */
export const leftLabel = (branch: string, stamp: string) => `focus: left on ${branch}, ${stamp}`;
export interface Left { sha: string; label: string }
/** The changes that wait in git stash for this branch to be in the main folder again, the oldest first. Whoever takes such an entry himself has settled it. */
export async function leftOn(repo: string, branch: string): Promise<Left[]> {
  const r = await G.git(repo, ["stash", "list", "--format=%H %gs"]);
  return r.out.split(/\r?\n/).flatMap((l) => { const label = l.slice(41); return MARK.exec(label)?.[1] === branch ? [{ sha: l.slice(0, 40), label }] : []; }).reverse();
}

const list = (common: string) => path.join(common, "focus-stays");
/** The new files that stayed in the folder when the branch they were made on left it: they go with no tab. */
export function staying(common: string): Set<string> { try { return new Set(fs.readFileSync(list(common), "utf8").split("\n").filter(Boolean)); } catch { return new Set(); } }
export function noteStaying(common: string, files: ReadonlySet<string>) {
  if (files.size) fs.writeFileSync(list(common), [...files].join("\n")); else fs.rmSync(list(common), { force: true });
}
