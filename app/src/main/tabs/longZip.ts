// A .zip of any number of files and folders. No electron here.
import { Readable } from "stream";
import * as yazl from "yazl";

/** What is used of yazl's inside (its version is fixed in package.json). */
interface Inside { entries: { state: number }[] }
const DONE = 3;
/** After so many entries the finished ones are put aside. */
const EVERY = 512;

/** yazl looks for its next entry from the first one on, every time, and goes from a folder to the next by calling itself: with many thousands
 *  of them it comes to a stop, or falls. So a folder is written the moment it is added (add them before the files), and finished entries stay
 *  out of its sight until the list at the archive's end is written. */
export class LongZip {
  readonly zip = new yazl.ZipFile();
  private readonly inside = this.zip as unknown as Inside;
  private aside: Inside["entries"] = [];
  private since = 0;

  folder(name: string, options: Partial<yazl.DirectoryOptions>) { this.zip.addEmptyDirectory(name, options); this.step(); }
  file(name: string, options: Partial<yazl.ReadStreamOptions>, open: () => Readable) {
    this.zip.addReadStreamLazy(name, options, (cb) => { this.step(); cb(null, open()); });
  }
  /** The last entry, and the end. */
  end(name: string, content: Buffer) {
    this.zip.addReadStreamLazy(name, {}, (cb) => { this.inside.entries = [...this.aside, ...this.inside.entries]; cb(null, Readable.from([content])); });
    this.zip.end();
  }
  private step() {
    if (++this.since < EVERY) return;
    this.since = 0;
    const all = this.inside.entries, left = all.findIndex((e) => e.state !== DONE);
    for (const e of all.splice(0, left < 0 ? all.length : left)) this.aside.push(e);
  }
}
