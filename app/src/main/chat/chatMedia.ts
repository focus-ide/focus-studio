// Audio and video clips of a chat: kept in the tab's folder, given to each AI in the form it can take.
import { app, ipcMain } from "electron";
import * as fs from "fs";
import * as path from "path";
import { duoRel } from "../tabs/tabFolders";
import { fullName, memberOf, presentIn, tabs } from "../tabs/tabs";
import { duoNews } from "./chatDelivery";
import { duoImageSize, duoImgDir, duoLock } from "./chatImages";
import { type DuoAgent, type DuoMedia, type DuoMsg, duoState } from "./chatState";

const DUO_MAX_MEDIA = 4;
/** Clips the user attached (the window prepared them in Focus's paste folder: original, WAV, frames): moved into the
 *  chat's folder next to its images. */
export function duoMediaKeep(id: string, n: number, list: DuoMedia[]): DuoMedia[] {
  const dir = duoImgDir(id), paste = path.join(app.getPath("userData"), "paste") + path.sep, kept: DuoMedia[] = [];
  const move = (src: string | undefined, dst: string): string | undefined => {
    if (!src || !path.resolve(src).startsWith(paste)) return undefined; // only what the window prepared
    try {
      fs.mkdirSync(path.dirname(dst), { recursive: true });
      try { fs.renameSync(src, dst); } catch { fs.copyFileSync(src, dst); fs.rmSync(src, { force: true }); }
      return duoLock(dst);
    } catch { return undefined; }
  };
  for (const m of list.slice(0, DUO_MAX_MEDIA)) {
    const k = `${n}-${m.kind === "video" ? "v" : "a"}${kept.length + 1}`;
    const file = move(String(m.file ?? ""), path.join(dir, `${k}${path.extname(String(m.file ?? "")).toLowerCase()}`));
    if (!file) continue;
    const out: DuoMedia = { kind: m.kind === "video" ? "video" : "audio", file, sec: Math.max(0, Number(m.sec) || 0) };
    const wav = move(m.audio, path.join(dir, `${k}-sound.wav`));
    if (wav) out.audio = wav;
    const frames = (Array.isArray(m.frames) ? m.frames : []).map((f, i) =>
      move(String(f), path.join(dir, `${k}-frames`, `${String(i + 1).padStart(3, "0")}.jpg`))).filter((f): f is string => !!f);
    if (frames.length) out.frames = frames;
    if (out.kind === "video" && frames[0]) [out.w, out.h] = duoImageSize(frames[0]); // the window sizes its player by it
    kept.push(out);
  }
  return kept;
}

const mmss = (sec: number) => `${Math.floor(sec / 60)}:${String(Math.round(sec % 60)).padStart(2, "0")}`;

/** Who in the tab can hear a clip (ChatGPT can, Claude cannot), as a note for one that cannot. */
function hearer(id: string): string {
  const m = tabs.get(id) && presentIn(tabs.get(id)!).find((x) => x.kind === "codex");
  return m ? `you cannot hear its sound, ${fullName(m)} can` : "you cannot hear its sound; a ChatGPT in the tab could";
}
/** The line about a message's clips as an AI gets it: what there is and how to get it. */
export function duoMediaNote(id: string, m: DuoMsg, agent: DuoAgent): string {
  return (m.media ?? []).map((x) => {
    const what = x.kind === "video"
      ? `video ${mmss(x.sec)}, ${x.frames?.length ?? 0} frames${x.audio ? ", with sound" : ", no sound"}`
      : `audio ${mmss(x.sec)}`;
    const how = memberOf(id, agent)?.kind === "codex"
      ? (x.kind === "video" ? `chat_media(${m.n}) shows its frames and plays its sound` : `chat_media(${m.n}) plays it to you`)
      : x.kind === "video" ? `mcp__focus__chat_media(${m.n}) shows its frames${x.audio ? `; ${hearer(id)}` : ""}`
        : hearer(id);
    return `[${what}: ${duoRel(id, x.file)} - ${how}]`;
  }).join("\n");
}

const DUO_CLAUDE_FRAMES = 12; // frames per chat_media call for Claude (its tool answers have a size cap)
/** chat_media for an AI: JSON for the server - text, frame files (Claude: a page of them), the WAV (ChatGPT only). */
function duoMediaFor(id: string, agent: DuoAgent, n: number, start: number): string {
  const m = duoState(id).msgs.find((x) => x.n === n);
  if (!m) return JSON.stringify({ text: `There is no message #${n} in the chat.` });
  if (!m.media?.length && !m.images?.length) return JSON.stringify({ text: `Message #${n} has no images, audio or video.` });
  const text: string[] = [], frames: string[] = [], audio: string[] = [];
  // its images first (on the first page): '#n/1', '#n/2'... are how chat_post and the board take them again
  if (m.images?.length && start === 0) {
    text.push(`Images of #${n}, in order: ${m.images.map((p, i) => `#${n}/${i + 1} (${duoRel(id, p)})`).join(", ")}.`);
    frames.push(...m.images);
  }
  (m.media ?? []).forEach((x, i) => {
    const head = `Clip ${i + 1} of #${n}: ${x.kind} ${mmss(x.sec)}, file ${duoRel(id, x.file)}`;
    const all = x.frames ?? [];
    if (memberOf(id, agent)?.kind === "codex") {
      text.push(`${head}.` + (all.length ? ` ${all.length} frames follow, one every ${(x.sec / all.length).toFixed(1)} s, in order.` : "") +
        (x.audio ? " Its sound follows as audio." : x.kind === "video" ? " It has no sound." : ""));
      frames.push(...all);
      if (x.audio) audio.push(x.audio);
      return;
    }
    if (x.kind === "audio") { text.push(`${head}. Audio only: ${hearer(id)}.`); return; }
    const from = Math.max(0, Math.min(start, all.length)), page = all.slice(from, from + DUO_CLAUDE_FRAMES);
    text.push(`${head}. Frames ${page.length ? `${from + 1}-${from + page.length}` : "none"} of ${all.length}, one every ` +
      `${(x.sec / Math.max(1, all.length)).toFixed(1)} s, follow in order.` +
      (from + page.length < all.length ? ` Next: chat_media(${n}, start=${from + page.length}).` : "") +
      (x.audio ? ` It has sound: ${hearer(id)}.` : " It has no sound."));
    frames.push(...page);
  });
  return JSON.stringify({ text: text.join("\n"), frames, audio });
}

export function registerChatMediaIpc() {
  ipcMain.handle("duo-media", (_e, id: string, agent: string, n: number, start?: number, helper?: boolean) => {
    const out = duoMediaFor(String(id), String(agent), Number(n), Math.max(0, Number(start) || 0));
    const news = helper ? "" : duoNews(String(id), String(agent));
    if (!news) return out;
    try { const j = JSON.parse(out); j.text = `${j.text ?? ""}\n\n${news}`; return JSON.stringify(j); } catch { return out; }
  });
}
