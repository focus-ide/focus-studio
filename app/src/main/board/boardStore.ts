// The Board's files on disk. The scene (.duo/board.excalidraw) keeps the elements, the view and, per picture,
// only its metadata (id, mimeType, created, size); each picture is a file of its own, .duo/board/<file id>.<ext>, written
// once when its id first appears (the id comes from the picture's content, so a file never changes). Saving after an
// edit writes the scene alone. Pictures no item uses any more stay (undo may bring them back); an export skips them.
// A board of the older format (pictures inside the scene as data URLs) is moved to this one the first time it opens.
import * as fs from "fs";
import * as path from "path";

const EXT: Record<string, string> = {
  "image/png": "png", "image/jpeg": "jpg", "image/gif": "gif", "image/webp": "webp", "image/svg+xml": "svg",
  "image/bmp": "bmp", "image/x-icon": "ico", "image/avif": "avif",
};
export const BOARD_SCENE = "board.excalidraw";
export const BOARD_DIR = "board";
/** The old scene with its pictures inside, kept once when a board moves to separate picture files. */
export const BOARD_OLD = "board.excalidraw.old";

const validFileId = (id: unknown): id is string => typeof id === "string" && /^[A-Za-z0-9_-]{1,128}$/.test(id);
/** A picture's file name in .duo/board/: its id and an extension from its type. */
const boardFileName = (id: string, mime: string) => `${id}.${EXT[mime] ?? "bin"}`;
/** Where a picture of the board is (own: the tab's .duo folder). */
export const boardFile = (own: string, id: string, mime: string) => path.join(own, BOARD_DIR, boardFileName(id, mime));

interface SceneFile { id?: unknown; mimeType?: unknown; dataURL?: unknown; created?: unknown; size?: unknown }
const sceneFiles = (data: unknown): Record<string, SceneFile> => {
  const f = (data as { files?: unknown } | null)?.files;
  return f && typeof f === "object" && !Array.isArray(f) ? f as Record<string, SceneFile> : {};
};

/** The pictures a scene's text names: their file names in .duo/board/ (an unreadable scene names none). */
export function boardUsed(sceneText: string): Set<string> {
  const out = new Set<string>();
  let data: unknown;
  try { data = JSON.parse(sceneText); } catch { return out; }
  for (const [id, f] of Object.entries(sceneFiles(data)))
    if (validFileId(id)) out.add(boardFileName(id, String(f?.mimeType ?? "")));
  return out;
}

/** A file written whole or not at all: beside it first, then renamed into place. */
function writeWhole(file: string, bytes: Uint8Array | string) {
  const tmp = `${file}.tmp`;
  fs.writeFileSync(tmp, bytes);
  fs.renameSync(tmp, file);
}

/** A picture into .duo/board/, once (an existing file with its id is the same picture). */
export function boardSaveFile(own: string, id: string, mime: string, bytes: Uint8Array): void {
  if (!validFileId(id)) throw new Error(`bad picture id: ${id}`);
  const dir = path.join(own, BOARD_DIR), file = path.join(dir, boardFileName(id, mime));
  if (fs.existsSync(file)) return;
  fs.mkdirSync(dir, { recursive: true });
  writeWhole(file, bytes);
}

/** A data URL's bytes and type. */
function fromDataURL(url: string): { mime: string; bytes: Buffer } | undefined {
  const m = /^data:([^;,]*)((?:;[^;,]*)*?)(;base64)?,/i.exec(url);
  if (!m) return undefined;
  const body = url.slice(m[0].length);
  return { mime: m[1] || "application/octet-stream", bytes: m[3] ? Buffer.from(body, "base64") : Buffer.from(decodeURIComponent(body)) };
}

/** The scene and its pictures' bytes for the board's frame. A scene of the old format has its pictures written out to
 *  .duo/board/ and is rewritten without them first (the old file kept once as board.excalidraw.old). A picture whose
 *  file is missing is left out (its item shows as a broken picture). */
export function boardLoad(own: string): { scene: string; files: { id: string; mimeType: string; bytes: Uint8Array }[] } {
  const sceneFile = path.join(own, BOARD_SCENE);
  let scene: string;
  try { scene = fs.readFileSync(sceneFile, "utf8"); } catch { return { scene: "", files: [] }; }
  let data: Record<string, unknown>;
  try { data = JSON.parse(scene); } catch { return { scene, files: [] }; } // the frame starts empty, as before
  const files = sceneFiles(data);
  let moved = 0;
  for (const [id, f] of Object.entries(files)) {
    if (typeof f?.dataURL !== "string" || !validFileId(id)) continue;
    const pic = fromDataURL(f.dataURL);
    if (!pic) continue;
    const mime = typeof f.mimeType === "string" && f.mimeType ? f.mimeType : pic.mime;
    try { boardSaveFile(own, id, mime, pic.bytes); }
    catch (e) { console.error("[board] picture not written:", e); continue; } // it stays inside; the frame stores it later
    files[id] = { id, mimeType: mime, created: f.created, size: pic.bytes.length };
    moved++;
  }
  if (moved) {
    scene = JSON.stringify(data, null, 2);
    try {
      const tmp = `${sceneFile}.tmp`, old = path.join(own, BOARD_OLD);
      fs.writeFileSync(tmp, scene);
      if (!fs.existsSync(old)) fs.renameSync(sceneFile, old);
      fs.renameSync(tmp, sceneFile);
    } catch (e) { console.error("[board] scene not rewritten:", e); }
  }
  const out: { id: string; mimeType: string; bytes: Uint8Array }[] = [];
  for (const [id, f] of Object.entries(files)) {
    if (!validFileId(id) || typeof f?.dataURL === "string") continue; // one still inside comes with the scene
    const mimeType = String(f?.mimeType ?? "");
    try { out.push({ id, mimeType, bytes: fs.readFileSync(path.join(own, BOARD_DIR, boardFileName(id, mimeType))) }); }
    catch { /* missing: a broken picture */ }
  }
  return { scene, files: out };
}
