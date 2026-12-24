// A problem report on its way: through the website's redirect to the receiver; one that did not go stays to be sent again.
const { test, after } = require("node:test");
const assert = require("node:assert/strict");
const http = require("node:http");
const { main } = require("./setup");

const got = [];
let refuse = false;
const server = http.createServer((req, res) => {
  const parts = [];
  req.on("data", (d) => parts.push(d));
  req.on("end", () => {
    if (req.url === "/report") { res.writeHead(307, { Location: `http://localhost:${server.address().port}/box` }); return res.end(); }
    if (refuse) { res.writeHead(405); return res.end(); }
    got.push({ method: req.method, ts: req.headers["x-focus-ts"], pow: req.headers["x-focus-pow"], body: JSON.parse(Buffer.concat(parts)) });
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end('{"id":"r1"}');
  });
});
after(() => server.close());

test("a report goes whole through the redirect; a refused one is kept and goes the next time", async () => {
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  process.env.FOCUS_REPORT_URL = `http://127.0.0.1:${server.address().port}/report`;
  const asked = {};
  require("electron").ipcMain.handle = (name, f) => { asked[name] = f; };
  main("reports/problemReports").registerReportIpc();

  const { token } = await asked["report-prepare"](null, "The window blinks.", "user", [], []);
  refuse = true;
  assert.match(await asked["report-send"](null, token, false), /^Not sent: .*405/);
  assert.equal(got.length, 0);

  refuse = false;
  assert.match(await asked["report-send"](null, token, false), /^Sent .*r1/);
  assert.equal(got.length, 1);
  assert.equal(got[0].method, "POST");
  assert.equal(got[0].body.text, "The window blinks.");
  assert.ok(got[0].ts && got[0].pow, "the price of the report arrives too");

  assert.match(await asked["report-send"](null, token, false), /nothing was sent/); // once is enough
});
