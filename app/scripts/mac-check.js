// The packed Focus on a Mac without a person at it: it starts from its own disk image, opens a tab with Claude Code, and
// each step leaves a picture and a line in build/mac-check/. Fails when the window, the server or the console is not there.
const { execFileSync, spawn } = require("child_process");
const fs = require("fs");
const os = require("os");
const path = require("path");

const build = path.join(__dirname, "..", "..", "build"), out = path.join(build, "mac-check");
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const lines = [];
const say = (s) => { console.log(s); lines.push(s); };

(async () => {
  fs.mkdirSync(out, { recursive: true });
  const dmg = fs.readdirSync(build).find((f) => f.endsWith(`-${process.arch}.dmg`));
  const mount = fs.mkdtempSync(path.join(os.tmpdir(), "focus-dmg-")), dir = fs.mkdtempSync(path.join(os.tmpdir(), "focus-app-"));
  execFileSync("hdiutil", ["attach", path.join(build, dmg), "-nobrowse", "-mountpoint", mount]);
  execFileSync("ditto", [path.join(mount, "Focus.app"), path.join(dir, "Focus.app")]);
  execFileSync("hdiutil", ["detach", mount]);
  say(`${dmg}, ${Math.round(fs.statSync(path.join(build, dmg)).size / 1e6)} MB`);
  execFileSync("codesign", ["--verify", "--deep", "--strict", path.join(dir, "Focus.app")], { stdio: "inherit" });
  say("signature: whole (ad hoc)");

  const data = path.join(dir, "data"), log = path.join(out, "focus.log");
  fs.mkdirSync(data);
  fs.writeFileSync(path.join(data, "settings.json"), JSON.stringify({ started: true, trustTabs: true }));
  // the short PATH of a program opened from the Finder
  const app = spawn(path.join(dir, "Focus.app", "Contents", "MacOS", "Focus"), ["--remote-debugging-port=9333"], { stdio: "inherit",
    env: { HOME: os.homedir(), USER: os.userInfo().username, TMPDIR: os.tmpdir(), SHELL: "/bin/zsh", PATH: "/usr/bin:/bin:/usr/sbin:/sbin", LANG: "en_US.UTF-8",
      FOCUS_USER_DATA: data, FOCUS_LOG: log, FOCUS_LANG: "en" } });
  let ended;
  app.on("exit", (code, signal) => { ended = `${code ?? signal}`; });

  let page;
  for (let i = 0; i < 60 && !page && ended === undefined; i++) {
    await wait(1000);
    page = await fetch("http://127.0.0.1:9333/json").then((r) => r.json()).then((l) => l.find((x) => x.type === "page" && x.url.includes("index.html"))).catch(() => undefined);
  }
  if (!page) throw new Error(ended === undefined ? "no window in a minute" : `the program ended: ${ended}`);
  const ws = new WebSocket(page.webSocketDebuggerUrl), answers = new Map();
  let n = 0;
  await new Promise((ok, no) => { ws.onopen = ok; ws.onerror = no; });
  ws.onmessage = (e) => { const m = JSON.parse(e.data); answers.get(m.id)?.(m); };
  const ask = (method, params = {}) => new Promise((r) => { answers.set(++n, r); ws.send(JSON.stringify({ id: n, method, params })); });
  const js = async (expression) => (await ask("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true })).result?.result?.value;
  const shot = async (name) => fs.writeFileSync(path.join(out, name), Buffer.from((await ask("Page.captureScreenshot", { format: "png" })).result.data, "base64"));

  await wait(3000);
  await shot("1-start.png");
  say(`window: ${await js("document.title + ', ' + innerWidth + 'x' + innerHeight")}`);
  await js(`[...document.querySelectorAll("button")].find((b) => b.innerText.trim() === "Claude")?.click()`);
  let text = "";
  for (let i = 0; i < 40 && !/claude/i.test(text); i++) { await wait(1000); text = await js(`document.querySelector(".page.on .xterm-rows")?.innerText ?? ""`) ?? ""; }
  await wait(4000);
  await shot("2-claude.png");
  text = await js(`document.querySelector(".page.on .xterm-rows")?.innerText ?? ""`) ?? "";
  say(`console: ${text.replace(/\s+/g, " ").trim().slice(0, 200) || "empty"}`);
  const seen = fs.existsSync(log) ? fs.readFileSync(log, "utf8") : "";
  say(`claude started: ${/claude \[.*\] pid \d+/.test(seen)}, server: ${/server: .*Focus\.Server/.test(seen) && !/server exited/.test(seen)}`);
  ws.close();
  app.kill();
  await wait(2000);
  if (!/claude \[.*\] pid \d+/.test(seen)) throw new Error("Claude Code did not start in its console");
})().then(() => 0, (e) => { say(`FAILED: ${e.message}`); return 1; }).then((code) => { fs.writeFileSync(path.join(out, "check.txt"), lines.join("\n") + "\n"); process.exit(code); });
