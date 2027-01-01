// The model menu of a Claude: made of what Claude Code itself says it offers.
const assert = require("node:assert/strict");
const { test } = require("node:test");
const { main } = require("./setup");
const { readClaudeModels } = main("members/claudeModels");

const said = [
  { value: "default", resolvedModel: "claude-nova-7", displayName: "Default (recommended)", supportedEffortLevels: ["low", "high"] },
  { value: "nova", resolvedModel: "claude-nova-7[1m]", displayName: "Nova 7", supportedEffortLevels: ["low", "high"] },
  { value: "claude-nova-6-5", displayName: "Nova 6.5" },
  { value: "bad; name", displayName: "x" }, { displayName: "no value" }, null,
];

test("a model Focus has never heard of is offered under Claude's own name, with its own efforts", () => {
  assert.deepEqual(readClaudeModels(said), [
    { slug: "nova", name: "Nova 7", input: [], runs: "claude-nova-7", efforts: ["low", "high", "auto"] },
    { slug: "claude-nova-6-5", name: "Nova 6.5", input: [], runs: "claude-nova-6-5", efforts: [] },
  ]);
  assert.deepEqual(readClaudeModels(undefined), []);
});

test("the running model is found by its id, a picked one by its alias; a row per family", async () => {
  const { claudeModelName, families, modelIn } = await import("../out/window/models.js");
  const list = readClaudeModels(said);
  assert.equal(modelIn(list, "claude-nova-7"), list[0]);
  assert.equal(modelIn(list, "nova"), list[0]);
  assert.equal(modelIn(list, undefined), undefined);
  assert.deepEqual(families([...list, { slug: "z", name: "Zen 1", efforts: [], input: [] }]).map((r) => r.map((x) => x.name)), [["Nova 7", "Nova 6.5"], ["Zen 1"]]);
  assert.equal(claudeModelName("claude-nova-4-20250514"), "Nova 4");
  assert.equal(claudeModelName("something"), undefined);
});
