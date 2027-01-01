// A remark put right on what is seen: to whom it goes, a square of a workflow that waits for the user or the chat, and its words. Plain rules, nothing is
// drawn here (marking.ts, frameToChat.ts do that).

/** What a remark is about, in words, and the files that are seen there. */
export interface About { what: string; paths: string[] }
/** of: the files that are seen there. */
export interface Remark { path: string; line: string; marks: number; of?: string[] }
/** A square that waits for the user and takes words. name: as the user knows it, with the run's title when several are on view; paths: the files of the
 *  parcels it is about; next: the number of its next mark, they go on from picture to picture; count: so many remarks lie there; put: false - it does not wait any more. */
export interface Desk { key: string; name: string; paths: ReadonlySet<string>; next: number; count: number; put(r: Remark): boolean }

/** The square that is about what is seen; none: the chat. */
export const deskOf = (desks: Desk[], paths: string[]): Desk | undefined => desks.find((d) => paths.some((p) => d.paths.has(p)));

const NUMBERED = /^\s*№?\s*\d{1,2}\s*[-–—:.)]/;
/** "Model, round 2: 1 — a gap here". The numbers are those of its marks; words that name them already stay as they are. */
export function remarkLine(what: string, nos: number[], note: string): string {
  const said = note.trim(), marks = nos.join(", "), words = !said ? marks : !nos.length || NUMBERED.test(said) ? said : `${marks} — ${said}`;
  return [what, words].filter(Boolean).join(": ");
}
/** The text of a field with one more line. */
export const withLine = (text: string, line: string) => [text.trimEnd(), line].filter(Boolean).join("\n");
