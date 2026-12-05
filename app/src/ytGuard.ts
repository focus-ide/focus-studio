// Main-process side of the YouTube mini-player (renderer: src/youtube.ts).
import { shell, type BrowserWindow } from "electron";

/**
 * The embed player refuses a page that sends no Referer ("error 153"), and a file:// page sends none. YouTube asks
 * apps to name themselves in the Referer as https://<app id>; Focus's app id is app.focus.studio.
 */
export const YT_REFERER = "https://app.focus.studio/";
const EMBED_URLS = ["https://www.youtube-nocookie.com/embed/*", "https://www.youtube.com/embed/*"];

/** Referer for the embed player; links opened from the player (logo, "watch on YouTube") go to the browser. */
export function installYoutubeGuard(w: BrowserWindow) {
  w.webContents.session.webRequest.onBeforeSendHeaders({ urls: EMBED_URLS }, (d, cb) => {
    const headers = { ...d.requestHeaders };
    if (!Object.keys(headers).some((k) => k.toLowerCase() === "referer")) headers.Referer = YT_REFERER;
    cb({ requestHeaders: headers });
  });
  // No new Electron windows: web links open in the default browser, anything else is refused.
  w.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) void shell.openExternal(url);
    return { action: "deny" };
  });
  w.webContents.on("will-navigate", (e, url) => {
    if (!/^https?:\/\//i.test(url)) return;
    e.preventDefault();
    void shell.openExternal(url);
  });
}
