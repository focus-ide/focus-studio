# Focus — guide for AI assistants

This guide describes the Focus desktop app as it is now. Use it to answer the user's questions about Focus:
what it is, what it can do and how to do things in it. Answer in the user's language. In the UI, labels exist in English
and Russian; English labels are quoted below.

## What Focus is

Focus is a desktop studio where a person works with several AIs at once: Claude (Claude Code), ChatGPT (Codex),
Gemini (Google's Antigravity CLI) and Grok (xAI's Grok Build). It runs on Windows (an Electron app plus a C# helper server).

- **One kind of tab.** A tab is a chat with one or more AIs and a half of the page where they open what they need: the
  change map, git, a board, the task's page, YouTube. It can talk, build in a plain folder, work on a branch, review
  someone's branch - and go from one to another at any moment. The AIs are never restarted for it.
- **AIs with names.** Any number of Claudes, ChatGPTs, Geminis and Groks can be settled in a tab, each with a name (Claude John,
  GPT Colin, Gemini Emma). They all share one chat with the person and one folder.
- **Branches.** A branch opens as a copy inside the tab's folder (a git worktree with all code; assets are fetched on
  demand), or in the project's main folder after a jump.
- **Change map.** Edits appear on a map as cards (one per changed file, listing the changed methods) with the diff and a
  short "why". The AIs can also put any code, proposed edits and git history on it and group cards into bubbles.
- **Git panel.** The branch's commit tree, the changes of a picked commit or of the whole branch, staged and changed
  files: stage, unstage, revert, commit, push, pull request (GitHub, Bitbucket).
- **Accounts.** Each project works under one hosting account (GitHub or Bitbucket) for everything: push, pull, fetch,
  pull requests, creating and cloning repositories.
- **Code index.** For C# projects (including Unity and Godot C#) the server indexes the code with Roslyn and gives the
  AIs tools: links around a symbol, the path between two symbols, where a Unity/Godot script is attached.
- **Canvas and board.** 2D schemes or 3D scenes drawn with JavaScript, and a whiteboard shared with the person.
- **Workflow.** Several AIs and the person work by a scheme: one draws, another checks, the person decides (see "Workflow").
- Skins, English and Russian interface, automatic updates of the Windows installer.

Focus does not replace Claude Code, Codex, the Antigravity CLI and Grok Build: behind each AI is its real command-line program in a console the person can
open. Focus starts it with extra tools (MCP server `focus`) and a short text of rules; for Claude, Gemini and Grok also hooks that
record edits.

## Requirements

- Windows 10/11, or a Mac (Apple silicon or Intel) with macOS 13 or later: an early version that does not update itself, a new
  one is downloaded from https://focusstudio.dev and installed over the old.
- At least one AI: Claude Code (`claude` in `PATH`, logged in), Codex (`codex` in `PATH`, or the Codex app), Google's
  Antigravity CLI (`agy`; in PowerShell `irm https://antigravity.google/cli/install.ps1 | iex`; see "Gemini") or xAI's
  Grok Build (`grok`; in PowerShell `irm https://x.ai/cli/unified/install.ps1 | iex`; see "Grok").
- `git` is optional: branches, versions and the git panel need it, the chat and the tabs work without it.
- Nothing else for the installed app (the C# server is bundled). Building from sources needs Node.js and .NET 10 SDK.

### The first start

Focus opens with the start screen: **Claude**, **GPT**, **Gemini** and **Grok** side by side, one click opens a tab with that AI, then write in the
chat on the right what to do. An AI whose program is not on the computer stands last, grey, "not installed": a click opens the page of its
developers that tells how to install it, and the start screen sees the program once it is there. Above the three stand the AIs that
worked together before (see "The `+` button"). With two subscriptions of one AI it stands there once for each (see "Subscriptions"). The start screen is there whenever no tab is open; no tab opens by itself. The line
"Guide for your AI:" has a button that copies words to paste to any other AI (they send it to
`https://focusstudio.dev/llms.txt`) and a link to the first steps, `https://focusstudio.dev/start`. It stands in the
empty chat until the person's first message, on the start screen, and under the line "Claude did not start" /
"ChatGPT did not start" / "Gemini did not start" / "Grok did not start", where the copied words also name the program that is missing. The installer has the same line on its page with
the work copies folder.

## Window layout

Top: **tab bar** — the tabs; `+`; `⚙` opens Settings; an update strip appears here when a new version is available (see
"Updates").

A tab's page has two halves: the **AIs' half** on the left and the **chat** on the right. The border
between them is dragged, the chat can be made as narrow as 280 px. The chat keeps its width whatever is shown beside it; with
nothing to show the AIs' half is empty. What stands there is chosen by the AIs (see "The AIs' half: sets of frames"). `⇄` in the tab
bar moves the chat to the left side and back.

### Tabs

- The tab is named by the user's first message, shortened; an AI renames it once the task is clear (`duo_title`); the
  user renames it with a double click. A tab on a branch also shows the branch.
- `×` or middle click closes the tab after a 5-second red wave over it; a click on the tab during the wave (the `×` too)
  keeps it. Drag a tab along the bar to change the order.
- Tabs that do not fit in the bar with readable names wait in a list: the button "5 more" before `+`. A yellow dot on it - a tab
  of the list has news or waits for the user. A click on a row goes to that tab, and it takes the last place in the bar;
  the tab on the screen is always in the bar.
- The tab's icon and lower bar show its AIs together: blue spinning ring - someone works; yellow "!" - someone needs the
  person (a question, a permission, a message that waits for an answer); green check - finished while you were
  elsewhere; until you look at it such a tab is all green or yellow and a light runs along its lower edge. The tab bar shows a yellow chip "1 waiting" (click — the next tab that waits) and grey "2 working".
- A yellow warning sign before a yellow name: the branch's folder is on another branch (switched outside Focus; see
  "Folder switched outside Focus").
- Closing a tab while its AIs work asks first. Closing deletes nothing of the talk: the tab can be opened again (see
  "Earlier tabs"), an unsent message comes back with it. A branch's copy with nothing uncommitted and nothing unpushed goes away; otherwise Focus asks.
- Tabs, their layout, drafts and conversations come back after a restart of Focus, the window's place and size too.

### The `+` button

`+` opens a menu, from the top:
- the AIs that worked together in one tab, e.g. **Claude + GPT**: a new tab with one AI of each of these kinds. Focus remembers them for the
  last 50 tabs in which AIs of several kinds wrote something, deleted tabs too; the most frequent ones are first. A set with an AI
  that is not on the computer is not shown;
- **Claude**, **GPT** (ChatGPT), **Gemini**, **Grok** - a new tab with this AI (more can be added in the tab at any time). One that is not on the
  computer stands below the others, grey, "not installed"; a click opens the page that tells how to install it. With two
  subscriptions of one AI there is a line for each (see "Subscriptions");
- **Templates** - beside it come out the templates that come with Focus, the user's own, "New template…" and "Folder with my templates…" (see
  "Templates");
- **Open an earlier one** - the last earlier tabs, **All earlier tabs…** (a window with all of them) and **Import…**.

A project is not chosen here: name it in the chat (see "Projects").

Right click on a tab: its look (skin) and what can be done with its folder.

### Earlier tabs

Every tab has its own folder in Focus's work folder and stays there after the tab is closed. The list of earlier tabs (in
`+` → "All earlier tabs…") shows each with its cover picture (`.duo/cover.jpg` when there is one), name, when it was
last worked on (or "open") and the folder's size. A tab left without a message or a file is not listed.
- A click opens it again with its chat, AIs, board, result page and layout.
- Right click (or `⋯`): **Open**; **Rename…**; **Open folder**; **Move…** (the folder moves to the picked place; the chat's
  images, the result page and Claude's conversations are found there); **Delete…** (asks, naming it, its size,
  its unfinished workflow runs and who is at work; an open tab closes, the folder goes to the Recycle Bin); **Export…**. An open tab has no Move.
- **Export…** puts the tab into one `.zip` to go on with it on another computer. Its window is there at once and fills while the files are counted ("Cancel" ends the count; "Save…" can be pressed when all is counted). It shows what goes (the
  folder with its chat, board, result and summary; `node_modules`, `.tmp`, temporary shots and version views stay out), how much it is before it
  is packed, the AIs' memory counted in (above 2 GB it warns), and, when the tab has workflow runs, "Workflow runs" with the names of those that are not over. Unticked, only the scheme and the chat
  go: the window names the runs that stay here, the end of the export and that of the import in the other place say it again. Then come the biggest other folders with their sizes when there are any over 100 MB (an unticked one stays out; those that
  programs make anew, such as Unity's `Library` or a build's `obj`, are unticked at first; what a git repository in the tab has already
  recorded of a folder goes with its `.git`) and the checkbox for the AIs' memory with its size (on by default): their
  conversations go in too - the file then holds the whole conversation, keep it private. Under it a line for each AI says whether its memory goes along. Claude's and
  ChatGPT's do; those of Gemini and Grok cannot be moved, and an AI without a saved conversation has none: these start from the chat's summary.
  The same holds for the participants whom workflow runs that are not over may still call from where they stand (a line says how many these are and how many of them keep their memory); one without it gets its task anew. The conversations
  of those who have done their part, a sketcher once the sketch is chosen and nothing leads back, stay here. Of finished and stopped runs only the files go.
  Subscriptions do not go along: on the other computer the AIs work under the login that is there.
  Then the place is asked, and the archive is written: the window says what is done now (listing the files, comparing those that look the same - they go in once -, packing), how much of it, about how long it still takes, and where to; "Stop" ends it and
  leaves no file. An open tab has this window on its own page: that tab cannot be used until the window is closed, its AIs go on working (what they do meanwhile may not get into the archive), all other tabs are free. The tab's label in the
  bar fills and shows the percents, then a check mark (or "!") until the tab is looked at. Closing the tab meanwhile asks first. For a closed tab a pill at the right of the tab bar shows the percents; a click on it: the progress, "Stop", then the result.
- **Temporary files** live in `.tmp` of the tab's folder: the AIs put there what may go at any moment (check shots, tries,
  intermediate builds). Focus deletes from it what nobody touched for a week (a folder moved into it gets its week from then; a
  git repository in it is left alone). When the rest of the folder, the workflow runs aside, grows over 5 GB, and each time it doubles, a line in the
  chat asks one of the AIs to move there what is temporary.
- **Import…** unpacks such a `.zip` as a new folder (an existing one is never written over) and opens it; meanwhile the same pill in the tab bar shows its percents and stops it. With memory,
  each AI's conversation goes where it finds it for the new folder; one that is already on this computer is kept as it
  is, and when another tab here works in it, the AI of the new tab starts from the chat's summary. A workflow run
  that waited for the user waits there just so and takes the answer at once; one whose participants were at work stands there as interrupted, "Go on" in the frame's head goes on with it. The programs of its participants and those its scheme starts have to be on that computer:
  a step whose program is missing says so when its turn comes. A workflow from the user's own folder
  does not go along as a file: its unfinished runs go on, for new ones copy the file. Git hooks and git settings that name programs are left out of any repository in the archive. Archives from a newer Focus, archives with paths leading outside the folder and encrypted ones are refused; a big
  one (over 2 GB unpacked) asks first.

## The AIs of a tab

Small buttons above the chat, one per AI: the mark of its family (an orange burst - Claude, a green knot - GPT), its name
("John", "Mary") with the model it runs in small letters under it ("Opus 5.5"), and an icon of what it does right now: thinks, edits a file, reads, searches, runs a command, builds, runs tests, git, the web, looks at an image, plans, helpers,
a tool, writes to the chat, free (zZz), waits for the user (a question mark, the button turns yellow), paused, not running.
The mark and the name stand for an AI everywhere the person sees it: messages, limits, menus, its console, the board. The AIs
write and read full names in words ("Claude John", "GPT Mary"), and the message box takes those too.
The icon of what it does moves a little while the AI is alive. When nothing has changed on the screen of an AI at work for over 30 seconds, it
stands still and dims: the AI may be stuck, its console shows.
Two people and a number after that icon: so many helpers (subagents) of this AI are at work now, of every family alike;
they may work on while the AI itself is free. Nothing there: no helpers.
Resting the mouse on one shows it in words ("Edits Login.cs"; for one that waits, its question). This comes from the programs'
own hooks and session files: it costs no tokens and nothing of it reaches the AIs.
- **`+` after them** adds an AI (Claude, ChatGPT, Gemini or Grok; as many of each as wanted; one that is not installed is grey, as in the tab bar's `+`). It gets a name at random, one no AI of the other open tabs has, reads the summary and
  the end of the chat and is up to date. The others see a note in the chat. An AI of the tab can add others too, up to six in the tab:
  when asked ("call ChatGPT and Gemini here") or after a yes to its question. The note then says who invited them and by what words.
- **Left click on a name** puts an address to that AI into the message box.
- **Right click on a name**: "Open the console", "Stop", "Switch off" / "Switch on", "Pause" / "Resume", "Model" (the model and the effort), "Compact the
  context" (with how much of it is used), "Start a new conversation", "Remove from the tab". A removed AI's messages stay in
  the chat.
- **"Switch off"** is for an AI no "Stop" reaches: its program ends at once with everything it started (helpers, commands, servers).
  The conversation stays, the step it was on is lost. It stays off, also after Focus restarts, until "Switch on": then the same
  conversation goes on and what was written to it meanwhile comes.
- **Updates of the AIs' own programs.** Claude Code downloads its updates by itself and uses them from its next start. The same for
  Codex, the Antigravity CLI and Grok Build when their program file is replaced by a newer version. When one is waiting, an arrow `↑` stands after the
  AI's name and its menu has "Restart with the update": the same conversation goes on in the new version (a busy AI restarts
  once it is free). Focus restarts an AI by itself only after the autopause switched it off.
- **Colours**: Claude is orange, GPT is green, Gemini is violet, Grok is turquoise: their buttons above the chat and their names in it (the activity icons are white); within a family each AI's
  messages have their own shade of background.

**Console.** The AI's real program (Claude Code, Codex, the Antigravity CLI, Grok Build) in a terminal: right click on its name → "Open the console". It slides out
at the chat's edge of the window (the chat at the left - the console left of it) and moves the chat: the map, git and the other frames are not covered.
There is one console at a time: another AI's one takes its place, `×` slides it back; its free edge is dragged. The header names whose it is, and that AI's button above the chat is marked. One can type into it directly. Hidden
consoles keep running.

**Claude on the phone.** The Claudes of the tabs do not connect to Remote Control by themselves, also when it is on for all sessions of
this computer: they do not fill the list in the person's Claude app. To reach one from there, type `/remote-control` in its console.

**The tabs' ChatGPTs in the ChatGPT app.** Their conversations do not stand in the app's list of chats: Focus keeps the list of its own ones apart. The conversations
themselves lie where Codex keeps all of them. Those of an added subscription lie in its folder. With Codex's memories turned on in the person's own config the list stays one.

**Folder trust.** Claude Code, Codex, the Antigravity CLI and Grok Build ask once whether to trust a new folder, and each tab has a folder of its own. Focus makes
those folders itself, empty, and marks them as trusted, so none of the programs asks about them (Settings → Working with AI, "Trust the
folders of new tabs", on by default). Turned off, the question comes in every new tab as a card in the chat, and the answer is the
user's; the card's "Yes, and in all Focus tabs" turns the setting on again. About a tab unpacked from an archive the programs always ask:
its files came from elsewhere. So does Focus, once for such a tab, before its workflow starts the first program or AI: the window lists every program whole, every tool and every AI with what it may do without a question, "No" leaves the step standing, and a word to the AI to go on brings the question again.

**Subscriptions.** Claude and ChatGPT work under the login that is on the computer. Settings → "AI subscriptions" adds more of
them beside it, e.g. one for work, and AIs under both work at the same time, in one tab too. "Add a Claude subscription" / "Add a GPT
subscription": a name, an icon if wanted, "Sign in"; the AI's own program opens its sign-in page in the browser, the user signs in
there with the other email (the browser may be signed in with the first one: sign out there or use a private window), and the
subscription appears in the list with its plan and email. Focus sees neither the password nor the login. If Claude's page shows a
code, it is pasted into the field in Settings.
- **Which is which**: the icon stands at the AI's mark above the chat, at the limits, in both `+` menus and on the start screen; in the
  menus a subscription without an icon shows its name ("Add Claude · Personal"). The mouse on an AI or its limits tells the name too.
  "Edit" changes the name and the icon, also of the computer's own login ("Personal").
- **Apart from each other**: each has its own limits and autopause, and its own folder with the program's settings, skills, MCP servers,
  memory and conversations: what is set up for the first is not there for the second. The guide of Focus is put into each Claude's skills.
- An AI stays under the subscription it was added with; for the other one add another AI. An AI brought by another AI (`add_ai`) works
  under the subscription of the one that called it, if they are of one kind.
- **"Delete"** (asks first): its AIs leave the open tabs, its login on the computer is signed out, its folder goes to the Recycle Bin. In an
  earlier tab an AI that worked under it does not start and says so. The computer's own login cannot be deleted there.
- **Gemini** and **Grok** have one each: their programs keep one login on a computer.

**What ChatGPT may do without asking.** It works in the tab's folder, the folders of the user's projects and the work copies folder:
reads, edits, runs commands there. When it needs more - to write anywhere else, to go to the network, to change a project's `.git`
(a commit in the main folder) - Codex's automatic reviewer (a model of OpenAI's) answers instead of the user: it lets the harmless
through and refuses the risky, and after several refusals in a row the turn stops. To be asked oneself: Settings → Working with AI,
"GPT asks me for permission in the chat"; the questions then come as cards in the chat, from every ChatGPT started after that (one that runs: turn it off
and on). `approvals_reviewer`, `approval_policy` and `sandbox_mode` in the user's own `~/.codex/config.toml` stand instead of what
Focus sets; with one of the first two there the switch is grey. On Windows
Codex keeps to it with its Windows sandbox: the kind set in that config (`[windows] sandbox`), else `unelevated`, which needs no
administrator. Its first command in a big folder may take up to a minute, once.

**Gemini** works through Google's Antigravity CLI (the program `agy`) and the person's own Google account. The sign-in with
Google and the program's first questions (the look, the terms, whether Google may use the data) are gone through in its console,
once for the computer: until then a card in the chat says so and its button opens the console. Focus never answers them and never
reads or keeps the sign-in.
What it may do without asking: read and edit in the tab's folder, the folders of the user's projects and the work copies folder
(there, not the projects' `.git` and the settings folders of the AIs), and use Focus's tools. Commands and all the rest it asks
about, as a card in the chat, by the permission mode and the rules of the user's own Antigravity settings (`~/.gemini`): Focus
reads them, never writes them.

**Grok** works through xAI's Grok Build (the program `grok`) and the person's own account. The sign-in and the program's first questions are gone
through in its console, once for the computer: until then a card in the chat says so and its button opens the console. Focus never answers them and
never reads or keeps the sign-in.
What it may do without asking: read and edit in the tab's folder, the folders of the user's projects and the work copies folder, and use Focus's tools.
The rest goes by the permission mode of the user's own Grok settings (`~/.grok`); as the program comes, it judges most calls by itself and asks about the others. Before every picture
it draws it asks. Its questions come as cards in the chat; the answer "don't ask again for anything" is left to its console. Focus's tools for it are named in
`.grok/config.toml` of the tab's folder. Its limits are those of its plan, asked of the program at its start, after its turns and every few minutes while it works.

**Pause** disconnects an AI from the chat without stopping it: no message is typed into it, nothing wakes it; its own
`chat_post` and `chat_history` still work. Its button goes grey, and so do the limits of its account under the message box
when all the tab's AIs of that account are paused or switched off. A line in the chat tells the others of it, and of its end. When it goes on, the missed messages are not pushed in: it gets one line naming
them.

**Autopause** (Settings → "AI limits", on by default, for the whole Focus) watches the accounts' usage limits (Claude: the
5-hour and weekly windows; ChatGPT: Codex's own windows; Gemini: the windows its program shows; Grok: the week of its plan). Each of the two limits is
turned on and off by itself and has three points on a scale, which the user drags (from 20 to 100%; they do not pass each other; the
last fifth of the scale is drawn wider):
"Pause" (usually 85% of the 5-hour window, 95% of the week), "Stop" (95%, 98%) and "Off" (99%, 99%). "Default" puts them back.
At the first the AIs of that account are paused: a working one is told once to finish its step (and its helpers theirs), the
others in the tab hear not to wait for it. At the second its turn is stopped, its helpers too. At the third an AI that works on
after a stop is switched off with everything it started. Points moved above the present usage let a paused AI go on at once.
Each AI is judged by the limits of its own account, of two subscriptions each by its own.
Within a minute or so after the windows renew it is told to go on (one switched off starts again with its conversation), and
gets what the user wrote to it meanwhile. "Resume" pressed during an autopause lets the AI work on until that window renews;
a pause the user put on is never lifted by the autopause.

**Alarms.** The clock at the right end of the AIs' bar opens the alarms of this tab; next to it stands the time of the nearest one.
"New alarm" adds one at the end of the list, a click on a line opens it in place, a drag by any point of the line moves it (the
order is the user's own).
- **The time** is a length: in how many days, hours, minutes and seconds it rings. The four drums turn by dragging (up is more), by the wheel and by the
  arrow keys; a click on one takes digits from the keyboard, Backspace erases the last. The line under them says when that is.
- **There is nothing to press to start it.** An alarm with a time turned on the drums is on, and it counts from the moment its card is folded, the window
  of the alarms is closed or another program comes to the front. Another time set on a running alarm starts it anew; other changes
  leave it running. `×` deletes it. "Cancel" in the card of an alarm just made deletes it too; in the card of an older one it
  is dim until something is changed, then it brings everything back as it was when the card was opened (one that was running rings at its old moment) and
  the card stays open. The switch in its line turns it off and on again: on, it counts its whole length from then.
- **"Message"** — the text goes to the chat as the user's own, marked "alarm". "Wake those on pause" first resumes the paused AIs (only
  those the text names, if it names any); without a text the alarm only wakes. An AI paused by the autopause stays so until its limits renew.
- **"Pause"** — pauses everyone in this tab or the chosen AIs and switches their programs off with everything they started, until they are resumed (by hand
  or by another alarm): nothing can wake them meanwhile, and they spend nothing. One at work gets a stop first and up to 8 seconds to end its turn; a question that
  stands open is closed. Resumed, an AI starts again with its conversation; its step and the commands it had running are lost, and it is told so.
  The other tabs go on: each has alarms of its own. With "Warn 2 minutes before" those at work are told to finish their step and save the work.
- **"Add an AI"** — an AI joins the chat; its name is known at once and kept for it, so the first message can already be addressed to it.
  When the subscription chosen for it has been removed by then, nobody is added and a line in the chat says so.
- After it rings an alarm stays in the list, switched off, with its length. It rings once: there are no daily repeats.
- **The AIs** can set alarms for themselves ("check the build in 20 minutes"): a line in the chat says so (a click shows all its words), with "Cancel the alarm". Such an
  alarm only sends its text, stands in the same list with its author's name and goes once it has rung.
- Alarms work while Focus runs, their tab is open and the computer is awake. One that was due meanwhile rings if it is less than 5 minutes late;
  later a yellow card in the chat asks: "Do it now" or "Dismiss". A pause missed because Focus or the tab was closed just goes off. In an exported tab the alarms are switched off.

**Limits** stand under the message box, between the paperclip and the microphone: for each account that has AIs in the tab, its workflow included, its family's
mark (with the subscription's icon) and two thin meters, the 5-hour window over the week (an account without a 5-hour limit has the week only). The fill is
what is used, the tick is the present moment within the window: a fill beyond the tick is spent faster than the time goes.
Right of each is the time until it renews: `3d 4h`, `2h 15m`, `9m 5s`, `40s`. From 75% a meter is yellow, from 90% red. The
mouse on it shows the percents and the time each window renews. The numbers come with the AIs' answers: what the account used
elsewhere, or a limit the user reset before its time, shows after the next answer of one of its AIs; an autopause ends then too.

**Model and effort**: the models by full name with the version, as the AI's own program lists them for its account (Claude Code: what its
own `/model` offers, asked again when the menu opens, so a new model shows without an update or a restart of Focus; ChatGPT: `codex debug
models`; Gemini: `agy models`; Grok: `grok models`, its maker's own ones, since the others there are paid for apart from the plan), and the effort levels the chosen model supports. Claude's newest model of a family is picked by its alias
(`opus`): the AI moves to the next one by itself when it comes out; an older version named in the menu stays as it is. A pick for a Claude is
its `/model` and `/effort`: Claude Code also keeps it as the default of new sessions. A pick is applied as soon as the AI is
free and kept with the tab; Gemini and Grok start again with it, in the same conversation. The user's own default model of Grok stays as it is. The user's Codex config is only read, never written.

**Conversations.** Each AI goes on with its own conversation of the tab when it worked in it less than 24 hours ago;
otherwise it starts fresh and first reads the tab's summary and the end of the chat (a long-closed conversation would cost
its whole context).

## The chat

The one place to talk: everything the user writes goes there, everything the AIs say comes there.
- **Who gets a message.** The user's message comes to every AI of the tab, with a name in it or without. A name says who is
  to answer ("John, look at the menu"): the others read it and leave it to that one. The AIs' own messages wake only those
  they name ("Mary, check this", `@Colin`), one without a name wakes everyone; everyone sees the whole chat either way. The
  names are English in every language of the interface; their Russian spellings work too ("Джон, …"). The AIs agree among
  themselves who does what.
- Each message has a number and a time. Under an AI's message: copy, "Reply" (a quoted line above the box; Esc cancels),
  👍 / 👎 (that AI is told); under the user's own: copy. Copy takes the text only; every image has its own (the picture goes
  to the clipboard). A click on a picture opens it large; several that came together open as a row ("Several pictures" below). Scrolled up from the end, the chat shows a round arrow at the middle of its lower edge: a click takes to the latest messages.
- **Several pictures** given together - in a message, in a parcel of a workflow, in its result - open as a row: the one that was clicked in the middle, the others at its sides. The mouse wheel, dragging and
  the left and right arrows turn it, Home and End go to its ends, a click on the middle one shows it at its full size (there the wheel zooms, dragging moves it, a click goes back), Esc, × or a click past
  the pictures closes it. Over the row stand the rounds of the parcel (up and down arrows too): the same picture as it was in each. Under it is what was said of the picture, when the text with them numbers them.
  Where the user is to choose among them, "Choose" marks the one in the middle in their square; the buttons of the square decide.
- **The right button on a picture** that is open large, or in the chat: "Copy the picture" puts the picture itself on the clipboard, "Copy a link to it" the path of its file. Such a link, pasted into the message box or into the chat of a workflow's square,
  puts the picture under the message; one that lies in the tab's folder is shown from where it lies, no copy of it is made, and the AIs get that very file. One of another tab is copied when it is sent, for that tab may go.
- **A 3D model** given in a workflow is one thing: its formats (glb, fbx, blend…) and its textures stand as one tile that shows the model; the folder on the tile shows the files, the picture beside it the textures.
  A click opens it large over the page. The left button turns it, the right one leads the light around it (a small sun shows where the light is), the middle one shifts it, the wheel goes nearer to what is under
  the mouse, a double click brings the first view back; the small mouse at the lower left tells the same by its colours. Below: with textures or in clay, and the mesh over either (a press on the one that is on leaves the mesh alone); how strong the light is and how warm; four
  grounds; these stay for the next time. At the upper left stands what it is made of: triangles, vertices, meshes, materials, UV sets, then the channels of its surface with the size of their pictures, the free ones pale; a click on the first
  line folds the list. The camera at the top puts a remark on it (see "Frame to chat"). Over it the rounds, as over pictures: from one to another the view and the light stay the same. Esc, × or a click past the window closes it. Sounds, texts and tables open over the page too.
- The message box: Enter or the round arrow sends, Shift+Enter is a new line; the paperclip attaches files, the microphone takes speech ("Voice input" below). The line above the box is dragged up for a
  higher one (up to 60% of the window), a double click on the line gives the usual height back; the tab keeps it, new tabs take the last one. A message over 20 000 characters stands in
  the chat with its beginning, the whole of it is a file of the chat the message names. While an AI works, a small bubble in
  its colour at the end of the list says who is typing; its "Stop" interrupts that AI's turn at once. When an AI is free itself but its helpers are at work, a
  bubble with a dashed frame and two people says so, with their number; "Stop" there stops them. The helpers of ChatGPT,
  Gemini and Grok end only with their program: Focus starts it again at once with the same conversation (a few seconds; the commands it had running in
  the background end too).
- **Voice input**: the microphone beside the arrow (and in the text fields of the Workflow frame). A click records (a red frame, a wave and the time in the message box's lower right corner). The words appear at the
  cursor while they are said, in grey among the text that is there, and may still change. The square stops: what was said becomes text there, as if it were typed, and can be edited (Ctrl+Z takes it back). Another click goes on, again at the cursor. The arrow or
  Enter while it records stops, puts the text in and sends the message. The text is made on this computer, without the internet, by one of two
  models, downloaded once: GigaAM v4 (Russian and English; 159 MB, 247 MB on the disk) or Parakeet v3 (25 European languages, good at
  English; live Russian speech it understands badly, GigaAM is the one for it; 462 MB, 672 MB on the disk). The first click on the microphone offers them; a ring on it shows the download, which goes on after a
  break. Both may be there: a click on one in Settings → "Voice input" (or in the list a right click on the microphone opens) chooses it, the bin deletes it. The
  sound is never written to a file; the model stays in memory for 5 minutes after the last recording. A recording stops by itself after 15 minutes.
- **Questions and permissions.** An AI waiting for the user in its console (a permission, a question with options,
  checkboxes, folder trust) shows a card in the chat: the question, what it is about and the options as buttons, as the
  console shows them. A click types into the console what the program expects; nothing is ever answered without the click.
  A permission that a helper of Gemini asks for gets the same card, with a yes and a no.
  A "No" or "Type something" option has a text field; checkboxes are ticked in the card and sent with "Done". A wait Focus
  sees but cannot read shows a button that opens the console. While someone waits, YouTube is paused and the tab is marked;
  with Focus's window in the background there is one system notification.
- **An AI waits for your answer.** A question an AI cannot go on without is marked in the chat ("waits for an answer", a yellow frame).
  Once it is out of the view, a thin yellow bar over the message box says who waits and how the question begins: a click on
  the bar shows the question; "Reply" puts the AI's name into the message box, and what is sent goes as a reply to that very question;
  the cross takes this one question away without an answer (the AI is not told). Several questions come one at a time, the oldest
  first: the bar slides down behind the message box and comes up again with the next one.
  A question is answered by a message that names its AI, by a reply to it, or by a message that names nobody; a message to another
  AI, or a text an alarm sends, answers nothing. The tab stays marked until then.
- **Being called.** Ask an AI in the chat to call you ("call me when it is done", "ring me if a test fails"), and it does so once: a
  system notification with its name, the tab and a line about what happened, which stays on the screen until it is clicked or closed; a
  click brings Focus to the front at that tab. The tab is marked until then, YouTube is paused, the chat keeps a line about the call. When
  that very tab is being looked at, only the line in the chat comes. The AIs do not call on their own. In Windows' "Do not disturb"
  mode the notification goes silently to the notification center.
- **Commands**: "/" at the start offers Claude Code's commands; a command goes to that Claude's console, which slides out
  (with several Claudes start with the name of one). "@" offers files and the AIs' names.
- **Images**: paste them or drop image files onto the chat; they wait as thumbnails (× removes one) and go with the next
  message. The AIs attach images too. Focus keeps a copy of every image in `.duo/chat` of the tab's folder, compressed
  (the long side at most 1600 px, JPEG, or PNG with transparency), read-only: the chat's record of what was discussed.
- **Audio and video**: an audio file up to 5 minutes or a video up to 2 minutes, up to 100 MB. Focus prepares the sound as WAV and
  a video's frames (one a second). ChatGPT hears the sound and sees the frames; Gemini opens the file itself, with its
  sound; Claude and Grok see the frames only.
- **Delivery.** Messages that come while an AI works wait and go in together when its turn is over; a message of the user goes
  into a working AI at once. Claude gets one short line naming the new messages and reads them with `chat_history`; ChatGPT,
  Gemini and Grok get the messages themselves. Nothing an AI has read is delivered again. An AI posts a message only for the record with
  `quiet`: it shows in the chat and wakes nobody.
- Notes from Focus itself (someone joined or left, a jump, an autopause, a letter from another tab) are quiet lines.
- **Summary**: the AIs keep `.duo/summary.md` of the tab (what the task is, what is done, decided and left): whoever starts
  fresh reads it first.

## The AIs' half: sets of frames

The frames stand in ready sets. The AIs switch to the one that fits the work; what gives a frame its content brings a set with
it (a branch - git, a drawn scheme - the map, `result_open` - the result). The user asks for
a set in the chat ("show git", "open the board").

| Set | Beside the chat |
|---|---|
| Empty (`none`) | nothing |
| Git (`git`) | the git column, the middle is empty |
| Code (`code`) | git, the map |
| Code and result (`code_result`) | git, the map, the result |
| Result (`result`) | the result |
| Board (`board`) | the board |
| Board and result (`board_result`) | the board, the result |
| Map and board (`map_board`) | the map, the board |
| Workflow (`workflow`) | the workflow's scheme and its run |
| Workflow and result (`workflow_result`) | the scheme, the result |

| Own arrangement | what the user asked for: any of the frames, side by side and under one another, as "git 25 \| workflow / board 30" says |

- **An arrangement of one's own.** "Git at the left, the workflow in the middle, the board under them": the AI lays the frames out so. All its borders are dragged, the shares are kept with the
  tab. A frame somebody opens that has no place in it comes beside the others.
- **Git** — a narrow column at the edge away from the chat (see "Git panel"), of one width in all sets. A tab that is in no
  project has no git column beside the map.
- **Map** — the change map and, when an AI has drawn there, the canvas (see "Change map", "Canvas"). **Board** — a whiteboard shared with the AIs.
  **Result** — the task's page: a game, a site, a 3D scene. Two big frames stand side by side, in a narrow place one above
  the other; their border is kept for each set.
- **YouTube** — in every set. With git it stands under it: unfolded it takes a part of git's height, folded it is a thin bar.
  Without git it floats over the corner away from the chat and moves nothing; it is dragged by its corner.
- With the chat at the left, git and YouTube are at the right edge; the big frames keep their order (the map left of the
  result).
- The borders are dragged; a double click on a border or on the video's corner brings its usual size back.

## Projects

The user can simply name the project in the chat: an AI looks at the projects Focus knows (`focus_projects`) and points the
tab at it (`use_project`); a repository Focus does not know yet is added on the user's word (`add_project`), or cloned
first. A branch is opened the same way: name it, a part of its name or what was done in it, or ask for a new one.

Settings (`⚙`) → "Projects" holds the list and each project's settings; nothing is opened from there. It shows each project (name and path) with:
- a skin picker (each project can have its own look);
- `×` — "Remove from the list (the folder stays)";
- "Account:" — which hosting account the project works under ("none (git as it is)" = Focus does not touch git access);
  "+ New account" creates one filled from this repository;
- "Review instructions" — what else is assessed when a branch of this project is reviewed (see "Reviewing a branch").

Three ways to add a project (buttons under the list):
- **"Add from disk"** — pick a folder that is a git repository. Focus detects the account: the one already bound,
  else by origin (ssh alias, user name in the URL, `credential.username`, owner). One clear match is bound
  automatically; several — it asks "Which account should this project work under?"; none (for example on a new
  computer with no accounts yet) — it offers **"Create an account for this project"**: a new account form filled from
  the repository (hosting, owner, login, access type, commit author); the user checks it, adds a token and saves, and
  the account is bound to the project. "Later" skips this.
- **"Create new"** — creates a repository on the hosting through the account's API: account, owner (personal or an
  organization/workspace), name (letters, digits, `.`, `_`, `-`), visibility (private/public), `.gitignore` template
  (none, Unity, Godot, .NET, Node), folder on disk (must be empty or new). Focus runs `git init`, makes the first
  commit on `main`, pushes it; the project is in the list. Needs an account with a token.
- **"Clone"** — lists the account's repositories (own and organizations'/workspaces'), with a search box; pick one and a
  folder; Focus clones it under the account, and it is in the list. Needs an account with a token.

**Parent branch.** New branches grow from `origin/<default branch>` (fetched first); without a remote, from the local
default branch (master/main/develop). The parent is where the branch tree starts ("branched off") and where pull requests
go.

## Accounts

Settings (`⚙`) → "Git accounts": those on GitHub and Bitbucket; each project uses one of them, chosen in "Projects". Focus writes access
only into the repository's own `.git/config`; global git settings, `~/.ssh/config` and the system credential manager are
never changed.

At start Focus looks at the projects of the restored tabs: a project whose hosting account is missing from the list
gets one added, filled from its repository (hosting, owner, user name, commit author), without a token and without
binding — the repository is not touched. Add the token and bind the project when needed.

Account fields:
- "Hosting": GitHub or Bitbucket. "Label" (e.g. Work, Personal).
- "User name on the hosting".
- "Email for the Bitbucket API token" (Bitbucket only; the Atlassian account email; empty — the user name).
- "Commit author name" / "Commit author email" (empty — as in git's global settings). Written as `user.name`/`user.email`
  into the repository config.
- "Git access": **HTTPS — this account's token** or **SSH — host alias or key**.
  - SSH: "Host alias from ~/.ssh/config" (e.g. `github-alt`) or "Or the key file" (Focus sets `core.sshCommand` with
    that key in the repository). With SSH git works without a token.
  - HTTPS: git gets the token from the running Focus through Focus's own credential helper written into the
    repository's `.git/config`.
- "For owners (workspace / owner)": comma-separated; empty — any owner. Used to pick the right account automatically.
- "Token": one token for the API (pull requests, creating repositories, repository list) and for git over HTTPS. With
  SSH it is optional, needed only for pull requests, creating and the repository list. An empty field when editing
  keeps the saved token. GitHub: a personal access token. Bitbucket: an API token (with the account email).
- "Check" verifies the token and shows the user name and scopes ("Token works: …").

Tokens are stored only encrypted by the operating system (Windows DPAPI). If system encryption is unavailable, tokens
are not saved.

**Binding.** Choosing an account for a project (Settings → "Projects", "Account:") rewrites the repository's config: author,
origin URL in the account's form (HTTPS URL, or `git@<alias>:owner/repo.git` for SSH), credential helper or ssh
command. Choosing "none" removes what Focus added, the author too. Deleting an account removes its access from its projects.

**Important consequence:** with HTTPS access, `git push/pull/fetch` in that repository — also from an outside terminal or
another tool — works only while Focus is running. Otherwise git stops with: "Focus is not running. Git access to this
repository comes from a Focus account: start Focus and try again." SSH access does not depend on Focus.

## The tab's folder, branches, Jump

- **The tab's folder.** Every tab has one ordinary folder of its own, shared by all its AIs: `duo/<yyyy-mm-dd-hhmm>` in
  Focus's work folder (named by its start). It starts empty. A task without a project is done right there; no git and no
  project is needed for it. Its hidden `.duo` subfolder is Focus's own (the chat, the board, the summary, shots).
- **A branch** opens as a copy inside the tab's folder: a git worktree named `<project>-<branch>` with all code and text files;
  assets (prefabs, scenes, textures, models…) are checked out only when they are read or edited. A new copy reuses the main
  folder's code index, so indexing is quick. A second branch or project goes next to it. A copy that already exists
  somewhere (an earlier tab's) is used where it lies, with its uncommitted work.
- **The AIs are bound to nothing.** The change map, the git panel and the code tools look at one place at a time - the tab's
  folder, a branch's copy, a project's main folder - and an AI switches it with a tool call; all AIs of the tab go on with
  their conversations as they were, in the same answer. The others read in a note what was opened and where.
- **Work copies folder**: Settings → Projects → "Work copies folder" ("Choose…"): where the tabs' folders live. Default: chosen
  in the installer (`FocusWork` on drive D: if the computer has one, otherwise `%LOCALAPPDATA%\Focus\work`). A change
  applies to new tabs only.
- **Editing** is allowed everywhere from the start. In a project with git the AIs are asked to make a branch before
  changing its files; it is a request in their rules, not a lock.
- **One branch, two folders.** When the main folder gets the branch of a copy outside Focus (Visual Studio, SourceTree…),
  commits made there move the branch under the copy. A copy left behind is brought to the branch; its own unstaged work
  stays. A tab placed in the main folder makes the branch's copy let the branch go (detached, nothing deleted) if the
  copy has no work of its own.
- **Closing a tab** removes a branch's copy if the branch has nothing uncommitted and no unpushed commits. Otherwise Focus asks:
  "Keep the copy" / "Delete the copy". The branch itself is never deleted.

### Opening and changing a branch

The user just says it ("let's work on the main branch for a while", "make a branch for this"). An AI calls `open_branch`
(with `create` and `base` for a new one: by default from the project's main branch).
- The branch is placed in the main folder if it is checked out there and no tab holds it, otherwise in a copy.
- The branch the tab leaves loses nothing: its folder and its uncommitted work stay exactly as they are; opening it again
  finds it there.
- A branch another tab already works on is not opened twice: Focus names that tab, and shows it when the person is in the tab
  that asked.
- On the project's main branch there is no pull request button (it is its own parent).
- "Find the branch where I did the login form": an AI looks through git (names, messages, changes, touched files, origin
  too), shows candidates and opens the right one.

### Folder switched outside Focus

A tab on a branch watches that branch's folder. While the folder is on another branch (an IDE, a terminal, SourceTree
switched it):
- the tab shows a yellow warning sign before its name, and the name turns yellow; a yellow line on the page says which
  branch it should be and which it is;
- the git panel's "Staged" and "Changes" stay empty with the note "The folder is now on branch <Y> …";
- every answer of a Focus tool in that tab ends with the same warning, so the AIs stop editing and committing there and
  ask the user.

The way out is `open_branch`: `open_branch(<X>)` puts the tab back on its own branch (a copy when the main folder keeps
<Y>), `open_branch(<Y>)` makes it work on <Y> where it is. The warning goes away by itself when the folder is back.

### Reviewing a branch

The user names a branch, a part of its name or a task number ("review the login branch"); it may exist only on origin. An
AI finds it and calls `review_branch(branch, base?)`:
- the branch is taken locally, or from origin when it is only there (when both exist, the local one only if it holds
  everything pushed; otherwise origin's); if it is not found, Focus fetches origin and looks again;
- base: the given branch or commit, by default the project's main branch; the map compares with their merge-base, like
  `git diff base...branch`;
- the tab's map shows the branch's committed changes as cards (file text at the branch tip; deleted files as "all
  deleted"). No folder is switched or changed for it, no copy is made.

The reviewer then reads the changes with git and puts every doubt and issue as one note on the lines of its place
(`map_note(..., kind)`): a bubble in the colour of its kind, **"Doubt"** (orange) — not sure it is right, or **"Issue"**
(red) — it is wrong and should be fixed, with a short plain-words text. The card under the note gets the same chip.
Removing the note removes the chip it brought. The reviewed branch and its notes come back after a restart. To fix the
branch, an AI opens it with `open_branch`.

**Verdict card.** At the end of the review `review_verdict` puts a card at the top of the git column. Its first line is
"Merge: YES" (green) or "Merge: NO" (red) with the confidence in percent. Below come the impact rows, if any: a name of
1–3 words, an effect "worse" (red), "better" (green) or "none" (grey), and a confidence. Last comes "Recommendations" for
the PR author: problem + fix pairs. The copy icon of an item puts "problem — fix" on the clipboard; the icon in the block
head copies all items in that form. The card is kept with the tab across restarts; reviewing another branch clears it.

**Review instructions** (Settings → "Projects", under a project's account line, collapsed by default; a dot shows they are
set): free text such as "what else to assess in a review, e.g. the impact on performance". It comes with every
`review_branch` answer; the impact rows of the verdict card come from it. It is kept in Focus's own data
(`projects.json`), never in the project folder.

### Jump (button in the git panel head)

The colour button with a branch walking into a lit door, on the right of the git panel head: the tab's branch moves into the
project's main folder. Use it when the branch must be in the main folder, for example because the game editor or IDE has
the main folder open. The user can also just ask in the chat (`jump_here`, or `open_branch` with `jump`). It works while the
branch is in a copy; in the main folder already it is inactive.

The jump restarts nobody: the AIs keep their conversations and hear in the chat where the branch is now. It starts at once, unless somebody
writes in the main folder at that very moment: then it waits and goes on by itself.

What it waits for, whatever tab that is in:
- a command or an edit of a Claude, a Gemini or a Grok (or of a helper of theirs) that names the main folder, in its text or as the folder it runs in, and may change
  files: a build, tests, a script. Reading (`cat`, `rg`, `git log`, `git grep`…), thinking, a question to the user and commands in other folders do not
  hold it up. A script that writes there without naming the folder, or a program left running in the background, is not seen;
- a turn of a GPT whose work lies in the main folder or in the copy the jumping tab leaves (Focus cannot hold its edits back);
- a program that a step of a workflow runs in the main folder.
The jumping tab shows it over the chat: "The switch to branch X waits: in the tab “Doors” a build is running (bash build.sh, 2 min)", with
**Interrupt and switch** (stops that AI's turn, as Stop does; not there for a program of a workflow) and **Cancel**. Everybody works on meanwhile. An AI that asked for the jump is answered at once that it waits and
for what; what came of it is a line in the chat. The wait ends without a jump when the user cancels it, when the tab opens another branch or project or is closed, when another jump is asked for in the
project (that one takes its place), and when Focus is closed.

How it goes:
1. Checks that change nothing: no merge, rebase, cherry-pick or revert unfinished, the
   project's git is not locked (a lock taken for a moment by Unity, an IDE or SourceTree is waited for, about 10 s), the branch
   is not checked out in a folder of the user's own, the uncommitted work of its copy goes together with the commits made on
   the branch elsewhere. Any problem: "The jump did not start: …. Nothing was touched."
2. The uncommitted work of both folders is written into the project's git first. Then the main folder's files that differ are
   replaced by those of the jumping branch with its uncommitted work: what was staged stays staged, new files come along.
3. The tab whose branch was in the main folder gets it with its uncommitted work in a copy; its AIs read a note about it in
   their chat. When no tab has that branch, but a run of a workflow works in it in a tab without a branch of its own, that tab gets it in
   the same way and the run goes on in the copy. The AIs of any other tab that looks at the main folder without a branch read that other
   files lie there now. A run works on in the branch it began with, in whatever folder that lies; when it lies in another tab's copy or in
   no folder, the participants are told to touch nothing of the project, and a step done by a program stands and says why. The one who
   leads answers such a step with the name of the branch that lies in the main folder now, and the run goes on in that one.

A jump takes a few seconds, more on a big project, a slow disk or a computer short of memory, and as long as the download lasts
when the branch has large files that are not on this computer. All that time it is shown in every tab of the project: "Switching to
branch X" over the top of the chat and in the head of the git panel, with what is being done now (also what holds it for a moment: the end of the jump before it, git held by another program, origin, a file another
program holds) and the seconds; in the tabs whose folder changes the panel's lists and the jump button cannot be clicked meanwhile. A
message to an idle AI of the project waits and reaches it right after the jump. An edit or a command that a Claude, a Gemini or a Grok begins at that
moment in a folder that changes waits for the end of the jump too: it goes on if the folder is the same, else it is not done and
the AI is told the tab's new folder. An AI that asks for the main folder meanwhile hears, within some eight seconds, that its own
request was not started, and which branch the folder is on now, or what the jump is still busy with. At the end a tick stands there for two seconds: "Branch X is in the
main folder". A branch opened in a copy of its own is shown the same way, only in its own tab, and nobody waits for it.

The main folder may have been switched to another branch outside Focus; the jump works all the same. The tab whose branch was
there gets a copy of it and a note in the chat. If the main folder is on the jumping branch already, its changes stay and the
work of the copy joins them; a file changed differently in both keeps the copy's version, the main folder's goes to `git stash`, and the AIs of the tab are told to compare them.
Commits the main folder has on no branch are kept in a new branch `kept-…`, named in the chat.

Changes in the main folder made while a branch without a tab was there (often files a game editor rewrote by itself): the user is not asked about them, for they cannot
know. They stay with their branch: Focus keeps them in `git stash` ("focus: left on <branch>, <time>") and lays them back by itself when that branch is in the
main folder again through Focus. If the branch went on meanwhile and they do not go together with it, they stay in the stash whole, and the AIs of the tab are told to
look at them. New files that git does not have (a server's database) are not moved at all: they stay in the main folder with whatever branch, as with git itself.
The AIs of the tab read of all this in the chat, so the user can ask them where something went. Nothing is deleted.

Safety: if anything fails before the main folder has its new branch, everything is put back as it was. A file another program
holds is tried again for some seconds; still held, the jump is undone and the file is named under "Details". Only a new file that git does not
have in either branch (a server's database) does not stop the jump: it stays in the main folder, is not put into the copy, and the chat names it. Work that did not
get to its place is in git stash, and the message says so. A file that belongs to neither branch (git ignores it, or a program
wrote it at that very moment) and lies where the branch has one of its own is moved to `.git/focus-kept` and named in the
chat; Focus never deletes anything there. Focus does not close in the middle of a jump; one cut short by the computer is undone
at the next start, or brought to its end if the main folder had the new branch already; the project's next tab says so in its
chat. Another program holds a file then: the chat names it, Focus tries again when a tab of the project opens and at the next
jump, and until it succeeds there is no jump in that project. A tab that
works in the main folder without a branch hears that a branch took it. Every jump that does not happen says why.
Submodules: those of the branch are filled after the jump, those it does not have leave the folder (with the files git ignores
there, to `.git/focus-out`) and come back with a branch that has them; work not committed in a submodule, and the branch or
commit it stood on, wait in the submodule's own repository and are back when the project's branch is in the main folder again
(a copy does not get them: the chat says so).
Git LFS: the main folder always gets real LFS content (only copies skip it); what is not on this computer is downloaded before
the jump. After it, and when a tab first works in the main folder, Focus looks for LFS files left there as bare pointers and
fills them from the local LFS store (`git lfs checkout`, `git lfs pull` for objects not on this computer); pointers that stay
are shown on the tab.

## Git panel

Title "Branch files". At the top a plate "Parent branch" marks the root (default) branch, which is its own parent.
Four parts, each with its own list and scroll. The "Branch" part has its own height: a quarter of the panel, its lower
edge can be dragged from 15 % to 50 % (the same for all tabs, kept between runs). The other three share the rest:
click a part to make it active (the others shrink; that first click only opens it, nothing inside is picked), click
its header again or press Esc to return to equal sizes.
File rows show the folder (small, grey) before the name; lists are sorted by kind of change (conflict, changed, new,
renamed, deleted), then scripts before other files (those grouped by extension), then by path. A Unity `.meta` stands
right after its file, a folder's `.meta` before the first listed file of that folder. The parts:

1. **"Branch" <name>** — the branch's commit tree, newest on top, down to the row "branched off <parent>" (the merge
   base with the parent). The line is the branch's first-parent history; merges from the parent are ordinary dots on it.
   Hollow dot — not on the server yet, solid — pushed; chips "HEAD" and "origin" (where the server's branch head is).
   If `origin/<branch>` has commits the local branch does not (behind or diverged), they form a second, orange line
   that joins the common commit. A row: subject, short time ("12 min", "2 h", "yesterday"); full message, hash, author
   and date in the tooltip. One row above each line's head, on the line itself, sits a "stack of sheets" icon — all
   changes of that line (tooltip "All branch changes", "… · origin" for the orange one); it takes no row of its own
   (the tree has a top margin one row high for it). The picked icon is bright, the others dimmed. On the root branch
   the tree shows unpushed commits plus the last 30, its icon sums only the unpushed ones (origin head .. HEAD), and
   there is no "branched off" row. Long branches list 300 commits and a row "… N more". Buttons: create a pull request
   into the parent branch (not on the root branch), push commits to the server (sets upstream on first push; dimmed
   when nothing is unpushed).
2. **"Commit changes" / "All branch changes"** — files of what is picked in the tree, with +/− line counts. A commit:
   its own changes against its first parent; the line under the header is "subject · short hash · time". An icon:
   the sum from the branching point to the head of that line (like a pull request diff); the line under the header is
   "from branching off <parent> to HEAD · N commits". By default the icon of the local line is picked. Clicking a
   commit or an icon in the tree also makes this part the active (open) one.
3. **"Staged"** — with the commit message field ("Commit message") and "Commit". Buttons: "Unstage all",
   "Revert all staged". Per file: "Unstage", "Revert".
4. **"Changes"** — not staged. Buttons: "Stage all", "Revert all changes". Per file: "Stage", "Revert"
   ("Revert (the new file will be deleted)" for new files).

File status letters: `M` modified, `A` added, `D` deleted (red), `R` renamed, `+` new untracked file (green).
Revert is a real revert and asks first ("Revert the changes in the file?"); new files are deleted.
A click that had to wait for a jump does nothing if another branch is in the folder after it, and says so.
Clicking a file shows it on the change map (opens its card); a file of the second part that is not on the map opens in
the diff window with the diff of the picked commit or range.
Resting the mouse on a text file row for about a second (in any of the three file parts and in the revert
confirmation list) shows a small bubble beside it with that file's diff instead of the tooltip: the path with +/−
counts, then the changed lines with a few lines around them (unstaged changes, staged changes, or the picked commit or
range). At most about 60 lines are seen at once; a longer diff scrolls inside the bubble (move the mouse into it). The
bubble stays while the mouse is over it, and half a second after the mouse leaves its row while the mouse is over the
same list (time to reach it across other rows); outside the list and the bubble it goes away in a tenth of a second, also
on a scroll of the list, a click elsewhere or when the window loses focus. Binary files, and
files with nothing to show (or a diff too big), keep the plain tooltip.
The tree is read from the tab's branch itself (its upstream, or `origin/<branch>` when it was pushed without `-u`) by
the same poll as the rest of the panel, and is redrawn only when something changed. The panel of the shown tab is
polled every 4 s while the window has focus; hidden tabs update on edits (hooks), after a background fetch and
when shown again. After each of Claude's shell commands and at the end of its turn the tab's panel updates at once
(also in a hidden tab); if that moved the repository's branches (commit, push...), all tabs of the repository update. The tree is rebuilt only when the branch head, its upstream or the parent moved.
**Background fetch:** Focus quietly runs `git fetch origin` once per repository (tabs of one repository share it) — for
the shown tab's repository when it is shown and then every minute, for the other tabs' repositories every 5 minutes —
so origin's orange line and the "pushed" dots appear without a manual fetch. No prompts or windows: a failure only goes
to the log; no fetch while Focus writes to that repository or when there is no `origin`.
If the tab's folder is now on another branch (switched outside Focus), "Staged" and "Changes" stay empty
— the folder's local changes are not this branch's — and a note says "The folder is now on branch <X> …"; the tab
itself is marked too (see "Folder switched outside Focus").

**Pull request** (button in "Branch", or Claude's `create_pr`): the branch must be pushed ("The branch is not pushed
yet — push first."). Hosting is taken from origin (GitHub or Bitbucket). The account is the project's; if several fit,
Focus asks once and remembers. Title defaults to the last commit message. The link appears under the panel ("PR: …").

## Change map

The main view. It shows the work of the tab's current task as cards:
- **Edits** — recorded automatically when Claude edits files (the map also always holds the branch's uncommitted work
  from git, including changes made outside Claude; if the tab's folder was switched to another branch outside Focus,
  that folder's uncommitted work is not shown): new, changed and deleted files, whoever made the edit, within a few seconds (longer
  where git is slow). A new binary file, or one over 4 MB, stands there without its text. After each edit Claude adds a short "why" and marks.
- Cards Claude puts on purpose: **"Code"** (a piece of code, highlighted, no diff), **"Proposal"** (dashed border,
  "as is → as proposed"; the file is not changed), **"Before · <hash>"** (changes from a past commit or range).
- Badges: "New", "Changed", "Deleted", "Code", "Proposal", "Before".
- **File status colors** the card (border, header strip, badge), the asset chip and the diff window header:
  changed — yellow, new (added / untracked) — green, deleted — red (its content is shown as "all deleted").
- Header: title and a summary like "5 edits in 2 modules"; buttons: "Show all", "Previous change" / "Next change" with
  a counter "3 of 12"; "Legend" (the mouse/keys hint is at the bottom of the legend).

Layout:
- **Code cards** (C#, JS/TS, Python, shaders…) start as thumbnails. **Magnifier**: the card or plate under the mouse
  grows smoothly, the nearest neighbour only slightly, the rest stay as they are (not over the legend, a diff window or
  buttons). The magnifier is only visual: the enlarged card is drawn over its neighbours and nothing moves. Click — open
  a card full size (the previously opened one closes); **Ctrl+click** — open one more; click on empty space — close all.
  An open card is drawn above its neighbours; the places of the neighbours it pushes aside (and of the cards those push,
  a slight overlap allowed) are worked out at once, and all of them glide there in one smooth move (about a quarter of a
  second, no bouncing); closing glides them back the same way. An open card shows the whole file with
  the edit scrolled to the middle. In every diff (open card, thumbnail, diff window) deleted lines have a red
  background, a red bar and "−"; added lines a green background, a green bar and "+" (the first mark adds a thin
  stripe of its color). Scroll position is remembered.
- **One card per file**: all edits of a code file are in one card; its title is the file name and the changed methods
  or places ("Outside classes" for lines outside any class, e.g. a using). Its changed pieces are the blocks the
  "‹ 1 of N ›" arrows step through. There are no class plates.
- **Assets** (anything not code: prefab, scene, material, animation, texture, model, json…) — small chips
  "name · type · +/− lines" (border by file status, tint by type); each asset type is its own cloud titled with
  the type (ScriptableObject, prefab, material, meta…). A cloud of more than 12 assets starts collapsed the first time
  it appears; after that it stays as the user left it. Six or more assets of one type in one folder (the file's own
  folder) are a **pile** — one card instead of a card each: "214 · Icons", the folder path, then the files as rows
  (status strip, name, +/− lines; changed first, then new, then deleted; names in natural order, icon_2 before icon_10),
  about 8 rows visible. The wheel over the list only scrolls it; at the end of the list it does nothing (a pile too small
  on screen to read is zoomed by the wheel like the map). Click a row — the file's diff opens right inside the pile under
  that row (the same rows as the diff window; a binary file — the "binary file, changed" plate; a previewable asset — the
  asset preview below, about 260 px high), up to 15 lines high, the
  rest scrolls inside it; the wheel over it scrolls the diff and does nothing at its end. Click the row again — it
  closes; one row is open at a time. The pile grows wider and taller while a row is open, and its neighbours move aside
  as for an open card (a file opened from the Git panel opens as its row). A pile has no magnifier on hover. A pile folds,
  merges, drags and pins like a card; a cloud's file count includes every file of its piles. A `.meta` file whose asset (or script) is also changed is not a
  separate chip: the asset gets a "+meta" tag (click — the .meta diff); a lone `.meta` stays a chip in the meta cloud. Click — a **diff
  window** next to it with "‹ | ›" and "5 of 20" to step through changed pieces; click elsewhere (also outside the
  map) or press Esc to close; it also closes by itself when its chip leaves the map (e.g. the file was committed). An
  open card has the same "‹ ›" in its header. An arrow jumps to the nearest changed piece above / below what is
  visible — with a single edit it brings you back to it — and is dimmed only when there is nothing off-screen in
  that direction. Binary files
  show a "binary file, changed" plate. The same diff window opens for files of a picked commit or range from the git panel.
- **Asset preview.** The open asset (its diff window, or its open row in a pile) shows the file itself instead of the
  plate: the old version on the left, the new one on the right, each with a small grey revision label above (short hash,
  "working copy" or "index"); a side the file does not exist on says "no file". Old/new are the sides of the diff: the
  branch / commit range base and tip in a review tab or a picked commit, the index or HEAD and the working copy for
  current work. Images (png, jpg, tga, bmp, gif): both at one scale on a checkerboard, size in pixels under each; the
  wheel zooms both together, dragging pans both, double-click resets; the map does not move meanwhile. Sound (wav, ogg,
  mp3): two players, duration under each. FBX: two models side by side with a shared camera. Other binaries (psd, exr …)
  keep the plate. Files are read from git, not from disk (copies have no assets); a Git LFS file is downloaded with
  git lfs ("downloading from LFS…" in its place) and kept in Focus's data folder (lfs-cache), so it is not downloaded
  again; files over 300 MB show their size instead.
- **Folders** (modules): cards sit in a cluster under their folder title.
- **Links** between cards (from the code index): "calls", "via a field", "via an event", "via the inspector";
  hover a line to see its label. All links between two files (or a file and a collapsed plate, inside one cloud or
  between clouds) are one line: a single link is drawn in its kind's color, several are one summary line with their
  number on it. Links inside one file are not drawn (it is one card): their number is a chip in the card header ("3 links inside"; hover — their kinds). The card under the mouse lights up its links,
  others dim; many lines get thinner and fainter.
- **Ghost cards** (C#, from the code index): in an open `.cs` card a click on a name asks the index what it is; the answer
  is a grey layer above the map (it pushes nothing, follows the card and its scrolling). A call of a method of another
  class — a grey card with that method's code to the right of the card ("File.cs · Method()", a thin line from the
  call; its title opens the file in the editor). A call of a method of the same class — no jump: a small bubble under
  the call with its signature and "→", an arrow to the definition (a short curve to its line in the same card, a curve
  to another card on the map); a click on the bubble scrolls there (another card opens, the camera glides to it), a
  definition in a file not on the map opens as a grey card. After a jump within the same card a "←" button stands left
  of the definition: a click scrolls the code back to the call; it goes away on that click, when the card collapses or
  another card (or none) is selected. An interface or virtual call with one implementation — the
  grey card; with several — a list "IName (N)" of the implementing classes (a dot marks a class whose card is on the
  map): the selected row (under the mouse) draws a curve to that card; a click jumps to it or opens a grey card. A
  click on the method's own name (its declaration) — who calls it: grey snippets to the left (class, 2-3 lines with the
  call highlighted), 4 at a time, lines joining into one point on the card; "⌄ N more" under them pages on, a click on
  a snippet goes to that place (its card, else the editor). Esc, a click elsewhere in the code or on empty space, or
  closing the card hides the ghosts; while the index is still loading a hint says so.
- **Marks** — tags on edits: default Network (red), CPU (blue), GPU (green). A mark is shown as a chip in the card
  header and a thin stripe at its new lines (the card border is the file status, not the mark). The list is editable
  in `%APPDATA%\Focus\marks.json`; a project can have a shared team list in `<project>/.focus/marks.json` (it wins).
  Claude adds a mark only if the change really affects that area. In a branch review tab two more marks are always in
  the list: "Doubt" (orange) and "Issue" (red), for Claude's review notes.
- Each card has a "?" button ("Ask Claude about this change"): it puts a question about the card into the input box
  (not sent automatically).
- **Moving cards**: drag any card or collapsed plate by its header/frame — the other cards stay
  where they are (nothing is pushed or re-laid out; the group's halo just reshapes around the cards). The released
  card stays exactly where it was released (pinned, white dot in the corner; no inertia). Double-click its
  header — unpin; it goes back next to its group on a free spot. Pins are kept per sheet.
- **Moving a whole group cloud**: grab an expanded cloud by its halo or its title (an Area — by its title) and drag:
  all its cards move together and stay where released. Hovering a cloud's title or its empty field (where it can be
  grabbed) makes the cloud brighter. The title sits on the cloud itself (above its top-left card) and shrinks slower
  than the map when zooming out, so it stays readable.
- **Pieces of a group**: a group pulled apart becomes separate pieces (each connected blob has its own title and "−").
  The title shows that piece's number of files. "−" collapses only that piece into a plate (right where the piece was) with the same number; other pieces stay as they are.
  "−" on the last piece with cards collapses the whole group into its usual plate (no cloud around it); pieces collapsed
  before go back into the group, so it expands whole.
  Click a piece plate — expand it: its cards return exactly where they were (relative
  to the plate if it was moved; a taken spot — the nearest free one), nothing else moves. Dropping pieces of one group next to each other merges them like liquid:
  two collapsed plates become one plate (total count); a collapsed plate dropped on an expanded cloud expands into it (the cloud stays, the new cards take the nearest free
  spots at its edge);
  an expanded cloud (or a single card) dropped on a collapsed plate collapses into it. Other cards don't move. Only
  pieces of the same original cloud merge: a cloud or plate dropped on another cloud (another folder, asset type or
  group, even one inside the same area) stays separate. Pieces and the collapsed state of clouds are kept per sheet.
- **Layout**: the map is laid out once when it opens; after that cards stay in place. New cards (Claude's edits, an
  expanded group) take the nearest free spot next to their group without moving others; an expanded group appears
  where its plate was.

Mouse on the map: drag empty space — move (with inertia; past the edge it pulls with resistance and springs back);
wheel — smooth zoom to the cursor (over an open card's code, a diff window or a pile's list — scroll); double-click empty
space — show all.

### Groups and halos

Behind the cards there is a back plane: every card has its own **halo** in the color of its group; halos of one group
that are close merge like liquid into one blob with the group title above it (if a group is pulled apart into several
blobs, the biggest gets the full title, the others a small name). Halos look like neon: a thin bright edge in the group's color with
a soft glow and almost no fill; a new group lights up for a moment. Halos sit evenly around each card, and
blobs start reaching for each other from some distance. A card dragged far away takes its halo along, and it
merges back when returned. Halos do not grow under the mouse — only the cards move them.
Group kinds: GameObject, Prefab, Scene (a concrete object or asset of a game) and Area, Namespace (a part of the
code). An Area can contain GameObject/Prefab/Scene groups (one level); its halo is wider and paler and wraps them.
Hovering a card brightens its halos. Claude decides the groups by the meaning of the change (tool `map_group`): e.g.
scripts of one game object under that GameObject; edits in two unrelated parts of the project as two areas. A script
attached to dozens of objects is shown as a plain card. Groups are part of the sheet and survive restarts. To get
groups, ask Claude ("group the edits by object"). Cards outside groups are grouped by folder (neutral color).

### The story on the map

Claude can lay the map out as a story of the work, so it reads without any "next" button: **chapters** in reading
order (a numbered step with a title, a one-line caption, its cards, and a labelled arrow to the next chapter — e.g.
what was wrong → the cause → the fix → the checks → the risks), **links** between code fragments with short labels
("calls", "fixes", "because of", "replaces"), and **notes** pinned to key lines. Line numbers are those of the text
the card shows (the branch tip in a review, the revision of a past card, the current file otherwise). In a branch
review tab Claude tells the story of the PR on its own, after the review notes and before the verdict; in other tabs
ask it ("explain the changes", "tell the story of this work"). Cards outside the chapters stand aside, in an "Other"
block to the right of the story. The story is part of the sheet: it survives restarts, and a new sheet starts without one.

### Big maps (collapsed groups)

With more than 30 code cards, all groups start **collapsed**: a group is one plate (kind, name, "auto" for automatic
groups, number of files, total +/−, a strip of status colors) and its cards are not created at all. Click a plate —
expand that group (others stay collapsed); "−" next to an expanded group's title — collapse that piece of it. If too many cards are
expanded again, a yellow warning appears (expanding is still allowed). Without Claude's groups, groups are made
automatically by folders (folder → subfolders until a group has at most 30 cards; assets in a cloud per type);
Claude's groups win. Links between collapsed groups are one line between plates with the number of links. Opening a
file from the git panel expands the group that holds it. This keeps maps with thousands of files smooth.

### Sheets

The map of a tab is a **sheet** for the current task. When the user starts a clearly different task, Claude starts a new
sheet (`new_sheet`): the old one is saved to Focus's data folder (not into the project) and the map is cleared. The
current sheet survives restarts. Nothing of the map is written into the repository.

## Canvas

A drawing in the map's frame. Claude draws one-off pictures here with `canvas_draw`: 2D schemes (boxes,
arrows, text, code windows, charts, pseudographics) or 3D scenes (plates, cards, links; mouse: drag — rotate, right
button/Shift — pan, wheel — zoom). The code runs in a sandbox without files or network. Diagrams of nodes and edges
(`show_graph`, `find_links`, `path_between`) are also shown here as boxes and arrows. Objects with an id can be clicked;
the selection appears under the panel ("Selected: …") and Claude can read it (`get_selection`), so the user can say
"explain this one". Header shows the title, the mode (2D/3D/graph) and status ("drawing…", "drawn", "error: …").

When Claude sends a drawing, the panel switches to it and shows two buttons at the top: "Change map" and "Canvas". Map
updates meanwhile only highlight the "Change map" button. While there is no drawing, there are no buttons: the frame is the
map.

## Board

A whiteboard shared by the user and the AIs (Excalidraw, built into Focus, works offline): dark or light as the skin is, straight lines and the
normal font by default, Excalidraw's own toolbar and shortcuts. Nothing on it leads outside Focus. The user draws and edits
on it as in Excalidraw; the AIs put plans, flows, block diagrams, stories, references and outcomes of talks on it with the
`board_*` tools (one frame per topic) and say so in the chat.
- **Explanations**: asked to explain something or to draw a scheme, an AI puts a picture on the board (`board_explain`): what
  lies where after each step, who does what, before and after, how long things take, thresholds, values that decide, a choice. It is one whole
  picture: it can be moved, scaled and drawn over; what is inside is changed by asking the AI, and the picture keeps its place.
- **Text and tables**: formatted text (tables, lists, comparisons) an AI puts on the board as a page (`board_page`). It is one
  picture too and looks like the explanations.
- The panel at the left (colours, strokes, opacity, layers) shows for selected shapes and text, not for pictures and frames alone.
- **Selecting words**: on pages and explanations the words can be selected with the mouse, as on a web page: over a word the cursor
  turns into a text one; drag to select, double click for a word, triple for a paragraph, Shift+click to extend; Ctrl+C or the
  right-click menu copies, Esc clears. Cells of a table are copied with tabs between them. A plain click on a word selects the whole picture; it is moved by
  dragging any place without words. This works with the selection tool, not on ordinary pictures (files, screenshots).
- **Export as PDF** (☰ at the board's upper left): the whole board on one page of its own size, in the colours it has on the
  screen. Texts, tables and explanations are text in it: sharp at any zoom, they can be selected and searched; screenshots and
  other files stay pictures. Next to it "Export image" saves a PNG or SVG. Both are the user's; the AIs have `board_shot`.
- The user's edits reach the AIs as a short line with their next chat delivery, without waking them ("The user changed the
  board - frame f2 «02 · Mill»: moved 2 (c3, c4), edited 1 (t2)"); `board_get` and `board_shot` show the board itself.
- **Reference in message** (the first item of the right-click menu): puts a reference to the clicked item - or the whole
  selection, or the frame - into the message box: `[board: image «cat.png» #i7]` (`[доска: картинка «cat.png» #i7]` with the
  Russian interface). The AIs look at those items with `board_shot(ids)` or `board_get` instead of asking for the picture.
  In the chat a reference is a chip: a click brings the items into view; a chip whose items are gone is dimmed.
- **References in a workflow**: the AIs at work in a workflow do not see the board. A reference in the task, in what is said to a run or in an answer at the
  user's square brings them that very item as a file, as it is at that moment: a picture as it is, a text or a table as text, a frame, shapes or arrows as a
  picture with their words. Later changes on the board do not reach the run; what else lies on the board they do not get.
- **The view is the user's**: the AIs' changes never move it; an AI moves it on purpose with `board_view` (to show a place).
  At the right end of the board's header there is an icon per AI, bright while it changes the board; a click follows that
  AI (the view goes to each of its changes) until a second click, moving the board by hand or a click on a reference. A move
  due while the user is drawing or typing waits.
- It is saved a moment after each change (`.duo/board.excalidraw`, pictures as files in `.duo/board/`) and comes back with
  the tab.
- **Memory**: a board loads when it is first looked at or an AI calls it. One that nobody has looked at or called for 30 minutes is
  let go from memory: one board every 10 minutes, the one with the most pictures first. It comes back by itself, at the same
  place; only Ctrl+Z starts anew. The board on the screen is never let go.
- **Pictures taken off the board** keep their files while Ctrl+Z may bring them back; the files are deleted when the board loads
  anew or a minute after Focus starts.

## Result

The task's page (a game or playable, a 3D scene, a site) as the user sees it. The AIs open it with `result_open`; it stays
open after a restart. Focus serves the folder over http on this computer, a port per tab (modules and loading of models and
data work; each tab's page has its own storage).
- Sizes: ▯ phone 390×844, ▭ phone landscape 844×390 (scaled down to fit); 🖥 desktop fills the whole frame like a browser
  window.
- ⟳ reloads the page (what it saved stays); ⏮ erases what the page saved and opens it from scratch. The page reloads by
  itself only when a file it loaded changes, once, a second after the last write of a burst; other files and dot-folders
  (`.duo`, `.git`, `.tmp`, `.drafts` - the AIs keep drafts there) never reload it. "Auto" off pins the page: instead of reloading,
  the toolbar shows "New version - reload".
- The page's sound plays; it cannot leave the frame (no popups, no dialogs). A game may take the mouse on a click; Esc gives
  it back.
- **Each AI's own copy.** Every AI works on its own hidden copy of the page (never on screen, muted, its own storage): its
  taps disturb neither the user's game nor the other AIs. With the `result_*` tools it takes screenshots and frame series,
  taps, swipes, holds a finger, pinches, turns the wheel, presses keys, runs a whole check in one call, runs JavaScript in
  its copy and reads the console. Shots live in `.duo/tmp` for 30 minutes; one attached to the chat or put on the board
  stays. A copy pauses after a minute without calls and closes after ten (the next call opens it again).
- **"Frame to chat"** (📷): grabs the window and opens it large: "Result only", "Area" or "Whole window", and the size of
  what goes ("Full size", 1/2, 1/3, 1/4 of the side). Each click on the picture puts a red numbered ring, a rectangle dragged over it is a
  numbered mark too; a note goes under it. The picture with the marks goes to the chat as the user's message.
  Faster: hold **Alt** and click the result - the same window opens with mark 1 at that spot, the caret in the note; with Alt held and
  the mouse dragged mark 1 is a rectangle. While Alt is held the result has a frame around it and its page gets no clicks. The key: Settings → "Shortcuts".
- **A remark right on a model, a picture, a clip or a text.** The same Alt and the same 📷 work in the window of a model, over pictures and clips that are looked at large, over texts, and on the model that is turned
  in the user's square of a workflow. When a square that takes words waits for the user and what is seen belongs to it, the button is called after that square, "To "…"": the picture with the marks is
  laid beside the words of its field, the note is added there as a line ("Model, round 2: 1 — a gap here"). Nothing is sent yet: more remarks may follow, the marks are numbered on from picture to
  picture, the number of remarks stands at the top, and a button of the square sends all of them. The view and the light stay as they were. The small arrow at the button chooses another square that waits, or the chat.
  The same in the Result frame, when "Side by side" or "By rounds" opened it from the workflow. Without such a square the remark goes to the chat.
- **Versions** (off by default; Settings → General): the tab's folder becomes a git repository of its own on this computer (no
  remote, never pushed), and the AIs save a version with `duo_version` before each "done" of a stage. "Versions ▾" lists
  them: "Show" opens an old one read-only with a banner "Version <time> - view only · Back to the current"; "Return" asks
  first, saves what the folder has as a version "Auto: before a rollback" and makes the folder's files the version's -
  history is never rewritten. Without git installed the button is greyed.
- **Cover**: `duo_version` and `duo_summary` save `.duo/cover.jpg`, the tab's picture in the list of earlier tabs.
- **Several windows** (ask an AI: "show all the stages side by side", "show before and after"): up to nine pages or files at once. What the user does with the
  mouse, the wheel and the keys in one window happens in all: one thing in five stages turns as one, two scenes are flown through together, pictures are scaled at the same
  place, videos and sounds go on from the same moment and one of them is heard (the one clicked). In a table and in code what is new against the window before is marked.
  - 3D models (glb, gltf, fbx, obj, stl): drag to turn, the right button to lead the light around, the middle one to shift, the wheel to come nearer to what is under the mouse, a double
    click to turn around that point; `W A S D`, `Q E` and Shift to fly. A small mouse in the corner tells what each button does. Under the mouse: with textures or clay, the mesh over either, the view as at first.
  - The bar above: "Side by side", "Curtain" (two windows one under the other, drag the line), the windows by their numbers, "Together" (off: each by itself), "Sharpness" (less is easier
    on the graphics card). The sign in a window's corner shows it alone.
  - In the Workflow frame "Side by side" and "By rounds" under what was given open here.

## Templates

A template is what a tab begins with: which frames stand where and at which side the chat, a workflow, the AIs with their models, and words to them about what is made there. It does not hold the
project, the chat and the files of the work.

- **Opening one**: `+` → "Templates" → its name. With Focus come "Sketches", "Bug fix", "Picture series", "Long text": each a workflow (see "Workflow") with its frames. When a template names no AIs
  the tab gets the one that was last taken alone.
- **Making one**: `+` → "Templates" → "New template…": an empty tab, nothing stands in it and nobody. Add an AI with the `+` above the chat, tell it which frames are to stand where and which workflow you
  need, try it out, then ask it to save the template. "Save this tab as a template" works in any other tab too.
- **Changing one**: open it, change what you want with the AI, ask to save it under the same name. A tab works on a copy of the workflow, so the template stays as it was until then.
- Each is a folder with `template.json` and the file of its workflow (with the folder of its name, if it has one) in `%APPDATA%\Focus\plugins\template\` (macOS: `~/Library/Application Support/Focus/plugins/template/`), found without a restart; updates never touch
  them. A workflow of the user's own that is in no template (`plugins\workflow\`) stands in the menu among them.

## Workflow

A workflow is a scheme by which AIs and the user hand work to each other: for example one AI draws sketches, another compares them
with the task and returns the poor ones, the user picks. Nobody has to pass anything on by hand. The user tells an AI of the chat what
they need; it opens or writes the scheme, starts the run and says when it is over. "Square", "parcel" and "valve" below are words of this guide: to the user say a step, what is handed over (the sketches, the remarks), at most so many rounds.

- **The scheme** is read from the top down. A card is a square, one thing somebody does; the round sign at its left says who: an AI made for this work alone, in the colour of its kind, the user (a little person), or Focus's program. Its name stands under
  what is done, with the round. A square that has nothing to show yet is small; it grows when there is work in it and for what was made. Small round signs over the first square, or beside the name of a stage, are the participants that live there. The small picture at the edge of a round sign is the AI's account. Coloured lines lead from who gives to who takes, and the name on a line is the parcel
  (a text, pictures, a choice): under the mouse the name and its lines are lit, a click opens what was given. A thin pale line only brings something along. What comes back is a dotted line until something has gone there, then a full one;
  the dots beside its name are the rounds of a valve: how many times the work may go back before it goes on anyway, to whoever looks at it next. Each of several checkers has rounds of its own. Where more than three lines meet at a side they share one trunk. A scheme wider than the frame is drawn smaller, then it scrolls: the middle mouse button held takes it along in any direction, wherever it was pressed; Shift and the wheel go sideways.
- **Several schemes in one tab.** When the tab's workflow folder holds more than one, their names stand side by side in the frame's head beside "Workflow" (of many the first ones, the others under "+N"): a click opens that one. While a run is at work the tab stays with its scheme, the other names are dimmed until it is over.
- **Scheme or Code.** The two buttons in the frame's head show the same scheme as squares or written as C# code, to be read, not edited: who works, what happens step by step, the round of checks that repeats written once, under "Common methods" what stands behind `Checked`, `Judge` or `Accept`. The code is English
  in every language of Focus, the names are those of the scheme. While a run goes on, the yellow line is where the work is; beside each line stand its round, its answer and how long it took. A click on a line opens the card of its square at the right, with its chat and, where the user decides, the same field and buttons as on the scheme; a click on
  the name of a method, a stage, an AI or a result goes to where it is written, "Back" or Alt+← returns; a name in a remark opens what was given. The choice is kept for the tab.
- **Done together.** A square with several names in it is done by a team: they solve one task together, each of them all of it, talk it over in a chat of their own and hand over one common result. Only they hear each other. There may be several teams
  in a scheme. A work that is to be cut into parts needs a square for each part: tell the AI that writes the scheme so.
- **The chat of a square.** While AIs are at work in a square its last three messages stand in it, a line each. A click on the square lets it grow: there the whole talk stands as in the chat, long messages in full, with what came along with them, to be scrolled, and a
  field to write to those who work there, with the paperclip, the microphone and Send of the chat; a click past it, or Esc, makes it small again. An AI alone in its square has such a chat too. The user's words reach the AIs at once; written while the square
  rests they come with its next call. After the run the talk can still be read.
- **What was said goes with the work.** Words of the user at any square, or told to a run by the AI that leads it, are known to everybody who works on it later, together with the versions of the work and the remarks on it. A later word outweighs an earlier one and the task: "5000 triangles, a little more is fine"
  holds for all who check from then on. A program only says what it measured, an AI judges it by the task and by those words; only a failing test and the like send the work back by themselves, and the user may let that be too, saying why.
- **A small lock** at a name: this AI sees only what it is handed, not the task, the user's words to all or the other steps ("the broken telephone", a judge who is not told whose work it is). Words to all do not reach it, its own chat does.
- **The case** (the button over the scheme): what holds now - the work, the open remarks with "Leave as is" and a reason, the words of the user - and under it all that happened, in its order; the arrow of an entry leads to its square. **"Tell them all"** beside it says something to everybody at work
  in this run, or in all of them; before it is sent it shows who will hear it.
- **Those who look on.** Some schemes check the work beside its way: the work goes on at once, and AIs that only look stand at the right of each step, on a dotted line: "looking…", "no remarks", or, in red with a raised hand, what they found in a few
  words ("square steering wheel"). They hold nobody up and send nothing back. A click on a hand opens all of it, "details" the whole remark. In such a scheme the user's steps have the button "Go back…", and so has every hand: it lists the stages behind with the flags found
  there and what the user said there. Write what is wrong, tick what is to be mended (the user's own words are ticked from the beginning), click a stage, "Redo from stage 5": from there on everything is made once more, what is not made anew yet stands grey. "Redo and forget
  the later stages": what was made, said and remarked from there on is gone, and the AIs there begin with a clean memory. "I don't know where the mistake is": the AI that leads looks for the stage and goes back there. In the chat it may be told too, in any scheme with stages.
- **The opinion of the AI that leads.** At some steps (which of three sketches) it thinks along: "the producer has an opinion" under the field shows it under the mouse, a click takes it over. When nobody touches the step for a minute after that, the opinion goes in the user's place and the
  step says "the producer chose"; one movement of the mouse in the step stops that, then it waits for the user as long as it takes. The last step always waits.
- **Stages.** A long scheme is divided into stages, one under another: folded, a stage is a card with its number, its name, the signs of those who work there and how it stands (how many squares, not started yet, at work, waits for you, done). They are folded until the user
  opens them, and stay as the user left them while the run goes on; by itself a stage opens only when the user is needed in it. The folded stage where the work is stands out: larger, lit in the colour of who works there, with what is being done. What came out of a stage stands on its card, a picture, a file or the first words: a click
  opens that, a click elsewhere on the card opens or folds the stage. "Earlier round": the work was returned to a stage above it. "Out of rounds": the work went on although the checks still refused it.
  A stage may hold stages of its own, numbered "2.1", "2.2". An open stage lies on a ground of its own: in its upper left corner stand its number, its name and the signs of the AIs that live in it. A click anywhere on the ground's upper edge folds it, or on the round button at its right, which stays in view while the stage is scrolled.
  With Alt held a click opens or folds the stage with all the stages that lie in it.
- **Where an AI lives.** In the block its sign stands in: it works there and in all that lies inside, and remembers what it did. Its program runs while there is work in its block; when the work has left it, or the AI has had nothing to do for
  five minutes, the program is closed and the sign dimmed. When the work comes back, it goes on in the same conversation. An AI whose console is open, or whom the user is writing to, is not closed. Where an AI is to live is told to the AI that writes the scheme.
- **Squares without an AI** are signed with Focus's own mark and name, for Focus does them: the scheme's own calculation, a program, for example the tests, or one of the precise tools. The command, or the name
  of the tool, is told under the mouse. "Not all was checked", in yellow, with the reason: a tool could not look at all it had to. A started workflow runs its programs and gives its AIs the rights it names (commands, the internet) without a question: whoever takes a workflow from somebody else looks into its file, or has an AI look, before starting it.
- **"For each"** (a card with the sign of a stack): the same small scheme for every chapter, file or source, several side by side; above it stands how many are through. A click on one shows its course. In a series and
  here only what you mark is made again, the rest stands.
- **A run.** The step where the run stands now has a frame and a sign on its upper edge, "Now · 4 min" or, in yellow, "Waiting for you"; no other step has one. **Times**: the run's tab, each stage and
  each step tell how long there was work; the time the user is waited for, Focus is closed or the computer sleeps is not in it. It is kept with the run, and a new run about the same (of the same title) that takes the place of an unfinished one goes on
  counting. How long the user is waited for stands apart, at their step and on the run's tab, and goes into no sum. When it is out of sight, a button at the edge it lies behind names it and leads there. When
  the work has gone back, the steps below are grey and say "earlier round" until it comes to them again, and only the lines of the present round are lit. Of more than two parcels on one line one name is seen, the one that went, with the number of the others; a
  click lists them. The same given to several leaves a step as one line that parts on its way. One line on the card at work says what its AI does now (of several each a word, with a dot in the colour of its sign; all of it under the mouse). What it gave appears on it, and a click opens a picture large. A text over 4000 characters reaches a participant as a file it is told to read whole. The rounds stay:
  every version of a parcel can be looked at. Several pictures given together open as a row (see "Several pictures"). When the work comes to the user's square, the tab calls them (yellow "!") and the square opens, first and large
  what is to be decided upon: the pictures, up to three side by side, each with a line under it for a remark on that very picture and, where one of them is to be chosen, with its own buttons (take this one, more like it); or a model that is turned right there (Ctrl and
  the wheel bring it nearer, a click opens it large) with the first lines of what its maker says. Right after it stand a field for words on all of them and a button for each decision, with pictures in the free place of their last row. The
  remarks go with any button, each under the number or the name of its picture; what is sent to be made again are the pictures with a remark, or all of them when something is written to all: a line over the button names them. When one is taken
  while a remark lies there, Focus asks for a second press, for nobody will mend it. Circles to mark pictures are there only where several are chosen together. A button that takes a file of the user's own comes once one is added. Everything
  else, the open remarks of the checkers too when there are many, lies in rows below that a click opens. The field has the paperclip and the microphone too; while speech is recorded only Stop is in it, and a press on a decision stops it and sends what was said.
  Files may be pasted into both fields or dropped on the square: the AIs get them with the words, a video with its frames and its sound.
- The decision may also be told to an AI in the chat; it passes it on. How the run goes on is seen on the scheme, not in the chat: there stand only its end with the pictures it made, a square
  for which time decided, and what went wrong with the run itself.
- **Participants** do not write in the chat and are not among its AIs. A click on its round sign shows its model and how it does, with the button "Open the console". When one asks a permission, the card
  comes to the chat as for the other AIs. When one cannot go on, the AI that leads the run is told and answers it.
- **Result.** The scheme ends with the block "Result". Before the run is over it says what is to come. Then it shows the main thing large: a model is turned with the mouse, a clip or a sound is played, a text is read there;
  a row under it holds the other things, a click shows one large. At the side: how the work got here, stage by stage, with the choices and corrections of the user, and the last word of the checkers (a click shows
  it whole). Under it: "Open large" (over the page), "Beside: …" (next to the chosen picture, in the Result frame), "Textures" of a model, "Show in its folder".
- **Stop** in the frame's head ends the run at once; what is made stays in the tab's folder, `workflow/runs/<number>/`. The files that were given there are read-only: every version stays as it was; to work on one, save it under another name or take a copy
  (and take the read-only mark off the copy). The same file in many versions takes its room on the disk once; the tabs' list and the export count it so, while Explorer adds it up for each folder.
  Every version that was given stays, sketches and shots of all rounds too. What the AIs leave beside them and a program can make again (tries, renders, caches) goes by itself: when the same step has done its next call, the last
  of it at the end of the run; of many tries of one thing (one name in several folders) only the two newest stay even in the last folder; scripts, the newest working files, painted pictures and what is spoken of in a text or a chat stay. Runs begun with a Focus that did not do so are left as they are. When Focus
  is closed and opened again, its runs stand as they stood: what waited for the user waits on, the participants that were at work take their work up again by themselves, a few seconds after the start. When a closed tab is opened again, a run that waited for the user waits on; one whose participants were at work is interrupted:
  its results are there and "Go on" in the frame's head (or the user's word to the AI) goes on with it. The same button stands at a run that could not go on by itself; the reason is written above the scheme:
  a program is missing, its files were changed, Focus ended abnormally within two minutes after its participants had gone on. The time Focus is closed or the computer sleeps is not counted.
- **Several at once.** One scheme may work on several tasks side by side: "make the lamp, the chair and the table" starts a copy of it for each. Above the scheme stands a row of tabs: first the scheme itself,
  without a run, then the copies with their numbers and what each is about. A copy has AIs of its own, called by its number (Elsa-1, Elsa-2), its own files and its own chats. The sign in a tab's corner tells how it stands: a blinking "!" - it waits for
  the user, a turning ring - at work, a tick - done, a clock - it waits until an AI is free, a plain "!" - something in it stands, two bars - stopped or interrupted. Stop and "Go on" belong to the copy that is open. When the user has decided in one copy and another waits for them, that one comes into view. A
  finished or stopped one goes off the row by the × that appears over its tab, or at a word to the AI ("close the lamp and the chair"), its files stay. Copies know nothing of each other: what is common to them (a sample, a style) has to be in the task of each.
- **How many AIs work at once.** All copies begin together, but only so many AIs of each program work at the same time in the tab: 3 ChatGPT, 3 Claude, 3 Gemini, 3 Grok, and 2 programs the scheme runs itself (a render, a build). The signs in the frame's
  head show it, "2/3": two at work, three at most, coloured when somebody waits. A click on them opens the numbers, − and + change them; or tell the AI that leads ("let three lamps go in parallel": it works out the numbers, and says so when
  that is a lot). A step says "waits until ChatGPT is free" and goes on by itself, whoever asked first goes first. What waits for the user holds nobody up. Below what one run needs at its peak the number does not go, the card says who is needed at the
  same time: an AI lives in its block and in all that lies inside of it, so those of the blocks around count too.
- A run spends the limits of the subscriptions its AIs work under: they stand under the message box beside those of the chat's AIs, grey while the
  participant is not started. When limits run low, a participant is paused as any other AI.
- **Files.** A workflow is a plugin of Focus, a TypeScript file `<name>.ts`: one block with its AIs (kind, name, prompt), parcels, squares and
  arrows. Focus looks for it in three folders, anew each time, so that a file put there is found without a restart: `workflow/` of the tab's
  folder (for this tab alone), the user's own `%APPDATA%\Focus\plugins\workflow\` (macOS: `~/Library/Application Support/Focus/plugins/workflow/`;
  updates never touch it), and `resources\plugins\workflow\` next to `Focus.exe` (macOS: `Focus.app/Contents/Resources/plugins/workflow/`) with
  those that come with Focus: "Sketches", "Bug fix", "Picture series", "Long text". What a scheme brings along (scripts, samples) lies beside it in a folder of its name and goes with it, into a template too; a run works with a copy of that folder as it was at its beginning. The AIs write new ones at
  the user's word: "save this workflow" puts it into the user's folder. An edit during a run counts from the next start. A scheme's code runs apart from Focus: it reads the tab's folder, writes nothing
  and has no network. Before writing or changing one read `WORKFLOW.md`, the whole API, in the folder of those that come with Focus.
- **Starting one**: `+` → "Templates" → its name: a new tab with the scheme and an AI in the chat, tell it what is to be made. A new one is written by an AI at your word: in a new template or in any other
  tab.

## Microskills

Short instructions in a craft that come with Focus: how one kind of work is done well. An AI that gets a task looks whether there is one for leading such work (`microskill_help`), and gives the others to the participants of a workflow.

- **On the scheme** each square of an AI has a row for them under the names: a plate with the microskill's name, a click opens its text; an empty dashed place when it has none. To have one given to a step, or taken away, the user says so in the chat.
- **A participant gets the whole text with every call** of such a square; the prompt of the step, the task and the user's word count for more than it does. A run works with the texts as they were when it began.
- **The user's own** lie in `%APPDATA%\Focus\plugins\microskill\` (macOS: `~/Library/Application Support/Focus/plugins/microskill/`), a folder for each with `MICROSKILL.md` in it; those of one scheme in `microskills/` of the scheme's folder. One of the same name goes
  before that of Focus. A template takes along those its workflow uses. How they are written: "Microskills" in `WORKFLOW.md`.

## Experts

Strong AIs that give advice. An AI of the chat asks an expert at a fork that matters (a plan before it is built, a choice that is dear to undo, a problem that does not give in), or when the user tells it to; the expert's AIs read, think and give one
answer. They change nothing.

- **The Tech Review** (`tech-review`) comes with Focus, for technical decisions: the strongest Claude, ChatGPT and Gemini. Each thinks alone first and does not see the others; then Focus gives each the words of the others and they answer them, one round, or two while they do not all agree; the first
  one writes the answer: the decision, why, what breaks, the first step, where they did not agree, what nobody checked. An expert may also be a single AI: it answers at once.
- **What they may do**: read the tab's folder, the project it works in and the folders of the files named in the question, and the web. `ask_expert` answers with these folders: what matters elsewhere has to be named in `files`. A whole disk, the user's whole folder and the folders in which programs keep sign-ins (`.ssh`, `AppData`) are not opened. Claude, Gemini and Grok are held within them; ChatGPT is told of them
  but not held there, only writing is closed to it: it could read other files of the computer. They have no terminal, no tools of Focus, none of the user's MCP servers and nothing to write with; nobody is ever asked for a permission,
  what is not allowed is refused at once. Their programs run out of sight and end after each turn.
- **git, to look only**: they look into the repositories of the folders open to them by themselves (log, show, diff, blame, grep, status and the like, the whole history). Focus runs the command; whatever writes, fetches or starts another program is refused.
- **Review of a branch or a pull request**: Tech Review has the microskill `code-review` for it. The question names the branch or the commits; what is not on this computer yet has to be fetched before.
- **It costs** several turns of several strong AIs from the user's usual limits, and minutes: a turn takes 10 at most, the whole 25. The one who asks may set a shorter term, from 2 minutes; every turn gets its part of it. Up to 5 minutes there is no discussion: the first thoughts, then the answer.
  Each is told how long it has; one who is late is not waited for, and the answer names it. One consultation goes on in a tab at a time, two in the whole Focus, the others wait.
- **When one cannot come** (its program is not installed or signed in, its limit is past the line of the autopause, its model is not offered, no answer in time) it goes on without it: one who can think
  is enough. The AI that asks hears at once that the expert has begun but not in full, who is missing and why, and the answer names them too. When nobody can come it hears that at once instead.
- **When all drop out before the one answer is written** but some have said what they think, the one who asked gets those thoughts as they are, under the plain words that there is no common answer, with who dropped out and why.
- **The answer** goes only to the AI that asked: a line in its terminal wakes it. In the chat the user sees a line that it was answered, stopped or came to nothing.
- **They remember** what the same AI asked them before, until it lets them go, begins a new conversation or leaves, or the tab is closed. Every AI that asks has a set of its own.
- **After a restart of Focus** a consultation that was at work is over and does not begin again by itself; an answer that was ready is still handed over.
- **The user's own** lie in `%APPDATA%\Focus\plugins\expert\` (macOS: `~/Library/Application Support/Focus/plugins/expert/`), a folder for each: `expert.json` (`{"id": "<the folder's name>", "v": 1, "microskills": ["advise"], "members":
  [{"kind": "claude", "model": "strongest", "effort": "xhigh"}]}`; `kind`: claude, codex, gemini or grok; up to five members), `EXPERT.md` (its instructions) and `texts.json` (`{"en": {"name": "…", "about": "…"}}`;
  by `about` the AIs choose whom to ask). One that comes with Focus can be switched off, not changed.
- **AIs outside of Focus** (one in a terminal, in another program) can ask them by a command, once the user has turned that on: Settings → Experts, "Access for external AIs"; it is off by default. "Copy the help for the AI" there gives the text for such an AI.
  The command is `%APPDATA%\Focus\experts\focus-experts.cmd` (macOS: `~/Library/Application Support/Focus/experts/focus-experts`), it works while Focus is open: `list`, `ask tech-review --as "<name>" --question-file q.md [--file …] [--dir …] [--minutes 5] [--wait]`,
  `answer <number> [--wait]`, `stop <number>`, `release <expert>`; `--help` tells the rest. The experts are given only the folders named with `--dir` and those of the files named with `--file` (ChatGPT is not held within them, see above). Each `--as` has a memory of its own and gets only its own answers.
  Such a question belongs to no tab: while it goes on a sign stands at the top right of the window, a click opens the consultation with "Stop"; the latest ones are listed in the settings under the switch. One goes on at a time. They are kept in `experts/outside` of Focus's data folder.
- What was asked and said in a tab is kept in `.duo/experts` of the tab's folder, the last 50 questions.
- **In a workflow** an expert does a step of its own (golden, with the discs of its AIs: it is handed what came and gives one parcel of words, or decides which way the work goes), or stands at the side of participants that ask it: a solid line - in every call it
  has to ask and to read the answer before its parcel is taken, a dotted one - it may. While they are at it the card says for how long, a click on it shows the consultation, where it can be stopped. A participant that waits for an answer holds no place among those
  at work. No answer at all: the participant goes on without it and its parcel says "Without advice"; a step stands until the producer has it asked again. A run that is stopped stops its consultations.
- **An expert a scheme needs and that is not here** (none by this name, switched off, none of its programs on this computer) is red in the scheme with the reason, and no run begins. "Add" shows the card that came with the scheme - its instructions are somebody else's
  words, so they are read first - and makes it the user's own (files that changed since the card was opened are not taken: open it once more); "Switch on"; "Replace…" puts another expert in its place for this scheme, the scheme's file is not changed. A template and an exported tab take along the user's own experts their workflows name.

## Precise tools

Tools that come with Focus and measure what neither an AI nor the user sees surely, or make what has to come out the same every time. An AI calls them by name (`tool_help`, `tool_run`), a workflow in a square
without an AI. The user sees them only through what the AIs do with them: there is no window for them.

- **The answer** is one for all of them: *faults* (to be mended), *to be looked at*, *not checked* (and why: "nothing found" and "could not look" are told apart), *measured*, or *clean*; each thing with its place, its number, the
  limit, and a picture where one helps. `report.json` in the folder of the answer holds all of it.
- **Every check can be turned off, made softer or set**: `set: {"holes": false}`, `{"only": ["holes"]}`, `{"stretch": {"as": "look", "most": 2}}`, `{"preset": "strict"}`. The answer says what was off.
  A word the tool does not know is refused, so that nobody takes a check for made that was not.
- **The numbers of a project** lie in `focus-tools.json` in its folder, by the tools' names: `{"palette": {"colors": ["#1c2333", "#e0a030"]}}`. Said once, they hold for every call.
- **Blender**: Focus starts one at the first need, keeps it for the calls that follow, two at most side by side, and closes it three minutes after the last call and with Focus. It works in an empty file and touches
  nothing of the user's own Blender. Blender has to be installed; the tools that need it say so when it is not.
  The tools for models read `.blend` and `.fbx` through it too, scripts inside such a file are not run.
- **To show and to hold side by side**: `sheet` puts a model on one numbered sheet for the user: the sketch first, its sides at one scale, then as the one who uses it sees it, with the mesh when asked. `closeup` shows one and the same
  place large on several pictures and on a model from all its sides. `kept` holds a picture that was drawn anew against the accepted one and marks what else has changed.
- `blender` runs a script of the caller's in it. An AI may call it by itself only as a participant to whom the scheme gave `allow: ["blender"]`; in a square of a workflow it goes like any command.

## YouTube

A frame with YouTube's own embedded player, in every set of frames; folded it is a thin bar. The AIs open it with `youtube_open` when everything is discussed and the user can
go and watch while they work; the user can also paste a link into its field: `youtube.com/watch?v=…`, `youtu.be/…`,
`…&list=…`, `youtube.com/playlist?list=…`, `youtube.com/shorts/…`. When an AI needs the user (a question, a permission, a
message that waits for an answer), the video pauses by itself and the question is in the chat.

There is one player for the whole window: switching tabs does not stop the sound, nor does folding the frame. Links from the player open in the default
browser. No Google sign-in. Videos whose owner forbids embedding show "The owner does not allow this video outside YouTube".

## The AIs' Focus tools (MCP server `focus`)

Every AI in a Focus tab has these tools (Claude's full names are `mcp__focus__<name>`; allowed without prompts). An AI
outside Focus does not have them.

Change map:
- `annotate_change(file, line, why, marks?, kind?)` — after every edit: the short "why" and marks for the edited place.
  With `kind` "doubt" or "issue": a review remark about a card as a whole (the first chip, orange or red); a remark
  about lines goes as one `map_note` with `kind` instead, never both on the same place.
- `new_sheet(title?)` — save the current sheet and start a new one for a new task.
- `map_show_code(file, startLine, endLine, title?, why?, marks?)` — show a piece of code as a "Code" card.
- `map_show_proposed(file, startLine, endLine, newText, title?, why?, marks?)` — show a proposed edit as a diff without
  touching the file.
- `map_show_git(range)` — show git changes as cards: `uncommitted`, `staged`, a commit, or `a..b`.
- `map_clear()` — remove all cards from the current sheet.
- `map_group(title, kind, members, parent?, note?)` — a bubble behind cards (kind: gameobject | prefab | scene | area |
  namespace; members: `path/File.cs`, `File.cs#Method`, card ids, a folder `src/Data/` or a glob `src/**/*.json`; the
  answer says how many cards each member matched). `map_ungroup(id)`, `map_groups()` — remove / list.
- `map_chapter(step, title, members, caption?, next?)` — a chapter of the story (members as for `map_group`, or
  `File.cs:120-140` — line ranges are the way for big files; a card is in one chapter at most; the same step replaces
  the chapter; over 12 cards the chapter is applied and the answer asks to narrow it).
- `map_link(from_file, from_lines, to_file, to_lines, label, from_anchor?, to_anchor?)` — a labelled arrow between
  fragments of two cards (`lines`: `a-b` or one line; empty `to_lines` and `to_anchor` = the whole card).
  `map_note(file, lines, text, anchor?, kind?)` — a note on key lines; `kind` "issue" or "doubt" makes it a review
  remark (the bubble in the kind's colour with its name, the card gets that chip). The anchor (the code of the first line) alone is enough:
  the line is found by its code in the file (at the branch tip in a review tab), `count` lines from it; a code found
  on several lines is refused with their numbers.
- `map_story_set(chapters, links, notes)` — the whole story in one call, shown on the map at once; one answer line per
  item.
- `map_story()` — list chapters, links and notes with their ids; `map_story_remove(id)` — remove one (`s:2`, `l:5`,
  `n:3`) or `all`.

Game engines:
- `unity_where_used(script)` — on which GameObjects in which prefabs/scenes (and ScriptableObject assets) a MonoBehaviour
  is attached (by the script's guid). First call indexes the project's YAML assets.
- (Both: in a branch's copy, which has no scenes and prefabs, they search the project's main folder and say so.)
- `godot_where_used(script)` — on which nodes of which `.tscn` scenes a script is attached.

Code index (C#, Roslyn):
- `find_links(symbol, depth?, direction?, show?, maxNodes?)` — who calls/reads/writes a symbol and what it uses,
  inheritance, overrides, field types; drawn on the Canvas by default.
- `path_between(from, to, maxSteps?, show?)` — the shortest chain of links between two symbols.

Panel:
- `show_graph(nodes, edges, title?, meta?)` — draw a diagram of nodes and edges.
- `canvas_draw(code, mode?, title?)` — draw with JavaScript in 2D or 3D; returns a picture of what came out or the error with
  its line.
- `get_selection()` — what the user has clicked in the panel.

Git and the place the tools look at:
- `focus_projects()` — the projects Focus knows (name, path, main branch, open tabs; this tab is marked, and a tab whose
  folder was switched to another branch outside Focus says so).
- `use_project(project, branch?, create?, base?)` — the tab's tools look at this project from now on: its main folder, or
  with a branch what `open_branch` does; `project` is a name or path from `focus_projects`.
- `add_project(path)` — on the user's word: adds a git repository on disk to Focus's projects (its hosting account is found
  by origin, as with "Add from disk" in Settings → "Projects").
- `open_branch(branch, create?, base?, jump?)` — the tab works on this branch from now on; `create` makes a new one from
  `base` (default: the project's main branch) first. `jump` (the user wants the branch in the main folder): the main folder
  switches to it, as the Jump does (it may have to wait, see `jump_here`). The answer gives the folder the branch is in; nothing restarts and the same
  answer goes on there.
- `jump_here()` — the Jump of this tab, when the user asks for the branch in the main folder (to run or debug it in an IDE).
  The answer says where the branch is now, why the jump cannot happen, or that it waits because somebody writes in the main folder: nothing has moved
  then, it goes on by itself, and a line in the chat says so. Do not ask again; tell the user what it waits for.
- `review_branch(branch, base?)` — the tab's map shows the branch's changes against the base (default: merge-base with the
  main branch); no folder is touched. Returns the ref, the base, the merge-base, a summary (code / asset / .meta / other
  files, the top 5 folders by changed files), how to review and the project's review instructions.
- `review_verdict(merge, merge_confidence, impacts?, recommendations?)` — once at the end of a review: the verdict card at
  the top of the git column. Calling it again replaces the card.
- `set_commit_message(text)` — put a commit message into the "Staged" commit field for the user to review and commit; it never
  replaces words the user has typed there.
- `create_pr(title?, description?)` — create a pull request of the tab's branch into its parent with the project's
  account; returns the link.
- `set_tab_topic(word)` — one word about what the work in this tab is about; shown on the tab.

Frames of the AIs' half:
- `frames_set(set)` — the set of frames beside the chat: none, git, code, code_result, result, board,
  board_result, map_board, workflow, workflow_result; or an arrangement of one's own, "git 25 | workflow / board 30": `|` side by side, `/` under it, brackets for a
  group, numbers for percents.
- `frames_get()` — the set that is there and who chose it.
- `youtube_open(url?)`, `youtube_pause()`, `youtube_play()`, `youtube_fold()`.

Templates (see "Templates"):
- `template_save(name, about?, words?)` — keeps the tab as a template of the user's own: its frames, the open workflow, the AIs, the words to them.

Workflow (see "Workflow"):
- `workflow_open(name?)` — open a scheme of the tab, of the user or one that comes with Focus: draws it and answers with it in words or
  with all its errors. Without a name: which there are, their folders, where the help is.
- `workflow_try(name?)` — play it through without AIs.
- `workflow_start(name?, text?, files?, again?, max_calls?, title?)` — start a run with its task (a reference to the board in `text` takes that item along); the caller leads it and is woken when it ends or is stuck. Several starts: copies side by side.
- `workflow_places(chatgpt?, claude?, gemini?, grok?, programs?)` — how many AIs of each program work at the same time, over all runs of the tab; without numbers: how it stands, what one run needs at its peak. Fewer than that is refused, with the reason.
- `workflow_state(run?)`, `workflow_stop(run?)`, `workflow_resume(run?)` (goes on with an interrupted run; after a restart of Focus runs go on by themselves), `workflow_close(runs)` (runs that are over leave the row of tabs, their files stay).
- `workflow_answer(call, message?, parcel?, text?, pick?, files?, without?)` — pass on the user's decision told in the chat (`message` — the
  number of their message), or words for a stuck participant; `without` — a team goes on without those of its own who cannot work.
- `workflow_back(to, message?, text?, must?, forget?, run?)` — back to an earlier stage at the user's word: from there on everything is made once more; `must` — the flags of those who look on that have to be mended, `forget` — all that was made and said from there on is gone.
- `workflow_suggest(call, parcel, text?, pick?)` — the opinion of the one who leads at a square of the user that asks for it; it goes in the user's place when nobody comes.
- `workflow_tell(runs?, quote?, text?, files?, item?, remark?)` — tell runs what the user says about the work while they go on: those at work read it at once, the others with their next call. `quote` — the
  user's own words from this chat, word for word: they weigh as much as the task; `text` alone guides, it allows nothing.
- `workflow_give(…)` and `workflow_say(call, text?, agree?)` — the two tools of a run's participant: gives its parcel, with remarks on the work (`points`) if there are any; speaks in the chat of its square, without a text reads it.

Precise tools (see "Precise tools"), for the AIs of the chat and the participants of a workflow alike:
- `tool_help(name?)` — which there are; with a name: when to take it, which files it wants, every check and number that can be set.
- `tool_run(name, files, set?, out?)` — run one: faults, what somebody has to look at, what could not be checked, or clean. What takes longer than 45 seconds answers with the
  number of its job; `tool_run(job)` waits for it. Files are taken from the tab's folder, the project, what an AI of the chat drew, and what the user named in the chat with its path; anything else the AI copies into the tab first.

Microskills (see "Microskills"), for the AIs of the chat:
- `microskill_help(name?)` — which there are, a line each, those for the one who leads first; with a name: its text.

Experts (see "Experts"), for the AIs of the chat, and for a participant of a workflow at a step that names experts (those alone):
- `expert_help(name?)` — who can be asked now, who cannot and why; with a name: who thinks in it, its instructions.
- `ask_expert(expert, question, files?, minutes?)` — ask one, minutes: the term, 2 to 25; answers at once with the number of the question, a line in the terminal wakes the caller when it is over.
- `expert_answer(number)` — the answer, for the one who asked only. `release_expert(expert)` — let it go: it forgets, a question it is at is stopped.

Other tabs:
- `add_ai(kinds, request)` — AIs join this tab: `kinds` — one entry for each (`claude`, `codex`, `gemini`, `grok`), `request` — the user's
  words that ask for it or agree. Only at the user's word (also passed on by another AI, tab or session). Returns their names.
- `open_chat(message, title?, kinds?)` — open a new tab in the background (the current tab stays on screen) with an AI like the
  caller, or with those in `kinds` (up to six); its chat starts with `message`. The message says what to do and whether and how to report back. Returns the new tab's id.
- `call_user(text, request)` — a system notification that calls the user to this tab: `text` — the line they read, `request` — their
  words that ask for the call. Only when they asked, once per request; without `request` it is refused.
- `send_to_tab(tab, message)` — a message into another tab's chat, by its id or name. An unknown name gets the list of
  open tabs.

A letter from another tab stands in the chat as a note naming the tab it came from, so the user sees it and the AIs know whom
to answer. They treat it as a task from another AI, not as the user's word. Example: "review these five PRs, one tab
each".

The chat, the board, the result:
- `chat_post(text, reply_to?, images?, quiet?, needs_user?)` — a message into the tab's chat. `images` - up to 6 image files
  (png, jpg, gif, webp, bmp; absolute paths or relative to the tab's folder, or `#54/2` = the 2nd image of message #54);
  `text` may be empty when images are attached. `quiet` - only for the record: shown, wakes nobody. `needs_user` - the AI
  cannot go on without the user's answer: the video pauses and the tab is marked. Returns the message's number and names the
  files that were not attached.
- `chat_history(after?, last?)` — messages of the chat with the user's 👍 / 👎. Without arguments: what the agent
  has not read yet (up to 60; "call again" when more remain); `after` = the messages after that number; `last` = the
  latest N for context. What it returns counts as read (never delivered again); viewing the latest never skips the
  unread ones before them (the answer's "New in chat" line names them).
- `chat_media(n, start?)` — the images and the audio or video clips of message #n as content the model takes in: the
  images as pictures, a video's frames as images (in order, one a second) and, for ChatGPT, the sound as audio (WAV).
  Claude, Gemini and Grok get the frames 12 at a time (`start` = the first frame of the next page, as the answer says) and a note that
  it cannot hear the sound (Gemini: that `read_file` opens the clip itself).
- A tool's answer ends with `New in chat: N (#33 the user, #34 GPT Colin)` when messages came for the agent, and
  the user's messages among them in full (those count as read). A call by an AI's own helper (a subagent) gets no
  such line and marks nothing as read: the chat is its AI's.
- `set_alarm(minutes?, text?, cancel?)` — the agent's alarm for itself: in so many minutes (1 to 142 560, that is 99 days) the text (up to 500 characters)
  comes to it as a message in the chat and wakes it, and those the text names. Without arguments: its alarms with their ids; `cancel` = the id of one to
  take off. At most 5 at a time for an AI; the user sees them and may take them off (the AI is told).
- `duo_title(text)` — names the task (a few words): the tab and the list of earlier tabs show it.
- `duo_summary(text)` — replaces the tab's summary `.duo/summary.md` with this Markdown: what the task is, what is done,
  the decisions, what is left, where things are. The rules ask to update it after each stage and before limits run
  out, reading it first (it replaces the whole file); an AI that joins or starts fresh reads it first.
- `duo_version(message)` — saves a version of the tab's folder: `git add -A` and a commit in the folder's own local
  repository (author: the agent; message: its one line prefixed with its name). Returns the short hash and the number of
  files changed, or that nothing changed; without git, that versions are unavailable. Also saves `.duo/cover.jpg` (see
  "Result"). Called before each "done" of a stage; history is never rewritten.
- `board_get()` — everything on the Board: frames with what they hold, then the loose items - id, kind (card, note,
  rectangle, diamond, ellipse, text, image, frame, arrow), text, place and size in board pixels, colours, arrows as
  `from -> to` with their labels.
- `board_add(items)` — puts items on the Board in one go: `{type, text, x?, y?, width?, height?, color?, fill?, file?,
  frame?, size?}` with type card (the default), note, rectangle, diamond, ellipse, text, image (`file` = a picture,
  absolute or relative to the tab's folder) or frame. An item with x and y goes exactly there (board pixels, in a frame
  too); only items without them are laid out: in rows below what is on the board, or, with `frame`, inside that frame
  (an existing one by id or title, or one added in the same call by its text) under what it holds. A frame grows to
  hold its items; a new frame without x/y wraps its items that have them. Returns the new ids with place and size.
  Short ids (c4, f2, i7) are never handed out twice, not even after a removal.
- Every `board_*` call runs once. When the board cannot finish a change within about 12 s, the answer is "queued":
  the change is done exactly once, and its result (the new ids) comes first in the answer of that agent's next board
  call. A call Focus could not even start before the tool's own wait ran out is cancelled, never done later; a look
  (`board_get`, `board_shot`) on a busy board answers "busy, ask again".
- `board_link(from, to, label?, color?)` — an arrow between two items (by id or exact text), attached to both.
- `board_update(id, text?, x?, y?, width?, height?, color?, fill?, frame?, file?)` — changes an item; a moved frame
  takes what it holds, attached arrows follow; `frame` = a frame to put it in or `none` to take it out; `file` (an
  image only) = a new picture in its place: the item keeps its id, place and arrows, the picture keeps its own
  proportions and fits the old box (centred in it) unless `width` or `height` is given.
- `board_batch(steps)` — several board changes in one call, in order (each step sees what the ones before made; a
  failed step does not stop the rest): each step is `{do: add | update | link | remove, ...}` with that tool's fields
  (add: `items`; update: `id` and what changes; link: `from`, `to`, `label?`, `color?`; remove: `ids`). Answers one
  line per step. Like every agent change it does not move the user's view, except while the user follows that agent:
  then the view goes once to all the batch changed.
- `board_remove(ids)` — removes items (a frame with what it holds, attached arrows with their items); Ctrl+Z on the
  board brings them back, as long as the board stays loaded (see "Board").
- `board_explain(text?, id?, width?, frame?, x?, y?)` — a clear picture that explains something, made from a short text
  without coordinates: `steps` (what lies where after each step), `lanes` (who does what, who sends what to whom),
  `stairs` (thresholds), `compare` (before and after), `time` (how long each thing takes, what overlaps), `table`
  (values that decide), `flow` (choices). Without arguments it returns the format. Returns the picture with its id and warnings, or what is wrong in the text and in which line.
  `id` alone returns the text of a picture made before, `id` with a text draws it anew in the same place. By
  default it is as wide as the board is on the screen (760-1100); a `width` under 640 gives one narrow column.
- `board_page(text?, id?, width?, frame?, x?, y?)` — formatted text as a page whose words the user can select and copy: Markdown
  (headings, lists, tables, code, quotes) with HTML tags where Markdown is not enough (`<table>` with lists in cells, `colspan`,
  `style`); `class="good|bad|warn|dim"` colours a cell, a paragraph or a word. No scripts, no images. Returns the picture with
  its id and warnings; `id` alone returns a page's text, `id` with a text draws it anew in the same place. Width 360-1600, by
  default as the board is on the screen (760-1100); at most 5000 high.
- `board_flow(mermaid, title?, frame?, x?, y?)` — a diagram from Mermaid text (flowchart without subgraphs, sequence,
  class diagram; other kinds and subgraphs come as a picture), made of ordinary board items; `title` wraps it in a new
  frame.
- `board_view(ids?, x?, y?, zoom?)` — moves the user's view of the Board (see
  "Board"): `ids` = items, exact texts or frame titles brought into view (zoomed out only if they do not fit; a
  view zoomed out below 50% comes in to at most 100%; one picture of `board_explain` or `board_page` by its width, a high one from its
  top); `x`, `y` = a board point put in the middle; `zoom` = 1 for
  100% (0.03–30), alone it keeps the middle; nothing = the whole board (at most 100%). Refused while the user follows
  another AI; waits while the user is drawing or the Board is off the screen; answers what the view shows now
  and at what zoom. On a busy board it answers "busy, ask again" like the looks.
- `board_shot(id?, ids?)` — a PNG of the whole board (no arguments), of one frame or item (`id`), or of several items
  (`ids`: just them - e.g. the ids of a reference in a message), cropped to them with a small margin (a frame with its
  title and what it holds), returned as an image with its path (saved in `.duo/tmp`, deleted 30 minutes after it was
  made).
- `result_open(path, device?, clean?)` — opens the task's page in the Result pane for the user and in every AI's
  copy: an .html file or its folder (absolute or relative to the tab's folder) or a local `http://127.0.0.1:<port>/` or
  `http://localhost:<port>/` address (the user's frame loads it when it is first seen); `device` = phone, phone-landscape or desktop, the size the page is made for, for everyone. Opening the same
  page again reloads only the calling agent's copy. `clean` gives that agent's copy new empty storage (localStorage,
  IndexedDB) of its own; the user's pane and the other AIs' copies keep their saves.
- `result_windows(files, labels?)` — 1 to 9 pages or files side by side in the Result pane, for the user and in every AI's copy: `.html` pages, 3D models
  (glb, gltf, fbx, obj, stl), pictures, videos, sounds, texts, tables (csv), code. The mouse, the wheel and the keys go to all of them (see "Result"). A page that
  wants to be led exactly says where its camera is: `window.focusView = { get: () => ({…}), set: (state) => {…} }`, plain data.
- `result_device(device)` — the size of the calling agent's copy, kept until changed (`shared` follows the user's pane
  again); never changes the user's pane or the other AIs' copies.
- `result_pin(on?)` — pins the agent's copy: edits of the page's files no longer reload it, and the answers of the
  `result_*` tools say that a new version exists (with the changed files); `on=false` loads it and follows edits again.
- `result_shot(device?, png?)` — a screenshot of the agent's own copy, returned as the image with its id (`s7`), size and
  path relative to the tab's folder (`.duo/tmp/...`, JPEG unless `png`). Its pixels are the page's coordinates for taps at
  that size; `device` is for that one shot only.
- `result_frames(count?, interval_ms?, device?, png?)` — a series of the agent's copy (2..40 frames, 30..5000 ms apart;
  8 × 100 ms by default), returned as one contact sheet with each frame's number and time; the frames stay as files.
- `result_tap(x, y, hold_ms?, shot?)`, `result_swipe(x, y, x2, y2, duration_ms?, shot?)` — a touch (phone devices) or a
  mouse press (desktop) in the agent's copy, in page pixels. Points from a shot of another size than the copy's are
  refused with an explanation (`shot` names the shot they come from; without it the agent's latest shot is checked) -
  the same for every action with points.
- `result_touch(phase, x?, y?, id?, duration_ms?, shot?)` — one phase of a held touch: `down`, `move` (gliding over
  `duration_ms`), `up` or `cancel`; shots between the phases show the page with the finger held. `id` tells fingers
  apart; on desktop it is the mouse button.
- `result_pinch(x, y, from, to, duration_ms?)` — two fingers around a point from `from` to `to` px apart (Ctrl + wheel
  on desktop); `result_wheel(x, y, dy, dx?, ctrl?)` — the mouse wheel.
- `result_key(key, hold_ms?)` — a key in the agent's copy (arrows, Space, Enter, Escape, Tab, Backspace, Shift, letters,
  digits, F1..F12).
- `result_script(steps, shot?, png?)` — a whole check in one call: steps `tap`, `swipe`, `down`, `move`, `up`, `cancel`,
  `pinch`, `wheel`, `key`, `wait` (ms), `wait_for` (a console line with `text` or a visible element by `selector`, with
  `timeout_ms`), `shot`, `frames` (count, interval_ms) run in order with no pause between them. Returns one contact sheet
  of its shots and frames with times from its start, the steps' times and the new console lines. A failed step stops it
  and cancels every touch still held.
- `result_eval(js, timeout_ms?)` — runs JavaScript in the agent's own copy only and returns the value as JSON (or the
  error); with `await`, a function body that returns the value.
- `result_console()` — the copy's console since the last call: errors (uncaught exceptions, files not found), warnings,
  logs and its reloads with the changed files that caused them ("reload interrupted" when a newer reload cut one short).
- `result_reload(clean?)` — reloads the agent's own copy (a pinned copy gets the new version); `clean` as in
  `result_open`.

Problems of Focus itself:
- `report_focus_problem(text, summary?, kind, pasted_images?, images?)` — a report to the Focus developers about Focus
  (not the project, not Claude Code). Claude sends one on its own (`kind` auto) when a Focus tool or feature clearly
  fails, once per problem, or when the user asks "report a Focus problem" (`kind` user: Claude asks what happened and
  whether to attach screenshots). Images the user sent in the tab reach Claude as `[Image #N]`; `pasted_images` = how
  many of the latest ones go along (Focus knows their files); `images` - paths of other image files. `text` is in
  English and describes Focus's behaviour only - never names, paths, files, branches, tasks, code or content of the
  project. `summary` - one plain sentence for the person about what went wrong, in the language Claude speaks with them;
  it is shown in the window and never sent (without it the window shows the first sentence of the text). Before
  anything is sent Focus replaces every name it knows (open projects, folders, branches, remotes, tab names, the user's
  and the computer's names) and anything shaped like a path, link, email, task id, commit or file name. Claude gets its
  answer at once and goes on (about a report the person asked for it says that it goes only when they press "Send");
  the report waits in that tab without popping up or taking the keyboard: a bug badge on the
  tab and a small "Focus problem report" pill in the page's top right corner (with a count when several wait; the same
  text twice is kept once). A mouse click on the pill or the badge opens the report's view over that tab's page: a
  warning-colored header with the tab's name; it says that Claude found a Focus failure (or that the person asked to
  report one) and offers to send a report to the Focus developers, shows the summary under "What went wrong", lists what
  goes (the English description and what was replaced in it, the screenshots with their thumbnails, the versions) and
  keeps the exact text folded under "Exactly what goes". Buttons: "Send", "Send without screenshots" (when there are
  screenshots), "Don't send" - mouse clicks only; keys never answer. Esc, a click outside or "Fold" fold the view back
  to the pill, and the focus stays where the person was typing. Several reports are shown one after another. After a
  send the pill says for a few seconds whether it went; one that did not go waits on and can be sent again. Nothing
  leaves without a click on a Send button.
  With the text go only the Focus, Claude Code and system versions and a random number of the installation. Screenshots
  (up to 3) are re-encoded (their metadata dropped) but not cleaned - the person looks at them in the window.
- Crash reports: when Focus itself fails (its main process, window, GPU process or a project's C# server, or the
  previous run ended without a normal exit: then the error lines of Focus's own log), it sends the error, its call stack and the versions to the Focus developers
  on its own, cleaned the same way, without screenshots or dumps; a line in focus.log says so. The same crash goes once
  per Focus version, at most 5 a day; offline ones wait for the next start. Settings → General → "Send Focus crash
  reports to the developers automatically" (on by default) turns it off.

So the user can simply ask Claude in a tab: "show me where this is called", "show what you plan to change before
changing it", "show the last commit on the map", "draw how these classes are linked", "prepare a commit message",
"create a pull request".

## Code index

The C# server indexes the project's C# code (loads `.csproj` files, including Unity-generated ones). The first indexing
of a big project takes a while; tools answer with a "please wait" message until it is ready. The index is cached in
Focus's data folder and updated when files change. A load that failed is tried again by itself. For names under an inactive `#if`
`find_links` may say that only a part of the files was checked; asked again it goes on from there. Links between cards on the map also come from this index. Projects
without C# still get the change map, git panel and canvas; only the code-index tools have nothing to work with.

## Skins

Each project can have its own skin (right click on any of its tabs, or in Settings → "Projects" next to the project): every tab of that project wears
it, which helps telling projects apart. Switching between tabs of different projects cross-fades. "Focus" is the
default; the others are dark with a drawn or photographed picture ("Teal", "Forge", "Midnight", "Planet", "Aurora", "Earth",
"Sakura", "Rain", ...), and five are light: "Lagoon", "Morning", "Fair sky", "Petals", "Paper". The list of skins shows a small
picture of each. With a light skin everything in the tab is light: the chat, the map, the board; the console keeps the
colours of the program in it, made readable on the light ground.
Skins with a picture behind the panels show it blurred through the console; the git cards and the map let it through
just as much (each skin in its own way), the YouTube player does not.

### Your own skins

The user's own skins live in `%APPDATA%\Focus\skins\` (macOS: `~/Library/Application Support/Focus/skins/`), one folder
per skin: `skin.json` + `skin.css` (+ optional pictures). "Open skins folder…" at the bottom of every skin list opens it.
They appear in every skin list after the built-in ones. Focus watches the folder: an edit to a skin's files applies at
once to every tab wearing it, without a restart. Before making or changing a skin, read `SKINS.md` in the built-in skins
folder (`resources\skins\` next to `Focus.exe`; macOS: `Focus.app/Contents/Resources/skins/`): it lists every skin field
and variable. The easiest start is a copy of a built-in skin folder from there into the user skins folder.

## Settings (`⚙`)

- **General** — Focus itself:
  - The first line: the version, how it stands with updates, "Check for updates" (or "Update", or "Download and install").
    "Update automatically" (on by default) — see "Updates". When a version is available, "What's new" at the end of the page
    lists the changes of every release between the installed version and it.
  - "Interface language": "As in the system" (English when the system's is neither of the two), "English", "Русский". The window
    changes to it at once; the tabs stay and the AIs go on with their work.
  - "Versions of the tab's folder" (off by default) — see "Result".
  - "Send Focus crash reports to the developers automatically" (on by default) — "What is sent" there says what.
- **Working with AI**:
  - "Trust the folders of new tabs" (on by default) — Claude Code, Codex, the Antigravity CLI and Grok Build do not ask about each new tab's
    folder (see "Folder trust").
  - "GPT asks me for permission in the chat" (off by default) — what ChatGPT needs beyond its folders it asks the user, not OpenAI's
    automatic reviewer (see "What ChatGPT may do without asking").
  - "Install the Focus guide for Claude Code" (on by default): on — Focus puts this guide as the skill `focus` into
    `~/.claude/skills/focus`, so any Claude Code on the computer can tell what Focus is and how to use it; off — the folder is removed.
- **AI subscriptions** — a second Claude or ChatGPT beside the computer's own login (see "Subscriptions" in "The AIs of a tab").
- **AI limits** — at which percent of the 5-hour and the weekly limit AIs are paused, stopped and switched off (see "Autopause" in "The AIs of a tab").
- **Voice input** — the models that turn speech into text: download, choose, delete (see "Voice input" in "The chat").
- **Shortcuts** — "Frame to chat": the key held over the result (Alt, Ctrl or off) with the left mouse button (see "Result").
- **Projects** — the "Work copies folder", where the tabs' folders and the branches' copies live; the projects Focus knows and their
  settings (see "Projects").
- **Git accounts** — the accounts on GitHub and Bitbucket (see "Accounts").

## Updates

The installed Windows app checks for updates about 10 seconds after start and every 6 hours. "Check for updates" in
Settings → General checks at once.

- **"Update automatically" is on** (Settings → General, the default): a new version is downloaded in the background,
  without a word. When it is there, the tab bar says "Focus X is ready" and the button "Update" pulses. The version is
  installed when Focus is started the next time, or at once by the button.
- **Off**: the tab bar shows "Version X is available" and the button "Download and install"; nothing is downloaded before
  the click. The click asks the server again: if another version is there now (or none), only the words change and the
  next click is awaited. The same version is downloaded ("Version X: downloading N%"; the tabs keep working) and
  installed.

If AIs are working at the click, Focus first asks "Update Focus now?" and names them with their tabs: an update cuts them off
in the middle. Nobody works: no question. Then the tabs are saved and closed (a few seconds), and a small window in the
middle of the screen shows what's new and the progress of the installation. Focus starts by itself, tabs and
conversations come back. The same window appears when a downloaded version is installed at the start of Focus; that does not happen
while another Focus is running, or after two installations of the same version that failed (the button still works).

If there was no answer or the download broke, the strip says "The update did not start — try again" and the button works
again. If the installer could not replace the program, the installed version starts again. A build that was not installed with the
installer (unpacked folder, run from sources, macOS) does not update itself ("This build does not update itself: install
Focus with the installer").

## Installation and data

- Installer `Focus-Setup-<version>.exe`: installs for the current user only (no admin) into
  `%LOCALAPPDATA%\Programs\Focus`, shortcuts on the desktop and in Start; one installer page asks for the work copies
  folder. The installer and updates never touch user data.
- **Data**: `%APPDATA%\Focus`:
  - `settings.json` (language, work folder, updates), `state.json` (open tabs, layout, drafts),
    `projects.json` (projects, their accounts and skins; every repository with an open tab is in it;
    `projects.json.bak` = the list before the last save, used when the file is missing, empty or broken -
    a broken one is kept as `projects.json.broken-<time>`), `accounts.json` (accounts; tokens encrypted by the OS),
  - `ai-accounts/<id>/` (the added AI subscriptions: the login, settings, memory and conversations their programs keep),
  - `codex-index/` (the list of the tabs' ChatGPT conversations; the conversations themselves are in Codex's own folder),
  - `teams.json` (the AIs that worked together in the last 50 tabs that had several kinds),
  - `voice/` (the downloaded voice models; uninstalling Focus deletes them),
  - `marks.json` (marks list),
  - `projects/<folder>-<hash>/` (code index cache and saved map sheets per folder),
  - `paste/` (pasted images), the git credential helper files.
- Nothing is written into the user's repositories except, when an account is bound, the repository's own `.git/config`
  (author, origin URL, credential helper or ssh command).

## Typical questions and problems

- **Something Focus promised did not happen (a move, a jump) or happened oddly.** Focus's log is `focus.log` in its data
  folder (on Windows `%APPDATA%\Focus\focus.log`, the previous one `focus.old.log`): read its end - each step and why
  one did not happen are there, with times. Quote only the needed lines in a report (report_focus_problem).
- **"New MCP server found in this project" in a branch's copy.** The project's own MCP servers (`.mcp.json` in the
  repository) are approved per folder by Claude Code. Focus carries the decision made in the project's main folder
  (and its other copies) into each tab's settings; with no decision yet the question comes once, in the folder where it
  is answered.
- **"Do you trust this folder?" when a tab opens.** This is the AI program's own safety question. Focus never
  answers it for a tab unpacked from an archive; for the others it comes only when "Trust the folders of new tabs" is off in Settings →
  Working with AI. It stands in the chat as a card; "Yes, and in all Focus tabs" there ends it for every tab.
- **ChatGPT asks for every change.** Its folder is not one it may write in: add the project to Focus (Settings → "Projects"), or its own
  config says `sandbox_mode = "read-only"`. If it asks only about the network, other folders and commits, "GPT asks me for permission
  in the chat" is on in Settings → Working with AI, or its config says `approvals_reviewer = "user"`. What it may do is in "What ChatGPT may do without asking".
- **Gemini or Grok waits for a sign-in or shows its first questions.** Open its console (the card's button, or right click on its name) and go
  through them there: Google's sign-in opens in the browser.
- **Push/pull fails with "Focus is not running…".** The project uses an HTTPS account; git takes the token from the
  running Focus. Start Focus and repeat the command (or switch the account to SSH).
- **New computer: the account list is empty / "Add from disk" finds no account.** Choose "Create an account for this
  project" (or "+ New account" next to the project): the form is filled from the repository; add the token, "Check",
  "Save". Accounts are not synced between computers.
- **"No account with a token" when creating or cloning.** Add a token to an account in ⚙ → Git accounts.
- **"No GitHub/Bitbucket account: ⚙ → Git accounts" on a pull request.** Create an account for that hosting.
- **"Account "…" has no token" / "has no email".** Edit the account: add the token; for Bitbucket also the Atlassian
  email.
- **"No access to the microphone".** Windows: Settings → Privacy & security → Microphone: "Microphone access" and "Let desktop apps access your
  microphone" are on. macOS: System Settings → Privacy & Security → Microphone. "Nothing was heard": the system's default microphone is another one, or it is muted.
- **"Unknown hosting for origin".** Pull requests and accounts support GitHub and Bitbucket only.
- **"This repository's account was deleted in Focus".** Choose another account for the project in Settings → "Projects".
- **"Branch X is already open in "…""**. Another tab works on it; use that tab.
- **"The main folder is on branch X, but tab "…" works there as branch Y".** The main folder was switched to X
  outside Focus while that tab still works in it. Put that tab back on its branch (ask in its chat: `open_branch(Y)`)
  or close it, then open X again.
- **A tab is yellow with a warning sign.** Its folder is on another branch than the tab's (switched outside Focus): see
  "Folder switched outside Focus".
- **Where did the old branch's work go after the tab switched to another branch?** Nowhere: it stays in that branch's
  folder (the main folder or its copy), uncommitted work included; opening that branch again finds it there.
- **"The branch is not pushed yet — push first."** Push from "Branch", then create the pull request.
- **"Nothing to commit: stage files first."** Stage files in "Changes" first.
- **"Write a commit message."** The commit field is empty (Claude can fill it: "prepare a commit message").
- **An asset is missing in a branch's copy.** Normal: assets are checked out when they are read or edited; to have the
  whole branch in a full folder, use Jump.
- **The map is empty.** It fills when Claude edits files or there is uncommitted work; ask Claude to show code, a commit
  or git changes on the map. A new task may have started a new sheet.
- **find_links says the index is not ready.** Indexing is still running; wait and ask again.
- **Closing a tab asked about keeping the copy.** The branch has uncommitted changes or unpushed commits in its copy;
  "Keep the copy" leaves it on disk for next time.
- **"index.lock: File exists" / the jump says git is busy.** Another program holds git's lock file of the project.
  Focus waits about 10 s for it. If the file is old and no git process works on the folder, Focus asks "Looks like a
  stale git lock file was left behind. Remove it and try again?" (Yes / No) - it never removes it silently. At start
  Focus also checks the projects: a lock file older than a minute with no git working on it - the same question.
  Focus's own background git reads take no lock (GIT_OPTIONAL_LOCKS=0) and pause while Focus writes (jump, commit,
  stage, revert).
- **A jump failed after it started.** Every step is undone; a window says it in one sentence, git's own words are under
  "Details". "Not everything could be put back": the work is in `git stash` under the shown hashes; look at the project's folders
  first, then `git stash apply <hash>`.
- **Unity (or another editor) cannot read assets of the main folder; the files are ~130 bytes starting with
  "version https://git-lfs.github.com/spec/v1".** They are Git LFS pointers instead of content (`git status` shows them
  clean). In the main folder run `git lfs checkout`, then `git lfs pull` if some stay pointers. Focus does this itself
  after a jump and when a tab first opens the main folder.
- **Where are the changes that lay in the main folder before a jump?** Of a branch with a tab: in that branch's copy. Of a branch without one: in `git stash` of the project, "focus: left on <branch>, <time>"; they come back by themselves with the branch. New files that git does not have never left the folder.
- **"Focus server failed: …".** The C# helper server did not start for that folder; the map and code
  tools will not work in that tab until it starts (restart the tab or Focus).
- **An AI cannot use Focus tools.** Only AIs started inside Focus tabs have them.
- **How do I tell the Focus developers about a problem?** Say in any chat: "report a Focus problem". The AI asks what
  happened; the report waits in the tab (a bug badge and a pill in the corner) - click it to see what goes; it is sent
  only on "Send". "The report did not go: too many reports…" - the limit for one computer per day is reached.

## Mouse and keys summary

- Tabs: click — switch; double-click title — rename; middle click or `×` — close after a 5 s red wave (click the tab to keep it); drag along the bar — another place. Jump — the button in the git panel head.
- The whole window: Ctrl+plus / Ctrl+minus / Ctrl+0 — its size; F11 — full screen. No key closes or reloads it.
- Message box: Enter — send; Shift+Enter — new line; Esc — cancel the reply; drag the line above it — its height (double-click — the usual one). "Stop" on the typing bubble — interrupt that AI.
- AIs above the chat: mouse on it — what it does in words; click — address it; right click — its menu (console, stop, pause, model…); `+` — add an AI; the clock at the right — the alarms.
- Result, a model, a picture looked at large: hold Alt and click or drag a rectangle — "Frame to chat" with the first mark there.
- Git panel: click a part — enlarge it; Esc or its header again — back; click a file — show it on the map.
- Change map: drag empty space — move; drag a card — place it (double-click its header — put back); wheel — zoom
  (scroll over open code); click card — open; Ctrl+click — open one more; click empty — close all; double-click empty —
  show all; click asset — diff window; click a group plate — expand, "−" by a group title — collapse; "?" on a card —
  ask Claude about it.
- Canvas 3D: drag — rotate; right button or Shift — pan; wheel — zoom.
- Dividers: drag between the chat and the AIs' half, at git, between two big frames, between git and YouTube; the corner of the floating YouTube; double click — the usual size. `⇄` in the tab bar moves the chat to the other side.
