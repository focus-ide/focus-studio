// An AI calls the person (call_user): only with their words that ask for it; the chat keeps a line.
const assert = require("node:assert/strict");
const { test } = require("node:test");
const { addTab, main } = require("./setup");
const { callLine } = main("chat/callPerson");
const { tabState } = main("chat/chatState");

test("nobody is called without the person's request or without words for them", () => {
  addTab("call", [["m1", "claude", "John"]]);
  assert.match(callLine("call", "m1", "The build is ready", "  "), /^Nobody was called/);
  assert.match(callLine("call", "m1", "", "call me when it is done"), /^Nobody was called/);
  assert.equal(tabState("call").msgs.length, 0);
});

test("a call leaves one line of Focus in the chat", () => {
  assert.equal(callLine("call", "m1", "The build\nis ready", "call me when it is done"), "");
  const [m] = tabState("call").msgs;
  assert.equal(m.from, "focus");
  assert.match(m.text, /John.*The build is ready/);
});
