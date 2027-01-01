# Workflow — how a scheme is written

A workflow is a plugin of Focus: a file `<name>.ts`. It declares one block: who works in it, which parcels they hand to each
other, along which arrows. Focus builds the file, draws the scheme in the Workflow frame and runs it. An AI of the chat writes the file and starts
the runs; the AIs of the block are started by Focus for a run and end with it.

**These words are for you, not for the user.** Square, parcel, call, valve, join are the words of this page and of the tools. To the user say it as they would: a step ("the step 'Turn the model'"), what is handed over (the
sketches, the remarks), a task, "at most three rounds", "the answers of both checkers are put together". The same goes for the names you give in a scheme: the user reads them.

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
runs the tests and sends a failure straight back, another AI reads the change. "Picture series": single things are returned. "Long text": a plan, every chapter with rounds of its own, joined by code.

## Order of work

Look first whether there is a microskill for leading a work of this kind: `microskill_help()`, see "Microskills". Then two questions come before the file:

- **What will the user want to look at and accept on the way?** Each such result ends a stage: a scheme of more than six squares is told in stages, see "Stages".
- **Is it one task for several heads, or are there several tasks?** AIs in one square solve one task together, all of them all of it, see "Together". Parts of a work go to squares of their own.

Read this → write the file → `workflow_open(name)` after each edit (the scheme, or every error with its line) →
`workflow_try` (played through without AIs, spends nothing) → show the user the scheme → `workflow_start` when they say so.
A try goes along the arrows with stand-ins: made-up texts and tiny files. It runs your code on them (`onCall`, `onGive`, `run`; no programs, no tools), and counts the calls of each AI on every way.
That is an estimate, in a run the answers choose the way: tell it to the user before the first run. `workflow_try(show_calls: true)` shows the first call of each AI as it will read it, of a team that of the one who gives and of another. A scheme with checks of its own deserves a script:

```
workflow_try(steps: [
  { at: "makes", parcel: "Labels", files: ["01.png", "02.png", "03.png"] },
  { at: "user", parcel: "Make again", text: "too small", pick: [1, 3] },
  { at: "makes", parcel: "Labels", files: ["01.png", "02.png"], expect: "refused" },
])
```
A step may have `points`, remarks as `workflow_give` takes them; at a gate they are what its program found, and choose the way: `{ at: "runs the tests", points: [{ what: "old date" }] }`; `checked: []` there: it could look at nothing.
"Save it", "save it under another name": copy the file into the user's folder, and the folder of its name together with it, under the same new name. "Only this time": change the copy in the tab's folder.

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
block.review(name, { of, files?, kind? }): Parcel   // what is said of a work: words, and remarks one by one, see "The case"
block.ai(kind, { name, prompt, model?, effort?, tier?, memory?, allow?, mcp? }): Participant   // kind: "claude" | "codex" (ChatGPT) | "gemini" | "grok"; stage.ai and one.ai: one that lives in a stage or in one thing of a "for each", see "Where an AI lives"
block.team([a, b, ...], { gives?, messages?, enough? }): Participant   // 2 to 6 AIs that do a square together, see "Together"
block.person: Participant                       // the user
block.code.does(what, { run })                  // a square without an AI: your code; or { command, exit, in?, timeout? }: a program; or { tool, files, set?, fault, pass }: one of the precise tools of Focus
block.code.reviews(what, { gives, tool | command | run })   // a program that only says what it found; an AI judges it, see "The case"
block.code.gate(what, { back, on, tool | command | run })   // for facts: a failing test sends the work straight back, see "The case"
block.join(what, { some, none, reject?, pass?, shows? }): Square   // a square without an AI that brings the answers of several checkers together, see "Squares without an AI"
block.stage(name, { sees? }?, (stage) => { ... }?): Stage   // the squares told after it, or in its function, are this stage; it has stage.ai(...) and stage.stage(...), see "Stages"
block.result({ main, also? })                    // what the scheme shows at its end when the work is done, see "The result"
flow.expert(id): Expert                         // strong AIs that give advice; expert.does(what, { shows?, minutes? }): Square - a step of their own; or named in asks, mustAsk of a participant, see "Experts"
flow.folder                                     // where the scripts and samples of the scheme lie, see "The scheme's own folder"
block.arrow(from, to, parcel, options?)
block.each(name, { of, item?, atOnce?, sees? }, (one) => { ... })   // the same small scheme for every thing of a parcel, see "For each"

participant.does(what, { shows?, sees?, microskills?, asks?, mustAsk? }): Square   // one thing it does; microskills: ["3d-concept"]: see "Microskills"; asks, mustAsk: experts it may or has to ask, see "Experts"; an AI may have several squares where it lives, it remembers all its calls; sees: "only": see "A step that sees only what it is handed"
ai.watches(parcel, what, { of?, shows?, sees?, microskills? })   // it only looks on at every giving of that parcel: holds nobody, returns nothing, see "Those who look on"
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
  hidden?: true,                                // the user does not see it before the run ends (an examiner's key, points), unless a square of theirs is handed it
}
arrow options = {
  rounds?: number, then?: Square | Square[],    // the valve, see below
  context?: true,                               // brings the parcel along, wakes nobody
  button?: string,                              // the text of the user's button; the parcel's name without it
  back?: true,                                  // only when an error asks for it
}
```

`files` may also name sorts, when one parcel holds different ones; a file is known by its extension, its name or its kind, and one of no sort, or one too many, is refused:

```ts
block.input("Shoot", { files: { camera: { ext: ".mp4" }, voice: { ext: ".wav" }, stills: { kind: "image", count: [0, 9] } } });   // in your code: file.role
```

Name the sorts in the prompt of the one who gives such a parcel: what each file is and how it is called. A program or a tool gets one sort of them with `"{file:Shoot:camera}"`, `"{files:Shoot:stills}"`.

The file has one `export default (flow) => { ... }`: no `import`, not `async`. It declares the scheme and does nothing else.

- Painted pictures are made by `codex`, `gemini` and `grok` (this one asks the user before each of them: not for a run that goes on alone); `claude` draws by code only (SVG, a script).
- `code` is any text: sources, `.md`, `.txt`, `.json`, `.csv`. `model` is `.glb`, `.fbx`, `.obj`, `.blend` and the like. An extension Focus does not
  know (`.po`, `.srt`, `.pdf`) needs `kind: "any"`.
- A file may be up to 500 MB. An empty file is not taken.
- A model is given with all that belongs to it in one parcel: `Hat.glb`, `Hat.fbx`, `Hat.blend`, `Hat_Albedo.png`, `Hat_Normal.png`… Files of one name in different formats and the textures
  that begin with that name (or have a role such as "textures") are shown as one thing, by its `.glb`; an `.fbx` or `.obj` without a `.glb` is shown with the textures beside it.
- What was given once stays as it was given: Focus marks it read-only, whoever saves into it is told so and saves anew into the folder of the call. A file that has not changed is given again by the path it has: it gets a
  place in the folder of the new call too, but takes its room on the disk once. A program of a square writes its results as new files, never over what it was handed.
- The folder of a call stays for as long as the tab does, but for `tmp` in it: that is for tries, shots for oneself and caches, and is deleted for good once the parcel of the call is taken. It stays when something leads into it: a file in it was given, named in a parcel, a chat, by the
  user or to an AI (`refs`), or a file outside of it names the folder. Pictures and reports of `tool_run` lie there of themselves; what a tool makes (`blender`, `lods`, `unwrap`) lies in the folder of the call. A call that was not given, stands or was cut keeps its `tmp`, and so does a run the user stopped.
- The user's square shows first and large what is decided there, a model to be turned right in it, under it the beginning of the parcel's text and the last words of the checkers; or pictures, each with
  a line for a remark: it comes in the text as "№2: ..." where they are chosen from, else as "front: ...", by the file's name, so name the files by what they show.
  What is done with one of them, a parcel with `pick: 1`, has its button under each picture: call it by what happens to that one ("Take it", "Variants of it"), and give every such wish a parcel of its own. `revise` takes the pictures with a remark, all of them when something is said to all. The other parcels and long lists of remarks are folded rows below the buttons. Focus finds the main one itself (the work that came, a model before the pictures of it). Another one: `person.does("…", { shows: [model, shots], main: shots })`. A square with a
  choice shows what is chosen from. A click opens any file large over the page; "Side by side" and "By rounds" open the Result frame. The first lines of the text say what to look at.
- The user marks spots right on the model or the picture; that needs a parcel with `text` among those of the square, such as [Edits]. The AI that gets it reads a line for each remark, "Model, round 2: 1 — a gap here",
  and beside the words has the pictures with these numbers in red.

- `prompt`: who it is and how it works, for all its squares. It is all the AI knows besides the parcels: write criteria, order, what not to do.
  Name parcels in square brackets, `[Task]`. Do not explain Focus or the tools: Focus does.
- `model`, `effort`: only when the user asked for one. `tier: "fast" | "balanced" | "strong"`: how strong a mind the job needs, whatever the models are called now: `fast` for a judge of
  form, a sorter, a formatter; without it the program's usual one.
- `memory: "call"`: each call is a new conversation. For a participant that is called many times (a series, chapters, a checker of independent things): in one long conversation every
  call costs more than the one before. It knows only what is in the call, so its squares show what it needs: `{ shows: [input, plan] }`. Without it: one conversation for the run,
  right for one that mends its own work.
- `allow`: what it does without asking the user: `"web"` (search and open pages), or commands by their beginnings, `["npm test", "git diff"]`. The scheme
  gives these rights and nobody is asked. Without it a participant that runs tests or opens pages stops at a question, at night until morning. Name only
  what the job needs. (On Windows Gemini compares the whole command, so give it as it will be typed.)
- `mcp: false`: a Claude that needs none of the user's own MCP servers starts without them: their descriptions cost thousands of tokens at every step.
- `what`: a few words for the drawing, not instructions.
- `shows`: parcels laid before the square besides those that came with the call, each as it was given last. The user's square needs it when a
  bare "Good" comes: what is it about? An AI's square needs it for what it should have at hand again, such as the task and its own last work.
  What is older than the work it stands beside is marked as from an earlier round. `block.all(reply)` in `shows` puts everything given under that name there, not the last alone;
  what is chosen there is chosen from the newest.
- The one who leads is told of an open square of the user's only for the record. Does the scheme want something of it there (to lay the pictures side by side, to say what to look at)? `block.person.does("Accepts", { shows: [model], tells: true })`
  wakes it when the square opens. What it is to do then stands in the task or in the words of the template.
- The user may be away: `block.person.does("Accepts", { shows: [patch], wait: "12h", then: later })`: without an answer for so long the bare parcel [later] goes on by itself. Their square shows how much time is left and what goes then. Once they have begun to answer (words, a file, a choice that is not sent yet) the time stands still. What the time decided is told as that, not as their word.
- Is it a matter of taste (which of three sketches), and should the work not stand for long while nobody is there? `block.person.does("Choose a sketch", { shows: [sketches], lead: "1m" })`: the one who leads is asked for its opinion as the square
  opens (`workflow_suggest`); it stands beside the field, and a minute after it came it goes in the user's place. One movement at the square, the first word at a remark or a look into the card of those who look on stops that for good: from then on it waits for them alone. `true` is one minute. Not together with `wait`, and
  not at a square that ends the work: the last word is the user's own. It is told as the choice of the one who leads, not as the user's word.
- What the user has written, marked on a picture or attached at their square goes along with any button they press, a bare parcel too: its `text` and the files beside it reach the next participants as the user's words.

## Where an AI lives

An AI lives in the block it is declared in, as a variable does: it works there and in everything that lies inside of it, and nowhere else.

| Declared with | Lives in | Works in |
|---|---|---|
| `block.ai(...)` | the outer block, wherever the line stands | every square |
| `sketch.ai(...)`, `const sketch = block.stage("Sketch")` | that stage | its squares and those of the stages inside of it |
| `one.ai(...)`, inside a "for each" | one thing | its squares; each thing has an AI of its own |

Settle an AI in the narrowest block in which it is needed; one that is needed in two blocks side by side, in the one that holds both.

- It remembers all it did there, and its program runs while there is work in its block: when the work has left it, the program is closed, and so is that of one that has had nothing to do for five minutes, or at once when another square waits for a place of its program.
  When the work comes back it is the same AI, in the same conversation. (With `memory: "call"` or `"item"` each call or thing is a new one, wherever it lives.)
- It knows nothing of what was done elsewhere but what its calls bring: the parcels and `shows`.
- A square out of its reach is an error, which names the block to declare it in.
- What the user says to the whole run, the versions of the work and the remarks on it reach every AI, wherever it lives ("The case"). A square that is not to have them says `sees: "only"`.
- In blocks side by side two AIs may have one name: they are two, each with its own prompt and conversation. Where one lives within the reach of the other they need different names.
- The user sees each AI as an oval: in the head of the outer block, or under the head of its open stage, at the left side. It is dimmed once it has done its part.

## A step that sees only what it is handed

Every participant knows the case: the task, the user's words, the versions, the remarks. Some work needs one who does not: a description of a picture by somebody who has not read what it was drawn from, a judge who is not told what the work was meant to be,
a chain in which each hands on only what it made itself. Such a square says `sees: "only"`; a stage or a "for each" says it for all the AIs in it.

```ts
const line = block.input("Line", { text: true }), drawn = block.parcel("Drawing", { files: 1, kind: "image" }), told = block.parcel("Description", { text: true }), again = block.parcel("Second drawing", { files: 1, kind: "image" });
const anna = block.ai("codex", { name: "Anna", prompt: "Draw what the line says." }).does("draws the line");
const vera = block.ai("claude", { name: "Vera", prompt: "Describe the picture in one sentence." }).does("describes the picture", { sees: "only" });
const boris = block.ai("codex", { name: "Boris", prompt: "Draw what the description says." }).does("draws by the description", { sees: "only" });
```

- It gets: its `prompt` and `what`, the parcels that came, those in its `shows`, what `onCall` adds, what the user says in the chat of that very square, and the answer of the one who leads to its question. When the work comes back, its own last work too, and the words of whoever returned it.
- It does not get: the task and the words to all, versions and remarks, who gave the material, in which round, the names of the workflow, its stages and other participants. A parcel that came is called by its name only when its own prompt or `what` names it, `[Description]`;
  otherwise it is "MATERIAL 1". Of answers brought together by `join` it reads the words, without the names of the checkers. In a "for each" a thing that comes back is told what was said of it, not of the others: the lines that name it (`07: larger`, or what stands under `07:`) and those that name none.
- It works in an empty folder of its own, not in that of the tab and not in the project. What it is handed lies there as copies under numbers, `1.png`, `2.md`; a `.gltf` or `.obj` with its files in a folder, `3/`. Files named by their paths in its prompt, in a note of `onCall` or by the user in its chat come along too.
  What it gives is kept in the folder of the call as always; the folder of its own is deleted once the call is over.
- Every call is a new conversation. `memory` is left out or `"call"`; a participant that also does squares which see everything has to say `memory: "call"`.
- As a judge it gives remarks on what lies before it, each time all that it sees; it does not close those of others.
- A parcel with `folder: true` can neither come to it nor be given by it: a folder is read where it lies.
- Focus takes the words out of `.png` and `.jpg` that programs write into them. What stands inside of a `.blend`, a `.glb`, a `.webp`, a PDF, a DOCX (names, the author, paths) stays there, and so do the names of the files a `.gltf` or `.obj` calls: hand over a picture or a text when that matters.
- What it made besides and did not give is kept in the folder of the call and lies before it again in `before/` when the work comes back, what it changed there too.
- Your own code decides what `onCall` and `onGive` say to it: what they take from `call.last(...)` it reads.
- It is not a lock: Focus gives it nothing more and names no place where the rest lies, but the programs of the AIs can read the disk. The user's own general rules for these programs hold for it as well.
- On the scheme it has a small lock. When it asks the one who leads, the question says that the step is closed: answer it without telling where the material comes from or what others were told.

## Microskills

A microskill is a short instruction in a craft: how one kind of work is done well, by what one sees that it is done, how it usually goes wrong. Focus brings some along. `microskill_help()` lists them, a line each: first those for you, the one who leads, then those for makers
and for checkers; `microskill_help("name")` gives the text of one.

- **Yours** tells the stages of such a work, whom to seat and which microskill to give to whom. Read it before you write the scheme.
- **Those of the participants** you name at the squares that need them; for a team each of it gets them. You need not read them, the line about each says what it is for.

```ts
const task = block.input("Task", { text: true }), sketches = block.parcel("Sketches", { files: [2, 4], kind: "image" }), picked = block.parcel("Picked", { pick: 1, of: sketches });
const paints = block.ai("codex", { name: "Ann", prompt: "You draw what [Task] asks for." }).does("draws the kettle", { microskills: ["3d-concept"] });
```

- Focus puts the whole text into **every** call of that square, also when the call is told once more, and a copy, `microskills.md`, into its folder. So do not write "read the microskill" into a prompt, and do not copy its words there.
- What holds for this task alone stays in the `prompt` and the task: where they or the user say otherwise, their word counts. The text itself says so.
- The user sees them on the scheme, in the square under the names; a click opens the text. A square of an AI without one shows an empty place.
- They are looked for by name in three places, the first that has it counts: `microskills/<name>/` in the scheme's own folder (`workflow/<scheme>/microskills/<name>/`), `%APPDATA%\Focus\plugins\microskill\<name>\` (macOS: `~/Library/Application Support/Focus/plugins/microskill/<name>/`), the user's own, then those of Focus.
  A name that is nowhere is an error of `workflow_open`, with the square that asks for it. One that has to be another one for this scheme: copy its folder into the scheme's, under the same name, and change the copy.
- One of your own is a folder with `MICROSKILL.md` in it, its text; beside it, if you like, `microskill.json`, `{ "id": "<name>", "v": 1, "for": "lead" | "does" | "checks", "group": "3d" }`, and `texts.json`, `{ "en": { "name": "…", "about": "…" }, "ru": { … } }`, what the user reads on the scheme. No more than a screen,
  the point of it in its first lines.
- A run works with their texts as they were when it began, when it goes on too. A template takes along those its scheme names.
- `workflow_try(show_calls: true)` shows which of them each call brings, of which version.

## Experts

An expert is one strong AI or several that think over a question and give one answer: they read, they change nothing (`expert_help()` tells whom there is; the Tech Review, `tech-review`, comes with Focus). A scheme uses one in two ways, and both name it by its id:

```ts
const review = flow.expert("tech-review");
const thinks = anna.does("thinks out the solution", { mustAsk: [review] });   // beside a participant: it asks when it needs to
const codes = lev.does("writes the code", { asks: [review] });
const checks = review.does("checks the solution", { shows: [task] });         // a step of its own
block.arrow(thinks, checks, solution);
block.arrow(checks, thinks, wrong, { rounds: 3, then: decides });
block.arrow(checks, codes, sound);
```

- **A step** is for a check that always has to be there: a plan before it is built. The expert is handed what came, what is in `shows` and THE CASE, thinks it over and gives one parcel, words alone: `{ text: true }`, `block.review(...)` or a parcel that is
  its name alone (what the expert said lies in it all the same). With several arrows out it chooses one, the first line of its answer says which. It remembers the rounds of the run. An answer that names no way is asked for once more.
- **Beside a participant**: `asks` - it may ask on the way, `mustAsk` - in **every** call it has to put a question and read the answer, before that its parcel is not taken; an answer to an earlier call does not count. The call tells it so: write into its
  prompt only what is worth asking about. It puts the question, ends its turn and is woken by the answer; it holds no place meanwhile. In a team the one who gives asks. The experts remember what it does: with `memory: "call"` its call, else the run.
- **When which**: the work itself has to be looked at by somebody else - a step. The one who works meets a choice that is dear to undo - `mustAsk`; may meet one - `asks`. **It is dear**: each question is several strong AIs, up to three turns of each, up to 25
  minutes and the user's limits, and one consultation goes on in a tab at a time, the others wait. One expert in a scheme is usually enough; not inside of a "for each" over many things; tell the user before the start that there is one.
- With `sees: "only"` there are no experts beside a participant, nor a step of one in such a part: an expert reads the tab's folder and would tell of the rest.
- **The term**: `review.does("checks the solution", { minutes: 10 })`, 2 to 25, without it 25. Up to 5 they do not discuss: the first thoughts, then the answer. Who is late is left out and named. A participant sets it itself with each question, `ask_expert(..., minutes)`: when it matters, say so in its prompt.
- **Not in full**: one of its AIs is enough. Who is at a limit or not on this computer is left out, the answer and a step's parcel name them. Limits never keep a run from beginning.
- **No common answer**: they thought, but all dropped out before one of them wrote the answer. A participant gets the thoughts of each as they are, that counts as an answer; a step with one arrow out gives them on under that heading, one that has to choose a way stands.
- **There was no answer** (all its AIs are at their limits, the user stopped it, Focus was closed meanwhile): a participant is told why and gives without it, the parcel says so to everybody who gets it. A step whose AIs are all at their limits waits
  for the first of them to renew and begins by itself. Otherwise a step stands: `workflow_answer(call)` has it asked once more, at the user's word - it costs the same again.
- **An expert that is not here** (none by this name, switched off, none of its programs on this computer): the scheme is drawn, its place is red, and no run begins; `workflow_open` and `workflow_try` say why. The user adds the card that came with the scheme, switches the expert on or puts another one in its place, all at that place
  in the frame; the file stays as it is, the choice lies in `experts.json` of the scheme's folder. You tell them, you cannot do it for them.
- One of the user's own goes along in a template and in an archive of the tab, with its microskills, into `experts/<id>/` of the scheme's folder. Elsewhere it counts nowhere until the user there has read and added it.

## How a run goes

- An ordinary arrow wakes its square. A square is called when something that wakes it has come and nobody above it is still working, so
  two arrows into one square wait for each other. One call: one parcel given, along every arrow that carries it from there.
- Several parcels out of a square are its choice (an AI gives one of them, the user presses one of the buttons). Two buttons need two parcels, even
  if both say "do it again": one parcel goes along all its arrows at once.
- An arrow to a square above closes a circle. A circle needs the user in it or a valve: `{ rounds: 3, then: check }` on the arrow that
  returns the work means it is done 3 times at most; the third refusal goes to `check` instead. `then` is a square further down, or `block.end`.
- **A full valve leaves out nobody who has to look at the work.** `then` leads to whoever would have judged it next, not past them to the user; when two judge it side by side, to both: `then: [first, second]` (never with `block.end`: the end is at once, the others would not begin). With remarks (`block.review`) and gates
  the build refuses a `then` that leaps over somebody and names them; in a scheme without them it warns.
- A valve counts anew when work comes into its circle from outside of it: the user returned it, or a circle around this one began its next round.
  So 3 rounds of tests inside 2 rounds of review are up to 3 for each review.
- What the user says reaches everybody by itself, see "The case": no arrow is needed to tell a critic what the user refused. Said to all, everybody at work hears it at once; written in the chat of one square, those who work there do; the others read either with their next call.
- What comes to `block.end` finishes the run at once, whatever is still at work; so a parcel does not go to the end and to somebody who is to look at it at the same time.
- Everything lies in the tab's folder: `workflow/runs/<n>/input/` the files of the task,
  `workflow/runs/<n>/call-<id>/` those of each call, `run.json` the course of the run. Earlier versions stay.
- An edit of the file during a run counts from the next start.
- A run works in the project and the branch the tab looked at when it began, wherever the tab looks later: its commands, the measures of its tools, its participants. When that project or branch is not there any more, the step that needs it stands and says so.
- When Focus is closed, or updated, and opened again, its runs stand as they stood: one that waited for the user waits on, without starting anybody; participants that were at work take their calls up
  again by themselves, in the same conversations; what stood still stands. You have nothing to do about it. The time Focus is closed or the computer sleeps is not counted.
- When a tab that was closed is opened again, or one comes from an archive, a run that waited for the user waits on there too and takes the answer at once. One whose AIs or programs were at work is interrupted there; so is one that could not go on by itself (`workflow_state` says why). What was given stays; `workflow_resume()`, at the
  user's word, or "Go on" in the frame goes on with it. A participant whose conversation is not on this computer begins a new one and gets its call whole, with the task and what it gave last.

## The case

Everything that is said of the work goes with it from the beginning to the end, by itself: what the user said, the versions of the work, the remarks on it and what became of each. Every call of an AI begins with it: the user's words by numbers, the version that lies there,
what is open, what the user let be. So nobody checks against a number the user has given up long ago, and nobody asks again for what they refused.

```ts
const model = block.parcel("Model", { text: true, files: 1, kind: "model" });
const measured = block.review("Measured", { of: model }), faults = block.review("Faults", { of: model }), clean = block.parcel("Clean", { text: true });
const tests = block.code.reviews("measures the model", { tool: "mesh", files: [model], gives: measured });
const judges = block.team([max, eve]).does("judge the model", { shows: [task] });
block.arrow(makes, tests, model); block.arrow(tests, judges, measured);
block.arrow(judges, makes, faults, { rounds: 3, then: turns }); block.arrow(judges, turns, clean);
```

- `block.review(name, { of: work })`: what is said of a work. Its giver puts each thing it found into `points` of `workflow_give`, by itself, with the place; Focus gives it a number and follows it: open, mended, disputed by the author, no fault, allowed by the user. Remarks are taken with
  whatever parcel a judge gives, with [Clean] too. The author answers each with "mended" or "disputed, because…" and closes none: whoever judges looks again. Say in the prompts what is worth a remark, not how to number it.
- **A program only writes a review; behind it stands an AI that judges.** `block.code.reviews` measures and says what it found, and goes one way, to an AI that looks at the work: that one decides what of it is a fault, with the task and the user's words before it. After an edit the user asked for as well: the
  same check, then the same judges.
- **Only a gate sends work back by itself**, and only for what is a fact of code whoever looks: a test fails, it does not build. `block.code.gate(what, { command, back, on })`: when it finds something that is open the work goes back with `back`, else on with `on`. Both are `block.review` of the same work and hold the same (files, kind), only their names differ. `on` means "it goes on", not "all is well": what the author disputes goes on to
  whoever judges, and so does what was found earlier and could not be looked at this time. When the rounds are used up the judge gets `back` itself. So call `on` a report, not "Tests pass", and tell the judge what to do when `back` comes. No AI closes a fact, only the check itself, or the user who says why it is right as it is. A program that did not end in time or could not look says nothing of the work: the call stands, no round is spent.
- **Do not guard in a scheme a number the user may raise on the way** (triangles, a length, a size): measure it and leave it to the one who judges. "5000, a little more is fine" is weighed by an AI, a condition in your code would send the work back against the user's word.
- What a program of a check gives:
  - `tool`, without `exit`: Focus reads its answer.
  - `command`, without `exit`: Focus reads itself which tests or lines failed: node, Jest, Vitest, Mocha, pytest, unittest, Go, Rust, Gradle, .NET, PHPUnit, RSpec, CTest, TAP, TypeScript and compilers that name a place. Of anything else it knows the exit code alone, then write `exit`. The code has to be that of the tests: a script like
    `jest | tee log` ends with the code of `tee`. A test that failed is mended when it is named as passed, or when the whole command ended with code 0 and all of its words are there; else its remark stays open as not looked at.
  - `exit` or `run`: `{ text, points: [{ what, where }], checked, files }`; no `parcel`, Focus knows where it goes. `throw` when it could not look at all: the call stands, nobody is sent back.
- A finding is known again in the next version by its words without the numbers; when that is not enough: `check` (which of your checks), `key` (which place, no numbers), `value`, `limit` and `worse: "more" | "less"`, `cause` (what an error says: with another cause it is another trouble). At a gate `hard: false` makes one advice instead of a fact.
- `checked: ["holes", "size"]` names the checks that were really done: what one of them does not find any more is mended. When all is well: `{ points: [], checked: ["json"] }`; without either Focus takes it that nothing was looked at. `points` without `checked`: all were done. Did it stop halfway, name only those it got to; what the others found before stays open.
- How remarks are answered, by their numbers: the author `points: [{ id: 2, state: "fixed" }, { id: 3, state: "disputed", why: "the task asks for it" }]`; a judge, with [Clean] too, `[{ id: 2, state: "fixed" }, { id: 3, state: "nofault", why: "he is right" }]`, and of a fact only advice, `[{ id: 1, state: "open", why: "let it be, it is the old date" }]`.
- **A check of a work is one square**, and one square of judges stands behind it: what it found is known again there. An edit the user asked for goes back to the maker and down the same way, not through a second set of checks.
- AIs that judge together (`block.team` that gives remarks) first say each what they see alone; it is opened to all of them when everybody has spoken. From the second round on the open remarks and what the maker says of its work are not in their call but in the file of the case, named there: they look first, then read what was to be mended.
- The whole case, as it stood at a call, lies beside the folder of that call: `case-103.md`.

A gate with code of its own, two who judge, the user decides:

```ts
export default (flow) => {
  const block = flow.block("Catalogue");
  const task = block.input("Task", { text: true }), data = block.parcel("Catalogue", { text: true });
  const failed = block.review("Not readable", { of: data }), report = block.review("Report", { of: data }), faults = block.review("Faults", { of: data });
  const verdict = block.parcel("Verdict", { text: true }), edit = block.parcel("Wishes", { text: true }), done = block.parcel("Accepted");
  const write = block.ai("codex", { name: "Ira", prompt: "Give [Catalogue], the catalogue of [Task] as bare JSON." }).does("makes the catalogue", { shows: [task, data] });
  const check = block.code.gate("reads the JSON", { back: failed, on: report,
    run: (call) => {
      const now = call.last(data);
      if (!now) throw new Error("There is no catalogue.");
      try { JSON.parse(now.text); } catch (e) { return { text: String(e), points: [{ check: "json", key: "parse", what: "It is no JSON", cause: String(e) }], checked: ["json"] }; }
      return { text: "It is JSON.", points: [], checked: ["json"] };
    },
  });
  const prompt = "Hold every price and item of [Catalogue] against [Task]. Give [Faults] or [Verdict]. When [Not readable] comes, the attempts are used up: say in [Faults] what is in the way.";
  const judges = block.team([block.ai("claude", { name: "Leo", prompt }), block.ai("gemini", { name: "Eva", prompt })]).does("judge the catalogue", { shows: [task, data] });
  const reads = block.person.does("Decide", { shows: [data], main: data });
  block.arrow(block.start, write, task); block.arrow(write, check, data);
  block.arrow(check, write, failed, { rounds: 2, then: judges }); block.arrow(check, judges, report);
  block.arrow(judges, write, faults, { rounds: 2, then: reads }); block.arrow(judges, reads, verdict);
  block.arrow(reads, write, edit, { button: "Change it" }); block.arrow(reads, block.end, done, { button: "Accept" });
  block.result({ main: data });
};
```

## Those who look on

Checks that send the work back cost it time, and much of what they send back the user would have let be, or would have thrown away together with the whole. So there are two ways to check, and a scheme may have both:

- **one after the other**: a checker stands on the way and returns the work (`block.arrow` back with `rounds`, a gate, a join): "The case" above. For facts, and where a fault would spoil all that comes after it;
- **side by side**: the work goes on at once, and somebody looks at it beside the way:

```ts
const form = block.stage("Form"), maker = form.ai("codex", { name: "Maker", prompt: "..." }), eye = form.ai("claude", { name: "Eye", prompt: "You look at a 3D form as its future owner would." });
const makes = maker.does("builds the form", { shows: [sketch] });
eye.watches(shape, "compares the form with the sketch", { shows: [sketch] });
```

- `watches` is no square on the way: no arrow leads to it or from it, and it gives one thing alone, its remarks. It is called with every giving of the parcel but the one that ends the run, looks only at the newest, and takes a place among those at work only when the work itself
  needs none. Of what it is called with a program may have made pictures first: `eye.watches(pictures, "...", { of: shape })` - called by the pictures, its remarks are on [Shape].
- Focus tells it how to remark, its prompt need not: a flag for the user of at most six words ("square steering wheel"; longer ones are not taken), and apart from it, for the one who mends it, all that is needed to do it right. In the scheme
  a small card beside the step shows who looks there and the flags, with a raised hand; a click opens the whole.
- Who looks on does nothing else in the scheme, and begins anew at every call. Take another kind of AI than the one that made the work, one or two to a step, and none where the user looks at once anyway (sketches).
- Nobody who makes a later part is told of the flags: whether the work goes back is the user's to decide.

**Going back.** In a scheme with those who look on every square of the user's has the button "Go back…", and so has every raised hand: a list of all the stages behind, each with its flags and with what the user said there. They tick what is to be mended, write what
is wrong, choose the stage, and everything from it on is made once more; no arrow of the scheme is needed for that. What is not made anew yet stands pale, as it was the last time. Whoever makes a part again reads first of all: what the user says now, what was wrong there and must
be mended (what they ticked, and their own earlier words), and the other flags for information. "Redo and forget the later stages" does away with all that was made, said and remarked from that stage on, and its AIs begin with a clean memory: for when the
remarks themselves led astray. "I don't know where the mistake is" leaves it to the one who leads to find the stage. So do not build long ways back through a scheme with `button`s; a way back to the maker of the same stage ("Draw others") is fine.
A stage is where one goes back to: one thing that is made, and all that belongs to it.

## Stages

A long scheme is told in stages. The user sees them one under another, each folded to a line with its number, its name and who works there; the one where the work is opens by itself, and folds when it is done.

```ts
block.stage("Sketch");
const draws = artist.does("draws"), looks = critic.does("checks"), picks = block.person.does("Choose a sketch");
block.stage("Model");
const models = modeller.does("models"), tests = block.code.reviews("looks for holes", { gives, command, exit }), judges = critic.does("checks the model");
block.stage("Edits");
const turns = block.person.does("Turn the model");      // what they return goes up to "models" and down through the same checks
```

- Stages are for schemes of more than six squares; a smaller one has none.
- A stage ends with something that can be shown and accepted: a sketch is chosen, a model has passed its checks, a chapter is written. Usually there are 2 to 5 stages of 3 to 6 squares. A stage of one square is a sign that the
  border is in the wrong place.
- A circle of corrections (an arrow back with `rounds`) lies whole inside one stage: who makes, who checks, who sums up.
- The user's square that accepts the result is the last one of its stage; its button leads into the next.
- A check by a program, whoever judges it and the summing up of remarks stand in the stage of what they check.
- Divide by results, not by participants.
- A stage is named by its result, with a noun: "Sketch", "Model", "Edits".
- Declare the squares stage by stage, from the top down; the arrows may stand wherever it is convenient, and lead from any stage into any. A square that is added later goes under the line of its stage, not to the end of the file.
  `workflow_open` lists the stages with their squares: look there whether each is where it belongs.
- There are no stages inside a "for each".

With stages every square is in one: the first `block.stage` stands before the first square. Parcels belong to none, participants to the block they are declared in ("Where an AI lives").
A stage may have squares, stages of its own, or both, up to three deep:

```ts
const lead = block.ai("claude", { name: "Olga", prompt: `...` });            // in every stage
const model = block.stage("Model");
const modeller = model.ai("claude", { name: "Ann", prompt: `...` });         // in "Model" and all that is inside of it
const shaped = model.stage("Shape", (shape) => {
  const critic = shape.ai("gemini", { name: "Max", prompt: `...` });         // here only
  const makes = modeller.does("shapes"), checks = critic.does("checks the shape"), accepts = block.person.does("Accept the shape", { shows: [form] });
  block.arrow(makes, checks, form);
  block.arrow(checks, makes, wrong, { rounds: 3, then: accepts });
  block.arrow(checks, accepts, fine);
  return { makes, accepts };                                                 // what the arrows from outside need
});
const paints = model.stage("Colours", () => modeller.does("paints"));
```

With a function the stage holds what is told in it, and the squares told after it belong to where one was before; what the function returns comes out. Without one, `const shape = model.stage("Shape");`, everything told after the line belongs to it until the next stage.
A border inside a stage pays when there is something of its own to accept there, or an AI that is needed nowhere else.

The run goes along the arrows as ever, the stages are for the eye. When the work returns to an earlier stage, that one opens again, and the ones below are marked as an earlier round until it comes to them.

## The result

At its end the scheme shows what the work came to: the main thing large (a model is turned with the mouse, pictures, clips, sounds, texts and tables are shown there too), the others in a row under it, the way
through the stages with the user's choices and corrections, and the last words of those who checked. Focus finds the things itself: the main one is what the last parcel holds; if that is a mere sign or a word of the
user, the work it speaks of, a model or a clip before the pictures taken of it. Beside it stand the last versions of the other parcels with files, not the input, not what sent the work back, not a series of
which one was chosen. When that is not what the user came for, name it:

```ts
block.result({ main: model, also: [chosen, shots] });   // parcels of the block that hold something; also: [] - the main one alone
```

- Give the files names a person understands: they stand under the pictures.
- The first of several files is shown large, a model or a clip before pictures.

## Work on a project

- To keep the work apart from the user's own, call `open_branch` first: the tab then stands on a copy of the project of its own, and so do the participants.
- Name the project's folder (and the branch) in the text of the task. The AIs of a run may open the tab's folder and the project of the tab;
  for anything else their programs ask the user.
- They change the project's files where they are. The parcel holds a description and the changed files: Focus keeps a copy of them as they
  were at that moment. `const patch = block.parcel("Patch", { text: true, files: [1, 30], kind: "code" })`.
- Tests and programs are best run by a square without an AI, see there. When an AI runs them, say in its prompt what to run and what to give for a failure. An AI's program may ask the user
  for permission, as it does in the chat; the call waits for the answer.

## Your own code

```ts
const fs = require("fs");
draws.onCall(async (call) => {
  try { return `Colours of the brand: ${fs.readFileSync("brand.txt", "utf8")}`; } catch { return ""; }
});
draws.onGive(async (call, given) => given.files.every((f) => f.name.endsWith(".png")) ? undefined : "PNG files are needed.");
```

- `onCall` adds a note to the call: a string, or `{ note, refs }` where `refs` are paths of files to look at: of the tab's folder, the project or the scheme's folder, others are not handed over. If it fails, the call is made
  without the note and the one who leads the run is told.
- `onGive` returns a string when the parcel is not to be taken: the AI reads it and gives again. Nothing returned: taken.
- `call`: `{ id, n, came, last(parcel), all(parcel) }`, `n` — which call of this square it is. `last` and `all` take the parcel or its name; `last` gives
  nothing if it has not been given yet. `came`, `last`, `all` and `given` are `{ parcel, text, files: [{ name, path, kind, size }], round }`, `parcel`
  being the name. `before(parcel)`: the same of the last finished run of this workflow in the tab: what was there yesterday.
- The code reads files of the tab's folder, which is its current folder, and nothing outside of it. It computes with `require` of fs, fs/promises,
  path, crypto, zlib, util, url, buffer, assert. It writes nothing, starts no programs and has no network: that is work for an AI.
- `onCall` has 2 minutes, `onGive` 45 seconds.

## The scheme's own folder

Scripts, rules, samples that a scheme needs at each run lie beside its file in a folder of its name: `Check.ts` and `Check/`. In the code it is `flow.folder`, in a command `{folder}`:

```ts
makes.onCall(() => ({ note: fs.readFileSync(`${flow.folder}/rules.md`, "utf8"), refs: [`${flow.folder}/samples.png`] }));
const tests = block.code.does("measures", { command: ["python", "{folder}/measure.py", "{files:Model}"], in: "tab", exit });
```

- In your code write `flow.folder`, in a `command` always `{folder}`, never a path of your own: a run takes a copy of the folder at its beginning, and both lead there. So an edit of a script counts from the next start, as an edit of the scheme does.
- The file and its folder belong together: whoever copies the scheme copies both. `template_save` and opening a template do so by themselves.
- Nothing else goes along. A scheme that names another folder under `workflow/` breaks in the next tab, and a run takes no copy of that one: the build warns of it.
- Only files and folders may lie in it, no links. A scheme cannot be called "runs": the runs lie in that folder.
- The run's copy is not to be written to: what a program or a participant makes goes into the call's folder. A file of the copy that was changed or deleted Focus brings back from the folder beside the scheme, if it is still
  the same there; else the call stands, and you are told which file is to be put where, or which one is to be taken away. Then `workflow_answer(call)` makes the call again.
- What belongs to one task alone is not for this folder: it comes with the input.

## Together

Two or more AIs solve ONE task together and hand over one result: a sketch made by two, remarks agreed on by three. Each of them answers for all of it: everybody goes through all the points at once, and what they
differ on they settle together. They do not divide the work, and the scheme does not divide it for them.

```ts
const pair = block.team([anna, vera], { messages: 12 });            // the first one hands over the result
const critics = block.team([lev, eva, mark], { gives: eva });        // or the one that gives names
const makes = pair.does("make the sketch", { shows: [task] });
const talks = critics.does("discuss the sketch", { shows: [task, sketch] });
```

- A team is a participant like any other: its squares have arrows, valves, `shows`, `onCall`, `onGive`. One call goes to all of them at once, one parcel comes out. There may be any number of teams in a scheme, an AI
  may be in several of them and have squares of its own.
- They hear only each other, in the chat of that square: not the other teams, not the chat of the tab. The one who gives writes the files of the result, in the call's folder;
  the others look at them and say in the chat what is to be changed.
- The one who gives says in the chat what it is going to give; the parcel is taken once each of the others has agreed, or when the `messages` of the call are used up (20 without it; from one for each to 60): then its text says
  where they differ. A word of the user in that chat sets the agreement back: they agree anew. Focus tells them all this, and that nobody takes a part.
- `enough: 1`: so many of them do when the others are at their usage limits for more than ten minutes. The call goes on without those by itself, and everybody who gets the parcel reads who was missing. Without it the call waits until
  the limit renews or the one who leads says `without`. Right for judges, where one pair of eyes now is better than two in three hours; not where the work needs all of them.
- **The prompts give nobody a part or a side of the task.** They may differ in experience and in temper, never in the share of the work; the task and what to look at is the same for all, best the same text (a const). Against mere
  nodding: each says an opinion of their own with a reason on every point before agreeing, and agrees only after having looked at the whole result.

  | Wrong: each has a piece, nobody sees the whole | Right: one task, several heads |
  |---|---|
  | Anna: "You mind the form of the sketch." Vera: "You mind the materials." | both: "Is the sketch what [Task] asks for? Go through form, materials, colours and whether it can be made, point by point." Anna: "...You have made costumes for the stage for twenty years." Vera: "...You are hard to please: you look for what will fall apart." |
  | Lev: "Write chapters 1 to 3." Eva: "Write chapters 4 to 6." | both: "Write the text of [Task] together: agree on every chapter before it is written, read every line of the other." |

- **When the task is to be cut into parts, that is another scheme**, not a team: first a square of one AI that divides it and gives one parcel, the plan with all the parts in it (one call gives one parcel).
  That parcel goes by an arrow to each of the squares that do a part, [Plan] to "writes the server" and [Plan] to "writes the page"; each of them gives a parcel of its own, [Server] and [Page], and a square of code or of an AI
  puts the two together. When there are many parts alike, the plan goes to one "for each" instead, see "For each". A team may stand in any of those squares: then it solves that part together.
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
block.arrow(looks, draws, redo, { button: "Do again by my remarks" });
```

- After a return the maker gives just the marked things under the same names; anything else is refused with the names that are asked for. The others stand, nobody makes or checks them again:
  the parcel goes on whole, its new files are marked (`given.fresh`, "new" in the frame, "(new)" in the calls). Called for any other reason, the maker gives the whole series.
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
block.arrow(reads, chapters, redo, { button: "Do again by my remarks" });
```

- The things are the files of the parcel `of`; if it has none, the lines of its text, one thing in a line. Say so in the prompt of the one who makes the list: "one chapter in a line, nothing else".
- Inside, `one` is what `block` is outside: `one.start` gives the thing, what comes to `one.end` is its outcome. If that is a mere sign ("Fine"), the answer of a `one.join` or a refusal that went past its valve, the outcome is the
  work it speaks of; what was said with it stands beside the work, in `note` and in the line of the thing. Valves count for each thing alone. The squares are told inside the function; they may show parcels from outside. A participant told outside works on all the things, one told with
  `one.ai(...)` on a single one: every thing gets an AI of its own, whose program is closed when the thing is through.
- `atOnce`: so many things side by side (1 without it). An AI does one call at a time, so give it as many `copies`: "Ann", "Ann 2"; a thing stays with the copy that began it. `memory: "item"`: a new
  conversation for each thing. Do not let several change the same files of a project at once.
- `chapters.all` holds what came out of every thing in order: its files (words alone become a file), a line for each in the text; in your code `given.parts`: `[{ key, text, files, note }]`. A `revise`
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
const builds = block.code.does("builds the page", {
  command: ["python", "{folder}/page.py", "{file:Text}"], in: "call", timeout: 600,
  exit: (call, ran) => (ran.ok ? { parcel: page, files: ["page.html"] } : { parcel: broken, text: ran.text }),
});
```

- It is a square like the others: arrows, valves, several ways out. A circle through it needs a valve or the user, as always.
- What it says **of somebody's work** goes by `block.code.reviews`, what is a plain fact of code by `block.code.gate`: see "The case". `does` is for work: joining, converting, counting.
- `run` and `exit` are your code, shut in like `onCall`. They return `{ parcel, text, files }`; `files`: names of files in the call's folder, or `{ name, text }` for small new
  ones, Focus writes them.
- `command` is started by Focus itself, without a shell: the program and each of its words apart, no pipes, no `&&`. `{dir}` is the call's folder, `{file:Patch}` the first file of the last
  [Patch], `{files:Patch}` all of them, `{folder}` the scheme's own folder. `in`: `"project"` (without it), `"tab"` or `"call"` (its own folder). `timeout` in seconds. `ran`: `{ code, ok, timedOut, seconds, text, cut }`, `text`
  what it said, up to a million signs from its end (`cut`: it was more), the whole is `output.txt` in the call's folder. Give on only what the next one needs of it: `ran.text.slice(-3000)`.
- **A check of your own**: the program prints what it found and which of its checks it did, `exit` hands it on:

  ```ts
  const tests = block.code.reviews("looks for faults", { command: ["python", "{folder}/check.py", "{files:Model}"], in: "tab", gives: measured,
    exit: (call, ran) => { const said = /^REPORT (.*)$/m.exec(ran.text); if (!said) throw new Error(ran.text.slice(-1000)); const { points, checked } = JSON.parse(said[1]); return { text: ran.text.slice(-3000), points, checked }; } });
  ```
- **Several checkers, one answer.** `block.join` waits for one answer of every square whose arrow leads to it and puts all their words together under their names. It has two forms:

  ```ts
  // marks: every checker marks in the same series what is to be made again, or nothing; one thing marked by two goes back once
  const fit = block.parcel("Is it the task", { pick: [0, 5], of: sketches, text: true }), able = block.parcel("Can it be made", { pick: [0, 5], of: sketches, text: true });
  const sums = block.join("sums up the remarks", { some: redraw, none: ready });      // redraw = { revise: sketches, text: true }, ready = { text: true }
  // words: every checker has two ways into it, one parcel that refuses and one that says all is well; the parcel it chooses is its vote, both checkers may give the same two
  const bad = block.parcel("Faults", { text: true }), ok = block.parcel("Checked", { text: true });
  const joins = block.join("sums up the tests", { some: mend, none: clean, reject: [bad], pass: [ok] });
  block.arrow(eva, joins, bad); block.arrow(eva, joins, ok); block.arrow(leo, joins, bad); block.arrow(leo, joins, ok);
  // out of it lead two arrows as well: back to the one who makes, with a valve, and on
  block.arrow(joins, makes, mend, { rounds: 3, then: turns }); block.arrow(joins, turns, clean);
  ```

  `some` goes on when anybody marked or refused, else `none`. What the words say decides nothing: "all fine" written in [Faults] is a refusal, so say in the prompts which parcel means what. What comes with `context: true` has no
  vote. In the form with marks `pick` begins at 0, else a checker cannot say that all is well. Files that a checker put beside its words, or gave in its parcel, go along (`given.along`).
  An answer that is missing, or one about an earlier version of the work, stops the call, and you are told whose: everyone who checks has to get every new version. Inside a "for each" it is `one.join`; there the checkers need a
  parcel in common, it is what comes out.
- **A precise tool.** Focus brings along tools that measure what neither an AI nor the user sees surely, and answer the same way every time. `tool_help()` lists them, `tool_help("name")` tells what one takes and what
  can be turned on, off and set in it. Look there before you write a check of your own.

  ```ts
  const check = { tool: "mesh", files: [model], set: { holes: false }, gives: measured };      // measured = block.review("Measured", { of: model })
  const tests = block.code.reviews("measures the model", check);
  block.arrow(tests, judges, measured); block.arrow(judges, makes, faults, { rounds: 3, then: turns }); block.arrow(judges, turns, clean);
  ```

  `files`: parcels, of whose files it takes those it can use; `"{file:Model}"` the first file of [Model], `"{file:Model:game}"` that of one sort of its files; `"{folder}/colours.json"` one of the scheme's own; `"role={files:Sketch}"` where it takes several sorts of files.
  `set`: only what is different here; turn off the checks that do not matter for this thing (a piece that is never seen from behind may have holes). The numbers of the whole project lie in `focus-tools.json` in its folder,
  `{ "mesh": { "stretch": { "most": 2 } } }`, those that go with the scheme in a file of that name in the scheme's folder; what the square says is the strongest.
  `block.code.does` with a tool chooses the way itself, `fault: broken, pass: sound`; take it for what is no judgement of a work, such as a file that has to be made anew. `fault` goes on when something has to be mended: the words, and the pictures of the places, as its files or beside the words. `pass` when nothing has: what the tool made, else what it was given. `look`, if you name it, is a third
  way, for what somebody has to look at and for "not all could be checked"; without it that goes by `pass`, and the words say so. To choose by yourself: `exit: (call, report) => ({ parcel, text: report.text, files: report.files })`
  instead of the three; `report`: `{ verdict: "fault" | "look" | "partly" | "clean", found, unchecked, facts, files, images, text }`, `found`: `[{ check, as, measured, limit, n, where, place, shot }]`.
- **A model is read without Blender.** `measure` tells its size, parts, triangles and bones, whether two files are the same thing (`other=` the second one: .blend, .fbx and .glb of one model say so, a part that was moved is named),
  how far one part is from another or from a body, cuts, what is hidden; `photo` shows it to an AI, `show` takes the pictures a person is to choose or accept by (quick ones while it goes round, `preset: "final"` for the main shot), `mesh` finds the faults of its mesh, `uv` those of its UV and textures, `unwrap` lays its UV anew or puts its islands closer, `bake` takes the relief, shade, edges and parts of a heavy model onto the maps of a light one and compares both, `swatch` makes drawn pictures of materials seamless and says whether they still read when small, `lay` puts them on the model part by part, `layers` shows its maps one by one and under a small lamp and says where the wear lies, `lods` makes levels for a distance. So no prompt sends an AI into
  Blender to measure or to look; Blender is for the step that changes the model.
- **Blender for many.** The tools that work in Blender share one that Focus starts at the first need, keeps between the calls and closes when nobody has needed it for three minutes. So nobody opens it anew for each step: call such a tool in every
  round and for every thing of a "for each". A script of your own goes there too: `{ tool: "blender", files: ["{folder}/build.py", model], exit }`. A participant that has to run its scripts itself gets `allow: ["blender"]` and is told in its prompt to use
  `tool_run("blender", …)`. For another heavy program (a game engine, a renderer) write a first square that starts it and a last one that closes it, and lead every way out of the block through that last one.
- Participants have `tool_help` and `tool_run` too. What must be checked each time is a square, not a request in a prompt: a square is never forgotten.
- On the scheme, in the calls and in what you read such a square stands under the name Focus. No participant may have that name.
- Name a program by its name (`"python"`), not by a full path: the user may go on with the tab on another computer, where it lies elsewhere. One that is not found by its name (Blender, Unity) is looked for by a script in the
  scheme's folder, which knows its usual places and starts it.
- It runs at once, the user is not asked: the command stands on its square. So name what the job needs and nothing that deletes or sends what the user did not speak of.
- If it fails (no such program, an error in your code), the call stands and you are woken: correct what is wrong outside, `workflow_answer(call)` runs it again.

## Leading a run

- `workflow_start(name, text, files)`: the task in the user's words and the files the input asks for; `again: true` repeats the last task.
  `max_calls`: at most so many calls of its AIs, then the run stands and you are woken: for a long one whose price nobody knows yet.
- **The board**: those at work do not see it. What they are to look at there you name by a reference in the words themselves, with its id from `board_get`: `The hero looks like [board: picture «hero.png» #i7], the prices are in [board: table #i9]`.
  Focus takes those very items off the board as they are at that moment and lays them beside the words as files: a picture as it is, a text or a table as text (`.md`), a frame, shapes or arrows as a picture of them with their words; of a frame also each
  picture that lies in it. What is changed on the board later does not reach the run. So it goes in `workflow_start`, `workflow_tell`, `workflow_answer`, and in what the user writes at their squares. One reference for each thing: name single pictures rather
  than a whole frame, and say in words what each is for. An item that is not there is refused, nothing is passed on then.
- **Several tasks for one scheme** ("a lamp, a chair and a table"): one `workflow_start` for each, with a `title` of one to three words. They go on side by side as copies of the scheme, each with its AIs, its files, its place among the tabs above the
  scheme; the user sees the AIs with the number of the copy (Elsa-2). They all begin at once; how many AIs work at the same time is another matter, see the next point. Copies do not see each other: a common sample or style goes into the task of each. A start with the title of a copy that is over takes its place.
  In the chat say which copy you speak of: "Boots: ...". For parts of one work that come together at the end take "for each" instead.
- **How many AIs work at once**, over all the runs of the tab, is counted by program: 3 ChatGPT, 3 Claude, 3 Gemini, 3 Grok and 2 programs of the scheme's own squares when nobody said another number; `workflow_places(chatgpt, claude, gemini, grok, programs)`
  changes it, without numbers it tells how it stands. A square takes a place for each of its AIs while they work, all of them or none, and gives them back with its parcel; what waits for the user takes none. Who finds no place waits, and whoever
  asked first goes first.
  - With less than 2 GB of memory free on the computer a call that becomes due while others are at work waits too, and begins by itself. What becomes due while nobody is at work always goes: all such calls together, each with all the AIs it needs.
  - A participant near the usage limit of its account is told to bring its call to an end, then stopped, then switched off, at the same percents as the AIs of the chat; it goes on with the call when the limit renews.
  - `workflow_open` says what one run needs at its peak. An AI lives in its block and in all that lies inside of it, so those of the blocks around count together with a block's own: a ChatGPT in the outer block and two in a stage are 3.
  - "Let three of them work in parallel": the peak of one run times 3, for every program. Is that a lot for the user's computer or their limits (each AI is a program of its own, and each spends a subscription), tell them the numbers and ask before
    you set them.
  - Fewer than the peak of one run is refused: such a run could never go on. Explain it to the user in plain words: which block needs them, who they are, what the least is.
- Calls are numbered by the run: 101, 102, … in run 1, 301, … in run 3; those inside a "for each" have long numbers, 1020001.
- The user decides at their square in the frame. When they tell you the decision in the chat, pass it on:
  `workflow_answer(call, message, parcel, text, files, pick)`, `message` being the number of their chat message, `pick` the numbers of the chosen files, from 1. For a parcel of words alone `files` are those
  the user put beside them.
- **What the user says of the work while no square waits for it** (a change, a wish, "let it be") goes to the runs at once: `workflow_tell(runs, quote, text, files, item, allow)`. `quote` is what they wrote, word for word: it weighs as much as the task. Your own `text` beside it says what is meant; alone it guides, but allows
  nothing. Those at work read it at once, and nothing made without knowing it is taken; the others read it with their next call. `item`: one thing of a "for each". `allow`: the numbers of the remarks (`workflow_state` lists them) they let be with these words; for what a gate found that is the only way but mending. What the words mean you say, Focus only looks whether the user wrote
  them; the user sees in the chat which remarks you named. An interrupted run is told only when `runs` names it. Do not
  make a number of a soft word.
- **Back to an earlier part**: `workflow_back(to, message, text, must, forget, run)` makes everything from that stage on once more. Only at the user's word, `message` is their chat message that says so; `workflow_state` lists the stages behind and the
  flags of those who look on, `must` names those that have to be mended. When the user pressed "I don't know where the mistake is", Focus wakes you with what they wrote: look at what came out of each stage, find the earliest one where it went wrong, and go
  back there without asking. It works in every scheme that has stages, those without anybody who looks on too.
- **Your opinion**: at a square with `lead` Focus asks you as it opens. Look at the pictures yourself, hold them against the task and the user's words, then `workflow_suggest(call, parcel, pick, text)`: what you would take, and why in a sentence. Do it at once: the time begins with it.
- You are woken when the run ends, is stopped or a call stands, and when a square of the user's opens that says `tells: true`: get ready what the scheme or the task wants for it. Then the reason says what to do:
  - the participant cannot go on or gave nothing: `workflow_answer(call, text)` tells it how to go on. Participants are told to ask you for whatever they miss or do not understand, and they see only their calls: a thing from another tab, an earlier
    version, what the user meant. Find it yourself and answer with the full paths of the files (`text`), or put them into the folder of the call; ask the user only when you cannot find it;
  - some of a team cannot work now (a limit) or say nothing, and waiting makes no sense: `workflow_answer(call, without: ["Max"])` goes on without them;
  - the call could not be made, or its program stopped: `workflow_answer(call, text)` makes it again;
  - the run has made as many calls as `max_calls` lets it: ask the user; `workflow_answer(call, text)` gives it 5 more;
  - the scheme's own check (`onGive`) fails: correct the file, `workflow_stop()`, `workflow_start(name, again: true)`. The run keeps the scheme it began with.
- Focus's words on the course of a run (it began, waits for the user, stands, is at a limit, was stopped) reach only you: the user sees that on the scheme, their chat stays free of it. Do not repeat it there;
  write when they have to do or to know something the scheme does not show, for example why it stands and what you did about it.
- A parcel that was refused for its contents is not your business: its giver reads why and gives again.
- `workflow_state()`: where the run is, its parcels and files; of several each in a line and whole the one that waits for somebody, `run` names another. `workflow_stop(run)`: ends it, the files stay.
  `workflow_resume(run)`: goes on with an interrupted one, at the user's word; after a restart of Focus runs go on by themselves, those that wait for the user in a tab that was closed or came from an archive too. `run` is needed when there are several.
- `workflow_close(runs)`: takes runs that are over off the row, several at once; their files stay. "Close the ones we have taken and make these": the runs are named by their titles, you do not know which results the
  user took unless they said so. Then one `workflow_start` for each new thing, with its own `title`; a new run goes by the scheme as it is now.
- Show results outside of the squares with `result_windows(files, labels)`: stages side by side, before and after.
- `workflow_state()` also tells what was said last in the chats of the open squares, by the AIs and by the user.
- A run spends the user's limits on every AI in it: few AIs, small valves. The form of what is given (names and number of files, a quote that stands in its source) is checked in `onGive`, not by one more AI; whether it is good is not for `onGive`.
