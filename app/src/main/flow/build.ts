// Builds a workflow's scheme from its file: runs the file's function, which declares the block, its AIs, parcels, squares and arrows,
// and gathers everything that is wrong with it at once, each fault with its place in the file. Works in the scheme's own process.
import { stripTypeScriptTypes } from "module";
import * as path from "path";
import * as vm from "vm";
import type { FlowAi, FlowAt, FlowBuild, FlowCall, FlowCode, FlowContent, FlowFault, FlowGiven, FlowJoin, FlowKind, FlowParcel, FlowScheme, FlowSquare, FlowTool } from "../../flowTypes";
import type { MemberKind } from "../../tabTypes";
import type { Report } from "../tools/toolReport";
import { failures } from "./failures";
import { above, atOnce, checkedBy, CODE, doneBy, EACH, EXPERT, judgesWork, leapt, makerOf, markBack, MINUTES, placesOf, reach, stagesAround, wakersOf, withThen } from "./graph";

/** What the scheme's code is told of a call, and what it may say to it. */
export interface CallView { id: number; n: number; came: FlowGiven[]; last(parcel: unknown): FlowGiven | undefined; all(parcel: unknown): FlowGiven[]; /** Of the last finished run of this workflow in the tab. */ before(parcel: unknown): FlowGiven | undefined }
export type OnCall = (call: CallView) => unknown;
export type OnGive = (call: CallView, given: FlowGiven) => unknown;
/** What a program that Focus ran has done. text: the end of what it said. */
/** cut: it said more than is kept here. */
export interface Ran { code: number | null; ok: boolean; timedOut: boolean; seconds: number; text: string; cut?: true }
/** What a square of code gives. ran: what its program did, or what its tool answered. */
export type Works = (call: CallView, ran?: Ran | Report) => unknown;
export interface Handlers { call: Map<string, OnCall>; give: Map<string, OnGive>; run: Map<string, Works> }
export interface Built extends FlowBuild { handlers: Handlers }

const SCRIPT = "focus-scheme.ts", KINDS: FlowKind[] = ["image", "model", "video", "audio", "code", "any"];
const AIS: Record<string, MemberKind> = { claude: "claude", codex: "codex", gpt: "codex", chatgpt: "codex", gemini: "gemini", grok: "grok" };
const AI_NAMES: Record<MemberKind, string> = { claude: "Claude", codex: "GPT", gemini: "Gemini", grok: "Grok" };
const MANY = 50;
/** Paths are one in capitals and small letters, but not on Linux (asked here: the scheme's code must not find a way to process, so it is gone later). */
const SAME = process.platform === "linux" ? "g" : "gi";
/** Of a team: so many AIs, so many messages of them in a call, without a word about it. */
const TEAM: [number, number] = [2, 6], SAYS = 20;
/** So deep stages lie in one another. */
const DEEP = 3;

const quote = (v: unknown) => { const s = typeof v === "string" ? `"${v}"` : typeof v === "function" ? "a function" : JSON.stringify(v) ?? String(v); return s.length > 60 ? `${s.slice(0, 59)}…` : s; };
/** Where in the scheme's file an error, or the call under way, is. */
function placeOf(stack = new Error().stack ?? ""): FlowAt | undefined {
  const m = new RegExp(`${SCRIPT.replace(".", "\\.")}:(\\d+)(?::(\\d+))?`).exec(stack);
  return m ? { line: Number(m[1]), col: Number(m[2] ?? 1) } : undefined;
}

/** A command with the paths that lead into the scheme's own folder told by {folder}: where that lies is another place in every run, and the user agrees to the
 *  command as it stands. */
function byFolder(argv: string[], places: string[]): string[] {
  const one = places.map((p) => p.split(/[\\/]+/).map((x) => x.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("[\\\\/]+")).join("|"), at = new RegExp(`(^|[=,;])(?:${one})(?=[\\\\/]|$)`, SAME);
  return argv.map((w) => w.replace(at, (_m, x: string) => `${x}{folder}`));
}

/** The names a prompt puts in square brackets. */
const named = (prompt: string) => [...prompt.matchAll(/\[([^\[\]\n]{1,60})\]/g)].map((m) => m[1].trim()).filter((n) => !/^["'`]|^[-\d.,\s]+$/.test(n)); // (["a.py"] is a list in a call it is told to make)

class ParcelRef { constructor(readonly name: string) {} }
class AllRef { constructor(readonly name: string) {} }
class SquareRef { constructor(readonly id: string, readonly label: string) {} }
class AiRef { constructor(readonly name: string, readonly ai: FlowAi) {} }
class StageRef { constructor(readonly name: string) {} }
class ExpertRef { constructor(readonly expert: string) {} }

/** What a scheme's code may ask Node for: reading the tab's folder and plain helpers. */
const MODULES = /^(node:)?(fs|fs\/promises|path|crypto|zlib|util|url|buffer|assert)$/;
function needed(id: string): unknown {
  if (MODULES.test(id)) return require(id);
  throw new Error(`"${id}" cannot be used in a scheme: it may read files (fs, path) and compute (crypto, zlib, util, url); programs are run and the network is used by the AIs`);
}

/** file: the scheme's name, that of its file; folder: where what it brings along lies. */
export function build(source: string, file = "scheme", folder = `workflow/${file}`): Built {
  const all: FlowParcel[] = []; // of every block: a name means one parcel wherever it stands
  let cur: FlowScheme; // the block that is being told: does() puts its squares there
  const faults: FlowFault[] = [], handlers: Handlers = { call: new Map(), give: new Map(), run: new Map() };
  const s: FlowScheme = { block: "", input: "", parcels: [], ais: [], squares: [], arrows: [] };
  let stage: string | undefined; // the part of the work that is being told
  cur = s;
  /** The blocks around the place that is being told, itself first: "each/<name>", the stages, "" - the outer one. */
  const around = (sc: FlowScheme, home?: string) => [...(sc === s ? [] : [`${EACH}/${sc.block}`]), ...stagesAround(s, home), ""];
  const spots = new Map<FlowSquare, string[]>(), homes = new Map<FlowAi, string[]>(), memories = new Map<FlowAi, string>(), casts: { q: FlowSquare; ais: FlowAi[] }[] = [];
  const put = (q: FlowSquare, ais: FlowAi[] = []) => { if (stage) q.stage = stage; cur.squares.push(q); spots.set(q, around(cur, stage)); if (ais.length) casts.push({ q, ais }); };
  const done = (ok: boolean): Built => ({ ...(ok && !faults.some((f) => !f.warn) ? { scheme: s } : {}), faults: tidy(faults), handlers });
  const bad = (text: string) => { faults.push({ ...placeOf(), text }); };

  let make: unknown;
  try {
    const code = stripTypeScriptTypes(source).replace(/^(\s*)export\s+default\b/m, "$1exports.default =");
    const exports: { default?: unknown } = {};
    vm.compileFunction(code, ["exports", "require", "process"], { filename: SCRIPT })(exports, needed);
    make = exports.default;
  } catch (e) { faults.push(faultOf(e, source)); return done(false); }
  if (typeof make !== "function") { faults.push({ line: 1, col: 1, text: "The file must have `export default (flow) => { ... }`." }); return done(false); }

  if (/^runs$/i.test(file)) faults.push({ line: 1, col: 1, text: "A scheme cannot be called \"runs\": the runs lie in that folder. Give its file another name." });

  // ---- what the file is given ----
  const options = (o: unknown, may: string[], where: string): Record<string, unknown> => {
    if (o === undefined) return {};
    if (typeof o !== "object" || o === null || Array.isArray(o)) { bad(`${where}: the options are an object with ${may.join(", ")}; got ${quote(o)}.`); return {}; }
    for (const k of Object.keys(o)) if (!may.includes(k)) bad(`${where}: there is no option "${k}". Options: ${may.join(", ")}.`);
    return o as Record<string, unknown>;
  };
  const name = (v: unknown, where: string): string => {
    const t = typeof v === "string" ? v.replace(/\s+/g, " ").trim() : "";
    if (!t) bad(`${where}: a name is needed (a string); got ${quote(v)}.`);
    return t;
  };
  const range = (v: unknown, where: string, what: string): [number, number] | undefined => {
    const r = v === true ? [1, MANY] : typeof v === "number" ? [v, v] : v;
    if (Array.isArray(r) && r.length === 2 && r.every((n) => Number.isInteger(n) && n >= 0 && n <= MANY) && r[0] <= r[1] && r[1] > 0) return [r[0], r[1]];
    bad(`${where}: ${what} is a number (exactly so many) or [least, most], up to ${MANY}; got ${quote(v)}.`);
    return undefined;
  };
  const parcelName = (v: unknown, where: string): string | undefined => {
    if (v instanceof ParcelRef) return v.name;
    bad(`${where}: a parcel is needed, the value that block.input(...) or block.parcel(...) returned; got ${what(v)}.`);
    return undefined;
  };
  const what = (v: unknown) => (v instanceof SquareRef ? `the square ${v.label}` : v instanceof ParcelRef ? `the parcel [${v.name}]`
    : v instanceof ExpertRef ? "an expert (its step is what expert.does(...) returns)" : v && typeof v === "object" && "does" in v ? "a participant (its square is what participant.does(...) returns)" : quote(v));

  const content = (v: unknown, where: string, usual: FlowContent): FlowContent => {
    if (v === undefined) return usual;
    const o = options(v, ["text", "files", "kind", "pick", "of", "series", "revise", "folder", "hidden"], where), c: FlowContent = {};
    if (o.text !== undefined && typeof o.text !== "boolean") bad(`${where}: text is true or false; got ${quote(o.text)}.`);
    if (o.text === true) c.text = true;
    if (o.hidden !== undefined) { if (o.hidden === true) c.hidden = true; else bad(`${where}: hidden is true or nothing; got ${quote(o.hidden)}.`); }
    if (o.folder !== undefined) {
      if (o.folder !== true || o.files !== undefined || o.kind !== undefined) bad(`${where}: folder: true stands alone: one folder, read where it lies, instead of files.`);
      c.folder = true;
      return c;
    }
    if (o.files && typeof o.files === "object" && !Array.isArray(o.files)) {
      c.roles = Object.entries(o.files as Record<string, unknown>).map(([role, x]) => {
        const at = `${where}, files, ${role}`, v = options(x, ["kind", "ext", "name", "count"], at), kind = v.kind as FlowKind | undefined;
        if (kind !== undefined && !KINDS.includes(kind)) bad(`${at}: kind is one of ${KINDS.join(" | ")}; got ${quote(kind)}.`);
        for (const k of ["ext", "name"]) if (v[k] !== undefined && typeof v[k] !== "string") bad(`${at}: ${k} is a string; got ${quote(v[k])}.`);
        return { role, ...(kind ? { kind } : {}), ...(typeof v.ext === "string" ? { ext: v.ext.startsWith(".") ? v.ext : `.${v.ext}` } : {}), ...(typeof v.name === "string" ? { name: v.name } : {}), count: (v.count === undefined ? [1, 1] : range(v.count, at, "count")) ?? [1, 1] };
      });
      if (o.kind !== undefined || o.series !== undefined) bad(`${where}: with files by their roles kind and series do not go: each role has its own kind.`);
      c.files = [c.roles.reduce((n, x) => n + x.count[0], 0), c.roles.reduce((n, x) => n + x.count[1], 0)];
      return c;
    }
    if (o.files !== undefined) c.files = range(o.files, where, "files");
    if (o.kind !== undefined) {
      if (KINDS.includes(o.kind as FlowKind)) c.kind = o.kind as FlowKind; else bad(`${where}: kind is one of ${KINDS.join(" | ")}; got ${quote(o.kind)}.`);
      if (o.files === undefined) bad(`${where}: kind says what the files are: say how many of them too, e.g. { files: 2, kind: ${quote(o.kind)} }.`);
    }
    if (o.series !== undefined && o.series !== true) bad(`${where}: series is true or nothing; got ${quote(o.series)}.`);
    if (o.series === true) { if (!c.files) bad(`${where}: a series is files, one for each thing: say how many, e.g. { series: true, files: [1, 50], kind: "image" }.`); else c.series = true; }
    if (o.revise !== undefined) {
      const of = parcelName(o.revise, `${where}, revise`), from = all.find((p) => p.name === of);
      if (o.pick !== undefined || o.of !== undefined || o.files !== undefined) bad(`${where}: revise: series says it all, pick, of and files do not go with it.`);
      if (from && !from.content.series) bad(`${where}: revise takes a parcel with series: true, [${from.name}] is none.`);
      Object.assign(c, { pick: [1, MANY], of, revise: true });
      return c;
    }
    if ((o.pick === undefined) !== (o.of === undefined)) bad(`${where}: pick and of go together, e.g. { pick: 1, of: sketches }.`);
    else if (o.pick !== undefined) {
      c.pick = range(o.pick, where, "pick");
      c.of = parcelName(o.of, `${where}, of`);
      if (o.files !== undefined) bad(`${where}: a parcel with pick carries the picked files, it has no files of its own.`);
      const from = all.find((p) => p.name === c.of), most = from?.content.files?.[1];
      if (from && !from.content.files) bad(`${where}: [${from.name}] has no files to pick from.`);
      if (c.pick && most && c.pick[0] > most) bad(`${where}: ${c.pick[0]} are to be picked, [${from!.name}] holds ${most} at most.`);
    }
    return c;
  };
  const parcel = (n: unknown, c: unknown, usual: FlowContent, where: string): ParcelRef => {
    const p: FlowParcel = { name: name(n, where), content: content(c, where, usual), at: placeOf() ?? { line: 1, col: 1 } };
    if (all.some((x) => x.name === p.name)) bad(`${where}: there is a parcel [${p.name}] already.`); else { all.push(p); cur.parcels.push(p); }
    return new ParcelRef(p.name);
  };
  /** What is said of a work: words, pictures beside them if need be, and the remarks one by one (points of workflow_give). */
  const review = (called: string) => (n: unknown, o: unknown): ParcelRef => {
    const where = `${called}.review`, v = options(o, ["of", "files", "kind"], where), of = parcelName(v.of, `${where}, of`), work = all.find((p) => p.name === of)?.content;
    const x = parcel(n, { text: true, ...(v.files !== undefined ? { files: v.files } : {}), ...(v.kind !== undefined ? { kind: v.kind } : {}) }, {}, where), p = all.find((y) => y.name === x.name);
    if (work && !(work.text || work.files || work.folder || work.roles)) bad(`${where}: of is the work that is spoken of, and [${of}] is ${work.pick ? "a choice from it" : "its name alone"}.`);
    else if (work?.review) bad(`${where}: of is the work itself; [${of}] is remarks on [${work.review}].`);
    if (p && of) p.content.review = of;
    return x;
  };
  /** What an AI may do without a question: the internet, or a command that begins so. No signs of a shell: one agreed to is one command. */
  const rights = (v: unknown, where: string): string[] => {
    if (v === undefined) return [];
    if (!Array.isArray(v)) { bad(`${where} is a list: "web" for the internet, or commands by their beginnings, e.g. ["web", "npm test"]; got ${quote(v)}.`); return []; }
    return v.flatMap((x) => {
      const w = typeof x === "string" ? x.trim().replace(/\s+/g, " ") : "";
      if (w === "web" || /^[\w.][\w./\\:@=-]*( [\w./\\:@=-]+)*$/.test(w)) return [w];
      bad(`${where}: "web", or the beginning of one command in plain words, without quotes, stars and signs of a shell; got ${quote(x)}.`);
      return [];
    });
  };
  /** Whom the AIs of a square may ask for advice, and whom they have to. */
  const adviceOf = (may: unknown, must: unknown, where: string): FlowSquare["advice"] => {
    const read = (v: unknown, key: string) => (v === undefined ? [] : [v].flat()).flatMap((x) => { if (x instanceof ExpertRef) return [x.expert]; bad(`${where}: ${key} is a list of experts, the values that flow.expert(...) returned: { ${key}: [review] }; got ${what(x)}.`); return []; });
    const has = new Set(read(must, "mustAsk"));
    return [...new Set([...has, ...read(may, "asks")])].map((expert) => ({ expert, ...(has.has(expert) ? { must: true as const } : {}) }));
  };
  const later = (where: string) => () => { bad(`${where} is not in this version of Focus.`); return dummy; };
  const dummy: unknown = new Proxy(function () { /* stands for what is not there, so that the rest is read too */ }, { get: (_t, k) => (k === Symbol.toPrimitive ? () => "" : dummy), apply: () => dummy });

  /** sees: "only" - of a square, a stage or a "for each": all the AIs in it. */
  const seesOf = (v: unknown, where: string): boolean => { if (v !== undefined && v !== "only") bad(`${where}: sees is "only" (it is handed what came and what is in shows, nothing else of the run) or nothing; got ${quote(v)}.`); return v === "only"; };
  const shutStages = new Set<string>();
  let shutEach = false;
  const shut = () => shutEach || stagesAround(s, stage).some((x) => shutStages.has(x));

  const inner: FlowScheme[] = [], known = (id: string) => [s, ...inner].some((x) => [...x.squares, ...(x.watchers ?? [])].some((q) => q.id === id)), flags: FlowParcel[] = [];
  const does = (who: string, ais: FlowAi[] = [], team?: { all: string[]; says: number; enough?: number }) => (w: unknown, o?: unknown) => {
    const called = team?.all.join(" + ") ?? who, where = "does", text = name(w, where), plain = `${called}/${text}`, twin = casts.find((x) => x.q.id === plain);
    // (two participants of one name in two blocks may do things of one name)
    const id = twin && ais.length && !ais.some((a) => twin.ais.includes(a)) ? `${plain} @ ${around(cur, stage)[0]}` : plain, label = `"${called || "user"}: ${text}"`, v = options(o, who ? ["shows", "sees", "microskills", "asks", "mustAsk"] : ["shows", "main", "wait", "then", "tells", "lead"], where), shows = v.shows, skills: unknown[] = [v.microskills ?? []].flat(), only = seesOf(v.sees, `${where}, ${label}`), main = v.main === undefined ? undefined : parcelName(v.main, "does, main");
    let wait: FlowSquare["wait"];
    if (v.wait !== undefined || v.then !== undefined) {
      const m = /^(\d+)\s*(m|h|d)$/.exec(String(v.wait ?? "")), then = parcelName(v.then, "does, then"), p = all.find((x) => x.name === then)?.content;
      if (!m || !Number(m[1])) bad(`does: wait is how long the user is waited for: "30m", "12h", "2d"; got ${quote(v.wait)}.`);
      if (p && (p.text || p.files || p.pick)) bad(`does: then is a parcel that is its name alone (nobody writes a text when the user does not answer), [${then}] holds more.`);
      if (m && then) wait = { ms: Number(m[1]) * { m: 60_000, h: 3_600_000, d: 86_400_000 }[m[2] as "m" | "h" | "d"], then };
    }
    const lead = v.lead === undefined ? undefined : /^(\d+)\s*m$/.exec(v.lead === true ? "1m" : String(v.lead));
    if (lead === null || (lead && !Number(lead[1]))) bad(`does: lead is how long after the opinion of the one who leads it goes in the user's place, "1m", "5m", or true for one minute; got ${quote(v.lead)}.`);
    if (lead && wait) bad("does: lead and wait do not go together: either the one who leads chooses when the user does not come, or one parcel goes by itself.");
    if (v.tells !== undefined && v.tells !== true) bad(`does: tells is true (the one who leads is woken when the square opens) or left out; got ${quote(v.tells)}.`);
    if (shows !== undefined && !Array.isArray(shows)) bad(`does: shows is a list of parcels; got ${quote(shows)}.`);
    const advice = who ? adviceOf(v.asks, v.mustAsk, `does, ${label}`)! : [];
    if (advice.length && (only || shut())) bad(`does, ${label}: it sees only what it is handed (sees: "only"), and an expert reads the tab's folder: through its answer the rest would come in. Take asks and mustAsk away, or sees. To have such a work checked put an expert's own step after it: review.does("checks it").`);
    if (skills.some((x) => typeof x !== "string" || !x)) bad(`does: microskills is a list of names, ["3d-concept"]; got ${quote(v.microskills)}.`); // (whether there are such ones is looked at where they lie, scheme.ts)
    const q: FlowSquare = { id, who, what: text, shows: (Array.isArray(shows) ? shows : []).filter((p) => !(p instanceof AllRef)).flatMap((p) => parcelName(p, "does, shows") ?? []),
      ...(Array.isArray(shows) && shows.some((p) => p instanceof AllRef) ? { showsAll: shows.flatMap((p) => (p instanceof AllRef ? [p.name] : [])) } : {}), ...(main ? { main } : {}), ...(wait ? { wait } : {}), ...(lead ? { lead: { ms: Number(lead[1]) * 60_000 } } : {}), ...(v.tells === true ? { tells: true as const } : {}), ...(only || (ais.length && shut()) ? { sees: "only" as const } : {}), ...(team ? { team: team.all, says: team.says, ...(team.enough ? { enough: team.enough } : {}) } : {}), ...(skills.length ? { microskills: [...new Set(skills.map(String))] } : {}), ...(advice.length ? { advice } : {}), at: placeOf() ?? { line: 1, col: 1 } };
    if (known(id)) bad(`does: ${label} is there already. Two squares of one participant need different words.`); else put(q, ais);
    const on = (kind: "call" | "give", key: "asks" | "checks") => (fn: unknown) => {
      if (typeof fn !== "function") return bad(`${kind === "call" ? "onCall" : "onGive"} takes a function; got ${quote(fn)}.`);
      if (!who && kind === "call") return bad("onCall is for the squares of AIs: the user sees what is in shows.");
      handlers[kind].set(id, fn as OnCall & OnGive);
      q[key] = true;
    };
    return Object.assign(new SquareRef(id, label), { onCall: on("call", "asks"), onGive: on("give", "checks"), run: later("square.run"), face: later("square.face") });
  };
  /** One who looks on beside the way of the work: every giving of this parcel calls it. What it finds is no arrow and holds nobody, it stands beside the step for the user. */
  const watches = (who: string, ai: FlowAi) => (p: unknown, w: unknown, o?: unknown) => {
    const where = "watches", watched = parcelName(p, `${where}, the first word`), text = name(w, where), plain = `${who}/${text}`, twin = casts.find((x) => x.q.id === plain), id = twin && !twin.ais.includes(ai) ? `${plain} @ ${ai.home ?? ""}` : plain, label = `"${who}: ${text}"`, v = options(o, ["of", "shows", "sees", "microskills"], `${where}, ${label}`), of = v.of === undefined ? watched : parcelName(v.of, `${where}, of`), work = all.find((x) => x.name === of)?.content, skills: unknown[] = [v.microskills ?? []].flat(), only = seesOf(v.sees, `${where}, ${label}`);
    if (cur !== s) return bad(`${where}, ${label}: inside of a "for each" nobody looks on. Let it watch what comes out of it, .all, or a parcel further on.`);
    if (v.shows !== undefined && !Array.isArray(v.shows)) bad(`${where}: shows is a list of parcels; got ${quote(v.shows)}.`);
    if (skills.some((x) => typeof x !== "string" || !x)) bad(`${where}: microskills is a list of names, ["3d-concept"]; got ${quote(v.microskills)}.`);
    if (work && (work.review || !(work.text || work.files || work.folder || work.roles))) bad(`${where}, ${label}: [${of}] is ${work.review ? "remarks" : work.pick ? "a choice" : "its name alone"}, not a work one can look at. When the pictures of a work are what calls it, say of: the work itself.`);
    if (known(id)) return bad(`${where}: ${label} is there already. Two squares of one participant need different words.`);
    if (!watched || !of) return;
    const at = placeOf() ?? { line: 1, col: 1 }, free = [`Seen by ${who}: ${of}`, `Seen by ${who}: ${text}`].find((x) => ![...all, ...flags].some((y) => y.name === x)) ?? id;
    flags.push({ name: free, content: { text: true, review: of }, at });
    const shows = (Array.isArray(v.shows) ? v.shows : []).flatMap((x) => parcelName(x, `${where}, shows`) ?? []);
    const q: FlowSquare = { id, who, what: text, watches: watched, gives: free, shows: [...new Set([...(of === watched ? [] : [of]), ...shows])], ...(only || shut() ? { sees: "only" as const } : {}), ...(skills.length ? { microskills: [...new Set(skills.map(String))] } : {}), ...(ai.home ? { stage: ai.home } : {}), at }; // (where its AI lives: it stands at no place of the way)
    (s.watchers ??= []).push(q);
    spots.set(q, around(s, ai.home));
    casts.push({ q, ais: [ai] });
  };
  /** A step an expert does itself: it is handed what came, thinks it over and gives one parcel. */
  const expertDoes = (expert: string) => (w: unknown, o?: unknown) => {
    const where = "expert.does", text = name(w, where), id = `${EXPERT}/${text}`, label = `"expert ${expert}: ${text}"`, v = options(o, ["shows", "minutes"], where), shows = v.shows, minutes = Number(v.minutes);
    if (shows !== undefined && !Array.isArray(shows)) bad(`${where}: shows is a list of parcels; got ${quote(shows)}.`);
    if (v.minutes !== undefined && !(typeof v.minutes === "number" && minutes >= MINUTES.least && minutes <= MINUTES.most)) bad(`${where}: minutes is how long the expert may take, ${MINUTES.least} to ${MINUTES.most}; got ${quote(v.minutes)}.`);
    if (shut()) bad(`${where}, ${label}: in a part of the work that sees only what it is handed (sees: "only") an expert has no step: it reads the tab's folder. Put it outside of that part.`);
    const list = Array.isArray(shows) ? shows : [], q: FlowSquare = { id, who: EXPERT, what: text, expert, shows: list.filter((p) => !(p instanceof AllRef)).flatMap((p) => parcelName(p, `${where}, shows`) ?? []), ...(list.some((p) => p instanceof AllRef) ? { showsAll: list.flatMap((p) => (p instanceof AllRef ? [p.name] : [])) } : {}), ...(v.minutes !== undefined ? { minutes } : {}), at: placeOf() ?? { line: 1, col: 1 } };
    if (known(id)) bad(`${where}: ${label} is there already. Two steps of experts need different words.`); else put(q);
    return new SquareRef(id, label);
  };
  /** {file:Name}, {files:Name}, and of a parcel with sorts of files {file:Name:sort}. */
  const fileWord = (w = "") => all.some((p) => p.name === w) || !!all.find((p) => p.name === w.slice(0, w.lastIndexOf(":")))?.content.roles?.some((x) => x.role === w.slice(w.lastIndexOf(":") + 1));
  /** What a square says of the tool it calls; whether there is such a one, and whether it can be set so, is looked at where the tools are (scheme.ts). */
  const toolOf = (v: Record<string, unknown>, where: string): FlowTool => {
    const words = (Array.isArray(v.files) ? v.files : [v.files]).filter((x) => x !== undefined).flatMap((x) => {
      if (x instanceof ParcelRef) return [`{files:${x.name}}`];
      const m = typeof x === "string" ? /^(?:[a-z][a-z0-9]*=)?(?:\{files?:([^{}]+)\}|(?:\{folder\}|workflow)[\\/][^{}]+)$/.exec(x) : null;
      if (m && (m[1] === undefined || fileWord(m[1]))) return [byFolder([x as string], [path.resolve(folder), folder, `workflow/${file}`])[0]];
      bad(`${where}: files is a list of parcels, or of "{file:Name}" (its first file), "{files:Name}" (all of them), "{file:Name:sort}" (of a parcel with sorts of files), "{folder}/a.json" (of the scheme's own folder), with "role=" before it when the tool takes several sorts of files; got ${quote(x)}.`);
      return [];
    });
    const one = (k: "fault" | "look" | "pass") => (v[k] === undefined ? undefined : parcelName(v[k], `${where}, ${k}`)), fault = one("fault"), look = one("look"), pass = one("pass");
    if (typeof v.tool !== "string") bad(`${where}: tool is the name of a tool; got ${quote(v.tool)}.`);
    if (v.set !== undefined && (!v.set || typeof v.set !== "object" || Array.isArray(v.set))) bad(`${where}: set is an object, { holes: false, stretch: { most: 2 } }; got ${quote(v.set)}.`);
    if (v.exit !== undefined ? fault ?? look ?? pass : !(fault && pass)) bad(`${where}: a tool goes on with fault: the parcel when something has to be mended, and pass: the one when nothing has (look: a third one, for what somebody has to look at), or with exit: (call, report) => ({ parcel, text: report.text, files: report.files }). One of the two ways.`);
    return { name: String(v.tool), files: words, ...(v.set ? { set: JSON.parse(JSON.stringify(v.set)) } : {}), ...(fault ? { fault } : {}), ...(look ? { look } : {}), ...(pass ? { pass } : {}) };
  };
  /** A square without an AI. reviews: it says what it found and goes one way; gate: what it finds is a fact, and Focus sends the work back or on by it. */
  const codeDoes = (kind: "does" | "reviews" | "gate") => (w: unknown, o?: unknown) => {
    const where = `block.code.${kind}`, text = name(w, where), id = `${CODE}/${text}`, label = `"Focus: ${text}"`, ways: Record<string, string> = { fault: "does", look: "does", pass: "does", gives: "reviews", back: "gate", on: "gate" };
    const v = { ...options(o, ["run", "command", "in", "timeout", "exit", "tool", "files", "set", "shows", "fault", "look", "pass", "gives", "back", "on"].filter((k) => (ways[k] ?? kind) === kind), where) }, way = (k: string) => (kind === "does" ? "" : parcelName(v[k], `${where}, ${k}`) ?? "");
    const gives = kind === "reviews" ? way("gives") : "", gate = kind === "gate" ? { back: way("back"), on: way("on") } : undefined;
    if (kind !== "does") for (const p of gate ? [gate.back, gate.on] : [gives]) if (p && !all.find((x) => x.name === p)?.content.review) bad(`${where}: [${p}] is to hold what is said of a work: const ${gate ? "red" : "measured"} = block.review("${p}", { of: ... }).`);
    // what a tool answers Focus reads itself, unless the author does
    if (kind !== "does" && v.tool !== undefined && v.exit === undefined) Object.assign(v, gate ? { fault: v.back, pass: v.on } : { fault: v.gives, pass: v.gives });
    // a program of its own that nobody told how to read
    if (kind !== "does" && v.command !== undefined && v.exit === undefined) v.exit = (_call: CallView, ran: Ran) => failures(ran, Array.isArray(v.command) ? v.command.map(String) : []);
    const code: FlowCode = {}, fn = v.run ?? v.exit;
    if ([v.command, v.run, v.tool].filter((x) => x !== undefined).length !== 1) bad(`${where}: { run: (call) => ({ parcel, text }) } works it out in the scheme's code; { command: ["npm", "test"], exit: (call, ran) => ({ parcel, text: ran.text }) } runs a program; { tool: "mesh", files: [model], fault: broken, pass: sound } calls one of the precise tools of Focus. One of the three.`);
    else if (v.tool !== undefined && v.exit === undefined) code.tool = toolOf(v, where);
    else if (typeof fn !== "function") bad(`${where}: ${v.run !== undefined ? "run" : "exit"} is a function that returns ${kind === "does" ? "{ parcel, text, files }" : "{ text, points: [{ what, where }], files }"}; got ${quote(fn)}.`);
    else {
      handlers.run.set(id, fn as Works);
      if (v.tool !== undefined) code.tool = toolOf(v, where);
    }
    for (const k of ["files", "set", "fault", "look", "pass"]) if (v[k] !== undefined && v.tool === undefined) bad(`${where}: ${k} goes with a tool.`);
    if (v.command !== undefined) {
      if (!Array.isArray(v.command) || !v.command.length || v.command.some((x) => typeof x !== "string" || !x || /[\r\n\0"]/.test(x))) bad(`${where}: command is a list, the program and each of its words apart: ["npm", "test"]; got ${quote(v.command)}.`);
      else {
        code.argv = byFolder(v.command as string[], [path.resolve(folder), folder, `workflow/${file}`]);
        for (const m of code.argv.join(" ").matchAll(/\{(\w+)(?::([^}]*))?\}/g)) {
          if (/^(dir|folder)$/.test(m[1]) && !m[2]) continue;
          if (!/^files?$/.test(m[1]) || !fileWord(m[2])) bad(`${where}: ${m[0]} stands for nothing. {dir} is the folder of the call, {folder} the scheme's own, {file:Name} the first file of that parcel, {files:Name} all of them, {file:Name:sort} those of one sort.`);
        }
      }
      if (v.in !== undefined && !["project", "tab", "call"].includes(String(v.in))) bad(`${where}: in is "project", "tab" or "call" (the folder of the call); got ${quote(v.in)}.`);
      if (v.timeout !== undefined && !(Number.isFinite(v.timeout) && Number(v.timeout) >= 1 && Number(v.timeout) <= 7200)) bad(`${where}: timeout is in seconds, 1 to 7200; got ${quote(v.timeout)}.`);
      code.in = (v.in as FlowCode["in"]) ?? "project";
      code.timeout = Number(v.timeout ?? 600);
    }
    const shows = Array.isArray(v.shows) ? v.shows : [];
    if (gives) code.gives = gives;
    const q: FlowSquare = { id, who: CODE, what: text, shows: shows.flatMap((p) => parcelName(p, `${where}, shows`) ?? []), code, ...(gate ? { gate } : {}), at: placeOf() ?? { line: 1, col: 1 } };
    if (known(id)) bad(`${where}: ${label} is there already. Two squares of code need different words.`); else put(q);
    return new SquareRef(id, label);
  };
  const codeOf = { does: codeDoes("does"), reviews: codeDoes("reviews"), gate: codeDoes("gate") };
  /** The answers of several checkers brought together by itself (join.ts); what fits together only the whole scheme shows. */
  const joinDoes = (called: string) => (w: unknown, o?: unknown) => {
    const where = `${called}.join`, text = name(w, where), id = `${CODE}/${text}`, label = `"Focus: ${text}"`, v = options(o, ["some", "none", "reject", "pass", "shows"], where);
    const some = parcelName(v.some, `${where}, some`), none = parcelName(v.none, `${where}, none`), list = (key: "reject" | "pass" | "shows") => {
      if (v[key] !== undefined && !Array.isArray(v[key])) bad(`${where}: ${key} is a list of parcels; got ${quote(v[key])}.`);
      return (Array.isArray(v[key]) ? v[key] as unknown[] : []).flatMap((p) => parcelName(p, `${where}, ${key}`) ?? []);
    };
    if ((v.reject === undefined) !== (v.pass === undefined)) bad(`${where}: reject and pass go together: which parcels of the checkers refuse, and which say that all is well.`);
    const join: FlowJoin = { some: some ?? "", none: none ?? "", ...(v.reject !== undefined ? { reject: list("reject"), pass: list("pass") } : {}) };
    const q: FlowSquare = { id, who: CODE, what: text, shows: list("shows"), code: { join }, at: placeOf() ?? { line: 1, col: 1 } };
    if (known(id)) bad(`${where}: ${label} is there already. Two squares of code need different words.`); else put(q);
    return new SquareRef(id, label);
  };
  const start = new SquareRef("start", "start"), end = new SquareRef("end", "end");
  /** The block's way of telling arrows, for the outer one and for those inside. */
  const arrowOf = (sc: FlowScheme, start: SquareRef, end: SquareRef, called: string) => (from: unknown, to: unknown, p: unknown, o?: unknown) => {
    const where = `${called}.arrow`, v = options(o, ["rounds", "then", "button", "context", "back"], where), at = placeOf() ?? { line: 1, col: 1 };
    const end1 = (x: unknown, word: string) => {
      if (!(x instanceof SquareRef)) { bad(`${where}: ${word} is a square, ${called}.start or ${called}.end; got ${what(x)}.`); return undefined; }
      if (x === start || x === end || sc.squares.some((q) => q.id === x.id)) return x;
      bad(`${where}: ${x.label} stands in another block. An arrow stays within its block: what goes in is ${sc === s ? "the parcel of the arrow to the whole \"for each\"" : `[${sc.input}] from ${called}.start, what comes out goes to ${called}.end`}.`);
      return undefined;
    };
    const a = end1(from, "from"), b = end1(to, "to"), carried = parcelName(p, `${where}, the third word`);
    if (a === end) bad(`${where}: nothing leaves ${called}.end.`);
    if (b === start) bad(`${where}: nothing comes to ${called}.start.`);
    if (a === start && carried && carried !== sc.input) bad(`${where}: ${called}.start gives [${sc.input}] only, not [${carried}].`);
    if (a !== start && carried && carried === sc.input) bad(`${where}: [${carried}] is given by ${called}.start only.`);
    const each = sc.squares.find((q) => q.id === a?.id)?.each;
    if (each && carried && carried !== each.all) bad(`${where}: what comes out of a "for each" is its .all, [${each.all}]; got [${carried}].`);
    for (const k of ["context", "back"]) if (v[k] !== undefined && typeof v[k] !== "boolean") bad(`${where}: ${k} is true or nothing; got ${quote(v[k])}.`);
    const thens = v.then === undefined ? [] : (Array.isArray(v.then) ? v.then : [v.then]).map((x: unknown) => end1(x, "then")), then = thens[0], also = thens.slice(1).flatMap((x) => x?.id ?? []);
    if (Array.isArray(v.then) && (!v.then.length || new Set(v.then).size !== v.then.length)) bad(`${where}: then is a square, or a list of different ones that all get the work.`);
    if (thens.length > 1 && thens.includes(end)) bad(`${where}: ${called}.end in then ends the work at once, the others of the list would never begin. Lead it to them alone, and from them to ${called}.end.`);
    if (thens.includes(start)) bad(`${where}: then is a square or ${called}.end: nothing comes to ${called}.start.`);
    if (v.rounds !== undefined && !(Number.isInteger(v.rounds) && Number(v.rounds) >= 1 && Number(v.rounds) <= 99)) bad(`${where}: rounds is how many times the work is done at most, 1 to 99; got ${quote(v.rounds)}.`);
    if ((v.rounds === undefined) !== (v.then === undefined)) bad(`${where}: rounds and then go together: then says where the work goes when the rounds are used up.`);
    if (v.context === true && v.rounds !== undefined) bad(`${where}: a valve stands on an arrow that wakes somebody, not on one with context.`);
    if (v.button !== undefined && (typeof v.button !== "string" || !v.button.trim())) bad(`${where}: button is the text of the user's button; got ${quote(v.button)}.`);
    if (v.button !== undefined && a && sc.squares.find((q) => q.id === a.id)?.who !== "") bad(`${where}: button is for the arrows from the user's squares.`);
    if (!a || !b || !carried) return;
    const id = `${a.id}>${b.id}:${carried}`;
    if (sc.arrows.some((x) => x.id === id)) return bad(`${where}: this arrow is there already.`);
    sc.arrows.push({ id, from: a.id, to: b.id, parcel: carried, at, ...(typeof v.rounds === "number" && then ? { rounds: v.rounds, then: then.id, ...(also.length ? { thenAlso: also } : {}) } : {}),
      ...(typeof v.button === "string" ? { button: v.button.trim() } : {}), ...(v.context === true ? { context: true as const } : {}), ...(v.back === true ? { back: true as const } : {}) });
  };
  /** The same small scheme for each thing. */
  const each = (n: unknown, o: unknown, tell: unknown) => {
    const where = "block.each", title = name(n, where), v = options(o, ["of", "item", "atOnce", "sees"], where), of = parcelName(v.of, `${where}, of`), once = Number(v.atOnce ?? 1);
    if (cur !== s) { bad(`${where}: a "for each" inside another is not in this version of Focus.`); return dummy; }
    if (!Number.isInteger(once) || once < 1 || once > 12) bad(`${where}: atOnce is how many things go side by side, 1 to 12; got ${quote(v.atOnce)}.`);
    if (typeof tell !== "function") { bad(`${where}: the third word is a function that tells the inner scheme: (one) => { one.arrow(one.start, writes, one.item); ... }.`); return dummy; }
    const made = parcel(title, undefined, { text: true, files: [0, 1000], kind: "any", series: true }, where), sc: FlowScheme = { block: title, input: "", parcels: [], ais: [], squares: [], arrows: [] };
    const id = `${EACH}/${title}`, one = { start: new SquareRef("start", "start"), end: new SquareRef("end", "end") };
    cur = sc;
    shutEach = seesOf(v.sees, where);
    inner.push(sc);
    const item = parcel(v.item ?? `${title}: one`, undefined, { text: true, files: [0, MANY], kind: "any" }, `${where}, item`);
    sc.input = item.name;
    try { tell({ ...one, item, parcel: (x: unknown, c?: unknown) => parcel(x, c, {}, "one.parcel"), review: review("one"), arrow: arrowOf(sc, one.start, one.end, "one"), person: { does: does("") }, code: codeOf, join: joinDoes("one"), ai: aiIn(sc, undefined, "one") }); } finally { cur = s; shutEach = false; }
    if (known(id)) bad(`${where}: "${title}" is there already.`);
    put({ id, who: EACH, what: title, shows: of ? [of] : [], each: { of: of ?? "", item: item.name, atOnce: once, all: made.name, scheme: sc }, at: placeOf() ?? { line: 1, col: 1 } });
    return Object.assign(new SquareRef(id, `"for each: ${title}"`), { all: made });
  };
  /** Declares an AI that lives in this block: sc: the whole, or the scheme inside of a "for each"; home: a stage of the whole. */
  const aiIn = (sc: FlowScheme, home: string | undefined, called: string) => (kind: unknown, o?: unknown) => {
    const where = `${called}.ai`, k = AIS[String(kind).toLowerCase()], v = options(o, ["name", "prompt", "model", "effort", "tier", "memory", "allow", "mcp", "copies"], where), here = around(sc, sc === s ? home : stage);
    if (!k) bad(`${where}: the first word is one of claude, codex, gemini, grok; got ${quote(kind)}.`);
    const str = (key: string) => { if (v[key] !== undefined && typeof v[key] !== "string") bad(`${where}: ${key} is a string; got ${quote(v[key])}.`); return typeof v[key] === "string" ? (v[key] as string).trim() : ""; };
    const own = str("name").replace(/\s+/g, " ") || AI_NAMES[k ?? "claude"], prompt = str("prompt");
    const one = (key: string, of: string[]) => { const x = v[key]; if (x === undefined || of.includes(String(x))) return x as string | undefined; bad(`${where}: ${key} is one of ${of.map((y) => `"${y}"`).join(", ")}; got ${quote(x)}.`); return undefined; };
    const tier = one("tier", ["fast", "balanced", "strong"]) as FlowAi["tier"], memory = one("memory", ["run", "call", "item"]), allow = rights(v.allow, `${where}, allow`);
    if (v.mcp !== undefined && typeof v.mcp !== "boolean") bad(`${where}: mcp: false means that it needs none of the user's own MCP servers; got ${quote(v.mcp)}.`);
    if (!prompt) bad(`${where}: "${own}" has no prompt: who it is and what it is to do with the parcels.`);
    if (v.copies !== undefined && !(Number.isInteger(v.copies) && Number(v.copies) >= 1 && Number(v.copies) <= 8)) bad(`${where}: copies is how many of it work side by side in a "for each", 1 to 8; got ${quote(v.copies)}.`);
    else if (Number(v.copies) > 1 && sc !== s) bad(`${where}: copies is for a participant declared outside: one declared here is another one for each thing already.`);
    const ai: FlowAi = { name: own, kind: k ?? "claude", prompt, ...(str("model") ? { model: str("model") } : {}), ...(str("effort") ? { effort: str("effort") } : {}),
      ...(tier ? { tier } : {}), ...(memory === "call" || memory === "item" ? { memory } : {}), ...(Number(v.copies) > 1 ? { copies: Number(v.copies) } : {}), ...(allow.length ? { allow } : {}), ...(v.mcp === false ? { bare: true as const } : {}), ...(home ? { home } : {}), at: placeOf() ?? { line: 1, col: 1 } };
    const other = [...homes].find(([a, l]) => a.name === own && (l.includes(here[0]) || here.includes(l[0])));
    if ([CODE, EACH, EXPERT, "focus"].includes(own.toLowerCase())) bad(`${where}: "${own}" is what the squares without an AI are called: give this one another name.`);
    else if (other) bad(`${where}: there is an AI "${own}" already${other[1][0] === here[0] ? "" : `, ${homeWords(other[1][0])}`}: give this one another name. (Two of one name are two AIs when neither lives in the reach of the other, in two stages side by side.)`);
    else { homes.set(ai, here); sc.ais.push(ai); if (memory) memories.set(ai, memory); }
    return Object.assign(new AiRef(own, ai), { does: does(own, [ai]), watches: watches(own, ai) });
  };
  const homeWords = (id: string) => (!id ? "in the outer block" : id.startsWith(`${EACH}/`) ? `inside of the "for each: ${id.slice(EACH.length + 1)}"` : `in the stage "${id}"`);
  /** What is told from here on belongs to this part of the work; with a function: what is told in it, then it goes on where it was. */
  const stageIn = (parent?: string, deep = 1) => (n: unknown, a?: unknown, b?: unknown): unknown => {
    const where = parent ? "stage.stage" : "block.stage", t = name(n, where), was = stage, inside = typeof a === "object" && a !== null ? b : a, only = inside !== a && seesOf(options(a, ["sees"], where).sees, where);
    if (inside !== undefined && typeof inside !== "function") bad(`${where} takes a name, options ({ sees: "only" }) if you like, and, if you like, a function that tells what is in it: (stage) => { ... }. Without one the squares told after it belong to it, until the next stage.`);
    if (cur !== s) bad(`${where}: the inner scheme of a "for each" has no stages.`);
    else if (deep > DEEP) bad(`${where}: stages lie at most ${DEEP} deep in one another: "${t}" in "${parent}" is one too many.`);
    else if (s.stages?.some((x) => x.name === t)) bad(`${where}: there is a stage "${t}" already.`);
    else {
      if (!s.stages) for (const q of s.squares) faults.push({ ...q.at, text: `"${doneBy(q) || "user"}: ${q.what}" stands before the first block.stage(...): with stages every square is in one.` });
      (s.stages ??= []).push({ name: t, ...(parent ? { in: parent } : {}), at: placeOf() ?? { line: 1, col: 1 } });
      stage = t;
      if (only) shutStages.add(t);
    }
    const x = Object.freeze(Object.assign(new StageRef(t), { ai: aiIn(s, t, `stage "${t}"`), stage: stageIn(t, deep + 1) }));
    if (typeof inside !== "function") return x;
    try { const r: unknown = inside(x); return r === undefined ? x : r; } finally { stage = was; }
  };
  const block = {
    start, end, person: { does: does("") }, each, all: (p: unknown) => new AllRef(parcelName(p, "block.all") ?? ""),
    input: (n: unknown, c?: unknown) => {
      if (s.input) bad("block.input: a block has one input. More data: say it in its content or in the task's text.");
      const p = parcel(n, c, { text: true, files: [0, MANY], kind: "any" }, "block.input");
      s.input ||= p.name;
      return p;
    },
    parcel: (n: unknown, c?: unknown) => parcel(n, c, {}, "block.parcel"),
    review: review("block"),
    ai: aiIn(s, undefined, "block"),
    /** Several AIs do one thing together. */
    team: (list: unknown, o?: unknown) => {
      const where = "block.team", v = options(o, ["gives", "messages", "enough"], where), refs = (Array.isArray(list) ? list : []).filter((x): x is AiRef => x instanceof AiRef), all = refs.map((x) => x.name);
      if (!Array.isArray(list) || all.length !== list.length || new Set(all).size !== all.length || all.length < TEAM[0] || all.length > TEAM[1])
        bad(`${where}: the first word is a list of ${TEAM.join(" to ")} different participants, the values that block.ai(...) returned: block.team([anna, vera]).`);
      const gives = v.gives === undefined ? all[0] : v.gives instanceof AiRef ? v.gives.name : "";
      if (v.gives !== undefined && !all.includes(gives)) bad(`${where}: gives is the one of the team who hands over the common result; got ${what(v.gives)}.`);
      if (v.messages !== undefined && !(Number.isInteger(v.messages) && Number(v.messages) >= all.length && Number(v.messages) <= 60)) bad(`${where}: messages is how many of them one call may take at most, from one for each to 60; got ${quote(v.messages)}.`);
      if (v.enough !== undefined && !(Number.isInteger(v.enough) && Number(v.enough) >= 1 && Number(v.enough) < all.length)) bad(`${where}: enough is how many of them do when the others are at their usage limits, from 1 to ${all.length - 1}; got ${quote(v.enough)}.`);
      return { does: does(gives, refs.map((x) => x.ai), { all: [gives, ...all.filter((n) => n !== gives)], says: Number(v.messages ?? SAYS), ...(v.enough !== undefined ? { enough: Number(v.enough) } : {}) }) };
    },
    arrow: arrowOf(s, start, end, "block"),
    stage: stageIn(),
    /** What the frame shows when the work is done. */
    result: (o: unknown) => {
      const where = "block.result", v = options(o, ["main", "also"], where), main = parcelName(v.main, `${where}, main`);
      if (v.also !== undefined && !Array.isArray(v.also)) bad(`${where}: also is a list of parcels; got ${quote(v.also)}.`);
      const also = Array.isArray(v.also) ? v.also.flatMap((p) => parcelName(p, `${where}, also`) ?? []) : undefined;
      if (s.result) bad(`${where}: a block has one result.`);
      for (const n of [main, ...(also ?? [])]) { const p = s.parcels.find((x) => x.name === n), c = p?.content; if (n && (!c || !(c.text || c.files || c.pick || c.folder || c.roles))) bad(`${where}: [${n}] ${p ? "holds nothing: there is nothing to show of it" : "is a parcel inside of a \"for each\": name the one that comes out of it"}.`); }
      if (main) s.result = { main, ...(also ? { also } : {}) };
    },
    block: later("A block inside a block (its parts are told with block.stage(name))"), code: codeOf, join: joinDoes("block"), square: later("block.square"),
  };
  const flow = {
    folder,
    /** Strong AIs that give advice, by the id of their card; whether there is such a one is looked at where the cards are (flowExperts.ts). */
    expert: (n: unknown) => {
      const id = name(n, "flow.expert");
      if (id && !/^[a-z0-9][a-z0-9-]*$/.test(id)) bad(`flow.expert: the id of an expert has small Latin letters, digits and "-" (expert_help tells the ids); got ${quote(n)}.`);
      return Object.freeze(Object.assign(new ExpertRef(id), { does: expertDoes(id) }));
    },
    block: (n: unknown, o?: unknown) => {
      if (s.block) { bad("A second block is not in this version of Focus: a scheme has one."); return dummy; }
      if (o !== undefined) bad("flow.block takes the name alone in this version of Focus.");
      s.block = name(n, "flow.block") || "?";
      return block;
    },
  };
  try {
    const r: unknown = make(flow);
    if (r instanceof Promise) { r.catch(() => undefined); faults.push({ line: 1, col: 1, text: "The scheme's function must not be async: it only declares the scheme. onCall and onGive may be async." }); }
  } catch (e) { faults.push(faultOf(e, source)); return done(false); }
  if (!s.block) { faults.push({ line: 1, col: 1, text: "Nothing is declared: begin with const block = flow.block(\"name\")." }); return done(false); }
  // a participant works in the block it is declared in and in what lies inside of it
  for (const { q, ais } of casts) for (const ai of ais) {
    const reach = homes.get(ai), here = spots.get(q)!;
    if (!reach || here.includes(reach[0])) continue;
    const both = reach.find((x) => here.includes(x))!, way = !both ? "block.ai(...)" : `the ai(...) of the stage "${both}"`;
    faults.push({ ...q.at, text: `"${ai.name}" lives ${homeWords(reach[0])}, "${q.what}" stands ${homeWords(here[0])}, out of its reach: a participant works in the block it is declared in and in all that lies inside of it. ` +
      `Declare it in the narrowest block that holds both, with ${way}, or let this square be done by one that lives here.` });
  }
  // who looks on does that alone, and looks at every version afresh
  for (const ai of homes.keys()) {
    const own = casts.filter((x) => x.ais.includes(ai)).map((x) => x.q), on = own.find((q) => q.watches), does = own.find((q) => !q.watches);
    if (on && does) faults.push({ ...on.at, text: `"${ai.name}" looks on at "${on.what}" and does "${does.what}" itself: who checks is not one of those who make. Declare another participant for it.` });
    else if (on && !memories.get(ai)) ai.memory = "call";
  }
  // one that sees only what it was handed has no conversation from before either
  for (const ai of homes.keys()) {
    const own = casts.filter((x) => x.ais.includes(ai)).map((x) => x.q), only = own.find((q) => q.sees), other = own.find((q) => !q.sees), memory = memories.get(ai);
    if (!only) continue;
    const why = `"${only.what}" sees only what it is handed (sees: "only"), and a conversation that goes on holds what was before`;
    if (memory && memory !== "call") faults.push({ ...ai.at, text: `"${ai.name}": memory: "${memory}" does not go here: ${why}. Each call of it is a new conversation: leave memory out or say memory: "call".` });
    else if (!memory && other) faults.push({ ...ai.at, text: `"${ai.name}" does "${other.what}" too, which sees everything: ${why}. Say memory: "call", then every call of both is a new conversation, or let another participant do one of them.` });
    else ai.memory = "call";
  }
  if (s.stages && !faults.length) for (const q of s.squares) if (!q.stage) faults.push({ ...q.at, text: `"${doneBy(q) || "user"}: ${q.what}" stands in no stage: with stages every square is in one.` });
  // a parcel told outside and carried only inside belongs inside
  const carried = (sc: FlowScheme, p: FlowParcel) => sc.arrows.some((a) => a.parcel === p.name);
  for (const sc of inner) for (const p of all) if (carried(sc, p) && !sc.parcels.includes(p)) sc.parcels.push(p);
  s.parcels = s.parcels.filter((p) => p.name === s.input || carried(s, p) || !inner.some((sc) => carried(sc, p)));
  if (!faults.length) faults.push(...whole(s), ...wrongWatch(s));
  s.parcels.push(...flags);
  return done(true);
}

/** What does not fit together at those who look on, and at a square where the one who leads may choose. */
function wrongWatch(s: FlowScheme): FlowFault[] {
  const ends = (q: FlowSquare) => withThen(s.arrows).some((a) => a.from === q.id && a.to === "end");
  return [...(s.watchers ?? []).flatMap((w) => [w.watches!, ...w.shows].filter((p, i) => p !== s.input && (!i || !s.squares.some((q) => q.shows.includes(p))) && !makerOf(s, p))
    .map((p): FlowFault => ({ ...w.at, text: `"${w.who}: ${w.what}" ${p === w.watches ? "watches" : "is shown"} [${p}], but nobody gives it.` }))),
  ...s.squares.filter((q) => q.lead && ends(q)).map((q): FlowFault => ({ ...q.at, text: `"user: ${q.what}" ends the work: the last word is the user's own. Take lead away there.` }))];
}
/** What only the whole scheme shows. */
function whole(s: FlowScheme, around?: FlowScheme): FlowFault[] {
  const out: FlowFault[] = [], label = (q: FlowSquare) => `"${doneBy(q) || "user"}: ${q.what}"`;
  const near = [...s.parcels, ...(around?.parcels ?? [])], where = around ? `In "${s.block}": ` : "";
  if (!s.input) out.push({ line: 1, col: 1, text: "The block has no input: const input = block.input(\"name\"), then an arrow from block.start." });
  if (!s.squares.length) out.push({ line: 1, col: 1, text: `${where}The block has no squares: participant.does("what it does").` });
  if (out.length) return out;
  const wakes = withThen(s.arrows.filter((a) => !a.context)), live = reach(wakes, "start");
  for (const q of s.squares) {
    if (!live.has(q.id)) out.push({ ...q.at, text: `Nothing ever wakes ${label(q)}: no arrow that wakes leads to it from block.start.` });
    if (!s.arrows.some((a) => a.from === q.id)) out.push({ ...q.at, text: `${label(q)} gives nothing: it needs at least one arrow out${q.who ? "" : " (each one is a button)"}.` });
    // what it picks from is before it
    for (const a of s.arrows) if (a.from === q.id && !q.each) { const { of, review } = near.find((p) => p.name === a.parcel)?.content ?? {}; for (const x of [of, review]) if (x && x !== s.input && !q.shows.includes(x)) q.shows.push(x); }
    // those who judge together say first what each sees alone
    if (q.team && s.arrows.some((a) => a.from === q.id && near.find((p) => p.name === a.parcel)?.content.review)) q.blind = true;
  }
  for (const q of s.squares) if (q.sees) for (const p of near) if (p.content.folder && ([...q.shows, ...(q.showsAll ?? [])].includes(p.name) || withThen(s.arrows).some((a) => a.parcel === p.name && (a.to === q.id || a.from === q.id))))
    out.push({ ...q.at, text: `${label(q)} sees only what it is handed, and [${p.name}] is a folder that is read where it lies: its place would tell the rest. Hand over files instead.` });
  // an expert says something, it makes nothing
  for (const q of s.squares) if (q.expert) for (const p of new Set(s.arrows.flatMap((a) => (a.from === q.id ? [a.parcel] : [])))) {
    const c = near.find((x) => x.name === p)?.content ?? {}, holds = c.folder ? "a folder" : c.roles || c.files?.[0] ? "files" : c.pick ? "a choice" : "";
    if (holds) out.push({ ...q.at, text: `${label(q)} gives words alone, and [${p}] holds ${holds}. Let it say what it thinks in { text: true } or block.review(...), and a participant make the rest of it.` });
  }
  for (const q of s.squares) if (q.code?.join) out.push(...wrongJoin(s, q, q.code.join, near));
  for (const q of s.squares) if (q.code?.tool?.pass) out.push(...wrongTool(s, q, q.code.tool, near));
  for (const q of s.squares) if (q.gate || q.code?.gives) out.push(...wrongCheck(s, q, near));
  if (!live.has("end")) out.push({ line: 1, col: 1, text: `${where}The work never leaves the block: an arrow to ${around ? "one" : "block"}.end is needed.` });
  out.push(...markBack(s));
  // one parcel goes by all its arrows at once: with two buttons on them one would be lost
  for (const q of s.squares) if (!q.who) for (const p of s.parcels) {
    const named = s.arrows.filter((a) => a.from === q.id && a.parcel === p.name && a.button), second = named.find((a) => a.button !== named[0].button);
    if (second) out.push({ ...second.at, text: `[${p.name}] has two buttons at ${label(q)}, "${named[0].button}" and "${second.button}", but it goes by all its arrows at once. Two buttons need two parcels.` });
  }
  if (out.some((f) => !f.warn)) return out;
  out.push(...endedEarly(s, near, label), ...passedOver(s, near, label));
  if (out.some((f) => !f.warn)) return out;
  const up = new Map(s.squares.map((q) => [q.id, new Set(above(s, q.id))]));
  for (const q of s.squares) if (q.code?.join) out.push(...unlikeWork(s, q, up, !!around));
  if (out.some((f) => !f.warn)) return out;
  const once = atOnce(s), beside = (a: string, b: string) => a !== b && !up.get(a)!.has(b) && !up.get(b)!.has(a) && once(a, b);
  for (const a of withThen(s.arrows)) if (a.to === "end") {
    const cut = s.squares.filter((q) => beside(a.from, q.id));
    if (cut.length) out.push({ ...a.at, warn: true, text: `[${a.parcel}] ends the run while ${cut.map(label).join(", ")} may still be at work: that work is cut off. Lead both ways into one square first if it matters.` });
  }
  const summed = new Set(s.squares.flatMap((q) => (q.code?.join ? [q.id] : [])));
  for (const p of s.parcels) if (!s.arrows.every((a) => a.parcel !== p.name || summed.has(a.to))) { // (a join has the answers of all of them)
    const by = s.squares.filter((q) => s.arrows.some((a) => a.from === q.id && a.parcel === p.name)), pair = by.flatMap((x) => by.filter((y) => x.id < y.id && beside(x.id, y.id)).map((y) => [x, y]))[0];
    if (pair) out.push({ ...p.at, warn: true, text: `[${p.name}] is given by ${label(pair[0])} and ${label(pair[1])}, which may work at the same time: shows and last() give only the later one. Two parcels tell them apart.` });
  }
  for (const q of s.squares) if (q.wait && !s.arrows.some((a) => a.from === q.id && a.parcel === q.wait!.then)) out.push({ ...q.at, text: `${label(q)}: then is [${q.wait.then}], but no arrow carries it from there.` });
  for (const p of s.parcels) if (p.content.hidden) for (const q of s.squares) if (!q.who && (q.shows.includes(p.name) || s.arrows.some((a) => a.to === q.id && a.parcel === p.name))) out.push({ ...q.at, warn: true, text: `${label(q)} lays [${p.name}] before the user, which is hidden from them till the run ends: there they see it.` });
  for (const w of s.watchers ?? []) if (s.arrows.some((a) => a.parcel === w.watches && a.to === "end")) out.push({ ...w.at, warn: true, text: `${label(w)} looks at [${w.watches}], and that ends the run: the one it ends with is looked at by nobody.` });
  for (const q of s.squares) if (q.each) out.push(...whole(q.each.scheme, s));
  for (const x of s.stages ?? []) if (!s.squares.some((q) => stagesAround(s, q.stage).includes(x.name))) out.push({ ...x.at, text: `The stage "${x.name}" has no squares: those told after its line, or in its function, belong to it.` });
  // one that was written at the end of the file, under a stage that is not its own
  if (s.stages) for (const q of s.squares) {
    const ends = withThen(s.arrows).flatMap((a) => (a.from === q.id ? [a.to] : a.to === q.id ? [a.from] : [])).filter((id) => id !== q.id), at = new Set(ends.map((id) => s.squares.find((x) => x.id === id)?.stage));
    const other = [...at][0]; // (one that lies in the other is no other place)
    if (at.size === 1 && other && !stagesAround(s, other).includes(q.stage!) && !stagesAround(s, q.stage).includes(other)) out.push({ ...q.at, warn: true, text: `${label(q)} stands in the stage "${q.stage}", but all its arrows lead to "${[...at][0]}": it seems to belong there. Put it under block.stage("${[...at][0]}").` });
  }
  for (const p of s.parcels) if (!s.arrows.some((a) => a.parcel === p.name)) out.push({ ...p.at, warn: true, text: `No arrow carries [${p.name}].` });
  for (const a of s.ais) {
    const mine = placesOf(around ?? s, a), own = s.squares.filter((q) => mine.includes(q));
    if (!mine.length) out.push({ ...a.at, warn: true, text: `"${a.name}" has no square: it will not be started.` });
    // one that remembers nothing must have the task before it at each call
    if (a.memory === "call") for (const q of own) if (!q.sees && !q.shows.includes(s.input) && !s.arrows.some((x) => x.from === "start" && x.to === q.id && !s.arrows.some((y) => y.to === q.id && y.back)))
      out.push({ ...q.at, warn: true, text: `"${a.name}" remembers nothing of earlier calls, and ${label(q)} does not show the input [${s.input}]: shows: [...] is all it knows of the task.` });
    const painted = a.kind === "claude" && s.parcels.find((p) => p.content.kind === "image" && s.arrows.some((x) => x.parcel === p.name && own.some((q) => q.id === x.from && !q.team)));
    if (painted) out.push({ ...a.at, warn: true, text: `"${a.name}" is to give pictures, [${painted.name}]: Claude makes them by code only (SVG, a script). Painted ones are made by codex and gemini.` });
    for (const n of new Set(named(a.prompt))) if (!near.some((p) => p.name === n) && !s.squares.some((q) => q.each?.scheme.parcels.some((p) => p.name === n))) out.push({ ...a.at, warn: true, text: `The prompt of "${a.name}" names [${n}], there is no such parcel. Parcels: ${s.parcels.map((p) => `[${p.name}]`).join(", ")}.` });
  }
  return out;
}

/** The answers a square brings together have to speak of one and the same work; and inside of a "for each" that work is what comes out. */
function unlikeWork(s: FlowScheme, q: FlowSquare, up: Map<string, Set<string>>, inside: boolean): FlowFault[] {
  const work = checkedBy(s, q), out: FlowFault[] = [], by = [...new Set(wakersOf(s, q.id).map((a) => a.from))], label = (id: string) => { const x = s.squares.find((y) => y.id === id)!; return `"${doneBy(x) || "user"}: ${x.what}"`; };
  if (inside && !work.length && s.arrows.some((a) => a.from === q.id && (a.to === "end" || a.then === "end"))) out.push({ ...q.at, text: `"Focus: ${q.what}" leads to one.end: what comes out then is the work that was checked, but ${by.map(label).join(", ")} have no ` +
    "parcel in common. Lay the work before each of them, shows: [text], or lead to one.end from a square that gives the work itself." });
  for (const p of work) {
    const makers = s.squares.filter((x) => s.arrows.some((a) => a.from === x.id && a.parcel === p)).map((x) => x.id);
    // one that makes a new version of it while somebody may be at the one before
    const later = makers.find((m) => !by.includes(m) && up.get(q.id)!.has(m) && makers.some((x) => x !== m && up.get(m)!.has(x)) && by.some((k) => !up.get(k)?.has(m)));
    if (later) out.push({ ...q.at, text: `"Focus: ${q.what}": ${label(later)} gives a new [${p}] while ${by.filter((k) => !up.get(k)?.has(later)).map(label).join(", ")} may be looking at the one before: the answers would speak of different versions. Let what it gives go to everyone who checks.` });
  }
  return out;
}

/** What a square with a tool can never give. */
function wrongTool(s: FlowScheme, q: FlowSquare, t: FlowTool, near: FlowParcel[]): FlowFault[] {
  const ways = [...new Set([t.fault!, t.pass!, ...(t.look ? [t.look] : [])])], say = (text: string): FlowFault => ({ ...q.at, text: `"Focus: ${q.what}": ${text}` });
  return [...ways.flatMap((p) => {
    const c = near.find((x) => x.name === p)?.content ?? {};
    return [...(s.arrows.some((a) => a.from === q.id && a.parcel === p) ? [] : [say(`no arrow carries [${p}] from it.`)]),
      ...(c.pick || c.folder || c.roles ? [say(`[${p}] ${c.pick ? "picks something" : c.folder ? "is a folder" : "has files by their roles"}: which, only your code can say. Take exit: (call, report) => ({ parcel, text, files }) instead of fault and pass.`)] : [])];
  }), ...s.arrows.filter((a) => a.from === q.id && !ways.includes(a.parcel)).map((a) => say(`it gives ${ways.map((p) => `[${p}]`).join(" or ")} and nothing else, not [${a.parcel}].`))];
}

/** What does not fit together at a program that only says what it found, or at a gate. */
function wrongCheck(s: FlowScheme, q: FlowSquare, near: FlowParcel[]): FlowFault[] {
  const ways = q.gate ? [q.gate.back, q.gate.on] : [q.code!.gives!], outs = s.arrows.filter((a) => a.from === q.id), of = (p: string) => near.find((x) => x.name === p)?.content.review, say = (text: string, warn?: true): FlowFault => ({ ...q.at, text: `"Focus: ${q.what}": ${text}`, ...(warn ? { warn } : {}) });
  const wrong = [...ways.filter((p) => !outs.some((a) => a.parcel === p)).map((p) => say(`no arrow carries [${p}] from it.`)), ...outs.filter((a) => !ways.includes(a.parcel)).map((a) => say(`it gives ${ways.map((p) => `[${p}]`).join(" or ")} and nothing else, not [${a.parcel}].`))];
  if (q.gate && q.gate.back === q.gate.on) wrong.push(say(`back and on are the same parcel [${q.gate.on}]: they are its two ways out.`));
  if (q.gate && of(q.gate.back) !== of(q.gate.on)) wrong.push(say(`[${q.gate.back}] and [${q.gate.on}] speak of different works: both are what this check says of one.`));
  const form = (p: string) => { const { review: _, ...c } = near.find((x) => x.name === p)?.content ?? {}; return JSON.stringify(c); };
  if (q.gate && form(q.gate.back) !== form(q.gate.on)) wrong.push(say(`[${q.gate.back}] and [${q.gate.on}] hold different things: which of them goes is known only when all is ready, so both are told alike (files, kind).`));
  // (what only brings it along is enough where the square is woken by somebody else as well)
  if (q.gate) for (const p of ways) if (!wrong.length && outs.filter((a) => a.parcel === p).every((a) => a.context && !s.arrows.some((x) => x.to === a.to && !x.context && x.from !== q.id))) wrong.push(say(`[${p}] wakes nobody: all its arrows have context: true. The work would stop there.`));
  if (wrong.length || q.gate) return wrong;
  const work = of(ways[0]), makes = (x: FlowSquare) => s.arrows.some((a) => a.from === x.id && a.parcel === work), reads = outs.filter((a) => !a.context).flatMap((a) => s.squares.find((x) => x.id === a.to) ?? []), ais = reads.filter((x) => x.who && x.who !== CODE), join = reads.find((x) => x.code?.join);
  if (join?.code!.join!.reject) return [say(`[${ways[0]}] is all it ever gives, whatever it found: as a vote at "Focus: ${join.what}" it says the same every time. Lead it to an AI that decides, or let a gate vote.`, true)];
  // (also one it is only put before: a square of code may stand between and decide whether the judges are called at all)
  if (ais.some((x) => !makes(x)) || join || s.squares.some((x) => x.who && x.who !== CODE && !makes(x) && x.shows.includes(ways[0]))) return [];
  return [say(ais.length ? `[${ways[0]}] goes straight to the one who makes [${work}], every time and whatever was found: nobody decides what of it is to be mended. Lead it to an AI that judges; what is broken beyond doubt a gate sends back.`
    : `nobody judges what it says. A program only tells what it found: lead [${ways[0]}] to an AI that looks at the work and decides what of it is to be mended.`, true)];
}
/** One parcel that ends the work and wakes somebody at the same moment: that one never begins, nor who stands behind it. Where nobody among them judges, or the scheme has no remarks, it is only warned of. */
function endedEarly(s: FlowScheme, near: FlowParcel[], label: (q: FlowSquare) => string): FlowFault[] {
  const all = withThen(s.arrows).filter((a) => !a.context), down = all.filter((a) => !a.back), named = (l: string[]) => l.map((id) => label(s.squares.find((q) => q.id === id)!)).join(", "), strict = near.some((p) => p.content.review);
  return all.flatMap((a): FlowFault[] => {
    const lost = a.to !== "end" ? [] : [...new Set(all.filter((b) => b.from === a.from && b.parcel === a.parcel && b.to !== "end" && !b.back).map((b) => b.to))];
    const judges = s.squares.filter((q) => (lost.includes(q.id) || lost.some((id) => reach(down, id).has(q.id))) && judgesWork(s, q)).map((q) => q.id), behind = judges.filter((id) => !lost.includes(id));
    return lost.length ? [{ ...a.at, ...(judges.length && strict ? {} : { warn: true as const }), text: `[${a.parcel}] ends the work and goes to ${named(lost)} at the same moment: the end is at once, nobody there would begin${behind.length ? `, nor ${named(behind)} behind them, who would have to look at the work` : ""}. Lead it to them alone, and from them to the end.` }] : [];
  });
}
/** A full valve leads to everybody who has to look at the work. Schemes without remarks (block.review) are only warned. */
function passedOver(s: FlowScheme, near: FlowParcel[], label: (q: FlowSquare) => string): FlowFault[] {
  const at = (id: string) => s.squares.find((q) => q.id === id)!, review = (p: string) => !!near.find((x) => x.name === p)?.content.review, judges = (q: FlowSquare) => !!q.gate || s.arrows.some((a) => a.from === q.id && review(a.parcel));
  return s.arrows.flatMap((a): FlowFault[] => {
    if (a.rounds === undefined) return [];
    const past = leapt(s, a).map(at), old = !review(a.parcel) && !judges(at(a.from)) && !past.some(judges);
    return past.length ? [{ ...a.at, ...(old ? { warn: true as const } : {}), text: `When [${a.parcel}] comes for the last time (rounds: ${a.rounds}), then leads past ${past.map(label).join(" and ")}, who would have to look at the work: it would go on unseen. ` +
      `Let then lead to ${past.length > 1 ? "them, then: [first, second]" : "that square"}${a.thenAlso?.length || past.length > 1 ? "" : ", or to both: then: [first, second]"}.` }] : [];
  });
}

/** What does not fit together at a square that sums up the answers of others. */
function wrongJoin(s: FlowScheme, q: FlowSquare, j: FlowJoin, near: FlowParcel[]): FlowFault[] {
  const out: FlowFault[] = [], say = (text: string, warn?: true) => out.push({ ...q.at, text: `"Focus: ${q.what}": ${text}`, ...(warn ? { warn } : {}) });
  const holds = (p: string): FlowContent => near.find((x) => x.name === p)?.content ?? {}, { pick, of } = holds(j.some), ways = wakersOf(s, q.id), who = (id: string) => { const x = s.squares.find((y) => y.id === id); return x ? `"${doneBy(x) || "user"}: ${x.what}"` : `the ${id}`; };
  if (j.some === j.none) say(`some and none are the same parcel [${j.some}]: they are its two ways out.`);
  for (const p of new Set([j.some, j.none])) {
    if (!s.arrows.some((a) => a.from === q.id && a.parcel === p)) say(`no arrow carries [${p}] from it.`);
    if (holds(p).files || holds(p).folder || (holds(p).pick && (p === j.none || j.reject))) say(`[${p}] is made of what the others say: it holds a text or nothing, no files${j.reject ? " and no marks" : p === j.none ? " and no marks" : " of its own"}.`);
  }
  for (const a of s.arrows) if (a.from === q.id && ![j.some, j.none].includes(a.parcel)) say(`it gives [${j.some}] or [${j.none}] and nothing else, not [${a.parcel}].`);
  if (out.length) return out;
  if (!j.reject && !pick) { say(`[${j.some}] holds no marks (revise, or pick and of), so say which parcels of the checkers refuse and which say that all is well: reject: [bad], pass: [ok].`); return out; }
  for (const a of ways) {
    const c = holds(a.parcel);
    if (j.reject) { if (!j.reject.includes(a.parcel) && !j.pass!.includes(a.parcel)) say(`[${a.parcel}] of ${who(a.from)} stands neither in reject nor in pass: it is not known what it says. What is only brought along comes with context: true.`); }
    else if (!c.pick || c.of !== of) say(`[${a.parcel}] of ${who(a.from)} marks nothing of [${of}]: here every checker marks what is to be made again, { pick: [0, 5], of: ... }. For parcels of words say reject: [bad], pass: [ok].`);
    else if (c.pick[0] > 0) say(`${who(a.from)} has to mark something of [${of}] each time: with pick: [0, ${c.pick[1]}] it can say that all is well.`, true);
  }
  const { revise } = holds(j.some), by = new Set(ways.map((a) => a.from)).size, most = pick && !revise ? Math.min(near.find((x) => x.name === of)?.content.files?.[1] ?? MANY, by * Math.max(...ways.map((a) => holds(a.parcel).pick?.[1] ?? 0))) : 0;
  if (pick && most > pick[1]) say(`they may mark ${most} of [${of}] in all, [${j.some}] takes ${pick[1]}: then the call would stand. What is to be made again is { revise: ... }, it takes any number.`, true);
  for (const p of [...(j.reject ?? []), ...(j.pass ?? [])]) {
    if (j.reject!.includes(p) && j.pass!.includes(p)) say(`[${p}] stands in reject and in pass.`);
    if (!ways.some((a) => a.parcel === p)) say(`no arrow that wakes it brings [${p}].`);
  }
  for (const [to, by] of [[j.some, j.reject], [j.none, j.pass]] as const) {
    const lost = holds(to).text ? undefined : ways.find((a) => holds(a.parcel).text && (!by || by.includes(a.parcel)));
    if (lost) say(`${who(lost.from)} writes words in [${lost.parcel}], and [${to}] holds none: they are lost there. { text: true } keeps them.`, true);
  }
  return out;
}

/** An error the file itself threw, or its text that is no code. */
export function faultOf(e: unknown, source: string, inRun = false): FlowFault {
  const err = e instanceof Error ? e : new Error(String(e)), stack = err.stack ?? "";
  let text = err.message.split("\n").map((l) => l.trim()).filter(Boolean)[0] ?? "error", at = placeOf(stack);
  if (/import statement|Unexpected token 'export'/.test(text)) text += ". The file has one `export default` and no imports; Node's fs and path come with require(...).";
  if (!at && err.name !== "TypeError") { const m = /\[(?:[^\]:]*:)?(\d+):(\d+)\]/.exec(stack); if (m) at = { line: Number(m[1]), col: Number(m[2]) }; }
  if (!inRun && /is not a function|Cannot read prop/.test(text)) text += ". flow: block, expert, folder. An expert: does. block: start, end, input, parcel, review, ai, team, person, code, join, each, all, stage, result, arrow. A stage: ai, stage. A participant: does, an AI also watches. A square: onCall, onGive.";
  const line = at && source.split("\n")[at.line - 1]?.trim();
  return { ...at, text: `${err.name === "Error" ? "" : `${err.name}: `}${text}${line ? ` In: ${line.slice(0, 100)}` : ""}` };
}
/** By their place, each once. */
function tidy(list: FlowFault[]): FlowFault[] {
  const seen = new Set<string>();
  return list.filter((f) => { const k = `${f.line}:${f.text}`; return !seen.has(k) && !!seen.add(k); }).sort((a, b) => (a.warn ? 1 : 0) - (b.warn ? 1 : 0) || (a.line ?? 0) - (b.line ?? 0));
}

/** The call as the scheme's code sees it: last and all give what is in the block at the moment of the call. */
export const callView = (call: FlowCall, came: FlowGiven[], givens: FlowGiven[], before: FlowGiven[] = []): CallView => {
  const of = (p: unknown) => givens.filter((g) => g.parcel === (p instanceof ParcelRef ? p.name : p));
  return { id: call.id, n: call.n, came, last: (p) => of(p).at(-1), all: of, before: (p) => before.filter((g) => g.parcel === (p instanceof ParcelRef ? p.name : p)).at(-1) };
};
