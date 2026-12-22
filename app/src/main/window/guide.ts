// The guide to Focus for Claude Code (resources-guide): kept as a skill in the user's Claude Code folder.
import { ipcMain } from "electron";
import * as crypto from "crypto";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { log } from "../core/log";
import { guideDir } from "../core/paths";
import { loadSettings, saveSettings } from "../core/settings";

const GUIDE_FILES = ["FOCUS_GUIDE.md", "SKILL.md"];

/** The user's Claude Code skill folder of Focus (CLAUDE_CONFIG_DIR is Claude Code's own config folder variable). */
const guideSkillDir = () => path.join(process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), ".claude"), "skills", "focus");

/** Settings -> General "Focus guide for Claude Code": on = keep the skill copied (updated when it changes), off = remove it. */
export function syncGuideSkill() {
  const dst = guideSkillDir();
  try {
    if (loadSettings().claudeGuide === false) {
      if (fs.existsSync(dst)) { fs.rmSync(dst, { recursive: true, force: true }); log(`guide skill removed: ${dst}`); }
      return;
    }
    const hash = (f: string) => (fs.existsSync(f) ? crypto.createHash("sha256").update(fs.readFileSync(f)).digest("hex") : "");
    for (const name of GUIDE_FILES) {
      const src = path.join(guideDir(), name);
      if (!fs.existsSync(src)) continue;
      if (hash(src) === hash(path.join(dst, name))) continue;
      fs.mkdirSync(dst, { recursive: true });
      fs.copyFileSync(src, path.join(dst, name));
      log(`guide skill updated: ${path.join(dst, name)}`);
    }
  } catch (e) { log(`guide skill: ${e}`); }
}

export function registerGuideIpc() {
  ipcMain.handle("guide-get", () => loadSettings().claudeGuide !== false);
  ipcMain.handle("guide-set", (_e, on: boolean) => { saveSettings({ claudeGuide: !!on }); syncGuideSkill(); });
}
