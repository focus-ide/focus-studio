// Self-tests of a running Focus: --screenshot <file> and the --selftest-* arguments beside it. They edit projects only in the
// temporary folder, and end the app.
import { app, ipcMain } from "electron";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { win } from "../core/appState";
import { argValue } from "../core/env";
import { projectKey } from "../core/folders";
import { log } from "../core/log";
import { sleep } from "../core/processes";
import * as G from "../git/git";
import { jumpTo } from "../git/jump";
import { accountsFor, loadAccounts, parseRemote, saveAccount } from "../projects/accounts";
import { deleteAccount, pickAccount } from "../projects/projectAccounts";
import { saveImage } from "../projects/projectFiles";
import { servers } from "../servers/servers";
import { titleOf } from "../tabs/tabTitle";
import { type Tab, tabs } from "../tabs/tabs";
import { firstOf, mcpCall, pidLine, plain, runHook, snap, waitFor } from "./selftestTools";

/** Edit a TEMP copy of a project the way claude would, with its hooks. Spec: "file:Method". */
async function selftestEdit(tab: Tab, item: string, sessionId: string, mark?: string) {
  const project = path.resolve(tab.project);
  if (!project.toLowerCase().startsWith(path.resolve(os.tmpdir()).toLowerCase())) {
    log("selftest-edit refused: project is not in the temp folder");
    return;
  }
  const [rel, method] = item.split(":");
  const abs = path.join(project, rel);
  const payload = (event: string) => ({
    session_id: sessionId, cwd: project, hook_event_name: event, tool_name: "Edit",
    tool_input: { file_path: abs, old_string: "", new_string: "" },
  });
  await runHook(tab, "pre", payload("PreToolUse"));

  const text = fs.readFileSync(abs, "utf8");
  const nl = text.includes("\r\n") ? "\r\n" : "\n";
  const lines = text.split(nl);
  const decl = lines.findIndex((l) => new RegExp(`\\b${method}\\s*\\(`).test(l) && !/;\s*$/.test(l));
  const ret = lines.findIndex((l, i) => i > decl && /^\s*return\b/.test(l));
  if (decl < 0 || ret < 0) { log(`selftest-edit: ${method} not found in ${rel}`); return; }
  const indent = lines[ret].match(/^\s*/)![0];
  lines[ret] = lines[ret] + " // focus: checked";
  lines.splice(ret, 0, `${indent}// focus selftest: edited ${method}`, `${indent}var focusProbe = 0;`);
  fs.writeFileSync(abs, lines.join(nl));
  await runHook(tab, "post", payload("PostToolUse"));
  log(`selftest-edit [${tab.id}, session ${sessionId}]: ${rel} ${method} at line ${ret + 1}`);

  const r = await mcpCall(tab.port, tab.id, "tools/call", {
    name: "annotate_change",
    arguments: { file: rel, line: ret + 1, why: `проверка вкладки ${titleOf(tab)}: правка ${method}`, marks: mark ? [mark] : [] }, // i18n-ignore (self-test)
  }, 10);
  log(`selftest annotate [${tab.id}]: ${r.result?.content?.[0]?.text ?? JSON.stringify(r)}`);
}

/** Live check with real claude: multi-line request + image through the input panel, edit lands on the map. */
async function liveFlow(tab: Tab, spec: string, wc: Electron.WebContents) {
  if (!path.resolve(tab.project).toLowerCase().startsWith(path.resolve(os.tmpdir()).toLowerCase())) {
    log("selftest-live refused: project is not in the temp folder");
    return;
  }
  const m = firstOf(tab), [rel, method] = spec.split(":");
  const abs = path.join(tab.project, rel);
  const before = fs.readFileSync(abs, "utf8");

  await waitFor("claude prompt", () => /for shortcuts|bypass|accept edits/i.test(plain(m.output)), 90_000);
  await sleep(2500);

  // Image comes via env: some argv values crash Chromium start-up.
  const img = process.env.FOCUS_SELFTEST_IMAGE;
  const text = `Добавь комментарий-строку в начало метода ${method} в файле ${rel}.\n` + // i18n-ignore (self-test)
    `Текст комментария: // Focus: проверка панели ввода\n` + // i18n-ignore (self-test)
    `Картинку ниже просто назови одним словом в ответе, больше ничего не делай.`; // i18n-ignore (self-test)
  const mark = m.output.length;
  wc.send("selftest-input", { tab: tab.id, text, image: img ? saveImage(fs.readFileSync(img), path.extname(img).slice(1)) : undefined });
  log("selftest-live: request sent through the input panel");

  await waitFor("[Image #1] in claude", () => /\[Image #1\]/.test(plain(m.output.slice(Math.max(0, mark - 2000)))), 20_000)
    .then((ok) => log(`selftest-live: image placeholder ${ok ? "seen" : "NOT seen"}`));
  const edited = await waitFor("file edit", () => fs.readFileSync(abs, "utf8") !== before, 240_000);
  log(`selftest-live: file ${edited ? "edited" : "NOT edited"}`);
  // Let claude finish (annotate_change) and the map animate in.
  await waitFor("claude idle", () => !/esc to interrupt/i.test(plain(m.output.slice(-3000))), 120_000);
  await sleep(4000);
  const cards = await wc.executeJavaScript(`window.__focusCards ? window.__focusCards(${JSON.stringify(tab.id)}) : -1`);
  log(`selftest-live: change cards on this tab's map: ${cards}`);
}

/** Live check: a request through the input panel; done when claude stays idle for a while. */
async function askFlow(tab: Tab, prompt: string, wc: Electron.WebContents) {
  if (!path.resolve(tab.project).toLowerCase().startsWith(path.resolve(os.tmpdir()).toLowerCase())) {
    log("selftest-ask refused: project is not in the temp folder");
    return;
  }
  const m = firstOf(tab);
  await waitFor("claude prompt", () => /for shortcuts|accept edits/i.test(plain(m.output)), 90_000);
  await sleep(2500);
  wc.send("selftest-input", { tab: tab.id, text: prompt });
  log("selftest-ask: request sent through the input panel");
  const busy = () => /esc to interrupt/i.test(plain(m.output.slice(-3000)));
  await waitFor("claude busy", busy, 30_000);
  const end = Date.now() + 300_000;
  let idleSince = 0;
  while (Date.now() < end) {
    if (busy()) idleSince = 0;
    else if (!idleSince) idleSince = Date.now();
    else if (Date.now() - idleSince > 8000) break;
    await sleep(500);
  }
  await sleep(3000);
  const st = await wc.executeJavaScript(`window.__focusCardStatus ? window.__focusCardStatus(${JSON.stringify(tab.id)}) : ""`);
  log(`selftest-ask: cards on the map: ${st}`);
}

async function screenshotFlow(file: string, firstTab: string) {
  // Called once the first tab reported ready (terminal output, panel, server link).
  const wc = win!.webContents;
  const t1 = tabs.get(firstTab)!;

  const tools = await mcpCall(t1.port, t1.id, "tools/list", {}, 2);
  log(`selftest tools: ${tools.result?.tools?.map((t: any) => t.name).join(", ")}`);

  const live = argValue("--selftest-live"), resumeKey = argValue("--selftest-resume"), jumpKey = argValue("--selftest-jump");
  // --selftest-live "file:Method" [--selftest-image x.png]: real claude, request typed into the input panel.
  if (live) { await liveFlow(t1, live, wc); await snap(wc, file); }
  // --selftest-ask 1: send FOCUS_SELFTEST_PROMPT through the input panel, wait until claude is done.
  else if (argValue("--selftest-ask")) { await askFlow(t1, process.env.FOCUS_SELFTEST_PROMPT ?? "", wc); await snap(wc, file); }
  else if (argValue("--selftest-accounts")) await accountsFlow(file, wc);
  else if (resumeKey) await resumeFlow(file, resumeKey, wc);
  else if (jumpKey) await jumpFlow(file, jumpKey, wc);
  else await windowFlow(file, t1, wc);
  log(pidLine());
  app.quit();
}

/** --selftest-accounts: remote URL parsing (incl. ssh aliases) and the account choice; no network requests. */
async function accountsFlow(file: string, wc: Electron.WebContents) {
  for (const a of loadAccounts()) deleteAccount(a.id);
  saveAccount({ host: "bitbucket", label: "Личный", login: "me@example.invalid", owner: "", token: "t2" }); // i18n-ignore (self-test)
  saveAccount({ host: "github", label: "GitHub", login: "me", owner: "", token: "t3" });
  const urls = [
    "ssh://git@bitbucket.org/myspace/tool.git", "git@github.com:me/focus.git", "https://github.com/me/focus",
  ];
  for (const url of urls) {
    const r = await parseRemote(url);
    const fit = r ? accountsFor(r).map((a) => a.label).join(", ") : "";
    const chosen = r ? pickAccount("C:/nonexistent-project", r)?.label ?? "спросить" : "-"; // i18n-ignore (self-test)
    log(`selftest remote ${url} -> ${r ? `${r.host} ${r.owner}/${r.repo}` : "не распознан"}; подходят: [${fit}]; выбор: ${chosen}`); // i18n-ignore (self-test)
  }
  await sleep(500);
  await wc.executeJavaScript(`window.__focusSettings && window.__focusSettings()`);
  await sleep(800);
  await snap(wc, file);
}

/** --selftest-resume <tab key>: a short talk in the tab, jump, then ask what it was: the AI works on as it was. */
async function resumeFlow(file: string, resumeKey: string, wc: Electron.WebContents) {
  const want = Number(process.env.FOCUS_SELFTEST_TABS ?? "1");
  await waitFor("tabs", () => [...tabs.values()].filter((t) => firstOf(t)?.pty).length >= want, 60_000);
  const t = tabs.get(resumeKey)!, m = firstOf(t);
  const talk = async (text: string) => {
    await waitFor("claude prompt", () => /for shortcuts|accept edits/i.test(plain(m.output.slice(-4000))), 90_000);
    await sleep(1500);
    const mark = m.output.length;
    wc.send("selftest-input", { tab: t.id, text });
    await waitFor("answer", () => /●|⏺/.test(plain(m.output.slice(mark))) && !/esc to interrupt/i.test(plain(m.output.slice(-2000))), 120_000);
    await sleep(3000);
    return plain(m.output.slice(mark));
  };
  await talk("Запомни кодовое слово: лимон. Ответь одним словом: ок."); // i18n-ignore (self-test)
  await waitFor("session id", () => !!m.session, 20_000);
  const pid = m.pty?.pid;
  log(`selftest resume: session ${m.session} at ${t.project}`);
  const err = await jumpTo(resumeKey);
  log(`selftest resume: jump ${err ? err.message + " " + (err.details ?? "") : "ok"}; now at ${t.project}; same process: ${m.pty?.pid === pid}`);
  m.output = "";
  const answer = await talk("Какое кодовое слово я просил запомнить? Ответь одним словом."); // i18n-ignore (self-test)
  log(`selftest resume: answer mentions лимон: ${/лимон/i.test(answer)}`); // i18n-ignore (self-test)
  await snap(wc, file);
}

/** --selftest-jump <tab key>: jump that tab into the main folder, log where everything ended up. */
async function jumpFlow(file: string, jumpKey: string, wc: Electron.WebContents) {
  const want = Number(process.env.FOCUS_SELFTEST_TABS ?? "1");
  await waitFor("tabs", () => [...tabs.values()].filter((t) => firstOf(t)?.pty).length >= want, 60_000);
  await sleep(2000);
  const pidsOf = () => [...tabs.values()].map((t) => `${t.id}:claude=${firstOf(t)?.pty?.pid},server=${servers.get(projectKey(t.project))?.proc.pid}`).join(" ");
  log(`selftest jump before: ${pidsOf()}`);
  const t0 = Date.now();
  const err = await jumpTo(jumpKey);
  log(`selftest jump after: ${pidsOf()}`);
  log(`selftest jump: ${err ? err.message + " " + (err.details ?? "") : "ok"} (${Date.now() - t0} ms)`);
  for (const t of tabs.values())
    log(`selftest tab ${t.id}: ${t.branch} thin=${t.thin} at ${t.project}; status: ${(await G.dirtyFiles(t.project)).join(" | ")}`);
  await sleep(5000);
  await snap(wc, file);
}

/** The window as it is, with an edit on the map first if asked, then with whatever FOCUS_SELFTEST_* asks to show. */
async function windowFlow(file: string, t1: Tab, wc: Electron.WebContents) {
  // --selftest-edit "a.cs:M1,b.cs:M2": first edit in tab 1, second in a new tab 2 (same folder, other session).
  const spec = argValue("--selftest-edit");
  if (spec) {
    const [e1, e2] = spec.split(",");
    await selftestEdit(t1, e1, "session-A", "CPU");
    if (e2) {
      const ready2 = new Promise<string>((resolve) => {
        const h = (_e: unknown, tabId: string) => { if (tabId !== t1.id) { ipcMain.off("renderer-ready", h); resolve(tabId); } };
        ipcMain.on("renderer-ready", h);
      });
      wc.send("selftest-new-tab");
      const id2 = await Promise.race([ready2, new Promise<string>((r) => setTimeout(() => r(""), 30_000))]);
      const t2 = tabs.get(id2);
      if (t2) {
        await selftestEdit(t2, e2, "session-B", "Network");
        await new Promise((r) => setTimeout(r, 2500));
        await snap(wc, file.replace(/\.png$/i, "-tab2.png"));
        wc.send("selftest-activate", t1.id);
      }
    }
    await new Promise((r) => setTimeout(r, 2500));
  }

  await wc.executeJavaScript(`window.__focusSelect && window.__focusSelect("")`);
  await new Promise((r) => setTimeout(r, 500));
  const sel = await mcpCall(t1.port, t1.id, "tools/call", { name: "get_selection", arguments: {} }, 4);
  log(`selftest get_selection [${t1.id}]: ${(sel.result?.content?.[0]?.text ?? JSON.stringify(sel)).slice(0, 200)}`);

  await new Promise((r) => setTimeout(r, 6000));
  await wc.executeJavaScript(`window.__focusPanel && window.__focusPanel("git")`); // the git frame open: its files are read below
  await sleep(1000);
  // FOCUS_SELFTEST_REVEAL=<file name>: click that file in the left panel (the view reveals its block).
  if (process.env.FOCUS_SELFTEST_REVEAL) {
    const deadline = Date.now() + 30_000;
    while (Date.now() < deadline && !(await wc.executeJavaScript(`document.querySelectorAll(".page.on .files-row").length`))) await sleep(500);
    const clicked = await wc.executeJavaScript(`(() => { const rows = [...document.querySelectorAll(".page.on .files-row")]; const r = rows.find((x) => x.textContent.includes(${JSON.stringify(process.env.FOCUS_SELFTEST_REVEAL)})); if (r) r.click(); return !!r; })()`);
    log(`selftest reveal click: ${clicked}`);
    await sleep(2500);
  }
  const filesDom = await wc.executeJavaScript(`(() => { const b = document.querySelector(".page.on .files-body"); return b ? b.children.length + " sections: " + b.innerText.replace(/\\s+/g, " ").slice(0, 300) : "no files panel"; })()`);
  log(`selftest files panel: ${filesDom}`);
  await snap(wc, file);
  // FOCUS_SELFTEST_SKINS=id,id,...: the same window in each skin (<file>-skin-<id>.png), plus text contrast per skin.
  for (const id of (process.env.FOCUS_SELFTEST_SKINS ?? "").split(",").map((x) => x.trim()).filter(Boolean)) {
    const ok = await wc.executeJavaScript(`window.__focusSkin ? window.__focusSkin(${JSON.stringify(id)}) : false`);
    await sleep(700);
    const contrast = await wc.executeJavaScript(`window.__focusContrast ? window.__focusContrast() : ""`);
    log(`selftest skin ${id}: ${ok ? "applied" : "NOT applied"}; contrast ${contrast}`);
    await snap(wc, file.replace(/\.png$/i, `-skin-${id}.png`));
  }
  // FOCUS_SELFTEST_PICKER=1: the projects window with the skin menu of the first project open (<file>-picker.png).
  if (process.env.FOCUS_SELFTEST_PICKER) {
    await wc.executeJavaScript(`window.__focusProjects && window.__focusProjects()`);
    await sleep(800);
    await wc.executeJavaScript(`(() => { const b = document.querySelector(".skin-btn"); if (b) b.click(); return !!b; })()`);
    await sleep(500);
    await snap(wc, file.replace(/\.png$/i, "-picker.png"));
  }
  // FOCUS_SELFTEST_ACTIVATE=<part>: make that git panel part active, snapshot again (<file>-active.png).
  if (process.env.FOCUS_SELFTEST_ACTIVATE) {
    const part = JSON.stringify(process.env.FOCUS_SELFTEST_ACTIVATE);
    const ok = await wc.executeJavaScript(`(() => { const p = document.querySelector('.page.on .gp[data-part=' + ${JSON.stringify(part)} + '] .gp-head'); if (p) p.click(); return !!p; })()`);
    await sleep(600);
    const rows = await wc.executeJavaScript(`[...document.querySelectorAll(".page.on .gp")].map((g) => g.dataset.part + "=" + g.getBoundingClientRect().height.toFixed(0) + "px/" + g.querySelectorAll(".files-row").length + "rows").join(" ")`);
    log(`selftest activate ${process.env.FOCUS_SELFTEST_ACTIVATE}: ${ok}; ${rows}`);
    // Hover the first file's last icon: row icons and the tooltip show up on the snapshot.
    const pt = await wc.executeJavaScript(`(() => { const r = document.querySelector('.page.on .gp.active .files-row'); if (!r) return null; const rr = r.getBoundingClientRect(); return { x: Math.round(rr.left + 40), y: Math.round(rr.top + rr.height / 2) }; })()`);
    if (pt) {
      wc.sendInputEvent({ type: "mouseMove", x: pt.x, y: pt.y });
      await sleep(250);
      const ic = await wc.executeJavaScript(`(() => { const b = [...document.querySelectorAll('.page.on .gp.active .files-row .ic')][1]; if (!b) return null; const r = b.getBoundingClientRect(); return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) }; })()`);
      if (ic) wc.sendInputEvent({ type: "mouseMove", x: ic.x, y: ic.y });
      await sleep(400);
    }
    await snap(wc, file.replace(/\.png$/i, "-active.png"));
  }
}

export function startScreenshotSelftest(file: string) {
  // The first tab created by the renderer drives the self-test.
  const first = new Promise<string>((resolve) => {
    const h = (_e: unknown, tabId: string) => { ipcMain.off("renderer-ready", h); resolve(tabId); };
    ipcMain.on("renderer-ready", h);
  });
  void first.then((id) => screenshotFlow(file, id));
}
