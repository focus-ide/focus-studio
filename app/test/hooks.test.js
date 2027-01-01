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

test("a Claude whose word of its start was lost is awake once its status line comes; one that is awake is left as it is", async () => {
  const { takeStatusLine } = main("members/claudeStatusLine"), { claudeHook } = main("members/claudeHooks");
  const [john, mary] = addTab("t2", [["m1", "claude", "John"], ["m2", "claude", "Mary"]]).members;
  for (const m of [john, mary]) Object.assign(m, { pty: { pid: 0, write() {}, kill() {} }, up: false, state: "" });
  takeStatusLine(john, JSON.stringify({ session_id: "s-john" }));
  takeStatusLine(mary, JSON.stringify({ session_id: "s-old" }));
  assert.equal(john.up, false); // its own word may still come
  await claudeHook(mary, "start", JSON.stringify({ session_id: "s-mary" }));
  await claudeHook(mary, "prompt", "{}");
  await new Promise((r) => setTimeout(r, 5200));
  assert.deepEqual([john.up, john.session, mary.up, mary.session, mary.state], [true, "s-john", true, "s-mary", "busy"]);
});
