// What takes the room in a tab's folder: its heaviest folders, those that programs make anew told apart. No electron here.
import type { HeavyPart, PartChoice } from "../../tabTypes";

/** A folder is worth naming from this size on (and from a hundredth of the whole). */
const HEAVY = 100 * 1024 * 1024;
const MOST = 8;

interface Node { path: string; name: string; bytes: number; files: number; kids: Map<string, Node>; names: Set<string> }
const node = (p: string, name: string): Node => ({ path: p, name, bytes: 0, files: 0, kids: new Map(), names: new Set() });

/** A program makes the folder anew from what lies beside it: a cache or the output of a build. */
function remade(n: Node, up: Node): boolean {
  const beside = (ext: RegExp) => [...up.names].some((x) => ext.test(x));
  switch (n.name.toLowerCase()) {
    case "library": case "temp": case "logs": return up.kids.has("Assets") && up.kids.has("ProjectSettings"); // Unity
    case "obj": return (up.kids.has("Assets") && up.kids.has("ProjectSettings")) || beside(/\.(cs|fs|vb)proj$/i);
    case "bin": return beside(/\.(cs|fs|vb)proj$/i);
    case "intermediate": case "deriveddatacache": return beside(/\.uproject$/i);
    case "target": return up.names.has("Cargo.toml");
    case ".godot": return up.names.has("project.godot");
    case ".venv": case "venv": return n.names.has("pyvenv.cfg");
    case ".gradle": return true;
    default: return false;
  }
}

/** The heaviest folders of a tab, biggest first. No file is counted twice: what is made anew stands apart from the folder it
 *  lies in; a folder whose weight sits in a few of its folders gives way to them. Focus's own files and git's are not named.
 *  keep: a path inside the folder (the result's page): the folder it lies in is nobody's leavings. */
export function heavyParts(files: { rel: string; size: number }[], keep?: string): HeavyPart[] {
  const root = node("", "");
  for (const f of files) {
    const way = f.rel.split("/"), last = way.pop()!;
    let n = root;
    n.bytes += f.size; n.files++;
    for (const name of way) {
      let kid = n.kids.get(name);
      if (!kid) n.kids.set(name, kid = node(n.path ? `${n.path}/${name}` : name, name));
      n = kid;
      n.bytes += f.size; n.files++;
    }
    n.names.add(last);
  }
  const least = Math.max(HEAVY, root.bytes / 100), again: HeavyPart[] = [], work: HeavyPart[] = [];
  const part = (n: Node, made: boolean): HeavyPart => ({ path: n.path, bytes: n.bytes, files: n.files, remade: made });
  const own = (n: Node) => n.name === ".git" || n.path === ".duo";
  /** Takes the folders made anew out of the tree: what they held is no longer in the folders above. */
  const takeOut = (n: Node): { bytes: number; files: number } => {
    const sum = { bytes: 0, files: 0 };
    for (const [name, k] of n.kids) {
      if (own(k)) continue;
      const made = k.bytes >= least && remade(k, n) && !(keep && `${keep}/`.startsWith(`${k.path}/`));
      const x = made ? k : takeOut(k);
      if (made) { again.push(part(k, true)); n.kids.delete(name); }
      sum.bytes += x.bytes; sum.files += x.files;
    }
    n.bytes -= sum.bytes; n.files -= sum.files;
    return sum;
  };
  takeOut(root);
  const heavy = (n: Node) => [...n.kids.values()].filter((k) => !own(k) && k.bytes >= least);
  const name = (n: Node) => {
    const few = heavy(n);
    if (few.length && few.length <= 3 && few.reduce((s, k) => s + k.bytes, 0) >= n.bytes * 0.9) few.forEach(name);
    else work.push(part(n, false));
  };
  heavy(root).forEach(name);
  const big = (a: HeavyPart, b: HeavyPart) => b.bytes - a.bytes;
  return [...again, ...work.sort(big).slice(0, MOST)].sort(big);
}

/** Whether a file or folder of the tab goes along, by the folders' choice: the nearest named folder above it says. */
export function goesAlong(choice: PartChoice[]): (rel: string) => boolean {
  const list = [...choice].sort((a, b) => b.path.length - a.path.length);
  return (rel) => list.find((x) => rel === x.path || rel.startsWith(`${x.path}/`))?.on ?? true;
}
