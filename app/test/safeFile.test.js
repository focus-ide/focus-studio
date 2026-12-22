// Focus's own files of state: whole or not at all, with a last good copy.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { beforeEach, test } = require("node:test");
const { main, tmp } = require("./setup");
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
  fs.writeFileSync(`${file}.tmp`, '{"a":'); // what a killed process leaves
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
