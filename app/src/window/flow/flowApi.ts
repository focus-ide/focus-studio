// What the Workflow frame asks of Focus (types only).
import type { ExpertInfo } from "../../expertTypes.js";
import type { FlowAnswer, FlowCarried, FlowLet, FlowLetAnswer, FlowPut, FlowReturn, FlowShot, FlowSlot, FlowTime, FlowTold } from "../../flowTypes.js";
import type { AttachApi } from "../attached.js";
import type { VoiceApi } from "../voiceModels.js";
import type { FlowPartsApi } from "./flowParts.js";

export interface FlowApi extends FlowPartsApi, AttachApi, VoiceApi {
  /** What the frame shows; seen: it came onto the page, what was open in the tab before is opened again. */
  flowGet(id: string, seen: boolean): Promise<FlowShot | undefined>;
  /** The user's answer at their square: "" when it was taken, else why not. */
  flowGive(id: string, call: number, a: FlowAnswer): Promise<string>;
  /** Something of their answer lies at the square of a call and is not sent yet, or nothing does any more. */
  flowBegun(id: string, call: number, begun: boolean): void;
  /** no: the run they were asked about. */
  flowStop(id: string, no: number): void;
  /** Another scheme of the tab is opened. */
  /** The answer to FlowShot.strange. */
  flowStrange(id: string, yes: boolean): void;
  flowOpen(id: string, name: string): void;
  /** Which run is looked at, 0: the scheme; a run that is over goes off the view. */
  flowShow(id: string, no: number): void;
  flowClose(id: string, no: number): void;
  /** So many AIs of a sort work at once in the tab from now on. */
  flowPlaces(id: string, kind: FlowSlot, n: number): void;
  /** The AIs whose consoles are open before the user, or to whom they write: their programs are not closed. */
  flowHold(id: string, ids: string[]): void;
  /** The user writes in a square's chat. no: of which run; call: one of the square, when it has any. "" when it was said, else why not. */
  flowSay(id: string, no: number, square: string, call: number | undefined, text: string, files: FlowPut[]): Promise<string>;
  /** The user says something to all of these runs: what became of it in each. */
  flowTell(id: string, runs: number[], text: string, files: FlowPut[]): Promise<FlowTold[]>;
  /** The user lets a remark be, as it is before them, or takes it up again. */
  flowLet(id: string, a: FlowLet): Promise<FlowLetAnswer>;
  /** The user goes back to an earlier part of the work: "" when it is done, else why not. */
  flowBack(id: string, a: FlowReturn): Promise<string>;
  /** The history of the run is looked at, or not any more: only then it is sent. */
  flowPast(id: string, on: boolean): void;
  /** The calls of an interrupted run that would be made again, with the files they had made. */
  flowCut(id: string, no: number): Promise<{ what: string; files: number }[]>;
  /** "" when it goes on, else why not. */
  flowResume(id: string, no: number): Promise<string>;
  /** The text of a microskill of the scheme that is looked at, or why it cannot be read. */
  flowMicroskill(id: string, name: string): Promise<string>;
  /** The card of an expert that the scheme brought along; it becomes one of the user's own, print: as they read it: "" or why not; another one takes the place of one the scheme names, by: none - it itself again. */
  flowExpertCard(id: string, expert: string): Promise<FlowCarried | undefined>;
  flowExpertAdd(id: string, expert: string, print: string): Promise<string>;
  flowExpertSwap(id: string, expert: string, by?: string): Promise<string>;
  expertsGet(): Promise<ExpertInfo[]>;
  expertSwitch(id: string, on: boolean): Promise<void>;
  onFlow(cb: (id: string, shot: FlowShot | undefined, front: boolean) => void): void;
  /** How long there was work in a run so far, every few seconds while there is. */
  onFlowTime(cb: (id: string, no: number, time: FlowTime) => void): void;
}
