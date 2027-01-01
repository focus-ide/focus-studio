// A pack of pictures looked at one after another: what is said of each, the same one in another round, where the row comes to rest.
const test = require("node:test"), assert = require("node:assert/strict");
const series = import("../out/window/pictureSeries.js");
const round = (no, names, o = {}) => ({ no, all: names.length, pics: names.map((name, i) => ({ path: `${no}/${name}`, name, kind: "image", n: i + 1 })), ...o });

test("a picture's words are the line of its number, when the text numbers them all", async () => {
  const { captionOf, captions, numbered } = await series;
  const text = "Five of them:\n\n1. **\"Stripe\"** — a white shell.\n2) Clay: the same form\nwithout paint.\n\nTell me which.";
  assert.deepEqual([...numbered(text)], [[1, "**\"Stripe\"** — a white shell."], [2, "Clay: the same form without paint."]]);
  assert.deepEqual(captions([round(1, ["1.png", "2.png"], { text })])[0], [{ name: "\"Stripe\"", more: "A white shell." }, { name: "Clay", more: "The same form without paint." }]);
  assert.deepEqual(captions([round(1, ["1.png", "2.png", "3.png"], { text })])[0], [undefined, undefined, undefined]); // they are not about these three
  assert.equal(numbered("1. one\n1. again"), undefined);
  assert.equal(numbered("no list, 1.5 m high"), undefined);
  assert.deepEqual(captionOf("Grid"), { name: "Grid", more: "" });
  // the next round tells of the one that was made anew, the others keep theirs
  const first = round(1, ["1.png", "2.png"], { text }), second = { no: 2, all: 2, text: "2. Clay again — smoother", fresh: [2], pics: [first.pics[0], { path: "2/2.png", name: "2.png", kind: "image", n: 2 }] };
  assert.deepEqual(captions([first, second])[1].map((c) => c.name), ["\"Stripe\"", "Clay again"]);
});

test("another round opens at the same picture: by its number, a thing of a series by its name, else the nearest", async () => {
  const { sameIn } = await series, five = round(1, ["a.png", "b.png", "c.png", "d.png", "e.png"]).pics;
  assert.equal(sameIn(five, 3, five), 3);
  assert.equal(sameIn(five, 4, five.slice(0, 2)), 1);
  assert.equal(sameIn(five, 2, five.filter((p) => p.n !== 3)), 1);
  assert.equal(sameIn(five, 0, round(2, ["c.jpg", "a.jpg"]).pics, true), 1);
});

test("the row comes to rest at one of them and never leaves its ends", async () => {
  const { restOf, soft, Wheel } = await series;
  assert.deepEqual([restOf(1.4, 0, 4), restOf(1.6, 0, 4), restOf(1.1, 2, 4), restOf(1.9, -2, 4), restOf(1.2, 100, 4), restOf(3.8, 100, 4), restOf(-.2, 0, 4)], [1, 2, 2, 1, 4, 4, 0]);
  assert.ok(soft(-1, 4) > -.5 && soft(6, 4) < 5 && soft(2.3, 4) === 2.3);
  // each notch of a mouse is one; a push on a touchpad with its long tail is no more than a few
  const mouse = new Wheel(), pad = new Wheel();
  assert.deepEqual([0, 60, 120, 700].map((at) => mouse.add(100, at)), [1, 1, 1, 1]);
  assert.equal(mouse.add(-100, 800), -1);
  let n = 0;
  for (let i = 0; i < 90; i++) n += pad.add(45 * Math.exp(-i / 25), 1000 + i * 10);
  assert.ok(n >= 1 && n <= 2, String(n));
});

test("the pictures of the row pass each other without touching and without a leap", async () => {
  const { standsOf } = await series, wide = [900, 400, 900, 640, 900];
  let was;
  for (let p = -.3; p <= 4.3; p += .01) {
    const now = standsOf(p, wide);
    assert.ok(now.every((s, i) => i === 0 || s.x > now[i - 1].x), `order at ${p}`);
    if (was) now.forEach((s, i) => assert.ok(Math.abs(s.x - was[i].x) < 14 && Math.abs(s.turn - was[i].turn) < 1, `a leap at ${p}`));
    const k = Math.floor(p), f = p - k;
    if (k >= 0 && k < 4 && Math.abs(f - .5) < .006) { // which of the two lies over the other changes here
      const inner = (i) => wide[i] / 2 * now[i].size * Math.cos(now[i].turn * Math.PI / 180);
      assert.ok(now[k + 1].x - now[k].x >= inner(k) + inner(k + 1), `they touch at ${p}`);
    }
    was = now;
  }
});
