// Files an AI names that lie outside of what is its own. What an AI may read its own program decides, and asks the user; what Focus reads at an AI's word goes past that question: so it takes
// only what lies in the folders of its work, what an AI of the chat drew, and what the user named in the chat.
import * as path from "path";
import { tabState } from "../chat/chatState";
import { inFolder, isWide, onNetwork, realPath } from "../core/folders";
import { grokPictures } from "../members/grokProgram";
import { codexHome } from "../members/subscriptions";
import { type Member, presentIn, type Tab } from "./tabs";

/** Where the program of an AI keeps what it drew. */
export const drawnBy = (m: Member): string[] => (m.kind === "codex" ? [path.join(codexHome(m.sub), "generated_images")] : m.kind === "grok" ? [grokPictures(m.session) ?? ""] : []).filter(Boolean);
const plain = (x: string) => x.replace(/\\/g, "/").toLowerCase();
/** The user wrote this path in the chat, or that of a folder around it. */
function namedByUser(t: Tab, file: string): boolean {
  const words = tabState(t.id).msgs.flatMap((x) => (x.from === "user" ? [plain(x.text)] : []));
  for (let p = path.resolve(file); !isWide(p); p = path.dirname(p)) {
    const k = plain(p);
    for (const w of words) for (let i = w.indexOf(k); i >= 0; i = w.indexOf(k, i + 1)) if (/^\/?(?:$|[\s"'`»”)\],;:!?]|\.(?:\s|$))/.test(w.slice(i + k.length))) return true; // (not the beginning of another path)
  }
  return false;
}
/** Those of the files that are not to be taken by an AI's word. own: the folders of its work; alone: it sees only what it was handed, the chat does not count. */
export function elsewhere(t: Tab, files: string[], own: string[], alone = false): string[] {
  const dirs = [...own, ...(alone ? [] : presentIn(t).flatMap(drawnBy))].map(realPath);
  return files.filter((f) => { const src = path.resolve(t.home, f.trim().replace(/^file:\/\/\/?/, "")); if (onNetwork(src) && !own.some(onNetwork)) return alone || !namedByUser(t, src); return !dirs.some((d) => inFolder(d, realPath(src))) && (alone || !namedByUser(t, src)); });
}
