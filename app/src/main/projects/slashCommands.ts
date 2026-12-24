// The slash commands offered in the chat's input: Claude Code's own, the project's and the user's.
import { ipcMain } from "electron";
import * as fs from "fs";
import * as path from "path";
import { claudeHome } from "../members/subscriptions";
import { presentIn, type Tab, tabOf } from "../tabs/tabs";

interface SlashItem { name: string; description: string; source: string }

const builtinCommands: [string, string][] = [
  ["add-dir", "Add a working directory"], ["agents", "Manage subagents"], ["bug", "Report a bug"],
  ["clear", "Clear conversation history"], ["compact", "Compact the conversation"], ["config", "Open settings"],
  ["context", "Show context usage"], ["cost", "Show token usage and cost"], ["doctor", "Check the installation"],
  ["exit", "Exit Claude Code"], ["export", "Export the conversation"], ["help", "Show help"],
  ["hooks", "Manage hooks"], ["ide", "Manage IDE integrations"], ["init", "Create CLAUDE.md for the project"],
  ["login", "Sign in"], ["logout", "Sign out"], ["mcp", "Manage MCP servers"], ["memory", "Edit memory files"],
  ["model", "Choose the model"], ["permissions", "Manage tool permissions"], ["plugin", "Manage plugins"],
  ["pr-comments", "Show PR comments"], ["release-notes", "Show release notes"], ["resume", "Resume a conversation"],
  ["review", "Review a pull request"], ["rewind", "Rewind the conversation"], ["security-review", "Security review of changes"],
  ["status", "Show status"], ["statusline", "Set up the status line"], ["terminal-setup", "Set up terminal keys"],
  ["todos", "Show the todo list"], ["usage", "Show plan usage"], ["vim", "Toggle vim mode"],
];

/** YAML-ish front matter: name and description only. */
function frontMatter(text: string): { name?: string; description?: string; body: string } {
  const m = /^﻿?---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/.exec(text);
  if (!m) return { body: text };
  const get = (k: string) => {
    const r = new RegExp(`^${k}:\\s*(.*)$`, "m").exec(m[1]);
    return r ? r[1].trim().replace(/^["']|["']$/g, "") : undefined;
  };
  return { name: get("name"), description: get("description"), body: m[2] };
}

/** The user's own ones are those of the tab's Claudes, each by the subscription it works under. */
function listSlash(t: Tab): SlashItem[] {
  const project = t.home, claudes = presentIn(t).filter((m) => m.kind === "claude").map((m) => m.sub);
  const homes = [...new Set(claudes.length ? claudes : [undefined])].map((sub) => claudeHome(sub));
  const out: SlashItem[] = builtinCommands.map(([name, description]) => ({ name, description, source: "claude" }));
  const add = (item: SlashItem) => { if (!out.some((x) => x.name === item.name)) out.push(item); };
  const firstLine = (s: string) => s.split(/\r?\n/).map((l) => l.trim()).find((l) => l && !l.startsWith("#")) ?? "";
  const cmdDirs: [string, string][] = [[path.join(project, ".claude", "commands"), "project"], ...homes.map((d): [string, string] => [path.join(d, "commands"), "user"])];
  for (const [dir, source] of cmdDirs) {
    const walk = (d: string, prefix: string) => {
      let entries: fs.Dirent[] = [];
      try { entries = fs.readdirSync(d, { withFileTypes: true }); } catch { return; }
      for (const e of entries) {
        if (e.isDirectory()) walk(path.join(d, e.name), `${prefix}${e.name}:`);
        else if (e.name.endsWith(".md")) {
          try {
            const fm = frontMatter(fs.readFileSync(path.join(d, e.name), "utf8"));
            add({ name: prefix + e.name.slice(0, -3), description: fm.description ?? firstLine(fm.body).slice(0, 120), source });
          } catch { /* unreadable */ }
        }
      }
    };
    walk(dir, "");
  }
  const skillDirs: [string, string][] = [[path.join(project, ".claude", "skills"), "project skill"], ...homes.map((d): [string, string] => [path.join(d, "skills"), "skill"])];
  for (const [dir, source] of skillDirs) {
    let entries: string[] = [];
    try { entries = fs.readdirSync(dir); } catch { continue; }
    for (const name of entries) {
      try {
        const fm = frontMatter(fs.readFileSync(path.join(dir, name, "SKILL.md"), "utf8"));
        add({ name: fm.name ?? name, description: (fm.description ?? "").slice(0, 160), source });
      } catch { /* no SKILL.md */ }
    }
  }
  return out;
}

export function registerSlashIpc() {
  ipcMain.handle("list-slash", (_e, id: string) => listSlash(tabOf(id)));
}
