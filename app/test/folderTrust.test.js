// The record of a trusted folder in Claude's settings file.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { beforeEach, test } = require("node:test");
const { main, tmp } = require("./setup");
const { trustForClaude, trustForCodex } = main("members/trust");
const { saveSettings } = main("core/settings");
const { homesRoot, tabTrusted } = main("tabs/tabFolders");

const dir = path.join(tmp, "tab"), config = path.join(tmp, "config"), file = path.join(config, ".claude.json");
fs.mkdirSync(dir);
fs.mkdirSync(config);
process.env.CLAUDE_CONFIG_DIR = config;
const key = fs.realpathSync.native(dir).replace(/\\/g, "/");
const read = () => JSON.parse(fs.readFileSync(file, "utf8"));
beforeEach(() => { fs.rmSync(config, { recursive: true, force: true }); fs.mkdirSync(config); });

test("the folder is trusted, every other word of the file is kept", () => {
  const was = { theme: "dark", projects: { "C:/other": { hasTrustDialogAccepted: false, history: [1] }, [key]: { allowedTools: ["x"] } } };
  fs.writeFileSync(file, JSON.stringify(was));
  assert.equal(trustForClaude(dir), "");
  assert.deepEqual(read(), { ...was, projects: { ...was.projects, [key]: { allowedTools: ["x"], hasTrustDialogAccepted: true } } });
  assert.deepEqual(fs.readdirSync(config), [".claude.json"]); // no lock, no temporary file left
});

test("a folder trusted already is not written again", () => {
  fs.writeFileSync(file, JSON.stringify({ projects: { [key]: { hasTrustDialogAccepted: true } } }));
  const at = new Date(2020, 1, 1);
  fs.utimesSync(file, at, at);
  assert.equal(trustForClaude(dir), "");
  assert.equal(fs.statSync(file).mtimeMs, at.getTime());
});

test("a lock held by another program: nothing is written", () => {
  fs.writeFileSync(file, "{}");
  fs.mkdirSync(`${file}.lock`);
  assert.match(trustForClaude(dir), /held by another program/);
  assert.deepEqual(read(), {});
  assert.ok(fs.existsSync(`${file}.lock`));
});

test("a lock left behind is taken", () => {
  fs.writeFileSync(file, "{}");
  fs.mkdirSync(`${file}.lock`);
  const old = new Date(Date.now() - 60_000);
  fs.utimesSync(`${file}.lock`, old, old);
  assert.equal(trustForClaude(dir), "");
  assert.equal(read().projects[key].hasTrustDialogAccepted, true);
});

test("a broken file or none is left alone", () => {
  for (const text of ["{ broken", "[]", ""]) {
    fs.writeFileSync(file, text);
    assert.notEqual(trustForClaude(dir), "");
    assert.equal(fs.readFileSync(file, "utf8"), text);
  }
  fs.rmSync(file);
  assert.notEqual(trustForClaude(dir), "");
  assert.equal(fs.existsSync(file), false);
});

test("Codex gets it with its launch", () => assert.deepEqual(trustForCodex("/a b"), ["-c", 'projects={"/a b"={trust_level="trusted"}}']));

test("the tabs' own folders are trusted unless that is turned off; one unpacked from an archive never is", () => {
  const own = path.join(homesRoot(), "2026-01-01-1200"), unpacked = path.join(homesRoot(), "2026-01-01-1201");
  fs.mkdirSync(own);
  fs.mkdirSync(path.join(unpacked, ".duo"), { recursive: true });
  fs.writeFileSync(path.join(unpacked, ".duo", "imported"), "");
  assert.deepEqual([own, unpacked, dir].map(tabTrusted), [true, false, false]);
  saveSettings({ trustTabs: false });
  try { assert.equal(tabTrusted(own), false); } finally { saveSettings({ trustTabs: undefined }); }
});
