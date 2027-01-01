// git for the experts: what it answers in a real repository, which commands, options, paths and folders do not get through, and that it ends with the turn.
const assert = require("node:assert/strict");
const { execFileSync } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");
const { test } = require("node:test");
const { main, tmp, withGit } = require("./setup");
withGit();

const real = (...a) => { const d = path.join(tmp, ...a); fs.mkdirSync(d, { recursive: true }); return d; }, repo = real("repo"), other = real("other"), bare = real("nothing");
const g = (dir, ...args) => execFileSync("git", ["-c", "user.name=Ann", "-c", "user.email=ann@example.com", "-c", "commit.gpgsign=false", "-c", "core.autocrlf=false", ...args], { cwd: dir, encoding: "utf8" });
const put = (dir, f, text) => { fs.mkdirSync(path.dirname(path.join(dir, f)), { recursive: true }); fs.writeFileSync(path.join(dir, f), text); };
for (const [dir, word] of [[repo, "one"], [other, "secret"]]) { g(dir, "init", "-q", "-b", "main"); put(dir, "src/a.txt", `${word}\n`); g(dir, "add", "."); g(dir, "commit", "-qm", `begins with ${word}`); }
g(repo, "switch", "-qc", "topic"); put(repo, "src/a.txt", "one\ntwo -- words\n"); g(repo, "commit", "-qam", "adds two");
put(repo, "src/big.txt", "0123456789\n".repeat(9000)); g(repo, "add", "."); g(repo, "commit", "-qm", "a big one");

const { gitRefuses, gitServer, readGit } = main("experts/readGit"), git = (args, more = {}) => readGit([repo], { args, ...more });

test("it looks: the history, a difference from where the branch grew, a file as it was, who wrote a line, a search", async () => {
  assert.match(await git(["log", "--oneline", "main..topic"]), /a big one\n\w+ adds two$/);
  assert.match(await git(["git", "log", "-1", "--format=%s"]), /^a big one$/);
  const base = await git(["merge-base", "main", "topic"]);
  assert.match(await git(["diff", "--stat", base, "topic"]), /src\/a\.txt +\| +1 \+/);
  assert.match(await git(["diff", "main...topic", "--", "src/a.txt"]), /\+two -- words/);
  assert.equal(await git(["show", "main:src/a.txt"]), "one");
  assert.match(await git(["blame", "-L2,2", "src/a.txt"], { folder: path.join(repo, "src") }), /Ann .*two/);
  assert.match(await git(["grep", "-n", "-e", "two"]), /src\/a\.txt:2:/);
  assert.equal(await git(["grep", "nowhere"]), "(no output)\n[git ended with 1]");
  assert.match(await git(["show", "gone"]), /\[git ended with 128: fatal: /);
  put(repo, "src/new.txt", "x");
  assert.equal(await git(["status", "--short"]), "?? src/new.txt");
});

test("a long output comes in parts", async () => {
  const first = await git(["show", "topic:src/big.txt"]);
  assert.match(first, /\[characters 0 to 40000 of 99000\. Go on with from: 40000/);
  assert.match(await git(["show", "topic:src/big.txt"], { from: 80_000 }), /^\d[\d\n]{18000,19000}\d$/);
});

test("what writes, fetches, starts a program or reads from anywhere does not get through", async () => {
  for (const a of [[], ["commit"], ["branch", "x"], ["-c", "a=b", "log"], ["fetch"], ["config", "-l"], ["log", "--output=x"], ["log", "--outp=x"], ["diff", "--no-index", "a", "b"], ["diff", "--no-ind", "a", "b"], ["show", "--ext-diff"], ["show", "--textc"],
    ["grep", "-O", "x"], ["grep", "-nOless", "x"], ["grep", "--open", "x"], ["grep", "-f", "x"], ["grep", "--fil=x"], ["blame", "--contents", "x", "a"], ["blame", "-S", "x", "a"], ["diff", "-Ox"], ["ls-files", "-oXx"], ["cat-file", "--filters", "a:b"],
    ["diff", other, "src"], ["diff", "../other/src/a.txt", "src/a.txt"], ["diff", "--", "src/a.txt", "..\\other\\src\\a.txt"]]) assert.notEqual(gitRefuses(a), "", a.join(" "));
  for (const a of [["log", "--text", "-Sfoo", "-S", "Output"], ["log", "-GOne"], ["diff", "a..b"], ["diff", "a...b", "--", "x"], ["diff", "--name-only", "HEAD~2"], ["grep", "-n", "-A3", "-e", "-O of it", "--", "x"].filter((x) => x !== "-O of it").concat("y"), ["blame", "-L/S/,+2", "a"], ["log", "--no-ext-diff"], ["ls-files", "--exclude=x"], ["log", "--", "--output"]])
    assert.equal(gitRefuses(a), "", a.join(" "));
  assert.match(await git(["log", "--output=x"]), /^The option --output=x is not open to you/);
  assert.ok(!fs.existsSync(path.join(repo, "x")));
});

test("a program that the repository's settings name for differences does not start", async () => {
  const mark = path.join(tmp, "started").replace(/\\/g, "/");
  g(repo, "config", "diff.external", `touch ${mark}`); g(repo, "config", "diff.mine.textconv", `touch ${mark}`); put(repo, ".gitattributes", "*.txt diff=mine\n");
  for (const a of [["diff", "main", "topic", "--", "src/a.txt"], ["show", "HEAD~1"], ["log", "-p"], ["blame", "src/a.txt"], ["grep", "two"], ["diff-tree", "-p", "HEAD~1"], ["shortlog", "-p", "HEAD"], ["rev-list", "-1", "HEAD"], ["status", "-v", "-v"]]) {
    assert.doesNotMatch(await git(a), /usage:|fatal/, a.join(" "));
    assert.ok(!fs.existsSync(mark), a.join(" "));
  }
});

test("only the repositories of the folders opened to it; one open repository need not be named", async () => {
  assert.match(await git(["log"], { folder: other }), /other is not open to you\. Repositories open to you: [^,]*repo\. /);
  assert.match(await git(["log"], { folder: "src" }), /^src is not a folder within a repository/);
  assert.match(await readGit([repo, other], { args: ["log"] }), /^Name the folder of the repository\. Repositories open to you: .*repo, .*other\.$/);
  assert.match(await readGit([repo, other], { args: ["log"], folder: other }), /begins with secret/);
  assert.match(await readGit([path.join(repo, "src")], { args: ["log", "-1"] }), /a big one/);
  assert.match(await readGit([bare], { args: ["log"] }), /None of the folders open to you lies in a repository/);
  assert.match(await readGit([tmp], { args: ["log", "-1"], folder: other }), /begins with secret/);
});

test("as an MCP client calls it, over the address of Focus; for a turn that is over there is nothing", async () => {
  const say = (method, params, id = 1) => gitServer({ jsonrpc: "2.0", id, method, params }, [repo]);
  assert.equal((await say("initialize", { protocolVersion: "2025-03-26" })).result.protocolVersion, "2025-03-26");
  assert.equal(await say("notifications/initialized", {}, null), undefined);
  assert.deepEqual((await say("tools/list")).result.tools.map((t) => [t.name, t.annotations.readOnlyHint]), [["git", true]]);
  assert.equal((await say("tools/call", { name: "git", arguments: { args: ["show", "main:src/a.txt"] } })).result.content[0].text, "one");
  assert.match((await say("tools/call", { name: "write" })).error.message, /one tool/);
  assert.match((await gitServer({ id: 1, method: "tools/list" }, undefined)).error.message, /over/);
  const at = main("servers/toolAddress");
  await at.startStatusServer();
  const url = `http://127.0.0.1:${at.statusPort}/expert-git?t=77`, post = (headers = {}) => fetch(url, { method: "POST", headers, body: JSON.stringify({ id: 1, method: "tools/list" }) });
  assert.match((await (await post()).json()).error.message, /over/);
  assert.equal((await post({ Origin: "http://example.com" })).status, 403);
  assert.equal((await fetch(url)).status, 405);
  setImmediate(() => process.exit()); // (its server would keep the test open)
});
