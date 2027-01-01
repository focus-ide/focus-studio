// A workflow tried before it costs anything: the scheme's own code runs on stand-in parcels, a script of answers is played through the same
// checks as in a run, the calls are shown as their participants would read them. No AI is started, no program and no tool of a square runs.
import * as fs from "fs";
import * as path from "path";
import type { FlowCall, FlowFault, FlowFile, FlowKind, FlowParcel, FlowRemark, FlowRun, FlowScheme } from "../../flowTypes";
import { entered, gateWay, knows, wrongPoints } from "./case";
import { coverOf, pointLine } from "./caseWords";
import { asked, begin, castOf, type Gift, give, handed, made, parcelOf, refusal, roundOf, squareOf, toAsk, waysOut } from "./engine";
import { adviceWords } from "./advice";
import { onNetwork } from "../core/folders";
import { aiAt, CODE, doneBy } from "./graph";
import { joined } from "./join";
import { microskillBrief } from "./microskills";
import { folderOf } from "./places";
import type { Scheme } from "./scheme";
import { foundBy, standIn } from "./toolSquare";
import { faultLine, label, least } from "./words";
import { callWords, onlyWords, questionWords, spokenOf } from "./workerWords";

/** A step of a script: who answers (its square's words or its name), what it gives; points: remarks on the work - of a program what it found, at a gate they choose the way; expect "refused": the
 *  check is to turn it down; checked: of a program, the names of the checks that were done, none: it could not look. */
export interface Step { at: string; parcel: string; text?: string; files?: string[]; pick?: number[]; points?: FlowRemark[]; checked?: string[]; expect?: string }

const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");
const EXT: Record<FlowKind, string> = { image: ".png", model: ".glb", video: ".mp4", audio: ".wav", code: ".txt", any: ".txt" };

/** Stand-in files in a folder of their own; gone after the try. */
class Stage {
  private n = 0;
  readonly dir: string;
  /** home: the tab's folder. Two tries may go on at the same time. */
  constructor(home: string, private readonly kindOf: (file: string) => FlowKind) { const runs = path.join(home, "workflow", "runs"); fs.mkdirSync(runs, { recursive: true }); this.dir = fs.mkdtempSync(path.join(runs, "try-")); }
  file(name: string): FlowFile {
    const to = path.join(this.dir, `${++this.n}`, path.basename(name)), body = this.kindOf(name) === "image" ? PNG : Buffer.from(`a stand-in of ${name}\n`);
    fs.mkdirSync(path.dirname(to), { recursive: true });
    fs.writeFileSync(to, body);
    return { name: path.basename(name), path: to, kind: this.kindOf(name), size: body.length };
  }
  folder(name: string): FlowFile {
    const to = path.join(this.dir, `${++this.n}`, path.basename(name));
    fs.mkdirSync(to, { recursive: true });
    return { name: path.basename(name), path: to, kind: "any", size: 0 };
  }
  /** Something of the right form for a parcel. */
  gift(s: FlowScheme, r: FlowRun, p: FlowParcel, call?: FlowCall): Gift {
    const c = p.content, again = asked(s, r, p, call), n = c.files ? Math.max(1, c.files[0]) : 0, ext = EXT[c.kind ?? "any"], plain = (x: string) => x.replace(/[<>:"/\\|?*]/g, "-");
    // files by their roles: as many of each as there have to be, at least one in all
    const roles = c.roles?.flatMap((x, i, all) => Array.from({ length: x.count[0] || Number(!i && all.every((y) => !y.count[0])) }, (_x, k) => x.name ?? `${plain(x.role)}-${k + 1}${x.ext ?? EXT[x.kind ?? "any"]}`));
    const names = roles ?? (again ? again.was.files.filter((f) => again.keys.includes(f.name.replace(/\.[^.]*$/, "").toLowerCase())).map((f) => f.name) : Array.from({ length: n }, (_x, i) => `${plain(p.name)}-${i + 1}${ext}`));
    return { parcel: p.name, ...(c.text ? { text: `(the text of [${p.name}], 1)` } : {}), files: c.folder ? [this.folder(plain(p.name))] : names.map((x) => this.file(x)), picked: c.pick ? Array.from({ length: c.pick[0] }, (_x, i) => i + 1) : [] };
  }
  end() { try { fs.rmSync(this.dir, { recursive: true, force: true }); } catch { /* a program looks into it */ } }
}
/** What a square that sums up others gives, or what is wrong with their answers. */
const summed = (s: FlowScheme, r: FlowRun, c: FlowCall): { value?: Gift; fault?: FlowFault } => { try { return { value: joined(s, r, c) }; } catch (e) { return { fault: { text: e instanceof Error ? e.message : String(e) } }; } };
/** The call of one that sees only what it is handed, as it will read it: files under numbers, no names of others. */
function onlyCall(s: FlowScheme, r: FlowRun, c: FlowCall, whole: FlowScheme, o: { note: string; refs: string[]; all: string[]; me: string; skills: string }): string {
  const dir = "<a folder of its own>", q = squareOf(s, c.square)!, job = spokenOf(`${aiAt(whole, q, o.me, s === whole ? undefined : s)?.prompt ?? ""}\n${q.what}`);
  let n = 0;
  const there = (f: string) => `${dir}/${++n}${path.extname(f)}`;
  return onlyWords(s, r, c, dir, { ...o, stuff: handed(r, c).stuff.map((g) => ({ g, text: g.text, files: g.files.map((f) => ({ ...f, path: there(f.path) })), named: job.has(g.parcel) })), refs: o.refs.map(there), said: [], news: [] }, whole);
}
const cut = (t: string, n: number) => (t.length > n ? `${t.slice(0, n)}…` : t);

/** The scheme's own code on stand-ins, along the way straight down. */
export async function tryCode(scheme: Scheme, file: string, home: string, kindOf: (f: string) => FlowKind, showCalls: boolean, called = (id: string): { id: string; name: string; about: string } => ({ id, name: id, about: "" })): Promise<string> {
  const lines: string[] = [], shown = new Set<string>(), stage = new Stage(home, kindOf);
  /** Down one scheme; the small one of a "for each" with one thing. */
  const walk = async (s: FlowScheme, above?: FlowRun) => {
    const input = s.parcels.find((p) => p.name === s.input)!, first = stage.gift(s, { givens: [] } as unknown as FlowRun, input);
    const r = begin(s, 0, { text: first.text ?? "", files: first.files ?? [] }, 0, above ? { above: above.givens.map((g, i) => ({ ...g, no: 1_000_000 + i })) } : {});
    const back = (c: FlowCall, name: string) => s.arrows.some((a) => a.from === c.square && a.parcel === name && a.back && !a.context);
    for (let k = 0; k < 60 && r.state === "running"; k++) {
      const c = toAsk(s, r)[0];
      if (!c) break;
      c.state = "open";
      const q = squareOf(s, c.square)!, who = label(s, q.id), outs = waysOut(s, c.square).map((o) => o.parcel);
      let note = "", refs: string[] = [], gift: Gift | undefined;
      if (q.each) { await walk(q.each.scheme, r); give(s, r, c, { parcel: q.each.all, text: "(what came out of each)", files: [stage.file(`${q.what}-1.txt`)] }); continue; }
      if (q.asks) {
        const x = await scheme.code("call", r, c), v = x.value as { note?: string; refs?: string[] } | string | undefined;
        note = typeof v === "string" ? v : v?.note ?? "";
        refs = typeof v === "object" ? v?.refs ?? [] : [];
        lines.push(x.fault ? `onCall of ${who}: ${faultLine(x.fault, file)}` : `onCall of ${who}: ${note || refs.length ? `adds "${cut(note.replace(/\s+/g, " "), 120)}"${refs.length ? `, files: ${refs.join(", ")}` : ""}` : "adds nothing"}`);
      }
      if (q.code) {
        const x: { value?: unknown; fault?: FlowFault } = q.code.join ? summed(s, r, c) : q.code.tool?.pass ? { value: stage.gift(s, r, parcelOf(s, q.code.tool.pass)!, c) } : await scheme.code("run", r, c, undefined, q.code.tool ? standIn(q.code.tool) : q.code.argv ? { code: 0, ok: true, timedOut: false, seconds: 1, text: "(the program is not run in a try)" } : undefined);
        const v = x.value as { parcel?: string | { name: string }; points?: unknown; text?: string; files?: (string | { name: string })[]; pick?: number[]; picked?: number[] } | undefined, name = q.gate?.on ?? q.code.gives ?? (typeof v?.parcel === "string" ? v.parcel : v?.parcel?.name);
        if (x.fault) lines.push(`code of ${who}: ${faultLine(x.fault, file)}`);
        else if (v?.files && !Array.isArray(v.files)) lines.push(`ERROR code of ${who} returned files that are no list: ${cut(JSON.stringify(v.files), 80)}`);
        else {
          gift = q.code.tool?.pass ? v as Gift : { parcel: name ?? "", text: v?.text || (q.gate || q.code.gives ? "(nothing was found)" : undefined), ...(q.gate || q.code.gives ? foundBy(v ?? {}, !!q.gate) : {}), files: (v?.files ?? []).map((f) => stage.file(typeof f === "string" ? f : f.name)), picked: v?.picked ?? v?.pick };
          const no = refusal(s, r, c, gift) ?? wrongPoints(s, r, { s, r }, c, gift.points ?? [], { parcel: gift.parcel });
          const none = !!q.gate && !gift.points?.length && !gift.checked?.length, way = no || none || !q.gate ? name : gateWay(s, r, { s, r }, c, entered(s, r, { s, r }, c, gift)).parcel;
          lines.push(no ? `ERROR code of ${who} returned what cannot be taken: ${no}` : none ? `code of ${who}: on stand-ins says neither what it found nor what it checked (points, checked). In a run the gate would stand there; the try goes on as if all were well` : `code of ${who}: on stand-ins gives [${way}]${way !== name ? `, so the work would go back; the try goes on with [${name}]` : ""}${gift.text ? ` "${cut(gift.text.replace(/\s+/g, " "), 100)}"` : ""}`);
          if (no) gift = undefined;
        }
      }
      if (showCalls && q.expert && !shown.has(q.id)) {
        shown.add(q.id);
        lines.push(`--- the first question to ${called(q.expert).id}, ${who}:\n${cut(questionWords(s, r, c), 2500)}\n---`);
      }
      if (showCalls && q.who && !q.code && !q.expert && !shown.has(q.id)) {
        shown.add(q.id);
        const skills = q.microskills ? microskillBrief(q.microskills, folderOf(scheme.file)) : "";
        const all = castOf(q), cover = above ? "" : coverOf(s, r, { s, r }, c, all[0], { anew: true, file: `<the folder of the run>/case-${c.id}.md` }); // of a team: the one who gives, and another one
        for (const me of all.slice(0, 2)) lines.push(`--- the first call of ${who}, as ${all.length > 1 ? me : "it"} reads it:\n${cut(q.sees ? onlyCall(s, r, c, scheme.scheme!, { note, refs, all, me, skills }) : callWords(s, r, c, "<the folder of the call>", { note, refs, all, me, cover, skills, advice: adviceWords(q, c, called) }, scheme.scheme!), skills.length + (all.length > 1 ? 4500 : 2500))}\n---`);
      }
      // on it goes: down, whatever the code would have chosen on made-up data
      const down = outs.filter((p) => !back(c, p.name)), to = least(r, c.square, (down.length ? down : outs).map((p) => p.name)), on = outs.find((p) => p.name === to)!;
      if (!gift || back(c, gift.parcel)) gift = stage.gift(s, r, on, c);
      const no = refusal(s, r, c, gift);
      if (no) { lines.push(`ERROR ${who} could never give [${gift.parcel}]: ${no}`); break; }
      if (q.checks) {
        const x = await scheme.code("give", r, c, { ...made(s, r, c, gift), no: 0, round: roundOf(r, gift.parcel, c.square), at: 0 });
        lines.push(x.fault ? `onGive of ${who}: ${faultLine(x.fault, file)}` : typeof x.value === "string" && x.value.trim() ? `onGive of ${who}: would turn the stand-in down: "${cut(x.value, 160)}"` : `onGive of ${who}: takes the stand-in`);
      }
      give(s, r, c, entered(s, r, { s, r }, c, gift));
    }
  };
  try { await walk(scheme.scheme!); } finally { stage.end(); }
  return lines.length ? `The scheme's own code on stand-ins (made-up texts and tiny files, so a refusal may be right):\n${lines.join("\n")}` : "";
}

/** A script of answers played through the real checks. */
export async function trySteps(scheme: Scheme, file: string, home: string, kindOf: (f: string) => FlowKind, input: { text: string; files: string[] }, steps: Step[]): Promise<string> {
  const s = scheme.scheme!, stage = new Stage(home, kindOf), lines: string[] = [];
  const real = (parcel: string) => (f: string): FlowFile => {
    const at = path.resolve(home, f), folder = !!parcelOf(s, parcel)?.content.folder;
    if (!onNetwork(at)) try { const st = fs.statSync(at); if (folder ? st.isDirectory() : st.isFile()) return { name: path.basename(at), path: at, kind: folder ? "any" : kindOf(at), size: folder ? 0 : st.size }; } catch { /* a stand-in */ }
    return folder ? stage.folder(f) : stage.file(f);
  };
  let bad = 0;
  try {
    const r = begin(s, 0, { text: input.text || "(task)", files: input.files.map(real(s.input)) });
    for (const [i, x] of steps.entries()) {
      const calls = toAsk(s, r);
      for (const c of calls) c.state = "open";
      const open = r.calls.filter((c) => c.state === "open"), low = x.at.trim().toLowerCase(), c = open.find((y) => { const q = squareOf(s, y.square)!; const who = doneBy(q) || "user"; return [q.what, who, `${who}: ${q.what}`].some((w) => w.toLowerCase() === low); });
      const say = (ok: boolean, text: string) => { if (!ok) bad++; lines.push(`${i + 1}. ${ok ? "ok" : "NOT AS EXPECTED"}: ${text}`); };
      if (!c) { say(false, `"${x.at}" is not called now. Open: ${open.map((y) => label(s, y.square)).join(", ") || `nothing, the run is ${r.state}`}.`); break; }
      const q = squareOf(s, c.square)!, said = x.parcel.replace(/^\[(.*)\]$/, "$1"), name = q.gate?.on ?? (said || q.code?.gives || ""), its = q.gate || q.code?.gives ? foundBy({ points: x.points ?? [], checked: x.checked }, !!q.gate) : { points: x.points };
      const root = { s, r }, first: Gift = { parcel: name, text: x.text || (q.who === CODE && parcelOf(s, name)?.content.text ? "(what it said)" : x.text), files: (x.files ?? []).map(real(name)), picked: x.pick ?? [], ...its };
      let no = refusal(s, r, c, first) ?? wrongPoints(s, r, root, c, its.points ?? [], { parcel: name }) ?? (q.gate && !its.points?.length && x.checked && !x.checked.length ? "a gate that could look at nothing lets nothing on and sends nothing back: the run would stand here" : undefined), gift = first;
      if (!no) { knows(s, r, root, c, doneBy(q)); gift = entered(s, r, root, c, first); if (q.gate) gift.parcel = gateWay(s, r, root, c, gift).parcel; }
      if (!no && q.checks) { const v = await scheme.code("give", r, c, { ...made(s, r, c, gift), no: 0, round: roundOf(r, gift.parcel, c.square), at: 0 }); no = v.fault ? faultLine(v.fault, file) : typeof v.value === "string" ? v.value.trim() : ""; }
      const refused = x.expect === "refused";
      if (no) { say(refused, `${label(s, q.id)} gives [${gift.parcel}]: turned down: ${no}`); if (!refused) break; continue; }
      if (refused) { say(false, `${label(s, q.id)} gives [${gift.parcel}]: taken, a refusal was expected`); break; }
      if (q.gate && said && said !== gift.parcel) { say(false, `${label(s, q.id)} gives [${gift.parcel}] by what it found, not [${said}]`); break; }
      const g = give(s, r, c, gift), sums: string[] = [];
      let stands = false;
      // what the answers of others come to is worked out here as in a run
      for (let y = toAsk(s, r).find((z) => squareOf(s, z.square)!.code?.join); y; y = toAsk(s, r).find((z) => squareOf(s, z.square)!.code?.join)) {
        const v = summed(s, r, y), no_ = v.fault?.text ?? refusal(s, r, { ...y, state: "open" }, v.value!);
        if (no_) { sums.push(`${label(s, y.square)} would stand: ${no_}`); stands = true; break; }
        const to = give(s, r, y, entered(s, r, root, y, v.value!));
        sums.push(`${label(s, y.square)} gives [${to.parcel}]${to.files.length ? ` with ${to.files.map((f) => f.name).join(", ")}` : ""}`);
      }
      const next = r.state === "running" ? toAsk(s, r).map((y) => label(s, y.square)) : [];
      say(!stands, `${label(s, q.id)} gives [${g.parcel}]${g.files.length ? ` with ${g.files.map((f, k) => f.name + (g.fresh?.includes(k + 1) ? " (new)" : "")).join(", ")}` : ""}${gift.points?.length ? `, remarks ${gift.points.map((m) => `${m.id}: ${m.state ?? pointLine({ ...m, what: m.what ?? "" } as never)}`).join("; ")}` : ""}. ${sums.map((x_) => `${x_}. `).join("")}${r.state === "running" ? `Now: ${next.join(", ") || "nobody"}` : "The work left the block"}`);
      if (stands) break;
    }
    const codes = r.calls.filter((c) => c.state !== "done" && squareOf(s, c.square)!.who === CODE && !squareOf(s, c.square)!.code?.join).length;
    if (codes) lines.push("(A square of code gives nothing by itself here: write its answer as a step too.)");
  } finally { stage.end(); }
  return `${bad ? "The script did not go as expected." : "The script went as expected."}\n${lines.join("\n")}\nNot looked at: whether an AI understands its words, whether the programs are there.`;
}
