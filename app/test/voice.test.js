// Voice input: where long speech is cut, how what was said is fitted into the text around the cursor, and the download of a
// model: it goes on after a broken connection, and wrong bytes are not taken.
const assert = require("node:assert/strict");
const { createHash } = require("node:crypto");
const fs = require("node:fs");
const http = require("node:http");
const path = require("node:path");
const { test } = require("node:test");
const { pathToFileURL } = require("node:url");
const zlib = require("node:zlib");
const { main, out, tmp } = require("./setup");
const { cutAt, LIVE, RATE, speech } = main("voice/voiceCuts");
const { MODELS } = main("voice/voiceCatalog");
const { chosenModel, loadModel, modelDir, voiceModels } = main("voice/voiceModels");

/** Speech and pauses, in seconds: [3, -1, 2] is three of speech, one of silence, two of speech. */
function sound(...parts) {
  const x = new Float32Array(parts.reduce((n, s) => n + Math.abs(s), 0) * RATE);
  let at = 0;
  for (const s of parts) for (let i = 0; i < Math.abs(s) * RATE; i++, at++) x[at] = Math.sin(at / 5) * (s > 0 ? 0.2 + 0.1 * Math.sin(at / 900) : 0.002);
  return x;
}

test("long speech is cut in a pause, or in its quietest place when there is none", () => {
  assert.equal(cutAt(sound(5, -1, 5)), 0, "not before twelve seconds");
  const at = cutAt(sound(9, -1, 4)) / RATE;
  assert.ok(at > 9 && at < 10, `in the pause: ${at}`);
  assert.equal(cutAt(sound(14)), 0, "no pause: it waits");
  const late = cutAt(sound(18, -0.4, 6)) / RATE;
  assert.ok(late > 17.9 && late < 18.5, `in the quietest place: ${late}`);
});

test("what is shown while they speak is cut in shorter pieces", () => {
  assert.equal(cutAt(sound(1.5, -0.4, 1.5), LIVE), 0, "not before four seconds");
  const at = cutAt(sound(3, -0.4, 2), LIVE) / RATE;
  assert.ok(at > 3 && at < 3.4, `in a short pause: ${at}`);
  const late = cutAt(sound(9.5), LIVE) / RATE;
  assert.ok(late > 2 && late < 9.5, `without one: ${late}`);
});

test("silence, a hum and the faint end after loud speech are not speech", () => {
  assert.equal(speech(new Float32Array(RATE)), 0);
  assert.equal(speech(sound(2).map((_v, i) => Math.sin(i / 9) * 0.01)), 0);
  const loud = speech(sound(1, -0.3, 1));
  assert.ok(loud > 0.1);
  assert.equal(speech(sound(1, -0.3, 1).map((v) => v * 0.03), loud), 0);
  assert.ok(speech(sound(-1, 0.3, -11)) > 0.1, "one short word before a long silence is speech");
});

test("what was said fits the text around the cursor", async () => {
  const { fitText } = await import(pathToFileURL(path.join(out, "window", "voiceInput.js")).href);
  assert.equal(fitText("", "Hello there.", ""), "Hello there.");
  assert.equal(fitText("One.", "Two.", ""), " Two.");
  assert.equal(fitText("Look at the cart", "In the new branch.", ": the discount is wrong"), " in the new branch");
  assert.equal(fitText("Look ", "At the cart.", "and the price"), "at the cart ");
  assert.equal(fitText("Ask", "API people.", ""), " API people.");
  assert.equal(fitText("One.\n", "Two.", ""), "Two.");
});

test("a model: the download goes on after a break, a damaged file is not taken", async () => {
  const body = Buffer.alloc(300_000, "speech"), packed = zlib.zstdCompressSync(body);
  const file = { name: "a.onnx", load: packed.length, size: body.length, sha256: createHash("sha256").update(body).digest("hex") };
  MODELS.splice(0, MODELS.length, { id: "one", name: "One", parts: {}, files: [file] }, { id: "two", name: "Two", parts: {}, files: [{ ...file, sha256: "0" }] });
  const asked = [];
  const server = http.createServer((q, r) => {
    const from = Number(/bytes=(\d+)-/.exec(q.headers.range ?? "")?.[1] ?? 0);
    asked.push([q.url, from]);
    r.writeHead(from ? 206 : 200, { "Content-Length": packed.length - from });
    if (asked.length === 1) r.write(packed.subarray(0, 20), () => setTimeout(() => r.destroy(), 50)); else r.end(packed.subarray(from));
  });
  await new Promise((done) => server.listen(0, "127.0.0.1", done));
  process.env.FOCUS_VOICE_URL = `http://127.0.0.1:${server.address().port}/`;
  try {
    await loadModel("one");
    assert.deepEqual(asked, [["/one/a.onnx.zst", 0], ["/one/a.onnx.zst", 20]]);
    assert.deepEqual(fs.readFileSync(path.join(modelDir("one"), "a.onnx")), body);
    assert.equal(chosenModel().id, "one");
    await loadModel("two");
    assert.deepEqual(voiceModels().map((m) => [m.state, m.fault]), [["ready", undefined], ["none", "bad"]]);
    assert.ok(!fs.existsSync(path.join(tmp, "data", "voice", "two")));
  } finally { server.close(); }
});
