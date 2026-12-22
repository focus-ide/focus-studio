// Which way Claude's hooks go: posted by Claude itself from a version on, by curl in an older one.
const assert = require("node:assert/strict");
const { test } = require("node:test");
const { addTab, main } = require("./setup");
const { since } = main("members/memberState");
const { hookOf } = main("members/claudeHooks");

test("versions are compared by their numbers", () => {
  for (const v of ["2.1.100", "2.1.101", "2.1.1000", "2.2.0", "3.0.0", "2.1.100-beta"]) assert.equal(since(v, 100), true, v);
  for (const v of ["2.1.99", "2.1.9", "2.0.200", "1.9.300", "", "2"]) assert.equal(since(v, 100), false, v);
});

test("a version not known yet: the hook runs curl", () => {
  const john = addTab("t1", [["m1", "claude", "John"]]).members[0];
  for (const e of ["start", "stop"]) {
    const h = hookOf(john, e);
    assert.equal(h.type, "command");
    assert.match(h.command, new RegExp(`/hook\\?tab=t1&m=m1&e=${e}"$`));
  }
});
