// Where the app's own files are: in the packaged app its resources, in development the repository.
import { app } from "electron";
import * as path from "path";

/** The app folder (static/, i18n/, out/); this file runs from out/main/core. */
export const appRoot = path.resolve(__dirname, "..", "..", "..");

/** View folders (each has view.json + view.js). */
export function viewRoots(): string[] {
  return app.isPackaged
    ? [path.join(process.resourcesPath, "views")]
    : [path.join(appRoot, "views"), path.resolve(appRoot, "..", "views")];
}

/** The plugins that come with Focus: plugins/workflow has its schemes and their help. */
export const builtinPluginsDir = () => (app.isPackaged ? path.join(process.resourcesPath, "plugins") : path.join(appRoot, "plugins"));

export const builtinSkinsDir = () => (app.isPackaged ? path.join(process.resourcesPath, "skins") : path.join(appRoot, "skins"));

export function serverDir(): string {
  // packaged: <resources>/server; dev: <repo>/server beside the app folder
  if (process.env.FOCUS_SERVER_DIR) return process.env.FOCUS_SERVER_DIR;
  return app.isPackaged ? path.join(process.resourcesPath, "server") : path.resolve(appRoot, "..", "server");
}

export const guideDir = () => (app.isPackaged ? path.join(process.resourcesPath, "resources-guide") : path.join(appRoot, "resources-guide"));
