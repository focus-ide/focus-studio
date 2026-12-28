import * as fs from "fs";
import * as path from "path";

/** Branch copies inside a tab's folder: git's linked worktrees (a .git file). */
export function copiesIn(dir: string): string[] {
  try {
    return fs.readdirSync(dir, { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => path.join(dir, e.name))
      .filter((d) => { try { return fs.statSync(path.join(d, ".git")).isFile(); } catch { return false; } });
  } catch { return []; }
}
