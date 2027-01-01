// Rules of the Workflow frame that are no drawing: to which runs a word still goes, what stands together in the case, who is heard in the result and what counts as done there.
const assert = require("node:assert/strict");
const { test } = require("node:test");

test("a word that reached some of the runs goes to the others alone, and to all as soon as anything of it is another", async () => {
  const { stillTo } = await import("../out/window/flow/flowTell.js"), had = { what: "a", runs: [1, 2] };
  assert.deepEqual([stillTo([1, 2, 3], "a", had), stillTo([1, 2], "a", had), stillTo([1, 2], "b", had), stillTo([1], "a")], [[3], [], [1, 2], [1]]);
});

test("checks by programs stand in one entry of the case only when they are of the same thing", async () => {
  const { entriesOf } = await import("../out/window/flow/flowCase.js"), check = (key, thing) => ({ key, kind: "review", at: 1, who: ["code"], ...(thing ? { part: { call: 7, key: thing } } : {}) });
  const all = entriesOf([check("1"), check("2"), check("3", "cup"), check("4", "cup"), check("5", "jug"), { key: "6", kind: "word", at: 1, who: [] }, check("7", "jug")]);
  assert.deepEqual(all.map((g) => g.map((e) => e.key).join("")), ["12", "34", "5", "6", "7"]);
});

test("each of several experts is heard with their last words; a call that was called off is no step of the way", async () => {
  const { lastWords, outcomeOf } = await import("../out/window/flow/flowOutcome.js"), sq = (id, more) => ({ id, who: "expert", what: id, shows: [], ...more }), given = (no, from, parcel) => ({ no, from, parcel, text: parcel, files: [], round: 1, at: no });
  const back = (from) => ({ id: from, from, to: "makes", parcel: "Faults", back: true }), s = { block: "x", input: "Task", ais: [], parcels: ["Task", "Work", "Faults", "Ok"].map((name) => ({ name, content: { text: true } })), squares: [sq("makes", { who: "Ann" }), sq("law", { expert: "law" }), sq("tax", { expert: "tax" }), sq("law again", { expert: "law" }), sq("accepts", { who: "" })], arrows: [back("law"), back("tax"), back("law again")] };
  const r = { no: 1, state: "done", at: 0, endAt: 9, boxes: {}, counts: {}, givens: [given(1, "start", "Task"), given(2, "makes", "Work"), given(3, "law", "Faults"), given(4, "tax", "Faults"), given(5, "law again", "Faults"), given(6, "makes", "Work")], calls: [{ id: 1, square: "makes", n: 1, came: [], shows: [], state: "done", at: 1 }, { id: 2, square: "accepts", n: 1, came: [], shows: [], state: "done", off: true, at: 1 }] };
  assert.deepEqual(lastWords(s, r).map((x) => x.q.id), ["law again", "tax"]);
  assert.deepEqual(outcomeOf(s, r).steps, []);
  assert.deepEqual(outcomeOf(s, { ...r, calls: r.calls.map(({ off: _, ...c }) => c) }).steps.map((x) => x.name), ["accepts"]);
});
