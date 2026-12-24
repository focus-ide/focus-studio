// A menu read off a console's screen.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { before, test } = require("node:test");

let parsePrompt, parseHelperAsk, helperView, sameAsk;
before(async () => { // the window's files are ES modules; this one imports nothing
  const text = fs.readFileSync(path.join(__dirname, "..", "out", "window", "cliPrompt.js"), "utf8");
  ({ parsePrompt, parseHelperAsk, helperView, sameAsk } = await import(`data:text/javascript,${encodeURIComponent(text)}`));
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

const BOX = `
> Release it
  On it.

 ┃ self: Release helper needs approval for
 ┃ Bash
 ┃ ──────────────────────────
 ┃
 ┃ git push origin main; echo a long
 ┃ line
 ┃
 ┃ ctrl+k approve · alt+j manage

──────────────────────────────
>
──────────────────────────────
  ● Agent(self: Release helper) · Gemini 4 Neon  Blocked · Bash · 1s
`;
const VIEW = `
  main › self: Release helper
  ● running · Gemini 4 Neon (Medium) · 6s · 3 steps
  ──────────────────────────
  ⚠ Approval Required
    > Bash
      git push origin main; echo a
      > 1. Yes, approve
        2. No, deny
  ──────────────────────────
  ↑/↓ navigate · / select · enter confirm · esc cancel
`;
const box = (text) => parseHelperAsk(text.split("\n")), view = (text) => helperView(text.split("\n"));

test("Gemini's helper asks for a permission: who, for what, yes and no", () => {
  const p = box(BOX);
  assert.equal(p.helper, "self: Release helper");
  assert.equal(p.title, "self: Release helper needs approval for Bash");
  assert.equal(p.about, "git push origin main; echo a long\nline");
  assert.deepEqual(p.options.map((o) => !!o.no), [false, true]);
  assert.equal(p.sig, box(BOX.replace("for\n ┃ Bash", "for Bash").replace("long\n ┃ line", "long line")).sig); // another width
});

test("a helper's box that does not show whole, or takes no Ctrl+K, is left to the console", () => {
  assert.equal(box(BOX.slice(BOX.indexOf(" ┃ Bash"))), null);
  assert.equal(box(BOX.slice(BOX.indexOf(" ┃ self"))), null);
  assert.equal(box(BOX.replace("ctrl+k approve", "open to review it")), null);
  assert.equal(box("> Release it\n  Done."), null);
});

test("the helper's own view: the same request, or another one", () => {
  const p = box(BOX);
  assert.equal(sameAsk(view(VIEW), p), true);
  assert.equal(sameAsk(view(VIEW.replace("origin", "backup")), p), false);
  assert.equal(sameAsk(view(VIEW.replace("Release helper", "Docs helper")), p), false);
  assert.deepEqual(view(VIEW.replace(/ {2}⚠[^]*deny\n/, "")), { who: "self: Release helper" });
  assert.equal(view(BOX), null);
});
