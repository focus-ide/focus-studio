// Files that came together as things: a model in its formats with the pictures of its surface is one.
const test = require("node:test"), assert = require("node:assert/strict");
const things = import("../out/window/things.js");
const KIND = { glb: "model", gltf: "model", fbx: "model", obj: "model", blend: "model", png: "image", jpg: "image", mp4: "video", md: "code" };
const files = (...names) => names.map((x) => { const [name, role] = [x].flat(); return { name, path: `/a/${name}`, kind: KIND[name.split(".").at(-1)] ?? "any", ...(role ? { role } : {}) }; });
const names = (l) => l.map((x) => [x.main.name, x.formats.map((f) => f.name.split(".").at(-1)).join(" "), x.skins.map((f) => f.name.replace(/\..*$/, "").split("_").at(-1)).join(" ")]);

test("a model in several formats with its textures is one thing, shown by the best of its files", async () => {
  const { thingsIn, skinsIn } = await things;
  const l = thingsIn(files("Hat_AlbedoSmoothness.png", "Hat.fbx", "Hat.blend", "Hat.glb", "Hat_Normal.png", "Hat_Metallic.png", "Hat_Emission.png", "Hat_front.png"));
  assert.deepEqual(names(l), [["Hat.glb", "glb fbx blend", "AlbedoSmoothness Normal Metallic Emission"], ["Hat_front.png", "", ""]]);
  assert.deepEqual([l[0].model, l[0].nos, l[1].nos, l[1].model], [true, [1, 2, 3, 4, 5, 6, 7], [8], undefined]);
  assert.equal(skinsIn(l[0].files).size, 4);
  // without a file that can be shown it is a thing all the same
  assert.deepEqual(thingsIn(files("Hat.blend", "Hat_Normal.png")).map((x) => [x.main.name, x.model, x.skins.length]), [["Hat.blend", undefined, 1]]);
  // pictures without a model are pictures
  assert.deepEqual(names(thingsIn(files("Hat_Normal.png", "Hat_Albedo.png"))).length, 2);
});

test("two models are two things, each with the textures of its name", async () => {
  const { thingsIn, sameThing } = await things;
  const l = thingsIn(files("Hat.glb", "Boot.glb", "Boot.fbx", "Boot_n.png", "Hat_BaseColor.png", "Sole_Normal.png", "clip.mp4"));
  assert.deepEqual(names(l), [["Hat.glb", "glb", "BaseColor"], ["Boot.glb", "glb fbx", "n"], ["Sole_Normal.png", "", ""], ["clip.mp4", "", ""]]);
  // a longer name wins over its beginning
  assert.deepEqual(names(thingsIn(files("Hat.glb", "Hat_Visor.glb", "Hat_Visor_Normal.png", "Hat_Normal.png"))), [["Hat.glb", "glb", "Normal"], ["Hat_Visor.glb", "glb", "Normal"]]);
  // files of one model by their roles, whatever they are called; pictures by theirs
  assert.deepEqual(names(thingsIn(files(["shape.glb", "the model"], ["for engine.fbx", "for the game"], ["1.png", "textures"], ["2.png", "views"]))), [["shape.glb", "glb fbx", "1"], ["2.png", "", ""]]);
  assert.equal(thingsIn(files(["a.glb", "parts"], ["b.glb", "parts"])).length, 2);
  const next = thingsIn(files("Boot.fbx", "Hat.glb"));
  assert.equal(sameThing(l[0], l, next).name, "Hat");
  assert.equal(sameThing(l[1], l, thingsIn(files("Other.glb"))).name, "Other");
});
