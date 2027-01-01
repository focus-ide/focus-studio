// Uncommitted work carried between branches and folders: real git, in a temporary folder.
const assert = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");
const { execFileSync } = require("node:child_process");
const { test } = require("node:test");
const { addTab, main, tmp, withGit, withScheme } = require("./setup");

withGit();
process.env.GIT_CONFIG_COUNT = "3"; // the person's own settings must not decide what these tests see
for (const [i, [k, v]] of [["core.autocrlf", "false"], ["protocol.file.allow", "always"], ["user.name", "t"]].entries()) { process.env[`GIT_CONFIG_KEY_${i}`] = k; process.env[`GIT_CONFIG_VALUE_${i}`] = v; }
const W = main("git/workState"), S = main("git/submodules"), R = main("git/repoLock"), { copyOfMain } = main("git/branchCopies");
const git = (dir, ...args) => execFileSync("git", ["-c", "user.email=t@example.com", ...args], { cwd: dir, encoding: "utf8", stdio: "pipe" });
const write = (dir, files) => { for (const [f, text] of Object.entries(files)) { fs.mkdirSync(path.dirname(path.join(dir, f)), { recursive: true }); fs.writeFileSync(path.join(dir, f), text); } };
const save = (dir) => { git(dir, "add", "-A"); git(dir, "commit", "-q", "-m", "x"); };
const repo = (name) => { const d = path.join(tmp, name); fs.mkdirSync(d); git(d, "init", "-q", "-b", "main"); return d; };
const read = (dir, f) => { try { return fs.readFileSync(path.join(dir, f), "utf8"); } catch { return undefined; } };
const status = (dir) => git(dir, "-c", "core.quotepath=false", "status", "--porcelain", "-uall");
const held = async (dir, fn) => { const f = await W.holdFolder(dir); assert.equal(typeof f, "object"); try { return await fn(f); } finally { f.release(); } };

test("a folder goes to another state and back: what is staged, what is not, new and deleted files", async () => {
  const d = repo("state");
  write(d, { "a.txt": "a\n", "b.txt": "b\n", "in/c.txt": "c\n", "Case.txt": "x\n" });
  save(d);
  write(d, { "a.txt": "a staged\n", "new staged.txt": "n\n" });
  git(d, "add", "-A");
  write(d, { "a.txt": "a staged\nand not\n", "новый.txt": "ё\n" });
  fs.rmSync(path.join(d, "in"), { recursive: true });
  const before = status(d);
  await held(d, async (f) => {
    const s = await W.readState(f);
    assert.equal(W.isDirtyState(s), true);
    const other = git(d, "commit-tree", s.base, "-m", "clean").trim();
    assert.deepEqual(await W.layState(f, s.tree, `${other}^{tree}`), { held: [], strays: [] });
    await f.swap();
    assert.equal(read(d, "новый.txt"), undefined);
    assert.equal(read(d, "a.txt"), "a\n");
    assert.equal(read(d, "in/c.txt"), "c\n");
    await W.keepState(f, s, "refs/focus/moves/t/main", "label");
  });
  assert.equal(status(d), "");
  await held(d, async (f) => {
    const s = await W.stateOf(d, "refs/focus/moves/t/main");
    assert.equal(s.label, "label");
    await f.fresh();
    await W.layState(f, s.base, s.tree);
    await W.showStaged(f, s.tree, s.index);
    await f.swap();
  });
  assert.equal(status(d), before);
  assert.equal(read(d, "a.txt"), "a staged\nand not\n");
  assert.equal(fs.existsSync(path.join(d, ".git", "index.lock")), false);
});

test("a move stopped half way is put back, a file git ignores in the way is kept", async () => {
  const d = repo("back");
  write(d, { "a.txt": "a\n", ".gitignore": "*.tmp\n" });
  save(d);
  git(d, "checkout", "-q", "-b", "other");
  write(d, { "a.txt": "other\n", "b.txt": "b\n", "c.tmp": "of the branch\n" });
  git(d, "add", "-f", "c.tmp");
  save(d);
  git(d, "checkout", "-q", "main");
  write(d, { "a.txt": "mine\n", "c.tmp": "mine, ignored\n" });
  const to = git(d, "rev-parse", "other^{tree}").trim();
  await held(d, async (f) => {
    const s = await W.readState(f), kept = [];
    write(d, { "a.txt": "mine, later\n" }); // by an editor, after the folder was read
    const r = await W.layState(f, s.tree, to, { kept });
    assert.deepEqual(r, { held: [], strays: ["a.txt", "c.tmp"] });
    assert.equal(read(d, "a.txt"), "other\n");
    assert.equal(read(d, "c.tmp"), "of the branch\n");
    assert.equal(read(path.join(d, ".git", W.KEPT), "c.tmp"), "mine, ignored\n");
    assert.deepEqual([await W.giveUp(f, s.tree, to, [], kept), kept], [[], []]);
  });
  assert.equal(read(d, "a.txt"), "mine, later\n");
  assert.equal(read(d, "c.tmp"), "mine, ignored\n");
  assert.equal(read(d, "b.txt"), undefined);
  assert.equal(status(d), " M a.txt\n");
});

test("a folder of ignored files where the branch has a file, a file where it has a folder, a file only announced to git", async () => {
  const d = repo("ways");
  write(d, { "tool/run.txt": "r\n", ".gitignore": "*.tmp\nout\n" });
  save(d);
  git(d, "checkout", "-q", "-b", "other");
  fs.rmSync(path.join(d, "tool"), { recursive: true });
  write(d, { "tool": "a file\n", "out/list.txt": "of the branch\n" });
  git(d, "add", "-f", "out/list.txt");
  save(d);
  git(d, "checkout", "-q", "main");
  write(d, { "tool/cache.tmp": "ignored\n", "out": "ignored as well\n", "later.txt": "l\n" });
  git(d, "add", "-N", "later.txt");
  const to = git(d, "rev-parse", "other^{tree}").trim();
  await held(d, async (f) => {
    const s = await W.readState(f), kept = [];
    assert.deepEqual((await W.layState(f, s.tree, to, { kept })).held, []);
    assert.deepEqual(["tool", "out/list.txt", "later.txt"].map((p) => read(d, p)), ["a file\n", "of the branch\n", undefined]);
    assert.deepEqual(kept.map((k) => k.p).sort(), ["out", "tool"]);
    assert.deepEqual([await W.giveUp(f, s.tree, to, [], kept), kept], [[], []]);
  });
  assert.deepEqual(["tool/run.txt", "tool/cache.tmp", "out", "later.txt"].map((p) => read(d, p)), ["r\n", "ignored\n", "ignored as well\n", "l\n"]);
  assert.equal(status(d), " A later.txt\n");
});

test("a set-aside work joins the folder's own; a file changed differently in both stays the folder's", async () => {
  const d = repo("join"), long = Array.from({ length: 20 }, (_, i) => `${i}\n`);
  write(d, { "both.txt": long.join(""), "clash.txt": "1\n", "x.txt": "x\n" });
  save(d);
  write(d, { "both.txt": ["first\n", ...long].join(""), "clash.txt": "aside\n", "new.txt": "new\n" });
  const sha = await held(d, async (f) => { const s = await W.readState(f); return W.toStash(f, s, "aside"); });
  assert.match(git(d, "stash", "list"), /aside/);
  git(d, "checkout", "-q", "--", ".");
  fs.rmSync(path.join(d, "new.txt"));
  git(d, "stash", "apply", "-q"); // git takes it as an entry of its own
  assert.equal(status(d), " M both.txt\n M clash.txt\n?? new.txt\n");
  git(d, "checkout", "-q", "--", ".");
  fs.rmSync(path.join(d, "new.txt"));
  write(d, { "both.txt": [...long, "last\n"].join(""), "clash.txt": "mine\n" });
  await held(d, async (f) => {
    const now = await W.readState(f), s = await W.fromStash(d, sha), { tree, clash } = await W.joinTrees(d, s.base, now.tree, s.tree);
    assert.deepEqual(clash, ["clash.txt"]);
    await W.layState(f, now.tree, tree);
    await W.showStaged(f, tree, now.index);
    await f.swap();
  });
  assert.equal(read(d, "both.txt"), ["first\n", ...long, "last\n"].join(""));
  assert.equal(read(d, "clash.txt"), "mine\n");
  assert.equal(status(d), " M both.txt\n M clash.txt\n?? new.txt\n");
});

test("a file of one work and a folder of the other at the same place do not go together", async () => {
  const d = repo("swallow");
  write(d, { "a.txt": "a\n" });
  save(d);
  const tree = async (files) => {
    write(d, files);
    const s = await held(d, (f) => W.readState(f));
    for (const f of Object.keys(files)) fs.rmSync(path.join(d, f.split("/")[0]), { recursive: true });
    return s;
  };
  const file = await tree({ thing: "a file\n" }), folder = await tree({ "thing/in.txt": "in a folder\n", "b.txt": "b\n" });
  const names = (t) => git(d, "ls-tree", "-r", "--name-only", t).trim().split("\n");
  const mine = await W.joinTrees(d, file.base, file.tree, folder.tree);
  assert.deepEqual([mine.clash, names(mine.tree)], [["thing/in.txt"], ["a.txt", "b.txt", "thing"]]);
  const theirs = await W.joinTrees(d, file.base, file.tree, folder.tree, "theirs");
  assert.deepEqual([theirs.clash, names(theirs.tree)], [["thing"], ["a.txt", "b.txt", "thing/in.txt"]]);
});

test("a submodule both branches have at the same commit: the work in it, and the commit it stood on, stay with their branch", async () => {
  const lib = repo("lib2"), d = repo("sub2"), at = path.join(d, "lib");
  write(lib, { "a.txt": "one\n" });
  save(lib);
  git(d, "submodule", "add", "-q", lib, "lib");
  save(d);
  git(d, "branch", "other");
  git(at, "checkout", "-q", "--detach");
  write(at, { "a.txt": "a commit on no branch\n" });
  save(at);
  const loose = git(at, "rev-parse", "HEAD").trim(), [from, to] = ["main", "other"].map((b) => git(d, "rev-parse", b).trim());
  write(at, { "a.txt": "and more\n" });
  const jump = async (was, will, on, next) => {
    await held(d, async (f) => {
      const s = await W.readState(f);
      for (const l of await S.leavingSubmodules(f, was, will, s.nested)) await S.keepSubmodule(path.join(d, l.p), on, l.own);
      git(d, "symbolic-ref", "HEAD", `refs/heads/${next}`);
    });
    assert.deepEqual(await S.fillSubmodules(d, will, next), []);
  };
  await jump(from, to, "main", "other");
  assert.equal(read(d, "lib/a.txt"), "one\n");
  assert.equal(status(d), "");
  await jump(to, from, "other", "main");
  assert.equal(git(at, "rev-parse", "HEAD").trim(), loose);
  assert.equal(read(d, "lib/a.txt"), "and more\n");
});

test("a submodule leaves with its branch and comes back with the work in it", async () => {
  const lib = repo("lib"), d = repo("sub"), files = { "a.txt": "one\n", "in/b.txt": "two\n" };
  write(lib, files);
  save(lib);
  write(d, { "readme.txt": "r\n" });
  save(d);
  git(d, "checkout", "-q", "-b", "plain"); // the same folder, ordinary files
  write(path.join(d, "lib"), { "a.txt": "plain\n" });
  save(d);
  git(d, "checkout", "-q", "main");
  git(d, "submodule", "add", "-q", lib, "lib");
  save(d);
  write(path.join(d, "lib"), { "a.txt": "mine\n" });
  fs.appendFileSync(path.join(d, ".git/modules/lib/info/exclude"), "*.tmp\n");
  write(path.join(d, "lib"), { "cache.tmp": "ignored\n" });
  const [from, to] = ["main", "plain"].map((b) => git(d, "rev-parse", b).trim());
  await held(d, async (f) => {
    const s = await W.readState(f), out = await S.leavingSubmodules(f, from, to, s.nested);
    assert.deepEqual(out, [{ p: "lib", own: out[0].own, gone: true }]);
    assert.equal(await S.keepSubmodule(path.join(d, "lib"), "main", out[0].own), true);
    S.moveOut(f, "lib");
    assert.deepEqual((await W.layState(f, s.tree, `${to}^{tree}`)).held, []);
    git(d, "symbolic-ref", "HEAD", "refs/heads/plain");
    await f.swap();
  });
  assert.equal(read(d, "lib/a.txt"), "plain\n");
  assert.equal(status(d), "");
  await held(d, async (f) => {
    const s = await W.readState(f);
    await W.layState(f, s.tree, `${from}^{tree}`);
    git(d, "symbolic-ref", "HEAD", "refs/heads/main");
    await f.swap();
  });
  assert.deepEqual(await S.fillSubmodules(d, "refs/heads/main", "main"), []);
  assert.equal(read(d, "lib/cache.tmp"), "ignored\n");
  assert.equal(read(d, "lib/a.txt"), "mine\n");
  assert.equal(read(d, "lib/in/b.txt"), "two\n");
});

test("a file deleted while its folder is brought to another state does not come back", async () => {
  const d = repo("deleted");
  write(d, { "a.txt": "a\n", "b.txt": "b\n" });
  save(d);
  write(d, { "a.txt": "new\n", "b.txt": "new\n" });
  await held(d, async (f) => {
    const s = await W.readState(f);
    fs.rmSync(path.join(d, "a.txt"));
    assert.deepEqual(await W.layState(f, s.tree, s.base, { stay: true }), { held: [], strays: ["a.txt"] });
  });
  assert.equal(read(d, "a.txt"), undefined);
  assert.equal(read(d, "b.txt"), "b\n");
});

test("an idle copy takes another commit: a file git ignores in the way is moved, not written over", async () => {
  const d = repo("idle"), copy = path.join(tmp, "idle-copy");
  write(d, { ".gitignore": "out/\n*.log\n", "a.cs": "a\n" });
  save(d);
  git(d, "worktree", "add", "-q", "--detach", copy);
  write(copy, { "out": "mine\n", "x.log": "mine\n" });
  write(d, { "out/b.cs": "b\n", "x.log": "theirs\n" });
  git(d, "add", "-f", "out/b.cs", "x.log");
  git(d, "commit", "-q", "-m", "y");
  const head = git(d, "rev-parse", "HEAD").trim();
  fs.appendFileSync(path.join(d, ".git", "info", "exclude"), "out\n");
  await copyOfMain({ id: "t", home: tmp }, d, { dir: copy, clean: true }, head);
  assert.equal(git(copy, "rev-parse", "HEAD").trim(), head);
  assert.equal(read(copy, "out/b.cs"), "b\n");
  assert.equal(read(copy, "x.log"), "theirs\n");
  assert.equal(read(path.join(d, ".git", W.KEPT), "out"), "mine\n");
  assert.equal(read(path.join(d, ".git", W.KEPT), "x.log"), "mine\n");
});

test("whoever writes in the main folder holds a move up, with a branch or without; then he is told, a participant of a run too", async () => {
  const d = repo("looks"), { takeMain } = main("git/mainMove"), { holdWrite } = main("git/holdWrites"), { commandAt } = main("git/commandsAt"), servers = main("servers/servers"), real = [servers.acquireServer, servers.releaseServer];
  Object.assign(servers, { acquireServer: async () => ({ port: 1 }), releaseServer() {} });
  write(d, { "a.txt": "a\n" });
  save(d);
  git(d, "branch", "side"); git(d, "branch", "next");
  const x = addTab("look1", [["m1", "claude", "Ann"]]), t = addTab("look2", [["m1", "claude", "John"], ["m2", "codex", "Bob"], ["m3", "claude", "Elder"]]), [m, gpt, elder] = t.members, typed = [];
  for (const y of [x, t]) Object.assign(y, { repo: d, project: d, thin: false });
  x.branch = "side";
  for (const o of [...x.members, ...t.members]) o.pty = { write: (s) => typed.push([o.id, s]), kill() {} };
  t.members = [m, gpt]; t.workers = [elder];
  elder.worker = { dirs: () => [d], lost: () => "", moved() {} };
  const take = (b) => takeMain(x, d, b, undefined, async () => { x.branch = b; }), on = () => git(d, "branch", "--show-current").trim();
  const waits = async () => { const { now } = await take("side"); return [now.wait.ai, now.wait.what, now.wait.stops]; };
  m.state = elder.state = "busy";
  m.running = new Map([["1", { k: "edit", what: "a.txt", main: true }]]);
  assert.deepEqual(await waits(), ["Claude John", "edit", true]);
  m.running = new Map([["1", { k: "run", what: "make" }]]); // somewhere else
  gpt.busy = true;
  assert.deepEqual(await waits(), ["GPT Bob", "turn", true]); // no hook holds its edits back
  gpt.busy = false;
  elder.running = new Map([["1", { k: "run", what: "make", main: true }]]);
  assert.deepEqual(await waits(), ["Claude Elder", "run", true]);
  elder.running.clear();
  const over = commandAt(d, "Lamp", "Workflow (build)");
  assert.deepEqual(await waits(), ["", "step", false]);
  over();
  // a merge left half done is said at once
  m.running.set("1", { k: "build", main: true });
  fs.writeFileSync(path.join(d, ".git", "MERGE_HEAD"), git(d, "rev-parse", "HEAD"));
  assert.match((await take("side")).message, /merge/);
  fs.rmSync(path.join(d, ".git", "MERGE_HEAD"));
  m.running.clear();
  Object.assign(elder.worker, { dirs: () => [d] });
  elder.running.clear();
  assert.equal(on(), "main");
  // both think: the move goes on, and they are told where they are
  Object.assign(elder.worker, { dirs: () => [], lost: () => "branch main is in no folder" });
  assert.equal((await take("side")).message, undefined);
  assert.equal(on(), "side");
  assert.match(await holdWrite(m, "Edit", path.join(d, "a.txt")), /it is on 'side' now/);
  assert.match(typed.filter(([id]) => id === "m3").map(([, s]) => s).join(""), /'side' was switched to .* out of reach now.*branch main is in no folder/);
  assert.match(await holdWrite(elder, "Edit", path.join(d, "a.txt")), /out of reach now/);
  // so it is with a tab whose own branch lies there: it thinks, and its branch goes to a copy
  Object.assign(t, { branch: "side" });
  assert.deepEqual([(await take("next")).message, on(), t.thin, git(t.project, "branch", "--show-current").trim()], [undefined, "next", true, "side"]);
  [servers.acquireServer, servers.releaseServer] = real;
  for (const y of [x, t]) main("tabs/tabs").tabs.delete(y.id);
  for (let i = 0; i < 100; i++) try { fs.renameSync(d, `${d}-over`); break; } catch { await new Promise((r) => setTimeout(r, 100)); } // (what git does after a move is over)
});

test("a run in a tab without a branch goes along with the branch it works in: its edits too; a move that fails leaves the tab as it was", async () => {
  withScheme();
  const d = repo("along"), { takeMain } = main("git/mainMove"), run = main("flow/run"), places = main("flow/places"), servers = main("servers/servers"), processes = main("core/processes");
  const real = [servers.acquireServer, servers.releaseServer, processes.findExecutable, W.layState];
  Object.assign(servers, { acquireServer: async () => ({ port: 1 }), releaseServer() {} });
  processes.findExecutable = (name) => (name === "node" ? process.execPath : undefined);
  write(d, { "a.txt": "a\n", "where.js": 'console.log(require("path").basename(process.cwd()) + " " + require("fs").readFileSync("a.txt", "utf8"))' });
  save(d);
  git(d, "branch", "side"); git(d, "branch", "next");
  const x = addTab("along1", [["m1", "claude", "Ann"]]), t = addTab("along2", [["m1", "claude", "John"]]), idle = addTab("along3", [["m1", "claude", "Eve"]]);
  for (const y of [x, t, idle]) Object.assign(y, { repo: d, project: d, thin: false });
  for (const y of [t, idle]) write(places.tabRoot(y.home), { "Where.ts": `export default (flow) => {
  const block = flow.block("Where"), task = block.input("Task", { text: true }), at = block.parcel("At", { text: true }), more = block.parcel("More");
  const runs = block.code.does("runs", { command: ["node", "where.js"], timeout: 20, exit: (call, ran) => ({ parcel: at, text: ran.text }) }), reads = block.person.does("reads");
  block.arrow(block.start, runs, task); block.arrow(runs, reads, at); block.arrow(reads, runs, more, { button: "More" }); block.arrow(reads, block.end, block.parcel("Ok"), { button: "Accept" });
};` });
  const until = async (ok) => { for (let i = 0; i < 300 && !ok(); i++) await new Promise((go) => setTimeout(go, 30)); };
  const more = async (l, t) => { const n = l.r.calls.length, open = () => l.r.calls.at(-1); assert.equal(await run.giveByPerson(t.id, open().id, { parcel: "More", text: "" }), ""); await until(() => l.r.calls.length > n + 1 || open().trouble); return open().trouble?.text ?? l.r.givens.at(-1).text.trim(); };
  const [l, l2] = [await run.startRun(t, "Where", "m1", { text: "x", files: [] }), await run.startRun(idle, "Where", "m1", { text: "x", files: [] })];
  await until(() => l.r.calls.length > 1 && l2.r.calls.length > 1);
  assert.deepEqual([l.r.givens.at(-1).text.trim(), l.place.branch], ["along a", "main"]);
  write(d, { "a.txt": "by the run\n", "new.txt": "n\n" });
  const before = status(d), take = (b) => takeMain(Object.assign(x, { branch: b }), d, b, undefined, async () => {});
  // half way it cannot go on: all is put back, and the tab has got no branch
  let once = true;
  W.layState = async (f, ...rest) => { if (once && f.dir === d) { once = false; throw new Error("no room"); } return real[3](f, ...rest); };
  assert.match((await take("side")).message ?? "", /./);
  W.layState = real[3];
  assert.deepEqual([once, t.branch, t.project, git(d, "branch", "--show-current").trim(), status(d)], [false, undefined, d, "main", before]);
  // now it goes: the copy is the tab's, with the edits; nothing is set aside
  assert.equal((await take("side")).message, undefined);
  assert.deepEqual([t.branch, t.thin, git(t.project, "branch", "--show-current").trim(), read(t.project, "a.txt"), read(t.project, "new.txt")], ["main", true, "main", "by the run\n", "n\n"]);
  assert.deepEqual([git(d, "stash", "list"), status(d), read(d, "a.txt"), idle.branch, idle.project], ["", "", "a\n", undefined, d]);
  assert.equal(await more(l, t), `${path.basename(t.project)} by the run`);
  // the run of the other tab stands: the branch is not its own; at the word of the one who leads it goes on in the one that lies there now
  const text = await more(l2, idle);
  assert.match(text, /works with it now: two tabs do not write into one folder\..*goes on in side, .*in a branch of this tab's own/);
  await run.answerByAi(idle.id, "m1", { call: l2.r.calls.at(-1).id, parcel: "", text: "side", files: [], picked: [] });
  await until(() => !l2.r.calls.at(-1).trouble && l2.r.givens.at(-1).parcel === "At");
  assert.deepEqual([l2.r.givens.at(-1).text.trim(), l2.place.branch], ["along a", "side"]);
  run.stopRun(idle.id);
  run.stopRun(t.id);
  for (const y of [t, idle]) run.flowClosed(y.id, false, () => false); // (what it watches would keep the tests from ending)
  [servers.acquireServer, servers.releaseServer, processes.findExecutable] = real;
  for (const y of [x, t, idle]) main("tabs/tabs").tabs.delete(y.id);
  for (let i = 0; i < 100; i++) try { fs.renameSync(d, `${d}-over`); break; } catch { await new Promise((r) => setTimeout(r, 100)); }
});

test("each file moved out of the way of a move cut short is known", () => {
  const at = (n) => path.join(tmp, "kept", n), note = { repo: tmp, stamp: "s1", branch: "b", run: 1, pid: 0, aside: [{ p: "a", at: at("a"), first: true }] };
  write(path.join(tmp, "kept"), { a: "", b: "", c: "" });
  R.noteMove(note);
  for (const [n, copy] of [["a", false], ["b", false], ["c", true], ["back in its place", false]]) R.noteKept(note, { p: n, at: at(n), first: true }, copy);
  const [n] = R.cutMoves();
  assert.deepEqual([n.aside.map((k) => k.p), n.copyAside.map((k) => k.p)], [["a", "b"], ["c"]]);
  R.noteMove(n, true);
  assert.deepEqual(R.cutMoves(), []);
  assert.deepEqual(fs.readdirSync(path.join(tmp, "data")).filter((f) => f.startsWith("moves-")), []);
});
