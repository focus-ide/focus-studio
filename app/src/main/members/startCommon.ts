// What the start of any AI's program needs: its environment, the folders it may work in, the word when it cannot start.
import * as fs from "fs";
import * as path from "path";
import type { AiPick } from "../../tabTypes";
import { postToChat } from "../chat/chatMessages";
import { tabState } from "../chat/chatState";
import { projectKey } from "../core/folders";
import { log } from "../core/log";
import { ownRoot } from "../flow/places";
import { commonOf, gitDirAt } from "../git/gitFiles";
import { loadProjects } from "../projects/projects";
import { workRoot } from "../projects/workFolder";
import { fullName, type Member, projectDirs } from "../tabs/tabs";
import { toMember } from "./memberLifecycle";
import { underSub } from "./subscriptions";

/** The environment of an AI's process. Focus may be started from inside a Claude Code session: its markers would make our
 *  claude a "child" session (no transcript saving, different behaviour); each AI must be a normal top-level session.
 *  ai: whose program it is, for the subscription it works under. */
export function cliEnv(ai: AiPick): Record<string, string> {
  const env = { ...process.env, TERM: "xterm-256color", COLORTERM: "truecolor" } as Record<string, string>;
  delete env.ELECTRON_RUN_AS_NODE;
  for (const k of Object.keys(env)) if (k === "CLAUDECODE" || k.startsWith("CLAUDE_CODE_")) delete env[k];
  return underSub(env, ai);
}
/** Folders ChatGPT, Gemini and Grok may write in besides the tab's own: for an AI of the chat the projects' main folders, Focus's work folder
 *  (branch copies) and the person's workflows; for a participant of a workflow the project its run works in, no other. git: of a branch's copy git's own folder too, for a program whose commands run in a sandbox:
 *  a commit is written there. To the others it is not opened: whoever writes there by hand plants what the next command of git starts. */
export function workDirs(m: Member, git = false): string[] {
  const uniq = new Map<string, string>();
  for (const d of m.worker ? projectDirs(m).flatMap((x) => { const gd = git && gitDirAt(x); return gd ? [x, commonOf(gd)] : [x]; }) : [workRoot(), ...loadProjects().map((p) => p.path), ownRoot()]) if (fs.existsSync(d)) uniq.set(projectKey(d), path.resolve(d));
  return [...uniq.values()];
}
/** Folders that tell programs what to start, in any project: they stay the person's to allow. */
export const GUARDED = [".git", ".agents", ".claude", ".codex", ".gemini", ".grok", ".vscode"];
/** What a scheme brings along, as its run has it: as the person agreed to it, nobody of the run writes there. */
export const frozenOf = (m: Member): string | undefined => (m.worker && !m.worker.home ? path.join(m.worker.dir, "folder") : undefined);
/** The model and effort an AI starts with: the person's pick, a participant's from its scheme; what is not said (or "auto") stays its program's own. */
export function startPick(m: Member): { model?: string; effort?: string } {
  const pick = m.worker ?? tabState(m.tab.id).models?.[m.id];
  return { model: pick?.model, effort: pick?.effort === "auto" ? undefined : pick?.effort };
}
/** An AI that cannot start says why in its terminal and, as that one is hidden, in the chat. */
export function cannotStart(m: Member, why: string, missing = false) {
  log(`${m.kind} [${m.tab.id}:${m.id}]: ${why}`);
  toMember(m, `\x1b[33m${why}\x1b[0m\r\n`);
  if (m.worker) { m.worker.failed(why); return; }
  postToChat(m.tab.id, "focus", `${fullName(m)}: ${why}`, { quiet: true, ...(missing ? { help: m.kind } : {}) });
}
