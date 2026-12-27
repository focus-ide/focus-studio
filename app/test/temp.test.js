// The folder for temporary files: the user's own, when Focus was started with that of the system.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { test } = require("node:test");
const { main, tmp } = require("./setup");
const { ownTemp } = main("core/temp");

test("TEMP inside of the Windows folder gives way to the user's own; any other stays", { skip: process.platform !== "win32" }, () => {
  const was = { ...process.env }, set = (o) => Object.assign(process.env, o), local = path.join(tmp, "local");
  try {
    set({ SystemRoot: "C:\\Windows", LOCALAPPDATA: local, TEMP: "C:\\WINDOWS\\Temp", TMP: "C:\\WINDOWS\\Temp" });
    ownTemp();
    assert.equal(process.env.TEMP, "C:\\WINDOWS\\Temp"); // there is no folder of their own
    fs.mkdirSync(path.join(local, "Temp"), { recursive: true });
    ownTemp();
    assert.deepEqual([process.env.TEMP, process.env.TMP], [path.join(local, "Temp"), path.join(local, "Temp")]);
    set({ TEMP: "D:\\Temp", TMP: "D:\\Temp" });
    ownTemp();
    assert.equal(process.env.TEMP, "D:\\Temp");
  } finally { set({ TEMP: was.TEMP, TMP: was.TMP, SystemRoot: was.SystemRoot, LOCALAPPDATA: was.LOCALAPPDATA }); }
});
