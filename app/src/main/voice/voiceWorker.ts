// The process that turns speech into text: a model takes hundreds of megabytes and a processor for a moment, so it lives
// apart from Focus and is let go when nobody speaks (voice.ts starts and ends it). Its folder is the model's: the files are
// opened by their bare names, whatever letters the path has. Not part of main.ts: compiled by itself (tsconfig.json).
import { cutAt, RATE, speech } from "./voiceCuts";
import type { VoiceParts } from "./voiceCatalog";

/** From voice.ts: a recording begins, a part of its sound, its end. */
export type VoiceOrder = { op: "start"; rec: number } | { op: "sound"; rec: number; samples: Float32Array } | { op: "end"; rec: number };
/** To voice.ts: the model is in memory; a recording's text; it did not work. */
export type VoiceReply = { op: "ready"; ms: number } | { op: "text"; rec: number; text: string } | { op: "failed"; rec?: number; why: string };

/** The part of sherpa-onnx-node used here (the package has no types). */
interface Stream { acceptWaveform(w: { sampleRate: number; samples: Float32Array }): void }
interface Recognizer { createStream(): Stream; decode(s: Stream): void; getResult(s: Stream): { text: string } }

const port = process.parentPort;
const tell = (r: VoiceReply) => port.postMessage(r);
const words = (e: unknown) => (e instanceof Error ? e.stack ?? e.message : String(e)).slice(0, 2000);

const [parts, threads] = [JSON.parse(process.argv[2]) as VoiceParts, Number(process.argv[3])];
let engine: Recognizer | undefined;
try {
  const t0 = Date.now(), { OfflineRecognizer } = require("sherpa-onnx-node") as { OfflineRecognizer: new (c: unknown) => Recognizer };
  engine = new OfflineRecognizer({
    featConfig: { sampleRate: RATE, featureDim: parts.dim },
    modelConfig: {
      transducer: { encoder: parts.encoder, decoder: parts.decoder, joiner: parts.joiner }, tokens: parts.tokens,
      modelType: "nemo_transducer", numThreads: threads, provider: "cpu", debug: 0,
    },
  });
  tell({ op: "ready", ms: Date.now() - t0 });
} catch (e) { tell({ op: "failed", why: words(e) }); }

let rec = 0, said: string[] = [], sound: Float32Array = new Float32Array(0), looked = 0, loudest = 0;

/** A piece of the recording into text. */
function hear(x: Float32Array) {
  const loud = speech(x, loudest);
  if (!engine || !loud) return;
  loudest = Math.max(loudest, loud);
  const s = engine.createStream();
  s.acceptWaveform({ sampleRate: RATE, samples: x });
  engine.decode(s);
  const text = engine.getResult(s).text.trim();
  if (text) said.push(text);
}

port.on("message", ({ data }: { data: VoiceOrder }) => {
  try {
    if (data.op === "start") { rec = data.rec; said = []; sound = new Float32Array(0); looked = loudest = 0; return; }
    if (data.rec !== rec) return;
    if (data.op === "sound") {
      const more = new Float32Array(sound.length + data.samples.length);
      more.set(sound);
      more.set(data.samples, sound.length);
      sound = more;
      if (sound.length - looked < RATE / 2) return; // a look twice a second is enough
      looked = sound.length;
      const cut = cutAt(sound);
      if (!cut) return;
      const piece = sound.slice(0, cut);
      sound = sound.slice(cut);
      looked = sound.length;
      hear(piece);
      return;
    }
    hear(sound);
    tell({ op: "text", rec, text: said.join(" ") });
    rec = 0;
    sound = new Float32Array(0);
  } catch (e) { tell({ op: "failed", rec: data.rec, why: words(e) }); }
});
