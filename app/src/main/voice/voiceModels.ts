// The voice models on this computer: downloading one (it goes on from where it broke off, each file is checked), deleting it,
// and which of them is used. They are kept in Focus's data folder, voice/<model>; a folder of that name is complete, a
// download on its way is in voice/<model>.part. The files lie beside the updates' (docs/release.md).
import { app, net } from "electron";
import { createHash } from "crypto";
import * as fs from "fs";
import * as path from "path";
import { Readable, Transform, type TransformCallback } from "stream";
import { pipeline } from "stream/promises";
import * as zlib from "zlib";
import type { VoiceFault, VoiceModel } from "../../voiceTypes";
import { win } from "../core/appState";
import { log } from "../core/log";
import { loadSettings, saveSettings } from "../core/settings";
import { builtIn, trialPlace } from "../core/updater";
import { isTrial } from "../core/versionOrder";
import { MODELS, type VoiceFile, type VoiceSource } from "./voiceCatalog";

/** The network silent for so long: tried again, so many times with nothing new in between. */
const SILENT_MS = 30_000, TRIES = 4;
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

const root = () => path.join(app.getPath("userData"), "voice");
export const modelDir = (id: string) => path.join(root(), id);
const total = (m: VoiceSource, what: "load" | "size") => m.files.reduce((n, f) => n + f[what], 0);

/** Downloads on their way, and why the last one of a model failed. */
const loading = new Map<string, { got: number; stop: AbortController; told: number }>();
const faults = new Map<string, VoiceFault>();
class Fault extends Error { constructor(readonly kind: VoiceFault, why: string) { super(why); } }

const have = new Set<string>();
let looked = false;
/** Whether a model is downloaded (its files are looked at once a run). */
function ready(m: VoiceSource): boolean {
  if (!looked) {
    looked = true;
    for (const x of MODELS) if (x.files.every((f) => sizeOf(path.join(modelDir(x.id), f.name)) === f.size)) have.add(x.id);
  }
  return have.has(m.id);
}
const sizeOf = (file: string) => { try { return fs.statSync(file).size; } catch { return -1; } };

/** The model that is used: the person's choice, or the one there is. */
export function chosenModel(): VoiceSource | undefined {
  const there = MODELS.filter(ready), id = loadSettings().voiceModel;
  return there.find((m) => m.id === id) ?? there[0];
}

export function voiceModels(): VoiceModel[] {
  const chosen = chosenModel();
  return MODELS.map((m) => ({
    id: m.id, name: m.name, load: total(m, "load"), disk: total(m, "size"), chosen: m === chosen, fault: faults.get(m.id),
    state: ready(m) ? "ready" : loading.has(m.id) ? "loading" : "none", got: loading.get(m.id)?.got ?? 0,
  }));
}
const tell = () => win?.webContents.send("voice-models", voiceModels());

export function chooseModel(id: string) {
  if (!MODELS.some((m) => m.id === id && ready(m))) return;
  saveSettings({ voiceModel: id });
  tell();
}

/** The folders the files are looked for in, with "/" at the end: a trial build's own first. */
function places(): string[] {
  if (process.env.FOCUS_VOICE_URL) return [process.env.FOCUS_VOICE_URL];
  const trial = isTrial(app.getVersion()) ? trialPlace() : "";
  let usual = "";
  try { usual = new URL("../voice/", builtIn("url")).href; } catch { /* run from the sources: no built-in address */ }
  return [...(trial ? [`${trial}voice/`] : []), ...(usual ? [usual] : [])];
}

export async function loadModel(id: string) {
  const m = MODELS.find((x) => x.id === id);
  if (!m || ready(m) || loading.has(id)) return;
  const job = { got: 0, stop: new AbortController(), told: 0 }, part = `${modelDir(id)}.part`, t0 = Date.now();
  loading.set(id, job);
  faults.delete(id);
  tell();
  const got = (n: number) => {
    job.got += n;
    if (Date.now() - job.told > 200) { job.told = Date.now(); tell(); }
  };
  try {
    fs.mkdirSync(part, { recursive: true });
    await room(m, part);
    for (const f of m.files) await loadFile(m, f, part, got, job.stop.signal);
    fs.rmSync(modelDir(id), { recursive: true, force: true });
    fs.renameSync(part, modelDir(id));
    have.add(id);
    saveSettings({ voiceModel: id }); // just downloaded: it is the one the person wants
    log(`voice: ${id} downloaded in ${Math.round((Date.now() - t0) / 1000)} s`);
  } catch (e) {
    if (job.stop.signal.aborted) {
      await fs.promises.rm(part, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }).catch(() => {});
      log(`voice: the download of ${id} was cancelled`);
    } else {
      const full = (e as NodeJS.ErrnoException)?.code === "ENOSPC";
      faults.set(id, e instanceof Fault ? e.kind : full ? "room" : "net");
      log(`voice: ${id} was not downloaded: ${(e as Error)?.message ?? e}`);
    }
  }
  loading.delete(id);
  tell();
}

export const cancelLoad = (id: string) => loading.get(id)?.stop.abort();

export async function deleteModel(id: string) {
  const m = MODELS.find((x) => x.id === id);
  if (!m || !ready(m)) return;
  have.delete(id);
  tell();
  await fs.promises.rm(modelDir(id), { recursive: true, force: true, maxRetries: 10, retryDelay: 200 })
    .catch((e) => log(`voice: ${id} was not deleted whole: ${e?.message ?? e}`));
  log(`voice: ${id} deleted`);
}

/** Room for the files, and for the packed one that is being unpacked. */
async function room(m: VoiceSource, dir: string) {
  const there = m.files.reduce((n, f) => n + Math.max(0, sizeOf(path.join(dir, f.name))), 0);
  const need = total(m, "size") + Math.max(...m.files.map((f) => f.load)) - there;
  const s = await fs.promises.statfs(dir).catch(() => undefined);
  if (s && s.bavail * s.bsize < need) throw new Fault("room", `${Math.round((s.bavail * s.bsize) / 1048576)} MB free, ${Math.round(need / 1048576)} MB needed`);
}

/** One file: downloaded packed (the rest of it, if a part is there), then unpacked and checked. */
async function loadFile(m: VoiceSource, f: VoiceFile, dir: string, got: (n: number) => void, stop: AbortSignal) {
  const file = path.join(dir, f.name), packed = `${file}.zst`;
  if (sizeOf(file) === f.size) return got(f.load); // it got its name once it was checked
  let at = Math.max(0, sizeOf(packed));
  if (at > f.load) { fs.rmSync(packed); at = 0; }
  got(at);
  const from = places();
  if (!from.length) throw new Fault("net", "no address to download from (FOCUS_VOICE_URL)");
  for (let tries = 0; at < f.load;) {
    const was = at;
    try {
      await fetchRest(`${from[tries % from.length]}${m.id}/${f.name}.zst`, packed, at, f.load, stop, (n) => { at += n; got(n); });
    } catch (e) {
      if (stop.aborted || (e as NodeJS.ErrnoException)?.code === "ENOSPC") throw e;
      log(`voice: ${f.name}: ${(e as Error)?.message ?? e} (at ${at} of ${f.load})`);
      tries = at > was ? 1 : tries + 1;
      if (tries >= TRIES) throw new Fault("net", "no answer");
      await wait(1000 * tries);
      stop.throwIfAborted();
      const kept = Math.max(0, sizeOf(packed)); // what came last may not have reached the disk
      got(kept - at);
      at = kept;
    }
  }
  await unpack(packed, `${file}.new`, f);
  fs.renameSync(`${file}.new`, file);
  fs.rmSync(packed, { force: true });
}

/** The bytes of a file from `at` to its end, added to what is there. */
async function fetchRest(url: string, to: string, at: number, size: number, stop: AbortSignal, got: (n: number) => void) {
  const hush = new AbortController(), signal = AbortSignal.any([stop, hush.signal]);
  let timer = setTimeout(() => hush.abort(), SILENT_MS);
  try {
    const r = await net.fetch(url, { headers: at ? { Range: `bytes=${at}-` } : {}, signal, bypassCustomProtocolHandlers: true });
    if (at && r.status !== 206) fs.rmSync(to, { force: true }); // it does not give a part: from the beginning, next time
    if (r.status !== (at ? 206 : 200) || !r.body) throw new Error(`${new URL(url).host} answered ${r.status}`);
    let left = size - at;
    const count = new Transform({
      transform(b: Buffer, _enc, next: TransformCallback) {
        clearTimeout(timer);
        timer = setTimeout(() => hush.abort(), SILENT_MS);
        left -= b.length;
        if (left < 0) return next(new Error("the file is longer than it should be"));
        got(b.length);
        next(null, b);
      },
    });
    await pipeline(Readable.fromWeb(r.body as import("stream/web").ReadableStream), count, fs.createWriteStream(to, { flags: "a" }), { signal });
    if (left) throw new Error("the connection broke off");
  } finally { clearTimeout(timer); }
}

/** Unpacks a file; anything but the expected bytes is thrown away, so that the next try starts from nothing. */
async function unpack(packed: string, to: string, f: VoiceFile) {
  const hash = createHash("sha256");
  const look = new Transform({ transform(b: Buffer, _enc, next: TransformCallback) { hash.update(b); next(null, b); } });
  try {
    await pipeline(fs.createReadStream(packed), zlib.createZstdDecompress(), look, fs.createWriteStream(to));
    if (hash.digest("hex") !== f.sha256) throw new Error("another checksum");
  } catch (e) {
    if ((e as NodeJS.ErrnoException)?.code === "ENOSPC") throw e;
    fs.rmSync(packed, { force: true });
    fs.rmSync(to, { force: true });
    throw new Fault("bad", `${f.name}: ${(e as Error)?.message ?? e}`);
  }
}
