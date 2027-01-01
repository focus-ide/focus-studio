// The AIs that worked together in a tab: each kind once (once for each subscription it works under), kept for the last tabs that had several (userData/teams.json). The
// start screen and the "+" menu offer the most frequent of them. A tab stays counted after its folder is deleted.
import { app, ipcMain } from "electron";
import * as fs from "fs";
import * as path from "path";
import type { AiPick, MemberKind, StartChoices } from "../../tabTypes";
import { readTabState, type TabState, tabState, tabStateFile } from "../chat/chatState";
import { projectKey } from "../core/folders";
import { log } from "../core/log";
import { readJson, writeSafe } from "../core/safeFile";
import { installedKinds } from "../members/programs";
import { aiKey, isSubId, subGone } from "../members/subscriptions";
import { homeDirs, tabFolderOf } from "./tabFolders";

/** dir: the tab's folder (projectKey); kinds: its AIs (aiKey); at: the last word of an AI in it (ms). */
export interface Team { dir: string; kinds: string[]; at: number }

/** So many tabs with several kinds are kept: those used last. */
const KEEP = 50;
/** While the AIs only go on talking, the file is written no more often than this (ms). */
const SAVE_EVERY = 5000;
const ORDER: MemberKind[] = ["claude", "codex", "gemini", "grok"];
const file = () => path.join(app.getPath("userData"), "teams.json");

/** An AI by its key (aiKey); undefined: not one. */
function aiOf(key: unknown): AiPick | undefined {
  const [kind, sub] = String(key).split(":");
  return (ORDER as string[]).includes(kind) && (sub === undefined || isSubId(sub)) ? { kind: kind as MemberKind, ...(sub ? { sub } : {}) } : undefined;
}
/** Each once, in the order of the menus. */
const inOrder = (keys: string[]) => [...new Set(keys)].sort((a, b) => ORDER.indexOf(aiOf(a)!.kind) - ORDER.indexOf(aiOf(b)!.kind) || (a < b ? -1 : 1));

/** The AIs (aiKey) that said at least a word in a tab, those that left it too. */
export function kindsAtWork(st: Pick<TabState, "msgs" | "members">): string[] {
  const spoke = new Set(st.msgs.map((m) => m.from));
  return inOrder((st.members ?? []).filter((m) => spoke.has(m.id)).map(aiKey));
}

/** The AIs that worked together, the most frequent first, of equal ones the last used; without those that need a program
 *  the computer has not or a subscription that was deleted. */
export function rankTeams(list: Team[], installed: Record<MemberKind, boolean>): AiPick[][] {
  const by = new Map<string, { kinds: string[]; n: number; at: number }>();
  for (const x of list) {
    const key = x.kinds.join(), was = by.get(key);
    by.set(key, { kinds: x.kinds, n: (was?.n ?? 0) + 1, at: Math.max(was?.at ?? 0, x.at) });
  }
  return [...by.values()].sort((a, b) => b.n - a.n || b.at - a.at).map((x) => x.kinds.map((k) => aiOf(k)!))
    .filter((ais) => ais.every((x) => installed[x.kind] && !subGone(x)));
}

let known: Team[] | undefined;
const newestOf = (list: Team[]) => list.sort((a, b) => b.at - a.at).slice(0, KEEP);

/** No list yet, or a broken one: made from the folders of the tabs that are there. */
function fromFolders(): Team[] {
  const out: Team[] = [];
  for (const { dir } of homeDirs()) try {
    const at = fs.statSync(tabStateFile(dir)).mtimeMs, st = readTabState(dir), kinds = st ? kindsAtWork(st) : [];
    if (kinds.length > 1) out.push({ dir: projectKey(dir), kinds, at });
  } catch { /* no chat in it */ }
  return newestOf(out);
}

function teams(): Team[] {
  if (known) return known;
  const r = readJson<{ teams: Team[] }>(file(), (v) => Array.isArray(v?.teams));
  if (r.value) {
    return (known = newestOf(r.value.teams.flatMap((x) => {
      const kinds = inOrder(Array.isArray(x?.kinds) ? x.kinds.map(String).filter(aiOf) : []);
      return typeof x?.dir === "string" && kinds.length > 1 ? [{ dir: x.dir, kinds, at: Number(x.at) || 0 }] : [];
    })));
  }
  const found = fromFolders();
  if (r.held) return found; // the list is there and cannot be read now: not written over, asked again
  known = found;
  save();
  return known;
}

let timer: NodeJS.Timeout | undefined;
function save() {
  clearTimeout(timer);
  timer = undefined;
  try { writeSafe(file(), JSON.stringify({ teams: known })); } catch (e) { log(`teams: ${e}`); }
}

/** An AI said something in a tab: which AIs work in it is noted once there are several. */
export function noteTeam(id: string) {
  const dir = tabFolderOf(id), kinds = dir ? kindsAtWork(tabState(id)) : [];
  if (!dir || kinds.length < 2) return;
  const key = projectKey(dir), list = teams(), was = list.find((x) => x.dir === key);
  if (!known) return;
  known = newestOf([{ dir: key, kinds, at: Date.now() }, ...list.filter((x) => x !== was)]);
  if (was?.kinds.length === kinds.length) timer ??= setTimeout(save, SAVE_EVERY); else save();
}

/** A tab's folder moved: it is the same tab. */
export function teamMoved(from: string, to: string) {
  const x = teams().find((t) => t.dir === projectKey(from));
  if (!x || !known) return;
  x.dir = projectKey(to);
  save();
}

export function registerTeamsIpc() {
  // the start screen and the menus of "+": which AIs are on the computer now, which worked together
  ipcMain.handle("start-choices", (): StartChoices => {
    const installed = installedKinds();
    return { installed, teams: rankTeams(teams(), installed) };
  });
}
