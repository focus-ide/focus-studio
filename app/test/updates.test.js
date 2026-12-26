// Which version is offered when there are two places of updates (the releases and the trial builds), and how a downloaded one
// waits and is shown.
const assert = require("node:assert/strict");
const { createHash } = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const { test } = require("node:test");
const { main, tmp } = require("./setup");
const { newer } = main("core/versionOrder");
const { trialPlace } = main("core/updater");
const { UpdatePlaces } = main("core/updatePlaces");
const { bmp, cardLines } = main("core/updateCard");
const W = main("core/waitingUpdate");

const yml = (version) => `version: ${version}\nfiles:\n  - url: Focus-Setup-${version}.exe\n    sha512: x\n    size: 1\npath: Focus-Setup-${version}.exe\nsha512: x\n`;

/** The places with these versions in them (undefined: no answer), asked by the version that runs. */
function places(current, usual, trial, withTrial = true) {
  const asked = [], files = { "usual.test/u/latest.yml": usual, "trial.test/t/dev.yml": trial };
  const executor = {
    request: async (o) => {
      const at = o.hostname + o.path.replace(/\?.*/, "");
      asked.push(at);
      if (!files[at]) throw new Error("no answer");
      return yml(files[at]);
    },
  };
  const o = { usual: "https://usual.test/u/", trial: withTrial ? "https://trial.test/t/" : "", current, log: () => undefined };
  return { asked, p: new UpdatePlaces(o, { channel: null, isAddNoCacheQuery: true }, { executor, platform: "win32", isUseMultipleRangeRequest: true }) };
}
const offered = async (...a) => { const { p } = places(...a), info = await p.getLatestVersion(); return p.resolveFiles(info)[0].url.href; };

test("a release comes after its trial builds and before those of the next version", () => {
  const order = ["0.1.9", "0.1.92", "0.1.93-dev.1", "0.1.93-dev.2", "0.1.93-dev.10", "0.1.93", "0.1.94-dev.1", "0.2.0"];
  assert.deepEqual([...order].reverse().sort((a, b) => (newer(a, b) ? 1 : -1)), order);
  assert.equal(newer("0.1.93", "0.1.93"), false);
});

test("the newer version is offered, its files come from its own place", async () => {
  assert.equal(await offered("0.1.92", "0.1.92", "0.1.93-dev.1"), "https://trial.test/t/Focus-Setup-0.1.93-dev.1.exe");
  assert.equal(await offered("0.1.93-dev.2", "0.1.93", "0.1.93-dev.2"), "https://usual.test/u/Focus-Setup-0.1.93.exe");
});

test("one silent place does not stop an update from the other, but nothing new then is no answer", async () => {
  assert.equal(await offered("0.1.92", undefined, "0.1.93-dev.1"), "https://trial.test/t/Focus-Setup-0.1.93-dev.1.exe");
  assert.equal(await offered("0.1.92", "0.1.93", undefined), "https://usual.test/u/Focus-Setup-0.1.93.exe");
  await assert.rejects(offered("0.1.92", "0.1.92", undefined), /no answer/);
});

test("a trial build without the trial folder looks for the releases", async () => {
  const { asked, p } = places("0.1.93-dev.1", "0.1.93", "0.1.93-dev.2", false);
  assert.equal((await p.getLatestVersion()).version, "0.1.93");
  assert.deepEqual(asked, ["usual.test/u/latest.yml"]);
});

test("the block map of the installed version is looked for where that version came from", () => {
  const maps = (was, file, now) => places(was).p.getBlockMapFiles(new URL(file), was, now).map((u) => u.href);
  assert.deepEqual(maps("0.1.92", "https://trial.test/t/Focus-Setup-0.1.93-dev.1.exe", "0.1.93-dev.1"),
    ["https://usual.test/u/Focus-Setup-0.1.92.exe.blockmap", "https://trial.test/t/Focus-Setup-0.1.93-dev.1.exe.blockmap"]);
  assert.deepEqual(maps("0.1.93-dev.1", "https://usual.test/u/Focus-Setup-0.1.93.exe", "0.1.93"),
    ["https://trial.test/t/Focus-Setup-0.1.93-dev.1.exe.blockmap", "https://usual.test/u/Focus-Setup-0.1.93.exe.blockmap"]);
});

test("only an https address names a trial folder", () => {
  assert.equal(trialPlace("https://trial.test/t"), "https://trial.test/t/");
  for (const x of [undefined, "", "http://trial.test/t/", "trial", 5]) assert.equal(trialPlace(x), "");
});

test("the window of an update shows every line once and counts what does not fit", () => {
  const more = (n) => `and ${n} more`, note = (version, ...en) => ({ version, en, ru: en.map((x) => `ru ${x}`) });
  assert.deepEqual(cardLines([note("0.2.1", "a", "b"), note("0.2.0", "b", "c")], "en", more), ["a", "b", "c"]);
  assert.deepEqual(cardLines([{ version: "0.2.0", en: ["a"] }], "ru", more), ["a"]);
  const eleven = cardLines([note("0.2.0", ..."abcdefghijk")], "ru", more);
  assert.equal(eleven.length, 8);
  assert.deepEqual(eleven.slice(-2), ["ru g", "and 4 more"]);
});

test("the picture for the installer: rows from the bottom, three bytes a point, rows by four", () => {
  const b = bmp(1, 2, Buffer.from([1, 2, 3, 255, 4, 5, 6, 255]));
  assert.equal(b.length, 54 + 8);
  assert.deepEqual([...b.subarray(54)], [4, 5, 6, 0, 1, 2, 3, 0]);
});

test("a downloaded update waits with the count of its tries, a damaged one is seen", async () => {
  const file = path.join(tmp, "Setup.exe"), sha512 = createHash("sha512").update("whole").digest("base64");
  fs.writeFileSync(file, "whole");
  W.keepWaiting({ version: "0.2.0", file, sha512, notes: [], tries: 1 });
  W.keepWaiting({ version: "0.2.0", file, sha512, notes: [] }); // found by the next check again
  assert.equal(W.waitingUpdate().tries, 1);
  assert.equal(await W.whole(W.waitingUpdate()), true);
  W.keepWaiting({ version: "0.2.1", file, sha512, notes: [] });
  assert.equal(W.waitingUpdate().tries, 0);
  fs.writeFileSync(file, "broken");
  assert.equal(await W.whole(W.waitingUpdate()), false);
  fs.rmSync(file);
  assert.equal(W.waitingUpdate(), undefined);
  W.dropWaiting();
});
