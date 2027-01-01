// Remarks put right on what is seen: to whom they go and how they read.
const test = require("node:test"), assert = require("node:assert/strict");
const remarks = import("../out/window/remarks.js");
const desk = (key, ...paths) => ({ key, name: key, paths: new Set(paths), next: 1, count: 0, put: () => true });

test("a remark goes to the square that is about what is seen, else to the chat", async () => {
  const { deskOf } = await remarks, all = [desk("a", "/1/hat.glb", "/2/hat.glb"), desk("b", "/1/boot.glb")];
  assert.equal(deskOf(all, ["/2/hat.glb"])?.key, "a");
  assert.equal(deskOf(all, ["/other.png", "/1/boot.glb"])?.key, "b"); // several windows, one of them is its
  assert.equal(deskOf(all, ["/other.png"]), undefined);
  assert.equal(deskOf(all, []), undefined);
  assert.equal(deskOf([], ["/1/hat.glb"]), undefined);
});

test("its line tells what it is about and which marks", async () => {
  const { remarkLine, withLine } = await remarks;
  assert.equal(remarkLine("Model, round 2", [1], " a gap here "), "Model, round 2: 1 — a gap here");
  assert.equal(remarkLine("Model, round 2", [3, 4], "too thin"), "Model, round 2: 3, 4 — too thin");
  assert.equal(remarkLine("Model, round 2", [1, 2], "1 - a gap, 2 - too thin"), "Model, round 2: 1 - a gap, 2 - too thin"); // the words name them already
  assert.equal(remarkLine("Model, round 2", [], "darker as a whole"), "Model, round 2: darker as a whole");
  assert.equal(remarkLine("Model, round 2", [2], ""), "Model, round 2: 2");
  assert.equal(remarkLine("", [1], "here"), "1 — here");
  assert.equal(withLine("", "a: 1"), "a: 1");
  assert.equal(withLine("In all fine.\n\n", "a: 1"), "In all fine.\na: 1");
});
