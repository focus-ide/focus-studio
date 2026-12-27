// A file of text for the tools in a process of their own and in a window: import { plainText } from "../_lib/text.js";

/** UTF-8, or UTF-16 with its mark. Another encoding is told and not guessed: a wrong guess would pass for a changed text. It throws; e.why: the key of the words for
 *  job.unchecked. */
export async function plainText(io, path) {
  const bytes = await io.read(path), [a, b] = bytes, name = a === 0xff && b === 0xfe ? "utf-16le" : a === 0xfe && b === 0xff ? "utf-16be" : "utf-8";
  try { return new TextDecoder(name, { fatal: true }).decode(bytes); } catch { throw Object.assign(new Error("not UTF-8"), { why: "text.encoding" }); }
}
