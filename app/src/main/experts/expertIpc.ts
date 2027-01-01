// What the window asks of the experts: the page in the settings, the consultations of a tab (expertTypes.ts, ExpertsApi).
import { ipcMain } from "electron";
import type { ExpertDraft, ExpertInfo } from "../../expertTypes";
import { win } from "../core/appState";
import { log } from "../core/log";
import { uiLang } from "../core/strings";
import { microskillList } from "../flow/microskills";
import { flowExpertsNew } from "../flow/run";
import { claudeVersionNow } from "../members/programs";
import { deleteExpert, saveExpert, switchExpert } from "./cards";
import { consultsOf, stopConsult } from "./consults";
import { commandPath, isOpen, outsideGuide, switchOutside } from "./outside";
import { expertList } from "./seats";
import { programOf } from "./turn";

/** The page does not wait longer for the lists of models: they come after it. */
const SOON_MS = 150;
const tell = (l: ExpertInfo[]) => { win?.webContents.send("experts", l); flowExpertsNew(); };
/** The list is another one: the page and the schemes hear it. */
export const expertsChanged = () => show();
const show = () => void expertList().then(tell).catch((e) => log(`experts: ${e}`));

/** Which programs are there, as the window was told last: one that was installed or removed changes who can be asked. */
let programs = "";
function lookAtPrograms() {
  const now = JSON.stringify([programOf("claude"), programOf("codex"), programOf("gemini"), programOf("grok"), claudeVersionNow()]);
  if (programs && now !== programs) show();
  programs = now;
}

export function registerExpertsIpc() {
  setInterval(lookAtPrograms, 60_000).unref();
  ipcMain.handle("experts-get", () => {
    const all = expertList();
    return Promise.race([all, new Promise<void>((r) => setTimeout(r, SOON_MS)).then(() => { all.then(tell, () => undefined); return expertList(true); })]);
  });
  ipcMain.handle("expert-switch", (_e, id: string, on: boolean) => { switchExpert(String(id), on === true); show(); });
  ipcMain.handle("expert-save", (_e, x: ExpertDraft) => { const why = saveExpert(x); if (!why) show(); return why; });
  ipcMain.handle("expert-delete", async (_e, id: string) => { const why = await deleteExpert(String(id)); show(); return why; });
  ipcMain.handle("microskills-get", () => microskillList(uiLang()));
  ipcMain.handle("consults-get", (_e, tab: string) => consultsOf(String(tab)));
  ipcMain.handle("outside-get", () => ({ on: isOpen(), command: commandPath() }));
  ipcMain.handle("outside-switch", (_e, on: boolean) => switchOutside(on === true));
  ipcMain.handle("outside-guide", () => outsideGuide());
  ipcMain.handle("consult-stop", (_e, tab: string, no: number) => stopConsult(String(tab), Number(no)));
}
