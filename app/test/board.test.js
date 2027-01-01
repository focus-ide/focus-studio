// The board's pictures on disk: which go and when.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { test } = require("node:test");
const { main, tmp } = require("./setup");
const { boardLoad, boardTidy, boardUses } = main("board/boardStore");

const image = (fileId, more) => ({ type: "image", id: `i-${fileId}`, fileId, ...more });
function board(name, scene, pictures = ["shown.png", "off.png", "undone.jpg"]) {
  const own = path.join(tmp, name, ".duo");
  fs.mkdirSync(path.join(own, "board"), { recursive: true });
  for (const f of pictures) fs.writeFileSync(path.join(own, "board", f), f);
  if (scene !== undefined) fs.writeFileSync(path.join(own, "board.excalidraw"), typeof scene === "string" ? scene : JSON.stringify(scene));
  return { own, has: () => fs.readdirSync(path.join(own, "board")).sort() };
}
const scene = {
  elements: [image("shown"), image("undone", { isDeleted: true }), { type: "text", id: "t1" }],
  files: Object.fromEntries(["shown", "off", "undone"].map((id) => [id, { id, mimeType: id === "undone" ? "image/jpeg" : "image/png" }])),
};

test("pictures no item shows go when the board is read, and not while it is up", () => {
  const b = board("read", scene);
  assert.deepEqual(boardLoad(b.own).files.map((f) => f.id), ["shown"]);
  assert.deepEqual(b.has(), ["shown.png"]);
  fs.writeFileSync(path.join(b.own, "board", "off.png"), "taken off just now");
  assert.equal(boardTidy(b.own).files, 0);
  assert.deepEqual(b.has(), ["off.png", "shown.png"]);
  boardLoad(b.own);
  assert.deepEqual(b.has(), ["shown.png"]);
});

test("a board nobody has read since the start is tidied as it lies", () => {
  const b = board("start", scene);
  assert.deepEqual(boardTidy(b.own), { files: 2, bytes: "off.png".length + "undone.jpg".length });
  assert.deepEqual(b.has(), ["shown.png"]);
});

test("without a scene that can be read nothing goes", () => {
  for (const [name, s] of [["torn", '{"elements": [{"type"'], ["other", { files: {} }], ["none", undefined]]) {
    const b = board(name, s);
    assert.equal(boardTidy(b.own).files, 0, name);
    boardLoad(b.own);
    assert.equal(b.has().length, 3, name);
  }
  assert.equal(boardUses("{")("off.png"), true);
});

test("a scene that is not one is put aside, and its pictures stay", () => {
  const b = board("damaged", '{"elements":[{"id":"a","fileId":"shown"', ["shown.png", "off.png"]), aside = path.join(b.own, "board.excalidraw.damaged.1");
  assert.deepEqual(boardLoad(b.own), { scene: "", files: [] });
  assert.equal(fs.readFileSync(aside, "utf8"), '{"elements":[{"id":"a","fileId":"shown"');
  fs.writeFileSync(path.join(b.own, "board.excalidraw"), JSON.stringify({ elements: [] })); // the board went on from nothing
  boardLoad(b.own);
  assert.deepEqual(b.has(), ["shown.png"]);
});

test("a board that is there and cannot be read is not an empty one", () => {
  const b = board("locked");
  fs.mkdirSync(path.join(b.own, "board.excalidraw")); // reading it fails, and not because there is none
  assert.throws(() => boardLoad(b.own));
  assert.equal(b.has().length, 3);
  assert.deepEqual(boardLoad(board("none").own), { scene: "", files: [] });
});
