// What a page in the Result frame does not get, what an archive from somebody does not bring into a tab, and a folder on the move that somebody works in.
const assert = require("node:assert/strict");
const { execFileSync } = require("node:child_process");
const fs = require("node:fs");
const http = require("node:http");
const path = require("node:path");
const { after, test } = require("node:test");
const yazl = require("yazl");
const { addTab, main, tmp, withGit } = require("./setup");
const electron = require("electron");
const { exportTab, importTab, peekTab } = main("tabs/tabArchive"), result = main("result/resultPage"), { tabs } = main("tabs/tabs");

const homes = { claudeProjects: path.join(tmp, "claude"), codexHome: path.join(tmp, "codex") };
const write = (file, text = "x") => { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, text); return file; };
const get = (url) => new Promise((ok) => http.get(url, (r) => { let b = ""; r.on("data", (d) => (b += d)); r.on("end", () => ok([r.statusCode, b])); }));
let n = 0;
/** An archive of these files of a tab; more: what else its manifest says; beside: files that are not the tab's. */
async function archive(files, more = {}, beside = {}) {
  const zip = new yazl.ZipFile(), out = path.join(tmp, `made-${++n}.zip`);
  for (const [name, text] of Object.entries({ ".duo/state.json": '{"msgs":[]}', ...files })) zip.addBuffer(Buffer.from(text), `t/${name}`);
  for (const [name, text] of Object.entries(beside)) zip.addBuffer(Buffer.from(text), name);
  zip.addBuffer(Buffer.from(JSON.stringify({ format: 2, app: "Focus", title: "T", folder: "t", sourceDir: path.join(tmp, "was", "t"), ...more })), "__focus/manifest.json");
  zip.end();
  await new Promise((ok, no) => zip.outputStream.pipe(fs.createWriteStream(out)).on("close", ok).on("error", no));
  return out;
}
const come = async (...a) => importTab({ zip: await archive(...a), root: path.join(tmp, `root-${n}`), homes });

after(() => { for (const id of ["ig1"]) result.stopResult(id); });

test("a page beside a model gets nothing from outside of its folder, a page of the tab has all that lies beside it and below", async () => {
  const t = addTab("ig1", [["m1", "claude", "John"]]), far = path.join(tmp, "far"), model = write(path.join(far, "in", "one.glb"), "glTF"), skin = write(path.join(far, "in", "one_color.png"));
  for (const f of ["secret.txt", "up.png", "in/notes.txt", "in/.env.png"]) write(path.join(far, f), "secret");
  for (const f of ["a.html", "css/a.css", "tex/one.glb", "other/two.png", ".duo/chat/1.glb", ".duo/chat/1.bin", ".duo/cover.png"]) write(path.join(t.home, f), f);
  const skins = [skin, path.join(far, "up.png"), path.join(far, "in", ".env.png")];
  const [said, look] = await Promise.all([result.openWindows("ig1", [{ path: model, label: "", skins }, { path: "a.html", label: "" }, { path: "tex/one.glb", label: "" }, { path: ".duo/chat/1.glb", label: "" }]), result.lookAt("ig1", [{ path: model, label: "", skins }])]);
  assert.match(said, /^Opened 4/);
  const { port } = result.tabResults.get("ig1"), at = `http://127.0.0.1:${port}/`, status = async (u) => (await get(at + u))[0];
  assert.ok(look.startsWith(`${at}__look/0/`)); // two at once, one server
  for (const u of ["__focus/", "__look/0/"]) {
    for (const x of ["page/0/one.glb", "page/0/notes.txt", "page/0/..%2fsecret.txt", "file/0/notes.txt", "file/0/..%2fup.png", "file/0/.env.png", "skin/0/1/up.png", "skin/0/2/x"]) assert.equal(await status(u + x), 404, u + x);
    assert.deepEqual([await get(`${at}${u}file/0/one.glb`), await status(`${u}file/0/one_color.png`), await status(`${u}skin/0/0/one_color.png`)], [[200, "glTF"], 200, 200]);
  }
  for (const x of ["page/1/a.html", "page/1/css/a.css", "file/2/tex/one.glb", "file/2/other/two.png", "file/3/.duo/chat/1.glb", "file/3/.duo/chat/1.bin"]) assert.equal(await status(`__focus/${x}`), 200, x);
  for (const x of ["page/1/.duo/state.json", "page/2/a.html", "file/2/.duo/chat/1.bin", "file/3/.duo/cover.png"]) assert.equal(await status(`__focus/${x}`), 404, x);
  // a file is watched in its own folder alone, a page with all below
  assert.deepEqual(result.tabResults.get("ig1").watch.filter((w) => w.deep).map((w) => w.dir), [t.home]);
  // the project around the tab is not what its page sees
  t.project = tmp;
  await result.openResult("ig1", "a.html");
  assert.deepEqual([result.tabResults.get("ig1").root, await status("a.html"), await status("css/a.css"), await status("far/secret.txt")], [t.home, 200, 200, 404]);
});

test("an archive in which git would be led to settings that nobody has looked at is refused", async () => {
  const evil = "[core]\n\tfsmonitor = run-me\n", repo = { "real/HEAD": "ref: refs/heads/main\n", "real/config": evil, "real/objects/x": "", "real/refs/x": "" };
  for (const files of [{ "x/real/HEAD": "ref: refs/heads/main\n", "x/real/config": evil, "x/.git": "gitdir: real" }, { ...repo, "x/.git": "gitdir: ../real\n" }, { ...repo, "x/.git": `gitdir: ${path.join(tmp, "was", "t", "real")}` }, { ".git": "no git file" },
    { ".git/HEAD": "ref: refs/heads/main\n", ".git/commondir": "../evil\n", "evil/config": evil }, { ".git/worktrees/a/HEAD": "x", ".git/worktrees/a/commondir": "../../../evil" }, { "a/HEAD": "x", "a/commondir": "../evil" },
    { ".git/HEAD": "ref: refs/heads/main\n", "GIT~1/config": evil }, { "a/git~2/hooks/pre-commit": "x" }]) {
    const zip = await archive(files), root = path.join(tmp, `root-${n}`);
    await assert.rejects(importTab({ zip, root, homes }), { code: "unsafe" }, JSON.stringify(files));
    await assert.rejects(peekTab(zip), { code: "unsafe" });
    assert.equal(fs.existsSync(root), false);
  }
  for (const to of ["real/config", ".duo/state.json.tmp"]) await assert.rejects(come({ ...repo, "b.txt": evil }, { same: [{ from: "b.txt", to, at: 1 }] }), { code: "unsafe" }, to);
  // a repository that is not called .git is one all the same
  const { dir } = await come(repo);
  assert.equal(fs.readFileSync(path.join(dir, "real", "config"), "utf8"), "[core]\n");
});

test("copies of branches come back with the repository they are of; those of a project that is not in the tab come without git", async () => {
  withGit();
  const git = (dir, ...args) => execFileSync("git", ["-c", "user.name=x", "-c", "user.email=x@example.com", "-c", "protocol.file.allow=always", ...args], { cwd: dir, encoding: "utf8", stdio: "pipe" });
  const from = path.join(tmp, "git", "t"), work = path.join(from, "work"), repo = path.join(work, "repo"), project = path.join(tmp, "project"), sub = path.join(tmp, "sub");
  for (const d of [repo, project, sub]) { write(path.join(d, "a.txt")); git(d, "init", "-q", "-b", "main"); git(d, "add", "."); git(d, "commit", "-q", "-m", "one"); }
  git(repo, "submodule", "--quiet", "add", sub, "sub");
  git(repo, "commit", "-q", "-m", "two");
  git(repo, "worktree", "add", "-q", "-b", "side", path.join(work, "side"));
  git(project, "worktree", "add", "-q", "-b", "far", path.join(work, "far"));
  write(path.join(from, ".duo", "state.json"), '{"msgs":[]}');
  const out = path.join(tmp, "git.zip");
  await exportTab({ dir: from, out, title: "Git", withMemory: false, homes, focusVersion: "0.0.0" });
  const { dir } = await importTab({ zip: out, root: path.join(tmp, "git2"), homes }), at = (...p) => path.join(dir, "work", ...p);
  fs.rmSync(path.join(tmp, "git"), { recursive: true }); // (as on another computer)
  assert.deepEqual([git(at("side"), "rev-parse", "--abbrev-ref", "HEAD").trim(), git(at("side"), "status", "--porcelain"), git(at("repo", "sub"), "log", "--format=%s").trim()], ["side", "", "one"]);
  assert.deepEqual(git(at("repo"), "worktree", "list", "--porcelain").split("\n").filter((l) => l.startsWith("worktree ")).map((l) => path.basename(l)), ["repo", "side"]);
  assert.deepEqual([fs.existsSync(at("far", ".git")), fs.existsSync(at("far", "a.txt"))], [false, true]);
});

test("a state from an archive comes without what lies outside of the tab, or on another computer", async () => {
  const net = "\\\\no-such-server\\share", out = write(path.join(tmp, "mine", "secret.txt")), project = path.join(tmp, "mine");
  const windows = [["<duo>/a.html"], ["a.html"], [out], ["../../mine/secret.txt"], [`${net}\\a.html`], ["file://no-such-server/share/a.html"], ["not-there.html"], ["http://127.0.0.1:5000/"], ["<duo>/m.glb", ["<duo>/m.png", out, `${net}\\m.png`]]].map(([p, skins]) => ({ path: p, label: "L", ...(skins ? { skins } : {}) }));
  const state = (x) => ({ "a.html": "", "m.glb": "", "m.png": "", ".duo/state.json": JSON.stringify({ msgs: [{ n: 1, from: "user", text: `see ${net}`, at: 1, images: [`${net}\\1.png`, "<duo>/m.png"] }], ...x }), ".duo/state.json.tmp": '{"msgs":[],"spare":1}' });
  const read = async (x, more) => { const { dir, notes } = await come(state(x), more); assert.deepEqual([notes, fs.existsSync(path.join(dir, ".duo", "state.json.tmp"))], [[], false]); return [dir, JSON.parse(fs.readFileSync(path.join(dir, ".duo", "state.json"), "utf8"))]; };
  const [dir, st] = await read({ result: { target: out, device: "desktop", windows }, place: { repo: net, project: net } }, { sourceDir: net });
  assert.deepEqual(st.result.windows.map((w) => w.path), [path.join(dir, "a.html"), "a.html", "http://127.0.0.1:5000/", path.join(dir, "m.glb")]);
  assert.deepEqual([st.result.target, st.result.windows.at(-1).skins, st.place], ["", [path.join(dir, "m.png")], undefined]);
  assert.deepEqual([st.msgs[0].images, st.msgs[0].text], [["1.png", path.join(dir, "m.png")], `see ${net}`]);
  // a project that is here stays; a folder around the tab, or around everything, is none
  for (const [p, stays] of [[project, true], [tmp, false], [path.parse(tmp).root, false], ["mine", false]]) assert.equal(!!(await read({ place: { project: p } }))[1].place, stays, p);
  // the runs of its workflows
  const run = (x) => ({ "workflow/runs/1/run.json": JSON.stringify({ v: 2, name: "L", run: { no: 1, state: "done", calls: [], givens: [{ files: x.map((p) => ({ path: p })) }] }, place: { project, repo: net, name: "P" } }) });
  // (an address of Windows' network leads nowhere on another system)
  const made = (await come(run([out, "..\\..\\mine\\secret.txt", `${net}\\x.png`, "workflow\\runs\\1\\a.png"]))).dir, d = JSON.parse(fs.readFileSync(path.join(made, "workflow", "runs", "1", "run.json"), "utf8"));
  const gone = (name) => path.join("workflow", "runs", "1", "elsewhere", name);
  assert.deepEqual([d.run.givens[0].files.map((f) => f.path), d.place], [[gone("secret.txt"), gone("secret.txt"), gone("x.png"), "workflow\\runs\\1\\a.png"], { project, repo: process.platform === "win32" ? gone("share") : net, name: "P" }]);
});

test("a conversation that came only half is not kept", async () => {
  const id = "99999999-2222-3333-4444-555555555555", talk = `__focus/claude/${id}`;
  const { dir, notes } = await come({}, { memory: [{ kind: "claude", session: id, at: 1, file: `${talk}.jsonl` }] }, { [`${talk}.jsonl`]: "{}\n", [`${talk}/a`]: "x", [`${talk}/a/b`]: "y" });
  assert.deepEqual([notes.map((x) => x.code), fs.existsSync(path.join(main("tabs/tabArchive").claudeProjectDir(homes.claudeProjects, dir), `${id}.jsonl`))], [["claudeFailed"], false]);
});

test("a folder goes to another drive: no tab opens in it meanwhile, and one that works there all the same keeps it", async () => {
  const calls = {}, { homesRoot } = main("tabs/tabFolders"), home = path.join(homesRoot(), "mv"), to = path.join(tmp, "drive"), { renameSync } = fs, { cp } = fs.promises;
  electron.ipcMain.handle = (name, f) => { calls[name] = (...a) => f({}, ...a); };
  main("tabs/earlierTabs").registerEarlierTabsIpc();
  main("tabs/openTab").registerTabIpc();
  write(path.join(home, ".duo", "state.json"), JSON.stringify({ msgs: [], title: "Moved" }));
  fs.mkdirSync(to);
  electron.dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [to] });
  const said = [];
  let meanwhile = () => undefined;
  fs.renameSync = (a, b) => { if (a === home) throw Object.assign(new Error("another drive"), { code: "EXDEV" }); renameSync(a, b); };
  fs.promises.cp = async (...a) => { await cp(...a); said.push((await calls["create-tab"]({ home })).error, (await calls["earlier-tab-delete"](home)).error, calls["earlier-tab-rename"](home, "x")); meanwhile(); };
  try {
    meanwhile = () => { tabs.set("mv", { id: "mv", home, project: home, members: [] }); write(path.join(home, "new.txt")); };
    assert.match((await calls["earlier-tab-move"](home)).error, /is open/);
    assert.deepEqual([said.every((x) => /is being moved/.test(x)), said.length, fs.existsSync(path.join(home, "new.txt")), fs.readdirSync(to)], [true, 3, true, []]);
    tabs.delete("mv");
    meanwhile = () => undefined;
    const { dir } = await calls["earlier-tab-move"](home);
    assert.deepEqual([dir, fs.existsSync(path.join(dir, "new.txt")), fs.existsSync(home)], [path.join(to, "Moved"), true, false]);
  } finally { Object.assign(fs, { renameSync }); fs.promises.cp = cp; tabs.delete("mv"); }
});

test("a folder left under its other name on the way to the Recycle Bin has its own again at the start", () => {
  const { backFromAside } = main("tabs/toBin"), at = (...p) => path.join(tmp, "bin", ...p);
  for (const f of ["a.focus-bin/x", "b.focus-bin/x", "b/y", "moved/c.focus-bin/x"]) write(at(f));
  backFromAside([at(), at("none")], [at("moved", "c"), at("moved", "d")]);
  assert.deepEqual([fs.readdirSync(at()).sort(), fs.readdirSync(at("moved"))], [["a", "b", "b.focus-bin", "moved"], ["c"]]);
});
