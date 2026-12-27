// The files of a run: a look at them before anything is done, and their copies in the run's folder.
import { createHash } from "crypto";
import * as fs from "fs";
import * as path from "path";
import type { FlowFile, FlowKind } from "../../flowTypes";
import { inFolder, realPath } from "../core/folders";

const KINDS: [FlowKind, RegExp][] = [["image", /\.(png|jpe?g|webp|gif|bmp|avif|svg|heic|heif|tiff?|tga|psd)$/i], ["model", /\.(fbx|glb|gltf|obj|stl|ply|blend|dae|usdz?)$/i],
  ["video", /\.(mp4|webm|mov|mkv|avi)$/i], ["audio", /\.(wav|mp3|ogg|m4a|flac|opus)$/i],
  ["code", /\.(ts|tsx|js|jsx|mjs|cs|py|cpp|cc|c|h|hpp|java|kt|go|rs|rb|php|swift|lua|gd|shader|hlsl|glsl|css|html?|json|ya?ml|xml|toml|sql|sh|ps1|patch|diff|md|txt|csv)$/i]];
export const kindOf = (file: string): FlowKind => KINDS.find(([, x]) => x.test(file))?.[0] ?? "any";
const MOST_BYTES = 500 * 1024 * 1024;

const sum = async (file: string) => createHash("sha1").update(await fs.promises.readFile(file)).digest("hex");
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
/** Files into a folder of the run, under names of their own there; those that lie in it already stay. A string: why it did not work. */
export async function keep(list: FlowFile[], dir: string): Promise<{ files: FlowFile[]; copied: string[] } | string> {
  const files: FlowFile[] = [], copied: string[] = [];
  for (const f of list) {
    let to = f.path;
    if (f.size && !inFolder(dir, to)) { // (a folder is read where it lies)
      const { name, ext } = path.parse(f.path);
      for (let n = 1; ; n++) { to = path.join(dir, n === 1 ? name + ext : `${name}-${n}${ext}`); if (!fs.existsSync(to)) break; }
      try { fs.mkdirSync(dir, { recursive: true }); copied.push(to); await fs.promises.copyFile(f.path, to); } catch (e) { drop(copied); return `The file was not copied: ${f.path}: ${e instanceof Error ? e.message : e}`; }
    }
    files.push({ ...f, name: path.basename(to), path: to });
  }
  return { files, copied };
}
export const drop = (list: string[]) => { for (const f of list) try { fs.rmSync(f, { force: true }); } catch { /* it stays */ } };
