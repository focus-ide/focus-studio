// Whether an AI is in the middle of its work in the folders a move of branches changes: it is named, and the move does not start.
import { asksPerson, helpersOf, isBusy } from "../members/memberState";
import { projectKey } from "../core/folders";
import { everyoneIn, fullName, type Member, projectDirs, type Running, type Tab } from "../tabs/tabs";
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
 *  for the person's word in the middle of a turn; run: it takes part in a workflow. */
export interface AtWork { title: string; ai: string; here: boolean; asks: boolean; own?: boolean; run?: boolean }
/** It writes this very moment, itself or by its helpers. What it begins later is held by its hook (holdWrites.ts); a Codex has none,
 *  so any turn of its counts. */
const writing = (m: Member) => (isBusy(m) && (m.kind === "codex" || runs(m, changes))) || (m.kind === "codex" && !m.byHand && began(m)) || helpersOf(m) > 0;
/** The folder is where its work lies (a participant of a workflow may work in another one, or see only what it was handed). */
const worksIn = (m: Member, dir: string) => projectDirs(m).some((d) => projectKey(d) === projectKey(dir));
/**
 * others: the tabs that look at the folder the move takes over. Of one that has a branch any AI in the middle of its turn holds the
 * move up: its branch leaves with the files it goes by. One without a branch has nothing there of its own: only an AI of it that
 * writes this very moment does; the others are told what lies there now. So it is with the moving tab's own (by: the one that asked
 * for the move). near: the tabs in copies of their own: a command of theirs that goes to the main folder does.
 */
export function atWork(others: Tab[], x: Tab, by?: string, near: Tab[] = []): AtWork | undefined {
  for (const t of others) for (const m of everyoneIn(t))
    if (m.pty && !m.byHand && (t.branch ? isBusy(m) || asksPerson(m) || helpersOf(m) > 0 || began(m) : worksIn(m, t.repo!) && writing(m)))
      return { title: titleOf(t), ai: fullName(m), here: false, asks: asksPerson(m), run: !!m.worker };
  for (const t of near) for (const m of everyoneIn(t))
    if (m.pty && runs(m, (d) => !!d.main && changes(d))) return { title: titleOf(t), ai: fullName(m), here: false, asks: false, run: !!m.worker };
  const m = everyoneIn(x).find((o) => o.pty && (o.id === by ? besides(o, x.byHelper?.has(o.id)) : writing(o)));
  return m && { title: titleOf(x), ai: fullName(m), here: true, own: m.id === by, asks: false, run: !!m.worker };
}
