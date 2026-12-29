// Focus's settings (userData/settings.json): their shape, reading and saving.
import { app, ipcMain } from "electron";
import * as fs from "fs";
import * as path from "path";
import type { GrabKey, MemberKind, PauseLines, SubInfo } from "../../tabTypes";
import { log } from "./log";
import { readJson, writeSafe } from "./safeFile";

/** Language chosen in Settings → General: "system" | "ru" | "en" (userData/settings.json). */
const settingsFile = () => path.join(app.getPath("userData"), "settings.json");
/** The file is on users' disks, so its keys keep the names they were given (duoVersions, duoLayout). */
interface Settings {
  lang?: string; autoUpdate?: boolean; workDir?: string; claudeGuide?: boolean; iconVersion?: string; lastSkin?: string;
  /** Versions: each tab's folder a local git repository with a version per finished stage (off unless turned on). */
  duoVersions?: boolean;
  /** The two halves and frames of the tab arranged last: a new tab opens with them. */
  duoLayout?: unknown;
  /** The AI settled last in a new tab: the next one opened without a choice gets it. */
  lastKind?: MemberKind;
  /** The subscription chosen last for each kind of AI ("": the computer's own login). */
  lastSub?: Partial<Record<MemberKind, string>>;
  /** The subscriptions added in the settings; with an empty id: the name and icon of the computer's own login. */
  aiSubs?: SubInfo[];
  /** The CLIs do not ask about the tabs' own folders, which Focus makes empty (tabTrusted): on unless turned off. */
  trustTabs?: boolean;
  /** What ChatGPT needs beyond its folders it asks the person, not Codex's automatic reviewer (codexMode). */
  gptAsks?: boolean;
  /** The key held over the result for "Frame to chat" (alt when not said). */
  grabKey?: GrabKey;
  /** The names given to AIs last, in any tab. */
  lastNames?: string[];
  /** An AI near the end of its usage limits is paused until they renew: everywhere, unless turned off (pauseLines). */
  pauses?: PauseLines;
  /** The same before each limit had a setting of its own: read while there is no `pauses`. */
  autoPause?: boolean;
  /** The person has written to an AI at least once: the first hints are over. */
  started?: boolean;
  /** The https address of a folder with trial builds: this computer is offered them too. Written by hand, not shown. */
  trialUpdates?: string;
  /** Voice input: the model that is used, of those downloaded (voiceModels.ts). */
  voiceModel?: string;
  /** The experts that are switched off, by their ids. */
  expertsOff?: string[];
  /** AIs outside of Focus may ask the experts (off unless turned on). */
  outsideExperts?: boolean;
  /** Focus's own crashes sent to its developers on their own (on unless turned off). */
  crashReports?: boolean;
}
let settingsGood: Settings | undefined; // as read last in this run
export function loadSettings(): Settings {
  const r = readJson<Settings>(settingsFile());
  if (r.value) settingsGood = r.value;
  return r.value ?? (r.missing ? {} : settingsGood ?? {});
}
/** The tabs' own folders are trusted unless the person turned that off in the settings. */
export const trustsTabs = () => loadSettings().trustTabs !== false;
/** Versions (git in each tab's folder) are off unless the user turned them on in the settings. */
export const versionsOn = () => loadSettings().duoVersions === true;
export function saveSettings(s: Settings) {
  fs.mkdirSync(path.dirname(settingsFile()), { recursive: true });
  writeSafe(settingsFile(), JSON.stringify({ ...loadSettings(), ...s }, null, 2));
}

export function registerSettingsIpc() {
  ipcMain.handle("trust-tabs-get", () => trustsTabs());
  ipcMain.handle("trust-tabs-set", (_e, on: boolean) => { saveSettings({ trustTabs: on === true }); log(`the tabs' folders: ${on === true ? "trusted" : "asked about"}`); });
}
