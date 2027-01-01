// The memory of the computer that is left for programs. Focus itself opens nothing more beside others with less than this; what goes alone always goes.
import * as os from "os";

export const LEAST_FREE = 2 * 1024 ** 3;
/** Bytes. (A Mac keeps files in the memory it has to spare: that is given back at once and counts as free.) */
export function freeMemory(): number {
  const m = process.platform === "darwin" ? (process as unknown as { getSystemMemoryInfo?(): { free: number; fileBacked?: number; purgeable?: number } }).getSystemMemoryInfo?.() : undefined;
  return m ? (m.free + (m.fileBacked ?? 0) + (m.purgeable ?? 0)) * 1024 : os.freemem();
}
