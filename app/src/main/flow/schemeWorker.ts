// The process a scheme's file runs in: builds the scheme, then answers for its own code (onCall, onGive) as long as the run goes.
// It may read the tab's folder and that of the scheme, and that is all: it is started without the right to write files or start programs (scheme.ts), and
// locked() takes the network away. Not part of main.ts: compiled by itself (tsconfig.json).
import dgram from "dgram";
import dns from "dns"; // (the module itself: "* as" gives a copy, and closing that one closes nothing)
import net from "net";
import type { FlowBuild, FlowCall, FlowFault, FlowGiven } from "../../flowTypes";
import type { Report } from "../tools/toolReport";
import { build, type Built, callView, faultOf, type Ran } from "./build";

const own = process;
/** Node's rights know nothing of the network, so it is closed here twice, before the file's code runs: what opens a connection throws,
 *  and the way to Node's other modules (process) is gone. */
function locked() {
  const no = () => { throw new Error("a scheme has no network: what needs it is the work of its AIs"); };
  const shut = (o: object, names: string[]) => { for (const k of names) Object.defineProperty(o, k, { value: no, writable: false, configurable: false }); };
  shut(net.Socket.prototype, ["connect"]);
  shut(net.Server.prototype, ["listen"]);
  shut(dgram.Socket.prototype, ["bind", "connect", "send"]);
  for (const o of [dns, dns.promises, dns.Resolver.prototype, dns.promises.Resolver.prototype]) shut(o, Object.keys(Object.getOwnPropertyDescriptors(o)).filter((k) => /^(lookup|resolve|reverse)/.test(k)));
  const g = globalThis as Record<string, unknown>;
  for (const k of ["fetch", "WebSocket", "EventSource", "XMLHttpRequest", "process"]) delete g[k];
  // (console leads to the process's streams; nobody reads what it says)
  g.console = Object.freeze(Object.fromEntries(["log", "info", "warn", "error", "debug"].map((k) => [k, () => undefined])));
}

/** From scheme.ts: build this file; run its code for a call, or on what was given in it. */
export type SchemeOrder = { op: "build"; source: string; name: string; folder: string } |
  { op: "code"; id: number; on: "call" | "give" | "run"; call: FlowCall; square: string; came: FlowGiven[]; givens: FlowGiven[]; given?: FlowGiven; ran?: Ran | Report; before?: FlowGiven[] };
export type SchemeReply = { op: "built"; build: FlowBuild } | { op: "begun"; id: number } | { op: "answer"; id: number; value?: unknown; fault?: FlowFault };

const tell = (r: SchemeReply) => own.send!(r);
let built: Built | undefined, source = "";

/** Only what goes through a message as plain data. */
const plainly = (v: unknown): unknown => (v === undefined ? undefined : JSON.parse(JSON.stringify(v)));

locked();
own.on("message", async (o: SchemeOrder) => {
  if (o.op === "build") {
    source = o.source;
    built = build(o.source, o.name, o.folder);
    return tell({ op: "built", build: { scheme: built.scheme, faults: built.faults } });
  }
  tell({ op: "begun", id: o.id });
  try {
    const view = callView(o.call, o.came, o.givens, o.before), code = built?.handlers;
    const value = o.on === "run" ? await code?.run.get(o.square)?.(view, o.ran) : o.on === "call" ? await code?.call.get(o.square)?.(view) : await code?.give.get(o.square)?.(view, o.given!);
    tell({ op: "answer", id: o.id, value: plainly(value) });
  } catch (e) { tell({ op: "answer", id: o.id, fault: faultOf(e, source, true) }); }
});
// an error thrown outside of a call (a timer of the file's own): the call that waits hears of the time limit
own.on("uncaughtException", () => undefined);
own.on("disconnect", () => own.exit(0));
