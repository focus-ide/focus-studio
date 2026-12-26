// Versions of a tab's own folder. Each such folder is a git repository of its own, on this computer only (no remote, never
// pushed). The AIs save a version with duo_version before each "done"; the user looks at an old version in the Result
// frame (a detached worktree under .duo/versions, served on a port of its own) or returns the folder to one. History is
// never rewritten: a return is a new commit, and what the folder had before it is saved first. The projects' branch copies
// that lie in the folder are not its files: they stay out.
import { ipcMain, session, type BrowserWindow, type NativeImage } from "electron";
import * as fs from "fs";
import * as http from "http";
import * as net from "net";
import * as os from "os";
import * as path from "path";
import { git, type GitResult } from "./git";

/** Focus's own identity in such a repository: no person's name or e-mail. */
const GIT_NAME = "Focus";
const MAIL = "duo@focus.local"; // the same one in every version already saved
const IGNORE = [
  "# Focus's own files (the chat, the board, shots, version views) and the usual junk stay out of the versions",
  ".duo/", ".drafts/", "node_modules/", "*.log", ".DS_Store", "Thumbs.db", "",
].join("\n");
/** Every git call here: files byte for byte (no line-ending changes), never a signing prompt, file names unquoted. */
const OPTS = ["-c", "core.autocrlf=false", "-c", "core.safecrlf=false", "-c", "commit.gpgsign=false", "-c", "core.quotepath=false"];
const ident = (who: string) => ({ GIT_AUTHOR_NAME: who, GIT_AUTHOR_EMAIL: MAIL, GIT_COMMITTER_NAME: GIT_NAME, GIT_COMMITTER_EMAIL: MAIL });
const run = (dir: string, args: string[], who?: string) => git(dir, [...OPTS, ...args], who ? ident(who) : undefined);
const errOf = (r: GitResult) =>
  (r.err || r.out).split(/\r?\n/).filter((l) => l.trim() && !/^(warning|hint):/i.test(l)).slice(-3).join(" ").trim() || `git exited with ${r.code}`;
const versionsDir = (dir: string) => path.join(dir, ".duo", "versions");

let gitSeen: { ok: boolean; at: number } | undefined;
/** Whether git is installed (asked once; a missing git is asked again after a minute, in case it was just installed). */
async function hasGit(): Promise<boolean> {
  if (gitSeen && (gitSeen.ok || Date.now() - gitSeen.at < 60_000)) return gitSeen.ok;
  const r = await git(os.homedir(), ["--version"]);
  gitSeen = { ok: r.code === 0 && /git version/i.test(r.out), at: Date.now() };
  return gitSeen.ok;
}

/** One git job at a time per folder (several AIs' versions, a return from the menu). */
const chains = new Map<string, Promise<unknown>>();
function queued<T>(dir: string, fn: () => Promise<T>): Promise<T> {
  const key = path.resolve(dir).toLowerCase();
  const p = (chains.get(key) ?? Promise.resolve()).catch(() => undefined).then(fn);
  chains.set(key, p);
  void p.catch(() => undefined).then(() => { if (chains.get(key) === p) chains.delete(key); });
  return p;
}

/** .duo/ must stay out of the versions (the chat and the board change all the time and are not the task's files). */
function ignoreTabData(dir: string) {
  const f = path.join(dir, ".gitignore");
  try {
    if (!fs.existsSync(f)) { fs.writeFileSync(f, IGNORE); return; }
    const text = fs.readFileSync(f, "utf8");
    if (!/^\/?\.duo\/?[ \t]*$/m.test(text)) fs.writeFileSync(f, text + (text && !text.endsWith("\n") ? "\n" : "") + ".duo/\n");
  } catch { /* read-only: the versions still work, .duo may show up in them */ }
}

/** The folder for temporary things (tabScratch.ts), what the workflows' runs made and the branches' copies lying in the tab's folder (git's linked
 *  worktrees: their .git is a file) stay out of its versions and its status; the list is the repository's own exclude file,
 *  the user's .gitignore is not touched. */
export function hideCopies(dir: string) {
  const file = path.join(dir, ".git", "info", "exclude");
  try {
    if (!fs.existsSync(path.join(dir, ".git"))) return;
    const copies = ["/.tmp/", "/workflow/runs/", ...fs.readdirSync(dir, { withFileTypes: true }).filter((d) => d.isDirectory() && !d.name.startsWith("."))
      .filter((d) => { try { return fs.statSync(path.join(dir, d.name, ".git")).isFile(); } catch { return false; } }).map((d) => `/${d.name}/`)];
    const text = fs.existsSync(file) ? fs.readFileSync(file, "utf8") : "", have = new Set(text.split(/\r?\n/));
    const add = copies.filter((c) => !have.has(c));
    if (!add.length) return;
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, text + (text && !text.endsWith("\n") ? "\n" : "") + add.join("\n") + "\n");
  } catch { /* the copies may show up in the status */ }
}

/** The folder as a repository: made on its first use (git init, the identity, the .gitignore, a first version of what
 *  is there). false: no git, versions are unavailable. */
async function ensureNow(dir: string, first: string): Promise<boolean> {
  if (!(await hasGit()) || !fs.existsSync(dir)) return false;
  if (!fs.existsSync(path.join(dir, ".git"))) {
    let r = await run(dir, ["init", "-q", "-b", "main"]);
    if (r.code !== 0) r = await run(dir, ["init", "-q"]); // a git older than 2.28 has no -b
    if (r.code !== 0) return false;
    // the AIs' own commits work on a computer without git settings, never ask for a signing key, keep line endings
    for (const [k, v] of [["user.name", GIT_NAME], ["user.email", MAIL], ["commit.gpgsign", "false"], ["core.autocrlf", "false"]])
      await run(dir, ["config", k, v]);
  }
  ignoreTabData(dir);
  if ((await run(dir, ["rev-parse", "--verify", "--quiet", "HEAD"])).code !== 0) await commitNow(dir, GIT_NAME, first);
  return true;
}

export type Saved = { hash: string; files: number } | { nothing: true } | { error: string };
/** Everything of the folder as a new commit (git add -A; addAll false: the index as it is); nothing changed: no commit. */
async function commitNow(dir: string, who: string, message: string, addAll = true): Promise<Saved> {
  hideCopies(dir);
  const add = addAll ? await run(dir, ["add", "-A"]) : undefined;
  if (add && add.code !== 0) return { error: errOf(add) };
  const born = (await run(dir, ["rev-parse", "--verify", "--quiet", "HEAD"])).code === 0;
  if (born && (await run(dir, ["diff", "--cached", "--quiet"])).code === 0) return { nothing: true };
  const c = await run(dir, ["commit", "-q", "-m", message], who);
  if (c.code !== 0) return { error: errOf(c) };
  const hash = (await run(dir, ["rev-parse", "--short", "HEAD"])).out.trim();
  const files = (await run(dir, ["diff-tree", "-r", "--root", "--no-commit-id", "--name-only", "HEAD"])).out.split("\n").filter((l) => l.trim()).length;
  return { hash, files };
}

/** Version folders (.duo/versions/*) go: as git worktrees, and a folder git no longer knows as plain files. Only them. */
async function dropViewsNow(dir: string) {
  const base = versionsDir(dir);
  let names: string[] = [];
  try { names = fs.readdirSync(base); } catch { return; }
  const repo = fs.existsSync(path.join(dir, ".git"));
  for (const n of names) {
    const p = path.join(base, n);
    if (repo) await run(dir, ["worktree", "remove", "--force", p]);
    try { fs.rmSync(p, { recursive: true, force: true }); } catch { /* held by a program: the next open removes it */ }
  }
  if (repo) await run(dir, ["worktree", "prune"]);
  try { fs.rmdirSync(base); } catch { /* something stayed */ }
}

/** A tab opened (a new one or an earlier one without versions): its repository is made if missing; version folders left
 *  by a tab closed while it showed an old version go. */
export function ensure(dir: string, first: string): Promise<boolean> {
  return queued(dir, async () => {
    const ok = await ensureNow(dir, first);
    await dropViewsNow(dir);
    hideCopies(dir);
    return ok;
  });
}

/** duo_version: the folder as a new version; who = the author shown in the list (the AI's name). */
export function save(dir: string, who: string, message: string, first: string): Promise<Saved> {
  return queued(dir, async () => (await ensureNow(dir, first)) ? commitNow(dir, who, message) : { error: "no git" });
}

export interface Version { hash: string; short: string; at: number; who: string; text: string; files: number }
/** The versions, newest first: time, author, message, files changed. */
export async function list(dir: string, max = 300): Promise<Version[]> {
  if (!fs.existsSync(path.join(dir, ".git"))) return [];
  const r = await run(dir, ["log", `-n${max}`, "--format=%x1e%H%x1f%h%x1f%at%x1f%an%x1f%s", "--name-only"]);
  if (r.code !== 0) return [];
  return r.out.split("\x1e").filter((s) => s.trim()).map((rec) => {
    const [head, ...rest] = rec.split("\n");
    const [hash, short, at, who, ...subj] = head.split("\x1f");
    return { hash, short, at: Number(at) * 1000, who, text: subj.join(" ").trim(), files: rest.filter((l) => l.trim()).length };
  });
}

const fullOf = async (dir: string, hash: string) =>
  /^[0-9a-f]{4,64}$/i.test(hash) ? (await run(dir, ["rev-parse", "--verify", "--quiet", `${hash}^{commit}`])).out.trim() : "";

/** Returns the folder to a version as a new commit: what it has now is saved first (auto), then its tracked files become
 *  the version's (files added since go, ignored ones like node_modules stay), then the commit "back". */
export function restore(dir: string, hash: string, first: string, auto: string, back: (short: string) => string):
  Promise<{ hash: string; before: string; at: number; text: string } | { same: true } | { error: string }> {
  return queued(dir, async () => {
    if (!(await ensureNow(dir, first))) return { error: "no git" };
    const full = await fullOf(dir, hash);
    if (!full) return { error: `no version ${hash}` };
    const was = await commitNow(dir, GIT_NAME, auto);
    if ("error" in was) return was;
    const before = (await run(dir, ["rev-parse", "--short", "HEAD"])).out.trim(); // the folder as it was, saved
    const r = await run(dir, ["read-tree", "-u", "--reset", full]);
    if (r.code !== 0) return { error: errOf(r) };
    const info = (await run(dir, ["log", "-1", "--format=%h%x1f%at%x1f%s", full])).out.trim().split("\x1f");
    // exactly the version's files (the index read-tree set): its own .gitignore may not hide what the current one did
    const made = await commitNow(dir, GIT_NAME, back(info[0] || full.slice(0, 7)), false);
    ignoreTabData(dir); // a version from before .duo/ was ignored: the line comes back for the next versions
    if ("error" in made) return made;
    if ("nothing" in made) return { same: true };
    return { hash: info[0] || full.slice(0, 7), before, at: Number(info[1]) * 1000, text: info[2] ?? "" };
  });
}

// ---------- an old version in the user's Result frame: a detached worktree, served on its own port ----------

interface View { dir: string; server: http.Server; port: number }
const views = new Map<string, View>(); // by tab id

function serve(root: string, mime: Record<string, string>): Promise<{ server: http.Server; port: number }> {
  return new Promise((resolve, reject) => {
    const srv = http.createServer((req, res) => {
      let rel = "";
      try { rel = decodeURIComponent(new URL(req.url ?? "/", "http://x").pathname); } catch { /* a bad address: 404 */ }
      let file = path.resolve(root, "." + rel);
      if (!rel || (file !== root && !file.startsWith(root + path.sep)) || (req.method !== "GET" && req.method !== "HEAD")) {
        res.writeHead(404).end();
        return;
      }
      try { if (fs.statSync(file).isDirectory()) file = path.join(file, "index.html"); } catch { /* missing: 404 below */ }
      fs.stat(file, (err, st) => {
        if (err || !st.isFile()) { res.writeHead(404, { "Content-Type": "text/plain" }).end("not found"); return; }
        res.writeHead(200, { "Content-Type": mime[path.extname(file).toLowerCase()] ?? "application/octet-stream",
          "Content-Length": st.size, "Cache-Control": "no-store" });
        if (req.method === "HEAD") res.end(); else fs.createReadStream(file).on("error", () => res.destroy()).pipe(res);
      });
    });
    srv.on("error", reject);
    srv.listen(0, "127.0.0.1", () => resolve({ server: srv, port: (srv.address() as net.AddressInfo).port }));
  });
}

function stopView(id: string) {
  const v = views.get(id);
  if (!v) return undefined;
  views.delete(id);
  try { v.server.closeAllConnections(); v.server.close(); } catch { /* closed */ }
  // its page's own storage (a port of its own) is not kept
  void session.defaultSession.clearStorageData({ origin: `http://127.0.0.1:${v.port}` }).catch(() => undefined);
  return v;
}

/** A closed tab: its version server goes (its folders go at the tab's next opening). */
export function forget(id: string) { stopView(id); }

// ---------- the window's side ----------

export interface VersionsHost {
  /** Versions turned on in the settings (off by default): no repository, no duo_version, no Versions menu. */
  on(): boolean;
  /** The tab's own folder; undefined: no such tab. */
  dirOf(id: string): string | undefined;
  /** An AI's full name; the AIs in the tab now (their ids). */
  nameOf(id: string, agent: string): string;
  agents(id: string): string[];
  /** The page open in the Result frame: a file (absolute) or an address; undefined: none. */
  pageOf(id: string): string | undefined;
  /** A message to the chat from the user's side: every AI gets it. */
  post(id: string, text: string): void;
  tr(key: string, vars?: Record<string, string | number>): string;
  window(): BrowserWindow | undefined;
  /** The current page as an AI's own copy shows it (when that copy runs), for the cover. */
  copyShot(id: string, agent: string): Promise<NativeImage | undefined>;
  mime: Record<string, string>;
}
type Rect = { x: number; y: number; width: number; height: number };

const when = (ms: number) => {
  const d = new Date(ms), p2 = (x: number) => String(x).padStart(2, "0");
  return `${p2(d.getDate())}.${p2(d.getMonth() + 1)} ${p2(d.getHours())}:${p2(d.getMinutes())}`;
};

/** .duo/cover.jpg: the user's Result frame (when it is on the screen), else an AI's copy of the page, ~480 px wide. */
async function cover(h: VersionsHost, id: string, dir: string, agent: string, rect?: Rect) {
  if (!h.pageOf(id)) return;
  let img: NativeImage | undefined;
  const w = h.window();
  if (rect && w && !w.isDestroyed() && w.isVisible() && !w.isMinimized()) {
    const z = w.webContents.getZoomFactor() || 1;
    img = await w.webContents.capturePage({ x: Math.round(rect.x * z), y: Math.round(rect.y * z),
      width: Math.max(1, Math.round(rect.width * z)), height: Math.max(1, Math.round(rect.height * z)) }).catch(() => undefined);
  }
  for (const a of new Set([agent, ...h.agents(id)])) // its AI's copy, else any other's
    if (!img || img.isEmpty()) img = await Promise.race([h.copyShot(id, a), new Promise<undefined>((r) => setTimeout(r, 8000))]);
  if (!img || img.isEmpty()) return;
  const s = img.getSize(), cw = Math.min(480, s.width);
  const small = cw < s.width ? img.resize({ width: cw, height: Math.max(1, Math.round((s.height * cw) / s.width)), quality: "best" }) : img;
  const file = path.join(dir, ".duo", "cover.jpg"), tmp = `${file}.tmp`;
  try { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(tmp, small.toJPEG(82)); fs.renameSync(tmp, file); }
  catch { try { fs.rmSync(tmp, { force: true }); } catch { /* gone */ } }
}

/** The cover now (a stage is done: the summary was updated), from an AI's running copy of the page. */
export function coverNow(h: VersionsHost, id: string, dir: string) { return cover(h, id, dir, ""); }

export function registerVersions(h: VersionsHost) {
  const first = () => h.tr("versions.first");
  // duo_version: the answer at once; the cover is taken after it
  ipcMain.handle("version-save", async (_e, id: string, agent: string, message: string, rect?: Rect) => {
    const dir = h.dirOf(String(id));
    if (!dir) return "This Focus tab is closed.";
    const who = h.nameOf(String(id), String(agent));
    const line = String(message ?? "").replace(/\s+/g, " ").trim().slice(0, 200);
    if (!line) return "Give the version a message: one line saying what it has.";
    if (!h.on()) return "Versions are turned off in this Focus: nothing was saved. Just post 'done' in the chat.";
    if (!(await hasGit())) return "Versions are unavailable: git is not installed on this computer. Go on without them.";
    const r = await save(dir, who, `${who}: ${line}`, first());
    const ok = rect && typeof rect === "object" ? { x: Number(rect.x) || 0, y: Number(rect.y) || 0, width: Number(rect.width) || 0, height: Number(rect.height) || 0 } : undefined;
    if (!("error" in r)) void cover(h, String(id), dir, String(agent), ok && ok.width > 0 && ok.height > 0 ? ok : undefined).catch(() => undefined);
    if ("error" in r) return `The version was not saved: ${r.error}`;
    if ("nothing" in r) return "Nothing changed since the last version: nothing to save.";
    return `Saved version ${r.hash} (${r.files} file${r.files === 1 ? "" : "s"} changed). The user sees it in the Result frame's ` +
      "Versions menu and may look at it or return the folder to it.";
  });
  // null: versions are off (the menu is not shown at all); false: on, but git is not installed
  ipcMain.handle("versions-has-git", async () => (h.on() ? hasGit() : null));
  ipcMain.handle("versions-list", async (_e, id: string) => {
    const dir = h.dirOf(String(id));
    return dir && (await hasGit()) ? list(dir) : [];
  });
  // "Show": the version's files in .duo/versions/<hash> (a detached worktree) on a port of their own; the page is the one
  // the Result frame has now (its path in the folder), else the version's index.html
  ipcMain.handle("version-view", async (_e, id: string, hash: string) => {
    const dir = h.dirOf(String(id));
    if (!dir || !(await hasGit())) return { error: h.tr("versions.noGit") };
    return queued(dir, async () => {
      const full = await fullOf(dir, String(hash));
      if (!full) return { error: h.tr("versions.missing") };
      const root = path.join(versionsDir(dir), full.slice(0, 10));
      if (!fs.existsSync(path.join(root, ".git"))) {
        try { fs.rmSync(root, { recursive: true, force: true }); } catch { /* checked by git below */ }
        fs.mkdirSync(versionsDir(dir), { recursive: true });
        const r = await run(dir, ["worktree", "add", "--detach", "-f", root, full]);
        if (r.code !== 0) return { error: errOf(r) };
      }
      stopView(String(id));
      const { server, port } = await serve(root, h.mime);
      views.set(String(id), { dir, server, port });
      const cur = h.pageOf(String(id));
      const rel = cur && !/^https?:/i.test(cur) && cur.toLowerCase().startsWith(dir.toLowerCase() + path.sep) ? path.relative(dir, cur) : "";
      const page = [rel, "index.html"].find((p) => p && fs.existsSync(path.join(root, p)) && fs.statSync(path.join(root, p)).isFile());
      const at = Number((await run(dir, ["log", "-1", "--format=%at", full])).out.trim()) * 1000;
      return { short: full.slice(0, 7), at, page: page ?? rel ?? "",
        url: page ? `http://127.0.0.1:${port}/${page.split(path.sep).map(encodeURIComponent).join("/")}` : undefined };
    });
  });
  // "Back to the current": the version's server and the version folders go (only .duo/versions/*)
  ipcMain.handle("version-back", async (_e, id: string) => {
    const v = stopView(String(id));
    const dir = v?.dir ?? h.dirOf(String(id));
    if (dir) await queued(dir, () => dropViewsNow(dir));
  });
  ipcMain.handle("version-restore", async (_e, id: string, hash: string) => {
    const dir = h.dirOf(String(id));
    if (!dir || !(await hasGit())) return { error: h.tr("versions.noGit") };
    const r = await restore(dir, String(hash), first(), h.tr("versions.auto"), (short) => h.tr("versions.backMsg", { hash: short }));
    if ("error" in r) return r;
    if ("same" in r) return { text: h.tr("versions.same"), same: true };
    h.post(String(id), h.tr("versions.chat", { hash: r.hash, when: when(r.at), text: r.text, before: r.before }));
    return { text: "" };
  });
}

/** A tab's folder: its repository is made (or checked) in the background; the tab does not wait. */
export function prepare(dir: string, tr: (key: string) => string) {
  void ensure(dir, tr("versions.first")).catch(() => undefined);
}
