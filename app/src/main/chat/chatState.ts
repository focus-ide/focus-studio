// A tab's chat and picks as kept on disk (<home>/.duo/state.json): their shape, reading and saving.
import * as fs from "fs";
import * as path from "path";
import type { FlowSlot } from "../../flowTypes";
import type { AlarmInfo, MemberInfo } from "../../tabTypes";
import { log } from "../core/log";
import { keepCopy, readJson, writeSafe } from "../core/safeFile";
import type { AutoHold } from "../members/autopause";
import { nameMembers } from "../members/memberNames";
import type { Device } from "../result/resultPage";
import { tabFolderOf, tabDataDir } from "../tabs/tabFolders";
import { fullName, memberInfo, type Place, type Tab, tabs } from "../tabs/tabs";
import { fillSizes, lockFile, ofChat } from "./chatImages";

/** An AI of the tab by its id. */
export type MemberId = string;

/** Who wrote a message: "user", "focus" (Focus's own notes), else the AI's id. */
export type MessageFrom = string;
/** An audio or video clip of a chat message: the original file, its sound as 16 kHz mono WAV, a video's frames (JPEG). */
export interface ChatMedia { kind: "audio" | "video"; file: string; sec: number; audio?: string; frames?: string[]; w?: number; h?: number }
/** quiet: a message for the record (chat_post quiet=true) - shown, but it wakes nobody; it goes with the next one.
 *  to: the AIs its text names: only they are woken; none = everyone. ask: its AI cannot go on without the person's answer
 *  (aside: the person put the question aside).
 *  now: Focus's word that the tab's folder moved: a working AI hears it at once, an idle one with its next message.
 *  dims: each image's width and height (as `images`; [0, 0] unknown), so the window sizes its cells before they load. */
export interface ChatMsg {
  n: number; from: MessageFrom; text: string; at: number; re?: number; like?: 1 | -1; images?: string[]; dims?: [number, number][];
  media?: ChatMedia[]; quiet?: true; to?: string[]; ask?: true; aside?: true; now?: true;
  /** The program of this family is not on the computer: the window offers help under the line. */
  help?: MemberInfo["kind"];
  /** An alarm's work (its id): the person's text it brought, or Focus's word of what it did. */
  alarm?: string;
  /** How a workflow goes on: the AIs read it, the person sees it on the scheme and not in the chat. */
  onScheme?: true;
  /** Focus's word that a consultation with an expert is over: the number of the question. */
  consult?: number;
}
/** The model and effort the user picked for an agent of the tab (applied at its start and on the fly). */
export interface ModelPick { model: string; effort: string }
/** A tab's own state (<home>/.duo/state.json). Everything per AI is by its id. */
export interface TabState {
  msgs: ChatMsg[]; result?: { target: string; device: Device; windows?: { path: string; label: string }[] };
  /** Everyone who is or was in the tab, each with its conversation, to resume exactly it when the tab is opened again. */
  members?: (MemberInfo & { session?: string })[];
  /** Where the tab's tools looked last. */
  place?: Partial<Place>;
  models?: Record<string, ModelPick | undefined>;
  /** What a Grok's conversation was last started with ("<model> <effort>"): going on it keeps that, unless told of another. */
  ranWith?: Record<string, string>;
  /** The task's name: the user's first message, shortened, until an AI names it (duo_title) or the user renames the tab. */
  title?: string;
  /** Each AI's read cursor: it has taken every message up to #n (chat_history, a delivery); nothing up to it is
   *  delivered to it again. */
  read?: Record<string, number | undefined>;
  /** Messages after the cursor an AI already has in full (the user's text in a tool's answer, a part of the chat
   *  it viewed): not delivered again; the cursor moves over them once the gap before them is read. */
  seen?: Record<string, number[] | undefined>;
  /** AIs the person disconnected from the chat for a while: nothing of the chat reaches them, they work on. */
  paused?: Record<string, true | undefined>;
  /** The messages an AI missed while disconnected (first and last number): named once in its next delivery. */
  missed?: Record<string, [number, number] | undefined>;
  /** An autopause under way (autoCheck). */
  autoHold?: Record<string, AutoHold | undefined>;
  /** AIs switched off, by the person or by the autopause: their programs do not start with the tab. */
  off?: Record<string, true | undefined>;
  /** Those an alarm's pause switched off: lifting the pause switches them on again. */
  alarmOff?: Record<string, true | undefined>;
  /** Usage windows ("five:<reset>") the person let an AI go on in (play during its autopause): left alone until they
   *  renew. */
  autoLet?: Record<string, string[] | undefined>;
  /** What an AI is to know with its next delivery, whenever that comes (it is not woken for it). */
  aside?: Record<string, string | undefined>;
  /** The line an AI gets with its next delivery once its autopause is over. */
  autoBack?: Record<string, string | undefined>;
  /** The tab's alarms (alarms.ts), in the person's own order. */
  alarms?: AlarmInfo[];
  /** The folder's size in bytes when its AIs were last asked to go through it (tabUpkeep.ts). */
  grown?: number;
  /** The workflow that is open in the tab, by its name (flow/places.ts finds its file). */
  flow?: string;
  /** What its first run was about: tabs with one workflow are told apart by it. */
  flowTask?: string;
  /** Which of its runs was looked at when the tab closed, 0: the scheme itself. */
  flowAt?: number;
  /** So many AIs of each program work at once in all its runs, by the person's word (flow/slots.ts). */
  flowMost?: Partial<Record<FlowSlot, number>>;
  /** The template it was opened from (tabs/templates.ts); "": a new one is being made in it. */
  template?: string;
  /** Why the workflow of that template did not come into the tab. */
  templateFault?: string;
  /** The panels as the user left them (the window's own shape: order, widths, terminals shown). */
  layout?: unknown;
}
export const tabStates = new Map<string, TabState>();
export const saveTimers = new Map<string, NodeJS.Timeout>();
export const tabStateFile = (dir: string) => path.join(tabDataDir(dir), "state.json");
/** A message's author as the AIs read it. */
export const nameOf = (id: string, from: MessageFrom): string => {
  if (from === "user") return "the user";
  if (from === "focus") return "Focus";
  const m = tabs.get(id)?.members.find((x) => x.id === from);
  return m ? fullName(m) : from;
};

/** keep: the file read well becomes its last good copy. */
export function readTabState(dir: string, keep = false): TabState | undefined {
  try {
    const r = readJson<TabState & { claudeSession?: string; codexSession?: string }>(tabStateFile(dir), (v) => Array.isArray(v?.msgs)), st = r.value;
    if (!st) return undefined;
    if (keep && !r.copy) keepCopy(tabStateFile(dir));
    // a chat of one Claude and one ChatGPT without names of their own
    st.members ??= [{ id: "claude", kind: "claude", name: "", tint: 0, session: st.claudeSession }, { id: "codex", kind: "codex", name: "", tint: 0, session: st.codexSession }];
    delete st.claudeSession;
    delete st.codexSession;
    nameMembers(st.members);
    return st;
  } catch { return undefined; }
}

/** The chat, picks and layout of a tab: kept in its own folder's .duo, so the tab can be opened again any time. */
export function tabState(id: string): TabState {
  let st = tabStates.get(id);
  if (st) return st;
  const dir = tabFolderOf(id), read = dir ? readTabState(dir, true) : undefined;
  if (dir && !read && fs.existsSync(tabStateFile(dir))) { unreadableStates.add(id); log(`chat of ${dir} could not be read`); }
  st = read ?? { msgs: [] };
  for (const m of st.msgs) for (const f of [...(m.images ?? []), ...(m.media ?? []).map((x) => x.file)]) if (f && ofChat(f)) lockFile(f); // kept before the lock (one shown by a link is not the chat's own)
  if (fillSizes(st)) saveTabState(id); // a chat kept before the sizes: saved once with them
  // a chat kept before the read cursors: everything in it was delivered then. A new one has them from its first message on
  if (!st.read) { const top = st.msgs.at(-1)?.n; st.read = top ? Object.fromEntries((st.members ?? []).map((m) => [m.id, top])) : {}; }
  tabStates.set(id, st);
  return st;
}

/** Tabs whose chat was there but could not be read: that file is set aside before anything is written in its place. */
export const unreadableStates = new Set<string>();
/** A tab's chat goes to disk. false: it could not; it stays unsaved (its timer stands) and is tried again, after a longer
 *  pause each time. */
export function writeTabState(id: string): boolean {
  if (putTabState(id)) { saveWaits.delete(id); return true; }
  const ms = Math.min(60_000, (saveWaits.get(id) ?? 500) * 2);
  saveWaits.set(id, ms);
  saveLater(id, ms);
  return false;
}
const saveWaits = new Map<string, number>(); // the pause before the next try, after a write that failed
/** Tabs whose chat is nowhere on the disk as it is now: the last write failed altogether (a full disk). */
const unkept = new Set<string>();
/** What is not on disk yet is written now. false: it cannot be, and nothing on the disk holds it. */
export const keptNow = (id: string): boolean => !saveTimers.has(id) || writeTabState(id) || !unkept.has(id);
function putTabState(id: string): boolean {
  unkept.add(id);
  const st = tabStates.get(id), dir = tabFolderOf(id);
  if (!st || !dir) { unkept.delete(id); return true; } // nothing to write
  if (unreadableStates.has(id)) {
    try { fs.copyFileSync(tabStateFile(dir), `${tabStateFile(dir)}.unread-${Date.now()}`); unreadableStates.delete(id); }
    catch (e) { log(`chat save: the unread one cannot be set aside: ${e}`); return false; }
  }
  try {
    fs.mkdirSync(tabDataDir(dir), { recursive: true });
    const there = writeSafe(tabStateFile(dir), JSON.stringify(st));
    unkept.delete(id);
    if (there) return true;
    log("chat save: its file is held, the new one waits beside it");
  } catch (e) { log(`chat save: ${e}`); }
  return false;
}

function saveLater(id: string, ms: number) {
  clearTimeout(saveTimers.get(id));
  saveTimers.set(id, setTimeout(() => { saveTimers.delete(id); writeTabState(id); }, ms));
}
export const saveTabState = (id: string) => saveLater(id, 400);

/** A tab's chat leaves memory: what is not on disk yet is written now, once more after a failure. */
export function dropTabState(id: string) {
  if (saveTimers.has(id) && !writeTabState(id)) writeTabState(id);
  clearTimeout(saveTimers.get(id));
  saveTimers.delete(id);
  saveWaits.delete(id);
  unreadableStates.delete(id);
  unkept.delete(id);
  tabStates.delete(id);
}

/** The tab's AIs and where it looks, for its next opening. */
export function saveMembers(t: Tab) {
  const st = tabState(t.id);
  st.members = t.members.map((m) => ({ ...memberInfo(m), ...(m.session ? { session: m.session } : {}) }));
  saveTabState(t.id);
}
