// A tab in a .zip and back: the names and marks it is written with are in archives people already have.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { test } = require("node:test");
const { main, tmp } = require("./setup");
const { exportTab, importTab, peekTab } = main("tabs/tabArchive");

const homes = { claudeProjects: path.join(tmp, "claude"), codexHome: path.join(tmp, "codex") };
const dir = path.join(tmp, "old", "2030-01-01-1200"), zip = path.join(tmp, "tab.zip"), root = path.join(tmp, "new");
const put = (rel, text) => { const f = path.join(dir, rel); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, text); return f; };

test("a tab goes into an archive and comes out in a new place with its paths moved", async () => {
  const picture = put(".duo/chat/1-1.png", "picture");
  put(".duo/tmp/shot.jpg", "a passing shot");
  put("game/index.html", "<p>hello");
  const outside = path.join(tmp, "elsewhere.png"), said = `see ${picture}`;
  put(".duo/state.json", JSON.stringify({ msgs: [{ n: 1, from: "user", text: said, at: 1, images: [picture, outside] }],
    result: { target: path.join(dir, "game", "index.html"), device: "phone" } }));

  const made = await exportTab({ dir, out: zip, title: "My game", withMemory: false, homes, focusVersion: "0.0.0" });
  assert.equal(made.skipped, 0);
  const seen = await peekTab(zip);
  assert.equal(seen.title, "My game");
  assert.equal(seen.memory, false);

  const back = await importTab({ zip, root, homes });
  assert.equal(back.title, "My game");
  assert.deepEqual(back.notes, []);
  assert.equal(path.dirname(back.dir), root);
  const st = JSON.parse(fs.readFileSync(path.join(back.dir, ".duo", "state.json"), "utf8"));
  assert.equal(st.result.target, path.join(back.dir, "game", "index.html"));
  assert.deepEqual(st.msgs[0].images, [path.join(back.dir, ".duo", "chat", "1-1.png"), outside]);
  assert.equal(st.msgs[0].text, said); // the words of a message stay as written
  assert.equal(fs.readFileSync(st.msgs[0].images[0], "utf8"), "picture");
  assert.equal(fs.existsSync(path.join(back.dir, ".duo", "tmp")), false);

  const twice = await importTab({ zip, root, homes });
  assert.equal(twice.dir, `${back.dir} 2`); // never over a folder that is there
});

test("what is no tab is refused", async () => {
  const empty = path.join(tmp, "empty");
  fs.mkdirSync(empty);
  await assert.rejects(exportTab({ dir: empty, out: path.join(tmp, "x.zip"), title: "", withMemory: false, homes, focusVersion: "0.0.0" }), { code: "notTabFolder" });
  const text = path.join(tmp, "text.zip");
  fs.writeFileSync(text, "not a zip");
  await assert.rejects(peekTab(text), (e) => typeof e.code === "string");
});
