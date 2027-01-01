// Pictures of 3D models for their tiles: a view page of the window takes each once (window/modelShots.ts), here they are kept in Focus's own
// folder, by what the file is. Taken anew when the file, or a picture of its surface, has changed.
import { createHash } from "crypto";
import { app } from "electron";
import * as fs from "fs";
import * as path from "path";

/** What the window learned of the model on the way. */
export interface ModelFacts { tris: number }
const dir = () => path.join(app.getPath("userData"), "model-pictures");
const MOST = 600;
/** Another number: the pictures are taken anew, the way they are taken has changed. */
const SORT = 1;

/** The place of its picture, without the ending; "": there is no such file. */
async function placeOf(file: string, skins: string[], cut: boolean): Promise<string> {
  const sum = createHash("sha1").update(`${SORT}${cut ? "cut 2" : ""}\n`);
  try { for (const f of [file, ...skins]) { const st = await fs.promises.stat(f); sum.update(`${path.resolve(f).toLowerCase()}|${st.size}|${st.mtimeMs}\n`); } } catch { return ""; }
  return path.join(dir(), sum.digest("hex"));
}
/** cut: the model alone, cut out along its edge. */
export async function modelThumb(file: string, skins: string[], cut = false): Promise<{ path: string; facts: ModelFacts } | undefined> {
  const at = await placeOf(file, skins, cut);
  try { return at ? { path: `${at}.webp`, facts: JSON.parse(await fs.promises.readFile(`${at}.json`, "utf8")) as ModelFacts } : undefined; } catch { return undefined; }
}
/** Its address, "": it was not kept. */
export async function keepModelThumb(file: string, skins: string[], bytes: Uint8Array, facts: unknown, cut = false): Promise<string> {
  const at = await placeOf(file, skins, cut);
  if (!at || !(bytes instanceof Uint8Array) || !bytes.length || bytes.length > 4_000_000) return "";
  try {
    await fs.promises.mkdir(dir(), { recursive: true });
    await fs.promises.writeFile(`${at}.webp`, bytes);
    await fs.promises.writeFile(`${at}.json`, JSON.stringify({ tris: Number((facts as ModelFacts | undefined)?.tris) || 0 })); // the last: with it the picture counts
    void tidy();
    return `${at}.webp`;
  } catch { return ""; }
}
/** The oldest go when there are too many. */
async function tidy() {
  try {
    const all = (await fs.promises.readdir(dir())).filter((f) => f.endsWith(".webp"));
    if (all.length <= MOST) return;
    const aged = await Promise.all(all.map(async (f) => ({ f, at: (await fs.promises.stat(path.join(dir(), f))).mtimeMs })));
    for (const { f } of aged.sort((a, b) => a.at - b.at).slice(0, all.length - MOST)) for (const e of [".webp", ".json"]) await fs.promises.rm(path.join(dir(), f.replace(/\.webp$/, e)), { force: true });
  } catch { /* next time */ }
}
