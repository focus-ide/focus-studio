// Whether an AI is in the middle of its work in the folders a move of branches changes: it is named, and the move does not start.
import { asksPerson, helpersOf, isBusy } from "../members/memberState";
import { fullName, type Member, presentIn, type Tab } from "../tabs/tabs";
import { titleOf } from "../tabs/tabTitle";

/** What of its work changes files. */
const WRITES = new Set(["edit", "run", "build", "test", "git", "agents"]);
const writes = (m: Member) => [...(m.running?.values() ?? [])].some((d) => WRITES.has(d.k));

/** Who holds the move up. here: it is an AI of the moving tab itself; asks: it waits for the person's word in the middle of a turn. */
export interface AtWork { title: string; ai: string; here: boolean; asks: boolean }
/**
 * others: the tabs that work in the folder the move takes over; any of their AIs in the middle of its turn holds the move up,
 * the files it goes by would change under it. Of the moving tab's own only one that writes this very moment does, itself or by its
 * helpers (by: the one that asked for the move).
 */
export function atWork(others: Tab[], x: Tab, by?: string): AtWork | undefined {
  for (const t of others) for (const m of presentIn(t))
    if (m.pty && !m.byHand && (isBusy(m) || asksPerson(m) || helpersOf(m) > 0 || Date.now() - (m.sentAt ?? 0) < 4000)) // (a message just typed in: its turn begins)
      return { title: titleOf(t), ai: fullName(m), here: false, asks: asksPerson(m) };
  const m = presentIn(x).find((o) => o.id !== by && o.pty && ((isBusy(o) && writes(o)) || helpersOf(o) > 0));
  return m && { title: titleOf(x), ai: fullName(m), here: true, asks: false };
}
