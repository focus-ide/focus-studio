// A reference to the board in words that go to those who do not see it, a workflow's participants: what it names is taken off the board as it is now and comes to lie in files.
import { ipcMain } from "electron";
import * as fs from "fs";
import * as path from "path";
import type { FlowFile } from "../../flowTypes";
import type { BoardHanded } from "../../tabTypes";
import { win } from "../core/appState";
import { sleep } from "../core/processes";
import { tr } from "../core/strings";
import { tabDataDir, tabFolderOf, tabShotsDir } from "../tabs/tabFolders";
import { boardFile } from "./boardStore";

/** As the chat writes them (window/chatPane.ts), and as an AI may: [board: image «cat.png» #i7], [board #i7 #c2]. */
const REF = /\[(?:board|доска)(?::|(?=\s*#))([^[\]#\n]*?)((?:[\s,]*#[\w-]+)+)\s*\]/gi; // i18n-ignore: the word in both languages
/** The items each reference of a text names, every reference once. */
export const boardRefs = (text: string): string[][] => [...new Map([...text.matchAll(REF)].map((m) => { const ids = [...new Set([...m[2].matchAll(/#([\w-]+)/g)].map((x) => x[1]))]; return [ids.join(" "), ids] as const; })).values()];
/** A text with what its references say of their items in their places: «cat.png». */
export const withoutRefs = (text: string) => text.replace(REF, (_all, what: string) => /«([^»]+)»/.exec(what)?.[1] ?? what.trim()).replace(/[ \t]{2,}/g, " ");

const ANSWER_MS = 100_000, asked = new Map<number, (x: BoardHanded) => void>();
let last = 0;
export const registerBoardHand = () => { ipcMain.on("board-handed", (_e, no: number, x: BoardHanded) => asked.get(Number(no))?.(x && typeof x === "object" ? x : { error: "" })); };
/** The board lives in the window: it is asked there. */
const ask = (id: string, ids: string[]) => new Promise<BoardHanded>((go) => {
  const no = ++last, end = (x: BoardHanded) => { clearTimeout(late); asked.delete(no); go(x); }, late = setTimeout(() => end({ error: tr("flow.boardSilent") }), ANSWER_MS);
  asked.set(no, end);
  if (win && !win.isDestroyed()) win.webContents.send("board-hand", no, id, ids); else end({ error: tr("flow.boardSilent") });
});
const named = (ids: string[]) => ids.map((x) => `#${x}`).join(" ");
const isThere = async (file: string) => { for (let i = 0; i < 25 && !fs.existsSync(file); i++) await sleep(200); return fs.existsSync(file); }; // (a picture put on a moment ago is being written)

/** What the references in these words name, as files in a folder made for them (end deletes it): a picture as it is; a text, a table whole as a text; a frame, shapes, arrows as a picture of them, with their words.
 *  A string: what is not there, or why it cannot be had. */
export async function offBoard(id: string, texts: string[]): Promise<{ files: FlowFile[]; end(): void } | string> {
  const refs = [...new Map(texts.flatMap(boardRefs).map((x) => [x.join(" "), x])).values()], files: FlowFile[] = [], home = tabFolderOf(id);
  if (!refs.length) return { files, end: () => undefined };
  if (!home) return tr("flow.boardSilent");
  const top = tabShotsDir(id);
  fs.mkdirSync(top, { recursive: true });
  const dir = fs.mkdtempSync(path.join(top, "handed-")), end = () => fs.rmSync(dir, { recursive: true, force: true }), had = new Set<string>();
  const add = async (name: string, kind: FlowFile["kind"], board: string, put: (to: string) => Promise<void>) => { const to = path.join(dir, name); await put(to); files.push({ name, path: to, kind, size: fs.statSync(to).size, board }); };
  try {
    for (const ids of refs) {
      const x = await ask(id, ids), name = `board-${ids.slice(0, 3).join("-")}${ids.length > 3 ? `-and-${ids.length - 3}` : ""}`;
      if (x.missing?.length) { end(); return tr("flow.boardGone", { items: named(x.missing) }); }
      if (x.error !== undefined) { end(); return x.error || tr("flow.boardSilent"); }
      if (x.png) await add(`${name}.png`, "image", named(ids), (to) => fs.promises.writeFile(to, x.png!));
      if (x.text) await add(`${name}.md`, "code", named(ids), (to) => fs.promises.writeFile(to, x.text!));
      for (const p of x.pictures ?? []) {
        if (had.has(p.id)) continue;
        had.add(p.id);
        const from = boardFile(tabDataDir(home), p.file, p.mime);
        if (!await isThere(from)) { end(); return tr("flow.boardUnsaved", { items: named([p.id]) }); }
        await add(`board-${p.id}${path.extname(from)}`, "image", named([p.id]), (to) => fs.promises.copyFile(from, to));
      }
    }
    return { files, end };
  } catch (e) { end(); return `${tr("flow.boardSilent")} ${e instanceof Error ? e.message : e}`; }
}
