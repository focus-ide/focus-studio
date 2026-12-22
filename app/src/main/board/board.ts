// The tab's board: its scene and pictures on disk, and the user's edits told to the AIs.
import { ipcMain } from "electron";
import * as fs from "fs";
import * as path from "path";
import { duoShotName } from "../result/resultShots";
import { duoDirOf, duoOwn } from "../tabs/tabFolders";
import { presentIn, tabs } from "../tabs/tabs";
import * as DB from "./duoBoardStore";

/** The user's edits on a tab's board not yet told to each AI (the board reports them: what, which item, which frame). */
interface DuoBoardEdit { frame: string | null; title: string; what: string; id: string }
export const duoBoardEdits = new Map<string, Map<string, DuoBoardEdit[]>>();
function duoBoardEdited(id: string, changes: unknown[]) {
  const tab = tabs.get(id);
  if (!tab || !Array.isArray(changes)) return;
  const list: DuoBoardEdit[] = [];
  for (const c of changes) {
    const o = (c && typeof c === "object" ? c : {}) as Record<string, unknown>;
    if (typeof o.what !== "string" || typeof o.id !== "string") continue;
    list.push({ frame: typeof o.frame === "string" ? o.frame : null, title: String(o.title ?? "").replace(/\s+/g, " ").trim().slice(0, 60),
      what: o.what, id: o.id });
  }
  if (!list.length) return;
  const per = duoBoardEdits.get(id) ?? new Map<string, DuoBoardEdit[]>();
  for (const m of presentIn(tab)) per.set(m.id, [...(per.get(m.id) ?? []), ...list].slice(-500));
  duoBoardEdits.set(id, per);
}
/** What the user changed on the tab's board since `agent` last heard of it, as one line for a quiet chat delivery ("" when
 *  nothing), e.g. 'The user changed the board - frame f2 «02 · Мельница»: moved 2 (c3, c4), edited 1 (t2); outside
 *  frames: added 1. board_get or board_shot shows it.' Taking it clears it for that agent. */
export function duoBoardNote(id: string, agent: string): string {
  const list = duoBoardEdits.get(id)?.get(agent)?.splice(0) ?? [];
  if (!list.length) return "";
  const groups = new Map<string, { title: string; what: Map<string, Set<string>> }>();
  for (const e of list) {
    const g = groups.get(e.frame ?? "") ?? { title: "", what: new Map<string, Set<string>>() };
    if (e.title) g.title = e.title;
    if (!g.what.has(e.what)) g.what.set(e.what, new Set());
    g.what.get(e.what)!.add(e.id);
    groups.set(e.frame ?? "", g);
  }
  const parts = [...groups].map(([frame, g]) => {
    const what = [...g.what].map(([w, ids]) => { // the board's short ids are named; the user's own items (long ids) counted
      const short = [...ids].filter((x) => /^[a-z]+\d+$/.test(x));
      return `${w} ${ids.size}${short.length ? ` (${short.slice(0, 4).join(", ")}${short.length > 4 ? ", ..." : ""})` : ""}`;
    });
    return `${frame ? `frame ${frame}${g.title ? ` «${g.title}»` : ""}` : "outside frames"}: ${what.join(", ")}`;
  });
  return `The user changed the board - ${parts.join("; ")}. board_get or board_shot shows it.`;
}

export function registerBoardIpc() {
  // the Board: its scene (.duo/board.excalidraw, pictures as files in .duo/board/), the pictures of board_shot, images
  // the agents put on it
  ipcMain.handle("duo-board-load", (_e, id: string) => {
    const dir = duoDirOf(String(id));
    if (!dir) return { scene: "", files: [] };
    try { return DB.boardLoad(duoOwn(dir)); } catch (e) { console.error("[duo] board load failed:", e); return { scene: "", files: [] }; }
  });
  // a picture new to the board (the user's, an agent's), written once; the scene saves only name it
  ipcMain.on("duo-board-file", (_e, id: string, fileId: string, mime: string, bytes: Uint8Array) => {
    const dir = duoDirOf(String(id));
    if (!dir || !(bytes instanceof Uint8Array)) return;
    try { DB.boardSaveFile(duoOwn(dir), String(fileId), String(mime), bytes); }
    catch (e) { console.error("[duo] board picture save failed:", e); }
  });
  ipcMain.on("duo-board-save", (_e, id: string, json: string) => {
    const dir = duoDirOf(String(id));
    if (!dir || typeof json !== "string" || !json) return;
    const file = path.join(duoOwn(dir), "board.excalidraw"), tmp = `${file}.tmp`;
    try { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(tmp, json); fs.renameSync(tmp, file); }
    catch (e) { console.error("[duo] board save failed:", e); }
  });
  ipcMain.handle("duo-board-shot", (_e, id: string, png: Uint8Array) => {
    const file = duoShotName(String(id), "board");
    fs.writeFileSync(file, Buffer.from(png));
    return file;
  });
  ipcMain.handle("duo-board-image", (_e, id: string, file: string) => {
    const dir = duoDirOf(String(id));
    if (!dir) return { error: "no tab" };
    const full = path.resolve(dir, String(file ?? ""));
    const mime = ({ ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".gif": "image/gif",
      ".webp": "image/webp", ".svg": "image/svg+xml" } as Record<string, string>)[path.extname(full).toLowerCase()];
    if (!mime) return { error: `not an image (png, jpg, gif, webp, svg): ${file}` };
    try {
      const size = fs.statSync(full).size;
      if (size > 15 * 1024 * 1024) return { error: `too big (${Math.round(size / 1048576)} MB; up to 15 MB): ${file}` };
      return { dataURL: `data:${mime};base64,${fs.readFileSync(full).toString("base64")}`, mimeType: mime };
    } catch { return { error: `no such file: ${full}` }; }
  });
  ipcMain.on("duo-board-edited", (_e, id: string, changes: unknown[]) => duoBoardEdited(String(id), changes));
}
