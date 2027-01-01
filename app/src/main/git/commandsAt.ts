// Commands that workflows run in the folders of projects: while one is at work no branch is moved into or out of its folder, and a copy is not removed under it.
import { inFolder } from "../core/folders";

interface Command { dir: string; title: string; what: string; at: number }
const all = new Set<Command>();
/** A command begins in a folder. What comes back says that it is over. */
export function commandAt(dir: string, title: string, what: string): () => void {
  const c: Command = { dir, title, what, at: Date.now() };
  all.add(c);
  return () => { all.delete(c); };
}
/** One that is at work in any of these folders. */
export const commandIn = (dirs: string[]): Command | undefined => [...all].find((c) => dirs.some((d) => inFolder(d, c.dir)));
