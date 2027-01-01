// Shapes shared by the main process and the window (types only: nothing of this file is left after compilation).

/** What an AI of a tab is: Claude Code, ChatGPT (Codex), Gemini (the Antigravity CLI), or Grok (Grok Build). */
export type MemberKind = "claude" | "codex" | "gemini" | "grok";

/** An AI to settle: its kind and the subscription it works under (none: the login that is on the computer). */
export interface AiPick { kind: MemberKind; sub?: string }

/** A subscription of the AIs: the computer's own login (id "") or one added beside it. icon: a picture of static/sub. */
export interface SubInfo { id: string; kind: "claude" | "codex"; name: string; icon?: string }
/** Who is signed in to one of them. */
export interface SubStatus { in: boolean; email?: string; plan?: string }
/** How a sign-in goes on: its page's address; done; why it did not work. */
export interface SubLogin { url?: string; done?: true; error?: string }

/** What a new tab can start with: the kinds whose programs are on the computer now; the AIs that worked together in a tab,
 *  the most frequent first. */
export interface StartChoices { installed: Record<MemberKind, boolean>; teams: AiPick[][] }

/** An AI settled in a tab. `gone`: it left the tab (its old messages keep their author's name and colour). */
export interface MemberInfo {
  id: string;        // "claude", "codex" for the first of a kind in older chats, else "m1", "m2"...
  kind: MemberKind;
  name: string;      // its own name in the tab, without the family word: "John"
  tint: number;      // 0, 1, 2...: which shade of its family's colour its messages have
  sub?: string;      // the subscription it works under; none: the computer's own login
  gone?: true;
  home?: string;     // a participant of a workflow: the block of it that it lives in, in words, when that is not the outer one
}

/** An alarm of a tab. secs: how long after it is switched on it rings; at: the moment, while it is on (ms). act: what it does then -
 *  writes to the chat (wake: those on pause are connected again), pauses the AIs named in who (none: all of them; warn: tells
 *  them 2 minutes before), or adds an AI (ai) under a name kept for it since the choice, with text as its first message.
 *  by: the AI that set it for itself (none: the person); such a one only writes, and goes once it rang.
 *  missed: it was due while Focus was closed, its tab was closed, or the computer slept: the chat asks what to do with it. */
export interface AlarmInfo {
  id: string;
  secs: number;
  at?: number;
  act: "say" | "pause" | "add";
  text: string;
  wake: boolean;
  warn: boolean;
  who: string[];
  ai?: AiPick;
  name?: string;
  by?: string;
  warned?: true;
  missed?: { at: number; why: "closed" | "tab" | "asleep" };
}

/** An AI of a tab in its export: whether its conversation goes into the archive. */
export interface AiMemory { kind: MemberKind; name: string; memory: boolean }
/** The workflow runs of a tab in its export. names: what those that are not over are about; bytes, files: of all runs; all: how many
 *  participants with a conversation those not over may still call, goes: with how many of these it can go along, memory: its bytes; done: how many they will not call any more: theirs stays. */
export interface RunsAlong { names: string[]; bytes: number; files: number; all: number; done: number; goes: number; memory: number }
/** What of them goes: nothing or everything. */
export type RunsChoice = "none" | "all";
/** A heavy folder of a tab (path from the tab's folder, with "/"). remade: programs make it anew. */
export interface HeavyPart { path: string; bytes: number; files: number; remade: boolean }
/** The export's choice: whether a heavy folder goes along. */
export interface PartChoice { path: string; on: boolean }

/** What an AI does right now, as its line in the participants list shows it (from its hooks or session file). */
export interface MemberDoing {
  k: "think" | "edit" | "read" | "search" | "run" | "build" | "test" | "git" | "web" | "look" | "plan" | "agents" | "tool" | "chat";
  what?: string;     // a file name, the first words of a command, a tool's name
}

export interface MemberState {
  running: boolean;                      // its process is alive
  off?: true;                            // switched off: it starts only when it is switched on
  state: "" | "busy" | "wait" | "done";  // wait: it needs the person in its console (a question, an approval)
  doing?: MemberDoing;                   // while busy
  ctx?: number | null;                   // context used, percent
  model?: { name: string; id: string; effort: string | null; fast?: boolean } | null;
  next?: { model: string; effort: string }; // a picked model waiting until the AI is free
  ask?: string;                          // what it asks the person to approve, in its own words (ChatGPT, Gemini)
  byHand?: true;                         // what it waits with is gone through in its console only (a sign-in, a first run)
  helpers?: number;                      // its helpers (subagents) at work now
  update?: true;                         // a newer version of its program is installed: it runs from its next start
}

/** One usage window of an account: percent used, the reset moment (unix seconds). */
export interface LimitWin { pct: number; resets: number; len?: number }
/** The accounts' usage, one line per account for the whole app: "claude", "codex", "gemini", and "<kind>:<subscription>"
 *  for one added in the settings. */
export type AllLimits = Record<string, { five?: LimitWin; week?: LimitWin; at: number } | undefined>;

/** The frames of the AIs' half of the tab, and the ready sets they stand in (src/window/frames.ts). */
export type FrameKind = "map" | "git" | "youtube" | "board" | "result" | "workflow";
export type FrameSet = "none" | "git" | "code" | "code_result" | "result" | "board" | "board_result" | "map_board" | "workflow" | "workflow_result" | "own";
/** What the page shows, as the AIs are told of it (YouTube aside, it is in every set): the set, its frames, who chose it
 *  (a member's id; "user", "focus"). own: an arrangement of their own, as they lie (src/window/arrange.ts). */
export interface FramesInfo { set: FrameSet; frames: FrameKind[]; by: string; own?: string }
/** The key held over the result for "Frame to chat" (Settings -> Shortcuts). */
export type GrabKey = "alt" | "ctrl" | "off";

/** A tab as the window knows it. The folder fields say where the tab's tools (map, git, code) look now: they change
 *  while its AIs work on, nothing restarts. */
export interface TabInfo {
  id: string;
  home: string;         // the tab's own folder, for its whole life
  project: string;      // the folder the tools look at now: the home, a branch's copy, a project's main folder
  title: string;
  port: number;         // that folder's server
  serverError?: string;
  repo?: string;        // the project's main folder; none = the tab is not in a project
  branch?: string;      // the tab's branch; none = it reads the project's main folder
  parent?: string;
  thin: boolean;        // the branch lives in its own copy, not in the main folder
  review: boolean;      // the map shows a reviewed branch
  reviewBranch?: string;
  reviewRef?: string;
  reviewBase?: string;
  starting: boolean;
  skin: string;
  members: MemberInfo[]; // everyone who is or was here (gone)
}

/** A usage limit of an account: the 5-hour window or the weekly one. */
export type LimitKind = "five" | "week";
/** What the autopause does near the end of one limit, at which percent of it: a pause (the AI is asked to finish its step),
 *  a stop of its turn, its program switched off. No percent is below the one before it. */
export interface PauseLine { on: boolean; at: [pause: number, stop: number, off: number] }
export type PauseLines = Record<LimitKind, PauseLine>;

/** What a reference to the board names, for those who do not see it. missing: items that are not there; pictures: whole ones, by their files; text: what its items say; png: a picture of what shows only on the board. */
export interface BoardHanded { error?: string; missing?: string[]; pictures?: { id: string; file: string; mime: string }[]; text?: string; png?: Uint8Array }
