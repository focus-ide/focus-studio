// Git writes: the background reads of the repository are paused around them.
import { projectKey } from "../core/folders";
import { sleep } from "../core/processes";
import { type Tab, tabs } from "../tabs/tabs";
import * as G from "./git";

export const gitPause = new Map<string, number>(); // repository -> writes in progress
export const gitReading = new Map<string, number>(); // repository -> panel reads in flight
export const lastParts = new Map<string, unknown>(); // tab -> last git panel answer (served while git is paused)
export const treeCache = new Map<string, G.TreeCache>(); // tab -> last branch tree and the tips it was built for
export const repoOf = (t: Tab) => t.repo ?? t.project;
export const gitPausedFor = (t: Tab) => gitPause.has(projectKey(repoOf(t)));
const portsOfRepo = (repo: string) =>
  [...new Set([...tabs.values()].filter((t) => t.port && projectKey(repoOf(t)) === projectKey(repo)).map((t) => t.port))];
const pauseServers = (repo: string, ms: number) => Promise.all(portsOfRepo(repo).map((p) =>
  fetch(`http://127.0.0.1:${p}/git-pause?ms=${ms}`, { method: "POST", signal: AbortSignal.timeout(15000) }).catch(() => undefined)));

/**
 * Pause the repository's background git reads (git panels of all its tabs, map servers) before a write; the servers
 * answer once their running git command has finished, so nothing is killed in the middle of a git command.
 */
export async function pauseGit(repo: string) {
  const key = projectKey(repo);
  gitPause.set(key, (gitPause.get(key) ?? 0) + 1);
  await pauseServers(repo, 120_000); // expires by itself if Focus never says "go on"
  const end = Date.now() + 5000;
  while ((gitReading.get(key) ?? 0) > 0 && Date.now() < end) await sleep(50);
}

export function resumeGit(repo: string) {
  const key = projectKey(repo);
  const n = (gitPause.get(key) ?? 1) - 1;
  if (n > 0) { gitPause.set(key, n); return; }
  gitPause.delete(key);
  void pauseServers(repo, 0);
}

export async function withGitPaused<T>(repo: string, fn: () => Promise<T>): Promise<T> {
  await pauseGit(repo);
  try { return await fn(); } finally { resumeGit(repo); }
}
