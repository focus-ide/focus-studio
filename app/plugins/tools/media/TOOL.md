# media: inspect audio and video files

**When.** You want objective checks on sound effects, voice lines, music loops, or exported video clips: perceived loudness (LUFS), true peak, flat-top clipping (even after volume reduction), RMS-relative loop clicks, trailing dead silence, black or frozen video frames (block-based so talking heads and cursors pass), and true audio/video track duration drift. Do not use it to judge musicality, voice performance, or speech-to-lip alignment inside a track.

**What to give.** One audio or video file decodable by Chromium (`.wav`, `.mp3`, `.ogg`, `.flac`, `.m4a`, `.aac`, `.opus`, `.webm`, `.mp4`, `.mov`, `.mkv`). If Chromium cannot decode a codec or container, the affected checks report `unchecked` rather than guessing.

**What to turn.**
- Spoken voice or narration: `preset: "voice"` (tighter -22..-13 LUFS window, -1 dBFS peak limit, loop off).
- Short sound effects: `preset: "sfx"` (wider loudness window, tighter 150 ms edge silence, loop off).
- Seamless music/ambience loop: `preset: "loop"` (elevates loop seam click to `fault` with stricter threshold).
- Video clip where silent intro/outro is expected: `preset: "video"` (disables loop and edge-silence checks).
- Static slideshow / screen recording where motionless frames are intentional: `frozen: false`.
- Intentional fade-to-black longer than 0.5 s: raise `black.min` or set `black: false`.
- `sync.drift` (default 0.1 s) automatically expands to `max(drift, 1.5 × frame period)` when frame cadence is read from WebM/MP4 container metadata so 1-frame rounding on low-FPS clips does not trigger false alarms.

**The answer.** `waveform.png` shows the audio envelope with shaded edge-silence regions, red peak/clipping markers, and LUFS/peak stats. Video files also output `strip.png` with timestamped thumbnails and `BLACK` / `FROZEN` badges on defective frames.

**Not checked.** Lip-sync offset inside a track whose total audio and video lengths match, subtitle timing, flat-top sample clipping on lossy formats (`.mp3`, `.ogg`, `.aac`, `.m4a`, `.opus`, `.mp4`, `.webm` — checked on lossless `.wav`/`.flac`; true peak still catches overs on lossy files), or codecs Chromium does not bundle (e.g. ProRes, AC-3, DTS — those report `unchecked`).
