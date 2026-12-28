// A tab deleted with copies of branches in its folder: what of their work is not on the server is said beforehand, and a copy the person keeps keeps the folder.
const assert = require("node:assert/strict");
const { execFile } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");
const { test } = require("node:test");
const { main, tmp, withGit } = require("./setup");
const electron = require("electron");

test("a copy of a branch that the person keeps is not deleted with the tab", async () => {
  withGit();
  const git = (dir, ...args) => new Promise((ok, no) => execFile("git", ["-C", dir, "-c", "user.name=x", "-c", "user.email=x@x", ...args], (e, out) => (e ? no(e) : ok(out))));
  const asked = [], calls = {}, binned = [];
  electron.ipcMain.handle = (name, f) => { calls[name] = (...a) => f({}, ...a); };
  electron.shell.trashItem = async (d) => { binned.push(d); await fs.promises.rm(d, { recursive: true, force: true }); };
  main("tabs/earlierTabs").registerEarlierTabsIpc();
  const { homesRoot } = main("tabs/tabFolders"), home = path.join(homesRoot(), "t1"), repo = path.join(tmp, "repo"), copy = path.join(home, "repo-side");
  fs.mkdirSync(path.join(home, ".duo"), { recursive: true });
  fs.writeFileSync(path.join(home, ".duo", "state.json"), JSON.stringify({ msgs: [], title: "One" }));
  fs.mkdirSync(repo);
  await git(repo, "init", "-q", "-b", "main");
  fs.writeFileSync(path.join(repo, "a.txt"), "a");
  await git(repo, "add", ".");
  await git(repo, "commit", "-q", "-m", "one");
  await git(repo, "worktree", "add", "-q", "-b", "side", copy);
  fs.writeFileSync(path.join(copy, "b.txt"), "not committed");
  assert.deepEqual((await calls["earlier-tab-copies"](home)).map((c) => [c.branch, /uncommitted/.test(c.what)]), [["side", true]]);
  // kept: the folder stays, and it is said where the copy is
  let answer = 0;
  electron.dialog.showMessageBox = async (_w, o) => { asked.push(o.message); return { response: answer }; };
  const { error } = await calls["earlier-tab-delete"](home);
  assert.deepEqual([error.includes(`side: ${copy}`), asked.length, binned.length, fs.existsSync(path.join(copy, "b.txt"))], [true, 1, 0, true]);
  // given up: the copy goes, and the tab after it, without another question
  answer = 1;
  assert.deepEqual(await calls["earlier-tab-delete"](home), {});
  assert.deepEqual([asked.length, binned, fs.existsSync(home)], [2, [home], false]);
});
