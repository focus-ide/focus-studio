// "For each": one square of a scheme that carries every thing of a parcel through a small scheme of its own, several side by side. Each thing has
// a run of its own (engine.ts plays it like any other), so its valves count for it alone. Plain rules over plain data.
import type { FlowCall, FlowFile, FlowGiven, FlowPart, FlowRun, FlowScheme, FlowSub } from "../../flowTypes";
import { begin, behindJoin, callOf, givenOf, lastOf, parcelOf, squareOf } from "./engine";
import { textOf } from "./files";
import { checkedBy } from "./graph";

/** A scheme and its run: the whole one, or that of one thing of a call. */
export interface Part { s: FlowScheme; r: FlowRun; call?: FlowCall; sub?: FlowSub }
/** The run and everything that goes on inside of its calls. */
export const partsOf = (s: FlowScheme, r: FlowRun): Part[] => [{ s, r }, ...r.calls.flatMap((c) => (c.subs ?? []).flatMap((sub) => (sub.run ? [{ s: squareOf(s, c.square)!.each!.scheme, r: sub.run, call: c, sub }] : [])))];
/** ... and of what the user wanted forgotten too: for numbers that must not come twice, and for what lies in its folders. */
export const withGone = (s: FlowScheme, r: FlowRun): Part[] => [...partsOf(s, r), ...(r.gone ? partsOf(s, { ...r, calls: r.gone.calls, givens: r.gone.givens }) : [])];
export const partOf = (s: FlowScheme, r: FlowRun, c: FlowCall): Part => (r.calls.includes(c) ? { s, r } : partsOf(s, r).find((p) => p.r.calls.includes(c)) ?? { s, r });
export const callIn = (s: FlowScheme, r: FlowRun, id: number): FlowCall | undefined => { for (const p of partsOf(s, r)) { const c = callOf(p.r, id); if (c) return c; } return undefined; };

/** Every file the run was given so far, in its order: what came in, the parcels of all its parts. */
export const filesOf = (s: FlowScheme, r: FlowRun): FlowFile[] => partsOf(s, r).flatMap((p) => p.r.givens).sort((a, b) => a.at - b.at).flatMap((g) => [...g.files, ...(g.along ?? []), ...(g.parts ?? []).flatMap((x) => x.files)]);

/** Things' names: of a file, or the beginning of a line; each once. */
function names(list: string[]): string[] {
  const plain = list.map((x, i) => x.replace(/[<>:"/\\|?*\x00-\x1f]/g, " ").replace(/\s+/g, " ").trim().slice(0, 48).replace(/[. ]+$/, "") || String(i + 1)), taken = new Set<string>(), own = new Set(plain.map((x) => x.toLowerCase()));
  return plain.map((x) => {
    let name = x;
    for (let n = 2; taken.has(name.toLowerCase()) || (name !== x && own.has(name.toLowerCase())); n++) name = `${x} (${n})`;
    taken.add(name.toLowerCase());
    return name;
  });
}
/** The things of a parcel: its files; without any the lines of its text, the marks of a list taken off. */
export function thingsOf(g: FlowGiven): FlowSub[] {
  if (g.parts) return names(g.parts.map((p) => p.key)).map((key, i) => ({ key, text: g.parts![i].text, files: g.parts![i].files }));
  if (g.files.length) return names(g.files.map((f) => f.name.replace(/\.[^.]*$/, ""))).map((key, i) => ({ key, text: "", files: [g.files[i]] }));
  const lines = g.text.split(/\r?\n/).map((l) => l.replace(/^\s*(?:[-*+•]|\d+[.)])\s+/, "").trim()).filter(Boolean);
  return names(lines).map((key, i) => ({ key, text: lines[i], files: [] }));
}

/** Words of the window's language that tell what a number beside them is: things ("part 7"), what it counts ("7 times"), how much ("to 7"). A star: the beginning of a word. run.ts gives them (this file knows nothing of Electron). */
type Words = Record<"thing" | "count" | "much", string>;
let words: () => Words = () => ({ thing: "", count: "", much: "" });
export const readWith = (fn: () => Words) => { words = fn; };
const anyOf = (l: string) => (l ? l.split(" ").map((x) => (x.endsWith("*") ? `${x.slice(0, -1)}\\p{L}*` : x)).join("|") : "(?!)");
/** Does a line name this thing? A name stands there as a whole word. A number is a name only where a thing is meant by it: at the beginning, after its sign or a word for a thing ("part 7"), before a colon, as a file,
 *  or written with a zero in front (07) - and never where it counts or measures (07 %, 7.5, 7 times, 12:07). */
export function speaksOf(line: string, key: string): boolean {
  const k = key.trim();
  if (!/^\d+$/.test(k)) return new RegExp(`(?<![\\p{L}\\p{N}_])${k.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![\\p{L}\\p{N}_])`, "iu").test(line);
  const w = words(), n = Number(k), free = "(?<![\\p{L}\\p{N}]|\\p{N}[.,:/-])", end = `(?![\\p{L}\\p{N}]|[.,:/-]\\d|\\s*(?:%|(?:${anyOf(w.count)})(?!\\p{L})))`;
  return [
    `(?:^[\\s\\[("«*_#-]*|[№#]\\s*|(?<!\\p{L})(?:${anyOf(w.thing)})\\s+(?:\\d+\\s*(?:[,;&+]|\\p{L}{1,3}(?=\\s))\\s*)*)0*${n}${end}`, // ("parts 3, 5 and 7")
    `${free}0+${n}${end}`,
    `${free}(?<!(?<!\\p{L})(?:${anyOf(w.much)})\\s+)0*${n}\\s*:(?!\\d)`,
    `${free}0*${n}\\.(?:png|jpe?g|webp|gif|svg|glb|gltf|obj|fbx|mp4|wav|txt|md)(?!\\p{L})`,
  ].some((x) => new RegExp(x, "iu").test(line));
}
/** The lines meant for one thing of several: those that name it or none. What stands under a line that is only a heading ("07:") belongs to that thing, until the next name or an empty line. */
export function linesFor(text: string, key: string, others: string[]): string[] {
  let of: boolean | undefined, fresh = false;
  return text.split(/\r?\n/).filter((line) => {
    if (!line.trim()) { if (!fresh) of = undefined; return false; }
    const mine = speaksOf(line, key), other = others.some((o) => speaksOf(line, o));
    fresh = (mine || other) && /:\s*[*_]*\s*$/.test(line);
    if (mine || other) { of = fresh ? mine : undefined; return mine; }
    return of ?? true;
  });
}
/** What was said to one thing of several that came back, for a scheme inside that sees only what it was handed: the remarks on it and the lines that name no other thing. */
function wordsTo(s: FlowScheme, r: FlowRun, back: FlowGiven, key: string, others: string[]): string {
  const has = parcelOf(s, back.parcel)?.content, all = (has?.text || has?.review ? behindJoin(s, r, back) : undefined) ?? [back];
  const lines = all.flatMap((g) => [...[g.quote ?? "", g.text].flatMap((t, i, l) => (i && t.trim() === l[0].trim() ? [] : linesFor(t, key, others))), ...(g.points ?? []).filter((m) => m.what && (!m.state || m.state === "open") && (!m.item || m.item.toLowerCase() === key.toLowerCase())).map((m) => `- ${m.what}${m.where ? `. Where: ${m.where}` : ""}`)]);
  return lines.join("\n").trim() || "it came back without words of its own";
}

/** The call of a "for each" square opens: which things it is to do. When what came out before was returned with some of it marked, only
 *  those, each with what was made of it and the words to it. A string: why there is nothing to do. */
export function openEach(s: FlowScheme, r: FlowRun, c: FlowCall): string | undefined {
  const each = squareOf(s, c.square)!.each!, came = c.came.flatMap((x) => givenOf(r, x.given) ?? []);
  const back = came.filter((g) => { const p = parcelOf(s, g.parcel)?.content; return p?.revise && p.of === each.all; }).at(-1), was = lastOf(r, each.all), from = came.find((g) => g.parcel === each.of) ?? lastOf(r, each.of);
  if (!from) return `[${each.of}] has not been given: there is nothing to go through.`;
  const things = thingsOf(from);
  if (!things.length) return `[${each.of}] holds neither files nor lines: there is nothing to go through.`;
  if (back && was?.parts) {
    const marked = new Set(back.files.map((f) => f.path)), only = each.scheme.squares.some((q) => q.sees);
    c.subs = was.parts.filter((p) => p.files.some((f) => marked.has(f.path))).map((p) => {
      const t = things.find((x) => x.key === p.key);
      const said = only ? `Made of it before: ${p.files.map((f) => f.name).join(", ")}. What was said to that:\n${wordsTo(s, r, back, p.key, was.parts!.filter((x) => x !== p).map((x) => x.key))}` : `[${back.parcel}]:\n${textOf(back)}`;
      return { key: p.key, text: [t?.text, said].filter(Boolean).join("\n\n"), files: [...(t?.files ?? []), ...p.files] };
    });
    return c.subs.length ? undefined : `[${back.parcel}] marks nothing.`;
  }
  c.subs = things;
  return undefined;
}

/** So many numbers lie between two calls of the scheme around: those of all the things of the first one, one after another. */
const ROOM = 10_000;
/** Begins the next things while there is room. */
export function feed(s: FlowScheme, r: FlowRun, c: FlowCall, now = Date.now()) {
  const each = squareOf(s, c.square)!.each!, subs = c.subs!, going = () => subs.filter((x) => x.run?.state === "running").length;
  for (const [i, sub] of subs.entries()) {
    if (sub.run || going() >= each.atOnce) continue;
    // what the inner squares show of the scheme around them, as it is now
    const above = [...new Set(each.scheme.squares.flatMap((q) => q.shows))].filter((p) => !parcelOf(each.scheme, p)).flatMap((p, k) => { const g = lastOf(r, p); return g ? [{ ...g, no: 1_000_000 + k }] : []; });
    sub.run = begin(each.scheme, r.no, { text: sub.text, files: sub.files }, now, { first: c.id * ROOM + i + 1, step: subs.length, above });
  }
}

const newest = (l: FlowGiven[]) => l.reduce<FlowGiven | undefined>((a, b) => (!a || b.no > a.no ? b : a), undefined), holds = (g: FlowGiven) => !!g.text || !!g.files.length;
/** By its declaration it holds nothing: "Good", "Accepted". Words that come with it are a remark, never the work. */
const sign = (s: FlowScheme, g: FlowGiven) => { const c = parcelOf(s, g.parcel)?.content; return !!c && !c.text && !c.files && !c.pick && !c.folder; };
/** The work a parcel speaks of: behind answers that were brought together it is what was checked, behind a mere sign ("Good") what came to the one who gave it. */
function workOf(s: FlowScheme, r: FlowRun, g: FlowGiven): FlowGiven {
  const q = squareOf(s, g.from);
  if (q?.code?.join) return newest(checkedBy(s, q).flatMap((p) => lastOf(r, p) ?? [])) ?? g;
  return holds(g) && !sign(s, g) ? g : workBefore(s, r, g) ?? g;
}
const workBefore = (s: FlowScheme, r: FlowRun, g: FlowGiven) => callOf(r, g.call ?? 0)?.came.flatMap((y) => givenOf(r, y.given) ?? []).map((y) => workOf(s, r, y)).filter(holds).at(-1);

/** Every thing is through: what came out of them as one parcel, in their order; the ones that were not returned as they were. texts: a thing
 *  whose outcome is words alone gets a file of them. undefined: not yet. */
export function gathered(s: FlowScheme, r: FlowRun, c: FlowCall, texts: (key: string, text: string) => FlowFile, now = Date.now()): Omit<FlowGiven, "no" | "round"> | undefined {
  const each = squareOf(s, c.square)!.each!, subs = c.subs ?? [];
  if (!subs.length || subs.some((x) => x.run?.state !== "done")) return undefined;
  const made: FlowPart[] = subs.map((x) => {
    const run = x.run!, g = run.givens.at(-1)!, out = each.scheme.arrows.filter((y) => y.from === g.from && y.parcel === g.parcel);
    // a refusal that went past its valve speaks of the work too, and goes with it
    const over = !out.some((y) => y.to === "end"), work = workOf(each.scheme, run, g), last = over && work === g ? workBefore(each.scheme, run, g) ?? g : work, said = last !== g && (over || sign(each.scheme, g)) ? textOf(g) : "", words = said ? `[${g.parcel}]: ${said}` : "";
    return { key: x.key, text: last.text, ...(words ? { note: words } : {}), files: last.files.length ? last.files : [texts(x.key, last.text)] };
  });
  const was = lastOf(r, each.all)?.parts ?? [], again = c.came.some((x) => { const p = parcelOf(s, givenOf(r, x.given)?.parcel ?? "")?.content; return p?.revise && p.of === each.all; });
  const parts = again ? was.map((p) => made.find((m) => m.key === p.key) ?? p) : made, files = parts.flatMap((p) => p.files);
  const fresh = again ? files.flatMap((f, i) => (made.some((m) => m.files.includes(f)) ? [i + 1] : [])) : undefined;
  return { parcel: each.all, from: c.square, call: c.id, text: parts.map((p) => { const all = [p.text, p.note].filter(Boolean).join("\n"); return all ? `${p.key}: ${all}` : p.key; }).join("\n"), files, parts, at: now, ...(fresh ? { fresh } : {}) };
}
