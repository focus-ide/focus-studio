// What the window asks of the experts: the page in the settings, the consultations of a tab (expertTypes.ts, ExpertsApi).
import { ipcMain } from "electron";
import type { ExpertDraft } from "../../expertTypes";
import { win } from "../core/appState";
import { log } from "../core/log";
import { uiLang } from "../core/strings";
import { microskillList } from "../flow/microskills";
import { claudeVersionNow } from "../members/programs";
import { deleteExpert, saveExpert, switchExpert } from "./cards";
import { consultsOf, stopConsult } from "./consults";
import { expertList } from "./seats";
import { programOf } from "./turn";

const show = () => void expertList().then((l) => win?.webContents.send("experts", l)).catch((e) => log(`experts: ${e}`));

/** Which programs are there, as the window was told last: one that was installed or removed changes who can be asked. */
let programs = "";
function lookAtPrograms() {
  const now = JSON.stringify([programOf("claude"), programOf("codex"), programOf("gemini"), claudeVersionNow()]);
  if (programs && now !== programs) show();
  programs = now;
}

export function registerExpertsIpc() {
  setInterval(lookAtPrograms, 60_000).unref();
  ipcMain.handle("experts-get", () => expertList());
  ipcMain.handle("expert-switch", (_e, id: string, on: boolean) => { switchExpert(String(id), on === true); show(); });
  ipcMain.handle("expert-save", (_e, x: ExpertDraft) => { const why = saveExpert(x); if (!why) show(); return why; });
  ipcMain.handle("expert-delete", async (_e, id: string) => { const why = await deleteExpert(String(id)); show(); return why; });
  ipcMain.handle("microskills-get", () => microskillList(uiLang()));
  ipcMain.handle("consults-get", (_e, tab: string) => consultsOf(String(tab)));
  ipcMain.handle("consult-stop", (_e, tab: string, no: number) => stopConsult(String(tab), Number(no)));
}
