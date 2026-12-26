// Voice input: what the window and the main process say to each other about it. Types only.

/** Why a model was not downloaded: no answer from the network, no room on the disk, not the files that were expected. */
export type VoiceFault = "net" | "room" | "bad";
/** A model that turns speech into text, on this computer. */
export interface VoiceModel {
  id: string;
  name: string;
  /** Bytes to download, bytes on the disk. */
  load: number;
  disk: number;
  state: "none" | "loading" | "ready";
  /** Bytes downloaded so far, while it is loading. */
  got: number;
  fault?: VoiceFault;
  /** The one that is used. */
  chosen: boolean;
}
/** What was said in a recording; error: a word about why it is not known. */
export interface VoiceAnswer { text: string; error?: "failed" | "none" }
