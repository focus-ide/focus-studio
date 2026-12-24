// Which version is offered when there are two places of updates: the releases and the trial builds.
const assert = require("node:assert/strict");
const { test } = require("node:test");
const { main } = require("./setup");
const { newer } = main("core/versionOrder");
const { trialPlace } = main("core/updater");
const { UpdatePlaces } = main("core/updatePlaces");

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
