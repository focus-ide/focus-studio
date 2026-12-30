// What the window sees of Focus's main process (window.focusApi, src/preload.ts). Types only: nothing of this file is left
// after compilation.
import type { AiPick, AlarmInfo, AllLimits, FramesInfo, MemberInfo, MemberKind, MemberState, StartChoices, TabInfo } from "./tabTypes.js";
import type { CodexModel } from "./window/models.js";
import type { ProjectsApi } from "./window/projectsPage.js";
import type { EarlierTabsApi } from "./window/earlierTabs.js";
import type { FilesApi } from "./window/filesPanel.js";
import type { SettingsApi, UpdateStatus } from "./window/settings.js";
import type { SubsApi } from "./window/subsPage.js";
import type { VoiceApi } from "./window/voiceModels.js";
import type { ResultApi, ResultInfo } from "./window/resultFrame.js";
import type { BoardApi } from "./window/boardFrame.js";
import type { ExpertsApi } from "./expertTypes.js";
import type { FlowApi } from "./window/flow/flowApi.js";
import type { SkinInfo } from "./window/skins.js";
import type { YtState } from "./window/youtube.js";
import type { Verdict } from "./window/reviewVerdict.js";

export interface ViewInfo {
  id: string; name: string; data: string[]; url: string; strings?: Record<string, string>;
  /** Variations of the view, switched from the right-click menu on it; the first is the default. */
  variants?: { id: string; name: string }[];
}

/** A jump that did not happen: a plain sentence, git's own words under "Details". */
export interface JumpError { message: string; details?: string }
/** The main folder's changes of no tab that a jump set aside in git stash: the stash commit, its label, how many files. */
export interface JumpAside { sha: string; label: string; files: number }
/** An answer for an AI's tool; error: the person sees it too. */
/** A branch on its way: of the tab, to the main folder or to a folder of its own; step: what goes on now, when it may last. */
export interface BranchWay {
  id: number; tab: string; title: string; branch: string; main: boolean; at: number;
  step: "" | "last" | "lock" | "net" | "fetch" | "copy" | "files" | "held" | "back" | "subs" | "wait";
  /** What it waits for (step "wait"); stopping: the person has stopped that. */
  wait?: WayWait; stopping?: boolean;
}
/** Somebody writes in the main folder now, so a move waits. key: that very command or turn; here: in the tab that moves; ai: whose it is;
 *  turn: a turn of a ChatGPT, asks: one that waits for the person's answer; step: a program of a workflow; at: since when; stops: Focus
 *  can stop it at the person's word. */
export interface WayWait { key: string; title: string; here: boolean; ai: string; what: "edit" | "run" | "build" | "test" | "turn" | "asks" | "step"; cmd?: string; at?: number; stops: boolean }
export interface JumpAnswer { text: string; error?: JumpError }

/** What the window keeps of a tab between runs, in the strip's order (the rest main knows itself). */
export interface SavedTab {
  key: string; title?: string; draft?: string; commitMsg?: string; topic?: string;
  /** The commit message is an AI's, untouched by the person. */
  commitAi?: boolean;
  /** The tab's own folder, as main adds it. */
  home?: string;
  /** The last review_verdict (cleared when another branch is reviewed). */
  verdict?: Verdict;
  /** In the right set of tabs. */
  right?: boolean;
}
export interface UiState { active?: number; tabs: SavedTab[]; termFont?: number; yt?: YtState }

/** A new tab: with an AI (kind, sub) or several; kinds: those an AI of another tab (by) wants for it; an earlier tab from its folder; one of the last run; in a folder (--project). */
export interface TemplateName { name: string; about: string }
export interface CreateOpts {
  kind?: MemberKind; sub?: string; ais?: AiPick[]; kinds?: MemberKind[]; by?: { tab: string; ai: string };
  /** open_chat: the message (headed with the sender tab) the new tab starts with, and the project that tab is in. */
  message?: string; repo?: string;
  home?: string;
  project?: string;
  /** A template it begins with; "": a new one is to be made there, with the AIs the person adds. */
  template?: string;
  restored?: boolean; key?: string;
}

/** An audio or video clip of a message: the original file, its sound (16 kHz mono WAV), a video's frames (JPEG). */
export interface ChatMedia { kind: "audio" | "video"; file: string; sec: number; audio?: string; frames?: string[]; w?: number; h?: number }
/** A message of the tab's chat. from: "user", an AI's id, or "focus" (Focus's own quiet line). dims: each image's width
 *  and height (as `images`; [0, 0] unknown). to: the AIs it names. ask: its author waits for the person's answer. */
/** An alarm an AI set for itself: whose, when it rings, its words. rang: Focus's word that it did, for the AIs; the person has its line already. */
export interface Bell { by: string; name: string; at: number; words: string; rang?: true }
export interface ChatMsg {
  n: number; from: string; text: string; at: number; re?: number; like?: 1 | -1; images?: string[]; dims?: [number, number][];
  media?: ChatMedia[]; quiet?: boolean; to?: string[]; ask?: boolean;
  /** The person put this question aside without an answer. */
  aside?: boolean;
  /** Focus's word that the program of this family is not on the computer: help is offered under it. */
  help?: "claude" | "codex" | "gemini";
  /** An alarm's work (its id): the person's text it brought, or Focus's word of what it did. */
  alarm?: string;
  bell?: Bell;
  /** How a workflow goes on: only the AIs read it here, the person sees it on the scheme. */
  onScheme?: boolean;
  /** Focus's word that a consultation with an expert is over: the number of the question (Consult, ConsultAsk.no). */
  consult?: number;
}
/** Whom the autopause holds: which limit, how full, until when (unix seconds). */
export type AutoHolds = Record<string, { kind: "five" | "week"; pct: number; until: number; off?: true } | undefined>;

/** Bytes of a file for asset previews (see readFileBytes in git.ts). */
export type FileBytes = { data: Uint8Array } | { missing: true } | { tooBig: number } | { lfs: { oid: string; size: number } } | { error: string };

export interface SlashItem { name: string; description?: string; source?: string }

export interface FocusApi extends ProjectsApi, EarlierTabsApi, FilesApi, SettingsApi, SubsApi, VoiceApi, ResultApi, BoardApi, FlowApi, ExpertsApi {
  getConfig(): Promise<{ views: ViewInfo[]; strings: Record<string, string>; skins: SkinInfo[]; firstTime: boolean }>;
  startup(): Promise<{ project?: string; state?: UiState }>;
  saveState(s: UiState): void;
  saveStateSync(s: UiState): void;
  // ---- tabs ----
  startChoices(): Promise<StartChoices>;
  /** The templates a new tab can begin with: those that come with Focus, the person's own; the folder of these. */
  templateList(): Promise<{ ready: TemplateName[]; own: TemplateName[] }>;
  templateFolder(): void;
  createTab(opts: CreateOpts): Promise<(TabInfo & { error?: string }) | { error: string } | undefined>;
  /** The copies of branches in its folder that the user keeps. whole: the folder is about to be deleted, it is asked about them then. */
  closeTab(id: string, whole?: boolean): Promise<{ branch: string; dir: string }[]>;
  tabShown(id: string): void;
  onPanelsRefresh(cb: (ids: string[]) => void): void;
  onTabReady(cb: (info: TabInfo) => void): void;
  /** The tab's tools look at another folder now (a branch, a project, a review, a jump); its AIs work on. */
  onTabMoved(cb: (info: TabInfo) => void): void;
  tabSetSkin(tabId: string, skin: string | null): Promise<Record<string, string>>;
  onSkinsChanged(cb: (list: SkinInfo[]) => void): void;
  setTitle(t: string): void;
  signalReady(id: string): void;
  /** The jump button: an error to show, or undefined. */
  jumpTab(id: string): Promise<JumpError | undefined>;
  /** by (here and below): the AI that asked; it has the answer, the others are told. */
  jumpAsk(id: string, by?: string): Promise<JumpAnswer>;
  /** What came up after a jump was over. */
  onTabJump(cb: (id: string, error: JumpError) => void): void;
  /** A branch is on its way (over: "done", or "not": it stays where it was); ids: the tabs that show it. */
  onBranchWay(cb: (ids: string[], way: BranchWay, over: "" | "done" | "not") => void): void;
  /** The tab's move to the main folder that waits: it is given up; or what it waits for (WayWait.key) is stopped. */
  wayCancel(id: string): void;
  wayStop(id: string, key: string): void;
  onTabAside(cb: (id: string, aside: JumpAside) => void): void;
  /** The notice after a jump set aside the main folder's changes of no tab: take them into the tab, or drop them. */
  asideDo(id: string, sha: string, how: "take" | "drop"): Promise<JumpError | undefined>;
  focusProjects(id: string): Promise<string | JumpAnswer>;
  useProject(id: string, project: string, branch?: string, create?: boolean, base?: string, by?: string): Promise<string | JumpAnswer>;
  addProjectAt(id: string, dir: string): Promise<string | JumpAnswer>;
  /** open_branch: the answer for the AI, and a tab to switch to if the branch is open in another one. */
  openBranch(id: string, branch: string, create?: boolean, base?: string, jump?: boolean, by?: string): Promise<JumpAnswer & { activate?: string }>;
  /** review_branch: the answer and, on success, the resolved branch for the map. */
  reviewBranch(id: string, branch: string, base?: string, by?: string): Promise<JumpAnswer & { branch?: string; ref?: string; base?: string; title?: string }>;
  sendToTab(id: string, text: string): Promise<"sent" | "queued" | "gone">;
  readFile(id: string, file: string, rev?: string): Promise<string>;
  readBytes(id: string, file: string, rev?: string, fetch?: boolean): Promise<FileBytes>;
  codeQuery(id: string, what: string, args: Record<string, string | number>): Promise<unknown>;
  // ---- the AIs of a tab ----
  /** "" or why it could not be added. sub: the subscription it works under, none: the computer's own login. */
  memberAdd(id: string, kind: MemberKind, sub?: string): Promise<string>;
  /** add_ai: an AI (by) brings others at the person's word (request); the words for it. */
  memberInvite(id: string, by: string, kinds: string[], request: string): Promise<string>;
  memberRemove(id: string, mid: string): Promise<unknown>;
  onMembers(cb: (id: string, members: MemberInfo[]) => void): void;
  memberStates(id: string): Promise<Record<string, MemberState>>;
  onMemberState(cb: (id: string, mid: string, st: MemberState) => void): void;
  memberStart(id: string, mid: string, cols: number, rows: number): void;
  memberInput(id: string, mid: string, data: string): void;
  memberResize(id: string, mid: string, cols: number, rows: number): void;
  onMemberData(cb: (id: string, mid: string, d: string) => void): void;
  onMemberExit(cb: (id: string, mid: string, code: number) => void): void;
  memberReset(id: string, mid: string): Promise<unknown>;
  onMemberReset(cb: (id: string, mid: string) => void): void;
  /** Starts it again with its installed update (MemberState.update), the conversation goes on: "" or why not. */
  memberRestart(id: string, mid: string): Promise<string>;
  trustTabsSet(on: boolean): Promise<void>;
  memberStop(id: string, mid: string): void;
  memberOff(id: string, mid: string): void;
  memberOn(id: string, mid: string): void;
  tabFrames(id: string, frames: FramesInfo): void;
  claudeModels(sub?: string): Promise<CodexModel[]>;
  codexModels(sub?: string): Promise<CodexModel[]>;
  geminiModels(): Promise<CodexModel[]>;
  memberModels(id: string): Promise<Record<string, { model: string; effort: string } | undefined>>;
  memberSetModel(id: string, mid: string, model: string, effort: string): void;
  /** Whom the person disconnected from the chat (they work on; nothing of the chat reaches them). */
  membersPaused(id: string): Promise<Record<string, boolean>>;
  memberPause(id: string, mid: string, paused: boolean): void;
  onMembersPaused(cb: (id: string, paused: Record<string, boolean>) => void): void;
  autoHolds(id: string): Promise<AutoHolds>;
  onAutoHolds(cb: (id: string, holds: AutoHolds) => void): void;
  // ---- the tab's alarms ----
  alarmsGet(id: string): Promise<AlarmInfo[]>;
  onAlarms(cb: (id: string, list: AlarmInfo[]) => void): void;
  /** A new one at the end, switched off: its id. */
  alarmNew(id: string): Promise<string | undefined>;
  /** What was changed in it; another time stops it. */
  alarmSet(id: string, aid: string, p: Partial<AlarmInfo>): Promise<void>;
  /** On: it rings its length from now; a number: at that moment (ms), the one it had before. */
  alarmRun(id: string, aid: string, on: boolean | number): Promise<void>;
  alarmDel(id: string, aid: string): Promise<void>;
  /** A missed one: done now (true) or let be. */
  alarmMissed(id: string, aid: string, now: boolean): Promise<void>;
  /** Their order in the window. */
  alarmOrder(id: string, ids: string[]): void;
  onLimits(cb: (l: AllLimits) => void): void;
  limitsGet(): Promise<AllLimits | null>;
  // ---- the chat ----
  chatGet(id: string): Promise<ChatMsg[]>;
  chatPost(id: string, text: string, re?: number, images?: string[], media?: ChatMedia[]): Promise<unknown>;
  onChatMsg(cb: (id: string, m: ChatMsg) => void): void;
  saveImage(bytes: Uint8Array, ext: string): Promise<string>;
  /** A chat image onto the clipboard as an image. */
  chatCopyImage(file: string): Promise<boolean>;
  /** A chat image's small copy to show in the chat (made by Focus the first time; a GIF or a small image: itself). */
  chatThumb(file: string, id?: string): Promise<string>;
  chatReact(id: string, n: number, like: 1 | -1 | 0): void;
  /** An AI's question put aside: the chat no longer shows that it waits. */
  chatAside(id: string, n: number): void;
  /** The AIs showing a menu or question for the person on their screens (nothing is typed into those). */
  membersWaiting(id: string, who: string[]): void;
  tabTitle(id: string, text: string): Promise<string>;
  tabSetTitle(id: string, text: string): void;
  onTabTitle(cb: (id: string, title: string) => void): void;
  /** call_user: the line in the chat about the call; "" or why nobody is called. */
  callLine(id: string, mid: string, text: string, request: string): Promise<string>;
  /** A system notification of a tab; stays: until the person clicks or closes it. A click brings the window up (onTabShow). */
  notify(id: string, title: string, body: string, stays: boolean): void;
  /** The person came to the tab: its notification goes. */
  notifySeen(id: string): void;
  onTabShow(cb: (id: string) => void): void;
  tabSummary(id: string, text: string): Promise<string>;
  tabLayout(id: string): Promise<unknown>;
  tabSetLayout(id: string, layout: unknown): void;
  /** Project files for "@"; a file from disk as "@" writes it; slash commands and skills of the tab's folder. */
  listFiles(id: string): Promise<string[]>;
  listSlash(id: string): Promise<SlashItem[]>;
  mentionPath(id: string, abs: string): Promise<string>;
  pathForFile(f: File): string;
  // ---- the result ----
  resultTool(id: string, agent: string, op: string, args: Record<string, unknown>): Promise<string>;
  onGrabKey(cb: (held: boolean) => void): void;
  onResult(cb: (id: string, info: ResultInfo) => void): void;
  onResultReload(cb: (id: string, files: string[]) => void): void;
  // ---- the rest ----
  /** report_focus_problem: Focus cleans the text and keeps it until the person's answer; reportSend sends it, reportDrop forgets it. */
  reportPrepare(text: string, kind: string, images: string[], extra: string[]):
    Promise<{ error: string } | { token: string; text: string; cut: number; thumbs: string[]; skipped: number }>;
  reportSend(token: string, withImages: boolean): Promise<string>;
  reportDrop(token: string): void;
  onUpdateStatus(cb: (s: UpdateStatus) => void): void;
  onSelftest(cb: (what: string, arg?: string) => void): void;
  onSelftestInput(cb: (msg: { tab: string; text: string; image?: string }) => void): void;
  log(msg: string): void;
  crash(e: { message: string; stack: string; how: string }): void;
  mark(what: string): void;
}
