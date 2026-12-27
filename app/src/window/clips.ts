// Audio and video put into the chat: their length, sound (16 kHz mono WAV) and frames, made here by Chromium.

/** Limits of a clip in the chat (fixed): file size, audio and video length, video frames (one a second, at most this many). */
export const MAX_BYTES = 100 * 1024 * 1024, MAX_AUDIO_SEC = 300, MAX_VIDEO_SEC = 120;
const MAX_FRAMES = 90, FRAME_W = 384;
export const MEDIA_FILE = /\.(mp3|wav|ogg|oga|opus|m4a|aac|flac|weba|webm|mp4|m4v|mov|mkv|ogv|avi)$/i;
export const IMAGE_FILE = /\.(png|jpe?g|gif|webp|bmp)$/i;
export const mmss = (sec: number) => `${Math.floor(sec / 60)}:${String(Math.round(sec % 60)).padStart(2, "0")}`;

/** A clip's sound: decoded by Chromium (audio files and video containers alike), mixed to mono 16 kHz, as 16-bit WAV. */
export async function toWav(buf: ArrayBuffer): Promise<{ wav: Uint8Array; sec: number }> {
  const ac = new AudioContext();
  let ab: AudioBuffer;
  try { ab = await ac.decodeAudioData(buf); } finally { void ac.close(); }
  const rate = 16_000, len = Math.max(1, Math.ceil(ab.duration * rate));
  const off = new OfflineAudioContext(1, len, rate);
  const src = off.createBufferSource();
  src.buffer = ab;
  src.connect(off.destination); // a mono destination mixes the channels down
  src.start();
  const pcm = (await off.startRendering()).getChannelData(0);
  const dv = new DataView(new ArrayBuffer(44 + pcm.length * 2));
  const str = (o: number, s: string) => { for (let i = 0; i < s.length; i++) dv.setUint8(o + i, s.charCodeAt(i)); };
  str(0, "RIFF"); dv.setUint32(4, 36 + pcm.length * 2, true); str(8, "WAVE");
  str(12, "fmt "); dv.setUint32(16, 16, true); dv.setUint16(20, 1, true); dv.setUint16(22, 1, true);
  dv.setUint32(24, rate, true); dv.setUint32(28, rate * 2, true); dv.setUint16(32, 2, true); dv.setUint16(34, 16, true);
  str(36, "data"); dv.setUint32(40, pcm.length * 2, true);
  for (let i = 0; i < pcm.length; i++) dv.setInt16(44 + i * 2, Math.max(-1, Math.min(1, pcm[i])) * 0x7fff, true);
  return { wav: new Uint8Array(dv.buffer), sec: ab.duration };
}

/** Waits for one event of a media element (or its error, or the time running out). */
const once = (el: HTMLMediaElement, ev: string, ms: number) => new Promise<boolean>((resolve) => {
  const done = (ok: boolean) => { clearTimeout(timer); el.removeEventListener(ev, yes); el.removeEventListener("error", no); resolve(ok); };
  const yes = () => done(true), no = () => done(false);
  const timer = setTimeout(() => done(false), ms);
  el.addEventListener(ev, yes);
  el.addEventListener("error", no);
});

/** A media file in a hidden video element: its length and picture size; null when Chromium cannot read it. */
export async function probe(url: string): Promise<{ v: HTMLVideoElement; sec: number } | null> {
  const v = document.createElement("video");
  v.muted = true; v.preload = "auto"; v.src = url;
  if (!(await once(v, "loadedmetadata", 15_000))) return null;
  let sec = v.duration;
  if (!Number.isFinite(sec)) { // a recorded webm knows its length only once read to the end
    v.currentTime = 1e9;
    await once(v, "seeked", 5000);
    sec = v.duration;
    v.currentTime = 0;
  }
  return { v, sec: Number.isFinite(sec) ? sec : 0 };
}

/** Frames of a video: one a second, at most MAX_FRAMES spread evenly, FRAME_W wide, as JPEG. */
export async function grabFrames(v: HTMLVideoElement, sec: number): Promise<Blob[]> {
  const n = Math.min(MAX_FRAMES, Math.max(1, Math.floor(sec))), out: Blob[] = [];
  const w = Math.min(FRAME_W, v.videoWidth), hh = Math.max(1, Math.round((v.videoHeight * w) / v.videoWidth));
  const cv = document.createElement("canvas");
  cv.width = w; cv.height = hh;
  const g = cv.getContext("2d")!;
  for (let i = 0; i < n; i++) {
    v.currentTime = Math.min(Math.max(0, sec - 0.05), ((i + 0.5) * sec) / n);
    if (!(await once(v, "seeked", 8000))) continue;
    g.drawImage(v, 0, 0, w, hh);
    const b = await new Promise<Blob | null>((r) => cv.toBlob(r, "image/jpeg", 0.75));
    if (b) out.push(b);
  }
  return out;
}

