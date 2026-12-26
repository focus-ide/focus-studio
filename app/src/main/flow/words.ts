// A scheme and its run told in words, for the AIs: they do not see the Workflow frame.
import type { FlowArrow, FlowBuild, FlowCall, FlowFault, FlowGiven, FlowRun, FlowScheme } from "../../flowTypes";
import { begin, give, givenOf, holds, squareOf, toAsk, waysOut } from "./engine";

const KIND = { claude: "Claude", codex: "ChatGPT", gemini: "Gemini" };
/** A square by its participant and what it does. */
export const label = (s: FlowScheme, id: string) => { const q = squareOf(s, id); return q ? `"${q.who || "user"}: ${q.what}"` : id; };

const arrowLine = (s: FlowScheme, a: FlowArrow) => `${label(s, a.from)} -> ${label(s, a.to)} [${a.parcel}]` +
  [a.back ? "back" : "", a.context ? "context, wakes nobody" : "", a.rounds ? `at most ${a.rounds} round(s), then ${label(s, a.then!)}` : "", a.button ? `button "${a.button}"` : ""]
    .filter(Boolean).map((x) => `, ${x}`).join("");

export function schemeWords(s: FlowScheme): string {
  return [`Block "${s.block}": ${s.squares.length} squares, ${s.arrows.length} arrows.`,
    `AIs: ${s.ais.map((a) => `${a.name} (${KIND[a.kind]}${a.model ? `, ${a.model}` : ""}${a.effort ? `, effort ${a.effort}` : ""}${a.tier ? `, ${a.tier}` : ""}${a.memory ? ", remembers nothing between calls" : ""}${a.allow ? `, may without a question: ${a.allow.join(", ")}` : ""})`).join(", ") || "none"}.`,
    `Input [${s.input}]: ${holds(s.parcels.find((p) => p.name === s.input)!)}.`,
    ...s.arrows.map((a) => arrowLine(s, a))].join("\n");
}
export const faultLine = (f: FlowFault, file: string) => `${f.warn ? "warning" : "ERROR"} ${file}${f.line ? `:${f.line}${f.col ? `:${f.col}` : ""}` : ""} - ${f.text}`;
/** What a build gave: the scheme as it is drawn, or everything that is wrong. */
export function buildWords(b: FlowBuild, file: string): string {
  const errors = b.faults.filter((f) => !f.warn).length, faults = b.faults.map((f) => faultLine(f, file));
  return b.scheme ? ["OK, the scheme is drawn.", schemeWords(b.scheme), ...faults].join("\n") : [`The scheme is not built: ${errors} error(s).`, ...faults].join("\n");
}

const cut = (t: string, n: number) => (t.length > n ? `${t.slice(0, n - 1).trimEnd()}…` : t);
export const givenWords = (g: FlowGiven, n = 600) => `[${g.parcel}] round ${g.round}${g.text ? `: ${cut(g.text.replace(/\s+/g, " "), n)}` : ""}${g.files.length ? `\n  files: ${g.files.map((f) => f.path).join("\n  ")}` : ""}`;

const callWords = (s: FlowScheme, c: FlowCall) => `call ${c.id}, ${label(s, c.square)}: ` +
  (c.state === "done" ? "done" : c.trouble ? `stands (${c.trouble.k}): ${cut(c.trouble.text, 400)}` : c.state === "waiting" ? "waits for its participant to be free"
    : squareOf(s, c.square)!.who ? "at work" : "waits for the user");
/** Where a run stands. */
export function runWords(s: FlowScheme, r: FlowRun): string {
  const head = `Run ${r.no} is ${r.state === "running" ? "going on" : r.state === "done" ? "finished" : r.state === "cut" ? "interrupted: Focus was closed. workflow_resume goes on with it" : `stopped${r.why ? `: ${r.why}` : ""}`}.`;
  const valves = s.arrows.filter((a) => a.rounds && r.counts[a.id]).map((a) => `${arrowLine(s, a)}: ${r.counts[a.id]} of ${a.rounds} so far`);
  return [head, "Calls:", ...r.calls.map((c) => `- ${callWords(s, c)}${c.gave ? ` -> [${givenOf(r, c.gave)?.parcel}]` : ""}`),
    "Parcels:", ...r.givens.map((g) => `- ${g.from === "start" ? "" : `${label(s, g.from)}: `}${givenWords(g)}`), ...(valves.length ? ["Valves:", ...valves] : [])].join("\n");
}

const MOST = 60; // calls of a trial
/** Plays a scheme with stand-ins that give empty parcels, no AI is started: once straight down, once with every return taken as long
 *  as the valves let it, once with one return from each square, so that the circles further down have their turn too. The scheme's own
 *  code (onCall, onGive) is not run. */
export function trial(s: FlowScheme): string {
  const play = (title: string, choose: (c: FlowCall, r: FlowRun, outs: string[]) => string) => {
    const r = begin(s, 0, { text: "(task)", files: [] }, 0), lines: string[] = [];
    for (let k = 0; k < MOST && r.state === "running"; k++) {
      const c = toAsk(s, r)[0];
      if (!c) { lines.push(`STUCK: nobody is called, the work has not left the block. Lying: ${Object.entries(r.boxes).map(([q, b]) => `${b.map((x) => `[${givenOf(r, x.given)?.parcel}]`).join(" ")} before ${label(s, q)}`).join("; ") || "nothing"}.`); return { title, lines, ok: false }; }
      c.state = "open";
      const outs = waysOut(s, c.square).map((o) => o.parcel.name), pick = choose(c, r, outs);
      const came = c.came.map((x) => `[${givenOf(r, x.given)?.parcel}]${x.over ? ` past the valve (${x.over})` : ""}`).join(" + ");
      give(s, r, c, { parcel: pick, text: "-" }, k + 1);
      lines.push(`${k + 1}. ${label(s, c.square)} got ${came}, gives [${pick}]`);
    }
    if (r.state === "running") lines.push(`…still going after ${MOST} calls: the count below is not whole`); else lines.push("The work left the block.");
    const times = new Map<string, number>();
    for (const c of r.calls) if (c.state !== "waiting") { const who = squareOf(s, c.square)!.who || "the user"; times.set(who, (times.get(who) ?? 0) + 1); }
    if (times.has("code")) { const n = times.get("code")!; times.delete("code"); times.set("code (no AI)", n); }
    lines.push(`Calls on this way: ${[...times].map(([who, n]) => `${who} ${n}`).join(", ")}.`);
    return { title, lines, ok: r.state === "done" };
  };
  const returns = (c: FlowCall, name: string) => s.arrows.some((a) => a.from === c.square && a.parcel === name && a.back && !a.context);
  const straight = play("Straight down", (c, _r, outs) => outs.find((o) => !returns(c, o)) ?? outs[0]);
  /** once: who returns the work a single time (the user always does). */
  const around = (title: string, once: (who: string) => boolean) => {
    const did = new Set<string>();
    return play(title, (c, _r, outs) => {
      const back = outs.find((o) => returns(c, o)), on = outs.find((o) => !returns(c, o)) ?? outs[0];
      if (!back || (once(squareOf(s, c.square)!.who) && did.has(c.square))) return on;
      did.add(c.square);
      return back;
    });
  };
  return [straight, around("Every return taken", (who) => !who), around("One return from each square", () => true)].map((p) => `${p.title}:\n${p.lines.join("\n")}`).join("\n\n");
}
