// A workflow told as code (window/flow/flowCode.ts): nothing of a scheme is left out, the code follows the scheme, what it says of its own is English, and how a run stands beside the lines.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { test } = require("node:test");
const { main } = require("./setup");

const { build } = main("flow/build");
const load = () => import("../out/window/flow/flowCode.js");
const EN = path.join(__dirname, "..", "plugins", "workflow", "en");
const schemes = fs.readdirSync(EN).map((f) => [f, build(fs.readFileSync(path.join(EN, f), "utf8")).scheme]);
/** Stages, a gate, programs that measure, judges side by side and one after the other, a team, one who only looks on, an expert, a step only a button leads to, a time for the answer, an answer that leads further back. */
const LONG = `export default (flow) => {
  const block = flow.block("Tour guide"), task = block.input("Task", { text: true, files: [0, 9] });
  const parcel = (name, content) => block.parcel(name, content), text = { text: true }, file = { text: true, files: 1, kind: "code" };
  const lead = block.ai("codex", { name: "GPT-writer", effort: "xhigh", prompt: "Write." });
  const plan = parcel("Plan", text), thin = parcel("Too thin", text), look = parcel("First look", text), good = parcel("Plan is good", text), other = parcel("Another plan", text), taken = parcel("Taken"), as = parcel("As it is"), notes = parcel("Notes", text);
  const plans = block.stage("Outline");
  const ann = plans.ai("claude", { name: "Ann", memory: "call", prompt: "Check." }), eye = plans.ai("gemini", { name: "Ben", memory: "call", prompt: "Look." });
  const makes = lead.does("makes the plan", { shows: [task] }), checks = ann.does("checks the plan"), looks = eye.does("reads it once", { sees: "only" });
  const settles = block.person.does("What to do with the plan"), accepts = block.person.does("Accept the plan", { shows: [plan, look] }), lists = ann.does("lists what is missing");
  block.arrow(block.start, makes, task); block.arrow(makes, checks, plan); block.arrow(makes, looks, plan); block.arrow(checks, makes, thin, { rounds: 3, then: settles }); block.arrow(checks, accepts, good); block.arrow(looks, accepts, look);
  block.arrow(settles, makes, other, { button: "Once more" }); block.arrow(settles, lists, as, { button: "Go by this one" }); block.arrow(accepts, makes, other, { button: "Change it" });
  block.stage("Wear and dirt");
  const guide = parcel("Guide text", file), red = block.review("Links are dead", { of: guide }), green = block.review("Links report", { of: guide }), count = block.review("Counted", { of: guide }), spell = block.review("Spelling", { of: guide });
  const bad = block.review("Faults", { of: guide }), clean = parcel("No faults", text), dull = block.review("Dull places", { of: guide }), bright = parcel("Reads well", text), back = parcel("Mend these", text), fine = parcel("All checked", text), wrong = parcel("The plan is wrong", text), change = parcel("Changes", text), later = parcel("Later"), done = parcel("Done");
  const writer = lead.does("writes the guide", { shows: [task, plan], microskills: [] }), links = block.code.gate("tries the links", { command: ["node", "links.js"], back: red, on: green });
  const counts = block.code.reviews("counts the words", { command: ["node", "count.js"], exit: () => ({}), gives: count }), spells = block.code.reviews("looks for typos", { command: ["node", "spell.js"], exit: () => ({}), gives: spell });
  const max = block.ai("claude", { name: "Max", prompt: "Judge." }), eve = block.ai("gemini", { name: "Eve", prompt: "Judge." }), kim = block.ai("codex", { name: "Kim", prompt: "Judge." });
  const facts = max.does("checks the facts", { shows: [task] }), style = block.team([eve, kim], { messages: 8 }).does("judge the style"), sums = block.join("sums up", { some: back, none: fine, reject: [bad, dull], pass: [clean, bright] });
  const reads = block.person.does("Read the guide", { shows: [guide], main: guide, wait: "12h", then: later });
  block.arrow(accepts, writer, taken, { button: "Accept" }); block.arrow(lists, writer, notes); block.arrow(writer, links, guide); block.arrow(links, writer, red, { rounds: 4, then: [counts, spells] });
  block.arrow(links, counts, green); block.arrow(links, spells, green); block.arrow(counts, facts, count); block.arrow(counts, style, count); block.arrow(spells, facts, spell); block.arrow(spells, style, spell);
  block.arrow(facts, sums, bad); block.arrow(facts, sums, clean); block.arrow(style, sums, dull); block.arrow(style, sums, bright); block.arrow(sums, writer, back, { rounds: 3, then: reads }); block.arrow(sums, reads, fine);
  block.arrow(reads, writer, change, { button: "Change it" }); block.arrow(reads, makes, wrong, { button: "Back to the plan" }); block.arrow(reads, block.end, later); block.arrow(reads, block.end, done, { button: "Accept" });
  block.result({ main: guide });
};`;
const words = (l) => [...l.p, ...(l.note ?? [])].map((p) => p.s).join("");
const text = (v) => v.tabs.map((t) => t.lines.map(words).join("\n")).join("\n\n");
const long = () => { const b = build(LONG); assert.deepEqual(b.faults.filter((f) => !f.warn), []); return b.scheme; };

test("every square and every arrow of a scheme stands in its code, and the code changes with them", async () => {
  const { flowCode, typeName, varName } = await load();
  for (const [name, scheme] of [...schemes, ["a long one", long()]]) {
    const v = flowCode(scheme), lines = v.tabs.filter((t) => t.id !== "common").flatMap((t) => t.lines).map((l) => ({ ...l, text: words(l) })), whole = text(v);
    const walk = (s, put) => {
      for (const q of s.squares) {
        assert.ok(lines.some((l) => l.squares.includes(q.id) && !l.stage && (l.text.includes(q.what) || (q.each && l.text.includes(varName(q.what))))), `${name}: the square ${q.id}`);
        if (q.each) walk(q.each.scheme, (x) => put({ ...s, squares: s.squares.map((y) => (y === q ? { ...q, each: { ...q.each, scheme: x } } : y)) }));
      }
      for (const a of s.arrows) {
        const from = s.squares.find((q) => q.id === a.from), on = lines.filter((l) => l.arrows.includes(a.id));
        assert.ok(on.some((l) => [a.button, a.parcel, typeName(a.parcel), varName(a.parcel), from?.what].some((x) => x && l.text.includes(x))), `${name}: the arrow ${a.id}`);
        assert.notEqual(text(flowCode(put({ ...s, arrows: s.arrows.filter((x) => x !== a) }))), whole, `${name}: without ${a.id}`);
        if (a.rounds) assert.notEqual(text(flowCode(put({ ...s, arrows: s.arrows.map((x) => (x === a ? { ...a, rounds: a.rounds + 5 } : x)) }))), whole, `${name}: the rounds of ${a.id}`);
      }
    };
    walk(scheme, (x) => x);
    for (const t of v.tabs) for (const l of t.lines) for (const p of l.p) if (p.to) assert.ok(v.anchors.has(p.to), `${name}: ${p.to}`);
  }
});

test("names made of the words of a scheme, and nothing but English besides them", async () => {
  const { flowCode, typeName, varName } = await load();
  assert.deepEqual(["GPT-writer", "Game mesh", "Wear and dirt", "3 ideas", "Task", "you"].map(varName), ["gptWriter", "gameMesh", "wearAndDirt", "_3Ideas", "task", "_you"]);
  assert.deepEqual(["Game mesh", "Wear and dirt", "the user's text"].map(typeName), ["GameMesh", "WearAndDirt", "TheUsersText"]);
  for (const [name, scheme] of [...schemes, ["a long one", long()]]) assert.doesNotMatch(text(flowCode(scheme)), /[\u0400-\u04FF]/, name);
  // of a scheme in Russian only its own names and words are Russian
  const ru = path.join(EN, "..", "ru");
  for (const f of fs.readdirSync(ru)) {
    const { scheme } = build(fs.readFileSync(path.join(ru, f), "utf8")), own = JSON.stringify(scheme).replace(/[^\p{L}\p{N}]+/gu, " ").toLowerCase();
    for (const w of text(flowCode(scheme)).match(/[\u0400-\u04FF]+/g)) for (const part of w.match(/[\u0400-\u042F]?[\u0430-\u045F]+/g) ?? []) assert.ok(own.includes(part.toLowerCase()), `${f}: ${part}`);
  }
});

test("the round of checks is written once: beside each other, one after another, a program between them", async () => {
  const { flowCode } = await load(), v = flowCode(long()), all = text(v);
  assert.match(all, /\.Gate\(tools\.Run\("node links\.js", "tries the links"\), returns: 3\)/);
  assert.match(all, /measure: \[tools\.Run\("node count\.js", "counts the words"\), tools\.Run\("node spell\.js", "looks for typos"\)\],/);
  assert.match(all, /\(eve \+ kim\)\.Judge\("judge the style"\)\]/);
  assert.match(all, /if \(you\.Pressed\("Go by this one"\)\)/);
  assert.match(all, /\.Or\("Back to the plan", back: plan\)/);
  assert.match(all, /var facts {3}= await All\(measure/);
  assert.match(all, /async Flow<GuideText> WearAndDirt\(Plan plan\) =>/);
  assert.equal(all.match(/static async Flow<T> Checked<T>/g).length, 1);
});

test("how a run stands beside the lines", async () => {
  const { codeStates, flowCode, lasted } = await load(), scheme = schemes.find(([f]) => f === "Bug fix.ts")[1], v = flowCode(scheme), { lines } = v.tabs[0], id = (what) => scheme.squares.find((q) => q.what === what).id;
  assert.deepEqual([4_000, 125_000, 39 * 60_000, 80 * 60_000, 7_200_000].map(lasted), ["4 s", "2 min 5 s", "39 min", "1 h 20 min", "2 h"]);
  const call = (n, what, more) => ({ id: 100 + n, square: id(what), n: 1, came: [], shows: [], state: "done", at: n * 1000, askedAt: n * 1000, doneAt: n * 1000 + 300_000, ...more }), given = (no, what, parcel) => ({ no, parcel, from: id(what), text: "", files: [], round: 1, at: no });
  const eyes = { thing: () => undefined, things: () => [], asks: () => false }, run = (calls, more) => ({ no: 1, state: "running", at: 0, givens: [given(1, "mends", "Patch"), given(2, "runs the tests", "Test report")], calls, counts: {}, boxes: {}, ...more });
  const at = (r, what) => codeStates(lines, scheme, r, eyes)[lines.findIndex((l) => l.squares.includes(id(what)))].mark;
  const one = run([call(1, "mends", { gave: 1 }), call(2, "runs the tests", { gave: 2 }), call(3, "reads the change", { state: "open", doneAt: undefined })]);
  assert.deepEqual(at(one, "mends"), { k: "ok", text: "5 min" });
  assert.deepEqual(at(one, "runs the tests"), { k: "ok", text: '"Test report", 5 min' });
  assert.deepEqual(at(one, "reads the change"), { k: "now", text: "now here", since: 3000 });
  assert.equal(at(one, "Accept the change"), undefined);
  assert.equal(at(run([call(1, "reads the change", { state: "open", trouble: { k: "limit", text: "14:30", at: 1 } })]), "reads the change").text, "usage limit until 14:30");
  assert.equal(at(run([call(1, "Accept the change", { state: "open" })]), "Accept the change").k, "wait");
  assert.equal(at(run([call(1, "mends", { state: "open" })], { state: "cut" }), "mends").text, "interrupted here");
  // the patch is made anew: what the tests said was of the one before
  assert.equal(at(run([call(1, "mends", { gave: 1 }), call(2, "runs the tests", { gave: 2 }), call(3, "mends", { n: 2, state: "open" })]), "runs the tests").k, "old");
  assert.deepEqual(codeStates(lines, scheme, undefined, eyes).filter((x) => Object.keys(x).length), []);
});

test("nothing was done in a call that was called off; who looks on spoke of an earlier version once that is made anew", async () => {
  const { codeStates, flowCode } = await load(), { scheme, faults } = build(`export default (flow) => {
  const block = flow.block("Cup"), task = block.input("Task", { text: true }), shape = block.parcel("Shape", { text: true }), done = block.parcel("Done");
  const maker = block.ai("codex", { name: "Maker", prompt: "m" }), eye = block.ai("claude", { name: "Eye", prompt: "look" }), makes = maker.does("shapes"), takes = block.person.does("Accept the shape", { shows: [shape] });
  eye.watches(shape, "looks at the shape");
  block.arrow(block.start, makes, task); block.arrow(makes, takes, shape); block.arrow(takes, block.end, done);
};`);
  assert.deepEqual(faults.filter((f) => !f.warn), []);
  const { lines } = flowCode(scheme).tabs[0], made = scheme.squares.find((q) => q.what === "shapes").id, [{ id: looks }] = scheme.watchers;
  const at = (...calls) => codeStates(lines, scheme, { no: 1, state: "running", at: 0, givens: [], counts: {}, boxes: {}, calls: calls.map(([square, more], i) => ({ id: 101 + i, square, n: 1, came: [], shows: [], state: "done", at: 1, ...more })) }, { thing: () => undefined, things: () => [], asks: () => false })[lines.findIndex((l) => l.squares.includes(looks))].mark?.k;
  assert.equal(at([made], [looks]), "ok");
  assert.equal(at([made], [looks, { off: true }], [made, { state: "open" }]), undefined);
  assert.equal(at([made], [looks], [made, { state: "open" }]), "old");
});

test("two of one name, each inside of a \"for each\" of its own, are two in the code", async () => {
  const each = (name, of, kind, what) => `block.each("${name}", { of: ${of}, atOnce: 1 }, (one) => { const ann = one.ai("${kind}", { name: "Ann", prompt: "x" }), writes = ann.does("${what}"), text = one.parcel("${what} text", { text: true }); one.arrow(one.start, writes, one.item); one.arrow(writes, one.end, text); })`;
  const { flowCode } = await load(), { scheme, faults } = build(`export default (flow) => {
  const block = flow.block("Book"), task = block.input("Task", { text: true });
  const first = ${each("Parts", "task", "claude", "drafts")}, second = ${each("Chapters", "first.all", "gemini", "polishes")};
  block.arrow(block.start, first, task); block.arrow(first, second, first.all); block.arrow(second, block.end, second.all);
};`);
  assert.deepEqual(faults.filter((f) => !f.warn).map((f) => f.text), []);
  const all = flowCode(scheme).tabs[0].lines.flatMap((l) => l.p).filter((p) => p.sq && ["claude", "gemini"].includes(p.c));
  assert.deepEqual(all.map((p) => p.c), ["claude", "gemini"]);
});
