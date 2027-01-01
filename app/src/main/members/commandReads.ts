// Whether a shell command only reads. Whatever is not known for sure counts as one that writes: a move of branches waits for its end.

/** What stands before the command itself: a folder is gone to, names get their values. (A value that runs something is none of these.) */
const BEFORE = /^(?:(?:(?:cd|pushd|Set-Location)\s+(?:\/d\s+)?|\$?\w+\s*=\s*)(?:"[^"`$\\]*(?:(?:\$(?!\()|\\(?!"))[^"`$\\]*)*"|'[^']*'|[^\s;&|<>()"'`]*)\s*(?:&&|;|\n)\s*)+/i;
export const bareCommand = (cmd: string) => cmd.trim().replace(BEFORE, "");

/** To nowhere, or into the other stream. */
const NOWHERE = /(?:\d|&)?>>?\s*(?:\/dev\/null|\$null|NUL)(?![\w.\/\\-])|\d?>&\d/gi;
/** What the programs that read can be told that makes them write a file or start another program; none: nothing is known of that kind. */
const READERS = new Map<string, RegExp | undefined>([
  ...["cat", "head", "tail", "wc", "grep", "egrep", "fgrep", "ls", "dir", "cd", "pwd", "echo", "get-content", "get-childitem", "select-string"].map((n): [string, undefined] => [n, undefined]),
  ["less", /^\+|^-[a-z]*o|^--log/i], ["rg", /^--(pre|hostname-bin)(=|$)/], ["find", /^-(exec|ok|delete|fprint|fls)/],
]);
const GIT_READS = new Set(["grep", "log", "show", "diff", "status", "ls-files", "ls-tree", "rev-parse", "cat-file", "blame"]);
/** (git takes a long option by its beginning) */
const GIT_WRITES = /^--(ou|op|ext)|^-[a-zA-Z]*O/;

/** Every link of the command reads, and nothing of it goes into a file. */
export function onlyReads(cmd: string): boolean {
  if (/\\"|\$'/.test(cmd)) return false; // (the shells do not agree on what is quoted then)
  const quoted: string[] = [];
  let runs = false; // a quoted text may start something as well
  const plain = cmd.replace(/"([^"]*)"|'([^']*)'/g, (_, a?: string, b?: string) => {
    if (a && /`|\$\(/.test(a)) runs = true;
    return `\u0001${quoted.push(a ?? b ?? "") - 1}\u0002`;
  }).replace(NOWHERE, " ");
  if (runs || /["'`>(){}]|<</.test(plain.replace(/@\{\d+\}/g, ""))) return false;
  const links = plain.split(/&&|\|\||[;|\n]/).map((l) => l.trim()).filter(Boolean);
  return links.length > 0 && links.every((l) => reads(l, quoted));
}
function reads(link: string, quoted: string[]): boolean {
  if (link.includes("&")) return false; // it goes on in the background
  const words = link.split(/\s+/).map((w) => w.replace(/\u0001(\d+)\u0002/g, (_, n) => quoted[Number(n)]));
  const name = words.shift()!.replace(/^.*[\\/]/, "").replace(/\.exe$/i, "").toLowerCase();
  if (name !== "git") return READERS.has(name) && !words.some((w) => READERS.get(name)?.test(w));
  for (let w = words.shift(); w; w = words.shift()) {
    if (w === "-C") { words.shift(); continue; }
    if (w === "-c" && /^(core\.quotepath|color\.\w+)=/i.test(words[0] ?? "")) { words.shift(); continue; } // (others name programs to be started)
    if (/^--(no-pager|git-dir=|work-tree=|no-optional-locks|literal-pathspecs)/.test(w)) continue;
    return GIT_READS.has(w) && !words.some((x) => GIT_WRITES.test(x));
  }
  return false;
}
