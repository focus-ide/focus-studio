// Whom a chat message is addressed to.
const assert = require("node:assert/strict");
const { test } = require("node:test");
const { addTab, main } = require("./setup");
const { addressed, wakes } = main("chat/chatAddressing");

addTab("t1", [["m1", "claude", "John"], ["m2", "codex", "Mary"], ["m3", "claude", "Kate"]]);
const to = (text, from = "user") => addressed("t1", from, text);

test("a name anywhere in the message, in any case", () => {
  assert.deepEqual(to("John, look at this"), ["m1"]);
  assert.deepEqual(to("this one is for JOHN"), ["m1"]);
  assert.deepEqual(to("@Mary please check"), ["m2"]);
  assert.deepEqual(to("Mary and John: split it"), ["m1", "m2"]);
});

test("the Russian spellings of a name, with their endings", () => {
  assert.deepEqual(to("Джон, глянь"), ["m1"]);
  assert.deepEqual(to("спроси у Джона"), ["m1"]);
  assert.deepEqual(to("отдай это Джону"), ["m1"]);
  assert.deepEqual(to("сделайте вместе с джоном"), ["m1"]);
  assert.deepEqual(to("Мери, проверь"), ["m2"]);
  assert.deepEqual(to("Кейт, а ты?"), ["m3"]);
});

test("two of one name: the numbered one is not the other", () => {
  addTab("t2", [["n1", "claude", "John"], ["n2", "claude", "John 2"]]);
  const two = (text) => addressed("t2", "user", text);
  assert.deepEqual(two("John 2, look at this"), ["n2"]);
  assert.deepEqual(two("John, look at this"), ["n1"]);
  assert.deepEqual(two("John 2 and John: split it"), ["n1", "n2"]);
});

test("a name inside another word is no name", () => {
  assert.equal(to("Johnson wrote it"), undefined);
  assert.equal(to("open Johnny.cs"), undefined);
  assert.equal(to("Джонатан не придёт"), undefined);
});

test("a family's word at the start speaks to all of that family", () => {
  assert.deepEqual(to("Claude, go on"), ["m1", "m3"]);
  assert.deepEqual(to("GPT, go on"), ["m2"]);
  assert.deepEqual(to("Клод, продолжай"), ["m1", "m3"]);
  assert.deepEqual(to("Claude and GPT, go on").sort(), ["m1", "m2", "m3"]);
  assert.deepEqual(to("Клод и ЖПТ, продолжайте").sort(), ["m1", "m2", "m3"]);
  assert.equal(to("what does Claude think of it?"), undefined);
});

test("a name is stronger than the family's word", () => assert.deepEqual(to("Claude Kate, go on"), ["m3"]));

test("nobody named: undefined, everyone is spoken to", () => {
  assert.equal(to("look at this"), undefined);
  assert.equal(to(""), undefined);
});

test("an AI does not address itself", () => {
  assert.deepEqual(to("John here. Mary, your turn", "m1"), ["m2"]);
  assert.equal(to("John is done", "m1"), undefined);
});

test("whom a message wakes", () => {
  const m = { n: 1, from: "user", text: "", at: 0 };
  assert.equal(wakes(m, "m1"), true);
  assert.equal(wakes({ ...m, to: ["m2"] }, "m1"), false);
  assert.equal(wakes({ ...m, to: ["m2"] }, "m2"), true);
  assert.equal(wakes({ ...m, quiet: true }, "m1"), false);
});
