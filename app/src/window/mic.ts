// The microphone: mono sound of 16 kHz, in parts of 50 ms.

const RATE = 16_000;
/** What the microphone has caught comes a little later than it was said: so long is listened on after the end. */
const TAIL_MS = 180;

export interface Mic { close(): Promise<void> }

/** Listens until it is closed. lost: the microphone was unplugged or taken away. */
export async function openMic(part: (samples: Float32Array) => void, lost: () => void): Promise<Mic> {
  const stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: false, noiseSuppression: false, autoGainControl: true } });
  const ac = new AudioContext({ sampleRate: RATE });
  const off = () => { for (const tr of stream.getTracks()) tr.stop(); void ac.close(); };
  try {
    await ac.audioWorklet.addModule(new URL("./micWorklet.js", import.meta.url).href);
    const node = new AudioWorkletNode(ac, "mic", { numberOfInputs: 1, numberOfOutputs: 0, channelCount: 1, channelCountMode: "explicit" });
    node.port.onmessage = (e: MessageEvent<Float32Array>) => part(e.data);
    ac.createMediaStreamSource(stream).connect(node);
  } catch (e) { off(); throw e; }
  stream.getAudioTracks()[0].addEventListener("ended", lost);
  return { close: async () => { await new Promise((r) => setTimeout(r, TAIL_MS)); off(); } };
}
