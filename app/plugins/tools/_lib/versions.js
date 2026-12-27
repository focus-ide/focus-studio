// Two versions of one project side by side in a temporary folder: the old one as git has it at a commit, the new one as the
// working folder has it now. The working folder is never written to. Both copies are git clones of the same kind, so a command
// that asks git something behaves alike in both; the new one then gets the changes not committed. For the tools that hold two versions of a project against each other:
// import { versions, command, fill, Cannot } from "../_lib/versions.js"; the reasons (Cannot) and the notes are keys of _lib/texts.json.
import { execFile, spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

/** A reason the versions cannot be made; its message is a key of texts.json. */
export class Cannot extends Error {}

const BIG = 1 << 26;

function git(args, cwd) {
  return new Promise((done) => execFile("git", ["--no-optional-locks", "-c", "core.hooksPath=/dev/null", ...args], { cwd, windowsHide: true, maxBuffer: BIG, env: { ...process.env, GIT_LFS_SKIP_SMUDGE: "1" } }, (e, out, err) => {
    if (e?.code === "ENOENT") return done({ code: -1, missing: true, out: "", err: "" });
    if (e?.code === "ERR_CHILD_PROCESS_STDIO_MAXBUFFER") return done({ code: -1, big: true, out: "", err: "" });
    done({ code: e ? (typeof e.code === "number" ? e.code : -1) : 0, out: String(out ?? ""), err: String(err ?? "") });
  }));
}

/** Runs git and gives its output, or throws the reason it could not. */
async function must(args, cwd, why = "no-copy") {
  const r = await git(args, cwd);
  if (r.missing) throw new Cannot("no-git-program");
  if (r.big) throw new Cannot("too-many-files");
  if (r.code) throw new Cannot(why);
  return r.out;
}

const list = (out) => out.split("\0").filter(Boolean);

/** A folder of the working copy linked into a copy: a junction on Windows needs no rights, a symlink elsewhere. */
function link(from, to) {
  fs.mkdirSync(path.dirname(to), { recursive: true });
  fs.symlinkSync(from, to, process.platform === "win32" ? "junction" : "dir");
}

/** One file of the working folder into the new copy, as git would have it: gone if deleted there, a link as a link (or, where
 *  links cannot be made, as the text of where it points, as git does then), a submodule left alone. */
function take(from, to) {
  let st = null;
  try { st = fs.lstatSync(from); } catch { /* deleted */ }
  if (!st) { fs.rmSync(to, { force: true }); return; }
  if (st.isDirectory()) return;
  fs.mkdirSync(path.dirname(to), { recursive: true });
  if (!st.isSymbolicLink()) { fs.copyFileSync(from, to); return; }
  const where = fs.readlinkSync(from);
  fs.rmSync(to, { force: true });
  try { fs.symlinkSync(where, to); } catch { fs.writeFileSync(to, where); }
}

/** Removes a link and never what it points to; false if it is still there. */
function unlink(p) {
  try { fs.unlinkSync(p); } catch { try { fs.rmdirSync(p); } catch { /* not there */ } }
  try { fs.lstatSync(p); return false; } catch { return true; }
}

/** A folder of ours goes whole, nothing beyond it: a link is taken away itself, never what it leads to; read-only files (git's own are) go too. */
function away(dir) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isSymbolicLink()) { if (!unlink(p)) throw new Error(`${p} stays`); } else if (e.isDirectory()) away(p); else {
      try { fs.unlinkSync(p); } catch { fs.chmodSync(p, 0o666); fs.unlinkSync(p); }
    }
  }
  fs.rmdirSync(dir);
}

/** The names of share that are plain folders inside the project, and the ones refused. */
function shareable(root, share) {
  const ok = [], refused = [];
  for (const name of share) {
    const s = String(name), to = path.resolve(root, s);
    const inside = !path.isAbsolute(s) && !s.split(/[\\/]/).includes("..") && to.startsWith(root + path.sep);
    if (inside && fs.existsSync(to) && fs.lstatSync(to).isDirectory()) ok.push(path.relative(root, to)); else refused.push(s);
  }
  return { ok, refused };
}

/** Makes both versions. base: a commit or branch; empty is HEAD when the folder has changes not committed, else HEAD~1.
 *  Returns { old, now, base: { ref, commit, subject }, changed, notes, remove() }: old and now are the project folder inside
 *  each copy; changed: how many files the new copy took from the working folder; notes: keys of texts.json worth saying. */
export async function versions(project, base, share = []) {
  const top = await git(["rev-parse", "--show-toplevel"], project);
  if (top.missing) throw new Cannot("no-git-program");
  if (top.code) throw new Cannot("no-git");
  const root = path.resolve(top.out.trim()), inner = path.relative(root, path.resolve(project));
  const status = await must(["status", "--porcelain", "-z", "--untracked-files=all"], root, "no-git");
  const ref = base || (status ? "HEAD" : "HEAD~1");
  const commit = (await git(["rev-parse", "--verify", "--quiet", `${ref}^{commit}`], root)).out.trim();
  if (!commit) throw new Cannot("no-base");
  const head = (await must(["rev-parse", "HEAD"], root, "no-base")).trim();
  const subject = (await git(["log", "-1", "--format=%s", commit], root)).out.trim();
  // what the new copy takes from the working folder: files changed against HEAD, and new ones git does not ignore
  const changed = list(await must(["diff", "--name-only", "-z", "--no-renames", "HEAD"], root));
  const added = list(await must(["ls-files", "-z", "--others", "--exclude-standard"], root));
  const notes = [];
  if (fs.existsSync(path.join(root, ".gitmodules"))) notes.push("note.submodules");
  if ((await git(["config", "--bool", "core.sparseCheckout"], root)).out.trim() === "true") notes.push("note.sparse");
  const attrs = path.join(root, ".gitattributes");
  if (fs.existsSync(attrs) && /filter=lfs/.test(fs.readFileSync(attrs, "utf8"))) notes.push("note.lfs");
  const { ok: shared, refused } = shareable(root, share);
  if (shared.length) notes.push("note.shared");
  if (refused.length) notes.push("note.refused");

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "focus-versions-")), old = path.join(dir, "old"), now = path.join(dir, "new");
  const remove = async () => {
    // a program the command left running may still hold a file there for a moment: wait for it, and never fail the answer over it
    for (let k = 0; k < 10; k++) {
      try { away(dir); return true; } catch { if (!fs.existsSync(dir)) return true; await new Promise((ok) => setTimeout(ok, 300)); }
    }
    return false;
  };
  try {
    for (const [side, at] of [[old, commit], [now, head]]) {
      await must(["clone", "--quiet", "--no-checkout", "--shared", root, side], dir);
      await must(["-c", "advice.detachedHead=false", "checkout", "--quiet", "--detach", at], side);
    }
    for (const f of [...changed, ...added]) take(path.join(root, f), path.join(now, f));
    for (const name of shared) for (const side of [old, now]) {
      const to = path.join(side, name);
      if (!fs.existsSync(to)) link(path.join(root, name), to);
    }
  } catch (e) { await remove(); throw e; }
  return { old: path.join(old, inner), now: path.join(now, inner), dir, base: { ref, commit: commit.slice(0, 10), subject }, changed: changed.length + added.length, notes, shared, refused, remove };
}

/** Ends a command and everything it started. */
function stop(p) {
  if (process.platform === "win32") spawn("taskkill", ["/pid", String(p.pid), "/T", "/F"], { windowsHide: true, stdio: "ignore" });
  else try { process.kill(-p.pid, "SIGKILL"); } catch { /* ended already */ }
}

/** A path as one word of the system's shell. */
export const quote = (p) => (process.platform === "win32" ? `"${p}"` : `'${String(p).replace(/'/g, "'\\''")}'`);

/** The command line with its words filled in: {data} - the data files, {node} - the Node that runs Focus's tools. */
export function fill(line, data = []) {
  return line.replace(/\{data\}/g, data.map(quote).join(" ")).replace(/\{node\}/g, quote(process.execPath));
}

const ANSI = /\u001b\[[0-9;?]*[A-Za-z]/g, MOST = 8 << 20;

/** Runs a command line in a folder through the system's shell: { code, out, err, ms, late, missing, cut }. late: it ran past
 *  seconds and was stopped; cut: it printed more than is kept (8 MiB a stream). */
export function command(line, cwd, seconds) {
  return new Promise((done) => {
    const env = { ...process.env, CI: "true", NO_COLOR: "1", FORCE_COLOR: "0" };
    delete env.ELECTRON_RUN_AS_NODE;  // how Focus's own process runs is not the project's business
    if (line.includes(quote(process.execPath))) env.ELECTRON_RUN_AS_NODE = "1";  // {node}: Focus's Node, as Node
    const t0 = process.hrtime.bigint(), p = spawn(line, { cwd, shell: true, windowsHide: true, detached: process.platform !== "win32", env });
    let out = "", err = "", late = false, cut = false;
    const timer = setTimeout(() => { late = true; stop(p); }, seconds * 1000);
    p.stdout.on("data", (d) => { if (out.length < MOST) out += d; else cut = true; });
    p.stderr.on("data", (d) => { if (err.length < MOST) err += d; else cut = true; });
    p.on("error", () => {});
    p.on("close", (code) => {
      clearTimeout(timer);
      const ms = Number(process.hrtime.bigint() - t0) / 1e6;
      // a shell that could not find the program: 127 on Unix, 9009 or "not recognized" on Windows
      const missing = code === 127 || code === 9009 || /is not recognized as an internal or external command|command not found/i.test(err);
      done({ code: code ?? -1, out: out.replace(ANSI, ""), err: err.replace(ANSI, ""), ms, late, missing, cut });
    });
  });
}
