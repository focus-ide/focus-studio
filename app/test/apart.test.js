// A step that sees only what it was handed (sees: "only"): what it is told, what lies in its folder, where its program starts, what is said past it.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { test } = require("node:test");
const { addTab, main, tmp } = require("./setup");

// no program of an AI starts and none of a scheme: what an AI is told is kept
const members = main("members/memberLifecycle"), input = main("members/terminalInput"), processes = main("core/processes"), told = [];
const starts = [];
members.startMember = (m) => { m.pty = { pid: 0, write() {}, kill() {} }; m.up = true; m.sentAt = Date.now(); starts.push([m.name, m.worker.home, m.session, m.worker.rules]); };
members.stopMember = (m) => { m.pty = undefined; return []; };
members.conversationAt = (m) => (m.session ? 1 : undefined);
input.memberSend = (m, text) => told.push([m.name, text]);
processes.findExecutable = () => "claude.exe";
main("members/codexProgram").findCodex = () => "codex.exe";
const { build, callView } = main("flow/build"), { givenOf } = main("flow/engine");
main("flow/scheme").openScheme = async (_home, file, as) => {
  const source = as ?? fs.readFileSync(file, "utf8"), b = build(source);
  return { ...b, file, source, end() {}, code: async (on, r, call, given) => ({ value: b.handlers[on].get(call.square)?.(callView(call, call.came.map((c) => givenOf(r, c.given)), r.givens), given) }) };
};
const run = main("flow/run"), places = main("flow/places"), { wordless } = main("flow/apart");
const scheme = (body) => build(`export default (flow) => {\n  const block = flow.block("B");\n${body}\n};`), errors = (b) => b.faults.filter((f) => !f.warn).map((f) => f.text);
const until = async (ok) => { for (let i = 0; i < 400 && !ok(); i++) await new Promise((go) => setTimeout(go, 10)); assert.ok(ok()); };
const given = (id, m, call, g) => run.giveByWorker(id, m.id, call, { parcel: "", text: "", files: [], picked: [], cannot: "", ...g });
const all = (dir) => fs.readdirSync(dir, { recursive: true, withFileTypes: true }).filter((e) => e.isFile()).map((e) => path.join(e.parentPath, e.name));

/** A picture of a chunk with words and of one with its data. */
const chunk = (type, data) => { const b = Buffer.alloc(12 + data.length); b.writeUInt32BE(data.length); b.write(type, 4, "latin1"); data.copy(b, 8); return b; };
const png = (words, data) => Buffer.concat([Buffer.from("89504e470d0a1a0a", "hex"), chunk("IHDR", Buffer.alloc(13)), chunk("tEXt", Buffer.from(`Prompt\0${words}`)), chunk("IDAT", Buffer.from(data)), chunk("IEND", Buffer.alloc(0))]);

const TELEPHONE = `export default (flow) => {
  const block = flow.block("Broken telephone");
  const line = block.input("The first line", { text: true }), drawn = block.parcel("First picture", { files: 1, kind: "image" }), words = block.parcel("Description", { text: true }), again = block.parcel("Second picture", { files: 1, kind: "image" });
  const blur = block.parcel("Unclear", { text: true });
  const anna = block.ai("codex", { name: "Anna", prompt: "Draw what the line says." }).does("draws the line", { shows: [line] });
  const { vera, boris } = (() => { const s = { sees: "only" };
    return { vera: block.ai("claude", { name: "Vera", prompt: "Describe the picture in one sentence. The style: workflow/Telephone/style.md" }).does("describes", s), boris: block.ai("codex", { name: "Boris", prompt: "Draw by [Description]." }).does("draws by the words", s) }; })();
  const reads = block.person.does("compares", { shows: [line, drawn, again] }), ok = block.parcel("Fine");
  block.arrow(block.start, anna, line); block.arrow(anna, vera, drawn); block.arrow(vera, boris, words); block.arrow(boris, reads, again);
  block.arrow(reads, boris, blur, { button: "Once more", rounds: 3, then: block.end }); block.arrow(reads, block.end, ok, { button: "Fine" });
};`;
const FIRST = "ZEBRA-ONE", CHAT = "OTTER-TWO", ALL = "HERON-THREE", OWN = "BLUER-FOUR", QUESTION = "LYNX-SIX";

test("broken telephone: the second artist finds neither the first line nor words to others, in no place Focus makes for it; what is said to it itself is there", async () => {
  const id = "ap1", t = addTab(id, [["m1", "claude", "John"]]);
  fs.mkdirSync(path.join(places.tabRoot(t.home), "Telephone"), { recursive: true });
  fs.writeFileSync(path.join(places.tabRoot(t.home), "Telephone.ts"), TELEPHONE);
  fs.writeFileSync(path.join(places.tabRoot(t.home), "Telephone", "style.md"), "dry");
  let l = await run.startRun(t, "Telephone", "m1", { text: `a cat on a roof, ${FIRST}`, files: [] });
  assert.equal(typeof l, "object", String(l));
  const who = (name) => t.workers.find((m) => m.name === `${name}-1`), call = (square) => l.r.calls.filter((c) => c.square === square).at(-1), last = (name) => told.filter((x) => x[0] === `${name}-1`).at(-1)?.[1] ?? "", heard = [];
  await until(() => last("Anna"));
  assert.match(last("Anna"), new RegExp(FIRST));
  const first = path.join(l.dir, `call-${l.r.calls[0].id}`, "zebra-roof.png");
  fs.writeFileSync(first, png(FIRST, "one"));
  assert.match(await given(id, who("Anna"), l.r.calls[0].id, { parcel: "First picture", files: [first] }), /^Taken/);

  // the one who describes: a picture without its name and without what a program wrote into it, and the file its own task names
  await until(() => last("Vera"));
  const vera = call("Vera/describes"), home = who("Vera").worker.home;
  assert.ok(home && !home.startsWith(t.home) && fs.existsSync(home));
  assert.deepEqual(all(home).map((f) => path.basename(f)).sort(), ["1.md", "2.png"]);
  assert.equal(fs.readFileSync(path.join(home, "2.png")).includes(FIRST), false);
  assert.ok(who("Vera").worker.rules.includes(path.join(home, "1.md")));
  assert.match(await given(id, who("Vera"), vera.id, { parcel: "Description", text: "" }), /the text is empty/);
  assert.match(await given(id, who("Vera"), vera.id, { parcel: "Second picture", text: "x" }), /It gives one of: \[Description\] - a text\.$/);
  // a question of it: the one who leads hears that the step is closed
  await given(id, who("Vera"), vera.id, { cannot: `what is it, ${QUESTION}?` });
  assert.match(main("chat/chatState").tabState(id).msgs.at(-1).text, /The step is closed: it sees only what it is handed/);
  await run.answerByAi(id, "m1", { call: vera.id, parcel: "", text: "say what you see", files: [], picked: [] });
  assert.match(await given(id, who("Vera"), vera.id, { parcel: "Description", text: `A cat. It lies in ${path.join(l.dir, "call-101", "zebra-roof.png")}` }), /^Taken/);

  // the second artist; while it works something is said elsewhere, to all, and to it
  await until(() => last("Boris"));
  const boris = call("Boris/draws by the words"), at = who("Boris").worker.home, seen = () => [...told.filter((x) => x[0] === "Boris-1").map((x) => x[1]), ...heard, ...starts.filter((x) => x[0] === "Boris-1").map((x) => x[3])];
  assert.match(last("Boris"), /MATERIAL 1, \[Description\]:\nA cat\. It lies in \(a file elsewhere\)/); // its own job speaks of that parcel by its name
  assert.equal(await run.sayByPerson(id, l.r.no, "Anna/draws the line", undefined, `for the first one: ${CHAT}`), "");
  assert.equal((await run.tellByPerson(id, [l.r.no], `to all: ${ALL}`))[0].why, undefined);
  assert.match(await run.tellRuns(id, "m1", { runs: [], text: `and ${ALL} once more`, quote: "", files: [], item: "", allow: [] }), /does not reach the steps that see only what they are handed: "describes", "draws by the words"/);
  const shot = run.flowShot(id);
  assert.deepEqual([shot.hears[l.r.no], shot.deaf[l.r.no]], [[who("Boris").id], [who("Boris").id]]);
  const out = path.join(at, "mine.png");
  fs.writeFileSync(out, png("mine", "two"));
  assert.equal(who("Boris").worker.talk.due(), false); // words to all are nothing to type to it, nor do they hold its work up
  const pic = path.join(t.home, "zebra-note.png");
  fs.writeFileSync(pic, png(CHAT, "note"));
  assert.equal(await run.sayByPerson(id, l.r.no, "Boris/draws by the words", boris.id, `make it ${OWN}, see zebra-note.png`, [{ path: pic }]), "");
  assert.equal(who("Boris").worker.talk.due(), true);
  heard.push(await given(id, who("Boris"), boris.id, { parcel: "Second picture", files: [out] }));
  assert.match(heard.at(-1), new RegExp(`^Not taken yet[^]*${OWN}, see \\d\\.png`));
  heard.push(run.sayByWorker(id, who("Boris").id, boris.id, "", false), await given(id, who("Boris"), boris.id, { parcel: "Second picture", files: [path.join(at, "none.png")] }), await given(id, who("Boris"), boris.id, { parcel: "Second picture", files: [first] }));

  // Focus is closed in the middle of its call: its folder stays, it goes on in the conversation it had
  who("Boris").session = "s-boris";
  run.flowClosed(id, true);
  t.workers = [];
  t.restored = true;
  await run.wakeRuns(t);
  l = run.flowNow(id).lives[0];
  await until(() => t.workers.length && last("Boris").includes("Focus was closed"));
  assert.deepEqual([who("Boris").worker.home, who("Boris").session, fs.existsSync(out)], [at, "s-boris", true]);
  assert.match(last("Boris"), new RegExp(OWN));
  // ... and with its conversation gone it gets the call anew, not the task of the run
  who("Boris").session = undefined;
  assert.match(await given(id, who("Boris"), boris.id, { parcel: "Second picture", files: [out] }), /^Taken/);
  assert.equal(l.r.givens.at(-1).files[0].path, path.join(l.dir, `call-${boris.id}`, "mine.png"));

  // it comes back: a new conversation in a new folder with its last work, what was said to that, and what it had kept beside it
  fs.writeFileSync(path.join(at, "layers.txt"), "layers"); fs.mkdirSync(path.join(at, "tmp"), { recursive: true }); fs.writeFileSync(path.join(at, "tmp", "try.txt"), "try");
  const back = l.r.calls.at(-1);
  assert.equal(await run.giveByPerson(id, back.id, { parcel: "Unclear", text: "the tail is missing" }), "");
  await until(() => call("Boris/draws by the words") !== boris && call("Boris/draws by the words").state === "open");
  const now = who("Boris").worker.home, text = last("Boris");
  assert.notEqual(now, at);
  assert.equal(who("Boris").session, undefined);
  assert.match(text, /YOUR WORK so far[^]*\d\.png[^]*before[^]*the tail is missing/);
  assert.match(text, new RegExp(OWN));
  assert.deepEqual(all(path.join(now, "before")).map((f) => path.basename(f)), ["layers.txt"]);
  // nowhere: in what it was told, in the answers of Focus's tools, in its rules, in its folder
  const places_ = [...seen(), ...all(now).map((f) => `${f}\n${fs.readFileSync(f, "latin1")}`)].join("\n");
  for (const w of [FIRST, CHAT, ALL, QUESTION, "zebra", "Broken telephone", "Telephone", "Anna", "Vera", "The first line", "First picture", "round", t.home, path.join("workflow", "runs"), l.dir]) {
    const m = new RegExp(`(?<!\\p{L})${w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?!\\p{L})`, "iu").exec(places_);
    assert.equal(m && places_.slice(Math.max(0, m.index - 200), m.index + 80), null, w);
  }
  assert.equal(places_.includes(OWN), true);

  // the folder of the call that is over goes, once nothing stands in it; what was made beside the work stays in the run
  run.flowLimits();
  await until(() => !fs.existsSync(at));
  assert.deepEqual([fs.existsSync(path.join(l.dir, `call-${boris.id}`, "layers.txt")), fs.existsSync(path.join(l.dir, `call-${boris.id}`, "tmp"))], [true, false]);
  assert.equal(fs.existsSync(now), true);
  // a run that is stopped keeps what was made in it
  fs.writeFileSync(path.join(now, "half.txt"), "half");
  run.stopRun(id, "m1");
  await until(() => !fs.existsSync(now));
  assert.equal(fs.existsSync(path.join(l.dir, `call-${call("Boris/draws by the words").id}`, "half.txt")), true);
});

test("its program starts in the folder apart, with rights to that alone, trusted as the tab is; the precise tools look there", () => {
  const { homeOf } = main("tabs/tabs"), { workDirs } = main("members/startCommon"), src = (f) => fs.readFileSync(path.join(__dirname, "..", "out", "main", "members", `${f}.js`), "utf8");
  const t = addTab("ap2", [["m1", "claude", "John"]]), m = { ...t.members[0], tab: t, worker: { home: path.join(tmp, "apart-x"), dirs: () => [], dir: path.join(t.home, "workflow", "runs", "1") } };
  assert.deepEqual([homeOf(m), homeOf(t.members[0]), workDirs(m)], [m.worker.home, t.home, []]);
  for (const f of ["startClaude", "startCodex", "startGemini"]) assert.doesNotMatch(src(f), /cwd: (m\.)?tab\.home/);
});

test("sees: of a square, a stage, a for each; its memory, a folder that is read where it lies", () => {
  const head = `const task = block.input("Task", { text: true }), a = block.parcel("A", { text: true }), b = block.parcel("B", { text: true });`, ann = (o = "") => `const ann = block.ai("claude", { name: "Ann", prompt: "x"${o} });`;
  const line = (sees, more = "") => `${head} ${ann(more)} const one = ann.does("one"${sees}), two = ann.does("two"${sees}); block.arrow(block.start, one, task); block.arrow(one, two, a); block.arrow(two, block.end, b);`;
  const ok = scheme(line(', { sees: "only" }'));
  assert.deepEqual([errors(ok), ok.scheme.squares.map((q) => q.sees), ok.scheme.ais[0].memory, ok.faults.filter((f) => /remembers nothing/.test(f.text)).length], [[], ["only", "only"], "call", 0]);
  assert.match(errors(scheme(line(', { sees: "only" }', ', memory: "run"')))[0], /memory: "run" does not go here: "one" sees only what it is handed/);
  assert.match(errors(scheme(line(', { sees: "all" }')))[0], /sees is "only"/);
  const mixed = (more) => scheme(`${head} ${ann(more)} const one = ann.does("one", { sees: "only" }), two = ann.does("two"); block.arrow(block.start, one, task); block.arrow(one, two, a); block.arrow(two, block.end, b);`);
  assert.match(errors(mixed(""))[0], /"Ann" does "two" too, which sees everything/);
  assert.deepEqual(errors(mixed(', memory: "call"')), []);
  const staged = scheme(`${head} block.stage("Open"); ${ann()} const one = ann.does("one"); block.stage("Shut", { sees: "only" }, (stage) => { const bob = stage.ai("codex", { name: "Bob", prompt: "y" }).does("two"); const p = block.person.does("looks"), ok = block.parcel("Ok"); block.arrow(block.start, one, task); block.arrow(one, bob, a); block.arrow(bob, p, b); block.arrow(p, block.end, ok); });`);
  assert.deepEqual([errors(staged), staged.scheme.squares.map((q) => q.sees)], [[], [undefined, "only", undefined]]);
  const each = scheme(`${head} ${ann()} const list = ann.does("lists"); const e = block.each("Icons", { of: a, sees: "only" }, (one) => { const icon = one.parcel("Icon", { text: true }), d = one.ai("codex", { name: "Dan", prompt: "z" }).does("draws"); one.arrow(one.start, d, one.item); one.arrow(d, one.end, icon); }); block.arrow(block.start, list, task); block.arrow(list, e, a); block.arrow(e, block.end, e.all);`);
  assert.deepEqual([errors(each), each.scheme.squares[1].each.scheme.squares[0].sees, each.scheme.squares[0].sees], [[], "only", undefined]);
  const folder = scheme(`const dir = block.input("Project", { folder: true }), a = block.parcel("A", { text: true }); ${ann()} const one = ann.does("one", { sees: "only" }); block.arrow(block.start, one, dir); block.arrow(one, block.end, a);`);
  assert.match(errors(folder)[0], /\[Project\] is a folder that is read where it lies/);
});

test("a picture loses the words in it, a photo keeps which way up it is", () => {
  const b = png("a secret", "data"), out = wordless(b);
  assert.deepEqual([out.includes("a secret"), out.includes("data"), wordless(out).equals(out)], [false, true, true]);
  const seg = (n, data) => Buffer.concat([Buffer.from([0xff, n, (data.length + 2) >> 8, (data.length + 2) & 255]), data]), exif = Buffer.concat([Buffer.from("Exif\0\0II*\0", "latin1"), Buffer.from([8, 0, 0, 0, 1, 0, 0x12, 1, 3, 0, 1, 0, 0, 0, 6, 0, 0, 0, 0, 0, 0, 0]), Buffer.from("a secret")]);
  const jpg = Buffer.concat([Buffer.from([0xff, 0xd8]), seg(0xe0, Buffer.from("JFIF")), seg(0xe1, exif), seg(0xfe, Buffer.from("a secret")), Buffer.from([0xff, 0xda]), Buffer.from("scan")]), plain = wordless(jpg);
  assert.deepEqual([plain.includes("a secret"), plain.includes("JFIF"), plain.includes("scan"), wordless(plain).equals(plain)], [false, true, true, true]);
  assert.equal(plain[plain.indexOf("Exif") + 6 + 8 + 2 + 9], 6);
});

/** A run of a scheme with these squares; ask: the last words typed to one of its AIs. */
async function begun(id, body) {
  const t = addTab(id, [["m1", "claude", "John"]]);
  fs.mkdirSync(places.tabRoot(t.home), { recursive: true });
  fs.writeFileSync(path.join(places.tabRoot(t.home), "Work.ts"), `export default (flow) => {\n  const block = flow.block("Work");\n${body}\n};`);
  const from = told.length, l = await run.startRun(t, "Work", "m1", { text: "the whole task", files: [] });
  assert.equal(typeof l, "object", String(l));
  const who = (name) => t.workers.find((m) => m.name.startsWith(name)), calls = () => l.r.calls.concat(l.r.calls.flatMap((c) => (c.subs ?? []).flatMap((x) => x.run?.calls ?? [])));
  /** The call that stands open at a square, once it is there and typed. */
  const open = async (square) => { let c; await until(() => (c = calls().find((x) => x.square === square && x.state === "open" && x.askedAt)) && told.slice(from).some(([, text]) => text.includes(`Call ${c.id}:`))); return { c, text: told.slice(from).filter(([, text]) => text.includes(`Call ${c.id}:`)).at(-1)[1] }; };
  return { t, l, who, open };
}

test("a series comes back: its things under the names they have in the folder, and under their own again in the run; answers brought together come without the names of those who gave them", async () => {
  const { t, l, who, open } = await begun("ap3", `  const task = block.input("Task", { text: true }), icons = block.parcel("Icons", { series: true, files: [2, 2], kind: "image" }), redo = block.parcel("Redo", { revise: icons, text: true }), fine = block.parcel("Fine", { text: true });
  const bad1 = block.parcel("Bad one", { revise: icons, text: true }), bad2 = block.parcel("Bad two", { revise: icons, text: true });
  const dan = block.ai("codex", { name: "Dan", prompt: "Draw the icons." }).does("draws", { sees: "only" });
  const eve = block.ai("claude", { name: "Eve", prompt: "Look." }).does("looks"), kim = block.ai("claude", { name: "Kim", prompt: "Look too." }).does("looks too");
  const sum = block.join("sums up", { some: redo, none: fine });
  block.arrow(block.start, dan, task); block.arrow(dan, eve, icons); block.arrow(dan, kim, icons); block.arrow(eve, sum, bad1); block.arrow(kim, sum, bad2);
  block.arrow(sum, dan, redo, { rounds: 2, then: block.end }); block.arrow(sum, block.end, fine);`);
  const first = await open("Dan/draws"), home = who("Dan").worker.home, put = (dir, name, s) => { const f = path.join(dir, name); fs.writeFileSync(f, png(name, s)); return f; };
  assert.match(first.text, /MATERIAL 1:\nthe whole task/);
  assert.match(await given("ap3", who("Dan"), first.c.id, { parcel: "Icons", files: [put(home, "crown.png", "h"), put(home, "boots.png", "b")] }), /^Taken/);
  const e = await open("Eve/looks"), k = await open("Kim/looks too"), note = put(path.join(l.dir, `call-${e.c.id}`), "eve-shot.png", "note");
  assert.match(await given("ap3", who("Eve"), e.c.id, { parcel: "Bad one", text: `the brim is torn, see ${note}`, picked: [1] }), /^Taken/);
  assert.match(await given("ap3", who("Kim"), k.c.id, { parcel: "Bad two", text: "too dark", picked: [1] }), /^Taken/);
  const again = await open("Dan/draws"), at = who("Dan").worker.home;
  for (const w of ["Eve", "Kim", "Bad one", "sums up", "crown", "boots", "eve-shot", t.home]) assert.equal(again.text.includes(w), false, `${w}: ${again.text}`);
  assert.match(again.text, /the brim is torn, see \(a file elsewhere\)\n\ntoo dark/);
  const one = /named as they are here: (\d+)\. The others/.exec(again.text)[1];
  assert.equal(fs.readFileSync(path.join(at, `${one}.png`)).includes("crown.png"), false);
  assert.match(await given("ap3", who("Dan"), again.c.id, { parcel: "Icons", files: [put(at, "new.png", "h2")] }), new RegExp(`only these were returned: ${one};[^]*Missing: ${one}\\.$`));
  assert.match(await given("ap3", who("Dan"), again.c.id, { parcel: "Icons", files: [put(at, `${one}.png`, "h2")] }), /^Taken/);
  assert.deepEqual(l.r.givens.at(-1).files.map((f) => f.name), ["crown.png", "boots.png"]);
  run.stopRun("ap3", "m1");
});

test("a for each that comes back: every thing is told what was said of it, not of the others", async () => {
  const { l, who, open } = await begun("ap4", `  const task = block.input("Task", { text: true }), list = block.parcel("List", { text: true }), ok = block.parcel("Ok");
  const writes = block.ai("claude", { name: "Ann", prompt: "List." }).does("lists");
  const each = block.each("Lines", { of: list, atOnce: 2, sees: "only" }, (one) => { const line = one.parcel("Line", { text: true }), dan = one.ai("codex", { name: "Dan", prompt: "Write." }).does("writes"); one.arrow(one.start, dan, one.item); one.arrow(dan, one.end, line); });
  const redo = block.parcel("Redo", { revise: each.all, text: true }), reads = block.person.does("reads", { shows: [each.all] });
  block.arrow(block.start, writes, task); block.arrow(writes, each, list); block.arrow(each, reads, each.all); block.arrow(reads, each, redo, { button: "Redo", rounds: 3, then: block.end }); block.arrow(reads, block.end, ok, { button: "Ok" });`);
  assert.match(await given("ap4", who("Ann"), (await open("Ann/lists")).c.id, { parcel: "List", text: "raven\nmagpie" }), /^Taken/);
  const subs = () => l.r.calls.filter((c) => c.square === "each/Lines").at(-1).subs, workers = () => l.tab.workers.filter((m) => m.name.startsWith("Dan"));
  await until(() => subs()?.every((x) => x.run?.calls[0]?.askedAt));
  for (const x of subs()) { const id = x.run.calls[0].id, m = workers().find((y) => told.some(([n, text]) => n === y.name && text.includes(`Call ${id}:`)) && y.worker.seat.endsWith(`# ${x.key}`)); assert.match(await given("ap4", m, id, { parcel: "Line", text: `about ${x.key}` }), /^Taken/); }
  const back = await (async () => { await until(() => l.r.calls.at(-1).square === "/reads" && l.r.calls.at(-1).state === "open"); return l.r.calls.at(-1); })();
  assert.equal(await run.giveByPerson("ap4", back.id, { parcel: "Redo", text: "raven: longer\nmagpie: shorter\nboth drier", picked: [1, 2] }), "");
  await until(() => subs().every((x) => x.run?.calls[0]?.askedAt) && subs()[0].run.calls[0].id > back.id);
  const says = (x) => told.filter(([, text]) => text.includes(`Call ${x.run.calls[0].id}:`)).at(-1)[1];
  assert.match(says(subs()[0]), /Made of it before: \d+\.\w+\. What was said to that:\nraven: longer\nboth drier/);
  assert.deepEqual([says(subs()[0]).includes("magpie"), says(subs()[1]).includes("raven"), says(subs()[1]).includes("magpie: shorter")], [false, false, true]);
  run.stopRun("ap4", "m1");
});

test("a judge that sees only what it was handed: each time it names all it sees, without numbers; what it said of an earlier version has had its day", async () => {
  const { l, who, open } = await begun("ap5", `  const task = block.input("Task", { text: true }), text = block.parcel("Text", { text: true }), bad = block.review("Remarks", { of: text }), good = block.parcel("Good");
  const ann = block.ai("claude", { name: "Ann", prompt: "Write." }).does("writes", { shows: [task] }), eve = block.ai("claude", { name: "Eve", prompt: "Judge it." }).does("judges", { sees: "only" });
  block.arrow(block.start, ann, task); block.arrow(ann, eve, text); block.arrow(eve, ann, bad, { rounds: 3, then: block.end }); block.arrow(eve, block.end, good);`);
  const { pointsOf } = main("flow/case"), states = () => pointsOf(l.s, l.r).map((x) => [x.what, x.state]), ann = async (text) => given("ap5", who("Ann"), (await open("Ann/writes")).c.id, { parcel: "Text", text });
  assert.match(await ann("one"), /^Taken/);
  const first = await open("Eve/judges");
  assert.match(first.text, /MATERIAL 1:\none[^]*\[Remarks\]: a text and points: remarks on MATERIAL 1/);
  assert.match(await given("ap5", who("Eve"), first.c.id, { parcel: "Remarks", points: [{ id: 1, state: "fixed" }] }), /You have no numbers of remarks here/);
  assert.match(await given("ap5", who("Eve"), first.c.id, { parcel: "Remarks", points: [{ what: "too short" }] }), /^Taken/);
  assert.match((await open("Ann/writes")).text, /Open remarks:[^]*too short/); // the one who writes sees the case as ever
  assert.match(await ann("one and two"), /^Taken/);
  const next = await open("Eve/judges");
  assert.deepEqual([next.text.includes("too short") && !/YOUR WORK so far/.test(next.text), next.text.includes("the whole task")], [false, false]);
  assert.match(await given("ap5", who("Eve"), next.c.id, { parcel: "Remarks", points: [{ what: "no end" }] }), /^Taken/);
  assert.deepEqual(states(), [["too short", "fixed"], ["no end", "open"]]);
  run.stopRun("ap5", "m1");
});

test("the folder apart: what it made there itself is never taken for what it was handed, and is kept - beside, in what it had from before, in a copy it worked on", () => {
  const { bring, bringAll, bringBefore, dissolve, madeThere } = main("flow/apart"), src = path.join(tmp, "src-own"), kept = (n) => path.join(tmp, `kept-${n}`), c = { id: 1 }, put = (f, text) => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, text); return f; };
  const one = bring(c, put(path.join(src, "a.png"), "first")), at = path.dirname(one);
  put(path.join(at, "2.png"), "its own draft");
  const two = bring(c, put(path.join(src, "b.png"), "second"));
  assert.deepEqual([path.basename(one), path.basename(two), fs.readFileSync(two, "utf8"), madeThere(c)], ["1.png", "3.png", "second", 1]);
  const [model] = bringAll(c, ["m.gltf", "m.bin"].map((n) => ({ name: n, path: put(path.join(src, "m", n), n), kind: "model", size: 1 })));
  put(path.join(path.dirname(model.path), "notes.txt"), "beside the model");
  put(one, "worked on");
  put(path.join(at, "scene.txt"), "v1");
  assert.equal(dissolve(c, kept(1)), true);
  assert.deepEqual(["2.png", "1.png", "4/notes.txt", "scene.txt", "3.png", "4/m.bin"].map((f) => { try { return fs.readFileSync(path.join(kept(1), f), "utf8"); } catch { return undefined; } }), ["its own draft", "worked on", "beside the model", "v1", undefined, undefined]);
  // the next call has it from before; what it does to it there is what the one after that finds
  const d = { id: 2 }, before = bringBefore(d, { ...c, apart: undefined }, kept(1), ["2.png"]);
  assert.deepEqual([fs.existsSync(path.join(before, "2.png")), fs.readFileSync(path.join(before, "scene.txt"), "utf8")], [false, "v1"]);
  put(path.join(before, "scene.txt"), "v2");
  const e = { id: 3 };
  assert.equal(fs.readFileSync(path.join(bringBefore(e, d, kept(2), []), "scene.txt"), "utf8"), "v2");
  dissolve(d, kept(2));
  assert.equal(fs.readFileSync(path.join(kept(2), "scene.txt"), "utf8"), "v2");
  dissolve(e, kept(3));
});

test("the folder apart: a very large copy redrawn in place, as long as before, is kept too; one left as it was is not", () => {
  const { bring, dissolve } = main("flow/apart"), c = { id: 9 }, kept = path.join(tmp, "kept-large"), at = path.join(tmp, "src-large");
  fs.mkdirSync(at, { recursive: true });
  const [left, redrawn] = ["left.tga", "redrawn.tga"].map((n) => {
    const f = path.join(at, n);
    fs.closeSync(fs.openSync(f, "w"));
    fs.truncateSync(f, 64 * 1024 ** 2 + 1);
    fs.utimesSync(f, new Date(2026, 0, 1), new Date(2026, 0, 1));
    return bring(c, f);
  });
  const fd = fs.openSync(redrawn, "r+");
  fs.writeSync(fd, "other");
  fs.closeSync(fd);
  assert.equal(dissolve(c, kept), true);
  assert.deepEqual([fs.existsSync(path.join(kept, path.basename(left))), fs.existsSync(path.join(kept, path.basename(redrawn)))], [false, true]);
  for (const d of [at, kept]) fs.rmSync(d, { recursive: true, force: true });
});

test("a number names a thing where one is meant by it, not where it counts or measures", () => {
  main("flow/run"); // (it brings the words)
  const { speaksOf, linesFor } = main("flow/each");
  for (const x of ["Часть 07:", "Для 07: темнее", "in part 7 there is a gap", "Parts 3, 7 and 9 are dark", "parts 3 and 7 lighter", "поправь 7.png", "the edge of 07 is rough", "№ 7", "part-07 is dark"]) assert.equal(speaksOf(x, "07"), true, x);
  for (const x of ["светлее на 07 %", "7 % светлее", "a radius of 7,5", "7 times larger", "larger 7 times", "готово в 12:07", "к 28.07.2026", "scale it to 7: it is too small", "17 штук", "only 7 more"]) assert.equal(speaksOf(x, "07"), false, x);
  assert.deepEqual(linesFor("Часть 07:\nсекрет\n\nвсем светлее на 07 %", "03", ["07"]), ["всем светлее на 07 %"]);
});

test("of what was said to several things at once each hears its own lines and those that name none", () => {
  const { linesFor } = main("flow/each"), all = ["01", "03", "07", "10"], of = (text, key) => linesFor(text, key, all.filter((x) => x !== key));
  const said = "brighter everywhere\n07:\n the secret\n another\n\n03 is fine, 10% larger\n10: larger";
  assert.deepEqual([of(said, "03"), of(said, "07"), of(said, "10"), of(said, "01")], [["brighter everywhere", "03 is fine, 10% larger"], ["brighter everywhere", "07:", " the secret", " another"], ["brighter everywhere", "10: larger"], ["brighter everywhere"]]);
  assert.deepEqual(linesFor("capital is dull\ncap: shorter", "cap", ["scarf"]), ["capital is dull", "cap: shorter"]);
  assert.deepEqual(linesFor("the scarf is long", "cap", ["scarf"]), []);
});

test("a try shows the call as such a step will read it", async () => {
  const file = path.join(tmp, "Try.ts");
  fs.writeFileSync(file, `export default (flow) => { const block = flow.block("Secret plan"), task = block.input("Task", { text: true, files: [1, 1] }), a = block.parcel("A", { text: true }); const ann = block.ai("claude", { name: "Ann", prompt: "x" }).does("tells", { sees: "only" }); block.arrow(block.start, ann, task); block.arrow(ann, block.end, a); };`);
  const s = await main("flow/scheme").openScheme(tmp, file), text = await main("flow/tryout").tryCode(s, "Try.ts", path.join(tmp, "try-home"), () => "any", true);
  assert.match(text, /MATERIAL 1:[^]*<a folder of its own>\/1\./);
  assert.equal(/Secret plan|\[Task\]/.test(/--- the first call[^]*?\n---/.exec(text)[0].replace("(the text of [Task], 1)", "")), false);
});
