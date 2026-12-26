// What the autopause decides near the end of an account's limits.
const assert = require("node:assert/strict");
const { afterEach, beforeEach, mock, test } = require("node:test");
const { addTab, main, started } = require("./setup");
const { autoCheck, autoCheckAll, pauseLines } = main("members/autopause");
const { takeLimits, takeLineLimits } = main("members/limits");
const { tabState, tabStates } = main("chat/chatState");
const { pauseMember } = main("chat/chatReading");
const { saveSettings } = main("core/settings");
const { tabs } = main("tabs/tabs");

const HOUR = 3600;
let start = Date.UTC(2030, 0, 1), n = 0, tab, john, typed;
const now = () => Date.now() / 1000;
/** The account's 5-hour window at a percent, renewing at a moment. */
const five = (pct, resets) => takeLimits({ kind: "claude" }, { pct, resets }, undefined);
const state = () => tabState(tab.id);

beforeEach(() => {
  start += 24 * HOUR * 1000; // each test in a window of its own
  mock.timers.enable({ apis: ["setTimeout", "setInterval", "Date"], now: start });
  tab = addTab(`t${++n}`, [["m1", "claude", "John"], ["m2", "codex", "Mary"]]);
  john = tab.members[0];
  typed = [];
  Object.assign(john, { pty: { pid: 0, write: (s) => typed.push(s), kill() {} }, up: true, started: Date.now() });
});
afterEach(() => { tabs.clear(); tabStates.clear(); mock.timers.reset(); });

test("under the line nothing happens", () => {
  five(84, now() + HOUR);
  assert.equal(state().autoHold?.m1, undefined);
  assert.equal(state().paused?.m1, undefined);
});

test("soft: a free AI is paused, the chat hears of it once, nothing is typed", () => {
  five(86, now() + HOUR);
  const h = state().autoHold.m1;
  assert.deepEqual({ kind: h.kind, pct: h.pct, paused: h.paused, stopped: h.stopped }, { kind: "five", pct: 86, paused: true, stopped: undefined });
  assert.equal(state().paused.m1, true);
  assert.equal(state().paused.m2, undefined); // another account
  five(88, now() + HOUR);
  assert.deepEqual(state().msgs.map((m) => m.from), ["focus"]);
  assert.match(state().msgs[0].text, /^Paused until .*Claude John/);
  assert.deepEqual(typed, []);
});

test("soft: a working AI is told once to finish its step", () => {
  john.state = "busy";
  five(86, now() + HOUR);
  autoCheck(john);
  assert.equal(typed.filter((s) => s.includes("[Focus autopause]")).length, 1);
  assert.equal(state().autoHold.m1.noted, true);
  assert.ok(!typed.includes("\x1b"));
});

test("hard: its turn is stopped", () => {
  john.state = "busy";
  five(96, now() + HOUR);
  assert.deepEqual(typed, ["\x1b"]);
  assert.equal(state().autoHold.m1.stopped, true);
});

test("off: one that works on after a stop is switched off until the limit renews", () => {
  john.state = "busy";
  const until = now() + HOUR;
  five(99, until);
  assert.equal(state().autoHold.m1.stopped, true);
  assert.equal(state().off?.m1, undefined);
  mock.timers.tick(9000); // the look after the stop: it works on
  assert.equal(state().off.m1, true);
  assert.equal(state().autoHold.m1.off, true);
  if (process.platform === "win32") assert.ok(started.some((s) => s[0] === "taskkill"));
  mock.timers.tick((until - now() + 21) * 1000);
  assert.equal(autoCheck(john), "back");
  assert.equal(state().off.m1, undefined);
  tabs.clear(); // before it is started again
});

test("renewal: a moment after the reset the AI is back and told to go on", () => {
  const until = now() + HOUR;
  five(86, until);
  mock.timers.tick(HOUR * 1000 + 5000);
  assert.equal(autoCheck(john), undefined);
  assert.equal(state().paused.m1, true);
  mock.timers.tick(20_000);
  assert.equal(autoCheck(john), "back");
  assert.equal(state().paused.m1, undefined);
  assert.equal(state().autoHold.m1, undefined);
  assert.match(state().autoBack.m1, /usage limits renewed/);
});

test("Resume by the person: that window is left alone, though its renewal moment wanders by seconds", () => {
  const until = now() + HOUR;
  five(86, until);
  pauseMember(tab.id, "m1", false);
  assert.equal(state().paused.m1, undefined);
  assert.equal(state().autoHold.m1, undefined);
  for (const [pct, off] of [[87, 4], [92, -7], [96, 30]]) five(pct, until + off);
  autoCheckAll();
  assert.equal(state().autoHold.m1, undefined);
  mock.timers.tick(HOUR * 1000 + 180_000);
  five(90, until + 5 * HOUR); // the next window is watched again
  assert.equal(state().autoHold.m1.pct, 90);
  assert.equal(state().paused.m1, true);
});

test("a pause of the person's own stays when the autopause is over", () => {
  pauseMember(tab.id, "m1", true);
  const until = now() + HOUR;
  five(86, until);
  assert.equal(state().autoHold.m1.paused, undefined);
  mock.timers.tick(HOUR * 1000 + 30_000);
  autoCheck(john);
  assert.equal(state().autoHold.m1, undefined);
  assert.equal(state().paused.m1, true);
});

test("the person resets a used up limit before its time: the smaller number is taken, the pause goes, Resume is forgotten", () => {
  const until = now() + HOUR, line = (m, pct) => { mock.timers.tick(30_000); takeLineLimits(m, { pct, resets: until }, undefined); };
  const ann = { ...john, id: "m3" }, pct = () => main("members/limits").limits.claude.five.pct;
  line(ann, 70); line(john, 90);
  assert.equal(state().paused.m1, true);
  line(ann, 70); // an idle one says its old number again
  assert.equal(pct(), 90);
  line(john, 88); // out of order: not a reset
  assert.equal(pct(), 90);
  line(john, 2);
  assert.equal(pct(), 2);
  assert.equal(state().autoHold.m1, undefined);
  assert.equal(state().paused.m1, undefined);
  assert.match(state().autoBack.m1, /usage limits renewed/);
  line(ann, 70);
  assert.equal(pct(), 2);
  line(john, 90);
  pauseMember(tab.id, "m1", false); // the person's Resume
  line(ann, 71); line(ann, 3); // another AI of the account hears of the next reset
  assert.equal(pct(), 3);
  line(john, 91);
  assert.equal(state().paused.m1, true);
});

test("ChatGPT's record read from its start: numbers of before a reset do not come back", () => {
  const until = now() + HOUR, at = Date.now(), say = (pct, ms) => takeLimits({ kind: "codex" }, { pct, resets: until }, undefined, at + ms, at + ms);
  say(80, -5000); say(2, -3000);
  for (const [pct, ms] of [[60, -9000], [80, -5000], [2, -3000]]) say(pct, ms);
  assert.equal(main("members/limits").limits.codex.five.pct, 2);
});

/** The person sets the lines of the 5-hour limit; the test over, they are the usual ones again. */
function withLine(line, fn) {
  saveSettings({ pauses: { ...pauseLines(), five: line } });
  try { autoCheckAll(undefined, true); fn(); } finally { saveSettings({ pauses: undefined, autoPause: undefined }); }
}

test("turned off in the settings: its pauses go, the other limit is still watched", () => {
  five(86, now() + HOUR);
  withLine({ on: false, at: [85, 95, 99] }, () => {
    assert.equal(state().paused.m1, undefined);
    assert.equal(state().autoHold.m1, undefined);
    takeLimits({ kind: "claude" }, undefined, { pct: 96, resets: now() + 5 * HOUR });
    assert.equal(state().autoHold.m1.kind, "week");
  });
});

test("turned off before each limit had a setting of its own: both are off", () => {
  saveSettings({ autoPause: false });
  try { assert.deepEqual([pauseLines().five.on, pauseLines().week.on], [false, false]); } finally { saveSettings({ autoPause: undefined }); }
});

test("the lines moved up: a pause under them goes, and comes again at the new one", () => {
  const until = now() + HOUR;
  five(86, until);
  withLine({ on: true, at: [90, 95, 99] }, () => {
    assert.equal(state().paused.m1, undefined);
    five(89, until);
    assert.equal(state().autoHold.m1, undefined);
    five(90, until);
    assert.equal(state().paused.m1, true);
  });
});

test("the lines moved up after Resume: the window is watched again", () => {
  const until = now() + HOUR;
  five(86, until);
  pauseMember(tab.id, "m1", false);
  withLine({ on: true, at: [90, 95, 99] }, () => {
    five(91, until);
    assert.equal(state().paused.m1, true);
  });
});

test("the lines go down to 20 %, not lower", () => {
  withLine({ on: true, at: [20, 50, 99] }, () => assert.deepEqual(pauseLines().five.at, [20, 50, 99]));
  withLine({ on: true, at: [19, 50, 99] }, () => assert.deepEqual(pauseLines().five.at, [85, 95, 99]));
});

test("lines out of order in the settings' file: the usual ones", () => {
  withLine({ on: true, at: [97, 95, 99] }, () => assert.deepEqual(pauseLines().five.at, [85, 95, 99]));
});
