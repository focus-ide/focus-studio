// The case of a workflow's run: the user's words, the versions of the work, the remarks and what becomes of them. Played without any AI: engine and case are plain rules.
const assert = require("node:assert/strict");
const { test } = require("node:test");
const { main } = require("./setup");

const { build } = main("flow/build");
const { begin, give, givenOf, pass, squareOf, toAsk, wrongIn, parcelOf } = main("flow/engine");
const { feed, gathered, openEach, partsOf } = main("flow/each");
const { leapt } = main("flow/graph");
const talk = main("flow/talk");
const kase = main("flow/case");
const { caseText, coverOf } = main("flow/caseWords");

let clock = 1000, frozen = false;
const now = () => (frozen ? clock : ++clock);
/** The scheme's language has no words for remarks, gates and a blind first word here: they are put to the built scheme. */
function schemeOf(body, change) {
  const b = build(`export default (flow) => {\n  const block = flow.block("B");\n${body}\n};`);
  assert.deepEqual(b.faults.filter((f) => !f.warn), []);
  change(b.scheme, (name) => parcelOf(b.scheme, name).content, (what) => b.scheme.squares.find((q) => q.what === what));
  return b.scheme;
}
/** One that plays a run: next(what) - the call of that square stands open now; gives(gift) - it is answered as run.ts will do it, a refusal comes back. */
function player(s, text) {
  const r = begin(s, 1, { text, files: [] }, now()), root = () => ({ s, r });
  let c, p;
  return {
    r, root, call: () => c,
    next(what, part = root()) {
      p = part;
      for (const x of toAsk(p.s, p.r)) x.state = "open";
      c = p.r.calls.find((x) => x.state === "open" && squareOf(p.s, x.square).what === what);
      assert.ok(c, `${what} is not called; open: ${p.r.calls.filter((x) => x.state === "open").map((x) => x.square)}`);
      kase.knows(s, r, p, c, "X");
      return coverOf(s, r, p, c, "X", { anew: true });
    },
    gives(g) {
      const q = squareOf(p.s, c.square), no = q.who === "code" ? undefined : kase.wrongPoints(s, r, p, c, g.points ?? [], { parcel: g.parcel });
      if (no) return no;
      let gift = kase.entered(s, r, p, c, g, c.basis?.X);
      if (q.gate) gift = { ...gift, parcel: kase.gateWay(s, r, p, c, gift).parcel };
      give(p.s, p.r, c, gift, now());
      return "";
    },
    tells: (text, more = {}) => kase.tell(s, r, { by: "", text, ...more }, now()),
    points: () => kase.pointsOf(s, r),
  };
}
const file = (name) => ({ name, path: `D:/x/${name}`, kind: "model", size: 1 });

const ROBOT = `  const task = block.input("Task", { text: true }), model = block.parcel("Model", { text: true, files: [0, 1] }), measured = block.parcel("Measured", { text: true });
  const faults = block.parcel("Faults", { text: true }), fine = block.parcel("Fine", { text: true }), wishes = block.parcel("Wishes", { text: true }), ok = block.parcel("Ok");
  const maker = block.ai("codex", { name: "Maker", prompt: "m" }), claude = block.ai("claude", { name: "Claude", prompt: "c" }), neon = block.ai("gemini", { name: "Neon", prompt: "n" });
  const makes = maker.does("makes"), checks = block.code.does("checks", { run: () => ({ parcel: measured, text: "x" }) }), looks = block.team([claude, neon], { messages: 4 }).does("looks", { shows: [task, model] });
  const turns = block.person.does("turns", { shows: [model] });
  block.arrow(block.start, makes, task); block.arrow(makes, checks, model); block.arrow(checks, looks, measured); block.arrow(looks, makes, faults, { rounds: 3, then: turns });
  block.arrow(looks, turns, fine); block.arrow(turns, makes, wishes); block.arrow(turns, block.end, ok);`;
const robot = () => schemeOf(ROBOT, (s, of, at) => { of("Measured").review = "Model"; of("Faults").review = "Model"; at("looks").blind = true; });
const triangles = (n) => ({ points: [{ what: "Triangles", check: "triangles", key: "triangles", value: n, limit: 3450, worse: "more" }], checked: [{ check: "triangles" }, { check: "holes" }], parcel: "Measured", text: "measured" });

test("a robot from its task to the end: the number of the task, the user's word on the way, what is settled comes up again only when it got worse", () => {
  const s = robot(), g = player(s, "A robot. Limit: 3450"), state = () => g.points().map((x) => [x.id, x.state, x.version]);
  const round = (n, answer) => {
    g.next("makes"); assert.equal(g.gives({ parcel: "Model", text: `${n}`, files: [file("a.glb")] }), "");
    g.next("checks"); assert.equal(g.gives(triangles(n)), "");
    const cover = g.next("looks"); assert.equal(g.gives({ parcel: "Fine", text: "good", ...(answer ? { points: answer } : {}) }), ""); g.next("turns");
    return cover;
  };
  g.next("makes");
  assert.equal(g.gives({ parcel: "Model", text: "first", files: [file("a.glb")], points: [{ what: "I like it" }] }), "A new remark comes from one who looks at the work of another. Say what you think in the text.");
  g.gives({ parcel: "Model", text: "first", files: [file("a.glb")] });
  g.tells("5000 now, a little more is fine");
  g.next("checks"); g.gives(triangles(4996));
  const cover = g.next("looks");
  assert.match(cover, /#1, THE USER, to all: 5000 now, a little more is fine/);
  assert.match(cover, /The work now: \[Model\], version 1, by Maker; it was made before #1 was said\./);
  assert.match(cover, /Open remarks:\n  1\. Focus: Triangles \(4996, held against 3450\)/);
  assert.match(g.gives({ parcel: "Fine", text: "good", points: [{ id: 1, state: "allowed" }] }), /"allowed" is the user's word/);
  assert.match(g.gives({ parcel: "Fine", text: "good", points: [{ id: 7, state: "fixed" }] }), /There is no remark 7 here\. Open: 1/);
  assert.deepEqual(state(), [[1, "open", 1]]);
  assert.equal(g.gives({ parcel: "Fine", text: "good", points: [{ id: 1, state: "allowed", word: 1 }] }), ""); // the judge that lets the work on settles a remark too
  assert.deepEqual(state(), [[1, "allowed", 1]]);
  g.next("turns"); g.gives({ parcel: "Wishes", text: "1 and 2 are angular. Go over 5000 a little" });
  round(5428, [{ id: 1, state: "allowed", word: 2 }]); // it got worse, so it was asked again, and allowed with the newer word
  assert.deepEqual(g.points()[0].steps.map((x) => [x.kind, x.state, x.version, x.value]), [["program", "open", 1, 4996], ["judge", "allowed", 1, 4996], ["program", "open", 2, 5428], ["judge", "allowed", 2, 5428]]);
  g.gives({ parcel: "Wishes", text: "a cut in the eyes" });
  const quiet = round(5300);
  assert.doesNotMatch(quiet, /Open remarks/);
  assert.match(quiet, /The user lets these be, for as long as they get no worse; do not raise them again:\n  1\. Triangles \(5300, held against 3450\) - by #2: "1 and 2 are angular\. Go over 5000 a little"/);
  assert.deepEqual(state(), [[1, "allowed", 3]]);
  g.gives({ parcel: "Wishes", text: "a red band" });
  assert.match(round(6100), /1\. Focus: Triangles \(6100, held against 3450\)/);
  assert.deepEqual(state(), [[1, "open", 4]]);
  const kept = JSON.parse(JSON.stringify(g.r)); // as run.json keeps it
  assert.deepEqual(kase.pointsOf(s, kept), g.points());
  assert.equal(caseText(s, kept), caseText(s, g.r));
  assert.match(caseText(s, g.r), /THE USER: \[Wishes\], of version 1\n1 and 2 are angular[\s\S]*## The remarks[\s\S]*version 2, Focus: open \(5428\)\n   version 2, Claude \+ Neon: allowed by the user \(by #2\)/);
});

test("only the user's own words allow something: an AI that leads the run passes them on word for word, or guides without allowing", () => {
  const s = robot(), g = player(s, "t");
  g.next("makes"); g.gives({ parcel: "Model", text: "x" });
  g.tells("take 5000", { by: "Lead" }); g.tells("they allowed it", { by: "Lead", quote: "5000 is fine" });
  g.next("checks"); g.gives(triangles(4000));
  const cover = g.next("looks");
  assert.match(cover, /#1, Lead, who leads the run \(not the user's own words\), to all: take 5000/);
  assert.match(cover, /#2, THE USER, passed on by Lead, who leads the run, to all: "5000 is fine" - they allowed it/);
  assert.match(g.gives({ parcel: "Fine", text: "ok", points: [{ id: 1, state: "allowed", word: 1 }] }), /"allowed" is the user's word/);
  g.tells("later", { by: "Lead", on: [{ id: 1, state: "allowed" }] });
  assert.equal(g.points()[0].state, "open");
  assert.doesNotMatch(caseText(s, g.r), /on remark 1/); // and the case does not say that the user did
  assert.equal(g.gives({ parcel: "Fine", text: "ok", points: [{ id: 1, state: "allowed", word: 2 }] }), "");
});

test("a check that did not look says nothing; one that looked and found nothing mends; numbers that only differ are looked at anew", () => {
  const s = robot(), g = player(s, "t"), hole = { what: "A hole", check: "holes", key: "visor", value: 12 };
  const round = (points, checked) => { g.next("makes"); g.gives({ parcel: "Model", text: "x" }); g.next("checks"); g.gives({ parcel: "Measured", text: "x", points, checked }); g.next("looks"); };
  round([hole], [{ check: "holes" }]);
  g.gives({ parcel: "Faults", text: "x", points: [{ id: 1, state: "nofault", why: "it is the vent" }, { what: "The strap is thin", where: "left" }] });
  round([], []);
  assert.deepEqual(g.points().map((x) => [x.id, x.state, x.by]), [[1, "nofault", "Focus"], [2, "open", "Claude + Neon"]]);
  g.gives({ parcel: "Faults", text: "still thin" });
  round([{ ...hole, value: 13 }, hole], [{ check: "holes" }]);
  assert.deepEqual(g.points().map((x) => [x.id, x.state, x.key]), [[1, "open", "visor"], [2, "open", undefined]]);
  assert.deepEqual([g.points()[0].count, g.points()[0].value], [2, 13]); // two of them at one place are one remark, as bad as the worse
  g.gives({ parcel: "Fine", text: "x", points: [{ id: 2, state: "fixed" }] });
  g.next("turns"); g.gives({ parcel: "Wishes", text: "go on" });
  round([], [{ check: "holes" }]);
  assert.deepEqual(g.points().map((x) => x.state), ["fixed", "fixed"]);
});

const CODE = `  const task = block.input("Task", { text: true }), patch = block.parcel("Patch", { text: true }), red = block.parcel("Red", { text: true }), ran = block.parcel("Ran", { text: true });
  const remarks = block.parcel("Remarks", { text: true }), good = block.parcel("Good", { text: true }), back = block.parcel("Back", { text: true }), ok = block.parcel("Ok");
  const writes = block.ai("codex", { name: "Ann", prompt: "a" }).does("writes"), tests = block.code.does("tests", { run: () => ({ parcel: ran, text: "x" }) }), reviews = block.ai("claude", { name: "Bob", prompt: "b" }).does("reviews", { shows: [patch] });
  const decides = block.person.does("decides", { shows: [patch] });
  block.arrow(block.start, writes, task); block.arrow(writes, tests, patch); block.arrow(tests, writes, red, { rounds: 5, then: reviews }); block.arrow(tests, reviews, ran);
  block.arrow(reviews, writes, remarks, { rounds: 3, then: decides }); block.arrow(reviews, decides, good); block.arrow(decides, writes, back); block.arrow(decides, block.end, ok);`;
const code = () => schemeOf(CODE, (s, of, at) => { for (const n of ["Red", "Ran", "Remarks"]) of(n).review = "Patch"; at("tests").gate = { back: "Red", on: "Ran" }; });
const failed = (...names) => ({ parcel: "Ran", text: "ran", points: names.map((n) => { const [key, cause] = n.split(": "); return { what: `${key} fails`, check: "tests", key, ...(cause ? { cause } : {}), hard: true }; }), checked: [{ check: "tests" }] });

test("failing tests go straight to the author; what is disputed goes on to the one who judges; the user lets it be and says why", () => {
  const s = code(), g = player(s, "Mend the parser"), who = () => { for (const x of toAsk(s, g.r)) x.state = "open"; return squareOf(s, g.r.calls.find((c) => c.state === "open").square).what; };
  const runs = (...names) => { g.next("tests"); g.gives(failed(...names)); return who(); };
  g.next("writes"); g.gives({ parcel: "Patch", text: "v1" });
  assert.equal(runs("empty line", "old date"), "writes");
  assert.match(g.next("writes"), /1\. Focus: empty line fails \[a fact: only its check closes it, or the user\]\n  2\. Focus: old date fails \[a fact[^\]]*\]\nWith your parcel say what you did about the remarks/);
  assert.match(g.gives({ parcel: "Patch", text: "v2", points: [{ id: 2, state: "disputed" }] }), /Remark 2: say why/);
  assert.match(g.gives({ parcel: "Patch", text: "v2", points: [{ id: 2, state: "nofault", why: "x" }] }), /state is one of fixed, disputed/);
  g.gives({ parcel: "Patch", text: "v2", points: [{ id: 1, state: "fixed" }, { id: 2, state: "disputed", why: "the test is out of date" }] });
  assert.equal(runs("old date", "new one"), "writes"); // a new failure does not hide behind the dispute
  g.next("writes"); g.gives({ parcel: "Patch", text: "v3", points: [{ id: 3, state: "fixed" }] });
  assert.equal(runs("old date"), "reviews");
  assert.deepEqual(g.points().map((x) => x.state), ["fixed", "disputed", "fixed"]);
  assert.match(g.next("reviews"), /2\. Focus: old date fails \[a fact[^\]]*\]\n     Ann, disputed by the author: the test is out of date/);
  for (const state of ["fixed", "nofault", "allowed"]) assert.match(g.gives({ parcel: "Good", text: "x", points: [{ id: 2, state, why: "it is out of date", word: 1 }] }), /Remark 2 is a fact that a check found/); // no AI closes it
  g.gives({ parcel: "Good", text: "the user has to say" });
  g.next("decides");
  assert.match(g.gives({ parcel: "Back", text: "", points: [{ id: 2, state: "allowed" }] }), /Remark 2 is a fact, not an opinion: why is it right as it is\?/);
  g.gives({ parcel: "Back", text: "add a comment there", points: [{ id: 2, state: "allowed", why: "it does not work and that is right: the old dates are gone" }] });
  g.next("writes"); g.gives({ parcel: "Patch", text: "v4" });
  assert.equal(runs("old date"), "reviews");
  assert.equal(g.points()[1].state, "allowed");
  assert.match(g.next("reviews"), /do not raise them again:\n  2\. old date fails - it does not work and that is right: the old dates are gone\nSettled, not to be raised again: mended: 1, 3\./);
  assert.match(g.gives({ parcel: "Remarks", text: "x", points: [{ id: 2, state: "open" }] }), /The user let remark 2 be/);
  assert.match(caseText(s, g.r), /version 3, the user: allowed by the user: it does not work and that is right: the old dates are gone/);
});

test("a failing test that the user let be, or the author disputes, stays so while it fails for the same reason; for another one it is open again", () => {
  const s = code(), g = player(s, "t"), runs = (...names) => { g.next("tests"); g.gives(failed(...names)); return [g.r.givens.at(-1).parcel, g.points()[0].state]; };
  g.next("writes"); g.gives({ parcel: "Patch", text: "v1" });
  runs("old date: Expected 2, got 3 at D:\\work\\date.test.js:12:3 (14 ms)");
  g.next("writes"); g.gives({ parcel: "Patch", text: "v2", points: [{ id: 1, state: "disputed", why: "out of date" }] });
  assert.deepEqual(runs("old date: Expected 2, got 3 at /home/me/work/date.test.js:20:3 (9.5 ms)\n  a stack"), ["Ran", "disputed"]);
  g.next("reviews"); g.gives({ parcel: "Good", text: "x" });
  g.next("decides"); g.gives({ parcel: "Back", text: "x", points: [{ id: 1, state: "allowed", why: "the old dates are gone" }] });
  g.next("writes"); g.gives({ parcel: "Patch", text: "v3" });
  assert.deepEqual(runs("old date: Expected 2, got 3 at C:/x/y/date.test.js:20:3"), ["Ran", "allowed"]);
  g.next("reviews"); g.gives({ parcel: "Remarks", text: "x" });
  g.next("writes"); g.gives({ parcel: "Patch", text: "v4" });
  assert.deepEqual(runs("old date: Cannot read properties of undefined"), ["Red", "open"]);
});

test("the same files given once more are no new version; what was said of them holds, and a judge may take back what another left open", () => {
  const s = robot(), g = player(s, "t"), glb = (print) => [{ ...file("a.glb"), print }], give1 = (print, more = {}) => { g.next("makes"); g.gives({ parcel: "Model", text: "x", files: glb(print), ...more }); g.next("checks"); g.gives(triangles(4000)); return g.next("looks"); };
  give1("one"); g.gives({ parcel: "Faults", text: "x", points: [{ what: "bent visor" }] });
  assert.match(give1("one", { points: [{ id: 2, state: "disputed", why: "it is so on the drawing" }] }), /\[Model\], version 1, by Maker; it was given again with the same files, nothing in them has changed\./);
  g.gives({ parcel: "Fine", text: "x", points: [{ id: 2, state: "nofault", why: "right" }] });
  assert.deepEqual(g.points().map((x) => [x.state, x.version]), [["open", 1], ["nofault", 1]]);
  g.next("turns"); g.gives({ parcel: "Wishes", text: "x" });
  assert.match(give1("two"), /\[Model\], version 2, by Maker\./);
  assert.match(caseText(s, g.r), /Maker: \[Model\], version 1, given again: the same files\n/);
});

test("the answer of a precise tool as remarks: known again by the check and the place, whatever the file is called; a check that did not see all closes nothing", () => {
  const on = (as) => ({ on: true, as, set: {} }), report = (file, points, seen = {}) => ({ tool: "mesh", unchecked: [{ check: "normals", why: "x" }], seen, settings: { checks: { open: on("fault"), thin: on("look"), size: on("fact"), normals: on("fault"), skew: { ...on("fault"), on: false } }, set: {}, said: [] }, found: points });
  const at = { check: "open", as: "fault", n: 3, place: "Visor, high, left (12.5, 40 px)", where: { file: "D:/a/robot.glb", point: [1, 2, 3] } }, of = (r, file) => kase.remarksOf(r, (f) => `${f.check}!`, [file]);
  const a = of(report("robot.glb", [at, { check: "thin", as: "look", measured: 0.2, limit: 0.5, unit: "mm", where: { file: "D:/a/robot.glb", part: "Strap.001" } }, { check: "size", as: "fact", measured: 1 }]), "D:/a/robot.glb");
  assert.deepEqual(a, { points: [{ what: "open!", where: at.place, check: "mesh.open", key: "Visor, high, left", value: 3, worse: "more" }, { what: "thin!", check: "mesh.thin", key: "Strap.001", value: 0.2, worse: "less", limit: 0.5, unit: "mm" }],
    checked: [{ check: "mesh.open" }, { check: "mesh.thin" }, { check: "mesh.size" }], missed: true });
  const b = of(report("robot_v2.glb", [{ ...at, n: 5, place: "Visor, high, left (12.9, 41 px)" }], { thin: { of: 9, done: 4 } }), "D:/b/robot_v2.glb");
  assert.deepEqual([b.points[0].key, b.checked.map((x) => x.check)], ["Visor, high, left", ["mesh.open", "mesh.size"]]);
  assert.equal(of({ ...report("", [{ check: "open", as: "fault", vars: { said: "it broke" } }]), unchecked: [] }, "x").points[0].cause, "it broke");
  assert.deepEqual(kase.remarksOf(report("", [at, { check: "thin", as: "look" }]), () => "x", [], true).points.map((x) => x.hard), [true, undefined]); // at a gate
  // a finding that names nothing but the file: twice in a row it is the same one
  const s = robot(), g = player(s, "t"), found = (n) => of({ ...report("", [{ check: "open", as: "fault", measured: n, limit: 3450, where: { file: `D:/a/v${n}.glb` } }]), unchecked: [] }, `D:/a/v${n}.glb`);
  const round = (n) => { g.next("makes"); g.gives({ parcel: "Model", text: `${n}` }); g.next("checks"); g.gives({ parcel: "Measured", text: "x", ...found(n) }); g.next("looks"); };
  round(5428);
  assert.equal(g.points()[0].key, "");
  g.tells("fine", { on: [{ id: 1, state: "allowed" }] });
  g.gives({ parcel: "Faults", text: "x" }); round(5400);
  assert.deepEqual(g.points().map((x) => [x.id, x.state, x.value]), [[1, "allowed", 5400]]);
});

test("what the user lets be: up to the number they had before them, also when it was mended in between; a late word changes nothing newer", () => {
  const s = schemeOf(ROBOT.replace("rounds: 3", "rounds: 30"), (x, of) => { of("Measured").review = "Model"; of("Faults").review = "Model"; }), g = player(s, "t"), clean = { parcel: "Measured", text: "x", points: [], checked: [{ check: "triangles" }] }, state = () => { const x = g.points()[0]; return [x.state, x.value, x.version]; };
  const round = (n) => { g.next("makes"); g.gives({ parcel: "Model", text: "x" }); g.next("checks"); g.gives(n ? triangles(n) : clean); g.next("looks"); };
  const again = (n) => { g.gives({ parcel: "Faults", text: "x" }); round(n); return state(); };
  round(5428); g.gives({ parcel: "Fine", text: "x" });
  g.next("turns"); const looked = now(); g.gives({ parcel: "Wishes", text: "x" });
  round(5600);
  g.tells("let it be", { on: [{ id: 1, state: "allowed", version: kase.lookedAt(s, g.r, 1, looked) }] }); // it was said of 5428, while 5600 was there already
  assert.deepEqual(state(), ["open", 5600, 2]);
  assert.deepEqual([again(5300), again(0), again(5400), again(5500)], [["allowed", 5300, 3], ["fixed", 5300, 4], ["allowed", 5400, 5], ["open", 5500, 6]]);
  g.tells("up to this", { on: [{ id: 1, state: "allowed" }] });
  assert.deepEqual(state(), ["allowed", 5500, 6]);
  g.gives({ parcel: "Faults", text: "x" }); g.next("makes"); g.gives({ parcel: "Model", text: "x" });
  g.next("checks"); g.gives({ parcel: "Measured", text: "x", points: [{ what: "Triangles", check: "triangles", key: "triangles", worse: "more" }] }); // no number this time
  assert.deepEqual(state(), ["open", undefined, 7]);
  // one who looked at the first version speaks when the second was looked at already
  const t = robot(), h = player(t, "t");
  h.next("makes"); h.gives({ parcel: "Model", text: "x" }); h.next("checks"); h.gives(triangles(10)); h.next("looks");
  const first = h.r.givens.find((x) => x.parcel === "Model"), at = h.r.givens.at(-1);
  h.r.givens.push({ ...first, no: 8, at: now() }, { ...at, no: 9, of: 8, at: now(), points: [{ ...at.points[0], value: 20 }] });
  assert.equal(h.gives({ parcel: "Fine", text: "x", points: [{ id: 1, state: "fixed" }] }), "");
  assert.deepEqual([h.points()[0].state, h.points()[0].steps.at(-1).late, h.points()[0].steps.at(-1).value], ["open", true, 10]);
});

test("two gates in a row: each sends back for what it found itself, and closes nothing of the other one, whatever their checks are called", () => {
  const s = schemeOf(`  const task = block.input("Task", { text: true }), patch = block.parcel("Patch", { text: true }), redA = block.parcel("Red A", { text: true }), ranA = block.parcel("Ran A", { text: true }), redB = block.parcel("Red B", { text: true }), ranB = block.parcel("Ran B", { text: true });
  const writes = block.ai("codex", { name: "Ann", prompt: "a" }).does("writes"), a = block.code.does("a", { run: () => ({ parcel: ranA, text: "x" }) }), b = block.code.does("b", { run: () => ({ parcel: ranB, text: "x" }) }), me = block.person.does("decides", { shows: [patch] });
  block.arrow(block.start, writes, task); block.arrow(writes, a, patch); block.arrow(a, writes, redA, { rounds: 5, then: b }); block.arrow(a, b, ranA); block.arrow(b, writes, redB, { rounds: 5, then: me }); block.arrow(b, me, ranB);
  const ok = block.parcel("Ok"); block.arrow(me, block.end, ok);`, (x, of, at) => { for (const n of ["Red A", "Ran A", "Red B", "Ran B"]) of(n).review = "Patch"; at("a").gate = { back: "Red A", on: "Ran A" }; at("b").gate = { back: "Red B", on: "Ran B" }; });
  const g = player(s, "t"), runs = (what, ...names) => { g.next(what); g.gives({ ...failed(...names), parcel: `Ran ${what.toUpperCase()}` }); return g.r.givens.at(-1).parcel; };
  g.next("writes"); g.gives({ parcel: "Patch", text: "v1" });
  assert.deepEqual([runs("a"), runs("b", "old date")], ["Ran A", "Red B"]);
  g.next("writes"); g.gives({ parcel: "Patch", text: "v2", points: [{ id: 1, state: "fixed" }] });
  assert.equal(runs("a"), "Ran A");
  assert.deepEqual([g.points()[0].state, runs("b"), g.points()[0].state], ["open", "Ran B", "fixed"]);
});

test("the same moment by the clock: what was taken later counts later, now and when the run is read again", () => {
  const s = robot(), g = player(s, "t"), read = () => kase.pointsOf(s, JSON.parse(JSON.stringify(g.r)))[0].state;
  const round = (n) => { g.next("makes"); g.gives({ parcel: "Model", text: "x" }); g.next("checks"); g.gives(triangles(n)); g.next("looks"); };
  round(5428);
  frozen = true;
  try {
    g.tells("fine", { on: [{ id: 1, state: "allowed" }] }); g.gives({ parcel: "Faults", text: "x" }); round(6100);
    assert.deepEqual([g.points()[0].state, read()], ["open", "open"]);
    g.tells("fine too", { on: [{ id: 1, state: "allowed" }] });
    assert.deepEqual([g.points()[0].state, read()], ["allowed", "allowed"]);
  } finally { frozen = false; }
});

test("whose work a remark is on: what lies there speaks of an earlier version; of two works the parcel says which; one further down may settle what one above it found", () => {
  const s = schemeOf(ROBOT.replace('{ shows: [task, model] }', '{ shows: [task] }'), (x, of) => { of("Measured").review = "Model"; of("Faults").review = "Model"; }), g = player(s, "t");
  g.next("makes"); g.gives({ parcel: "Model", text: "v1" }); g.next("checks");
  g.r.givens.push({ ...g.r.givens.at(-1), no: 9, text: "v2", at: now() });
  g.gives(triangles(10));
  assert.match(g.next("looks"), /The work now: \[Model\], version 1, by Maker\./);
  g.gives({ parcel: "Faults", text: "x", points: [{ what: "bent" }] });
  assert.deepEqual(g.points().map((x) => x.version), [1, 1]);
  const t = schemeOf(`  const task = block.input("Task", { text: true }), text = block.parcel("Text", { text: true }), pic = block.parcel("Picture", { text: true }), onText = block.parcel("On the text", { text: true }), onPic = block.parcel("On the picture", { text: true }), fine = block.parcel("Fine"), good = block.parcel("Good"), ok = block.parcel("Ok");
  const writes = block.ai("codex", { name: "W", prompt: "w" }).does("writes"), draws = block.ai("codex", { name: "D", prompt: "d" }).does("draws", { shows: [text] }), eve = block.ai("claude", { name: "Eve", prompt: "e" }).does("looks", { shows: [text] }), max = block.ai("gemini", { name: "Max", prompt: "m" }).does("looks last", { shows: [pic] }), me = block.person.does("decides");
  block.arrow(block.start, writes, task); block.arrow(writes, draws, text); block.arrow(draws, eve, pic); block.arrow(eve, writes, onText, { rounds: 3, then: max }); block.arrow(eve, draws, onPic, { rounds: 3, then: max }); block.arrow(eve, max, fine); block.arrow(max, me, good); block.arrow(me, block.end, ok);`,
  (x, of) => { of("On the text").review = "Text"; of("On the picture").review = "Picture"; });
  const h = player(t, "t");
  h.next("writes"); h.gives({ parcel: "Text", text: "v1" }); h.next("draws"); h.gives({ parcel: "Picture", text: "p1" }); h.next("looks");
  assert.match(h.gives({ parcel: "Fine", points: [{ what: "a typo" }] }), /Of which work is it: \[Text\] or \[Picture\]\?/);
  assert.equal(h.gives({ parcel: "On the picture", text: "x", points: [{ what: "too dark" }] }), "");
  h.next("draws"); h.gives({ parcel: "Picture", text: "p2" }); h.next("looks"); h.gives({ parcel: "Fine" });
  h.next("looks last");
  assert.equal(h.gives({ parcel: "Good", points: [{ id: 1, state: "nofault", why: "it is a night" }] }), "");
  assert.deepEqual(h.points().map((x) => [x.work, x.state, x.version]), [["Picture", "nofault", 2]]);
});

const ICONS = `  const task = block.input("Task", { text: true }), list = block.parcel("List", { text: true }), icon = block.parcel("Icon", { text: true }), wrong = block.parcel("Wrong", { text: true }), fine = block.parcel("Fine");
  const ann = block.ai("claude", { name: "Ann", prompt: "a", copies: 3 }), eve = block.ai("gemini", { name: "Eve", prompt: "e", copies: 3 }), plans = block.ai("codex", { name: "Lead", prompt: "l" }).does("plans");
  const icons = block.each("Icons", { of: list, item: "One", atOnce: 3 }, (one) => {
    const draws = ann.does("draws"), checks = eve.does("checks");
    one.arrow(one.start, draws, one.item); one.arrow(draws, checks, icon); one.arrow(checks, draws, wrong, { rounds: 3, then: one.end }); one.arrow(checks, one.end, fine);
  });
  const all = block.parcel("All of them", { text: true }), series = block.ai("claude", { name: "Max", prompt: "m" }).does("looks at the series"), reads = block.person.does("reads");
  const redo = block.parcel("Redo", { revise: icons.all, text: true }), ok = block.parcel("Ok");
  block.arrow(block.start, plans, task); block.arrow(plans, icons, list); block.arrow(icons, series, icons.all); block.arrow(series, reads, all);
  block.arrow(reads, icons, redo); block.arrow(reads, block.end, ok);`;

test("twenty icons: each has a case of its own, a word to all reaches those at work, a returned one goes on with its case", () => {
  const s = schemeOf(ICONS, (x, of) => { of("All of them").review = "Icons"; x.squares.find((q) => q.each).each.scheme.parcels.find((p) => p.name === "Wrong").content.review = "Icon"; });
  const g = player(s, "Icons"), keys = Array.from({ length: 20 }, (_, i) => String(i + 1).padStart(2, "0")), { r } = g;
  const each = () => r.calls.filter((c) => squareOf(s, c.square).each).at(-1), part = (key) => partsOf(s, r).filter((p) => p.sub?.key === key).at(-1);
  const through = (key, faults = []) => { // one icon: drawn, sent back as often as there are faults, then fine
    for (const what of [...faults, ""]) {
      const p = part(key);
      g.next("draws", p); g.gives({ parcel: "Icon", text: `${key} drawn` });
      g.next("checks", p); assert.equal(g.gives(what ? { parcel: "Wrong", text: "no", points: [{ what }] } : { parcel: "Fine", points: kase.pointsFor(s, r, p, g.call()).filter((x) => x.state === "open" && x.thing).map((x) => ({ id: x.id, state: "fixed" })) }), "");
    }
    feed(s, r, each(), now());
  };
  const opens = () => { for (const x of toAsk(s, r)) x.state = "open"; assert.equal(openEach(s, r, each()), undefined); feed(s, r, each(), now()); };
  const closes = () => pass(s, r, each(), gathered(s, r, each(), (key) => file(`${key}.md`), now()), now());
  g.next("plans"); g.gives({ parcel: "List", text: keys.join("\n") });
  opens();
  through("01", ["too dark"]);
  g.tells("no outlines"); // while 02, 03 and 04 are at work
  g.tells("bigger keys", { item: "07" });
  assert.match(g.next("draws", part("02")), /#1, THE USER, to all: no outlines/);
  for (const key of keys.slice(1)) {
    if (key === "07") assert.match(g.next("draws", part("07")), /#1[\s\S]*#2, THE USER, of "07": bigger keys/);
    if (key === "08") assert.doesNotMatch(g.next("draws", part("08")), /bigger keys/);
    through(key, key === "03" ? ["crooked"] : []);
  }
  assert.deepEqual(g.points().map((x) => [x.id, x.thing.split("|")[1], x.state]), [[1, "01", "fixed"], [2, "03", "fixed"]]);
  assert.match(caseText(s, r), /- 01: through, version 2; it was made before #1 was said\n- 02: through, version 1\n/);
  closes();
  g.next("looks at the series");
  assert.equal(g.gives({ parcel: "All of them", text: "x", points: [{ what: "weak contrast", item: "03" }, { what: "weak contrast", item: "13" }] }), "");
  g.next("reads"); g.gives({ parcel: "Redo", text: "03 lighter, 07 darker", picked: [3, 7] });
  opens();
  assert.deepEqual(each().subs.map((x) => x.key), ["03", "07"]);
  const cover = g.next("draws", part("03"));
  assert.match(cover, /3\. Max: "03": weak contrast/);
  assert.match(cover, /mended: 2/);
  assert.doesNotMatch(cover, /"13"/);
  assert.match(cover, /#3, THE USER, at "reads": 03 lighter, 07 darker \(marked: 03\.md, 07\.md\)/);
  assert.equal(g.gives({ parcel: "Icon", text: "03 again", points: [{ id: 3, state: "fixed", why: "lighter" }] }), "");
  assert.match(g.next("checks", part("03")), /\[Icon\], version 3, by Ann[\s\S]*3\. Max: "03": weak contrast\n     The author says it is mended: lighter/);
  g.gives({ parcel: "Fine" }); through("07");
  closes();
  g.next("looks at the series"); // the one who raised it looks again
  assert.equal(g.gives({ parcel: "All of them", text: "x", points: [{ id: 3, state: "fixed" }] }), "");
  assert.deepEqual(g.points().map((x) => [x.id, x.state]), [[1, "fixed"], [2, "fixed"], [3, "fixed"], [4, "open"]]);
  // a decision on one thing comes to that one alone
  g.tells("leave its colour", { thing: kase.thingOf(part("03")), item: "03" });
  const w = kase.wordsOf(s, r).at(-1), hears = (p) => kase.wordsFor(s, r, p).some((x) => x.no === w.no && kase.reaches(p, {}, x));
  assert.deepEqual([hears(part("03")), hears(part("07")), hears(g.root())], [true, false, false]);
});

test("things whose small scheme keeps no remarks: one on the series reaches its author with nothing else said; a list given anew goes on with the things it has", () => {
  const s = schemeOf(`${ICONS}\n  const anew = block.parcel("Anew", { text: true }); block.arrow(reads, plans, anew);`, (x, of) => { of("All of them").review = "Icons"; }), g = player(s, "Icons for a game"), { r } = g;
  const each = () => r.calls.filter((c) => squareOf(s, c.square).each).at(-1), part = (key) => partsOf(s, r).filter((p) => p.sub?.key === key).at(-1);
  const all = (points) => {
    for (const x of toAsk(s, r)) x.state = "open"; assert.equal(openEach(s, r, each()), undefined); feed(s, r, each(), now());
    for (const { key } of each().subs) { g.next("draws", part(key)); g.gives({ parcel: "Icon", text: `${key} drawn` }); g.next("checks", part(key)); g.gives({ parcel: "Fine" }); feed(s, r, each(), now()); }
    pass(s, r, each(), gathered(s, r, each(), (key) => file(`${key}.md`), now()), now());
    g.next("looks at the series"); assert.equal(g.gives({ parcel: "All of them", text: "x", points }), ""); g.next("reads");
  };
  g.next("plans"); g.gives({ parcel: "List", text: "Sun\nMoon\nStar" });
  all([{ what: "weak contrast", item: "moon" }]);
  g.gives({ parcel: "Redo", text: "", picked: [2] });
  for (const x of toAsk(s, r)) x.state = "open"; openEach(s, r, each()); feed(s, r, each(), now());
  const cover = g.next("draws", part("Moon"));
  assert.match(cover, /what holds now\.\nThe task the run began with:\nIcons for a game\nOpen remarks:\n  1\. Max: "moon": weak contrast\nWith your parcel say what you did about the remarks/);
  g.gives({ parcel: "Icon", text: "Moon again", points: [{ id: 1, state: "fixed" }] }); g.next("checks", part("Moon")); g.gives({ parcel: "Fine" });
  pass(s, r, each(), gathered(s, r, each(), (key) => file(`${key}.md`), now()), now());
  g.next("looks at the series"); g.gives({ parcel: "All of them", text: "x" }); g.next("reads");
  g.gives({ parcel: "Anew", text: "no sun, the moon first" });
  g.next("plans"); g.gives({ parcel: "List", text: "moon\nStar" });
  all([]);
  assert.deepEqual([g.points().map((x) => x.state), kase.versionsOf(s, r, kase.thingOf(part("moon")), "Icon").length], [["open"], 3]);
  assert.match(caseText(s, r), /- Sun \(not in the newest list\): through; it was made before #1 was said\n- moon: through\n- Star: through\n/);
});

test("two lines of the same name, and one that is called like the second of them: every thing has a name of its own", () => {
  const { thingsOf } = main("flow/each");
  assert.deepEqual(thingsOf({ text: "Leaf\nLeaf\nLeaf (2)\nleaf", files: [] }).map((x) => x.key), ["Leaf", "Leaf (3)", "Leaf (2)", "leaf (4)"]);
});

test("those who judge together look for themselves first: from the second round on the open remarks and the maker's words lie in the file of the case", () => {
  const s = robot(), g = player(s, "t"), { callWords } = main("flow/workerWords"), { looksFirst } = main("flow/caseWords");
  g.next("makes"); g.gives({ parcel: "Model", text: "first try" }); g.next("checks"); g.gives(triangles(10)); g.next("looks");
  assert.equal(looksFirst(s, g.r, g.root(), g.call()), false);
  g.gives({ parcel: "Faults", points: [{ what: "the visor is bent" }] });
  assert.match(g.next("makes"), /Open remarks:[^]*the visor is bent/); // the one who mends reads them at once
  g.gives({ parcel: "Model", text: "the visor is straight now", points: [{ id: g.points().find((x) => /visor/.test(x.what)).id, state: "fixed" }] });
  g.next("checks"); g.gives(triangles(10)); g.next("looks");
  const c = g.call(), cover = coverOf(s, g.r, g.root(), c, "Claude", { anew: true, file: "case-9.md" }), words = callWords(s, g.r, c, "D:/x", { all: ["Claude", "Neon"], me: "Claude", cover, held: "case-9.md" });
  assert.equal(looksFirst(s, g.r, g.root(), c), true);
  assert.doesNotMatch(words, /visor/);
  assert.match(words, /There are \d+ open remarks[^]*lies in case-9\.md[^]*what its maker says of it lies in case-9\.md/);
  assert.match(caseText(s, g.r, g.root(), c), /the visor is bent[^]*the visor is straight now|the visor is straight now[^]*the visor is bent/);
});

test("a team that judges says its first word blind: nobody sees it before all have spoken, then all of them at once; a restart in between changes nothing", () => {
  const s = robot(), g = player(s, "t"), all = ["Claude", "Neon"];
  g.next("makes"); g.gives({ parcel: "Model", text: "x" }); g.next("checks"); g.gives(triangles(10)); g.next("looks");
  const q = squareOf(s, g.call().square), id = g.call().id;
  assert.deepEqual(talk.silent(g.r, q, g.call(), all), all);
  talk.say(g.r, q.id, "Claude", "the visor is bent", id, true, [], all);
  talk.hear(g.r, q.id, "Claude");
  assert.deepEqual([talk.unheard(g.r, q.id, "Neon"), talk.readable(g.r, q.id, "Neon"), talk.wakes(g.r, q, g.call(), all, "Neon")], [[], [], false]);
  assert.deepEqual(talk.silent(g.r, q, g.call(), all), ["Neon"]);
  assert.equal(talk.readable(g.r, q.id, "").length, 1); // the user sees it
  const r = JSON.parse(JSON.stringify(g.r)), c = r.calls.find((x) => x.id === id); // Focus is closed and opened again
  talk.say(r, q.id, "", "look at the ears too", id);
  assert.deepEqual(talk.unheard(r, q.id, "Neon").map((x) => x.text), ["look at the ears too"]);
  talk.hear(r, q.id, "Neon"); talk.hear(r, q.id, "Claude");
  assert.equal(talk.left(r, q, c), 4);
  talk.say(r, q.id, "Neon", "an ear is missing", id, false, [], all);
  talk.hear(r, q.id, "Neon", 2);
  assert.deepEqual(talk.unheard(r, q.id, "Neon").map((x) => x.text), ["the visor is bent"]);
  assert.deepEqual(talk.unheard(r, q.id, "Claude").map((x) => x.text), ["an ear is missing"]);
  assert.deepEqual([talk.silent(r, q, c, all), talk.left(r, q, c), talk.against(r, c, all)], [[], 4, ["Neon"]]);
  talk.say(r, q.id, "Neon", "agreed", id, true, [], all);
  assert.deepEqual([talk.left(r, q, c), talk.against(r, c, all), talk.against(r, c, all, Date.now() + 1000)], [3, [], ["Neon"]]); // a word of the user from elsewhere undoes it
});

test("two who judge side by side: neither is told what the other says of the same version; open is what one of them leaves open", () => {
  const s = schemeOf(`  const task = block.input("Task", { text: true }), text = block.parcel("Text", { text: true }), a1 = block.parcel("A1", { text: true }), b1 = block.parcel("B1", { text: true }), ok = block.parcel("Ok"), no = block.parcel("No", { text: true }), good = block.parcel("Good", { text: true });
  const writes = block.ai("codex", { name: "W", prompt: "w" }).does("writes"), a = block.ai("claude", { name: "A", prompt: "a" }).does("a reads"), b = block.ai("gemini", { name: "B", prompt: "b" }).does("b reads"), me = block.person.does("decides", { shows: [text] });
  block.arrow(block.start, writes, task); block.arrow(writes, a, text); block.arrow(writes, b, text); block.arrow(a, me, a1); block.arrow(b, me, b1); block.arrow(me, writes, no); block.arrow(me, block.end, ok);`, (x, of) => { of("A1").review = "Text"; of("B1").review = "Text"; });
  const g = player(s, "t");
  g.next("writes"); g.gives({ parcel: "Text", text: "v1" });
  g.next("a reads"); g.gives({ parcel: "A1", text: "x", points: [{ what: "too long" }] });
  assert.doesNotMatch(g.next("b reads"), /too long/);
  assert.doesNotMatch(caseText(s, g.r, g.root(), g.call()), /too long/);
  assert.match(g.gives({ parcel: "B1", text: "x", points: [{ id: 1, state: "fixed" }] }), /There is no remark 1 here/);
  g.gives({ parcel: "B1", text: "x", points: [{ what: "a typo" }] });
  g.next("decides"); g.gives({ parcel: "No", text: "mend it" });
  assert.match(g.next("writes"), /1\. A: too long\n  2\. B: a typo/);
  g.gives({ parcel: "Text", text: "v2", points: [{ id: 1, state: "fixed" }, { id: 2, state: "fixed" }] });
  g.next("a reads"); g.gives({ parcel: "A1", text: "x", points: [{ id: 1, state: "open", why: "still" }, { id: 2, state: "fixed" }] });
  g.next("b reads"); g.gives({ parcel: "B1", text: "x", points: [{ id: 1, state: "fixed" }] }); // B says nothing of its own remark, which A took for mended: it stays open
  assert.deepEqual(g.points().map((x) => [x.state, x.steps.at(-1).late ?? false]), [["open", true], ["open", false]]);
  assert.deepEqual(main("flow/caseView").caseView(s, g.r).events.at(-1).points.map((x) => [x.state, x.held]), [["fixed", "open"]]);
  g.next("decides"); g.gives({ parcel: "No", text: "once more" });
  g.next("writes"); g.gives({ parcel: "Text", text: "v3" });
  g.next("a reads"); g.gives({ parcel: "A1", text: "x" }); // the other way round: A is silent first
  g.next("b reads"); g.gives({ parcel: "B1", text: "x", points: [{ id: 1, state: "fixed" }, { id: 2, state: "fixed" }] });
  assert.deepEqual(g.points().map((x) => x.state), ["open", "fixed"]);
});

test("a gift made without knowing the user's latest word: what it did not know is named; the version it speaks of is the one that lay before it", () => {
  const s = robot(), g = player(s, "t"), root = g.root();
  g.next("makes");
  assert.deepEqual(kase.newsFor(s, g.r, root, g.call(), "X"), []);
  g.tells("make it red"); g.tells("and light");
  assert.deepEqual(kase.newsFor(s, g.r, root, g.call(), "X").map((w) => w.no), [1, 2]);
  kase.knows(s, g.r, root, g.call(), "X");
  g.tells("not that red");
  assert.deepEqual(kase.newsFor(s, g.r, root, g.call(), "X").map((w) => w.no), [3]);
  kase.knows(s, g.r, root, g.call(), "X"); g.gives({ parcel: "Model", text: "v1" });
  assert.equal(g.r.givens.at(-1).basis, 3);
  g.next("checks");
  g.r.givens.push({ no: 9, parcel: "Model", from: squareOf(s, g.r.calls[0].square).id, text: "v2, from elsewhere", files: [], round: 2, at: now() });
  g.gives(triangles(10));
  assert.equal(givenOf(g.r, g.r.givens.at(-1).of).text, "v1");
  assert.deepEqual(g.points().map((x) => x.version), [1]);
});

test("a full valve leaves out nobody who has to look at the work", () => {
  const arrow = (s, parcel) => s.arrows.find((a) => a.parcel === parcel && a.rounds), what = (s, ids) => ids.map((id) => squareOf(s, id).what);
  const past = schemeOf(CODE.replace("rounds: 5, then: reviews", "rounds: 5, then: decides"), () => {});
  assert.deepEqual(what(past, leapt(past, arrow(past, "Red"))), ["reviews"]); // from the tests straight to the user, past the one who judges
  const s = code();
  assert.deepEqual([leapt(s, arrow(s, "Red")), leapt(s, arrow(s, "Remarks"))], [[], []]);
  const two = schemeOf(`  const task = block.input("Task", { text: true }), text = block.parcel("Text", { text: true }), red = block.parcel("Red", { text: true }), fine = block.parcel("Fine"), a1 = block.parcel("A1", { text: true }), b1 = block.parcel("B1", { text: true }), ok = block.parcel("Ok");
  const writes = block.ai("codex", { name: "W", prompt: "w" }).does("writes"), tests = block.code.does("tests", { run: () => ({ parcel: fine }) }), a = block.ai("claude", { name: "A", prompt: "a" }).does("a reads"), b = block.ai("gemini", { name: "B", prompt: "b" }).does("b reads"), me = block.person.does("decides");
  block.arrow(block.start, writes, task); block.arrow(writes, tests, text); block.arrow(tests, writes, red, { rounds: 1, then: a }); block.arrow(tests, a, fine); block.arrow(tests, b, fine); block.arrow(a, me, a1); block.arrow(b, me, b1); block.arrow(me, block.end, ok);`,
  (x, of) => { of("A1").review = "Text"; of("B1").review = "Text"; });
  const v = arrow(two, "Red");
  assert.deepEqual(what(two, leapt(two, v)), ["b reads"]);
  // a way to the second judge leads through somebody else, both are needed; and ways of which only one is taken
  const HEAD = `const task = block.input("Task", { text: true }), text = block.parcel("Text", { text: true }), red = block.parcel("Red", { text: true }), fine = block.parcel("Fine"), odd = block.parcel("Odd"), more = block.parcel("More"), a1 = block.parcel("A1", { text: true }), b1 = block.parcel("B1", { text: true }), ok = block.parcel("Ok");
  const writes = block.ai("codex", { name: "W", prompt: "w" }).does("writes"), tests = block.code.does("tests", { run: () => ({ parcel: fine }) }), prep = block.code.does("prepares", { run: () => ({ parcel: more }) }), a = block.ai("claude", { name: "A", prompt: "a" }).does("a reads"), b = block.ai("gemini", { name: "B", prompt: "b" }).does("b reads"), me = block.person.does("decides");
  block.arrow(block.start, writes, task); block.arrow(writes, tests, text); block.arrow(prep, b, more); block.arrow(a, me, a1); block.arrow(b, me, b1); block.arrow(me, block.end, ok);`, review = (x, of) => { of("A1").review = "Text"; of("B1").review = "Text"; };
  const both = schemeOf(`${HEAD} block.arrow(tests, writes, red, { rounds: 2, then: a }); block.arrow(tests, a, fine); block.arrow(tests, prep, fine); block.arrow(tests, me, odd, { context: true });`, review);
  assert.deepEqual(what(both, leapt(both, arrow(both, "Red"))), ["b reads"]);
  const either = schemeOf(`${HEAD} block.arrow(tests, writes, red, { rounds: 2, then: a }); block.arrow(tests, a, fine); block.arrow(tests, prep, odd);`, review);
  assert.deepEqual(leapt(either, arrow(either, "Red")), []);
  v.thenAlso = [two.squares.find((q) => q.what === "b reads").id];
  assert.deepEqual(leapt(two, v), []);
  const r = begin(two, 1, { text: "t", files: [] });
  give(two, r, r.calls[0], { parcel: "Text", text: "x" }); give(two, r, r.calls[1], { parcel: "Red", text: "x" });
  assert.deepEqual(what(two, toAsk(two, r).map((c) => c.square)), ["a reads", "b reads"]);
});

test("a run that an earlier Focus wrote down is read as it is: its words get their numbers, nothing of it is lost", () => {
  const s = robot(), g = player(s, "t");
  g.next("makes"); g.gives({ parcel: "Model", text: "v1" }); g.next("checks"); g.gives({ parcel: "Measured", text: "4996" }); g.next("looks"); g.gives({ parcel: "Fine", text: "x" });
  g.next("turns"); g.gives({ parcel: "Wishes", text: "rounder" });
  talk.say(g.r, squareOf(s, g.r.calls[0].square).id, "", "and red", 104);
  const old = JSON.parse(JSON.stringify(g.r));
  for (const x of [...old.givens, ...old.calls]) for (const k of ["word", "basis", "of", "points", "checked"]) delete x[k];
  const was = JSON.parse(JSON.stringify(old)), words = kase.wordsOf(s, old);
  assert.deepEqual(words.map((w) => [w.no, w.text]), [[1, "rounder"], [2, "and red"]]);
  assert.deepEqual([kase.pointsOf(s, old), kase.newsFor(s, old, { s, r: old }, old.calls[0], "Maker")], [[], []]);
  for (const x of [...old.givens, ...Object.values(old.chats).flatMap((y) => y.says)]) delete x.word;
  assert.deepEqual(old, was);
  assert.equal(coverOf(s, begin(s, 2, { text: "t", files: [] }), { s, r: begin(s, 2, { text: "t", files: [] }) }, begin(s, 2, { text: "t", files: [] }).calls[0], "Maker").includes("Open remarks"), false);
  assert.match(wrongIn(parcelOf(s, "Faults"), { text: "" }), /it says nothing/);
  assert.equal(wrongIn(parcelOf(s, "Faults"), { text: "", points: [{ what: "x" }] }), undefined);
});

test("a fact that was not looked at this time does not send the work back again: it goes on to the judge, who is told; said to be all, a clean answer closes it", () => {
  const s = code(), g = player(s, "t"), found = (what) => ({ what, key: what, check: what, hard: true }), state = () => g.points().map((x) => [x.what, x.state]);
  g.next("writes"); g.gives({ parcel: "Patch", text: "v1", files: [file("a.ts")] });
  g.next("tests"); g.gives({ parcel: "Ran", text: "x", points: [found("A"), found("B")], checked: [{ check: "A" }, { check: "B" }] });
  assert.equal(g.r.givens.at(-1).parcel, "Red");
  g.next("writes"); g.gives({ parcel: "Patch", text: "v2", files: [file("b.ts")] });
  g.next("tests"); g.gives({ parcel: "Ran", text: "x", points: [], checked: [{ check: "B" }] }); // it did not get to A
  assert.deepEqual([g.r.givens.at(-1).parcel, state()], ["Ran", [["A", "open"], ["B", "fixed"]]]);
  assert.match(g.next("reviews"), /1\. Focus: A \[a fact: only its check closes it, or the user\] \[found in version 1; this one was not checked for it\]/);
  g.gives({ parcel: "Remarks", text: "look at A" });
  g.next("writes"); g.gives({ parcel: "Patch", text: "v3", files: [file("c.ts")] });
  g.next("tests"); g.gives({ parcel: "Ran", text: "x", points: [], checked: [{ check: "A", key: "other" }, { check: "code" }] }); // it names what it looked at, and that was another place
  assert.deepEqual([g.r.givens.at(-1).parcel, g.r.givens.at(-1).checked, state()[0]], ["Ran", [{ check: "code" }], ["A", "open"]]);
  g.next("reviews"); g.gives({ parcel: "Remarks", text: "still A" });
  g.next("writes"); g.gives({ parcel: "Patch", text: "v4", files: [file("d.ts")] });
  g.next("tests"); g.gives({ parcel: "Ran", text: "x", ...main("flow/toolSquare").foundBy({ points: [] }, true) });
  assert.deepEqual([g.r.givens.at(-1).parcel, state()], ["Ran", [["A", "fixed"], ["B", "fixed"]]]);
  const { foundBy } = main("flow/toolSquare"); // neither what was found nor what was looked at: nothing was
  assert.deepEqual([foundBy({ text: "no data" }, true), foundBy(undefined ?? {}, true).checked, foundBy({ points: ["x"], checked: ["y"] }).checked], [{ points: [], checked: [] }, [], [{ check: "y" }]]);
});

test("a fact and an advice at one place are a fact in either order; what is advice in the next version is no fact any more; words with other numbers are another trouble", () => {
  const play = (...rounds) => {
    const s = code(), g = player(s, "t");
    return rounds.map((points, i) => { if (i && g.r.givens.at(-1).parcel === "Ran") { g.next("reviews"); g.gives({ parcel: "Remarks", text: "again" }); } g.next("writes"); g.gives({ parcel: "Patch", text: `${i}`, files: [file(`${i}.ts`)] }); g.next("tests"); g.gives({ parcel: "Ran", text: "x", points, checked: [{ check: "*" }] }); return [g.r.givens.at(-1).parcel, ...g.points().map((x) => [x.state, !!x.hard])]; });
  };
  const fact = { what: "bones", check: "b", key: "k", hard: true }, advice = { what: "bones", check: "b", key: "k" };
  assert.deepEqual([play([advice, fact]), play([fact, advice])], [[["Red", ["open", true]]], [["Red", ["open", true]]]]);
  assert.deepEqual(play([fact], [advice], [fact]), [["Red", ["open", true]], ["Ran", ["open", false]], ["Red", ["open", true]]]);
  const s = code(), g = player(s, "t"), bones = (n) => ({ parcel: "Ran", text: "x", points: [{ what: `${n} bones instead of 52`, hard: true }], checked: [{ check: "*" }] });
  g.next("writes"); g.gives({ parcel: "Patch", text: "1", files: [file("1.ts")] }); g.next("tests"); g.gives(bones(51));
  g.tells("I let remark 1 be.\nthe tail has none", { on: [{ id: 1, state: "allowed", version: 1 }] });
  for (const [n, state] of [[51, "allowed"], [12, "open"]]) { g.next("writes"); g.gives({ parcel: "Patch", text: `${n}`, files: [file(`${n}.ts`)] }); g.next("tests"); g.gives(bones(n)); assert.deepEqual(g.points().map((x) => x.state), [state]); if (n === 51) { g.next("reviews"); g.gives({ parcel: "Remarks", text: "on" }); } }
});

test("a build that newer work did not come out of any more is not taken for it: at the user's square, for the next AI, in the result", () => {
 for (const shows of ["shows: [game], ", ""]) { // what is looked at first may be named by main alone
  const s = schemeOf(`  const task = block.input("Task", { text: true }), hand = block.parcel("By hand", { files: 1 }), broken = block.parcel("Broken", { text: true }), game = block.parcel("Game file", { files: 1 }), wish = block.parcel("Wish", { text: true }), ok = block.parcel("Ok");
  const makes = block.ai("codex", { name: "M", prompt: "m" }).does("makes"), builds = block.code.does("builds", { run: () => ({ parcel: game }) }), me = block.person.does("takes", { ${shows}main: game });
  block.arrow(block.start, makes, task); block.arrow(makes, builds, hand); block.arrow(builds, makes, broken, { rounds: 2, then: me }); block.arrow(builds, me, game); block.arrow(me, makes, wish); block.arrow(me, block.end, ok);
  block.result({ main: game });`, () => {}), g = player(s, "t"), hand = (n) => { g.next("makes"); g.gives({ parcel: "By hand", files: [file(`${n}.blend`)] }); g.next("builds"); };
  hand(1); g.gives({ parcel: "Game file", files: [file("1.fbx")] }); g.next("takes");
  const built = g.r.givens.at(-1).no;
  assert.equal(g.call().stale, undefined);
  g.gives({ parcel: "Wish", text: "rounder" });
  for (const n of [2, 3]) { hand(n); g.gives({ parcel: "Broken", text: "no second mesh" }); }
  g.next("takes");
  assert.deepEqual([g.call().shows, g.call().stale], [shows ? [built] : [], [built]]);
  assert.deepEqual(main("flow/caseView").caseView(s, g.r).work, { given: built, version: 1, behind: true, stale: true });
  if (shows) assert.match(main("flow/workerWords").callWords(s, g.r, g.call(), "D:/x"), /NOT of the newest work: that did not get as far as \[Game file\]/);
  g.gives({ parcel: "Ok" });
  assert.deepEqual([g.r.state, g.r.stale], ["done", [built]]);
 }
});

test("the case as the window shows it: what holds now, the number the user named, the judges' last word, and all that happened in its order", () => {
  const { caseView } = main("flow/caseView"), s = robot(), g = player(s, "Limit: 3450"), see = () => caseView(s, g.r), kinds = () => see().events.map((e) => [e.kind, e.version, (e.points ?? []).map((p) => [p.state, p.again, p.was])]);
  g.next("makes"); g.tells("5000, a little more is fine"); g.gives({ parcel: "Model", text: "v1", files: [file("a.glb")] });
  g.next("checks"); g.gives(triangles(8100));
  g.next("looks"); g.gives({ parcel: "Faults", text: "too many", points: [{ id: 1, state: "open", why: "on the back, unseen" }] });
  g.next("makes"); g.gives({ parcel: "Model", text: "v2", files: [file("b.glb")], points: [{ id: 1, state: "disputed", why: "the head goes flat" }] });
  g.next("checks"); g.gives(triangles(5428));
  g.next("looks"); g.gives({ parcel: "Fine", text: "good", points: [{ id: 1, state: "open", why: "leave it" }] });
  g.next("turns");
  const at = see(), [p] = at.points;
  assert.deepEqual([p.limit, p.said, p.value, p.word, p.by, p.old], [3450, { value: 5000, text: "5000, a little more is fine" }, 5428, { who: "Claude + Neon", why: "leave it" }, "Focus", undefined]);
  assert.deepEqual([at.yours[g.call().id], at.work, at.words.map((w) => w.text)], [[1], { given: 5, version: 2 }, ["5000, a little more is fine"]]);
  assert.deepEqual(kinds(), [["task", undefined, []], ["word", undefined, []], ["work", 1, []], ["review", undefined, [["open", undefined, undefined]]], ["review", undefined, [["open", undefined, undefined]]],
    ["work", 2, [["disputed", undefined, undefined]]], ["review", undefined, [["open", true, 8100]]], ["gave", undefined, [["open", undefined, undefined]]]]);
  // let be: the words of that are no number the user named, the reason stands beside it
  g.tells("I let remark 1 be: Triangles, 5428.\nthe head is seen close", { on: [{ id: 1, state: "allowed", version: 2, why: "the head is seen close" }] });
  assert.deepEqual([see().points[0].state, see().points[0].let, see().points[0].said.value, see().words.length], ["allowed", { text: "the head is seen close" }, 5000, 1]);
  assert.deepEqual([see().events.at(-1).kind, see().events.at(-1).points], ["let", [{ id: 1, what: "Triangles", state: "allowed", why: "the head is seen close", value: 5428 }]]);
  // what the time gave in the user's place is not told as theirs
  g.r.givens.push({ ...g.r.givens.at(-1), no: 90, from: s.squares.find((q) => q.who === "").id, at: Date.now() + 9e6, term: true, points: undefined, text: "", files: [] });
  assert.deepEqual([see().events.at(-1).kind, see().events.at(-1).term, see().events.at(-2).term], ["gave", true, undefined]);
  assert.equal(caseView(s, g.r, false).events, undefined);
});

test("the case in the window promises nothing that did not happen: an author claims, a check that did not look is not clean, a number of something else is not the user's", () => {
  const { caseView } = main("flow/caseView"), s = robot(), g = player(s, "a robot"), see = () => caseView(s, g.r), checks = () => see().events.filter((e) => e.who[0] === "code").map((e) => e.verdict), said = () => see().points[0].said?.value;
  const round = (no, points, checked, more = {}) => { g.next("makes"); g.gives({ parcel: "Model", text: `v${no}`, files: [{ ...file(`${no}.glb`), print: `${no}` }], ...more }); g.next("checks"); g.gives({ parcel: "Measured", text: "x", points, checked }); g.next("looks"); };
  g.next("makes"); g.tells("the texture is 4096, and 5000 x 5000 pixels are too many");
  round(1, [], []); g.gives({ parcel: "Faults", text: "it was not read" });
  round(2, triangles(5428).points, triangles(5428).checked); g.gives({ parcel: "Faults", text: "too many", points: [{ id: 1, state: "open", why: "fewer" }] });
  round(3, [], [{ check: "holes" }], { points: [{ id: 1, state: "fixed", why: "I took some away" }] });
  assert.deepEqual([checks(), said()], [["none", undefined, "part"], undefined]);
  assert.deepEqual(see().events.filter((e) => e.version === 3)[0].points, [{ id: 1, what: "Triangles", state: "fixed", why: "I took some away", claim: true }]);
  assert.deepEqual([see().points[0].claim, see().points[0].word], ["I took some away", { who: "Claude + Neon", why: "fewer", version: 2 }]);
  g.tells("not over 7000 triangles", { item: "head" });
  assert.equal(said(), undefined);
  const word = g.tells("5 000 triangles are fine");
  assert.equal(said(), 5000);
  // allowed by one who judges, by the user's words: these stand as they were said, and who took them so
  g.gives({ parcel: "Fine", text: "good", points: [{ id: 1, state: "allowed", word, why: "it is a little more" }] });
  assert.deepEqual(see().points[0].let, { text: "5 000 triangles are fine", by: "Claude + Neon", note: "it is a little more" });
  assert.equal(see().events.at(-1).points[0].quote, "5 000 triangles are fine");
  // what is to be hidden till the end is hidden in a run that was interrupted too
  parcelOf(s, "Measured").content.hidden = true;
  const seen = (state) => { g.r.state = state; return checks().length; };
  assert.deepEqual([seen("cut"), seen("done")], [0, 3]);
  // a fact is let be with a reason alone
  const f = code(), h = player(f, "t");
  h.next("writes"); h.gives({ parcel: "Patch", text: "v1" }); h.next("tests"); h.gives(failed("old date"));
  for (const [why, state] of [["", "open"], ["the date is right", "allowed"]]) { h.tells("I let remark 1 be.", { on: [{ id: 1, state: "allowed", version: 1, why }] }); assert.equal(h.points()[0].state, state); }
});
