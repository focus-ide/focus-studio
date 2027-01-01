// Several windows in the result: what may be shown, what a window's page gets from the tab's server and what it does not.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const http = require("node:http");
const path = require("node:path");
const { after, test } = require("node:test");
const { addTab, main } = require("./setup");
const result = main("result/resultPage");
const { tabState } = main("chat/chatState");

const t = addTab("w1", [["m1", "claude", "John"]]), at = (...p) => path.join(t.home, ...p);
fs.mkdirSync(at("stage", "textures"), { recursive: true });
for (const [f, text] of [["a.html", "<!doctype html><html><head><title>A</title></head><body></body></html>"], ["stage/one.glb", "glTF-0123456789"], ["stage/two.glb", "x"], ["stage/textures/skin.png", "p"], ["stage/notes.txt", "n"], [".env", "secret"]]) fs.writeFileSync(at(f), text);
const get = (url, headers = {}) => new Promise((ok) => http.get(url, { headers }, (r) => { let b = ""; r.on("data", (d) => (b += d)); r.on("end", () => ok({ status: r.statusCode, body: b, headers: r.headers })); }));
after(() => result.stopResult("w1"));

test("what cannot be shown is said, nothing is opened then", async () => {
  assert.match(await result.openWindows("w1", []), /1 to 9 files/);
  assert.match(await result.openWindows("w1", [{ path: "none.glb", label: "" }, { path: "stage/one.glb", label: "" }]), /^Not opened\. No such file: .*none\.glb/);
  fs.writeFileSync(at("x.zip"), "z");
  assert.match(await result.openWindows("w1", [{ path: "x.zip", label: "" }]), /cannot be shown/);
  assert.equal(result.tabResults.get("w1")?.url, undefined);
});

test("windows: a page gets the common code before its own, a file its neighbours of the same model and nothing else", async () => {
  assert.match(await result.openWindows("w1", [{ path: "a.html", label: "Page" }, { path: "stage/one.glb", label: "" }, { path: "stage/two.glb", label: "Two" }]), /^Opened 3 window\(s\).*2 "one\.glb"/);
  const r = result.tabResults.get("w1"), base = `http://127.0.0.1:${r.port}/__focus/`, list = JSON.parse((await get(`${base}list.json`)).body).windows;
  assert.deepEqual(list.map((w) => [w.label, w.file?.kind]), [["Page", undefined], ["one.glb", "model"], ["Two", "model"]]);
  assert.match((await get(base + list[0].src)).body, /<head><script src="\/__focus\/window\.js"><\/script><title>/);
  const file = base + list[1].file.url;
  assert.equal((await get(file)).body, "glTF-0123456789");
  const part = await get(file, { Range: "bytes=5-8" });
  assert.deepEqual([part.status, part.body, part.headers["content-range"]], [206, "0123", "bytes 5-8/15"]);
  assert.equal((await get(file.replace("one.glb", "textures/skin.png"))).status, 200);
  for (const u of [file.replace("one.glb", "notes.txt"), `${base}page/0/.env`, `${base}page/0/..%2f..%2fx`, `${base}file/9/a`, `${base}..%2fshared%2fmodel-view.js`]) assert.equal((await get(u)).status, 404, u);
  assert.equal((await get(`${base}shared/model-view.js`)).status, 200);
  assert.deepEqual(tabState("w1").result.windows.map((w) => w.label), ["Page", "one.glb", "Two"]);
});
