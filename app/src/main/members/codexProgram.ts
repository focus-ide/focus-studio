// The Codex program: where it is, its own configuration, the models it offers.
import { ipcMain } from "electron";
import * as fs from "fs";
import * as path from "path";
import { type MemberId, saveTabState, tabState } from "../chat/chatState";
import { isWin } from "../core/env";
import { log } from "../core/log";
import { commonBinDirs, findExecutable } from "../core/processes";
import { loadSettings, saveSettings } from "../core/settings";
import { memberOf } from "../tabs/tabs";
import { geminiModels } from "./geminiProgram";
import { grokModels } from "./grokProgram";
import { showMember } from "./memberState";
import { cliEnv } from "./startCommon";
import { codexHome, subOf, subs } from "./subscriptions";
import { flush, memberSend } from "./terminalInput";

let codexExe: string | null | undefined, codexAsked = 0;
/** codex in PATH, else the one inside the Codex app (Windows Store; its folder carries the version). */
export function findCodex(): string | null {
  if (codexExe ? fs.existsSync(codexExe) : codexExe === null && Date.now() - codexAsked < 60_000) return codexExe ?? null; // none: asked again later
  codexAsked = Date.now();
  const found = findExecutable("codex", commonBinDirs);
  if (found && !/\.(cmd|bat)$/i.test(found)) return (codexExe = found);
  if (isWin) try {
    const loc = (require("child_process").execFileSync("powershell", ["-NoProfile", "-NonInteractive", "-Command",
      "(Get-AppxPackage OpenAI.Codex).InstallLocation"], { encoding: "utf8", windowsHide: true, timeout: 20_000 }) as string)
      .split(/\r?\n/)[0].trim();
    const exe = loc && path.join(loc, "app", "resources", "codex.exe");
    if (exe && fs.existsSync(exe)) return (codexExe = exe);
  } catch { /* no Codex app */ }
  return (codexExe = found ?? null);
}

/** Whether codex is on the computer, by its files alone (findCodex asks PowerShell for the app's folder; the app's data
 *  folder tells of it at once). One that has come since findCodex looked is looked for again. */
export function codexIsHere(): boolean {
  const local = process.env.LOCALAPPDATA;
  let here = !!findExecutable("codex", commonBinDirs);
  if (!here && isWin && local) try { here = fs.readdirSync(path.join(local, "Packages")).some((n) => /^OpenAI\.Codex_/i.test(n)); } catch { /* no Store apps */ }
  if (here && codexExe === null) codexExe = undefined;
  return here;
}

// sub: the subscription a ChatGPT works under, each with a config of its own.

/** The model and effort of the user's own Codex config (read only, never written): what Codex runs without our flags. */
export function codexConfigModel(sub?: string): { model?: string; effort?: string } {
  try {
    const top = fs.readFileSync(path.join(codexHome(sub), "config.toml"), "utf8").split(/^\s*\[/m)[0]; // before any [table]
    const val = (k: string) => new RegExp(`^\\s*${k}\\s*=\\s*["']([^"'\\r\\n]+)["']`, "m").exec(top)?.[1];
    return { model: val("model"), effort: val("model_reasoning_effort") };
  } catch { return {}; }
}

/** The lines of one table of the person's own Codex config ("": those before the first table). */
function codexOwn(table: string, sub?: string): string {
  try {
    const text = fs.readFileSync(path.join(codexHome(sub), "config.toml"), "utf8");
    if (!table) return text.split(/^\s*\[/m, 1)[0];
    return new RegExp(`^\\s*\\[${table}\\]\\s*$([\\s\\S]*?)(?=^\\s*\\[[^\\]\\n]+\\]\\s*$|(?![\\s\\S]))`, "m").exec(text)?.[1] ?? "";
  } catch { return ""; }
}
/** The folders the person's own Codex config lets it write in: Focus's list for a launch would replace them. */
export function codexOwnRoots(sub?: string): string[] {
  const list = /^\s*writable_roots\s*=\s*\[([^\]]*)\]/m.exec(codexOwn("sandbox_workspace_write", sub))?.[1] ?? "";
  try { return [...list.matchAll(/"((?:[^"\\]|\\.)*)"|'([^']*)'/g)].map((x) => (x[2] !== undefined ? x[2] : JSON.parse(`"${x[1]}"`) as string)); }
  catch { return []; }
}
/** Codex makes memories from its conversations (off unless the person turns it on). */
export const codexOwnMemories = (sub?: string) => /^\s*memories\s*=\s*true/m.test(codexOwn("features", sub)) || /^\s*features\.memories\s*=\s*true/m.test(codexOwn("", sub));
/** The person's own Codex config says who answers its questions: that stands. */
const codexOwnAsks = (sub?: string) => /^\s*(approvals_reviewer|approval_policy)\s*=/m.test(codexOwn("", sub));

/** For a launch that leaves the person's Codex config out: what it says of the computer itself - where the login is kept, which kind of Windows sandbox is set up. */
export const codexOwnGround = (sub?: string): { login?: string; sandbox?: string } => ({ login: /^\s*cli_auth_credentials_store\s*=\s*["'](\w+)["']/m.exec(codexOwn("", sub))?.[1],
  sandbox: /^\s*sandbox\s*=\s*["'](\w+)["']/m.exec(codexOwn("windows", sub))?.[1] });

/** Codex only reads in a folder without git, as a tab's own is, and asks for every change: here it works in the tab's
 *  folder and the projects (workDirs) without a question; the rest of the disk and the network stay closed. On Windows it
 *  does so only with its Windows sandbox on; the kind taken here needs no administrator. What it asks beyond that (another
 *  folder, the network, a project's .git) goes to Codex's own automatic reviewer, or to the person if the settings say so.
 *  What the person's own config says of any of these stands. */
export function codexMode(sub?: string): string[] {
  const top = codexOwn("", sub), own = /^\s*(sandbox_mode|default_permissions)\s*=/m.test(top), win = /^\s*sandbox\s*=/m.test(codexOwn("windows", sub)) || /^\s*windows(\.sandbox)?\s*=/m.test(top);
  return [...(own ? [] : ["-c", `sandbox_mode="workspace-write"`]), ...(own || win || !isWin ? [] : ["-c", `windows.sandbox="unelevated"`]),
    ...(codexOwnAsks(sub) ? [] : ["-c", `approvals_reviewer="${loadSettings().gptAsks ? "user" : "auto_review"}"`])];
}

/** A model an AI's program offers: slug, full name with version, effort levels, the default level, what it takes in; runs: the id
 *  behind an alias (Claude's "opus"). */
export interface CodexModel { slug: string; name: string; efforts: string[]; def?: string; input: string[]; runs?: string }
const codexModelLists = new Map<string, Promise<CodexModel[]>>();
/** The models Codex offers under a subscription ("codex debug models"), asked once per app start. */
export function codexModels(sub?: string): Promise<CodexModel[]> {
  const known = codexModelLists.get(sub ?? "");
  if (known) return known;
  const asked = new Promise<CodexModel[]>((resolve) => {
    const exe = findCodex();
    if (!exe) { resolve([]); return; }
    require("child_process").execFile(exe, ["debug", "models"], { env: cliEnv({ kind: "codex", sub }), encoding: "utf8", windowsHide: true, timeout: 60_000, maxBuffer: 64 << 20 },
      (err: Error | null, out: string) => {
        let list: CodexModel[] = [];
        try {
          const j = JSON.parse(out), all: any[] = Array.isArray(j) ? j : Array.isArray(j?.models) ? j.models : [];
          // a readable full name: "GPT-6.3-Astra" -> "GPT-6.3 Astra"; from the slug when there is no display name
          const nice = (s: string) => s.replace(/^gpt-/i, "GPT-").replace(/^(GPT-[\d.]+)-(?=[a-z])/i, "$1 ")
            .replace(/(^|[\s-])([a-z])/g, (_m, a: string, b: string) => a + b.toUpperCase());
          list = all.filter((m) => m && typeof m.slug === "string" && m.visibility !== "hide").map((m) => ({
            slug: m.slug,
            name: nice(String(m.display_name || m.slug)),
            efforts: (Array.isArray(m.supported_reasoning_levels) ? m.supported_reasoning_levels : [])
              .map((x: any) => String(x?.effort ?? "")).filter(Boolean),
            def: typeof m.default_reasoning_level === "string" ? m.default_reasoning_level : undefined,
            input: Array.isArray(m.input_modalities) ? m.input_modalities.map(String) : [],
          }));
        } catch { if (err) log(`codex debug models: ${err.message}`); }
        if (!list.length) codexModelLists.delete(sub ?? ""); // asked again next time
        resolve(list);
      });
  });
  codexModelLists.set(sub ?? "", asked);
  return asked;
}

/** The person picked a model and effort for an AI: kept with the tab, applied now (or once it is free). */
function setModel(id: string, agent: MemberId, model: string, effort: string) {
  const m = memberOf(id, agent);
  model = model.trim(); effort = effort.trim();
  if (!m || !/^[\w.\-\[\]]+$/.test(model) || !/^\w+$/.test(effort)) return;
  const st = tabState(id), was = st.models?.[agent];
  (st.models ??= {})[agent] = { model, effort };
  saveTabState(id);
  if (!m.pty) return; // its next start takes them
  if (m.kind === "claude") {
    // Claude takes them between turns (its inbox waits for a free moment)
    if (was?.model !== model) memberSend(m, `/model ${model}`);
    if (was?.effort !== effort) memberSend(m, `/effort ${effort}`);
    return;
  }
  m.switchTo = { model, effort };
  flush(m);
  showMember(m); // still waiting: it is working (or starting); shown on its button until it is switched
}

export function registerModelIpc() {
  // the model menus of the chat's strip: Codex's, Gemini's and Grok's models (asked once per start), the picks kept with the tab
  ipcMain.handle("codex-models", (_e, sub?: string) => codexModels(sub && subOf("codex", String(sub)) ? String(sub) : undefined));
  // Settings -> Working with AI: ChatGPT asks the person; own: the person's Codex config decides it instead, under every subscription
  ipcMain.handle("gpt-asks-get", () => ({ on: loadSettings().gptAsks === true, own: [undefined, ...subs().filter((x) => x.kind === "codex" && x.id).map((x) => x.id)].every((x) => codexOwnAsks(x)) }));
  ipcMain.handle("gpt-asks-set", (_e, on: boolean) => { saveSettings({ gptAsks: on === true }); log(`ChatGPT asks ${on === true ? "the person" : "its automatic reviewer"}`); });
  ipcMain.handle("gemini-models", () => geminiModels());
  ipcMain.handle("grok-models", () => grokModels());
  ipcMain.handle("member-models", (_e, id: string) => tabState(String(id)).models ?? {});
  ipcMain.on("member-set-model", (_e, id: string, agent: string, model: string, effort: string) =>
    setModel(String(id), String(agent), String(model ?? ""), String(effort ?? "")));
}
