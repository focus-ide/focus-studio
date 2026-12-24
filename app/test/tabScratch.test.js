// The tab's folder for temporary things: what goes from it and when.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { test } = require("node:test");
const { main, tmp } = require("./setup");
const { sweepScratch } = main("tabs/tabScratch");

const DAY = 24 * 3600_000, dir = path.join(tmp, "tab"), at = (rel) => path.join(dir, rel);
const put = (rel, days = 0) => {
  fs.mkdirSync(path.dirname(at(rel)), { recursive: true });
  fs.writeFileSync(at(rel), "x");
  if (days) fs.utimesSync(at(rel), new Date(Date.now() - days * DAY), new Date(Date.now() - days * DAY));
};

test("what nobody touched for a week goes, the rest and everything outside .tmp stays", async () => {
  fs.mkdirSync(at(".duo"), { recursive: true });
  put("work/old.txt", 100);
  put(".tmp/shots/1.png");
  put(".tmp/repo/.git/HEAD");
  put(".tmp/repo/code.txt");
  const now = Date.now();
  assert.deepEqual(await sweepScratch(dir, now), { files: 0, bytes: 0 });
  assert.equal((await sweepScratch(dir, now + 6 * DAY)).files, 0);

  put("moved/1.png", 100);
  fs.renameSync(at("moved"), at(".tmp/moved")); // old files, but they have only just come here
  assert.equal((await sweepScratch(dir, now + 8 * DAY)).files, 1);
  assert.deepEqual(fs.readdirSync(at(".tmp")).sort(), ["moved", "repo"]);

  assert.equal((await sweepScratch(dir, now + 16 * DAY)).files, 1);
  assert.deepEqual(fs.readdirSync(at(".tmp")), ["repo"]);
  assert.equal(fs.existsSync(at(".tmp/repo/code.txt")), true);
  assert.equal(fs.existsSync(at("work/old.txt")), true);
});
