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
/** What a program that Focus ran has done; text: what it said, up to a million signs from the end (all of it lies in output.txt of the call's folder); cut: it said more than that. */
interface Ran { code: number | null; ok: boolean; timedOut: boolean; seconds: number; text: string; cut?: true }
/** What a precise tool of Focus answered (tool_help): partly - nothing was found, but not all could be checked. files, images: names in the call's folder. */
interface ToolReport {
  verdict: "fault" | "look" | "partly" | "clean"; text: string; files: string[]; images: string[]; seconds: number;
  found: { check: string; as: "fault" | "look" | "fact"; measured?: number; limit?: number; unit?: string; n?: number; where?: Record<string, unknown>; place?: string; shot?: string }[];
  unchecked: { check: string; why: string }[]; facts: { key: string; value?: unknown; unit?: string }[];
}
/** What a program found, one thing. check, key: by which it is known again in the next version of the work - which of your checks, which place, no numbers in it (without them the words are taken).
 *  value, limit, worse: a number, what it is held against, which way it gets worse. cause: what an error says. hard: false - at a gate: not a fact, only told. */
interface Found { what: string; where?: string; item?: string; check?: string; key?: string; value?: number; limit?: number; unit?: string; worse?: "more" | "less"; cause?: string; hard?: false }
/** What your code says of a work for a program that reviews, or for a gate. checked: the names of the checks that were really done: what one of them does not find any more is mended.
 *  points without checked: all were done. Neither of them: nothing was looked at, a gate stands then. */
interface Told { text?: string; points?: (Found | string)[]; checked?: string[]; files?: (string | { name: string; text: string })[] }
type CheckOptions = ({ shows?: Parcel[] }) & (
  /** Focus reads what the tool found itself; with exit you do. */
  | { tool: string; files?: (Parcel | string)[]; set?: Record<string, unknown>; exit?: (call: Call, report: ToolReport) => Told | Promise<Told> }
  /** Without exit Focus reads itself which tests or lines failed. */
  | { command: string[]; exit?: (call: Call, ran: Ran) => Told | Promise<Told>; in?: "project" | "tab" | "call"; timeout?: number }
  | { run: (call: Call) => Told | Promise<Told> });
interface Code {
  does(what: string, options: CodeOptions): Square;
  /** It says what it found, in gives, and goes that one way: an AI judges it. */
  reviews(what: string, options: CheckOptions & { gives: Parcel }): Square;
  /** What it finds is a fact: Focus sends the work back while one is open, on when none is, or when its author disputes it or the user lets it be. */
  gate(what: string, options: CheckOptions & { back: Parcel; on: Parcel }): Square;
}
/** What is said of a work: words, and the remarks one by one. */
interface ReviewOptions { of: Parcel; files?: Many | Record<string, { kind?: FileKind; ext?: string; name?: string; count?: Many }>; kind?: FileKind }
/** What a square of code gives. files: names of files in the call's folder, or new ones with their text. */
interface Worked { parcel: Parcel; text?: string; files?: (string | { name: string; text: string })[]; pick?: number[] }
type CodeOptions =
  | { run: (call: Call) => Worked | Promise<Worked>; shows?: Parcel[] }
  | { command: string[]; exit: (call: Call, ran: Ran) => Worked | Promise<Worked>; in?: "project" | "tab" | "call"; timeout?: number; shows?: Parcel[] }
  /** files: parcels, "{file:Name}", "{file:Name:sort}" of one with sorts of files, "{folder}/a.json", "role={files:Name}"; set: as tool_help(name) tells it. look: for what somebody has to look at, else that goes by pass. */
  | { tool: string; files?: (Parcel | string)[]; set?: Record<string, unknown>; fault: Parcel; pass: Parcel; look?: Parcel; shows?: Parcel[] }
  | { tool: string; files?: (Parcel | string)[]; set?: Record<string, unknown>; exit: (call: Call, report: ToolReport) => Worked | Promise<Worked>; shows?: Parcel[] };

/** some: goes on when anybody marked something or refused, none: when nobody did. Without reject and pass every checker marks in one series what is to be made again,
 *  { pick: [0, 5], of: series }, nothing marked - all is well; with them the parcel it chose is its vote: one of reject, or one of pass. */
type JoinOptions = { some: Parcel; none: Parcel; shows?: Parcel[] } & ({ reject?: undefined; pass?: undefined } | { reject: Parcel[]; pass: Parcel[] });
/** A part of the work, with the AIs that live in it and stages of its own. */
interface Stage {
  readonly name: string;
  /** An AI that lives here: it works in this stage and in those inside of it, nowhere else. */
  ai(kind: "claude" | "codex" | "gemini" | "grok", options: AiOptions): Participant<AiSquare>;
  /** A stage inside of this one, told as block.stage is. Up to three deep. */
  stage(name: string, options?: Sees): Stage;
  stage<T>(name: string, tell: (stage: Stage) => T): T extends void ? Stage : T;
  stage<T>(name: string, options: Sees, tell: (stage: Stage) => T): T extends void ? Stage : T;
}

/** sees: "only": the AI, or every AI of the stage or the "for each", is handed what came, what is in its shows and what the user says in its own chat, and nothing else of the run; each call is a new conversation in a folder apart. */
interface Sees { sees?: "only" }
interface Participant<S extends Square> { does(what: string, options?: { shows?: (Parcel | AllOf)[]; /** By name (microskill_help): short instructions in a craft that Focus hands to it, whole, with every call; of a team to each. */ microskills?: string[];
  /** Experts it may ask for advice on the way. Not together with sees: "only". */ asks?: Expert[]; /** ... and those it has to ask in every call: nothing is taken before the answer is there. */ mustAsk?: Expert[] } & Sees): S }
/** One strong AI or several that think over a question and give one answer. They read, they change nothing. */
interface Expert {
  /** A step of its own: it is handed what came and what is in shows, and gives one parcel of words. With several arrows out it says which way the work goes. */
  does(what: string, options?: { shows?: (Parcel | AllOf)[]; /** How long it may take, 2 to 25; 25 without it. Up to 5: first thoughts and the answer, no discussion. */ minutes?: number }): Square;
}
interface TeamOptions {
  /** Who hands over the common result; the first one without it. */
  gives?: Participant<AiSquare>;
  /** So many messages of them in one call at most: 20 without it. */
  messages?: number;
  /** So many of them do when the others are at their usage limits for more than ten minutes: the call goes on without those by itself. Without it: it waits. */
  enough?: number;
}
/** The user; main: the parcel the square is about, shown first and large, when it is not the one Focus finds; wait: "30m", "12h", "2d", then this bare parcel goes on by itself; tells: the one who leads is woken when the square opens. */
interface Person { does(what: string, options?: { shows?: (Parcel | AllOf)[]; main?: Parcel; wait?: string; then?: Parcel; tells?: true }): PersonSquare }
/** Everything given under a name, not the last alone. */
interface AllOf { readonly name: string }

interface AiOptions {
  name: string;
  prompt: string;
  model?: string;
  effort?: string;
  tier?: "fast" | "balanced" | "strong";
  /** "call": each call is a new conversation; the only one that goes with sees: "only". */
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
  /** Several, when all of them have to look at the work. */
  then?: Square | Square[];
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
  readonly code: Code;
  join(what: string, options: JoinOptions): Square;
  parcel(name: string, content?: Content): Parcel;
  review(name: string, options: ReviewOptions): Parcel;
  /** Each thing has this AI for itself. */
  ai(kind: "claude" | "codex" | "gemini" | "grok", options: AiOptions): Participant<AiSquare>;
  arrow(from: Square, to: Square, parcel: Parcel, options?: ArrowOptions): void;
}
interface Block {
  readonly start: Square;
  readonly end: Square;
  readonly person: Person;
  all(parcel: Parcel): AllOf;
  /** Without an AI: your code, or a program. */
  readonly code: Code;
  /** Without an AI: one answer of every square that leads to it, their words together under their names. */
  join(what: string, options: JoinOptions): Square;
  /** The squares told after it belong to this stage, until the next one: the scheme shows the stages, each opens while its work goes on. */
  stage(name: string, options?: Sees): Stage;
  /** ... or those told in the function; what it returns comes out. */
  stage<T>(name: string, tell: (stage: Stage) => T): T extends void ? Stage : T;
  stage<T>(name: string, options: Sees, tell: (stage: Stage) => T): T extends void ? Stage : T;
  input(name: string, content?: Content): Parcel;
  parcel(name: string, content?: Content): Parcel;
  /** Remarks on a work: whoever judges it gives them, each is followed until it is settled. */
  review(name: string, options: ReviewOptions): Parcel;
  /** An AI that lives in the outer block: it works everywhere. */
  ai(kind: "claude" | "codex" | "gemini" | "grok", options: AiOptions): Participant<AiSquare>;
  /** 2 to 6 AIs that solve ONE task together, each of them all of it: they talk every point over in the square's chat, one of them gives the common result. */
  team(members: Participant<AiSquare>[], options?: TeamOptions): Participant<AiSquare>;
  arrow(from: Square, to: Square, parcel: Parcel, options?: ArrowOptions): void;
  /** What the frame shows when the work is done: the main thing, large, and what stands beside it. Without it Focus finds them itself. */
  result(options: { main: Parcel; also?: Parcel[] }): void;
  /** A small scheme for every file, or every line, of a parcel. all: what came out of them, in order. */
  each(name: string, options: { of: Parcel; item?: string; atOnce?: number } & Sees, tell: (one: One) => void): Square & { readonly all: Parcel };
}
interface Flow {
  block(name: string): Block;
  /** An expert by its id (expert_help tells them), "tech-review" comes with Focus. */
  expert(id: string): Expert;
  /** The scheme's own folder, of its name, beside its file: what it brings along. In a run it is the copy that run took. In a command: {folder}. */
  readonly folder: string;
}

declare function require(name: "fs" | "fs/promises" | "path" | "crypto" | "zlib" | "util" | "url" | "buffer" | "assert"): any;
