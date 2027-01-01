// Those who look on beside the way of the work, the way back to an earlier part of it, the opinion of the one who leads: run with stand-in AIs.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { afterEach, test } = require("node:test");
const { addTab, main } = require("./setup");

const members = main("members/memberLifecycle"), input = main("members/terminalInput"), processes = main("core/processes"), told = [], stopped = [];
members.startMember = (m) => { m.pty = { pid: 0, write() {}, kill() {} }; m.up = true; };
members.stopMember = (m) => { stopped.push(m.name); m.pty = undefined; return []; };
input.memberSend = (m, text) => told.push([m.name, text]);
members.conversationAt = (m) => (m.session ? 1 : undefined);
processes.findExecutable = () => "claude.exe";
main("members/codexProgram").findCodex = () => "codex.exe";
main("members/geminiProgram").findGemini = () => "agy.exe";
const { build } = main("flow/build"), places = main("flow/places"), run = main("flow/run"), { tabState } = main("chat/chatState"), { tabs } = main("tabs/tabs"), { postToChat } = main("chat/chatMessages");
main("flow/scheme").openScheme = async (_home, file, as) => { const source = as ?? fs.readFileSync(file, "utf8"); return { ...build(source), file, source, end() {}, code: async () => ({}) }; };

const SCHEME = `export default (flow) => {
  const block = flow.block("Thing"), task = block.input("Task", { text: true });
  const shape = block.parcel("Shape", { text: true }), fine = block.parcel("Fine"), paint = block.parcel("Paint", { text: true }), done = block.parcel("Done");
  const first = block.stage("Form"), maker = first.ai("codex", { name: "Maker", prompt: "m" }), eye = first.ai("claude", { name: "Eye", prompt: "look" });
  const makes = maker.does("shapes"), takes = block.person.does("Accept the shape", { shows: [shape], lead: "1m" });
  eye.watches(shape, "looks at the shape", { shows: [task] });
  const second = block.stage("Colour"), painter = second.ai("codex", { name: "Painter", prompt: "p" }), nose = second.ai("gemini", { name: "Nose", prompt: "look" });
  const paints = painter.does("paints", { shows: [shape] }), ends = block.person.does("Accept the thing", { shows: [paint] });
  nose.watches(paint, "looks at the paint", { sees: "only" });
  block.arrow(block.start, makes, task); block.arrow(makes, takes, shape); block.arrow(takes, paints, fine); block.arrow(paints, ends, paint); block.arrow(ends, block.end, done);
};`;
const turn = () => new Promise(setImmediate), faults = (body) => build(SCHEME.replace("  block.arrow(block.start,", `${body}\n  block.arrow(block.start,`)).faults.filter((f) => !f.warn).map((f) => f.text);
afterEach(() => { for (const id of [...tabs.keys()]) run.flowClosed(id); tabs.clear(); told.length = stopped.length = 0; });

async function begin(id) {
  const t = addTab(id, [["m1", "claude", "John"]]);
  fs.mkdirSync(places.tabRoot(t.home), { recursive: true });
  fs.writeFileSync(path.join(places.tabRoot(t.home), "Thing.ts"), SCHEME);
  const l = await run.startRun(t, "Thing", "m1", { text: "a cup", files: [] });
  assert.notEqual(typeof l, "string", String(l));
  await turn();
  const who = (name) => t.workers.find((w) => w.name.startsWith(name)), open = (square) => l.r.calls.find((c) => c.square === square && c.state === "open")?.id, last = (name) => told.filter(([n]) => n.startsWith(name)).at(-1)?.[1] ?? "";
  const give = async (name, square, g) => { const x = await run.giveByWorker(id, who(name).id, open(square), { parcel: "", text: "", files: [], picked: [], cannot: "", ...g }); await turn(); return x; };
  const accept = async (square, parcel) => { const x = await run.giveByPerson(id, open(square), { parcel }); await turn(); return x; };
  return { t, l, who, open, last, give, accept };
}

test("who looks on is called beside the work, holds nobody, and gives flags of a few words", async () => {
  const { l, open, last, give, accept } = await begin("b1");
  await give("Maker", "Maker/shapes", { parcel: "Shape", text: "a cup without a handle" });
  assert.ok(open("/Accept the shape") && open("Eye/looks at the shape")); // the user and the one who looks on have it at the same time
  assert.match(last("Eye"), /You only look on[\s\S]*at most 6 words[\s\S]*\[Seen by Eye: Shape\]: a text and points: remarks on \[Shape\]/);
  const flag = (what, why) => give("Eye", "Eye/looks at the shape", { parcel: "Seen by Eye: Shape", text: "one thing", points: [{ what, where: "left side", why }] });
  assert.match(await flag("the handle of the cup is missing altogether", "x"), /has 8 words/);
  assert.match(await flag("no handle"), /why is missing/);
  assert.match(await flag("no handle", "The cup needs a handle 30 mm wide."), /^Taken/);
  const [form] = run.flowShot("b1").passed;
  assert.deepEqual([form.to, form.no, form.points.map((x) => [x.what, x.why, x.from])], ["Form", "1", [["no handle", "The cup needs a handle 30 mm wide.", "Eye/looks at the shape"]]]);
  assert.equal(await accept("/Accept the shape", "Fine"), "");
  assert.doesNotMatch(last("Painter"), /no handle/); // what is wrong with the earlier part is the user's to decide, not hers
  assert.equal(l.r.state, "running");
});

test("back to an earlier part: all from there on is made anew, and its maker hears first what was wrong", async () => {
  const { t, l, open, last, give, accept, who } = await begin("b2");
  await give("Maker", "Maker/shapes", { parcel: "Shape", text: "v1" });
  await give("Eye", "Eye/looks at the shape", { parcel: "Seen by Eye: Shape", text: "two", points: [{ what: "no handle", why: "add one" }, { what: "rim too thick", why: "2 mm" }] });
  await accept("/Accept the shape", "Fine");
  await give("Painter", "Painter/paints", { parcel: "Paint", text: "blue" });
  const nose = open("Nose/looks at the paint");
  const [form] = run.flowShot("b2").passed, back = (a) => run.returnByPerson("b2", { run: 1, to: "Form", text: "", files: [], must: [], words: [], ...a });
  assert.match(await back({ to: "Nowhere" }), /no way back/);
  assert.equal(await back({ text: "the cup is for the left hand", must: [form.points[0].id] }), "");
  await turn();
  assert.match(last("Maker"), /THE USER CAME BACK TO THIS PART[\s\S]*left hand[\s\S]*THE LAST TIME THIS WAS WRONG HERE[\s\S]*no handle\n\s+add one[\s\S]*For your information[\s\S]*rim too thick[\s\S]*THE CALL:/);
  assert.match(await run.giveByWorker("b2", who("Nose").id, nose, { parcel: "Seen by Nose: Paint", text: "ok", files: [], picked: [], cannot: "" }), /called off/);
  assert.equal(open("/Accept the thing"), undefined);
  assert.match(await give("Maker", "Maker/shapes", { parcel: "Shape", text: "v2", points: [{ id: form.points[0].id, state: "fixed", why: "there is one" }] }), /^Taken/);
  assert.match(await give("Eye", "Eye/looks at the shape", { parcel: "Seen by Eye: Shape", text: "nothing" }), /^Taken/);
  assert.deepEqual(run.flowShot("b2").passed[0].points, []); // she looked at the new version and named nothing
  await accept("/Accept the shape", "Fine");
  assert.match(last("Painter"), /An earlier part of the work was made anew/);
  await give("Painter", "Painter/paints", { parcel: "Paint", text: "red" });
  await accept("/Accept the thing", "Done");
  assert.equal(l.r.state, "done");
  assert.ok(JSON.parse(fs.readFileSync(path.join(l.dir, "run.json"), "utf8")).run.backs.length === 1 && t);
});

test("back with the later parts forgotten: no remark and no memory of them is left, the numbers go on", async () => {
  const { l, last, give, accept, who } = await begin("b3");
  await give("Maker", "Maker/shapes", { parcel: "Shape", text: "v1" });
  await give("Eye", "Eye/looks at the shape", { parcel: "Seen by Eye: Shape", text: "one", points: [{ what: "no handle", why: "add one" }] });
  await accept("/Accept the shape", "Fine");
  who("Maker").session = "s1";
  await run.tellByPerson("b3", [1], "make it taller");
  const calls = l.r.calls.length, top = Math.max(...l.r.calls.map((c) => c.id));
  assert.equal(await run.returnByPerson("b3", { run: 1, to: "Form", text: "a plain cup", files: [], must: [1], words: [], forget: true }), "");
  await turn();
  assert.deepEqual([who("Maker").session, l.r.gone.calls.length, l.r.calls.length, l.r.givens.map((g) => g.parcel)], [undefined, calls, 1, ["Task"]]);
  assert.ok(l.r.calls[0].id > top);
  const text = last("Maker");
  assert.match(text, /a plain cup/);
  assert.doesNotMatch(text, /no handle|taller|v1/);
  assert.deepEqual(run.flowShot("b3").passed.map((p) => [p.to, p.points.length]), [["Form", 0]]);
});

test("the one who leads gives an opinion; it goes in the user's place only when nobody comes", async () => {
  const { l, open, give } = await begin("b4"), id = () => open("/Accept the shape");
  await give("Maker", "Maker/shapes", { parcel: "Shape", text: "v1" });
  const asks = tabState("b4").msgs.filter((m) => m.from === "focus" && m.to?.includes("m1")).at(-1);
  assert.match(asks.text, /workflow_suggest\(call=\d+, parcel=one of \[Fine\]/);
  const suggest = (parcel) => run.suggestByAi("b4", "m1", { call: id(), parcel, text: "", picked: [] });
  assert.match(suggest("Paint"), /^Not kept/);
  assert.match(suggest("Fine"), /^Kept.*60 seconds/);
  const c = l.r.calls.find((x) => x.id === id());
  run.answerBegun("b4", c.id, true); run.answerBegun("b4", c.id, false); // one movement, then nothing: it waits for them from now on
  c.opinion.at -= 120_000;
  run.flowLimits();
  await new Promise((go) => setTimeout(go, 50));
  assert.equal(c.state, "open");
  c.term = undefined;
  run.flowLimits();
  for (let i = 0; i < 100 && c.state !== "done"; i++) await new Promise((go) => setTimeout(go, 10));
  const g = l.r.givens.at(-1);
  assert.deepEqual([c.state, g.parcel, g.term, /John/.test(g.by)], ["done", "Fine", true, true]);
});

test("the user does not know where the mistake is: the one who leads finds it and goes back; without their word it does not", async () => {
  const { l, last, give, accept } = await begin("b5"), back = (a) => run.returnByAi("b5", "m1", { to: "1", text: "the handle", must: [], forget: false, ...a });
  await give("Maker", "Maker/shapes", { parcel: "Shape", text: "v1" });
  await accept("/Accept the shape", "Fine");
  assert.match(await back({}), /only the user/);
  assert.notEqual(await run.returnByPerson("b5", { run: 1, to: "", text: "", files: [], must: [], words: [], seek: true }), "");
  assert.equal(await run.returnByPerson("b5", { run: 1, to: "", text: "it cannot be held", files: [], must: [], words: [], seek: true }), "");
  assert.match(tabState("b5").msgs.at(-1).text, /it cannot be held[\s\S]*workflow_back\(run=1[\s\S]*1\. "Form"/);
  assert.match(await back({ to: "7" }), /no part "7"/);
  assert.match(await back({}), /goes back to "Form"/);
  await turn();
  assert.match(last("Maker"), /CAME BACK[\s\S]*"it cannot be held" - the handle/);
  assert.equal(l.r.seeks, undefined);
  await new Promise((go) => setTimeout(go, 5));
  postToChat("b5", "user", "once more from the form, please");
  assert.match(await back({ message: tabState("b5").msgs.filter((m) => m.from === "user").at(-1).n }), /goes back/);
});

test("words of a scheme about those who look on that cannot be meant so are told of", () => {
  assert.deepEqual(faults(""), []);
  assert.match(faults('  maker.watches(shape, "checks itself");')[0], /who checks is not one of those who make/);
  assert.match(faults('  eye.watches(fine, "looks at a word");')[0], /its name alone/);
  assert.match(faults('  eye.watches(block.parcel("Nobody", { text: true }), "waits for ever");')[0], /nobody gives it/);
  assert.match(build(SCHEME.replace('{ shows: [paint] }', '{ shows: [paint], lead: true }')).faults[0].text, /the last word is the user's own/);
});
