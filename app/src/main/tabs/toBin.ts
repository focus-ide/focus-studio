// To the Recycle Bin without a window of Windows: a folder that some program holds is not handed to it, for it would ask the person about it in words of its own.
import { shell } from "electron";
import * as fs from "fs";
import * as path from "path";
import { log } from "../core/log";
import { sleep } from "../core/processes";

/** So long the programs may take to let go of a folder. */
export const LET_GO = { ms: 10_000 };
/** Some program holds the folder, or a file in it. */
export class Held extends Error {}

const ASIDE = ".focus-bin";
/** Nobody holds anything in it: only then a folder can be renamed. It has its name back at once. */
async function isFree(dir: string): Promise<boolean> {
  const aside = `${dir}${ASIDE}`;
  try { fs.renameSync(dir, aside); }
  catch (e) { if (["EPERM", "EACCES", "EBUSY"].includes((e as NodeJS.ErrnoException).code ?? "")) return false; throw e; }
  for (let left = 100; ; left--) {
    try { fs.renameSync(aside, dir); return true; }
    catch (e) { if (!left) throw new Error(`${aside}: ${e instanceof Error ? e.message : e}`); await sleep(100); }
  }
}
/** At the start: Focus ended between the two names. What lies in the folders of `within`, and each of `dirs`, has its own again, unless there is another of that name by now. */
export function backFromAside(within: string[], dirs: string[] = []) {
  const all = within.flatMap((d) => { try { return fs.readdirSync(d).filter((n) => n.endsWith(ASIDE)).map((n) => path.join(d, n.slice(0, -ASIDE.length))); } catch { return []; } });
  for (const d of new Set([...all, ...dirs])) try { if (!fs.existsSync(d) && fs.existsSync(`${d}${ASIDE}`)) { fs.renameSync(`${d}${ASIDE}`, d); log(`a folder has its name back: ${d}`); } } catch (e) { log(`a folder keeps the name ${d}${ASIDE}: ${e}`); }
}
/** Throws Held when it was not let go of in time: it lies where it lay. */
export async function toBin(dir: string) {
  for (const end = Date.now() + LET_GO.ms; !await isFree(dir); await sleep(300)) if (Date.now() > end) throw new Held(dir);
  await shell.trashItem(dir);
}
