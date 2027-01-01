// The interface's texts: app/i18n/<lang>.json, in the system's language or the one chosen in the settings (English when
// Focus does not speak the system's, and for keys a language lacks).
import { app, ipcMain } from "electron";
import * as fs from "fs";
import * as path from "path";
import { win } from "./appState";
import { log } from "./log";
import { appRoot } from "./paths";
import { loadSettings, saveSettings } from "./settings";

let stringsCache: Record<string, string> | undefined;

export function loadStrings(): Record<string, string> {
  if (stringsCache) return stringsCache;
  // Chosen language, else the system: Russian if the system lists it among preferred languages (the Windows UI may be
  // English); anything else -> English.
  const chosen = process.env.FOCUS_LANG || loadSettings().lang;
  const prefs = [...app.getPreferredSystemLanguages(), app.getLocale()].filter(Boolean).map((l) => l.toLowerCase());
  const lang = chosen === "ru" || chosen === "en" ? chosen
    : prefs.some((l) => l.startsWith("ru")) ? "ru" : "en";
  log(`ui language: ${lang} (system: ${prefs.join(", ")})`);
  const read = (l: string) => {
    try { return JSON.parse(fs.readFileSync(path.join(appRoot, "i18n", `${l}.json`), "utf8").replace(/^\uFEFF/, "")); } catch { return {}; }
  };
  stringsCache = { ...read("en"), ...(lang === "en" ? {} : read(lang)), _lang: lang }; // missing keys fall back to English
  return stringsCache!;
}

/** Main-process string by key with {name} substitutions. */
export function tr(key: string, vars?: Record<string, string | number>): string {
  let s = loadStrings()[key] ?? key;
  if (s.includes("|") && vars && typeof vars.n === "number") {
    const forms = s.split("|");
    const cat = new Intl.PluralRules(uiLang()).select(vars.n);
    const idx = forms.length >= 3 ? ({ one: 0, few: 1, many: 2, other: 2 } as Record<string, number>)[cat] ?? 2 : cat === "one" ? 0 : 1;
    s = forms[Math.min(idx, forms.length - 1)];
  }
  if (vars) for (const [k, v] of Object.entries(vars)) s = s.split(`{${k}}`).join(String(v));
  return s;
}

/** The interface's language. */
export const uiLang = () => loadStrings()._lang;

export function registerLanguageIpc() {
  ipcMain.handle("lang-get", () => ({ chosen: loadSettings().lang ?? "system", active: uiLang() }));
  // Another language: the page is loaded again and asks for its texts anew. The tabs and their AIs live in this process and
  // go on; the page gives its list of tabs and the drafts as it goes, as at a close.
  ipcMain.handle("lang-set", (_e, v: string) => {
    const before = uiLang();
    saveSettings({ lang: v });
    stringsCache = undefined;
    if (uiLang() === before) return false;
    win?.webContents.reload();
    return true;
  });
}
