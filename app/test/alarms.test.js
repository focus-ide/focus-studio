// A tab's alarms: when they ring, what they do, what happens to one that was missed.
const assert = require("node:assert/strict");
const { afterEach, beforeEach, mock, test } = require("node:test");
const { addTab, main } = require("./setup");
const { ipcMain } = require("electron");
const { alarmByAi, alarmsOpened, alarmsWithout, registerAlarmsIpc } = main("chat/alarms");
const { messageLine } = main("chat/chatAddressing");
const { tabState, tabStates } = main("chat/chatState");
const { pauseMember } = main("chat/chatReading");
const { freeName } = main("members/memberNames");
const { NAMES } = main("members/names");
const { tabs } = main("tabs/tabs");

const calls = {};
ipcMain.handle = (name, fn) => { calls[name] = (...a) => fn({}, ...a); };
registerAlarmsIpc();

const MIN = 60_000;
let start = Date.now() + 86400_000, n = 0, tab, john, mary, typed;
const state = () => tabState(tab.id);
const texts = (from) => state().msgs.filter((m) => m.from === from).map((m) => m.text);
/** The person's alarm as the window makes it: a new one, its fields, switched on. */
function alarm(secs, fields = {}) {
  const id = calls["alarm-new"](tab.id);
  calls["alarm-set"](tab.id, id, { secs, ...fields });
  calls["alarm-run"](tab.id, id, true);
  return state().alarms.find((a) => a.id === id);
}

beforeEach(() => {
  start += 86400_000;
  mock.timers.enable({ apis: ["setTimeout", "setInterval", "Date"], now: start });
  tab = addTab(`t${++n}`, [["m1", "claude", "John"], ["m2", "codex", "Mary"]]);
  [john, mary] = tab.members;
  typed = [];
  Object.assign(john, { pty: { pid: 0, write: (s) => typed.push(s), kill() {} }, up: true, started: Date.now() });
});
afterEach(() => { tabs.clear(); tabStates.clear(); mock.timers.reset(); });

test("a message: those on pause are connected, the text comes as the user's own, the alarm stays switched off", () => {
  pauseMember(tab.id, "m1", true);
  const a = alarm(600, { text: "Good morning" });
  mock.timers.tick(9 * MIN);
  assert.deepEqual(texts("user"), []);
  mock.timers.tick(MIN);
  assert.equal(state().paused.m1, undefined);
  assert.deepEqual(texts("user"), ["Good morning"]);
  const m = state().msgs.at(-1);
  assert.equal(m.alarm, a.id);
  assert.match(messageLine(tab.id, m, state(), "m1"), /^#\d+ the user \(by an alarm the user set earlier\): Good morning$/);
  assert.deepEqual([a.at, a.secs, state().alarms.length], [undefined, 600, 1]);
});

test("a message that names one AI wakes only that one", () => {
  pauseMember(tab.id, "m1", true);
  pauseMember(tab.id, "m2", true);
  alarm(60, { text: "John, look at the page" });
  mock.timers.tick(MIN);
  assert.deepEqual(state().paused, { m2: true });
});

test("the autopause's pause is not lifted; the user's own under it goes when the limits renew", () => {
  pauseMember(tab.id, "m1", true);
  state().autoHold = { m1: { kind: "five", pct: 90, until: Date.now() / 1000 + 3600 } };
  alarm(60);
  mock.timers.tick(MIN);
  assert.equal(state().paused.m1, true);
  assert.equal(state().autoHold.m1.paused, true);
});

test("a pause: a warning 2 minutes before to those at work, then a stop, and every program is off until it is lifted", () => {
  john.state = "busy";
  alarm(600, { act: "pause" });
  mock.timers.tick(8 * MIN);
  assert.equal(typed.filter((s) => s.includes("[Focus alarm]")).length, 1);
  assert.equal(state().paused?.m1, undefined);
  mock.timers.tick(2 * MIN);
  assert.deepEqual(state().paused, { m1: true, m2: true });
  assert.ok(typed.includes("\x1b"));
  assert.match(state().aside.m1, /the user's alarm stopped your turn and switched your program off/);
  assert.equal(state().aside.m2, undefined); // it did not run
  assert.match(texts("focus").at(-1), /^Paused by the alarm, programs switched off: Claude John, .*Mary\.$/);
  assert.deepEqual(state().off, { m2: true });
  mock.timers.tick(9000); // the turn does not end by its stop
  assert.deepEqual([state().off, state().alarmOff], [{ m1: true, m2: true }, { m1: true, m2: true }]);
  pauseMember(tab.id, "m1", false);
  assert.deepEqual([state().off, state().alarmOff], [{ m2: true }, { m2: true }]);
});

test("a pause at an open question closes it at once; an AI the person switched off stays off when it is lifted", () => {
  Object.assign(john, { state: "wait" });
  state().off = { m2: true };
  alarm(60, { act: "pause" });
  mock.timers.tick(MIN);
  assert.deepEqual([state().off, state().alarmOff], [{ m1: true, m2: true }, { m1: true }]);
  pauseMember(tab.id, "m1", false);
  pauseMember(tab.id, "m2", false);
  assert.deepEqual(state().off, { m2: true });
});

test("a pause over an autopause: renewed limits do not start the program; an alarm that wakes leaves that to them", () => {
  Object.assign(state(), { paused: { m1: true }, off: { m1: true }, autoHold: { m1: { kind: "five", pct: 99, until: Date.now() / 1000 + 3600, paused: true, off: true } } });
  alarm(60, { act: "pause", who: ["m1"] });
  mock.timers.tick(MIN);
  assert.deepEqual([state().autoHold.m1.paused, state().autoHold.m1.off, state().alarmOff], [undefined, undefined, { m1: true }]);
  alarm(60);
  mock.timers.tick(MIN);
  assert.deepEqual([state().autoHold.m1.paused, state().autoHold.m1.off, state().alarmOff, state().off], [true, true, {}, { m1: true }]);
});

test("a pause for one AI leaves the others; that AI gone, the alarm stops", () => {
  const a = alarm(60, { act: "pause", who: ["m2", "nobody"] });
  assert.deepEqual(a.who, ["m2"]);
  alarmsWithout(tab.id, "m2");
  assert.deepEqual([a.at, a.who], [undefined, []]);
  calls["alarm-set"](tab.id, a.id, { who: ["m1"] });
  calls["alarm-run"](tab.id, a.id, true);
  mock.timers.tick(MIN);
  assert.deepEqual(state().paused, { m1: true });
});

test("an AI gone from a message to it leaves the message running; one with a removed subscription is not added", () => {
  const say = alarm(600, { text: "hello", who: ["m2"] });
  alarmsWithout(tab.id, "m2");
  assert.ok(say.at);
  alarm(60, { act: "add", ai: { kind: "claude", sub: "gone" } });
  state().alarms.at(-1).ai = { kind: "claude", sub: "gone" };
  mock.timers.tick(MIN);
  assert.equal(tab.members.length, 2);
  assert.match(texts("focus").at(-1), /subscription/i);
});

test("an AI is added under the name kept for it, the alarm takes another one, in its text too", () => {
  const a = alarm(60, { act: "add", ai: { kind: "codex" } }), name = a.name;
  assert.ok(name && !freeNames(50).includes(name));
  const ru = NAMES[name].split("|")[0];
  calls["alarm-set"](tab.id, a.id, { text: `${name}, begin. ${ru} is you` });
  mock.timers.tick(MIN);
  const born = tab.members.at(-1);
  assert.deepEqual([born.kind, born.name], ["codex", name]);
  assert.deepEqual(texts("user"), [`${name}, begin. ${ru} is you`]);
  assert.notEqual(a.name, name);
  assert.equal(a.text, `${a.name}, begin. ${NAMES[a.name].split("|")[0]} is you`);
});
const freeNames = (count) => Array.from({ length: count }, () => freeName([]));

test("another time stops a running one; its text does not", () => {
  const a = alarm(60);
  calls["alarm-set"](tab.id, a.id, { text: "hello" });
  assert.ok(a.at);
  calls["alarm-set"](tab.id, a.id, { secs: 120 });
  assert.equal(a.at, undefined);
});

test("missed: a little late it rings, later the chat asks; a pause of a closed tab just goes off", () => {
  const late = alarm(60, { text: "late" }), pause = alarm(60, { act: "pause" }), soon = alarm(9 * 60, { text: "soon" });
  tab.starting = true; // as a tab that is not up yet
  mock.timers.tick(10 * MIN);
  tab.starting = false;
  alarmsOpened(tab);
  assert.deepEqual(texts("user"), ["soon"]);
  assert.deepEqual([late.missed.why, late.at, soon.missed, pause.missed, pause.at], ["tab", undefined, undefined, undefined, undefined]);
  assert.equal(state().paused?.m1, undefined);
  calls["alarm-missed"](tab.id, late.id, true);
  assert.deepEqual(texts("user"), ["soon", "late"]);
  assert.equal(late.missed, undefined);
});

test("the computer slept: a message is missed, a pause rings at once", () => {
  const a = alarm(60, { text: "wake up" });
  alarm(60, { act: "pause", warn: false });
  mock.timers.setTime(Date.now() + 60 * MIN);
  mock.timers.tick(MIN);
  assert.equal(a.missed.why, "asleep");
  assert.deepEqual(state().paused, { m1: true, m2: true });
});

test("an AI's own: set, listed, rung to it alone and gone", () => {
  assert.match(alarmByAi(tab.id, "m2", { minutes: 0.2, text: "x" }), /^Not set/);
  assert.match(alarmByAi(tab.id, "m2", { minutes: 5 }), /^Not set/);
  assert.match(alarmByAi(tab.id, "m2", { minutes: 5, text: "Is the build\nready?" }), /^Alarm a\w+ rings at /);
  const a = state().alarms[0];
  assert.deepEqual([a.by, a.act, a.text], ["m2", "say", "Is the build ready?"]);
  assert.match(alarmByAi(tab.id, "m2", {}), new RegExp(`^Your alarms: ${a.id} at `));
  assert.equal(alarmByAi(tab.id, "m1", {}), "You have no alarms.");
  assert.match(alarmByAi(tab.id, "m1", { cancel: a.id }), /^You have no alarm/);
  assert.deepEqual([state().msgs[0].quiet, state().msgs[0].alarm], [true, a.id]);
  mock.timers.tick(5 * MIN);
  const m = state().msgs.at(-1);
  assert.deepEqual([m.from, m.to, state().alarms.length], ["focus", ["m2"], 0]);
  assert.match(m.text, /Is the build ready\?$/);
});

test("an AI has five at most; one the user takes off it hears of", () => {
  for (let i = 0; i < 5; i++) alarmByAi(tab.id, "m1", { minutes: 5 + i, text: `look ${i}` });
  assert.match(alarmByAi(tab.id, "m1", { minutes: 30, text: "one more" }), /^Not set: you have 5/);
  calls["alarm-del"](tab.id, state().alarms[0].id);
  assert.equal(state().alarms.length, 4);
  assert.match(state().aside.m1, /took off your alarm "look 0"/);
});

test("an alarm whose changes were taken back rings at its old moment; one that has passed leaves it off", () => {
  const a = alarm(600, { text: "Tea" }), at = a.at;
  mock.timers.tick(MIN);
  calls["alarm-set"](tab.id, a.id, { secs: 900 });
  assert.equal(a.at, undefined);
  calls["alarm-set"](tab.id, a.id, { secs: 600 });
  calls["alarm-run"](tab.id, a.id, at);
  assert.deepEqual([a.at, a.secs], [at, 600]);
  mock.timers.tick(9 * MIN);
  assert.deepEqual(texts("user"), ["Tea"]);
  calls["alarm-run"](tab.id, a.id, at);
  assert.equal(a.at, undefined);
});
