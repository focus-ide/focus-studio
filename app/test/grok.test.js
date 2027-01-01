// Grok: what is read off its screen, what its hooks mean, what its launch leaves behind, what one that advises may read.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { before, test } = require("node:test");
const { addTab, main, tmp } = require("./setup");

const program = main("members/grokProgram"), { grokHook, takeGrokScreen } = main("members/grokState"), { barred, grokPlugin, grokTools } = main("members/startGrok"), turn = main("experts/turn");
const { memberState, helpersOf, isBusy } = main("members/memberState"), { stopTurn } = main("members/autopause");
let grokScreen, parseGrokAsk;
before(async () => { // the window reads the screen: a module of its own that imports nothing
  const text = fs.readFileSync(path.join(__dirname, "..", "out", "grokScreen.js"), "utf8");
  ({ grokScreen, parseGrokAsk } = await import(`data:text/javascript,${encodeURIComponent(text)}`));
});

const HEAD = ["", "  master D:\\P\\f\\home2                                                 26k / 256k │ [Dashboard]", "", "     > Run ping -n 25 127.0.0.1                2:43 PM", ""];
const INPUT = (model) => ["  ┌──────────────────────────────────────────────┐", "  │ >                                            │", `  └──────────── ${model} · auto-review ─┘`, "", "  Shift+Tab:mode  │  Ctrl+x:shortcuts                 [unified]", ""];

test("its screen tells the model, the effort and how full its context is", () => {
  assert.deepEqual(grokScreen([...HEAD, ...INPUT("Grok 4.7 (high)")]), { asks: false, ctx: 10.2, model: "Grok 4.7", effort: "high" });
  assert.deepEqual(grokScreen([...HEAD.map((l) => l.replace("26k", "0")), ...INPUT("Composer 2.5")]), { asks: false, ctx: 0, model: "Composer 2.5" });
  assert.deepEqual(grokScreen(["", "  Resume session      ctrl+r", ""]), { asks: false });
  assert.equal(grokScreen(["  a 1.5m / 2M │ x"]).ctx, 75);
});

test("its question: what it is about, the answers by their numbers; the one that lets everything go is left to its console", () => {
  const edit = [...HEAD, "     ♦ Create note.txt +1", "", "  │", "  │  >  Allow Edit to D:\\a\\note.txt?", "  │  A permission rule asks before this action.", "  │", "  │  2 (○) Yes, allow edits in home2/ and memory for this session", "  │  3 (•) Yes",
    "  │  4 (○) No, reject (type to add feedback)", "  │    (○) Yes, and don't ask again for anything (always-approve mode)", "  │", "", "  2/4:select  │  Tab:next option  │  Ctrl+c:cancel  │  Esc:scrollback       [unified]"];
  const p = parseGrokAsk(edit);
  assert.equal(p.title, "Allow Edit to D:\\a\\note.txt?");
  assert.equal(p.about, "A permission rule asks before this action.");
  assert.deepEqual(p.options.map((o) => [o.num, o.label, !!o.no]), [[2, "Yes, allow edits in home2/ and memory for this session", false], [3, "Yes", false], [4, "No, reject", true]]);
  assert.equal(p.cursor, 1);
  assert.deepEqual([grokScreen(edit).asks, grokScreen(edit).sure], [true, true]);
  const typing = edit.map((l) => l.replace("2/4:select", "Enter:send")); // words after a no: it stands there still
  assert.deepEqual([grokScreen(typing).asks, grokScreen(typing).sure, parseGrokAsk(typing)], [true, undefined, null]);
  assert.equal(grokScreen(["  Which one?", "  (•) this", "  (○) that", ...INPUT("Grok 4.7 (high)")]).asks, false); // words of an answer
  const command = parseGrokAsk(["  │", "  │  >  Initialize git repo in sub2", "  │  │ git init sub2", "  │", "  │  1 (○) Always allow: git init", "  │  3 (•) Yes, proceed", "  │  4 (○) No, reject (type to add feedback)", "  │  5 (○) Never allow: git init", "", "  1/5:select"]);
  assert.deepEqual([command.title, command.about, command.cursor], ["Initialize git repo in sub2", "git init sub2", 1]);
  assert.deepEqual(command.options.filter((o) => o.no).map((o) => o.num), [4, 5]);
  const auto = [...HEAD, "  │", "  │  >  Check free memory and the notes folder", "  │  │ Get-ChildItem notes", "  │  Auto-review can't approve this action on its own.", "  │", "  │  2 (•) Yes, proceed", "  │  3 (○) No, reject (type to add feedback)", "  │    (○) Yes, and don't ask again for anything (always-approve mode)",
    "", "  2/3:select  │  Tab:next option  │  Ctrl+c:cancel"];
  assert.equal(grokScreen(auto).sure, true);
  assert.deepEqual([parseGrokAsk(auto).title, parseGrokAsk(auto).options.map((o) => [o.num, !!o.no])], ["Check free memory and the notes folder", [[2, false], [3, true]]]);
  assert.equal(parseGrokAsk([...HEAD, "  │  ♦ Thinking…", "  │", "  │  1. one", "  │  2. two", ...INPUT("Grok 4.7 (high)")]), null);
});

test("its models: its maker's own, with the efforts each has; its plan: the week", () => {
  const p = (id, values) => ({ id, parameterType: { enumParameter: { values: values.map((value) => ({ value })) } } });
  const list = program.modelsFrom({ models: { a: { name: "grok-4.7", clientDisplayName: "Grok 4.7", parameterDefinitions: [p("context", ["256k"]), p("reasoning_effort", ["low", "high"])] }, b: { name: "claude-x", clientDisplayName: "X" }, c: { name: "composer-2.5", clientDisplayName: "Composer 2.5", parameterDefinitions: [{ id: "fast", parameterType: { booleanParameter: {} } }] }, d: { name: "grok-4.6", parameterDefinitions: [p("effort", ["low"])] } } });
  assert.deepEqual(list.map((x) => [x.slug, x.name, x.efforts]), [["grok-4.7", "Grok 4.7", ["low", "high"]], ["composer-2.5", "Composer 2.5", ["auto"]], ["grok-4.6", "grok-4.6", ["low"]]]);
  assert.deepEqual(program.modelsFrom(null), []);
  assert.deepEqual(program.usageFrom('{"status":"ok","plan":"Premium","period":"weekly","usedPercent":12.5,"resetsAt":"2027-01-08T12:35:31Z"}'), { k: "week", pct: 12.5, resets: Date.parse("2027-01-08T12:35:31Z") / 1000 });
  assert.equal(program.usageFrom("not signed in"), undefined);
});

test("the person's own model comes back after a launch that named another; any other change of theirs stays", () => {
  const was = "[cli]\nchannel = \"unified\"\n", named = `${was}\n[models]\ndefault = "grok-4.6"\ndefault_reasoning_effort = "low"\n`;
  const back = (then, now) => program.ownModelBack(program.ownModelOf(then), now);
  assert.equal(back(was, named), was);
  assert.equal(back(named, named.replace("4.6", "4.7")), named);
  assert.equal(back(named, was), named);
  assert.equal(back(was, was), undefined);
  assert.equal(back(was, `${named}\n[ui]\ntheme = "day"\n`), undefined);
  assert.equal(JSON.stringify(program.ownModelOf(`${was}key = "secret"\n`)).includes("secret"), false);
});

test("Focus's tools stand in the settings of its folder beside what is there; its hooks are the same for every one of them", () => {
  const home = path.join(tmp, "home"), file = path.join(home, ".grok", "config.toml");
  grokTools(home, "http://127.0.0.1:${FOCUS_PORT}/mcp", { "X-Focus-Tab": "${FOCUS_TAB}" });
  const first = fs.readFileSync(file, "utf8");
  assert.match(first, /\[mcp_servers\.focus\]\nurl = "http:\/\/127\.0\.0\.1:\$\{FOCUS_PORT\}\/mcp"\nheaders = \{ "X-Focus-Tab" = "\$\{FOCUS_TAB\}" \}/);
  fs.writeFileSync(file, `[plugins]\na = 1\n${first}\n[permission]\nb = 2\n`);
  grokTools(home, "http://new");
  const now = fs.readFileSync(file, "utf8");
  assert.ok(now.startsWith("[plugins]\na = 1\n") && now.trimEnd().endsWith("[permission]\nb = 2"));
  assert.equal(now.match(/mcp_servers\.focus/g).length, 1);
  assert.match(now, /url = "http:\/\/new"/);
  const dir = grokPlugin("trial", { Stop: ["stop", 7] }, (e) => `hook?tab=\${FOCUS_TAB}&e=${e}`);
  assert.equal(grokPlugin("trial", { Stop: ["stop", 7] }, (e) => `hook?tab=\${FOCUS_TAB}&e=${e}`), dir);
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(dir, "hooks", "hooks.json"), "utf8")).hooks.Stop[0].hooks, [{ type: "http", url: "http://127.0.0.1:${FOCUS_PORT}/hook?tab=${FOCUS_TAB}&e=stop", timeout: 7 }]);
});

let n = 0;
function grok() {
  const t = addTab(`grok${++n}`, [["m1", "grok", "Ivy"]]), [m] = t.members, keys = [];
  Object.assign(m, { pty: { write: (s) => keys.push(s), kill() {} }, up: true, started: Date.now(), state: "", eventAt: 0 });
  return { m, keys, hook: (e, j = {}) => grokHook(m, e, JSON.stringify({ sessionId: "s1", cwd: t.home, ...j })) };
}

test("what its tools never write: what tells programs what to start; the pictures it draws are saved", () => {
  const bans = barred({}).filter((a) => a !== "--deny").map((r) => new RegExp("^" + /^Edit\((.*)\)$/.exec(r)[1].replace(/[.]/g, "\\.").replace(/\[!/g, "[^").replace(/\*\*\/?|\*/g, (x) => (x === "*" ? "[^/]*" : ".*")) + "$"));
  const held = (p) => bans.some((b) => b.test(p));
  for (const p of ["D:/a/.git/hooks/pre-commit", "D:/a/.grok/config.toml", "C:/u/.grok/config.toml", "C:/u/.grok/hooks/x.json", "C:/u/.grok/agents/x.md", "C:/u/.grok/installed-plugins/a/b.json", "C:/u/.grok/agent-host/x.json", "C:/u/.grok/agent-host/sessions/1/meta.json",
    "C:/u/.grok/agent-host/projects/D-a/mcp.json", "D:/a/.vscode/tasks.json"]) assert.ok(held(p), p);
  for (const p of ["C:/u/.grok/agent-host/projects/D-a/assets/red-circle.jpg", "D:/a/src/grok.ts"]) assert.ok(!held(p), p);
});

test("a turn of it: begins, does, asks, is answered, ends; what a helper of its does is not its own", async () => {
  const { m, hook } = grok(), st = () => memberState(m);
  await hook("start", { source: "new" });
  assert.deepEqual([m.session, st().state], ["s1", ""]);
  await hook("prompt");
  assert.deepEqual([st().state, st().doing.k], ["busy", "think"]);
  await hook("pre", { toolName: "search_replace", toolUseId: "1", toolInput: { file_path: "a/b.txt" } });
  assert.deepEqual([st().doing.k, st().doing.what], ["edit", "b.txt"]);
  await hook("post", { toolName: "search_replace", toolUseId: "1", toolInput: { file_path: "a/b.txt" } });
  await hook("pre", { toolName: "focus__chat_post", toolUseId: "2", toolInput: { tool_name: "focus__chat_post", tool_input: {} } });
  assert.equal(st().doing.k, "chat");
  await hook("post", { toolName: "focus__chat_post", toolUseId: "2" });
  await hook("pre", { toolName: "GenerateImage", toolUseId: "3", toolInput: {} });
  assert.equal(st().doing.what, "Generate image");
  await hook("notify", { notificationType: "idle_prompt" });
  assert.equal(st().state, "busy");
  await hook("notify", { notificationType: "permission_prompt" });
  assert.equal(st().state, "wait");
  takeGrokScreen(m, { asks: false }); // its question is not drawn yet
  assert.equal(st().state, "wait");
  takeGrokScreen(m, { asks: true, ctx: 12, model: "Grok 4.7", effort: "high" });
  assert.deepEqual([st().state, st().ctx, st().model.id, st().model.effort], ["wait", 12, "grok-4.7", "high"]);
  await hook("post", { toolName: "read_file", toolUseId: "4" }); // another call of the same step is over
  assert.equal(st().state, "wait");
  takeGrokScreen(m, { asks: false });
  assert.equal(st().state, "busy"); // answered; its tool runs on
  await hook("substart", { subagentId: "kid", subagentType: "general-purpose" });
  await hook("prompt", { sessionId: "kid", subagentType: "general-purpose" });
  await hook("pre", { sessionId: "kid", subagentType: "general-purpose", toolName: "focus__open_branch", toolUseId: "k1" });
  assert.deepEqual([m.session, helpersOf(m), st().doing.what, [...m.ownCalls.values()]], ["s1", 1, "Generate image", [{ name: "focus__open_branch", child: "kid" }]]);
  await hook("stop", { sessionId: "kid", subagentType: "general-purpose", lastAssistantMessage: "x" });
  assert.equal(st().state, "busy");
  await hook("substop", { sessionId: "kid", subagentId: "kid" });
  assert.deepEqual([helpersOf(m), m.ownCalls.size], [0, 0]); // (it was cut in the middle of the call)
  await hook("stop", { reason: "end_turn", lastAssistantMessage: "done" });
  assert.deepEqual([st().state, isBusy(m)], ["done", false]);
  await hook("notify", { notificationType: "permission_prompt" }); // of a turn that is over
  assert.equal(st().state, "done");
  clearTimeout(m.flushTimer);
});

test("a question on its screen waits for the person though nothing told of it, and after the turn too", async () => {
  const { m, hook } = grok(), st = () => memberState(m).state, asks = { asks: true, sure: true };
  takeGrokScreen(m, asks); // before its first word: the trust in a folder is gone through in the console
  assert.equal(st(), "");
  await hook("start", { source: "new" });
  await hook("prompt");
  takeGrokScreen(m, { asks: true });
  assert.equal(st(), "busy");
  takeGrokScreen(m, asks);
  assert.equal(st(), "wait");
  await hook("post", { toolName: "read_file", toolUseId: "1" });
  assert.equal(st(), "wait");
  takeGrokScreen(m, { asks: false });
  assert.equal(st(), "busy");
  await hook("notify", { notificationType: "permission_prompt" });
  await hook("post", { toolName: "read_file", toolUseId: "2" }); // over before the question is drawn: it undoes the word
  assert.equal(st(), "busy");
  takeGrokScreen(m, asks);
  assert.equal(st(), "wait");
  await hook("stop", { reason: "end_turn", lastAssistantMessage: "" }); // a helper's
  assert.equal(st(), "wait");
  takeGrokScreen(m, { asks: false });
  assert.deepEqual([st(), isBusy(m)], ["done", false]);
  takeGrokScreen(m, asks); // of a helper that works on after the turn
  await hook("prompt");
  assert.equal(st(), "wait");
  await hook("stop", { reason: "end_turn", lastAssistantMessage: "" });
  assert.equal(st(), "wait");
  takeGrokScreen(m, { asks: false });
  assert.deepEqual([st(), isBusy(m)], ["done", false]);
  clearTimeout(m.flushTimer);
});

test("its turn is stopped with Ctrl+C, and a free one is left alone: there that would end its program", async () => {
  const { m, keys, hook } = grok();
  stopTurn(m, true);
  assert.deepEqual(keys, []);
  await hook("prompt");
  stopTurn(m);
  assert.deepEqual(keys, ["\x03"]);
  await hook("cut", { reason: "user_interrupt" });
  assert.equal(memberState(m).state, "done");
  await new Promise((r) => setTimeout(r, 1600));
  assert.deepEqual(keys, ["\x03"]);
  clearTimeout(m.flushTimer);
});

test("one that advises reads within the folders of its question, and neither writes nor runs anything", () => {
  const ask = (toolName, toolInput) => turn.expertHook(JSON.stringify({ toolName, toolInput }), ""), room = turn.room();
  for (const [name, input] of [["web_search", { query: "a" }], ["GetDynamicTools", { namespace: "focus" }], ["focus__git", { tool_name: "focus__git" }], ["use_tool", { tool_name: "focus__git" }]]) assert.equal(ask(name, input), "{}", name);
  for (const [name, input] of [["write", { file_path: "a" }], ["run_terminal_command", { command: "dir" }], ["spawn_subagent", {}], ["use_tool", { tool_name: "other__git" }], ["other__git", {}], ["GenerateImage", {}], ["", {}]]) assert.match(ask(name, input), /"deny"/, name);
  // (no turn is at work: no folder is open at all)
  for (const input of [{ target_file: path.join(room, "a.txt") }, { target_file: "../a.txt" }, { target_file: "~/.ssh/id" }, { target_file: "file:///etc/passwd" }]) assert.match(ask("read_file", input), /"deny".*outside/, input.target_file);
  assert.match(ask("list_dir", { pattern: "../../**" }), /"deny"/);
});
