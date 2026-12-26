// The process a scheme's file runs in: builds the scheme, then answers for its own code (onCall, onGive) as long as the run goes.
// It may read the tab's folder, and that is all: it is started without the right to write files or start programs (scheme.ts), and
// it takes the network away from the file's code. Not part of main.ts: compiled by itself (tsconfig.json).
import type { FlowBuild, FlowCall, FlowFault, FlowGiven } from "../../flowTypes";

for (const k of ["fetch", "WebSocket", "EventSource", "XMLHttpRequest"]) delete (globalThis as Record<string, unknown>)[k];
import { build, type Built, callView, faultOf } from "./build";

/** From scheme.ts: build this file; run its code for a call, or on what was given in it. */
export type SchemeOrder = { op: "build"; source: string } |
  { op: "code"; id: number; on: "call" | "give"; call: FlowCall; square: string; came: FlowGiven[]; givens: FlowGiven[]; given?: FlowGiven };
export type SchemeReply = { op: "built"; build: FlowBuild } | { op: "answer"; id: number; value?: unknown; fault?: FlowFault };

const tell = (r: SchemeReply) => process.send!(r);
let built: Built | undefined, source = "";

/** Only what goes through a message as plain data. */
const plainly = (v: unknown): unknown => (v === undefined ? undefined : JSON.parse(JSON.stringify(v)));

process.on("message", async (o: SchemeOrder) => {
  if (o.op === "build") {
    source = o.source;
    built = build(o.source);
    return tell({ op: "built", build: { scheme: built.scheme, faults: built.faults } });
  }
  try {
    const view = callView(o.call, o.came, o.givens), code = built?.handlers;
    const value = o.on === "call" ? await code?.call.get(o.square)?.(view) : await code?.give.get(o.square)?.(view, o.given!);
    tell({ op: "answer", id: o.id, value: plainly(value) });
  } catch (e) { tell({ op: "answer", id: o.id, fault: faultOf(e, source) }); }
});
// an error thrown outside of a call (a timer of the file's own): the call that waits hears of the time limit
process.on("uncaughtException", () => undefined);
process.on("disconnect", () => process.exit(0));
