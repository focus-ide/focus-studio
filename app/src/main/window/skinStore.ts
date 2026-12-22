// Skins: the built-in ones (resources/skins packaged, app/skins in development) and the user's own (<userData>/skins),
// watched so an edited one is shown at once.
import { app, BrowserWindow, ipcMain, shell } from "electron";
import * as fs from "fs";
import * as path from "path";
import { pathToFileURL } from "url";
import { log } from "../core/log";
import { builtinSkinsDir } from "../core/paths";
import { loadStrings } from "../core/strings";

// Each skin is a folder: skin.json + skin.css, textures are optional files next to them. SKINS.md next to the built-in
// skins describes the format for users (and their Claude) who make their own.

interface SkinInfo {
  id: string; name: string | Record<string, string>; order: number; css: string; cssText?: string; preview?: string; user?: boolean; light?: boolean;
  textures: { window?: string; panel?: string; pattern?: string };
}

const userSkinsDir = () => path.join(app.getPath("userData"), "skins");
/** User skins wear "user-<folder>": they never collide with the built-in ids. */
const USER_SKIN = "user-";

/** The user skins folder, with a short README on first start. */
function ensureUserSkinsDir(): string {
  const dir = userSkinsDir();
  try {
    fs.mkdirSync(dir, { recursive: true });
    const readme = path.join(dir, "README.md");
    if (!fs.existsSync(readme)) {
      // In the UI language: the text is in app/i18n (skin.readme*).
      const s = loadStrings(), b = builtinSkinsDir();
      fs.writeFileSync(readme, [
        `# ${s["skin.readmeTitle"]}`, "", s["skin.readmeBody"], "",
        `- ${s["skin.readmeFormat"]}: ${path.join(b, "SKINS.md")}`,
        `- ${s["skin.readmeBuiltin"]}: ${b}`, "",
      ].join("\n"));
    }
  } catch (e) { log(`skins folder: ${e}`); }
  return dir;
}

/** A user skin.css: its [data-skin="..."] selectors get the skin's own id (a copied built-in works as it is), relative
 *  url()s point into its folder. */
function userSkinCss(text: string, id: string, dir: string): string {
  return text
    .replace(/\[\s*data-skin\s*=\s*(["']?)[^\]"']*\1\s*\]/g, `[data-skin="${id}"]`)
    .replace(/url\(\s*(["']?)(?![a-z][\w+.-]*:|\/|#)([^"')]+)\1\s*\)/gi, (_m, _q, rel: string) => `url("${pathToFileURL(path.join(dir, rel.trim())).href}")`);
}

function readSkins(root: string, user: boolean): SkinInfo[] {
  const out: SkinInfo[] = [];
  let dirs: string[] = [];
  try { dirs = fs.readdirSync(root); } catch { return out; }
  for (const d of dirs) {
    const dir = path.join(root, d);
    try {
      const meta = JSON.parse(fs.readFileSync(path.join(dir, "skin.json"), "utf8").replace(/^﻿/, ""));
      const cssFile = path.join(dir, "skin.css");
      if (!fs.existsSync(cssFile)) continue;
      // A texture or preview counts only if its file is really there; user files carry their time (an edit reloads them).
      const file = (f: unknown) => {
        if (typeof f !== "string" || !f || !fs.existsSync(path.join(dir, f))) return undefined;
        const url = pathToFileURL(path.join(dir, f)).href;
        return user ? `${url}?v=${Math.round(fs.statSync(path.join(dir, f)).mtimeMs)}` : url;
      };
      // Default picture names: bg.png (window background), panel.png (panels); pattern only when named.
      const tex = { window: "bg.png", panel: "panel.png", ...(meta.textures ?? {}) };
      const id = user ? USER_SKIN + d.replace(/[^\w-]/g, "_") : d;
      // Built-ins: name = i18n key; user skins: a plain string or { "ru": "...", "en": "..." }.
      const name = typeof meta.name === "string" || (meta.name && typeof meta.name === "object") ? meta.name : d;
      out.push({
        id, name, order: Number(meta.order ?? 100), css: pathToFileURL(cssFile).href, preview: file(meta.preview), ...(meta.light === true ? { light: true } : {}),
        textures: { window: file(tex.window), panel: file(tex.panel), pattern: file(tex.pattern) },
        ...(user ? { user: true, cssText: userSkinCss(fs.readFileSync(cssFile, "utf8").replace(/^﻿/, ""), id, dir) } : {}),
      });
    } catch { /* not a skin */ }
  }
  return out.sort((a, b) => a.order - b.order || a.id.localeCompare(b.id));
}

let skinsSent = ""; // the list the windows have (JSON)
/** Built-in skins, then the user's own. */
export function listSkins(): SkinInfo[] {
  const list = [...readSkins(builtinSkinsDir(), false), ...readSkins(userSkinsDir(), true)];
  skinsSent = JSON.stringify(list);
  return list;
}

/** Rescan the skins; when anything changed, every window gets the new list (user skins apply without a restart). */
function rescanSkins() {
  const before = skinsSent, list = listSkins();
  if (skinsSent === before) return;
  for (const w of BrowserWindow.getAllWindows()) if (!w.isDestroyed()) w.webContents.send("skins-changed", list);
}

/** Watch the user skins folder: an edit (by the user or their Claude) shows at once. */
let skinsWatcher: fs.FSWatcher | undefined, skinsTimer: NodeJS.Timeout | undefined;
export function watchUserSkins() {
  try {
    skinsWatcher = fs.watch(ensureUserSkinsDir(), { recursive: true }, () => {
      clearTimeout(skinsTimer);
      skinsTimer = setTimeout(rescanSkins, 300);
    });
    skinsWatcher.on("error", () => { skinsWatcher?.close(); skinsWatcher = undefined; });
  } catch (e) { log(`skins watch: ${e}`); }
}

export function registerSkinsIpc() {
  // A skin menu opened: rescan (the watcher may have missed an edit or lost a deleted folder).
  ipcMain.handle("skins-rescan", () => { if (!skinsWatcher) watchUserSkins(); rescanSkins(); });
  ipcMain.handle("skins-open-folder", () => shell.openPath(ensureUserSkinsDir()));
}
