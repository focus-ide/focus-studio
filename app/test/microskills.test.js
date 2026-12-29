// The microskills: where they are looked for, how they are told of, that their whole text comes with every call, and that a run keeps those it began with.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { test } = require("node:test");
const { addTab, main, withScheme } = require("./setup");

// no AI's program starts: what an AI is told is kept
const members = main("members/memberLifecycle"), input = main("members/terminalInput"), told = [], rules = new Map(), lost = new Set();
members.startMember = (m) => { m.pty = { pid: 0, write() {}, kill() {} }; m.up = true; m.sentAt = Date.now(); rules.set(m.name, m.worker.rules); };
members.stopMember = (m) => { m.pty = undefined; return []; };
members.conversationAt = (m) => (m.session && !lost.has(m.session) ? 1 : undefined);
input.memberSend = (m, text) => told.push([m.name, text]);
main("core/processes").findExecutable = () => "claude.exe";
main("members/codexProgram").findCodex = () => "codex.exe";
withScheme();
const run = main("flow/run"), places = main("flow/places"), { goAlong, microskillHelp } = main("flow/microskills"), { tabState } = main("chat/chatState");
const until = async (ok) => { for (let i = 0; i < 400 && !ok(); i++) await new Promise((go) => setTimeout(go, 20)); assert.ok(ok()); };
const put = (dir, id, text, spec) => { const d = path.join(dir, id); fs.mkdirSync(d, { recursive: true }); fs.writeFileSync(path.join(d, "MICROSKILL.md"), text); if (spec) { fs.writeFileSync(path.join(d, "microskill.json"), JSON.stringify({ id, v: 2, for: spec, group: "" })); fs.writeFileSync(path.join(d, "texts.json"), JSON.stringify({ en: { name: `Called ${id}`, about: `About ${id}` } })); } return d; };
const own = path.join(places.ownPlugins(), "microskill");

const KETTLE = `export default (flow) => {
  const block = flow.block("Kettle"), task = block.input("Task", { text: true }), sketch = block.parcel("Sketch", { text: true }), told = block.parcel("Told", { text: true }), more = block.parcel("More", { text: true }), ok = block.parcel("Ok");
  const ann = block.ai("codex", { name: "Ann", prompt: "Draw." }).does("draws", { microskills: ["kettle-views"] });
  const vera = block.ai("claude", { name: "Vera", prompt: "Describe." }).does("describes", { sees: "only", microskills: ["plain-words"] });
  const reads = block.person.does("reads");
  block.arrow(block.start, ann, task); block.arrow(ann, vera, sketch); block.arrow(vera, reads, told); block.arrow(reads, ann, more); block.arrow(reads, block.end, ok);
};`;

test("those that come with Focus can be read, and the one for leading names every other", () => {
  const list = microskillHelp(undefined, "en"), lead = microskillHelp("3d-producer", "en");
  assert.doesNotMatch(list, /Left out:/);
  for (const [, id] of list.matchAll(/^- (3d-[a-z-]+) /gm)) if (id !== "3d-producer") assert.ok(lead.includes(`[${id}]`), id);
});

test("a name that is nowhere is told with its square; the scheme's own folder goes first; the list begins with those for the one who leads", async () => {
  const t = addTab("ms1", [["m1", "claude", "John"]]), dir = places.tabRoot(t.home);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, "Kettle.ts"), KETTLE);
  put(own, "kettle-views", "THE USER'S", "does");
  put(own, "a-lead", "HOW TO LEAD", "lead");
  const b = await run.openFlow(t, "Kettle");
  assert.equal(b.scheme, undefined);
  assert.equal(b.faults.length, 1);
  assert.match(b.faults[0].text, /^"Vera: describes": there is no microskill "plain-words"\. There are: [^.]*a-lead[^.]*kettle-views/);
  assert.equal(b.faults[0].line, 4);
  put(path.join(dir, "Kettle", "microskills"), "plain-words", "OF THE SCHEME");
  assert.ok((await run.openFlow(t, "Kettle")).scheme);
  assert.deepEqual(run.flowShot("ms1").microskills, { "kettle-views": { name: "Called kettle-views", about: "About kettle-views" }, "plain-words": { name: "plain-words", about: "" } });
  assert.equal(run.flowMicroskill("ms1", "plain-words"), "OF THE SCHEME");
  put(path.join(dir, "Kettle", "microskills"), "kettle-views", "OF THE SCHEME TOO");
  assert.equal(run.flowMicroskill("ms1", "kettle-views"), "OF THE SCHEME TOO");
  assert.match(microskillHelp(undefined, "en"), /For you, the one who leads[^\n]*\n(?:- [^\n]*\n)*- a-lead: Called a-lead\. About a-lead\n(?:- [^\n]*\n)*For those who make something:\n(?:- [^\n]*\n)*- kettle-views: /);
  assert.match(microskillHelp("a-lead", "en"), /version 2[\s\S]*HOW TO LEAD$/);
  run.flowClosed("ms1");
});

test("the whole text comes with every call, open or closed, and with one that is told anew; a run keeps the texts it began with; one that is gone holds the call up", async () => {
  const t = addTab("ms2", [["m1", "claude", "John"]]), dir = places.tabRoot(t.home), last = (name) => told.filter((x) => x[0] === name).at(-1)?.[1] ?? "";
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, "Kettle.ts"), KETTLE);
  put(own, "kettle-views", "THREE VIEWS", "does");
  put(own, "plain-words", "PLAIN WORDS", "does");
  const l = await run.startRun(t, "Kettle", "m1", { text: "a kettle", files: [] });
  assert.equal(typeof l, "object", String(l));
  put(own, "kettle-views", "CHANGED SINCE", "does");
  await until(() => last("Ann-1"));
  assert.match(last("Ann-1"), /^\[Focus workflow\] Call 101: draws\.\nMICROSKILLS: [^\n]*their word counts\.\n=== kettle-views ===\nTHREE VIEWS\n[\s\S]*THE CALL:\n\[Task\]/);
  assert.match(fs.readFileSync(path.join(l.dir, "call-101", "microskills.md"), "utf8"), /THREE VIEWS/);
  assert.match(rules.get("Ann-1"), /read microskills\.md in the folder of the call again/);
  const give = (name, call, parcel) => run.giveByWorker("ms2", t.workers.find((m) => m.name === name).id, call, { parcel, text: "x", files: [], picked: [], cannot: "" });
  // its conversation is lost, the one who leads says a word: the call is told whole
  const ann = t.workers.find((m) => m.name === "Ann-1");
  ann.pty = undefined;
  await run.giveByWorker("ms2", ann.id, 101, { parcel: "", text: "", files: [], picked: [], cannot: "how large?" });
  await run.answerByAi("ms2", "m1", { call: 101, parcel: "", text: "two litres", files: [], picked: [] });
  assert.match(last("Ann-1"), /two litres[\s\S]*The call once more[\s\S]*THREE VIEWS/);
  assert.match(await give("Ann-1", 101, "Sketch"), /^Taken/);
  await until(() => last("Vera-1"));
  assert.match(last("Vera-1"), /=== plain-words ===\nPLAIN WORDS\n[\s\S]*THE CALL:\nMATERIAL 1/);
  assert.match(rules.get("Vera-1"), /read microskills\.md in your folder again/);
  assert.match(fs.readFileSync(path.join(t.workers.find((m) => m.name === "Vera-1").worker.home, "microskills.md"), "utf8"), /PLAIN WORDS/);
  assert.match(await give("Vera-1", 102, "Told"), /^Taken/);
  // Focus is closed and opened again: the texts are those of the run
  run.flowClosed("ms2");
  await run.openFlow(t, "Kettle");
  await until(() => run.flowNow("ms2").lives[0].r.state === "running"); // (one that waits for the user goes on by itself)
  const on = run.flowNow("ms2").lives[0];
  told.length = 0;
  await run.giveByPerson("ms2", 103, { parcel: "More", text: "larger" });
  await until(() => last("Ann-1"));
  assert.match(last("Ann-1"), /THREE VIEWS/);
  await give("Ann-1", 104, "Sketch");
  await until(() => last("Vera-1"));
  assert.doesNotMatch(last("Vera-1"), /before[\\/]/); // the copy of its last call is not what it had kept beside its work
  assert.match(await give("Vera-1", 105, "Told"), /^Taken/);
  // the run's own copy is gone: the next call does not begin, and why is told
  fs.rmSync(path.join(on.dir, "folder", "microskills", "kettle-views"), { recursive: true, force: true });
  told.length = 0;
  await run.giveByPerson("ms2", 106, { parcel: "More", text: "larger still" });
  await until(() => on.r.calls.at(-1).trouble);
  assert.match(on.r.calls.at(-1).trouble.text, /microskills\/kettle-views\/MICROSKILL\.md/);
  assert.equal(last("Ann-1"), "");
  assert.ok(tabState("ms2").msgs.some((m) => m.from === "focus" && /kettle-views/.test(m.text)));
  run.stopRun("ms2");
});

test("a template takes along the microskills its scheme names; an archive those of the user's own", async () => {
  const t = addTab("ms3", [["m1", "claude", "John"]]), dir = places.tabRoot(t.home), { templateCall } = main("tabs/templates");
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, "Kettle.ts"), KETTLE);
  put(path.join(dir, "Kettle", "microskills"), "plain-words", "OF THE SCHEME");
  await run.openFlow(t, "Kettle");
  assert.match(templateCall("ms3", { action: "template_save", agent: "m1", name: "Pots" }), /microskills\/kettle-views\/MICROSKILL\.md/);
  const at = path.join(places.ownPlugins(), "template", "Pots", "Kettle", "microskills");
  assert.deepEqual([fs.readFileSync(path.join(at, "kettle-views", "MICROSKILL.md"), "utf8"), fs.readFileSync(path.join(at, "plain-words", "MICROSKILL.md"), "utf8")], ["CHANGED SINCE", "OF THE SCHEME"]);
  assert.deepEqual(goAlong(t.home).map((x) => x.rel).sort(), ["MICROSKILL.md", "microskill.json", "texts.json"].map((f) => `workflow/Kettle/microskills/kettle-views/${f}`));
  run.flowClosed("ms3");
});
