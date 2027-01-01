// A square that brings the answers of several checkers together (block.join). An answer is the parcel a checker chose to give, or what it marked
// in one: never what its words may mean. One answer of every square that leads here is needed, else the call stands and tells who is missing.
import * as path from "path";
import type { FlowCall, FlowFile, FlowGiven, FlowRun, FlowScheme } from "../../flowTypes";
import { tr } from "../core/strings";
import { arrives, callOf, givenOf, type Gift, lastOf, parcelOf, squareOf } from "./engine";
import { above, doneBy, wakersOf } from "./graph";

/** An answer that speaks of an earlier version of the work: marks in one that is not the last, or something newer lies there of what came to its checker. */
function late(s: FlowScheme, r: FlowRun, g: FlowGiven, last?: FlowGiven): boolean {
  if (last) return g.of !== undefined ? g.of !== last.no : r.givens.includes(last) && g.no < last.no; // (a run of an earlier Focus does not tell of which)
  const had = callOf(r, g.call ?? 0)?.came.filter((x) => arrives(s, x)).flatMap((x) => givenOf(r, x.given) ?? []) ?? [];
  return had.some((x) => r.givens.some((y) => y.parcel === x.parcel && y.no > x.no && (y.from === x.from || above(s, y.from).includes(x.from))));
}

/** What it gives for a call; throws what is wrong with the answers. */
export function joined(s: FlowScheme, r: FlowRun, c: FlowCall): Pick<Gift, "parcel" | "text" | "picked" | "along"> {
  const j = squareOf(s, c.square)!.code!.join!, from = [...new Set(wakersOf(s, c.square).map((a) => a.from))];
  const came = c.came.filter((x) => arrives(s, x)).flatMap((x) => givenOf(r, x.given) ?? []), by = new Map(from.map((id) => [id, came.filter((g, i) => g.from === id && came.indexOf(g) === i)]));
  const all = from.map((id) => { const q = squareOf(s, id); return { id, who: (q && (doneBy(q) || tr("flow.you"))) || id, what: q?.what ?? "" }; });
  /** One with two squares here is known by what it does in them. */
  const name = (id: string) => { const x = all.find((y) => y.id === id)!; return all.some((y) => y !== x && y.who === x.who) ? `${x.who} (${x.what})` : x.who; };
  const named = (l: string[]) => l.map(name).join(", ");
  const of = j.reject ? undefined : parcelOf(s, j.some)?.content.of, last = of ? lastOf(r, of) : undefined;
  if (of && !last) throw new Error(tr("flow.joinNothing", { parcel: of }));
  // one who answered anew, after the work had been made again: the earlier answer does not count
  for (const [id, l] of by) { const now = l.length > 1 ? l.filter((g) => !late(s, r, g, last)) : []; if (now.length) by.set(id, now); }
  const missing = from.filter((id) => !by.get(id)!.length), twice = from.filter((id) => by.get(id)!.length > 1);
  if (missing.length) throw new Error(tr("flow.joinMissing", { who: named(missing) }));
  if (twice.length) throw new Error(tr("flow.joinTwice", { who: named(twice) }));
  const votes = from.map((id) => by.get(id)![0]), old = votes.filter((g) => late(s, r, g, last));
  // what they say of an earlier version is not guessed to hold for this one
  if (old.length) throw new Error(tr(of ? "flow.joinOld" : "flow.joinOldWork", { who: named(old.map((g) => g.from)), parcel: of ?? "" }));
  let to: string, pick: number[] | undefined;
  if (j.reject) {
    const odd = votes.find((g) => !j.reject!.includes(g.parcel) && !j.pass!.includes(g.parcel));
    if (odd) throw new Error(tr("flow.joinOdd", { who: name(odd.from), parcel: odd.parcel }));
    to = votes.some((g) => j.reject!.includes(g.parcel)) ? j.some : j.none;
  } else {
    const marked = new Set(votes.flatMap((g) => g.files.map((f) => f.path)));
    pick = last!.files.flatMap((f, i) => (marked.has(f.path) ? [i + 1] : []));
    to = pick.length ? j.some : j.none;
  }
  // what they put beside their words, and the files of their own parcels, go along; each is named by the one it came from
  const files = (g: FlowGiven) => [...(g.along ?? []), ...(j.reject ? g.files : [])], along = votes.flatMap(files).filter((f) => f.size);
  const called = (f: FlowFile) => (!f.size ? f.path : along.some((x) => x !== f && x.name === f.name) ? `${path.basename(path.dirname(f.path))}/${f.name}` : f.name);
  const text = votes.map((g) => `${name(g.from)}${g.text ? `, [${g.parcel}]:\n${g.text}` : `: [${g.parcel}]`}${files(g).length ? `\n(${files(g).map(called).join(", ")})` : ""}`).join("\n\n");
  return { parcel: to, ...(parcelOf(s, to)?.content.text ? { text, ...(along.length ? { along } : {}) } : {}), ...(pick?.length ? { picked: pick } : {}) };
}
