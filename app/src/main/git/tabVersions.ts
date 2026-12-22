// Versions of a tab's own folder, off unless turned on in the settings (duoGit.ts does the work): what they need of the tab.
import { ipcMain } from "electron";
import { duoPost } from "../chat/chatMessages";
import { duoState, nameOf } from "../chat/chatState";
import { win } from "../core/appState";
import { duoVersionsOn, saveSettings } from "../core/settings";
import { tr } from "../core/strings";
import { duoCopyFrame } from "../result/resultCopies";
import { DUO_MIME, duoResults } from "../result/resultPage";
import { presentIn, tabs } from "../tabs/tabs";
import * as DG from "./duoGit";

export let duoGitHost: DG.DuoGitHost | undefined;

export function registerVersionsIpc() {
  ipcMain.handle("duo-versions-get", () => duoVersionsOn());
  ipcMain.handle("duo-versions-set", (_e, on: boolean) => { saveSettings({ duoVersions: !!on }); });
  // the versions of a tab's own folder (duoGit.ts): duo_version, the Result frame's Versions menu, the cover
  DG.registerDuoGit(duoGitHost = {
    on: duoVersionsOn,
    dirOf: (id) => tabs.get(id)?.home,
    nameOf,
    agents: (id) => (tabs.has(id) ? presentIn(tabs.get(id)!) : []).map((m) => m.id),
    pageOf: (id) => { const r = duoResults.get(id); return r?.file ?? r?.url ?? (tabs.has(id) ? duoState(id).result?.target : undefined); },
    post: (id, text) => void duoPost(id, "user", text),
    tr, window: () => win, mime: DUO_MIME,
    copyShot: async (id, agent) => {
      const r = duoResults.get(id), c = r?.url ? r.copies.get(agent) : undefined;
      return c && !c.paused && !c.win.isDestroyed() ? await duoCopyFrame(c).catch(() => undefined) : undefined; // a paused copy gives no frame
    },
  });
}
