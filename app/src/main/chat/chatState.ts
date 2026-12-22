// A tab's chat and picks as kept on disk (<home>/.duo/state.json): their shape, reading and saving.
import * as fs from "fs";
import * as path from "path";
import type { MemberInfo } from "../../tabTypes";
import { log } from "../core/log";
import { keepCopy, readJson, writeSafe } from "../core/safeFile";
import type { AutoHold } from "../members/autopause";
import { nameMembers } from "../members/memberNames";
import type { DuoDevice } from "../result/resultPage";
import { duoDirOf, duoOwn } from "../tabs/tabFolders";
import { fullName, memberInfo, type Place, type Tab, tabs } from "../tabs/tabs";
import { duoFillSizes, duoLock } from "./chatImages";

/** An AI of the tab by its id. */
export type DuoAgent = string;

/** Who wrote a message: "user", "focus" (Focus's own notes), else the AI's id. */
export type DuoFrom = string;
/** An audio or video clip of a chat message: the original file, its sound as 16 kHz mono WAV, a video's frames (JPEG). */
export interface DuoMedia { kind: "audio" | "video"; file: string; sec: number; audio?: string; frames?: string[]; w?: number; h?: number }
/** quiet: a message for the record (chat_post quiet=true) - shown, but it wakes nobody; it goes with the next one.
 *  to: the AIs its text names: only they are woken; none = everyone. ask: its AI cannot go on without the person's answer.
 *  now: Focus's word that the tab's folder moved: a working AI hears it at once, an idle one with its next message.
 *  dims: each image's width and height (as `images`; [0, 0] unknown), so the window sizes its cells before they load. */
export interface DuoMsg {
  n: number; from: DuoFrom; text: string; at: number; re?: number; like?: 1 | -1; images?: string[]; dims?: [number, number][];
  media?: DuoMedia[]; quiet?: true; to?: string[]; ask?: true; now?: true;
}
/** The model and effort the user picked for an agent of the tab (applied at its start and on the fly). */
export interface DuoModel { model: string; effort: string }
/** A tab's own state (<home>/.duo/state.json). Everything per AI is by its id. */
export interface DuoState {
  msgs: DuoMsg[]; result?: { target: string; device: DuoDevice };
  /** Everyone who is or was in the tab, each with its conversation, to resume exactly it when the tab is opened again. */
  members?: (MemberInfo & { session?: string })[];
  /** Where the tab's tools looked last. */
  place?: Partial<Place>;
  models?: Record<string, DuoModel | undefined>;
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
  /** An autopause under way (duoAuto). */
  autoHold?: Record<string, AutoHold | undefined>;
  /** AIs switched off, by the person or by the autopause: their programs do not start with the tab. */
  off?: Record<string, true | undefined>;
  /** Usage windows ("five:<reset>") the person let an AI go on in (play during its autopause): left alone until they
   *  renew. */
  autoLet?: Record<string, string[] | undefined>;
  /** What an AI is to know with its next delivery, whenever that comes (it is not woken for it). */
  aside?: Record<string, string | undefined>;
  /** The line an AI gets with its next delivery once its autopause is over. */
  autoBack?: Record<string, string | undefined>;
  /** The panels as the user left them (the window's own shape: order, widths, terminals shown). */
  layout?: unknown;
}
export const duoStates = new Map<string, DuoState>();
export const duoSaveTimers = new Map<string, NodeJS.Timeout>();
export const duoStateFile = (dir: string) => path.join(duoOwn(dir), "state.json");
/** A message's author as the AIs read it. */
export const nameOf = (id: string, from: DuoFrom): string => {
  if (from === "user") return "the user";
  if (from === "focus") return "Focus";
  const m = tabs.get(id)?.members.find((x) => x.id === from);
  return m ? fullName(m) : from;
};

/** keep: the file read well becomes its last good copy. */
export function duoReadState(dir: string, keep = false): DuoState | undefined {
  try {
    const r = readJson<DuoState & { claudeSession?: string; codexSession?: string }>(duoStateFile(dir), (v) => Array.isArray(v?.msgs)), st = r.value;
    if (!st) return undefined;
    if (keep && !r.copy) keepCopy(duoStateFile(dir));
    // a chat of one Claude and one ChatGPT without names of their own
    st.members ??= [{ id: "claude", kind: "claude", name: "", tint: 0, session: st.claudeSession }, { id: "codex", kind: "codex", name: "", tint: 0, session: st.codexSession }];
    delete st.claudeSession;
    delete st.codexSession;
    nameMembers(st.members);
    return st;
  } catch { return undefined; }
}

/** The chat, picks and layout of a tab: kept in its own folder's .duo, so the tab can be opened again any time. */
export function duoState(id: string): DuoState {
  let st = duoStates.get(id);
  if (st) return st;
  const dir = duoDirOf(id), read = dir ? duoReadState(dir, true) : undefined;
  if (dir && !read && fs.existsSync(duoStateFile(dir))) { duoUnreadable.add(id); log(`chat of ${dir} could not be read`); }
  st = read ?? { msgs: [] };
  for (const m of st.msgs) for (const f of [...(m.images ?? []), ...(m.media ?? []).map((x) => x.file)]) if (f) duoLock(f); // kept before the lock
  if (duoFillSizes(st)) duoSave(id); // a chat kept before the sizes: saved once with them
  // a chat kept before the read cursors: everything in it was delivered then
  if (!st.read && st.msgs.length) { const top = st.msgs.at(-1)!.n; st.read = Object.fromEntries((st.members ?? []).map((m) => [m.id, top])); }
  duoStates.set(id, st);
  return st;
}

/** Tabs whose chat was there but could not be read: that file is set aside before anything is written in its place. */
export const duoUnreadable = new Set<string>();
export function duoWrite(id: string) {
  const st = duoStates.get(id), dir = duoDirOf(id);
  if (!st || !dir) return;
  if (duoUnreadable.has(id)) {
    try { fs.copyFileSync(duoStateFile(dir), `${duoStateFile(dir)}.unread-${Date.now()}`); duoUnreadable.delete(id); }
    catch (e) { log(`duo chat save: the unread one cannot be set aside: ${e}`); return; }
  }
  try { fs.mkdirSync(duoOwn(dir), { recursive: true }); writeSafe(duoStateFile(dir), JSON.stringify(st)); }
  catch (e) { log(`duo chat save: ${e}`); }
}

export function duoSave(id: string) {
  clearTimeout(duoSaveTimers.get(id));
  duoSaveTimers.set(id, setTimeout(() => { duoSaveTimers.delete(id); duoWrite(id); }, 400));
}

/** The tab's AIs and where it looks, for its next opening. */
export function saveMembers(t: Tab) {
  const st = duoState(t.id);
  st.members = t.members.map((m) => ({ ...memberInfo(m), ...(m.session ? { session: m.session } : {}) }));
  duoSave(t.id);
}
