// A reference to the board in the words of a workflow: those at work do not see the board, what it names comes to them as files.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { afterEach, test } = require("node:test");
const { addTab, main } = require("./setup");

const members = main("members/memberLifecycle"), input = main("members/terminalInput"), told = [];
members.startMember = (m) => { m.pty = { pid: 0, write() {}, kill() {} }; m.up = true; };
members.stopMember = (m) => { m.pty = undefined; return []; };
input.memberSend = (m, text) => told.push([m.name, text]);
members.conversationAt = () => 1;
main("core/processes").findExecutable = () => "claude.exe";
const { ipcMain } = require("electron"), state = main("core/appState"), hand = main("board/boardHand"), { boardFile } = main("board/boardStore"), { tabDataDir } = main("tabs/tabFolders");
const { build } = main("flow/build"), places = main("flow/places"), run = main("flow/run"), { tabs } = main("tabs/tabs");
main("flow/scheme").openScheme = async (_home, file, as) => { const source = as ?? fs.readFileSync(file, "utf8"); return { ...build(source), file, source, end() {}, code: async () => ({}) }; };

const SCHEME = `export default (flow) => {
  const block = flow.block("Strip"), task = block.input("Task", { text: true }), page = block.parcel("Page", { text: true }), mend = block.parcel("Mend", { text: true }), done = block.parcel("Done");
  const draws = block.ai("claude", { name: "Ann", prompt: "draw" }).does("draws"), looks = block.person.does("Look", { shows: [page] });
  block.arrow(block.start, draws, task); block.arrow(draws, looks, page); block.arrow(looks, draws, mend, { back: true }); block.arrow(looks, block.end, done);
};`;
let on, heard = [], answers = {};
ipcMain.on = (name, f) => { if (name === "board-handed") on = f; };
hand.registerBoardHand();
const win = state.win;
state.setWin?.(undefined);
const window_ = { isDestroyed: () => false, webContents: { send: (name, no, _id, ids) => { if (name === "board-hand") { heard.push(ids); setImmediate(() => on({}, no, answers[ids.join(" ")] ?? { missing: ids })); } } } };
Object.defineProperty(state, "win", { value: window_, writable: true, configurable: true });
afterEach(() => { for (const id of [...tabs.keys()]) run.flowClosed(id); tabs.clear(); told.length = 0; heard = []; answers = {}; void win; });
const turn = () => new Promise(setImmediate), last = () => told.at(-1)?.[1] ?? "";

async function begin(id, text) {
  const t = addTab(id, [["m1", "claude", "John"]]), file = boardFile(tabDataDir(t.home), "pic1", "image/png");
  fs.mkdirSync(places.tabRoot(t.home), { recursive: true });
  fs.writeFileSync(path.join(places.tabRoot(t.home), "Strip.ts"), SCHEME);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, "a picture");
  answers.i7 = { pictures: [{ id: "i7", file: "pic1", mime: "image/png" }] };
  answers.i9 = { text: "## #i9, image\n\n| hero | price |\n" };
  answers.f2 = { png: new Uint8Array([1, 2, 3]), text: "# #f2, frame \"Plan\"\n", pictures: [{ id: "i7", file: "pic1", mime: "image/png" }] };
  const l = await run.startRun(t, "Strip", "m1", { text, files: [] });
  await turn();
  return { t, l };
}

test("references are found as the chat writes them and as an AI may", () => {
  assert.deepEqual(hand.boardRefs("a [board: image «cat.png» #i7], [доска: рамка «План» #f2 #c4] and [board #i7], [board: 3 layers] [x #1] [board: image «cat.png» #i7]"), [["i7"], ["f2", "c4"]]);
  assert.equal(hand.withoutRefs("Draw [board: image «cat.png» #i7] anew"), "Draw cat.png anew");
});

test("a task takes what it refers to off the board, as it is at that moment", async () => {
  const { t, l } = await begin("w1", "The hero is [board: image «hero.png» #i7], the prices [board: #i9]");
  assert.notEqual(typeof l, "string", String(l));
  const along = l.r.givens[0].along;
  assert.deepEqual(along.map((f) => [f.name, f.board, f.kind]), [["board-i7.png", "#i7", "image"], ["board-i9.md", "#i9", "code"]]);
  assert.ok(along.every((f) => f.path.startsWith(path.join(l.dir, "input"))));
  assert.match(last(), /\[board: image «hero\.png» #i7\][\s\S]*files that go with these words:\n\s+1\. .*board-i7\.png \(#i7 of the board, as it was then\)\n\s+2\. .*board-i9\.md \(#i9 of the board/);
  assert.equal(l.title, "The hero is hero.png, the…");
  assert.deepEqual(fs.readdirSync(path.join(tabDataDir(t.home), "tmp")), []); // nothing of it is left beside
  fs.writeFileSync(boardFile(tabDataDir(t.home), "pic1", "image/png"), "another one"); // (the board goes on)
  assert.equal(fs.readFileSync(along[0].path, "utf8"), "a picture");
});

test("what is not on the board is told of, and nothing begins; the same task once more has what it had", async () => {
  const no = await begin("w2", "Like [board: image «x.png» #i99]");
  assert.match(no.l, /^Not started\..*#i99/);
  const { t, l } = await begin("w3", "Like [board: image #i7]");
  run.stopRun("w3", "", 1);
  delete answers.i7;
  const had = run.lastInput(t, "Strip"), again = await run.startRun(t, "Strip", "m1", { text: had.text, files: had.files, had: had.along });
  assert.notEqual(typeof again, "string", String(again));
  assert.deepEqual(again.r.givens[0].along.map((f) => f.board), ["#i7"]);
  assert.notEqual(again.r.givens[0].along[0].path, l.r.givens[0].along[0].path);
});

test("in what is said to a run, and in the user's answer, a reference brings its item too", async () => {
  const { t, l } = await begin("w4", "A page"), call = () => l.r.calls.find((c) => c.state === "open").id;
  const said = await run.tellRuns("w4", "m1", { runs: [], text: "See [board: frame «Plan» #f2]", quote: "", files: [], item: "", allow: [] });
  assert.match(said, /it is #1 there/);
  assert.deepEqual(l.r.notes[0].files.map((f) => f.name), ["board-f2.png", "board-f2.md", "board-i7.png"]);
  assert.match(await run.tellRuns("w4", "m1", { runs: [], text: "See [board: #zz]", quote: "", files: [], item: "", allow: [] }), /NOT told\..*#zz/);
  const ann = t.workers.find((w) => w.name.startsWith("Ann"));
  const give = () => run.giveByWorker("w4", ann.id, call(), { parcel: "Page", text: "here", files: [], picked: [], cannot: "" });
  assert.match(await give(), /said while you were at it[\s\S]*board-f2\.png \(#f2 of the board/);
  assert.match(await give(), /^Taken/);
  await turn();
  assert.equal(await run.giveByPerson("w4", call(), { parcel: "Mend", text: "more like [board: image #i7]" }), "");
  await turn();
  assert.match(last(), /more like \[board: image #i7\][\s\S]*board-i7(-2)?\.png \(#i7 of the board/);
});
