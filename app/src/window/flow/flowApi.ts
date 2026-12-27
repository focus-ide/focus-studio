// What the Workflow frame asks of Focus (types only).
import type { FlowAnswer, FlowPut, FlowShot, FlowSlot } from "../../flowTypes.js";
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
  /** Which run is looked at, 0: the scheme; a run that is over goes off the view. */
  flowShow(id: string, no: number): void;
  flowClose(id: string, no: number): void;
  /** So many AIs of a sort work at once in the tab from now on. */
  flowPlaces(id: string, kind: FlowSlot, n: number): void;
  /** The AIs whose consoles are open before the user, or to whom they write: their programs are not closed. */
  flowHold(id: string, ids: string[]): void;
  /** The user writes in a square's chat. no: of which run; call: one of the square, when it has any. "" when it was said, else why not. */
  flowSay(id: string, no: number, square: string, call: number | undefined, text: string, files: FlowPut[]): Promise<string>;
  /** The calls of an interrupted run that would be made again, with the files they had made. */
  flowCut(id: string, no: number): Promise<{ what: string; files: number }[]>;
  /** "" when it goes on, else why not. */
  flowResume(id: string, no: number): Promise<string>;
  onFlow(cb: (id: string, shot: FlowShot | undefined, front: boolean) => void): void;
}
