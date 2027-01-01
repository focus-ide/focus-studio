// A jump that waits for whoever writes in the main folder, and one that leaves a file a program holds: real git, in a temporary folder.
const assert = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");
const { execFileSync, spawn } = require("node:child_process");
const { after, test } = require("node:test");
const { addTab, main, tmp, withGit } = require("./setup");

withGit();
process.env.GIT_CONFIG_COUNT = "2"; // the person's own settings must not decide what these tests see
for (const [i, [k, v]] of [["core.autocrlf", "false"], ["user.name", "t"]].entries()) { process.env[`GIT_CONFIG_KEY_${i}`] = k; process.env[`GIT_CONFIG_VALUE_${i}`] = v; }
const { askJump, jumpTo } = main("git/jump"), { openBranch } = main("git/openBranch"), { cancelWait, stopHolder } = main("git/moveWaits"), { doingOfCommand } = main("members/memberState"), { tabs } = main("tabs/tabs");
const { tabState } = main("chat/chatState");
Object.assign(main("servers/servers"), { acquireServer: async () => ({ port: 1 }), releaseServer() {} });
/** What the window is told: branches on their way, errors. */
const told = [];
main("core/appState").setWin({ webContents: { send: (...a) => { if (a[0] === "branch-way" || a[0] === "tab-jump") told.push(a); } }, isDestroyed: () => false });

const git = (dir, ...args) => execFileSync("git", ["-c", "user.email=t@example.com", ...args], { cwd: dir, encoding: "utf8", stdio: "pipe" });
const write = (dir, files) => { for (const [f, text] of Object.entries(files)) { fs.mkdirSync(path.dirname(path.join(dir, f)), { recursive: true }); fs.writeFileSync(path.join(dir, f), text); } };
const later = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (ok, what) => { for (let i = 0; i < 400; i++) { if (ok()) return; await later(50); } assert.fail(`never came: ${what ?? ok}`); };
const on = (d) => git(d, "branch", "--show-current").trim();
const chat = (t) => tabState(t.id).msgs.map((m) => m.text).join("\n");
/** What the tab shows of its move: what it waits for. */
const shown = (t) => { const last = told.filter(([n, ids, way]) => n === "branch-way" && ids.includes(t.id) && way.tab === t.id).at(-1); return last && !last[3] && last[2].step === "wait" ? last[2].wait : undefined; };

let n = 0;
/** A project with branches main (in its folder), side, next; the tab X in a copy with side, the tab T in the main folder (branch: with main as its own). */
async function project(branch) {
  const d = path.join(tmp, `p${++n}`);
  fs.mkdirSync(d);
  git(d, "init", "-q", "-b", "main");
  write(d, { "a.txt": "a\n" });
  git(d, "add", "-A"); git(d, "commit", "-q", "-m", "x");
  git(d, "branch", "side"); git(d, "branch", "next");
  const x = addTab(`x${n}`, [["m1", "claude", "Ann"], ["m2", "codex", "Kim"]]), t = addTab(`t${n}`, [["m1", "claude", "John"], ["m2", "codex", "Bob"]]);
  for (const y of [x, t]) { Object.assign(y, { repo: d, project: d, thin: false, placed: true, typed: [] }); for (const m of y.members) m.pty = { write: (s) => y.typed.push([m.id, s]), kill() {} }; }
  if (branch) t.branch = "main";
  assert.equal((await openBranch(x.id, "side", false, undefined, false, "m1")).there, true);
  assert.deepEqual([x.thin, on(x.project), on(d)], [true, "side", "main"]);
  const [john, bob] = t.members, build = (cmd = "bash build.sh") => { john.state = "busy"; john.running = new Map([["1", { ...doingOfCommand(cmd), main: true, at: Date.now() }]]); };
  return { d, x, t, john, bob, build };
}
after(() => tabs.clear());

test("an AI that thinks, reads or works elsewhere does not hold a jump up, whoever's branch leaves", async () => {
  const { d, x, t, john } = await project(true);
  Object.assign(john, { state: "wait", running: new Map([["1", { ...doingOfCommand(`cd ${d}; R=0a1b; git grep x $R`), main: true }], ["2", doingOfCommand("bash phone.sh")]]) });
  assert.equal(await jumpTo(x.id), undefined);
  assert.deepEqual([on(d), on(t.project), t.thin], ["side", "main", true]);
});

test("a build in the main folder is waited for, then the jump goes on by itself", async () => {
  const { d, x, t, john, build } = await project(true);
  build();
  const jump = jumpTo(x.id);
  await until(() => shown(x));
  assert.deepEqual([shown(x).what, shown(x).cmd, shown(x).here, shown(x).stops, shown(t)], ["build", "bash build.sh", false, true, undefined]);
  assert.ok(!main("git/repoLock").repoBusy(d) && !main("git/repoLock").moving.size); // the project is free meanwhile
  await later(400);
  assert.equal(on(d), "main");
  john.running.clear();
  assert.equal(await jump, undefined);
  assert.deepEqual([on(d), on(t.project), told.filter(([w]) => w === "tab-jump").length], ["side", "main", 0]);
});

test("the AI that asked is answered at once and hears of the end in the chat; its own turn is one like the others then", async () => {
  const { d, x, john, build } = await project(true), [ann, kim] = x.members;
  build();
  kim.busy = true;
  const r = await askJump(x.id, "m2");
  assert.match(r.text, /NOT on branch 'side' yet: the move waits, in the tab .* Claude John runs a build in the project's main folder \(bash build\.sh\).*end your turn/);
  assert.deepEqual([r.error, r.there], [undefined, undefined]);
  john.running.clear();
  await until(() => shown(x)?.what === "turn");
  assert.deepEqual([shown(x).ai, shown(x).here, on(d)], ["GPT Kim", true, "main"]);
  kim.busy = false;
  await until(() => on(d) === "side" && /main folder is on branch side now/.test(chat(x)));
  assert.notEqual(kim.knows.get("") ?? 0, x.moves); // it learns the new folder from the chat
  assert.equal(ann.pty !== undefined, true);
});

test("the person cancels a jump that waits", async () => {
  const { d, x, john, build } = await project();
  build();
  await askJump(x.id, "m1");
  await until(() => shown(x));
  cancelWait(x.id);
  await until(() => /switch to branch side is cancelled/.test(chat(x)));
  assert.equal(shown(x), undefined);
  john.running.clear();
  await later(700);
  assert.deepEqual([on(d), x.thin], ["main", true]);
});

test("the person interrupts what a jump waits for", async () => {
  const { d, x, t, bob } = await project(true);
  bob.busy = true;
  const jump = jumpTo(x.id);
  await until(() => shown(x));
  assert.equal(shown(x).what, "turn");
  stopHolder(x.id, "something else"); // not what the person saw
  assert.deepEqual(t.typed, []);
  stopHolder(x.id, shown(x).key); stopHolder(x.id, shown(x).key);
  assert.deepEqual(t.typed, [["m2", "\x1b"]]); // once
  bob.busy = false;
  assert.equal(await jump, undefined);
  assert.equal(on(d), "side");
});

test("a new move takes the place of the one that waits: of the same tab, and of another one", async () => {
  const { d, x, t, john, build } = await project();
  build();
  await askJump(x.id, "m1");
  assert.match((await openBranch(x.id, "fresh", true, "side", true, "m1")).text, /^Branch 'fresh' is created\. .*NOT on branch 'fresh' yet/);
  john.running.clear();
  await until(() => on(d) === "fresh" && x.branch === "fresh" && !x.thin);
  await later(600);
  assert.equal(on(d), "fresh");
  // another tab's word
  build();
  assert.equal((await openBranch(x.id, "side", false, undefined, false, "m1")).there, true);
  await askJump(x.id, "m1");
  const other = jumpTo(t.id); // it has no branch: nothing is taken away for that
  assert.match((await other).message, /./);
  const asked = await openBranch(t.id, "next", false, undefined, true, "m1");
  assert.match(asked.text, /NOT on branch 'next' yet: the move waits, in this tab Claude John/);
  await until(() => /switch to branch side is cancelled: branch next goes/.test(chat(x)));
  john.running.clear();
  await until(() => on(d) === "next" && t.branch === "next");
  assert.equal(x.branch, "side");
});

test("the tab goes elsewhere, or closes, while its jump waits", async () => {
  const { d, x, john, build } = await project();
  build();
  await askJump(x.id, "m1");
  await openBranch(x.id, "next", false, undefined, false, "m1");
  await until(() => !shown(x));
  await askJump(x.id, "m1");
  await until(() => shown(x));
  tabs.delete(x.id);
  await until(() => !shown(x));
  john.running.clear();
  await later(600);
  assert.equal(on(d), "main");
});

/** Another program has the file open: it can be read and written, not moved or deleted. */
async function holds(file) {
  const p = spawn("powershell", ["-NoProfile", "-Command", `$h=[IO.File]::Open('${file}','Open','ReadWrite','ReadWrite'); 'held'; [Console]::In.ReadLine() | Out-Null; $h.Close()`]);
  await new Promise((r) => p.stdout.once("data", r));
  return async () => { const over = new Promise((r) => p.once("exit", r)); p.stdin.end("\n"); await over; };
}
const win32 = { skip: process.platform !== "win32" && "only Windows holds a file so" };
test("a new file a program holds stays in the main folder, the rest goes along", win32, async () => {
  const { d, x, t } = await project(true), db = path.join(d, "server", "database.db");
  write(d, { "server/database.db": "rows\n", "server/new.txt": "n\n", "a.txt": "mine\n" });
  const over = await holds(db);
  try {
    assert.equal(await jumpTo(x.id), undefined);
    assert.deepEqual([on(d), on(t.project), fs.readFileSync(db, "utf8"), fs.existsSync(path.join(d, "server", "new.txt"))], ["side", "main", "rows\n", false]);
    assert.deepEqual(["a.txt", "server/new.txt"].map((f) => fs.readFileSync(path.join(t.project, f), "utf8")), ["mine\n", "n\n"]);
    assert.equal(fs.existsSync(path.join(t.project, "server", "database.db")), false);
    for (const y of [x, t]) assert.match(chat(y), /In use by another program, left in the main folder .*: server\/database\.db\./);
    // back again, it is held still
    assert.equal(await jumpTo(t.id), undefined);
    assert.deepEqual([on(d), fs.readFileSync(db, "utf8"), fs.readFileSync(path.join(d, "a.txt"), "utf8"), git(d, "stash", "list")], ["main", "rows\n", "mine\n", ""]);
  } finally { await over(); }
});

test("a held file git knows, or the branch that comes has itself, is a refusal: all is as it was", win32, async () => {
  const { d, x } = await project(true);
  write(x.project, { "a.txt": "of side\n", "new.db": "of side\n" });
  write(d, { "new.db": "mine\n" });
  for (const f of ["a.txt", "new.db"]) {
    const over = await holds(path.join(d, f));
    try { assert.match((await jumpTo(x.id)).details, new RegExp(f.replace(".", "\\."))); } finally { await over(); }
    assert.deepEqual([on(d), fs.readFileSync(path.join(d, "a.txt"), "utf8"), fs.readFileSync(path.join(d, "new.db"), "utf8"), x.thin], ["main", "a\n", "mine\n", true]);
  }
});

test("a new file a program takes in the middle of the jump: once more, without it", async () => {
  const { d, x, t } = await project(true), W = main("git/workState"), real = W.layState;
  write(d, { "x.db": "rows\n" });
  let once = true;
  W.layState = async (f, ...rest) => { if (once && f.dir === d) { once = false; return { held: ["x.db"], strays: [] }; } return real(f, ...rest); };
  try { assert.equal(await jumpTo(x.id), undefined); } finally { W.layState = real; }
  assert.deepEqual([once, on(d), fs.readFileSync(path.join(d, "x.db"), "utf8"), fs.existsSync(path.join(t.project, "x.db"))], [false, "side", "rows\n", false]);
});

// (the last one: after it nothing that waits begins)
test("changes no tab made wait for their branch and come back by themselves; new files stay in the folder, with whatever branch", async () => {
  const { d, x, t } = await project(false), at = (dir, f) => { try { return fs.readFileSync(path.join(dir, f), "utf8"); } catch { return undefined; } };
  write(d, { "a.txt": "mine\n", "server/database.db": "rows\n", "staged.txt": "s\n" });
  git(d, "add", "staged.txt");
  assert.equal(await jumpTo(x.id), undefined);
  assert.deepEqual([on(d), at(d, "a.txt"), at(d, "staged.txt"), at(d, "server/database.db")], ["side", "a\n", undefined, "rows\n"]);
  assert.match(git(d, "stash", "list", "--format=%gs"), /^focus: left on main, \d{4}-[\d-]+T[\d-]+Z\n$/);
  assert.match(chat(x), /wait in git stash[^]*come back by themselves[^]*a\.txt/);
  assert.match(chat(x), /New files that no tab made stay in the main folder .*: server\/database\.db\./);
  // the branch that has a tab now leaves with its own work, but the file of nobody stays
  write(d, { "own.txt": "of side\n" });
  assert.equal((await openBranch(t.id, "main", false, undefined, true, "m1")).there, true);
  assert.deepEqual([on(d), at(d, "a.txt"), at(d, "staged.txt"), at(d, "server/database.db"), git(d, "stash", "list")], ["main", "mine\n", "s\n", "rows\n", ""]);
  assert.equal(git(d, "status", "--porcelain", "-uall"), " M a.txt\nA  staged.txt\n?? server/database.db\n");
  assert.deepEqual([at(d, "own.txt"), at(x.project, "own.txt"), at(x.project, "server/database.db")], [undefined, "of side\n", undefined]);
  assert.match(chat(t), /are in the main folder again: [^]*a\.txt/);
  assert.equal(await jumpTo(x.id), undefined); // now the changes are those of a tab: they go along into its copy, nothing is set aside
  assert.deepEqual([at(t.project, "a.txt"), at(d, "server/database.db"), git(d, "stash", "list")], ["mine\n", "rows\n", ""]);
});

test("changes left on a branch that went on meanwhile and do not go together with it stay in git stash, whole; the AIs hear of it", async () => {
  const { d, x, t } = await project(false), text = (f) => fs.readFileSync(path.join(d, f), "utf8");
  write(d, { "b.txt": "b\n" }); git(d, "add", "-A"); git(d, "commit", "-q", "-m", "b");
  write(d, { "a.txt": "mine\n", "b.txt": "mine too\n" });
  assert.equal(await jumpTo(x.id), undefined);
  const next = path.join(tmp, `else${n}`);
  git(d, "worktree", "add", "-q", next, "main");
  write(next, { "a.txt": "gone on\n" }); git(next, "commit", "-q", "-am", "on"); git(d, "worktree", "remove", "--force", next);
  assert.equal((await openBranch(t.id, "main", false, undefined, true, "m1")).there, true);
  assert.deepEqual([on(d), text("a.txt"), text("b.txt"), git(d, "status", "--porcelain")], ["main", "gone on\n", "b\n", ""]);
  assert.match(git(d, "stash", "list", "--format=%gs"), /^focus: left on main, /);
  assert.match(chat(t), /do not go together with it[^]*a\.txt/);
});

test("a jump that waits does not hold Focus's end up and does not begin at it", async () => {
  const two = await project();
  two.build();
  const jump = jumpTo(two.x.id);
  await until(() => shown(two.x));
  const R = main("git/repoLock");
  await R.repoWorkOver(); // nothing is at work: the quit is not held up
  two.john.running.clear();
  assert.equal(await jump, undefined);
  assert.equal(on(two.d), "main");
});

