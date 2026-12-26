// The types of a workflow's file, for an editor: Focus puts a copy beside your schemes. In a scheme's first line:
//   /// <reference path="./focus-workflow.d.ts" />
// and then  export default (flow: Flow) => { ... }. What everything means is told in WORKFLOW.md.

type FileKind = "image" | "model" | "video" | "audio" | "code" | "any";
/** So many: a number is exact, a pair is the least and the most. */
type Many = number | [least: number, most: number];

interface Parcel { readonly name: string }
type Content =
  | { text?: boolean; files?: Many; kind?: FileKind }
  | { text?: boolean; pick: Many; of: Parcel };

interface GivenFile { name: string; path: string; kind: FileKind; size: number }
interface Given { parcel: string; text: string; files: GivenFile[]; round: number }
interface Call {
  id: number;
  /** Which call of this square it is, from 1. */
  n: number;
  came: Given[];
  last(parcel: Parcel | string): Given | undefined;
  all(parcel: Parcel | string): Given[];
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
interface Participant<S extends Square> { does(what: string, options?: { shows?: Parcel[] }): S }

interface AiOptions {
  name: string;
  prompt: string;
  model?: string;
  effort?: string;
  tier?: "fast" | "balanced" | "strong";
  /** "call": each call is a new conversation. */
  memory?: "run" | "call";
  /** Without a question, once the user agreed: "web", or commands by their beginnings. */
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
interface Block {
  readonly start: Square;
  readonly end: Square;
  readonly person: Participant<PersonSquare>;
  input(name: string, content?: Content): Parcel;
  parcel(name: string, content?: Content): Parcel;
  ai(kind: "claude" | "codex" | "gemini", options: AiOptions): Participant<AiSquare>;
  arrow(from: Square, to: Square, parcel: Parcel, options?: ArrowOptions): void;
}
interface Flow { block(name: string): Block }

declare function require(name: "fs" | "fs/promises" | "path" | "crypto" | "zlib" | "util" | "url" | "buffer" | "assert"): any;
