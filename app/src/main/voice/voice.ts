// Voice input: the window records and sends the sound here as it comes, a process of its own (voiceWorker.ts) turns it into
// text with the model the person chose. The sound is kept in memory until its text is known and is never written to a file.
import { app, ipcMain, systemPreferences, utilityProcess, type UtilityProcess, type WebContents } from "electron";
import * as os from "os";
import * as path from "path";
import type { VoiceAnswer } from "../../voiceTypes";
import { log } from "../core/log";
import type { VoiceSource } from "./voiceCatalog";
import { cancelLoad, chooseModel, chosenModel, deleteModel, loadModel, modelDir, voiceModels } from "./voiceModels";
import type { VoiceOrder, VoiceReply } from "./voiceWorker";

/** The model stays in memory this long after the last recording. */
const IDLE_MS = 5 * 60_000;

let proc: UtilityProcess | undefined, model: VoiceSource | undefined;
let idle: NodeJS.Timeout | undefined;
/** The recording that goes on or waits for its text. The sound: if the process dies, another one gets it all again, once. */
let rec: { id: number; from: WebContents; sound: Float32Array[]; ended?: (a: VoiceAnswer) => void; again?: true } | undefined;

const send = (o: VoiceOrder) => proc?.postMessage(o);

function start(m: VoiceSource) {
  if (proc && model === m) return;
  stop();
  const threads = Math.max(1, Math.min(4, Math.floor(os.availableParallelism() / 2)));
  const p = utilityProcess.fork(path.join(__dirname, "voiceWorker.js"), [JSON.stringify(m.parts), String(threads)],
    { cwd: modelDir(m.id), serviceName: "Focus voice", stdio: "ignore" });
  proc = p;
  model = m;
  p.on("message", (r: VoiceReply) => { if (proc === p) heard(r); });
  p.on("exit", (code) => {
    if (proc !== p) return;
    log(`voice: the process of ${m.id} ended by itself (${code})`);
    proc = model = undefined;
    if (!rec) return;
    if (rec.again) return finish({ text: "", error: "failed" });
    rec.again = true;
    begin(m);
  });
}

/** Lets the model go; over once its files are free. */
function stop(): Promise<void> {
  clearTimeout(idle);
  const p = proc;
  proc = model = undefined;
  if (!p) return Promise.resolve();
  return new Promise((done) => { p.once("exit", () => done()); if (!p.kill()) done(); });
}

/** The recording from its beginning, as far as it has come. */
function begin(m: VoiceSource) {
  start(m);
  send({ op: "start", rec: rec!.id });
  for (const samples of rec!.sound) send({ op: "sound", rec: rec!.id, samples });
  if (rec!.ended) send({ op: "end", rec: rec!.id });
}

function heard(r: VoiceReply) {
  if (r.op === "ready") return log(`voice: ${model?.id} is in memory (${r.ms} ms)`);
  if (r.op === "live") { if (r.rec === rec?.id && !rec.from.isDestroyed()) rec.from.send("voice-live", r.rec, r.text); return; }
  if (r.op === "text") { if (r.rec === rec?.id) finish({ text: r.text }); return; }
  log(`voice: ${model?.id}: ${r.why}`);
  void stop();
  finish({ text: "", error: "failed" });
}

/** The recording is over: its text, or why there is none (said when the window asks for it). */
function finish(a: VoiceAnswer) {
  const r = rec;
  if (!r) return;
  if (r.ended) { rec = undefined; r.ended(a); } else if (a.error) r.sound = [];
  rest();
}
/** Nobody speaks: the model goes in a while. */
function rest() {
  clearTimeout(idle);
  idle = setTimeout(() => void stop(), IDLE_MS);
}

export function registerVoiceIpc() {
  ipcMain.handle("voice-models-get", () => voiceModels());
  ipcMain.handle("voice-load", (_e, id: string) => { void loadModel(id); });
  ipcMain.handle("voice-cancel", (_e, id: string) => cancelLoad(id));
  ipcMain.handle("voice-choose", (_e, id: string) => chooseModel(id));
  ipcMain.handle("voice-delete", async (_e, id: string) => { if (model?.id === id) await stop(); await deleteModel(id); });

  /** "" or why it cannot begin: "none" - no model; "mic" - the system does not give the microphone. */
  ipcMain.handle("voice-start", async (e, id: number) => {
    if (process.platform === "darwin" && !(await systemPreferences.askForMediaAccess("microphone"))) return "mic";
    const m = chosenModel();
    if (!m) return "none";
    clearTimeout(idle);
    rec?.ended?.({ text: "", error: "failed" });
    rec = { id, from: e.sender, sound: [] };
    begin(m);
    return "";
  });
  ipcMain.on("voice-sound", (_e, id: number, samples: Float32Array) => {
    if (rec?.id !== id || rec.ended) return;
    rec.sound.push(samples);
    send({ op: "sound", rec: id, samples });
  });
  ipcMain.handle("voice-end", (_e, id: number) => new Promise<VoiceAnswer>((done) => {
    if (rec?.id !== id) return done({ text: "", error: "failed" });
    rec.ended = done;
    if (proc) send({ op: "end", rec: id }); else finish({ text: "", error: "failed" });
  }));
  ipcMain.on("voice-drop", (_e, id: number) => { if (rec?.id === id) { rec = undefined; rest(); } });
  app.on("before-quit", () => void stop());
}
