// Experts: what the main process and the window tell each other of them (types only). An expert is one AI or a team that the AIs of a tab ask for advice: it reads, it changes nothing.
import type { MemberKind } from "./tabTypes";

/** One of an expert's team. model: a name its program knows, or "strongest" - the best one it offers now; none - what the program takes by itself. */
export interface ExpertMember { kind: MemberKind; model?: string; effort?: string }
/** What a user writes of an expert. words: its instructions; about: the one line by which the AIs decide whom to ask. */
export interface ExpertDraft { id?: string; name: string; about: string; words: string; members: ExpertMember[]; microskills: string[] }
/** An expert as the settings show it. seats: its members as they are on this computer (name: of the model as people call it; missing: why it cannot come); why: it cannot be asked at all, for this reason. */
export interface ExpertInfo extends ExpertDraft {
  id: string; builtin?: true; on: boolean; why?: string;
  seats: { kind: MemberKind; name: string; effort?: string; missing?: string }[];
  /** The microskills by the names people see. */
  skills: { id: string; name: string }[];
}

/** One thing said in a consultation. seat: who of the team; k: its own first thought, an answer to the others, or the one answer that goes to the one who asked. */
export interface ConsultSay { seat: number; k: "first" | "reply" | "answer"; round: number; text: string; at: number; agrees?: true }
/** One question. minutes: in so many the answer is needed, when the one who asked said so. queued: another one of the tab goes first. why: of one that failed or was stopped. */
export interface ConsultAsk {
  no: number; question: string; files: string[]; minutes?: number; at: number; startedAt?: number; endAt?: number;
  state: "queued" | "thinking" | "done" | "stopped" | "failed"; why?: string; says: ConsultSay[];
  seats: { kind: MemberKind; name: string; state: "waits" | "thinks" | "said" | "out"; why?: string }[];
}
/** An expert as one of the tab's AIs has it: it remembers what that AI asked before, until it is let go. */
/** step: it was asked by a step of a workflow that is its own, name: what the step does. */
export interface Consult { by: { id: string; name: string; step?: true }; expert: { id: string; name: string }; asks: ConsultAsk[]; gone?: true }

export interface ExpertsApi {
  expertsGet(): Promise<ExpertInfo[]>;
  onExperts(cb: (list: ExpertInfo[]) => void): void;
  expertSwitch(id: string, on: boolean): Promise<void>;
  /** "" or what is wrong with it. Without id a new one. */
  expertSave(x: ExpertDraft): Promise<string>;
  /** Of the user's own only; "" or what did not work. It goes to the Recycle Bin. */
  expertDelete(id: string): Promise<string>;
  /** Every microskill there is, for the form. */
  microskillsGet(): Promise<{ id: string; name: string; about: string }[]>;
  consultsGet(tab: string): Promise<Consult[]>;
  onConsults(cb: (tab: string, list: Consult[]) => void): void;
  consultStop(tab: string, no: number): Promise<void>;
  /** The access for AIs outside of Focus; command: what they start. Their consultations come as those of a tab do, under OUTSIDE. */
  outsideGet(): Promise<{ on: boolean; command: string }>;
  outsideSwitch(on: boolean): Promise<void>;
  /** The words the user gives to such an AI. */
  outsideGuide(): Promise<string>;
}
