// A tab in a .zip and back: the names and marks it is written with are in archives people already have.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { test } = require("node:test");
const { main, tmp } = require("./setup");
const { exportInfo, exportTab, importTab, peekTab, TransferError } = main("tabs/tabArchive");
const { heavyParts } = main("tabs/tabWeight");

const homes = { claudeProjects: path.join(tmp, "claude"), codexHome: path.join(tmp, "codex") };
const dir = path.join(tmp, "old", "2030-01-01-1200"), zip = path.join(tmp, "tab.zip"), root = path.join(tmp, "new");
const put = (rel, text) => { const f = path.join(dir, rel); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, text); return f; };

test("a tab goes into an archive and comes out in a new place with its paths moved", async () => {
  const picture = put(".duo/chat/1-1.png", "picture");
  put(".duo/tmp/shot.jpg", "a passing shot");
  put("game/index.html", "<p>hello");
  put(".tmp/try/shot.png", "a try");
  put("builds/old/a.bin", "heavy");
  put("builds/keep/b.bin", "heavy too");
  const outside = path.join(tmp, "elsewhere.png"), said = `see ${picture}`;
  put(".duo/state.json", JSON.stringify({ msgs: [{ n: 1, from: "user", text: said, at: 1, images: [picture, outside] }],
    result: { target: path.join(dir, "game", "index.html"), device: "phone" },
    alarms: [{ id: "a1", secs: 600, at: 5, act: "say", text: "look", wake: true, warn: true, who: [] }] }));

  assert.equal((await exportInfo(dir, homes)).tmp, 5);
  const parts = [{ path: "builds", on: false }, { path: "builds/keep", on: true }];
  const made = await exportTab({ dir, out: zip, title: "My game", withMemory: false, parts, homes, focusVersion: "0.0.0" });
  assert.equal(made.skipped, 0);
  const seen = await peekTab(zip);
  assert.equal(seen.title, "My game");
  assert.equal(seen.memory, false);

  const back = await importTab({ zip, root, homes });
  assert.equal(back.title, "My game");
  assert.deepEqual(back.notes, []);
  assert.equal(path.dirname(back.dir), root);
  const st = JSON.parse(fs.readFileSync(path.join(back.dir, ".duo", "state.json"), "utf8"));
  assert.equal(st.result.target, path.join(back.dir, "game", "index.html"));
  assert.deepEqual(st.msgs[0].images, [path.join(back.dir, ".duo", "chat", "1-1.png"), outside]);
  assert.equal(st.msgs[0].text, said); // the words of a message stay as written
  assert.deepEqual([st.alarms[0].secs, st.alarms[0].at], [600, undefined]); // the tab and its copy do not ring both
  assert.equal(fs.readFileSync(st.msgs[0].images[0], "utf8"), "picture");
  assert.equal(fs.existsSync(path.join(back.dir, ".duo", "tmp")), false);
  assert.deepEqual(fs.readdirSync(back.dir).sort(), [".duo", "builds", "game"]); // no .tmp
  assert.deepEqual(fs.readdirSync(path.join(back.dir, "builds")), ["keep"]);

  const twice = await importTab({ zip, root, homes });
  assert.equal(twice.dir, `${back.dir} 2`); // never over a folder that is there
});

test("a copy on the same computer leaves the conversations to the first tab, and an autopause to its account", async () => {
  const from = path.join(tmp, "two", "2030-01-02-1200"), out = path.join(tmp, "two.zip"), session = "11111111-2222-3333-4444-555555555555";
  fs.mkdirSync(path.join(from, ".duo"), { recursive: true });
  fs.writeFileSync(path.join(from, ".duo", "state.json"), JSON.stringify({ msgs: [{ n: 1, from: "user", text: "hello", at: 1 }],
    members: [{ id: "m1", kind: "claude", name: "John", session }, { id: "m2", kind: "gemini", name: "Mary", session: "g1" }],
    paused: { m1: true, m2: true }, off: { m1: true }, autoHold: { m1: { kind: "five", pct: 99, until: 5, paused: true, off: true } }, autoLet: { m2: ["five:5"] } }));
  await exportTab({ dir: from, out, title: "Two", withMemory: false, homes, focusVersion: "0.0.0" });
  const back = await importTab({ zip: out, root: path.join(tmp, "new2"), homes });
  const st = JSON.parse(fs.readFileSync(path.join(back.dir, ".duo", "state.json"), "utf8"));
  assert.deepEqual(st.members.map((m) => [m.name, m.session]), [["John", undefined], ["Mary", undefined]]);
  assert.deepEqual([st.paused, st.off, st.autoHold, st.autoLet], [{ m2: true }, {}, undefined, undefined]);
});

test("workflow runs go by themselves: whole or not at all, and then it is said", async () => {
  const from = path.join(tmp, "runs", "2030-01-03-1200"), out = (n) => path.join(tmp, `runs-${n}.zip`), at = (no, rel) => path.join(from, "workflow", "runs", String(no), rel);
  const lay = (no, rel, text) => { fs.mkdirSync(path.dirname(at(no, rel)), { recursive: true }); fs.writeFileSync(at(no, rel), text); };
  const ai = (name, memory) => ({ name, kind: "codex", prompt: "", ...(memory ? { memory } : {}) }), square = (id, who) => ({ id, who, what: "", shows: [] }), session = "aaaaaaaa-1111-2222-3333-444444444444", drew = "dddddddd-1111-2222-3333-444444444444";
  const scheme = { block: "", input: "Task", parcels: [], ais: [ai("Dan"), ai("Cid"), ai("Bob", "call")], squares: [square("Dan/draws", "Dan"), square("Cid/models", "Cid"), square("Bob/looks", "Bob"), square("/Look", "")],
    arrows: [["start", "Dan/draws"], ["Dan/draws", "Cid/models"], ["Cid/models", "Bob/looks"], ["Bob/looks", "/Look"], ["/Look", "Cid/models"], ["/Look", "end"]].map(([from, to], i) => ({ id: `${i}`, from, to, parcel: "Work", at: { line: 1, col: 1 } })) };
  const call = (id, q, state = "done") => ({ id, square: q, n: 1, came: [], shows: [], state, at: id, askedAt: id }), given = (no, rel) => ({ no: 1, parcel: "Work", from: "", text: "", round: 1, at: 1, files: [{ name: "x", path: `workflow\\runs\\${no}\\${rel.replace(/\//g, "\\")}`, kind: "any", size: 1 }] });
  const kept = (no, title, state) => {
    lay(no, "run.json", JSON.stringify({ v: 2, name: "Lamp", title, scheme, talks: { Cid: { session }, Dan: { session: drew } }, run: { no, state, at: 1, givens: [given(no, "call-1/out/lamp.glb")], calls: [call(1, "Cid/models"), call(2, "Bob/looks"), call(3, "Cid/models"), call(4, "/Look", state === "done" ? "done" : "open")], counts: {}, boxes: {} } }));
    for (const rel of ["call-1/out/lamp.glb", "call-1/out/try.blend", "call-1/tries/a.png", "call-2/note.txt", "call-3/work.blend", "input/task.png", "case-3.md"]) lay(no, rel, "0123456789");
  };
  kept(1, "Red", "running"); kept(2, "Blue", "done");
  fs.mkdirSync(path.join(from, ".duo"), { recursive: true });
  fs.writeFileSync(path.join(from, ".duo", "state.json"), JSON.stringify({ msgs: [], members: [] }));
  const day = path.join(homes.codexHome, "sessions", "2030", "01", "03");
  fs.mkdirSync(day, { recursive: true });
  for (const id of [session, drew]) fs.writeFileSync(path.join(day, `rollout-2030-01-03T12-00-00-${id}.jsonl`), "{}\n");
  const info = await exportInfo(from, homes);
  assert.deepEqual([info.files, info.memory, info.runs.names, info.runs.files, info.runs.all, info.runs.goes, info.runs.memory, info.runs.done], [1, 0, ["Red"], 16, 1, 1, 3, 1]); // the work comes back to Cid at most: what Dan has said stays here

  const go = async (runs) => { await exportTab({ dir: from, out: out(runs), title: "Runs", withMemory: true, runs, homes, focusVersion: "0.0.0" }).then((x) => { go.left = x.left; }); const back = await importTab({ zip: out(runs), root: path.join(tmp, `runs-${runs}`), homes }); return { ...back, memory: (await peekTab(out(runs))).memory }; };
  const list = (dir, no) => { const base = path.join(dir, "workflow", "runs", String(no)); return fs.existsSync(base) ? fs.readdirSync(base, { recursive: true, withFileTypes: true }).filter((e) => e.isFile()).map((e) => path.relative(base, path.join(e.parentPath, e.name)).replace(/\\/g, "/")).sort() : undefined; };
  const all = await go("all");
  assert.deepEqual([list(all.dir, 1).length, go.left, all.memory], [8, [], true]);
  const none = await go("none");
  assert.deepEqual([list(none.dir, 1), go.left, none.memory, none.notes], [undefined, ["Red"], false, [{ code: "runsStayed", vars: { names: "Red" } }]]);
});

test("the same files go into the archive once and come out each in its place; names of one file that nobody writes to are names again", async () => {
  const from = path.join(tmp, "same", "2030-01-04-1200"), out = path.join(tmp, "same.zip"), old = new Date(2020, 0, 4), body = (c) => c.repeat(40000), at = (rel) => path.join(from, rel);
  const lay = (rel, text) => { fs.mkdirSync(path.dirname(at(rel)), { recursive: true }); fs.writeFileSync(at(rel), text); fs.utimesSync(at(rel), old, old); };
  for (const [rel, text] of [["a/one.bin", body("x")], ["b/two.bin", body("x")], ["c/other.bin", body("y")], ["d/small.txt", "x"], ["e/small.txt", "x"], ["g/kept.bin", body("z")], [".duo/state.json", JSON.stringify({ msgs: [], members: [] })]]) lay(rel, text);
  fs.mkdirSync(at("h"));
  fs.linkSync(at("g/kept.bin"), at("h/kept.bin"));
  fs.chmodSync(at("g/kept.bin"), 0o444);
  assert.equal((await exportInfo(from, homes)).bytes, 4 * 40000 + 2 + fs.statSync(at(".duo/state.json")).size); // (that two of them are equal is seen when they are packed)
  await exportTab({ dir: from, out, title: "Same", withMemory: false, homes, focusVersion: "0.0.0" });
  assert.equal((await peekTab(out)).files, 7); // one, other, small twice, kept, the state and the manifest
  const back = await importTab({ zip: out, root: path.join(tmp, "new-same"), homes }), there = (rel) => path.join(back.dir, rel), read = (rel) => fs.readFileSync(there(rel), "utf8");
  assert.deepEqual([read("a/one.bin") === body("x"), read("b/two.bin") === body("x"), read("c/other.bin") === body("y"), read("e/small.txt"), read("h/kept.bin") === body("z")], [true, true, true, "x", true]);
  fs.writeFileSync(there("b/two.bin"), "mine"); // what may be written to is a file by itself
  assert.equal(read("a/one.bin"), body("x"));
  assert.equal(fs.statSync(there("g/kept.bin")).nlink, 2);
  assert.throws(() => fs.writeFileSync(there("g/kept.bin"), "spoilt"), { code: /^(EPERM|EACCES)$/ });
});

test("a tab of many thousands of folders goes into the archive whole", async () => {
  const many = path.join(tmp, "many", "2030-01-02-1200"), out = path.join(tmp, "many.zip");
  fs.mkdirSync(path.join(many, ".duo"), { recursive: true });
  fs.writeFileSync(path.join(many, ".duo", "state.json"), "{}");
  for (let i = 0; i < 70; i++) for (let k = 0; k < 90; k++) fs.mkdirSync(path.join(many, "deep", `${i}`, `${k}`), { recursive: true });
  for (let i = 0; i < 1200; i++) fs.writeFileSync(path.join(many, "deep", `${i % 70}`, `${i}.txt`), `${i}`);
  const made = await exportTab({ dir: many, out, title: "Many", withMemory: false, homes, focusVersion: "0.0.0" });
  assert.deepEqual([made.files, made.skipped], [1201, 0]);
  const back = await importTab({ zip: out, root, homes }), there = fs.readdirSync(back.dir, { recursive: true, withFileTypes: true });
  assert.equal(there.filter((e) => e.isFile()).length, 1201);
  assert.equal(there.filter((e) => e.isDirectory()).length, 70 * 90 + 70 + 2);
  assert.equal(fs.readFileSync(path.join(back.dir, "deep", "9", "1199.txt"), "utf8"), "1199");
});

test("the count tells its parts as they are known; an export or import that is stopped leaves nothing behind", async () => {
  const from = path.join(tmp, "stop", "2030-01-06-1200"), out = path.join(tmp, "stop.zip"), fresh = path.join(tmp, "new-stop");
  fs.mkdirSync(path.join(from, ".duo"), { recursive: true });
  fs.writeFileSync(path.join(from, ".duo", "state.json"), JSON.stringify({ msgs: [], members: [{ id: "m1", kind: "claude", name: "Ann" }] }));
  for (let i = 0; i < 40; i++) fs.writeFileSync(path.join(from, `f${i}.bin`), Buffer.alloc(200_000, i));
  const told = [], info = await exportInfo(from, homes, { tell: (x) => told.push(structuredClone(x)) });
  assert.deepEqual([told[0], told.filter((x) => x.seen).at(-1).seen.files, info.files], [{ has: { ais: [{ kind: "claude", name: "Ann" }] } }, 41, 41]);
  assert.deepEqual(told.filter((x) => x.bytes !== undefined).map((x) => x.bytes), [info.bytes]);

  /** Stopped at the first word of its progress in this step. */
  const stopped = (step) => { const it = new AbortController(); return { stop: it.signal, onProgress: (_d, _t, now) => { if (now === step) it.abort(new TransferError("stopped")); } }; };
  const at = path.dirname(out), tab = { dir: from, out, title: "Stop", withMemory: false, homes, focusVersion: "0.0.0" };
  await assert.rejects(exportTab({ ...tab, ...stopped("pack") }), { code: "stopped" });
  assert.deepEqual(fs.readdirSync(at).filter((n) => n.startsWith("stop.zip")), []);
  await assert.rejects(exportInfo(from, homes, { stop: AbortSignal.abort(new TransferError("stopped")) }), { code: "stopped" });
  await exportTab(tab);
  await assert.rejects(importTab({ zip: out, root: fresh, homes, ...stopped() }), { code: "stopped" });
  assert.deepEqual(fs.readdirSync(fresh), []);
});

test("what is no tab is refused", async () => {
  const empty = path.join(tmp, "empty");
  fs.mkdirSync(empty);
  await assert.rejects(exportTab({ dir: empty, out: path.join(tmp, "x.zip"), title: "", withMemory: false, homes, focusVersion: "0.0.0" }), { code: "notTabFolder" });
  const text = path.join(tmp, "text.zip");
  fs.writeFileSync(text, "not a zip");
  await assert.rejects(peekTab(text), (e) => typeof e.code === "string");
});

test("the heavy folders are named once each, those made anew apart", () => {
  const MB = 1024 * 1024, f = (rel, mb) => ({ rel, size: mb * MB });
  const list = heavyParts([f("build/shots/1.png", 900), f("build/notes.txt", 1), f(".drafts/a/1.bin", 300), f(".drafts/b/1.bin", 300), f(".drafts/c/1.bin", 300),
    f(".drafts/d/1.bin", 300), f("game/Assets/a.fbx", 400), f("game/ProjectSettings/p.asset", 1), f("game/Library/x", 700), f("tool/tool.csproj", 1),
    f("tool/bin/tool.exe", 200), f("bin/sound.wav", 150), f(".git/objects/1", 800), f("small/a", 20)], "tool/bin/index.html");
  assert.deepEqual(list.map((x) => [x.path, x.bytes / MB, x.remade]), [[".drafts", 1200, false], ["build/shots", 900, false], ["game/Library", 700, true],
    ["game/Assets", 400, false], ["tool/bin", 200, false], ["bin", 150, false]]); // tool/bin holds the result's page
});
