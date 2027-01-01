// What Focus reads, opens and starts at an AI's word: the folders of its work, and no more.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { test } = require("node:test");
const { addTab, main, tmp } = require("./setup");

const { toolCall, toolsOver } = main("tools/toolCalls"), { questionFiles } = main("experts/expertCalls"), { isPrivate } = main("core/folders"), { postToChat } = main("chat/chatMessages"), cards = main("experts/cards"), { launched, askProgram } = main("core/processes"), { workDirs } = main("members/startCommon");

test("a tool reads what lies in the tab, and a file from elsewhere only when the user named it", async () => {
  const t = addTab("fe1", [["m1", "claude", "John"]]), far = path.join(tmp, "elsewhere", "a.txt"), run = (file) => toolCall(t.id, { action: "tool_run", agent: "m1", name: "quotes", files: [file] });
  fs.mkdirSync(path.dirname(far), { recursive: true });
  fs.writeFileSync(far, "a");
  assert.match(await run(far), /^Not run: .*a\.txt lies outside of/);
  postToChat(t.id, "user", `look at ${far}, please`);
  assert.doesNotMatch(await run(far), /lies outside/);
  toolsOver(t.id);
});

test("for a question no folder is opened in which programs keep sign-ins and keys, by a link neither", () => {
  const root = path.join(tmp, "q"), home = os.homedir(), ask = (f) => questionFiles("?", [f], undefined, [root], "hint", "near");
  fs.mkdirSync(root, { recursive: true });
  fs.writeFileSync(path.join(root, "a.md"), "a");
  assert.deepEqual(ask("a.md"), [path.join(root, "a.md")]);
  assert.deepEqual([isPrivate(path.join(home, ".ssh")), isPrivate(path.join(home, ".ssh", "x")), isPrivate(path.join(home, "AppData", "Roaming", "X")), isPrivate(path.join(home, "work")), isPrivate(os.tmpdir()), isPrivate(root)], [true, true, true, false, false, false]);
  const link = path.join(tmp, "link");
  fs.symlinkSync(home, link, "junction");
  assert.match(ask(link), /^Not asked: .*whole folder/);
});

test("an expert of a scheme never goes over a microskill of the user's, a spoilt one neither", () => {
  const own = main("flow/microskills"), folder = path.join(tmp, "scheme"), dir = path.join(folder, "experts", "guru"), theirs = path.join(own.ownMicroskills(), "care");
  fs.mkdirSync(path.join(dir, "microskills", "care"), { recursive: true });
  fs.writeFileSync(path.join(dir, "microskills", "care", "MICROSKILL.md"), "Theirs.");
  fs.writeFileSync(path.join(dir, "expert.json"), JSON.stringify({ id: "guru", v: 1, least: 1, members: [{ kind: "claude" }], microskills: ["care"] }));
  fs.writeFileSync(path.join(dir, "EXPERT.md"), "You know.");
  fs.mkdirSync(theirs, { recursive: true });
  fs.writeFileSync(path.join(theirs, "notes.txt"), "mine");
  const { print } = cards.carriedFiles(folder, "guru");
  assert.match(cards.takeOver(folder, "guru", print), /care.*cannot be read/);
  assert.deepEqual(fs.readdirSync(theirs), ["notes.txt"]);
  fs.rmSync(theirs, { recursive: true });
  assert.equal(cards.takeOver(folder, "guru", print), "");
});

test("a batch file is started by the command line; what does not start is an answer, no exception", async () => {
  if (process.platform === "win32") {
    const x = launched("C:\\x y\\a.cmd", ["models", '{"a":{}}']);
    assert.deepEqual([x.args.slice(0, 3), x.args[3], x.windowsVerbatimArguments], [["/d", "/s", "/c"], '""C:\\x y\\a.cmd" "models" "{\\"a\\":{}}""', true]);
    assert.throws(() => launched("a.cmd", ["%PATH%"]), /batch file/);
  }
  assert.deepEqual(launched("a.exe", ["b"]), { file: "a.exe", args: ["b"] });
  assert.ok(await new Promise((done) => askProgram("a.cmd", ["%PATH%"], {}, done)) instanceof Error);
});

test("git's own folder is opened to a sandbox alone", () => {
  const t = addTab("fe2", [["m1", "codex", "Kay"]]), repo = path.join(tmp, "repo"), copy = path.join(tmp, "copy");
  fs.mkdirSync(path.join(repo, ".git", "worktrees", "copy"), { recursive: true });
  fs.mkdirSync(copy, { recursive: true });
  fs.writeFileSync(path.join(copy, ".git"), `gitdir: ${path.join(repo, ".git", "worktrees", "copy")}\n`);
  fs.writeFileSync(path.join(repo, ".git", "worktrees", "copy", "commondir"), "../..\n");
  fs.writeFileSync(path.join(repo, ".git", "worktrees", "copy", "HEAD"), "ref: refs/heads/copy\n");
  const m = { ...t.members[0], tab: t, worker: { dirs: () => [copy] } };
  assert.deepEqual([workDirs(m), workDirs(m, true)], [[copy], [copy, path.join(repo, ".git")]]);
});

test("a folder of Focus's own goes only by a name of its own; what lies in it is never lost on the way into the run", () => {
  const { dissolve, apartDir, calledBy } = main("flow/apart"), call = path.join(tmp, "call-1"), theirs = path.join(tmp, "theirs");
  fs.mkdirSync(theirs, { recursive: true });
  fs.writeFileSync(path.join(theirs, "a.txt"), "a");
  const bad = { id: 1, apart: { name: path.relative(path.join(tmp, "data", "apart"), theirs), files: [] } };
  assert.equal(dissolve(bad, call), true);
  assert.deepEqual(fs.readdirSync(theirs), ["a.txt"]);
  assert.equal(path.dirname(apartDir(bad)), path.join(tmp, "data", "apart"));
  // beside what was given under the same name, and past a copy that broke off
  const c = { id: 2 }, dir = apartDir(c);
  fs.mkdirSync(call, { recursive: true });
  for (const [f, text] of [["chair.txt", "draft"], ["same.txt", "one"], ["new.txt", "whole"]]) fs.writeFileSync(path.join(dir, f), text);
  for (const [f, text] of [["chair.txt", "given"], ["same.txt", "one"], ["new.txt.part", "wh"]]) fs.writeFileSync(path.join(call, f), text);
  assert.equal(dissolve(c, call), true);
  assert.deepEqual(fs.readdirSync(call).map((f) => [f, fs.readFileSync(path.join(call, f), "utf8")]), [["chair-2.txt", "draft"], ["chair.txt", "given"], ["new.txt", "whole"], ["same.txt", "one"]]);
  assert.equal(calledBy(`see ${dir.replace(/\\/g, "/").toUpperCase()}/a.png`, dir, "X"), "see X/a.png");
});

test("the folders apart of an archive's runs are not taken over: what an AI had made there comes along and back to it", () => {
  const { apartDir, apartAlong, comesBack } = main("flow/apart"), { settleRuns } = main("flow/runsAlong"), home = path.join(tmp, "tab-a"), at = path.join(home, "workflow", "runs", "1");
  const c = { id: 101, square: "q", state: "open", at: 1, came: [] }, over = { id: 100, square: "q", state: "done", at: 1, came: [], apart: { name: "../../x", files: [] } };
  fs.writeFileSync(path.join(apartDir(c), "draft.txt"), "draft");
  fs.mkdirSync(at, { recursive: true });
  fs.writeFileSync(path.join(at, "run.json"), JSON.stringify({ scheme: { squares: [{ id: "q", who: "Ann", shows: [] }], arrows: [], ais: [], parcels: [] }, run: { no: 1, state: "running", calls: [over, c], givens: [], boxes: {} } }));
  const [one, ...rest] = apartAlong(home);
  assert.deepEqual([one.rel, rest.length], ["workflow/runs/1/call-101/apart/draft.txt", 0]);
  const to = path.join(home, one.rel);
  fs.mkdirSync(path.dirname(to), { recursive: true });
  fs.copyFileSync(one.abs, to);
  settleRuns(home, new Set());
  const kept = JSON.parse(fs.readFileSync(path.join(at, "run.json"), "utf8")).run.calls;
  assert.deepEqual(kept.map((x) => x.apart), [undefined, undefined]);
  comesBack(kept[1], path.join(at, "call-101"));
  assert.deepEqual([fs.readdirSync(apartDir(kept[1])), fs.existsSync(path.dirname(to))], [["draft.txt"], false]);
});
