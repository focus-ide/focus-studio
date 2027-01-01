// In the sound's own thread: the microphone's samples, handed to the window (mic.ts) in parts of 50 ms.
export {};
declare class AudioWorkletProcessor { readonly port: MessagePort }
declare function registerProcessor(name: string, c: new () => AudioWorkletProcessor): void;

class Mic extends AudioWorkletProcessor {
  private part = new Float32Array(800);
  private at = 0;
  process([input]: Float32Array[][]) {
    const x = input?.[0];
    if (!x) return true;
    for (const v of x) {
      this.part[this.at++] = v;
      if (this.at < this.part.length) continue;
      this.port.postMessage(this.part, [this.part.buffer]);
      this.part = new Float32Array(800);
      this.at = 0;
    }
    return true;
  }
}
registerProcessor("mic", Mic);
