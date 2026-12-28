// A tab deleted with copies of branches in its folder: what of their work is not on the server is said beforehand, and a copy the person keeps keeps the folder.
const assert = require("node:assert/strict");
const { execFile } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");
const { test } = require("node:test");
const { main, tmp, withGit } = require("./setup");
const electron = require("electron");

test("a copy of a branch that the person keeps is not deleted with the tab; one that goes lies in the Recycle Bin whole, with what git does not know of", async () => {
  withGit();
  const git = (dir, ...args) => new Promise((ok, no) => execFile("git", ["-C", dir, "-c", "user.name=x", "-c", "user.email=x@x", ...args], (e, out) => (e ? no(e) : ok(out))));
  let held;
  const asked = [], calls = {}, binned = [];
  electron.ipcMain.handle = (name, f) => { calls[name] = (...a) => f({}, ...a); };
  electron.shell.trashItem = async (d) => { binned.push(d); held = fs.existsSync(path.join(copy, "draft.psd")); await fs.promises.rm(d, { recursive: true, force: true }); };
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
  fs.appendFileSync(path.join(repo, ".git", "info", "exclude"), "\n*.psd\n");
  fs.writeFileSync(path.join(copy, "draft.psd"), "git does not know of it");
  assert.deepEqual((await calls["earlier-tab-copies"](home)).map((c) => [c.branch, /uncommitted/.test(c.what)]), [["side", true]]);
  // kept: the folder stays, and it is said where the copy is
  let answer = 0;
  electron.dialog.showMessageBox = async (_w, o) => { asked.push(o.message); return { response: answer }; };
  const { error } = await calls["earlier-tab-delete"](home);
  assert.deepEqual([error.includes(`side: ${copy}`), asked.length, binned.length, fs.existsSync(path.join(copy, "b.txt"))], [true, 1, 0, true]);
  // asked before the tab is closed: which files, what each button does; one that stays leaves everything as it is, a yes holds for what was in the copy then
  let detail = "";
  electron.dialog.showMessageBox = async (_w, o) => { asked.push(o.message); detail = o.detail; return { response: answer }; };
  assert.equal(await calls["earlier-tab-may-go"](home), false);
  assert.match(detail, /^Not committed: b\.txt\.\n\n“Keep the copy”: the tab is not deleted\.\n“Delete the copy”: it goes to the Recycle Bin with the tab\./);
  answer = 1;
  assert.deepEqual([await calls["earlier-tab-may-go"](home), await calls["earlier-tab-may-go"](home), asked.length], [true, true, 3]);
  fs.appendFileSync(path.join(copy, "b.txt"), ", and some more");
  answer = 0;
  assert.match((await calls["earlier-tab-delete"](home)).error, /is not deleted and stays in the list/);
  assert.deepEqual([asked.length, binned.length], [4, 0]);
  // given up: it goes with the tab, and git forgets it
  electron.dialog.showMessageBox = async (_w, o) => { asked.push(o.message); return { response: answer }; };
  answer = 1;
  const changes = path.join(copy, "b.txt"), ask = electron.dialog.showMessageBox;
  electron.dialog.showMessageBox = async (w, o) => { electron.dialog.showMessageBox = ask; const r = await ask(w, o); setImmediate(() => fs.writeFileSync(changes, "written into while the person thought")); await new Promise((go) => setTimeout(go, 60)); return r; };
  assert.deepEqual(await calls["earlier-tab-delete"](home), {});
  assert.deepEqual([asked.length >= 2, binned, held, fs.existsSync(home), (await git(repo, "worktree", "list")).trim().split("\n").length], [true, [home], true, false, 1]);
});

test("a tab is closed: a copy whose work is all on the server goes; with files that git was told to leave alone it goes to the Recycle Bin whole", async () => {
  withGit();
  const git = (dir, ...args) => new Promise((ok, no) => execFile("git", ["-C", dir, "-c", "user.name=x", "-c", "user.email=x@x", ...args], (e, out) => (e ? no(e) : ok(out)))), { homesRoot } = main("tabs/tabFolders"), repo = path.join(tmp, "repo2"), binned = [];
  electron.shell.trashItem = async (d) => { binned.push([path.basename(d), fs.existsSync(path.join(d, "draft.psd"))]); await fs.promises.rm(d, { recursive: true, force: true }); };
  electron.dialog.showMessageBox = async () => { throw new Error("nobody is to be asked"); };
  fs.mkdirSync(repo);
  await git(repo, "init", "-q", "-b", "main");
  fs.writeFileSync(path.join(repo, ".gitignore"), "*.psd\n");
  await git(repo, "add", ".");
  await git(repo, "commit", "-q", "-m", "one");
  for (const name of ["bare", "drawn"]) {
    const copy = path.join(homesRoot(), "t2", name);
    await git(repo, "worktree", "add", "-q", "-b", name, copy);
    await git(repo, "update-ref", `refs/remotes/origin/${name}`, name);
    if (name === "drawn") fs.writeFileSync(path.join(copy, "draft.psd"), "x");
    assert.equal(await main("tabs/tidyCopy").tidyCopy(copy), undefined);
    assert.equal(fs.existsSync(copy), false);
  }
  assert.deepEqual([binned, (await git(repo, "worktree", "list")).trim().split("\n").length], [[["drawn", true]], 1]);
});

test("a tab is closed: what is written into its copy while the user thinks is asked about anew, and a copy with work of its own goes to the Recycle Bin", async () => {
  withGit();
  const git = (dir, ...args) => new Promise((ok, no) => execFile("git", ["-C", dir, "-c", "user.name=x", "-c", "user.email=x@x", ...args], (e, out) => (e ? no(e) : ok(out)))), { homesRoot } = main("tabs/tabFolders"), repo = path.join(tmp, "repo3"), copy = path.join(homesRoot(), "t3", "side"), binned = [];
  let asked = 0;
  electron.shell.trashItem = async (d) => { binned.push(fs.readdirSync(d).filter((n) => n !== ".git").sort()); await fs.promises.rm(d, { recursive: true, force: true }); };
  electron.dialog.showMessageBox = async () => { if (!asked++) fs.writeFileSync(path.join(copy, "new.txt"), "saved meanwhile"); return { response: 1 }; };
  fs.mkdirSync(repo);
  await git(repo, "init", "-q", "-b", "main");
  fs.writeFileSync(path.join(repo, "a.txt"), "a");
  await git(repo, "add", ".");
  await git(repo, "commit", "-q", "-m", "one");
  await git(repo, "worktree", "add", "-q", "-b", "side", copy);
  fs.writeFileSync(path.join(copy, "a.txt"), "changed");
  assert.equal(await main("tabs/tidyCopy").tidyCopy(copy), undefined);
  assert.deepEqual([asked, binned, fs.existsSync(copy)], [2, [["a.txt", "new.txt"]], false]);
});

test("a tab whose folder some program holds is not handed to Windows: it waits, then says so and stays in the list; let go of in time, it goes", async () => {
  const calls = {}, binned = [], { LET_GO } = main("tabs/toBin"), { homesRoot } = main("tabs/tabFolders"), home = path.join(homesRoot(), "t4"), file = path.join(home, "a.txt");
  electron.ipcMain.handle = (name, f) => { calls[name] = (...a) => f({}, ...a); };
  electron.shell.trashItem = async (d) => { binned.push(path.basename(d)); await fs.promises.rm(d, { recursive: true, force: true }); };
  main("tabs/earlierTabs").registerEarlierTabsIpc();
  fs.mkdirSync(path.join(home, ".duo"), { recursive: true });
  fs.writeFileSync(path.join(home, ".duo", "state.json"), JSON.stringify({ msgs: [], title: "Held" }));
  fs.writeFileSync(file, "x");
  const whole = LET_GO.ms, listed = async () => (await calls["earlier-tabs"]()).filter((p) => p.dir === home).map((p) => p.title);
  if (process.platform === "win32") { // (elsewhere an open file holds nothing)
    const held = fs.openSync(file, "r");
    LET_GO.ms = 500;
    assert.match((await calls["earlier-tab-delete"](home)).error, /^Some program holds the folder of the tab “Held”/);
    assert.deepEqual([binned, await listed(), fs.readdirSync(homesRoot()).filter((n) => /focus-bin/.test(n))], [[], ["Held"], []]);
    LET_GO.ms = whole;
    setTimeout(() => fs.closeSync(held), 700);
  }
  assert.deepEqual([await calls["earlier-tab-delete"](home), binned, await listed()], [{}, ["t4"], []]);
});

test("a tab has one name wherever it is named: its own, that of its workflow or template with what it is about, its first words; where it looks and its folder only when there is no other", async () => {
  const calls = {}, { homesRoot } = main("tabs/tabFolders"), { titleOf } = main("tabs/tabTitle"), { tabs } = main("tabs/tabs");
  electron.ipcMain.handle = (name, f) => { calls[name] = (...a) => f({}, ...a); };
  main("tabs/earlierTabs").registerEarlierTabsIpc();
  const place = { repo: path.join(tmp, "lamps"), branch: "side" }, put = (name, st) => { const home = path.join(homesRoot(), name); fs.mkdirSync(path.join(home, ".duo"), { recursive: true }); fs.writeFileSync(path.join(home, "a.txt"), ""); fs.writeFileSync(path.join(home, ".duo", "state.json"), JSON.stringify({ msgs: [], ...st })); return home; };
  put("n1", { title: "Mine", flow: "Lamp", place });
  put("n2", { flow: "Lamp", place });
  put("n3", { msgs: [{ n: 1, from: "user", text: "Draw a lamp", at: 1 }], place });
  put("n4", { place });
  put("n5", {});
  put("n7", { flow: "Lamp", flowTask: "for the desk", msgs: [{ n: 1, from: "user", text: "Draw a lamp", at: 1 }] });
  put("n8", { template: "Drawing", msgs: [{ n: 1, from: "user", text: "Draw a chair", at: 1 }] });
  const open = put("n6", { place });
  tabs.set("n6", { id: "n6", home: open, project: open, repo: place.repo, members: [] }); // (it looks at the project itself since)
  try {
    const all = Object.fromEntries((await calls["earlier-tabs"]()).map((p) => [path.basename(p.dir), p.title]));
    assert.deepEqual(["n1", "n2", "n3", "n4", "n5", "n6"].map((n) => all[n]), ["Mine", "Workflow: Lamp", "Draw a lamp", "side", "n5", titleOf(tabs.get("n6"))]);
    assert.deepEqual([all.n6, all.n7, all.n8], ["lamps", "Lamp: for the desk", "Drawing: Draw a chair"]);
  } finally { tabs.delete("n6"); }
});
