// The types of a workflow's file, for an editor: Focus puts a copy beside your schemes. In a scheme's first line:
//   /// <reference path="./focus-workflow.d.ts" />
// and then  export default (flow: Flow) => { ... }. What everything means is told in WORKFLOW.md.

type FileKind = "image" | "model" | "video" | "audio" | "code" | "any";
/** So many: a number is exact, a pair is the least and the most. */
type Many = number | [least: number, most: number];

interface Parcel { readonly name: string }
type Content = { hidden?: true } & (
  | { text?: boolean; files?: Many; kind?: FileKind; series?: true }
  | { text?: boolean; revise: Parcel }
  | { text?: boolean; files: Record<string, { kind?: FileKind; ext?: string; name?: string; count?: Many }> }
  | { text?: boolean; folder: true }
  | { text?: boolean; pick: Many; of: Parcel });

interface GivenFile { name: string; path: string; kind: FileKind; size: number; role?: string }
/** along: files the user, or the checkers a join sums up, put beside their words. */
interface Given { parcel: string; text: string; files: GivenFile[]; along?: GivenFile[]; round: number; fresh?: number[]; parts?: { key: string; text: string; files: GivenFile[] }[] }
interface Call {
  id: number;
  /** Which call of this square it is, from 1. */
  n: number;
  came: Given[];
  last(parcel: Parcel | string): Given | undefined;
  all(parcel: Parcel | string): Given[];
  /** Of the last finished run of this workflow in the tab. */
  before(parcel: Parcel | string): Given | undefined;
}

interface Square { readonly id: string }
interface PersonSquare extends Square {
  /** Your code on what was given: a string when it is not to be taken. */
  onGive(check: (call: Call, given: Given) => string | undefined | void | Promise<string | undefined | void>): void;
}
interface AiSquare extends PersonSquare {
  /** Your code before the call: a note to it, and files to look at. */
  onCall(note: (call: Call) => string | { note?: string; refs?: string[] } | undefined | void | Promise<string | { note?: string; refs?: string[] } | undefined | void>): void;
}
/** What a program that Focus ran has done; text: what it said, up to a million signs from the end (all of it lies in output.txt of the call's folder). */
interface Ran { code: number | null; ok: boolean; timedOut: boolean; seconds: number; text: string }
/** What a precise tool of Focus answered (tool_help): partly - nothing was found, but not all could be checked. files, images: names in the call's folder. */
interface ToolReport {
  verdict: "fault" | "look" | "partly" | "clean"; text: string; files: string[]; images: string[]; seconds: number;
  found: { check: string; as: "fault" | "look" | "fact"; measured?: number; limit?: number; unit?: string; n?: number; where?: Record<string, unknown>; place?: string; shot?: string }[];
  unchecked: { check: string; why: string }[]; facts: { key: string; value?: unknown; unit?: string }[];
}
/** What a square of code gives. files: names of files in the call's folder, or new ones with their text. */
interface Worked { parcel: Parcel; text?: string; files?: (string | { name: string; text: string })[]; pick?: number[] }
type CodeOptions =
  | { run: (call: Call) => Worked | Promise<Worked>; shows?: Parcel[] }
  | { command: string[]; exit: (call: Call, ran: Ran) => Worked | Promise<Worked>; in?: "project" | "tab" | "call"; timeout?: number; shows?: Parcel[] }
  /** files: parcels, "{file:Name}", "{folder}/a.json", "role={files:Name}"; set: as tool_help(name) tells it. look: for what somebody has to look at, else that goes by pass. */
  | { tool: string; files?: (Parcel | string)[]; set?: Record<string, unknown>; fault: Parcel; pass: Parcel; look?: Parcel; shows?: Parcel[] }
  | { tool: string; files?: (Parcel | string)[]; set?: Record<string, unknown>; exit: (call: Call, report: ToolReport) => Worked | Promise<Worked>; shows?: Parcel[] };

/** some: goes on when anybody marked something or refused, none: when nobody did. Without reject and pass every checker marks in one series what is to be made again,
 *  { pick: [0, 5], of: series }, nothing marked - all is well; with them the parcel it chose is its vote: one of reject, or one of pass. */
type JoinOptions = { some: Parcel; none: Parcel; shows?: Parcel[] } & ({ reject?: undefined; pass?: undefined } | { reject: Parcel[]; pass: Parcel[] });
/** A part of the work, with the AIs that live in it and stages of its own. */
interface Stage {
  readonly name: string;
  /** An AI that lives here: it works in this stage and in those inside of it, nowhere else. */
  ai(kind: "claude" | "codex" | "gemini", options: AiOptions): Participant<AiSquare>;
  /** A stage inside of this one, told as block.stage is. Up to three deep. */
  stage(name: string): Stage;
  stage<T>(name: string, tell: (stage: Stage) => T): T extends void ? Stage : T;
}

interface Participant<S extends Square> { does(what: string, options?: { shows?: (Parcel | AllOf)[] }): S }
interface TeamOptions {
  /** Who hands over the common result; the first one without it. */
  gives?: Participant<AiSquare>;
  /** So many messages of them in one call at most: 20 without it. */
  messages?: number;
}
/** The user; main: the parcel the square is about, shown first and large, when it is not the one Focus finds; wait: "30m", "12h", "2d", then this bare parcel goes on by itself. */
interface Person { does(what: string, options?: { shows?: (Parcel | AllOf)[]; main?: Parcel; wait?: string; then?: Parcel }): PersonSquare }
/** Everything given under a name, not the last alone. */
interface AllOf { readonly name: string }

interface AiOptions {
  name: string;
  prompt: string;
  model?: string;
  effort?: string;
  tier?: "fast" | "balanced" | "strong";
  /** "call": each call is a new conversation. */
  memory?: "run" | "call" | "item";
  /** So many of it work side by side in a "for each"; not for those of one.ai. */
  copies?: number;
  /** Without a question: "web", or commands by their beginnings. */
  allow?: string[];
  /** false: none of the user's own MCP servers (Claude). */
  mcp?: boolean;
}
interface ArrowOptions {
  /** The valve: the parcel that is the rounds-th to come goes to `then`. */
  rounds?: number;
  then?: Square;
  /** It comes along and wakes nobody. */
  context?: true;
  /** The text of the user's button. */
  button?: string;
  back?: true;
}
/** What a "for each" does with one thing. */
interface One {
  readonly start: Square;
  readonly end: Square;
  /** The thing: a file, or a line of the text. */
  readonly item: Parcel;
  readonly person: Person;
  readonly code: { does(what: string, options: CodeOptions): Square };
  join(what: string, options: JoinOptions): Square;
  parcel(name: string, content?: Content): Parcel;
  /** Each thing has this AI for itself. */
  ai(kind: "claude" | "codex" | "gemini", options: AiOptions): Participant<AiSquare>;
  arrow(from: Square, to: Square, parcel: Parcel, options?: ArrowOptions): void;
}
interface Block {
  readonly start: Square;
  readonly end: Square;
  readonly person: Person;
  all(parcel: Parcel): AllOf;
  /** Without an AI: your code, or a program. */
  readonly code: { does(what: string, options: CodeOptions): Square };
  /** Without an AI: one answer of every square that leads to it, their words together under their names. */
  join(what: string, options: JoinOptions): Square;
  /** The squares told after it belong to this stage, until the next one: the scheme shows the stages, each opens while its work goes on. */
  stage(name: string): Stage;
  /** ... or those told in the function; what it returns comes out. */
  stage<T>(name: string, tell: (stage: Stage) => T): T extends void ? Stage : T;
  input(name: string, content?: Content): Parcel;
  parcel(name: string, content?: Content): Parcel;
  /** An AI that lives in the outer block: it works everywhere. */
  ai(kind: "claude" | "codex" | "gemini", options: AiOptions): Participant<AiSquare>;
  /** 2 to 6 AIs that solve ONE task together, each of them all of it: they talk every point over in the square's chat, one of them gives the common result. */
  team(members: Participant<AiSquare>[], options?: TeamOptions): Participant<AiSquare>;
  arrow(from: Square, to: Square, parcel: Parcel, options?: ArrowOptions): void;
  /** What the frame shows when the work is done: the main thing, large, and what stands beside it. Without it Focus finds them itself. */
  result(options: { main: Parcel; also?: Parcel[] }): void;
  /** A small scheme for every file, or every line, of a parcel. all: what came out of them, in order. */
  each(name: string, options: { of: Parcel; item?: string; atOnce?: number }, tell: (one: One) => void): Square & { readonly all: Parcel };
}
interface Flow {
  block(name: string): Block;
  /** The scheme's own folder, of its name, beside its file: what it brings along. In a run it is the copy that run took. In a command: {folder}. */
  readonly folder: string;
}

declare function require(name: "fs" | "fs/promises" | "path" | "crypto" | "zlib" | "util" | "url" | "buffer" | "assert"): any;
