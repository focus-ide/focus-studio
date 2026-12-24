// Which AIs worked together in a tab, and in what order their sets are offered.
const assert = require("node:assert/strict");
const { test } = require("node:test");
const fs = require("node:fs");
const path = require("node:path");
const { addTab, main, tmp } = require("./setup");
const { postToChat } = main("chat/chatMessages");
const { saveMembers } = main("chat/chatState");
const { projectKey } = main("core/folders");
const { aiKey } = main("members/subscriptions");
const { kindsAtWork, rankTeams, teamMoved } = main("tabs/teams");

const all = { claude: true, codex: true, gemini: true };
const team = (dir, at, ...kinds) => ({ dir, at, kinds });
const ranked = (list, installed) => rankTeams(list, installed).map((ais) => ais.map(aiKey));

test("a kind counts once, only when it wrote something, also after it left", () => {
  const members = [
    { id: "m1", kind: "codex", name: "Colin", tint: 0 }, { id: "m2", kind: "claude", name: "John", tint: 0, gone: true },
    { id: "m3", kind: "codex", name: "Mary", tint: 1 }, { id: "m4", kind: "gemini", name: "Emma", tint: 0 },
  ];
  const msgs = ["user", "m1", "m3", "m2", "focus"].map((from, i) => ({ n: i + 1, from, text: "x", at: i }));
  assert.deepEqual(kindsAtWork({ msgs, members }), ["claude", "codex"]);
  assert.deepEqual(kindsAtWork({ msgs: [], members }), []);
});

test("the most frequent set is first, of equal ones the one used last", () => {
  const list = [
    team("a", 1, "claude", "codex"), team("b", 2, "claude", "codex"), team("c", 9, "claude", "codex", "gemini"), team("d", 5, "codex", "gemini"),
  ];
  assert.deepEqual(ranked(list, all), [["claude", "codex"], ["claude", "codex", "gemini"], ["codex", "gemini"]]);
});

test("a set with an AI that is not on the computer is not offered", () => {
  const list = [team("a", 1, "claude", "codex"), team("b", 2, "claude", "gemini")];
  assert.deepEqual(ranked(list, { ...all, gemini: false }), [["claude", "codex"]]);
  assert.deepEqual(ranked(list, { claude: true, codex: false, gemini: false }), []);
});

test("a tab's set is kept as its AIs write, and stays the same tab after its folder moved", () => {
  const list = () => JSON.parse(fs.readFileSync(path.join(tmp, "data", "teams.json"), "utf8")).teams.map((x) => [x.dir, x.kinds.join()]);
  const tab = addTab("team", [["m1", "claude", "John"], ["m2", "codex", "Colin"], ["m3", "gemini", "Emma"]]), home = tab.home;
  saveMembers(tab);
  postToChat("team", "user", "hello", {});
  postToChat("team", "m1", "one", { quiet: true });
  postToChat("team", "m2", "two", { quiet: true });
  assert.deepEqual(list(), [[projectKey(home), "claude,codex"]]);
  postToChat("team", "m3", "three", { quiet: true });
  assert.deepEqual(list(), [[projectKey(home), "claude,codex,gemini"]]);
  teamMoved(home, `${home}-moved`);
  assert.deepEqual(list(), [[projectKey(`${home}-moved`), "claude,codex,gemini"]]);
});
