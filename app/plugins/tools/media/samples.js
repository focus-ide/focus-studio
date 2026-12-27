// Samples for media: synthetic WAV audio (clean, voice, quiet, clipped, seamless loop, bad loop seam, leading/trailing silence, corrupt)
// and synthetic minimal WebM (VP8 + Opus) videos (moving clean, black frames, frozen frames, A/V sync mismatch, silent video, disabled checks).
import { probeContainerVideo } from "./main.js";

/** Build a valid 16-bit PCM WAV buffer from sample generator fn(i, sampleRate, totalFrames) -> [-1, 1] or [L, R]. */
function wav(seconds, fn, { sampleRate = 44100, channels = 1 } = {}) {
  const frames = Math.max(1, Math.round(seconds * sampleRate));
  const dataBytes = frames * channels * 2;
  const buf = Buffer.alloc(44 + dataBytes);
  buf.write("RIFF", 0);
  buf.writeUInt32LE(36 + dataBytes, 4);
  buf.write("WAVE", 8);
  buf.write("fmt ", 12);
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20);
  buf.writeUInt16LE(channels, 22);
  buf.writeUInt32LE(sampleRate, 24);
  buf.writeUInt32LE(sampleRate * channels * 2, 28);
  buf.writeUInt16LE(channels * 2, 32);
  buf.writeUInt16LE(16, 34);
  buf.write("data", 36);
  buf.writeUInt32LE(dataBytes, 40);
  let off = 44;
  for (let i = 0; i < frames; i++) {
    const v = fn(i, sampleRate, frames);
    const list = Array.isArray(v) ? v : [v];
    for (let c = 0; c < channels; c++) {
      const clamped = Math.max(-1, Math.min(1, list[c] ?? list[0] ?? 0));
      buf.writeInt16LE(Math.round(clamped * 32767), off);
      off += 2;
    }
  }
  return buf;
}

// ---- Minimal self-contained WebM (EBML + VP8 keyframes + Opus packets) muxer for real Chromium <video> tests ----

const VP8 = {
  black: Buffer.from("8AIAnQEqQABAAAAHCIWFiJmEiAEkEAAzgeITAFWRB7mA/v+rUIA=", "base64"),
  grey: Buffer.from("8AIAnQEqQABAAAAHCIWFiJmEiAEkEAAzgeITAFWRB7mA/sPgAA==", "base64"),
  bright: Buffer.from("0AUAnQEqQABAAAAHCIWFiJmEiAEkEBlHKF/AfwB133gP4A/rdvAcz8HQShiZAgV+iUT0Jm93wAD+//5/5l///XbUBceheFqgcXhsuH/Sej/6JPY1mWaL6r40VB1fDMC/+2eJn/MwTtZeF/fVfGioOsyf+2eAAA==", "base64"),
  blue: Buffer.from("MAYAnQEqQABAAAAHCIWFiJmEiAEkEMsF8A/oDI++FvhPwH8Adix4D+AP6A7gCC2q1Zu2lOReHal3sQD+9WVuvOqP5y1Tumd1ay9n/o1C/f51AEH5S3VHofOTptptjO/fM4cNzu92XryK3eA=", "base64"),
  headA: Buffer.from("8AIAnQEqQABAAAAHCIWFiJmEiAEkEAAzgeITAFWRB7mA/uy0AA==", "base64"),
  headB: Buffer.from("0AMAnQEqQABAAAAHCIWFiJmEiAEkEAA2g8fhKLSPvuOJY/5WW6k4AP7stMf9TgAA", "base64"),
};

// 20 ms 48 kHz mono 400 Hz Opus audio packets
const OPUS_PKT = Buffer.from("+K2o3jNV/Yc1R3qRRrbw+lV46/g83KCfCi/Rp25oBenlUdLaSSX17rxb0NFjVdsHf2U6Vs7VxmaSACaymW6i+9PlCABeS3TJbpZ+KlZpDhIr3tnsq6jQTcd2XBa/n1ZIzqaFtZaFPxtDTcLhBYL9RZ5HAmfhvv+8ONsdstiZSaLkxfk=", "base64");

function ebml(idBytes, payload) {
  const len = payload.length;
  let size;
  if (len < 0x7f) size = Buffer.from([0x80 | len]);
  else if (len < 0x3fff) size = Buffer.from([0x40 | (len >> 8), len & 0xff]);
  else if (len < 0x1fffff) size = Buffer.from([0x20 | (len >> 16), (len >> 8) & 0xff, len & 0xff]);
  else size = Buffer.from([0x10 | (len >> 24), (len >> 16) & 0xff, (len >> 8) & 0xff, len & 0xff]);
  return Buffer.concat([Buffer.from(idBytes), size, payload]);
}
const ebmlUint = (id, v) => {
  const b = [];
  let n = Math.floor(v);
  do { b.unshift(n & 0xff); n = Math.floor(n / 256); } while (n > 0);
  return ebml(id, Buffer.from(b));
};
const ebmlFloat = (id, v) => { const b = Buffer.alloc(4); b.writeFloatBE(v, 0); return ebml(id, b); };
const ebmlStr = (id, s) => ebml(id, Buffer.from(s, "ascii"));

function simpleBlock(trackNum, relMs, data, keyframe = true) {
  const head = Buffer.alloc(4);
  head[0] = 0x80 | trackNum;
  head.writeInt16BE(relMs, 1);
  head[3] = keyframe ? 0x80 : 0x00;
  return ebml([0xa3], Buffer.concat([head, data]));
}

/** Build a valid WebM container from video frames (each 250 ms) and optional Opus audio duration in ms. */
function webm(frameKeys, { frameMs = 250, audioMs = 0 } = {}) {
  const videoMs = frameKeys.length * frameMs;
  const totalMs = Math.max(videoMs, audioMs);

  const header = ebml([0x1a, 0x45, 0xdf, 0xa3], Buffer.concat([
    ebmlUint([0x42, 0x86], 1),
    ebmlUint([0x42, 0xf7], 1),
    ebmlUint([0x42, 0xf2], 4),
    ebmlUint([0x42, 0xf3], 8),
    ebmlStr([0x42, 0x82], "webm"),
    ebmlUint([0x42, 0x87], 4),
    ebmlUint([0x42, 0x85], 2),
  ]));

  const info = ebml([0x15, 0x49, 0xa9, 0x66], Buffer.concat([
    ebmlUint([0x2a, 0xd7, 0xb1], 1000000), // TimecodeScale = 1 ms
    ebmlFloat([0x44, 0x89], totalMs),
    ebmlStr([0x4d, 0x80], "focus-media-test"),
    ebmlStr([0x57, 0x41], "focus-media-test"),
  ]));

  const videoTrack = ebml([0xae], Buffer.concat([
    ebmlUint([0xd7], 1),
    ebmlUint([0x73, 0xc5], 1),
    ebmlUint([0x83], 1), // video
    ebmlStr([0x86], "V_VP8"),
    ebml([0xe0], Buffer.concat([ebmlUint([0xb0], 64), ebmlUint([0xba], 64)])),
  ]));

  const trackEntries = frameKeys.length ? [videoTrack] : [];
  if (audioMs > 0) {
    // Standard 19-byte OpusHead (RFC 7845): version 1, 1 ch, pre-skip 0, 48000 Hz, gain 0, mapping 0
    const opusHead = Buffer.alloc(19);
    opusHead.write("OpusHead", 0, "ascii");
    opusHead[8] = 1;
    opusHead[9] = 1;
    opusHead.writeUInt16LE(0, 10);
    opusHead.writeUInt32LE(48000, 12);
    opusHead.writeInt16LE(0, 16);
    opusHead[18] = 0;

    trackEntries.push(ebml([0xae], Buffer.concat([
      ebmlUint([0xd7], 2),
      ebmlUint([0x73, 0xc5], 2),
      ebmlUint([0x83], 2), // audio
      ebmlStr([0x86], "A_OPUS"),
      ebml([0x63, 0xa2], opusHead),
      ebml([0xe1], Buffer.concat([ebmlFloat([0xb5], 48000), ebmlUint([0x9f], 1)])),
    ])));
  }
  const tracks = ebml([0x16, 0x54, 0xae, 0x6b], Buffer.concat(trackEntries));

  // Collect timestamped SimpleBlocks (video + optional audio) sorted by timecode
  const events = [];
  frameKeys.forEach((k, idx) => events.push({ t: idx * frameMs, track: 1, data: VP8[k] }));
  for (let t = 0; t < audioMs; t += 20) events.push({ t, track: 2, data: OPUS_PKT });
  events.sort((a, b) => a.t - b.t || a.track - b.track);

  const cluster = ebml([0x1f, 0x43, 0xb6, 0x75], Buffer.concat([
    ebmlUint([0xe7], 0),
    ...events.map((e) => simpleBlock(e.track, e.t, e.data, true)),
  ]));

  const segment = ebml([0x18, 0x53, 0x80, 0x67], Buffer.concat([info, tracks, cluster]));
  return Buffer.concat([header, segment]);
}

export default [
  // ---- Audio samples ----
  {
    name: "clean -18 LUFS stereo sine loop with zero-crossing seam",
    make: async (kit) => [
      await kit.file("clean_loop.wav", wav(1.0, (i, sr) => {
        const v = 0.18 * Math.sin((2 * Math.PI * 400 * i) / sr);
        return [v, v];
      }, { sampleRate: 40000, channels: 2 })),
    ],
    expect: { verdict: "clean" },
  },
  {
    name: "clean faded voice-like tone passes voice preset",
    make: async (kit) => [
      await kit.file("voice.wav", wav(1.2, (i, sr, n) => {
        const env = Math.min(1, i / (sr * 0.02), (n - 1 - i) / (sr * 0.02));
        return env * 0.25 * Math.sin((2 * Math.PI * 300 * i) / sr);
      })),
    ],
    set: { preset: "voice" },
    expect: { verdict: "clean" },
  },
  {
    name: "too quiet audio caught by loudness",
    make: async (kit) => [
      await kit.file("quiet.wav", wav(1.0, (i, sr) => 0.008 * Math.sin((2 * Math.PI * 400 * i) / sr), { sampleRate: 40000 })),
    ],
    expect: { verdict: "look", finds: { loudness: 1 } },
  },
  {
    name: "too loud and clipping audio caught by peak, clipping and loudness",
    make: async (kit) => [
      await kit.file("clipped.wav", wav(1.0, (i, sr) => {
        const s = 1.4 * Math.sin((2 * Math.PI * 400 * i) / sr);
        return Math.max(-1, Math.min(1, s));
      }, { sampleRate: 40000 })),
    ],
    expect: { verdict: "fault", finds: { peak: 1, clipping: true, loudness: 1 } },
  },
  {
    name: "bad loop seam cut at wave peak caught by loop",
    make: async (kit) => [
      await kit.file("bad_loop.wav", wav(1.0, (i, sr) => 0.25 * Math.sin((2 * Math.PI * 400.25 * i) / sr), { sampleRate: 40000 })),
    ],
    expect: { verdict: "look", finds: { loop: 1 } },
  },
  {
    name: "same cut audio with loop disabled passes cleanly",
    make: async (kit) => [
      await kit.file("cut.wav", wav(1.0, (i, sr) => 0.25 * Math.sin((2 * Math.PI * 400.25 * i) / sr), { sampleRate: 40000 })),
    ],
    set: { loop: false },
    expect: { verdict: "clean" },
  },
  {
    name: "leading and trailing dead silence caught by trim",
    make: async (kit) => [
      await kit.file("padded.wav", wav(2.5, (i, sr) => {
        const t = i / sr;
        if (t < 0.8 || t > 1.7) return 0;
        const env = Math.min(1, (t - 0.8) / 0.02, (1.7 - t) / 0.02);
        return env * 0.25 * Math.sin((2 * Math.PI * 400 * i) / sr);
      }, { sampleRate: 40000 })),
    ],
    expect: { verdict: "look", finds: { trim: 2 } },
  },
  {
    name: "completely silent audio reports trim finding and unchecked loudness and clipping",
    make: async (kit) => [
      await kit.file("silent.wav", wav(1.0, () => 0, { sampleRate: 40000 })),
    ],
    expect: { verdict: "look", finds: { trim: 1 }, unchecked: ["loudness", "clipping"] },
  },

  // ---- Video samples (real WebM VP8 + Opus decoded by Chromium) ----
  {
    name: "clean moving WebM video with synced Opus audio",
    make: async (kit) => [
      await kit.file("clean.webm", webm(["bright", "blue", "grey", "bright", "blue", "grey", "bright", "blue"], { frameMs: 250, audioMs: 2000 })),
    ],
    set: { preset: "video" },
    expect: { verdict: "clean" },
  },
  {
    name: "WebM video with 2s blackout caught ONLY by black (not double-flagged as frozen)",
    make: async (kit) => [
      await kit.file("blackout.webm", webm(["bright", "blue", "black", "black", "black", "black", "black", "black", "black", "black", "bright", "blue"], { frameMs: 250, audioMs: 3000 })),
    ],
    set: { preset: "video" },
    expect: { verdict: "fault", finds: { black: 1 } },
  },
  {
    name: "WebM video with 2s frozen section caught by frozen",
    make: async (kit) => [
      await kit.file("frozen.webm", webm(["bright", "blue", "blue", "blue", "blue", "blue", "blue", "blue", "blue", "grey"], { frameMs: 250, audioMs: 2500 })),
    ],
    set: { preset: "video" },
    expect: { verdict: "look", finds: { frozen: 1 } },
  },
  {
    name: "same frozen video with frozen disabled passes cleanly",
    make: async (kit) => [
      await kit.file("slideshow.webm", webm(["bright", "blue", "blue", "blue", "blue", "blue", "blue", "blue", "blue", "grey"], { frameMs: 250, audioMs: 2500 })),
    ],
    set: { preset: "video", frozen: false },
    expect: { verdict: "clean" },
  },
  {
    name: "WebM video with truncated audio track caught by sync",
    make: async (kit) => [
      await kit.file("desync.webm", webm(["bright", "blue", "grey", "bright", "blue", "grey", "bright", "blue", "grey", "bright"], { frameMs: 250, audioMs: 1000 })),
    ],
    set: { preset: "video" },
    expect: { verdict: "look", finds: { sync: 1 } },
  },
  {
    name: "silent VP8-only WebM checks video cleanly and marks audio/sync unchecked",
    make: async (kit) => [
      await kit.file("no_audio.webm", webm(["bright", "blue", "grey", "bright", "blue", "grey"], { frameMs: 250, audioMs: 0 })),
    ],
    set: { preset: "video" },
    expect: { verdict: "partly", unchecked: ["loudness", "peak", "sync"] },
  },

  // ---- Adversarial & near-defect-clean samples (S1-S4, D1-D8) ----
  {
    name: "periodic fs/4 wave [0.6,0,-0.6,0] at 48kHz passes loop without false click",
    make: async (kit) => [
      await kit.file("fs4_loop.wav", wav(1.0, (i) => [0.6, 0, -0.6, 0][i % 4], { sampleRate: 48000 })),
    ],
    set: { loudness: false },
    expect: { verdict: "clean" },
  },
  {
    name: "inter-sample true peak on fs/4 wave [0.75,0.75,-0.75,-0.75] caught by sinc oversampling",
    make: async (kit) => [
      await kit.file("isp.wav", wav(0.5, (i) => [0.75, 0.75, -0.75, -0.75][i % 4], { sampleRate: 48000 })),
    ],
    set: { loudness: false, loop: false },
    expect: { verdict: "fault", finds: { peak: 1 } },
  },
  {
    name: "single 0.25s black frame refined by binary search does not trigger 1.0s black",
    make: async (kit) => [
      await kit.file("brief_flash.webm", webm(["bright", "blue", "grey", "bright", "black", "blue", "grey", "bright", "blue", "grey", "bright", "blue"], { frameMs: 250, audioMs: 3000 })),
    ],
    set: { preset: "video", sampleStep: 0.5, black: { min: 1.0 } },
    expect: { verdict: "clean" },
  },
  {
    name: "shorter video track (2.5s video + 4.5s audio) caught by sync via container timestamps",
    make: async (kit) => [
      await kit.file("short_video.webm", webm(["bright", "blue", "grey", "bright", "blue", "grey", "bright", "blue", "grey", "bright"], { frameMs: 250, audioMs: 4500 })),
    ],
    set: { preset: "video" },
    expect: { verdict: "look", finds: { sync: 1 } },
  },
  {
    name: "1-frame A/V difference (~40ms) passes sync cleanly",
    make: async (kit) => [
      await kit.file("one_frame.webm", webm(["bright", "blue", "grey", "bright", "blue", "grey", "bright", "blue"], { frameMs: 250, audioMs: 2040 })),
    ],
    set: { preset: "video" },
    expect: { verdict: "clean" },
  },
  {
    name: "mostly-static talking-head video (only center 16x16 patch moves) passes frozen cleanly",
    make: async (kit) => [
      await kit.file("talking_head.webm", webm(["headA", "headB", "headA", "headB", "headA", "headB", "headA", "headB", "headA", "headB"], { frameMs: 250, audioMs: 2500 })),
    ],
    set: { preset: "video" },
    expect: { verdict: "clean" },
  },
  {
    name: "coarse sampleStep reports unchecked when black.min is shorter than two steps",
    make: async (kit) => [
      await kit.file("coarse.webm", webm(["bright", "blue", "grey", "bright", "blue", "grey", "bright", "blue"], { frameMs: 250, audioMs: 2000 })),
    ],
    set: { preset: "video", sampleStep: 1.0, black: { min: 0.5 }, frozen: false },
    expect: { verdict: "partly", unchecked: ["black"] },
  },
  {
    name: "clipped then volume-reduced (-1 dBFS flat tops) audio caught by clipping while peak passes",
    make: async (kit) => [
      await kit.file("norm_clipped.wav", wav(1.0, (i, sr) => {
        const s = 1.6 * Math.sin((2 * Math.PI * 200 * i) / sr);
        return Math.max(-1, Math.min(1, s)) * 0.891;
      }, { sampleRate: 48000 })),
    ],
    set: { loudness: false, loop: false },
    expect: { verdict: "fault", finds: { clipping: true } },
  },
  {
    name: "low-level inter-sample peak [0.08,0.08,-0.08,-0.08] caught when peak.max is -20 dBFS",
    make: async (kit) => [
      await kit.file("low_isp.wav", wav(0.5, (i) => [0.08, 0.08, -0.08, -0.08][i % 4], { sampleRate: 48000 })),
    ],
    set: { loudness: false, loop: false, clipping: false, peak: { max: -20 } },
    expect: { verdict: "fault", finds: { peak: 1 } },
  },
  {
    name: "quiet -35 LUFS bad loop seam caught by RMS-relative loop check",
    make: async (kit) => [
      await kit.file("quiet_bad_loop.wav", wav(1.0, (i, sr) => 0.025 * Math.sin((2 * Math.PI * 400.25 * i) / sr), { sampleRate: 40000 })),
    ],
    set: { loudness: false },
    expect: { verdict: "look", finds: { loop: 1 } },
  },
  {
    name: "loud -9 LUFS SFX, -0.5 dBTP hot peak, and mid-track pause with quiet intro pass cleanly",
    make: async (kit) => [
      // -9 LUFS clean SFX (~0.50 amp sine) under sfx preset
      await kit.file("loud_sfx.wav", wav(1.0, (i, sr, n) => {
        const t = i / sr;
        // Mid-track 0.3s pause + quiet (-35 dBFS) intro, no dead silence at edges
        if (t < 0.15) return 0.02 * Math.sin((2 * Math.PI * 400 * i) / sr);
        if (t >= 0.4 && t < 0.7) return 0;
        const env = Math.min(1, (n - 1 - i) / (sr * 0.01));
        return env * 0.55 * Math.sin((2 * Math.PI * 400 * i) / sr);
      }, { sampleRate: 48000 })),
    ],
    set: { preset: "sfx" },
    expect: { verdict: "clean" },
  },
  {
    name: "hot -0.5 dBTP clean tone just below -0.3 dBFS peak ceiling passes cleanly",
    make: async (kit) => [
      await kit.file("hot_clean.wav", wav(0.8, (i, sr) => 0.94 * Math.sin((2 * Math.PI * 400 * i) / sr), { sampleRate: 48000 })),
    ],
    set: { loudness: false, loop: false },
    expect: { verdict: "clean" },
  },
  {
    name: "smooth 20 Hz bass sine (amp 0.9) passes clipping cleanly without false alarm",
    make: async (kit) => [
      await kit.file("bass_20hz.wav", wav(1.0, (i, sr) => 0.9 * Math.sin((2 * Math.PI * 20 * i) / sr), { sampleRate: 48000 })),
    ],
    set: { loudness: false, loop: false },
    expect: { verdict: "clean" },
  },
  {
    name: "smooth quiet 20 Hz bass sine (amp 0.005) passes clipping cleanly without false alarm",
    make: async (kit) => [
      await kit.file("bass_20hz_quiet.wav", wav(1.0, (i, sr) => 0.005 * Math.sin((2 * Math.PI * 20 * i) / sr), { sampleRate: 48000 })),
    ],
    set: { loudness: false, loop: false, trim: false },
    expect: { verdict: "clean" },
  },
  {
    name: "smooth 40 Hz 0 dBFS sine passes clipping cleanly without false alarm",
    make: async (kit) => [
      await kit.file("bass_40hz_0db.wav", wav(1.0, (i, sr) => Math.sin((2 * Math.PI * 40 * i) / sr), { sampleRate: 48000 })),
    ],
    set: { loudness: false, loop: false, peak: false },
    expect: { verdict: "clean" },
  },
  {
    name: "smooth 60 Hz sine (amp 0.72) passes clipping cleanly without false alarm",
    make: async (kit) => [
      await kit.file("bass_60hz_072.wav", wav(1.0, (i, sr) => 0.72 * Math.sin((2 * Math.PI * 60 * i) / sr), { sampleRate: 48000 })),
    ],
    set: { loudness: false, loop: false, peak: false },
    expect: { verdict: "clean" },
  },
  {
    name: "smooth 100 Hz sine (amp 0.99) passes clipping cleanly without false alarm",
    make: async (kit) => [
      await kit.file("tone_100hz_099.wav", wav(1.0, (i, sr) => 0.99 * Math.sin((2 * Math.PI * 100 * i) / sr), { sampleRate: 48000 })),
    ],
    set: { loudness: false, loop: false, peak: false },
    expect: { verdict: "clean" },
  },
  {
    name: "50 Hz bass sine clipped at 0.95 is caught by clipping",
    make: async (kit) => [
      await kit.file("bass_50hz_clip95.wav", wav(1.0, (i, sr) => {
        const s = Math.sin((2 * Math.PI * 50 * i) / sr);
        return Math.max(-0.95, Math.min(0.95, s));
      }, { sampleRate: 48000 })),
    ],
    set: { loudness: false, loop: false, peak: false },
    expect: { verdict: "fault", finds: { clipping: true } },
  },
  {
    name: "20 Hz bass sine clipped at 0.97 (long flat top) is caught by clipping",
    make: async (kit) => [
      await kit.file("bass_20hz_clip97.wav", wav(1.0, (i, sr) => {
        const s = Math.sin((2 * Math.PI * 20 * i) / sr);
        return Math.max(-0.97, Math.min(0.97, s));
      }, { sampleRate: 48000 })),
    ],
    set: { loudness: false, loop: false, peak: false },
    expect: { verdict: "fault", finds: { clipping: true } },
  },
  {
    name: "440 Hz chiptune square wave passes clipping cleanly without false alarm",
    make: async (kit) => [
      await kit.file("square_440hz.wav", wav(0.5, (i, sr) => (Math.sin((2 * Math.PI * 440 * i) / sr) >= 0 ? 0.5 : -0.5), { sampleRate: 48000 })),
    ],
    set: { loudness: false, loop: false },
    expect: { verdict: "clean" },
  },
  {
    name: "clipped audio attenuated down to -21 dB (amp 0.089) is still caught by clipping",
    make: async (kit) => [
      await kit.file("quiet_clipped.wav", wav(1.0, (i, sr) => {
        const s = 1.6 * Math.sin((2 * Math.PI * 200 * i) / sr);
        return Math.max(-1, Math.min(1, s)) * 0.089;
      }, { sampleRate: 48000 })),
    ],
    set: { loudness: false, loop: false },
    expect: { verdict: "fault", finds: { clipping: true } },
  },
  {
    name: "lossy Opus WebM with clipping enabled reports unchecked lossy-codec",
    make: async (kit) => [
      await kit.file("lossy_clip.webm", webm(["bright", "blue", "grey", "bright", "blue", "grey"], { frameMs: 250, audioMs: 1500 })),
    ],
    set: { only: ["clipping"] },
    expect: { verdict: "partly", unchecked: ["clipping"] },
  },
  {
    name: "1-frame A/V difference (250 ms at 4 fps) passes sync cleanly via frame-aware tolerance",
    make: async (kit) => [
      await kit.file("one_frame_4fps.webm", webm(["bright", "blue", "grey", "bright", "blue", "grey", "bright", "blue"], { frameMs: 250, audioMs: 2240 })),
    ],
    set: { preset: "video" },
    expect: { verdict: "clean" },
  },
  {
    name: "borderline 0.5s blackout straddling the 0.5s threshold reports unchecked instead of silent clean",
    make: async (kit) => [
      await kit.file("exact_half_sec.webm", webm(["bright", "blue", "black", "black", "bright", "blue", "grey", "bright"], { frameMs: 250, audioMs: 2000 })),
    ],
    set: { preset: "video", sampleStep: 0.25, black: { min: 0.5 } },
    expect: { verdict: "partly", unchecked: ["black"] },
  },
  {
    name: "definite 0.6s blackout (above 0.5s threshold) caught cleanly by black",
    make: async (kit) => [
      await kit.file("over_half_sec.webm", webm(["bright", "blue", "black", "black", "bright", "blue", "grey", "bright"], { frameMs: 300, audioMs: 2400 })),
    ],
    set: { preset: "video", sampleStep: 0.25, black: { min: 0.5 } },
    expect: { verdict: "fault", finds: { black: 1 } },
  },
  {
    name: "corrupt audio file reports unchecked instead of clean",
    make: async (kit) => [
      await kit.file("broken.mp3", Buffer.from("not-valid-audio-bytes")),
    ],
    expect: { verdict: "partly", unchecked: ["loudness", "peak", "clipping", "loop", "trim"] },
  },
  {
    name: "corrupt video file reports unchecked on video and audio checks",
    make: async (kit) => [
      await kit.file("broken.webm", Buffer.from("not-valid-video-bytes")),
    ],
    expect: { verdict: "partly", unchecked: ["black", "frozen", "sync", "loudness", "peak", "clipping", "loop", "trim"] },
  },
  {
    name: "invalid loudness range refused",
    make: async (kit) => [
      await kit.file("ok.wav", wav(0.5, (i, sr) => 0.2 * Math.sin((2 * Math.PI * 400 * i) / sr), { sampleRate: 40000 })),
    ],
    set: { loudness: { min: -10, max: -20 } },
    expect: { wrong: "loudness.min must be less than loudness.max" },
  },
  {
    name: "container parser handles VFR MP4 stts weighted median (40 ms) + elst + WebM cover track without overwriting video track",
    make: async (kit) => {
      // 1) Minimal synthetic MP4 moov with mvhd (ts=1000) + enabled vide trak (mdhd dur=14s, elst trim=13s, stts: 2x1000ms + 300x40ms)
      const box = (type, payload) => {
        const b = Buffer.alloc(8 + payload.length);
        b.writeUInt32BE(b.length, 0);
        b.write(type, 4, "ascii");
        payload.copy(b, 8);
        return b;
      };
      const mvhd = Buffer.alloc(24); mvhd.writeUInt32BE(1000, 12); mvhd.writeUInt32BE(13000, 16);
      const tkhd = Buffer.alloc(16); tkhd[3] = 1; // enabled
      const mdhd = Buffer.alloc(24); mdhd.writeUInt32BE(1000, 12); mdhd.writeUInt32BE(14000, 16);
      const hdlr = Buffer.alloc(16); hdlr.write("vide", 8, "ascii");
      const elst = Buffer.alloc(20); elst.writeUInt32BE(1, 4); elst.writeUInt32BE(13000, 8);
      const stts = Buffer.alloc(24);
      stts.writeUInt32BE(2, 4);
      stts.writeUInt32BE(2, 8); stts.writeUInt32BE(1000, 12);
      stts.writeUInt32BE(300, 16); stts.writeUInt32BE(40, 20);
      const mp4 = box("moov", Buffer.concat([
        box("mvhd", mvhd),
        box("trak", Buffer.concat([
          box("tkhd", tkhd),
          box("edts", box("elst", elst)),
          box("mdia", Buffer.concat([box("mdhd", mdhd), box("hdlr", hdlr), box("minf", box("stbl", box("stts", stts)))])),
        ])),
      ]));
      const mp4Res = probeContainerVideo(mp4, ".mp4");
      if (!mp4Res || Math.abs(mp4Res.videoDur - 13) > 1e-6 || Math.abs(mp4Res.frameSec - 0.04) > 1e-6) {
        throw new Error(`MP4 container parser mismatch: ${JSON.stringify(mp4Res)}`);
      }
      // 2) WebM with 2.5s video track 1 + 1-frame cover-art video track 3 (no BlockDuration) + Info.Duration 4.5s
      const header = ebml([0x1a, 0x45, 0xdf, 0xa3], Buffer.concat([ebmlStr([0x42, 0x82], "webm")]));
      const info = ebml([0x15, 0x49, 0xa9, 0x66], Buffer.concat([ebmlUint([0x2a, 0xd7, 0xb1], 1000000), ebmlFloat([0x44, 0x89], 4500)]));
      const mkVTrack = (num) => ebml([0xae], Buffer.concat([ebmlUint([0xd7], num), ebmlUint([0x83], 1), ebmlStr([0x86], "V_VP8")]));
      const tracks = ebml([0x16, 0x54, 0xae, 0x6b], Buffer.concat([mkVTrack(1), mkVTrack(3)]));
      const blocks = [
        simpleBlock(3, 0, VP8.bright, true),
        ...Array.from({ length: 10 }, (_, idx) => simpleBlock(1, idx * 250, VP8.blue, true)),
      ];
      const cluster = ebml([0x1f, 0x43, 0xb6, 0x75], Buffer.concat([ebmlUint([0xe7], 0), ...blocks]));
      const wmBytes = Buffer.concat([header, ebml([0x18, 0x53, 0x80, 0x67], Buffer.concat([info, tracks, cluster]))]);
      const wmRes = probeContainerVideo(wmBytes, ".webm");
      if (!wmRes || Math.abs(wmRes.videoDur - 2.5) > 1e-6 || Math.abs(wmRes.frameSec - 0.25) > 1e-6) {
        throw new Error(`WebM multi-track parser mismatch: ${JSON.stringify(wmRes)}`);
      }
      return [await kit.file("clean.webm", webm(["bright", "blue", "grey", "bright", "blue", "grey", "bright", "blue"], { frameMs: 250, audioMs: 2000 }))];
    },
    set: { preset: "video" },
    expect: { verdict: "clean" },
  },
  {
    name: "a recording of sound alone in a .webm is sound, not a broken video",
    make: async (kit) => [await kit.file("voice.webm", webm([], { audioMs: 2000 }))],
    set: { clipping: false, loop: false },
    expect: { verdict: "clean" },
  },
  {
    name: "clean lossy audio (.webm Opus) with default clipping enabled passes cleanly (true peak checked, flat-top noted as lossless-only)",
    make: async (kit) => [await kit.file("voice_default.webm", webm([], { audioMs: 2000 }))],
    set: { loop: false },
    expect: { verdict: "clean" },
  },
  {
    name: "clean moving WebM video without video preset (clipping still enabled) passes cleanly",
    make: async (kit) => [
      await kit.file("clean_default.webm", webm(["bright", "blue", "grey", "bright", "blue", "grey", "bright", "blue"], { frameMs: 250, audioMs: 2000 })),
    ],
    set: { loop: false, trim: false },
    expect: { verdict: "clean" },
  },
  {
    name: "explicit only: ['clipping', 'loudness'] on lossy audio still reports clipping unchecked",
    make: async (kit) => [await kit.file("voice_explicit.webm", webm([], { audioMs: 2000 }))],
    set: { only: ["clipping", "loudness"] },
    expect: { verdict: "partly", unchecked: ["clipping"] },
  },
  {
    name: "clipping named with the settings it has anyway: on lossy audio it is still reported unchecked",
    make: async (kit) => [await kit.file("voice_named.webm", webm([], { audioMs: 2000 }))],
    set: { loop: false, clipping: { as: "fault", run: 3 } },
    expect: { verdict: "partly", unchecked: ["clipping"] },
  },
  {
    name: "explicit only: ['clipping', 'peak'] on lossy video still reports clipping unchecked",
    make: async (kit) => [
      await kit.file("video_explicit.webm", webm(["bright", "blue", "grey", "bright", "blue", "grey"], { frameMs: 250, audioMs: 1500 })),
    ],
    set: { only: ["clipping", "peak"] },
    expect: { verdict: "partly", unchecked: ["clipping"] },
  },
];
