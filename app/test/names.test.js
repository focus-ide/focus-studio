// The names given to AIs.
const assert = require("node:assert/strict");
const { test } = require("node:test");
const { addTab, main } = require("./setup");
const { NAMES, nameParts, pickName, spellings } = main("members/names");
const { freeName, nameMembers } = main("members/memberNames");
const { addressed } = main("chat/chatAddressing");
const { tabs } = main("tabs/tabs");

const all = Object.keys(NAMES);

test("nobody in a tab gets a name twice, not even when the names run out", () => {
  const here = [];
  for (let i = 0; i < all.length + 5; i++) here.push(pickName(here, []));
  assert.equal(new Set(here).size, here.length);
  assert.deepEqual([...here.slice(0, all.length)].sort(), [...all].sort());
  assert.match(here.at(-1), /^\w+ 2$/);
});

test("a name of another tab is given only when nothing else is left", () => {
  const free = all[7], near = all.filter((n) => n !== free);
  assert.equal(pickName([], near), free);
  assert.ok(near.includes(pickName([free], near)));
});

test("the first letter is new to the tab while there is one", () => {
  for (let i = 0; i < 50; i++) assert.notEqual(pickName(["John", "Mary"], [])[0], "J");
});

test("no name reads as another one, in English or in Russian with its endings", () => {
  addTab("all", all.map((n) => [n, "claude", n]));
  for (const name of all) {
    for (const word of [name, ...NAMES[name].split("|")]) {
      const stem = word.slice(0, -1), last = word.at(-1);
      const forms = /[а-яё]/i.test(word)
        ? [word, ...(/[ая]/.test(last) ? ["ы", "и", "е", "у", "ю", "ой", "ей"].map((e) => stem + e) : ["а", "у", "ом", "ем", "е"].map((e) => word + e))]
        : [word];
      for (const form of forms) assert.deepEqual(addressed("all", "user", `… ${form} …`), [name], `"${form}" is ${name}`);
    }
  }
  tabs.clear();
});

test("a name given no more is still heard in the tab that has it", () => {
  assert.ok(!all.includes("Malcolm"));
  addTab("old", [["m1", "claude", "Malcolm"], ["m2", "codex", "John"]]);
  for (const word of ["Malcolm", ...spellings("Malcolm")]) assert.deepEqual(addressed("old", "user", `${word}, …`), ["m1"]);
  tabs.clear();
});

test("a new name is not one of those given last", () => {
  const given = Array.from({ length: 40 }, () => freeName([]));
  assert.equal(new Set(given).size, given.length);
});

test("members without a name get one, a Russian name of an earlier version its English spelling", () => {
  const list = [{ id: "m1", kind: "claude", name: "Джон", tint: 0 }, { id: "m2", kind: "codex", name: "", tint: 0 }];
  nameMembers(list);
  assert.equal(list[0].name, "John");
  assert.ok(all.includes(list[1].name) && list[1].name !== "John");
  assert.deepEqual(nameParts("John 2"), ["John", " 2"]);
});
