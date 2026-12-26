# Workflow — how a scheme is written

A workflow is a plugin of Focus: a file `<name>.ts`. It declares one block: who works in it, which parcels they hand to each
other, along which arrows. Focus builds the file, draws the scheme in the Workflow frame and runs it. An AI of the chat writes the file and starts
the runs; the AIs of the block are started by Focus for a run and end with it.

## Where the files lie

Focus looks for a workflow by its name in three folders, in this order, anew each time: a file put there is found at once, without a restart.

| Folder | What is in it |
|---|---|
| `workflow/` of the tab's folder | schemes of this tab alone: a task's own scheme, a change to try |
| `%APPDATA%\Focus\plugins\workflow\` (macOS: `~/Library/Application Support/Focus/plugins/workflow/`) | the user's own: in every tab and in the menu "+" → Workflow. Put a scheme here when the user wants to keep it. Updates of Focus never touch it |
| the folder of this file, `en/` and `ru/` | those that come with Focus: working sources to read and copy from. Do not edit them here, an update brings them anew |

The names in the menu are the names of the files. `workflow_open()` without a name lists what is there now, with the full paths.

Do not begin from nothing: find the ready scheme that is nearest to the task, copy it, change the copy.

## Order of work

Read this → write the file → `workflow_open(name)` after each edit (the scheme, or every error with its line) →
`workflow_try` (played through without AIs, spends nothing) → show the user the scheme → `workflow_start` when they say so.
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
block.ai(kind, { name, prompt, model?, effort? }): Participant   // kind: "claude" | "codex" | "gemini" (codex is ChatGPT)
block.person: Participant                       // the user
block.arrow(from, to, parcel, options?)

participant.does(what, { shows? }): Square      // one thing it does; an AI may have several squares, it remembers all its calls
square.onCall(async (call) => note)             // your code before an AI's call
square.onGive(async (call, given) => complaint) // your code on what was given

content = {
  text?: true,                                  // the parcel must have words
  files?: number | [least, most],               // so many files; a number is exact
  kind?: "image" | "model" | "video" | "audio" | "code" | "any",   // what the files are
  pick?: number | [least, most], of?: Parcel,   // instead of files: so many chosen out of that parcel
}
arrow options = {
  rounds?: number, then?: Square,               // the valve, see below
  context?: true,                               // brings the parcel along, wakes nobody
  button?: string,                              // the text of the user's button; the parcel's name without it
  back?: true,                                  // only when an error asks for it
}
```

- `prompt`: who it is and how it works, for all its squares. It is all the AI knows besides the parcels: write criteria, order, what not to do.
  Name parcels in square brackets, `[Task]`. Do not explain Focus or the tools: Focus does.
- `model`, `effort`: only when the user asked for one.
- `what`: a few words for the drawing, not instructions.
- `shows`: parcels laid before the square as they are at that moment. The user's square needs them to see anything.

## How a run goes

- An ordinary arrow wakes its square. A square is called when something that wakes it has come and nobody above it is still working, so
  two arrows into one square wait for each other. One call: one parcel given, along every arrow that carries it from there.
- Several parcels out of a square are its choice (an AI gives one of them, the user presses one of the buttons).
- An arrow to a square above closes a circle. A circle needs the user in it or a valve: `{ rounds: 3, then: check }` on the arrow that
  returns the work means it is done 3 times at most; the third refusal goes to `check` instead. The user's own return starts the count anew.
- What the user refused must reach the critic too, else it will ask for the opposite: one more arrow with `context: true`.
- The AIs keep the memory of all rounds. Files of a parcel go into `workflow/runs/<n>/`, earlier versions stay.
- An edit of the file during a run counts from the next start.

## Your own code

```ts
draws.onCall(async (call) => `Colours of the brand: ${require("fs").readFileSync("brand.txt", "utf8")}`);
draws.onGive(async (call, given) => given.files.every((f) => f.name.endsWith(".png")) ? undefined : "PNG files are needed.");
```

- `onCall` adds a note to the call: a string, or `{ note, refs }` where `refs` are paths of files to look at.
- `onGive` returns a string when the parcel is not to be taken: the AI reads it and gives again. Nothing returned: taken.
- `call`: `{ id, n, came, last(parcel), all(parcel) }`, `n` — which call of this square it is; `came`, `last`, `all` give
  `{ parcel, text, files: [{ name, path, kind, size }], round }`.
- The code reads files of the tab's folder and computes (`require` of fs, path, crypto, zlib, util, url). It writes nothing, starts no programs and
  has no network: that is work for an AI.

## Leading a run

- `workflow_start(name, text, files)`: the task in the user's words and the files the input asks for; `again: true` repeats the last task.
- The user decides at their square in the frame. When they tell you the decision in the chat, `workflow_answer(call, message, parcel, …)`.
- You are woken when the run ends, is stopped or somebody is stuck. A stuck AI: `workflow_answer(call, text)` tells it how to go on.
- A run spends the user's limits on every AI in it: few AIs, small valves.
