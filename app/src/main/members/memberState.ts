// What an AI does right now: its state and its live line, from Claude's hooks, Codex's session files, Gemini's own states, Grok's hooks (no tokens spent).
import * as path from "path";
import type { MemberDoing, MemberState } from "../../tabTypes";
import { screenAsks } from "../chat/chatDelivery";
import { tabState } from "../chat/chatState";
import { win } from "../core/appState";
import { onWake } from "../core/asleep";
import { everyoneIn, type Member, type Running, tabs } from "../tabs/tabs";
import { bareCommand, onlyReads } from "./commandReads";

// What was silent only because the computer slept did not stop working.
onWake((gap) => {
  for (const t of tabs.values()) for (const m of everyoneIn(t)) for (const k of ["sentAt", "outAt", "eventAt"] as const) if (m[k]) m[k]! += gap;
});

/** The member's state to the window, when it changed. */
export function showMember(m: Member) {
  const st = memberState(m), key = JSON.stringify(st);
  if (m.shown === key || m.gone || !tabs.has(m.tab.id)) return;
  m.shown = key;
  win?.webContents.send("member-state", m.tab.id, m.id, st);
}
export const memberState = (m: Member): MemberState => ({
  running: !!m.pty, ...(tabState(m.tab.id).off?.[m.id] ? { off: true as const } : {}), state: m.pty ? m.state : "", ...(m.state === "busy" && m.doing ? { doing: m.doing } : {}),
  ctx: m.ctx, model: m.model, ...(m.switchTo ? { next: m.switchTo } : {}), ...(m.ask ? { ask: m.ask } : {}), ...(m.byHand ? { byHand: true as const } : {}),
  ...(m.update ? { update: true as const } : {}), ...(helpersOf(m) ? { helpers: helpersOf(m) } : {}),
});
const inTurn = (st: MemberState["state"]) => st === "busy" || st === "wait";
export function setMemberState(m: Member, st: MemberState["state"]) {
  if (inTurn(st) !== inTurn(m.state)) m.turns = (m.turns ?? 0) + 1;
  m.state = st;
  if (st !== "busy") { m.doing = undefined; if (st !== "wait") m.running = undefined; }
  showMember(m);
  m.worker?.moved();
}
/** A tool call of it began or ended: it does what still runs (the last begun), or thinks. */
export function toolRuns(m: Member, call: string, d?: Running) {
  const all = (m.running ??= new Map());
  if (d) all.set(call, { ...d, at: Date.now() }); else all.delete(call);
  m.doing = [...all.values()].pop() ?? { k: "think" };
}

/** The same of a helper of its: its own line does not change. */
export function helperRuns(m: Member, helper: string, call: string, d?: Running) {
  if (d) (m.helperRuns ??= new Map()).set(`${helper} ${call}`, { ...d, at: Date.now() }); else m.helperRuns?.delete(`${helper} ${call}`);
}
/** That helper is over. */
export function helperOver(m: Member, helper: string) {
  for (const k of m.helperRuns?.keys() ?? []) if (k.startsWith(`${helper} `)) m.helperRuns!.delete(k);
}

export const cut = (s: string, n = 48) => { const v = s.replace(/\s+/g, " ").trim(); return v.length > n ? v.slice(0, n - 1).trimEnd() + "…" : v; };
/** A shell command in a word: reading, building, testing, git, or just running it. */
export function doingOfCommand(cmd: string): Running {
  const c = bareCommand(cmd), reads = onlyReads(c), does = { cmd: cut(c, 60), ...(reads ? { reads: true } : {}) };
  if (/^(\S*[\\/])?git(\.exe)?["']?\s/i.test(c)) return { k: "git", what: cut(c.replace(/^\S+\s+/, "").replace(/^-C\s+("[^"]*"|\S+)\s+/, ""), 32), ...does };
  if (/^(rg|grep|find|Select-String|Get-ChildItem|ls|dir)\b/i.test(c)) return { k: "search", ...(reads ? {} : { writes: true }), ...does }; // (what it finds may go on into a command that writes)
  if (/^(cat|head|tail|less|Get-Content)\b/i.test(c) && reads) return { k: "read", what: cut(path.basename((/^\S+\s+(?:-\S+\s+)*("[^"]*"|'[^']*'|[^\s;&|]+)/.exec(c)?.[1] ?? "").replace(/["']/g, "").replace(/\\/g, "/")), 32) || undefined, ...does };
  if (/\b(dotnet\s+test|pytest|(npm|pnpm|yarn)(\s+run)?\s+test|jest|vitest|cargo\s+test|go\s+test|ctest)\b/i.test(c)) return { k: "test", ...does };
  if (/\b(dotnet\s+(build|publish)|msbuild|tsc|webpack|vite\s+build|cargo\s+build|go\s+build|gradlew?|cmake|make|(npm|pnpm|yarn)\s+run\s+\S*build\S*|build[\w-]*\.(sh|cmd|bat|ps1))\b/i.test(c)) return { k: "build", ...does };
  return { k: "run", what: cut(c), ...does };
}
/** A tool call in a word. */
export function doingOfTool(name: string, input: Record<string, unknown>): Running {
  const s = (k: string) => (typeof input[k] === "string" ? String(input[k]) : "");
  const file = () => path.basename((s("file_path") || s("notebook_path") || s("path")).replace(/[\\/]+$/, "").replace(/\\/g, "/"));
  if (/^(Edit|Write|MultiEdit|NotebookEdit)$/.test(name)) return { k: "edit", what: file() };
  if (name === "Read") return { k: "read", what: file() };
  if (name === "ToolSearch") return { k: "think" }; // its own housekeeping
  if (/^(Grep|Glob|LS)$/.test(name)) return { k: "search", what: cut(s("pattern"), 32) };
  if (/^(Bash|PowerShell)$/.test(name)) return doingOfCommand(s("command"));
  if (/^Web(Fetch|Search)$/.test(name)) return { k: "web", what: cut(s("query") || s("url").replace(/^https?:\/\/(www\.)?/, ""), 32) };
  if (/^(Task|Agent)$/.test(name)) return { k: "agents", what: cut(s("description"), 32) };
  if (/^(TodoWrite|Task(Create|Update|List|Get)|EnterPlanMode|ExitPlanMode)$/.test(name)) return { k: "plan" };
  const own = /^mcp__focus__(.+)$/.exec(name)?.[1];
  if (own) return doingOfFocusTool(own);
  return { k: "tool", what: cut(name.replace(/^mcp__/, "").replace(/__/g, ": "), 32) };
}
export function doingOfFocusTool(own: string): MemberDoing {
  return /^chat_/.test(own) ? { k: "chat" } : /^result_/.test(own) ? { k: "look" }
    : /^(open_branch|jump_here|review_branch)$/.test(own) ? { k: "git" } : { k: "tool", what: own.replace(/_/g, " ") };
}

/** Its terminal wrote something. */
export function screenMoved(m: Member) {
  const now = Date.now();
  if (now - (m.outAt ?? 0) > 2500 || now - (m.inputAt ?? 0) < 1000) m.outSince = now;
  m.outAt = now;
}

/** A subagent not heard of for this long counts as gone (its SubagentStop was lost). */
const SUBAGENT_SILENT_MS = 30 * 60_000;
/** Claude's (Grok's) subagents still run (background ones go on after its turn's Stop). */
export function subagentsRun(m: Member): boolean {
  const now = Date.now();
  for (const [id, at] of m.subagents ?? []) if (now - at > SUBAGENT_SILENT_MS) { m.subagents!.delete(id); helperOver(m, id); }
  return !!m.subagents?.size || now - (m.subEnd ?? 0) < 5000;
}

/** How many helpers of the AI are at work now. */
export function helpersOf(m: Member): number {
  if (!m.pty) return 0;
  if (m.kind === "claude" || m.kind === "grok") { subagentsRun(m); return m.subagents?.size ?? 0; }
  if (m.kind === "gemini") return m.team ?? 0;
  return [...(m.kids?.values() ?? [])].filter((k) => k.busy && Date.now() - k.at < SUBAGENT_SILENT_MS).length;
}

/** Claude Code 2.1.<n> or later. */
export function since(v: string, n: number): boolean {
  const [a, b, c] = v.split(".").map((x) => parseInt(x, 10) || 0);
  return a > 2 || (a === 2 && (b > 1 || (b === 1 && c >= n)));
}

/**
 * An AI's spinner drawn within the last `ms` - a second hint that it works, for when the hooks say nothing (Esc, hooks
 * out of order). Claude's classic renderer redraws the spinner line every frame up to the very end of a turn, so the
 * frames up to a second after its Stop hook belong to the turn that ended.
 */
export const spinnerFresh = (m: Member, ms: number) => {
  const at = m.spinnerAt ?? 0;
  return Date.now() - at < ms && at > (m.stopAt ?? 0) + 1000;
};
/** Its turn runs (or waits for the person). */
export const isBusy = (m: Member) => (m.kind !== "claude" ? !!m.busy || !!m.blocked || Date.now() - (m.spinnerAt ?? 0) < 1500
  : m.state === "busy" || m.state === "wait" || spinnerFresh(m, 1500));
/** A menu or question for the person on its screen: nothing is typed into it then. */
export const asksPerson = (m: Member) => m.state === "wait" || !!m.blocked || !!screenAsks.get(m.tab.id)?.has(m.id);
