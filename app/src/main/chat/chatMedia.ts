// Audio and video clips of a chat: kept in the tab's folder, given to each AI in the form it can take.
import { app, ipcMain } from "electron";
import * as fs from "fs";
import * as path from "path";
import { relToTab } from "../tabs/tabFolders";
import { fullName, memberOf, presentIn, tabs } from "../tabs/tabs";
import { chatNews } from "./chatDelivery";
import { imageSize, chatImageDir, lockFile } from "./chatImages";
import { type MemberId, type ChatMedia, type ChatMsg, tabState } from "./chatState";

const MAX_CLIPS = 4;
/** Clips the user attached (the window prepared them in Focus's paste folder: original, WAV, frames): moved into the
 *  chat's folder next to its images. */
export function keepClips(id: string, n: number, list: ChatMedia[]): ChatMedia[] {
  const dir = chatImageDir(id), paste = path.join(app.getPath("userData"), "paste") + path.sep, kept: ChatMedia[] = [];
  const move = (src: string | undefined, dst: string): string | undefined => {
    if (!src || !path.resolve(src).startsWith(paste)) return undefined; // only what the window prepared
    try {
      fs.mkdirSync(path.dirname(dst), { recursive: true });
      try { fs.renameSync(src, dst); } catch { fs.copyFileSync(src, dst); fs.rmSync(src, { force: true }); }
      return lockFile(dst);
    } catch { return undefined; }
  };
  for (const m of list.slice(0, MAX_CLIPS)) {
    const k = `${n}-${m.kind === "video" ? "v" : "a"}${kept.length + 1}`;
    const file = move(String(m.file ?? ""), path.join(dir, `${k}${path.extname(String(m.file ?? "")).toLowerCase()}`));
    if (!file) continue;
    const out: ChatMedia = { kind: m.kind === "video" ? "video" : "audio", file, sec: Math.max(0, Number(m.sec) || 0) };
    const wav = move(m.audio, path.join(dir, `${k}-sound.wav`));
    if (wav) out.audio = wav;
    const frames = (Array.isArray(m.frames) ? m.frames : []).map((f, i) =>
      move(String(f), path.join(dir, `${k}-frames`, `${String(i + 1).padStart(3, "0")}.jpg`))).filter((f): f is string => !!f);
    if (frames.length) out.frames = frames;
    if (out.kind === "video" && frames[0]) [out.w, out.h] = imageSize(frames[0]); // the window sizes its player by it
    kept.push(out);
  }
  return kept;
}

const mmss = (sec: number) => `${Math.floor(sec / 60)}:${String(Math.round(sec % 60)).padStart(2, "0")}`;

/** Who in the tab can hear a clip (Claude cannot), as a note for one that cannot. */
function hearer(id: string): string {
  const m = tabs.get(id) && presentIn(tabs.get(id)!).find((x) => x.kind !== "claude");
  return m ? `you cannot hear its sound, ${fullName(m)} can` : "you cannot hear its sound; a ChatGPT or a Gemini in the tab could";
}
/** The line about a message's clips as an AI gets it: what there is and how to get it. */
export function clipsNote(id: string, m: ChatMsg, agent: MemberId): string {
  return (m.media ?? []).map((x) => {
    const what = x.kind === "video"
      ? `video ${mmss(x.sec)}, ${x.frames?.length ?? 0} frames${x.audio ? ", with sound" : ", no sound"}`
      : `audio ${mmss(x.sec)}`;
    const kind = memberOf(id, agent)?.kind;
    const how = kind === "gemini" ? `read_file opens the ${x.kind} itself, with its sound${x.kind === "video" ? `; chat_media(${m.n}) shows its frames` : ""}`
      : kind === "codex"
      ? (x.kind === "video" ? `chat_media(${m.n}) shows its frames and plays its sound` : `chat_media(${m.n}) plays it to you`)
      : x.kind === "video" ? `mcp__focus__chat_media(${m.n}) shows its frames${x.audio ? `; ${hearer(id)}` : ""}`
        : hearer(id);
    return `[${what}: ${relToTab(id, x.file)} - ${how}]`;
  }).join("\n");
}

const FRAMES_PAGE = 12; // frames per chat_media call (Claude's tool answers have a size cap; ChatGPT gets them all)
/** chat_media for an AI: JSON for the server - text, frame files (a page of them; ChatGPT: all), the WAV (ChatGPT only). */
function mediaFor(id: string, agent: MemberId, n: number, start: number): string {
  const m = tabState(id).msgs.find((x) => x.n === n);
  if (!m) return JSON.stringify({ text: `There is no message #${n} in the chat.` });
  if (!m.media?.length && !m.images?.length) return JSON.stringify({ text: `Message #${n} has no images, audio or video.` });
  const text: string[] = [], frames: string[] = [], audio: string[] = [], kind = memberOf(id, agent)?.kind;
  const sound = kind === "gemini" ? "open the file with read_file to hear it" : hearer(id);
  // its images first (on the first page): '#n/1', '#n/2'... are how chat_post and the board take them again
  if (m.images?.length && start === 0) {
    text.push(`Images of #${n}, in order: ${m.images.map((p, i) => `#${n}/${i + 1} (${relToTab(id, p)})`).join(", ")}.`);
    frames.push(...m.images);
  }
  (m.media ?? []).forEach((x, i) => {
    const head = `Clip ${i + 1} of #${n}: ${x.kind} ${mmss(x.sec)}, file ${relToTab(id, x.file)}`;
    const all = x.frames ?? [];
    if (kind === "codex") {
      text.push(`${head}.` + (all.length ? ` ${all.length} frames follow, one every ${(x.sec / all.length).toFixed(1)} s, in order.` : "") +
        (x.audio ? " Its sound follows as audio." : x.kind === "video" ? " It has no sound." : ""));
      frames.push(...all);
      if (x.audio) audio.push(x.audio);
      return;
    }
    if (x.kind === "audio") { text.push(`${head}. Audio only: ${sound}.`); return; }
    const from = Math.max(0, Math.min(start, all.length)), page = all.slice(from, from + FRAMES_PAGE);
    text.push(`${head}. Frames ${page.length ? `${from + 1}-${from + page.length}` : "none"} of ${all.length}, one every ` +
      `${(x.sec / Math.max(1, all.length)).toFixed(1)} s, follow in order.` +
      (from + page.length < all.length ? ` Next: chat_media(${n}, start=${from + page.length}).` : "") +
      (x.audio ? ` It has sound: ${sound}.` : " It has no sound."));
    frames.push(...page);
  });
  return JSON.stringify({ text: text.join("\n"), frames, audio });
}

export function registerChatMediaIpc() {
  ipcMain.handle("chat-media", (_e, id: string, agent: string, n: number, start?: number, helper?: boolean) => {
    const out = mediaFor(String(id), String(agent), Number(n), Math.max(0, Number(start) || 0));
    const news = helper ? "" : chatNews(String(id), String(agent));
    if (!news) return out;
    try { const j = JSON.parse(out); j.text = `${j.text ?? ""}\n\n${news}`; return JSON.stringify(j); } catch { return out; }
  });
}
