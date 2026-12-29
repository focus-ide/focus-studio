// The one place where the window takes the experts' part of the api by a cast: until bridge.ts has FocusApi extend ExpertsApi and
// ChatMsg has `consult`; then this file goes and its importers take both from bridge.ts.
import type { ChatMsg as BridgeMsg } from "../bridge.js";
import type { ExpertsApi } from "../expertTypes.js";
import { api } from "./boot.js";

export const experts = api as unknown as ExpertsApi;
/** consult: Focus's line that an expert has answered - the number of the question. */
export type ChatMsg = BridgeMsg & { consult?: number };
