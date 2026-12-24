// Several subscriptions of one AI: each with its folder, environment and limits; an AI never works under another one.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { beforeEach, test } = require("node:test");
const { addTab, main, tmp } = require("./setup");
const { saveSettings } = main("core/settings");
const { tabState, saveMembers } = main("chat/chatState");
const Limits = main("members/limits");
const { memberAdd, pickFor, startMember } = main("members/memberLifecycle");
const { cliEnv } = main("members/startCommon");
const { aiKey, claudeHome, codexHome, forgetSub, noteLast, putSub, subGone, subs } = main("members/subscriptions");
const { firstRunDone, trustForClaude } = main("members/trust");
const { rankTeams } = main("tabs/teams");
const { memberInfo, newMember } = main("tabs/tabs");

const work = { id: "1a2b3c4d", kind: "claude", name: "Work", icon: "gold-work" }, gpt = { id: "9f8e7d6c", kind: "codex", name: "Work" };
const dir = (x) => path.join(tmp, "data", "ai-accounts", x.id);
beforeEach(() => { saveSettings({ aiSubs: [], lastSub: {} }); putSub(work); putSub(gpt); });

test("the computer's own login is always there, first, with a name of its own when it was given one", () => {
  assert.deepEqual(subs().map((x) => [x.kind, x.id, x.name]), [["claude", "", "Personal"], ["claude", work.id, "Work"], ["codex", "", "Personal"], ["codex", gpt.id, "Work"]]);
  putSub({ id: "", kind: "claude", name: "  Home  ", icon: "blue-home" });
  assert.deepEqual(subs()[0], { id: "", kind: "claude", name: "Home", icon: "blue-home" });
  putSub({ ...work, icon: "../x" }); // not one of the pictures
  assert.equal(subs()[1].icon, undefined);
});

test("an AI's program gets its subscription's folder, and no key of the computer's own", () => {
  const was = { ...process.env };
  Object.assign(process.env, { ANTHROPIC_API_KEY: "a", ANTHROPIC_BASE_URL: "b", OPENAI_API_KEY: "c", CLAUDE_CONFIG_DIR: path.join(tmp, "own"), CODEX_HOME: path.join(tmp, "own-codex") });
  try {
    const own = cliEnv({ kind: "claude" }), added = cliEnv({ kind: "claude", sub: work.id }), codex = cliEnv({ kind: "codex", sub: gpt.id });
    assert.deepEqual([own.ANTHROPIC_API_KEY, own.ANTHROPIC_BASE_URL, own.CLAUDE_CONFIG_DIR], ["a", "b", path.join(tmp, "own")]);
    assert.deepEqual([added.ANTHROPIC_API_KEY, added.ANTHROPIC_BASE_URL, added.OPENAI_API_KEY, added.CLAUDE_CONFIG_DIR], [undefined, undefined, undefined, dir(work)]);
    assert.deepEqual([codex.OPENAI_API_KEY, codex.CODEX_HOME], [undefined, dir(gpt)]);
    assert.equal(claudeHome(work.id), dir(work));
    assert.equal(codexHome(), path.join(tmp, "own-codex"));
    assert.throws(() => claudeHome("../../x"));
  } finally { for (const k of Object.keys(process.env)) if (!(k in was)) delete process.env[k]; Object.assign(process.env, was); }
});

test("limits of one do not touch the other's AIs", () => {
  const tab = addTab("limits", []), now = Date.now() / 1000;
  tab.members = [newMember(tab, { id: "m1", kind: "claude", name: "John", tint: 0 }), newMember(tab, { id: "m2", kind: "claude", name: "Ann", tint: 1, sub: work.id })];
  Limits.takeLimits(tab.members[1], { pct: 90, resets: now + 3600 }, undefined);
  assert.equal(Limits.limits.claude, undefined);
  assert.equal(Limits.limits[aiKey(tab.members[1])].five.pct, 90);
  assert.deepEqual(tabState("limits").paused, { m2: true });
});

test("an AI keeps its subscription with the tab; what is no id of one is dropped", () => {
  const tab = addTab("kept", []);
  tab.members = [newMember(tab, { id: "m1", kind: "claude", name: "John", tint: 0, sub: work.id }), newMember(tab, { id: "m2", kind: "claude", name: "Ann", tint: 1, sub: "../x" })];
  saveMembers(tab);
  assert.deepEqual(tabState("kept").members.map((m) => m.sub), [work.id, undefined]);
  assert.equal(memberInfo(tab.members[0]).sub, work.id);
});

test("whom an AI brings: its own subscription, else that of the tab's, else the person's last choice", () => {
  const tab = addTab("brings", [["m1", "gemini", "Emma"]]);
  memberAdd("brings", { kind: "claude", sub: work.id });
  memberAdd("brings", { kind: "claude" });
  assert.deepEqual(tab.members.map((m) => m.sub), [undefined, work.id, undefined]);
  assert.equal(pickFor("claude", "brings", "m2").sub, work.id);
  assert.equal(pickFor("claude", "brings", "m3").sub, undefined);
  assert.equal(pickFor("codex", "brings", "m2").sub, undefined);
  noteLast({ kind: "codex", sub: gpt.id });
  assert.equal(pickFor("codex", "brings", "m2").sub, gpt.id);
});

test("a deleted subscription: its AI does not start under another one, its sets are not offered", () => {
  const tab = addTab("gone", []), list = [{ dir: "a", at: 1, kinds: [`claude:${work.id}`, "codex"] }], all = { claude: true, codex: true, gemini: true };
  tab.members = [newMember(tab, { id: "m1", kind: "claude", name: "John", tint: 0, sub: work.id })];
  assert.deepEqual(rankTeams(list, all), [[{ kind: "claude", sub: work.id }, { kind: "codex" }]]);
  forgetSub(work.id);
  assert.equal(subGone(tab.members[0]), true);
  startMember(tab.members[0]);
  assert.equal(tab.members[0].pty, undefined);
  assert.match(tabState("gone").msgs[0].text, /subscription it worked under was removed/);
  assert.deepEqual(rankTeams(list, all), []);
});

test("Claude's first pages and the tabs' folders are settled for it too", () => {
  const own = path.join(tmp, "own-claude"), was = process.env.CLAUDE_CONFIG_DIR, file = path.join(dir(work), ".claude.json");
  fs.mkdirSync(own, { recursive: true });
  fs.mkdirSync(dir(work), { recursive: true });
  process.env.CLAUDE_CONFIG_DIR = own;
  try {
    fs.writeFileSync(file, JSON.stringify({ oauthAccount: { x: 1 } }));
    assert.equal(firstRunDone(work.id), ""); // nothing known of the computer's own
    assert.equal(JSON.parse(fs.readFileSync(file, "utf8")).hasCompletedOnboarding, undefined);
    fs.writeFileSync(path.join(own, ".claude.json"), JSON.stringify({ hasCompletedOnboarding: true, theme: "light", oauthAccount: { y: 1 } }));
    assert.equal(firstRunDone(work.id), "");
    assert.equal(trustForClaude(tmp, work.id), "");
    const v = JSON.parse(fs.readFileSync(file, "utf8"));
    assert.deepEqual([v.hasCompletedOnboarding, v.theme, v.oauthAccount], [true, "light", { x: 1 }]);
    assert.equal(Object.values(v.projects)[0].hasTrustDialogAccepted, true);
  } finally { if (was === undefined) delete process.env.CLAUDE_CONFIG_DIR; else process.env.CLAUDE_CONFIG_DIR = was; }
});
