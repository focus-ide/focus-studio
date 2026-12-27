// The board as a PDF: one page of the board's own size, so nothing is cut between sheets. The board gives itself as an SVG
// (lines and texts stay lines and texts), a window nobody sees prints it: Chromium makes PDFs itself.
import { app, BrowserWindow, dialog } from "electron";
import * as fs from "fs";
import * as path from "path";
import { pathToFileURL } from "url";
import { win } from "../core/appState";
import { log } from "../core/log";
import { downloads } from "../core/downloads";
import { tr } from "../core/strings";
import { folderNameFor } from "../tabs/earlierTabs";
import { boardFile } from "./boardStore";

/** The longest side of a page that PDF readers take: 200 inches, in CSS pixels. A bigger board is made smaller. */
const LONGEST = 200 * 96;

const escaped = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;");

/** The place is asked (Downloads, the tab's title), then the PDF is made there. {} = cancelled. own: the tab's .duo folder;
 *  the pictures in the SVG are named focus-picture:<id>:<type>, their files are the board's. */
export async function boardPdf(own: string, title: string, svg: string, width: number, height: number): Promise<{ file?: string; error?: string }> {
  const r = await dialog.showSaveDialog(win!, {
    title: tr("board.pdfTitle"), defaultPath: path.join(downloads(), `${folderNameFor(title, tr("board.title"))}.pdf`),
    filters: [{ name: "PDF", extensions: ["pdf"] }],
  });
  if (r.canceled || !r.filePath) return {};
  const out = /\.pdf$/i.test(r.filePath) ? r.filePath : `${r.filePath}.pdf`;
  try {
    fs.writeFileSync(out, await printed(own, title, svg, width, height));
    log(`a board saved as PDF: ${out}`);
    return { file: path.basename(out) };
  } catch (e) {
    log(`a board's PDF failed: ${e}`);
    return { error: String(e instanceof Error ? e.message : e) };
  }
}

async function printed(own: string, title: string, svg: string, width: number, height: number): Promise<Buffer> {
  const scale = Math.min(1, LONGEST / Math.max(width, height)), w = Math.ceil(width * scale), h = Math.ceil(height * scale);
  const body = svg.replace(/focus-picture:([\w-]+):(image\/[\w.+-]+)/g, (_all, id: string, mime: string) => pathToFileURL(boardFile(own, id, mime)).href);
  const page = `<!doctype html><html><head><meta charset="utf-8"><title>${escaped(title)}</title>` +
    `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src file: data:; font-src file: data:; style-src 'unsafe-inline'">` +
    `<style>html, body { margin: 0; overflow: hidden; } body > svg { display: block; width: ${w}px; height: ${h}px; }</style></head><body>${body}</body></html>`;
  const dir = fs.mkdtempSync(path.join(app.getPath("temp"), "focus-pdf-")), file = path.join(dir, "board.html");
  const paper = new BrowserWindow({ show: false, webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false } });
  try {
    fs.writeFileSync(file, page);
    await paper.loadFile(file);
    await paper.webContents.executeJavaScript("document.fonts.ready.then(() => 0)");
    return await paper.webContents.printToPDF({ printBackground: true, pageSize: { width: w / 96, height: h / 96 },
      margins: { top: 0, bottom: 0, left: 0, right: 0 }, pageRanges: "1" });
  } finally {
    paper.destroy();
    fs.rmSync(dir, { recursive: true, force: true });
  }
}
