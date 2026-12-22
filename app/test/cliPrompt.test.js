// A menu read off a console's screen.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { before, test } = require("node:test");

let parsePrompt;
before(async () => { // the window's files are ES modules; this one imports nothing
  const text = fs.readFileSync(path.join(__dirname, "..", "out", "window", "cliPrompt.js"), "utf8");
  ({ parsePrompt } = await import(`data:text/javascript,${encodeURIComponent(text)}`));
});
const read = (text) => parsePrompt(text.split("\n"));

test("a numbered menu: the question, the options, the one under the cursor", () => {
  const p = read(`
● I will run the tests.

────────────────────────────────────────────────
 Bash command

   npm test
   Run the tests

 Do you want to proceed?
 ❯ 1. Yes
   2. Yes, and don't ask again for npm test
   3. No, and tell Claude what to do differently (esc)

 Esc to cancel
`);
  assert.equal(p.title, "Do you want to proceed?");
  assert.match(p.about, /npm test/);
  assert.equal(p.numbered, true);
  assert.equal(p.multi, false);
  assert.equal(p.cursor, 0);
  assert.deepEqual(p.options.map((o) => o.num), [1, 2, 3]);
  assert.equal(p.options[1].label, "Yes, and don't ask again for npm test");
  assert.deepEqual({ key: p.options[2].key, free: p.options[2].free, no: p.options[2].no }, { key: "esc", free: true, no: true });
  assert.equal(p.footer, "Esc to cancel");
});

test("the same menu with the cursor moved is the same question", () => {
  const menu = (a, b) => `Pick one?\n ${a} 1. Red\n ${b} 2. Blue\n`;
  const one = read(menu("❯", " ")), two = read(menu(" ", "❯"));
  assert.equal(two.cursor, 1);
  assert.equal(one.sig, two.sig);
});

test("an unnumbered menu: the folder trust question", () => {
  const p = read(`
 Accessing workspace:

 C:\\work\\tab

 Is this a project you trust?

 ❯ Yes, I trust this folder
   No, exit

 Enter to confirm · Esc to cancel
`);
  assert.equal(p.title, "Is this a project you trust?");
  assert.equal(p.numbered, false);
  assert.deepEqual(p.options.map((o) => o.label), ["Yes, I trust this folder", "No, exit"]);
  assert.equal(p.options[1].no, true);
  assert.match(p.about, /C:\\work\\tab/);
});

test("checkboxes: what is ticked, what confirms", () => {
  const p = read(`
 Which parts do you want?

 ❯ 1. [ ] Sound
      music and effects
   2. [✓] Levels
   3. [ ] Type something
   4. Submit

 Enter to select · Esc to cancel
`);
  assert.equal(p.multi, true);
  assert.deepEqual(p.options.map((o) => o.checked), [false, true, false, undefined]);
  assert.equal(p.options[0].hint, "music and effects");
  assert.equal(p.options[2].free, true);
  assert.equal(p.options[3].submit, true);
});

test("a numbered list in an answer is no menu", () => {
  assert.equal(read("● What I did:\n  1. The parser\n  2. The tests\n\n> "), null);
  assert.equal(read(""), null);
  assert.equal(read("$ npm test\nok"), null);
});
