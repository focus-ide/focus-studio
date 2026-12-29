// The experts: their cards, how a consultation goes, and the whole way from a question to its answer - with stand-ins of the three programs that speak in the same lines as the real ones.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { test } = require("node:test");
const { addTab, main, tmp, withPrograms } = require("./setup");
withPrograms();

// ---- the stand-ins ----
const bin = path.join(tmp, "bin"), plan = path.join(tmp, "plan.json"), calls = path.join(tmp, "calls.jsonl"), win = process.platform === "win32";
fs.mkdirSync(bin);
fs.writeFileSync(path.join(bin, "stub.js"), `
const fs = require("fs"), { spawn } = require("child_process"), [kind, ...args] = process.argv.slice(2), after = (k) => args[args.indexOf(k) + 1], has = (k) => args.includes(k);
const say = (o) => process.stdout.write(JSON.stringify(o) + "\\n"), file = (k) => (has(k) ? fs.readFileSync(after(k), "utf8") : undefined);
let input = "";
process.stdin.setEncoding("utf8").on("data", (d) => { input += d; }).on("end", () => {
  const how = JSON.parse(fs.readFileSync(${JSON.stringify(plan)}, "utf8"))[kind] ?? {}, text = kind === "gemini" ? JSON.parse(input).message.content : input;
  const old = kind === "claude" ? has("--resume") && after("--resume") : kind === "gemini" ? has("--conversation") && after("--conversation") : has("resume") && args.at(-2), talk = old || kind + "-" + process.pid;
  const part = text.includes("Think it over alone first") ? "first" : text.includes("The others have thought it over") ? "reply" : "answer";
  const kid = how.hang === part ? spawn(process.execPath, ["-e", "setInterval(() => {}, 1000)"], { stdio: "ignore" }).pid : 0;
  const dir = has("--add-dir") && kind === "gemini" ? after("--add-dir") + "/.agents/plugins/focus/hooks.json" : "";
  fs.appendFileSync(${JSON.stringify(calls)}, JSON.stringify({ kind, args, text, part, old, talk, cwd: process.cwd(), pids: [process.pid, kid].filter(Boolean), settings: file("--settings"), mcp: file("--mcp-config"), rules: file("--append-system-prompt-file"), hooks: dir && fs.readFileSync(dir, "utf8") }) + "\\n");
  if (kid) return void setInterval(() => {}, 1000);
  if (how.lost && old) { process.stderr.write("No conversation found with session ID: " + old + "\\n"); process.exit(1); }
  const words = part === "reply" && how.agree !== false ? "AGREE\\nand a word of " + kind : part + " of " + kind, bad = how.fail === part && "You've hit your limit";
  setTimeout(() => {
    if (kind === "claude") { say({ type: "system", subtype: "init", session_id: talk }); say({ type: "assistant", message: {} }); say({ type: "result", subtype: "success", is_error: !!bad, result: bad || words, session_id: talk }); }
    if (kind === "codex") { say({ type: "thread.started", thread_id: talk }); say({ type: "turn.started" }); say({ type: "error", message: "Reconnecting... 1/5" }); say({ type: "item.completed", item: { id: "1", type: "agent_message", text: "a word on the way" } });
      if (bad) say({ type: "turn.failed", error: { message: bad } }); else { say({ type: "item.completed", item: { id: "2", type: "agent_message", text: words } }); say({ type: "turn.completed", usage: {} }); } }
    if (kind === "gemini") { say({ event: "init", conversation_id: talk, init: {} }); say({ event: "result", result: bad ? { conversation_id: talk, status: "ERROR", response: "", error: bad } : { conversation_id: talk, status: "SUCCESS", response: words + "\\n" } }); }
  }, how.ms ?? 0);
});`);
const exe = (kind) => {
  const f = path.join(bin, win ? `${kind}.cmd` : kind);
  fs.writeFileSync(f, win ? `@"${process.execPath}" "%~dp0stub.js" ${kind} %*\r\n` : `#!/bin/sh\nexec "${process.execPath}" "${path.join(bin, "stub.js")}" ${kind} "$@"\n`, { mode: 0o755 });
  return f;
};
const EXE = { claude: exe("claude"), codex: exe("codex"), gemini: exe("gemini") };
main("core/processes").findExecutable = (name) => (name === "claude" ? EXE.claude : undefined);
Object.assign(main("members/codexProgram"), { codexIsHere: () => !!EXE.codex, findCodex: () => EXE.codex, codexModels: async () => [{ slug: "gpt-9-big", name: "GPT-9 Big", efforts: ["low", "high", "xhigh"], input: [] }, { slug: "gpt-9-small", name: "GPT-9 Small", efforts: ["low"], input: [] }] });
Object.assign(main("members/geminiProgram"), { findGemini: () => EXE.gemini, geminiModels: async () => [{ slug: "gem-big", name: "Gem Big", efforts: ["low", "high"], input: [] }] });
main("members/claudeModels").claudeModels = async () => [{ slug: "opus", name: "Opus 9", runs: "claude-opus-9", efforts: ["high", "xhigh", "auto"], input: [] }];
main("members/programs").claudeVersionNow = () => "2.1.358";
const autopause = main("members/autopause"), typed = [];
main("members/terminalInput").memberSend = (m, text) => { typed.push([m.id, text]); };
const binned = [];
main("tabs/toBin").toBin = async (dir) => { binned.push(dir); fs.rmSync(dir, { recursive: true }); };

const cards = main("experts/cards"), council = main("experts/council"), consults = main("experts/consults"), { expertCall } = main("experts/expertCalls"), { expertList } = main("experts/seats"), turn = main("experts/turn"), { tabs } = main("tabs/tabs"), { tabState } = main("chat/chatState");
const until = async (ok, what) => { for (let i = 0; i < 1000 && !ok(); i++) await new Promise((go) => setTimeout(go, 20)); assert.ok(ok(), what); };
const does = (p) => { fs.writeFileSync(plan, JSON.stringify(p)); fs.writeFileSync(calls, ""); typed.length = 0; };
const called = () => fs.readFileSync(calls, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l));
const lives = (pid) => { try { process.kill(pid, 0); return true; } catch { return false; } };
const open = (id) => { const t = addTab(id, [["m1", "claude", "John"], ["m2", "codex", "Ann"]]); for (const m of t.members) Object.assign(m, { pty: { pid: 0 }, up: true, session: `${id}-${m.id}` }); return t; };
const ask = (id, question = "Which way?", more = {}) => expertCall(id, { action: "expert_ask", agent: "m1", name: "tech-review", question, ...more });
const read = (id, number, agent = "m1") => expertCall(id, { action: "expert_answer", agent, number });
const asked = (id, no) => consults.consultsOf(id).flatMap((c) => c.asks).find((a) => a.no === no);
const over = (id, no) => until(() => !["queued", "thinking"].includes(asked(id, no).state), `#${no} is over`);
const said = (id, no) => asked(id, no).says.map((s) => `${s.k}${s.round}:${s.seat}${s.agrees ? "+" : ""}`);

test("the rounds: alone, then in answer to the others until all agree, two rounds at most, then the first who is there writes", () => {
  const a = { seats: [0, 1, 2].map(() => ({ state: "waits" })), says: [] }, all = (k, round, agree = []) => a.says.push(...a.seats.flatMap((s, seat) => (s.state === "out" ? [] : [{ k, round, seat, text: "", ...(agree.includes(seat) ? { agrees: true } : {}) }])));
  assert.deepEqual(council.next(a), { k: "first", round: 1, seats: [0, 1, 2] });
  all("first", 1);
  assert.deepEqual(council.next(a), { k: "reply", round: 2, seats: [0, 1, 2] });
  assert.deepEqual(council.next(a, true), { k: "answer", round: 2, seats: [0] });
  all("reply", 2, [0, 1]);
  assert.deepEqual(council.next(a), { k: "reply", round: 3, seats: [0, 1] }); // the third heard them both, they have its objection to answer
  a.seats[2].state = "out"; // the one who did not agree is gone
  assert.deepEqual(council.next(a), { k: "answer", round: 3, seats: [0] });
  assert.deepEqual(council.unseen(a, 0).map((s) => s.seat), [1, 2]);
  a.seats[0].state = "out";
  assert.deepEqual(council.next(a), { k: "answer", round: 3, seats: [1] }); // one is enough
  a.seats[1].state = "out";
  assert.deepEqual(council.next(a), { over: "nobody" });
  assert.deepEqual(council.next({ seats: [{ state: "out" }, { state: "waits" }, { state: "out" }], says: [] }), { k: "answer", round: 1, seats: [1] }); // alone from the beginning
  assert.deepEqual(council.next({ seats: [{ state: "waits" }], says: [] }), { k: "answer", round: 1, seats: [0] });
  assert.deepEqual(council.readReply("**AGREE**\n\nOne more thing"), { text: "One more thing", agrees: true });
  assert.deepEqual(council.readReply("AGREE with most of it, but"), { text: "AGREE with most of it, but" });
});

test("the cards: the council comes with Focus and nobody stands in for it; the user's own are made, changed, deleted; one that is off is not told of", async () => {
  const own = path.join(main("flow/places").ownPlugins(), "expert"), draft = { name: "Мой юрист", about: "Contracts", words: "Read the small print.", members: [{ kind: "codex", model: "strongest", effort: "max" }], microskills: ["advise"] };
  assert.equal(cards.saveExpert(draft), "");
  assert.equal(cards.saveExpert({ ...draft, name: "Law & Order" }), "");
  assert.deepEqual(cards.expertIds(), ["tech-review", "expert", "law-order"]);
  assert.match(cards.saveExpert({ ...draft, name: " " }), /name/);
  assert.match(cards.saveExpert({ ...draft, members: [] }), /team/);
  assert.match(cards.saveExpert({ ...draft, microskills: ["no-such"] }), /no-such/);
  assert.match(cards.saveExpert({ ...draft, id: "tech-review" }), /comes with Focus/);
  assert.equal(cards.saveExpert({ ...draft, id: "law-order", name: "Law", members: [...draft.members, { kind: "claude", model: "gone-1" }] }), "");
  const law = (await expertList()).find((x) => x.id === "law-order");
  assert.deepEqual([law.name, law.on, law.builtin, law.seats[0], law.seats[1].missing, law.why], ["Law", true, undefined, { kind: "codex", name: "GPT-9 Big", effort: "xhigh" }, "the model gone-1 is not offered now", undefined]);
  fs.mkdirSync(path.join(own, "tech-review"), { recursive: true });
  fs.writeFileSync(path.join(own, "tech-review", "EXPERT.md"), "I am the tech review now");
  assert.doesNotMatch(cards.card("tech-review").words, /I am/);
  fs.rmSync(path.join(own, "tech-review"), { recursive: true });
  open("cards");
  cards.switchExpert("tech-review", false);
  assert.match(await ask("cards"), /^Not asked: "tech-review" is switched off[\s\S]*- expert: Мой юрист\. Contracts/);
  assert.doesNotMatch(main("experts/expertCalls").expertWords(), /tech-review/);
  cards.switchExpert("tech-review", true);
  assert.match(main("experts/expertCalls").expertWords(), /There are: tech-review - Tech Review\. Three strong/);
  for (const id of ["expert", "law-order"]) assert.equal(await cards.deleteExpert(id), "");
  assert.match(await cards.deleteExpert("tech-review"), /comes with Focus/);
  assert.equal(binned.length, 2);
});

test("all three answer: the one who asked gets it, nobody else; the programs may read and nothing more", async () => {
  const t = open("ex1"), file = path.join(t.home, "plan.md");
  fs.writeFileSync(file, "x");
  does({ codex: { agree: false } });
  assert.match(await ask("ex1", "Which way?", { files: ["plan.md"] }), /^Asked as #1: Tech Review - Opus 9, GPT-9 Big, Gem Big\. It takes minutes/);
  assert.equal(consults.waitsForAdvice(t.members[0]), true);
  assert.match(await read("ex1", 1), /still thinking/);
  await over("ex1", 1);
  assert.deepEqual([...said("ex1", 1)].sort(), ["answer4:0", "first1:0", "first1:1", "first1:2", "reply2:0+", "reply2:1", "reply2:2+", "reply3:0+", "reply3:2+"]);
  assert.deepEqual(typed, [["m1", "[Focus experts] Tech Review answered your question #1: read it with expert_answer(1)."]]);
  assert.match(await read("ex1", 1, "m2"), /^You have no question #1/);
  assert.match(await read("ex1", 1), /^Tech Review, the answer to your question #1[^\n]*written by Opus 9[\s\S]*answer of claude$/);
  const line = tabState("ex1").msgs.at(-1);
  assert.deepEqual([line.from, line.text, line.quiet, line.consult], ["focus", "Tech Review answered Claude John", true, 1]);
  assert.equal(tabState("ex1").read.m2, line.n);
  const all = called(), of = (kind, part) => all.filter((c) => c.kind === kind && c.part === part);
  assert.ok(all.every((c) => c.cwd === fs.realpathSync(turn.room())));
  // nobody sees the others before it has spoken; then their words come by Focus
  for (const kind of ["claude", "codex", "gemini"]) assert.doesNotMatch(of(kind, "first")[0].text, /first of/);
  assert.match(of("claude", "reply")[0].text, /=== GPT-9 Big ===\nfirst of codex\n[\s\S]*=== Gem Big ===\nfirst of gemini/);
  assert.match(of("claude", "reply").at(-1).text, /reply of codex/); // the objection is answered before the answer is written
  assert.ok(of("claude", "first")[0].text.includes(file) && of("claude", "first")[0].text.includes("Which way?"));
  for (const kind of ["claude", "codex", "gemini"]) assert.equal(of(kind, "reply")[0].old, of(kind, "first")[0].talk);
  const claude = of("claude", "first")[0], after = (c, k) => c.args[c.args.indexOf(k) + 1], codex = of("codex", "reply")[0], gemini = of("gemini", "first")[0];
  assert.deepEqual([after(claude, "--tools"), after(claude, "--permission-mode"), after(claude, "--permission-prompts"), after(claude, "--allowedTools"), after(claude, "--model"), after(claude, "--effort")], ["Read,Glob,Grep,WebSearch,WebFetch", "dontAsk", "none", "WebSearch,WebFetch,mcp__focus__git", "opus", "xhigh"]);
  for (const k of ["--restricted", "--strict-mcp-config", "--disable-slash-commands"]) assert.ok(claude.args.includes(k));
  const servers = JSON.parse(claude.mcp).mcpServers;
  assert.deepEqual([Object.keys(servers), JSON.parse(claude.settings).disableAllHooks], [["focus"], true]);
  assert.match(servers.focus.url, /\/expert-git\?t=\d+$/);
  assert.ok(codex.args.some((a) => /^mcp_servers\.focus\.url=http:\S+\/expert-git\?t=\d+$/.test(a)));
  assert.match(claude.rules, /This is a technical review[\s\S]*=== advise ===/);
  assert.deepEqual(codex.args.slice(0, 7), ["exec", "--sandbox", "read-only", "-C", turn.room(), "resume", "--json"]);
  for (const k of ["--ignore-user-config", "--ignore-rules", "approval_policy=never", "sandbox_mode=read-only", "features.apps=false", "features.hooks=false", "features.multi_agent=false"]) assert.ok(codex.args.includes(k), k);
  const set = JSON.parse(gemini.settings);
  assert.deepEqual([set.permissions.ask, set.permissions.deny.includes("write_file(*)"), set.permissions.deny.includes("command(*)"), set.permissions.allow], [[], true, true, ["read_url(*)", "mcp(focus_focus/git)", `read_file(${t.home})`]]);
  assert.match(gemini.hooks, /\/expert/);
  for (const [name, ok] of [["read_file", true], ["search_web", true], ["run_command", false], ["write_file", false], ["ask_question", false], ["invoke_subagent", false], ["call_mcp_tool", false], ["read_resource", false], ["mcp_focus_focus_git", true], ["mcp_other_other_git", false], ["", false]])
    assert.equal(turn.expertHook(JSON.stringify({ toolCall: { name } }), "") === "{}", ok, name);
});

test("a Gemini at work reads what the question opened; the rest its hook refuses, so that its turn goes on; afterwards it may read nothing", async () => {
  const t = open("ex9"), may = (args, no) => turn.expertHook(JSON.stringify({ toolCall: { name: "read_file", args } }), no);
  does({ gemini: { hang: "first" } });
  await ask("ex9");
  await until(() => called().some((c) => c.kind === "gemini"), "it has begun");
  const no = /expert\?t=(\d+)/.exec(called().find((c) => c.kind === "gemini").hooks)[1];
  assert.equal(may({ Path: path.join(t.home, "notes", "a.md") }, no), "{}");
  for (const p of [path.join(path.dirname(t.home), "other.txt"), path.join(t.home, "..", "x"), "file:///etc/passwd"]) assert.match(may({ Path: p }, no), /"deny".*outside of what you may read/, p);
  consults.stopConsult("ex9", 1);
  await until(() => may({ Path: path.join(t.home, "a.md") }, no) !== "{}", "its folders are closed with it");
});

test("the same experts go on with their conversations at the next question; one that is lost is told all of it; let go, they begin anew", async () => {
  const first = asked("ex1", 1), t = tabs.get("ex1");
  does({ gemini: { lost: true } });
  await ask("ex1", "And then?");
  await over("ex1", 2);
  assert.equal(asked("ex1", 2).state, "done", asked("ex1", 2).why);
  const all = called();
  assert.ok(all.filter((c) => c.kind === "claude").every((c) => c.old) && all.filter((c) => c.kind === "codex").every((c) => c.old));
  const told = all.find((c) => c.kind === "gemini" && !c.old);
  assert.match(told.text, /question #1, asked earlier ===\nWhich way\?[\s\S]*answer of claude[\s\S]*QUESTION #2\n\nAnd then\?/);
  assert.equal(first.no, 1);
  assert.match(await expertCall("ex1", { action: "expert_release", agent: "m1", name: "tech-review" }), /let go/);
  does({});
  await ask("ex1", "Anew");
  await over("ex1", 3);
  assert.ok(called().filter((c) => c.part === "first").every((c) => !c.old && !/asked earlier/.test(c.text)));
  assert.equal(consults.consultsOf("ex1").length, 2);
  // the one who asked begins a new conversation: that one knows nothing of the question, its experts are let go
  t.members[0].session = "another";
  consults.sweep();
  assert.ok(consults.consultsOf("ex1").every((c) => c.gone));
  assert.match(await read("ex1", 3), /^You have no question #3/);
});

test("one that does not answer in time is gone on without, and named", async () => {
  open("ex2");
  does({ codex: { hang: "first" } });
  const { TIMES } = consults, was = TIMES.turn;
  TIMES.turn = 2500;
  await ask("ex2");
  await over("ex2", 1);
  TIMES.turn = was;
  assert.deepEqual([asked("ex2", 1).state, asked("ex2", 1).seats[1].state, asked("ex2", 1).seats[1].why], ["done", "out", "no answer within 1 min"]);
  assert.match(await read("ex2", 1), /Without: GPT-9 Big \(no answer within 1 min\)/);
  assert.ok(called().flatMap((c) => c.pids).every((p) => !lives(p)), "its program and what it started are gone");
});

test("the first one drops out: the next one writes the answer; one who is left is enough; the one who asked is told who is missing, and at once when nobody can come", async () => {
  open("ex3");
  does({ claude: { fail: "answer" } });
  await ask("ex3");
  await over("ex3", 1);
  assert.match(await read("ex3", 1), /written by GPT-9 Big[\s\S]*Without: Opus 9 \(You've hit your limit\)[\s\S]*answer of codex$/);
  does({ claude: { fail: "first" }, gemini: { fail: "first" } });
  await ask("ex3");
  await over("ex3", 2);
  assert.match(await read("ex3", 2), /written by GPT-9 Big[\s\S]*Without: Opus 9 \(You've hit your limit\); Gem Big \(You've hit your limit\)/);
  does({ claude: { fail: "first" }, codex: { fail: "first" }, gemini: { fail: "first" } });
  await ask("ex3");
  await over("ex3", 3);
  assert.equal(asked("ex3", 3).state, "failed");
  assert.match(typed[0][1], /#3 to Tech Review came to nothing: nobody can answer now \(Opus 9: You've hit your limit; [^)]*\)\. Decide on your own/);
  // the limits of two of them are at their line: the third thinks alone and answers at once
  const real = autopause.overSoft, full = new Set(["claude", "gemini"]);
  autopause.overSoft = (ai) => (full.has(ai.kind) ? [{ pct: 97, resets: Date.now() + 3600_000 }] : []);
  does({});
  const told = await ask("ex3");
  assert.match(told, /^Asked as #4: Tech Review: begun, but NOT IN FULL: 1 of 3 think - GPT-9 Big\. Missing: Opus 9 \([^)]*97%[^)]*\); Gem Big \([^)]*97%/);
  await over("ex3", 4);
  assert.deepEqual(said("ex3", 4), ["answer1:1"]);
  assert.deepEqual(called().map((c) => [c.kind, c.part]), [["codex", "answer"]]);
  assert.doesNotMatch(called()[0].text + called()[0].args.join(" "), /one of a team|answer of the team/);
  full.add("codex");
  assert.match(await ask("ex3"), /^Not asked: nobody can answer now \(Opus 9: [^;]*97%/);
  autopause.overSoft = real;
});

test("stopped by the user in the middle of a round: every program is gone, one word to the one who asked; the next question of the tab waited and goes on", async () => {
  open("ex4");
  does({ claude: { hang: "reply" }, codex: { hang: "reply" }, gemini: { hang: "reply" } });
  await ask("ex4");
  assert.match(await ask("ex4", "The next one"), /this one waits for its turn/);
  await until(() => called().filter((c) => c.part === "reply").length === 3, "all three are at their answers");
  const pids = called().flatMap((c) => c.pids);
  assert.equal(pids.filter(lives).length, 6);
  fs.writeFileSync(plan, "{}");
  consults.stopConsult("ex4", 1);
  await until(() => !pids.some(lives), "all are gone");
  assert.deepEqual([asked("ex4", 1).state, asked("ex4", 1).why], ["stopped", "stopped by the user"]);
  await over("ex4", 2);
  assert.equal(asked("ex4", 2).state, "done");
  consults.sweep();
  assert.equal(typed.filter((x) => /#1/.test(x[1])).length, 1);
  assert.match(await read("ex4", 1), /it was stopped: stopped by the user/);
});

test("Focus is closed in the middle: the programs go, the next start says it was interrupted and does not begin again; an answer nobody heard is told then", async () => {
  const t = open("ex5"), again = () => { consults.consultsClosed("ex5", true); consults.wakeConsults(t); consults.sweep(); };
  does({ claude: { hang: "first" } });
  await ask("ex5");
  await until(() => called().length === 3, "all three have begun");
  const pids = called().flatMap((c) => c.pids);
  does({});
  again();
  await until(() => !pids.some(lives), "all are gone");
  assert.deepEqual([asked("ex5", 1).state, typed.length, called().length], ["failed", 1, 0]);
  assert.match(typed[0][1], /#1 to Tech Review came to nothing: interrupted/);
  // answered while the one who asked was away
  t.members[0].up = false;
  await ask("ex5");
  await over("ex5", 2);
  assert.equal(typed.length, 1);
  again();
  assert.equal(typed.length, 1);
  t.members[0].up = true;
  consults.sweep();
  assert.match(typed[1][1], /answered your question #2/);
  consults.sweep();
  again();
  assert.equal(typed.length, 2, "once and no more");
  assert.match(await read("ex5", 2), /answer of claude$/);
});

test("all drop out before the one answer is written: the thoughts are handed over as they are, and plainly said that there is no common answer", async () => {
  open("apart1");
  does({ claude: { fail: "reply" }, codex: { fail: "answer" }, gemini: { fail: "reply" } });
  await ask("apart1");
  await over("apart1", 1);
  assert.deepEqual([asked("apart1", 1).state, asked("apart1", 1).seats.map((s) => s.state)], ["done", ["out", "out", "out"]]);
  assert.match(typed[0][1], /came to no common answer to your question #1, but what each thought is there: read it with expert_answer\(1\)/);
  assert.equal(tabState("apart1").msgs.at(-1).text, "Tech Review gave Claude John no common answer, only what each thought");
  const text = await read("apart1", 1);
  assert.match(text, /NO COMMON ANSWER: [^\n]*Opus 9: You've hit your limit[\s\S]*Dropped out: Opus 9[^\n]*GPT-9 Big[^\n]*Gem Big/);
  assert.match(text, /## Opus 9\n\nfirst of claude[\s\S]*## GPT-9 Big\n\nfirst of codex[\s\S]*## Gem Big\n\nfirst of gemini/);
});

// ---- the term ----
/** A minute of a term lasts so long here; what each stand-in does is said by does(). */
const minuteIs = (ms, t) => { const was = consults.TIMES.minute; consults.TIMES.minute = ms; t.after(() => { consults.TIMES.minute = was; }); };

test("a short term: no discussion, each is told how long it has; a Gemini that thinks too long is gone on without and named", async (t) => {
  open("term1");
  minuteIs(2000, t);
  does({ gemini: { hang: "first" } });
  assert.match(await ask("term1", "Quick", { minutes: 1 }), /^Not asked: minutes is a number from 2 to 25/);
  assert.match(await ask("term1", "Quick", { minutes: "soon" }), /^Not asked: minutes/);
  assert.match(await ask("term1", "Quick", { minutes: 4 }), /^Asked as #1[^\n]*up to 4\. They read in: [^\n]*The rest they do not see\. If something that matters lies elsewhere[^\n]* End your turn/);
  await over("term1", 1);
  assert.deepEqual([asked("term1", 1).state, asked("term1", 1).minutes, said("term1", 1).sort()], ["done", 4, ["answer2:0", "first1:0", "first1:1"]]);
  assert.match(await read("term1", 1), /written by Opus 9[^\n]*\n?[\s\S]*Without: Gem Big \(no answer within 1 min\)/);
  assert.ok(asked("term1", 1).endAt - asked("term1", 1).startedAt < 8000);
  assert.ok(called().every((c) => /You have \d+ (minutes|seconds) for this turn[^\n]*Say what you have by then/.test(c.text)));
  assert.ok(called().flatMap((c) => c.pids).every((p) => !lives(p)));
});

test("the first one is late with the answer: the next one still has time to write it; a longer term has a discussion", async (t) => {
  open("term2");
  minuteIs(1500, t);
  does({ claude: { hang: "answer" } });
  await ask("term2", "Which way?", { minutes: 5 });
  await over("term2", 1);
  assert.deepEqual([asked("term2", 1).state, said("term2", 1).sort()], ["done", ["answer2:1", "first1:0", "first1:1", "first1:2"]]);
  assert.match(await read("term2", 1), /written by GPT-9 Big[\s\S]*Without: Opus 9 \(no answer within/);
  does({});
  await ask("term2", "Which way?", { minutes: 10 });
  await over("term2", 2);
  assert.ok(said("term2", 2).some((x) => x.startsWith("reply2")));
  does({});
  await ask("term2");
  await over("term2", 3);
  assert.match(called().find((c) => c.part === "first").text, /You have (9|10) minutes for this turn/);
});

// ---- from outside of Focus ----
const outside = main("experts/outside"), address = main("servers/toolAddress"), dataDir = path.join(tmp, "data"), command = path.join(dataDir, "experts", "focus-experts.js"), places = path.join(dataDir, "experts", "focus-experts.json");
/** The command as an AI starts it, in the node of the tests. */
const cli = (args, input = "") => new Promise((go) => {
  const p = require("node:child_process").spawn(process.execPath, [command, ...args], { cwd: tmp, windowsHide: true });
  let out = "", err = "";
  p.stdout.setEncoding("utf8").on("data", (d) => { out += d; });
  p.stderr.setEncoding("utf8").on("data", (d) => { err += d; });
  p.on("close", (code) => go({ code, out: out.trim(), err: err.trim() }));
  p.stdin.end(input);
});
const outAsked = (no) => consults.consultsOf("outside").flatMap((c) => c.asks).find((a) => a.no === no);

test("from outside: off until the user turns it on; then a question in a file, up to the answer; another name does not get it", async () => {
  await address.startStatusServer();
  outside.startOutside();
  assert.equal(fs.existsSync(command), false, "nothing is laid down before it is on");
  outside.switchOutside(true);
  assert.ok(fs.existsSync(outside.commandPath()));
  const work = path.join(tmp, "elsewhere"), q = path.join(work, "вопрос.md"), plan2 = path.join(tmp, "apart", "plan.md");
  for (const f of [q, plan2]) { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, "Куда идти?"); }
  assert.match((await cli(["list"])).out, /focus-experts ask:\n- tech-review: Tech Review/);
  does({});
  const r = await cli(["ask", "tech-review", "--as", "Работник", "--question-file", q, "--dir", work, "--file", plan2, "--minutes", "3", "--wait"]);
  assert.equal(r.code, 0, r.err);
  assert.match(r.err, /^Asked as #1: Tech Review/);
  assert.ok(r.err.includes(`They read in: ${work}, ${path.dirname(plan2)}.`), r.err);
  assert.match(r.out, /^Tech Review, the answer to your question #1[\s\S]*answer of claude$/);
  const claude = called().find((c) => c.kind === "claude" && c.part === "first");
  assert.match(claude.text, /Куда идти\?/);
  assert.deepEqual(claude.args.flatMap((a, i) => (a === "--add-dir" ? [claude.args[i + 1]] : [])), [work, path.dirname(plan2)]);
  assert.deepEqual(consults.consultsOf("outside").map((c) => [c.by.name, c.asks.length, c.asks[0].dirs]), [["Работник", 1, undefined]]);
  assert.equal((await cli(["answer", "1", "--as", "Работник"])).code, 0);
  const strange = await cli(["answer", "1", "--as", "Another"]);
  assert.deepEqual([strange.code, strange.out], [1, ""]);
  assert.match(strange.err, /has no question #1/);
  // the same name goes on with the same experts, another one has its own
  does({});
  await cli(["ask", "tech-review", "--as", "Работник", "--minutes", "2", "--wait"], "And then?");
  assert.ok(called().filter((c) => c.kind !== "gemini").every((c) => c.old));
  does({});
  await cli(["ask", "tech-review", "--as", "Another", "--minutes", "2", "--wait"], "Hello");
  assert.ok(called().filter((c) => c.part === "first").every((c) => !c.old && /No folder is open to you/.test(c.text)));
});

test("from outside: what is refused, and how it says so", async () => {
  does({});
  const no = async (args, words, code = 1, input = "?") => { const r = await cli(args, input); assert.equal(r.code, code, r.out + r.err); assert.match(r.err, words); };
  await no(["ask", "tech-review", "--dir", path.parse(tmp).root], /would open the whole disk/);
  await no(["ask", "tech-review", "--dir", require("node:os").homedir()], /would open the whole disk/);
  await no(["ask", "tech-review", "--file", "gone.md"], /no such file/);
  await no(["ask", "nobody"], /Not asked/);
  await no(["ask", "tech-review"], /question is empty/, 1, "");
  await no(["ask", "tech-review", "--colour", "red"], /no option --colour/, 2);
  await no(["ask", "tech-review", "--question-file", "gone.md"], /cannot be read/, 2);
  await no(["ask", "tech-review", "--minutes", "40"], /from 2 to 25/);
  assert.equal(called().length, 0);
  // a key that is not that of this Focus, and a web page
  const { port, key } = JSON.parse(fs.readFileSync(places, "utf8")), post = (headers) => fetch(`http://127.0.0.1:${port}/experts`, { method: "POST", headers, body: JSON.stringify({ action: "list" }) }).then((x) => x.status);
  assert.deepEqual([await post({ "X-Focus-Key": key }), await post({ "X-Focus-Key": key.replace(/./g, "0") }), await post({}), await post({ "X-Focus-Key": key, Origin: "http://evil.example" })], [200, 401, 401, 403]);
});

test("from outside: the one who asked goes away, the consultation goes on; stopped by it; the access turned off; Focus closed", async () => {
  does({ codex: { ms: 1500 } });
  const r = await cli(["ask", "tech-review", "--as", "A", "--minutes", "5"], "Which?"), no = Number(/#(\d+)/.exec(r.out)[1]);
  assert.deepEqual([r.code, (await cli(["answer", String(no), "--as", "A"])).code], [0, 4]);
  assert.match((await cli(["ask", "tech-review", "--as", "B"], "Me too")).out, /this one waits for its turn/);
  assert.equal((await cli(["stop", String(no + 1), "--as", "A"])).code, 1, "not its own");
  assert.equal((await cli(["stop", String(no + 1), "--as", "B"])).code, 0);
  assert.equal(outAsked(no + 1).why, "stopped by the one who asked");
  await until(() => outAsked(no).state === "done", "it goes on to its end");
  assert.match((await cli(["answer", String(no), "--as", "A"])).out, /answer of claude$/);
  assert.equal((await cli(["release", "tech-review", "--as", "A"])).code, 0);
  const old = JSON.parse(fs.readFileSync(places, "utf8"));
  outside.switchOutside(false);
  let off = await cli(["list"]);
  assert.deepEqual([off.code, /access for external AIs is off/.test(off.err)], [3, true]);
  assert.equal((await fetch(`http://127.0.0.1:${old.port}/experts`, { method: "POST", headers: { "X-Focus-Key": old.key }, body: "{}" })).status, 403);
  outside.switchOutside(true);
  assert.notEqual(JSON.parse(fs.readFileSync(places, "utf8")).key, old.key);
  // Focus quits in the middle: the next start says so
  does({ claude: { hang: "first" } });
  await cli(["ask", "tech-review", "--as", "C"], "And now?");
  await until(() => called().length === 3, "all three have begun");
  const pids = called().flatMap((c) => c.pids);
  main("tabs/closeTab").cleanup();
  await until(() => !pids.some(lives), "all are gone");
  off = await cli(["answer", "1", "--as", "A"]);
  assert.deepEqual([off.code, /Focus is not running/.test(off.err)], [3, true]);
  outside.startOutside();
  assert.match((await cli(["answer", String(no + 2), "--as", "C"])).err, /it came to nothing: interrupted/);
  outside.endOutside();
});

test("the rules of a Gemini with the experts in them are not cut", () => {
  const t = addTab("ex6", [["m1", "gemini", "Eve"], ["m2", "claude", "John"], ["m3", "codex", "Ann"]]);
  const rules = main("members/agentRules").rulesFor(t.members[0], true);
  assert.match(rules, /EXPERTS: /);
  assert.ok(Buffer.byteLength(rules) < 24_000);
});
