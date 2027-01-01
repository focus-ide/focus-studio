// What a run does not do without the user, and what is not lost of it: a tab out of an archive, a command that leaves a program behind, old runs, old words, files from elsewhere.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { afterEach, test } = require("node:test");
const { addTab, main, tmp, withScheme } = require("./setup");

withScheme(); // (node alone is started, for the command)
const members = main("members/memberLifecycle"), input = main("members/terminalInput"), processes = main("core/processes"), told = [];
members.startMember = (m) => { m.pty = { pid: 0, write() {}, kill() {} }; m.up = true; };
members.stopMember = (m) => { m.pty = undefined; return []; };
input.memberSend = (m, text) => told.push([m.name, text]);
members.conversationAt = (m) => (m.session ? 1 : undefined);
processes.findExecutable = () => "claude.exe";
const { build } = main("flow/build"), places = main("flow/places"), run = main("flow/run"), { runCommand } = main("flow/command"), { onlyWaits } = main("flow/copies"), { tabState } = main("chat/chatState"), { tabs } = main("tabs/tabs"), { postToChat } = main("chat/chatMessages");
main("flow/scheme").openScheme = async (_home, file, as) => { const source = as ?? fs.readFileSync(file, "utf8"); return { ...build(source), file, source, end() {}, code: async () => ({}) }; };
afterEach(() => { for (const id of [...tabs.keys()]) run.flowClosed(id); tabs.clear(); told.length = 0; });

const NOTES = `export default (flow) => {
  const block = flow.block("Notes"), task = block.input("Task", { text: true, files: [0, 5] }), note = block.parcel("Note", { text: true }), ok = block.parcel("Ok"), more = block.parcel("More", { text: true });
  const ann = block.ai("claude", { name: "Ann", prompt: "write" }).does("writes"), you = block.person.does("reads", { shows: [note] });
  block.arrow(block.start, ann, task); block.arrow(ann, you, note); block.arrow(you, block.end, ok); block.arrow(you, ann, more);
};`;
const turn = () => new Promise(setImmediate), until = async (fn) => { for (let i = 0; i < 200 && !fn(); i++) await new Promise((go) => setTimeout(go, 10)); assert.ok(fn()); };
function tab(id, schemes = { Notes: NOTES }) {
  const t = addTab(id, [["m1", "claude", "John"]]);
  fs.mkdirSync(places.tabRoot(t.home), { recursive: true });
  for (const [name, text] of Object.entries(schemes)) fs.writeFileSync(path.join(places.tabRoot(t.home), `${name}.ts`), text);
  return t;
}
const start = (t, text, files = []) => run.startRun(t, "Notes", "m1", { text, files }, undefined, { title: text });
const gives = async (t, l, text) => { const x = await run.giveByWorker(t.id, [...l.workers.values()][0].id, l.r.calls.find((c) => c.state === "open").id, { parcel: "Note", text, files: [], picked: [], cannot: "" }); await turn(); return x; };

test("a \"for each\" with a thing nobody has begun does not merely wait", () => {
  const s = build(`export default (flow) => {
  const block = flow.block("Two"), task = block.input("Task", { text: true }), ok = block.parcel("Ok", { text: true });
  const all = block.each("Things", { of: task, atOnce: 1 }, (one) => { const you = one.person.does("looks"); one.arrow(one.start, you, one.item); one.arrow(you, one.end, ok); });
  block.arrow(block.start, all, task); block.arrow(all, block.end, all.all);
};`).scheme, sub = (state) => ({ key: "a", text: "a", files: [], run: { no: 1, state, calls: [{ id: 2, square: s.squares[0].each.scheme.squares[0].id, state: "open", at: 1, came: [] }], givens: [], boxes: {}, counts: {} } }), of = (subs) => onlyWaits(s, { no: 1, state: "cut", calls: [{ id: 1, square: s.squares[0].id, state: "open", at: 1, came: [], subs }], givens: [] });
  assert.equal(of([sub("running"), { key: "b", text: "b", files: [] }]), true); // (there is no room for it before the user has answered)
  s.squares[0].each.atOnce = 2;
  assert.equal(of([sub("running"), { key: "b", text: "b", files: [] }]), false);
  assert.equal(of([sub("running")]), true);
});

test("a tab out of an archive starts nothing before the user's yes, and asks once", async () => {
  const t = tab("g1", { Notes: NOTES.replace('prompt: "write" }', 'prompt: "write", allow: ["powershell", "web"] }') }), asks = () => run.flowShot("g1").strange;
  fs.mkdirSync(path.join(t.home, ".duo"), { recursive: true });
  fs.writeFileSync(path.join(t.home, ".duo", "imported"), "");
  const l = await start(t, "one"), call = l.r.calls[0];
  await until(asks);
  assert.deepEqual(asks(), [["AI", "Ann (Claude). May without a question: powershell, web"]]);
  assert.deepEqual([told.length, call.trouble], [0, undefined]);
  run.answerStrange("g1", false);
  await until(() => call.trouble);
  assert.deepEqual([asks(), told.length, call.trouble.k, call.state], [undefined, 0, "failed", "waiting"]);
  await run.answerByAi("g1", "m1", { call: call.id, parcel: "", text: "go on", files: [], picked: [] });
  await until(asks);
  run.answerStrange("g1", true);
  await until(() => told.length);
  await start(t, "two");
  await turn();
  assert.deepEqual([asks(), told.length], [undefined, 2]);
});

test("a command that leaves a program behind, which holds its output, is over when it is over", async () => {
  const dir = fs.mkdtempSync(path.join(tmp, "cmd-")), child = `setTimeout(() => {}, 20000)`, out = (n) => path.join(dir, `${n}.txt`);
  let left;
  const js = `const p = require("child_process").spawn(process.execPath, ["-e", ${JSON.stringify(child)}], { stdio: ["ignore", "inherit", "inherit"], detached: true }); p.unref(); console.log("pid " + p.pid + " \\u0451"); process.exit(0);`, from = Date.now();
  const ran = await runCommand([process.execPath, "-e", js], dir, 15, out(1), () => undefined);
  left = Number(/pid (\d+)/.exec(ran.text)?.[1]);
  try { process.kill(left); } catch { /* gone */ }
  assert.deepEqual([ran.code, ran.ok, ran.timedOut, Date.now() - from < 9000], [0, true, false, true]);
  assert.match(ran.text, /ё$/);
  const late = await runCommand([process.execPath, "-e", `console.log("begun"); ${child}`], dir, 1, out(2), (p) => setTimeout(() => p.kill(), 1300));
  assert.deepEqual([late.ok, late.timedOut, late.text], [false, true, "begun"]);
});

test("a run that waits is found behind any number of newer ones that are over", async () => {
  const t = tab("g2"), l = await start(t, "the old one");
  await gives(t, l, "x");
  run.flowClosed("g2", true);
  const kept = JSON.parse(fs.readFileSync(path.join(l.dir, "run.json"), "utf8"));
  for (let no = 2; no < 60; no++) {
    fs.mkdirSync(path.join(path.dirname(l.dir), String(no)), { recursive: true });
    fs.writeFileSync(path.join(path.dirname(l.dir), String(no), "run.json"), JSON.stringify({ ...kept, closed: true, run: { ...kept.run, no, state: "done" } }, null, 1));
  }
  t.workers = [];
  t.restored = true;
  await run.wakeRuns(t);
  assert.deepEqual(run.flowShot("g2").copies.map((c) => [c.no, c.state, c.waits.length]), [[1, "running", 1]]);
});

test("the work goes back by a word of the user that was said about it, and by each only once", async () => {
  const t = tab("g3");
  postToChat("g3", "user", "make it again");
  const old = tabState("g3").msgs.at(-1).n;
  await new Promise((go) => setTimeout(go, 5));
  const l = await start(t, "one"), back = (message) => run.returnByAi("g3", "m1", { to: "writes", message, text: "again", must: [], forget: false });
  await gives(t, l, "x");
  assert.match(await back(old), /before run 1 began/);
  await new Promise((go) => setTimeout(go, 5));
  postToChat("g3", "user", "once more, please");
  const word = tabState("g3").msgs.at(-1).n, first = await back(word);
  assert.match(first, /goes back/);
  await turn();
  await gives(t, l, "y");
  assert.match(await back(word), /has gone back by #\d+ already/);
});

test("the one who leads brings files of the tab, and others only when the user named them", async () => {
  const t = tab("g4"), far = path.join(tmp, "far away", "secret.txt"), near = path.join(t.home, "near.txt");
  fs.mkdirSync(path.dirname(far), { recursive: true });
  fs.writeFileSync(far, "s");
  fs.writeFileSync(near, "n");
  assert.match(String(await start(t, "one", [far])), /^Not started\. From elsewhere: .*secret\.txt/);
  postToChat("g4", "user", `look at ${path.join(tmp, "far away", "other.txt")}`);
  assert.match(String(await start(t, "one", [near, far])), /From elsewhere/);
  const l = await start(t, "one", [near]);
  assert.equal(l.r.givens[0].files.length, 1);
  assert.match(await run.tellRuns("g4", "m1", { runs: [], text: "see", quote: "", files: [far], item: "", allow: [] }), /^Nobody was told anything\. From elsewhere/);
  postToChat("g4", "user", `take "${path.dirname(far)}"`);
  assert.equal((await start(t, "two", [far])).r.givens[0].files.length, 1);
});

const WAITS = `export default (flow) => {
  const block = flow.block("Notes"), task = block.input("Task", { text: true }), note = block.parcel("Note", { text: true }), ok = block.parcel("Ok"), again = block.parcel("Again");
  const ann = block.ai("claude", { name: "Ann", prompt: "write" }).does("writes"), you = block.person.does("reads", { shows: [note], wait: "1m", then: again });
  block.arrow(block.start, ann, task); block.arrow(ann, you, note); block.arrow(you, block.end, ok); block.arrow(you, ann, again);
};`;
test("a step that answers by itself sends the work round three times, then it waits for the user", async () => {
  assert.match(build(WAITS).faults.map((f) => f.text).join(), /goes round without them/);
  const t = tab("g7", { Notes: WAITS }), l = await start(t, "one"), yours = () => l.r.calls.filter((c) => c.square.startsWith("/")).at(-1);
  for (let i = 0; i < 4; i++) {
    await gives(t, l, `v${i}`);
    const c = yours();
    assert.equal(c.state, "open");
    c.askedAt -= 120_000;
    run.flowLimits();
    await until(() => c.state === "done" || c.term?.held);
    assert.deepEqual([i, c.state, !!c.term?.held], i < 3 ? [i, "done", false] : [i, "open", true]);
    await turn();
  }
  assert.match(tabState("g7").msgs.at(-1).text, /3 times in a row/);
});

test("a run whose last parcel was not written and that is stopped then is not told of as done", async () => {
  const t = tab("g5"), l = await start(t, "one"), safe = main("core/safeFile"), was = safe.writeSafe;
  safe.writeSafe = (f, text) => { if (f.endsWith("run.json")) throw new Error("the disk is full"); return was(f, text); };
  try { await gives(t, l, "x"); assert.equal(l.behind, true); } finally { safe.writeSafe = was; }
  run.stopRun("g5", undefined, 1);
  run.flowClose("g5", 1);
  assert.deepEqual([l.r.state, run.flowNow("g5").lives.length, tabState("g5").msgs.filter((m) => /is finished/.test(m.text)).length], ["stopped", 0, 0]);
});

test("the schemes of a tab stand side by side, the user takes another one; not while a run is at work", async () => {
  const t = tab("g6", { Notes: NOTES, Other: NOTES.replace("Notes", "Other") });
  await run.openFlow(t, "Notes");
  assert.deepEqual([run.flowShot("g6").schemes, run.flowShot("g6").held], [["Notes", "Other"], undefined]);
  run.openByPerson("g6", "Other");
  await until(() => run.flowShot("g6").name === "Other");
  run.openByPerson("g6", "Notes");
  await until(() => run.flowShot("g6").name === "Notes");
  await start(t, "one");
  assert.equal(run.flowShot("g6").held, true);
  run.openByPerson("g6", "Other");
  await new Promise((go) => setTimeout(go, 60));
  assert.equal(run.flowShot("g6").name, "Notes");
});

test("what a scheme hides from the user does not show on the run's tab before the run is over", () => {
  const { copyOf } = main("flow/copies"), s = build(NOTES).scheme, file = (name) => ({ name, path: name, kind: "image", size: 1 }), r = (state) => ({ no: 1, state, calls: [], givens: [{ no: 1, parcel: "Note", from: "Ann/writes", text: "", files: [file("seen.png")], round: 1, at: 1 }, { no: 2, parcel: "More", from: "Ann/writes", text: "", files: [file("key.png")], round: 1, at: 2 }] });
  s.parcels.find((p) => p.name === "More").content.hidden = true;
  assert.deepEqual(["running", "cut", "done"].map((x) => copyOf(s, r(x), 1, "t", []).made[0].name), ["seen.png", "seen.png", "key.png"]);
});
