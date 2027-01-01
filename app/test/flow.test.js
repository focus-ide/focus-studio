// Workflows: a scheme built from its file, where the files are looked for, the course of a run, a run with stand-in AIs.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { afterEach, test } = require("node:test");
const zlib = require("node:zlib");
const { addTab, main, tmp, withGit, withScheme } = require("./setup");

// no AI's program and no process of the scheme starts: the scheme is built here, what an AI is told is kept
const members = main("members/memberLifecycle"), input = main("members/terminalInput"), processes = main("core/processes");
const told = [];
members.startMember = (m) => { m.pty = { pid: 0, write() {}, kill() {} }; m.up = true; };
members.stopMember = (m) => { m.pty = undefined; return []; };
input.memberSend = (m, text) => told.push([m.name, text]);
/** The conversations that are not on this computer; every other one is. */
const lost = new Set();
members.conversationAt = (m) => (m.session && !lost.has(m.session) ? 1 : undefined);
processes.findExecutable = () => "claude.exe";
main("members/codexProgram").findCodex = () => "codex.exe";
main("members/geminiProgram").findGemini = () => "agy.exe";
const { build, callView } = main("flow/build");
const { givenOf } = main("flow/engine");
const { openScheme } = main("flow/scheme"); // the real one, with a process of its own
main("flow/scheme").openScheme = async (_home, file, as) => {
  if (as === undefined && !fs.existsSync(file)) return { file, source: "", faults: [{ text: "The file cannot be read" }], code: async () => ({}), end() {} };
  const source = as ?? fs.readFileSync(file, "utf8"), b = build(source);
  return { ...b, file, source, end() {}, code: async (on, r, call, given, ran) => {
    const view = callView(call, call.came.map((c) => givenOf(r, c.given)), r.givens);
    if (on === "call" && !b.handlers.call.has(call.square)) return {};
    if (on === "run") return { value: await b.handlers.run.get(call.square)(view, ran) };
    return { value: on === "call" ? await b.handlers.call.get(call.square)(view) : await b.handlers.give.get(call.square)(view, given) };
  } };
};
const { begin, give, refusal, toAsk } = main("flow/engine");
const { trial } = main("flow/words");
const places = main("flow/places");
const run = main("flow/run");
const { tabState } = main("chat/chatState");
const { tabs } = main("tabs/tabs");

const sketches = fs.readFileSync(path.join(__dirname, "..", "plugins", "workflow", "en", "Sketches.ts"), "utf8");
const scheme = (body) => build(`export default (flow) => {\n  const block = flow.block("B");\n${body}\n};`);
const errors = (b) => b.faults.filter((f) => !f.warn);
/** The call that stands open now, as made. */
function ask(s, r) { const l = toAsk(s, r); l.forEach((c) => { c.state = "open"; }); return l.map((c) => c.square); }
const image = (n) => ({ name: `${n}.png`, path: path.join(tmp, `${n}.png`), kind: "image", size: 1 });

afterEach(() => { for (const id of [...tabs.keys()]) run.flowClosed(id); tabs.clear(); told.length = 0; });

test("the schemes that come with Focus are built without a remark and come to an end", () => {
  const root = places.readyRoot();
  for (const lang of ["en", "ru"]) for (const f of fs.readdirSync(path.join(root, lang))) {
    const b = build(fs.readFileSync(path.join(root, lang, f), "utf8"));
    assert.deepEqual(b.faults, [], f);
    assert.equal(trial(b.scheme).match(/The work left the block/g).length, 3, f);
  }
});

test("a file with faults: all of them at once, each with its line", () => {
  const b = scheme(`  const a = block.input("A");
  const p = block.parcel("P", { file: 1 });
  const x = block.ai("nobody", { name: "X" });
  block.arrow(block.start, x, a);`);
  assert.equal(b.scheme, undefined);
  assert.deepEqual(errors(b).map((f) => f.line), [4, 5, 5, 6]);
  assert.match(errors(b)[0].text, /no option "file"/);
  assert.match(errors(b)[3].text, /participant/);
  assert.match(errors(build("export default (flow) => {\n  const block = ;\n};"))[0].text, /SyntaxError/);
  assert.match(errors(scheme('  require("child_process");'))[0].text, /cannot be used in a scheme/);
});

test("a circle with neither a valve nor the user in it is refused; with a valve it is not", () => {
  const body = (valve) => `  const a = block.input("A"), d = block.parcel("Draft"), no = block.parcel("No"), ok = block.parcel("Ok");
  const w = block.ai("claude", { name: "W", prompt: "w" }).does("writes"), c = block.ai("codex", { name: "C", prompt: "c" }).does("checks");
  block.arrow(block.start, w, a); block.arrow(w, c, d); block.arrow(c, w, no${valve}); block.arrow(c, block.end, ok);`;
  assert.match(errors(scheme(body("")))[0].text, /neither a valve nor the user/);
  assert.deepEqual(errors(scheme(body(", { rounds: 2, then: block.end }"))), []);
});

test("arrows and buttons that cannot work as written are told of", () => {
  const body = (arrows) => scheme(`  const a = block.input("A"), d = block.parcel("Draft"), no = block.parcel("No"), ok = block.parcel("Ok");
  const w = block.ai("claude", { name: "W", prompt: "w" }).does("writes"), u = block.person.does("decides");
  block.arrow(block.start, w, a); block.arrow(u, block.end, ok);\n${arrows}`);
  assert.match(errors(body("  block.arrow(w, u, d, { rounds: 2, then: block.end }); block.arrow(u, w, no);"))[0].text, /leads on. Remove rounds/);
  assert.match(errors(body("  block.arrow(w, u, d); block.arrow(u, w, no, { rounds: 2, then: block.start });"))[0].text, /then is a square or block.end/);
  assert.match(errors(body('  block.arrow(w, u, d); block.arrow(u, w, no, { button: "Again" }); block.arrow(u, u, no, { button: "Later" });'))[0].text, /two buttons/);
  const painter = scheme(`  const a = block.input("A"), p = block.parcel("Picture", { files: 1, kind: "image" });
  const w = block.ai("claude", { name: "W", prompt: "w" }).does("paints");
  block.arrow(block.start, w, a); block.arrow(w, block.end, p);`);
  assert.deepEqual(errors(painter), []);
  assert.match(painter.faults[0].text, /by code only/);
});

test("a valve inside a wider circle counts anew each time that circle goes round", () => {
  const { scheme: s, faults } = scheme(`  const a = block.input("Bug"), patch = block.parcel("Patch"), red = block.parcel("Red"), green = block.parcel("Green"), remarks = block.parcel("Remarks"), ok = block.parcel("Ok");
  const fixes = block.ai("claude", { name: "F", prompt: "f" }).does("fixes"), tests = block.ai("codex", { name: "T", prompt: "t" }).does("tests");
  const reviews = block.ai("gemini", { name: "R", prompt: "r" }).does("reviews"), decides = block.person.does("decides", { shows: [ok] });
  block.arrow(block.start, fixes, a); block.arrow(fixes, tests, patch); block.arrow(tests, fixes, red, { rounds: 2, then: decides });
  block.arrow(tests, reviews, green); block.arrow(reviews, fixes, remarks, { rounds: 3, then: decides }); block.arrow(reviews, decides, ok);
  block.arrow(decides, block.end, block.parcel("Accepted"));`);
  assert.deepEqual(faults.map((f) => [f.warn, /then leads past "R: reviews"/.test(f.text)]), [[true, true]]); // a scheme without remarks is only warned
  const r = begin(s, 3, { text: "t", files: [] }), next = (parcel) => { const [who] = ask(s, r); give(s, r, r.calls.at(-1), { parcel }); return who; };
  assert.equal(r.calls[0].id, 301);
  assert.deepEqual(["Patch", "Red", "Patch", "Green", "Remarks", "Patch", "Red", "Patch", "Red"].map(next), // one return of the tests in each round of the review
    ["F/fixes", "T/tests", "F/fixes", "T/tests", "R/reviews", "F/fixes", "T/tests", "F/fixes", "T/tests"]);
  assert.deepEqual(ask(s, r), ["/decides"]);
});

test("several who judge the same work side by side: what one of them returns does not give the others their rounds anew", () => {
  const { scheme: s } = scheme(`  const task = block.input("Task", { text: true }), draft = block.parcel("Draft", { text: true }), w = block.ai("claude", { name: "W", prompt: "w" }).does("writes"), u = block.person.does("accepts", { shows: [draft] });
  block.arrow(block.start, w, task);
  for (const n of ["A", "B", "C"]) { const c = block.ai("codex", { name: n, prompt: "c" }).does("checks " + n); block.arrow(w, c, draft); block.arrow(c, w, block.parcel("No " + n), { rounds: 3, then: u }); block.arrow(c, u, block.parcel("Yes " + n)); }
  block.arrow(u, w, block.parcel("Redo")); block.arrow(u, block.end, block.parcel("Accepted"));`);
  const r = begin(s, 1, { text: "t", files: [] });
  for (let i = 0; i < 40 && !r.calls.some((c) => c.square === "/accepts"); i++) for (const c of toAsk(s, r)) {
    c.state = "open";
    const name = c.square.split("/")[0];
    give(s, r, c, name === "W" ? { parcel: "Draft", text: "v" } : { parcel: `${name === "C" && c.n > 1 ? "Yes" : "No"} ${name}` }, 1);
  }
  // two return it again and again, the third is content with the second one: the third return of the two is the last
  assert.deepEqual([["A", "B", "C"].map((n) => r.givens.filter((g) => g.parcel === `No ${n}`).length), toAsk(s, r).map((c) => c.square), r.calls.at(-1).came.filter((c) => c.over).map((c) => c.over)], [[3, 3, 1], ["/accepts"], [3, 3]]);
});

test("the course: a valve lets the work back a counted number of times, the user's return counts anew", () => {
  const { scheme: s } = build(sketches), r = begin(s, 1, { text: "a kettle", files: [] });
  const [draws, checks, decides] = s.squares.map((q) => q.id), last = () => r.calls.at(-1), two = [image("1"), image("2")];
  const step = (g) => give(s, r, last(), g);
  assert.deepEqual(ask(s, r), [draws]); // the critic has the input too, but it wakes nobody
  step({ parcel: "Sketches", files: two });
  assert.deepEqual(ask(s, r), [checks]);
  assert.deepEqual(last().came.map((c) => givenOf(r, c.given).parcel), ["Input", "Sketches"]);
  step({ parcel: "Why not", text: "no visor" });
  assert.deepEqual(ask(s, r), [draws]);
  step({ parcel: "Sketches", files: two });
  ask(s, r);
  step({ parcel: "Why not", text: "still none" });
  assert.deepEqual(ask(s, r), [decides]); // the second refusal: the rounds are used up
  assert.equal(last().came[0].over, 2);
  assert.match(refusal(s, r, last(), { parcel: "Chosen sketch", picked: [3] }), /no number 3/);
  step({ parcel: "Why not", text: "make it green" });
  assert.deepEqual(r.counts, {});
  ask(s, r);
  step({ parcel: "Sketches", files: two });
  assert.deepEqual(ask(s, r), [checks]);
  assert.match(main("flow/caseWords").coverOf(s, r, { s, r }, last(), "Wanda"), /#1, THE USER, at "Quality check": make it green/); // the critic hears the user's word
  step({ parcel: "Good" });
  ask(s, r);
  step({ parcel: "Chosen sketch", picked: [2] });
  assert.equal(r.state, "done");
  assert.deepEqual(r.givens.at(-1).files.map((f) => f.name), ["2.png"]);
});

test("a square that two arrows wake waits for both", () => {
  const { scheme: s, faults } = scheme(`  const a = block.input("A"), one = block.parcel("One"), two = block.parcel("Two"), out = block.parcel("Out");
  const x = block.ai("claude", { name: "X", prompt: "x" }).does("x"), y = block.ai("codex", { name: "Y", prompt: "y" }).does("y");
  const z = block.ai("gemini", { name: "Z", prompt: "z" }).does("z");
  block.arrow(block.start, x, a); block.arrow(block.start, y, a);
  block.arrow(x, z, one); block.arrow(y, z, two); block.arrow(z, block.end, out);`);
  assert.deepEqual(faults, []);
  const r = begin(s, 1, { text: "t", files: [] });
  assert.deepEqual(ask(s, r), ["X/x", "Y/y"]);
  give(s, r, r.calls[0], { parcel: "One" });
  assert.deepEqual(ask(s, r), []);
  give(s, r, r.calls[1], { parcel: "Two" });
  assert.deepEqual(ask(s, r), ["Z/z"]);
});

test("where a workflow is found: the tab's own first, then the user's, then those of Focus; a file put there is there at once", () => {
  const { home } = addTab("t0", [["m1", "claude", "John"]]), put = (dir) => { fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(path.join(dir, "Sketches.ts"), sketches); };
  assert.equal(places.findFlow(home, "sketches").from, "focus");
  put(places.ownRoot());
  assert.deepEqual([places.findFlow(home, "Sketches").from, places.own().map((x) => x.name)], ["own", ["Sketches"]]);
  put(places.tabRoot(home));
  assert.equal(places.findFlow(home, "Sketches").from, "tab");
  fs.rmSync(places.ownRoot(), { recursive: true });
  assert.deepEqual(places.own(), []);
});

test("a run: files are kept in its folder, a wrong parcel is not taken, the user's word in the chat counts, the leader hears of the end", async () => {
  const t = addTab("t1", [["m1", "claude", "John"]]);
  for (const n of ["1", "2", "3"]) fs.writeFileSync(path.join(t.home, `${n}.png`), n);
  assert.match(await run.startRun(t, "Sketches", "m1", { text: "a kettle", files: ["none.png"] }), /no such file/);
  assert.match(await run.startRun(t, "Sketches", "m1", { text: "", files: ["1.png"] }), /text is empty/);
  const l = await run.startRun(t, "Sketches", "m1", { text: "a kettle", files: ["1.png"] });
  assert.equal(l.r.no, 1);
  assert.match(await run.startRun(t, "Bug fix", "m1", { text: "another scheme", files: [] }), /"Sketches" is at work in this tab, run 1/);
  await new Promise(setImmediate);
  assert.equal(told[0][0], "Elsa-1");
  assert.match(told[0][1], /Call 101: draws sketches[\s\S]*a kettle[\s\S]*input[\\/]1\.png[\s\S]*\[Sketches\]: exactly 2 file\(s\) \(image\)/);
  const [elsa] = t.workers, by = (m, call, g) => run.giveByWorker("t1", m.id, call, { parcel: "", text: "", files: [], picked: [], cannot: "", ...g });
  assert.match(await by(elsa, 101, { parcel: "Sketches", files: ["1.png"] }), /^Not taken.*got 1 file/);
  assert.match(await by(elsa, 101, { parcel: "Sketches", files: ["2.png", "3.png"] }), /^Taken/);
  assert.equal(fs.existsSync(path.join(l.dir, "call-101", "2.png")), true);
  await new Promise(setImmediate);
  const wanda = t.workers[1];
  assert.match(await by(elsa, 102, { parcel: "Good" }), /not yours/);
  await by(wanda, 102, { parcel: "Good" });
  // the user's square: only their own word, said after it began to wait
  const answer = (message) => run.answerByAi("t1", "m1", { call: 103, message, parcel: "Chosen sketch", text: "", files: [], picked: [2] });
  assert.match(await answer(undefined), /the user's/);
  const { postToChat } = main("chat/chatMessages");
  await new Promise((r) => setTimeout(r, 5));
  postToChat("t1", "user", "the second one");
  const said = tabState("t1").msgs.filter((m) => m.from === "user").at(-1);
  assert.match(await answer(said.n), /^Taken as the user's answer/);
  assert.equal(l.r.state, "done");
  const kept = JSON.parse(fs.readFileSync(path.join(l.dir, "run.json"), "utf8"));
  assert.deepEqual(kept.run.givens.at(-1).files.map((f) => f.path.replace(/\\/g, "/")), ["workflow/runs/1/call-101/3.png"]);
  const end = tabState("t1").msgs.at(-1);
  assert.deepEqual([end.from, end.to, /finished/.test(end.text)], ["focus", ["m1"], true]);
  // its end is for the user too, what the scheme shows of its course only for the AIs
  assert.deepEqual(tabState("t1").msgs.filter((m) => m.from === "focus" && !m.onScheme).map((m) => m.n), [said.n + 1, end.n]);
  assert.ok(tabState("t1").msgs.some((m) => m.onScheme && /waits for you|is waiting/.test(m.text)));
});

const turn = () => new Promise(setImmediate);
const until = async (ok) => { for (let i = 0; i < 200 && !ok(); i++) await new Promise((go) => setTimeout(go, 10)); };
/** workflow_state as the AI of the chat gets it. */
const stateNow = (t) => main("flow/flowCalls").flowCall(t.id, { action: "workflow_state", agent: "m1", helper: true });
const given = (id, m, call, g) => run.giveByWorker(id, m.id, call, { parcel: "", text: "", files: [], picked: [], cannot: "", ...g });
/** A tab with a scheme of its own: one AI writes, the user accepts or returns. */
function writing(id, ai = "") {
  const t = addTab(id, [["m1", "claude", "John"]]);
  fs.mkdirSync(places.tabRoot(t.home), { recursive: true });
  fs.writeFileSync(path.join(places.tabRoot(t.home), "Notes.ts"), `export default (flow) => {
  const block = flow.block("Notes"), task = block.input("Task", { text: true, files: [0, 1] }), note = block.parcel("Note", { text: true }), ok = block.parcel("Ok"), more = block.parcel("More", { text: true });
  const writes = block.ai("claude", { name: "Ann", prompt: "write"${ai} }).does("writes", { shows: [task] }), reads = block.person.does("reads");
  block.arrow(block.start, writes, task); block.arrow(writes, reads, note);
  block.arrow(reads, writes, more, { button: "More" }); block.arrow(reads, block.end, ok, { button: "Accept" });
};`);
  return t;
}

test("what was given stays as it was given; the same file, given again by its path or as a copy, takes its room once", async () => {
  const t = writing("t2k", ""), file = path.join(places.tabRoot(t.home), "Notes.ts"), body = (c) => c.repeat(9000), ino = (f) => fs.statSync(f, { bigint: true }).ino;
  fs.writeFileSync(file, fs.readFileSync(file, "utf8").replace('block.parcel("Note", { text: true })', 'block.parcel("Note", { text: true, files: [1, 3] })'));
  const l = await run.startRun(t, "Notes", "m1", { text: "x", files: [] }), at = (n, f) => path.join(l.dir, `call-${n}`, f), ann = () => t.workers[0];
  await turn();
  fs.writeFileSync(at(101, "model.txt"), body("m")); fs.writeFileSync(at(101, "paint.txt"), body("p"));
  assert.match(await given("t2k", ann(), 101, { parcel: "Note", text: "1", files: [at(101, "model.txt"), at(101, "paint.txt")] }), /^Taken/);
  assert.throws(() => fs.writeFileSync(at(101, "paint.txt"), "spoilt"), { code: /^(EPERM|EACCES)$/ });
  await run.giveByPerson("t2k", 102, { parcel: "More", text: "another paint" });
  await turn();
  // the model by the path it has, a copy of the first paint, a new one
  fs.copyFileSync(at(101, "paint.txt"), at(103, "paint.txt")); fs.writeFileSync(at(103, "new.txt"), body("n"));
  assert.match(await given("t2k", ann(), 103, { parcel: "Note", text: "2", files: [at(101, "model.txt"), at(103, "paint.txt"), at(103, "new.txt")] }), /^Taken/);
  assert.deepEqual(l.r.givens.at(-1).files.map((f) => f.path), ["model.txt", "paint.txt", "new.txt"].map((f) => at(103, f))); // each has a place of its own, what lies beside it is found
  await until(() => ino(at(103, "paint.txt")) === ino(at(101, "paint.txt")));
  assert.deepEqual([ino(at(103, "model.txt")) === ino(at(101, "model.txt")), ino(at(103, "paint.txt")) === ino(at(101, "paint.txt")), fs.statSync(at(103, "new.txt")).nlink], [true, true, 1]);
  assert.deepEqual([fs.readFileSync(at(101, "paint.txt"), "utf8"), fs.readFileSync(at(103, "paint.txt"), "utf8")], [body("p"), body("p")]);
  // the folder weighs what it takes
  const { dirBytes } = main("tabs/earlierTabs"), small = fs.readdirSync(l.dir, { recursive: true, withFileTypes: true }).filter((e) => e.isFile() && !/^(model|paint|new)\.txt$/.test(e.name)).reduce((n, e) => n + fs.statSync(path.join(e.parentPath, e.name)).size, 0);
  assert.equal(await dirBytes(l.dir), 3 * 9000 + small);
  // and so it comes out of an archive: once in it, one file with two names again, not to be written to
  const { exportTab, importTab, peekTab } = main("tabs/tabArchive"), zip = path.join(tmp, "t2k.zip"), homes = { claudeProjects: path.join(tmp, "none"), codexHome: path.join(tmp, "none") };
  for (const n of [101, 103]) for (const f of ["model.txt", "paint.txt"]) assert.equal(fs.existsSync(at(n, f)), true);
  main("flow/run").keepRuns("t2k");
  fs.mkdirSync(path.join(t.home, ".duo"), { recursive: true });
  if (!fs.existsSync(path.join(t.home, ".duo", "state.json"))) fs.writeFileSync(path.join(t.home, ".duo", "state.json"), JSON.stringify({ msgs: [] }));
  await exportTab({ dir: t.home, out: zip, title: "Two", withMemory: false, homes, focusVersion: "0" });
  const back = await importTab({ zip, root: path.join(tmp, "t2k-new"), homes }), there = (n, f) => path.join(back.dir, "workflow", "runs", "1", `call-${n}`, f);
  assert.deepEqual([fs.readFileSync(there(103, "model.txt"), "utf8") === body("m"), (await peekTab(zip)).files > 0], [true, true]);
  assert.throws(() => fs.writeFileSync(there(103, "paint.txt"), "spoilt"), { code: /^(EPERM|EACCES)$/ });
  assert.throws(() => fs.writeFileSync(there(101, "model.txt"), "spoilt"), { code: /^(EPERM|EACCES)$/ });
  run.stopRun("t2k");
});

test("of the folder of a call only tmp is ever deleted, once its parcel was taken, and not when anything leads into it: a word, a file, what an AI was told", async () => {
  const t = writing("t2t"), file = path.join(places.tabRoot(t.home), "Notes.ts"), { planTidy, stillFree, sweep, tabSpoken, tidyRun } = main("flow/tidy"), { bringBack } = main("flow/putAway"), { filesOf } = main("flow/each");
  fs.writeFileSync(file, fs.readFileSync(file, "utf8").replace('block.parcel("Note", { text: true })', 'block.parcel("Note", { text: true, files: [1, 3] })'));
  const l = await run.startRun(t, "Notes", "m1", { text: "x", files: [] }), dir = l.dir, lay = (n, rel, text = `made by ${n}`) => { const f = path.join(dir, `call-${n}`, rel); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, text); return f; };
  l.tidies = undefined; // (by hand here)
  const here = (n) => fs.readdirSync(path.join(dir, `call-${n}`), { recursive: true, withFileTypes: true }).filter((e) => e.isFile()).map((e) => path.relative(path.join(dir, `call-${n}`), path.join(e.parentPath, e.name)).replace(/\\/g, "/")).sort();
  const told = (...words) => tabSpoken(t.home, [l.r], words), look = async (...words) => planTidy(dir, l.s, l.r, await told(...words)), free = async (...words) => (await look(...words)).free.map((x) => path.basename(path.dirname(x.at)));
  const next = async (n, files) => { await turn(); assert.match(await given("t2t", t.workers[0], n, { parcel: "Note", text: "here it is", files }), /^Taken/); await turn(); }, more = async () => { await run.giveByPerson("t2t", l.r.calls.at(-1).id, { parcel: "More", text: "again" }); await turn(); };
  await turn();
  const own = ["Base.png", "MR.png", "build.py", "trial.glb", "work.blend"], tries = ["tmp/deep/bake.npz", "tmp/my plan.sql", "tmp/try.png", "tmp/Т.png", "tmp/x.y"];
  for (const f of [...own, ...tries]) lay(101, f);
  assert.deepEqual(await free(), []); // the call is not over
  await next(101, [lay(101, "hat.obj")]);
  assert.deepEqual(await free(), ["call-101"]);
  // words: however the path is written, a folder in it by its name alone too
  for (const w of ["keep call-101/tmp/x.y", "[keep](call-101/tmp/my%20plan.sql)", "%D0%A2.PNG is right", "see tmp/*.png", "all of ..\\call-101\\tmp", "it lies in deep", "it is _try.png_.", "`tmp/my plan.sql`", "D:\\old\\runs\\1\\call-101\\tmp\\gone.png"]) assert.deepEqual(await free(w), [], w);
  for (const w of ["build/tmp/try2.png", "my-try.png", "try.png.bak", "call-103/tmp/x.y", "tmp", "deeper", "src/deep/a.c"]) assert.deepEqual(await free(w), ["call-101"], w);
  // files that stay, of its own call and of another one under way
  await more();
  const ways = { "a.py": 'glob("tmp/*.png")', "b.py": 'os.path.join(here, "tmp", name)', "c.sh": "cd tmp && ls", "d.json": JSON.stringify({ text: "made\ntmp/x.y" }), "e.blend": zlib.gzipSync("..\0//tmp\\paint.png\0.."), "f.bin": Buffer.from("x//tmp/a.png", "utf16le") };
  for (const [name, text] of Object.entries(ways)) { const f = lay(101, name, text); assert.deepEqual(await free(), [], name); fs.unlinkSync(f); }
  for (const text of ["../call-101/tmp/a.png", "call-101%2Ftmp%2Fa.png", 'last = "../call-101"\nopen(last + "/tmp/a.png")']) { const f = lay(103, "b.py", text); assert.deepEqual(await free(), [], text); fs.unlinkSync(f); }
  for (const text of [".tmp/a.png", "attempt/1", "tmp = 1", "../call-103/tmp/a.png"]) { const f = lay(103, "b.py", text); assert.deepEqual(await free(), ["call-101"], text); fs.unlinkSync(f); }
  const bad = lay(103, "bad.blend", Buffer.from([0x1f, 0x8b, 1, 2, 3, 4])), blind = await look();
  assert.deepEqual([blind.free, blind.unread], [[], bad]); // what cannot be read may lead anywhere
  fs.unlinkSync(bad);
  // a file given out of tmp stays where it is with all beside it, and what it leads to in the tmp of another call
  await next(103, [lay(103, "tmp/hat.gltf", '{"uri":"tex.png","from":"../../call-101/tmp/a.png"}')]);
  lay(103, "tmp/tex.png");
  assert.deepEqual(await free(), []);
  lay(101, "tmp/x.y");
  fs.chmodSync(path.join(dir, "call-103", "tmp", "hat.gltf"), 0o666);
  lay(103, "tmp/hat.gltf", '{"uri":"tex.png"}');
  assert.deepEqual(await free(), ["call-101"]);
  // what the scheme's code named to an AI, for good, though the call it was told in is over
  l.s.squares[0].asks = true;
  const code = l.scheme.code;
  l.scheme.code = async (op) => (op === "call" ? { value: { note: "mind the colour", refs: ["workflow/runs/1/call-101/tmp/try.png"] } } : { value: "" });
  await more();
  await next(105, [lay(105, "a.txt", "a")]);
  l.scheme.code = code;
  assert.deepEqual([l.r.calls.find((c) => c.id === 105).told.note, await free()], ["mind the colour", []]);
  l.r.calls.find((c) => c.id === 105).told = undefined;
  run.keepRuns("t2t");
  for (const f of fs.readdirSync(dir)) if (f.startsWith("case-")) fs.unlinkSync(path.join(dir, f)); // (it stands there too)
  assert.deepEqual(await free(), ["call-101"]);
  // the last look is right before it is deleted; then only tmp goes. By hand it is carried away and can be brought back
  const plan = await look(), before = here(101);
  assert.deepEqual([(await sweep(stillFree(plan, dir, await told("x.y")), filesOf(l.s, l.r), dir)).files, here(101)], [0, before]);
  assert.deepEqual([(await sweep(plan, filesOf(l.s, l.r), dir, () => false)).files, here(101)], [0, before]); // somebody speaks
  const to = path.join(tmp, "t2t-away"), left = [...own, "hat.obj"].sort();
  assert.equal((await tidyRun(dir)).plan.free.length, 1);
  await tidyRun(dir, to);
  assert.deepEqual([here(101), fs.existsSync(path.join(dir, "call-101", "tmp")), here(103)], [left, false, ["tmp/hat.gltf", "tmp/tex.png"]]);
  assert.deepEqual([await bringBack(to), here(101)], [{ back: 5, stays: [] }, before]);
  await run.giveByPerson("t2t", 106, { parcel: "Ok" });
  assert.deepEqual([(await sweep(await look(), filesOf(l.s, l.r), dir)).files, here(101)], [5, left]);
});

test("a word in another run of the tab while a run is looked over: what it names stays", async () => {
  const t = writing("t2r"), a = await run.startRun(t, "Notes", "m1", { text: "x", files: [] }, undefined, { title: "A" }), b = await run.startRun(t, "Notes", "m1", { text: "y", files: [] }, undefined, { title: "B" }), aside = main("flow/tidyAside"), real = aside.planAside, f = path.join(a.dir, "call-101", "tmp", "try.png");
  await turn();
  fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(f, "x");
  run.CALM.ms = 20;
  let looks = 0;
  aside.planAside = async (o) => { const plan = await real(o); if (!looks++) assert.equal(await run.sayByPerson("t2r", b.r.no, b.s.squares[0].id, undefined, "take call-101/tmp/try.png for it"), ""); return plan; };
  try { await given("t2r", t.workers.find((m) => m.name === "Ann-1"), 101, { parcel: "Note", text: "1" }); await until(() => looks); await new Promise((go) => setTimeout(go, 250)); } finally { aside.planAside = real; }
  assert.deepEqual([fs.existsSync(f), a.tidied], [true, undefined]);
});

test("where the tools put what they make for a participant: pictures and reports into tmp of its call, models and what its script saves beside it", async () => {
  const t = writing("t2o", ', allow: ["blender"]'), l = await run.startRun(t, "Notes", "m1", { text: "x", files: [] }), host = main("tools/toolHost"), real = host.runTool, seen = [];
  await turn();
  fs.writeFileSync(path.join(t.home, "a.py"), "x");
  host.runTool = async (w) => { seen.push([w.tool, path.relative(l.dir, w.out).replace(/\\/g, "/").replace(/-[a-z0-9]+-\d+$/, "-N"), w.report && path.relative(l.dir, w.report).replace(/\\/g, "/")]); return { text: "clean", files: ["x"], images: [], seconds: 1 }; };
  const call = (name) => main("tools/toolCalls").toolCall("t2o", { action: "tool_run", agent: t.workers[0].id, name, files: ["a.py"] });
  try { for (const name of ["photo", "lods", "blender", "blender"]) assert.match(await call(name), /^clean/); } finally { host.runTool = real; }
  assert.deepEqual(seen.map((x) => x.slice(0, 2)), [["photo", "call-101/tmp/photo-N"], ["lods", "call-101/lods-N"], ["blender", "call-101"], ["blender", "call-101"]]);
  assert.match(seen[2][2], /^call-101\/tmp\/blender-/);
  assert.notEqual(seen[2][2], seen[3][2]);
});

test("the folders of a run are put in order by themselves, and how much went is told", async () => {
  const t = writing("t2t2"), l = await run.startRun(t, "Notes", "m1", { text: "x", files: [] }), at = (f) => path.join(l.dir, "call-101", f);
  run.CALM.ms = 20;
  await turn();
  fs.mkdirSync(at("tmp"), { recursive: true });
  for (const f of ["tmp/try.png", "build.py"]) fs.writeFileSync(at(f), "x");
  await given("t2t2", t.workers[0], 101, { parcel: "Note", text: "1" });
  await until(() => l.tidied);
  await run.giveByPerson("t2t2", 102, { parcel: "Ok" });
  await new Promise((go) => setTimeout(go, 150));
  assert.deepEqual([fs.existsSync(at("tmp")), fs.existsSync(at("build.py")), l.tidied], [false, true, { files: 1, bytes: 1 }]);
  assert.match(await main("flow/flowCalls").flowCall("t2t2", { action: "workflow_state", agent: "m1" }), /Deleted by Focus out of the folders tmp of calls that were over: 1 files, 0\.0 MB/);
});

test("the process that looks over the folders of a run has nothing of Electron: there is no app in it", () => {
  const seen = new Set(), go = [path.resolve("out/main/flow/tidyWorker.js")], takes = [];
  for (let f = go.pop(); f; f = go.pop()) if (!seen.has(f)) { seen.add(f); for (const [, name] of fs.readFileSync(f, "utf8").matchAll(/require\("([^"]+)"\)/g)) if (name[0] === ".") go.push(`${path.resolve(path.dirname(f), name)}.js`); else if (name === "electron") takes.push(path.basename(f)); }
  assert.deepEqual([takes, seen.size > 8], [[], true]);
});

test("the files of a run that is stopped, and of a call that was not taken, stay", async () => {
  const t = writing("t2s"), l = await run.startRun(t, "Notes", "m1", { text: "x", files: [] }), f = path.join(l.dir, "call-101", "tmp", "try.png");
  run.CALM.ms = 20;
  await turn();
  fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(f, "x");
  assert.match(await run.giveByWorker("t2s", t.workers[0].id, 101, { parcel: "", text: "", files: [], picked: [], cannot: "no paint" }), /./);
  await new Promise((go) => setTimeout(go, 150));
  assert.equal(fs.existsSync(f), true);
  run.stopRun("t2s");
  await new Promise((go) => setTimeout(go, 150));
  assert.deepEqual([fs.existsSync(f), l.tidied], [true, undefined]);
});

test("nothing the user writes is lost: long words go whole, words and files go along with a parcel that holds none", async () => {
  const t = writing("t2w"), l = await run.startRun(t, "Notes", "m1", { text: "x", files: [] }), long = `${"many words ".repeat(900)}and the last one`, pic = path.join(t.home, "mark.png");
  await turn();
  assert.equal(await run.sayByPerson("t2w", 1, l.s.squares[0].id, 101, long), "");
  const said = l.r.chats[l.s.squares[0].id].says.at(-1);
  assert.deepEqual([fs.readFileSync(said.files[0].path, "utf8") === long, said.text.length < 8100], [true, true]);
  assert.match(said.text, /^many words[^]*all of the words are in the file words\.md/);
  assert.match(run.sayByWorker("t2w", t.workers[0].id, 101, "x".repeat(4001), false), /^Not said: a message holds 4000 characters, yours has 4001/);
  tabState("t2w").msgs.push({ n: 1, from: "user", text: long, at: Date.now() });
  await run.tellRuns("t2w", "m1", { runs: [], text: "", quote: long.trim(), files: [], item: "", allow: [] });
  assert.equal(fs.readFileSync(l.r.notes.at(-1).files[0].path, "utf8"), long);
  assert.match(await given("t2w", t.workers[0], 101, { parcel: "Note", text: "1" }), /^(Taken|Not taken yet)/);
  if (l.r.calls.length < 2) assert.match(await given("t2w", t.workers[0], 101, { parcel: "Note", text: "1" }), /^Taken/);
  fs.writeFileSync(pic, "a mark");
  assert.equal(await run.giveByPerson("t2w", 102, { parcel: "Ok", text: "but mind this", along: [{ path: pic }] }), "");
  const ok = l.r.givens.at(-1);
  assert.deepEqual([ok.parcel, ok.text, ok.along.map((f) => f.name), l.r.state], ["Ok", "but mind this", ["mark.png"], "done"]);
});

test("a run works in the project and the branch it began in, wherever the tab looks later; when they are gone it stands and says so", async () => {
  withScheme(); withGit();
  processes.findExecutable = (name) => (name === "node" ? process.execPath : "claude.exe");
  const git = (dir, ...a) => new Promise((ok, no) => require("node:child_process").execFile("git", ["-C", dir, "-c", "user.name=x", "-c", "user.email=x@x", ...a], (e, out) => (e ? no(e) : ok(out))));
  const t = addTab("t2p", [["m1", "claude", "John"]]), repo = (name) => path.join(tmp, "t2p-repos", name), side = path.join(tmp, "t2p-repos", "one-side");
  for (const n of ["one", "two"]) {
    fs.mkdirSync(repo(n), { recursive: true });
    await git(repo(n), "init", "-q", "-b", "main");
    fs.writeFileSync(path.join(repo(n), "where.js"), `console.log("${n} " + require("path").basename(process.cwd()));`);
    await git(repo(n), "add", "."); await git(repo(n), "commit", "-q", "-m", "x");
  }
  await git(repo("one"), "worktree", "add", "-q", "-b", "side", side);
  fs.mkdirSync(places.tabRoot(t.home), { recursive: true });
  fs.writeFileSync(path.join(places.tabRoot(t.home), "Where.ts"), `export default (flow) => {
  const block = flow.block("Where"), task = block.input("Task", { text: true }), at = block.parcel("At", { text: true }), more = block.parcel("More");
  const runs = block.code.does("runs", { command: ["node", "where.js"], timeout: 20, exit: (call, ran) => ({ parcel: at, text: ran.text }) }), reads = block.person.does("reads");
  block.arrow(block.start, runs, task); block.arrow(runs, reads, at); block.arrow(reads, runs, more, { button: "More" }); block.arrow(reads, block.end, block.parcel("Ok"), { button: "Accept" });
};`);
  Object.assign(t, { project: side, repo: repo("one"), branch: "side" });
  const l = await run.startRun(t, "Where", "m1", { text: "x", files: [] }), open = () => l.r.calls.at(-1), until = async (ok) => { for (let i = 0; i < 300 && !ok(); i++) await new Promise((go) => setTimeout(go, 30)); };
  assert.equal(typeof l, "object");
  const go = async () => { const n = l.r.calls.length; assert.equal(await run.giveByPerson("t2p", open().id, { parcel: "More", text: "" }), ""); await until(() => l.r.calls.length > n + 1 || open().trouble); return open().trouble?.text ?? l.r.givens.at(-1).text.trim(); };
  const go2 = async () => { await run.answerByAi("t2p", "m1", { call: open().id, parcel: "", text: "", files: [], picked: [] }); await until(() => open().trouble); return open().trouble.text; };
  await until(() => l.r.calls.length > 1);
  assert.equal(l.r.givens.at(-1).text.trim(), "one one-side");
  // (a tab that came by an archive of one that is still open: its branch lies in the folder of that one)
  const other = addTab("t2x", [["m1", "claude", "John"]]), home = other.home;
  other.home = path.dirname(side);
  assert.match(await go(), /and the tab “New tab” works with it now\. Two tabs do not write into one folder/);
  other.home = home;
  await run.answerByAi("t2p", "m1", { call: open().id, parcel: "", text: "", files: [], picked: [] });
  await until(() => l.r.givens.at(-1).parcel === "At");
  Object.assign(t, { project: repo("two"), repo: repo("two"), branch: undefined }); // use_project
  assert.equal(await go(), "one one-side");
  await git(repo("one"), "worktree", "remove", side); await git(repo("one"), "switch", "-q", "side"); // the branch jumped into the main folder
  assert.equal(await go(), "one one");
  await git(repo("one"), "switch", "-q", "main");
  assert.match(await go(), /The run began in branch side of project one, and no folder has it now/);
  Object.assign(l.place, { project: repo("one") });
  assert.match(await go2(), /in branch side of project one, and its folder .* has main now, so nothing is run there\./);
  await git(repo("one"), "switch", "-q", "side");
  await run.answerByAi("t2p", "m1", { call: open().id, parcel: "", text: "", files: [], picked: [] }); // made again at the word of the one who leads
  await until(() => l.r.givens.at(-1).parcel === "At");
  assert.equal(l.r.givens.at(-1).text.trim(), "one one");
  // the same folder has another branch: nothing is written there, until the user says that it goes on in it
  Object.assign(t, { project: repo("one"), repo: repo("one"), branch: undefined });
  await git(repo("one"), "switch", "-q", "-c", "other");
  assert.match(await go(), /has other now, so nothing is run there/);
  await run.answerByAi("t2p", "m1", { call: open().id, parcel: "", text: "go on", files: [], picked: [] });
  await until(() => open().trouble);
  assert.match(open().trouble.text, /has other now/);
  await run.answerByAi("t2p", "m1", { call: open().id, parcel: "", text: "other", files: [], picked: [] });
  await until(() => !open().trouble && l.r.givens.at(-1).parcel === "At");
  assert.equal(l.place.branch, "other");
  run.stopRun("t2p");
  // a run that begins on no named branch of the tab knows the one it began on; while its command works no branch is moved
  fs.writeFileSync(path.join(repo("one"), "where.js"), "setTimeout(() => {}, 5000)");
  const l2 = await run.startRun(t, "Where", "m1", { text: "y", files: [] }), { commandIn } = main("git/commandsAt");
  await until(() => commandIn([repo("one")]));
  assert.deepEqual([l2.place.branch, commandIn([repo("one")]).what, commandIn([repo("two")]), (({ what, cmd, title }) => ({ what, cmd, title }))((await main("git/mainMove").takeMain(t, repo("one"), "main", undefined, async () => {})).now.wait)], ["other", "Workflow (runs)", undefined, { what: "step", cmd: "Workflow (runs)", title: "Where: x" }]);
  run.stopRun("t2p");
  await until(() => !commandIn([repo("one")]));
});

test("the branch of a run moves into another folder: its participant begins anew with the place told, the folder that was given follows, a file of another branch is not taken", async () => {
  withScheme(); withGit();
  const git = (dir, ...a) => new Promise((ok, no) => require("node:child_process").execFile("git", ["-C", dir, "-c", "user.name=x", "-c", "user.email=x@x", ...a], (e, out) => (e ? no(e) : ok(out))));
  const t = addTab("t2q", [["m1", "claude", "John"]]), repo = path.join(tmp, "t2q-repos", "one"), side = path.join(tmp, "t2q-repos", "one-side"), files = main("git/gitFiles"), copies = main("git/branchCopies"), real = [files.worktreesAt, copies.worktrees];
  fs.mkdirSync(path.join(repo, "art"), { recursive: true });
  await git(repo, "init", "-q", "-b", "main");
  fs.writeFileSync(path.join(repo, "art", "a.txt"), "a");
  await git(repo, "add", "."); await git(repo, "commit", "-q", "-m", "x"); await git(repo, "switch", "-q", "-c", "side");
  fs.mkdirSync(places.tabRoot(t.home), { recursive: true });
  fs.writeFileSync(path.join(places.tabRoot(t.home), "Art.ts"), `export default (flow) => {
  const block = flow.block("Art"), art = block.input("Art", { folder: true }), note = block.parcel("Note", { text: true }), more = block.parcel("More", { text: true });
  const looks = block.ai("claude", { name: "Ann", prompt: "a" }).does("looks", { shows: [art] }), reads = block.person.does("reads");
  block.arrow(block.start, looks, art); block.arrow(looks, reads, note); block.arrow(reads, looks, more, { button: "More" }); block.arrow(reads, block.end, block.parcel("Ok"), { button: "Accept" });
};`);
  Object.assign(t, { project: repo, repo, branch: "side" });
  const l = await run.startRun(t, "Art", "m1", { text: "", files: [path.join(repo, "art")] }), given0 = () => run.flowNow("t2q").lives[0].r.givens[0].files[0].path;
  assert.equal(typeof l, "object");
  await turn();
  assert.ok(told.at(-1)[1].includes(`The project of this run lies in ${repo} now, branch side.`));
  await given("t2q", t.workers[0], 101, { parcel: "Note", text: "1" });
  Object.assign(t.workers[0], { session: "s1", sentAt: Date.now(), up: true });
  run.flowLimits();
  assert.equal(!!t.workers[0].pty, true);
  // the main folder gets another branch, that of the run a copy of its own; what git does not know of lies in the main one alone
  await git(repo, "switch", "-q", "main"); await git(repo, "worktree", "add", "-q", side, "side");
  fs.writeFileSync(path.join(repo, "art", "big.glb"), "x");
  run.flowLimits();
  assert.equal(t.workers[0].pty, undefined);
  await run.giveByPerson("t2q", 102, { parcel: "More", text: "again" });
  await turn();
  assert.ok(told.at(-1)[1].includes(`lies in ${side} now, branch side.`) && told.at(-1)[1].includes(path.join(side, "art")) && !told.at(-1)[1].includes(path.join(repo, "art")));
  const tool = (...list) => main("tools/toolCalls").toolCall("t2q", { action: "tool_run", agent: t.workers[0].id, name: "measure", files: list });
  assert.match(await tool(path.join(repo, "art", "a.txt")), /^Not run\. .*lies in the folder of another branch\. The file of this run is .*one-side/);
  for (const f of [path.join(repo, "art", "big.glb"), "model=art/big.glb"]) assert.match(await tool(f), /^Not run\. This run's branch has no art.big\.glb in its folder .*the user gives it as an input/);
  // it is kept by its place in the project
  run.keepRuns("t2q");
  assert.equal(kept(l).run.givens[0].files[0].path.replace(/\\/g, "/"), "{project}/art");
  run.flowClosed("t2q", true);
  await git(repo, "worktree", "remove", side); await git(repo, "switch", "-q", "side");
  await reopened(t);
  assert.equal(given0(), path.join(repo, "art"));
  run.stopRun("t2q");
  // git's files do not tell the branch: git is asked; when it does not say, a command of the project stands and says so
  processes.findExecutable = (name) => (name === "node" ? process.execPath : "claude.exe");
  fs.writeFileSync(path.join(repo, "where.js"), "console.log(1)");
  fs.writeFileSync(path.join(places.tabRoot(t.home), "Go.ts"), `export default (flow) => {
  const block = flow.block("Go"), task = block.input("Task", { text: true }), at = block.parcel("At", { text: true });
  const runs = block.code.does("runs", { command: ["node", "where.js"], timeout: 20, exit: (call, ran) => ({ parcel: at, text: ran.text }) }), reads = block.person.does("reads");
  block.arrow(block.start, runs, task); block.arrow(runs, reads, at); block.arrow(reads, block.end, block.parcel("Ok"), { button: "Accept" });
};`);
  files.worktreesAt = () => undefined;
  try {
    const known = await run.startRun(t, "Go", "m1", { text: "x", files: [] }, undefined, { title: "one" });
    for (let i = 0; i < 300 && known.r.givens.length < 2; i++) await new Promise((go) => setTimeout(go, 20));
    assert.deepEqual([known.place.branch, known.r.givens.at(-1).text.trim()], ["side", "1"]);
    copies.worktrees = async () => [];
    t.branch = undefined;
    const dark = await run.startRun(t, "Go", "m1", { text: "x", files: [] }, undefined, { title: "two" });
    for (let i = 0; i < 300 && !dark.r.calls[0].trouble; i++) await new Promise((go) => setTimeout(go, 20));
    assert.match(dark.r.calls[0].trouble.text, /^Git does not say which branch of the project one lies in/);
  } finally { [files.worktreesAt, copies.worktrees] = real; processes.findExecutable = () => "claude.exe"; }
});

test("the input is looked over before anything is copied", async () => {
  const t = writing("t3");
  for (const n of ["a.txt", "b.txt"]) fs.writeFileSync(path.join(t.home, n), "same");
  assert.match(await run.startRun(t, "Notes", "m1", { text: "x", files: ["a.txt", "b.txt"] }), /The same file twice: b\.txt \(it is what a\.txt is\)/);
  assert.equal(fs.existsSync(path.join(places.tabRoot(t.home), "runs")), false);
});

test("what the AIs may do without a question is what the scheme says; the run begins at once", async () => {
  const t = writing("t4", ', allow: ["npm test", "web"]');
  assert.match(errors(scheme('  block.ai("claude", { name: "A", prompt: "a", allow: ["npm test && del x"] });'))[0].text, /one command in plain words/);
  assert.equal(typeof await run.startRun(t, "Notes", "m1", { text: "x", files: [] }), "object");
  await turn();
  assert.deepEqual([run.flowShot("t4").run.state, t.workers[0].worker.allow], ["running", ["npm test", "web"]]);
  run.stopRun("t4");
});

test("a run that the closing of its tab interrupted goes on: what was given stays, the call under way is taken up in its conversation", async () => {
  const t = writing("t5"), l = await run.startRun(t, "Notes", "m1", { text: "the task", files: [] });
  await turn();
  await given("t5", t.workers[0], 101, { parcel: "Note", text: "first" });
  await run.giveByPerson("t5", 102, { parcel: "More", text: "longer" });
  await turn();
  t.workers[0].session = "talk-1";
  run.flowClosed("t5");
  assert.equal(JSON.parse(fs.readFileSync(path.join(l.dir, "run.json"), "utf8")).run.state, "cut");
  told.length = 0;
  await run.openFlow(t, "Notes");
  assert.equal(run.flowShot("t5").run.state, "cut");
  assert.deepEqual(run.cutCalls("t5"), [{ what: "Ann-1: writes", files: 0 }]);
  const on = await run.resumeRun(t, "m1");
  assert.equal(on.r.state, "running");
  assert.equal(t.workers[0].session, "talk-1");
  assert.match(told[0][1], /Focus was closed and is open again[\s\S]*Call 103[\s\S]*longer/);
  assert.match(await given("t5", t.workers[0], 103, { parcel: "Note", text: "second" }), /^Taken/);
  await run.giveByPerson("t5", 104, { parcel: "Ok" });
  assert.equal(on.r.state, "done");
});

test("a participant whose conversation is not there begins anew with the whole call; so does one whose program does not come up with it", async () => {
  const t = writing("gone1"), l = await run.startRun(t, "Notes", "m1", { text: "the task", files: [] });
  await turn();
  await given(t.id, t.workers[0], 101, { parcel: "Note", text: "first" });
  await run.giveByPerson(t.id, 102, { parcel: "More", text: "longer" });
  await turn();
  await run.sayByPerson(t.id, 1, l.r.calls[2].square, undefined, "and in verse");
  assert.match(run.sayByWorker(t.id, t.workers[0].id, 103, "", false), /in verse/); // it has heard that
  t.workers[0].session = "talk-gone";
  run.flowClosed(t.id);
  lost.add("talk-gone");
  await run.openFlow(t, "Notes");
  told.length = 0;
  const on = await run.resumeRun(t, "m1"), [ann] = t.workers, call = on.r.calls[2], whole = /Call 103[\s\S]*earlier conversation of this run is lost[\s\S]*the task[\s\S]*first[\s\S]*longer[\s\S]*in verse/;
  assert.equal(ann.session, undefined);
  assert.match(told[0][1], whole);
  // its program stops: once more with the conversation, then with a new one, then the one who leads is told
  const falls = () => { ann.pty = undefined; told.length = 0; run.flowLimits(); return [!!ann.pty, ann.session, call.trouble?.k]; };
  ann.session = "talk-broken";
  assert.deepEqual(falls(), [true, "talk-broken", undefined]);
  assert.deepEqual(falls(), [true, undefined, undefined]);
  assert.match(told[0][1], whole);
  ann.session = "talk-new";
  assert.deepEqual(falls(), [false, "talk-new", "failed"]);
  ann.session = undefined; // it had none yet when it stopped: the word of the one who leads alone would tell it nothing
  await run.answerByAi(t.id, "m1", { call: 103, parcel: "", text: "it works again", files: [], picked: [] });
  assert.match(told[0][1], /it works again[\s\S]*The call once more/);
  assert.match(told[0][1], whole);
  run.stopRun(t.id);
});

test("a tab goes to another computer with its unfinished runs: their participants go on with the conversations that came along", async () => {
  const { exportInfo, exportTab, importTab } = main("tabs/tabArchive");
  const homesOf = (name) => ({ claudeProjects: path.join(tmp, name, "claude"), codexHome: path.join(tmp, name, "codex") }), here = homesOf("pc1"), there = homesOf("pc2");
  const t = addTab("moves1", [["m1", "claude", "John"]]), flow = places.tabRoot(t.home), put = (file, text) => { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, text); };
  put(path.join(flow, "Trio.ts"), `export default (flow) => {
  const block = flow.block("Trio"), task = block.input("Task", { text: true, files: [0, 1] }), note = block.parcel("Note", { text: true }), seen = block.parcel("Seen", { text: true }), told = block.parcel("Told", { text: true }), ok = block.parcel("Ok"), more = block.parcel("More", { text: true });
  const writes = block.ai("claude", { name: "Ann", prompt: "write" }).does("writes"), looks = block.ai("codex", { name: "Bob", prompt: "look" }).does("looks"), tells = block.ai("gemini", { name: "Gil", prompt: "tell" }).does("tells"), reads = block.person.does("reads");
  block.arrow(block.start, writes, task); block.arrow(writes, looks, note); block.arrow(looks, tells, seen); block.arrow(tells, reads, told);
  block.arrow(reads, writes, more, { button: "More" }); block.arrow(reads, block.end, ok, { button: "Accept" });
};`);
  put(path.join(flow, "Trio", "rules.md"), "the rules");
  put(path.join(flow, "Trio", "node_modules", "x.js"), "a part of it");
  put(path.join(t.home, "photo.png"), "a photo");
  const ids = { Ann: "aaaaaaaa-0000-4000-8000-000000000001", Bob: "bbbbbbbb-0000-4000-8000-000000000002", Gil: "cccccccc-0000-4000-8000-000000000003", over: "dddddddd-0000-4000-8000-000000000004" };
  const { claudeProjectDir, findCodexRollout } = main("tabs/tabArchive");
  for (const id of [ids.Ann, ids.over]) put(path.join(claudeProjectDir(here.claudeProjects, t.home), `${id}.jsonl`), "{}\n");
  put(path.join(here.codexHome, "sessions", "2030", "01", "01", `rollout-2030-01-01T10-00-00-${ids.Bob}.jsonl`), `${JSON.stringify({ type: "session_meta", payload: { cwd: t.home } })}\n{}\n`);
  const start = (title) => run.startRun(t, "Trio", "m1", { text: title, files: ["photo.png"] }, undefined, { title }), of = (tab, name) => tab.workers.find((m) => m.name === name);
  const goes = async (tab, no, word) => { for (const [i, [who, parcel]] of [["Ann", "Note"], ["Bob", "Seen"], ["Gil", "Told"]].entries()) { assert.match(await given(tab.id, of(tab, `${who}-${no}`), tab.next + i, { parcel, text: word }), /^Taken/); await turn(); } tab.next += 3; };
  // one is over, two at work
  await start("One");
  await turn();
  t.next = 101;
  await goes(t, 1, "x");
  for (const m of t.workers) m.session = ids.over;
  await run.giveByPerson(t.id, 104, { parcel: "Ok" });
  await start("Two");
  await start("Three");
  await turn();
  t.next = 201;
  await goes(t, 2, "the first word");
  for (const who of ["Ann", "Bob", "Gil"]) Object.assign(of(t, `${who}-2`), { session: ids[who], ...(who === "Gil" ? {} : { sub: "" }) });
  await run.giveByPerson(t.id, 204, { parcel: "More", text: "longer" });
  await turn();
  run.keepRuns(t.id);
  put(path.join(t.home, ".duo", "state.json"), JSON.stringify({ msgs: [{ n: 1, from: "user", text: "hello", at: 1 }], members: [{ id: "m1", kind: "claude", name: "John" }], flow: "Trio" }));
  const { names, all, goes: along } = (await exportInfo(t.home, here)).runs;
  assert.deepEqual([names, all, along], [["Two", "Three"], 3, 2]);
  const zip = path.join(tmp, "moves1.zip"), pack = (withMemory) => exportTab({ dir: t.home, out: zip, title: "Moves", withMemory, homes: here, focusVersion: "0.0.0" });
  const talks = (dir, no) => JSON.parse(fs.readFileSync(path.join(dir, "workflow", "runs", String(no), "run.json"), "utf8")).talks;
  await pack(false); // (so are the archives in which the participants have no conversations)
  assert.deepEqual(talks((await importTab({ zip, root: path.join(tmp, "pc0"), homes: there })).dir, 2), {});
  await pack(true);
  const back = await importTab({ zip, root: path.join(tmp, "pc2", "tabs"), homes: there });
  assert.deepEqual([back.notes, talks(back.dir, 2)], [[], { Ann: { session: ids.Ann }, Bob: { session: ids.Bob } }]);
  assert.equal(fs.existsSync(path.join(claudeProjectDir(there.claudeProjects, back.dir), `${ids.Ann}.jsonl`)), true);
  assert.equal(JSON.parse(fs.readFileSync(findCodexRollout(there.codexHome, ids.Bob), "utf8").split("\n")[0]).payload.cwd, back.dir);
  assert.deepEqual(fs.readdirSync(path.join(there.claudeProjects, fs.readdirSync(there.claudeProjects)[0])), [`${ids.Ann}.jsonl`]); // nothing of the run that is over
  // a second copy beside a tab that works in them leaves them to it
  assert.deepEqual(talks((await importTab({ zip, root: path.join(tmp, "pc2", "tabs"), homes: there })).dir, 2), {});
  run.flowClosed(t.id);
  // in the new place, without the scheme's file even: everything stands as after Focus was closed, and goes on
  for (const x of ["Trio.ts", "Trio"]) fs.rmSync(path.join(back.dir, "workflow", x), { recursive: true });
  assert.throws(() => fs.writeFileSync(path.join(back.dir, "workflow", "runs", "2", "folder", "rules.md"), "x"), { code: /^(EPERM|EACCES)$/ });
  const to = addTab("moves2", [["m1", "claude", "John"]]);
  to.home = to.project = back.dir;
  tabState(to.id).flow = "Trio";
  assert.deepEqual((await run.flowSeen(to.id)).copies.map((c) => c.state), ["done", "cut", "cut"]);
  told.length = 0;
  const on = await run.resumeRun(to, "m1", 2);
  assert.equal(on.r?.state, "running", String(on));
  assert.equal(on.r.givens[0].files[0].path, path.join(back.dir, "workflow", "runs", "2", "input", "photo.png"));
  assert.equal(of(to, "Ann-2").session, ids.Ann);
  assert.doesNotMatch(told[0][1], /conversation of this run is lost/);
  to.next = 205;
  await goes(to, 2, "the second word");
  assert.deepEqual(["Bob-2", "Gil-2"].map((n) => of(to, n).session), [ids.Bob, undefined]);
  assert.match(told.find(([who]) => who === "Gil-2")[1], /conversation of this run is lost[\s\S]*the first word[\s\S]*the second word/);
  await run.giveByPerson(to.id, 208, { parcel: "Ok" });
  await run.resumeRun(to, "m1", 3);
  assert.equal(told.at(-1)[0], "Ann-3");
  assert.deepEqual(run.flowShot(to.id).copies.map((c) => c.state), ["done", "done", "running"]);
  run.stopRun(to.id);
});

test("a command whose program is not on this computer: the call stands and names it, the run goes on", async () => {
  const t = addTab("noexe", [["m1", "claude", "John"]]), exe = path.join(tmp, "nowhere", "tool.exe");
  fs.mkdirSync(places.tabRoot(t.home), { recursive: true });
  fs.writeFileSync(path.join(places.tabRoot(t.home), "Tool.ts"), `export default (flow) => {
  const block = flow.block("Tool"), task = block.input("Task", { text: true }), ok = block.parcel("Ok");
  const checks = block.code.does("checks", { command: [${JSON.stringify(exe)}, "x"], in: "tab", exit: () => ({ parcel: ok }) });
  block.arrow(block.start, checks, task); block.arrow(checks, block.end, ok);
};`);
  const l = await run.startRun(t, "Tool", "m1", { text: "x", files: [] });
  await until(() => l.r.calls[0].trouble);
  assert.deepEqual([l.r.state, l.r.calls[0].state, l.r.calls[0].trouble.k, l.r.calls[0].trouble.text], ["running", "waiting", "failed", `There is no program "${exe}" on this computer.`]);
  run.stopRun(t.id);
});

test("a picture of the tab put into a message by a link stays where it lies, in the chat and in the chat of a square", async () => {
  const t = addTab("link", [["m1", "claude", "John"]]), { postToChat } = main("chat/chatMessages"), { keepAlong } = main("flow/files"), pic = path.join(places.tabRoot(t.home), "runs", "1", "call-101", "a.png"), dir = path.join(places.tabRoot(t.home), "runs", "2", "chat");
  fs.mkdirSync(path.dirname(pic), { recursive: true });
  fs.writeFileSync(pic, "a picture");
  assert.deepEqual(postToChat("link", "user", "like this", { images: [pic] }).images, [pic]);
  assert.deepEqual([(await keepAlong(t.home, [{ path: pic }], dir))[0].path, fs.existsSync(dir)], [pic, false]);
  fs.writeFileSync(pic, "drawn anew"); // (it is not locked: it is not the chat's own)
});

test("copies of a scheme: they all begin; each has its AIs, its calls, its number", async () => {
  const t = writing("c1"), start = (text, o) => run.startRun(t, "Notes", "m1", { text, files: [] }, undefined, o), copies = () => run.flowShot("c1").copies.map((c) => [c.no, c.copy, c.title, c.state]), of = (name) => t.workers.find((m) => m.name === name);
  const [a, b, c] = await Promise.all([start("a kettle, white and round, for the kitchen"), start("boots", { title: "Boots" }), start("gloves", { title: "Gloves" })]);
  await turn();
  assert.deepEqual(copies().slice(1), [[2, 2, "Boots", "running"], [3, 3, "Gloves", "running"]]);
  assert.match(copies()[0][2], /^a kettle, white and.*…$/);
  assert.deepEqual(told.map(([who, text]) => [who, /Call (\d+)/.exec(text)[1]]), [["Ann-1", "101"], ["Ann-2", "201"], ["Ann-3", "301"]]);
  assert.equal(run.flowShot("c1").run.no, 1); // the first stays in view
  // the calls of one are not those of another
  assert.match(await given("c1", of("Ann-2"), 101, { parcel: "Note", text: "x" }), /not yours/);
  assert.match(await given("c1", of("Ann-2"), 201, { parcel: "Note", text: "boots" }), /^Taken/);
  await turn();
  assert.deepEqual(run.flowShot("c1").copies.map((x) => x.waits.map((w) => w.call)), [[], [202], []]);
  assert.match(tabState("c1").msgs.at(-1).text, /Notes: Boots/);
  assert.match(await stateNow(t), /side by side:\n- run 1, copy 1[\s\S]*- run 2, copy 2 "Boots": at work, reads; waits for the user: "reads" \(call 202\)\n- run 3, copy 3 "Gloves": at work[\s\S]*Claude at most 3, now 2; one run needs 1[\s\S]*Run 2 is going on/);
  // which one, when there are several
  assert.match(run.stopRun("c1", "m1"), /^Which run\? There are 1 \("a kettle.*2 \("Boots"\), 3 \("Gloves"\)/);
  assert.match(run.stopRun("c1", "m1", 1), /^Run 1 is stopped/);
  assert.deepEqual([a.r.state, b.r.state], ["stopped", "running"]);
  assert.equal(c.r.givens[0].text, "gloves");
  // the user decides in one, the other goes on
  await run.giveByPerson("c1", 202, { parcel: "Ok" });
  assert.deepEqual(copies().map((x) => x[3]), ["stopped", "done", "running"]);
  // the same once more takes the place of the one that is over; another gets the least free number once a tab is closed
  assert.match(run.closeRuns("c1", [1, 3, 9]), /^Off the view: run 1, .*Not over yet, so left as they are: run 3, "Gloves".*Not on view: 9\.$/);
  await start("boots, higher", { title: "boots" });
  await start("a belt");
  assert.deepEqual(copies(), [[5, 1, "a belt", "running"], [4, 2, "boots", "running"], [3, 3, "Gloves", "running"]]);
});

test("copies outlive the closing of their tab: those at work are interrupted, each goes on by itself", async () => {
  const t = writing("c2"), start = (title) => run.startRun(t, "Notes", "m1", { text: title, files: [] }, undefined, { title }), states = () => run.flowShot("c2").copies.map((c) => c.state);
  for (const x of ["One", "Two", "Three"]) await start(x);
  await turn();
  run.flowClosed("c2");
  told.length = 0;
  await run.openFlow(t, "Notes");
  assert.deepEqual(states(), ["cut", "cut", "cut"]);
  assert.match(await run.resumeRun(t, "m1"), /^Which run\? Interrupted: 1 \("One"\), 2 \("Two"\), 3 \("Three"\)/);
  await run.resumeRun(t, "", 2);
  await turn(); await turn();
  assert.deepEqual([states(), told.map((x) => x[0]), run.flowShot("c2").run.no], [["cut", "running", "cut"], ["Ann-2"], 2]);
});

/** The tab as it comes back when Focus is opened again. */
const reopened = async (t) => { t.workers = []; t.restored = true; told.length = 0; await run.wakeRuns(t); await turn(); };
const runFile = (l) => path.join(l.dir, "run.json"), kept = (l) => JSON.parse(fs.readFileSync(runFile(l), "utf8"));
const rewrite = (l, change) => { const d = kept(l); change(d); fs.writeFileSync(runFile(l), JSON.stringify(d)); };

test("Focus is closed and opened again: every run stands as it stood", async () => {
  const t = writing("q1"), start = (title) => run.startRun(t, "Notes", "m1", { text: title, files: [] }, undefined, { title }), copies = () => run.flowShot("q1").copies;
  const lives = [];
  for (const x of ["Waits", "Works", "Stands", "Over"]) lives.push(await start(x));
  await turn();
  const of = (n) => t.workers.find((m) => m.name === n);
  await given("q1", of("Ann-1"), 101, { parcel: "Note", text: "first" });
  await given("q1", of("Ann-3"), 301, { cannot: "no sample" });
  run.stopRun("q1", undefined, 4);
  await turn();
  of("Ann-2").session = "talk-2";
  run.flowShow("q1", 3);
  const asked = lives[0].r.calls[1].askedAt, words = tabState("q1").msgs.length;
  run.flowClosed("q1", true);
  assert.deepEqual(lives.map((l) => kept(l).run.state), ["running", "running", "running", "stopped"]);
  await reopened(t);
  assert.deepEqual([copies().map((c) => c.state), copies().some((c) => c.wakes), run.flowShot("q1").run.no], [["running", "running", "running", "stopped"], false, 3]);
  assert.deepEqual(lives.slice(0, 3).map((l) => !!kept(l).woke), [false, true, true]); // what starts nobody cannot bring Focus down
  // one goes on with its work, in its conversation; nobody is started for the others, nothing is said in the chat
  assert.deepEqual([told.map((x) => x[0]), t.workers.filter((m) => m.pty).map((m) => [m.name, m.session]), tabState("q1").msgs.length], [["Ann-2"], [["Ann-2", "talk-2"]], words]);
  assert.match(told[0][1], /Focus was closed and is open again[\s\S]*Call 201/);
  // the user's answer is taken at once; what stood waits for its word and goes on with it
  assert.deepEqual(copies()[0].waits.map((w) => w.call), [102]);
  assert.equal(run.flowNow("q1").lives[0].r.calls[1].askedAt, asked);
  assert.equal(await run.giveByPerson("q1", 102, { parcel: "Ok" }), "");
  assert.equal(copies()[0].state, "done");
  assert.equal(copies()[2].stands, true);
  assert.match(await run.answerByAi("q1", "m1", { call: 301, parcel: "", text: "take the second", files: [], picked: [] }), /goes on with call 301/);
  assert.deepEqual([told.at(-1)[0], copies()[2].stands], ["Ann-3", undefined]);
});

test("which runs go on by themselves: not those of a tab that was closed, not after a crash that came right after it, nor what cannot", async () => {
  const t = writing("q2"), l = await run.startRun(t, "Notes", "m1", { text: "x", files: [] }), state = () => { const { run: r } = run.flowShot("q2"); return [r.state, r.why ?? ""]; };
  await turn();
  run.flowClosed("q2"); // the tab alone
  await reopened(t);
  assert.equal(run.flowShot("q2"), undefined); // not even looked at
  await run.flowSeen("q2");
  assert.deepEqual(state(), ["cut", ""]);
  await run.resumeRun(t);
  run.flowClosed("q2", true);
  await reopened(t);
  assert.deepEqual(state(), ["running", ""]);
  // Focus is gone without a word soon after that
  const crashed = fs.readFileSync(runFile(l), "utf8");
  run.flowClosed("q2", true);
  fs.writeFileSync(runFile(l), crashed);
  await reopened(t);
  await run.flowSeen("q2");
  assert.equal(state()[0], "cut");
  assert.match(state()[1], /abnormally|сбоя/);
  run.flowClosed("q2", true);
  assert.equal(kept(l).run.state, "cut"); // the next start leaves it too
  await reopened(t);
  await run.flowSeen("q2");
  await run.resumeRun(t);
  assert.deepEqual(state(), ["running", ""]);
  // a tab that comes from its folder, not with the start
  run.flowClosed("q2", true);
  await run.wakeRuns(t);
  assert.deepEqual([state()[0], kept(l).run.state], ["cut", "cut"]);
  await run.resumeRun(t);
  // a file of the run is gone
  run.flowClosed("q2", true);
  rewrite(l, (d) => { d.run.givens[0].files = [{ name: "a.png", path: "a.png", kind: "image", size: 5 }]; });
  await reopened(t);
  assert.equal(state()[0], "cut");
  assert.match(state()[1], /a\.png/);
  assert.match(await stateNow(t), /interrupted, it did not go on by itself \(.*a\.png/);
  // a Focus that put every run down as interrupted at its end
  main("window/windowState").closedAt = Date.now() - 24 * 3600_000;
  for (const [ago, is] of [[24 * 3600_000 + 60_000, "running"], [25 * 3600_000, "cut"]]) {
    run.flowClosed("q2", true);
    rewrite(l, (d) => { delete d.v; Object.assign(d.run, { state: "cut", why: undefined, endAt: Date.now() - ago }); d.run.givens[0].files = []; });
    await reopened(t);
    await run.flowSeen("q2");
    assert.equal(state()[0], is);
  }
});

test("a tab from an archive, or one that was closed: a run that waits for the user waits there too, one at which others worked is interrupted", async () => {
  const { exportTab, importTab } = main("tabs/tabArchive"), homes = { claudeProjects: path.join(tmp, "w1", "claude"), codexHome: path.join(tmp, "w1", "codex") };
  const t = writing("w1"), start = (title) => run.startRun(t, "Notes", "m1", { text: title, files: [] }, undefined, { title }), stands = (id) => run.flowShot(id).copies.map((c) => c.state);
  await start("Waits");
  await start("Works");
  await turn();
  await given("w1", t.workers.find((m) => m.name === "Ann-1"), 101, { parcel: "Note", text: "first" });
  await turn();
  run.flowShow("w1", 1);
  // it is packed while it is open
  run.keepRuns("w1");
  fs.mkdirSync(path.join(t.home, ".duo"), { recursive: true });
  fs.writeFileSync(path.join(t.home, ".duo", "state.json"), JSON.stringify({ ...tabState("w1"), members: [] }));
  const zip = path.join(tmp, "w1.zip");
  await exportTab({ dir: t.home, out: zip, title: "Waits", withMemory: false, homes, focusVersion: "0.0.0" });
  const back = await importTab({ zip, root: path.join(tmp, "w1", "there"), homes }), st = JSON.parse(fs.readFileSync(path.join(back.dir, ".duo", "state.json"), "utf8"));
  const to = addTab("w2", [["m1", "claude", "John"]]);
  to.home = to.project = back.dir;
  Object.assign(tabState("w2"), { flow: st.flow, flowAt: st.flowAt });
  told.length = 0;
  // none of the programs its participants need is there: that holds up nobody who waits for the user
  processes.findExecutable = () => undefined;
  try {
    await run.wakeRuns(to);
    assert.deepEqual([stands("w2"), run.flowShot("w2").run.no, run.flowShot("w2").copies[0].waits.map((w) => w.call), to.workers.length, told.length], [["running", "cut"], 1, [102], 0, 0]);
    assert.match(await run.resumeRun(to, "m1", 2), /Claude/); // what is at work there cannot go on without it
    assert.equal(await run.giveByPerson("w2", 102, { parcel: "More", text: "longer" }), "");
    const c = run.flowNow("w2").lives[0].r.calls.at(-1);
    assert.deepEqual([c.id, c.state, c.trouble.k], [103, "waiting", "failed"]);
    assert.match(c.trouble.text, /Claude.*(not on this computer|этом компьютере)/);
  } finally { processes.findExecutable = () => "claude.exe"; }
  assert.match(await run.answerByAi("w2", "m1", { call: 103, parcel: "", text: "it is there now", files: [], picked: [] }), /made again/);
  await turn();
  assert.deepEqual([told.map((x) => x[0]), stands("w2")], [["Ann-1"], ["running", "cut"]]);
  // the tab is closed and opened again
  run.flowClosed("w1");
  t.workers = [];
  told.length = 0;
  await run.flowSeen("w1");
  await until(() => stands("w1")[0] === "running");
  assert.deepEqual([stands("w1"), told.length, t.workers.length], [["running", "cut"], 0, 0]);
  assert.equal(await run.giveByPerson("w1", 102, { parcel: "Ok" }), "");
  assert.equal(stands("w1")[0], "done");
});

const { needsOf, lacks } = main("flow/slots");
/** In "Head" a painter lives beside the one of the outer block, in its "Check" two critics; "Body" needs a painter of its own alone. */
const NESTED = `export default (flow) => {
  const block = flow.block("Nested"), task = block.input("Task", { text: true }), a = block.parcel("A", { text: true }), b = block.parcel("B", { text: true }), c = block.parcel("C", { text: true }), d = block.parcel("D", { text: true }), e = block.parcel("E", { text: true });
  const chief = block.ai("codex", { name: "Chief", prompt: "x" });
  let checks, paints;
  block.stage("Head", (head) => {
    paints = head.ai("claude", { name: "Pam", prompt: "x" }).does("paints");
    head.stage("Check", (check) => { checks = block.team([check.ai("codex", { name: "Cid", prompt: "x" }), check.ai("codex", { name: "Dan", prompt: "x" })]).does("check"); });
  });
  let body, sums;
  block.stage("Body", (stage) => { body = stage.ai("codex", { name: "Bob", prompt: "x" }).does("models"); sums = chief.does("sums up"); });
  block.arrow(block.start, paints, task); block.arrow(paints, checks, a); block.arrow(checks, body, b); block.arrow(body, sums, c); block.arrow(sums, block.end, d);
};`;

test("how many of a sort a scheme needs: an AI lives in all that lies inside of its block, so those of the blocks around count too", () => {
  const { scheme: s, faults } = build(NESTED);
  assert.ok(s, JSON.stringify(faults));
  assert.deepEqual(needsOf(s), { codex: { least: 3, block: "Check", names: ["Chief", "Cid", "Dan"] }, claude: { least: 1, block: "Head", names: ["Pam"] } });
  assert.deepEqual(needsOf(build(BOOK).scheme).claude?.names.length ?? 0, needsOf(build(BOOK).scheme).claude?.least ?? 0);
  // all of the places or none; whoever asked earlier has them kept
  const most = () => 3;
  assert.deepEqual([lacks({ codex: 2 }, most, { codex: 1 }, []), lacks({ codex: 2 }, most, { codex: 2 }, []), lacks({ codex: 1 }, most, { codex: 1 }, [{ codex: 2 }]), lacks({ claude: 1 }, most, { codex: 3 }, [{ codex: 2 }])], [undefined, "codex", "codex", undefined]);
});

test("so many AIs of a sort work at once over all the runs: the others wait, who asked first goes first, what waits for the user takes no place", async () => {
  const t = writing("pl1"), call = (msg) => main("flow/flowCalls").flowCall("pl1", { agent: "m1", helper: true, ...msg }), of = (name) => t.workers.find((m) => m.name === name), who = () => told.map((x) => x[0]), claude = () => { const p = run.placesNow("pl1").find((x) => x.kind === "claude"); return [p.most, p.busy, p.waits]; };
  await run.openFlow(t, "Notes");
  assert.match(await call({ action: "workflow_places", claude: 0 }), /NOT set: Claude 0\. At least one/);
  assert.match(await call({ action: "workflow_places", claude: 2 }), /^Set: Claude 2\./);
  for (const x of ["One", "Two", "Three", "Four"]) await run.startRun(t, "Notes", "m1", { text: x, files: [] }, undefined, { title: x });
  await turn();
  assert.deepEqual([who(), claude(), run.flowShot("pl1").copies.map((c) => c.place)], [["Ann-1", "Ann-2"], [2, 2, 2], [undefined, undefined, "claude", "claude"]]);
  assert.match(await call({ action: "workflow_state", run: 3 }), /waits for a place: as many Claude/);
  of("Ann-2").session = "s2"; // (its conversation is known, it can be taken up later)
  assert.match(await given("pl1", of("Ann-2"), 201, { parcel: "Note", text: "x" }), /^Taken/);
  run.setPlaces("pl1", { claude: 2 }); // (each run looks by itself every two seconds; now at once)
  await turn();
  assert.deepEqual([who(), claude()], [["Ann-1", "Ann-2", "Ann-3"], [2, 2, 1]]);
  assert.equal(of("Ann-2").pty, undefined); // it has nothing to do, another one needs the place: its program is closed
  run.setPlaces("pl1", { claude: 3 });
  await turn();
  assert.deepEqual([who().at(-1), claude()], ["Ann-4", [3, 3, 0]]);
});

test("fewer than one run needs is refused, with the reason for the user; a team gets all its places at once", async () => {
  const t = addTab("pl2", [["m1", "claude", "John"]]), call = (msg) => main("flow/flowCalls").flowCall("pl2", { agent: "m1", helper: true, ...msg });
  fs.mkdirSync(places.tabRoot(t.home), { recursive: true });
  fs.writeFileSync(path.join(places.tabRoot(t.home), "Nested.ts"), NESTED);
  assert.match(await call({ action: "workflow_open", name: "Nested" }), /ChatGPT at most 3, now 0; one run needs 3 at its peak, fewer cannot be: 3 live at the same time in "Check": Chief, Cid, Dan/);
  assert.match(await call({ action: "workflow_places", chatgpt: 2, claude: 1 }), /NOT set: ChatGPT 2\. The least is 3: .*Say this to the user[\s\S]*Set: Claude 1\./);
  assert.deepEqual(tabState("pl2").flowMost, { claude: 1 });
  tabState("pl2").flowMost = { codex: 1 }; // set for another scheme: what this one needs counts
  assert.equal(run.placesNow("pl2").find((p) => p.kind === "codex").most, 3);
});

test("a run makes no more calls than it may; one with memory of a call alone begins each anew", async () => {
  const t = writing("t6", ', memory: "call"');
  const l = await run.startRun(t, "Notes", "m1", { text: "x", files: [] }, 1);
  await turn();
  t.workers[0].session = "talk-1";
  await given("t6", t.workers[0], 101, { parcel: "Note", text: "first" });
  await run.giveByPerson("t6", 102, { parcel: "More", text: "longer" });
  assert.equal(l.r.calls.at(-1).trouble.k, "most");
  assert.match(await run.answerByAi("t6", "m1", { call: 103, parcel: "", text: "go on", files: [], picked: [] }), /5 more calls/);
  await turn();
  assert.equal(t.workers[0].session, undefined);
  assert.match(told.at(-1)[1], /Call 103[\s\S]*Also before you:[\s\S]*the task/);
});

test("files by their roles, everything given under a name, a user who does not answer", () => {
  const { scheme: s, faults } = scheme(`  const a = block.input("Shoot", { files: { camera: { ext: ".mp4" }, stills: { kind: "image", count: [0, 2] } } }), said = block.parcel("Said", { text: true }), more = block.parcel("More"), late = block.parcel("Late");
  const w = block.ai("claude", { name: "W", prompt: "w" }).does("asks", { shows: [block.all(said)] }), u = block.person.does("answers", { wait: "2h", then: late });
  block.arrow(block.start, w, a); block.arrow(w, u, said); block.arrow(u, w, more); block.arrow(u, block.end, late);`);
  assert.deepEqual(faults, []);
  assert.deepEqual(s.squares[1].wait, { ms: 7_200_000, then: "Late" });
  assert.match(errors(scheme('  const t = block.parcel("T", { text: true }); block.person.does("x", { wait: "soon", then: t });')).map((f) => f.text).join(), /"30m", "12h", "2d".*its name alone/);
  const { wrongIn } = main("flow/engine"), clip = { name: "a.mp4", path: "a", kind: "video", size: 1 }, input = (files) => wrongIn(s.parcels[0], { files });
  assert.match(input([image("1")]), /camera is missing/);
  assert.match(input([clip, { ...clip, name: "b.mp4" }]), /b\.mp4 is none of: camera, stills \(there are enough/);
  const r = begin(s, 1, { text: "", files: [image("1"), clip] });
  assert.deepEqual(r.givens[0].files.map((f) => f.role), ["stills", "camera"]);
  for (const text of ["one", "two"]) { ask(s, r); give(s, r, r.calls.at(-1), { parcel: "Said", text }); ask(s, r); give(s, r, r.calls.at(-1), { parcel: "More" }); }
  assert.deepEqual(r.calls.at(-1).shows.map((n) => givenOf(r, n).text), ["one", "two"]);
});

test("a series: only the returned things are given again, the others stand", () => {
  const { scheme: s, faults } = scheme(`  const a = block.input("A"), l = block.parcel("Labels", { series: true, files: 3, kind: "image" }), redo = block.parcel("Redo", { revise: l, text: true }), ok = block.parcel("Ok");
  const m = block.ai("codex", { name: "M", prompt: "m" }).does("makes"), u = block.person.does("looks", { shows: [l] });
  block.arrow(block.start, m, a); block.arrow(m, u, l); block.arrow(u, m, redo, { button: "Return" }); block.arrow(u, block.end, ok);`);
  assert.deepEqual(faults, []);
  assert.match(errors(scheme('  const p = block.parcel("P", { files: 2 }); block.parcel("R", { revise: p });'))[0].text, /takes a parcel with series/);
  const r = begin(s, 1, { text: "t", files: [] }), last = () => r.calls.at(-1), all = ["01", "02", "03"].map(image);
  ask(s, r);
  assert.match(refusal(s, r, last(), { parcel: "Labels", files: [image("01"), image("02"), { ...image("x"), name: "01.webp" }] }), /"01" is there twice/);
  give(s, r, last(), { parcel: "Labels", files: all });
  ask(s, r);
  give(s, r, last(), { parcel: "Redo", picked: [1, 3], text: "too small" });
  ask(s, r);
  assert.match(refusal(s, r, last(), { parcel: "Labels", files: [image("01"), image("02"), image("04")] }), /these were returned: 01, 03.*no such thing in it: 04.*Missing: 03/);
  assert.equal(refusal(s, r, last(), { parcel: "Labels", files: all }), undefined); // the user's word held for all of them
  const fresh = [{ ...image("03"), path: "new3" }, { ...image("01"), path: "new1" }];
  assert.equal(refusal(s, r, last(), { parcel: "Labels", files: fresh }), undefined);
  const g = give(s, r, last(), { parcel: "Labels", files: fresh });
  assert.deepEqual([g.files.map((f) => f.path), g.fresh], [["new1", all[1].path, "new3"], [1, 3]]);
});

test("a try runs the scheme's own code on stand-ins; a script goes through the real checks", async () => {
  const { tryCode, trySteps } = main("flow/tryout"), t = writing("t8"), file = path.join(places.tabRoot(t.home), "Notes.ts");
  fs.writeFileSync(file, fs.readFileSync(file, "utf8").replace(/\};$/, `  writes.onCall((call) => call.none.x);\n  writes.onGive((call, g) => (/\\d{3}/.test(g.text) ? undefined : "a number is needed"));\n};`));
  withScheme();
  const s = await openScheme(t.home, file), code = await tryCode(s, "Notes.ts", t.home, main("flow/files").kindOf, true);
  assert.match(code, /onCall of "Ann: writes": ERROR Notes\.ts:6:\d+ .*reading 'x'[\s\S]*the first call of "Ann: writes"[\s\S]*onGive of "Ann: writes": would turn the stand-in down: "a number is needed"/);
  const steps = (list) => trySteps(s, "Notes.ts", t.home, main("flow/files").kindOf, { text: "x", files: [] }, list);
  assert.match(await steps([{ at: "writes", parcel: "Note", text: "no number", expect: "refused" }, { at: "Ann", parcel: "Note", text: "100" }, { at: "user", parcel: "Ok" }]), /went as expected[\s\S]*1\. ok.*a number is needed[\s\S]*3\. ok.*left the block/);
  s.end();
  assert.match(await steps([{ at: "reads", parcel: "Ok" }]), /did not go as expected[\s\S]*is not called now. Open: "Ann: writes"/);
  assert.equal(fs.existsSync(path.join(places.tabRoot(t.home), "runs", "try")), false);
});

test("a try: stand-ins follow the roles of the files, a parcel may be a folder", async () => {
  const { tryCode, trySteps } = main("flow/tryout"), t = addTab("props", [["m1", "claude", "Lead"]]), file = path.join(places.tabRoot(t.home), "Props.ts"), kindOf = main("flow/files").kindOf;
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, `export default (flow) => {
  const block = flow.block("Props"), shots = block.input("Shots", { folder: true }), ok = block.parcel("Ok"), dir = block.parcel("Scene", { folder: true });
  const prop = block.parcel("Prop", { files: { "for: game": { ext: ".glb" }, source: { ext: ".blend" }, cover: { name: "cover.png" }, views: { kind: "image", count: [3, 4] }, notes: { count: [0, 2] } } });
  const ann = block.ai("claude", { name: "Ann", prompt: "model" }), makes = ann.does("makes"), sets = ann.does("sets"), looks = block.person.does("looks");
  block.arrow(block.start, makes, shots); block.arrow(makes, sets, prop); block.arrow(sets, looks, dir); block.arrow(looks, block.end, ok);
  makes.onGive((call, g) => \`roles \${g.files.map((f) => f.role).join(",")}\`); sets.onGive((call, g) => \`a folder \${g.files.length}\`);
};`);
  const s = await openScheme(t.home, file), code = await tryCode(s, "Props.ts", t.home, kindOf, false);
  assert.match(code, /"Ann: makes": would turn the stand-in down: "roles for: game,source,cover,views,views,views"[\s\S]*"Ann: sets": would turn the stand-in down: "a folder 1"/);
  assert.doesNotMatch(code, /ERROR/);
  s.end();
  const l = await run.startRun(t, "Props", "m1", { text: "", files: [t.home] });
  await turn();
  l.scheme.code = async () => ({});
  const of = t.workers.find((m) => m.worker.as === "Ann"), dir = path.join(l.dir, "call-101");
  for (const f of ["a.glb", "a.blend", "cover.png", "1.png", "2.png", "3.png"]) fs.writeFileSync(path.join(dir, f), f);
  assert.match(await given("props", of, 101, { parcel: "Prop", files: fs.readdirSync(dir).map((f) => path.join(dir, f)) }), /^Taken/);
  await turn();
  assert.match(await given("props", of, 102, { parcel: "Scene", files: [path.join(dir, "a.glb")] }), /^Not taken/);
  assert.match(await given("props", of, 102, { parcel: "Scene", files: [dir] }), /^Taken/);
  assert.equal(l.r.givens.at(-1).files[0].path, dir);
});

const BOOK = `export default (flow) => {
  const block = flow.block("Book"), task = block.input("Task", { text: true }), plan = block.parcel("Plan", { text: true });
  const chapter = block.parcel("Text", { text: true }), wrong = block.parcel("Wrong", { text: true }), fine = block.parcel("Fine");
  const lead = block.ai("claude", { name: "Lead", prompt: "plan" }), ann = block.ai("claude", { name: "Ann", prompt: "write", copies: 2, memory: "item" }), eve = block.ai("gemini", { name: "Eve", prompt: "check", copies: 2 });
  const plans = lead.does("plans"), reads = block.person.does("reads");
  const book = block.each("Chapters", { of: plan, item: "Chapter", atOnce: 2 }, (one) => {
    const writes = ann.does("writes", { shows: [task] }), checks = eve.does("checks");
    one.arrow(one.start, writes, one.item); one.arrow(writes, checks, chapter);
    one.arrow(checks, writes, wrong, { rounds: 2, then: one.end }); one.arrow(checks, one.end, fine);
  });
  const redo = block.parcel("Redo", { revise: book.all, text: true }), ok = block.parcel("Ok");
  block.arrow(block.start, plans, task); block.arrow(plans, book, plan); block.arrow(book, reads, book.all);
  block.arrow(reads, book, redo, { button: "Return" }); block.arrow(reads, block.end, ok, { button: "Accept" });
};`;

test("for each: every thing goes through a scheme of its own, side by side; a returned one alone is done again", async () => {
  const t = addTab("t9", [["m1", "claude", "John"]]), dir = places.tabRoot(t.home);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, "Book.ts"), BOOK);
  assert.deepEqual(build(BOOK).faults, []);
  assert.match(trial(build(BOOK).scheme), /"for each: Chapters", here with 2 things[\s\S]*Calls on this way \(a "for each" counted with 2 things\): Ann 2, Eve 2, Lead 1, the user 1/);
  const l = await run.startRun(t, "Book", "m1", { text: "a book", files: [] }), of = (n) => t.workers.find((m) => m.worker.as === n), open = () => run.flowShot("t9").run.calls[1].subs.map((x) => x.run?.calls.filter((c) => c.state === "open").map((c) => [c.id, c.by]).flat() ?? "waits");
  await turn();
  await given("t9", of("Lead"), 101, { parcel: "Plan", text: "- Sea\n- Land\n- Sky" });
  await turn(); await turn();
  assert.deepEqual(open(), [[1020001, "Ann"], [1020002, "Ann 2"], "waits"]);
  assert.match(told.at(-2)[1], /Call 1020001: writes[\s\S]*Sea[\s\S]*Also before you:[\s\S]*a book/);
  assert.match(await given("t9", of("Ann 2"), 1020001, { parcel: "Text", text: "x" }), /not yours/);
  await given("t9", of("Ann"), 1020001, { parcel: "Text", text: "sea 1" });
  await turn();
  await given("t9", of("Eve"), 1020004, { parcel: "Wrong", text: "short" });
  await turn();
  await given("t9", of("Ann"), 1020007, { parcel: "Text", text: "sea 2" });
  await turn();
  await given("t9", of("Eve"), 1020010, { parcel: "Fine" });
  await turn(); await turn();
  assert.deepEqual(open(), [[], [1020002, "Ann 2"], [1020003, "Ann"]]); // the third took the free place, its valve begins at zero
  await given("t9", of("Ann 2"), 1020002, { parcel: "Text", text: "land" });
  await given("t9", of("Ann"), 1020003, { parcel: "Text", text: "sky" });
  await turn(); await turn();
  for (const n of ["Eve", "Eve 2"]) { const c = l.r.calls[1].subs.flatMap((x) => x.run.calls).find((y) => y.by === n && y.state === "open"); if (c) await given("t9", of(n), c.id, { parcel: "Fine" }); await turn(); }
  await turn();
  const last = l.r.calls[1].subs.flatMap((x) => x.run.calls).find((y) => y.state === "open");
  if (last) await given("t9", of(last.by), last.id, { parcel: "Fine" });
  await turn();
  const all = l.r.givens.at(-1);
  assert.deepEqual([all.parcel, all.parts.map((p) => [p.key, p.text]), all.files.map((f) => f.name)], ["Chapters", [["Sea", "sea 2"], ["Land", "land"], ["Sky", "sky"]], ["Sea.md", "Land.md", "Sky.md"]]);
  assert.equal(await run.giveByPerson("t9", 103, { parcel: "Redo", text: "more waves", picked: [1] }), "");
  await turn(); await turn();
  assert.deepEqual(l.r.calls[3].subs.map((x) => x.key), ["Sea"]);
  assert.match(told.at(-1)[1], /Call 1040001[\s\S]*\[Redo\]:\nmore waves[\s\S]*Sea\.md/);
  await given("t9", of("Ann"), 1040001, { parcel: "Text", text: "sea 3" });
  await turn();
  await given("t9", of(l.r.calls[3].subs[0].run.calls[1].by), 1040002, { parcel: "Fine" });
  await turn();
  assert.deepEqual([l.r.givens.at(-1).parts.map((p) => p.text), l.r.givens.at(-1).fresh], [["sea 3", "land", "sky"], [1]]);
});

test("squares without an AI: code of its own, a program the user agreed to, a changed script is asked about anew", async () => {
  withScheme();
  const t = addTab("t7", [["m1", "claude", "John"]]);
  fs.mkdirSync(places.tabRoot(t.home), { recursive: true });
  fs.writeFileSync(path.join(t.home, "check.js"), 'console.log("checked " + process.argv[2]); process.exit(process.argv[2].endsWith("bad.txt") ? 3 : 0);');
  fs.writeFileSync(path.join(places.tabRoot(t.home), "Checks.ts"), `export default (flow) => {
  const block = flow.block("Checks"), task = block.input("Task", { text: true, files: 1 }), sum = block.parcel("Sum", { text: true, files: 1 }), good = block.parcel("Good", { text: true }), bad = block.parcel("Bad", { text: true });
  const adds = block.code.does("adds up", { run: (call) => { const n = call.came[0].text.split("+").reduce((a, b) => a + Number(b), 0); return { parcel: sum, text: String(n), files: [{ name: "sum.txt", text: String(n) }] }; } });
  const checks = block.code.does("checks", { command: ["node", "check.js", "{file:Task}"], in: "tab", timeout: 20, exit: (call, ran) => ({ parcel: ran.ok ? good : bad, text: ran.code + " " + ran.text }) });
  block.arrow(block.start, adds, task); block.arrow(adds, checks, sum); block.arrow(checks, block.end, good); block.arrow(checks, block.end, bad);
};`);
  for (const f of ["ok.txt", "bad.txt"]) fs.writeFileSync(path.join(t.home, f), f);
  processes.findExecutable = (name) => (name === "node" ? process.execPath : "claude.exe");
  const ended = async (r) => { for (let i = 0; i < 200 && r.r.state === "running" && !r.r.calls.at(-1)?.trouble; i++) await new Promise((ok) => setTimeout(ok, 30)); return r.r; };
  const start = (file) => run.startRun(t, "Checks", "m1", { text: "2+3", files: [file] });
  const one = await ended(await start("ok.txt"));
  assert.deepEqual([one.state, one.givens[1].text, one.givens[2].parcel], ["done", "5", "Good"]);
  assert.match(one.givens[2].text, /^0 checked .*ok\.txt$/);
  assert.equal(fs.readFileSync(one.givens[1].files[0].path, "utf8"), "5");
  assert.match((await ended(await start("bad.txt"))).givens[2].text, /^3 checked/);
});

const TEAM = (extra = "") => `export default (flow) => {
  const block = flow.block("Pair"), task = block.input("Task", { text: true, files: [0, 1] }), note = block.parcel("Note", { text: true }), ok = block.parcel("Ok"), more = block.parcel("More", { text: true });
  const ann = block.ai("claude", { name: "Ann", prompt: "write" }), bob = block.ai("codex", { name: "Bob", prompt: "doubt" }), cid = block.ai("gemini", { name: "Cid", prompt: "sum up" });
  const both = block.team([bob, ann], { gives: ann, messages: 4 }).does("write together"), sums = cid.does("sums up"), reads = block.person.does("reads");${extra}
  block.arrow(block.start, both, task); block.arrow(both, sums, note); block.arrow(sums, reads, ok); block.arrow(reads, both, more); block.arrow(reads, block.end, ok);
};`;

test("a team: the call goes to all of it, one gives once the others agree or the messages are used up; the user's word is heard before anything is given", async () => {
  assert.deepEqual(errors(build(TEAM())), []);
  assert.match(errors(build(TEAM("\n  block.team([ann]); block.team([ann, reads]); block.team([ann, bob], { gives: cid, messages: 1 });"))).map((f) => f.text).join("\n"), /2 to 6[\s\S]*gives is the one[\s\S]*messages is how many/);
  assert.match(trial(build(TEAM()).scheme), /"Ann \+ Bob: write together"[\s\S]*Calls on this way: Ann 1, Bob 1, Cid 1/);
  const t = addTab("team", [["m1", "claude", "Lead"]]);
  fs.mkdirSync(places.tabRoot(t.home), { recursive: true });
  fs.writeFileSync(path.join(places.tabRoot(t.home), "Pair.ts"), TEAM());
  const l = await run.startRun(t, "Pair", "m1", { text: "a note", files: [] }), of = (n) => t.workers.find((m) => m.worker.as === n), say = (n, text, agree = false) => run.sayByWorker("team", of(n).id, 101, text, agree);
  await turn();
  assert.deepEqual(told.map((x) => x[0]), ["Ann-1", "Bob-1"]);
  assert.match(told[0][1], /together with Bob \(ChatGPT\)[\s\S]*At most 4 messages[\s\S]*You hand over the common result[\s\S]*workflow_give/);
  assert.match(told[1][1], /Ann \(Claude\) hands over the common result, not you[\s\S]*Ann gives this:/);
  for (const [, text] of told) assert.match(text, /ONE task, and each of you answers for the whole of it\. Do not divide it among you/);
  for (const m of t.workers) m.sentAt = Date.now() + 1000; // the call is typed in
  const note = (n, text) => given("team", of(n), 101, { parcel: "Note", text });
  assert.match(await note("Bob", "x"), /Ann hands over/);
  assert.match(await note("Ann", "x"), /Bob has not agreed/);
  assert.match(say("Ann", "I shall give: x"), /left in this call: 3/);
  assert.equal(of("Bob").worker.talk.due(), true);
  assert.equal(of("Bob").worker.talk.now(), false);
  const typed = of("Bob").worker.talk.take();
  assert.match(typed.text, /The chat of call 101:\n  Ann: I shall give: x[\s\S]*agree=true/);
  typed.over(true);
  assert.equal(of("Bob").worker.talk.due(), false);
  say("Bob", "fine", true);
  assert.match(of("Ann").worker.talk.take().text, /Bob \(agrees\): fine\nAll of them agree/);
  const pic = path.join(t.home, "mark.png"), clip = path.join(t.home, "walk.mp4"), shot = path.join(t.home, "shot.jpg");
  for (const f of [pic, clip, shot]) fs.writeFileSync(f, path.basename(f));
  assert.equal(await run.sayByPerson("team", 1, l.s.squares[0].id, 101, "shorter, please", [{ path: pic }, { path: clip, sec: 1, frames: [shot] }]), "");
  assert.equal(of("Bob").worker.talk.now(), true); // the user's word goes into a working one
  assert.match(await note("Ann", "x"), /Not taken yet[\s\S]*THE USER: shorter, please\n  files with it:\n  1\. .*chat.mark\.png\n  2\. .*walk\.mp4 \(1 s; its frames in order: .*walk-frames, 001\.jpg to 001\.jpg\)/);
  assert.ok(fs.existsSync(path.join(l.dir, "chat", "walk-frames", "001.jpg")) && fs.existsSync(clip) && !fs.existsSync(shot));
  // Bob agreed to what was there before the user spoke: he is asked about the new one
  assert.match(await note("Ann", "y"), /Bob has not agreed/);
  say("Ann", "I shall give: y");
  assert.match(say("Bob", "fine", true), /^Not said yet[\s\S]*THE USER: shorter, please/); // (he has not read it yet)
  assert.match(say("Bob", "fine", true), /^Said/);
  assert.match(await note("Ann", "y"), /^Taken/);
  // an AI alone has the chat too; what is written to it between two calls comes with the next
  await turn();
  assert.doesNotMatch(told.at(-1)[1], /together with/);
  assert.equal(await run.sayByPerson("team", 1, l.s.squares[0].id, undefined, "next time in verse"), "");
  assert.match(run.sayByWorker("team", of("Cid").id, 102, "short enough", false), /the user sees it/);
  assert.equal(of("Cid").worker.talk.due(), false); // said at another square: it comes to this one with its next call
  assert.match(await given("team", of("Cid"), 102, { parcel: "Ok" }), /^Taken/);
  assert.match(await run.giveByPerson("team", 103, { parcel: "More", text: "", along: [] }), /text is empty/);
  assert.equal(await run.giveByPerson("team", 103, { parcel: "More", text: "", along: [{ path: pic }] }), ""); // a picture says it without words
  assert.deepEqual([l.r.givens.at(-1).files.length, l.r.givens.at(-1).along[0].name], [0, "mark.png"]);
  await turn();
  assert.match(told.at(-1)[1], /Written in the chat of this square since you were here last:[\s\S]*THE USER: next time in verse/);
  assert.match(told.at(-1)[1], /\[More\][^\n]*:\n  files that go with it:\n  1\. .*call-103.mark\.png/);
  // the messages are used up: it is taken without their word
  for (let i = 0; i < 4; i++) assert.match(run.sayByWorker("team", of(i % 2 ? "Ann" : "Bob").id, 104, `no ${i}`, false), /^Said/);
  assert.match(run.sayByWorker("team", of("Bob").id, 104, "still no", false), /used up/);
  assert.match(await given("team", of("Ann"), 104, { parcel: "Note", text: "z" }), /^Taken/);
  assert.equal(JSON.parse(fs.readFileSync(path.join(l.dir, "run.json"), "utf8")).run.chats[l.s.squares[0].id].says.length, 10);
});

const STAGED = `  const task = block.input("Task", { text: true }), pics = block.parcel("Pics", { series: true, files: 3, kind: "image" }), fit = block.parcel("Fit", { pick: [0, 3], of: pics, text: true }), able = block.parcel("Able", { pick: [0, 3], of: pics, text: true });
  const redo = block.parcel("Redo", { revise: pics, text: true }), ready = block.parcel("Ready", { text: true }), chosen = block.parcel("Chosen", { pick: 1, of: pics }), model = block.parcel("Model", { text: true });
  const no = block.parcel("No", { text: true }), fine = block.parcel("Fine", { text: true }), faults = block.parcel("Faults", { text: true }), clean = block.parcel("Clean", { text: true }), other = block.parcel("Another", { text: true }), ok = block.parcel("Ok");
  const ann = block.ai("codex", { name: "Ann", prompt: "x" }), bob = block.ai("gemini", { name: "Bob", prompt: "x" }), cid = block.ai("claude", { name: "Cid", prompt: "x" });
  block.stage("Sketch");
  const draws = ann.does("draws"), looks = bob.does("looks"), weighs = cid.does("weighs"), sums = block.join("sums up", { some: redo, none: ready }), picks = block.person.does("picks", { shows: [pics] });
  block.stage("Model");
  const models = ann.does("models"), tries = bob.does("tries"), reads = cid.does("reads"), joins = block.join("joins", { some: faults, none: clean, reject: [no], pass: [fine] });
  block.stage("Edits");
  const turns = block.person.does("turns");
  block.arrow(block.start, draws, task); block.arrow(draws, looks, pics); block.arrow(draws, weighs, pics); block.arrow(looks, sums, fit); block.arrow(weighs, sums, able);
  block.arrow(sums, draws, redo, { rounds: 2, then: picks }); block.arrow(sums, picks, ready); block.arrow(picks, draws, redo, { button: "Again" }); block.arrow(picks, models, chosen, { button: "Go" });
  block.arrow(models, tries, model); block.arrow(models, reads, model); block.arrow(models, joins, model, { context: true }); block.arrow(tries, joins, no); block.arrow(tries, joins, fine); block.arrow(reads, joins, no); block.arrow(reads, joins, fine);
  block.arrow(joins, models, faults, { rounds: 2, then: turns }); block.arrow(joins, turns, clean); block.arrow(turns, models, faults, { button: "Mend" }); block.arrow(turns, draws, other, { button: "Another sketch" }); block.arrow(turns, block.end, ok, { button: "Accept" });`;
/** A run of it played by hand: each step is who gives what; the squares that sum up are worked out by themselves. */
function played(s, steps) {
  const { joined } = main("flow/join"), r = begin(s, 1, { text: "t", files: [] }, 1);
  const sum = () => { for (let c; (c = r.state === "running" && toAsk(s, r).find((x) => s.squares.find((q) => q.id === x.square).code)); ) { c.state = "open"; const g = joined(s, r, c); assert.equal(refusal(s, r, c, g), undefined); give(s, r, c, g, 1); } };
  let n = 0;
  for (const [what, parcel, picked, along] of steps) {
    toAsk(s, r).forEach((c) => { c.state = "open"; });
    const c = r.calls.find((x) => x.state === "open" && `/${x.square}`.endsWith(`/${what}`)), again = parcel === "Pics" && r.givens.some((g) => g.parcel === "Redo") ? r.givens.filter((g) => g.parcel === "Redo").at(-1).files.map((f) => f.name) : ["a.png", "b.png", "c.png"];
    const g = { parcel, text: `${what}: ${parcel}`, picked, along, files: parcel === "Pics" ? again.map((name) => ({ name, path: path.join(tmp, `${++n}-${name}`), kind: "image", size: 1 })) : [] };
    assert.ok(c, `${what} is not called`);
    assert.equal(refusal(s, r, c, g), undefined);
    give(s, r, c, g, 1);
    sum();
  }
  return r;
}
const FIRST = [["draws", "Pics"], ["looks", "Fit", []], ["weighs", "Able", []], ["picks", "Chosen", [1]], ["models", "Model"]];

test("stages: every square is in one; they are drawn as squares with a scheme inside of each", async () => {
  const b = scheme(STAGED), { schemeWords } = main("flow/words"), { stagesOf } = await import("../out/window/flow/flowStages.js");
  assert.deepEqual(b.faults, []);
  assert.deepEqual(b.scheme.stages.map((x) => x.name), ["Sketch", "Model", "Edits"]);
  assert.match(schemeWords(b.scheme), /1\. Sketch; squares: "Ann: draws", "Bob: looks", "Cid: weighs", "Focus: sums up", "user: picks"\n  2\. Model;/);
  const { outer, stages } = stagesOf(b.scheme), ways = (s) => s.arrows.map((a) => `${a.from} > ${a.to}: ${a.parcel}${a.back ? " (back)" : ""}${a.past ? " (past)" : ""}`);
  // what a valve lets past into another stage has an arrow of its own; a return is one, outside and inside
  assert.deepEqual(ways(outer), ["start > stage/Sketch: Task", "stage/Sketch > stage/Model: Chosen", "stage/Model > stage/Edits: Faults (past)", "stage/Model > stage/Edits: Clean", "stage/Edits > stage/Model: Faults (back)",
    "stage/Edits > stage/Sketch: Another (back)", "stage/Edits > end: Ok"]);
  assert.deepEqual(ways(stages[2].scheme), ["start > /turns: Clean", "/turns > start: Faults (back)", "/turns > start: Another (back)", "/turns > end: Ok"]);
  assert.ok(ways(stages[0].scheme).includes("end > Ann/draws: Another (back)"));
  const inner = stages[1].scheme, valve = inner.arrows.find((a) => a.rounds);
  assert.deepEqual([valve.from, valve.to, valve.then, inner.squares.length], ["code/joins", "Ann/models", "end", 4]);
  const says = (body) => errors(scheme(body)).map((f) => f.text).join("\n");
  assert.match(says(`  const a = block.person.does("early"); block.stage("One"); block.stage("One"); block.stage("Two", 5); block.stage("Three", { x: 1 }); block.block("inner");`),
    /"user: early" stands before the first block\.stage[\s\S]*a stage "One" already[\s\S]*takes a name, options[\s\S]*no option "x"[\s\S]*block\.stage\(name\)/);
  assert.match(says(STAGED.replace('block.stage("Edits")', 'block.stage("Empty"); block.stage("Edits")')), /The stage "Empty" has no squares/);
  // a square that was written under another stage than its own
  assert.match(scheme(STAGED.replace(', weighs = cid.does("weighs")', "").replace('const turns =', 'const weighs = cid.does("weighs"), turns =').replace("const task", "let sums, picks; const task").replace('sums = block.join("sums up"', 'z = 0; sums = block.join("sums up"').replace('ready }), picks = block', "ready }); picks = block")).faults.map((f) => f.text).join("\n"),
    /"Cid: weighs" stands in the stage "Edits", but all its arrows lead to "Sketch"/);
  assert.match(build("export default (flow) => {}", "Runs").faults[0].text, /cannot be called "runs"/);
});

test("a stage: where the run stands, what is of an earlier round, what went past a full valve, what came out", async () => {
  const s = scheme(STAGED).scheme, { cameOut, stagesOf, stateOf } = await import("../out/window/flow/flowStages.js"), { runWords } = main("flow/words"), { stages } = stagesOf(s);
  const states = (r, waits = (c) => s.squares.find((q) => q.id === c.square).who === "") => stages.map((x) => stateOf(x, s, r, waits).state);
  assert.deepEqual(states(undefined), ["none", "none", "none"]);
  const r = played(s, FIRST);
  assert.deepEqual(states(r), ["done", "work", "later"]);
  assert.equal(cameOut(stages[0], s, r).given.parcel, "Chosen");
  const open = r.calls.find((c) => c.state !== "done");
  open.trouble = { k: "failed", text: "no blender", at: 1 };
  assert.deepEqual(stateOf(stages[1], s, r, () => false), { state: "stuck", why: "no blender" });
  assert.deepEqual(stateOf(stages[1], s, { ...r, state: "cut" }, () => false), { state: "off", why: "no blender" });
  assert.equal(stateOf(stages[1], s, r, (c) => c === open).state, "you"); // an AI that asks for a permission
  const bad = [["tries", "No"], ["reads", "Fine"]], full = played(s, [...FIRST, ...bad, ["models", "Model"], ...bad]);
  assert.deepEqual(states(full), ["done", "done", "you"]);
  assert.deepEqual([cameOut(stages[1], s, full).over, cameOut(stages[1], s, full).given.parcel], [2, "Faults"]);
  const back = played(s, [...FIRST, ["tries", "Fine"], ["reads", "Fine"], ["turns", "Another"]]);
  assert.deepEqual(states(back), ["work", "old", "old"]);
  assert.match(runWords(s, back), /2\. Model: of an earlier round/);
  assert.equal(cameOut(stages[1], s, back).over, undefined);
  // a thing of a "for each" that stands is seen on its stage; what is only brought along is no result of one
  const each = { squares: [{ id: "each/Book" }] }, deep = { state: "running", calls: [{ id: 1, square: "each/Book", state: "open", subs: [{ run: { state: "running", calls: [{ id: 2, square: "Ann/writes", state: "open", trouble: { k: "cannot", text: "no plan", at: 1 } }] } }] }] };
  assert.deepEqual(stateOf(each, { arrows: [], squares: each.squares }, deep, () => false), { state: "stuck", why: "no plan" });
  // a valve that lies over the border of a stage stands once: inside when its other way stays there, else between the stages
  const over = (then) => stagesOf(scheme(`  const task = block.input("Task", { text: true }), x = block.parcel("X"), bad = block.parcel("Bad"), good = block.parcel("Good"), ok = block.parcel("Ok"), ann = block.ai("claude", { name: "Ann", prompt: "x" }), bob = block.ai("codex", { name: "Bob", prompt: "x" });
  block.stage("One"); const a = ann.does("a"); block.stage("Two"); const b = bob.does("b"), p = block.person.does("p"); block.stage("Three"); const q = block.person.does("q");
  block.arrow(block.start, a, task); block.arrow(a, b, x); block.arrow(b, a, bad, { rounds: 2, then: ${then} }); block.arrow(b, p, good); block.arrow(p, q, ok); block.arrow(q, block.end, ok);`).scheme);
  const way = (l) => l.arrows.filter((y) => y.parcel === "Bad").map((y) => `${y.from} > ${y.to}${y.rounds ? ` valve ${y.then}` : ""}${y.past ? " past" : ""}`), at = (then) => { const z = over(then); return [way(z.outer), way(z.stages[1].scheme)]; };
  assert.deepEqual(at("p"), [["stage/Two > stage/One"], ["Bob/b > start valve /p"]]);
  assert.deepEqual(at("q"), [["stage/Two > stage/One valve stage/Three"], ["Bob/b > start"]]);
});

/** AIs at every depth: one outside, one in a stage with two stages inside, one of the same name in each of these. */
const DEEP = `  const task = block.input("Task", { text: true }), form = block.parcel("Form", { text: true }), wrong = block.parcel("Wrong", { text: true }), good = block.parcel("Good"), coat = block.parcel("Coat", { text: true }), dull = block.parcel("Dull", { text: true }), fine = block.parcel("Fine", { text: true }), again = block.parcel("Again", { text: true }), ok = block.parcel("Ok");
  const model = block.stage("Model"), ann = model.ai("claude", { name: "Ann", prompt: "shape" }), olga = block.ai("claude", { name: "Olga", prompt: "lead" });
  const shape = model.stage("Shape", (x) => ({ makes: ann.does("shapes"), checks: x.ai("gemini", { name: "Max", prompt: "look at the form" }).does("checks") }));
  const paint = model.stage("Paint", (x) => ({ makes: ann.does("paints"), checks: x.ai("codex", { name: "Max", prompt: "look at the colours" }).does("checks") }));
  block.stage("Accept"); const reads = olga.does("reads"), decides = block.person.does("decides");
  block.arrow(block.start, shape.makes, task); block.arrow(shape.makes, shape.checks, form); block.arrow(shape.checks, shape.makes, wrong, { rounds: 2, then: paint.makes }); block.arrow(shape.checks, paint.makes, good);
  block.arrow(paint.makes, paint.checks, coat); block.arrow(paint.checks, paint.makes, dull, { rounds: 2, then: reads }); block.arrow(paint.checks, reads, good);
  block.arrow(reads, decides, fine); block.arrow(decides, shape.makes, again); block.arrow(decides, block.end, ok);`;

test("an AI works in the block it is declared in and in all that lies inside of it", async () => {
  const b = scheme(DEEP), { schemeWords } = main("flow/words"), { aiAt } = main("flow/graph");
  assert.deepEqual(b.faults, []);
  const { ais, squares, stages } = b.scheme, kind = (id) => aiAt(b.scheme, squares.find((q) => q.id === id), "Max").kind;
  assert.deepEqual(ais.map((a) => [a.name, a.home]), [["Ann", "Model"], ["Olga", undefined], ["Max", "Shape"], ["Max", "Paint"]]);
  assert.deepEqual(stages.map((x) => [x.name, x.in]), [["Model", undefined], ["Shape", "Model"], ["Paint", "Model"], ["Accept", undefined]]);
  assert.deepEqual([kind("Max/checks"), kind("Max/checks @ Paint")], ["gemini", "codex"]);
  assert.match(schemeWords(b.scheme), /AIs that live in the outer block: Olga[\s\S]*\n  1\. Model; AIs: Ann \(Claude\)\n    1\.1\. Shape; AIs: Max \(Gemini\); squares: "Ann: shapes", "Max: checks"\n    1\.2\. Paint; AIs: Max \(ChatGPT\)[\s\S]*\n  2\. Accept; squares: /);
  // out of reach: the participant, its block, the narrowest block that holds both
  const says = (from, to) => errors(scheme(DEEP.replace(from, to))).map((f) => f.text).join("\n");
  assert.match(says('olga.does("reads")', 'ann.does("reads")'), /"Ann" lives in the stage "Model", "reads" stands in the stage "Accept", out of its reach[\s\S]*with block\.ai\(\.\.\.\)/);
  assert.match(errors(scheme(`  const t = block.input("T"), g = block.parcel("G"), m = block.stage("M"), a = m.stage("A"), x = a.ai("claude", { name: "X", prompt: "x" }), one = x.does("one");
  m.stage("B"); const two = x.does("two"); block.arrow(block.start, one, t); block.arrow(one, two, g); block.arrow(two, block.end, g);`))[0].text, /"X" lives in the stage "A", "two" stands in the stage "B"[\s\S]*the ai\(\.\.\.\) of the stage "M"/);
  // one name where one lives within the reach of the other; too deep
  assert.match(says('name: "Olga"', 'name: "Max"'), /an AI "Max" already, in the outer block: give this one another name/);
  assert.match(errors(scheme('  block.stage("A").stage("B").stage("C").stage("D");')).map((f) => f.text).join("\n"), /at most 3 deep/);
  // the drawing: stages inside of a stage
  const { stagesOf } = await import("../out/window/flow/flowStages.js"), { outer, stages: top } = stagesOf(b.scheme), { level } = top[0], ways = (s) => s.arrows.map((a) => `${a.from} > ${a.to}: ${a.parcel}`);
  assert.deepEqual([outer.squares.map((q) => q.what), level.stages.map((x) => `${x.no} ${x.name}`), top[0].squares.length], [["Model", "Accept"], ["1.1 Shape", "1.2 Paint"], 4]);
  assert.deepEqual(ways(level.outer).slice(0, 3), ["start > stage/Shape: Task", "stage/Shape > stage/Paint: Wrong", "stage/Shape > stage/Paint: Good"]);
  const { handAt } = await import("../out/window/flow/flowHomes.js"), { seatOf } = main("flow/graph");
  for (const q of squares) if (q.who) assert.equal(handAt(b.scheme, q, q.who).seat, seatOf(b.scheme, q, q.who));
});

test("an AI's program is closed when the work has left its block, or it has nothing to do for long; the work comes back to the same conversation", async (t_) => {
  const asleep = main("core/asleep"), { lookAtClock } = asleep, now = Date.now;
  asleep.lookAtClock = () => undefined;
  let later = 0;
  Date.now = () => now() + later;
  t_.after(() => { Date.now = now; asleep.lookAtClock = lookAtClock; });
  const t = addTab("homes", [["m1", "claude", "John"]]);
  fs.mkdirSync(places.tabRoot(t.home), { recursive: true });
  fs.writeFileSync(path.join(places.tabRoot(t.home), "Deep.ts"), `export default (flow) => {\n  const block = flow.block("Deep");\n${DEEP}\n};`);
  const l = await run.startRun(t, "Deep", "m1", { text: "a hat", files: [] });
  await turn();
  const seat = (name) => l.workers.get(name), on = () => [...l.workers].filter(([, m]) => m.pty).map(([x]) => x);
  const next = async (name, parcel) => {
    const m = seat(name), c = l.r.calls.find((x) => x.state === "open");
    m.session ??= `talk of ${name}`;
    assert.match(await given(t.id, m, c.id, { parcel, text: "x" }), /^Taken/);
    await turn(); await turn();
    run.flowLimits(); // (a look at the run)
  };
  await next("Ann @ Model", "Form");
  assert.deepEqual([l.workers.get("Max @ Shape").kind, on()], ["gemini", ["Ann @ Model", "Max @ Shape"]]);
  seat("Max @ Shape").busy = true; // it gave, but its turn does not end
  await next("Max @ Shape", "Good");
  assert.deepEqual(on(), ["Ann @ Model", "Max @ Shape"]);
  later = 31_000;
  run.flowLimits();
  seat("Max @ Shape").busy = false;
  // the work has left "Shape", not "Model"
  assert.deepEqual(on(), ["Ann @ Model"]);
  await next("Ann @ Model", "Coat");
  assert.deepEqual([seat("Max @ Paint").kind, run.flowShot(t.id).workers["Max @ Paint"].home, on()], ["codex", "Paint", ["Ann @ Model", "Max @ Paint"]]);
  // the user has the console of one open: it stays
  run.flowHold(t.id, [seat("Ann @ Model").id]);
  await next("Max @ Paint", "Good");
  assert.deepEqual(on(), ["Ann @ Model", "Olga"]);
  run.flowHold(t.id, []);
  run.flowLimits();
  assert.deepEqual(on(), ["Olga"]);
  await next("Olga", "Fine");
  assert.deepEqual(on(), ["Olga"]); // it lives outside, but has nothing to do for long
  later = 6 * 60_000;
  run.flowLimits();
  assert.deepEqual(on(), []);
  told.length = 0;
  const same = seat("Ann @ Model");
  assert.equal(await run.giveByPerson(t.id, l.r.calls.find((c) => c.state === "open").id, { parcel: "Again", text: "wider", files: [], picked: [] }), "");
  await turn(); await turn();
  assert.deepEqual([seat("Ann @ Model") === same, same.session, on()], [true, "talk of Ann @ Model", ["Ann @ Model"]]);
  assert.match(told[0][1], /wider/);
  assert.doesNotMatch(told[0][1], /conversation of this run is lost/);
  await next("Ann @ Model", "Form");
  assert.equal(seat("Max @ Shape").session, "talk of Max @ Shape");
  // one of them stands and is closed after a while: the leader's word opens it again
  const c = l.r.calls.find((x) => x.state === "open");
  await given(t.id, seat("Max @ Shape"), c.id, { cannot: "no light" });
  later += 6 * 60_000;
  run.flowLimits();
  assert.equal(seat("Max @ Shape").pty, undefined);
  assert.match(await run.answerByAi(t.id, "m1", { call: c.id, parcel: "", text: "take a lamp", files: [], picked: [] }), /Max got your words/);
  assert.deepEqual([!!seat("Max @ Shape").pty, told.at(-1)[1].includes("take a lamp")], [true, true]);
});

test("for each: a thing's own AI is another one for each thing and goes when the thing is through", async () => {
  const t = addTab("things", [["m1", "claude", "John"]]);
  fs.mkdirSync(places.tabRoot(t.home), { recursive: true });
  fs.writeFileSync(path.join(places.tabRoot(t.home), "Book.ts"), `export default (flow) => {
  const block = flow.block("Book"), task = block.input("Task", { text: true }), text = block.parcel("Text", { text: true }), ok = block.parcel("Ok");
  const all = block.each("Chapters", { of: task, atOnce: 2 }, (one) => {
    const w = one.ai("claude", { name: "Ann", prompt: "write" }).does("writes");
    one.arrow(one.start, w, one.item); one.arrow(w, one.end, text);
  }), reads = block.person.does("reads");
  block.arrow(block.start, all, task); block.arrow(all, reads, all.all); block.arrow(reads, block.end, ok);
};`);
  const l = await run.startRun(t, "Book", "m1", { text: "one\ntwo\nthree", files: [] });
  await turn();
  assert.deepEqual([...l.workers].map(([x, m]) => [x, m.home]), [["Ann @ each/Chapters # one", "Chapters · one"], ["Ann @ each/Chapters # two", "Chapters · two"]]);
  const [first] = l.workers.values();
  first.session = "talk";
  assert.match(await given(t.id, first, l.r.calls[0].subs[0].run.calls[0].id, { parcel: "Text", text: "x" }), /^Taken/);
  await turn(); await turn();
  run.flowLimits();
  assert.deepEqual([...l.workers.values()].map((m) => !!m.pty), [false, true, true]);
  assert.match(errors(scheme(`  const t = block.input("T"); block.each("E", { of: t }, (one) => { one.ai("claude", { name: "A", prompt: "x", copies: 2 }); });`)).map((f) => f.text).join("\n"), /copies is for a participant declared outside/);
});

/** Two who check different things of one chapter. */
const BOTH = (shows) => `  const task = block.input("Task", { text: true }), text = block.parcel("Text", { text: true }), sound = block.parcel("Sound", { text: true }), bad = block.parcel("Bad", { text: true }), good = block.parcel("Good"), fine = block.parcel("Fine", { text: true });
  const ann = block.ai("claude", { name: "Ann", prompt: "x" }), bob = block.ai("codex", { name: "Bob", prompt: "x" }), cid = block.ai("gemini", { name: "Cid", prompt: "x" });
  const all = block.each("Chapters", { of: task }, (one) => {
    const writes = ann.does("writes"), says = one.code.does("says it aloud", { run: () => ({ parcel: sound, text: "x" }) }), b = bob.does("reads"), c = cid.does("hears"${shows}), sums = one.join("sums up", { some: fine, none: good, reject: [bad], pass: [text] });
    one.arrow(one.start, writes, one.item); one.arrow(writes, b, text); one.arrow(writes, says, text); one.arrow(says, c, sound); one.arrow(b, sums, bad); one.arrow(c, sums, bad);
    one.arrow(sums, one.end, good); one.arrow(sums, one.end, fine);
  });
  block.arrow(block.start, all, task); block.arrow(all, block.end, all.all);`.replace("pass: [text]", "pass: []");

test("several checkers brought together: one answer of each, the parcel or the marks decide, never what the words may mean", async () => {
  const s = scheme(STAGED).scheme, last = (r) => r.givens.at(-1), sums = (...votes) => last(played(s, [FIRST[0], ...votes])), { joined } = main("flow/join");
  // marks: both clean, one of two, the same one twice, two others
  assert.deepEqual([sums(["looks", "Fit", []], ["weighs", "Able", []]).parcel, sums(["looks", "Fit", [2]], ["weighs", "Able", []]).parcel], ["Ready", "Redo"]);
  const same = sums(["looks", "Fit", [2]], ["weighs", "Able", [2]]);
  assert.deepEqual([same.files.map((f) => f.name), same.text], [["b.png"], "Bob, [Fit]:\nlooks: Fit\n\nCid, [Able]:\nweighs: Able"]);
  assert.deepEqual(sums(["looks", "Fit", [2]], ["weighs", "Able", [3]]).files.map((f) => f.name), ["b.png", "c.png"]);
  // words: a text that comes with "all is well" is no refusal, what is only brought along has no vote
  const words = (a, b) => last(played(s, [...FIRST, ["tries", a], ["reads", b]])).parcel;
  assert.deepEqual([words("Fine", "Fine"), words("No", "Fine"), words("Fine", "No")], ["Clean", "Faults", "Faults"]);
  // an answer is missing, there are two, the marks are of an earlier version
  const r = played(s, [...FIRST, ["tries", "Fine"], ["reads", "No"]]), call = r.calls.find((c) => c.square === "code/joins"), came = call.came;
  const only = (l) => ({ ...call, came: l }), of = (from) => came.filter((x) => r.givens.find((g) => g.no === x.given).from === from);
  assert.throws(() => joined(s, r, only(of("Bob/tries"))), /No answer from: Cid/);
  assert.throws(() => joined(s, r, only([...came, { given: r.givens.push({ ...r.givens.find((g) => g.from === "Cid/reads"), no: 99, parcel: "Fine" }) && 99, arrow: "Cid/reads>code/joins:Fine" }])), /More than one answer from: Cid/);
  const two = played(s, [FIRST[0], ["looks", "Fit", [1]], ["weighs", "Able", []], ["draws", "Pics"]]), first = two.calls.find((c) => c.square === "code/sums up");
  assert.throws(() => joined(s, two, first), /Bob, Cid: the marks were made on an earlier version of “Pics”/);
  // inside of a "for each" it is the same, with the names of those who stand there
  const book = scheme(`  const task = block.input("Task", { text: true }), text = block.parcel("Text", { text: true }), bad = block.parcel("Bad", { text: true }), good = block.parcel("Good"), mend = block.parcel("Mend", { text: true }), fine = block.parcel("Fine");
  const ann = block.ai("claude", { name: "Ann", prompt: "x" }), bob = block.ai("codex", { name: "Bob", prompt: "x" }), cid = block.ai("gemini", { name: "Cid", prompt: "x" });
  const all = block.each("Chapters", { of: task }, (one) => {
    const writes = ann.does("writes"), b = bob.does("reads"), c = cid.does("reads"), sums = one.join("sums up", { some: mend, none: fine, reject: [bad], pass: [good] });
    one.arrow(one.start, writes, one.item); one.arrow(writes, b, text); one.arrow(writes, c, text); for (const q of [b, c]) { one.arrow(q, sums, bad); one.arrow(q, sums, good); }
    one.arrow(sums, writes, mend, { rounds: 2, then: one.end }); one.arrow(sums, one.end, fine);
  });
  block.arrow(block.start, all, task); block.arrow(all, block.end, all.all);`);
  assert.deepEqual(book.faults, []);
  const chapter = last(played(book.scheme.squares[0].each.scheme, [["writes", "Text"], ["Bob/reads", "Good"], ["Cid/reads", "Bad"]]));
  assert.deepEqual([chapter.parcel, chapter.text], ["Mend", "Bob, [Good]:\nBob/reads: Good\n\nCid, [Bad]:\nCid/reads: Bad"]);
  // what comes out of each is the chapter, not the votes: both say that it is good, or the rounds are used up
  const { gathered, openEach, feed } = main("flow/each"), outer = book.scheme, square = outer.squares[0], got = [];
  const run1 = begin(outer, 1, { text: "Sea\nLand", files: [] }, 1), each1 = toAsk(outer, run1)[0];
  assert.equal(openEach(outer, run1, each1), undefined);
  square.each.atOnce = 2;
  feed(outer, run1, each1, 1);
  const inside = (i, steps) => { const { scheme: sc } = square.each, r = each1.subs[i].run; for (const [what, parcel, text] of steps) { const c = toAsk(sc, r).find((x) => x.square === what); assert.ok(c, what); c.state = "open"; give(sc, r, c, what.startsWith("code/") ? joined(sc, r, c) : { parcel, text }, 1); } };
  inside(0, [["Ann/writes", "Text", "sea"], ["Bob/reads", "Good"], ["Cid/reads", "Good"], ["code/sums up"]]);
  assert.equal(gathered(outer, run1, each1, () => ({}), 1), undefined);
  const no = (n) => [["Ann/writes", "Text", `land ${n}`], ["Bob/reads", "Good"], ["Cid/reads", "Bad", "too short"], ["code/sums up"]];
  inside(1, [...no(1), ...no(2)]);
  const out = gathered(outer, run1, each1, (key, text) => { got.push([key, text]); return { name: `${key}.md`, path: key, kind: "code", size: 1 }; }, 1);
  assert.deepEqual(got, [["Sea", "sea"], ["Land", "land 2"]]); // the work to the letter, the words of the last refusal beside it
  assert.deepEqual([out.parts.map((p) => p.note), out.text], [[undefined, "[Mend]: Bob: [Good]\n\nCid, [Bad]:\ntoo short"], "Sea: sea\nLand: land 2\n[Mend]: Bob: [Good]\n\nCid, [Bad]:\ntoo short"]);
  assert.deepEqual(out.parts.map((p) => p.text), got.map(([, text]) => text));
  const ids = each1.subs.flatMap((x) => x.run.calls.map((c) => c.id));
  assert.equal(new Set(ids).size, ids.length);
  assert.match(errors(scheme(BOTH(""))).map((f) => f.text).join(), /leads to one\.end[\s\S]*"Bob: reads", "Cid: hears" have no parcel in common/);
  assert.deepEqual(scheme(BOTH(", { shows: [text] }")).faults, []);
  // in a script the answers are summed up by themselves
  const { trySteps } = main("flow/tryout"), t = addTab("try", [["m1", "claude", "John"]]);
  const said = await trySteps({ scheme: s, code: async () => ({}) }, "f.ts", t.home, () => "image", { text: "t", files: [] }, [{ at: "draws", parcel: "Pics", files: ["a.png", "b.png", "c.png"] }, { at: "looks", parcel: "Fit", text: "x", pick: [2] }, { at: "weighs", parcel: "Able", text: "y", pick: [] }]);
  assert.match(said, /as expected[\s\S]*"Focus: sums up" gives \[Redo\] with b\.png\. Now: "Ann: draws"/);
  assert.match(trial(s), /"Focus: sums up"[\s\S]*Focus \(no AI\) \d/);
  // the build looks at what fits together
  const says = (from, to) => scheme(STAGED.replace(from, to)).faults.map((f) => f.text).join("\n");
  assert.match(says("some: faults, none: clean, reject", "some: clean, none: clean, reject"), /the same parcel \[Clean\]/);
  assert.match(says(", reject: [no], pass: [fine]", ""), /\[Faults\] holds no marks[\s\S]*reject: \[bad\]/);
  assert.match(says("pass: [fine]", "pass: [ok]"), /\[Fine\] of "Bob: tries" stands neither in reject nor in pass[\s\S]*no arrow that wakes it brings \[Ok\]/);
  assert.match(says('able = block.parcel("Able", { pick: [0, 3], of: pics, text: true })', 'able = block.parcel("Able", { text: true })'), /\[Able\] of "Cid: weighs" marks nothing of \[Pics\]/);
  assert.match(says("block.arrow(joins, turns, clean);", ""), /no arrow carries \[Clean\] from it/);
  assert.match(says('ready = block.parcel("Ready", { text: true })', 'ready = block.parcel("Ready")'), /\[Ready\] holds none: they are lost/);
  assert.match(says('"Cid", prompt', '"Focus", prompt'), /give this one another name/);
});

test("an answer speaks of what its giver had before it: a choice, a return and the summing up are of one version", async () => {
  const s = scheme(STAGED).scheme, last = (r) => r.givens.at(-1), pics = (r) => r.givens.filter((g) => g.parcel === "Pics").at(-1), texts = (b) => b.faults.map((f) => f.text).join("\n");
  // all versions lie there: what is chosen is of the newest one
  const all = scheme(STAGED.replace("{ shows: [pics] }", "{ shows: [block.all(pics)] }")).scheme, ROUND = [["draws", "Pics"], ["looks", "Fit", [2]], ["weighs", "Able", []]], two = played(all, [...ROUND, ["draws", "Pics"], ["looks", "Fit", []], ["weighs", "Able", []], ["picks", "Chosen", [2]]]);
  assert.equal(two.givens.filter((g) => g.parcel === "Pics").length, 2);
  assert.deepEqual([last(two).files[0].path, last(two).of], [pics(two).files[1].path, pics(two).no]);
  // marks that went past a full valve ask nothing of a later call for another reason
  const on = played(s, [...ROUND, ...ROUND, ["picks", "Chosen", [1]], ["models", "Model"], ["tries", "Fine"], ["reads", "Fine"], ["turns", "Another"]]), again = toAsk(s, on)[0], file = (name) => ({ name, path: path.join(tmp, name), kind: "image", size: 1 });
  again.state = "open";
  assert.equal(again.square, "Ann/draws");
  assert.equal(refusal(s, on, again, { parcel: "Pics", files: ["x.png", "y.png", "z.png"].map(file) }), undefined);
  // a new version came while they looked at the one before: "nothing marked" says nothing of it
  const { joined } = main("flow/join"), sums = (r, id) => { const c = toAsk(s, r).find((x) => x.square === id); return () => joined(s, r, c); };
  const by = (r, what, parcel, picked) => { toAsk(s, r).forEach((c) => { c.state = "open"; }); give(s, r, r.calls.find((c) => c.state === "open" && c.square === what), { parcel, text: "", picked }, 1); };
  const marks = played(s, [FIRST[0]]);
  marks.givens.push({ ...pics(marks), no: 3 });
  by(marks, "Bob/looks", "Fit", []); by(marks, "Cid/weighs", "Able", []);
  assert.throws(sums(marks, "code/sums up"), /Bob, Cid: the marks were made on an earlier version/);
  const words = played(s, FIRST);
  words.givens.push({ ...last(words), no: last(words).no + 1 });
  by(words, "Bob/tries", "Fine"); by(words, "Cid/reads", "Fine");
  assert.throws(sums(words, "code/joins"), /Bob, Cid: the answer is about an earlier version of the work/);
  assert.match(texts(scheme(STAGED.replace('block.stage("Model");', 'const dan = block.ai("codex", { name: "Dan", prompt: "x" }).does("touches up"); block.arrow(draws, dan, pics); block.arrow(dan, sums, pics, { context: true });\n  block.stage("Model");'))), /"Dan: touches up" gives a new \[Pics\] while "Bob: looks", "Cid: weighs" may be looking at the one before/);
  // what they put beside their words reaches the one who mends it, by the name of who gave it
  const shot = (n) => [{ name: "mark.png", path: `/run/call-${n}/mark.png`, kind: "image", size: 1 }], seen = last(played(s, [...FIRST, ["tries", "No", undefined, shot(1)], ["reads", "No", undefined, shot(2)]]));
  assert.deepEqual([seen.parcel, seen.along.map((f) => f.path)], ["Faults", ["/run/call-1/mark.png", "/run/call-2/mark.png"]]);
  assert.match(seen.text, /^Bob, \[No\]:\ntries: No\n\(call-1\/mark\.png\)\n\nCid/);
  // a way out that is too narrow: told at the build, and a script that comes to it has not gone as expected
  const narrow = scheme(STAGED.replace('{ revise: pics, text: true }', '{ pick: 1, of: pics, text: true }')), { trySteps } = main("flow/tryout"), t = addTab("narrow", [["m1", "claude", "John"]]);
  assert.match(texts(narrow), /they may mark 3 of \[Pics\] in all, \[Redo\] takes 1/);
  assert.match(await trySteps({ scheme: narrow.scheme, code: async () => ({}) }, "f.ts", t.home, () => "image", { text: "t", files: [] }, [{ at: "draws", parcel: "Pics", files: ["a.png", "b.png", "c.png"] }, { at: "looks", parcel: "Fit", text: "x", pick: [2] }, { at: "weighs", parcel: "Able", text: "y", pick: [3] }]),
    /did not go as expected[\s\S]*3\. NOT AS EXPECTED[\s\S]*"Focus: sums up" would stand/);
});

test("the scheme's own folder in a command is {folder}, however it was told; another folder of the tab is warned of", async () => {
  const kit = (path_) => `  const task = block.input("Task", { text: true }), ok = block.parcel("Ok");
  const checks = block.code.does("checks", { command: ["python", ${path_}, "--rules=" + flow.folder + "/rules.md", "workflow/Kitten/x.py"], exit: () => ({ parcel: ok }) });
  block.arrow(block.start, checks, task); block.arrow(checks, block.end, ok);`, argv = (p) => build(`export default (flow) => { const block = flow.block("Kit");\n${kit(p)}\n};`, "Kit", "workflow/runs/3/folder").scheme.squares[0].code.argv;
  for (const p of ["`${flow.folder}/check.py`", "`{folder}/check.py`", 'require("path").resolve(flow.folder) + "/check.py"', '"workflow/Kit/check.py"']) assert.deepEqual(argv(p), ["python", "{folder}/check.py", "--rules={folder}/rules.md", "workflow/Kitten/x.py"], p);
  const { home } = addTab("far", [["m1", "claude", "John"]]), dir = places.tabRoot(home);
  fs.mkdirSync(path.join(dir, "Kitten"), { recursive: true });
  fs.writeFileSync(path.join(dir, "Kit.ts"), `export default (flow) => { const block = flow.block("Kit");\n${kit("`{folder}/check.py`")}\n};`);
  const s = await openScheme(home, path.join(dir, "Kit.ts"));
  s.end();
  assert.deepEqual([s.faults.length, s.faults[0].line, s.faults[0].warn, !!s.scheme], [1, 3, true, true]);
  assert.match(s.faults[0].text, /^workflow\/Kitten\/ does not go with this scheme[\s\S]*into workflow\/Kit\/ /);
});

test("a run works with the scheme's folder as it was at its beginning; programs inside of a \"for each\" too", async (test_) => {
  withScheme();
  const built = main("flow/scheme").openScheme;
  main("flow/scheme").openScheme = openScheme; // the process of its own, with what it may read
  test_.after(() => { main("flow/scheme").openScheme = built; });
  const t = addTab("own", [["m1", "claude", "John"]]), own = path.join(places.ownRoot(), "Kit");
  fs.mkdirSync(path.join(own, "__pycache__"), { recursive: true });
  fs.writeFileSync(`${own}.ts`, `export default (flow) => {
  const block = flow.block("Kit"), task = block.input("Task", { text: true }), ok = block.parcel("Ok", { text: true }), sum = block.parcel("Sum", { text: true });
  const all = block.each("Things", { of: task }, (one) => {
    const checks = one.code.does("checks", { command: ["node", "{folder}/check.js"], in: "tab", timeout: 20, exit: (call, ran) => ({ parcel: ok, text: ran.text + " " + require("fs").readFileSync(flow.folder + "/part.js", "utf8") }) });
    one.arrow(one.start, checks, one.item); one.arrow(checks, one.end, ok);
  });
  const says = block.code.does("says", { run: (call) => ({ parcel: sum, text: call.came[0].text + " | " + flow.folder }) }), reads = block.person.does("reads");
  const again = block.code.does("once more", { command: ["node", "{folder}/check.js"], in: "tab", timeout: 20, exit: (call, ran) => ({ parcel: ok, text: ran.text }) });
  block.arrow(block.start, all, task); block.arrow(all, says, all.all); block.arrow(says, reads, sum); block.arrow(reads, again, ok); block.arrow(again, block.end, ok);
};`);
  fs.writeFileSync(path.join(own, "check.js"), 'console.log("v" + require("./part.js"));');
  fs.writeFileSync(path.join(own, "part.js"), "module.exports = 1;");
  processes.findExecutable = (name) => (name === "node" ? process.execPath : "claude.exe");
  const start = () => run.startRun(t, "Kit", "m1", { text: "a", files: [] }), now = () => run.flowNow("own").lives.at(-1), until = async (ok) => { for (let i = 0; i < 300 && !ok(); i++) await new Promise((go) => setTimeout(go, 30)); };
  const here = path.join(places.tabRoot(t.home), "Kit");
  assert.equal(typeof await start(), "object");
  assert.equal(fs.existsSync(here), false); // nothing is put into the tab's folder but what a run takes
  await until(() => now()?.r.calls.at(-1)?.square === "/reads");
  const l = now(), copy = path.join(l.dir, "folder");
  assert.match(l.r.givens.at(-1).text, /v1 module\.exports = 1;[\s\S]*\| workflow\/runs\/1\/folder$/);
  assert.deepEqual(fs.readdirSync(copy), ["check.js", "part.js"]);
  // what is changed where the scheme lies does not reach the run; in its own copy it is told of, by its name
  fs.writeFileSync(path.join(own, "part.js"), "module.exports = 2;");
  fs.chmodSync(path.join(copy, "part.js"), 0o666); // (nobody writes to it by the way)
  fs.writeFileSync(path.join(copy, "part.js"), "module.exports = 3;");
  const c = l.r.calls.at(-1);
  await run.giveByPerson("own", c.id, { parcel: "Ok", text: "go" });
  await until(() => l.r.calls.at(-1).trouble);
  assert.match(l.r.calls.at(-1).trouble.text, /changed or are gone: part\.js\. In .*Kit they are others by now.*workflow\/runs\/1\/folder/);
  run.flowClosed("own");
  await run.openFlow(t, "Kit");
  assert.match(await run.resumeRun(t), /^Files of the scheme's folder[\s\S]*: part\.js/);
  // the same one lies beside the scheme again: Focus brings it back by itself; one that was not there is to be taken away
  fs.writeFileSync(path.join(own, "part.js"), "module.exports = 1;");
  fs.writeFileSync(path.join(copy, "more.js"), "x");
  assert.match(await run.resumeRun(t), /^Files have come into .*folder.*: more\.js/);
  assert.equal(fs.readFileSync(path.join(copy, "part.js"), "utf8"), "module.exports = 1;");
  assert.throws(() => fs.writeFileSync(path.join(copy, "part.js"), "x"), { code: /^(EPERM|EACCES)$/ });
  fs.rmSync(path.join(copy, "more.js"));
  const on = await run.resumeRun(t);
  await run.answerByAi("own", "m1", { call: on.r.calls.at(-1).id, text: "the file is back" });
  await until(() => on.r.state === "done");
  assert.equal(on.r.givens.at(-1).text, "v1");
  fs.rmSync(path.join(own, "part.js"));
  fs.symlinkSync(places.tabRoot(t.home), path.join(own, "out"), "junction");
  assert.match(await start(), /^Not started\. The scheme's folder cannot be taken along: out is no plain file/);
  fs.rmSync(own, { recursive: true, force: true });
  assert.match(await start(), /names \{folder\}, but the scheme has no folder/);
  // what a program said reaches the scheme's code whole, those who read a parcel its end
  const said = "x".repeat(50_000);
  assert.ok(main("flow/command").told(`So: ${said}`, said).length < 13_000);
});

test("a long call goes to a participant as a file, whole: a terminal would lose pieces of it", () => {
  const { short } = main("members/terminalInput"), dir = fs.mkdtempSync(path.join(tmp, "told-")), m = { id: "w1", kind: "codex", tab: { id: "t", home: dir }, worker: { dir } };
  assert.equal(short(m, "[Focus workflow] Call 3"), "[Focus workflow] Call 3");
  const text = `[Focus workflow] Call 4, "plan"\n${"| Строка таблицы | с текстом |\n".repeat(500)}конец`, typed = short(m, text), file = path.join(dir, "told", "told-w1-1.md"); // i18n-ignore: a text of the user
  assert.ok(typed.length < 1000 && typed.startsWith('[Focus workflow] Call 4, "plan"\n') && typed.includes(file));
  assert.equal(fs.readFileSync(file, "utf8"), `\ufeff${text}`);
  assert.ok(short(m, text).includes("told-w1-2.md"));
  // one that sees only what it was handed has a folder of its own, what lies in tmp there is nobody's work
  const home = path.join(dir, "apart"), alone = short({ ...m, worker: { dir, home } }, text);
  assert.ok(alone.includes(path.join(home, "tmp", "told-w1-1.md")));
  fs.rmSync(dir, { recursive: true, force: true });
});

/** The drawing of a scheme laid out with parts of plain sizes, so many side by side at most. on: points along each line, by its key. */
async function drawn(body, abreast = 2, high = () => 116) {
  const { lie } = await import("../out/window/flow/flowLayout.js"), { sceneOf } = await import("../out/window/flow/flowScene.js"), b = scheme(body);
  assert.deepEqual(errors(b), []);
  const sc = sceneOf(b.scheme, () => true, (ids) => ids.length <= abreast, new Set()), names = new Map(sc.tags.flatMap((t) => t.names.map((n) => [n.key, { w: 40 + 7 * n.parcel.length, h: 29 }])));
  const plan = lie(sc, { card: (id) => ({ w: sc.items.get(id).of > 1 ? 280 : 460, h: high(id) }), disc: (id) => ({ out: 34, r: Math.min(37, high(id) / 2 - 6), y: high(id) / 2 }), rise: () => 0, name: (key) => names.get(key), head: () => ({ w: 150, h: 50 }), side: true, far: 0.22, view: 1000 });
  const on = new Map(plan.strokes.map((x) => {
    const n = (x.run ?? x.d).match(/-?[\d.]+/g).map(Number), out = [];
    for (let i = 0; i + 7 < n.length; i += 6) for (let k = 0; k <= 40; k++) { const t = k / 40, u = 1 - t, at = (o) => u ** 3 * n[i + o] + 3 * u * u * t * n[i + 2 + o] + 3 * u * t * t * n[i + 4 + o] + t ** 3 * n[i + 6 + o]; out.push({ x: at(0), y: at(1) }); }
    return [x.line.key, out];
  }));
  return { sc, plan, on, names: [...plan.names].map(([key, p]) => ({ key, x: p.x - names.get(key).w / 2, y: p.y - 14.5, ...names.get(key), mid: p })), cards: [...plan.boxes].map(([id, c]) => ({ id, ...c })) };
}
const over = (a, b, by = 0) => a.x < b.x + b.w - by && b.x < a.x + a.w - by && a.y < b.y + b.h - by && b.y < a.y + a.h - by;
const nearest = (p, all) => Math.min(...all.map((q) => Math.hypot(p.x - q.x, p.y - q.y)));
/** Eight look at the same thing, each sends it back and each lets it pass. */
const EIGHT = `  const task = block.input("Task"), draft = block.parcel("Draft"), w = block.ai("claude", { name: "Author", prompt: "w" }).does("writes"), u = block.person.does("Decide");
  block.arrow(block.start, w, task);
  for (let i = 1; i <= 8; i++) {
    const c = block.ai("codex", { name: "Checker " + i, prompt: "c" }).does("checks " + i);
    block.arrow(w, c, draft); block.arrow(c, w, block.parcel("Faults " + i), { rounds: 3, then: u }); block.arrow(c, u, block.parcel("Fine " + i));
  }
  block.arrow(u, w, block.parcel("Mend")); block.arrow(u, block.end, block.parcel("Accepted"));`;
/** So many one after another, each sends it back to the first. */
const row = (n) => `  const w = block.ai("claude", { name: "Author", prompt: "w" }).does("makes"), u = block.person.does("Decide");
  block.arrow(block.start, w, block.input("Task"));
  let last = w, p = block.parcel("Made");
  for (let i = 1; i <= ${n}; i++) { const c = block.ai("codex", { name: "Checker " + i, prompt: "c" }).does("checks " + i); block.arrow(last, c, p); block.arrow(c, w, block.parcel("Faults " + i), { rounds: 2, then: u }); last = c; p = block.parcel("Fine " + i); }
  block.arrow(last, u, p); block.arrow(u, block.end, block.parcel("Accepted"));`;

test("ways back: all that comes back to one step is one road, roads beside each other or end to end have different numbers, whatever is folded", async () => {
  const { roadsOf } = await import("../out/window/flow/flowScene.js");
  const b = scheme(`  const steps = [1, 2, 3, 4, 5].map((i) => block.ai("codex", { name: "One " + i, prompt: "p" }).does("step " + i)), u = block.person.does("Decide");
  block.arrow(block.start, steps[0], block.input("Task"));
  steps.slice(1).forEach((x, i) => block.arrow(steps[i], x, block.parcel("On " + i)));
  block.arrow(steps[4], u, block.parcel("Last"));
  const back = (from, to, name) => block.arrow(from, to, block.parcel(name), from === u ? {} : { rounds: 2, then: u });
  back(steps[1], steps[0], "To one"); back(steps[2], steps[1], "To two"); back(steps[4], steps[3], "To four"); back(u, steps[1], "To two again"); back(u, steps[0], "To one again");
  block.arrow(u, block.end, block.parcel("Accepted"));`);
  assert.deepEqual(errors(b), []);
  const roads = roadsOf(b.scheme), of = (name) => roads.get(b.scheme.arrows.find((a) => a.parcel === name).id);
  assert.deepEqual(["To one", "To one again", "To two", "To two again", "To four", "Last"].map(of), [0, 0, 1, 1, 2, undefined]);
});

test("the drawing: no name covers a step or another name, no line goes through a step, what goes aside has its name on its own line, beside the step that gives", async () => {
  for (const [body, abreast] of [[EIGHT, 2], [EIGHT, 3], [EIGHT, 4], [row(7), 2], [row(2), 2], [STAGED, 2]]) {
    const { sc, on, names, cards } = await drawn(body, abreast);
    names.forEach((a, i) => { for (const b of names.slice(i + 1)) assert.ok(!over(a, b, 1), `${a.key} lies on ${b.key}`); for (const c of cards) assert.ok(!over(a, c, 1), `${a.key} lies on ${c.id}`); });
    for (const l of sc.lines) for (const c of cards) if (c.id !== l.from && c.id !== l.to) assert.ok(!on.get(l.key).some((p) => p.x > c.x + 2 && p.x < c.x + c.w - 2 && p.y > c.y + 2 && p.y < c.y + c.h - 2), `${l.key} goes through ${c.id}`);
    for (const t of sc.tags) {
      const l = sc.lines.find((x) => x.key === t.lines[0]);
      if (l.go === "down" || t.names.length > 1) continue;
      const { mid } = names.find((n) => n.key === t.names[0].key), from = cards.find((c) => c.id === l.from);
      assert.ok(nearest(mid, on.get(l.key)) < 8, `${t.key} is not on its line`);
      assert.ok(mid.y > from.y && mid.y < from.y + from.h + 40 * abreast, `${t.key} is not beside the step that gives`);
    }
  }
});

test("the drawing: a name stands on the ground of a stage or outside, never across its edge; a line that finds no free way stays near", async () => {
  const { plan, names } = await drawn(STAGED);
  assert.ok(plan.zones.size > 0);
  for (const [stage, z] of plan.zones) for (const n of names) for (const y of [z.y, z.y + z.h]) assert.ok(y <= n.y || y >= n.y + n.h, `${n.key} lies across the edge of ${stage}`);
  // three go back from a low card: between the names of two of them there is no way without touching one
  const three = await drawn(`  const make = block.ai("codex", { name: "Maker", prompt: "m" }).does("makes"), look = block.person.does("Look"), made = block.parcel("Made"), wrong = block.parcel("Wrong"), check = block.code.does("checks", { run: () => ({ parcel: wrong, text: "x" }) });
  block.arrow(block.start, look, block.input("Task")); block.arrow(look, make, block.parcel("Mend")); block.arrow(make, check, made);
  block.arrow(check, make, wrong, { rounds: 3, then: look }); block.arrow(check, look, block.parcel("Measured")); block.arrow(look, block.end, block.parcel("Accepted"));`, 2, (id) => (/checks/.test(id) ? 54 : 116));
  const least = Math.min(...[...three.on.values()].flat().map((p) => p.x)), card = Math.min(...three.cards.map((c) => c.x));
  assert.ok(card - least < 330, `a line goes ${Math.round(card - least)} aside`);
});

test("the drawing: two lines into one step turn about one middle; where many meet they share one way and one head", async () => {
  const two = await drawn(row(2)), [inner, outer] = two.sc.lines.filter((l) => l.go === "back").map((l) => two.on.get(l.key)), top = outer.filter((p) => p.y < Math.min(...outer.map((q) => q.y)) + 120), gap = top.map((p) => nearest(p, inner));
  assert.equal(two.sc.trunks.length, 0);
  assert.ok(Math.max(...gap.slice(0, -4)) - Math.min(...gap) < 3, "they stay side by side all along the bend");
  const many = await drawn(row(7)), tips = many.plan.strokes.filter((x) => x.line.go === "back").map((x) => `${x.tip.x} ${x.tip.y}`);
  assert.deepEqual([many.sc.trunks.length, tips.length, new Set(tips).size], [1, 7, 1]);
  const eight = await drawn(EIGHT), [first] = eight.sc.trunks.filter((t) => !t.end);
  assert.ok(first.lines.length > 1 && eight.sc.tags.filter((t) => t.lines.includes(first.lines[0].key)).length === 1, "what goes to many is named once");
});

test("the result: the work that was accepted, what else was made as it was last, the way to it", async () => {
  const { outcomeOf, expected, runTitle } = await import("../out/window/flow/flowOutcome.js");
  // a mere "Accept" speaks of the last work that came to the user, not of the words of those who judged it
  const s = scheme(STAGED).scheme, r = played(s, [["draws", "Pics"], ["looks", "Fit", [2]], ["weighs", "Able", []], ["draws", "Pics"], ["looks", "Fit", []], ["weighs", "Able", []], ["picks", "Chosen", [3]], ["models", "Model"], ["tries", "No"], ["reads", "Fine"],
    ["models", "Model"], ["tries", "Fine"], ["reads", "Fine"], ["turns", "Faults"], ["models", "Model"], ["tries", "Fine"], ["reads", "Fine"], ["turns", "Ok"]]);
  const o = outcomeOf(s, r);
  assert.equal(r.state, "done");
  assert.deepEqual(o.items.map((x) => [x.parcel, x.label, x.file?.name]), [["Model", "Model", undefined], ["Chosen", "Chosen №3", "c.png"]]);
  assert.equal(o.items[0].given.round, 3);
  assert.deepEqual(o.steps, [{ name: "Sketch", rounds: 2, picked: { nos: [3], of: 3 }, returned: 0 }, { name: "Model", rounds: 3, returned: 0 }, { name: "Edits", rounds: 1, returned: 1, said: "turns: Faults" }]);
  assert.deepEqual([o.words.map((x) => [x.q.who, x.given.parcel]), o.calls], [[["Cid", "Fine"], ["Bob", "Fine"]], 15]);
  assert.deepEqual(expected(s), ["Chosen"]);
  assert.equal(runTitle({ givens: [{ text: "\n  a kettle of an old inn, worn, with a crane in front and a strap under the lid\nmore" }] }), "a kettle of an old inn, worn, with a crane in front and a…");
  // a model rather than the later pictures of it, a copy of the same file once; or what the scheme says
  const MADE = `const task = block.input("Task", { text: true }), model = block.parcel("Model", { files: [1, 5] }), shots = block.parcel("Shots", { files: 2, kind: "image" }), notes = block.parcel("Notes", { text: true }), ok = block.parcel("Ok"), more = block.parcel("More", { text: true });
  const ann = block.ai("codex", { name: "Ann", prompt: "x" }), makes = ann.does("makes"), shoots = ann.does("shoots", { shows: [model] }), looks = block.person.does("looks", { shows: [model] });
  block.arrow(block.start, makes, task); block.arrow(makes, shoots, model); block.arrow(shoots, looks, shots); block.arrow(looks, makes, more); block.arrow(looks, block.end, ok);`;
  const run_ = (x) => { const y = begin(x, 1, { text: "t", files: [] }, 1), f = (name, kind, dir) => ({ name, kind, size: 5, path: path.join(tmp, dir, name) }), go = (parcel, files = []) => { const c = toAsk(x, y)[0]; c.state = "open"; give(x, y, c, { parcel, files, text: "w" }, 1); };
    go("Model", [f("skin.png", "image", "a"), f("hat.glb", "model", "a")]); go("Shots", [f("1.png", "image", "b"), f("skin.png", "image", "b")]); go("Ok"); return outcomeOf(x, y).items.map((i) => i.file?.name ?? i.parcel); };
  assert.deepEqual(run_(scheme(MADE).scheme), ["hat.glb", "skin.png", "1.png"]);
  assert.deepEqual(expected(scheme(MADE).scheme), ["Model", "Shots"]);
  assert.deepEqual(run_(scheme(`${MADE} block.result({ main: shots, also: [] });`).scheme), ["1.png", "skin.png"]);
  assert.match(errors(scheme(`${MADE} block.result({ main: ok });`))[0].text, /block\.result: \[Ok\] holds nothing/);
  // before the end the user's square is about the same: the model, not the pictures that woke it; or the parcel it names
  const { mainAt, lastWords, wordsOf } = await import("../out/window/flow/flowOutcome.js");
  const main = (src) => { const x = scheme(src).scheme, y = begin(x, 1, { text: "t", files: [] }, 1), go = (parcel, files = []) => { const c = toAsk(x, y)[0]; c.state = "open"; give(x, y, c, { parcel, files, text: "w" }, 1); };
    go("Model", [{ name: "hat.glb", kind: "model", size: 5, path: path.join(tmp, "a", "hat.glb") }]); go("Shots", [{ name: "1.png", kind: "image", size: 5, path: path.join(tmp, "b", "1.png") }]);
    const c = toAsk(x, y)[0], q = x.squares.find((z) => z.id === c.square); return mainAt(x, y, q, c)?.parcel; };
  assert.equal(main(MADE), "Model");
  assert.equal(main(MADE.replace('"looks", { shows: [model] }', '"looks", { shows: [model], main: shots }')), "Shots");
  assert.equal(lastWords(s, r, o.items[0].given).length, 2);
  // the last of one who checks may have no words: it is what they gave, not what they had said before that
  const said = lastWords(s, r)[0], mute = { ...said.given, no: 99, parcel: "Ok", text: " " };
  assert.deepEqual([lastWords(s, { ...r, givens: [...r.givens, mute] })[0].given.no, wordsOf(mute), wordsOf({ ...mute, text: "## **Good**" })], [99, "Ok", "Good"]);
  // a mere sign of one who checks: about the work that came to them, or that the word which came speaks of, not about what they are shown beside it, nor what is hidden
  const { judgedAt, sameAgain } = await import("../out/window/flow/flowOutcome.js");
  const KEY = `const task = block.input("Task", { text: true }), key = block.parcel("Key", { text: true, hidden: true }), poster = block.parcel("Poster", { files: 1 }), fine = block.parcel("Fine", { text: true }), no = block.parcel("No", { text: true }), ok = block.parcel("Ok");
  const ann = block.ai("codex", { name: "Ann", prompt: "x" }), bob = block.ai("claude", { name: "Bob", prompt: "x" }), cid = block.ai("claude", { name: "Cid", prompt: "x" });
  const plans = cid.does("plans"), draws = ann.does("draws"), first = bob.does("looks", { shows: [key] }), then = cid.does("weighs", { shows: [key] });
  block.arrow(block.start, plans, task); block.arrow(plans, draws, key); block.arrow(draws, first, poster); block.arrow(first, then, fine); block.arrow(first, draws, no, { rounds: 3, then: then }); block.arrow(then, draws, no, { rounds: 3, then: block.end }); block.arrow(then, block.end, ok);`;
  const x = scheme(KEY).scheme, y = begin(x, 1, { text: "t", files: [] }, 1), put = (no) => [{ name: `${no}.png`, kind: "image", size: 5, print: "same", path: path.join(tmp, "k", `${no}.png`) }];
  const go = (parcel, files = [], text = "w") => { const c = toAsk(x, y)[0]; c.state = "open"; give(x, y, c, { parcel, files, text }, 1); return judgedAt(x, y, c)?.parcel; };
  go("Key"); go("Poster", put(1));
  assert.equal(go("No"), "Poster"); go("Poster", put(2));
  assert.deepEqual([go("Fine"), go("Ok", [], "")], ["Poster", "Poster"]);
  assert.deepEqual(y.givens.filter((g) => g.parcel === "Poster").map((g) => sameAgain(y, g)), [false, true]);
  assert.match(errors(scheme(MADE.replace('"looks", { shows: [model] }', '"looks", { main: "Shots" }')))[0].text, /does, main: a parcel is needed/);
  assert.match(errors(scheme(`${MADE} block.result({ main: "Model" });`))[0].text, /block\.result, main: a parcel is needed/);
});

test("the help and the types name every option a scheme may use", () => {
  const code = fs.readFileSync(path.join(__dirname, "..", "src", "main", "flow", "build.ts"), "utf8"), names = [...code.matchAll(/options\(\w+, \[([^\]]+)\]/g)].flatMap((m) => m[1].match(/\w+/g));
  for (const f of ["WORKFLOW.md", "focus-workflow.d.ts"]) {
    const text = fs.readFileSync(path.join(places.readyRoot(), f), "utf8");
    assert.deepEqual(names.filter((n) => !new RegExp(`\\b${n}\\??:|\\b${n}\\b`).test(text)), [], f);
  }
});

test("a scheme's own code reads the tab's folder and nothing more: no network, no programs, no writing", async () => {
  withScheme();
  const { home } = addTab("t2", [["m1", "claude", "John"]]), file = path.join(home, "Closed.ts");
  fs.writeFileSync(path.join(home, "brand.txt"), "green");
  fs.writeFileSync(file, `export default (flow) => {
  const fs = require("fs"), block = flow.block("Closed"), a = block.input("A"), b = block.parcel("B");
  const x = block.ai("claude", { name: "X", prompt: "x" }).does("x");
  block.arrow(block.start, x, a); block.arrow(x, block.end, b);
  const tried = (f) => { try { f(); return "open"; } catch { return "closed"; } };
  x.onCall(async () => [fs.readFileSync("brand.txt", "utf8"), tried(() => fs.readFileSync(${JSON.stringify(__filename)})), tried(() => fs.writeFileSync("new.txt", "x")),
    tried(() => fetch("http://127.0.0.1:9")), tried(() => globalThis.process.getBuiltinModule("net")), tried(() => console.log.constructor("return process")().getBuiltinModule("net"))].join(" "));
};`);
  const s = await openScheme(home, file);
  try {
    assert.deepEqual(s.faults, []);
    const r = begin(s.scheme, 1, { text: "t", files: [] });
    assert.deepEqual(await s.code("call", r, r.calls[0]), { value: "green closed closed closed closed closed", op: "answer", id: 1 });
  } finally { s.end(); }
});

const says = (t, x) => main("flow/flowCalls").flowCall(t.id, { action: "workflow_tell", agent: "m1", helper: true, ...x });
const byUser = (t, text) => tabState(t.id).msgs.push({ n: (tabState(t.id).msgs.at(-1)?.n ?? 0) + 1, from: "user", text, at: Date.now() });

test("a word to several runs at once: those at work are typed it, what was made without knowing it is not taken once, the others get it with their call; it outlives Focus", async () => {
  const t = writing("tell1"), a = await run.startRun(t, "Notes", "m1", { text: "a note", files: [] }, undefined, { title: "One" }), b = await run.startRun(t, "Notes", "m1", { text: "a note", files: [] }, undefined, { title: "Two" }), of = (n) => t.workers.find((m) => m.name === n);
  await turn();
  await given(t.id, of("Ann-2"), 201, { parcel: "Note", text: "first" });
  for (const m of t.workers) m.sentAt = Date.now() + 1000; // the calls are typed in
  byUser(t, "Hm.  No rhymes,\nplease! And a cat.");
  assert.match(await says(t, { text: "take care" , runs: [7] }), /Nobody was told anything\. Not at work: run 7\. There are 1 \("One"\), 2 \("Two"\)/);
  assert.match(await says(t, { quote: "Rhymes are fine" }), /the user has not written that/);
  assert.match(await says(t, {}), /Nothing is said/);
  const pic = path.join(t.home, "cat.png");
  fs.writeFileSync(pic, "cat");
  // the participant gives at the very moment at which the word, with a picture, is on its way
  const told_ = says(t, { quote: "No rhymes, please!", text: "in both", files: [pic] }), early = given(t.id, of("Ann-1"), 101, { parcel: "Note", text: "it rhymes" });
  assert.match(await early, /^Not taken yet\.\nThis was said while you were at it, it holds for your work:\n  #1, THE USER, passed on by Claude John, who leads the run, to all: "No rhymes, please!" - in both\n  files with it:\n  1\. .*chat.cat\.png/);
  assert.match(await told_, /^Run 1 \("One"\): it is #1 there\.[\s\S]*\nRun 2 \("Two"\): it is #1 there\. All the others/);
  assert.equal(a.r.calls[0].basis.Ann, 1);
  assert.match(await says(t, { runs: [1], text: "short lines" }), /At work now, told at once: Ann-1\./);
  const typed = of("Ann-1").worker.talk.take();
  assert.match(typed.text, /^\[Focus workflow\] About call 101: this was said while you are at it\. It holds for this call:\n  #2, Claude John, who leads the run \(not the user's own words\), to all: short lines\nGo on/);
  typed.over(true);
  assert.equal(of("Ann-1").worker.talk.due(), false);
  of("Ann-1").session = "talk-1";
  run.flowClosed(t.id, true);
  await reopened(t);
  const [l] = run.flowNow(t.id).lives;
  assert.match(told[0][1], /Call 101 is still open[\s\S]*THE CASE\.[\s\S]*#1, THE USER, passed on by Claude John[\s\S]*#2, Claude John[\s\S]*THE CALL:\n\[Task\]/);
  assert.match(fs.readFileSync(path.join(l.dir, "case-101.md"), "utf8"), /#1, THE USER, passed on by Claude John[\s\S]*No rhymes/);
  assert.deepEqual([(await given(t.id, t.workers[0], 101, { parcel: "Note", text: "no more" })).slice(0, 5), l.r.givens.at(-1).basis, kept(l).run.givens.at(-1).text], ["Taken", 2, "no more"]);
  assert.match(await stateNow(t), /\n#?.*#1, THE USER, passed on by Claude John/);
  // the other one hears it when it is called
  told.length = 0;
  assert.equal(await run.giveByPerson(t.id, 202, { parcel: "More", text: "longer" }), "");
  await turn();
  assert.match(told.at(-1)[1], /Call 203[\s\S]*#1, THE USER, passed on by Claude John[\s\S]*No rhymes[\s\S]*#2, THE USER, at "reads": \(it lies in this call\) longer/);
  assert.ok(a && b);
});

test("what cannot be written down is not gone on with: the next one is called once it is", async () => {
  const t = writing("disk1"), l = await run.startRun(t, "Notes", "m1", { text: "x", files: [] }), safe = main("core/safeFile"), write = safe.writeSafe;
  await turn();
  await given(t.id, t.workers[0], 101, { parcel: "Note", text: "first" });
  told.length = 0;
  let given_, over = false;
  const full = (f, text) => { if (f.endsWith("run.json")) throw new Error("the disk is full"); return write(f, text); };
  safe.writeSafe = full;
  try {
    given_ = run.giveByPerson(t.id, 102, { parcel: "More", text: "longer" });
    given_.then(() => { over = true; });
    await turn();
    run.flowLimits(); // it is looked at again
    assert.deepEqual([run.flowShot(t.id).run.calls.at(-1).id, run.flowShot(t.id).run.calls.at(-1).state, run.flowShot(t.id).copies[0].waits.map((w) => w.call)], [102, "open", [102]]); // their question stands as it did
    assert.deepEqual([over, run.keepRuns(t.id)], [false, ["x"]]); // the user's words stay where they were written; an export would hold the old question
    assert.deepEqual([told.length, l.unsaved, l.r.calls.at(-1).state], [0, true, "waiting"]);
  } finally { safe.writeSafe = write; }
  run.flowLimits();
  await turn();
  assert.deepEqual([told.length, l.unsaved, l.r.calls.at(-1).state, kept(l).run.givens.length], [1, undefined, "open", 3]);
  assert.equal(await given_, "");
  assert.equal(run.flowShot(t.id).run.calls.at(-1).id, 103);
  // words in a chat too
  let there = false;
  safe.writeSafe = full;
  const word = run.sayByPerson(t.id, 1, l.r.calls.at(-1).square, 103, "shorter").then((why) => { there = true; return why; });
  await turn();
  assert.equal(there, false);
  safe.writeSafe = write;
  run.flowLimits();
  assert.equal(await word, "");
  // the last of all: the run stays on view, no other scheme takes its place, and closing the tab asks until it is written
  assert.match(await given(t.id, t.workers[0], 103, { parcel: "Note", text: "second" }), /^Not taken yet/); // it could not know of these words
  await given(t.id, t.workers[0], 103, { parcel: "Note", text: "second" });
  fs.writeFileSync(path.join(places.tabRoot(t.home), "Other.ts"), fs.readFileSync(path.join(places.tabRoot(t.home), "Notes.ts"), "utf8"));
  let asked = 0;
  safe.writeSafe = full;
  try {
    given_ = run.giveByPerson(t.id, 104, { parcel: "Ok" });
    await turn();
    run.flowClose(t.id, 1);
    assert.match(run.closeRuns(t.id, [1]), /^Still on view: run 1, "x": what was given last is not written to the disk yet/);
    assert.match(await run.startRun(t, "Other", "m1", { text: "y", files: [] }), /^Not started: what was given last in "Notes", run 1, is not written/);
    assert.deepEqual([l.r.state, run.flowNow(t.id).lives.length, kept(l).run.state], ["done", 1, "running"]);
    run.flowClosed(t.id, false, (title) => { assert.equal(title, "x"); if (++asked === 2) safe.writeSafe = write; return true; });
  } finally { safe.writeSafe = write; }
  assert.deepEqual([asked, kept(l).run.state, kept(l).run.givens.at(-1).parcel, await given_], [2, "done", "Ok", ""]);
});

test("a gate and those who judge blind, in a run: a fact goes back to its author, a word closes it only when it is the user's and to that very remark; one who cannot work is left out", async () => {
  const t = addTab("gate1", [["m1", "claude", "John"]]), results = [["old date"], ["old date"], ["old date"]];
  fs.mkdirSync(places.tabRoot(t.home), { recursive: true });
  global.gateResults = results;
  fs.writeFileSync(path.join(places.tabRoot(t.home), "Code.ts"), `export default (flow) => {
  const block = flow.block("Code"), task = block.input("Task", { text: true }), patch = block.parcel("Patch", { text: true }), red = block.parcel("Red", { text: true }), ran = block.parcel("Ran", { text: true }), remarks = block.parcel("Remarks", { text: true }), good = block.parcel("Good", { text: true }), ok = block.parcel("Ok");
  const ann = block.ai("codex", { name: "Ann", prompt: "a" }), bob = block.ai("claude", { name: "Bob", prompt: "b" }), cid = block.ai("gemini", { name: "Cid", prompt: "c" });
  const writes = ann.does("writes"), judges = block.team([bob, cid], { messages: 4 }).does("judge", { shows: [patch] }), reads = block.person.does("reads");
  const tests = block.code.does("tests", { run: () => { const names = globalThis.gateResults.shift(); return { parcel: ran, text: names.join(), points: names.map((n) => ({ what: n + " fails", check: "tests", key: n, cause: "Expected 2, got 3", hard: true })), checked: [{ check: "tests" }] }; } });
  block.arrow(block.start, writes, task); block.arrow(writes, tests, patch); block.arrow(tests, writes, red, { rounds: 3, then: judges }); block.arrow(tests, judges, ran);
  block.arrow(judges, writes, remarks, { rounds: 3, then: reads }); block.arrow(judges, reads, good); block.arrow(reads, block.end, ok);
};`);
  const l = await run.startRun(t, "Code", "m1", { text: "mend it", files: [] }), of = (n) => t.workers.find((m) => m.worker.as === n), call = () => l.r.calls.at(-1), at = (what) => l.s.squares.find((q) => q.what === what);
  for (const p of l.s.parcels) if (["Red", "Ran", "Remarks"].includes(p.name)) p.content.review = "Patch";
  at("tests").gate = { back: "Red", on: "Ran" }; at("judge").blind = true;
  await turn();
  assert.match(await given(t.id, of("Ann"), 101, { parcel: "Patch", text: "v1", points: [{ what: "fine" }] }), /^Not taken\. A new remark comes from one who looks/);
  assert.match(await given(t.id, of("Ann"), 101, { parcel: "Patch", text: "v1" }), /^Taken/);
  await until(() => call().id === 103 && call().state === "open");
  assert.match(told.at(-1)[1], /Call 103: writes[\s\S]*Open remarks:\n  1\. Focus: old date fails \[a fact[\s\S]*THE CALL:\n\[Red\]/);
  assert.match(await given(t.id, of("Ann"), 103, { parcel: "Patch", text: "v2", points: [{ id: 1, state: "disputed", why: "the test is out of date" }] }), /^Taken/);
  await until(() => call().id === 105 && call().state === "open");
  await turn();
  const say = (n, text, agree = false) => run.sayByWorker(t.id, of(n).id, 105, text, agree);
  assert.match(told.at(-1)[1], /Before that each of you looks alone/);
  for (const m of t.workers) m.sentAt = Date.now() + 1000;
  assert.match(await given(t.id, of("Bob"), 105, { parcel: "Good", text: "x" }), /first says what it sees itself[\s\S]*Say first what you see yourself/);
  assert.match(say("Bob", "the date is right"), /What you said is written down\. The others' words come here by themselves once all have spoken \(not yet: Cid\)/);
  assert.equal(say("Cid", ""), "Nothing has been written in it yet.");
  // Focus is closed in between: the one who has spoken waits on, the other one speaks first
  for (const m of t.workers) m.session = `talk-${m.name}`;
  run.flowClosed(t.id, true);
  await reopened(t);
  const now = run.flowNow(t.id).lives[0], text = (n) => told.find((x) => x[0] === `${n}-1`)[1];
  for (const p of now.s.parcels) if (["Red", "Ran", "Remarks"].includes(p.name)) assert.equal(p.content.review, "Patch");
  assert.match(text("Bob"), /^\[Focus workflow\] Call 105 is still open\. What you said is written down/);
  assert.match(text("Cid"), /Call 105[\s\S]*THE CASE\./);
  // it cannot work: the one who leads decides to go on without it, what Bob said is open now
  const answer = (x) => main("flow/flowCalls").flowCall(t.id, { action: "workflow_answer", agent: "m1", helper: true, call: 105, ...x });
  assert.match(await answer({ without: ["Dan"] }), /some of Bob, Cid/);
  told.length = 0;
  assert.match(await answer({ without: ["Cid"] }), /goes on without Cid: Bob\./);
  assert.match(told[0][1], /Cid cannot take part, go on without them; Bob hands over/);
  assert.match(await given(t.id, of("Bob"), 105, { parcel: "Good", text: "x", points: [{ id: 1, state: "nofault", why: "x" }] }), /Remark 1 is a fact that a check found/);
  byUser(t, "The old dates are gone, let that test fail.");
  assert.match(await says(t, { text: "let it fail", allow: [1] }), /allow goes with quote/);
  assert.match(await says(t, { quote: "let that test fail", allow: [1, 7] }), /Nobody was told anything: run 1 has no remark 7/);
  assert.match(await says(t, { quote: "let that test fail", allow: [1] }), /it is #1 there/);
  assert.match(tabState(t.id).msgs.at(-1).text, /By your words "let that test fail" this is left as is \([^)]*\): 1\. old date fails/); // the user sees what was made of their words
  assert.match(await given(t.id, of("Bob"), 105, { parcel: "Good", text: "x" }), /^Not taken yet[\s\S]*#1, THE USER, passed on by Claude John/);
  assert.match(await given(t.id, of("Bob"), 105, { parcel: "Good", text: "x" }), /^Taken/);
  assert.match(await stateNow(t), /Let be by the user:\n  1\. \[Patch\] version 2, Focus: old date fails - by #1: "let that test fail"/);
  delete global.gateResults;
});

/** What a test puts in place of a function of a module, for as long as it needs it. */
async function instead(where, name, by, job) { const m = main(where), was = m[name]; m[name] = by(was); try { return await job(); } finally { m[name] = was; } }

test("a team and words that come at a bad moment: a second try of one parcel, an objection while it is being checked, an agreement given before the word was read, two words of which the first is slow", async () => {
  const t = addTab("moment", [["m1", "claude", "John"]]);
  fs.mkdirSync(places.tabRoot(t.home), { recursive: true });
  const gate = {}; global.checking = () => new Promise((go) => { gate.go = go; });
  fs.writeFileSync(path.join(places.tabRoot(t.home), "Pair.ts"), `export default (flow) => {
  const block = flow.block("Pair"), task = block.input("Task", { text: true }), note = block.parcel("Note", { text: true }), ok = block.parcel("Ok");
  const pair = block.team([block.ai("claude", { name: "Ann", prompt: "a" }), block.ai("codex", { name: "Bob", prompt: "b" })], { messages: 9 }).does("write"), reads = block.person.does("reads");
  pair.onGive(() => globalThis.checking());
  block.arrow(block.start, pair, task); block.arrow(pair, reads, note); block.arrow(reads, block.end, ok);
};`);
  const l = await run.startRun(t, "Pair", "m1", { text: "a note", files: [] }), of = (n) => t.workers.find((m) => m.worker.as === n), say = (n, text, agree = false) => run.sayByWorker(t.id, of(n).id, 101, text, agree), note = (text) => given(t.id, of("Ann"), 101, { parcel: "Note", text });
  await turn();
  for (const m of t.workers) m.sentAt = Date.now() + 1000;
  // Bob objects while what he agreed to is being checked: it is not taken over his head
  say("Bob", "fine", true);
  const first = note("x");
  await until(() => gate.go);
  assert.equal(await note("y"), "What was given in this call is being checked right now: wait for that answer."); // (and it hears nothing the first one does not know)
  say("Bob", "wait, no");
  of("Ann").worker.talk.take().over(true);
  gate.go();
  assert.match(await first, /^Not taken yet\. Bob has not agreed/);
  // the user's word is there, it has not come to Bob yet: what he agrees to was made without it
  byUser(t, "In verse, please.");
  await says(t, { quote: "In verse, please." });
  assert.match(say("Bob", "fine", true), /^Not said yet: what you agree to was made without this\.\nThis was said while you were at it, it holds for your work:\n  #1, [^\n]*In verse[\s\S]*still stand behind it/);
  assert.match(await note("x"), /^Not taken yet\.\nThis was said while/);
  assert.match(await note("x"), /Bob has not agreed/);
  assert.match(say("Bob", "in verse it is fine", true), /^Said/);
  // the second word has no picture and would be there first
  let slow;
  await instead("flow/files", "keepAlong", (was) => async (...x) => { if (x[1].length) await new Promise((go) => { slow = go; }); return was(...x); }, async () => {
    const pic = path.join(t.home, "blue.png"); fs.writeFileSync(pic, "blue");
    byUser(t, "Blue. No, red.");
    const blue = says(t, { quote: "Blue.", files: [pic] }), red = says(t, { quote: "No, red." });
    await until(() => slow); slow();
    assert.match(await blue, /it is #2 there/); assert.match(await red, /it is #3 there/);
  });
  // what was said in the chat of another square is named apart from what holds for this one
  await run.sayByPerson(t.id, 1, l.s.squares[0].id, 101, "short");
  assert.match(await note("x"), /^Not taken yet\.\nThis was written in the chat[\s\S]*short[\s\S]*it holds for your work:\n  #2[\s\S]*#3/);
  delete global.checking;
});

test("little memory is left: what goes alone goes, one more beside it waits and says why, and begins by itself", async () => {
  let free = 1.2 * 1024 ** 3;
  await instead("core/memory", "freeMemory", () => () => free, async () => {
    const t = writing("mem"), start = (title) => run.startRun(t, "Notes", "m1", { text: title, files: [] }, undefined, { title }), one = await start("One"), two = await start("Two");
    await turn();
    assert.deepEqual([one.r.calls[0].state, two.r.calls[0].state, two.r.calls[0].place.kind, two.r.calls[0].place.free], ["open", "waiting", "memory", free]);
    assert.match(await main("flow/flowCalls").flowCall("mem", { action: "workflow_state", agent: "m1", run: 2 }), /waits for memory: 1\.2 GB are free, 2 are needed/);
    assert.equal(run.flowShot("mem").copies[1].place, "memory");
    run.flowLimits();
    assert.equal(two.r.calls[0].state, "waiting");
    assert.match(await given("mem", t.workers.find((m) => m.name === "Ann-1"), 101, { parcel: "Note", text: "1" }), /^Taken/); // nobody is at work any more: it is the only way on
    await turn();
    run.flowLimits();
    await turn();
    assert.deepEqual([two.r.calls[0].state, two.r.calls[0].place], ["open", undefined]);
    // memory enough: side by side as ever
    const three = await start("Three");
    assert.equal(three.r.calls[0].place.kind, "memory");
    free = 3 * 1024 ** 3;
    run.flowLimits();
    await turn();
    assert.equal(three.r.calls[0].state, "open");
    for (const no of [1, 2, 3]) run.stopRun("mem", undefined, no);
  });
});

test("a participant at its limit goes through the three steps of the chat's AIs: told to finish, stopped, switched off", async () => {
  const { limits } = main("members/limits"), { aiKey } = main("members/subscriptions"), t = writing("lim"), l = await run.startRun(t, "Notes", "m1", { text: "x", files: [] }), typed = [];
  await turn();
  const ann = t.workers[0], at = (pct) => { limits[aiKey(ann)] = { five: { pct, resets: Date.now() / 1000 + 3600 } }; run.flowLimits(); };
  ann.pty = { write: (d) => typed.push(d), kill() {} };
  Object.assign(ann, { state: "busy", sentAt: Date.now() });
  try {
    at(80);
    assert.deepEqual(typed, []);
    at(86); at(87);
    assert.equal(typed.length, 1); // once
    assert.match(typed[0], /5-hour usage limit is at 86%\. Bring call 101 to its end[^]*Begin nothing new/);
    assert.equal(l.r.calls[0].trouble, undefined);
    at(96);
    assert.deepEqual([typed.at(-1), l.r.calls[0].trouble.k, !!ann.pty], ["\x1b", "limit", true]);
    ann.worker.stopped -= 9_000; at(97);
    assert.equal(!!ann.pty, true); // not at the end yet: it may still hear the stop
    at(99);
    assert.equal(ann.pty, undefined); // works on at the very end: its program is closed
    ann.state = "idle";
    limits[aiKey(ann)] = { five: { pct: 1, resets: Date.now() / 1000 + 18_000 } };
    told.length = 0;
    run.flowLimits();
    assert.match(told.at(-1)[1], /Your usage limit renewed[^]*The call once more:\n\n\[Focus workflow\] Call 101/); // it was switched off, and has no conversation to go on with
  } finally { delete limits[aiKey(ann)]; run.stopRun("lim"); }
});

test("the time for an answer: anew after the computer slept; what is not taken then is said once and waits for the user", async () => {
  const t = addTab("late1", [["m1", "claude", "John"]]), now = Date.now, chat = () => tabState("late1").msgs.map((m) => m.text).filter((x) => /for as long as it waits/.test(x));
  fs.mkdirSync(places.tabRoot(t.home), { recursive: true });
  fs.writeFileSync(path.join(places.tabRoot(t.home), "Late.ts"), `export default (flow) => {
  const block = flow.block("Late"), task = block.input("Task", { text: true }), late = block.parcel("Late");
  const reads = block.person.does("reads", { wait: "30m", then: late });
  block.arrow(block.start, reads, task); block.arrow(reads, block.end, late);
};`);
  const l = await run.startRun(t, "Late", "m1", { text: "x", files: [] }), c = l.r.calls[0];
  try {
    main("core/asleep").lookAtClock();
    Date.now = () => now() + 8 * 3600_000;
    run.flowLimits();
    assert.deepEqual([c.state, c.term.from > now() + 7 * 3600_000, chat()], ["open", true, []]);
    l.s.squares[0].checks = true;
    l.scheme.code = async () => ({ value: "not today" });
    c.term.from -= 31 * 60_000;
    for (let i = 0; i < 3; i++) { run.flowLimits(); await turn(); }
    assert.deepEqual([c.state, c.term.no, chat().length], ["open", "not today", 1]);
    assert.match(chat()[0], /\[Late\] could not go on by itself: not today/);
    l.s.squares[0].checks = undefined;
    // Focus was closed: the time begins anew then too
    c.term = { from: Date.now() - 29 * 60_000 };
    run.flowClosed("late1", true);
    Date.now = () => now() + 12 * 3600_000;
    await reopened(t);
    const [again] = run.flowNow("late1").lives, c2 = again.r.calls[0];
    run.flowLimits();
    assert.deepEqual([c2.state, c2.term.from > now() + 11 * 3600_000], ["open", true]);
    // the user has begun to answer: the time stands, over a restart too; what they had is taken back: it begins anew, and decides at last
    const wait = (c, min) => { c.term.from -= min * 60_000; }; // (a leap of the clock would be a computer that slept)
    run.answerBegun("late1", c2.id, true);
    wait(c2, 40);
    run.flowLimits();
    await turn();
    assert.deepEqual([c2.state, c2.term.held], ["open", true]);
    run.flowClosed("late1", true);
    await reopened(t);
    const [last] = run.flowNow("late1").lives, c3 = last.r.calls[0];
    wait(c3, 40);
    run.flowLimits();
    await turn();
    assert.deepEqual([c3.state, c3.term.held], ["open", true]);
    run.answerBegun("late1", c3.id, false);
    wait(c3, 29);
    run.flowLimits();
    await turn();
    assert.deepEqual([c3.state, c3.term.held], ["open", undefined]);
    wait(c3, 2);
    run.flowLimits();
    for (let i = 0; i < 50 && last.r.state !== "done"; i++) await turn();
    assert.deepEqual([last.r.state, last.r.givens.at(-1).parcel, last.r.givens.at(-1).term], ["done", "Late", true]);
    assert.match(chat().at(-1), /the time is over, \[Late\] is chosen/);
    const { outcomeOf } = await import("../out/window/flow/flowOutcome.js");
    assert.equal(outcomeOf(last.s, last.r).steps[0].term, true);
  } finally { Date.now = now; }
});

test("a remark beside an empty decision is not the work: of a thing the model goes on, not a file with \"ok\"", () => {
  const { gathered, openEach, feed } = main("flow/each"), { scheme: s, faults } = scheme(`  const list = block.input("List", { text: true }), made = block.parcel("Made", { files: 1 }), redo = block.parcel("Redo", { text: true }), ok = block.parcel("Ok");
  const all = block.each("Things", { of: list }, (one) => { const w = one.ai("claude", { name: "Ann", prompt: "a" }).does("makes"), u = one.person.does("looks"); one.arrow(one.start, w, one.item); one.arrow(w, u, made); one.arrow(u, w, redo, { button: "Redo" }); one.arrow(u, one.end, ok, { button: "Take" }); });
  block.arrow(block.start, all, list); block.arrow(all, block.end, all.all);`);
  assert.deepEqual(faults, []);
  const r = begin(s, 1, { text: "Cap", files: [] }, 1), call = toAsk(s, r)[0], inner = s.squares[0].each.scheme, model = { name: "cap.glb", path: "cap.glb", kind: "model", size: 1 };
  openEach(s, r, call);
  feed(s, r, call, 1);
  const its = call.subs[0].run, next = (gift) => { const c = toAsk(inner, its)[0]; c.state = "open"; give(inner, its, c, gift); };
  next({ parcel: "Made", files: [model] });
  next({ parcel: "Ok", text: "ok" });
  const out = gathered(s, r, call, () => { throw new Error("no file of words"); }, 1);
  assert.deepEqual([out.files.map((f) => f.name), out.parts[0].text], [["cap.glb"], ""]);
  assert.deepEqual([out.parts[0].note, out.text], ["[Ok]: ok", "Cap: [Ok]: ok"]);
  // of a work of words alone the file holds the work, to the letter
  const r2 = begin(s, 2, { text: "Cap", files: [] }, 1), call2 = toAsk(s, r2)[0], files = [];
  openEach(s, r2, call2);
  feed(s, r2, call2, 1);
  inner.parcels.find((p) => p.name === "Made").content = { text: true };
  for (const gift of [{ parcel: "Made", text: "{\"a\":1}" }, { parcel: "Ok", text: "ok" }]) { const c = toAsk(inner, call2.subs[0].run)[0]; c.state = "open"; give(inner, call2.subs[0].run, c, gift); }
  gathered(s, r2, call2, (key, text) => { files.push(text); return model; }, 1);
  assert.deepEqual(files, ["{\"a\":1}"]);
});

test("enough: a team goes on by itself without one who is at the limit for long, the parcel says who was missing; tells: the one who leads is woken when the user's square opens", async () => {
  const t = addTab("enough1", [["m1", "claude", "John"]]), limit = (s) => instead("members/autopause", "overSoft", () => (m) => (m.worker?.as === "Bob" ? [{ kind: "week", pct: 99, resets: Date.now() / 1000 + s }] : []), () => (async () => {
    const l = await run.startRun(t, "Judges", "m1", { text: "x", files: [] }), n = l.r.no, of = (x) => t.workers.findLast((m) => m.worker.as === x);
    await turn();
    await given(t.id, of("Ann"), l.r.calls[0].id, { parcel: "Text", text: "v1" });
    await turn();
    return { l, n, of };
  })());
  fs.mkdirSync(places.tabRoot(t.home), { recursive: true });
  fs.writeFileSync(path.join(places.tabRoot(t.home), "Judges.ts"), `export default (flow) => {
  const block = flow.block("Judges"), task = block.input("Task", { text: true }), text = block.parcel("Text", { text: true }), told = block.parcel("Told", { text: true }), ok = block.parcel("Ok");
  const writes = block.ai("codex", { name: "Ann", prompt: "a" }).does("writes"), judge = block.team([block.ai("claude", { name: "Bob", prompt: "b" }), block.ai("gemini", { name: "Cid", prompt: "c" })], { enough: 1 }).does("judge"), reads = block.person.does("reads", { tells: true });
  block.arrow(block.start, writes, task); block.arrow(writes, judge, text); block.arrow(judge, reads, told); block.arrow(reads, block.end, ok);
};`);
  const short = await limit(300); // it is back in five minutes: that is waited for
  assert.deepEqual([short.l.r.calls.at(-1).state, short.l.r.calls.at(-1).trouble?.k, short.l.r.calls.at(-1).without], ["waiting", "limit", undefined]);
  run.stopRun(t.id, "m1");
  const { l, of } = await limit(9000), c = l.r.calls.at(-1);
  assert.deepEqual([c.state, c.trouble, c.without], ["open", undefined, ["Bob"]]);
  assert.match(await given(t.id, of("Cid"), c.id, { parcel: "Told", text: "fine" }), /^Taken/);
  await turn();
  assert.deepEqual(l.r.givens.at(-1).absent, ["Bob-1"]);
  assert.ok(main("chat/chatState").tabState(t.id).msgs.some((m) => /reads/.test(m.text) && m.to?.includes("m1") && !m.quiet));
  run.stopRun(t.id, "m1");
});

test("of a team that speaks blind first each has one word, and it says something; one at its limit before the call began is left out", async () => {
  const t = addTab("blind1", [["m1", "claude", "John"]]);
  fs.mkdirSync(places.tabRoot(t.home), { recursive: true });
  fs.writeFileSync(path.join(places.tabRoot(t.home), "Judges.ts"), `export default (flow) => {
  const block = flow.block("Judges"), task = block.input("Task", { text: true }), text = block.parcel("Text", { text: true }), faults = block.review("Faults", { of: text }), ok = block.parcel("Ok");
  const writes = block.ai("codex", { name: "Ann", prompt: "a" }).does("writes"), judge = block.team([block.ai("claude", { name: "Bob", prompt: "b" }), block.ai("gemini", { name: "Cid", prompt: "c" }), block.ai("claude", { name: "Dan", prompt: "d" })], { messages: 3 }).does("judge"), reads = block.person.does("reads");
  block.arrow(block.start, writes, task); block.arrow(writes, judge, text); block.arrow(judge, reads, faults); block.arrow(reads, block.end, ok);
};`);
  const l = await run.startRun(t, "Judges", "m1", { text: "x", files: [] }), of = (n) => t.workers.find((m) => m.worker.as === n), say = (n, text, agree = false) => run.sayByWorker(t.id, of(n).id, 102, text, agree);
  const without = (...names) => main("flow/flowCalls").flowCall(t.id, { action: "workflow_answer", agent: "m1", helper: true, call: 102, without: names });
  await turn();
  await instead("members/autopause", "overSoft", () => (m) => (m.worker?.as === "Bob" ? [{ kind: "week", pct: 99, resets: Date.now() / 1000 + 9000 }] : []), async () => {
    await given(t.id, of("Ann"), 101, { parcel: "Text", text: "v1" });
    await turn();
    assert.deepEqual([l.r.calls.at(-1).state, l.r.calls.at(-1).trouble.k], ["waiting", "limit"]);
    told.length = 0;
    assert.match(await without("Bob"), /goes on without Bob: Cid, Dan\./);
    await turn();
    assert.deepEqual([told.map((x) => x[0]), l.r.calls.at(-1).state], [["Cid-1", "Dan-1"], "open"]);
  });
  for (const m of t.workers) m.sentAt = Date.now() + 1000;
  assert.match(say("Cid", "", true), /^Not said: it is empty\. [\s\S]*Say first what you see yourself/);
  assert.match(say("Cid", "the end is weak"), /What you said is written down/);
  for (let i = 0; i < 3; i++) assert.match(say("Cid", `more ${i}`), /^Not said: your first word is there already[\s\S]*not yet: Dan/);
  assert.match(say("Dan", "a comma is missing"), /All have spoken now/); // the first words take nothing from what may be said
  // now the one who was to give goes: the other gets with that what was said, and that the files are its own to write
  told.length = 0;
  assert.match(await without("Cid"), /goes on without Cid: Dan\./);
  assert.match(told[0][1], /Dan hands over the result now, and writes its files: look first at what Cid left[\s\S]*What was said in the chat of the call:\n  Cid: the end is weak/);
  assert.match(say("Dan", "and the end, yes"), /Messages left in this call: 2/);
  assert.match(await given(t.id, of("Dan"), 102, { parcel: "Faults", text: "x", points: [{ what: "the end" }] }), /^Taken/);
});

test("the last thing of a \"for each\" and the disk: a word that is written meanwhile, a file that cannot be, a run that ended unwritten - what follows is not lost", async () => {
  const t = addTab("disk2", [["m1", "claude", "John"]]);
  fs.mkdirSync(places.tabRoot(t.home), { recursive: true });
  fs.writeFileSync(path.join(places.tabRoot(t.home), "Book.ts"), `export default (flow) => {
  const block = flow.block("Book"), task = block.input("Task", { text: true }), text = block.parcel("Text", { text: true });
  const all = block.each("Chapters", { of: task }, (one) => { const w = one.ai("claude", { name: "Ann", prompt: "write" }).does("writes"); one.arrow(one.start, w, one.item); one.arrow(w, one.end, text); });
  block.arrow(block.start, all, task); block.arrow(all, block.end, all.all);
};`);
  const l = await run.startRun(t, "Book", "m1", { text: "one", files: [] }), full = { run: true, file: false };
  await turn();
  const real = fs.writeFileSync;
  fs.writeFileSync = (f, ...x) => { if (full.file && String(f).endsWith("one.md")) throw new Error("the disk is full"); return real(f, ...x); };
  try {
    await instead("core/safeFile", "writeSafe", (was) => (f, text) => { if (full.run && f.endsWith("run.json")) throw new Error("the disk is full"); return was(f, text); }, async () => {
      assert.match(await given(t.id, [...l.workers.values()][0], l.r.calls[0].subs[0].run.calls[0].id, { parcel: "Text", text: "x" }), /^Taken: \[Text\]\. It is not written to the disk yet/);
      full.run = false; full.file = true;
      assert.match(await says(t, { text: "well done" }), /it is #1 there/); // that is written, what follows from the parcel still waits
      assert.deepEqual([l.unsaved, l.behind, l.r.state], [undefined, true, "running"]);
      run.flowLimits();
      assert.deepEqual([l.unsaved, l.r.state, l.r.givens.length], [true, "running", 1]);
      full.file = false; full.run = true;
      run.flowLimits();
      full.run = false;
      run.flowLimits();
      assert.deepEqual([l.unsaved, l.behind, l.r.state, l.r.givens.length, kept(l).run.state], [undefined, undefined, "done", 2, "done"]);
      assert.equal(tabState(t.id).msgs.filter((m) => /is finished/.test(m.text)).length, 1);
      // one that came to its end and could not be written: it is written as the tab closes
      const again = await run.startRun(t, "Book", "m1", { text: "two", files: [] });
      await turn();
      full.run = true;
      await given(t.id, [...again.workers.values()][0], again.r.calls[0].subs[0].run.calls[0].id, { parcel: "Text", text: "y" });
      full.run = false;
      run.flowClosed(t.id);
      assert.equal(kept(again).run.calls[0].subs[0].run.state, "done");
    });
  } finally { fs.writeFileSync = real; }
});

test("a gate that looked at nothing decides nothing; an interrupted run is told only by its number; what the leader answers in the user's place carries their own words", async () => {
  const t = addTab("gate2", [["m1", "claude", "John"]]);
  fs.mkdirSync(places.tabRoot(t.home), { recursive: true });
  global.gateSays = { text: "the report cannot be read", points: [], checked: [] };
  fs.writeFileSync(path.join(places.tabRoot(t.home), "Gate.ts"), `export default (flow) => {\n  const block = flow.block("Gate");\n${GATED("judges", "run: () => globalThis.gateSays, back: red, on: green")}\n};`);
  const l = await run.startRun(t, "Gate", "m1", { text: "x", files: [] }), of = (n) => t.workers.find((m) => m.worker.as === n), call = () => l.r.calls.at(-1), answer = (x) => main("flow/flowCalls").flowCall(t.id, { action: "workflow_answer", agent: "m1", helper: true, ...x });
  await turn();
  await given(t.id, of("Ann"), 101, { parcel: "Patch", text: "v1" });
  await until(() => call().trouble);
  assert.deepEqual([call().trouble.k, l.r.givens.length], ["failed", 2]);
  assert.match(call().trouble.text, /did not say that it looked at anything[\s\S]*the report cannot be read/);
  global.gateSays = { points: [] };
  await answer({ call: 102 });
  await until(() => call().id === 103 && call().state === "open");
  await given(t.id, of("Max"), 103, { parcel: "Remarks", text: "shorter" });
  await turn();
  await given(t.id, of("Ann"), 104, { parcel: "Patch", text: "v2" });
  await until(() => call().id === 106 && call().state === "open");
  await given(t.id, of("Max"), 106, { parcel: "Fine" });
  await turn();
  byUser(t, "Good, but in a week I want it shorter still.");
  assert.match(await answer({ call: 107, message: tabState(t.id).msgs.at(-1).n, parcel: "Ok" }), /^Taken as the user's answer/);
  assert.match(main("flow/caseWords").caseText(l.s, l.r), /\[Ok\], of version 2\n"Good, but in a week I want it shorter still\."/);
  const two = await run.startRun(t, "Gate", "m1", { text: "y", files: [] }, undefined, { title: "Two" });
  await turn();
  main("flow/engine").cut(two.r);
  assert.match(await says(t, { text: "hurry" }), /Nobody was told anything: interrupted are 2 \("Two"\)/);
  assert.match(await says(t, { text: "hurry", runs: [2] }), /^Run 2 \("Two"\): it is #1 there/);
  delete global.gateSays;
});

const JUDGED = (more = "", valve = "{ rounds: 3, then: turns }") => `  const task = block.input("Task", { text: true }), model = block.parcel("Model", { text: true, files: [0, 1] }), measured = block.review("Measured", { of: model }), faults = block.review("Faults", { of: model, files: [0, 2], kind: "image" }), clean = block.parcel("Clean", { text: true }), edits = block.parcel("Edits", { text: true }), ok = block.parcel("Ok");
  const makes = block.ai("codex", { name: "Ann", prompt: "a" }).does("makes"), judges = block.team([block.ai("claude", { name: "Max", prompt: "m" }), block.ai("gemini", { name: "Eve", prompt: "e" })]).does("judge", { shows: [task] }), turns = block.person.does("turns", { shows: [model] });
  const tests = block.code.reviews("measures", { gives: measured, run: (call) => ({ points: call.last(model).text === "good" ? [] : [{ what: "triangles 5000", value: 5000, limit: 3450, worse: "more" }] }) });
  block.arrow(block.start, makes, task); block.arrow(makes, tests, model); block.arrow(tests, judges, measured); block.arrow(judges, makes, faults, ${valve}); block.arrow(judges, turns, clean); block.arrow(turns, makes, edits); block.arrow(turns, block.end, ok);${more}`;
const GATED = (then = "judges", gate = 'command: ["npm", "test"], back: red, on: green') => `  const task = block.input("Task", { text: true }), patch = block.parcel("Patch", { text: true }), red = block.review("Red", { of: patch }), green = block.review("Green", { of: patch }), remarks = block.review("Remarks", { of: patch }), fine = block.parcel("Fine"), ok = block.parcel("Ok");
  const makes = block.ai("codex", { name: "Ann", prompt: "a" }).does("makes"), judges = block.ai("claude", { name: "Max", prompt: "m" }).does("judges"), reads = block.person.does("reads", { shows: [patch] }), tests = block.code.gate("runs the tests", { ${gate} });
  block.arrow(block.start, makes, task); block.arrow(makes, tests, patch); block.arrow(tests, makes, red, { rounds: 3, then: ${then} }); block.arrow(tests, judges, green); block.arrow(judges, makes, remarks, { rounds: 3, then: reads }); block.arrow(judges, reads, fine); block.arrow(reads, block.end, ok);`;

test("the words of the case in a scheme: remarks on a work, a program that only reviews, a gate; what they cannot be is told with its line", () => {
  const { scheme: s, faults } = scheme(JUDGED()), at = (what) => s.squares.find((q) => q.what === what), holds = (n) => s.parcels.find((p) => p.name === n).content;
  assert.deepEqual(faults, []);
  assert.deepEqual([holds("Measured"), holds("Faults")], [{ text: true, review: "Model" }, { text: true, files: [0, 2], kind: "image", review: "Model" }]);
  assert.deepEqual([at("measures").code.gives, at("judge").blind, at("judge").shows], ["Measured", true, ["Task", "Model"]]);
  assert.match(main("flow/words").schemeWords(s), /"Focus: measures" only says what it found, in \[Measured\]; it sends nothing back\.[\s\S]*First each says what it sees alone/);
  const g = scheme(GATED());
  assert.deepEqual([g.faults, g.scheme.squares.find((q) => q.gate).gate], [[], { back: "Red", on: "Green" }]);
  const wrong = (body) => errors(scheme(body)).map((f) => f.text).join("\n");
  assert.match(wrong(GATED("reads")), /When \[Red\] comes for the last time \(rounds: 3\), then leads past "Max: judges"/);
  assert.equal(wrong(GATED("[judges, reads]")), "");
  assert.match(wrong(GATED("judges", 'command: ["npm", "test"], back: red, on: fine')), /\[Fine\] is to hold what is said of a work/);
  assert.match(wrong(GATED().replace('block.review("Red", { of: patch })', 'block.review("Red", { of: patch, files: [0, 2], kind: "image" })')), /\[Red\] and \[Green\] hold different things/);
  assert.equal(wrong(GATED("judges", 'tool: "mesh", files: [patch], back: red, on: green, exit: () => ({})')), "");
  const sorts = (w) => wrong(`const task = block.input("Task", { files: { model: { ext: ".glb" }, skins: { kind: "image", count: [0, 3] } } }), said = block.parcel("Said", { text: true }), fine = block.parcel("Fine", { text: true }), q = block.code.does("measures", { tool: "mesh", files: ["model={file:${w}}"], fault: said, pass: fine });\n  block.arrow(block.start, q, task); block.arrow(q, block.end, said); block.arrow(q, block.end, fine);`);
  assert.deepEqual([sorts("Task:model"), /files is a list of parcels/.test(sorts("Task:bones"))], ["", true]);
  assert.match(wrong(GATED("judges", 'command: ["npm", "test"], back: red, on: green, pass: green')), /no option "pass"/);
  assert.match(wrong(JUDGED().replace("block.arrow(tests, judges, measured);", "block.arrow(tests, judges, measured); block.arrow(tests, turns, clean);")), /it gives \[Measured\] and nothing else, not \[Clean\]/);
  assert.match(wrong(JUDGED().replace('block.review("Measured", { of: model })', 'block.review("Measured", { of: ok })').replace(', ok = block.parcel("Ok");', ";").replace("const task", 'const ok = block.parcel("Ok"), task')), /\[Ok\] is its name alone/);
  assert.match(wrong(JUDGED("", "{ rounds: 3, then: [turns, turns] }")), /a list of different ones/);
  const alone = scheme(JUDGED(`\n  const again = block.code.reviews("measures again", { gives: measured, run: () => ({}) }), mends = block.ai("codex", { name: "Bob", prompt: "b" }).does("mends"), more = block.parcel("More", { text: true });
  block.arrow(turns, mends, more); block.arrow(mends, again, model); block.arrow(again, turns, measured);`)).faults;
  assert.match(alone.map((f) => (f.warn ? f.text : "")).join("\n"), /"Focus: measures again": nobody judges what it says/);
  const asks = scheme(JUDGED(`\n  const again = block.code.reviews("measures again", { gives: measured, run: () => ({}) }), mends = block.ai("codex", { name: "Bob", prompt: "b" }).does("mends"), more = block.parcel("More", { text: true }), called = block.parcel("Called"), sees = block.ai("claude", { name: "Eve", prompt: "e" }).does("sees", { shows: [measured] }), who = block.code.does("who sees it", { run: () => ({ parcel: called }) });
  block.arrow(turns, mends, more); block.arrow(mends, again, model); block.arrow(again, who, measured); block.arrow(who, sees, called); block.arrow(sees, turns, clean);`)).faults;
  assert.doesNotMatch(asks.map((f) => f.text).join("\n"), /nobody judges what it says/);
  assert.equal(faults.length, 0);
});

test("a command that nobody told how to read: which tests and lines failed, whatever runs them; one that did not end says nothing of the work", () => {
  const { failures } = main("flow/failures"), of = (text, more = {}) => failures({ code: 1, ok: false, timedOut: false, seconds: 1, text, ...more }).points.map((m) => [m.key, m.cause ?? ""]);
  assert.deepEqual(of("ok 1 - fine\nnot ok 2 - old date # time=3ms\n  ---\n  error: 'Expected 2, got 3'\n  ...\nnot ok 3 - empty line"), [["old date", "error: 'Expected 2, got 3'"], ["empty line", ""]]);
  assert.deepEqual(of("✔ fine (1.2ms)\n✖ old date (3.4ms)\n✖ failing tests:\n✖ old date (3.4ms)\n  AssertionError: no"), [["old date", ""]]);
  assert.deepEqual(of("FAILED tests/a.py::test_x - AssertionError: 1 != 2\n--- FAIL: TestY (0.00s)"), [["tests/a.py::test_x", "AssertionError: 1 != 2"], ["TestY", ""]]);
  assert.deepEqual(of("src/a.ts(12,3): error TS2322: Type 'x'\nsrc/a.ts(90,1): error TS2322: Type 'x'"), [["src/a.ts: error TS2322: Type 'x'", "error TS2322: Type 'x'"]]);
  assert.deepEqual(of("make: *** Error 2"), [["", "make: *** Error 2"]]);
  assert.deepEqual(failures({ code: 0, ok: true, timedOut: false, seconds: 1, text: "" }), { text: "(it said nothing, exit code 0)", points: [], checked: ["code", "tests", "errors"].map((check) => ({ check })) });
  // a failure is mended when its test is named as passed, or when all was run, ended well and is there to be read; else it was not looked at
  const names = (r) => r.checked.map((x) => (x.key === undefined ? x.check : `${x.check}:${x.key}`)), many = Array.from({ length: 80 }, (_x, i) => `not ok ${i + 1} - test ${i + 1}`).join("\n"), good = { code: 0, ok: true, timedOut: false, seconds: 1 }, bad = { ...good, code: 1, ok: false };
  assert.deepEqual([failures({ ...bad, text: many }).points.length, names(failures({ ...bad, text: many })), names(failures({ ...bad, text: "Killed" }))], [80, [], []]);
  assert.deepEqual(names(failures({ ...bad, text: "    ok 1 - leap year\n    not ok 2 - old date\nnot ok 1 - dates\nok 2 - later # SKIP\nok 3 - fine" })), ["tests:dates > leap year", "tests:fine"]);
  assert.deepEqual(names(failures({ ...bad, text: "test cart::sum ... ok\ntests/t.py::test_a PASSED [ 50%]\ntest_x (pkg.Cls) ... ok\n  Passed Shop.Total [2 ms]\n\u2714 whole (1ms)\nFAILED tests/t.py::test_b - x" })), ["tests:cart::sum", "tests:tests/t.py::test_a", "tests:test_x (pkg.Cls)", "tests:Shop.Total", "tests:whole"]);
  assert.deepEqual([names(failures({ ...good, text: "...", cut: true })), names(failures({ ...good, text: "..." }, ["npx", "jest", "--onlyChanged"])), names(failures({ ...good, text: "..." }, ["npx", "jest", "-t", "cart"]))], [["code"], ["code"], ["code", "tests", "errors"]]);
  assert.throws(() => failures({ code: null, ok: false, timedOut: true, seconds: 9, text: "" }), /did not end in time/);
});

test("a try of a scheme with remarks: a script plays them, a gate goes by what its program found", async () => {
  const { trySteps, tryCode } = main("flow/tryout"), files = main("flow/files"), t = addTab("try1", [["m1", "claude", "John"]]), play = async (body, steps) => { const b = { ...scheme(body), source: "" }; return trySteps(b, "x.ts", t.home, files.kindOf, { text: "a hat", files: [] }, steps); };
  const good = await play(GATED(), [{ at: "makes", parcel: "Patch", text: "v1" }, { at: "runs the tests", parcel: "", points: [{ what: "old date" }] }, { at: "makes", parcel: "Patch", text: "v2", points: [{ id: 1, state: "disputed", why: "out of date" }] },
    { at: "runs the tests", parcel: "Green", points: [{ what: "old date" }] }, { at: "judges", parcel: "Fine", points: [{ id: 1, state: "nofault", why: "x" }], expect: "refused" }, { at: "judges", parcel: "Fine" }, { at: "user", parcel: "Ok" }]);
  assert.match(good, /^The script went as expected\.\n[\s\S]*2\. ok: "Focus: runs the tests" gives \[Red\], remarks 1: old date\. Now: "Ann: makes"[\s\S]*4\. ok: [^\n]*gives \[Green\][\s\S]*5\. ok: [^\n]*turned down: Remark 1 is a fact[\s\S]*The work left the block/);
  assert.match(await play(GATED(), [{ at: "makes", parcel: "Patch", text: "v1" }, { at: "runs the tests", parcel: "Green", points: [{ what: "old date" }] }]), /NOT AS EXPECTED: [^\n]*gives \[Red\] by what it found, not \[Green\]/);
  const built = build(`export default (flow) => {\n  const block = flow.block("B");\n${JUDGED()}\n};`), code = { ...built, code: async (_on, r, c, _g, ran) => ({ value: await built.handlers.run.get(c.square)(callView(c, [], r.givens), ran) }) };
  const shown = await tryCode(code, "x.ts", t.home, files.kindOf, true);
  assert.match(shown, /the first call of "Ann: makes", as it reads it:\n\[Focus workflow\] Call 1: makes\.\n\[Task\], the task/); // nothing is said and made yet: no case
  assert.match(shown, /code of "Focus: measures": on stand-ins gives \[Measured\]/);
  assert.match(shown, /the first call of "Max \+ Eve: judge", as Max reads it:[\s\S]*THE CASE\.[\s\S]*The work now: \[Model\], version 1, by Ann[\s\S]*Open remarks:\n  1\. Focus: triangles 5000 \(5000, held against 3450\)/);
});

test("who has to look at the work is passed by nowhere: an end beside a judge, votes at a square that sums up, a program that only reviews, a gate that wakes nobody", () => {
  const wrong = (body) => errors(scheme(body)).map((f) => f.text).join("\n"), warns = (body) => scheme(body).faults.filter((f) => f.warn).map((f) => f.text).join("\n");
  assert.match(wrong(GATED("[judges, block.end]")), /block\.end in then ends the work at once, the others of the list would never begin/);
  assert.match(wrong(GATED().replace("block.arrow(tests, judges, green);", "block.arrow(tests, judges, green); block.arrow(tests, block.end, green);")), /\[Green\] ends the work and goes to "Max: judges" at the same moment/);
  assert.match(wrong(GATED().replace("block.arrow(tests, judges, green);", "block.arrow(tests, judges, green, { context: true });")), /\[Green\] wakes nobody/);
  const votes = (then) => `  const task = block.input("Task", { text: true }), patch = block.parcel("Patch", { text: true }), red = block.review("Red", { of: patch }), green = block.review("Green", { of: patch }), yes = block.parcel("Yes", { text: true }), no = block.parcel("No", { text: true }), mend = block.parcel("Mend", { text: true }), fine = block.parcel("Fine", { text: true }), ok = block.parcel("Ok");
  const makes = block.ai("codex", { name: "Ann", prompt: "a" }).does("makes"), tests = block.code.gate("tests", { command: ["npm", "test"], back: red, on: green }), a = block.ai("claude", { name: "Max", prompt: "m" }).does("first"), b = block.ai("gemini", { name: "Eve", prompt: "e" }).does("second"), sums = block.join("sums", { some: mend, none: fine, reject: [no], pass: [yes] }), reads = block.person.does("reads", { shows: [patch] });
  block.arrow(block.start, makes, task); block.arrow(makes, tests, patch); block.arrow(tests, makes, red, { rounds: 3, then: ${then} }); for (const x of [a, b]) { block.arrow(tests, x, green); block.arrow(x, sums, yes); block.arrow(x, sums, no); }
  block.arrow(sums, makes, mend, { rounds: 3, then: reads }); block.arrow(sums, reads, fine); block.arrow(reads, block.end, ok);`;
  assert.match(wrong(votes("reads")), /then leads past "Max: first" and "Eve: second"/);
  assert.equal(wrong(votes("[a, b]")), "");
  // the end is at once for those further down as well; the ends of one valve are two ways, not one moment
  const packs = GATED().replace("block.arrow(tests, judges, green);", 'const packed = block.parcel("Packed", { text: true }), packs = block.ai("codex", { name: "Pit", prompt: "p" }).does("packs"); block.arrow(tests, packs, green); block.arrow(packs, judges, packed); block.arrow(tests, block.end, green);');
  assert.match(wrong(packs), /goes to "Pit: packs" at the same moment: the end is at once, nobody there would begin, nor "Max: judges" behind them/);
  const straight = JUDGED().replace("block.arrow(tests, judges, measured);", "block.arrow(tests, makes, measured, { rounds: 2, then: judges });");
  assert.match(warns(straight), /\[Measured\] goes straight to the one who makes \[Model\], every time/);
});

test("the usual test programs: one trouble is one remark under its whole name, a heading is no test, a code 0 beside failures closes nothing", () => {
  const { failures } = main("flow/failures"), of = (text) => failures({ code: 1, ok: false, timedOut: false, seconds: 1, text }).points.map((m) => m.key);
  assert.deepEqual(of("FAIL src/cart.test.js\n  Cart\n    \u2715 totals (3 ms)\n  \u25cf Cart \u203a totals\n\n    expect(received)\nPASS src/b.test.js"), ["src/cart.test.js \u203a Cart \u203a totals"]);
  assert.deepEqual(of("FAIL src/cart.test.js\n  \u25cf Test suite failed to run\n    SyntaxError: x\nFAIL src/login.test.js\n  \u25cf Login \u203a rejects"), ["src/login.test.js \u203a Login \u203a rejects", "src/cart.test.js"]);
  assert.deepEqual(of(" \u00d7 totals 12ms\n FAIL  src/cart.test.ts > Cart > totals\nAssertionError: x"), ["src/cart.test.ts > Cart > totals"]);
  assert.deepEqual(of("FAILED tests/t.py::test_greet[hello world] - assert 'hi' == 'hello'"), ["tests/t.py::test_greet[hello world]"]);
  assert.deepEqual(of("ERROR tests/test_cart.py - SyntaxError: x\nFAILED tests/t.py::test_a - x\n!!!! Interrupted: 1 error during collection !!!!"), ["tests/test_cart.py", "tests/t.py::test_a"]);
  assert.deepEqual(of("--- FAIL: TestLogin (0.00s)\n    login_test.go:12: got 3, want 2\nFAIL\nFAIL\tpkg/login\t0.1s\nFAIL\tpkg/cart [build failed]"), ["pkg/login TestLogin", "pkg/cart"]);
  assert.deepEqual(of("    not ok 1 - leap year\nnot ok 1 - dates\nnot ok 2 - later # TODO\nok 3 - fine"), ["dates > leap year"]);
  assert.deepEqual(of("  1 passing\n  1 failing\n\n  1) Cart\n       totals:\n     AssertionError: 1"), ["Cart > totals"]);
  assert.deepEqual(of("FAIL: test_x (pkg.Cls)\nCartTest > totals() FAILED\nFAILED (failures=1)"), ["test_x (pkg.Cls)", "CartTest > totals()"]);
  assert.deepEqual(of("src/a.ts:12:5 - error TS2322: Type\nerror[E0308]: mismatched types\n  --> src/main.rs:2:5\n./cart.go:10:5: undefined: total"), ["src/a.ts: error TS2322: Type", "src/main.rs: error[E0308]: mismatched types", "./cart.go: undefined: total"]);
  assert.deepEqual(of("FAIL src/a.test.js\n  \u2715 totals (3 ms)\n  \u25cf Validation Warning:\n    Unknown option\n  \u25cf totals\n    expect(received)"), ["src/a.test.js \u203a totals"]);
  assert.deepEqual(failures({ code: 0, ok: true, timedOut: false, seconds: 1, text: "\u25cf Validation Warning:\n  Unknown option" }).points, []);
  const odd = failures({ code: 0, ok: true, timedOut: false, seconds: 1, text: "FAILED t.py::b - x" });
  assert.deepEqual([odd.points.map((m) => [m.hard, /ended with code 0, and yet names what failed: t\.py::b/.test(m.what)]), odd.checked], [[[false, true]], []]);
});

test("the scheme with a gate in the help is one that is taken as it stands", () => {
  const help = fs.readFileSync(path.join(__dirname, "..", "plugins", "workflow", "WORKFLOW.md"), "utf8"), text = /```ts\r?\n(export default \(flow\) => \{\r?\n  const block = flow\.block\("Catalogue"\)[\s\S]*?)```/.exec(help)[1];
  assert.deepEqual(build(text, "Catalogue", "workflow/runs/1/folder").faults, []);
});

test("a step only one button leads to is not told to be at work beside the end; one that is called together with it is", () => {
  const of = (more) => build(`export default (flow) => { const block = flow.block("B"), a = block.input("A", { text: true }), p = block.parcel("P", { text: true }), w = block.parcel("W", { text: true }), ok = block.parcel("Ok"), n = block.parcel("N", { text: true });
    const ai = block.ai("codex", { name: "X", prompt: "x" }), makes = ai.does("makes"), mends = ai.does("mends"), sees = block.person.does("sees");
    block.arrow(block.start, makes, a); block.arrow(makes, sees, p); block.arrow(sees, block.end, ok); ${more} };`).faults.filter((f) => /cut off/.test(f.text)).length;
  assert.equal(of("block.arrow(sees, mends, w); block.arrow(mends, makes, n);"), 0);
  assert.equal(of("block.arrow(makes, mends, p); block.arrow(mends, block.end, n);"), 2);
});

test("the user tells all of the runs beside each other from the window, and lets a remark be as it was in the version they looked at", async () => {
  const t = writing("tell2"), ask = (title) => run.startRun(t, "Notes", "m1", { text: "a note", files: [] }, undefined, { title }), a = await ask("One"), b = await ask("Two"), of = (n) => t.workers.find((m) => m.name === n);
  await turn();
  assert.deepEqual(run.flowShot(t.id).hears, { 1: [of("Ann-1").id], 2: [of("Ann-2").id] });
  assert.deepEqual(await run.tellByPerson(t.id, [1, 2], " no rhymes "), [{ no: 1, word: 1 }, { no: 2, word: 1 }]);
  for (const l of [a, b]) assert.deepEqual(l.r.notes.map((n) => [n.by, n.text]), [["", "no rhymes"]]);
  const some = await run.tellByPerson(t.id, [7, 2], "x"); // each run answers for itself
  assert.deepEqual([some.map((x) => [x.no, x.word, !!x.why])], [[[7, undefined, true], [2, 2, false]]]);
  // long words go whole, in a file beside their beginning; what is not on the disk is not said yet
  const long = `begin ${"word ".repeat(2000)}end`;
  assert.deepEqual((await run.tellByPerson(t.id, [2], long)).map((x) => x.word), [3]);
  assert.equal(fs.readFileSync(b.r.notes.at(-1).files[0].path, "utf8"), long);
  // a remark of the first run, as one who looks at the work makes it
  a.s.parcels.find((p) => p.name === "Note").content.review = "Note";
  await given(t.id, of("Ann-1"), 101, { parcel: "Note", text: "it rhymes" });
  await given(t.id, of("Ann-1"), 101, { parcel: "Note", text: "it rhymes" });
  a.r.givens.at(-1).points = [{ id: 1, what: "Lines", value: 12, limit: 8 }];
  const it = { run: 1, point: 1, state: "open", version: 1, value: 12, allow: true, why: "short ones" }, told = a.r.notes.length;
  // it stands otherwise than it did before the user: nothing is decided, they are told how it stands
  assert.deepEqual([(await run.letByPerson(t.id, { ...it, value: 11 })).now.value, (await run.letByPerson(t.id, { ...it, state: "allowed", allow: false })).now.state, a.r.notes.length], [12, "open", told]);
  a.r.givens.at(-1).points[0].hard = true;
  assert.match((await run.letByPerson(t.id, { ...it, why: "  " })).why, /exact check/);
  assert.deepEqual(await run.letByPerson(t.id, it), {});
  assert.deepEqual([a.r.notes.at(-1).on, a.r.notes.at(-1).text.split("\n").at(-1)], [[{ id: 1, state: "allowed", version: 1, why: "short ones" }], "short ones"]);
  assert.deepEqual(await run.letByPerson(t.id, { ...it, state: "allowed", allow: false, why: "" }), {});
  assert.equal(a.r.notes.at(-1).on[0].state, "open");
  assert.ok((await run.letByPerson(t.id, { ...it, point: 9 })).why);
  // the history is sent only while it is looked at
  assert.equal(run.flowShot(t.id).case.events, undefined);
  run.flowPast(t.id, true);
  assert.ok(run.flowShot(t.id).case.events.length);
});

test("the working clock: only where somebody works, a sleep is not counted, a run of before is reckoned from its calls, one that goes on with it goes on counting", () => {
  const { spend, reckoned, after } = main("flow/clock"), b = scheme(`  const stage = block.stage("Making"), w = stage.ai("claude", { name: "Author", prompt: "w" }).does("writes"), c = stage.ai("codex", { name: "Critic", prompt: "c" }).does("checks"), u = block.person.does("Decide");
  block.arrow(block.start, w, block.input("Task")); const d = block.parcel("Draft"); block.arrow(w, c, d); block.arrow(w, u, d); block.arrow(c, u, block.parcel("Fine")); block.arrow(u, block.end, block.parcel("Accepted"));`);
  assert.deepEqual(errors(b), []);
  const s = b.scheme, [w, c] = ["writes", "checks"].map((x) => s.squares.find((q) => q.what === x).id), u = s.squares.find((q) => q.what === "Decide").id, r = { no: 1, calls: [] };
  spend(s, r, new Map([[w, 1]]), 0, 2000); spend(s, r, new Map([[w, 1], [c, 2]]), 2000, 4000); spend(s, r, new Map(), 4000, 9000); spend(s, r, new Map([[w, 3]]), 9000, 3_600_000);
  assert.deepEqual(r.time, { all: 14_000, stages: { Making: 14_000 }, steps: { [w]: 14_000, [c]: 2000 }, go: { [w]: [3, 10_000], [c]: [2, 2000] } });
  const old = { no: 1, state: "stopped", endAt: 90, calls: [{ id: 1, square: w, state: "done", askedAt: 0, doneAt: 10 }, { id: 2, square: c, state: "done", askedAt: 5, doneAt: 20 }, { id: 3, square: u, state: "done", askedAt: 20, doneAt: 80 }, { id: 4, square: w, state: "open", askedAt: 80 }] };
  const x = reckoned(s, old);
  assert.deepEqual([x.all, x.stages.Making, x.steps[w], x.steps[c], x.steps[u]], [30, 30, 20, 15, undefined]);
  assert.deepEqual([after(x, x).all, after(x, x).steps[c], after(undefined, x)], [60, 30, x]);
});
