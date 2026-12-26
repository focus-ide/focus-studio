// Whether an AI is in the middle of its work in the folders a move of branches changes: it is named, and the move does not start.
import { asksPerson, helpersOf, isBusy } from "../members/memberState";
import { everyoneIn, fullName, type Member, type Running, type Tab } from "../tabs/tabs";
import { titleOf } from "../tabs/tabTitle";

/** What of its work changes files. */
const WRITES = new Set(["edit", "run", "build", "test", "git", "agents"]);
const changes = (d: Running) => !!d.writes || WRITES.has(d.k);
const runs = (m: Member, what: (d: Running) => boolean) => [...(m.running?.values() ?? [])].some(what);
/** Its helpers; of a Claude's those heard of lately: the end of one that was interrupted may never be told. */
const helpersNow = (m: Member) => (m.kind === "claude" ? [...(m.subagents?.values() ?? [])].filter((at) => Date.now() - at < 3 * 60_000).length : helpersOf(m));
/** The one that asked for the move does something else in the folders at the same time, or a helper of its. (The call itself is
 *  a "git" without a word, a helper's call goes on inside its "agents".) */
const besides = (m: Member, helps?: boolean) => helpersNow(m) > (helps ? 1 : 0) ||
  runs(m, (d) => changes(d) && !(d.k === "git" && !d.what) && !(d.k === "agents" && helps));
const began = (m: Member) => Date.now() - (m.sentAt ?? 0) < 4000; // a message just typed in: its turn begins

/** Who holds the move up. here: it is an AI of the moving tab itself; own: the very one that asked for the move; asks: it waits
 *  for the person's word in the middle of a turn. */
export interface AtWork { title: string; ai: string; here: boolean; asks: boolean; own?: boolean }
/**
 * others: the tabs that work in the folder the move takes over; any of their AIs in the middle of its turn holds the move up,
 * the files it goes by would change under it. Of the moving tab's own one that writes this very moment does, itself or by its
 * helpers (by: the one that asked for the move): what it begins later is held by its hook (holdWrites.ts). A Codex has none, so
 * any turn of its does. near: the tabs in copies of their own: a command of theirs that goes to the main folder does.
 */
export function atWork(others: Tab[], x: Tab, by?: string, near: Tab[] = []): AtWork | undefined {
  for (const t of others) for (const m of everyoneIn(t))
    if (m.pty && !m.byHand && (isBusy(m) || asksPerson(m) || helpersOf(m) > 0 || began(m)))
      return { title: titleOf(t), ai: fullName(m), here: false, asks: asksPerson(m) };
  for (const t of near) for (const m of everyoneIn(t))
    if (m.pty && runs(m, (d) => !!d.main && changes(d))) return { title: titleOf(t), ai: fullName(m), here: false, asks: false };
  const m = everyoneIn(x).find((o) => o.pty && (o.id === by ? besides(o, x.byHelper?.has(o.id))
    : (isBusy(o) && (o.kind === "codex" || runs(o, changes))) || (o.kind === "codex" && !o.byHand && began(o)) || helpersOf(o) > 0));
  return m && { title: titleOf(x), ai: fullName(m), here: true, own: m.id === by, asks: false };
}
