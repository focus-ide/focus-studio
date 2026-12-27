# Workflow — how a scheme is written

A workflow is a plugin of Focus: a file `<name>.ts`. It declares one block: who works in it, which parcels they hand to each
other, along which arrows. Focus builds the file, draws the scheme in the Workflow frame and runs it. An AI of the chat writes the file and starts
the runs; the AIs of the block are started by Focus for a run and end with it.

## Where the files lie

Focus looks for a workflow by its name in three folders, in this order, anew each time: a file put there is found at once, without a restart.

| Folder | What is in it |
|---|---|
| `workflow/` of the tab's folder | schemes of this tab alone: a task's own scheme, a change to try |
| `%APPDATA%\Focus\plugins\workflow\` (macOS: `~/Library/Application Support/Focus/plugins/workflow/`) | the user's own: in every tab and in the menu "+" → "Templates". Put a scheme here when the user wants to keep it. Updates of Focus never touch it |
| the folder of this file, `en/` and `ru/` | those that come with Focus: working sources to read and copy from. Do not edit them here, an update brings them anew |

A template (`template_save`) keeps a scheme together with the frames around it and the AIs that lead it: when the user asks to save the tab or a template, that is the tool; the scheme's file goes
into it by itself. The names in the menu are the names of the templates and of the files here. `workflow_open()` without a name lists what is there now, folder by folder.

Do not begin from nothing: find the ready scheme that is nearest to the task, copy it, change the copy. "Sketches": one makes, one checks, the user chooses. "Bug fix": a program
runs the tests, another AI reads the change. "Picture series": single things are returned. "Long text": a plan, every chapter with rounds of its own, joined by code.

## Order of work

Read this → write the file → `workflow_open(name)` after each edit (the scheme, or every error with its line) →
`workflow_try` (played through without AIs, spends nothing) → show the user the scheme → `workflow_start` when they say so.
A try goes along the arrows with stand-ins: made-up texts and tiny files. It runs your code on them (`onCall`, `onGive`, `run`; no programs), and counts the calls of each AI on every way:
tell the user that number before the first run. `workflow_try(show_calls: true)` shows the first call of each AI as it will read it. A scheme with checks of its own deserves a script:

```
workflow_try(steps: [
  { at: "makes", parcel: "Labels", files: ["01.png", "02.png", "03.png"] },
  { at: "user", parcel: "Make again", text: "too small", pick: [1, 3] },
  { at: "makes", parcel: "Labels", files: ["01.png", "02.png"], expect: "refused" },
])
```
"Save it", "save it under another name": copy the file into the user's folder. "Only this time": change the copy in the tab's folder.

## The smallest scheme

```ts
export default (flow) => {
  const block = flow.block("Review");

  const task = block.input("Task", { text: true, files: [1, 10] });
  const remarks = block.parcel("Remarks", { text: true });
  const agreed = block.parcel("Agreed");

  const anna = block.ai("claude", { name: "Anna", prompt: `You review the files of [Task] and list what is wrong in [Remarks].` });
  const reads = anna.does("reviews");
  const decides = block.person.does("Reads the remarks", { shows: [remarks] });

  block.arrow(block.start, reads, task);
  block.arrow(reads, decides, remarks);
  block.arrow(decides, block.end, agreed, { button: "Agree" });
  block.arrow(decides, reads, remarks, { button: "Look again" });
};
```

## What there is

```ts
flow.block(name): Block                         // one in a file

block.start, block.end                          // the two edges: start gives the input, a parcel that comes to end finishes the run
block.input(name, content?): Parcel             // one; what workflow_start must bring. Default: text and any files
block.parcel(name, content?): Parcel            // default: the name alone, a bare "Good"
block.ai(kind, { name, prompt, model?, effort?, tier?, memory?, allow?, mcp? }): Participant   // kind: "claude" | "codex" (ChatGPT) | "gemini"
block.team([a, b, ...], { gives?, messages? }): Participant   // 2 to 6 AIs that do a square together, see "Together"
block.person: Participant                       // the user
block.code.does(what, { run })                  // a square without an AI: your code; or { command, exit, in?, timeout? }: a program
block.arrow(from, to, parcel, options?)
block.each(name, { of, item?, atOnce? }, (one) => { ... })   // the same small scheme for every thing of a parcel, see "For each"

participant.does(what, { shows? }): Square      // one thing it does; an AI may have several squares, it remembers all its calls
square.onCall(async (call) => note)             // your code before the call; squares of AIs only
square.onGive(async (call, given) => complaint) // your code on what was given, by an AI or by the user

content = {
  text?: true,                                  // the parcel must have words
  files?: number | [least, most],               // so many files, up to 50; a number is exact
  kind?: "image" | "model" | "video" | "audio" | "code" | "any",   // what the files are, by their extensions; "any" without it
  pick?: number | [least, most], of?: Parcel,   // instead of files: so many chosen out of the files of that parcel
  series?: true,                                // with files: each file is a thing of its own, see "Series"
  revise?: Parcel,                              // instead of files: which things of that series are to be made again
  folder?: true,                                // instead of files: one folder, read where it lies (a base of 200 files is not copied)
  hidden?: true,                                // the user does not see it before the run ends (an examiner's key, points)
}
arrow options = {
  rounds?: number, then?: Square,               // the valve, see below
  context?: true,                               // brings the parcel along, wakes nobody
  button?: string,                              // the text of the user's button; the parcel's name without it
  back?: true,                                  // only when an error asks for it
}
```

`files` may also name sorts, when one parcel holds different ones; a file is known by its extension, its name or its kind, and one of no sort, or one too many, is refused:

```ts
block.input("Shoot", { files: { camera: { ext: ".mp4" }, voice: { ext: ".wav" }, stills: { kind: "image", count: [0, 9] } } });   // in your code: file.role
```

The file has one `export default (flow) => { ... }`: no `import`, not `async`. It declares the scheme and does nothing else.

- Painted pictures are made by `codex` and `gemini`; `claude` draws by code only (SVG, a script).
- `code` is any text: sources, `.md`, `.txt`, `.json`, `.csv`. `model` is `.glb`, `.fbx`, `.obj`, `.blend` and the like. An extension Focus does not
  know (`.po`, `.srt`, `.pdf`) needs `kind: "any"`.
- A file may be up to 500 MB. An empty file is not taken.
- In its square the user sees pictures and the first frame of a video at once; any other file is a tile. A click opens it in the Result frame: 3D models to turn and
  fly around, videos, sounds, texts, tables, code; under the tiles stand "Side by side" and "By rounds". A few words on what to look at go into the parcel's text.

- `prompt`: who it is and how it works, for all its squares. It is all the AI knows besides the parcels: write criteria, order, what not to do.
  Name parcels in square brackets, `[Task]`. Do not explain Focus or the tools: Focus does.
- `model`, `effort`: only when the user asked for one. `tier: "fast" | "balanced" | "strong"`: how strong a mind the job needs, whatever the models are called now: `fast` for a judge of
  form, a sorter, a formatter; without it the program's usual one.
- `memory: "call"`: each call is a new conversation. For a participant that is called many times (a series, chapters, a checker of independent things): in one long conversation every
  call costs more than the one before. It knows only what is in the call, so its squares show what it needs: `{ shows: [input, plan] }`. Without it: one conversation for the run,
  right for one that mends its own work.
- `allow`: what it does without asking the user: `"web"` (search and open pages), or commands by their beginnings, `["npm test", "git diff"]`. The user agrees to the list once, in the
  Workflow frame before the first run; a changed list is asked about again. Without it a participant that runs tests or opens pages stops at a question, at night until morning. Name only
  what the job needs. (On Windows Gemini compares the whole command, so give it as it will be typed.)
- `mcp: false`: a Claude that needs none of the user's own MCP servers starts without them: their descriptions cost thousands of tokens at every step.
- `what`: a few words for the drawing, not instructions.
- `shows`: parcels laid before the square besides those that came with the call, each as it was given last. The user's square needs it when a
  bare "Good" comes: what is it about? An AI's square needs it for what it should have at hand again, such as the task and its own last work.
  What is older than the work it stands beside is marked as from an earlier round. `block.all(reply)` in `shows` puts everything given under that name there, not the last alone.
- The user may be away: `block.person.does("Accepts", { shows: [patch], wait: "12h", then: later })`: without an answer for so long the bare parcel [later] goes on by itself.

## How a run goes

- An ordinary arrow wakes its square. A square is called when something that wakes it has come and nobody above it is still working, so
  two arrows into one square wait for each other. One call: one parcel given, along every arrow that carries it from there.
- Several parcels out of a square are its choice (an AI gives one of them, the user presses one of the buttons). Two buttons need two parcels, even
  if both say "do it again": one parcel goes along all its arrows at once.
- An arrow to a square above closes a circle. A circle needs the user in it or a valve: `{ rounds: 3, then: check }` on the arrow that
  returns the work means it is done 3 times at most; the third refusal goes to `check` instead. `then` is a square further down, or `block.end`.
- A valve counts anew when work comes into its circle from outside of it: the user returned it, or a circle around this one began its next round.
  So 3 rounds of tests inside 2 rounds of review are up to 3 for each review.
- What the user refused must reach the critic too, else it will ask for the opposite: one more arrow with `context: true`.
- What comes to `block.end` finishes the run at once, whatever is still at work.
- Everything lies in the tab's folder: `workflow/runs/<n>/input/` the files of the task,
  `workflow/runs/<n>/call-<id>/` those of each call, `run.json` the course of the run. Earlier versions stay.
- An edit of the file during a run counts from the next start.
- If Focus is closed, or is updated, the run is interrupted, not lost: what was given stays, `workflow_resume()` or "Go on" in the frame goes on with it. The calls that were under way are taken
  up again, in the same conversations. The time the computer sleeps is not counted.

## Work on a project

- To keep the work apart from the user's own, call `open_branch` first: the tab then stands on a copy of the project of its own, and so do the participants.
- Name the project's folder (and the branch) in the text of the task. The AIs of a run may open the tab's folder and the project of the tab;
  for anything else their programs ask the user.
- They change the project's files where they are. The parcel holds a description and the changed files: Focus keeps a copy of them as they
  were at that moment. `const patch = block.parcel("Patch", { text: true, files: [1, 30], kind: "code" })`.
- Tests and programs are run by an AI's square: say in its prompt what to run and what to give for a failure. An AI's program may ask the user
  for permission, as it does in the chat; the call waits for the answer.

## Your own code

```ts
const fs = require("fs");
draws.onCall(async (call) => {
  try { return `Colours of the brand: ${fs.readFileSync("brand.txt", "utf8")}`; } catch { return ""; }
});
draws.onGive(async (call, given) => given.files.every((f) => f.name.endsWith(".png")) ? undefined : "PNG files are needed.");
```

- `onCall` adds a note to the call: a string, or `{ note, refs }` where `refs` are paths of files to look at. If it fails, the call is made
  without the note and the one who leads the run is told.
- `onGive` returns a string when the parcel is not to be taken: the AI reads it and gives again. Nothing returned: taken.
- `call`: `{ id, n, came, last(parcel), all(parcel) }`, `n` — which call of this square it is. `last` and `all` take the parcel or its name; `last` gives
  nothing if it has not been given yet. `came`, `last`, `all` and `given` are `{ parcel, text, files: [{ name, path, kind, size }], round }`, `parcel`
  being the name. `before(parcel)`: the same of the last finished run of this workflow in the tab: what was there yesterday.
- The code reads files of the tab's folder, which is its current folder, and nothing outside of it. It computes with `require` of fs, fs/promises,
  path, crypto, zlib, util, url, buffer, assert. It writes nothing, starts no programs and has no network: that is work for an AI.
- `onCall` has 2 minutes, `onGive` 45 seconds.

Types for an editor: `focus-workflow.d.ts`, Focus puts it beside the schemes of the tab and of the user.

## Together

Two or more AIs talk a thing over and hand over one result: a sketch made by two, remarks agreed on by three.

```ts
const pair = block.team([anna, vera], { messages: 12 });            // the first one hands over the result
const critics = block.team([lev, eva, mark], { gives: eva });        // or the one that gives names
const makes = pair.does("make the sketch", { shows: [task] });
const talks = critics.does("discuss the sketch", { shows: [task, sketch] });
```

- A team is a participant like any other: its squares have arrows, valves, `shows`, `onCall`, `onGive`. One call goes to all of them at once, one parcel comes out. There may be any number of teams in a scheme, an AI
  may be in several of them and have squares of its own.
- They hear only each other, in the chat of that square: not the other teams, not the chat of the tab. Files they show each other lie in the call's folder.
- The one who gives says in the chat what it is going to give; the parcel is taken once each of the others has agreed, or when the `messages` of the call are used up (20 without it; from one for each to 60): then its text says
  where they differ. Focus tells them all this; the prompts say what each looks at: "you mind the form", "you mind the material". Give them different views, else they only nod.
- Every message is read by everyone in the team, so a talk of three costs several times what one AI costs. Take a team where opinions matter, one AI where work is to be done.
- Do not draw a discussion with arrows between single AIs: that is what a team is for, and the user sees it as one square with their names and their talk in it.

The user sees the last lines of every square's chat on the scheme. A click on the square lets it grow: there they read the talk and write to those who work there. An AI alone in its square has that chat too: it says there
what matters, and the user's words come to it at once, or with its next call. So a square of the user that only asks "any remarks?" is not needed.
The user may put files beside their words, there and with a parcel of text from their own square (`{ text: true }` is enough): the AIs get their paths with the words; in your code they are `given.along`, apart from `given.files`.

## Series

Twelve labels, eight languages, forty icons: made in one call, and only what is wrong is made again.

```ts
const labels = block.parcel("Labels", { series: true, files: 12, kind: "image" });      // 01.png ... 12.png: a file is a thing, its name without the extension is its key
const redo = block.parcel("Make again", { revise: labels, text: true });                // the user (or a critic, with pick) marks things and says what is wrong
block.arrow(looks, draws, redo, { button: "Return the marked ones" });
```

- After a return the maker gives just the marked things under the same names; anything else is refused with the names that are asked for. The others stand, nobody makes or checks them again:
  the parcel goes on whole, its new files are marked (`given.fresh`, "new" in the frame, "(new)" in the calls).
- Say in the prompts how the files are to be named, and that a checker looks only at the new ones from the second round on.

## For each

Chapters of a book, batches of files, sources of a study: each thing its own rounds, several side by side.

```ts
const writer = block.ai("claude", { name: "Ann", prompt: `...`, copies: 2, memory: "item" });
const chapters = block.each("Chapters", { of: plan, item: "Chapter", atOnce: 2 }, (one) => {
  const writes = writer.does("writes", { shows: [task] }), checks = critic.does("checks");
  one.arrow(one.start, writes, one.item);
  one.arrow(writes, checks, text);
  one.arrow(checks, writes, wrong, { rounds: 3, then: one.end });
  one.arrow(checks, one.end, fine);
});
const redo = block.parcel("Write again", { revise: chapters.all, text: true });
block.arrow(plans, chapters, plan);
block.arrow(chapters, reads, chapters.all);
block.arrow(reads, chapters, redo, { button: "Return the marked ones" });
```

- The things are the files of the parcel `of`; if it has none, the lines of its text, one thing in a line. Say so in the prompt of the one who makes the list: "one chapter in a line, nothing else".
- Inside, `one` is what `block` is outside: `one.start` gives the thing, what comes to `one.end` is its outcome. If that is a mere sign ("Fine") or a refusal that went past its valve, the outcome is the
  work it speaks of. Valves count for each thing alone. The participants are told outside, their squares inside the function; squares inside may show parcels from outside.
- `atOnce`: so many things side by side (1 without it). An AI does one call at a time, so give it as many `copies`: "Ann", "Ann 2"; a thing stays with the copy that began it. `memory: "item"`: a new
  conversation for each thing. Do not let several change the same files of a project at once.
- `chapters.all` holds what came out of every thing in order: its files (words alone become a file), a line for each in the text; in your code `given.parts`: `[{ key, text, files }]`. A `revise`
  parcel of it that leads back does only the marked things again, with the user's words and what was made before.
- When a thing fails for good it is better to ask the user inside (`one.person`) than to pass it on as if it were ready.
- One `each` inside another is not there.

## Squares without an AI

What a program does in seconds must not cost a call of an AI: tests, a build, a converter, a check of sizes, a count of points, joining chapters.

```ts
const counts = block.code.does("counts the points", {
  run: (call) => {
    const sum = call.all(verdict).reduce((n, v) => n + Number(/\d+/.exec(v.text)?.[0] ?? 0), 0);
    return sum >= 30 ? { parcel: done, text: `${sum} points` } : { parcel: more };
  },
});
const tests = block.code.does("runs the tests", {
  command: ["npm", "test"], in: "project", timeout: 600,
  exit: (call, ran) => (ran.ok ? { parcel: passed, text: ran.text.slice(-500) } : { parcel: broken, text: ran.text }),
});
```

- It is a square like the others: arrows, valves, several ways out. A circle through it needs a valve or the user, as always.
- `run` and `exit` are your code, shut in like `onCall`. They return `{ parcel, text, files }`; `files`: names of files in the call's folder, or `{ name, text }` for small new
  ones, Focus writes them.
- `command` is started by Focus itself, without a shell: the program and each of its words apart, no pipes, no `&&`. `{dir}` is the call's folder, `{file:Patch}` the first file of the last
  [Patch], `{files:Patch}` all of them. `in`: `"project"` (without it), `"tab"` or `"call"` (its own folder). `timeout` in seconds. `ran`: `{ code, ok, timedOut, seconds, text }`, `text` the
  end of what it said, the whole is `output.txt` in the call's folder.
- The user sees the exact commands before the first run and agrees to them once. If a script named in a command, or the scripts of package.json, change, they are asked again, in the middle of a run
  too.
- If it fails (no such program, an error in your code), the call stands and you are woken: correct what is wrong outside, `workflow_answer(call)` runs it again.

## Leading a run

- `workflow_start(name, text, files)`: the task in the user's words and the files the input asks for; `again: true` repeats the last task.
  `max_calls`: at most so many calls of its AIs, then the run stands and you are woken: for a long one whose price nobody knows yet. If its AIs ask for rights (`allow`), the start waits for the user's word
  in the frame.
- Calls are numbered by the run: 101, 102, … in run 1, 301, … in run 3.
- The user decides at their square in the frame. When they tell you the decision in the chat, pass it on:
  `workflow_answer(call, message, parcel, text, files, pick)`, `message` being the number of their chat message, `pick` the numbers of the chosen files, from 1. For a parcel of words alone `files` are those
  the user put beside them.
- You are woken when the run ends, is stopped or a call stands. Then the reason says what to do:
  - the participant cannot go on or gave nothing: `workflow_answer(call, text)` tells it how to go on;
  - the call could not be made, or its program stopped: `workflow_answer(call, text)` makes it again;
  - the run has made as many calls as `max_calls` lets it: ask the user; `workflow_answer(call, text)` gives it 5 more;
  - the scheme's own check (`onGive`) fails: correct the file, `workflow_stop()`, `workflow_start(name, again: true)`. The run keeps the scheme it began with.
- A parcel that was refused for its contents is not your business: its giver reads why and gives again.
- `workflow_state()`: where the run is, its parcels and files. `workflow_stop()`: ends it, the files stay. `workflow_resume()`: goes on with an interrupted one, at the user's word.
- Show results outside of the squares with `result_windows(files, labels)`: stages side by side, before and after.
- `workflow_state()` also tells what was said last in the chats of the open squares, by the AIs and by the user.
- A run spends the user's limits on every AI in it: few AIs, small valves. What code can check (the form of files, quotes against their sources, sums) goes into `onGive`, not to one more AI.
