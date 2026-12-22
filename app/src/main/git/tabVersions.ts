// Versions of a tab's own folder, off unless turned on in the settings (versions.ts does the work): what they need of the tab.
import { ipcMain } from "electron";
import { postToChat } from "../chat/chatMessages";
import { tabState, nameOf } from "../chat/chatState";
import { win } from "../core/appState";
import { versionsOn, saveSettings } from "../core/settings";
import { tr } from "../core/strings";
import { frameOfCopy } from "../result/resultCopies";
import { MIME, tabResults } from "../result/resultPage";
import { presentIn, tabs } from "../tabs/tabs";
import * as Versions from "./versions";

export let versionsHost: Versions.VersionsHost | undefined;

export function registerVersionsIpc() {
  ipcMain.handle("versions-on-get", () => versionsOn());
  ipcMain.handle("versions-on-set", (_e, on: boolean) => { saveSettings({ duoVersions: !!on }); });
  // the versions of a tab's own folder (versions.ts): duo_version, the Result frame's Versions menu, the cover
  Versions.registerVersions(versionsHost = {
    on: versionsOn,
    dirOf: (id) => tabs.get(id)?.home,
    nameOf,
    agents: (id) => (tabs.has(id) ? presentIn(tabs.get(id)!) : []).map((m) => m.id),
    pageOf: (id) => { const r = tabResults.get(id); return r?.file ?? r?.url ?? (tabs.has(id) ? tabState(id).result?.target : undefined); },
    post: (id, text) => void postToChat(id, "user", text),
    tr, window: () => win, mime: MIME,
    copyShot: async (id, agent) => {
      const r = tabResults.get(id), c = r?.url ? r.copies.get(agent) : undefined;
      return c && !c.paused && !c.win.isDestroyed() ? await frameOfCopy(c).catch(() => undefined) : undefined; // a paused copy gives no frame
    },
  });
}
