// The files of a run: a look at them before anything is done, their copies in the run's folder, what the user puts beside their words.
import { createHash } from "crypto";
import * as fs from "fs";
import * as path from "path";
import type { FlowFile, FlowGiven, FlowKind, FlowPut } from "../../flowTypes";
import { inFolder, realPath } from "../core/folders";
import { alsoNamed, lockedNow } from "./store";

const KINDS: [FlowKind, RegExp][] = [["image", /\.(png|jpe?g|webp|gif|bmp|avif|svg|heic|heif|tiff?|tga|psd)$/i], ["model", /\.(fbx|glb|gltf|obj|stl|ply|blend|dae|usdz?)$/i],
  ["video", /\.(mp4|webm|mov|mkv|avi)$/i], ["audio", /\.(wav|mp3|ogg|m4a|flac|opus)$/i],
  ["code", /\.(ts|tsx|js|jsx|mjs|cs|py|cpp|cc|c|h|hpp|java|kt|go|rs|rb|php|swift|lua|gd|shader|hlsl|glsl|css|html?|json|ya?ml|xml|toml|sql|sh|ps1|patch|diff|md|txt|csv)$/i]];
export const kindOf = (file: string): FlowKind => KINDS.find(([, x]) => x.test(file))?.[0] ?? "any";
const MOST_BYTES = 500 * 1024 * 1024;

async function sum(file: string): Promise<string> { const h = createHash("sha1"); for await (const part of fs.createReadStream(file)) h.update(part); return h.digest("hex"); }
/** A look at files before anything is done with them. only: the folders they may come from. A string: what is wrong. */
export async function lookOver(home: string, list: string[], dir: string, only?: string[], folder = false): Promise<FlowFile[] | string> {
  const files: FlowFile[] = [];
  for (const raw of list) {
    const src = path.resolve(home, raw.trim().replace(/^file:\/\/\/?/, ""));
    if (only && !only.some((d) => inFolder(realPath(d), realPath(src)))) return `A file from elsewhere: ${raw}. Copy it into ${dir} and give the copy.`;
    let size: number;
    try {
      const st = fs.statSync(src);
      if (folder && st.isDirectory()) { files.push({ name: path.basename(src), path: src, kind: "any", size: 0 }); continue; }
      if (!st.isFile()) return `Not a file: ${raw}`;
      size = st.size;
    } catch { return `There is no such file: ${raw}`; }
    if (!size) return `The file is empty: ${raw}`;
    if (size > MOST_BYTES) return `The file is over 500 MB: ${raw}`;
    const kind = kindOf(src);
    try { for (const f of files) if (f.path === src || (f.size === size && await sum(f.path) === await sum(src))) return `The same file twice: ${raw}${f.path === src ? "" : ` (it is what ${f.name} is)`}`; }
    catch (e) { return `The file cannot be read: ${raw}: ${e instanceof Error ? e.message : e}`; }
    files.push({ name: path.basename(src), path: src, kind, size });
  }
  return files;
}
/** Files into a folder of the run, under names of their own there, each with a print of its content; those that lie in it already stay; so do pictures that lie in the folder rests. given: what the run was given
 *  so far: such a file gets another name there instead of a copy. A string: why it did not work. */
export async function keep(list: FlowFile[], dir: string, { rests = dir, given = [] as FlowFile[] } = {}): Promise<{ files: FlowFile[]; copied: string[] } | string> {
  const files: FlowFile[] = [], copied: string[] = [];
  for (const f of list) {
    let to = f.path;
    if (f.size && !inFolder(dir, to) && !(f.kind === "image" && inFolder(rests, to))) { // (a folder is read where it lies)
      const { name, ext } = path.parse(f.path);
      const same = given.some((x) => x.path === f.path && x.size === f.size && lockedNow(x.path));
      for (let n = 1; ; n++) {
        to = path.join(dir, n === 1 ? name + ext : `${name}-${n}${ext}`);
        if (fs.existsSync(to)) continue;
        try { fs.mkdirSync(dir, { recursive: true }); if (!same || !await alsoNamed(f.path, to)) await fs.promises.copyFile(f.path, to, fs.constants.COPYFILE_EXCL); copied.push(to); break; }
        catch (e) { if ((e as NodeJS.ErrnoException).code === "EEXIST") continue; copied.push(to); drop(copied); return `The file was not copied: ${f.path}: ${e instanceof Error ? e.message : e}`; } // (another copy may have taken the name this moment)
      }
    }
    let print: string | undefined;
    if (f.size) try { print = await sum(to); } catch (e) { drop(copied); return `The file cannot be read: ${to}: ${e instanceof Error ? e.message : e}`; }
    files.push({ ...f, name: path.basename(to), path: to, ...(print ? { print } : {}) });
  }
  return { files, copied };
}
export const drop = (list: string[]) => { for (const f of list) try { fs.unlinkSync(f); } catch { /* it stays */ } }; // (rmSync leaves what is read-only)
/** Of words longer than this a message holds the beginning, all of them lie in a file beside it. */
export const MOST_WORDS = 8000;
/** Words of a message, whole: long ones go into a file in a folder of the run. more: what stands after the beginning, with the name of the file. */
export async function wholeWords(text: string, dir: string, more: (file: string) => string): Promise<{ text: string; files: FlowFile[] }> {
  if (text.length <= MOST_WORDS) return { text, files: [] };
  let file = "";
  for (let n = 1; !file || fs.existsSync(file); n++) file = path.join(dir, `words${n === 1 ? "" : `-${n}`}.md`);
  await fs.promises.mkdir(dir, { recursive: true });
  await fs.promises.writeFile(file, text, { flag: "wx" });
  const kept = await keep([{ name: path.basename(file), path: file, kind: kindOf(file), size: Buffer.byteLength(text) }], dir);
  if (typeof kept === "string") throw new Error(kept);
  return { text: `${text.slice(0, MOST_WORDS - 400).replace(/\s+\S*$/, "")}…\n\n${more(path.basename(file))}`, files: kept.files };
}
/** What the user put beside their words, into a folder of the run: a clip with its frames and its sound. more: they are needed once more. A string: why it did not work. */
export async function keepAlong(home: string, list: FlowPut[], dir: string, more = false): Promise<FlowFile[] | string> {
  const seen = await lookOver(home, list.map((f) => f.path), dir), kept = typeof seen === "string" ? seen : await keep(seen, dir, { rests: path.join(home, "workflow", "runs") }); // (what a run was given stays in its folder: a link to it is enough)
  if (typeof kept === "string") return kept;
  return Promise.all(kept.files.map(async (f, i): Promise<FlowFile> => {
    const { sec, frames = [], sound } = list[i], base = f.path.replace(/\.[^.\\/]*$/, ""), out: FlowFile = { ...f, ...(sec ? { sec } : {}) };
    try {
      if (sound) { await fs.promises.copyFile(sound, `${base}-sound.wav`); out.sound = { path: `${base}-sound.wav` }; }
      if (frames.length) {
        const to = `${base}-frames`;
        await fs.promises.mkdir(to, { recursive: true });
        await Promise.all(frames.map((x, n) => fs.promises.copyFile(x, path.join(to, `${String(n + 1).padStart(3, "0")}.jpg`))));
        out.frames = { path: to, n: frames.length };
      }
    } catch { /* the clip itself is there */ }
    return out;
  })).finally(() => (more ? undefined : dropMade(list)));
}
/** The window made the frames and sounds of clips for this alone. */
export const dropMade = (list: FlowPut[]) => Promise.all(list.flatMap((f) => [...(f.frames ?? []), ...(f.sound ? [f.sound] : [])]).map((x) => fs.promises.rm(x, { force: true }).catch(() => undefined))).then(() => undefined);
/** ... as the AIs read of it. */
export const beside = (list: FlowFile[]) => list.map((f, i) => `  ${i + 1}. ${f.path}${f.board ? ` (${f.board} of the board, as it was then)` : ""}${f.frames || f.sound ? ` (${[f.sec ? `${Math.round(f.sec)} s` : "",
  f.frames ? `its frames in order: ${f.frames.path}, 001.jpg to ${String(f.frames.n).padStart(3, "0")}.jpg` : "", f.sound ? `its sound: ${f.sound.path}` : ""].filter(Boolean).join("; ")})` : ""}`).join("\n");
/** Of a parcel that was given in the user's place: what the user wrote, whole, then how the one who leads puts it. */
const wordsIn = (g: Pick<FlowGiven, "text" | "by" | "quote">) => { const own = g.quote?.trim(), text = g.text.trim(); return !own || own === text ? g.text : `"${own}"${text ? `\n${g.by ?? "The one who leads"} puts it so: ${g.text}` : ""}`; };
/** The words of a parcel and what lies beside them. */
export const textOf = (g: Pick<FlowGiven, "text" | "along" | "by" | "quote">) => [wordsIn(g), g.along?.length ? `  files that go with ${g.text ? "these words" : "it"}:\n${beside(g.along)}` : ""].filter(Boolean).join("\n");
