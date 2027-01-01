// The small window in the middle of the screen while an update is installed: what's new and how far it is. Focus shows it
// first (static/update.html). Then its program folder is replaced and Focus cannot run, so the installer goes on with the
// same window: it gets the page as a picture and the place of the bar on it (installer/updateWindow.nsh), and Focus ends
// when the installer's window stands in the same place.
import { app, BrowserWindow, nativeImage, type Rectangle, screen } from "electron";
import { spawn } from "child_process";
import * as fs from "fs";
import * as path from "path";
import { log } from "./log";
import { appRoot } from "./paths";
import { sleep } from "./processes";
import { tr, uiLang } from "./strings";
import type { ReleaseNote } from "./updater";

const WIDTH = 460;
/** More lines of what's new than this make the window too tall: the rest is counted in the last one. */
const LINES = 8;
/** The installer's window appears within seconds; on a slow disk an antivirus reads the whole installer first. */
const APPEARS_MS = 90_000;
const FILL = "#a98bff", TRACK = "#42444a";

const folder = () => path.join(app.getPath("userData"), "update-window");
/** The new Focus is on the screen: the installer, seeing this, closes its window. */
export const dropCard = () => fs.rm(folder(), { recursive: true, force: true }, () => {});

/** The lines of what's new: all the versions' together, newest first. */
export function cardLines(notes: ReleaseNote[], lang: string, more: (n: number) => string): string[] {
  const all = [...new Set(notes.flatMap((n) => (lang === "ru" ? n.ru : n.en) ?? n.en ?? n.ru ?? []))];
  return all.length <= LINES ? all : [...all.slice(0, LINES - 1), more(all.length - LINES + 1)];
}

/** A picture as Windows' own programs read it: a 24-bit BMP. */
export function bmp(width: number, height: number, bgra: Buffer): Buffer {
  const row = (width * 3 + 3) & ~3, out = Buffer.alloc(54 + row * height);
  out.write("BM"); out.writeUInt32LE(out.length, 2); out.writeUInt32LE(54, 10);
  out.writeUInt32LE(40, 14); out.writeInt32LE(width, 18); out.writeInt32LE(height, 22); out.writeUInt16LE(1, 26); out.writeUInt16LE(24, 28);
  for (let y = 0; y < height; y++) for (let x = 0, to = 54 + row * (height - 1 - y), at = y * width * 4; x < width; x++, to += 3, at += 4) {
    out[to] = bgra[at]; out[to + 1] = bgra[at + 1]; out[to + 2] = bgra[at + 2];
  }
  return out;
}
/** #rrggbb as Windows counts colours. */
const colour = (c: string) => parseInt(c.slice(5, 7) + c.slice(3, 5) + c.slice(1, 3), 16);

export interface Card { file: string; close(): void }

/** Shows the window in the middle of the screen where `near` is, and writes down what the installer needs. */
export async function openCard(u: { version: string; notes: ReleaseNote[] }, near?: Rectangle): Promise<Card> {
  const w = new BrowserWindow({
    width: WIDTH, height: 271, show: false, frame: false, resizable: false, maximizable: false, minimizable: false, fullscreenable: false,
    alwaysOnTop: true, title: "Focus", icon: path.join(appRoot, "static", "icon.png"), backgroundColor: "#07080c",
    webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false },
  });
  await w.loadFile(path.join(appRoot, "static", "update.html"));
  const lines = cardLines(u.notes, uiLang(), (n) => tr("upd.more", { n }));
  const say = { title: tr("upd.updating"), versions: `${app.getVersion()} → ${u.version}`, news: tr("upd.news"), lines, foot: tr("upd.installing"), fill: FILL, track: TRACK };
  const at = await w.webContents.executeJavaScript(`fill(${JSON.stringify(say)})`) as { height: number; bar: Rectangle };
  const area = (near ? screen.getDisplayMatching(near) : screen.getPrimaryDisplay()).workArea;
  w.setBounds({ x: Math.round(area.x + (area.width - WIDTH) / 2), y: Math.round(area.y + (area.height - at.height) / 2), width: WIDTH, height: at.height });
  // the picture is taken without the bar: the installer puts its own there
  await w.webContents.executeJavaScript("still(true)");
  const shot = nativeImage.createFromBuffer((await w.webContents.capturePage()).toPNG()), size = shot.getSize();
  await w.webContents.executeJavaScript("still(false)");
  w.show();
  const px = screen.dipToScreenRect(w, w.getBounds()), k = size.width / WIDTH;
  fs.mkdirSync(folder(), { recursive: true });
  const picture = path.join(folder(), "window.bmp"), file = path.join(folder(), "window.ini");
  fs.writeFileSync(picture, bmp(size.width, size.height, shot.toBitmap()));
  const ini = {
    x: px.x, y: px.y, w: size.width, h: size.height, barx: Math.round(at.bar.x * k), bary: Math.round(at.bar.y * k), barw: Math.round(at.bar.width * k),
    barh: Math.max(4, Math.round(at.bar.height * k)), fill: colour(FILL), track: colour(TRACK), picture, pid: process.pid,
  };
  fs.writeFileSync(file, `\uFEFF[window]\r\n${Object.entries(ini).map(([a, b]) => `${a}=${b}`).join("\r\n")}\r\n`, "utf16le");
  return { file, close: () => { if (!w.isDestroyed()) w.destroy(); } };
}

/** Starts the installer. true: its window stands in the place of ours, Focus must end now; false: it did not start. */
export async function runInstaller(installer: string, card: Card): Promise<boolean> {
  let gone = "";
  try {
    const p = spawn(installer, ["--updated", `--window=${card.file}`], { detached: true, stdio: "ignore" });
    p.on("error", (e) => { gone = e.message; });
    p.on("exit", (code) => { gone ||= `ended (${code})`; });
    p.unref();
  } catch (e) { gone = (e as Error).message; }
  const end = Date.now() + APPEARS_MS;
  const shown = () => { try { return /^shown=1/m.test(fs.readFileSync(card.file, "utf16le")); } catch { return false; } };
  while (!gone && Date.now() < end) {
    if (shown()) { await sleep(150); return true; }
    await sleep(60);
  }
  if (gone) log(`update: the installer did not start: ${gone}`);
  return !gone; // alive but slow: it waits for the end of Focus itself
}
