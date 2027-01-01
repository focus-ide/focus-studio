// A scheme and its run told in words, for the AIs: they do not see the Workflow frame.
import type { FlowAi, FlowArrow, FlowBuild, FlowCall, FlowCopy, FlowFault, FlowGiven, FlowPlaces, FlowRun, FlowScheme, FlowSquare } from "../../flowTypes";
import { begin, give, givenOf, holds, squareOf, toAsk, waysOut } from "./engine";
import { above, allAis, allSquares, doneBy, seatOf, stagesAround, stagesInOrder, watchedBy } from "./graph";
import { partNames } from "./goBack";

const KIND = { claude: "Claude", codex: "ChatGPT", gemini: "Gemini", grok: "Grok" };
export const SORT = { ...KIND, program: "programs" };
/** A square by its participant and what it does. */
export const label = (s: FlowScheme, id: string) => { const q = squareOf(s, id); return q ? `"${q.each ? "for each" : doneBy(q) || "user"}: ${q.what}"` : id; };

const label_ = (q: FlowSquare) => `"${doneBy(q)}: ${q.what}"`;
const arrowLine = (s: FlowScheme, a: FlowArrow) => `${label(s, a.from)} -> ${label(s, a.to)} [${a.parcel}]` +
  [a.back ? "back" : "", a.context ? "context, wakes nobody" : "", a.rounds ? `at most ${a.rounds} round(s), then ${[a.then!, ...(a.thenAlso ?? [])].map((x) => label(s, x)).join(" and ")}` : "", a.button ? `button "${a.button}"` : ""]
    .filter(Boolean).map((x) => `, ${x}`).join("");

const aiWords = (l: FlowAi[]) => l.map((a) => `${a.name} (${KIND[a.kind]}${a.model ? `, ${a.model}` : ""}${a.effort ? `, effort ${a.effort}` : ""}${a.tier ? `, ${a.tier}` : ""}${a.memory === "call" ? ", remembers nothing between calls" : a.memory ? ", a new conversation for each thing" : ""}${a.copies ? `, ${a.copies} copies` : ""}${a.allow ? `, may without a question: ${a.allow.join(", ")}` : ""})`).join(", ");
export function schemeWords(s: FlowScheme): string {
  const outer = s.ais.filter((a) => !a.home), all = allAis(s);
  return [`Block "${s.block}": ${s.squares.length} squares, ${s.arrows.length} arrows.`,
    `AIs${outer.length < all.length ? " that live in the outer block" : ""}: ${aiWords(outer) || "none"}.`,
    `Input [${s.input}]: ${holds(s.parcels.find((p) => p.name === s.input)!)}.`,
    ...(s.stages ? ["Stages, the AIs that live in each, its squares, as they are written:", ...stagesInOrder(s).map(({ name, no }) => {
      const ais = s.ais.filter((a) => a.home === name), own = s.squares.filter((q) => q.stage === name).map((q) => label(s, q.id)).join(", ");
      return `${"  ".repeat(no.split(".").length)}${no}. ${name}${ais.length ? `; AIs: ${aiWords(ais)}` : ""}${own ? `; squares: ${own}` : ""}`;
    })] : []),
    ...s.arrows.map((a) => arrowLine(s, a)),
    ...allSquares(s).flatMap((q) => (q.gate ? [`"Focus: ${q.what}" is a gate: while something it found is open the work goes back with [${q.gate.back}]; what its author disputes, or the user lets be, goes on with [${q.gate.on}].`] : q.code?.gives ? [`"Focus: ${q.what}" only says what it found, in [${q.code.gives}]; it sends nothing back.`] : [])),
    ...allSquares(s).flatMap((q) => (q.sees ? [`"${doneBy(q)}: ${q.what}" sees only what it is handed: what came, what is in its shows and what the user says in its own chat. Words to the whole run do not reach it; when it asks you, do not tell it of the rest.`] : [])),
    ...allSquares(s).flatMap((q) => (q.expert ? [`${label_(q)} is a step the expert "${q.expert}" does itself: several strong AIs think it over, ${q.minutes ? `up to ${q.minutes} minutes` : "minutes"} and a good deal of the limits each time. It gives words alone.`] : [])),
    ...allSquares(s).flatMap((q) => (q.advice ?? []).map((x) => `${label_(q)} ${x.must ? `HAS TO ask the expert "${x.expert}" in every call: nothing is taken before its answer is there` : `may ask the expert "${x.expert}"`}.`)),
    ...allSquares(s).flatMap((q) => (q.microskills ? [`"${doneBy(q)}: ${q.what}" is handed with every call the microskill${q.microskills.length > 1 ? "s" : ""} ${q.microskills.join(", ")}.`] : [])),
    ...allSquares(s).flatMap((q) => (q.team ? [`"${q.team.join(" + ")}: ${q.what}" is done together: they talk it over in a chat of their own, up to ${q.says} messages a call, ${q.who} gives the common result.${q.enough ? ` ${q.enough} of them do when the others are at their limits for more than ten minutes: it goes on by itself then, and the parcel names who was missing.` : ""}${q.blind ? " First each says what it sees alone, then all of that is opened to all." : ""}`] : [])),
    ...(s.watchers?.length ? [`${s.watchers.length} look on beside the way, they hold nobody and send nothing back: ${s.watchers.map((w) => `${label_(w)}, called with every [${w.watches}], remarks on [${watchedBy(s, w)}]`).join("; ")}. What they find stands beside the step as a flag for the user, who may go back to any earlier part of the work (workflow_back).`] : []),
    ...s.squares.flatMap((q) => (q.lead ? [`At "user: ${q.what}" you give your opinion as it opens (workflow_suggest); when the user does not come, it goes in their place ${Math.round(q.lead.ms / 1000)} seconds later.`] : [])),
    ...s.squares.flatMap((q) => (q.each ? [`Inside "for each: ${q.what}", for every file or line of [${q.each.of}], ${q.each.atOnce} at once; one of them is [${q.each.item}]; all that comes out is [${q.each.all}]${q.each.scheme.ais.length ? `; each has AIs of its own: ${aiWords(q.each.scheme.ais)}` : ""}:`,
      ...q.each.scheme.arrows.map((a) => `  ${arrowLine(q.each!.scheme, a)}`)] : []))].join("\n");
}
export const faultLine = (f: FlowFault, file: string) => `${f.warn ? "warning" : "ERROR"} ${file}${f.line ? `:${f.line}${f.col ? `:${f.col}` : ""}` : ""} - ${f.text}`;
/** What a build gave: the scheme as it is drawn, or everything that is wrong. */
export function buildWords(b: FlowBuild, file: string): string {
  const errors = b.faults.filter((f) => !f.warn).length, faults = b.faults.map((f) => faultLine(f, file));
  return b.scheme ? ["OK, the scheme is drawn.", schemeWords(b.scheme), ...faults].join("\n") : [`The scheme is not built: ${errors} error(s).`, ...faults].join("\n");
}

const cut = (t: string, n: number) => (t.length > n ? `${t.slice(0, n - 1).trimEnd()}…` : t);
export const givenWords = (g: FlowGiven, n = 600) => `[${g.parcel}] round ${g.round}${g.text ? `: ${cut(g.text.replace(/\s+/g, " "), n)}` : ""}${g.files.length ? `\n  files: ${g.files.map((f) => f.path).join("\n  ")}` : ""}${g.along ? `\n  beside the text: ${g.along.map((f) => f.path).join("\n  ")}` : ""}`;

const callWords = (s: FlowScheme, c: FlowCall) => `call ${c.id}, ${label(s, c.square)}: ` +
  (c.state === "done" ? "done" : c.trouble ? `stands (${c.trouble.k}): ${cut(c.trouble.text, 400)}` : c.state === "waiting" ? (c.place ? (c.place.kind === "memory" ? `waits for memory: ${((c.place.free ?? 0) / 1024 ** 3).toFixed(1)} GB are free, 2 are needed beside the others at work; it begins by itself` : `waits for a place: as many ${SORT[c.place.kind]} are at work as may be at once`) : "waits for its participant to be free")
    : c.advice?.some((x) => x.state === "asked") ? `waits for the advice of ${[...new Set(c.advice.filter((x) => x.state === "asked").map((x) => `${x.expert} (question #${x.no})`))].join(", ")}` : squareOf(s, c.square)!.who ? "at work" : "waits for the user");
const said = (r: FlowRun, c: FlowCall) => { const all = (r.chats?.[c.square]?.says ?? []).filter((x) => x.call === c.id); return all.length && c.state !== "done" ? `\n    its chat, ${all.length} message(s), the last: ${all.slice(-3).map((x) => `${x.from || "the user"}: ${cut(x.text.replace(/\s+/g, " "), 160)}${x.files ? ` [${x.files.map((f) => f.path).join(", ")}]` : ""}`).join(" | ")}` : ""; };
/** One of several runs in a line. */
export const copyWords = (c: FlowCopy) => `- run ${c.no}, copy ${c.copy} "${c.title}": ${c.state === "running" ? `${c.place === "memory" ? "waits for memory" : c.place ? `waits for a place among the ${SORT[c.place]}` : "at work"}, ${c.doing || "just begun"}` : c.state === "done" ? "finished" : c.state === "cut" ? (c.wakes ? "about to go on by itself, Focus has just been opened" : "interrupted") : "stopped"}` +
  `${c.stands ? "; something in it STANDS" : ""}${c.waits.length ? `; waits for the user: ${c.waits.map((w) => `"${w.what}" (call ${w.call})`).join(", ")}` : ""}`;
/** Why there cannot be fewer of a sort. */
export const leastWords = (p: FlowPlaces) => (p.least > 1 ? `${p.least} live at the same time in ${p.block ? `"${p.block}"` : "the outer block"}: ${p.names.join(", ")}` : "");
/** How many work at once, and what one run needs: fewer cannot be. */
export const placesWords = (all: FlowPlaces[]) => (all.length ? `At work at the same time in this tab, over all its runs (workflow_places changes it): ${all.map((p) =>
  `${SORT[p.kind]} at most ${p.most}, ${[`now ${p.busy}`, ...(p.waits ? [`${p.waits} call(s) wait for a place`] : []), `one run needs ${p.least} at its peak, fewer cannot be${p.least > 1 ? `: ${leastWords(p)}` : ""}`].join("; ")}`).join(". ")}.` : "");
/** Where a run stands. */
export function runWords(s: FlowScheme, r: FlowRun): string {
  const head = `Run ${r.no} is ${r.state === "running" ? "going on" : r.state === "done" ? "finished" : r.state === "cut" ? `interrupted${r.why ? `, it did not go on by itself (${r.why.replace(/\.$/, "")})` : ""}: workflow_resume goes on with it, at the user's word` : `stopped${r.why ? `: ${r.why}` : ""}`}.`;
  const valves = s.arrows.filter((a) => a.rounds && r.counts[a.id]).map((a) => `${arrowLine(s, a)}: ${r.counts[a.id]} of ${a.rounds} so far`);
  const line = (s_: FlowScheme, r_: FlowRun, c: FlowCall) => `- ${callWords(s_, c)}${c.gave ? ` -> [${givenOf(r_, c.gave)?.parcel}]` : ""}${said(r_, c)}`;
  const inside = (c: FlowCall) => (c.subs ?? []).map((x) => {
    const own = squareOf(s, c.square)!.each!.scheme, open = x.run?.calls.filter((y) => y.state !== "done") ?? [], out = x.run?.givens.at(-1);
    return `    ${x.key}: ${!x.run ? "its turn has not come" : x.run.state === "done" ? `through, ${x.run.calls.length} calls${out ? `, ${givenWords(out, 120).replace(/\n\s*/g, " ")}` : ""}` : open.map((y) => line(own, x.run!, y).slice(2)).join("; ") || "goes on"}`;
  });
  const stages = s.stages && stagesInOrder(s).map((x) => {
    const mine = (id: string) => stagesAround(s, squareOf(s, id)?.stage).includes(x.name), all = r.calls.filter((c) => mine(c.square)), on = all.filter((c) => c.state !== "done"), last = (id: string) => r.calls.filter((c) => c.square === id).at(-1)?.id ?? 0;
    const old = !on.length && s.squares.some((q) => mine(q.id) && last(q.id) && above(s, q.id).some((u) => !mine(u) && last(u) > last(q.id)));
    return `${x.no}. ${x.name}: ${!all.length ? "its turn has not come" : old ? "of an earlier round, the work above it has begun anew" : !on.length ? "done" : on.some((c) => c.trouble || c.subs?.some((y) => y.run?.calls.some((z) => z.state !== "done" && z.trouble))) ? "stands" : on.every((c) => c.state === "open" && !squareOf(s, c.square)!.who) ? "waits for the user" : "at work"}`;
  });
  return [head, ...(stages ? [`Stages: ${stages.join("; ")}.`] : []), "Calls:", ...r.calls.flatMap((c) => [line(s, r, c), ...inside(c)]),
    "Parcels:", ...r.givens.map((g) => `- ${g.from === "start" ? "" : `${label(s, g.from)}: `}${givenWords(g)}`), ...(valves.length ? ["Valves:", ...valves] : []),
    ...(r.seeks ? [`The user does not know where the mistake is and left it to you to find the part (#${r.seeks.word}): workflow_back.`] : []), ...(r.state === "running" ? [`Parts of the work that are behind, the user may have any of them made once more, with all that follows (workflow_back): ${partNames(s, r)}.`] : [])].join("\n");
}

const MOST = 60; // calls of a trial
/** Of the ways on from a square the one that was taken least so far: a trial comes out of a circle of the user's too. */
export const least = (r: FlowRun, square: string, outs: string[]): string => {
  const times = (p: string) => r.givens.filter((g) => g.from === square && g.parcel === p).length;
  return outs.reduce((a, b) => (times(b) < times(a) ? b : a));
};
/** Plays a scheme with stand-ins that give empty parcels, no AI is started: once straight down, once with every return taken as long
 *  as the valves let it, once with one return from each square, so that the circles further down have their turn too. The scheme's own
 *  code (onCall, onGive) is not run. */
export function trial(whole: FlowScheme): string {
  const TWO = 2; // things a "for each" is tried with
  const play = (title: string, choose: (c: FlowCall, r: FlowRun, outs: string[], s: FlowScheme) => string, s = whole, times = new Map<string, number>()): { title: string; lines: string[]; ok: boolean } => {
    const r = begin(s, 0, { text: "(task)", files: [] }, 0), lines: string[] = [];
    for (let k = 0; k < MOST && r.state === "running"; k++) {
      const c = toAsk(s, r)[0];
      if (!c) { lines.push(`STUCK: nobody is called, the work has not left the block. Lying: ${Object.entries(r.boxes).map(([q, b]) => `${b.map((x) => `[${givenOf(r, x.given)?.parcel}]`).join(" ")} before ${label(s, q)}`).join("; ") || "nothing"}.`); return { title, lines, ok: false }; }
      c.state = "open";
      const each = squareOf(s, c.square)!.each;
      if (each) {
        const things = Array.from({ length: TWO }, () => play("", choose, each.scheme, times));
        lines.push(`${k + 1}. ${label(s, c.square)}, here with ${TWO} things, each goes:`, ...things[0].lines.map((l) => `     ${l}`));
        if (!things[0].ok) return { title, lines, ok: false };
        give(s, r, c, { parcel: each.all, text: "-" }, k + 1);
        continue;
      }
      const outs = waysOut(s, c.square).map((o) => o.parcel.name), pick = choose(c, r, outs, s);
      const came = c.came.map((x) => `[${givenOf(r, x.given)?.parcel}]${x.over ? ` past the valve (${x.over})` : ""}`).join(" + ");
      give(s, r, c, { parcel: pick, text: "-" }, k + 1);
      lines.push(`${k + 1}. ${label(s, c.square)} got ${came}, gives [${pick}]`);
    }
    if (r.state === "running") lines.push(`…still going after ${MOST} calls: the count below is not whole`); else lines.push("The work left the block.");
    for (const c of r.calls) if (c.state !== "waiting" && !c.square.startsWith("each/")) { const q = squareOf(s, c.square)!; for (const n of q.team ?? [q.expert ? doneBy(q) : q.who || "the user"]) { const who = seatOf(s, q, n); times.set(who, (times.get(who) ?? 0) + 1); } }
    if (s !== whole) return { title, lines: lines.map((l) => (l === "The work left the block." ? "It is through." : l)), ok: r.state === "done" };
    if (times.has("code")) { const n = times.get("code")!; times.delete("code"); times.set("Focus (no AI)", n); }
    lines.push(`Calls on this way${s.squares.some((q) => q.each) ? ` (a "for each" counted with ${TWO} things)` : ""}: ${[...times].map(([who, n]) => `${who} ${n}`).join(", ")}. An estimate: in a run the answers choose the way.`);
    return { title, lines, ok: r.state === "done" };
  };
  const returns = (s: FlowScheme, c: FlowCall, name: string) => s.arrows.some((a) => a.from === c.square && a.parcel === name && a.back && !a.context);
  const onward = (s: FlowScheme, c: FlowCall, r: FlowRun, outs: string[]) => { const on = outs.filter((o) => !returns(s, c, o)); return least(r, c.square, on.length ? on : outs); };
  const straight = play("Straight down", (c, r, outs, s) => onward(s, c, r, outs));
  /** once: who returns the work a single time (the user always does). */
  const around = (title: string, once: (who: string) => boolean) => {
    const did = new Map<FlowRun, Set<string>>();
    return play(title, (c, r, outs, s) => {
      const back = outs.find((o) => returns(s, c, o)), on = onward(s, c, r, outs), mine = did.get(r) ?? new Set<string>();
      if (!back || (once(squareOf(s, c.square)!.who) && mine.has(c.square))) return on;
      did.set(r, mine.add(c.square));
      return back;
    });
  };
  return [straight, around("Every return taken", (who) => !who), around("One return from each square", () => true)].map((p) => `${p.title}:\n${p.lines.join("\n")}`).join("\n\n");
}
