// The main process's files know each other in circles: what one of them takes from another as it loads may not be there yet.
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { main } = require("./setup");

test("the runs find every AI's program, whichever file is loaded first", () => {
  main("members/grokProgram"); // it leads to the runs itself
  assert.ok(Array.isArray(main("flow/run").installed()));
});
