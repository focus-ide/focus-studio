// The open tabs. A tab is a chat with its AIs (members) and the folder their tools look at now.
import type { IPty } from "@lydell/node-pty";
import type { FlowAi } from "../../flowTypes";
import type { FramesInfo, MemberDoing, MemberInfo, MemberState } from "../../tabTypes";
import type { ModelPick } from "../chat/chatState";
import { tr } from "../core/strings";
import { isSubId } from "../members/subscriptions";

/** Where the tools of a tab (map, git, code) look now. No repo: the tab's own folder; a repo alone: the project's main
 *  folder; a branch: its copy (thin) or the main folder; review: the main folder, the map shows the reviewed branch. */
export interface Place {
  project: string;
  repo?: string;
  branch?: string;
  parent?: string;    // branch the work started from (origin/master...)
  thin: boolean;      // works in the branch's own copy, not in the main folder
  review?: boolean;
  reviewBranch?: string; // the reviewed branch's name, its ref (refs/heads/... or refs/remotes/origin/...)
  reviewRef?: string;    // and the base it is compared with (merge-base taken by the server)
  reviewBase?: string;
}

/** A tool call under way. writes: a command that may change files whatever its first word is; reads: one that changes none, whatever
 *  that is; main: it names the project's main folder; cmd: the command, its beginning; at: when it began. */
export type Running = MemberDoing & { writes?: boolean; main?: boolean; reads?: boolean; cmd?: string; at?: number };

export interface Tab extends Place {
  id: string;
  /** The tab's own folder for its whole life: its AIs start and stay in it, branches' copies appear inside it. */
  home: string;
  /** The tab's own skin ("" = default): set on it alone; a new tab takes the last skin set anywhere. */
  skin?: string;
  port: number;       // the server of `project`
  members: Member[];  // everyone who is or was here
  workers?: Member[]; // the participants of its workflow's run: they work without the chat (main/flow)
  starting?: boolean; // folder and server still coming up in the background
  placed?: boolean;   // the branch's folder decided (main folder or copy)
  restored?: boolean; // it was open when Focus closed, the runs of its workflow have not gone on yet (flow/run.ts, wakeRuns)
  serverError?: string;
  byHelper?: Set<string>; // the AIs whose last call that moves the tab was a helper's
  moves?: number;     // how many times a move to the main folder has changed the folder under this tab, or the tab's folder
  formerly?: string;  // where it was before the last of them
  frames?: FramesInfo;           // the set of frames in the AIs' half (the window says)
  framesTold?: Map<string, string>; // the list each AI was told of last
}

/**
 * An AI of a tab: Claude Code, ChatGPT (Codex) Gemini (the Antigravity CLI) or Grok (Grok Build) in its own terminal, started once in the tab's own folder and never
 * restarted by anything the tab does. Its working state comes from Claude's and Grok's hooks, Codex's session file, the states Gemini writes into its terminal.
 */
export interface Member extends MemberInfo {
  tab: Tab;
  worker?: Worker;     // a participant of a workflow, not of the chat
  session?: string;    // its conversation, resumed at the next start
  pty?: IPty;
  cols: number;
  rows: number;
  want?: boolean;      // the window asked for it before the tab was ready
  fresh?: boolean;     // it joined while Focus runs (not a tab's restore)
  tmpDir?: string;     // Claude: its settings and MCP config files; Gemini: a plugin with its tools, hooks and rules
  up?: boolean;        // started: its input takes typed messages
  inbox: string[];     // lines waiting to be typed in once it is free
  sentAt?: number;     // when the last one was typed in (its prompt hook may not have come yet)
  sentCmd?: boolean;   // it was a slash command (no turn follows it)
  sentTurns?: number;  // its turns by then (turns)
  heard?: { n: number; at: number }; // the user's last message it got in the chat and has not answered there yet
  unsaid?: boolean;    // its last answer was only in its terminal: it is told so with the next message
  flushTimer?: NodeJS.Timeout;
  spinnerAt?: number;  // its output last drew "esc to interrupt" (its working spinner)
  output: string;      // recent raw output
  state: MemberState["state"];
  doing?: MemberDoing;
  running?: Map<string, Running>; // its tool calls under way (several can run side by side): call id -> what it does
  helperRuns?: Map<string, Running>; // those of its helpers: "<helper> <call id>"
  turns?: number;      // how many times a turn of its began or ended
  toolAt?: number;     // when a tool call of it ended last
  knows: Map<string, number>; // the tab's moves it has heard of (Tab.moves): it itself ("") and each of its helpers
  refused?: { agent: string; at: number; n: number }; // the calls of one answer not let through for that: the last of them, how many
  ctx?: number | null;
  model?: MemberState["model"];
  ask?: string;        // what it asks the person to approve (Codex, Gemini)
  switchTo?: ModelPick; // a picked model waiting until it is free (Codex refuses /model mid-turn, Gemini and Grok start again with it)
  shown?: string;      // its state as the window has it (JSON)
  exe?: string;        // the program it was started from, that file's size and time then, its version
  exeSign?: string;
  version?: string;
  update?: true;       // a newer version is installed: it runs from its next start
  again?: NodeJS.Timeout; // the person's restart waits until it is free
  // Claude
  stopAt?: number;     // when its last turn ended (its Stop hook)
  limitAt?: number;    // its last turn failed at a used up limit, then: Claude goes on by itself once it renews
  wentOnAt?: number;   // when it did
  queued?: boolean;    // a message typed in while it worked may still wait in its CLI: interrupted, it starts a turn with it
  outAt?: number;      // when its terminal last wrote something
  outSince?: number;   // since when it writes without a pause (the echo of the person's typing left out)
  inputAt?: number;    // when the person last typed into it
  subagents?: Map<string, number>; // running subagents (SubagentStart..SubagentStop): agent_id -> last event
  subEnd?: number;     // when the last of them stopped
  subCalls?: Set<string>; // Claude: their calls of Focus's tools under way (tool_use_id)
  ownCalls?: Map<string, { name: string; child: string }>; // Grok: calls of Focus's tools under way, its own and its helpers', by their ids, the newest last
  onScreen?: true;     // Grok: its question stands on its screen
  // Codex, Gemini, Grok
  started: number;
  busy?: boolean;      // a turn is running (its session file, its state)
  blocked?: boolean;   // it waits for the person in its terminal (an approval, a question): nothing is typed into it
  oscRest?: string;    // the start of a terminal-state sequence cut between two chunks of its output
  recent: string;      // the last output, plain (the trust question)
  upTimer?: NodeJS.Timeout;
  poll?: NodeJS.Timeout;
  rollout?: string;
  kids?: Map<string, Helper>; // its helpers' session files
  pos: number;
  rest: string;
  eventAt: number;
  byHand?: true;       // what it waits with is gone through in its console only (a sign-in, a first run)
  transcript?: string; // the log of its conversation
  team?: number;       // its helpers at work
  turnAt?: number;     // when its last turn began
  toolsAt?: number;    // when its program was given the list of Focus's tools
  linking?: object;    // it is being led to ask for that list (linkTools): this very attempt
}

/** What makes an AI a participant of a workflow: its own rules, the model and effort its scheme names, the run's folder; moved: a turn of it began or
 *  ended, its program stopped; failed: it cannot start. */
export interface Worker {
  /** Its name in the scheme; that of the member has the number of the copy it works in. ai: what the scheme says of it; seat: its place in the run (main/flow/graph.ts). */
  as: string; ai: FlowAi; seat: string;
  /** The work has left the block it lives in; rested: its program was closed for that, or because it had nothing to do for long. */
  rests(): boolean; rested?: true;
  /** The folders of the project its run works in, wherever the tab looks now. */
  dirs(): string[];
  /** Why these are not to be had now, though the run began in a project; "": they are there. */
  lost(): string;
  /** Why a file of the project is not to be taken by the path it names: it lies where another branch is; "": nothing speaks against it. */
  away(file: string): string;
  /** The folder of the project its program began with. */
  at?: string;
  /** The folder apart in which its program starts, when it is at a call that sees only what it was handed (main/flow/apart.ts); else it starts in the tab's. */
  home?: string;
  /** The folder of the call it is at. */
  callDir(): string | undefined;
  rules: string; dir: string; model?: string; effort?: string; moved(): void; failed(why: string): void;
  /** What it may do without a question, by the person's word: "web", or a command by its beginning ("npm test"). bare: without the
   *  person's own MCP servers (Claude). */
  allow: string[]; bare?: true;
  /** Somewhere in the scheme it may ask experts: it has their tools. */
  asks?: true;
  /** Its limit: until when the window runs of which it was told; since when it is being stopped. */
  warned?: number; stopped?: number;
  /** The chat of the square it is at: something there is to be typed into it; the user wrote, it goes in at once; what that is. */
  talk?: { due(): boolean; now(): boolean; take(): { text: string; over(sent: boolean): void } | undefined };
}

/** A helper of a Codex: how far its session file is read, whether it is in a turn, its last word. */
interface Helper { pos: number; rest: string; busy: boolean; at: number }

export const tabs = new Map<string, Tab>();

export const newMember = (tab: Tab, i: MemberInfo & { session?: string }): Member => ({
  id: i.id, kind: i.kind, name: i.name, tint: i.tint, ...(isSubId(i.sub) ? { sub: i.sub } : {}), ...(i.gone ? { gone: true as const } : {}), ...(i.home ? { home: i.home } : {}), session: i.session,
  tab, cols: 120, rows: 40, inbox: [], knows: new Map(), output: "", state: "", started: 0, recent: "", pos: 0, rest: "", eventAt: 0,
});
/** The AIs settled in the tab now. */
export const presentIn = (t: Tab) => t.members.filter((m) => !m.gone);
export const memberOf = (id: string, mid: string): Member | undefined => tabs.get(id)?.members.find((m) => m.id === mid && !m.gone);
/** The folder an AI's program starts in: that of the tab, or of a participant that is to see only what it was handed one apart. */
export const homeOf = (m: Member): string => m.worker?.home ?? m.tab.home;
/** The folders of the project an AI works in: those of its tab, of a participant those of its run. */
export const projectDirs = (m: Member): string[] => (m.worker?.dirs ? m.worker.dirs() : [m.tab.project, m.tab.repo ?? ""]).filter(Boolean);
/** An AI of the tab, of its chat or of its workflow: whose program calls, whose console it is. */
export const aiOf = (id: string, mid: string): Member | undefined => memberOf(id, mid) ?? tabs.get(id)?.workers?.find((m) => m.id === mid);
/** Every AI whose program runs in the tab or may run. */
export const everyoneIn = (t: Tab): Member[] => [...presentIn(t), ...(t.workers ?? [])];
export const othersOf = (id: string, mid: string): Member[] => (tabs.has(id) ? presentIn(tabs.get(id)!).filter((m) => m.id !== mid) : []);
export const memberInfo = (m: Member): MemberInfo => ({ id: m.id, kind: m.kind, name: m.name, tint: m.tint, ...(m.sub ? { sub: m.sub } : {}), ...(m.gone ? { gone: true as const } : {}), ...(m.home ? { home: m.home } : {}) });
/** Its full name as the person sees it and as the AIs call each other: "Claude John". */
export const fullName = (m: MemberInfo) => `${tr(`member.${m.kind}`)} ${m.name}`.trim();

export const TAB_GONE = "This Focus tab is closed.";

export const tabOf = (id: string) => {
  const t = tabs.get(id);
  if (!t) throw new Error("no tab");
  return t;
};
