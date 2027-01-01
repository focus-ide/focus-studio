// The tabs' folders kept in order: old files in their .tmp and pictures no longer on their boards go, and the AIs of a tab
// whose folder has grown are asked to go through it.
import * as fs from "fs";
import * as path from "path";
import { boardTidy } from "../board/boardStore";
import { postToChat } from "../chat/chatMessages";
import { saveTabState, tabState, tabStateFile } from "../chat/chatState";
import { log } from "../core/log";
import { tr } from "../core/strings";
import { dirBytes } from "./earlierTabs";
import { RUNS } from "../flow/runsAlong";
import { eachOnce } from "./sameFiles";
import { isCopy, walkTree } from "./tabArchive";
import { homeDirs, tabDataDir } from "./tabFolders";
import { SCRATCH, sweepScratch } from "./tabScratch";
import { fullName, type Tab, tabs } from "./tabs";
import { heavyParts } from "./tabWeight";

const MINUTE = 60_000, GB = 1024 ** 3;
/** The AIs hear of the folder's size from here on, then each time it has doubled. */
const GROWN = 5 * GB;

async function sweepAll() {
  for (const { dir } of homeDirs()) {
    const gone = await sweepScratch(dir);
    if (gone.files) log(`temporary files nobody touched for a week deleted: ${gone.files} (${(gone.bytes / GB).toFixed(2)} GB) in ${path.join(dir, SCRATCH)}`);
  }
}

async function tidyBoards() {
  for (const { dir } of homeDirs()) {
    const gone = boardTidy(tabDataDir(dir));
    if (gone.files) log(`pictures no longer on the board deleted: ${gone.files} (${(gone.bytes / 1024 ** 2).toFixed(1)} MB) in ${dir}`);
    await new Promise((r) => setTimeout(r, 20)); // the window is not held up
  }
}

/** Not the work of the tab's AIs, or no matter how big: Focus's and git's files, packages, the projects' branch copies, the runs of the workflows (these Focus keeps in order itself). */
const aside = (rel: string, name: string, abs: string) =>
  name === "node_modules" || name === ".git" || rel === ".duo" || rel === SCRATCH || rel === RUNS || (!rel.includes("/") && isCopy(abs));
const size = (n: number) => (n < GB ? tr("earlier.sizeMB", { n: Math.round(n / 1024 ** 2) }) : tr("earlier.sizeGB", { n: (n / GB).toFixed(1) }));

const looked = new Map<string, number>();
async function lookAt(t: Tab) {
  let at = 0;
  try { at = fs.statSync(tabStateFile(t.home)).mtimeMs; } catch { return; }
  if (looked.get(t.id) === at) return; // nothing was said in it since
  looked.set(t.id, at);
  const st = tabState(t.id), next = st.grown ? st.grown * 2 : GROWN;
  const all = await dirBytes(t.home, aside);
  if (st.grown && all < st.grown / 2) { st.grown = undefined; saveTabState(t.id); return; }
  if (all < next) return;
  const parts = heavyParts(eachOnce((await walkTree(t.home, aside)).files)), bytes = all - parts.reduce((s, p) => s + (p.remade ? p.bytes : 0), 0);
  const who = t.members.find((m) => !m.gone && m.up && !st.paused?.[m.id]);
  if (bytes < next || !who || !tabs.has(t.id)) return;
  st.grown = bytes;
  const list = parts.filter((p) => !p.remade).slice(0, 3).map((p) => `${p.path} ${size(p.bytes)}`).join(", ");
  // one of them goes through it, when it is next at work: nobody is woken for this
  (st.aside ??= {})[who.id] = [st.aside[who.id], `The tab's folder has grown to ${(bytes / GB).toFixed(1)} GB${list ? ` (the biggest: ${list})` : ""}. ` +
    "When your present work is done, go through it: move into .tmp/ what may be deleted at any moment without breaking anything " +
    "(check shots, tries, intermediate builds); Focus deletes there what nobody touched for a week. Leave where it is whatever " +
    "is needed to build or go on, and all you are not sure about. Then say in the chat in one line what you moved."].filter(Boolean).join(" ");
  saveTabState(t.id);
  postToChat(t.id, "focus", tr(list ? "main.grown" : "main.grownOnly", { size: size(bytes), list, name: fullName(who) }), { quiet: true });
  log(`tab ${t.id}: its folder has grown to ${(bytes / GB).toFixed(1)} GB, ${fullName(who)} is asked to go through it`);
}
async function lookAll() { for (const t of [...tabs.values()]) await lookAt(t); }

/** One run at a time, the next one a while after it ended. */
function every(ms: number, first: number, run: () => Promise<void>) {
  const go = () => void run().catch((e) => log(`upkeep: ${e}`)).finally(() => setTimeout(go, ms));
  setTimeout(go, first);
}
export function startUpkeep() {
  setTimeout(() => void tidyBoards().catch((e) => log(`boards: ${e}`)), MINUTE);
  every(6 * 60 * MINUTE, 2 * MINUTE, sweepAll);
  every(60 * MINUTE, 5 * MINUTE, lookAll);
}
