// Whom a chat message is addressed to, and when it counts as read.
const assert = require("node:assert/strict");
const { mock, test } = require("node:test");
const { addTab, main } = require("./setup");
const { addressed, wakes } = main("chat/chatAddressing");

addTab("t1", [["m1", "claude", "John"], ["m2", "codex", "Mary"], ["m3", "claude", "Kate"]]);
const to = (text, from = "user") => addressed("t1", from, text);

test("a name anywhere in the message, in any case", () => {
  assert.deepEqual(to("John, look at this"), ["m1"]);
  assert.deepEqual(to("this one is for JOHN"), ["m1"]);
  assert.deepEqual(to("@Mary please check"), ["m2"]);
  assert.deepEqual(to("Mary and John: split it"), ["m1", "m2"]);
});

test("the Russian spellings of a name, with their endings", () => {
  assert.deepEqual(to("Джон, глянь"), ["m1"]);
  assert.deepEqual(to("спроси у Джона"), ["m1"]);
  assert.deepEqual(to("отдай это Джону"), ["m1"]);
  assert.deepEqual(to("сделайте вместе с джоном"), ["m1"]);
  assert.deepEqual(to("Мери, проверь"), ["m2"]);
  assert.deepEqual(to("Кейт, а ты?"), ["m3"]);
});

test("two of one name: the numbered one is not the other", () => {
  addTab("t2", [["n1", "claude", "John"], ["n2", "claude", "John 2"]]);
  const two = (text) => addressed("t2", "user", text);
  assert.deepEqual(two("John 2, look at this"), ["n2"]);
  assert.deepEqual(two("John, look at this"), ["n1"]);
  assert.deepEqual(two("John 2 and John: split it"), ["n1", "n2"]);
});

test("a name inside another word is no name", () => {
  assert.equal(to("Johnson wrote it"), undefined);
  assert.equal(to("open Johnny.cs"), undefined);
  assert.equal(to("Джонатан не придёт"), undefined);
});

test("a family's word at the start speaks to all of that family", () => {
  assert.deepEqual(to("Claude, go on"), ["m1", "m3"]);
  assert.deepEqual(to("GPT, go on"), ["m2"]);
  assert.deepEqual(to("Клод, продолжай"), ["m1", "m3"]);
  assert.deepEqual(to("Claude and GPT, go on").sort(), ["m1", "m2", "m3"]);
  assert.deepEqual(to("Клод и ЖПТ, продолжайте").sort(), ["m1", "m2", "m3"]);
  assert.equal(to("what does Claude think of it?"), undefined);
});

test("a name is stronger than the family's word", () => assert.deepEqual(to("Claude Kate, go on"), ["m3"]));

test("nobody named: undefined, everyone is spoken to", () => {
  assert.equal(to("look at this"), undefined);
  assert.equal(to(""), undefined);
});

test("an AI does not address itself", () => {
  assert.deepEqual(to("John here. Mary, your turn", "m1"), ["m2"]);
  assert.equal(to("John is done", "m1"), undefined);
});

test("whom a message wakes", () => {
  const m = { n: 1, from: "m3", text: "", at: 0 };
  assert.equal(wakes(m, "m1"), true);
  assert.equal(wakes({ ...m, to: ["m2"] }, "m1"), false);
  assert.equal(wakes({ ...m, to: ["m2"] }, "m2"), true);
  assert.equal(wakes({ ...m, quiet: true }, "m1"), false);
});

test("the user's word comes to everyone, a name in it or not; an AI's to those it names", () => {
  const { postToChat } = main("chat/chatMessages"), { chatDue } = main("chat/chatReading"), { tabs } = main("tabs/tabs");
  const { chatNews } = main("chat/chatDelivery");
  addTab("t3", [["m1", "claude", "John"], ["m2", "codex", "Mary"], ["m3", "gemini", "Ernest"]]);
  const due = () => tabs.get("t3").members.filter(chatDue).map((m) => m.id);
  const [john, , ernest] = tabs.get("t3").members;
  postToChat("t3", "user", "Пока ждём Эрнеста, гайз, нужен ещё один вариант");
  assert.deepEqual(due(), ["m1", "m2", "m3"]);
  assert.match(chatNews("t3", "m1"), /#1 [^(]*: Пока ждём/); // no "(to Ernest)": the name is only a mention
  chatNews("t3", "m3");
  assert.equal(john.heard, undefined, "no answer is asked of the one it does not name");
  assert.equal(ernest.heard.n, 1);
  chatNews("t3", "m2");
  assert.deepEqual(due(), []);
  postToChat("t3", "m1", "Mary, check it");
  assert.deepEqual(due(), ["m2"]);
});

test("the first words of a new tab are news to its AIs, whatever is saved before them", () => {
  const { postToChat } = main("chat/chatMessages"), { newsFor } = main("chat/chatReading"), { dropTabState, tabState } = main("chat/chatState");
  addTab("first", [["m1", "claude", "John"]]);
  assert.deepEqual(tabState("first").read, {});
  postToChat("first", "user", "hello");
  dropTabState("first"); // written, and read anew
  assert.deepEqual(newsFor("first", "m1").map((x) => x.n), [1]);
});

test("what the person wrote while no AI was in the tab goes to the first that comes, not to the next", () => {
  const { postToChat } = main("chat/chatMessages"), { chatDue, newsFor } = main("chat/chatReading");
  const { memberAdd, memberRemove } = main("members/memberLifecycle");
  const tab = addTab("nobody", []), last = () => tab.members.at(-1), news = () => newsFor("nobody", last().id).filter((x) => x.from === "user").map((x) => x.n);
  postToChat("nobody", "focus", "A new workflow", { quiet: true });
  postToChat("nobody", "user", "one draws, the other checks");
  memberAdd("nobody", { kind: "claude" });
  assert.deepEqual([news(), chatDue(last())], [[2], true]);
  memberAdd("nobody", { kind: "codex" });
  assert.deepEqual([news(), chatDue(last())], [[], false]);
  for (const m of [...tab.members]) memberRemove("nobody", m.id);
  memberAdd("nobody", { kind: "gemini" });
  assert.deepEqual(news(), [], "the one that came second had it behind it");
});

test("a message is read once its Enter went to the terminal it was typed into; else it goes to the next one, once", () => {
  const { postToChat } = main("chat/chatMessages"), { newsFor } = main("chat/chatReading"), { chatNews } = main("chat/chatDelivery");
  const { flush, memberSend } = main("members/terminalInput"), { tabState } = main("chat/chatState");
  mock.timers.enable({ apis: ["setTimeout", "Date"], now: Date.UTC(2030, 0, 1) });
  const wait = () => { for (let i = 0; i < 100; i++) mock.timers.tick(100); };
  try {
    for (const kind of ["claude", "codex"]) {
      const id = `d-${kind}`, m = addTab(id, [["m1", kind, "John"]]).members[0], typed = { old: [], new: [] };
      const terminal = (name) => ({ pid: 0, write: (s) => typed[name].push(s), kill() {} });
      const unread = () => newsFor(id, "m1").map((x) => x.n), pasted = (name, text) => typed[name].filter((s) => s.includes(text)).length;
      Object.assign(tabState(id), { title: "a tab", missed: { m1: [7, 9] } });
      Object.assign(m, { pty: terminal("old"), up: true });
      postToChat(id, "user", "hello");
      flush(m);
      assert.equal(chatNews(id, "m1"), ""); // on its way: a tool's answer does not bring it too
      m.pty = terminal("new");
      mock.timers.tick(150);
      assert.deepEqual([pasted("old", "hello"), typed.old.includes("\r"), unread(), tabState(id).read?.m1 ?? 0], [1, false, [1], 0], kind);
      wait();
      assert.deepEqual([pasted("new", "hello"), pasted("new", "#7-#9"), typed.new.filter((s) => s === "\r").length, unread(), tabState(id).read.m1], [1, 1, 1, [], 1], kind);
      memberSend(m, "a line");
      m.pty = terminal("old");
      wait();
      assert.deepEqual([pasted("new", "a line"), pasted("old", "a line"), m.inbox], [1, 1, []], kind);
    }
  } finally { mock.timers.reset(); }
});
