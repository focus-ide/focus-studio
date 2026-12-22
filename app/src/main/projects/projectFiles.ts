// Files of a project for the window and the map: reading one at a revision, lists for mentions, pasted images.
import { app, ipcMain } from "electron";
import { execFile } from "child_process";
import * as fs from "fs";
import * as path from "path";
import * as G from "../git/git";
import { tabOf, tabs } from "../tabs/tabs";

/** Read a project file for views; refuses paths outside the project. */
/** File text at a git revision (":" = index); path stays inside the project. */
function readFileAtRev(project: string, file: string, rev: string): Promise<string> {
  const root = path.resolve(project);
  const rel = path.relative(root, path.resolve(root, file));
  if (!rel || rel.startsWith("..") || path.isAbsolute(rel) || /^-/.test(rev)) return Promise.reject(new Error("bad path"));
  const spec = `${rev === ":" ? "" : rev}:./${rel.split(path.sep).join("/")}`;
  return new Promise((resolve, reject) =>
    execFile("git", ["show", spec], { cwd: root, maxBuffer: 16 * 1024 * 1024, encoding: "utf8" }, (err, out) => {
      if (!err) return resolve(out);
      // No such file at a real revision (deleted there / not yet added): empty text, so a diff shows it all removed.
      if (rev === ":") return reject(err);
      execFile("git", ["rev-parse", "--verify", "--quiet", `${rev}^{commit}`], { cwd: root }, (e2) => (e2 ? reject(err) : resolve("")));
    }));
}

function readProjectFile(project: string, file: string): string {
  const root = path.resolve(project);
  const full = path.resolve(root, file);
  const rel = path.relative(root, full);
  if (!rel || rel.startsWith("..") || path.isAbsolute(rel)) throw new Error("outside the project");
  const st = fs.statSync(full);
  if (st.size > 4 * 1024 * 1024) throw new Error("file too large");
  return fs.readFileSync(full, "utf8");
}

/** Pasted/dropped images live in the app data folder, never in the project. */
export function saveImage(bytes: Buffer, ext: string): string {
  const dir = path.join(app.getPath("userData"), "paste");
  fs.mkdirSync(dir, { recursive: true });
  const clean = (ext || "png").replace(/[^a-z0-9]/gi, "").toLowerCase() || "png";
  const file = path.join(dir, `img-${new Date().toISOString().replace(/[:.]/g, "-")}-${Math.random().toString(36).slice(2, 6)}.${clean}`);
  fs.writeFileSync(file, bytes);
  return file;
}

/** Path for an @-mention: relative inside the project, absolute outside. */
function mentionPath(project: string, abs: string): string {
  const rel = path.relative(path.resolve(project), path.resolve(abs));
  return !rel || rel.startsWith("..") || path.isAbsolute(rel) ? abs : rel.split(path.sep).join("/");
}

const skipDirs = new Set(["node_modules", "bin", "obj", "library", "temp", ".git", ".godot", ".vs", ".idea", "logs", "build", "builds", "dist", "out"]);
const fileCache = new Map<string, { at: number; files: Promise<string[]> }>();
const FILES_MAX = 150_000;

/** Project files for @-completion (kept for 15 s): what git knows of and what it does not ignore; a folder without git is
 *  walked. */
function listFiles(project: string): Promise<string[]> {
  const hit = fileCache.get(project);
  if (hit && Date.now() - hit.at < 15_000) return hit.files;
  const files = findFiles(project);
  fileCache.set(project, { at: Date.now(), files });
  return files;
}
async function findFiles(project: string): Promise<string[]> {
  // -t: "S" is a file a thin copy has not checked out
  const r = await G.git(project, ["ls-files", "-z", "-t", "--cached", "--others", "--exclude-standard"]);
  if (r.code === 0 && r.out) return [...new Set(r.out.split("\0").filter((l) => l && l[0] !== "S").map((l) => l.slice(2)))].slice(0, FILES_MAX);
  const files: string[] = [];
  const stack = [""];
  while (stack.length && files.length < FILES_MAX) {
    const rel = stack.pop()!;
    let entries: fs.Dirent[] = [];
    try { entries = await fs.promises.readdir(path.join(project, rel), { withFileTypes: true }); } catch { continue; }
    for (const e of entries) {
      const r = rel ? `${rel}/${e.name}` : e.name;
      if (e.isDirectory()) {
        if (!skipDirs.has(e.name.toLowerCase())) stack.push(r);
      } else files.push(r);
    }
  }
  return files;
}

export function registerFilesIpc() {
  ipcMain.handle("read-file", (_e, id: string, file: string, rev?: string) => {
    const tab = tabs.get(id);
    if (!tab) throw new Error("no tab");
    return rev ? readFileAtRev(tab.project, file, rev) : readProjectFile(tab.project, file);
  });
  // Ghost cards of the change map: what a click on C# code points at, callers of a method - the tab's server answers
  // from its Roslyn index (GET /code/at, /code/callers). Asked here, not from the page: the server sends no CORS headers.
  ipcMain.handle("code-query", async (_e, id: string, what: string, args: Record<string, string | number>) => {
    const tab = tabs.get(id);
    if (!tab || !tab.port) return { kind: "none", reason: "no server" };
    if (what !== "at" && what !== "callers") return { kind: "none", reason: "unknown query" };
    const q = new URLSearchParams();
    for (const [k, v] of Object.entries(args ?? {})) if (v != null) q.set(k, String(v));
    try {
      const r = await fetch(`http://127.0.0.1:${tab.port}/code/${what}?${q}`, { signal: AbortSignal.timeout(30000) });
      return await r.json();
    } catch (e) { return { kind: "none", reason: String((e as Error)?.message ?? e) }; }
  });
  // Asset previews: file bytes at a revision (no rev = the working copy); an LFS object is downloaded only with fetch.
  ipcMain.handle("read-bytes", async (_e, id: string, file: string, rev?: string, fetch?: boolean) => {
    const tab = tabs.get(id);
    if (!tab) return { error: "no tab" };
    const root = path.resolve(tab.project);
    const rel = path.relative(root, path.resolve(root, file));
    if (!rel || rel.startsWith("..") || path.isAbsolute(rel) || (rev && /^-/.test(rev))) return { error: "bad path" };
    try {
      return await G.readFileBytes(root, rel.split(path.sep).join("/"), rev || undefined, path.join(app.getPath("userData"), "lfs-cache"), !!fetch);
    } catch (e) { return { error: e instanceof Error ? e.message : String(e) }; }
  });
  ipcMain.handle("save-image", (_e, bytes: Uint8Array, ext: string) => saveImage(Buffer.from(bytes), ext));
  ipcMain.handle("mention-path", (_e, id: string, abs: string) => mentionPath(tabOf(id).home, abs)); // the AIs work in the tab's own folder
  ipcMain.handle("list-files", (_e, id: string) => listFiles(tabOf(id).project));
}
