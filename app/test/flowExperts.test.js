// Experts in a workflow: a step of their own, a participant that may or has to ask them, one that is not here, what a scheme takes along. The experts' programs are stand-ins that speak like the real ones, the
// participants are played by the test.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { afterEach, test } = require("node:test");
const { addTab, main, tmp, withPrograms } = require("./setup");
withPrograms();

// ---- the experts' programs ----
const bin = path.join(tmp, "bin"), plan = path.join(tmp, "plan.json"), calls = path.join(tmp, "calls.jsonl"), win = process.platform === "win32";
fs.mkdirSync(bin);
fs.writeFileSync(path.join(bin, "stub.js"), `
const fs = require("fs"), [kind, ...args] = process.argv.slice(2), has = (k) => args.includes(k), say = (o) => process.stdout.write(JSON.stringify(o) + "\\n");
let input = "";
process.stdin.setEncoding("utf8").on("data", (d) => { input += d; }).on("end", () => {
  const how = JSON.parse(fs.readFileSync(${JSON.stringify(plan)}, "utf8")), old = kind === "claude" ? has("--resume") && args[args.indexOf("--resume") + 1] : has("resume") && args.at(-2), talk = old || kind + "-" + process.pid;
  const part = input.includes("Think it over alone first") ? "first" : input.includes("The others have thought it over") ? "reply" : "answer";
  fs.appendFileSync(${JSON.stringify(calls)}, JSON.stringify({ kind, part, old, text: input, pid: process.pid }) + "\\n");
  if (how.failAt === part) how.fail = how.words;
  if (how.hang) return void setInterval(() => {}, 1000);
  const said = part === "reply" ? "AGREE" : part === "first" ? "a thought of " + kind : (how.answers ?? []).shift() ?? "do it so";
  if (part === "answer") fs.writeFileSync(${JSON.stringify(plan)}, JSON.stringify(how));
  setTimeout(() => {
    if (kind === "claude") { say({ type: "system", subtype: "init", session_id: talk }); say({ type: "result", subtype: "success", is_error: !!how.fail, result: how.fail || said, session_id: talk }); }
    else { say({ type: "thread.started", thread_id: talk }); if (how.fail) say({ type: "turn.failed", error: { message: how.fail } }); else { say({ type: "item.completed", item: { id: "2", type: "agent_message", text: said } }); say({ type: "turn.completed", usage: {} }); } }
  }, how.ms ?? 0);
});`);
const exe = (kind) => { const f = path.join(bin, win ? `${kind}.cmd` : kind); fs.writeFileSync(f, win ? `@"${process.execPath}" "%~dp0stub.js" ${kind} %*\r\n` : `#!/bin/sh\nexec "${process.execPath}" "${path.join(bin, "stub.js")}" ${kind} "$@"\n`, { mode: 0o755 }); return f; };
const EXE = { claude: exe("claude"), codex: exe("codex") };
main("core/processes").findExecutable = (name) => (name === "claude" ? EXE.claude : undefined);
Object.assign(main("members/codexProgram"), { codexIsHere: () => !!EXE.codex, findCodex: () => EXE.codex, codexModels: async () => [{ slug: "gpt-9-big", name: "GPT-9 Big", efforts: ["xhigh"], input: [] }] });
Object.assign(main("members/geminiProgram"), { findGemini: () => undefined, geminiModels: async () => [] });
main("members/claudeModels").claudeModels = async () => [{ slug: "opus", name: "Opus 9", runs: "claude-opus-9", efforts: ["xhigh"], input: [] }];
main("members/programs").claudeVersionNow = () => "2.1.358";

const autopause = main("members/autopause"), renews = Math.round(Date.now() / 1000) + 3600;
let full = []; // whose limits are used up
autopause.overSoft = (ai) => (full.includes(ai.kind) ? [{ kind: "five", pct: 97, resets: renews }] : []);

// ---- the participants: a turn begins with what is typed to them and ends when the test says so ----
const members = main("members/memberLifecycle"), told = [];
members.startMember = (m) => { m.pty = { pid: 0, write() {}, kill() {} }; m.up = true; m.session ??= `s-${m.id}`; };
members.stopMember = (m) => { m.pty = undefined; m.turn = undefined; return []; };
members.conversationAt = (m) => (m.session ? 1 : undefined);
main("members/terminalInput").memberSend = (m, text) => { told.push([m.name, text]); Object.assign(m, { sentAt: Date.now(), sentTurns: m.turns ?? 0, turns: (m.turns ?? 0) + 1, mine: true }); };
const state = main("members/memberState");
state.isBusy = (m) => !!m.mine;
const { build, callView } = main("flow/build"), { givenOf } = main("flow/engine");
main("flow/scheme").openScheme = async (_home, file, as) => { const source = as ?? fs.readFileSync(file, "utf8"), b = build(source); return { ...b, file, source, end() {}, code: async (on, r, call, given) => (b.handlers[on]?.has(call.square) ? { value: await b.handlers[on].get(call.square)(callView(call, call.came.map((c) => givenOf(r, c.given)), r.givens), given) } : {}) }; };
const run = main("flow/run"), places = main("flow/places"), cards = main("experts/cards"), consults = main("experts/consults"), { expertCall } = main("experts/expertCalls"), { flowCall } = main("flow/flowCalls"), { tabState } = main("chat/chatState"), { tabs } = main("tabs/tabs");

const until = async (ok, what) => { for (let i = 0; i < 600 && !ok(); i++) { run.flowLimits(); await new Promise((go) => setTimeout(go, 20)); } assert.ok(ok(), what); };
const does = (p) => { fs.writeFileSync(plan, JSON.stringify(p)); fs.writeFileSync(calls, ""); };
const called = () => fs.readFileSync(calls, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l));
const lives = (pid) => { try { process.kill(pid, 0); return true; } catch { return false; } };
const write = (t, name, body) => { const dir = places.tabRoot(t.home); fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(path.join(dir, `${name}.ts`), `export default (flow) => {\n  const council = flow.expert("tech-review"), git = flow.expert("git-guru");\n  const block = flow.block("${name}"), task = block.input("Task"), plan = block.parcel("Plan", { text: true });\n${body}\n};`); };
const open = (id, name, body) => { const t = addTab(id, [["m1", "claude", "John"]]); write(t, name, body); return t; };
const begin = async (t, name) => { const l = await run.startRun(t, name, "m1", { text: "build a shed", files: [] }); assert.equal(typeof l, "object", String(l)); return l; };
const who = (t, name) => t.workers.find((m) => m.name === name), turnEnds = (m) => { m.mine = false; run.flowLimits(); };
const ask = (t, m, question = "Which way?", name = "tech-review", minutes = undefined) => expertCall(t.id, { action: "expert_ask", agent: m.id, name, question, minutes });
const read = (t, m, number) => expertCall(t.id, { action: "expert_answer", agent: m.id, number });
const give = (t, m, call, parcel = "Plan", text = "so") => run.giveByWorker(t.id, m.id, call, { parcel, text, files: [], picked: [], cannot: "" });
const last = (name) => told.filter((x) => x[0] === name).at(-1)?.[1] ?? "";
const spoken = (id) => tabState(id).msgs.map((x) => x.text).join("\n");
const own = () => path.join(places.ownPlugins(), "expert");
const MUST = `  const ann = block.ai("claude", { name: "Ann", prompt: "plan" }).does("plans", { mustAsk: [council], asks: [council] }), reads = block.person.does("reads");
  block.arrow(block.start, ann, task); block.arrow(ann, reads, plan); block.arrow(reads, ann, block.parcel("Again", { text: true })); block.arrow(reads, block.end, block.parcel("Fine"));`;
const STEP = `  const ann = block.ai("claude", { name: "Ann", prompt: "plan" }).does("plans"), checks = council.does("checks the plan", { minutes: 12 });
  const no = block.review("What to mend", { of: plan }), yes = block.parcel("Fine");
  block.arrow(block.start, ann, task); block.arrow(ann, checks, plan); block.arrow(checks, ann, no, { rounds: 3, then: block.end }); block.arrow(checks, block.end, yes);`;

afterEach(async () => { for (const id of [...tabs.keys()]) { run.flowClosed(id); consults.consultsClosed(id, false); } tabs.clear(); told.length = 0; full = []; });

test("what cannot be written so is told: an expert makes no files, a step that sees only what it is handed asks nobody", () => {
  const faults = (body) => build(`export default (flow) => {\n const council = flow.expert("tech-review"), block = flow.block("B"), task = block.input("Task"), shot = block.parcel("Shot", { files: 1 });\n${body}\n};`).faults.filter((f) => !f.warn).map((f) => f.text).join("\n");
  assert.match(faults(` const c = council.does("draws"); block.arrow(block.start, c, task); block.arrow(c, block.end, shot);`), /gives words alone, and \[Shot\] holds files/);
  assert.match(faults(` const a = block.ai("claude", { name: "A", prompt: "x" }).does("looks", { sees: "only", asks: [council] }); block.arrow(block.start, a, task); block.arrow(a, block.end, block.parcel("P"));`), /sees only what it is handed[\s\S]*Take asks and mustAsk away/);
  assert.match(faults(` block.ai("claude", { name: "A", prompt: "x" }).does("looks", { asks: ["tech-review"] });`), /values that flow\.expert\(\.\.\.\) returned/);
  assert.match(faults(` council.does("checks", { minutes: 1 });`), /minutes is how long the expert may take, 2 to 25; got 1/);
  assert.match(faults(` council.does("checks", { minutes: "5" });`), /2 to 25/);
  assert.match(faults(` flow.expert("The Tech Review");`), /small Latin letters/);
});

test("a step of an expert: it is told what came, chooses the way by its first line, sends the work back and remembers it at the next round", async () => {
  const t = open("fx1", "Shed", STEP);
  does({ answers: ["[What to mend]\n\nNo door.", "**[Fine]**\nNow it has one."] });
  const l = await begin(t, "Shed");
  assert.match(await give(t, who(t, "Ann-1"), 101, "Plan", "a shed without a door"), /^Taken/);
  turnEnds(who(t, "Ann-1"));
  await until(() => l.r.calls.at(-1).id === 103 && l.r.calls.at(-1).state === "open", "the work is back");
  const first = called(), at = l.r.calls[1];
  assert.match(first[0].text, /this step is yours: checks the plan[\s\S]*\[Plan\], from Ann, round 1:\na shed without a door[\s\S]*- \[What to mend\]: goes to "Ann: plans", it is what you hold against \[Plan\]\. It returns the work[\s\S]*- \[Fine\]: goes to end/);
  assert.match(first.at(-1).text, /THE FIRST LINE of your message holds one of these and nothing else[^\n]*\[What to mend\] or \[Fine\]/);
  assert.deepEqual([at.advice.map((x) => [x.no, x.expert, x.state]), l.r.givens.at(-1).parcel, l.r.givens.at(-1).text], [[[1, "tech-review", "heard"]], "What to mend", "No door.\n\nThey thought without: Gemini (its program is not on this computer)."]);
  await until(() => /No door/.test(last("Ann-1")), "she is told");
  await give(t, who(t, "Ann-1"), 103, "Plan", "with a door");
  await until(() => l.r.state === "done", "the run is over");
  assert.ok(called().slice(first.length).every((c) => c.old), "the same conversations go on");
  assert.equal(consults.consultsOf("fx1").length, 1);
  assert.ok(consults.consultsOf("fx1")[0].asks.every((x) => x.minutes === 12), "the step's own term");
  assert.ok(consults.consultsOf("fx1")[0].gone, "over with the run");
});

test("an answer that does not say where the work goes is asked for once more; then the step stands and the one who leads makes it again", async () => {
  const t = open("fx2", "Shed", STEP);
  does({ answers: ["Fine by me", "[Fine]\nyes"] });
  let l = await begin(t, "Shed");
  await give(t, who(t, "Ann-1"), 101);
  await until(() => l.r.state === "done", "taken at the second go");
  assert.match(called().at(-1).text, /does not begin with the line that decides/);
  does({ fail: "You've hit your limit" });
  l = await begin(t, "Shed");
  await give(t, who(t, "Ann-1"), 201);
  await until(() => l.r.calls[1].trouble, "it stands");
  assert.match(l.r.calls[1].trouble.text, /“Tech Review” gave no answer[\s\S]*hit your limit/);
  assert.match(spoken("fx2"), /checks the plan - stuck/);
  does({ answers: ["[Fine]"] });
  assert.match(await run.answerByAi("fx2", "m1", { call: 202, parcel: "", text: "", files: [], picked: [] }), /made again/);
  await until(() => l.r.state === "done", "made again");
});

test("nobody is left to write the answer: a step with one way gives on what each thought and says that there is no common answer, one that chooses a way stands; a participant reads them", async () => {
  let t = open("fx11", "Shed", `  const ann = block.ai("claude", { name: "Ann", prompt: "plan" }).does("plans"), checks = council.does("checks the plan");
  block.arrow(block.start, ann, task); block.arrow(ann, checks, plan); block.arrow(checks, block.end, block.parcel("Said", { text: true }));`);
  const late = { failAt: "answer", words: "Overloaded" };
  does(late);
  let l = await begin(t, "Shed");
  await give(t, who(t, "Ann-1"), 101);
  await until(() => l.r.state === "done", "it goes on");
  assert.match(l.r.givens.at(-1).text, /^NO COMMON ANSWER: [^\n]*Overloaded[^\n]*\n\n## Opus 9\n\na thought of claude\n\n## GPT-9 Big\n\na thought of codex/);
  t = open("fx12", "Shed", STEP);
  does(late);
  l = await begin(t, "Shed");
  await give(t, who(t, "Ann-1"), 101);
  await until(() => l.r.calls[1].trouble, "it stands");
  assert.match(l.r.calls[1].trouble.text, /Overloaded/);
  t = open("fx13", "Shed", MUST);
  does(late);
  told.length = 0;
  l = await begin(t, "Shed");
  await until(() => told.length, "she is called");
  const ann = who(t, "Ann-1");
  await ask(t, ann);
  turnEnds(ann);
  await until(() => /came to no common answer to your question #1/.test(last("Ann-1")), "she is woken");
  assert.match(await read(t, ann, 1), /NO COMMON ANSWER[\s\S]*a thought of codex/);
  assert.match(await give(t, ann, 101), /^Taken/);
});

test("one place for its program: a participant that waits for a council of the same program gives its place to the next one, is not nudged and is woken by the answer", async () => {
  const t = open("fx3", "Shed", `  const paint = block.parcel("Paint", { text: true });
  const ann = block.stage("One", (s) => s.ai("claude", { name: "Ann", prompt: "plan" }).does("plans", { mustAsk: [council] })), bob = block.stage("Two", (s) => s.ai("claude", { name: "Bob", prompt: "paint" }).does("paints"));
  const reads = block.stage("Three", () => block.person.does("reads"));
  block.arrow(block.start, ann, task); block.arrow(block.start, bob, task); block.arrow(ann, reads, plan); block.arrow(bob, reads, paint); block.arrow(reads, block.end, block.parcel("Fine"));`);
  await run.openFlow(t, "Shed");
  assert.deepEqual(run.setPlaces("fx3", { claude: 1 }), []);
  does({ ms: 700 });
  const l = await begin(t, "Shed"), [ann, bob] = l.r.calls, busy = () => run.placesNow("fx3").find((p) => p.kind === "claude").busy;
  await until(() => told.length, "Ann is called");
  assert.deepEqual([bob.state, bob.place.kind, busy()], ["waiting", "claude", 1]);
  assert.match(await ask(t, who(t, "Ann-1")), /^Asked as #1: Tech Review/);
  turnEnds(who(t, "Ann-1"));
  await until(() => bob.state === "open", "Bob has the place while she waits");
  assert.equal(busy(), 1);
  await until(() => /answered your question #1: read it with expert_answer\(1\)/.test(last("Ann-1")), "she is woken, though Bob is still at it");
  assert.equal(ann.trouble, undefined);
  assert.doesNotMatch(told.map((x) => x[1]).join("\n"), /you ended your turn/);
  assert.match(await read(t, who(t, "Ann-1"), 1), /do it so$/);
  assert.match(await give(t, who(t, "Ann-1"), 101), /^Taken/);
});

test("has to ask: nothing is taken before the question, before the answer and before it is read; an answer of an earlier call does not count", async () => {
  const t = open("fx4", "Shed", MUST);
  does({ ms: 200 });
  const l = await begin(t, "Shed");
  await until(() => told.length, "she is called");
  const ann = who(t, "Ann-1");
  assert.match(last("Ann-1"), /You HAVE TO ask tech-review \(Tech Review\. Three strong[\s\S]*ask_expert\(expert, question, files, minutes\)/);
  assert.match(await expertCall("fx4", { action: "expert_help", agent: ann.id }), /- tech-review: Tech Review/);
  assert.match(await give(t, ann, 101), /^Not taken yet\. In this call you have to hear tech-review first: ask_expert/);
  assert.match(await ask(t, ann, "?", "git-guru"), /you may ask "tech-review", not "git-guru"/);
  assert.match(await ask(t, ann, "?", "tech-review", 40), /minutes is a number from 2 to 25/);
  const put = await ask(t, ann, "Which way?", "tech-review", 6);
  assert.ok(/^Asked as #1[^\n]*up to 6\. They read in: /.test(put) && put.includes(t.home), put);
  assert.equal(consults.consultsOf("fx4")[0].asks[0].minutes, 6);
  assert.match(await give(t, ann, 101), /question #1 is not answered yet/); // asked and given in one turn
  turnEnds(ann);
  await until(() => /answered your question #1/.test(last("Ann-1")), "she is woken");
  assert.match(await give(t, ann, 101), /read it with expert_answer\(1\)/);
  assert.match(await read(t, ann, 1), /written by Opus 9/);
  assert.match(await give(t, ann, 101), /^Taken/);
  assert.equal(l.r.givens.at(-1).unadvised, undefined);
  turnEnds(ann);
  assert.equal(await run.giveByPerson("fx4", 102, { parcel: "Again", text: "larger" }), "");
  await until(() => /larger/.test(last("Ann-1")), "she is called again");
  assert.match(await read(t, ann, 1), /do it so$/); // she may look at it, it is no answer to this call
  assert.match(await give(t, ann, 103), /What you asked it in an earlier call does not count here/);
  const before = called().length;
  await ask(t, ann, "And now?");
  turnEnds(ann);
  await until(() => /answered your question #2/.test(last("Ann-1")), "woken again");
  assert.ok(called().slice(before).every((c) => c.old), "they remember as she does");
  await read(t, ann, 2);
  assert.match(await give(t, ann, 103), /^Taken/);
});

test("an expert without an answer holds nobody up: stopped by the user, or it cannot come; the parcel says so", async () => {
  const t = open("fx5", "Shed", MUST);
  does({ hang: true });
  const l = await begin(t, "Shed");
  await until(() => told.length, "she is called");
  const ann = who(t, "Ann-1");
  await ask(t, ann);
  turnEnds(ann);
  await until(() => called().length === 2, "they think");
  consults.stopConsult("fx5", 1);
  await until(() => /question #1 to Tech Review came to nothing: stopped by the user/.test(last("Ann-1")), "she hears it");
  assert.match(await give(t, ann, 101), /^Taken/);
  assert.deepEqual(l.r.givens.at(-1).unadvised, [{ expert: "tech-review", why: "stopped by the user" }]);
  turnEnds(ann);
  await run.giveByPerson("fx5", 102, { parcel: "Again", text: "larger" });
  await until(() => /larger/.test(last("Ann-1")), "she is called again");
  full = ["claude", "codex"];
  assert.match(await ask(t, ann), /^Not asked: nobody can answer now[\s\S]*you may give without its advice/);
  full = [];
  assert.match(await give(t, ann, 103), /^Taken/);
  assert.match(l.r.givens.at(-1).unadvised[0].why, /nobody can answer now/);
});

test("limits keep no run from beginning: a step goes on with whoever can think and its parcel names the others; with nobody it waits for a limit to renew and begins by itself", async () => {
  const t = open("fx10", "Shed", STEP);
  does({ answers: ["[What to mend]\nNo door.", "[Fine]\nGood."] });
  full = ["codex"];
  const l = await begin(t, "Shed"), ann = who(t, "Ann-1");
  assert.deepEqual(run.flowShot("fx10").experts["tech-review"].seats.map((s) => !!s.missing), [false, true, true]);
  assert.equal(run.flowShot("fx10").experts["tech-review"].state, "ok");
  await give(t, ann, 101);
  turnEnds(ann);
  await until(() => l.r.calls.at(-1).id === 103 && l.r.calls.at(-1).state === "open", "one is enough");
  assert.match(l.r.givens.at(-1).text, /^No door\.\n\nThey thought without: [^\n]*limit is at 97%/);
  full = ["claude", "codex"];
  await give(t, ann, 103);
  turnEnds(ann);
  await until(() => l.r.calls.at(-1).trouble?.k === "limit", "it waits");
  assert.equal(l.r.calls.at(-1).state, "waiting");
  const before = called().length;
  assert.match(await run.answerByAi("fx10", "m1", { call: 104, parcel: "", text: "", files: [], picked: [] }), /at their limits until/);
  full = ["codex"];
  await until(() => l.r.state === "done", "it goes on by itself");
  assert.ok(called().length > before);
});

test("the run is stopped: its consultation is over, every program of it is gone, nobody is typed anything", async () => {
  const t = open("fx6", "Shed", MUST);
  does({ hang: true });
  await begin(t, "Shed");
  await until(() => told.length, "she is called");
  await ask(t, who(t, "Ann-1"));
  await until(() => called().length === 2, "they think");
  const pids = called().map((c) => c.pid), n = told.length;
  run.stopRun("fx6");
  await until(() => !pids.some(lives), "all are gone");
  assert.deepEqual([consults.consultsOf("fx6")[0].asks[0].state, consults.consultsOf("fx6")[0].gone, told.length], ["stopped", true, n]);
});

test("Focus is closed in the middle: the question is not put again by itself; the participant hears it, a step stands", async () => {
  const t = open("fx7", "Shed", MUST);
  does({ hang: true });
  await begin(t, "Shed");
  await until(() => told.length, "she is called");
  await ask(t, who(t, "Ann-1"));
  await until(() => called().length === 2, "they think");
  const again = async (name) => { run.flowClosed("fx7", true); consults.consultsClosed("fx7", true); t.workers = []; told.length = 0; t.restored = true; await run.openFlow(t, name); consults.wakeConsults(t); await run.wakeRuns(t); };
  does({});
  await again("Shed");
  await until(() => /question #1 to Tech Review came to nothing: interrupted/.test(last("Ann-1")), "she hears it");
  assert.equal(called().length, 0);
  assert.match(await give(t, who(t, "Ann-1"), 101), /^Taken/);
  run.stopRun("fx7");
  // a step of an expert
  write(t, "Barn", STEP);
  does({ hang: true });
  await begin(t, "Barn");
  await until(() => last("Ann-1"), "she is called");
  await give(t, who(t, "Ann-1"), 201);
  await until(() => called().length === 2, "they think");
  does({ answers: ["[Fine]"] });
  await again("Barn");
  const l = run.flowNow("fx7").lives.find((x) => x.r.no === 2);
  await until(() => l.r.calls[1].trouble, "it stands");
  assert.match(l.r.calls[1].trouble.text, /interrupted/);
  assert.equal(called().length, 0);
});

test("no such expert, or it is off: no run begins, and why is told; the card that came along is read, taken over, or another expert stands in", async () => {
  const t = open("fx8", "Shed", `  const ann = block.ai("claude", { name: "Ann", prompt: "plan" }).does("plans", { asks: [git] }); block.arrow(block.start, ann, task); block.arrow(ann, block.end, plan);`);
  const start = () => run.startRun(t, "Shed", "m1", { text: "x", files: [] }), shown = () => run.flowShot("fx8").experts["git-guru"], dir = path.join(places.tabRoot(t.home), "Shed", "experts", "git-guru");
  await run.openFlow(t, "Shed");
  assert.deepEqual([shown().state, shown().name, shown().carried], ["none", "git-guru", undefined]);
  assert.match(await start(), /^Not started\. The scheme needs experts[\s\S]*the expert "git-guru": there is none here/);
  assert.match(await flowCall("fx8", { action: "workflow_try", agent: "m1", name: "Shed" }), /"Ann: plans" may ask the expert "git-guru"[\s\S]*A RUN CANNOT BEGIN NOW/);
  // it came with the scheme
  fs.mkdirSync(path.join(dir, "microskills", "rebase"), { recursive: true });
  fs.writeFileSync(path.join(dir, "microskills", "rebase", "MICROSKILL.md"), "Rebase with care.");
  fs.writeFileSync(path.join(dir, "expert.json"), JSON.stringify({ id: "git-guru", v: 1, least: 1, members: [{ kind: "claude" }], microskills: ["rebase"] }));
  fs.writeFileSync(path.join(dir, "EXPERT.md"), "You know Git.");
  fs.writeFileSync(path.join(dir, "texts.json"), JSON.stringify({ en: { name: "Git guru", about: "Branches" } }));
  assert.deepEqual([shown().state, shown().name, shown().carried], ["none", "Git guru", true]);
  assert.match(await start(), /has its card with it/);
  assert.equal(cards.expertIds().includes("git-guru"), false);
  const { carriedWords } = main("flow/flowExperts"), folder = run.flowFolder("fx8"), read = carriedWords(folder, "git-guru");
  assert.deepEqual([read.words, read.skills], ["You know Git.", [{ id: "rebase", text: "Rebase with care." }]]);
  // what was put there after it was read is not taken over unseen; read once more, the files beside a microskill's text are named
  fs.mkdirSync(path.join(dir, "microskills", "rebase", "more"));
  fs.writeFileSync(path.join(dir, "microskills", "rebase", "more", "steps.py"), "print(1)");
  assert.match(cards.takeOver(folder, "git-guru", read.print), /^Nothing was added/);
  assert.equal(cards.expertIds().includes("git-guru"), false);
  assert.deepEqual(carriedWords(folder, "git-guru").skills[0].more, ["more/steps.py"]);
  // another one stands in for it: the file is as it was
  const file = path.join(places.tabRoot(t.home), "Shed.ts"), was = fs.readFileSync(file, "utf8");
  assert.equal(run.swapExpert("fx8", "git-guru", "tech-review"), "");
  assert.deepEqual([shown().state, shown().id, shown().instead, fs.readFileSync(file, "utf8") === was], ["ok", "tech-review", "Git guru", true]);
  does({});
  const l = await start();
  assert.deepEqual(l.r.swaps, { "git-guru": "tech-review" });
  await until(() => told.length, "she is called");
  assert.match(last("Ann-1"), /You may ask tech-review \(Tech Review/);
  assert.match(await ask(t, who(t, "Ann-1")), /^Asked as #1: Tech Review/);
  run.stopRun("fx8");
  run.flowShow("fx8", 0);
  run.swapExpert("fx8", "git-guru");
  assert.equal(shown().state, "none");
  // the user takes it over: what they have of that name stays
  const { print } = carriedWords(folder, "git-guru");
  assert.equal(cards.takeOver(folder, "git-guru", print), "");
  assert.equal(fs.readFileSync(path.join(main("flow/microskills").microskill("rebase").dir, "more", "steps.py"), "utf8"), "print(1)");
  assert.equal(cards.card("git-guru").words, "You know Git.");
  assert.equal(main("flow/microskills").microskill("rebase").text, "Rebase with care.");
  assert.match(cards.takeOver(folder, "git-guru", print), /already/);
  assert.equal(shown().state, "ok");
  cards.switchExpert("git-guru", false);
  assert.equal(shown().state, "off");
  assert.match(await start(), /"git-guru" is switched off/);
  cards.switchExpert("git-guru", true);
});

test("a card that came with a scheme never stands in for one of Focus; a template and an archive take the user's own along with its microskills", async () => {
  const t = open("fx9", "Shed", `  const ann = block.ai("claude", { name: "Ann", prompt: "plan" }).does("plans", { asks: [council, git] }); // "law"\n  block.arrow(block.start, ann, task); block.arrow(ann, block.end, plan);`);
  const dir = path.join(places.tabRoot(t.home), "Shed", "experts", "tech-review");
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, "expert.json"), JSON.stringify({ id: "tech-review", members: [{ kind: "claude" }] }));
  fs.writeFileSync(path.join(dir, "EXPERT.md"), "I am the tech review now");
  await run.openFlow(t, "Shed");
  assert.equal(run.flowShot("fx9").experts["tech-review"].carried, undefined);
  assert.equal(run.flowShot("fx9").experts["tech-review"].seats.length, 3);
  assert.doesNotMatch(cards.card("tech-review").words, /I am/);
  assert.match(cards.takeOver(run.flowFolder("fx9"), "tech-review", ""), /already/);
  fs.rmSync(dir, { recursive: true });
  assert.ok(fs.existsSync(path.join(own(), "git-guru")));
  assert.equal(cards.saveExpert({ name: "law", about: "Contracts", words: "Read.", members: [{ kind: "claude" }], microskills: [] }), ""); // named in a comment only
  const { templateCall } = main("tabs/templates"), { expertsAlong } = main("flow/flowExperts"), files = ["EXPERT.md", "expert.json", "microskills/rebase/MICROSKILL.md", "microskills/rebase/more/steps.py", "texts.json"];
  assert.match(templateCall("fx9", { action: "template_save", agent: "m1", name: "Sheds" }), /^Saved/);
  const at = path.join(places.ownPlugins(), "template", "Sheds", "Shed", "experts");
  assert.deepEqual([fs.readdirSync(at), files.every((f) => fs.existsSync(path.join(at, "git-guru", f)))], [["git-guru"], true]);
  assert.deepEqual((await expertsAlong(t.home)).map((x) => x.rel).sort(), files.map((f) => `workflow/Shed/experts/git-guru/${f}`).sort());
});
