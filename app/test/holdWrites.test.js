// An AI's edits while a branch goes to the main folder: none lands in the branch it was not meant for.
const assert = require("node:assert");
const path = require("node:path");
const { test } = require("node:test");
const { addTab, main, tmp } = require("./setup");

const { holdWrite } = main("git/holdWrites"), { moving } = main("git/repoLock"), { projectKey } = main("core/folders"), { atWork } = main("git/atWork");
const { hasHeard } = main("tabs/tabPlace"), { claudeHook } = main("members/claudeHooks");
const repo = path.join(tmp, "game"), key = projectKey(repo), file = path.join(repo, "a.cs"), copy = path.join(tmp, "copy");
const later = (ms) => new Promise((r) => setTimeout(r, ms));
let n = 0;
/** A tab in the project's main folder with a Claude, a Codex and a Gemini, all running. */
function tab() {
  const t = addTab(`hold${++n}`, [["m1", "claude", "Ann"], ["m2", "codex", "Bob"], ["m3", "gemini", "Cid"]]);
  Object.assign(t, { repo, project: repo, branch: "one" });
  for (const m of t.members) m.pty = { write() {}, kill() {} };
  return t;
}
const read = (m) => { m.refused.at -= 5000; m.toolAt = undefined; }; // the AI has read the refusal and writes anew
const moved = (t) => { t.moves = (t.moves ?? 0) + 1; t.formerly = t.project; };

test("an edit waits for the end of a move; after it the AI hears once where its folder is", async () => {
  const t = tab(), [m] = t.members;
  moving.add(key);
  let done = false;
  const wait = holdWrite(m, "Edit", file).then((r) => { done = true; return r; }), second = holdWrite(m, "Edit", file);
  await later(150);
  assert.equal(done, false);
  moved(t); Object.assign(t, { project: copy, thin: true });
  moving.delete(key);
  assert.match(await wait, /Not done/);
  assert.match(await second, /Not done/); // of the same answer
  read(m);
  m.toolAt = Date.now();
  assert.match(await holdWrite(m, "Edit", file), /Not done/); // so is this one, after a long call between them
  read(m);
  assert.equal(await holdWrite(m, "Read", path.join(copy, "a.cs")), undefined);
  m.toolAt = Date.now();
  assert.equal(await holdWrite(m, "Edit", path.join(copy, "a.cs")), undefined); // right after another tool, but of the next answer
});

test("one that comes after the move is told as well, by the former path too; a move that did not happen holds nobody", async () => {
  const t = tab(), [m] = t.members;
  moving.add(key);
  const wait = holdWrite(m, "Bash");
  moving.delete(key);
  assert.equal(await wait, undefined);
  Object.assign(t, { project: copy, thin: true });
  moved(t); t.project = repo;
  assert.equal(await holdWrite(m, "Read", file), undefined);
  assert.equal(await holdWrite(m, "Edit", path.join(tmp, "notes.md")), undefined);
  assert.match(await holdWrite(m, "Edit", path.join(copy, "a.cs")), /Not done/);
});

test("the AI that asked has it in its answer, its helper has not", async () => {
  const t = tab(), [m] = t.members;
  await claudeHook(m, "prompt", "{}");
  await claudeHook(m, "substart", JSON.stringify({ agent_id: "h" }));
  moved(t); hasHeard(t, "m1");
  assert.equal(await holdWrite(m, "Edit", file), undefined);
  assert.match(await holdWrite(m, "Edit", file, "h"), /Not done/);
  read(m);
  assert.equal(await holdWrite(m, "Edit", file, "h"), undefined);
});

test("a move a helper asked for: its AI is told of it too", async () => {
  const t = tab(), [m] = t.members;
  t.moverHelps = true;
  moved(t); hasHeard(t, "m1");
  assert.match(await holdWrite(m, "Edit", file), /Not done/);
});

test("a tool whose turn was interrupted while it waited does not make the AI look busy", async () => {
  const t = tab(), [m] = t.members;
  await claudeHook(m, "prompt", "{}");
  moving.add(key);
  const wait = claudeHook(m, "pre", JSON.stringify({ tool_name: "Edit", tool_use_id: "1", tool_input: { file_path: file } }));
  await claudeHook(m, "cut", "{}");
  moving.delete(key);
  await wait;
  assert.equal(m.state, "done");
  assert.equal(m.running?.size ?? 0, 0);
});

test("who holds a move up in its own tab", () => {
  const t = tab(), [claude, codex] = t.members;
  assert.equal(atWork([], t, "m1"), undefined);
  claude.state = "busy";
  assert.equal(atWork([], t), undefined); // it thinks: its hook holds what it begins
  codex.busy = true;
  assert.equal(atWork([], t, "m1").ai, "GPT Bob"); // it has no hooks
  codex.busy = false;
  claude.running = new Map([["1", { k: "git" }]]);
  assert.equal(atWork([], t, "m1"), undefined); // the call itself
  claude.running.set("2", { k: "edit", what: "a.cs" });
  assert.equal(atWork([], t, "m1").own, true);
  claude.running.delete("2");
  claude.subagents = new Map([["h", Date.now()]]);
  assert.equal(atWork([], t, "m1").own, true);
});
