// Focus's own files of state: whole or not at all, with a last good copy.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { beforeEach, mock, test } = require("node:test");
const { addTab, main, tmp } = require("./setup");
const { keepCopy, readJson, writeSafe } = main("core/safeFile");

let dir, file, n = 0;
beforeEach(() => { dir = path.join(tmp, `s${++n}`); fs.mkdirSync(dir); file = path.join(dir, "state.json"); });
const broken = () => fs.readdirSync(dir).filter((f) => f.includes(".broken-"));

test("a write leaves the file alone, no temporary one beside it", () => {
  writeSafe(file, '{"a":1}');
  writeSafe(file, '{"a":2}');
  assert.deepEqual(readJson(file), { value: { a: 2 } });
  assert.deepEqual(fs.readdirSync(dir), ["state.json"]);
});

test("a write cut short leaves the former file whole", () => {
  writeSafe(file, '{"a":1}');
  fs.writeFileSync(`${file}.new`, '{"a":'); // what a killed process leaves
  assert.deepEqual(readJson(file), { value: { a: 1 } });
  writeSafe(file, '{"a":2}');
  assert.deepEqual(readJson(file), { value: { a: 2 } });
});

test("a broken file is kept aside, its last good copy answers", () => {
  writeSafe(file, '{"a":1}');
  keepCopy(file);
  fs.writeFileSync(file, '{"a":');
  assert.deepEqual(readJson(file), { value: { a: 1 }, copy: true });
  assert.equal(broken().length, 1);
  assert.equal(fs.readFileSync(path.join(dir, broken()[0]), "utf8"), '{"a":');
  readJson(file);
  assert.equal(broken().length, 1); // once in a run
});

test("a file of another shape does not count as good", () => {
  fs.writeFileSync(file, '{"b":1}');
  fs.writeFileSync(`${file}.bak`, '{"msgs":[]}');
  assert.deepEqual(readJson(file, (v) => Array.isArray(v?.msgs)), { value: { msgs: [] }, copy: true });
});

test("no file; a broken one without a copy; a byte order mark", () => {
  assert.deepEqual(readJson(file), { missing: true });
  fs.writeFileSync(file, "not json");
  assert.deepEqual(readJson(file), {});
  fs.writeFileSync(file, '\ufeff{"a":1}');
  assert.deepEqual(readJson(file), { value: { a: 1 } });
});

/** Runs with one function of fs failing for a file. */
function failing(name, bad, code, run) {
  const real = fs[name], m = mock.method(fs, name, (...a) => {
    if (a.includes(bad)) throw Object.assign(new Error(code), { code });
    return real.apply(fs, a);
  });
  try { return run(); } finally { m.mock.restore(); }
}

test("a held file is never written into: the finished write waits beside it and is what is read next", () => {
  writeSafe(file, '{"a":1}');
  failing("renameSync", file, "EBUSY", () => {
    assert.equal(writeSafe(file, '{"a":2}'), false);
    assert.equal(fs.readFileSync(file, "utf8"), '{"a":1}');
    assert.deepEqual(readJson(file), { value: { a: 2 }, copy: true });
  });
  assert.deepEqual(readJson(file), { value: { a: 2 } }); // it is let go: in its place now
  assert.deepEqual(fs.readdirSync(dir), ["state.json"]);
  fs.writeFileSync(`${file}.tmp`, '{"a":0}');
  fs.utimesSync(`${file}.tmp`, 1, 1);
  assert.deepEqual(readJson(file), { value: { a: 2 } }); // an older one does not count
});

test("a chat that could not be written is tried again, after a longer pause each time, and once more when its tab closes", () => {
  const { postToChat } = main("chat/chatMessages"), { saveTimers, tabState, tabStateFile } = main("chat/chatState");
  const tab = addTab("t1", []), chat = tabStateFile(tab.home), onDisk = () => JSON.parse(fs.readFileSync(chat, "utf8")).msgs.length;
  mock.timers.enable({ apis: ["setTimeout"] });
  try {
    tabState("t1").title = "a tab";
    postToChat("t1", "user", "one");
    mock.timers.tick(400);
    assert.equal(onDisk(), 1);
    postToChat("t1", "user", "two");
    failing("openSync", `${chat}.new`, "ENOSPC", () => { mock.timers.tick(400); mock.timers.tick(1000); });
    assert.equal(onDisk(), 1);
    assert.ok(saveTimers.has("t1"));
    mock.timers.tick(1999);
    assert.equal(onDisk(), 1);
    mock.timers.tick(1);
    assert.equal(onDisk(), 2);
    assert.ok(!saveTimers.has("t1"));
    postToChat("t1", "user", "three");
    failing("openSync", `${chat}.new`, "ENOSPC", () => mock.timers.tick(400));
    void main("tabs/closeTab").closeTab("t1", true);
    assert.equal(onDisk(), 3);
    assert.ok(!saveTimers.has("t1"));
  } finally { mock.timers.reset(); }
});

test("crash reports switched off while they are being sent: the rest stays", async () => {
  const { app, ipcMain } = require("electron"), sender = main("reports/problemReports"), set = {}, sent = [];
  const queue = path.join(app.getPath("userData"), "crash-reports.json");
  mock.method(ipcMain, "handle", (name, f) => { set[name] = f; });
  main("core/env").screenshotPath = "a test run"; // nothing but the switch is set up
  sender.reportUrl = () => "nowhere";
  sender.installId = () => "test";
  sender.postReport = async (_url, body) => { sent.push(JSON.parse(body).text); set["crash-reports-set"](null, false); return { ok: true, status: 200, id: "x" }; };
  fs.writeFileSync(queue, JSON.stringify({ queue: ["one", "two"].map((text) => ({ text, at: Date.now() })) }));
  main("reports/crashReports").initCrashReports({});
  set["crash-reports-set"](null, true);
  await new Promise((r) => setTimeout(r, 20));
  assert.deepEqual(sent, ["one"]);
  assert.deepEqual(JSON.parse(fs.readFileSync(queue, "utf8")).queue.map((q) => q.text), ["two"]);
});
