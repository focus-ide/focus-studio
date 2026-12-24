// A folder that is a submodule in one branch and ordinary files in another: real git, in a temporary folder.
const assert = require("node:assert");
const { execFileSync } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { after, test } = require("node:test");
const G = require("../out/main/git/git.js");

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "focus-sub-"));
after(() => fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 3 }));
const git = (dir, ...args) => execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.com", "-c", "protocol.file.allow=always", ...args],
  { cwd: dir, encoding: "utf8", stdio: "pipe" });
const write = (dir, files) => { for (const [f, text] of Object.entries(files)) { fs.mkdirSync(path.dirname(path.join(dir, f)), { recursive: true }); fs.writeFileSync(path.join(dir, f), text); } };
const save = (dir) => { git(dir, "add", "-A"); git(dir, "commit", "-q", "-m", "x"); };

test("a move that failed on a submodule leaves the submodule's files", async () => {
  const lib = path.join(tmp, "lib"), repo = path.join(tmp, "repo"), files = { "a.txt": "one\n", "in/b.txt": "two\n" };
  for (const d of [lib, repo]) { fs.mkdirSync(d); git(d, "init", "-q", "-b", "main"); git(d, "config", "core.autocrlf", "false"); }
  write(lib, files); save(lib);
  write(repo, { "readme.txt": "r\n" }); save(repo);
  git(repo, "checkout", "-q", "-b", "plain"); // the same files, not a submodule
  write(path.join(repo, "lib"), files); write(repo, { "new.txt": "n\n" }); save(repo);
  git(repo, "checkout", "-q", "main");
  git(repo, "-c", "core.autocrlf=false", "submodule", "add", "-q", lib, "lib"); save(repo);

  assert.equal(await G.submoduleInTheWay(repo, "plain"), "lib");
  assert.equal(await G.submoduleInTheWay(repo, "main"), undefined);
  await assert.rejects(G.switchTo(repo, "plain"));
  write(repo, { "new.txt": "n\n" }); // what a checkout stopped half way has left
  await G.dropBranchFiles(repo, "main", "plain");
  assert.equal(fs.existsSync(path.join(repo, "new.txt")), false);
  assert.equal(git(path.join(repo, "lib"), "status", "--porcelain"), "");
  assert.equal(git(repo, "status", "--porcelain"), "");
});
