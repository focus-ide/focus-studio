// The subscriptions the AIs work under. The login that is on the computer is one; beside it the person adds others of Claude
// and of ChatGPT, each with a folder of its own (userData/ai-accounts/<id>) where the AI's program keeps that login, its
// settings, memory and conversations. An AI has the id of its subscription (sub); none: the computer's own login.
import { app } from "electron";
import * as path from "path";
import type { AiPick, MemberKind, SubInfo } from "../../tabTypes";
import { home } from "../core/processes";
import { loadSettings, saveSettings } from "../core/settings";
import { tr } from "../core/strings";

export type SubKind = SubInfo["kind"];
const SUB_KINDS: SubKind[] = ["claude", "codex"];
export const hasSubs = (kind: unknown): kind is SubKind => kind === "claude" || kind === "codex"; // the programs of Gemini and Grok keep one login on a computer
/** An id of an added one, as Focus makes them: it names a folder. */
export const isSubId = (v: unknown): v is string => typeof v === "string" && /^[a-z0-9]{8}$/.test(v);
const isIcon = (v: unknown): v is string => typeof v === "string" && /^(blue|gold)-[a-z]+$/.test(v);

/** Every subscription, those of a kind together, the computer's own login (id "") first. */
export function subs(): SubInfo[] {
  const kept = (Array.isArray(loadSettings().aiSubs) ? loadSettings().aiSubs! : []).filter((x) => x && hasSubs(x.kind) && (x.id === "" || isSubId(x.id)))
    .map((x): SubInfo => ({ id: x.id, kind: x.kind, name: String(x.name ?? ""), ...(isIcon(x.icon) ? { icon: x.icon } : {}) }));
  return SUB_KINDS.flatMap((kind) => {
    const own = kept.find((x) => x.kind === kind && !x.id);
    return [{ ...own, id: "", kind, name: own?.name || tr("subs.own") }, ...kept.filter((x) => x.kind === kind && x.id)];
  });
}
export const subOf = (kind: MemberKind, id: string | undefined) => subs().find((x) => x.kind === kind && x.id === (id ?? ""));
/** It works under a subscription that was deleted. */
export const subGone = (ai: AiPick) => !!ai.sub && !subOf(ai.kind, ai.sub);

/** A name and an icon for one of them; a new id: one more. */
export function putSub(x: SubInfo) {
  const kept = loadSettings().aiSubs ?? [], at = kept.findIndex((y) => y.kind === x.kind && y.id === x.id);
  const name = x.name.replace(/\s+/g, " ").trim().slice(0, 40);
  const next: SubInfo = { id: x.id, kind: x.kind, name, ...(isIcon(x.icon) ? { icon: x.icon } : {}) };
  saveSettings({ aiSubs: at < 0 ? [...kept, next] : kept.map((y, i) => (i === at ? next : y)) });
}
export const forgetSub = (id: string) => saveSettings({ aiSubs: (loadSettings().aiSubs ?? []).filter((x) => x.id !== id) });

/** The person's last choice of an AI of this kind. */
export function lastPick(kind: MemberKind): AiPick {
  const sub = loadSettings().lastSub?.[kind];
  return sub && subOf(kind, sub) ? { kind, sub } : { kind };
}
export const noteLast = (ai: AiPick) => saveSettings({ lastKind: ai.kind, lastSub: { ...loadSettings().lastSub, [ai.kind]: ai.sub ?? "" } });

/** One word for a kind and its subscription: "claude", "claude:1a2b3c4d". */
export const aiKey = (ai: AiPick) => (ai.sub ? `${ai.kind}:${ai.sub}` : ai.kind);

/** The folder of an added one. */
export function subDir(id: string): string {
  if (!isSubId(id)) throw new Error("not a subscription");
  return path.join(app.getPath("userData"), "ai-accounts", id);
}
/** Claude's own folder: settings, skills, conversations (CLAUDE_CONFIG_DIR is Claude Code's variable for it). */
export const claudeHome = (sub?: string) => (sub ? subDir(sub) : process.env.CLAUDE_CONFIG_DIR || path.join(home, ".claude"));
/** The same of Codex. */
export const codexHome = (sub?: string) => (sub ? subDir(sub) : process.env.CODEX_HOME || path.join(home, ".codex"));

/** The environment of a program that works under an added one. A key, a server or a model named in the person's environment
 *  belongs to the computer's own login: it would be taken instead of this one's. */
export function underSub(env: Record<string, string>, ai: AiPick): Record<string, string> {
  if (!ai.sub) return env;
  for (const k of Object.keys(env)) if (/^(ANTHROPIC|OPENAI)_|^CODEX_(API_KEY|ACCESS_TOKEN|HOME)$|^CLAUDE_CONFIG_DIR$/i.test(k)) delete env[k];
  env[ai.kind === "codex" ? "CODEX_HOME" : "CLAUDE_CONFIG_DIR"] = subDir(ai.sub);
  return env;
}
