// What the start of any AI's program needs: its environment, the folders it may work in, the word when it cannot start.
import * as fs from "fs";
import * as path from "path";
import type { AiPick } from "../../tabTypes";
import { postToChat } from "../chat/chatMessages";
import { projectKey } from "../core/folders";
import { log } from "../core/log";
import { loadProjects } from "../projects/projects";
import { workRoot } from "../projects/workFolder";
import { fullName, type Member } from "../tabs/tabs";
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
/** Folders ChatGPT may write in besides the tab's own: the projects' main folders and Focus's work folder (branch copies). */
export function workDirs(): string[] {
  const uniq = new Map<string, string>();
  for (const d of [workRoot(), ...loadProjects().map((p) => p.path)]) if (fs.existsSync(d)) uniq.set(projectKey(d), path.resolve(d));
  return [...uniq.values()];
}
/** An AI that cannot start says why in its terminal and, as that one is hidden, in the chat. */
export function cannotStart(m: Member, why: string, missing = false) {
  log(`${m.kind} [${m.tab.id}:${m.id}]: ${why}`);
  toMember(m, `\x1b[33m${why}\x1b[0m\r\n`);
  postToChat(m.tab.id, "focus", `${fullName(m)}: ${why}`, { quiet: true, ...(missing ? { help: m.kind } : {}) });
}
