// The index of ChatGPT's conversations. Codex lists every conversation in a database of its folder (state_N.sqlite), and the
// ChatGPT app shows what is in that list: the tabs' conversations would stand among the person's own chats there. So the
// ChatGPT of a tab keeps its list in a folder of Focus's (CODEX_SQLITE_HOME, Codex's variable for it). The conversations
// themselves stay where Codex keeps them, in files under its folder's "sessions".
import { app } from "electron";
import * as fs from "fs";
import * as path from "path";
import { log } from "../core/log";
import { codexHome } from "./subscriptions";

type Sqlite = typeof import("node:sqlite");
const INDEX = /^state_(\d+)\.sqlite$/, COPIED = /^(state|goals)_\d+\.sqlite$/;
const list = (dir: string) => { try { return fs.readdirSync(dir); } catch { return []; } };

/** Codex has read all the conversations into it. One it is still reading makes a new start wait, for minutes at worst. */
function filled(file: string): boolean {
  const { DatabaseSync } = require("node:sqlite") as Sqlite, db = new DatabaseSync(file, { readOnly: true });
  try { return db.prepare("select status from backfill_state").get()?.status === "complete"; } finally { db.close(); }
}
/** A whole copy of a database that may be in use now. */
function copy(from: string, to: string) {
  const { DatabaseSync } = require("node:sqlite") as Sqlite, db = new DatabaseSync(from, { readOnly: true }), part = `${to}.part`;
  try {
    fs.rmSync(part, { force: true });
    db.prepare("vacuum into ?").run(part);
  } finally { db.close(); }
  fs.renameSync(part, to);
}

/** The folder for the list of the tabs' conversations; none: Codex uses its own. sub: an added subscription, whose folder
 *  is Focus's already. memories: Codex makes its memories from the conversations of its list, so the list stays one. */
export function codexIndexDir(sub: string | undefined, memories: boolean): string | undefined {
  if (sub || memories || process.env.CODEX_SQLITE_HOME) return undefined;
  const home = codexHome(), dir = path.join(app.getPath("userData"), "codex-index");
  try {
    fs.mkdirSync(dir, { recursive: true });
    // begun as a copy of Codex's own: an empty one would first read every conversation on the computer
    const has = list(dir), theirs = list(home).filter((n) => COPIED.test(n));
    for (const n of theirs) if (!has.includes(n)) copy(path.join(home, n), path.join(dir, n));
    const newest = list(dir).filter((n) => INDEX.test(n)).sort((a, b) => +INDEX.exec(b)![1] - +INDEX.exec(a)![1])[0];
    if (newest ? filled(path.join(dir, newest)) : !list(path.join(home, "sessions")).length) return dir;
  } catch (e) { log(`codex index: ${e}`); }
  return undefined;
}
