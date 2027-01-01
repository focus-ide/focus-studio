// A scheme of a workflow told as C# code: who works, what happens step by step, the round of checks that repeats written once, and how a run stands beside the lines. Plain data: lines of coloured
// pieces, each line knows the squares and the arrows it tells of (flowCodeView.ts draws them). Whatever the text says of its own is English in every language of Focus, as code is; the names
// are those of the scheme.
import type { FlowAi, FlowArrow, FlowCall, FlowFile, FlowGiven, FlowRun, FlowScheme, FlowSquare, FlowSub } from "../../flowTypes.js";
import type { MemberKind } from "../../tabTypes.js";
import { stagesAround } from "./flowHomes.js";
import { earlier } from "./flowStages.js";

/** kw, ty, fn, id: a keyword, a type, a method, a name; arg: the name of an argument; pu: signs; com: a remark; sec: a heading; an AI's by its family. */
export type CodeHue = "kw" | "ty" | "fn" | "id" | "arg" | "str" | "num" | "pu" | "com" | "sec" | "you" | "tool" | "sp" | MemberKind;
/** sq: the square it stands for; to: where it is written, only when that is somewhere else (an anchor of CodeText.anchors); parcel: it is the name of that one. */
export interface CodePiece { s: string; c: CodeHue; sq?: string; to?: string; parcel?: string }
/** note: the remark at its right, so many letters after it (gap). squares, arrows: what of the scheme it tells of, by their ids; of: the square its arrows come from; each: these lie inside of that "for each".
 *  human: the user decides here; stage: a whole stage is called here; run: the work begins here; ais: these are declared here. */
export interface CodeLine { p: CodePiece[]; note?: CodePiece[]; gap?: number; squares: string[]; arrows: string[]; of?: string; each?: string; anchor?: string; human?: true; stage?: string; run?: true; ais?: FlowAi[] }
export interface CodeTab { id: "main" | "stages" | "common"; lines: CodeLine[] }
export interface CodeText { tabs: CodeTab[]; anchors: Map<string, { tab: CodeTab["id"]; line: number }> }

// ---- names ----

/** One rule for all of them: the words of the scheme run together, each with a capital; of a variable the first one is small ("GPT-writer": gptWriter). */
const wordsOf = (s: string) => s.replace(/['’]/g, "").match(/[\p{L}\p{N}]+/gu) ?? ["_"];
const upper = (w: string) => w[0].toUpperCase() + w.slice(1);
const TAKEN = new Set(["abstract", "as", "async", "await", "base", "bool", "case", "class", "code", "decimal", "default", "do", "else", "event", "false", "fixed", "for", "goto", "if", "in", "int", "is", "lock", "long", "new", "null", "object", "or", "out", "params", "public", "ref", "return", "short", "static", "string", "switch", "this", "tools", "true", "using", "var", "while", "you"]);
const begun = (n: string) => (/^\p{N}/u.test(n) ? `_${n}` : n);
export const typeName = (s: string) => begun(wordsOf(s).map(upper).join(""));
export function varName(s: string): string {
  const [first, ...rest] = wordsOf(s), n = begun((first === first.toUpperCase() ? first.toLowerCase() : first[0].toLowerCase() + first.slice(1)) + rest.map(upper).join(""));
  return TAKEN.has(n) ? `_${n}` : n;
}

// ---- pieces ----

const of = (c: CodeHue) => (s: string, more?: Partial<CodePiece>): CodePiece => ({ s, c, ...more });
const kw = of("kw"), ty = of("ty"), id = of("id"), arg = of("arg"), num = of("num"), pu = of("pu"), com = of("com"), sp = of("sp"), tool = of("tool");
const str = (s: string, more?: Partial<CodePiece>): CodePiece => ({ s: `"${s.replace(/"/g, "'")}"`, c: "str", ...more });
/** A method that is written among the common ones. */
const fn = (s: string, more?: Partial<CodePiece>): CodePiece => ({ s, c: "fn", to: `fn:${s}`, ...more });
const you = (sq?: string): CodePiece => ({ s: "you", c: "you", ...(sq ? { sq } : {}) });
const pad = (n: number) => sp(" ".repeat(Math.max(0, n)));
const wide = (p: CodePiece[]) => p.reduce((n, x) => n + [...x.s].length, 0);
const joined = (list: CodePiece[][], by = ", "): CodePiece[] => list.flatMap((x, i) => (i ? [pu(by), ...x] : x));
/** What a remark says: its parts, names of parcels among them. */
type Note = CodePiece[];
const named = (parcel: string): CodePiece => ({ s: `"${parcel}"`, c: "com", parcel });
const all = (names: string[], last = ", "): Note => names.flatMap((n, i) => (i ? [com(i === names.length - 1 ? last : ", "), named(n)] : [named(n)]));

const KEYWORDS = new Set(["async", "await", "for", "if", "int", "null", "object", "or", "return", "static", "string", "this", "var"]), TYPES = new Set(["Ai", "Flow", "Func", "Item", "Look", "Person", "Step", "T"]);
/** A line of C# that is written by hand, in its pieces: the common methods. */
function pieces(line: string): CodePiece[] {
  const out: CodePiece[] = [];
  let i = 0;
  for (const m of line.matchAll(/\/\/.*$|"[^"]*"|[\p{L}_][\p{L}\p{N}_]*|\d+|=>|[^\p{L}\p{N}\s]/gu)) {
    const at = m.index, x = m[0], next = line[at + x.length], prev = line.slice(0, at).trimEnd().at(-1);
    if (at > i) out.push(sp(line.slice(i, at)));
    i = at + x.length;
    out.push(x.startsWith("//") ? com(x) : x[0] === '"' ? { s: x, c: "str" } : x === "you" ? you() : KEYWORDS.has(x) ? kw(x) : TYPES.has(x) && prev !== "." ? ty(x) : /^\d/.test(x) ? num(x) : !/^[\p{L}_]/u.test(x) ? pu(x)
      : next === "(" || next === "<" ? fn(x) : next === ":" ? arg(x) : id(x));
  }
  return out;
}

// ---- the scheme read as steps ----

const uniq = <T>(l: T[]) => [...new Set(l)];
function grouped<T, K>(l: Iterable<T>, by: (x: T) => K): Map<K, T[]> {
  const out = new Map<K, T[]>();
  for (const x of l) { const k = by(x), has = out.get(k); if (has) has.push(x); else out.set(k, [x]); }
  return out;
}
const byAi = (q: FlowSquare) => !["", "code", "each"].includes(q.who);

/** A scheme and what leads where in it. */
class Graph {
  private readonly by: Map<string, FlowSquare>;
  constructor(readonly s: FlowScheme) { this.by = new Map([...s.squares, ...(s.watchers ?? [])].map((q) => [q.id, q])); }
  at(id: string) { return this.by.get(id); }
  out(id: string) { return this.s.arrows.filter((a) => a.from === id); }
  /** What goes on from it, and what wakes it. */
  on(id: string) { return this.out(id).filter((a) => !a.back && !a.context); }
  into(id: string) { return this.s.arrows.filter((a) => a.to === id && !a.context); }
  /** Who makes what one who only looks on looks at. */
  seenBy(w: FlowSquare) { const of = this.s.parcels.find((p) => p.name === w.gives)?.content.review ?? w.watches; return this.s.squares.filter((q) => q.each?.all === of || this.out(q.id).some((a) => a.parcel === of)); }
}
/** Where an arrow leads past its full valve. */
const past = (a: FlowArrow) => (a.then ? [a.then, ...(a.thenAlso ?? [])] : []);

/** One piece of the work: who makes it, and all that stands around it until it goes on. gate: a program that sends it back itself; tools: programs that measure it; first: those who look at it, second: one who looks when
 *  the first is content; sum: the program that brings their answers together; beside: who looks too and returns nothing; persons: where the user decides on it, each time or only when the checks came to no end (stuck).
 *  returns: so many times it may go back to its maker; side: only a button of the user leads to it. */
interface Step { head: FlowSquare; name: string; gate?: FlowSquare; tools: FlowSquare[]; first: FlowSquare[]; second: FlowSquare[]; sum?: FlowSquare; beside: FlowSquare[]; persons: { q: FlowSquare; stuck: boolean }[]; returns?: number; side?: true }
const squaresOf = (s: Step) => [s.head, ...(s.gate ? [s.gate] : []), ...s.tools, ...s.first, ...s.second, ...s.beside, ...(s.sum ? [s.sum] : []), ...s.persons.map((p) => p.q)];
/** Whose answer sends it back or on. */
const judging = (s: Step) => (s.sum ? [s.sum] : s.second.length ? s.second : s.first);

/** The round of checks is found by its form alone: whoever looks at what the maker gave and sends it back there, or gives their answer to a program that does. What does not fit into a round is a step of its own. */
function stepsOf(g: Graph): Step[] {
  const taken = new Set<string>(), steps: Step[] = [];
  for (const head of g.s.squares) {
    if (taken.has(head.id)) continue;
    const take = (l: FlowSquare[]) => l.forEach((q) => taken.add(q.id)), free = (q?: FlowSquare): q is FlowSquare => !!q && !taken.has(q.id) && q.stage === head.stage;
    const st: Step = { head, name: "", tools: [], first: [], second: [], beside: [], persons: [] };
    take([head]);
    steps.push(st);
    if (!head.who) continue;
    const onward = (from: string[]) => uniq(from.flatMap((x) => g.on(x).map((a) => a.to))).map((x) => g.at(x)), fed = (q: FlowSquare, from: string[]) => g.into(q.id).every((a) => a.back || from.includes(a.from));
    const returns = (q: FlowSquare) => g.out(q.id).some((a) => a.back && a.to === head.id && a.rounds);
    const gate = onward([head.id]).find((q): q is FlowSquare => free(q) && !!q.gate && fed(q, [head.id]));
    if (gate) { st.gate = gate; take([gate]); }
    const base = [head.id, ...(gate ? [gate.id] : [])];
    const tools = onward(base).filter((q): q is FlowSquare => free(q) && q.who === "code" && !q.gate && !q.code?.join && fed(q, base) && g.out(q.id).length > 0 && g.out(q.id).every((a) => { const to = g.at(a.to); return !!to && byAi(to) && to.stage === head.stage; }));
    const before = [...base, ...tools.map((q) => q.id)], eyes = onward(before).filter((q): q is FlowSquare => free(q) && byAi(q) && fed(q, before));
    const sum = eyes.flatMap((q) => g.on(q.id).map((a) => g.at(a.to))).find((q): q is FlowSquare => free(q) && q.who === "code" && returns(q) && fed(q, eyes.map((e) => e.id)));
    if (sum) { st.sum = sum; st.first = eyes.filter((q) => g.out(q.id).every((a) => a.to === sum.id)); }
    else {
      st.first = eyes.filter(returns);
      if (st.first.length === 1) st.second = onward([st.first[0].id]).filter((q): q is FlowSquare => free(q) && byAi(q) && returns(q) && fed(q, [...before, st.first[0].id])).slice(0, 1);
      if (!st.first.length) { st.first = eyes.filter((q) => g.out(q.id).some((a) => a.back)); if (st.first.length) st.returns = 0; } // (they send it back to others, never to its maker)
    }
    const looks = [...st.first, ...st.second];
    if (looks.length) {
      st.tools = tools.filter((q) => g.on(q.id).some((a) => looks.some((x) => x.id === a.to)));
      st.beside = eyes.filter((q) => !looks.includes(q) && g.out(q.id).length > 0 && g.out(q.id).every((a) => g.at(a.to)?.who === ""));
    }
    take([...st.tools, ...looks, ...st.beside, ...(st.sum ? [st.sum] : [])]);
    const last = looks.length ? judging(st) : [gate ?? head], arrows = last.flatMap((q) => g.out(q.id)), ways = arrows.filter((a) => !a.back && !a.context).map((a) => a.to);
    const back = arrows.find((a) => a.back && a.to === head.id && a.rounds);
    if (back) st.returns = back.rounds! - 1;
    for (const x of uniq([...arrows.filter((a) => a.back).flatMap(past), ...ways, ...st.beside.flatMap((q) => g.on(q.id).map((a) => a.to))])) {
      const q = g.at(x);
      if (free(q) && !q.who) { take([q]); st.persons.push({ q, stuck: ways.some((w) => w !== x) }); }
    }
    st.persons.sort((a, b) => Number(b.stuck) - Number(a.stuck));
  }
  steps.forEach((s, i) => {
    const into = g.into(s.head.id);
    if (!i || i === steps.length - 1 || !into.length || !into.every((a) => a.button && g.at(a.from)?.who === "")) return;
    const later = new Set(steps.slice(i + 1).flatMap(squaresOf).map((q) => q.id));
    if (squaresOf(steps[i - 1]).some((q) => g.on(q.id).some((a) => later.has(a.to)))) s.side = true;
  });
  // who looks on stands at the step that makes what they look at
  for (const w of g.s.watchers ?? []) { const makers = g.seenBy(w); steps.find((s) => squaresOf(s).some((q) => makers.includes(q)))?.beside.push(w); }
  const names = new Set<string>();
  for (const s of steps) {
    const own = varName(s.head.who === "each" ? s.head.what : productOf(g, s) ?? s.head.what);
    let n = own;
    if (s.head.who) { for (let i = 2; names.has(n); i++) n = own + i; names.add(n); }
    s.name = n;
  }
  return steps;
}
/** What a step gives: the parcel that goes on from it and holds something, of several the one that goes to the most (a word to the user beside it goes to nobody else). */
function productOf(g: Graph, { head }: Step): string | undefined {
  if (head.each) return head.each.all;
  if (!head.who) return head.main ?? head.shows[0];
  const on = g.on(head.id).map((a) => a.parcel);
  const holds = on.filter((name) => Object.keys(g.s.parcels.find((p) => p.name === name)?.content ?? {}).length), times = (name: string) => holds.filter((x) => x === name).length + g.s.squares.filter((q) => shownTo(q).includes(name)).length;
  return holds.reduce<string | undefined>((a, b) => (a !== undefined && times(a) >= times(b) ? a : b), undefined) ?? on[0];
}
/** The parcels a square is shown: named to it, or given to its program. */
const shownTo = (q: FlowSquare): string[] => (!q.who ? [q.main ?? q.shows[0]] : [...q.shows, ...[...(q.code?.tool?.files ?? []), ...(q.code?.argv ?? [])].flatMap((f) => [...f.matchAll(/\{files?:([^:}]+)/g)].map((m) => m[1]))]);
/** What the maker of a step works from: the steps the work comes from, the input at the beginning. */
const sourcesOf = (g: Graph, order: Step[], s: Step): (Step | "start")[] =>
  uniq(g.into(s.head.id).filter((a) => !a.back).map((a) => (a.from === "start" ? "start" as const : order.find((x) => squaresOf(x).some((q) => q.id === a.from))))).filter((x): x is Step | "start" => !!x && x !== s && (x === "start" || (!x.side && !!x.head.who)));

// ---- the text ----

const FAMILY: Record<MemberKind, string> = { claude: "Claude", codex: "Gpt", gemini: "Gemini", grok: "Grok" };
/** So wide the code of one line is at most when several programs are to stand in it; the remarks begin no further to the right than that; those of the AIs. */
const ROW = 128, NOTES = 96, AI_NOTES = 84;
const TIMES = ["never", "once", "twice"], times = (n: number) => TIMES[n] ?? `${n} times`;

export function flowCode(scheme: FlowScheme): CodeText {
  const g = new Graph(scheme), steps = stepsOf(g), main: CodeLine[] = [], staged: CodeLine[] = [], common: CodeLine[] = [], used = new Set<string>(); // (used: the common methods the text calls)
  let into = main, each: string | undefined;
  const line = (p: CodePiece[] = [], more: Partial<CodeLine> = {}): CodeLine => { const l: CodeLine = { p, squares: [], arrows: [], ...(each ? { each } : {}), ...more }; into.push(l); return l; };
  const heading = (text: string, tab = 0) => line([...(tab ? [pad(tab)] : []), { s: text, c: "sec" }]);
  const anchor = (square: string, inside = each) => `sq:${inside ? `${inside}/` : ""}${square}`;

  // those of one name that differ in nothing but the stage they live in are one line
  const everybody = [...scheme.ais, ...scheme.squares.flatMap((q) => q.each?.scheme.ais ?? [])], vars = new Map<FlowAi, string>();
  const kinds = [...grouped(everybody, (a) => JSON.stringify([a.name, a.kind, a.model, a.effort, a.tier, a.memory, a.copies, a.allow, a.bare])).values()];
  for (const l of kinds) { let n = varName(l[0].name); for (let i = 1, own = n; [...vars.values()].includes(n); i++) n = own + (i === 1 && l[0].home ? typeName(l[0].home) : i + 1); for (const a of l) vars.set(a, n); }
  /** Whom a name means: inside of a "for each" first the one who lives there. */
  const aiOf = (name: string, stage?: string) => scheme.squares.find((q) => each && q.id === each)?.each?.scheme.ais.find((a) => a.name === name) ?? [...stagesAround(scheme, stage), undefined].map((home) => everybody.find((a) => a.name === name && a.home === home)).find((a) => !!a) ?? everybody.find((a) => a.name === name);
  const who = (q: FlowSquare): CodePiece[] => (q.expert ? [ty("Expert"), pu("("), str(q.expert, { sq: q.id }), pu(")")]
    : joined((q.team ?? [q.who]).map((name) => { const a = aiOf(name, q.stage), v = a ? vars.get(a)! : varName(name); return [{ s: v, c: a?.kind ?? "id", sq: q.id, to: `ai:${v}` }]; }), " + "));
  const whom = (q: FlowSquare) => (q.team ? [pu("("), ...who(q), pu(")")] : who(q));
  /** (leo + eve).Judge("check the facts") */
  const judge = (q: FlowSquare): CodePiece[] => { used.add("Judge"); return [...whom(q), pu("."), fn("Judge", { sq: q.id }), pu("("), str(q.what, { sq: q.id }), pu(")")]; };
  /** tools.Run("npm test", "runs the tests"); gives, from: of one that makes the work itself. */
  const program = (q: FlowSquare, gives?: CodePiece, from: CodePiece[] = []): CodePiece[] => {
    const own = { sq: q.id }, c = q.code, open = [...(gives ? [pu("<"), gives, pu(">(")] : [pu("(")]), ...from], call = (box: string, name: string, words: CodePiece[]) => [tool(box, own), pu("."), of("fn")(name, own), ...open, ...words, pu(")")];
    return c?.tool ? call("tools", typeName(c.tool.name), [str(q.what, own)]) : c?.argv ? call("tools", "Run", [str(c.argv.join(" ")), pu(", "), str(q.what, own)]) : call("code", c?.join ? "Join" : "Run", [str(q.what, own)]);
  };

  const inner = scheme.squares.flatMap((q) => (q.each ? stepsOf(new Graph(q.each.scheme)) : [])), rounds = [...steps, ...inner].filter((s) => s.first.length);
  const usual = [...grouped(rounds.map((s) => s.returns ?? 2), (n) => n)].sort((a, b) => b[1].length - a[1].length)[0]?.[0] ?? 2;
  /** So many returns go without saying, for it stands with the method; where the round is not repeated it is said in its place. */
  const silent = rounds.length > 1 ? usual : -1;

  /** Steps one after another, from this column on. order: all of the scheme, so that "next" is known over the border of a stage; whole: they are all that the method does; gives: whose result it returns, the last one's if not said. */
  const tell = (g: Graph, order: Step[], mine: Step[], tab: number, whole: boolean, gives?: Step) => {
    const place = (square: string): CodePiece[] => {
      const q = g.at(square), to = anchor(square), s = order.find((x) => x.head.id === square);
      if (!q) return [ty("End")];
      return !q.who ? [you(), pu("."), of("fn")(typeName(q.what), { to })] : s ? [id(s.name, { to })] : q.who === "code" ? program(q) : judge(q);
    };
    for (const s of mine) {
      const { head } = s, i = order.indexOf(s), next = order.slice(i + 1).find((x) => !x.side), after = order[i + 1], isNext = (to: string) => to === (next?.head.id ?? "end") || (!!after?.side && to === after.head.id);
      const told = new Set<string>(), rows: { l: CodeLine; notes: Note[] }[] = [], inside = new Set(squaresOf(s).map((q) => q.id));
      const row = (p: CodePiece[], squares: FlowSquare[], arrows: FlowArrow[], notes: Note[] = [], more: Partial<CodeLine> = {}) => {
        for (const a of arrows) told.add(a.id);
        rows.push({ l: line(p, { squares: squares.map((q) => q.id), arrows: arrows.map((a) => a.id), ...more }), notes });
      };
      const ways = (q: FlowSquare) => g.out(q.id).filter((a) => !told.has(a.id)), beside = (q: FlowSquare) => g.s.arrows.filter((a) => a.context && a.to === q.id && !told.has(a.id)), begins = (q: FlowSquare) => g.s.arrows.filter((a) => a.from === "start" && a.to === q.id && !a.context);
      const sees = (q: FlowSquare): Note[] => { const l = uniq(beside(q).map((a) => a.parcel)); return [...(l.length ? [[com("sees "), ...all(l, " and "), com(" too")]] : []), ...(q.sees ? [[com("sees only what it is handed")]] : [])]; };
      const last = s === mine.at(-1) && (!gives?.head.who || s === gives), made = productOf(g, s), type = ty(typeName(made ?? head.what), made ? { parcel: made } : {});
      let col = tab;
      if (s.side) {
        line([pad(tab), kw("if"), pu(" ("), you(), pu("."), of("fn")("Pressed"), pu("("), ...joined(uniq(g.into(head.id).map((a) => a.button ?? a.parcel)).map((b) => [str(b)])), pu("))")]);
        col += 4;
      }
      const dot = col + 4, begin: CodePiece[] = [pad(col), ...(whole ? [] : last && !s.side ? [kw("return"), sp(" ")] : head.who ? [...(s.side ? [] : [kw("var"), sp(" ")]), id(s.name), pu(" = ")] : [])];

      /** A way that leads neither back to the maker nor on: said on a line of its own. */
      const jump = (a: FlowArrow, verb: "When" | "Or") => {
        used.add(verb);
        const p = [pad(dot), pu("."), fn(verb), pu("("), str(verb === "Or" ? a.button ?? a.parcel : a.parcel), pu(", "), arg(a.back ? "back:" : "go:"), sp(" "), ...place(a.to)], over = past(a);
        if (a.rounds) p.push(pu(", "), arg("atMost:"), sp(" "), num(String(a.rounds - 1)), pu(", "), arg("otherwise:"), sp(" "), ...(g.at(over[0])?.who === "" && inside.has(over[0]) ? [you(over[0])] : joined(over.map(place), " + ")));
        row([...p, pu(")")], [], [a], a.context ? [[com("only brought along")]] : [], { of: a.from });
      };
      /** Where the work goes when it was returned often enough. */
      const then = (a: FlowArrow): string => {
        const [to] = past(a), q = g.at(to);
        return !q || (isNext(to) && q.who) ? "it goes on as it is" : !q.who ? (inside.has(to) ? "to you" : `to you, "${q.what}"`) : inside.has(to) ? "to the judges all the same" : `to "${q.what}"`;
      };
      /** "Faults" back, "Clean" next */
      const answers = (q: FlowSquare): { arrows: FlowArrow[]; notes: Note[] } => {
        const way = (a: FlowArrow) => (a.back ? (a.to === head.id ? " back" : undefined) : a.context ? undefined : a.to === s.sum?.id ? "" : s.second.some((x) => x.id === a.to) ? " next" : inside.has(a.to) && !g.at(a.to)!.who ? " to you" : isNext(a.to) ? " next" : undefined);
        const arrows = ways(q).filter((a) => way(a) !== undefined), notes: Note[] = [], back = arrows.find((a) => a.back && a.rounds);
        if (arrows.length) notes.push([...grouped(arrows, way)].flatMap(([w, l], n) => [...(n ? [com(", ")] : []), ...all(uniq(l.map((a) => a.parcel)), w ? " and " : ", "), ...(w ? [com(w)] : [])]));
        if (back && back.rounds! - 1 !== s.returns) notes.push([com(`returns it ${times(back.rounds! - 1)} at most`)]);
        if (back && !past(back).some((x) => s.persons.some((p) => p.q.id === x) || s.second.some((y) => y.id === x))) notes.push([com(`after ${back.rounds! - 1} ${back.rounds === 2 ? "return" : "returns"} ${then(back)}`)]);
        return { arrows, notes };
      };
      const person = (q: FlowSquare, stuck: boolean, lead: CodePiece[], came: FlowArrow[]) => {
        // (where the user decides twice, what goes on from the first place goes past the second one: that is said in full)
        const l = ways(q), yes = q === s.persons.at(-1)?.q || q === head ? l.filter((a) => !a.back && !a.context && isNext(a.to)) : [], no = q === head ? [] : l.filter((a) => a.back && a.to === head.id);
        const verb = stuck ? "Otherwise" : yes.some((a) => g.s.parcels.find((p) => p.name === a.parcel)?.content.pick) ? "Pick" : "Accept";
        used.add(verb).add("Accept");
        const buttons = (key: string, l: FlowArrow[]) => (l.length ? [pu(", "), arg(key), sp(" "), ...l.flatMap((a, n) => [...(n ? [sp(" "), kw("or"), sp(" ")] : []), str(a.button ?? a.parcel, { sq: q.id })])] : []);
        const notes: Note[] = [...sees(q), ...(q.wait ? [[com(`after ${lasted(q.wait.ms)} without an answer `), named(q.wait.then), com(" goes by itself")]] : [])];
        row([...lead, pu("."), fn(verb, { sq: q.id }), pu("("), arg("by:"), sp(" "), you(q.id), pu(", "), str(q.what, { sq: q.id }), ...buttons("yes:", yes), ...buttons("no:", no), pu(")")], [q], [...yes, ...no, ...came, ...beside(q)], notes, { human: true, anchor: anchor(q.id) });
        for (const a of ways(q)) jump(a, "Or");
      };

      // ---- who makes it
      if (!head.who) person(head, false, [...begin, kw("await"), sp(" "), id(made ? varName(made) : varName(g.s.input))], begins(head));
      else if (head.each) {
        const e = head.each, own = new Graph(e.scheme), its = stepsOf(own);
        used.add("ForEach");
        row([...begin, kw("await"), sp(" "), fn("ForEach", { sq: head.id }), pu("("), id(varName(e.of)), pu(", "), arg("atOnce:"), sp(" "), num(String(e.atOnce)), pu(", "), kw("async"), sp(" "), id(varName(e.item)), pu(" =>")], [head], [...ways(head).filter((a) => isNext(a.to) && a.parcel === e.all), ...begins(head), ...beside(head)], sees(head), { anchor: anchor(head.id) });
        line([pad(col), pu("{")]);
        each = head.id;
        tell(own, its, its, col + 4, false);
        each = undefined;
        line([pad(col), pu("})")]);
      } else {
        const from = sourcesOf(g, order, s).map((x) => [x === "start" ? id(varName(g.s.input)) : id(x.name, { to: anchor(x.head.id) })]), src = from.length ? [...(from.length > 1 ? [pu("["), ...joined(from), pu("]")] : from[0]), pu(", ")] : [];
        const p = [...begin, kw("await"), sp(" ")], on = ways(head).filter((a) => !a.back && !a.context && (inside.has(a.to) || isNext(a.to))), more = uniq(on.map((a) => a.parcel)).filter((x) => x !== made);
        if (byAi(head)) {
          used.add("Make");
          p.push(...whom(head), pu("."), fn("Make", { sq: head.id }), pu("<"), type, pu(">("), ...src, str(head.what, { sq: head.id }), ...(head.microskills?.length ? [pu(", "), arg("skill:"), sp(" "), ...joined(head.microskills.map((x) => [str(x)]), " + ")] : []), pu(")"));
        } else p.push(...program(head, type, src));
        row(p, [head], [...on, ...begins(head), ...beside(head)], [...sees(head), ...(more.length ? [[com("gives "), ...all(more, " and "), com(" too")]] : [])], { anchor: anchor(head.id) });
      }
      if (head.who) for (const a of ways(head)) jump(a, "When");

      // ---- a program that sends it back itself
      if (s.gate) {
        used.add("Gate");
        const back = ways(s.gate).find((a) => a.back && a.to === head.id), on = ways(s.gate).filter((a) => !a.back && !a.context && (inside.has(a.to) || isNext(a.to))), gets = on.map((a) => a.to), over = back ? past(back) : [];
        const both = s.tools.length > 0 && s.first.some((q) => gets.includes(q.id)), lost = [...s.tools, ...(s.tools.length ? [] : s.first)].filter((q) => !gets.includes(q.id));
        const notes: Note[] = [[...(back ? [named(back.parcel), com(" back, ")] : []), ...all(uniq(on.map((a) => a.parcel)), " and "), com(` next${both ? ", to the programs and the judges" : ""}`)]];
        if (lost.length) notes.push([com(`not to ${lost.map((q) => `"${q.what}"`).join(", ")}`)]);
        if (back && !(over.length === gets.length && over.every((x) => gets.includes(x)))) notes.push([com(`after ${times(back.rounds! - 1)} ${then(back)}`)]);
        row([pad(dot), pu("."), fn("Gate", { sq: s.gate.id }), pu("("), ...program(s.gate), ...(back?.rounds && back.rounds - 1 !== silent ? [pu(", "), arg("returns:"), sp(" "), num(String(back.rounds - 1))] : []), pu(")")], [s.gate], [...(back ? [back] : []), ...on], notes, { anchor: anchor(s.gate.id) });
      }

      // ---- the round of checks
      if (s.first.length) {
        const twice = s.second.length > 0, method = twice ? "CheckedInTurn" : "Checked", lead = [pad(dot), pu("."), fn(method), pu("(")], from = wide(lead);
        used.add(method);
        const groups: { key: string; items: FlowSquare[]; programs?: true }[] = [...(s.tools.length ? [{ key: "measure:", items: s.tools, programs: true as const }] : []), { key: twice ? "first:" : "judges:", items: s.first }, ...(twice ? [{ key: "then:", items: s.second }] : [])];
        const keys = Math.max(...groups.map((x) => x.key.length)), says = s.returns !== undefined && s.returns !== silent, short = says && groups.length === 1 && s.first.length === 1 && !s.sum, count = [arg("returns:"), sp(" "), num(String(s.returns))];
        let left = groups.length + Number(!!s.sum) + Number(says && !short), first = true;
        const open = () => { const p = first ? [...lead] : [pad(from)]; first = false; return p; };
        for (const { key, items, programs } of groups) {
          const end = --left ? "," : ")", list = !twice || programs, name = [arg(key), pad(keys - key.length + 1)], close = (n: number) => (n < items.length - 1 ? [pu(",")] : short ? [pu("], "), ...count, pu(")")] : [pu(`${list ? "]" : ""}${end}`)]);
          if (programs) {
            const parts = items.map((q) => program(q)), goes = (q: FlowSquare) => ways(q).filter((a) => inside.has(a.to));
            const lack = (q: FlowSquare): Note[] => { const no = s.first.filter((x) => !g.on(q.id).some((a) => a.to === x.id)); return no.length ? [[com(`not seen by ${no.map((x) => (x.team ?? [x.who]).join(" + ")).join(", ")}`)]] : []; };
            if (from + keys + 3 + parts.reduce((n, x) => n + wide(x) + 2, 0) <= ROW) row([...open(), ...name, pu("["), ...joined(parts), ...close(items.length - 1)], items, items.flatMap(goes), items.flatMap(lack));
            else items.forEach((q, n) => row([...open(), ...(n ? [pad(keys + 2)] : [...name, pu("[")]), ...parts[n], ...close(n)], [q], goes(q), lack(q)));
          } else items.forEach((q, n) => { const { arrows, notes } = answers(q); row([...open(), ...(n ? [pad(keys + 2)] : [...name, ...(list ? [pu("[")] : [])]), ...judge(q), ...close(n)], [q], [...arrows, ...beside(q)], [...notes, ...sees(q)], { anchor: anchor(q.id) }); });
        }
        if (s.sum) { const { arrows, notes } = answers(s.sum); row([...open(), arg("sum:"), pad(keys - 3), ...program(s.sum), pu(--left ? "," : ")")], [s.sum], arrows, notes, { anchor: anchor(s.sum.id) }); }
        if (says && !short) row([...open(), ...count, pu(")")], [], []);
      }
      for (const q of [...(s.gate ? [s.gate] : []), ...s.tools, ...s.first, ...s.second, ...(s.sum ? [s.sum] : [])]) for (const a of ways(q)) jump(a, "When");
      for (const q of s.beside) {
        used.add("Also");
        const l = ways(q).filter((a) => inside.has(a.to));
        row([pad(dot), pu("."), fn("Also"), pu("("), ...judge(q), pu(")")], [q], [...l, ...beside(q)], [...(l.length ? [[...all(uniq(l.map((a) => a.parcel)), " and "), com(" to you")]] : []), ...(q.watches ? [[com("looks on, holds nobody: flags for you")]] : []), ...sees(q)], { anchor: anchor(q.id) });
        for (const a of ways(q)) jump(a, "When");
      }
      for (const { q, stuck } of s.persons) person(q, stuck, [pad(dot)], []);

      into.at(-1)!.p.push(pu(";"));
      const noted = rows.filter((x) => x.notes.length), at = Math.min(NOTES, Math.max(0, ...noted.map((x) => wide(x.l.p))) + 3);
      for (const { l, notes } of noted) { l.note = [com("// "), ...notes.flatMap((x, n) => (n ? [com("; "), ...x] : x))]; l.gap = Math.max(2, at - wide(l.p)); }
      if (s !== mine.at(-1) && (rows.length > 1 || (after && !after.side && squaresOf(after).length > 1))) line();
    }
    const end = mine.at(-1);
    if (end?.side || (gives?.head.who && gives !== end)) { line(); line([pad(tab), kw("return"), sp(" "), id((gives?.head.who ? gives : [...mine].reverse().find((x) => !x.side))?.name ?? end!.name), pu(";")]); }
  };

  // ---- the class
  const main_ = [...steps].reverse().find((s) => !s.side), goal = typeName(scheme.result?.main ?? scheme.arrows.filter((a) => a.to === "end").map((a) => g.at(a.from)).find((q) => q && !q.who && q.main)?.main ?? (main_ && productOf(g, main_)) ?? scheme.input);
  const input = [ty(typeName(scheme.input), { parcel: scheme.input }), sp(" "), id(varName(scheme.input), { parcel: scheme.input })];
  line([kw("public"), sp(" "), kw("class"), sp(" "), ty(typeName(scheme.block)), pu(" : "), ty("Workflow"), pu("<"), ty(typeName(scheme.input)), pu(", "), ty(goal), pu(">")]);
  line([pu("{")]);
  if (kinds.length) {
    heading("who works", 4);
    const longest = Math.max(...kinds.map((l) => vars.get(l[0])!.length)), rows = kinds.map((ais) => {
      const [a] = ais, v = vars.get(a)!, c = a.kind, say = (key: string, words: CodePiece[]) => [pu(", "), arg(key), sp(" "), ...words], homes = uniq(ais.flatMap((x) => (x.home ? [x.home] : [])));
      const l = line([pad(4), ty("Ai"), sp(" "), { s: v, c }, pad(longest - v.length), pu(" = "), { s: FAMILY[c], c }, pu("("), str(a.name), ...(a.effort ? say("effort:", [id(a.effort === "xhigh" ? "XHigh" : typeName(a.effort))]) : []), ...(a.tier ? say("tier:", [id(typeName(a.tier))]) : []),
        ...(a.copies ? say("copies:", [num(String(a.copies))]) : []), ...(a.memory ? say("memory:", [id(a.memory === "call" ? "PerCall" : "PerItem")]) : []), ...(a.allow?.length ? say("can:", joined(a.allow.map((x) => [/^\w+$/.test(x) ? ty(typeName(x)) : str(x)]), " | ")) : []), pu(");")], { anchor: `ai:${v}`, ais });
      if (homes.length) l.note = [com(homes.length > 3 ? `// another one at every one of ${homes.length} stages` : homes.length > 1 ? `// another one at each: ${homes.join(", ")}` : `// at ${homes[0]}`)];
      return l;
    }), at = Math.min(AI_NOTES, Math.max(...rows.map((l) => wide(l.p))) + 3);
    for (const l of rows) if (l.note) l.gap = Math.max(2, at - wide(l.p));
    line();
  }
  heading("what happens", 4);
  line([pad(4), kw("public"), sp(" "), kw("override"), sp(" "), kw("async"), sp(" "), ty("Flow"), pu("<"), ty(goal), pu("> "), of("fn")("Run"), pu("("), ...input, pu(")")], { run: true });
  line([pad(4), pu("{")]);
  const stages = [...grouped(steps, (s) => s.head.stage)].map(([name, its]) => {
    // of what is made there, what the stages after it work with the most, else the last
    const after = steps.filter((s) => !its.includes(s) && steps.indexOf(s) > steps.indexOf(its[0])).flatMap(squaresOf), used = (s: Step) => { const what = productOf(g, s); return what ? after.filter((q) => shownTo(q).includes(what)).length : 0; };
    const gives = its.filter((s) => !s.side).reduceRight<Step | undefined>((a, b) => (a && used(a) >= used(b) ? a : b), undefined) ?? its[0], parcel = productOf(g, gives);
    return { stage: name ?? "", its, gives, var: gives.head.who ? gives.name : varName(parcel ?? gives.head.what), type: typeName(parcel ?? gives.head.what), parcel };
  });
  if (stages.length < 2 || !stages.every((x) => x.stage)) tell(g, steps, steps, 8, false);
  else {
    // what each stage works from: the results of those above that its makers are shown, or that come to them
    const needs = stages.map((x, i) => {
      const shown = new Set(x.its.flatMap(({ head }) => shownTo(head)));
      const from = new Set(x.its.filter((s) => s.head.who).flatMap((s) => sourcesOf(g, steps, s))), l = stages.slice(0, i).filter((y) => (y.parcel && shown.has(y.parcel)) || y.its.some((s) => from.has(s) && s.name === y.var));
      return l.filter((y, n) => l.findIndex((z) => z.var === y.var) === n);
    });
    const longest = Math.max(...stages.slice(0, -1).map((x) => x.var.length));
    stages.forEach((x, i) => {
      const last = i === stages.length - 1, args = needs[i].length ? needs[i].map((y) => [id(y.var, { to: `var:${y.var}` })]) : [[id(varName(scheme.input), { parcel: scheme.input })]];
      if (last) line();
      line([pad(8), ...(last ? [kw("return")] : [kw("var"), sp(" "), id(x.var), pad(longest - x.var.length), pu(" =")]), sp(" "), kw("await"), sp(" "), of("fn")(typeName(x.stage), { to: `st:${x.stage}` }), pu("("), ...joined(args), pu(");")], { squares: x.its.flatMap((s) => squaresOf(s).map((q) => q.id)), stage: x.stage, ...(last ? {} : { anchor: `var:${x.var}` }) });
    });
    into = staged;
    stages.forEach((x, i) => {
      const up = stagesAround(scheme, x.stage).slice(1).reverse(), one = x.its.length === 1, params = needs[i].length ? needs[i].map((y) => [ty(y.type), sp(" "), id(y.var, { to: `var:${y.var}` })]) : [input];
      if (i) { line(); line(); }
      heading([...up, x.stage].join(": "));
      line([kw("async"), sp(" "), ty("Flow"), pu("<"), ty(x.type), pu("> "), of("fn")(typeName(x.stage)), pu("("), ...joined(params), pu(one ? ") =>" : ")")], { anchor: `st:${x.stage}` });
      if (!one) line([pu("{")]);
      tell(g, steps, x.its, 4, one, x.gives);
      if (!one) line([pu("}")]);
    });
    into = main;
  }
  line([pad(4), pu("}")]);
  line([pu("}")]);

  // ---- the common methods the text calls
  into = common;
  const squares = [...scheme.squares, ...scheme.squares.flatMap((q) => q.each?.scheme.squares ?? [])], arrows = [...scheme.arrows, ...scheme.squares.flatMap((q) => q.each?.scheme.arrows ?? [])], teams = squares.filter((q) => q.team), says = uniq(teams.map((q) => q.says ?? 20));
  const written = methods({ returns: usual, tools: rounds.some((s) => s.tools.length), sums: rounds.some((s) => s.sum), asks: rounds.some((s) => judging(s).some((q) => uniq(arrows.filter((a) => a.from === q.id && !a.back).map((a) => a.parcel)).length > 1)),
    goes: arrows.some((a) => !a.back && !a.context && squares.some((q) => q.id === a.from && !q.who)) && steps.some((s) => s.persons.length > 1), team: teams.length > 0, blind: teams.some((q) => q.blind), messages: says.length === 1 ? says[0] : undefined });
  for (const m of written.filter((x) => used.has(x.name))) {
    if (common.length) { line(); line(); }
    heading(m.about);
    m.code.forEach((x, i) => line(pieces(x), i ? {} : { anchor: `fn:${m.name}` }));
  }

  const tabs: CodeTab[] = [{ id: "main", lines: main }, ...(staged.length ? [{ id: "stages" as const, lines: staged }] : []), ...(common.length ? [{ id: "common" as const, lines: common }] : [])], anchors: CodeText["anchors"] = new Map();
  for (const x of tabs) x.lines.forEach((l, i) => { if (l.anchor && !anchors.has(l.anchor)) anchors.set(l.anchor, { tab: x.id, line: i }); });
  // (a click is promised only where it leads somewhere else)
  for (const x of tabs) x.lines.forEach((l, i) => { for (const p of [...l.p, ...(l.note ?? [])]) { const at = p.to && anchors.get(p.to); if (p.to && (!at || (at.tab === x.id && at.line === i))) delete p.to; } });
  return { tabs, anchors };
}

/** What every scheme is told with, each as Focus does it (plugins/workflow/WORKFLOW.md: "How a run goes", "The case", "Together", "For each"). */
function methods(o: { returns: number; tools: boolean; sums: boolean; asks: boolean; goes: boolean; team: boolean; blind: boolean; messages?: number }): { name: string; about: string; code: string[] }[] {
  const say = (code: string, note: string) => `${code.padEnd(74)}// ${note}`, facts = o.tools ? ", facts" : "";
  const ends = [say("        if (remarks.None)    return made;", "nobody has a remark: on"), ...(o.asks ? [say("        if (remarks.AskYou)  return made.With(remarks);", "a judge calls the user")] : []), say("        if (back == returns) return made.With(remarks);", `returned ${times(o.returns)} already: on, with the remarks`)];
  return [
    { name: "Checked", about: `the common round: made, ${o.tools ? "measured, " : ""}judged, returned`, code: [
      `static async Flow<T> Checked<T>(this Flow<T> work, Look[] judges, ${o.tools ? "Look[] measure = null, " : ""}${o.sums ? "Look sum = null, " : ""}int returns = ${o.returns})`,
      "{",
      "    var made = await work;",
      "    for (int back = 0; ; back++)",
      "    {",
      ...(o.tools ? [say("        var facts   = await All(measure ?? [], look => look(made));", "programs measure at the same time; they have no opinion")] : []),
      say(`        var remarks = await All(judges, look => look(made${facts}));`, "the judges look at the same time, nobody waits for another"),
      ...(o.sums ? [say("        if (sum != null) remarks = await sum(remarks);", "a program brings their answers together, no AI")] : []),
      "",
      ...ends,
      "",
      say("        made = await made.Author.Fix(remarks);", "to its author, all remarks in one list"),
      "    }",
      "}",
    ] },
    { name: "CheckedInTurn", about: "the common round where one judge looks after the other", code: [
      `static async Flow<T> CheckedInTurn<T>(this Flow<T> work, Look first, Look then, ${o.tools ? "Look[] measure = null, " : ""}int returns = ${o.returns})`,
      "{",
      "    var made = await work;",
      say("    for (int back = 0; ; back++)", "the round of the second"),
      "    {",
      say("        for (int inner = 0; ; inner++)", "and in it, each time anew, the round of the first"),
      "        {",
      ...(o.tools ? [say("            var facts  = await All(measure ?? [], look => look(made));", "programs measure at the same time")] : []),
      `            var forgot = await first(made${facts});`,
      say("            if (forgot.None || inner == returns) break;", "nothing found, or returned often enough: to the second"),
      "            made = await made.Author.Fix(forgot);",
      "        }",
      "        var remarks = await then(made);",
      ...ends,
      say("        made = await made.Author.Fix(remarks);", "to its author, and through the first again"),
      "    }",
      "}",
    ] },
    { name: "Gate", about: "a program that sends the work back itself: a fact, not an opinion", code: [
      `static async Flow<T> Gate<T>(this Flow<T> work, Look program, int returns = ${o.returns})`,
      "{",
      "    var made = await work;",
      "    for (int back = 0; ; back++)",
      "    {",
      "        var broken = await program(made);",
      say("        if (broken.None || back == returns) return made.With(broken);", "returned often enough: whoever looks next decides"),
      say("        made = await made.Author.Fix(broken);", "straight to its author, no AI is asked"),
      "    }",
      "}",
    ] },
    { name: "Judge", about: "one who checks looks at the work", code: [
      `static Look Judge(this Ai[] who, string what) => async (made${facts}) =>`,
      "{",
      ...(o.team ? [
        `    if (who.Length == 1) return await who[0].Look(what, made${facts});`,
        "",
        say(`    var first = await All(who, ai => ai.Look(what, made${facts}));`, o.blind ? "each alone first, the words of the others unseen" : "each looks at all of it, nobody has a share"),
        say(`    return await who.Agree(first${o.messages ? `, messages: ${o.messages}` : ""});`, "then they talk it over in a chat of their own and give one answer"),
      ] : [say(`    return await who[0].Look(what, made${facts});`, "remarks one by one, each with its place, or none")]),
      "};",
    ] },
    { name: "Also", about: "one more look beside the check: it returns nothing, its words lie before you", code: [
      "static async Flow<T> Also<T>(this Flow<T> work, Look look) =>",
      say("    (await work).With(await look(work.Made));", "at the same time as the judges"),
    ] },
    { name: "Accept", about: "the user decides", code: [
      "static async Flow<T> Accept<T>(this Flow<T> work, Person by, string what, string yes, string no = null)",
      "{",
      "    var made   = await work;",
      say("    var answer = await by.Answer(what, made);", "waits for your button"),
      say("    if (answer == yes) return made;", "on, to the next line"),
      "",
      say("    work = made.Author.Again(answer.Words);", "to its author with your words, and through the same checks;"),
      say("    return await work.Accept(by, what, yes, no);", "the returns are counted anew"),
      "}",
    ] },
    { name: "Pick", about: "the user picks from what was made", code: [
      "static async Flow<T> Pick<T>(this Flow<T> work, Person by, string what, string yes, string no = null) =>",
      say("    (await work.Accept(by, what, yes, no)).Picked;", "the same, but only what is marked goes on"),
    ] },
    { name: "Otherwise", about: "to the user only when the check came to no end", code: [
      `static async Flow<T> Otherwise<T>(this Flow<T> work, Person by, string what, string yes${o.goes ? " = null" : ""}, string no = null)`,
      "{",
      "    var made = await work;",
      say("    if (made.Remarks.None) return made;", "nothing is open: you are not asked"),
      "    return await work.Accept(by, what, yes, no);",
      "}",
    ] },
    { name: "Or", about: "one more button at the same place", code: [
      `static async Flow<T> Or<T>(this Flow<T> work, string button, Step back${o.goes ? " = null, Step go = null" : ""}) =>`,
      say(`    you.Pressed(button) ? await ${o.goes ? "(back ?? go)" : "back"}.Again(you.Words) : await work;`, "the work goes there, and from there down again"),
    ] },
    { name: "When", about: "an answer that leads neither back to the author nor on", code: [
      "static async Flow<T> When<T>(this Flow<T> work, string answer, Step back = null, Step go = null, int atMost = int.MaxValue, Step otherwise = null)",
      "{",
      "    var made = await work, to = back ?? go;",
      "    if (made.Answer != answer) return made;",
      say("    if (to.Times >= atMost)    return await otherwise.Again(made);", "it was sent there so many times already"),
      say("    return await to.Again(made.Remarks);", "to the one whose work it is, and from there down again"),
      "}",
    ] },
    { name: "Make", about: "an AI does the work", code: [
      "static async Flow<T> Make<T>(this Ai ai, object from, string what, string skill = null)",
      "{",
      say("    var call = await ai.Call(from, what, skill);", "gets what came, and with it the task, your words, the open remarks"),
      say("    return await call.Give<T>();", "gives one parcel; one of the wrong form is not taken, it gives again"),
      "}",
    ] },
    { name: "ForEach", about: "the same for every thing of a list", code: [
      "static async Flow<T[]> ForEach<T>(Item[] list, int atOnce, Func<Item, Flow<T>> work) =>",
      say("    await All(list, work, atOnce);", "so many side by side; each has returns of its own, the results in order"),
    ] },
  ];
}

// ---- how a run stands, beside the lines ----

/** now: at work, wait: it waits for the user, stuck: it stands, soon: it waits its turn, off: the run ended there; ok: done, old: done for an earlier version of the work. since: at it from then on; tip: more of it. */
export interface CodeMark { k: "now" | "wait" | "stuck" | "soon" | "off" | "ok" | "old"; text: string; since?: number; tip?: string }
/** One thing of a "for each"; at: the lines inside tell of this one. */
export interface CodeThing { key: string; cls: string; at: boolean; tip: string }
/** pics: what the user chooses from here, of this parcel; on: chosen. */
export interface CodeState { mark?: CodeMark; pics?: { given: FlowGiven; files: { f: FlowFile; on: boolean }[] }; things?: CodeThing[] }
/** What the frame knows beside the run: which thing of a "for each" is looked at, all of them; whether an AI at this call asks the user something. */
export interface CodeEyes { thing(q: FlowSquare): FlowSub | undefined; things(q: FlowSquare): CodeThing[]; asks(q: FlowSquare, c: FlowCall, inside?: { q: FlowSquare; sub: FlowSub }): boolean }
const PICS = 7;

/** A stretch of time. */
export function lasted(ms: number): string {
  const s = Math.max(0, Math.round(ms / 1000)), m = Math.round(s / 60);
  return s < 60 ? `${s} s` : s < 600 && s % 60 ? `${Math.floor(s / 60)} min ${s % 60} s` : m < 60 ? `${m} min` : `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ""}`;
}

/** How each line of these stands. */
export function codeStates(lines: CodeLine[], s: FlowScheme, r: FlowRun | undefined, eyes: CodeEyes): CodeState[] {
  if (!r) return lines.map(() => ({}));
  const outer = marksOf(s, r, r, eyes), inner = new Map<string, ReturnType<typeof marksOf> | undefined>();
  const at = (each?: string) => {
    if (!each) return outer;
    if (!inner.has(each)) { const q = s.squares.find((x) => x.id === each), sub = q && eyes.thing(q); inner.set(each, q?.each && sub?.run ? marksOf(q.each.scheme, sub.run, r, eyes, { q, sub }) : undefined); }
    return inner.get(each);
  };
  return lines.map((l) => {
    if (l.run) { const took = lasted((r.endAt ?? r.givens.at(-1)?.at ?? r.at) - r.at); return r.state === "running" ? {} : { mark: r.state === "done" ? { k: "ok", text: `done, ${took}` } : { k: "off", text: r.state === "cut" ? "interrupted" : "stopped" } }; }
    const m = l.squares.length ? at(l.each) : undefined;
    return m ? m(l) : {};
  });
}
/** in: the thing of a "for each" whose own run r is; top: the run of the whole. */
function marksOf(s: FlowScheme, r: FlowRun, top: FlowRun, eyes: CodeEyes, inside?: { q: FlowSquare; sub: FlowSub }): (l: CodeLine) => CodeState {
  // (in a call that was called off nothing was done)
  const g = new Graph(s), calls = grouped(r.calls.filter((c) => !c.off), (c) => c.square), last = (id: string) => calls.get(id)?.at(-1);
  // what was done before the work above it was done anew speaks of an earlier version; so do those who look on, once what they look at is made anew
  const old = earlier(s, r), since = new Map(r.calls.map((c) => [c.square, c.id]));
  for (const w of s.watchers ?? []) { const c = last(w.id); if (c && g.seenBy(w).some((q) => old.has(q.id) || (since.get(q.id) ?? 0) > c.id)) old.add(w.id); }
  const one = (q: FlowSquare): CodeMark | undefined => {
    const c = last(q.id);
    if (!c) return undefined;
    if (c.state !== "done") {
      if (top.state !== "running" || r.state !== "running") return { k: "off", text: top.state === "cut" ? "interrupted here" : "stopped here" };
      if (c.trouble) return c.trouble.k === "limit" ? { k: "stuck", text: `usage limit until ${c.trouble.text}` } : { k: "stuck", text: "stands", tip: c.trouble.text };
      if (!q.who) return c.state === "open" ? { k: "wait", text: "waits for you" } : { k: "soon", text: "waits its turn" };
      if (eyes.asks(q, c, inside)) return { k: "wait", text: "asks you" };
      if (q.each) {
        const subs = c.subs ?? [], open = (x: FlowSub) => x.run?.calls.filter((y) => y.state !== "done") ?? [], text = `${subs.filter((x) => x.run?.state === "done").length} of ${subs.length} done`;
        return subs.some((x) => open(x).some((y) => y.state === "open" && !q.each!.scheme.squares.find((z) => z.id === y.square)?.who)) ? { k: "wait", text: `${text}, waits for you` } : subs.some((x) => open(x).some((y) => y.trouble)) ? { k: "stuck", text: `${text}, stands` } : { k: "now", text };
      }
      if (c.place || c.queue || c.state === "waiting") return { k: "soon", text: c.place?.kind === "memory" || c.queue?.free !== undefined ? "waits for memory" : c.place || c.queue ? "waits for a place" : "waits its turn" };
      return { k: "now", text: `now here${c.n > 1 ? `, round ${c.n}` : ""}`, since: c.askedAt ?? c.at };
    }
    const gave = r.givens.find((x) => x.no === c.gave), ways = g.out(q.id), took = (c.doneAt ?? c.at) - (c.askedAt ?? c.at);
    const what = !gave ? "" : !q.who ? `"${ways.find((a) => a.parcel === gave.parcel && a.button)?.button ?? gave.parcel}"${gave.term ? " by itself" : ""}` : q.each ? `${gave.parts?.length ?? 0} done` : uniq(ways.map((a) => a.parcel)).length > 1 ? `"${gave.parcel}"` : "";
    return { k: old.has(q.id) ? "old" : "ok", text: [old.has(q.id) ? "for an earlier version" : "", c.n > 1 ? `round ${c.n}` : "", what, q.who && took >= 1000 ? lasted(took) : ""].filter(Boolean).join(", ") || "done" };
  };
  return (l) => {
    const squares = l.squares.flatMap((id) => g.at(id) ?? []), marks = squares.flatMap((q) => one(q) ?? []), live = (["stuck", "wait", "now", "soon", "off"] as const).flatMap((k) => marks.find((m) => m.k === k) ?? [])[0], out: CodeState = {};
    if (live) out.mark = l.stage && live.k === "now" ? { k: "now", text: "now here" } : live;
    else if (marks.length === 1 && !l.stage) out.mark = marks[0];
    else if (marks.length) {
      const own = squares.flatMap((q) => (l.stage ? calls.get(q.id) ?? [] : last(q.id) ?? [])), k = marks.some((m) => m.k === "old") ? "old" : "ok", took = lasted(Math.max(...own.map((c) => c.doneAt ?? c.at)) - Math.min(...own.map((c) => c.askedAt ?? c.at)));
      out.mark = { k, text: `${k === "old" ? "for an earlier version, " : ""}${took}` };
    }
    const [q] = squares;
    if (q?.each && !l.stage) { const things = eyes.things(q); if (things.length) out.things = things; }
    const c = l.human && q ? last(q.id) : undefined;
    if (c) {
      const pick = g.out(q.id).map((a) => s.parcels.find((p) => p.name === a.parcel)?.content).find((x) => x?.pick && !x.revise), of = s.parcels.find((p) => p.name === pick?.of), gave = r.givens.find((x) => x.no === c.gave), before = r.givens.filter((x) => x.parcel === of?.name && (!gave || x.no < gave.no)).at(-1);
      if (before && !(of?.content.hidden && top.state !== "done" && top.state !== "stopped")) {
        const chosen = gave && s.parcels.find((p) => p.name === gave.parcel)?.content.pick ? gave.files : [], files = before.files.filter((f) => f.kind === "image").slice(0, PICS).map((f) => ({ f, on: chosen.some((x) => (x.print && f.print ? x.print === f.print : x.name === f.name)) }));
        if (files.length) out.pics = { given: before, files };
      }
    }
    return out;
  };
}
