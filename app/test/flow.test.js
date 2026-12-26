// Workflows: a scheme built from its file, where the files are looked for, the course of a run, a run with stand-in AIs.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { afterEach, test } = require("node:test");
const { addTab, main, tmp } = require("./setup");

// no AI's program and no process of the scheme starts: the scheme is built here, what an AI is told is kept
const members = main("members/memberLifecycle"), input = main("members/terminalInput"), processes = main("core/processes");
const told = [];
members.startMember = (m) => { m.pty = { pid: 0, write() {}, kill() {} }; m.up = true; };
members.stopMember = (m) => { m.pty = undefined; return []; };
input.memberSend = (m, text) => told.push([m.name, text]);
processes.findExecutable = () => "claude.exe";
main("members/codexProgram").findCodex = () => "codex.exe";
main("members/geminiProgram").findGemini = () => "agy.exe";
const { build, callView } = main("flow/build");
const { givenOf } = main("flow/engine");
main("flow/scheme").openScheme = async (_home, file) => {
  const source = fs.readFileSync(file, "utf8"), b = build(source);
  return { ...b, file, source, end() {}, code: async (on, r, call, given) => {
    const view = callView(call, call.came.map((c) => givenOf(r, c.given)), r.givens);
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
    assert.equal(trial(b.scheme).match(/The work left the block/g).length, 2, f);
  }
});

test("a file with faults: all of them at once, each with its line", () => {
  const b = scheme(`  const a = block.input("A");
  const p = block.parcel("P", { file: 1 });
  const x = block.ai("grok", { name: "X" });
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

test("the course: a valve lets the work back a counted number of times, the user's return counts anew", () => {
  const { scheme: s } = build(sketches), r = begin(s, 1, { text: "a helmet", files: [] });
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
  assert.deepEqual(last().came.map((c) => givenOf(r, c.given).text), ["make it green", ""]); // the critic hears the user's word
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
  for (const n of ["1", "2", "3"]) fs.writeFileSync(path.join(t.home, `${n}.png`), "x");
  assert.match(await run.startRun(t, "Sketches", "m1", { text: "a helmet", files: ["none.png"] }), /no such file/);
  assert.match(await run.startRun(t, "Sketches", "m1", { text: "", files: ["1.png"] }), /text is empty/);
  const l = await run.startRun(t, "Sketches", "m1", { text: "a helmet", files: ["1.png"] });
  assert.equal(l.r.no, 1);
  assert.match(await run.startRun(t, "Sketches", "m1", { text: "one more", files: [] }), /one at a time/);
  await new Promise(setImmediate);
  assert.equal(told[0][0], "Elsa");
  assert.match(told[0][1], /Call 1: draws sketches[\s\S]*a helmet[\s\S]*input[\\/]1\.png[\s\S]*\[Sketches\]: exactly 2 file\(s\) \(image\)/);
  const [elsa] = t.workers, by = (m, call, g) => run.giveByWorker("t1", m.id, call, { parcel: "", text: "", files: [], picked: [], cannot: "", ...g });
  assert.match(await by(elsa, 1, { parcel: "Sketches", files: ["1.png"] }), /^Not taken.*got 1 file/);
  assert.match(await by(elsa, 1, { parcel: "Sketches", files: ["2.png", "3.png"] }), /^Taken/);
  assert.equal(fs.existsSync(path.join(l.dir, "call-1", "2.png")), true);
  await new Promise(setImmediate);
  const wanda = t.workers[1];
  assert.match(await by(elsa, 2, { parcel: "Good" }), /not yours/);
  await by(wanda, 2, { parcel: "Good" });
  // the user's square: only their own word, said after it began to wait
  const answer = (message) => run.answerByAi("t1", "m1", { call: 3, message, parcel: "Chosen sketch", text: "", files: [], picked: [2] });
  assert.match(await answer(undefined), /the user's/);
  const { postToChat } = main("chat/chatMessages");
  await new Promise((r) => setTimeout(r, 5));
  postToChat("t1", "user", "the second one");
  const said = tabState("t1").msgs.filter((m) => m.from === "user").at(-1);
  assert.match(await answer(said.n), /^Taken as the user's answer/);
  assert.equal(l.r.state, "done");
  const kept = JSON.parse(fs.readFileSync(path.join(l.dir, "run.json"), "utf8"));
  assert.deepEqual(kept.run.givens.at(-1).files.map((f) => f.path.replace(/\\/g, "/")), ["workflow/runs/1/call-1/3.png"]);
  const end = tabState("t1").msgs.at(-1);
  assert.deepEqual([end.from, end.to, /finished/.test(end.text)], ["focus", ["m1"], true]);
});
