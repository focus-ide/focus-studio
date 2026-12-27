// A square that brings the answers of several checkers together (block.join). An answer is the parcel a checker chose to give, or what it marked
// in one: never what its words may mean. One answer of every square that leads here is needed, else the call stands and tells who is missing.
import type { FlowCall, FlowRun, FlowScheme } from "../../flowTypes";
import { tr } from "../core/strings";
import { arrives, givenOf, type Gift, lastOf, parcelOf, squareOf } from "./engine";
import { doneBy, wakersOf } from "./graph";

/** What it gives for a call; throws what is wrong with the answers. */
export function joined(s: FlowScheme, r: FlowRun, c: FlowCall): Pick<Gift, "parcel" | "text" | "picked"> {
  const j = squareOf(s, c.square)!.code!.join!, from = [...new Set(wakersOf(s, c.square).map((a) => a.from))];
  const came = c.came.filter((x) => arrives(s, x)).flatMap((x) => givenOf(r, x.given) ?? []), by = new Map(from.map((id) => [id, came.filter((g, i) => g.from === id && came.indexOf(g) === i)]));
  const all = from.map((id) => { const q = squareOf(s, id); return { id, who: (q && (doneBy(q) || tr("flow.you"))) || id, what: q?.what ?? "" }; });
  /** One with two squares here is known by what it does in them. */
  const name = (id: string) => { const x = all.find((y) => y.id === id)!; return all.some((y) => y !== x && y.who === x.who) ? `${x.who} (${x.what})` : x.who; };
  const named = (l: string[]) => l.map(name).join(", ");
  const missing = from.filter((id) => !by.get(id)!.length), twice = from.filter((id) => by.get(id)!.length > 1);
  if (missing.length) throw new Error(tr("flow.joinMissing", { who: named(missing) }));
  if (twice.length) throw new Error(tr("flow.joinTwice", { who: named(twice) }));
  const votes = from.map((id) => by.get(id)![0]), of = j.reject ? undefined : parcelOf(s, j.some)?.content.of, last = of ? lastOf(r, of) : undefined;
  let to: string, pick: number[] | undefined;
  if (j.reject) {
    const odd = votes.find((g) => !j.reject!.includes(g.parcel) && !j.pass!.includes(g.parcel));
    if (odd) throw new Error(tr("flow.joinOdd", { who: name(odd.from), parcel: odd.parcel }));
    to = votes.some((g) => j.reject!.includes(g.parcel)) ? j.some : j.none;
  } else {
    // marks speak of the things as they are now: those of an earlier version are not guessed at
    const own = !!last && r.givens.includes(last), old = votes.filter((g) => (own && g.no < last.no) || g.files.some((f) => !last?.files.some((x) => x.path === f.path)));
    if (old.length) throw new Error(tr("flow.joinOld", { who: named(old.map((g) => g.from)), parcel: of! }));
    const marked = new Set(votes.flatMap((g) => g.files.map((f) => f.path)));
    pick = last!.files.flatMap((f, i) => (marked.has(f.path) ? [i + 1] : []));
    to = pick.length ? j.some : j.none;
  }
  const text = votes.map((g) => `${name(g.from)}${g.text ? `, [${g.parcel}]:\n${g.text}` : `: [${g.parcel}]`}`).join("\n\n");
  return { parcel: to, ...(parcelOf(s, to)?.content.text ? { text } : {}), ...(pick?.length ? { picked: pick } : {}) };
}
