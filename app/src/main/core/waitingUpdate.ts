// An update that has been downloaded and waits to be installed: at the next start of Focus or by the button
// (userData/update.json). Its installer lies in the updater's own folder; it is checked again before it runs.
import { app } from "electron";
import { createHash } from "crypto";
import * as fs from "fs";
import * as path from "path";
import { readJson, writeSafe } from "./safeFile";
import type { ReleaseNote } from "./updater";

export interface WaitingUpdate {
  version: string;
  /** The installer and its sum from the list of releases (sha512, base64). */
  file: string; sha512: string;
  /** What's new since the installed version. */
  notes: ReleaseNote[];
  /** How many times its installation was begun. */
  tries?: number;
}

/** An installation begun this many times and not finished is not begun at a start again: only by the button. */
export const TRIES = 2;

const place = () => path.join(app.getPath("userData"), "update.json");

export function waitingUpdate(): WaitingUpdate | undefined {
  const u = readJson<WaitingUpdate>(place(), (v) => typeof v?.version === "string" && typeof v.file === "string" && typeof v.sha512 === "string").value;
  return u && fs.existsSync(u.file) ? { ...u, notes: Array.isArray(u.notes) ? u.notes : [] } : undefined;
}

/** Kept until it is installed; the same version downloaded again keeps the count of its tries. */
export function keepWaiting(u: WaitingUpdate) {
  const was = waitingUpdate();
  writeSafe(place(), JSON.stringify({ ...u, tries: u.tries ?? (was?.version === u.version ? was.tries : 0) ?? 0 }));
}

export const dropWaiting = () => { try { fs.rmSync(place(), { force: true }); } catch { /* read again at the next start */ } };

/** The installer is whole: its sum is the one from the list of releases. */
export function whole(u: WaitingUpdate): Promise<boolean> {
  return new Promise((done) => {
    const sum = createHash("sha512");
    fs.createReadStream(u.file, { highWaterMark: 1 << 20 }).on("error", () => done(false)).on("data", (b) => sum.update(b))
      .on("end", () => done(sum.digest("base64") === u.sha512));
  });
}
