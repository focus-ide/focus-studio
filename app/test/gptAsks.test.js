// Who answers when ChatGPT needs more than its folders: Codex's reviewer, the person, or what their own config says.
const assert = require("node:assert/strict");
const { test } = require("node:test");
const fs = require("node:fs");
const path = require("node:path");
const { main, tmp } = require("./setup");
const { saveSettings } = main("core/settings");
const { codexMode } = main("members/codexProgram");

test("the setting names who answers ChatGPT, the person's own Codex config stands", () => {
  const home = process.env.CODEX_HOME = path.join(tmp, "codex-home");
  fs.mkdirSync(home, { recursive: true });
  const reviewer = () => codexMode().find((x) => x.startsWith("approvals_reviewer"));
  assert.equal(reviewer(), 'approvals_reviewer="auto_review"');
  saveSettings({ gptAsks: true });
  assert.equal(reviewer(), 'approvals_reviewer="user"');
  fs.writeFileSync(path.join(home, "config.toml"), 'approval_policy = "never"\n[tui]\n');
  assert.equal(reviewer(), undefined);
});
