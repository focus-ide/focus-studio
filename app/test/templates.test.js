// Templates and the arrangement of frames: a line is read as the frames lie, a tab is kept as a template and opened from it.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { test } = require("node:test");
const { addTab, main, tmp } = require("./setup");
const { beginWith, templateCall, templateLine, templateWords } = main("tabs/templates");
const { tabState } = main("chat/chatState");
const { tabRoot } = main("flow/places");
const { rulesFor } = main("members/agentRules");
const { builtinPluginsDir } = main("core/paths");

test("an arrangement is read as it lies, laid out, and written back after a border was dragged", async () => {
  const { framesOf, layPlaces, readPlaces, without, writePlaces } = await import("../out/window/arrange.js");
  const at = (text, w = 1008, h = 508) => { const s = readPlaces(text), p = layPlaces(s, { x: 0, y: 0, w, h }, 8); return { s, p, r: Object.fromEntries([...p.at].map(([k, r]) => [k, [r.x, r.y, r.w, r.h]])) }; };
  const a = at("git 25 | workflow / board 30");
  assert.deepEqual(a.r, { git: [0, 0, 250, 350], workflow: [258, 0, 750, 350], board: [0, 358, 1008, 150] });
  assert.equal(writePlaces(a.s), "(git 25 | workflow 75) 70 / board 30");
  assert.deepEqual(at(writePlaces(a.s)).r, a.r);
  assert.deepEqual(at("(git / board) 40 | workflow").r, { git: [0, 0, 400, 250], board: [0, 258, 400, 250], workflow: [408, 0, 600, 508] });
  a.p.borders.find((b) => b.row).to(504, 0);
  assert.equal(writePlaces(a.s), "(git 50 | workflow 50) 70 / board 30");
  assert.deepEqual(framesOf(without(a.s, "board")), ["git", "workflow"]);
  assert.deepEqual(["git | git", "git |", "git & map", "(git", "wall"].map((x) => typeof readPlaces(x)), Array(5).fill("string"));
  assert.equal(writePlaces(readPlaces("workflow")), "workflow");
});

test("the templates that come with Focus have a workflow, an arrangement and a line for the menu", async () => {
  const { readPlaces } = await import("../out/window/arrange.js");
  for (const lang of ["ru", "en"]) for (const n of fs.readdirSync(path.join(builtinPluginsDir(), "template", lang))) {
    const x = JSON.parse(fs.readFileSync(path.join(builtinPluginsDir(), "template", lang, n, "template.json"), "utf8"));
    assert.equal(fs.existsSync(path.join(builtinPluginsDir(), "workflow", lang, `${x.workflow}.ts`)), true, n);
    assert.equal(typeof readPlaces(x.frames), "object", n);
    assert.ok(x.about, n);
  }
});

test("a new template is empty; a tab kept as one opens so: frames, the chat's side, a copy of the workflow, the AIs with their models, the words", () => {
  const t = addTab("made", [["m1", "claude", "John"], ["m2", "codex", "Mary"]]), st = tabState("made");
  assert.deepEqual(beginWith("", {}, t.home), []);
  st.template = "";
  assert.match(rulesFor(t.members[0], false), /A NEW TEMPLATE IS BEING MADE/);
  fs.mkdirSync(tabRoot(t.home), { recursive: true });
  fs.writeFileSync(path.join(tabRoot(t.home), "Doors.ts"), "// v1");
  Object.assign(st, { flow: "Doors", layout: { v: 4, set: "own", own: "git 25 | workflow 75", swap: false, chat: 33.33 }, models: { m1: { model: "opus", effort: "high" } } });
  const call = (o) => templateCall("made", { action: "template_save", agent: "m1", ...o });
  assert.match(call({ name: "a/b" }), /plain name/);
  assert.match(call({ name: "Doors of the castle", about: "doors", words: "Ask for the size first." }), /^Saved: [\s\S]*git 25 \| workflow 75, the chat at the left, the workflow "Doors", claude \+ codex/);
  const home = path.join(tmp, "second"), s2 = {};
  assert.deepEqual(beginWith("doors of the castle", s2, home), [{ kind: "claude" }, { kind: "codex" }]);
  assert.deepEqual([s2.template, s2.flow, s2.layout.set, s2.layout.own, s2.layout.swap, s2.layout.chat, s2.models], ["Doors of the castle", "Doors", "own", "git 25 | workflow 75", false, 33.3, { m1: { model: "opus", effort: "high" } }]);
  assert.equal(fs.readFileSync(path.join(tabRoot(home), "Doors.ts"), "utf8"), "// v1");
  assert.match(templateWords(s2), /opened from the template "Doors of the castle"[\s\S]*Ask for the size first/);
  // saved again under its name: what is not said stays
  fs.writeFileSync(path.join(tabRoot(t.home), "Doors.ts"), "// v2");
  assert.match(call({ name: "Doors of the castle" }), /^Saved over/);
  const s3 = {};
  beginWith("Doors of the castle", s3, path.join(tmp, "third"));
  assert.equal(fs.readFileSync(path.join(tabRoot(path.join(tmp, "third")), "Doors.ts"), "utf8"), "// v2");
  assert.match(templateWords(s3), /Ask for the size first/);
  // what the workflow brings along goes with it, and what does not is told of
  const own = tabRoot(t.home), carried = path.join(tmp, "carried");
  for (const [dir, file] of [["Doors", "check.js"], ["bits", "a.png"]]) { fs.mkdirSync(path.join(own, dir)); fs.writeFileSync(path.join(own, dir, file), "x"); }
  assert.match(call({ name: "Doors of the castle" }), /the files of its folder workflow\/Doors\/ \(check\.js\)/);
  beginWith("Doors of the castle", {}, carried);
  assert.equal(fs.readFileSync(path.join(tabRoot(carried), "Doors", "check.js"), "utf8"), "x");
  fs.writeFileSync(path.join(own, "Doors.ts"), 'const a = "workflow/bits/a.png", b = "workflow/Doors/check.js", c = "workflow/runs/1";');
  assert.match(call({ name: "Doors of the castle" }), /ATTENTION: the workflow names workflow\/bits\/, which/);
  // what cannot be copied whole is not saved, the version before stands; and is not opened, nor another scheme of its name
  fs.symlinkSync(tmp, path.join(own, "Doors", "out"), "junction");
  assert.match(call({ name: "Doors of the castle", about: "other" }), /^Not saved, the template stands as it was: out is no plain file/);
  // Focus ended between the two moves of a saving: the version before is there again
  fs.renameSync(path.join(tmp, "data", "plugins", "template", "Doors of the castle"), path.join(tmp, "data", "plugins", "template", ".Doors of the castle.old"));
  assert.match(call({ name: "Doors of the castle", about: "other" }), /the template stands as it was/);
  const root = path.join(tmp, "data", "plugins", "template"), s4 = {}, s5 = {}, half = path.join(tmp, "half");
  assert.deepEqual(fs.readdirSync(root), ["Doors of the castle"]);
  beginWith("Doors of the castle", s4, path.join(tmp, "whole"));
  assert.deepEqual([s4.flow, s4.templateFault, JSON.parse(fs.readFileSync(path.join(root, "Doors of the castle", "template.json"), "utf8")).about], ["Doors", undefined, "doors"]);
  fs.symlinkSync(tmp, path.join(root, "Doors of the castle", "Doors", "out"), "junction");
  beginWith("Doors of the castle", s5, half);
  assert.deepEqual([s5.flow, fs.existsSync(path.join(tabRoot(half), "Doors.ts")), fs.existsSync(path.join(tabRoot(half), "Doors"))], [undefined, false, false]);
  assert.match(templateLine(s5), /open without its workflow[\s\S]*out is no plain file/);
  assert.match(templateWords(s5), /ITS WORKFLOW IS NOT HERE/);
  assert.equal(beginWith("none such", {}, home), undefined);
});
