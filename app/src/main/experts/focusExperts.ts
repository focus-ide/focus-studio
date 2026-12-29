// focus-experts: the experts of Focus for an AI that works outside of it. Focus writes this file and what starts it into its data folder (outside.ts); it runs in Focus's own program as in Node, so
// nothing else has to be installed. It takes nothing from the other files of Focus: it lies alone there. Where the running Focus listens and the key to it stand in the file beside it.
import * as fs from "fs";
import * as http from "http";
import * as path from "path";

const USAGE = `focus-experts list
focus-experts ask <expert> --as "<your name>" --question-file <file> [--file <file or folder>]... [--dir <folder>]... [--minutes <2-25>] [--wait]
focus-experts answer <number> --as "<your name>" [--wait]
focus-experts stop <number> --as "<your name>"
focus-experts release <expert> --as "<your name>"

--as             who asks: the user sees it. The experts remember what was asked under one name; answers are given only to the name that asked.
--question-file  the whole question, UTF-8. Without it the question is read from the standard input.
--dir            a folder the experts may read. Without any only the folders of the files named are open to them.
                 (ChatGPT cannot write, but it is not held within these folders.)
--file           what they are to look at.
--minutes        the term. Up to 5: no discussion, first thoughts and the answer.
--wait           wait and print the answer. If you are cut off meanwhile the consultation goes on: "answer <number> --wait" gets it later.

Exit codes: 0 done; 1 refused, or it ended without an answer; 2 a mistake in the command; 3 Focus is closed or the access is off; 4 not answered yet.`;
/** The words with which it ends and the exit code. */
class End extends Error { constructor(readonly code: number, words: string) { super(words); } }
interface Reply { ok: boolean; text: string; no?: number; open?: boolean }
const POLL_MS = 2000, STDIN_MS = 10_000;

/** The options, each once but for those that may stand several times; the rest in its order. */
function read(argv: string[]) {
  const one: Record<string, string> = {}, many: Record<string, string[]> = { file: [], dir: [] }, rest: string[] = [];
  let wait = false;
  for (let i = 0; i < argv.length; i++) {
    const [, name, own] = /^--([a-z-]+)(?:=(.*))?$/s.exec(argv[i]) ?? [];
    if (!name) { rest.push(argv[i]); continue; }
    if (name === "wait") { wait = true; continue; }
    if (name === "help") throw new End(0, USAGE);
    if (!["as", "question-file", "minutes", "file", "dir"].includes(name)) throw new End(2, `There is no option --${name}.\n\n${USAGE}`);
    const v = own ?? argv[++i];
    if (v === undefined) throw new End(2, `--${name} needs a value.`);
    if (many[name]) many[name].push(v); else one[name] = v;
  }
  return { one, many, rest, wait };
}

/** What PowerShell writes with ">" is UTF-16; anything else that is not UTF-8 would come out as signs. */
function decode(b: Buffer, what: string): string {
  if (b[0] === 0xff && b[1] === 0xfe) return b.toString("utf16le").slice(1);
  try { return new TextDecoder("utf-8", { fatal: true }).decode(b); } catch { throw new End(2, `${what} is not UTF-8.`); }
}
const stdin = () => new Promise<Buffer>((resolve, reject) => {
  const all: Buffer[] = [], s = process.stdin;
  if (s.isTTY) { reject(new End(2, "No question: name a file with --question-file, or give the question through the standard input.")); return; }
  // (an input that nobody writes to and nobody closes)
  const timer = setTimeout(() => { s.destroy(); reject(new End(2, "No question came through the standard input: name a file with --question-file.")); }, STDIN_MS);
  s.on("data", (d: Buffer) => { clearTimeout(timer); all.push(d); }).on("end", () => { clearTimeout(timer); resolve(Buffer.concat(all)); }).on("error", () => { clearTimeout(timer); resolve(Buffer.concat(all)); });
});

/** One request to the running Focus. The file is read anew each time: a Focus that was started again has another address. */
function call(msg: object): Promise<Reply> {
  let at: { port?: number; key?: string; off?: true } = {};
  try { at = JSON.parse(fs.readFileSync(path.join(__dirname, "focus-experts.json"), "utf8")); } catch { /* it is closed */ }
  if (at.off) throw new End(3, "The access for external AIs is off in Focus. Only the user can turn it on: Settings -> Experts.");
  const closed = () => new End(3, "Focus is not running. The user has to start it.");
  if (!at.port || !at.key) throw closed();
  return new Promise((resolve, reject) => {
    const body = Buffer.from(JSON.stringify(msg), "utf8");
    const req = http.request({ host: "127.0.0.1", port: at.port, path: "/experts", method: "POST", agent: false, timeout: 120_000, headers: { "Content-Type": "application/json; charset=utf-8", "Content-Length": body.length, "X-Focus-Key": at.key } }, (res) => {
      const all: Buffer[] = [];
      res.on("data", (d: Buffer) => all.push(d)).on("error", () => reject(closed())).on("end", () => {
        let r: Reply | undefined;
        try { r = JSON.parse(Buffer.concat(all).toString("utf8")); } catch { /* somebody else listens there now */ }
        if (typeof r?.text !== "string") reject(closed()); else if (res.statusCode !== 200) reject(new End(3, r.text)); else resolve(r);
      });
    });
    req.on("timeout", () => req.destroy()).on("error", () => reject(closed()));
    req.end(body);
  });
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function answer(as: string | undefined, number: number, wait: boolean, seen = false): Promise<string> {
  for (;;) {
    let r: Reply;
    try { r = await call({ action: "answer", as, number }); } catch (e) { if (seen && e instanceof End) throw new End(e.code, `${e.message}\nYour question was #${number}: "answer ${number}" tells what became of it once Focus is there again.`); throw e; }
    seen = true;
    if (!r.open) { if (r.ok) return r.text; throw new End(1, r.text); }
    if (!wait) throw new End(4, r.text);
    await sleep(POLL_MS);
  }
}

async function main(): Promise<string> {
  const { one, many, rest: [what, id, ...more], wait } = read(process.argv.slice(2)), as = one.as, full = (l: string[]) => l.map((f) => path.resolve(f)), done = (r: Reply) => { if (r.ok) return r.text; throw new End(1, r.text); };
  if (!what || what === "help") return USAGE;
  if (more.length) throw new End(2, `Not to be understood: ${more.join(" ")}\n\n${USAGE}`);
  if (what === "list") return done(await call({ action: "list" }));
  if (!["ask", "answer", "stop", "release"].includes(what)) throw new End(2, `There is no command "${what}".\n\n${USAGE}`);
  if (!id) throw new End(2, USAGE);
  if (what === "release") return done(await call({ action: "release", as, name: id }));
  if (what !== "ask") {
    const number = Number(id.replace(/^#/, ""));
    if (!Number.isInteger(number)) throw new End(2, `"${id}" is not the number of a question.`);
    return what === "answer" ? answer(as, number, wait) : done(await call({ action: "stop", as, number }));
  }
  const file = one["question-file"];
  let bytes: Buffer;
  try { bytes = file && file !== "-" ? fs.readFileSync(file) : await stdin(); } catch (e) { if (e instanceof End) throw e; throw new End(2, `The question cannot be read: ${file}`); }
  const r = await call({ action: "ask", as, name: id, question: decode(bytes, file && file !== "-" ? file : "The question").replace(/^\uFEFF/, ""), files: full(many.file), dirs: full(many.dir), ...(one.minutes !== undefined ? { minutes: Number(one.minutes) } : {}) });
  if (!r.ok || !wait || !r.no) return done(r);
  process.stderr.write(`${r.text}\n`);
  return answer(as, r.no, true, true);
}

// (it ends by itself once all is written: process.exit would cut a long answer off in a pipe)
main().then((text) => { process.stdout.write(`${text}\n`); }, (e) => {
  process.exitCode = e instanceof End ? e.code : 1;
  (process.exitCode ? process.stderr : process.stdout).write(`${e instanceof Error ? e.message : e}\n`);
});
