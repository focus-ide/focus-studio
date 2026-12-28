// The precise tools: how one is set, what its answer says, a square of a workflow that calls one, the calls of the AIs. Those that come with Focus have samples of
// their own (cli.ts test <tool>): they need a window or Blender.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { afterEach, test } = require("node:test");
const { addTab, main, tmp, withScheme } = require("./setup");

const members = main("members/memberLifecycle"), input = main("members/terminalInput");
members.startMember = (m) => { m.up = true; };
members.stopMember = () => [];
input.memberSend = () => undefined;
const { readTool, settle, sorted, toolsIn, word } = main("tools/toolSpec"), { report, grouped } = main("tools/toolReport"), host = main("tools/toolHost"), { toolCall } = main("tools/toolCalls");
const run = main("flow/run"), places = main("flow/places"), { openScheme } = main("flow/scheme"), { tabs } = main("tabs/tabs");

const root = path.join(tmp, "tools"), SHIPPED = path.join(__dirname, "..", "plugins", "tools");
fs.mkdirSync(path.join(root, "lines"), { recursive: true });
fs.writeFileSync(path.join(root, "package.json"), '{"type":"module"}');
fs.writeFileSync(path.join(root, "lines", "tool.json"), JSON.stringify({ id: "lines", v: 1, env: "node", code: "main.js", timeout: 20,
  takes: [{ role: "text", ext: [".txt"], count: [1, 3] }, { role: "list", ext: [".json"], count: [0, 1] }],
  checks: { long: { as: "fault", set: { most: { value: 10, unit: "letters", min: 1, max: 100 } } }, twice: { as: "look" }, blank: { on: false } },
  set: { mode: { value: "all", of: ["all", "first"] } }, presets: { short: { long: { most: 3 } } } }));
fs.writeFileSync(path.join(root, "lines", "texts.json"), JSON.stringify({ en: { name: "Lines", about: "are the lines of a text short enough", long: "Long lines", "long.say": "line {line}", twice: "Lines that are there twice", blank: "Empty lines" }, ru: { name: "Строки", long: "Длинные строки" } }));
fs.writeFileSync(path.join(root, "lines", "main.js"), `export async function run(job) {
  for (const f of job.files.text) {
    const lines = (await job.io.text(f)).split("\\n");
    if (lines[0] === "sleep") await new Promise((ok) => setTimeout(ok, 15000));
    if (job.on("long")) lines.forEach((l, i) => { if (l.length > job.of("long").most) job.find("long", { vars: { line: i + 1 }, measured: l.length, limit: job.of("long").most, unit: "letters", place: f.split("/").pop() }); });
    if (job.on("twice")) { if (lines.length < 2) job.unchecked("twice", "one line alone"); else if (new Set(lines).size < lines.length) job.find("twice", { n: lines.length - new Set(lines).size }); }
    await job.file("sorted.txt", lines.sort().join("\\n"));
  }
}`);
process.env.FOCUS_TOOLS_DIR = root;
const shared = JSON.parse(fs.readFileSync(path.join(SHIPPED, "_lib", "texts.json"), "utf8"));
const tool = readTool(path.join(root, "lines")), put = (dir, name, text) => { fs.mkdirSync(dir, { recursive: true }); const to = path.join(dir, name); fs.writeFileSync(to, text); return to; };

afterEach(() => { for (const id of [...tabs.keys()]) run.flowClosed(id); tabs.clear(); });

test("a tool is set by layers: its own, the project's sheet, the call; every wrong word is told at once", () => {
  const s = settle(tool, [{ from: "the sheet", set: { long: { most: 20 }, mode: "first" } }, { from: "the call", set: { long: { as: "look" }, twice: false, blank: true } }]);
  assert.deepEqual([s.checks, s.set], [{ long: { on: true, as: "look", set: { most: 20 }, asked: true }, twice: { on: false, as: "look", set: {} }, blank: { on: true, as: "fault", set: {}, asked: true } }, { mode: "first" }]);
  assert.equal(s.said.length, 5);
  assert.deepEqual(Object.entries(settle(tool, [{ from: "x", set: { only: ["blank"], preset: "short" } }]).checks).map(([k, c]) => [k, c.on, c.set.most]), [["long", false, 3], ["twice", false, undefined], ["blank", true, undefined]]);
  // asked: somebody named the check, be it with the settings it has anyway; a preset and what is on by itself are nobody's word for it
  const asked = (set) => Object.entries(settle(tool, [{ from: "the call", set }]).checks).filter(([, c]) => c.asked).map(([k]) => k);
  assert.deepEqual([{}, { preset: "short" }, { only: ["long"] }, { twice: true, long: { most: 10 } }, { twice: false }].map(asked), [[], [], ["long"], ["long", "twice"], []]);
  const wrong = settle(tool, [{ from: "the call", set: { long: { most: 1000, least: 1 }, twise: false, mode: "last", preset: "none" } }]);
  for (const x of [/between 1 and 100/, /no "least"/, /no "twise"/, /one of all, first/, /no preset "none"/]) assert.match(wrong, x);
});

test("the files go to their roles; what the tool has no use for is left out, what is missing is told", () => {
  assert.deepEqual(sorted(tool, ["a.txt", "b.png", "list=c.json", "d.TXT"]), { text: ["a.txt", "d.TXT"], list: ["c.json"] });
  assert.match(sorted(tool, ["c.json"]), /needs 1 to 3 .*"text"/);
  assert.match(sorted(tool, ["text=c.json"]), /cannot be the text/);
});

test("the answer: what is off, softer than the check says, not looked at and clean are told apart", () => {
  const raw = (x) => ({ found: [], unchecked: [], facts: [], files: [], images: [], seen: {}, ...x }), usual = settle(tool, []), of = (x, s = usual, lang = "en") => report(tool, raw(x), s, 1, lang, shared);
  assert.equal(of({}).verdict, "clean");
  assert.equal(of({ unchecked: [{ check: "twice", why: "one line" }] }).verdict, "partly");
  assert.deepEqual([of({}).missed, /: one line; .*: no file$/.test(of({ unchecked: [{ check: "long", why: "one line" }, { check: "twice", why: "no file" }], found: [{ check: "long" }] }).missed)], [undefined, true]);
  assert.equal(of({ seen: { long: { of: 5, done: 3 } } }).verdict, "partly");
  assert.match(of({ unchecked: [{ check: "long", why: "no file" }, { check: "twice", why: "no file" }] }, settle(tool, [{ from: "the call", set: { twice: true } }])).text, /\n- [^\n,:]+, [^\n,:]+: no file(\n|$)/);
  assert.equal(of({ found: [{ check: "long", as: "look" }] }).verdict, "look");
  assert.equal(of({ found: [{ check: "twice", as: "fault" }] }).verdict, "look");
  assert.equal(of({ found: [{ check: "blank" }] }).verdict, "clean");
  const many = of({ found: Array.from({ length: 30 }, (_x, i) => ({ check: "long", vars: { line: i }, measured: 12, limit: 10 })) }, usual, "ru");
  assert.match(many.text, /^Строки: есть брак\.\nВыключено: Empty lines\.\nБРАК\n- Длинные строки: line 0 \(12, предел 10\)/);
  assert.match(many.text, /ещё 20, все в report\.json/);
  assert.equal(many.found.length, 30);
});

test("a picture for the eye keeps its colours as fine as its light, and is a whole JPEG", async () => {
  const { jpegOf } = await import("../plugins/tools/_lib/jpeg.js"), w = 19, h = 9, data = new Uint8ClampedArray(w * h * 4).map((_, i) => (i % 4 === 3 ? 255 : (i * 37) % 256)), b = Buffer.from(jpegOf({ width: w, height: h, data }));
  const at = b.indexOf(Buffer.from([0xff, 0xc0]));
  assert.deepEqual([b.readUInt16BE(0), b.readUInt16BE(b.length - 2), b.readUInt16BE(at + 5), b.readUInt16BE(at + 7), b[at + 11], b[at + 14], b[at + 17]], [0xffd8, 0xffd9, h, w, 0x11, 0x11, 0x11]);
  for (let i = b.indexOf(Buffer.from([0xff, 0xda])) + 14; i < b.length - 2; i++) if (b[i] === 0xff) assert.equal(b[i + 1], 0); // (else a reader takes it for a mark)
});

test("a finding is known again in the next version: by its place without numbers and paths, never by nothing; several of one key are a group", () => {
  const of = (f, files) => { const r = report(tool, { found: [{ check: "long", ...f }], unchecked: [], facts: [], files: [], images: [], seen: {} }, settle(tool, []), 1, "en", shared, files); return r.found[0]; }, key = (f, files) => of(f, files).key;
  assert.equal(key({}), "long");
  assert.equal(key({ place: "Visor, high, left (12.9, 41 px)" }), "long | Visor, high, left");
  assert.equal(key({ place: "Hand.L · 17" }), key({ place: "Hand.L · 21" }));
  assert.notEqual(key({ place: "Strap.001" }), key({ place: "Strap.002" }));
  assert.equal(key({ place: "robot_v2.glb: Visor", where: { point: [1, 2, 3] } }, { model: ["D:/b/robot_v2.glb"] }), "long | Visor");
  assert.equal(key({ where: { file: "D:/a/wood.png", pixel: [4, 5] } }, { texture: ["D:/a/wood.png", "D:/a/leaf.png"] }), "long | wood.png");
  assert.equal(key({ place: "(4, 5)", vars: { file: "07.png" } }), "long | 07.png");
  assert.equal(key({ key: "row 7", place: "x" }), "long | row 7");
  assert.deepEqual([{ measured: 12, limit: 10 }, { measured: 2, limit: 10 }, { n: 3 }, { measured: 2 }, { measured: 5, limit: 5, worse: "less" }].map((f) => of(f).worse), ["more", "less", "more", undefined, "less"]);
  const r = report(tool, { found: [{ check: "long", place: "A", measured: 12, limit: 10 }, { check: "long", place: "A", measured: 15, limit: 10 }, { check: "long", place: "B", measured: 11, limit: 10 }], unchecked: [], facts: [], files: [], images: [], seen: {} }, settle(tool, []), 1, "en", shared);
  assert.deepEqual(grouped(r.found).map((f) => [f.key, f.measured, f.n]), [["long | A", 15, 2], ["long | B", 11, undefined]]);
});

test("the tools that come with Focus are whole: words in both languages for every check and number, an instruction, samples", () => {
  const broken = [], all = toolsIn(SHIPPED, (id, why) => broken.push(`${id}: ${why}`));
  assert.deepEqual(broken, []);
  assert.deepEqual(Object.keys(shared.en), Object.keys(shared.ru));
  for (const t of all) {
    const { id, checks, set, presets, takes } = t.spec, keys = ["name", "about", ...Object.entries(checks).flatMap(([k, c]) => [k, ...Object.keys(c.set ?? {}).map((n) => `${k}.${n}`)]), ...Object.keys(set).map((k) => `set.${k}`), ...Object.keys(presets ?? {}).map((k) => `preset.${k}`)];
    for (const lang of ["en", "ru"]) assert.deepEqual(keys.filter((k) => !t.texts[lang]?.[k]), [], `${id}, ${lang}`);
    assert.deepEqual(Object.keys(t.texts.en).sort(), Object.keys(t.texts.ru).sort(), id);
    assert.ok(takes.length && word(t, "en", "name") && fs.existsSync(path.join(t.dir, "TOOL.md")) && ["samples.js", "samples.py"].some((f) => fs.existsSync(path.join(t.dir, f))), id);
    assert.ok(Object.values(presets ?? {}).every((p) => typeof settle(t, [{ from: "preset", set: p }]) !== "string"), id);
  }
});

const SCHEME = (does) => `export default (flow) => {
  const block = flow.block("Texts"), task = block.input("Text", { files: 1 }), broken = block.parcel("Broken", { text: true }), sound = block.parcel("Sound", { files: 1 }), look = block.parcel("Look", { text: true, files: 1 });
  const checks = block.code.does("looks at the lines", ${does});
  block.arrow(block.start, checks, task); block.arrow(checks, block.end, broken); block.arrow(checks, block.end, sound); block.arrow(checks, block.end, look);
};`;

test("a square calls a tool: by its answer the parcel goes on, with the settings of the project; the scheme's code may say it instead", async () => {
  withScheme();
  const t = addTab("tl1", [["m1", "claude", "John"]]), dir = places.tabRoot(t.home);
  put(dir, "Texts.ts", SCHEME('{ tool: "lines", files: [task], set: { twice: true }, fault: broken, pass: sound, look }'));
  put(dir, "Own.ts", SCHEME('{ tool: "lines", files: ["text={file:Text}"], exit: (call, r) => ({ parcel: look, text: r.verdict + " " + r.found.length, files: r.files }) }'));
  put(t.home, "focus-tools.json", '{ "lines": { "long": { "most": 5 } } }');
  const start = async (name, text) => {
    const l = await run.startRun(t, name, "m1", { text: "", files: [put(t.home, `${text.length}-${name}.txt`, text)] });
    assert.notEqual(typeof l, "string", l);
    for (let i = 0; i < 200 && l.r.state === "running" && !l.r.calls.at(-1)?.trouble; i++) await new Promise((ok) => setTimeout(ok, 30));
    assert.equal(l.r.calls.at(-1).trouble, undefined);
    return l.r.givens.at(-1);
  };
  const bad = await start("Texts", "short\nmuch longer\nb"), good = await start("Texts", "b\na"), odd = await start("Texts", "a\na"), one = await start("Texts", "a");
  assert.equal(bad.parcel, "Broken");
  assert.match(bad.text, /Long lines: line 2 \(11 letters, limit 5\)/);
  assert.deepEqual([good.parcel, good.files[0].name, fs.readFileSync(good.files[0].path, "utf8")], ["Sound", "sorted.txt", "a\nb"]);
  assert.deepEqual([odd.parcel, one.parcel], ["Look", "Look"]);
  assert.match(one.text, /could be checked\.[^]*one line alone/);
  const own = await start("Own", "much longer\nb");
  assert.deepEqual([own.parcel, own.text, own.files[0].name], ["Look", "fault 1", "sorted.txt"]);
});

test("a wrong call of a tool is told when the scheme is built, a stopped run ends the tool", async () => {
  withScheme();
  const t = addTab("tl2", [["m1", "claude", "John"]]), dir = places.tabRoot(t.home), faults = async (does) => { const b = await openScheme(t.home, put(dir, "Wrong.ts", SCHEME(does))); b.end(); assert.equal(b.scheme, undefined); return b.faults.map((f) => `${f.line}: ${f.text}`).join("\n"); };
  assert.match(await faults('{ tool: "lines", files: [task], set: { long: { most: 0 } }, fault: broken, pass: sound, look }'), /^3: .*between 1 and 100/);
  assert.match(await faults('{ tool: "rows", files: [task], fault: broken, pass: sound, look }'), /no tool "rows"\. There are: .*lines/);
  assert.match(await faults('{ tool: "lines", files: ["a.txt"], fault: broken }'), /files is a list of parcels[^]*goes on with fault/);
  assert.match(await faults('{ tool: "lines", files: [task], fault: broken, pass: sound }'), /nothing else, not \[Look\]/);
  put(dir, "Texts.ts", SCHEME('{ tool: "lines", files: [task], fault: broken, pass: sound, look }'));
  const l = await run.startRun(t, "Texts", "m1", { text: "", files: [put(t.home, "s.txt", "sleep")] });
  await new Promise((ok) => setTimeout(ok, 400));
  assert.equal(l.r.calls[0].state, "open");
  const from = Date.now();
  run.stopRun(t.id);
  assert.equal(l.off.signal.aborted, true);
  await new Promise((ok) => setTimeout(ok, 100));
  assert.ok(Date.now() - from < 2000 && !fs.existsSync(path.join(l.dir, "call-1", "report.json")));
});

test("one that is stopped while it waits for a place leaves the line, the next one is called", async () => {
  const { Line } = main("tools/line"), line = new Line(), off = new AbortController(), on = new AbortController().signal, came = [];
  const first = line.wait(off.signal).catch((e) => came.push(e.message)), second = line.wait(on).then(() => came.push("second"));
  off.abort();
  await first;
  line.next();
  await second;
  await assert.rejects(line.wait(off.signal), /stopped/);
  assert.deepEqual(came, ["stopped", "second"]);
});

test("a model for Blender comes to a tool as .glb: made once, the tool's time stands still while it waits; no Blender is told in the user's words", async () => {
  const blender = main("tools/envBlender"), { glbMaker } = main("tools/toGlb"), had = { ...blender }, clock = [], done = [];
  const maker = () => glbMaker({ id: 1, lib: path.join(SHIPPED, "_lib"), lang: "ru", out: "" }, new AbortController().signal, (goes = true) => clock.push(goes));
  try {
    Object.assign(blender, { findBlender: () => "blender", inBlender: async (m, _stop, begun) => { done.push(m.files.model[0]); begun(); if (/bad/.test(m.files.model[0])) throw new Error("Traceback\n  File x\nRuntimeError: Error: not an FBX\nmore"); fs.writeFileSync(path.join(m.out, "model.glb"), "glb"); } });
    const g = maker(), [a, b, plain, bad] = await Promise.all([g.of("x/a.fbx"), g.of("x/a.fbx"), g.of("x/a.glb"), g.of("x/bad.blend")]);
    assert.ok(fs.existsSync(a.path) && a === b && done.length === 2);
    assert.deepEqual([plain, bad], [{ path: "x/a.glb" }, { error: "Blender не смог открыть bad.blend: RuntimeError: Error: not an FBX" }]);
    assert.deepEqual([clock[0], clock.at(-1)], [false, true]);
    g.end();
    assert.ok(!fs.existsSync(a.path));
    blender.findBlender = () => undefined;
    assert.match(JSON.stringify(await maker().of("x/a.blend")), /a\.blend: такой файл открывает Blender.*"missing":true/);
  } finally { Object.assign(blender, had); }
});

test("the AIs' own calls: files of the tab by their names, the answer beside them, no script without the right to it", async () => {
  withScheme();
  const t = addTab("tl3", [["m1", "claude", "John"]]), call = (o) => toolCall(t.id, { action: "tool_run", agent: "m1", ...o });
  put(t.home, "a.txt", "much longer than ten\nb");
  assert.match(await toolCall(t.id, { action: "tool_help", agent: "m1", name: "" }), /- lines: are the lines/);
  assert.match(await toolCall(t.id, { action: "tool_help", agent: "m1", name: "lines" }), /most = 10 letters \(1 to 100\)/);
  const r = await call({ name: "lines", files: ["text=a.txt"], set: '{"twice": false}' }), at = /Files in (.+): sorted\.txt/.exec(r)[1];
  assert.match(r, /there are faults\.\nTurned off: Lines that are there twice, Empty lines\./);
  assert.ok(at.startsWith(path.join(t.home, ".tmp", "tools")) && fs.existsSync(path.join(at, "report.json")));
  assert.match(await call({ name: "lines", files: ["no.txt"] }), /no such file: no\.txt/);
  assert.match(await call({ name: "lines", files: ["a.txt"], out: path.join(tmp, "elsewhere") }), /out is a folder inside/);
  assert.match(await call({ name: "lines", files: ["a.txt"], set: "twice" }), /JSON object/);
  assert.match(await call({ name: "blender", files: ["a.txt"] }), /^Not run: "blender" starts what you hand it.*run the program in your terminal/);
  // a participant without the right is sent back to its task, not to the producer; one with it reads the whole help
  const m = t.members[0], help = (name) => toolCall(t.id, { action: "tool_help", agent: "m1", name });
  m.worker = { allow: [] };
  for (const words of [await call({ name: "blender", files: ["a.txt"] }), await help("blender")]) assert.match(words, /do it the way your task says.*Only if your task names no way at all, ask/s);
  assert.doesNotMatch(await help(""), /- blender:/);
  m.worker = { allow: ["Blender.exe"] };
  assert.match(await help("blender"), /^# blender/);
  assert.match(await help(""), /- blender:/);
  assert.match(await call({ job: 99 }), /no job 99/);
});
