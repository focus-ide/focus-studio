// Shapes of a workflow shared by the main process, the scheme's own process and the window (types only).
import type { AiPick, MemberInfo, MemberKind } from "./tabTypes";

/** What a file of a parcel is, by its extension. */
export type FlowKind = "image" | "model" | "video" | "audio" | "code" | "any";
/** Where in the scheme's file something is said (1-based). */
export interface FlowAt { line: number; col: number }

/** What a parcel holds. files, pick: the least and the most; of: the parcel whose files are picked from. series: each file is a thing of its
 *  own, known by its name without the extension; review: it speaks of the parcel of this name, in remarks (FlowRemark); folder: a folder that is read where it lies; hidden: the user does not see it before the run ends; revise: what is picked is to be made again, the rest of the series stands. */
export interface FlowContent { text?: true; files?: [number, number]; kind?: FlowKind; pick?: [number, number]; of?: string; series?: true; revise?: true; roles?: FlowRole[]; folder?: true; hidden?: true; review?: string }
/** Files of different sorts in one parcel, each sort by its name. ext, name: how a file of it is known. */
export interface FlowRole { role: string; kind?: FlowKind; ext?: string; name?: string; count: [number, number] }
/** A parcel lives inside the block under its name. */
export interface FlowParcel { name: string; content: FlowContent; at: FlowAt }
/** An AI lives in the block it is declared in and works there and in all that lies inside of it: in the outer one, in a stage (home: its name), or in the
 *  scheme inside of a "for each", where each thing has one of its own. It remembers all its calls there, or, with memory "call", nothing from
 *  one call to the next, with "item" nothing from one thing of a "for each" to the next. copies: so many of it work side by side there. tier: how strong a model it needs, each program has its own for that. allow: what it does without a question once
 *  the user agreed. bare: it needs none of the user's own MCP servers. */
export interface FlowAi {
  name: string; kind: MemberKind; prompt: string; model?: string; effort?: string; tier?: "fast" | "balanced" | "strong"; memory?: "call" | "item"; copies?: number; allow?: string[]; bare?: true; home?: string; at: FlowAt;
}
/** One thing a participant does: a call of it. who: an AI's name, "" = the person. shows: parcels put before it as they are at the
 *  call. asks, checks: the scheme's own code runs before the call and on what was given.
 *  showsAll: parcels put before it with everything given under their names; wait: the user did not answer for so long, then this parcel goes.
 *  stage: the part of the work it belongs to, the innermost one; of a square inside of a "for each" that of the whole.
 *  team: it is done by several AIs that talk it over in the square's chat, who among them gives the parcel; says: so many messages of AIs a call may have there; enough: so many of them do when the others are at their limits for long.
 *  gate: a check whose findings are facts (it does not build, a test fails): with one of them open the work goes back to its author, else on; Focus says which, not the program.
 *  blind: the first word of each of the team is seen by the others only when all have said theirs.
 *  sees: "only" - its AIs are handed what came and what is in shows, and what the user says to this very square; of the rest of the run they are told nothing (main/flow/apart.ts).
 *  tells: of the user's square, the one who leads is woken when it opens, not only told for the record.
 *  main: of the user's square, the parcel it is about: shown first and large; without it the window finds it itself (window/flow/flowOutcome.ts).
 *  expert: it is done by this expert (who: "expert"): it is handed what came and what is in shows, thinks it over and gives one parcel of words.
 *  advice: whom its AIs may ask on the way; must: without the answer to a question put in this very call nothing is taken.
 *  lead: of the user's square, the one who leads gives its opinion as it opens; when the user does not touch the square for so long (ms) after that, the opinion goes in their place.
 *  watches: of one who only looks on (FlowScheme, watchers): every giving of this parcel calls it, gives: its remarks, its only parcel. */
export interface FlowSquare { lead?: { ms: number }; watches?: string; gives?: string; id: string; who: string; what: string; shows: string[]; stage?: string; main?: string; team?: string[]; says?: number; enough?: number; tells?: true; asks?: true; checks?: true; code?: FlowCode; each?: FlowEach; showsAll?: string[]; wait?: { ms: number; then: string }; gate?: { back: string; on: string }; blind?: true; sees?: "only"; /** What its AIs are handed with every call, by name (microskills.ts). */ microskills?: string[]; expert?: string; /** ... in so many minutes at most. */ minutes?: number; advice?: { expert: string; must?: true }[]; at: FlowAt }
/** A square that does its own small scheme for each thing (who: "each"): of - the parcel whose files, or lines of text, are the things; item - what
 *  the inner scheme calls one of them, its input; atOnce: so many side by side; all: the parcel with what came out of every one, in order. */
export interface FlowEach { of: string; item: string; atOnce: number; all: string; scheme: FlowScheme }
/** One thing of a "for each" call: its name, what it is, the course of its own scheme (none: its turn has not come), the copies of the AIs
 *  that work on it. */
export interface FlowSub { key: string; text: string; files: FlowFile[]; run?: FlowRun; by?: Record<string, string> }
/** What came out of one thing. */
/** note: what was said beside the work as it was let go: with "Ok", or by the last refusal; it is no part of the work. */
export interface FlowPart { key: string; text: string; files: FlowFile[]; note?: string }
/** A square without an AI (who: "code"): the scheme's own code works out what it gives; with argv Focus runs that program first, the user
 *  has agreed to it. in: where it runs; timeout: seconds. join: no code, it brings the answers of several checkers together. tool: one of Focus's precise tools. */
export interface FlowCode { gives?: string; argv?: string[]; in?: "project" | "tab" | "call"; timeout?: number; join?: FlowJoin; tool?: FlowTool }
/** files: "{files:Parcel}", "{file:Parcel}", "{folder}/a.json", each with "role=" before it if need be; set: its settings. pass: by its answer Focus gives a parcel itself - fault when
 *  something has to be mended, look when somebody has to look or not all could be checked (none: pass), else pass; without pass the scheme's code says what is given. */
export interface FlowTool { name: string; files: string[]; set?: Record<string, unknown>; fault?: string; look?: string; pass?: string }
/** some: goes on when anybody marked something, or gave a parcel of reject; none: when nobody did. Without reject and pass every answer is a choice of
 *  things of one series. */
export interface FlowJoin { some: string; none: string; reject?: string[]; pass?: string[] }
/** Carries one parcel. from: a square's id or "start"; to: a square's id or "end".
 *  rounds: the valve - the parcel that is the rounds-th to come goes to `then` instead. context: it comes along, it wakes nobody.
 *  thenAlso: to these too, so that nobody who has to look at the work is left out.
 *  back: it leads up, backThen: its way to `then` does (both found by the build). button: the person's button for it. */
export interface FlowArrow {
  id: string; from: string; to: string; parcel: string; rounds?: number; then?: string; thenAlso?: string[]; button?: string; context?: true; back?: true; backThen?: true; at: FlowAt;
}
/** watchers: those who look at the work beside its way. No arrow leads to them or from them: they hold nobody and send nothing back, what they find stands beside the step for the user.
 *  stages: the parts of the work in their order; in: the one it lies in. The work goes along the arrows; a stage is where its squares are drawn and its AIs live.
 *  Every square is in one of them, or there are none.
 *  result: which parcels the Workflow frame shows at the end; without it, it finds them itself (window/flow/flowOutcome.ts). */
export interface FlowScheme { block: string; input: string; parcels: FlowParcel[]; ais: FlowAi[]; squares: FlowSquare[]; watchers?: FlowSquare[]; arrows: FlowArrow[]; stages?: { name: string; in?: string; at: FlowAt }[]; result?: { main: string; also?: string[] } }

/** What is wrong in a scheme's file, or worth a look (warn). */
export interface FlowFault extends Partial<FlowAt> { text: string; warn?: true }
/** A build of a scheme's file. */
export interface FlowBuild { scheme?: FlowScheme; faults: FlowFault[] }

/** print: of its content, as it was given. board: of what was taken off the board for a reference in the words, its items (#i7). sec, frames, sound: of a clip the user put beside their words, what the window made of it: its length, a folder of so many frames, its sound as WAV. */
export interface FlowFile { name: string; path: string; kind: FlowKind; size: number; print?: string; role?: string; board?: string; sec?: number; frames?: { path: string; n: number }; sound?: { path: string } }
/** A file the user puts beside their words; frames, sound: files made of a clip. */
export interface FlowPut { path: string; sec?: number; frames?: string[]; sound?: string }
/** A parcel that was given. from: the square, "start" for the input; no: its number in the run; round: which one of this name from there; fresh: of a series that
 *  was given again, which files are new (from 1); parts: of a "for each", thing by thing; along: what was put beside the words (by the user, or by checkers whose answers
 *  are summed up), it is not what the parcel holds; of: the number of the very parcel it chooses from, when nothing was chosen too, or of the version of the work it speaks of.
 *  term: of a square of the user, it went on by itself when the time for their answer was over; by: the AI that gave it in their place; quote: the user's own words it had for that; word: the number the user's words have in the run; basis: up to which
 *  of these numbers its giver knew them; points: what is said in it of the work; checked: what a program has really looked at, missed: some of what it had to look at it could not, and why. */
export interface FlowGiven { no: number; parcel: string; from: string; call?: number; text: string; files: FlowFile[]; round: number; at: number; fresh?: number[]; parts?: FlowPart[]; along?: FlowFile[]; of?: number;
  term?: true; by?: string; quote?: string; word?: number; basis?: number; points?: FlowRemark[]; checked?: FlowChecked[]; missed?: true | string; ord?: number;
  /** Its square had to ask these experts, and there was no answer to be had: why. */
  unadvised?: { expert: string; why: string }[];
  /** Those of a team who did not take part: they were at their limits, or said nothing. */
  absent?: string[] }
/** A question put to an expert in a call. no: its number among the tab's consultations, 0: it was not even taken; expert: as the scheme names it; by: the seat of the AI that asked, none - the step is the expert's own.
 *  asked: no answer yet; answered: it is there, the one who asked has not read it; heard: it has; none: there is none, why. */
export interface FlowAsked { no: number; expert: string; by?: string; at: number; state: "asked" | "answered" | "heard" | "none"; why?: string }
/** An expert of a scheme as it is on this computer now. id: who it is - another one than the scheme names when the user put that in its place (instead: the name the scheme's own has); state: there is none by this name, the user has switched it off,
 *  it can never come here (out, why: none of its programs is on this computer, or its card is broken); missing: why one of its team cannot think now - the others go on without it; carried: the scheme has its card with it, the user may take it over. */
export interface FlowExpert { id: string; name: string; about: string; seats: { kind: MemberKind; name: string; missing?: string }[]; state: "ok" | "none" | "off" | "out"; why?: string; carried?: true; instead?: string }
/** The card a scheme brought along, for the user to read before they take it over. skills: its microskills, whole; kept: the user has one of this name, that one stays; more: the files that come with its text. print: of all its files as they are read here. */
export interface FlowCarried { id: string; name: string; about: string; words: string; members: { kind: MemberKind; model?: string; effort?: string }[]; skills: { id: string; text: string; kept?: true; more?: string[] }[]; print: string }
/** What came to a square: the parcel, by which arrow; over: the valve's count, when it came past a full valve. */
export interface FlowCame { given: number; arrow: string; over?: number }

/** A call of a square. old: those of shows that were given before the work above them changed; stale: the last givings of a name, then, that newer work should have replaced and did not get as far. waiting: its participant is busy with another one; open: it was asked; done: its parcel was given.
 *  trouble: why it stands - it said it cannot (cannot), ended its turn with nothing (silent), its account is at a limit (limit), its
 *  program or the scheme's own code failed (failed), the run has made as many calls as it may (most). place: everything is there for it but a place of this sort
 *  (main/flow/slots.ts), it asks for one since then. */
export interface FlowCall {
  id: number; square: string; n: number; came: FlowCame[]; shows: number[]; old?: number[]; stale?: number[]; state: "waiting" | "open" | "done"; at: number;
  /** Up to which of the user's words each of its participants took them into account. */
  basis?: Record<string, number>;
  /** Of the user's square with a time for the answer. from: it is counted from here (the computer slept, or they took back what they had begun to answer); held: they have begun to answer, it stands meanwhile; no: what was to go on by itself was not taken, for this reason, so it waits for the user alone. */
  term?: { from?: number; no?: string; held?: true };
  /** Of the user's square where the one who leads may choose in their place (lead): what it would give. */
  opinion?: { parcel: string; text: string; picked?: number[]; by: string; kind: MemberKind; at: number };
  /** It was called off: the user went back to an earlier part of the work. Nothing was given in it. */
  off?: true;
  /** What an AI was told in it beside the parcels, by the scheme's code and by the one who leads. */
  told?: { note?: string; refs?: { path: string }[] };
  askedAt?: number; doneAt?: number; gave?: number; trouble?: { k: "cannot" | "silent" | "limit" | "failed" | "most"; text: string; at: number; /** Of a team: with whom. */ who?: string };
  place?: { kind: FlowWait; since: number; free?: number };
  /** A tool of it waits until others are done; free: because so little memory is left. */
  queue?: { free?: number };
  /** Which copy of its participant does it. */
  by?: string;
  /** What its AIs, or the step of an expert itself, asked the experts. */
  advice?: FlowAsked[];
  /** Those of its team it goes on without: so the one who leads decided. */
  without?: string[];
  /** Of a square that sees only what it was handed, until the call is over: the name of its folder apart; which files of the run lie there, and as what. */
  apart?: { name: string; files: { path: string; as: string }[] };
  /** Of a "for each" square: its things. */
  subs?: FlowSub[];
}
/** A message in a square's chat. from: an AI's name, "" - the user; call: during which one, none - between them; agrees: with what is to be given; word: the number of the user's
 *  words in the run; sealed: the others of the team do not see it yet. */
export interface FlowSay { n: number; from: string; text: string; at: number; call?: number; agrees?: true; upTo?: number; files?: FlowFile[]; word?: number; sealed?: true }
/** The chat of a square, one for the whole run. heard: up to which message each of its AIs knows it. */
export interface FlowChat { says: FlowSay[]; heard: Record<string, number> }

/** cut: Focus was closed while it went on; it can be gone on with. most: so many calls of its AIs at most. stale: at its end, the last givings of a name that newer work should have replaced. */
/** The user went back to an earlier part of the work: from there on everything is made once more. to: a stage by its name, or a square; squares: all that is made anew; upto: the last parcel there was then;
 *  word: the number of what they said with it; must: the remarks they want mended, words: what they had said before that holds; forget: what was given, said and found in these squares is gone for everybody at work. */
/** msg: the message of the chat by which the one who leads went back. */
export interface FlowBack { at: number; to: string; squares: string[]; upto: number; word?: number; msg?: number; must: number[]; words: number[]; forget?: true }
/** How long there was work, in ms: in all, in each stage by its name, at each step by its id; go: at the present call of a step, or its last (its number, how long). The
 *  user's time to answer is not in it, nor the time Focus is closed. */
export interface FlowTime { all: number; stages: Record<string, number>; steps: Record<string, number>; go: Record<string, [call: number, ms: number]> }
export interface FlowRun {
  /** With that of the unfinished run it took the place of. */
  time?: FlowTime;
  /** why: why it was stopped, or why one that was interrupted did not go on by itself. */
  no: number; state: "running" | "done" | "stopped" | "cut"; at: number; endAt?: number; why?: string; most?: number; stale?: number[];
  /** Of one thing of a "for each": the number its calls begin with, and how far the next one is from it (the numbers between are those of the other
   *  things); what of the scheme around it its squares show. */
  first?: number; step?: number; above?: FlowGiven[];
  givens: FlowGiven[]; calls: FlowCall[];
  /** How many parcels came to each valve since its round began. */
  counts: Record<string, number>;
  /** What came to a square and waits for its next call. */
  boxes: Record<string, FlowCame[]>;
  /** The chats of the squares, by their ids. */
  chats?: Record<string, FlowChat>;
  /** What was said to the whole run, or of one thing of it, outside of the parcels and the chats. */
  notes?: FlowNote[];
  /** When the user went back in it, and where to. */
  backs?: FlowBack[];
  /** What they wanted forgotten as they went back: nobody at work knows of it, its files stay. word: the highest number of their words there was. */
  gone?: { givens: FlowGiven[]; calls: FlowCall[]; notes: FlowNote[]; word?: number };
  /** They do not know in which part the fault lies: the one who leads is to find it and goes back there. word: what they said. */
  seeks?: { at: number; word: number };
  /** The experts the user put in the place of those the scheme names, as the run began. */
  swaps?: Record<string, string>;
  /** What was taken and said in it is counted, so that its order is known whatever the clock says: up to here. */
  ord?: number;
}

// ---- the case of a run (main/flow/case.ts): the user's words, the versions of the work, the remarks on it ----

/** What becomes of a remark. disputed: the author does not agree; allowed: the user lets it be; nofault: it is none. */
export type FlowFate = "open" | "disputed" | "fixed" | "allowed" | "nofault";
/** Words to the whole run while it goes on. by: "" - the user, else the AI that leads it; quote: the user's own words it passes on; item: of one thing of a "for each" alone;
 *  thing: whose case it belongs to, when that is known (case.ts); stage: said to one part of the work as they went back to it; on: what the user decides of remarks with them, version: of the work they had before them, why: their own reason, when it was asked for apart. */
export interface FlowNote { word?: number; by: string; text: string; at: number; ord?: number; quote?: string; files?: FlowFile[]; item?: string; thing?: string; stage?: string; on?: { id: number; state: "allowed" | "open"; version?: number; why?: string }[] }
/** One remark in a parcel. Without id it is a new one (it gets a number when the parcel is taken); with it, what its giver says of that one: state, why, word - the number of the
 *  user's words that allow it. item: of a series, which thing. Of a program: check - which of its checks; key - a name of the place that stays from version to version; value, limit, unit:
 *  the number and what it was held against; worse: which way it gets worse; count: so many such things at that place; cause: of a thing without a number, the first line of the error.
 *  hard: a gate found it: it is a fact, no AI closes it. */
export interface FlowRemark { id?: number; what?: string; where?: string; item?: string; files?: FlowFile[]; state?: FlowFate; why?: string; word?: number; check?: string; key?: string; value?: number; limit?: number; unit?: string; worse?: "more" | "less"; count?: number; cause?: string; hard?: true }
/** A check that was really done, of one thing or of all, of one place (key) or of every one; EVERY: all that the program has. */
export interface FlowChecked { check: string; item?: string; key?: string }
/** What a program measured of a remark in a version of the work. */
export interface FlowMeasure { value?: number; count?: number; cause?: string }
/** What was said of a remark, with what was measured in the version it was said of. look: when that lay there, for the same version may be given again; late: it changes nothing - a newer version
 *  lay there already, another one who looks at the same work left it open, or it is a fact and not for an AI to close. */
export interface FlowStep extends FlowMeasure { state: FlowFate; kind: "program" | "judge" | "author" | "user"; who: string; from: string; at: number; version: number; look?: number; why?: string; word?: number; late?: true }
/** A remark with all that became of it. thing: whose case, "" - the run's own; work: the parcel it speaks of; from, by: the square that made it, and who that is; version: the newest one it was
 *  looked at in; claim: the author says it is mended, nobody has looked yet; seen: what was measured, version by version; kept: what was let be, and up to what - it holds again when the
 *  same comes back; quiet: who made it, looked at the work once more and did not name it. */
export interface FlowPoint extends Omit<FlowRemark, "id" | "what" | "state" | "why" | "word"> {
  id: number; thing: string; work: string; what: string; from: string; by: string; state: FlowFate; version: number; claim?: string; steps: FlowStep[]; seen: (FlowMeasure & { version: number; at: number })[];
  kept?: FlowMeasure & { state: "allowed" | "nofault"; why?: string; word?: number }; quiet?: number[];
}

/** The case of a run as the window shows it (main/flow/caseView.ts); the words and files themselves lie in the run.
 *  A remark: item, thing: of which thing; by: who found it, of a program CODE; old: there is a newer version than the one it was looked at in; why: what its author says against it; let: by which words of the user it is let be,
 *  by: who passed them on or took them so, with their note; word: what the judges said of it last, version: of an older one than it was looked at in since; said: a number of its kind that the user named, with their words. */
export interface FlowCasePoint { id: number; what: string; where?: string; item?: string; thing?: string; work: string; by: string; state: FlowFate; version: number; value?: number; limit?: number; unit?: string; count?: number; hard?: true; old?: true; claim?: string; why?: string; let?: { text: string; by?: string; note?: string }; word?: { who: string; why: string; version?: number }; said?: { value: number; text: string } }
/** Something the user said: to the whole run, to a square (square), of one thing (item); given: with that parcel. */
export interface FlowCaseWord { no: number; at: number; text: string; by?: string; note?: string; square?: string; item?: string; files?: FlowFile[] }
/** One entry of the history. who: names of AIs, CODE, none - the user; given: the number of the parcel, in the run of a thing (part) or in the whole one; version: of the work it is; same: the very files of the one before.
 *  points: the remarks it speaks of, as they were said then, again: a check had found it before, was: what it measured then; claim: its author says so, held: what was said is an opinion, the remark stayed this; quote: the user's words it goes by.
 *  mended: those a check did not find any more. verdict, of a program that checks: clean - it looked at all and found nothing, part - it did not look at all of it, none - at nothing. let: the user's word on remarks. */
export interface FlowEvent { key: string; kind: "task" | "word" | "work" | "review" | "gave" | "let"; at: number; who: string[]; square?: string; part?: { call: number; key: string }; given?: number; version?: number; same?: true; term?: true; word?: FlowCaseWord;
  points?: { id: number; what: string; state: FlowFate; why?: string; value?: number; unit?: string; again?: true; was?: number; claim?: true; held?: FlowFate; quote?: string }[]; mended?: string[]; verdict?: "clean" | "part" | "none" }
/** open: the remarks that are open or let be; yours: which of them belong to a call of the user; words: the last ones; work: the one the scheme calls its main, else the newest, behind: it was made before the user said the last of
 *  them, stale: what it is made of is newer; events: the history, only while the window shows it. */
export interface FlowCase { points: FlowCasePoint[]; yours: Record<number, number[]>; words: FlowCaseWord[]; work?: { given: number; version: number; behind?: true; stale?: true }; events?: FlowEvent[] }
/** The user's decision on a remark: of which run, and how it stood before their eyes when they took it. The answer: why not, or how it stands by now when that is something else - then nothing is decided. */
export interface FlowLet { run: number; point: number; state: FlowFate; version: number; value?: number; count?: number; allow: boolean; why: string }
export interface FlowLetAnswer { why?: string; now?: Pick<FlowCasePoint, "state" | "version" | "value" | "count" | "unit"> }
/** The user goes back to an earlier part of the work. must, words: what they ticked; forget: with all that came after it forgotten; seek: they do not know where the fault lies, the one who leads finds it. */
export interface FlowReturn { run: number; to: string; text: string; files: FlowPut[]; must: number[]; words: number[]; forget?: boolean; seek?: boolean }
/** What became of words said to a run: their number there, or why they are not in it. */
export interface FlowTold { no: number; word?: number; why?: string }

/** A run as its tab above the scheme shows it. copy: the number its AIs have after their names; title: what it is about, in a few words; made: the files of its newest model or picture; doing: the stage or the
 *  square it is at; wakes: it was at work when Focus closed and is about to go on by itself; stands: something in it does not go on; place: nothing in it is at work, it waits for a place of this sort; waits: the calls that wait for the user; workers: the AIs it started, by their ids. */
export interface FlowCopy { no: number; copy: number; title: string; time?: number; state: FlowRun["state"]; doing: string; wakes?: true; stands?: true; place?: FlowWait; waits: { call: number; what: string; square?: string; since: number }[]; workers: string[]; made?: FlowFile[] }

/** What of there are only so many at work at once in a tab: the AIs of each program, and the programs the scheme's own squares run. */
export type FlowSlot = MemberKind | "program";
/** What a call waits for: a place of a sort, or memory, too little of which is left while others are at work (free: bytes). */
export type FlowWait = FlowSlot | "memory";
/** The places of one sort. most: so many there are; least: fewer cannot be, for so many live at the same time in that block ("": the outer one), names: they; busy: taken; waits: so many calls ask for one. */
export interface FlowPlaces { kind: FlowSlot; most: number; least: number; block: string; names: string[]; busy: number; waits: number }

/** What the Workflow frame shows: a scheme of the tab, or one of its runs. copies: all its runs on view; run: the one that is looked at, none: the scheme itself.
 *  others: the AIs of the other ones. changed: the file was edited since the run began, the edit
 *  counts from the next one. workers: the AIs of the run that were started, by their seats (window/flow/flowHomes.ts). */
export interface FlowShot {
  name: string; file: string; scheme?: FlowScheme; faults: FlowFault[]; run?: FlowRun; copy?: number; copies: FlowCopy[]; others: MemberInfo[]; changed?: true;
  /** The schemes of the tab when there are several, this one among them; held: a run of it is at work, so no other can be opened now. */
  schemes?: string[]; held?: true;
  /** The tab came out of an archive, and the user is asked whether its workflows may begin: what they would start, each with a word for what it is. */
  strange?: [what: string, text: string][];
  workers: Record<string, MemberInfo>;
  /** The case of the run that is looked at; who of each run at work would hear a word at once: the ids of its AIs; deaf: those of them who see only what they were handed, what is said to all does not reach them; heard: up to which word each of these has them. */
  case?: FlowCase; hears: Record<number, string[]>; deaf: Record<number, string[]>; heard: Record<number, Record<string, number>>;
  /** How many work at once, over all the runs; of the sorts this scheme needs. */
  places: FlowPlaces[];
  /** Whose limits its AIs spend, by their seats: of those not called yet too. */
  accounts: Record<string, AiPick>;
  /** Who leads the run that is looked at and is told when something in it stands; none: there is no AI in the chat. */
  leads?: string;
  /** The microskills the scheme names: what each is called and what it is for. */
  microskills: Record<string, { name: string; about: string }>;
  /** The experts the scheme names, by those names. */
  experts: Record<string, FlowExpert>;
  /** Of a run with those who look on: the parts of the work that are behind, in their order. */
  passed?: FlowPassed[];
  /** ... and all that they found and nobody has settled, of what is to be made anew too. from: which of them. */
  flags?: { id: number; from: string; what: string }[];
}
/** A part of the work the user may go back to, with what was said of it. no: its number, as the scheme shows it; now: the work is at it; points: what those who look on found in it (from: which of them), words: what the user said there. */
export interface FlowPassed { to: string; no: string; name: string; now?: true; points: { id: number; what: string; where?: string; why: string; by: string; from: string }[]; words: { no: number; text: string }[] }
/** The user's answer at their square. files: paths; picked: numbers from 1; along: files beside the text of a parcel that holds none. */
export interface FlowAnswer { parcel: string; text?: string; files?: string[]; picked?: number[]; along?: FlowPut[] }
