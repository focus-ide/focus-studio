// The packed Focus on a Mac without a person at it: it starts from its own disk image, opens a tab with Claude Code, and
// each step leaves a picture and a line in build/mac-check/; check-<processor>.html there is all of it on one page.
// Fails when the window, the server or the console is not there.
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
  try { execFileSync("codesign", ["--verify", "--deep", "--strict", "--verbose=2", path.join(dir, "Focus.app")], { stdio: "pipe", encoding: "utf8" }); }
  catch (e) { for (const l of String(e.stderr).split("\n").filter((x) => x.trim() && !/^--(prepared|validated)/.test(x)).slice(0, 5)) say(`codesign: ${l.replaceAll(dir, "").slice(0, 300)}`); throw new Error("the signature is not whole"); }
  say("signature: whole (ad hoc)");

  const data = path.join(dir, "data"), log = path.join(out, "focus.log");
  fs.mkdirSync(data);
  fs.writeFileSync(path.join(data, "settings.json"), JSON.stringify({ started: true, trustTabs: true }));
  // the short PATH of a program opened from the Finder: Claude Code is where its installer puts it, Codex only on the shell's own PATH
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

  const screen = (name) => { try { execFileSync("screencapture", ["-x", path.join(out, name)], { timeout: 15000 }); } catch (e) { say(`no picture of the screen: ${e.message.slice(0, 80)}`); } };
  await wait(3000);
  await shot("1-start.png");
  screen("2-screen.png");
  say(`window: ${await js("document.title + ', ' + innerWidth + 'x' + innerHeight")}`);
  const offered = await js(`[...document.querySelectorAll("button")].map((b) => b.innerText.replace(/\\s+/g, " ").trim()).filter((s) => /^(Claude|GPT|Gemini)/.test(s)).join(", ")`);
  say(`offered: ${offered}`);
  await js(`[...document.querySelectorAll("button")].find((b) => b.innerText.trim() === "Claude")?.click()`);
  const read = () => (fs.existsSync(log) ? fs.readFileSync(log, "utf8") : "");
  for (let i = 0; i < 40 && !/claude \[.*\] pid \d+/.test(read()); i++) await wait(1000);
  await wait(12000); // long enough for one that cannot live to be gone
  await shot("3-claude.png");
  screen("4-screen.png");
  const seen = read(), alive = /claude \[.*\] pid \d+/.test(seen) && !/claude \[.*\] exited/.test(seen);
  say(`the tab says: ${(await js(`document.querySelector(".page.on")?.innerText ?? ""`) ?? "").replace(/\s+/g, " ").trim().slice(0, 250)}`);
  const server = /server ready on/.test(seen) && !/server exited/.test(seen);
  say(`claude lives: ${alive}, server: ${server}`);
  ws.close();
  app.kill();
  await wait(2000);
  if (!alive) throw new Error("Claude Code did not start, or ended at once");
  if (!server) throw new Error("Focus's own server did not start, or ended");
  if (!/GPT(?! not)/.test(offered)) throw new Error("Codex, on the shell's PATH, is not seen");
})().then(() => 0, (e) => { say(`FAILED: ${e.message}`); return 1; }).then((code) => {
  fs.writeFileSync(path.join(out, "check.txt"), lines.join("\n") + "\n");
  const text = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;"), read = (n) => text(fs.readFileSync(path.join(out, n), "utf8"));
  const files = fs.readdirSync(out).filter((n) => !n.endsWith(".html")).sort();
  fs.writeFileSync(path.join(out, `check-${process.arch}.html`), `<!doctype html><meta charset="utf-8"><title>Focus on a Mac, ${process.arch}</title>` +
    files.map((n) => `<h3>${n}</h3>` + (n.endsWith(".png") ? `<img width="1200" src="data:image/png;base64,${fs.readFileSync(path.join(out, n), "base64")}">` : `<pre>${read(n)}</pre>`)).join("\n"));
  process.exit(code);
});
