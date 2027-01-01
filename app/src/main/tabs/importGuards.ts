// What an archive may not bring into a tab, whoever made it: paths that lead out of the tab's new folder or to another computer, and ways to a git folder
// whose settings the import would not see (git starts the programs they name). No electron here.
import * as fs from "fs";
import * as path from "path";
import { inFolder, isWide } from "../core/folders";

// ---------- paths ----------

/** A path to another computer: to ask whether it is there is to call on that one already, with the user's sign-in, and may take very long. */
export const isNetwork = (p: string) => /^[\s"']*(?:[\\/]{2}|file:(?!\/\/\/[^\\/]))/i.test(p);
/** The last name in a path. */
export const nameIn = (p: string) => p.split(/[\\/"']+/).filter((x) => !/^[.\s]*$/.test(x)).at(-1) ?? "";

/** The same with every path to another computer cut down to its name (nothing is taken out of a list: others go by its places). The words of messages stay as written. */
export function withoutNetwork(v: unknown): unknown {
  if (typeof v === "string") return isNetwork(v) ? nameIn(v) : v;
  if (Array.isArray(v)) return v.map(withoutNetwork);
  return v && typeof v === "object" ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, k === "text" || k === "title" ? x : withoutNetwork(x)])) : v;
}

/** A project out of an archive that is none: another computer's, or a folder around everything or around the tab itself (the tab's tools and pages would have all of it). */
export function noProject(p: string, dir: string): boolean {
  const at = path.resolve(dir, p);
  return !inFolder(dir, at) && (isNetwork(at) || isWide(at) || inFolder(at, dir));
}

/** What the Result frame showed, out of an archive: files of the tab's folder alone, for a page there can read what it is shown beside. (A page of a local address is no file.) */
export function ownResult(st: Record<string, unknown>, dir: string) {
  const r = st.result as { target?: unknown; device?: unknown; windows?: unknown } | undefined;
  if (!r || typeof r !== "object") { delete st.result; return; }
  const own = (p: unknown) => {
    if (typeof p !== "string") return false;
    const t = p.trim().replace(/^["']|["']$/g, ""), at = path.resolve(dir, t); // (as the frame takes it)
    return /^https?:\/\/(127\.0\.0\.1|localhost|\[::1\])(:\d+)?(\/|$)/i.test(t) || (!!t && !/^file:/i.test(t) && inFolder(dir, at) && fs.existsSync(at));
  };
  const windows = (Array.isArray(r.windows) ? r.windows : []).filter((w) => w && own(w.path))
    .map((w) => ({ path: w.path, label: String(w.label ?? ""), ...(Array.isArray(w.skins) ? { skins: w.skins.filter(own) } : {}) }));
  st.result = { target: own(r.target) ? r.target : "", device: r.device, ...(windows.length ? { windows } : {}) };
}

// ---------- git folders ----------

/** The short name Windows has for ".git": a folder called so would be laid into the real one. */
const SHORT = /(?:^|\/)git~\d+(?:\/|$)/i;
/** What a repository keeps of a copy of a branch or of a submodule: the import sees the settings in there. */
const PART = /(?:^|\/)\.git\/(?:worktrees\/[^/]+|modules\/.+)$/i;
const SETTINGS = /(?:^|\/)\.git\/(?:(?:modules|worktrees)\/.+\/)?config(?:\.worktree)?$/i;
/** It sends git to the settings of another folder. */
const COMMON = /(?:^|\/)\.git\/(?:(?:modules|worktrees)\/.+\/)?commondir$/i;
const OF_COPY = /(?:^|\/)\.git\/(?:modules\/.+\/)?worktrees\/[^/]+\/(commondir|gitdir)$/i;
/** The file by which a copy of a branch or a submodule names its git folder. */
export const DOT_GIT = /(?:^|\/)\.git$/i;
/** In the git folder of a copy: where the copy is. */
export const namesCopy = (plain: string) => OF_COPY.exec(plain)?.[1].toLowerCase() === "gitdir";

/** The git folders of an archive, by the names of all that it holds (from the tab's folder, with "/"). */
export class GitFolders {
  private readonly all = new Set<string>();
  /** Folders that git takes for a repository without their being called .git. */
  private readonly bare = new Set<string>();
  /** One of the names is the short one of a git folder. */
  readonly short: boolean;
  constructor(names: string[]) {
    this.short = names.some((n) => SHORT.test(n));
    for (const name of names) for (let n = name.toLowerCase().replace(/\/$/, ""); n && !this.all.has(n); n = n.slice(0, Math.max(0, n.lastIndexOf("/")))) this.all.add(n);
    for (const n of this.all) if (n === "head" || n.endsWith("/head")) { const d = n.slice(0, -4); if (this.all.has(`${d}objects`) || this.all.has(`${d}commondir`)) this.bare.add(d); }
  }
  /** The name as it is in a repository whose git folder is called .git. */
  plain(rel: string): string {
    if (!this.bare.size) return rel;
    for (let i = 0; ; i = rel.indexOf("/", i) + 1) {
      const d = rel.slice(0, i);
      if (/(?:^|\/)\.git\/$/i.test(d)) return rel;
      if (this.bare.has(d.toLowerCase())) return `${d}.git/${rel.slice(i)}`;
      if (rel.indexOf("/", i) < 0) return rel;
    }
  }
  /** A file of this name right in a git folder, however that is called. */
  private inGit(rel: string, name: RegExp, known: RegExp): boolean {
    const i = rel.lastIndexOf("/") + 1;
    return name.test(rel.slice(i)) && (known.test(this.plain(rel)) || this.bare.has(rel.slice(0, i).toLowerCase()));
  }
  /** The settings of a repository. */
  settings(rel: string): boolean { return this.inGit(rel, /^config(\.worktree)?$/i, SETTINGS); }
  /** This file leads git to the settings of another folder. That of a branch's copy may: it says where its repository is, two folders up. */
  leads(rel: string): "" | "copy" | "stray" { return !this.inGit(rel, /^commondir$/i, COMMON) ? "" : OF_COPY.test(this.plain(rel)) ? "copy" : "stray"; }
  /** The git folder that a .git file (of a copy, of a submodule) names, from the tab's folder; home: where that was when the archive was made. "": it did not come along.
   *  undefined: it is no part of a repository here, but any folder of the archive. */
  named(file: string, text: string, home: string): string | undefined {
    const to = /^gitdir: (.+?)\s*$/.exec(text)?.[1].replace(/\\/g, "/"), was = `${home.replace(/\\/g, "/").replace(/\/+$/, "")}/`;
    if (!to) return undefined;
    const whole = /^(?:[a-z]:)?\//i.test(to), inside = was.length > 1 && to.toLowerCase().startsWith(was.toLowerCase());
    const at = (whole ? (inside ? path.posix.normalize(to.slice(was.length)) : "") : path.posix.join(path.posix.dirname(file), to)).replace(/\/+$/, ""), k = at.toLowerCase();
    if (!at || !this.all.has(k)) return "";
    return PART.test(this.plain(at)) && this.all.has(`${k}/head`) ? at : undefined;
  }
}
