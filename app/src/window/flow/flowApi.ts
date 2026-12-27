// What the Workflow frame asks of Focus (types only).
import type { FlowAnswer, FlowPut, FlowShot } from "../../flowTypes.js";
import type { AttachApi } from "../attached.js";
import type { VoiceApi } from "../voiceModels.js";
import type { FlowPartsApi } from "./flowParts.js";

export interface FlowApi extends FlowPartsApi, AttachApi, VoiceApi {
  /** What the frame shows; seen: it came onto the page, what was open in the tab before is opened again. */
  flowGet(id: string, seen: boolean): Promise<FlowShot | undefined>;
  /** The user's answer at their square: "" when it was taken, else why not. */
  flowGive(id: string, call: number, a: FlowAnswer): Promise<string>;
  /** no: the run they were asked about. */
  flowStop(id: string, no: number): void;
  /** no: the request they answer. */
  flowConsent(id: string, yes: boolean, no: number): void;
  /** The user writes in a square's chat; call: one of the square, when it has any. "" when it was said, else why not. */
  flowSay(id: string, square: string, call: number | undefined, text: string, files: FlowPut[]): Promise<string>;
  /** The calls of an interrupted run that would be made again, with the files they had made. */
  flowCut(id: string): Promise<{ what: string; files: number }[]>;
  /** "" when it goes on, else why not. */
  flowResume(id: string): Promise<string>;
  onFlow(cb: (id: string, shot: FlowShot | undefined, front: boolean) => void): void;
}
