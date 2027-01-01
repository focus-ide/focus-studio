// What a move of branches waits for: somebody writes in the project's main folder this very moment. Whoever thinks, reads or works
// elsewhere does not hold it up: what he begins next is held by his hook until he has heard of the move (holdWrites.ts).
import type { WayWait } from "../../bridge";
import { asksPerson, helpersOf, isBusy } from "../members/memberState";
import { projectKey } from "../core/folders";
import { everyoneIn, fullName, type Member, type Running, type Tab } from "../tabs/tabs";
import { titleOf } from "../tabs/tabTitle";

/** What of its work changes files. */
const WRITES = new Set(["edit", "run", "build", "test", "git", "agents"]);
const changes = (d: Running) => !d.reads && (!!d.writes || WRITES.has(d.k));
/** Its calls under way, those of its helpers too. */
const calls = (m: Member): [string, Running][] => [...(m.running ?? []), ...(m.helperRuns ?? [])];

/** A ChatGPT has no hook that would hold its next edit: its turn as a whole counts, or that of a helper of its. */
const inTurn = (m: Member) => isBusy(m) || (!m.byHand && Date.now() - (m.sentAt ?? 0) < 4000) || helpersOf(m) > 0; // (a message just typed in: its turn begins)
/** The one that asked for the move is in a turn for that alone. (The call itself is a "git" without a word, a helper's call goes on inside its "agents".) */
const besides = (m: Member, helps?: boolean) => helpersOf(m) > (helps ? 1 : 0) || calls(m).some(([, d]) => changes(d) && !(d.k === "git" && !d.what) && !(d.k === "agents" && helps));
/** The folders where its work lies: of a participant of a workflow those of its run, none when it sees only what it was handed. */
const worksIn = (m: Member) => m.worker?.dirs?.() ?? [m.tab.project];

/** Who holds the move up. ai: whose command or turn it is; none: a program of a workflow. */
export interface AtWork { wait: WayWait; ai?: Member }

/**
 * all: the tabs of the project. The command of a Claude, a Gemini or a Grok counts when it changes files and names the main folder, whatever
 * tab it is of. A ChatGPT's turn counts when its work lies in the main folder, or in the folder the moving tab X leaves.
 * by: the AI whose call for the move still waits for its answer.
 */
export function atWork(all: Tab[], repo: string, x: Tab, by?: string): AtWork | undefined {
  const leaves = new Set([repo, x.project].map(projectKey));
  for (const t of all) for (const m of everyoneIn(t)) {
    if (!m.pty) continue;
    const at = { key: `${t.id}:${m.id}`, title: titleOf(t), here: t === x, ai: fullName(m), stops: true };
    const [id, d] = calls(m).find(([, c]) => !!c.main && changes(c)) ?? [];
    if (d) return { ai: m, wait: { ...at, key: `${at.key}:${id}`, what: d.k === "build" || d.k === "test" || d.k === "edit" ? d.k : "run", cmd: d.cmd ?? d.what, at: d.at } };
    if (m.kind !== "codex" || m.byHand || !worksIn(m).some((f) => leaves.has(projectKey(f)))) continue;
    if (t === x && m.id === by ? besides(m, x.byHelper?.has(m.id)) : inTurn(m)) return { ai: m, wait: { ...at, what: asksPerson(m) ? "asks" : "turn", at: m.turnAt } };
  }
  return undefined;
}
