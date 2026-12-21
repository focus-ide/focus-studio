# Focus — guide for AI assistants

This guide describes the Focus desktop app as it is now. Use it to answer the user's questions about Focus:
what it is, what it can do and how to do things in it. Answer in the user's language. In the UI, labels exist in English
and Russian; English labels are quoted below.

## What Focus is

Focus is a desktop studio for working with Claude Code on git projects (Windows; Electron app plus a C# helper server).

- **Tab = branch.** Each tab is one git branch of a project with its own Claude Code session in a terminal.
  Several branches of one project can be open at once: one tab works in the project's main folder, the others in
  *thin copies* of their branches (git worktrees with all code; assets are fetched on demand).
- **Change map.** Every edit Claude makes appears on a map next to the terminal as a card (one per changed file, listing the
  changed methods) with its diff and a short "why". Claude can also put any code, proposed edits and git history on the map and
  group cards into bubbles (a game object, a part of the code).
- **Branch files.** A git panel with the branch's commit tree, the changes of a picked commit or of the whole branch,
  staged and changed files: stage, unstage, revert,
  commit, push, pull request (GitHub, Bitbucket).
- **Accounts.** Each project works under one hosting account (GitHub or Bitbucket) for everything: push, pull, fetch,
  pull requests, creating and cloning repositories.
- **Code index.** For C# projects (including Unity and Godot C#) the server indexes the code with Roslyn and gives
  Claude tools: links around a symbol, the path between two symbols, where a Unity/Godot script is attached.
- **Canvas.** Claude can draw 2D schemes or 3D scenes with JavaScript in a sandboxed panel to explain things.
- Skins per project, English and Russian interface, automatic updates of the Windows installer.

Focus does not replace Claude Code: the terminal in each tab is the real `claude` CLI. Focus starts it with extra
tools (MCP server `lens`), hooks that record edits, and a short system note about the map.

## Requirements

- Windows 10/11. (A macOS build can be made from sources but does not update itself.)
- `git` and Claude Code (`claude`) installed and in `PATH`; Claude Code logged in.
- Nothing else for the installed app (the C# server is bundled). Building from sources needs Node.js and .NET 9 SDK.

## Window layout

Top: **tab bar** — one tab per branch/session; `+` button; a small arrow next to it opens the `+` menu; `⚙` opens
Settings; an update strip appears here when a new version is available (see "Updates").

Each tab page, left to right (on the first start; the view panel and the terminal column can be swapped, the side is
kept):

1. **Branch files** (git panel) — a narrow column on the far left; width is dragged by its edge and shared by all tabs;
   can be collapsed ("Collapse / expand"). At its bottom — the **YouTube** mini-player frame (see below).
2. **View panel** — header with view buttons ("Change map", the other views of the same changes, "Canvas"; in a narrow
   panel the main, the active and the last used views stay as buttons, the rest are in "▾"), the `⇄` button ("Swap Claude and the view")
   and a status line; below it the active view; under it a line "Selected: …" / "Nothing selected".
3. **Splitter** — drag to change the width of the terminal vs the view panel.
4. **Terminal column** — Claude Code's terminal, under it the **input panel**
   (message box with buttons "Stop", "⇧Tab", "Send"), at the bottom the **status strip** (see below). The border between terminal and input panel can be dragged. Terminal text size:
   Ctrl+wheel over the terminal, or Ctrl+= / Ctrl+- (Ctrl+0 — default 15 px); one size for all tabs, kept between runs.
   The terminal keeps the whole session (up to 50,000 lines): the wheel and the scrollbar on its right go back to the start.

The first start, and a start with no saved tabs, opens a chat without a project (see "Chat without a project"). With
no tabs open, an empty screen shows "Open project" and "Recent folders".

### Tabs

- Tab title = branch name (or folder name for a plain folder tab; "Chat" for a talk tab). Double-click the title to rename it.
- After the name, a dimmer word: what the work in the tab is about, named by Claude once it understood it (`set_tab_topic`); it is kept between runs.
- Tooltip shows the branch and where it works: "thin copy: <path>" or "main folder: <path>".
- A yellow warning sign before a yellow name: the tab's folder is on another branch than the tab's (switched outside
  Focus; see "Folder switched outside Focus").
- `×` or middle click closes the tab after a 5-second red wave over it; a click on the tab during the wave (the `×` too) keeps it. The `×` sits at the tab's right edge. Drag a tab along the bar to change the order (as in Chrome; a tab is never torn off into a window); the order is kept. **Jump** is a button in the git panel head (see below).
- A tab whose map got new edits while you were elsewhere is highlighted.
- Claude's state on the tab (from Claude Code hooks): an icon before the name and the tab's lower bar in the state
  color — blue spinning ring and a light running along a blue bar = working; yellow "!" and a glowing, breathing yellow
  bar = waiting for you (a permission question); green check and a green bar = finished (goes away when you open the
  tab). Idle tabs keep their project's accent bar. The tab bar shows a yellow chip "1 waiting" (click — the next tab
  that waits; repeated clicks walk through them) and grey "2 working".
- Closing a tab while Claude is working asks "Claude in "…" is still working. Close?".
- The window's place, size and maximized state are restored after restarting Focus (if that place is still on a
  screen; otherwise the window opens at the default size).
- Tabs, their sides, widths, drafts in the input box and conversations are restored after restarting Focus:
  each tab resumes its own Claude conversation.

### The `+` button and its menu

- `+` — a small menu: "Chat" opens a talk tab of the current tab's project (see "Talk tab" below; with no project tab
  open — no tabs, a plain folder tab, a chat without a project — a chat without a project instead); "Duo" opens a short list beside it:
  "New Duo", the 5 Duo projects worked on last (right click - the Duo project's menu) and "All Duo projects…" (see
  "Duo tab" and "Duo projects").
- Arrow menu: "New session in this folder" (another Claude session in the current tab's folder), "Projects…" (the
  projects window: another project, a branch from the list, a branch search or review tab),
  "Another folder…" (any folder, not necessarily a git project), "Continue the last conversation"
  (`claude --continue`), "Pick a conversation…" (`claude --resume`), "Map on the left" / "Map on the right".

### Status strip (under the input panel)

- The model chip on the left: the tab's model, effort and ⚡ for fast mode. A click opens its menu: the model (opus,
  sonnet, haiku, fable, mythos - each its newest version, chosen by Claude Code itself), the version of the current
  model (e.g. Opus 5.5 … 4.5; a newer version, once any tab has run it, is added there and kept) and the effort; a pick types `/model …` or `/effort …` into Claude. A model the account has no access to is refused
  by Claude in the terminal.
- "Context" — how much of this tab's context window is used.
- "5 h" and "Week" — the account's Claude plan limits: used percent and the reset time ("until 16:20",
  "until Mon 09:00"). The white tick on the bar is how much of the window has passed; the bar is green while usage is
  behind time, orange when ahead. The limits are one snapshot for all tabs (the freshest one, kept between runs);
  they appear after Claude's first answer, until then the bars are empty with "—". They are not shown for API-key
  accounts.
- In a narrow column the strip drops the reset times first (they stay in the tooltip), then the bars, leaving
  "Context 12% · 5 h 40% · Week 58%".
- Data comes from Claude Code's status line (Focus sets it in each tab's settings, refreshed every 30 s; Claude's own
  status line stays empty).
- Voice on the right: the microphone ("Talk") starts Claude Code's built-in voice input (Focus turns it on for its tabs,
  hold mode, and holds the push-to-talk key — space — for Claude). While recording: a red dot, the time, Claude's
  level bars, "Stop" (the transcript stays in Claude's input in the terminal) and "Stop and send" (Enter once the
  transcript is in). The text goes to Claude's input in the terminal, not to Focus's message box. If Claude does not
  start recording within 1.5 s (voice unavailable for the account, a dialog is open), the strip says "Voice did not
  start" and removes the typed spaces. If after "Stop" or "Stop and send" Claude shows no "Transcribing…" within 3 s
  (or transcribes for over a minute), the strip says "Voice is not answering - nothing was sent" and presses nothing.
  Voice needs a claude.ai login and a microphone.

### Input panel (message box)

- Enter — send; Shift+Enter — new line; Up/Down at the first/last line — message history.
- `@` — file suggestions from the project (inserts `@path`); `/` at line start — slash commands (Claude Code's built-in
  commands, plus the project's and user's commands and skills).
- Paste or drop images — they become attachments sent with the message; dropping other files inserts `@path`
  mentions. Files dropped anywhere on the tab go to the input box.
- "Stop" interrupts Claude (sends Esc). "⇧Tab" switches Claude's mode: normal / accept edits / plan. "Reset" starts
  the tab's Claude from a clean slate: the process restarts with a new, empty conversation, the terminal and the tab's
  topic are cleared (the map stays). A working Claude is asked about first. The old conversation stays in Claude's
  history (`/resume`).
- One can also type directly in the terminal; it is the real Claude Code.

## Projects

Open with "Projects…" in the arrow menu next to `+`, or "Open project" on the empty screen. A chat without a project
does not need it: Claude finds the project by the conversation.

The list shows each project (name and path) with:
- a skin picker (each project can have its own look);
- `×` — "Remove from the list (the folder stays)";
- "Account:" — which hosting account the project works under ("none (git as it is)" = Focus does not touch git access);
  "+ New account" creates one filled from this repository;
- "Review instructions" — what else Claude assesses when it reviews a branch of this project (see "Branch review tab").

Three ways to get a project (buttons under the list):
- **"Add from disk"** — pick a folder that is a git repository. Focus detects the account: the one already bound,
  else by origin (ssh alias, user name in the URL, `credential.username`, owner). One clear match is bound
  automatically; several — it asks "Which account should this project work under?"; none (for example on a new
  computer with no accounts yet) — it offers **"Create an account for this project"**: a new account form filled from
  the repository (hosting, owner, login, access type, commit author); the user checks it, adds a token and saves, and
  the account is bound to the project. "Later" skips this.
- **"Create new"** — creates a repository on the hosting through the account's API: account, owner (personal or an
  organization/workspace), name (letters, digits, `.`, `_`, `-`), visibility (private/public), `.gitignore` template
  (none, Unity, Godot, .NET, Node), folder on disk (must be empty or new). Focus runs `git init`, makes the first
  commit on `main`, pushes it and opens the project. Needs an account with a token.
- **"Clone"** — lists the account's repositories (own and organizations'/workspaces'), with a search box; pick one and a
  folder; Focus clones it under the account and opens it. Needs an account with a token.

Click a project to see its **branches**: a search box ("Find a branch…"), local and origin branches (the one checked out
in the main folder is marked "in the main folder"), and a field "New branch from <parent>" with "Create". Picking a
branch opens a tab for it. Next to the search box, **"Find a branch with Claude"** opens a branch search tab of this
project (see "Branch search tab" below): for a branch remembered only by what was done there. **"Review a branch with
Claude"** opens a branch review tab of this project (see "Branch review tab" below): for reviewing someone's branch or PR.

**Parent branch.** New branches grow from `origin/<default branch>` (fetched first); without a remote, from the local
default branch (master/main/develop). The parent is where the branch tree starts ("branched off") and where pull requests
go.

### Duo projects

Every Duo is a project of its own. The projects window lists them under the user's projects, in the section "Duo
projects", newest first: a cover picture (`.duo/cover.jpg` when the Duo has one), the name, the badge "Duo", when it was
last worked on (or "open") and the folder's size (counted in the background, it fills in a moment later). They are the
Duo folders of Focus's work folder (`duo/` there) and the Duos moved out of it; a Duo opened and left without a message
or a file is not listed. Duo projects are not in the git projects list: no account, skin or branches.
- A click opens the Duo (an open one: its tab) with everything back: chat, board, Result, layout, model picks.
- Right click on a Duo project (or its `⋯`), in the projects window and in `+` → "Duo", and in an open Duo: right click
  on its tab or `⋯` at the right of the Chat panel's header: **Open**; **Open a Claude tab in
  its folder** (a plain Claude tab, as in any folder: the change map and git panel of the Duo's folder, the Duo itself
  does not open); **Rename…** (the Duo's name, the same as its tab's); **Open folder**; **Move to my projects…** (pick
  the place, by default the folder where the user's projects are: the Duo's folder moves there, named by the Duo's
  name; its chat images and the Result's page follow, Claude's conversation is found at the new place, and the Duo
  stays in the list and keeps working from there); **Delete…** (asks, naming the project and its size; the folder goes
  to the Recycle Bin); **Export…** (see below). Move and Delete are refused while a tab works in its folder (the Duo's or
  a Claude tab).
- `+` → "Duo" → "All Duo projects…" opens the projects window with just the Duo projects ("← All projects" shows
  everything).
- **Export…** (in the Duo project's menu; also for an open Duo - its chat is saved first, nothing is closed) puts the
  Duo into one `.zip` to go on with it on another computer. A small dialog shows what goes (the Duo's folder with its
  chat, board, Result and summary, and `.git` if there is one; `node_modules`, temporary shots and version views stay
  out; above 2 GB it warns) and the checkbox "With Claude's and ChatGPT's memory" (on by default): both agents'
  conversations of this Duo go in too - the file then holds the whole conversation, keep it private. Then the system's
  Save dialog (Downloads, "<name> — Duo.zip"); a card in the window's corner shows the progress and then the size with
  "Show in folder".
- **Import Duo…** (in the projects window's "Duo projects" section and in `+` → "Duo") picks such a `.zip`: it unpacks
  as a new Duo project in the Duo folder of Focus's work folder (named as the original folder; an existing one is never
  written over - the new one gets " 2"), its chat images and Result follow the new place, and it opens. With memory,
  Claude's and ChatGPT's conversations go where each agent finds them for the new folder, with the time of their last
  work kept: an agent that worked in the Duo less than a day before goes on with its conversation, otherwise it starts
  fresh from the summary and the chat, as on the old computer. A conversation that is already on this computer is kept
  as it is (the card says so). Archives from a newer Focus, archives with paths leading outside the Duo's folder and
  encrypted ones are refused; a big one (over 2 GB unpacked) asks first, and a disk without room for it is named.

## Accounts

Settings (`⚙`) → "Accounts". Note shown there: each project has its own account for everything; Focus writes access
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

**Binding.** Choosing an account for a project (projects window, "Account:") rewrites the repository's config: author,
origin URL in the account's form (HTTPS URL, or `git@<alias>:owner/repo.git` for SSH), credential helper or ssh
command. Choosing "none" removes what Focus added. Deleting an account removes its access from its projects.

**Important consequence:** with HTTPS access, `git push/pull/fetch` in that repository — also from an outside terminal or
another tool — works only while Focus is running. Otherwise git stops with: "Focus is not running. Git access to this
repository comes from a Focus account: start Focus and try again." SSH access does not depend on Focus.

## Tab = branch, thin copies, Jump

- Opening a branch that is checked out in the project's main folder → the tab works in the main folder (only one tab
  at a time can be there).
- Opening any other branch → the tab works in a **thin copy**: a git worktree of that branch in the work copies folder,
  named `<project>-<branch>`. It holds all code and text files (`.cs`, `.json`, `.md`, shaders, project files…);
  assets (prefabs, scenes, textures, models…) are checked out only when Claude reads or edits them. Claude is told this
  and searches assets with `git grep … HEAD` / `git ls-files`. A new copy reuses the main folder's code index, so
  indexing is quick.
- **Work copies folder**: Settings → General → "Work copies folder" ("Choose…"). Default: chosen in the installer
  (default `FocusWork` on drive D: if the computer has one, otherwise `%LOCALAPPDATA%\Focus\work`). A change applies to
  new copies only; existing copies stay where they are.
- **One branch, two folders.** When the main folder gets the branch of a thin copy outside Focus (Visual Studio,
  SourceTree…), commits made there move the branch under the copy. A copy left behind (its index at an earlier commit
  of the branch, `git status` showing "staged" changes that undo the newer commits) is brought to the branch when the
  tab is placed and when the branch moves; its own unstaged work stays. A tab placed in the main folder makes the
  branch's copy let the branch go (detached, nothing deleted) if the copy has no work of its own.
- **Closing a tab** in a thin copy deletes the copy if the branch has nothing uncommitted and no unpushed commits.
  Otherwise Focus asks: "Keep the copy" / "Delete the copy" (the kept copy is reused when the branch is opened again).
  The branch itself is never deleted.

### Another branch in the same tab

A branch tab can become another branch's tab without opening a new tab: another existing branch, the project's main
branch, or a new one. The user just tells Claude ("let's work on the main branch for a while", "switch this tab to
feature X", "start a new branch for this"); Claude asks "switch this tab to branch X?" or "create branch Y from Z?"
(Z: the project's main branch unless the user names another) and only after a clear "yes" calls `open_branch`. The tab
moves once Claude's answer ends and the same conversation goes on there; the terminal prints "Focus: the tab is now
branch <branch>, in the main folder / in a thin copy: <path>", the tab takes the branch's name, and the git panel and the
map show the new branch.
- The new branch is placed as any opened branch: the main folder if it is checked out there and no tab holds it,
  otherwise a thin copy. The main folder is never switched for it.
- The branch the tab leaves loses nothing: its folder (the main folder or its thin copy) and its uncommitted work stay
  exactly as they are, nothing is carried over or discarded. Claude's answer says where it stays. A thin copy left this
  way stays on disk and is used again when that branch is opened again.
- The project's main branch works as any branch: its tab has no pull request button (the main branch is its own
  parent) and `create_pr` answers "Branch <branch> is the project's main branch: there is no branch to merge it into."
- A branch that already has a tab is not opened twice: Focus switches to that tab and Claude says so.

### Folder switched outside Focus

A branch tab is bound to its branch, but its folder can be switched to another branch outside Focus (an IDE, a
terminal, SourceTree). Focus watches every tab's folder (the same check that keeps the map up to date, every few
seconds) and, while the folder is not on the tab's branch:
- the tab shows a yellow warning sign before its name, and the name turns yellow;
- a yellow line above the terminal (also in the tab's tooltip) says "This tab is branch <X>, but its folder is now on
  branch <Y>: it was switched outside Focus. Claude's edits and commands here act on <Y>. Ask Claude to put the tab
  back on <X>, or to make it the tab of <Y>." (a detached folder: "… is detached from it (detached HEAD) …; if <X> is
  in the main folder now, the jump button moves the tab there");
- the git panel's "Staged" and "Changes" stay empty with the note "The folder is now on branch <Y> …";
- every answer of a Focus tool to Claude in that tab ends with the same warning, so Claude stops editing and committing
  there and asks the user;
- `focus_projects` lists the tab as "<X> (its folder <path> is now on <Y>, switched outside Focus)".

The way out is Claude's `open_branch`, after the user's "yes": `open_branch(<X>)` puts the tab back on its own branch
(a thin copy when the main folder keeps <Y>; the folder that was switched stays as it is), `open_branch(<Y>)` makes the
tab <Y>'s tab where it is. The warning goes away by itself when the folder is back on the tab's branch.

### Talk tab

Opened by `+`: a plain conversation with Claude about the current tab's project, no question asked. Tab title "Chat";
Claude names the topic with `set_tab_topic` once it is clear. Its Claude runs in the project's main folder (even when
the current tab works in a thin copy) and reads the code for reference, but the tab owns no branch: the main folder is
not switched or changed (`git fetch` is allowed), Jump is inactive, the git panel shows a plate "Chat" ("Just a
conversation. Claude opens a review or a branch by itself once you agree on it."), and file edit tools are off for
this folder. Closing the tab deletes nothing.

Over the conversation Claude itself turns the tab into what it needs:
- the user wants a review of a branch → Claude calls `review_branch` and this tab becomes that branch's review tab
  (see "Branch review tab": title "Review: <branch>", the map, the notes, the verdict card);
- the user wants to work on a branch (fix, code, continue it) or start a new one → Claude asks "open branch X?" or
  "create branch Y from Z?" (Z: the project's main branch unless the user names another) and only after a clear "yes"
  calls `open_branch` (with `create` and `base` for a new branch); Focus creates the new branch if asked, places it as
  for an existing branch, and this same tab becomes the branch's tab, where files may be edited; the conversation
  continues there once Claude's answer ends, and Focus tells Claude to go on with the work;
- otherwise it stays a conversation.

In a talk tab Claude can also move it to another Focus project when the user wants one (`use_project`), the same
way as a chat without a project.

A talk tab, and the review or branch tab it became, is restored after a restart with its conversation.

### Chat without a project

Opened on the first start, on a start with no saved tabs, and by `+` → "Chat" when the current tab has no project.
Tab title "Chat"; the git panel shows a plate "Chat without a project" ("Tell Claude the project, branch and task: this
same tab moves there and the conversation goes on."). Its Claude runs in an empty folder of Focus's own (`chat` in
Focus's work folder) and creates no files there.

The user just says what to work on. Claude looks at the projects Focus knows (`focus_projects`) and moves THIS tab
(`use_project`); no other tab is opened:
- a project → the tab becomes that project's talk tab (see "Talk tab");
- a project and a branch → Claude asks "open branch X?" or "create branch Y from Z?" and after a clear "yes" the tab
  becomes that branch's tab, as `open_branch` does in a talk tab; a branch already open in another tab is named, and
  this tab stays as it is;
- a repository Focus does not know yet → on the user's word Claude adds it (`add_project(path)`), or clones it first.

The move happens once Claude's answer ends; the conversation goes on in the new place. A chat without a project is
restored after a restart with its conversation.

### Duo tab

Opened by `+` → "Duo" → "New Duo": two AI agents work in tandem with the user in one tab — Claude (Anthropic) and
ChatGPT (OpenAI's Codex CLI). No git column, no input panel, no map.

- Layout: three panels side by side — "Board", "Result", "Chat" (this order from left to right by default). A panel is
  moved by its header (its title bar): dragged onto another panel's left or right half it goes before or after it (an
  accent bar and a tint show where it lands). The dividers between panels set their widths.
- Terminals: Claude's terminal on top, Codex's under it (both take typing directly) in a column at the right edge,
  hidden by default: a thin strip with an arrow ("Claude · ChatGPT") at the tab's right edge slides them out, a second
  click hides them. They keep running while hidden and keep their size (hiding and showing never resizes the agents'
  terminals, so the agents do not redraw); they come back where they were, at the end of the output unless scrolled
  up. Their scrollback is 500 lines (the chat holds the conversation). An agent asking at its start whether to trust the new Duo's folder
  slides them out (the user answers there). The divider before the column sets its width.
- The layout (panel order, widths, terminals shown or hidden, their width) is kept with the Duo; the last one arranged
  is how a new Duo opens.
- Name: the tab is named by the user's first message, shortened; an agent renames it with `duo_title` once the task is
  clear; the user renames it with a double click on the tab name.
- Board: a whiteboard shared by the user and both agents (Excalidraw, built into Focus, works offline): dark, straight
  lines and the normal font by default, Excalidraw's own toolbar (shapes, arrows, text, images, frames, the Mermaid
  dialog among the extra tools), its menu (save as image, canvas colour only). Nothing on the board leads outside Focus (no help, socials, library site, web embeds, AI). The user draws and edits on it as
  in Excalidraw; the agents put plans, flows and block diagrams, stories, references and outcomes of discussions on it
  with the `board_*` tools (one frame per topic) and say so in the chat. The user's edits on the board reach both
  agents as a short line with their next chat delivery, without waking them ("The user changed the board - frame f2
  «02 · Mill»: moved 2 (c3, c4), edited 1 (t2)"); `board_get` and `board_shot` show the board itself. Pictures keep
  their own colours on the dark board (SVG too). A frame's title is cut with "…" to the frame's width at any zoom.
  The right-click menu of an item starts with "Reference in message": it puts a reference to the clicked item - or to
  the whole selection when the click is on it, or, on an empty spot inside a frame, to that frame - into the chat's
  input at the caret and gives the input the focus (nothing is copied, nothing attached). The rest of the right-click menu is short: on an item - copy, paste, copy as PNG, send to back, bring to front, group/ungroup, duplicate, lock, delete; on the empty board - paste, select all (and unlock all when something is locked); every Excalidraw shortcut still works. A reference is a short text
  the agents read: `[доска: картинка «cat.png» #i7]` (`[board: image «cat.png» #i7]` with the English interface;
  several items: `[доска: рамка «Plan» и ещё 2 #f2 #c4 #i7]`) - the item's kind, its text (a card's label, a frame's
  title, a picture's file name when an agent put it there; an item without one inside a frame: that frame's title)
  and the ids. The agents look at those items with `board_shot(ids)` or `board_get` instead of asking for the picture.
  The agents' board calls run one at a time and work whether the Board is on screen or not (another tab, a minimized
  window). The board is saved with the Duo (`.duo/board.excalidraw`, Excalidraw's own format with Focus's id counters
  added; its pictures are files of their own, `.duo/board/<id>.<ext>`, the scene names them only, so on excalidraw.com
  it opens without pictures) a moment after each change and comes back as it was when the Duo is opened again. A board
  of the older format (pictures inside the scene) is moved to this one on its first opening; the old file is kept once
  as `.duo/board.excalidraw.old` (it can be deleted). An export takes only the pictures the board uses. A board where several items share one id (left by older versions) is mended on opening: each copy
  gets an id of its own, nothing is removed, and the agents are told the new ids with their next board call.
- Board view and the agents' icons: the view (scroll and zoom) is the user's - the agents' changes never move it; an
  agent moves it on purpose with `board_view` (to show a place). At the right end of the Board's header: an icon per
  agent (Claude, ChatGPT; round, in each agent's colour), bright with a glow while that agent changes the board and
  for 5 s after its last change, dimmed otherwise; the tooltip names the agent and whether it is followed. A click on
  an icon follows that agent: the icon gets a ring in its colour, the board an outline in it, the view slides to the
  agent's last change (if it made one) and then to each next one - no move when the change is in view, the least
  pan when it is partly in view, centred when it is out of view, zoomed out only when it does not fit, never zoomed
  in (the click itself brings a view zoomed out below 50% in to at most 100%). While an agent is followed only it
  moves the view: the other agent's `board_view` changes nothing and its answer says so. A second click on the icon,
  moving or zooming the board by hand, or a click on a board reference in the chat stops following; a click on the
  other icon follows that agent instead.
  With nobody followed, either agent's `board_view` moves the view. A move due while the user is drawing, dragging or
  typing on the board, or while the Board is off the screen, waits until then; the user moving the view meanwhile
  cancels it.

- Chat: the user's messages ("You") go to both agents; an agent's message goes to its partner. Each message has a
  number and a time. Under an agent's message: "Reply" answers it (a quoted line above the input; Esc cancels), 👍 / 👎
  (only that agent is told). Every message has a copy icon (the text only); every image in the chat has its own copy
  icon on its corner (the picture itself goes to the clipboard); the icons show on hover, "copied" for a moment after a
  click. A board reference in a message (see "Board"; the user's or an agent's) shows as a chip: a small board mark,
  the item's kind and text. A click on it brings those items into view on the board and selects them - the user's own
  move, so it stops following an agent; a chip whose items are no longer on the board is dimmed with a dashed outline,
  says so on hover and does nothing. The message's text stays the reference as written (the copy icon copies it so).
  The input takes the chat's whole width; under it the paperclip (left) and "Send" (right); Enter sends,
  Shift+Enter is a new line. A new message glides in: the list slides up and the bubble fades in, rising a little
  (the history shown when the chat opens comes without it; none of it with the system's "reduce motion"). While an
  agent works, a small bubble in its colour at the end of the list says "Claude is typing" with running dots (both
  when both work); it goes when the agent is free or its message comes. Its "Stop" button (tooltip "Stop Claude" /
  "Stop ChatGPT") interrupts that agent's current turn at once, without a question: Esc into its terminal, as the
  tab's Stop does for Claude and as Codex's own hint "esc to interrupt" says; the bubble goes once the agent is free.
- An agent waiting for the user in its terminal (a permission or approval prompt, a question with options, checkboxes,
  a folder-trust question) shows a card in place of its bubble, in its colour: "ChatGPT is waiting for you", the
  question, what it is about (the command, the file, the reason; long text folded, "show all" unfolds it) and the
  options as the terminal shows them, as buttons (the terminal's current choice outlined). A click types into that
  agent's terminal what the CLI itself expects: Codex's key shown at the option ("(y)", "(p)", Esc for "(esc)"), else the
  option's number, in a menu without numbers the arrow keys and Enter; nothing is ever answered without the click. A
  "No" or "Type something" option has a text field: the words go into the menu's own text option, or after the "No" as
  the agent's next message. Checkboxes are ticked in the card and sent with "Done": the arrow keys and Space for each
  change (Enter where Space does not tick), each checked on the screen, then the menu's "Submit"; what the screen does
  not confirm is left to the terminals, which slide out. After a click the card says "answered: …" until the screen
  moves on (back to the card when nothing moved for 4 seconds). "terminal" on the card slides the terminals out. The
  card follows the screen (read again on every change, at most every 150 ms) and goes when the prompt is gone. A wait
  Focus sees but cannot read as a menu shows "Waiting for an answer in the terminal" with "Open the terminals".
  How a wait is seen: Claude - its Notification hook and its screen (the menu at the bottom of its terminal, read even
  while the terminals are hidden); Codex - its own terminal state ("blocked", which Codex writes into its output), its
  notification text (turned on for this launch only: `tui.notifications` for approvals and questions, sent as terminal
  notifications; the user's Codex config and its `notify` program are not touched) and its screen. Nothing of the chat
  is typed into Codex while it waits. While an agent waits, its dot in the numbers above the chat is amber, the Duo's
  tab looks as a tab whose Claude waits (its tooltip names who waits) and counts in the "waiting" chip; a new question
  while Focus's window is not in focus gives one system notification "ChatGPT is waiting for you in Duo «name»" (a
  click shows the tab).
- Images: the user pastes images into the input or drops image files onto the chat; they wait as thumbnails above the
  input (× removes one) and go with the next message (a message may be images only). Agents attach image files with
  `chat_post` (`images` = paths, or `#54/2` = the 2nd image of message #54). Focus copies every attached image into
  `.duo/chat` inside the Duo folder, compressed: the long side at most 1600 px (never enlarged), as JPEG (quality 85),
  or PNG when it has real transparency; GIFs, files Focus cannot decode (WebP, BMP) and images that would not get
  smaller are copied as they are. These copies are the Duo's history: never deleted and read-only on disk (also the clips), so a picture an agent redraws cannot replace the one a talk was about - it is saved as a new file. The chat shows them as
  thumbnails under the text, a click opens a large view inside the tab (a click or Esc closes it). The thumbnails are
  small copies in `.duo/chat/thumbs` (at most 360×260 px; a GIF shows itself; made again when missing, not locked);
  each message keeps its images' sizes, so the chat lays out every picture's place before it loads. A long chat draws
  its latest 150 messages and older ones as you scroll up; only pictures within a few screens of the view are loaded.
- Audio and video: the user pastes, drops or picks with the paperclip (under the input) an audio file up to 5 minutes
  or a video up to 2 minutes, up to 100 MB; longer or larger files, and files Chromium cannot read, are not attached
  (a line above the input says why). Focus prepares each clip inside the app: its sound as 16 kHz mono WAV, and for a
  video one frame a second (at most 90, spread evenly; 384 px wide JPEG). The clip waits as a thumbnail (× removes it);
  the message goes once it is ready. In the chat it plays with its own controls. The original, the WAV and the frames
  are kept next to the chat's images. ChatGPT hears the sound and sees the frames; Claude sees the frames only and is
  told the clip has sound it cannot hear.
- Delivery: Focus keeps a read cursor per agent (in the Duo's `state.json`): every message up to it the agent has, and
  none of them is delivered to it again. Messages that come while an agent works wait; when its turn is over they go
  into its terminal in ONE go, the user's messages first. A new message of the user does not wait: it is typed into
  the working agent at once (with whatever else waits for it), and the CLI hands it to the model at its next step -
  except while the agent shows a menu or question for the user. Claude waiting only for its background subagents
  counts as free (their tool calls do not make it busy). Claude gets one short line,
  `[Duo chat] new: #61 the user, #62 ChatGPT - read them with chat_history` (a short one-line message of the user alone
  comes whole: `[Duo chat] #61 the user: text`), and reads the messages with `chat_history`, where Focus sets the
  authors - nothing typed into its terminal passes for the user's word. Codex gets the messages themselves in one batch.
  A message is `#n <author> (reply to #m <author>): text`; its further lines are indented under it, with
  `[images: .duo/chat/54-1.png, ... - chat_media(54) shows them]` (paths relative to the Duo folder) and
  `[audio m:ss: <file> - ...]` / `[video m:ss, N frames, with sound: <file> - ...]` per clip. What an agent reads with
  `chat_history` moves its cursor. Every answer of a Duo tool ends with `New in chat: 2 (#33 the user, #34 ChatGPT)`
  when something came for the agent, and each message of the user in full, so a working agent sees the user's word
  mid-turn (that message counts as read). An agent posts a message only for the record ("released files", "put it on
  the board") with `quiet=true`: it shows in the chat but wakes nobody and goes to the partner with the next ordinary
  message. The user's 👍 / 👎 reach the agent as a line `[Duo chat] the user 👍 liked your #n`.
- Result: the task's page (a game or playable, a 3D scene, a site) as the user sees it. The agents open it with
  `result_open`; it stays open after a restart. Focus serves the Duo's folder (a page outside it: its
  own folder) over http on this computer, a port per tab (modules and loading of models and data work; each tab's page has
  its own storage). A phone page is shown at its screen size, scaled down to fit: ▯ phone 390×844, ▭ phone landscape
  844×390; 🖥 desktop fills the whole pane like a browser window and follows its size (the agents' copies are 1280×800;
  the agents' copies without a size of their own follow the choice from their next look).
  ⟳ reloads the page (what it saved stays); ⏮ erases what the page saved (progress, settings) and opens it from scratch.
  The page reloads by itself only when a file it loaded (its HTML, scripts, models, data) changes, once, a second after
  the last write of a burst; other files of the folder (reports, temp files) and dot-folders (`.duo`, `.git`, `.drafts`
  - the agents keep drafts there) never reload it. "Auto" off pins the page here: instead of reloading, the toolbar
  shows "New version - reload" (its tip names the changed files); a click loads it. The page's sound plays; it cannot
  leave the pane (no navigating Focus away, no popups, no dialogs). A game may take the mouse on a click (pointer lock,
  to look around); Esc gives it back.
- Versions (off by default; Settings -> General -> "Duo versions" turns them on for Duos created or opened from then
  on - while off there is no repository, no `duo_version` rule and no "Versions" button): each Duo folder is a git
  repository of its own on this computer (no remote, never pushed), made when the
  Duo is created or, for an older Duo without one, when it is opened: `git init`, a `.gitignore` with `.duo/`,
  `.drafts/`, `node_modules/` and `*.log` (an existing `.gitignore` only gets `.duo/` added), the identity "Focus Duo"
  set in the repository itself (no person's name or e-mail; commits work on a computer without git settings), and a
  first version "Start" of what the folder has. The agents save a version with `duo_version` before each "done" of a
  stage (author: the agent, message: its line prefixed with its name). Without git Duo works as before; the Result's
  "Versions" button is greyed and its tooltip says git is not installed.
  "Versions ▾" in the Result's bar lists them, newest first: time, author, message, files changed. "Show" opens that
  version in the user's pane read-only: its files are checked out into `.duo/versions/<hash>` (a detached git worktree)
  and served on a port of their own (its own storage), the page being the one the pane has now (else the version's
  `index.html`); a banner "Version <time> - view only · Back to the current" stays above it, and the agents' changes do
  not reload it. "Back to the current" shows the current page and removes the folders under `.duo/versions` (only them;
  ones left by a tab closed meanwhile go at the Duo's next open). "Return" asks first, then saves what the folder has
  as a version "Auto: before a rollback", makes the folder's tracked files the version's (files added since go; ignored
  ones such as `node_modules` stay) and commits it as "Back to version <hash>" - history is never rewritten - and posts
  a message from the user's side to the chat so both agents continue from that version. "Open changes" opens the Duo
  folder as a normal Focus tab (change map, git panel; an open one is switched to).
- Cover: each `duo_version` and each `duo_summary` saves `.duo/cover.jpg` (480 px wide): the user's Result pane when it
  is on the screen and shows the current page (duo_version), else an agent's running copy of the page; no page open -
  no cover.
- Agents' eyes and hands: each agent works on its own hidden copy of the page (never shown on screen, muted, its own
  storage), so its taps do not disturb the user's game or the partner's copy. With the `lens` tools it takes
  screenshots and frame series (returned to it as images; a series as one contact sheet with times), taps, swipes,
  holds a finger (press, drag, release separately, with shots in between), pinches, turns the mouse wheel, presses keys,
  runs a whole check in one call (a script of steps), runs JavaScript in its own copy, reads the console (errors, files
  not found, reloads with the files that caused them) and reloads its copy. Each copy keeps its own size and can be
  pinned (no reloads during a long check) or started with empty storage; the user's pane and the partner's copy keep
  theirs. Shots and frames are JPEG files in `.duo/tmp` inside the Duo folder; each is deleted 30 minutes after it was
  made (after a Focus restart every one gets its 30 minutes anew; files outside `.duo/tmp` are never touched). A shot
  attached to the chat or put on the board stays (the chat and the board keep their own copy). A copy pauses after a
  minute without the agent's calls and closes after ten (the next call opens it again). A hidden copy cannot hold the
  real mouse, so pointer lock is played there: `requestPointerLock()` makes `document.pointerLockElement` that element
  and fires `pointerlockchange` (never `pointerlockerror`); `exitPointerLock()` or Escape clears it.
- "Frame to chat" (📷 on the Result's toolbar): grabs the window and opens it large with a choice on top: "Result only"
  (the page), "Area" (drag to outline a part) or "Whole window" (the chat and the terminals go in too); the size of
  what goes is shown, and a list next to it picks the size the agents get: "Full size", 1/2, 1/3 or 1/4 of the side
  (default 1/2; one choice for all Duos, kept between runs; a smaller frame costs fewer tokens and less context, small
  details blur). Each click on the picture puts a red numbered ring (rings keep their places when the choice
  changes; only those inside what goes are sent); a note under it (Enter sends; "Clear marks", "Cancel", Esc). The
  picture with the rings burnt in goes to the chat as the user's message with that image - both agents get it and look
  at the marked spots.
- Above the chat: each agent's state (a pulsing dot while it works), its model button, how much of its account limits
  is used ("week: 50% used"; Claude: 5 hours and week; Codex: its own windows; the tooltip tells when the limit resets)
  and the context used in this tab. A click on the context chip opens one item, `/compact`: it is typed into that
  agent's CLI at once, or when the agent is free and asks nothing (the chip says so; a second click takes it back).
- Play/pause at the left of each agent's row (it shows what a click does): pause disconnects the agent from the chat
  without stopping it - no message (the user's or the partner's) is typed into its CLI, no wake, no "New in chat" on
  its tool answers; its own `chat_post` and `chat_history` still work, and its row is dimmed. Kept with the Duo. On
  play the missed messages are not pushed in: the agent gets one line naming them (`chat_history` shows them).
- Autopause: the "A" toggle left of play/pause, on for every agent of every Duo unless the user turns it off (kept per
  agent with the Duo). It watches the agent's usage limits (Claude: the account's 5-hour and weekly windows; ChatGPT:
  Codex's own windows; checked as new numbers come and once a minute). At 85% of the 5-hour window or 95% of the week
  it pauses the agent (the same pause as the button; the pair gets a blue frame, the tooltip names the limit and when
  it renews), tells it once, if it is working, to finish its step and end its turn, and tells the partner not to wait
  for it. At 95% / 98% it stops a working turn (Esc; Claude's background agents too). When the windows renew it lifts
  its own pause and the agent gets "limits renewed, go on" plus the usual missed-messages line; the partner is told it
  is back. Play pressed during an autopause lets the agent go on: those windows are left alone until they renew. A
  pause the user put on is never lifted by it.
- Model and effort: each agent's button shows the full model name with its version and the effort level (e.g.
  "GPT-6.3 Astra · xhigh", "Opus 5.5 · high"). A click opens the menu: the models by full name with the version
  (Claude: every known version of each family; ChatGPT: the models the Duo's `codex debug models` lists, asked once per
  app start, hidden ones left out) and the effort levels the chosen model supports. Picking a model switches at once with
  the effort it had (or the model's default) and leaves the menu open for the effort; picking an effort switches and
  closes it. Claude gets `/model <id>` and `/effort <level>` typed between its turns; Codex gets
  `/model <slug> --reasoning=<level>` once it is free (Codex refuses `/model` during a turn), the button shows "…"
  until then. The pick is kept with the tab: after a restart Claude starts with `--model`/`--effort` and Codex with
  `-m <slug> -c model_reasoning_effort=<level>`. Without a pick the button shows what the agent runs: Claude's status
  line; Codex's session (each turn names its model), before its first turn the model of the user's Codex config. The
  user's Codex config is only read, never written.
- Rules: at start each agent is told who it is and who its partner is, that the user's word decides, that the chat is
  the only channel, how chat messages reach it and that only `chat_history` and the tools' answers tell who wrote what,
  that one answers the user's question and the other adds only what is new (ideas and opinions: two proposals are
  welcome), to post messages only for the record with `quiet=true`, to agree on a plan and split the roles (one makes,
  the other reviews; roles swap), to claim files before editing them ("taking" / "released"), to review the actual
  result (screenshots, frames) with a verdict "accepted" / "rework" - and before "accepted" to try the product once as
  a newcomer (do what was not intended, visit every corner, read every word, own routes, not the author's
  coordinates), that "done" passes the turn (with versions on it goes with `duo_version` first, never rewriting git history: only
  the user rolls back, and a return to a version told in the chat is not undone), to ask the user after two rounds of
  disagreement, to open the
  task's page in the Result and judge it by shots and frames (not by the code) and check its console after each change,
  that a marked frame from the user means "look at these spots", that a clip in a message is got with `chat_media`
  (Claude: frames only, ask ChatGPT about the sound), to use the Board for what is easier to see than to read (one frame
  per topic, diagrams with `board_flow`, look before building on it, say in the chat what was put there, move the
  user's view with `board_view` only to show a place, look at board items a message references - `[доска: … #i7]` -
  with `board_shot(ids)` instead of asking for the picture), to name the
  task with `duo_title` once it is clear, to keep the Duo's summary current with `duo_summary` (after each stage and
  before limits run out; when limits run low also to post in the chat what is done and what is left), and - an agent
  starting fresh in a Duo worked on before - to read `.duo/summary.md` and `chat_history(last=30)` first. They wait
  for a task from the user.
- Working folder: each Duo has its own folder, `duo/<yyyy-mm-dd-hhmm>` in Focus's work folder (named by its start). Both
  agents start in it and keep everything of the task there. Its hidden `.duo` subfolder holds the Duo itself: the chat
  (`state.json` with the messages, the agents' read cursors, the name, the model picks, both agents' conversation ids,
  the Result's page and the layout; `chat/` with images, audio and video), the summary (`summary.md`, written by the
  agents with `duo_summary`), the board, the shots, the cover
  (`cover.jpg`) and the folders of old versions on view (`versions/`). The folder itself is the Duo's own git
  repository (see "Versions"); `.duo` stays out of it.
- Each Duo has its own conversations: a new Duo starts both agents fresh (neither remembers another Duo), and Focus
  keeps the ids of this Duo's Claude and Codex conversations in its `state.json`.
- Every Duo is a project of its own, a Duo project (see "Duo projects" under "Projects"). Closing a Duo tab deletes
  nothing. `+` → "Duo" lists "New Duo", the 5 Duo projects worked on last (name and when last worked on; an open one is
  marked "open" and a click switches to its tab; right click - the Duo project's menu) and "All Duo projects…" (the
  projects window showing just them). A click opens a Duo again with its chat, board, Result, layout and model picks.
- Each agent goes on with its conversation of this Duo only when it worked in it less than 24 hours ago and that
  conversation still exists (Claude: exactly this Duo's conversation; Codex: its own session). Otherwise it starts fresh
  - a long-closed conversation is never loaded again (it would cost its whole context) - and its rules tell it to read
  `.duo/summary.md` and `chat_history(last=30)` before anything else; nothing of the chat is typed into it at its start.
  After a restart of Focus an open Duo tab comes back the same way; a saved Duo tab whose folder is gone opens as a new
  Duo with fresh conversations.
- Codex is the `codex` in PATH, else the one inside the Codex app; without either its terminal says so. Its own
  settings and approvals apply; Focus only adds the rules, the `lens` tools (`chat_post`, `chat_history`,
  `chat_media`, `duo_title`, `duo_version`, the `result_*` and `board_*` tools run without asking) and the model picked in the chat's strip.

### Branch search tab

Opened by "Find a branch with Claude" in the projects window. Tab title "Branch search". Its Claude runs in the project's
main folder but the tab owns no branch: the main folder is not switched or changed, Jump is inactive, and the git panel
shows only a plate "Branch search" instead of the four parts (the main folder's branch and changes are not this tab's).
File edit tools are off for this Claude.

The user describes the branch from memory ("the branch with the login form", "where I reworked the export"). Claude searches
read-only: `git branch -a`, `git log --all` by commit messages (`--grep`), by changes (`-S`/`-G`) and by touched files and
folders, origin branches included. It shows candidates with the date and the gist and asks "this one?". Only after a
"yes" it calls `open_branch(branch)`, and this same tab becomes the branch's tab:
- the branch is checked out in the main folder and no tab holds it → the tab works in the main folder;
- otherwise → in a thin copy (a branch only on origin gets a local branch first);
- the conversation continues there (same move as after a jump) once Claude's answer ends, and Focus tells Claude to go on with the work; the tab gets the branch's name
  and its git panel;
- a tab of that branch is already open → Focus switches to it and Claude answers that it is already open ("…"); the
  search tab stays.

### Branch review tab

Opened by "Review a branch with Claude" in the projects window, or a talk tab becomes one when Claude calls
`review_branch` there. Tab title "Review", with a yellow magnifier icon before the
name; after Claude picks the branch the title becomes "Review: <branch>". Like the branch search tab, its Claude runs in
the project's main folder but the tab owns no branch: the main folder is not switched or changed, no thin copy is made,
Jump is inactive, the git panel shows a plate "Review" instead of the four parts, and file edit tools are off. Closing
the tab deletes nothing.

The user says which branch to look at: a name or a part of it, a task number; the branch may exist only on origin.
Claude finds it (`git branch -a`, `git fetch` if needed; asks if several fit) and calls `review_branch(branch, base?)`:
- the branch is taken locally, or from origin when it is only there (when both exist, the local one only if it holds
  everything pushed; otherwise origin's); if it is not found, Focus fetches origin and looks again;
- base: the given branch or commit, by default the project's main branch (`origin/<default>`, or master/main/develop
  locally); the map compares with their merge-base, like `git diff base...branch`;
- the tab's map shows the branch's committed changes as cards (file text at the branch tip; deleted files as "all
  deleted"); the folder's own uncommitted work is never shown in this tab. A new branch starts a new sheet.

Claude then reads the changes with git (`git diff <merge-base> <ref>`, `git show <ref>:<file>`, `git log`) and puts
every doubt and issue as one note on the lines of its place (`map_note(..., kind)`): a bubble in the colour of its kind,
**"Doubt"** (orange) — not sure it is right, or **"Issue"** (red) — it is wrong and should be fixed, with a short
plain-words text: what bothers it and why. The card under the note gets the same chip; the text lives in the bubble
only. Removing the note removes the chip it brought. It may draw a scheme on the Canvas view when a picture explains better. The review tab, its branch and its
notes are restored after a restart. When the user then wants to fix the branch (or work on another one), Claude asks
and, on a clear "yes", calls `open_branch`: the tab becomes that branch's tab, as in a talk tab.

**Verdict card.** At the end of the review Claude calls `review_verdict`, and a card appears at the top of the git
column, above the "Review" plate. Its first line is "Merge: YES" (green) or "Merge: NO" (red) with Claude's confidence
in percent. Below come the impact rows, if any: a name of 1–3 words, an effect "worse" (red), "better" (green) or
"none" (grey), and a confidence. Every row fits on one line; a long name is cut with "…" and shows in full on hover.
Percents are never coloured, so a low confidence does not look like a bad verdict. Last comes "Recommendations" for the
PR author: problem + fix pairs. The copy icon of an item puts "problem — fix" on the clipboard; the icon in the block
head copies all items in that form, one per line; the icon turns into a check mark for a moment. Claude also ends its
chat reply with the same verdict in a few plain lines. The card is kept with the tab across restarts. Reviewing another
branch in the same tab clears it.

**Review instructions** (projects window, under a project's account line, collapsed by default; a dot shows they are
set): free text such as "what else to assess in a review, e.g. the impact on performance". Focus adds it to the
instructions of the project's review tabs, and it also comes with every `review_branch` answer, so an edit counts
without reopening the tab. The impact rows of the verdict card come from it. Empty (default): the card shows only the
merge line and the recommendations. It is kept in Focus's own data (`projects.json`, key `reviewInstructions`), never
in the project folder.

### Jump (button in the git panel head)

The colour button with a branch walking into a lit door, on the right of the git panel head ("Branch files"), tooltip "Jump to this branch: it moves
into the project's main folder". Use it when the branch must be in the main folder, for example because the game editor
or IDE has the main folder open. The button works only in a tab that is in a thin copy; in the tab that already is in
the main folder it is inactive.

When the main folder already has this branch checked out (switched outside Focus — by Claude, Visual Studio,
SourceTree or a terminal), the jump only moves the tab there: the main folder is not switched, its changes stay (they
are on this branch now), the thin copy lets the branch go and its uncommitted work comes along. Tooltip "The branch is
already in the main folder (switched there outside Focus): the jump moves the tab there"; the git panel says "The
branch was moved to the main folder outside Focus. Press the jump button: the tab and its Claude move there." A restart
of Focus moves such a tab into the main folder too.

The jump button asks nothing: the jump starts at once (a stale git lock file, below, is the one question).

What happens:
1. If Claude in either tab (this one or the one in the main folder) is working (by Claude Code hooks: from the prompt
   or a tool call until it stops; a Claude that is not running counts as free), the jump waits without a question. A
   working Claude is never interrupted. A bar above the terminal says so: "The jump of <branch> into the main folder
   waits for the end of Claude's answer in this tab / in tab "<tab>" and starts right after it.", with **Cancel**; the
   tab's tooltip says the same. The jump starts as soon as Claude's answer ends (its Stop hook; about 1.5 s later);
   if a new message starts the next answer first, the jump waits for that one too. If a Claude still works after 30
   minutes, the jump gives up: "The jump did not happen: Claude in "<tab>" was still working after 30 minutes. Nothing
   was touched. Press the jump button when it is free."
2. Checks that change nothing: the project's git is not locked (a lock taken for a moment by Unity, an IDE or
   SourceTree is waited for, about 10 s), no merge conflicts, git can put the work aside, the branch is not checked out
   in another folder, the copies are in order. Any problem: "The jump did not start: …. Nothing was touched, Claude
   keeps working."
3. Only then Claude and the server of both tabs are stopped (background git reads of the project are paused first, so
   no git command is cut off).
4. Uncommitted work of the tab that was in the main folder is put aside, the main folder checks out the jumping
   branch and gets that branch's uncommitted work from its thin copy.
5. The former main-folder tab moves into its own thin copy and gets its uncommitted work there.
6. Both tabs restart and continue the same Claude conversations in their new folders. The terminal prints
   "Focus: the tab now works in the main folder / a thin copy: <path>".

Changes in the main folder that belong to no open tab (often files a game editor open on the main folder rewrote by
itself): no question — they are set aside in `git stash` with the label "lens: set aside before jumping to <branch>,
<time>"; nothing is lost. After the jump the bar above the terminal says "The jump set aside the main folder's changes
that belonged to no tab (files: N) in git stash: "<label>"." with **Take into this tab** (applied in the main folder,
now the tab's folder, and removed from the stash; if they do not apply, they stay in the stash), **Discard** (the button
asks "Discard for good?" on itself; a second click within 4 s removes the stash entry) and "×" (hides the notice; the
changes stay in git stash).
Every jump that does not happen says why in a window (and in Focus's log); a jump Claude asked for also tells Claude.

Safety: all moves go through stash commits that are dropped only after success. If anything fails, every step is undone
("The jump failed - everything is back as it was, Claude continues the same conversation."; git's words under
"Details"), Claude in both tabs comes back with the same conversation, and the hashes of stash commits that still hold
work are shown.
Git LFS: the main folder always gets real LFS content (only thin copies skip it). After a jump, and when a tab first
opens the main folder, Focus looks for LFS files left there as bare pointers and fills them from the local LFS store
(`git lfs checkout`, `git lfs pull` for objects not on this computer); pointers that stay are shown on the tab.
No jump if the main folder is in detached HEAD. No jump either if the main folder was switched outside Focus away from
the branch of its own tab: "The main folder is on branch <X>, not on <Y> of tab "<tab>" — it was switched outside
Focus. Switch it back to <Y> (or close that tab) and jump again."

## Branch files (git panel)

Title "Branch files". At the top a plate "Parent branch" marks the root (default) branch, which is its own parent.
Four parts, each with its own list and scroll. The "Branch" part has its own height: a quarter of the panel, its lower
edge can be dragged from 15 % to 50 % (the same for all tabs, kept between runs). The other three share the rest:
click a part to make it active (the others shrink; that first click only opens it, nothing inside is picked), click
its header again or press Esc to return to equal sizes.
File rows show the folder (small, grey) before the name; lists are sorted by kind of change (conflict, changed, new,
renamed, deleted), then scripts before other files (those grouped by extension), then by path. The parts:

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
polled every 4 s while the window has focus; hidden tabs update on Claude's edits (hooks), after a background fetch and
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

### YouTube mini-player (bottom of the git column)

A frame of fixed height under the four parts: header "YouTube" + a 16:9 player as wide as the column. It does not grow
or shrink with the parts. Off, it is a thin strip (header only); the arrow button or a click on the header shows / hides
the player ("Show player" / "Hide player"). In the field "YouTube video or playlist link" paste a link —
`youtube.com/watch?v=…`, `youtu.be/…`, `…&list=…`, `youtube.com/playlist?list=…`, `youtube.com/shorts/…` — it
starts playing in YouTube's own embedded player (its own buttons, volume, fullscreen). Enter opens a typed link,
Esc puts the current one back.

There is one player for the whole window: switching tabs does not stop the sound. Hiding the frame or collapsing the
git column hides the video only — the sound goes on; the header shows the video title and a Play / Pause button.
Links from the player (YouTube logo, "Watch on YouTube") open in the default browser. No Google sign-in.
Videos whose owner forbids embedding show "The owner does not allow this video outside YouTube".
Shown / hidden, the last link and its title are kept between runs.

## Change map

The main view. It shows the work of the tab's current task as cards:
- **Edits** — recorded automatically when Claude edits files (the map also always holds the branch's uncommitted work
  from git, including changes made outside Claude; if the tab's folder was switched to another branch outside Focus,
  that folder's uncommitted work is not shown). After each edit Claude adds a short "why" and marks.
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
  keep the plate. Files are read from git, not from disk (thin copies have no assets); a Git LFS file is downloaded with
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
  in `%APPDATA%\Focus\marks.json`; a project can have a shared team list in `<project>/.lens/marks.json` (it wins).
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
a soft glow and almost no fill; a slow, subtle shimmer runs along the edges. Halos sit evenly around each card, and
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

The second view, "Canvas". Claude draws one-off explanatory pictures here with `canvas_draw`: 2D schemes (boxes,
arrows, text, code windows, charts, pseudographics) or 3D scenes (plates, cards, links; mouse: drag — rotate, right
button/Shift — pan, wheel — zoom). The code runs in a sandbox without files or network. Diagrams of nodes and edges
(`show_graph`, `find_links`, `path_between`) are also shown here as boxes and arrows. Objects with an id can be clicked;
the selection appears under the panel ("Selected: …") and Claude can read it (`get_selection`), so the user can say
"explain this one". Header shows the title, the mode (2D/3D/graph) and status ("drawing…", "drawn", "error: …").

When Claude sends a diagram, the panel switches to it; map updates only highlight the "Change map" button.

## Other views of the changes

The same sheet (cards, meaning groups, links, marks) can be shown in other ways: the view panel header shows the change
map, the active view and the last used as buttons, the rest are in the "▾" menu. A click on a change selects it like on
the map ("Selected: …", Claude sees it); a double click opens the file at its line; the wheel zooms, dragging moves, a
double click on empty space shows everything. A view keeps its state when you switch away and back. A right click on
a view opens its variations; the choice is remembered for all tabs.

- **X-ray** — the whole branch on one screen: every changed file is a column of line stripes, changed lines glow
  (added green, changed amber, deleted a red tick). Hover shows the real lines around the place. Variations: *Columns*;
  *Mosaic* (files as tiles of a map sized by their length, the code silhouette inside); *Changed only* (just the changed
  places with a few lines around, the rest folded into "··· 120"; zoom in and the stripes become the code itself).
- **Ring of links** — groups, folders, classes and methods as rings, changes on the rim, links bundled through the
  middle. Click a segment to widen it. Variations: *Ring*; *Sunburst* (the hierarchy grows outward from the center,
  changes are petals as long as the lines changed, links on hover); *Icicle* (the hierarchy as bands, changes as cells
  with their +/− lines, links as arcs).
- **Archipelago** — groups are islands, classes plots, changes lights; places stay put between updates, new changes
  wash up at the shore. Variations: *Islands*; *Countries* (groups as countries filling the panel, changes as towns);
  *Relief* (every change raises a hill, so the places with the most work read as mountains).

Views live in the `views` folder of the app, one folder each (`views/VIEWS.md` describes how to write one).

## Claude's Focus tools (MCP server `lens`)

The Claude in each Focus tab has these tools (full names `mcp__lens__<name>`; allowed without prompts). Claude outside
Focus does not have them.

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
- `godot_where_used(script)` — on which nodes of which `.tscn` scenes a script is attached.

Code index (C#, Roslyn):
- `find_links(symbol, depth?, direction?, show?, maxNodes?)` — who calls/reads/writes a symbol and what it uses,
  inheritance, overrides, field types; drawn on the Canvas by default.
- `path_between(from, to, maxSteps?, show?)` — the shortest chain of links between two symbols.

Panel:
- `show_graph(nodes, edges, title?, meta?)` — draw a diagram of nodes and edges.
- `canvas_draw(code, mode?, title?)` — draw with JavaScript in 2D or 3D; returns "drawn" or the error with its line.
- `get_selection()` — what the user has clicked in the panel.

Git:
- `set_commit_message(text)` — put a commit message into the "Staged" commit field for the user to review and commit.
- `create_pr(title?, description?)` — create a pull request of the tab's branch into its parent with the project's
  account; returns the link.
- `jump_here()` — the Jump of this tab, when the user asks Claude to jump / switch to the branch in the main folder (to
  run or debug it in an IDE), without the question: it starts as soon as Claude's answer ends (and Claude in the main
  folder's tab is free); meanwhile the tab shows the waiting bar with Cancel. After the jump Focus tells Claude to go
  on with the work in the main folder. If the user's next message comes first,
  the jump waits until that answer ends, and Focus tells Claude so at the start of that message. A jump that cannot
  happen says why: in the tool's answer when it is clear at once, else in a window and to Claude at the start of its
  next message. Claude never switches branches of the main folder or of Focus copies with git itself (the instructions
  Focus gives Claude say so).
- `set_tab_topic(word)` — one word, in the user's language, about what the work in this tab is about; shown on the tab after the
  branch name. Not at the start: once Claude understood the task (after reading the code or the PR); again only if the meaning changed.
- `open_branch(branch, create?, base?, jump?)` — in any tab of a project (a branch, talk, branch search or review tab),
  after the user's clear "yes": this tab becomes the tab of that branch (main folder or thin copy; the project's main
  branch too) and the conversation continues there; `create` makes a new branch from `base` (default: the project's
  main branch) first. `jump` (the user wants the branch in the main folder, "jump onto it"): the main folder switches to
  it at once, as the Jump does (the tab that held it moves into its thin copy with its work; changes that belong to no
  tab are set aside in git stash, shown on the bar). A tab whose folder stays the same (a talk, search or review tab in
  the main folder, or a branch already checked out there) becomes the branch's tab right there: its Claude is not
  restarted and goes on in the same answer. Otherwise Claude restarts in the new folder when its answer ends (Claude
  Code cannot change its folder while running) and Focus tells it to go on. In a branch tab the branch it leaves keeps its folder and uncommitted work as they are; the tab's own
  branch again puts the tab back on it after its folder was switched outside Focus. Returns the result or the error as
  text.
- `review_branch(branch, base?)` — only in a branch review or talk tab (a talk tab becomes the review tab): the tab's map shows the branch's changes against the
  base (default: merge-base with the main branch); the branch may be only on origin (fetched if not found); the folder
  is not touched; the tab is renamed "Review: <branch>". Returns the ref, the base, the merge-base, a summary (code /
  asset / .meta / other files, the top 5 folders by changed files) and the number of
  changed files, or the error as text.
- `review_verdict(merge, merge_confidence, impacts?, recommendations?)` — only in a branch review tab, once at the end
  of the review: the verdict card at the top of the git column (merge yes/no, impact rows `{name, effect, confidence}`
  named by the project's review instructions, recommendations `{problem, fix}`). Calling it again replaces the card.

- `focus_projects()` — the projects Focus knows (name, path, main branch, open tabs; this tab is marked, and a branch
  tab whose folder was switched to another branch outside Focus says so). Mostly for a chat without a project or a talk
  tab, before `use_project`.
- `use_project(project, branch?, create?, base?)` — only in a chat without a project or a talk tab, after the user named
  the project (for a branch: after a clear "yes"): THIS tab moves there once Claude's answer ends — without a branch it
  becomes the project's talk tab, with a branch it does what `open_branch` does; `project` is a name or path from
  `focus_projects`. A branch already open in another tab is only named.
- `add_project(path)` — only in a chat without a project or a talk tab, on the user's word: adds a git repository on disk
  to Focus's projects (its hosting account is found by origin, as in the projects window).

Other tabs:
- `open_chat(message, title?)` — open a new chat tab of this project in the background (the current tab stays on screen)
  with its own Claude, which starts with `message` as its first prompt; nothing to wait for. The message says what to do
  and whether and how to report back. Returns the new tab's id. In a plain folder tab (no project) the new tab is a
  plain tab of the same folder.
- `send_to_tab(tab, message)` — a message to another tab's Claude, by its id or name. A working or starting Claude is
  not interrupted: the message waits and goes in when its turn is over (one per turn, in order). An unknown name gets
  the list of open tabs.

A message between tabs arrives in the other tab's terminal as a prompt headed `[Focus] Message from tab "<name>" (<id>):`
(in the app's language), so the user sees it and the Claude knows whom to answer. That Claude treats it as a task from
another Claude, not as the user's word: whatever needs the user's "yes" (e.g. `open_branch`) it still asks the user.
Example: "review these five PRs, one tab each" - Claude opens five tabs, each with its branch to review.

Duo tab only (see "Duo tab"; Codex gets the same tools):
- `chat_post(text, reply_to?, images?, quiet?)` — a message into the tab's shared chat; the user sees it, the partner
  agent gets it when its turn is over. `images` - up to 6 image files (png, jpg, gif, webp, bmp; absolute paths or
  relative to the Duo folder, or `#54/2` = the 2nd image of message #54), shown in the chat and passed to the partner
  as paths relative to the Duo folder; `text` may be empty when images are attached. `quiet=true` - only for the
  record: shown, but it does not wake the partner (it goes with the next ordinary message). Returns the message's
  number and names the files that were not attached.
- `chat_history(after?, last?)` — messages of the shared chat with the user's 👍 / 👎. Without arguments: what the agent
  has not read yet (up to 60; "call again" when more remain); `after` = the messages after that number; `last` = the
  latest N for context. What it returns counts as read (never delivered again); viewing the latest never skips the
  unread ones before them (the answer's "New in chat" line names them).
- `chat_media(n, start?)` — the images and the audio or video clips of message #n as content the model takes in: the
  images as pictures, a video's frames as images (in order, one a second) and, for ChatGPT, the sound as audio (WAV).
  Claude gets the frames 12 at a time (`start` = the first frame of the next page, as the answer says) and a note that
  it cannot hear the sound.
- Every Duo tool's answer ends with `New in chat: N (#33 the user, #34 ChatGPT)` when messages came for the agent, and
  the user's messages among them in full (those count as read).
- `duo_title(text)` — names the task (a few words): the Duo's tab shows it and the list of Duos to continue.
- `duo_summary(text)` — replaces the Duo's summary `.duo/summary.md` with this Markdown: what the task is, what is done,
  the decisions, what is left, where things are. The rules ask to update it after each stage and before limits run
  out, reading it first (it replaces the whole file); an agent starting fresh in this Duo later reads it first.
- `duo_version(message)` — saves a version of the Duo folder: `git add -A` and a commit in the folder's own local
  repository (author: the agent; message: its one line prefixed with its name). Returns the short hash and the number of
  files changed, or that nothing changed; without git, that versions are unavailable. Also saves `.duo/cover.jpg` (see
  "Versions" and "Cover" in "Duo tab"). Called before each "done" of a stage; history is never rewritten.
- `board_get()` — everything on the Board: frames with what they hold, then the loose items - id, kind (card, note,
  rectangle, diamond, ellipse, text, image, frame, arrow), text, place and size in board pixels, colours, arrows as
  `from -> to` with their labels.
- `board_add(items)` — puts items on the Board in one go: `{type, text, x?, y?, width?, height?, color?, fill?, file?,
  frame?, size?}` with type card (the default), note, rectangle, diamond, ellipse, text, image (`file` = a picture,
  absolute or relative to the Duo folder) or frame. An item with x and y goes exactly there (board pixels, in a frame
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
  board brings them back.
- `board_flow(mermaid, title?, frame?, x?, y?)` — a diagram from Mermaid text (flowchart without subgraphs, sequence,
  class diagram; other kinds and subgraphs come as a picture), made of ordinary board items; `title` wraps it in a new
  frame.
- `board_view(ids?, x?, y?, zoom?)` — moves the user's view of the Board (see "Board view and the agents' icons" in
  "Duo tab"): `ids` = items, exact texts or frame titles brought into view (zoomed out only if they do not fit; a
  view zoomed out below 50% comes in to at most 100%); `x`, `y` = a board point put in the middle; `zoom` = 1 for
  100% (0.1–30), alone it keeps the middle; nothing = the whole board (at most 100%). Refused while the user follows
  the other agent; waits while the user is drawing or the Board is off the screen; answers what the view shows now
  and at what zoom. On a busy board it answers "busy, ask again" like the looks.
- `board_shot(id?, ids?)` — a PNG of the whole board (no arguments), of one frame or item (`id`), or of several items
  (`ids`: just them - e.g. the ids of a reference in a message), cropped to them with a small margin (a frame with its
  title and what it holds), returned as an image with its path (saved in `.duo/tmp`, deleted 30 minutes after it was
  made).
- `result_open(path, device?, clean?)` — opens the task's page in the Result pane for the user and in both agents'
  copies: an .html file or its folder (absolute or relative to the Duo folder) or a local `http://127.0.0.1:<port>/`
  address; `device` = phone, phone-landscape or desktop, the size the page is made for, for everyone. Opening the same
  page again reloads only the calling agent's copy. `clean` gives that agent's copy new empty storage (localStorage,
  IndexedDB) of its own; the user's pane and the partner's copy keep their saves.
- `result_device(device)` — the size of the calling agent's copy, kept until changed (`shared` follows the user's pane
  again); never changes the user's pane or the partner's copy.
- `result_pin(on?)` — pins the agent's copy: edits of the page's files no longer reload it, and the answers of the
  `result_*` tools say that a new version exists (with the changed files); `on=false` loads it and follows edits again.
- `result_shot(device?, png?)` — a screenshot of the agent's own copy, returned as the image with its id (`s7`), size and
  path relative to the Duo folder (`.duo/tmp/...`, JPEG unless `png`). Its pixels are the page's coordinates for taps at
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
  answer at once and goes on; the report waits in that tab without popping up or taking the keyboard: a bug badge on the
  tab and a small "Focus problem report" pill in the page's top right corner (with a count when several wait; the same
  text twice is kept once). A mouse click on the pill or the badge opens the report's view over that tab's page: a
  warning-colored header with the tab's name; it says that Claude found a Focus failure (or that the person asked to
  report one) and offers to send a report to the Focus developers, shows the summary under "What went wrong", lists what
  goes (the English description and what was replaced in it, the screenshots with their thumbnails, the versions) and
  keeps the exact text folded under "Exactly what goes". Buttons: "Send", "Send without screenshots" (when there are
  screenshots), "Don't send" - mouse clicks only; keys never answer. Esc, a click outside or "Fold" fold the view back
  to the pill, and the focus stays where the person was typing. Several reports are shown one after another. After a
  send the pill says for a few seconds whether it went. Nothing leaves without a click on a Send button.
  With the text go only the Focus, Claude Code and system versions and a random number of the installation. Screenshots
  (up to 3) are re-encoded (their metadata dropped) but not cleaned - the person looks at them in the window.
- Crash reports: when Focus itself fails (its main process, window, GPU process or a project's C# server, or the
  previous run ended without a normal exit), it sends the error, its call stack and the versions to the Focus developers
  on its own, cleaned the same way, without screenshots or dumps; a line in focus.log says so. The same crash goes once
  per Focus version, at most 5 a day; offline ones wait for the next start. Settings → General → "Send Focus crash
  details automatically" (on by default) turns it off.

So the user can simply ask Claude in a tab: "show me where this is called", "show what you plan to change before
changing it", "show the last commit on the map", "draw how these classes are linked", "prepare a commit message",
"create a pull request".

## Code index

The C# server indexes the project's C# code (loads `.csproj` files, including Unity-generated ones). The first indexing
of a big project takes a while; tools answer with a "please wait" message until it is ready. The index is cached in
Focus's data folder and updated when files change. Links between cards on the map also come from this index. Projects
without C# still get the change map, git panel and canvas; only the code-index tools have nothing to work with.

## Skins

Each project can have its own skin (right click on any of its tabs, or in the projects window next to the project): every tab of that project wears
it, which helps telling projects apart. Switching between tabs of different projects cross-fades. Skins: "Focus"
(default), "Teal glass", "Sea wave", "Violet neon", "Amethyst", "Forge", "Factory dusk", "Brass", "Console",
"Midnight", "Deep", "Indigo", "Daylight" (light), "Hazard", "Gear", "Helipad", "Storm rig", "Night rig",
"Neon city", "Planet".
Skins with a picture behind the panels show it blurred through the terminal; the git cards and the map let it through
just as much (each skin by its own terminal), the YouTube player does not.

### Your own skins

The user's own skins live in `%APPDATA%\Focus\skins\` (macOS: `~/Library/Application Support/Focus/skins/`), one folder
per skin: `skin.json` + `skin.css` (+ optional pictures). "Open skins folder…" at the bottom of every skin list opens it.
They appear in every skin list after the built-in ones. Focus watches the folder: an edit to a skin's files applies at
once to every tab wearing it, without a restart. Before making or changing a skin, read `SKINS.md` in the built-in skins
folder (`resources\skins\` next to `Focus.exe`; macOS: `Focus.app/Contents/Resources/skins/`): it lists every skin field
and variable. The easiest start is a copy of a built-in skin folder from there into the user skins folder.

## Settings (`⚙`)

- **General**:
  - "Interface language": "As in the system", "English", "Русский". Applies after restart ("Restart" button); tabs and
    conversations are kept.
  - "Work copies folder" — where new thin copies go.
  - "Focus guide for Claude Code": on — Focus puts this guide as the skill `focus` into `~/.claude/skills/focus`, so any
    Claude Code on the computer can tell what Focus is and how to use it; off — the folder is removed.
  - "Updates": "Check for updates automatically", "Check now", "Download and install", current version; when a
    version is available, "What's new" lists the changes of every release between the installed version and it.
- **Accounts** — see above.

## Updates

The installed Windows app checks for updates about 10 seconds after start and every 6 hours (can be turned off in
Settings). When a version is found, the tab bar shows "Version X is available" and the button "Download and install";
nothing is downloaded before the click (several releases in a row are not downloaded one by one). The click goes
inactive at once ("Checking for updates…", with a spinner; the same button in Settings → Updates dims too) and asks the
server again: if another version is there now (or none), only the strip changes ("Version Y is available") and the
next click is awaited. The same version: download progress ("Version X: downloading N%"; the tabs keep working), then
"Closing the tabs and installing the update…" (closing the terminals and servers takes a few seconds); tabs are saved,
the update installs silently, Focus starts again and tabs and conversations come back. If there was no answer, the
download broke or the installer could not be started, the strip says "The update did not start — try again" and the
button works again. "Check now" checks immediately. A build that was not installed with the installer (unpacked folder, run from
sources, macOS) does not update itself ("This build does not update itself: install Focus with the installer").

## Installation and data

- Installer `Focus-Setup-<version>.exe`: installs for the current user only (no admin) into
  `%LOCALAPPDATA%\Programs\Focus`, shortcuts on the desktop and in Start; one installer page asks for the work copies
  folder. The installer and updates never touch user data.
- **Data**: `%APPDATA%\Focus`:
  - `settings.json` (language, work folder, updates), `state.json` (open tabs, layout, drafts),
    `projects.json` (projects, their accounts and skins; every repository with an open tab is in it;
    `projects.json.bak` = the list before the last save, used when the file is missing, empty or broken -
    a broken one is kept as `projects.json.broken-<time>`), `accounts.json` (accounts; tokens encrypted by the OS),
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
- **"Do you trust this folder?" in the terminal when a tab opens.** This is Claude Code's own safety question. Focus
  never answers it; the user answers it in the terminal (once per folder; thin copies are new folders, so it may be
  asked for them too).
- **Push/pull fails with "Focus is not running…".** The project uses an HTTPS account; git takes the token from the
  running Focus. Start Focus and repeat the command (or switch the account to SSH).
- **New computer: the account list is empty / "Add from disk" finds no account.** Choose "Create an account for this
  project" (or "+ New account" next to the project): the form is filled from the repository; add the token, "Check",
  "Save". Accounts are not synced between computers.
- **"No account with a token" when creating or cloning.** Add a token to an account in ⚙ → Accounts.
- **"No GitHub/Bitbucket account: ⚙ → Accounts" on a pull request.** Create an account for that hosting.
- **"Account "…" has no token" / "has no email".** Edit the account: add the token; for Bitbucket also the Atlassian
  email.
- **"Unknown hosting for origin".** Pull requests and accounts support GitHub and Bitbucket only.
- **"This repository's account was deleted in Focus".** Choose another account for the project in the projects window.
- **"Branch X is already open in "…"".** That branch already has a tab in the main folder; use that tab.
- **"The main folder is on branch X, but tab "…" works there as branch Y".** The main folder was switched to X
  outside Focus while that tab still works in it. Put that tab back on its branch (ask its Claude: `open_branch(Y)`)
  or close it, then open X again.
- **A tab is yellow with a warning sign.** Its folder is on another branch than the tab's (switched outside Focus): see
  "Folder switched outside Focus".
- **Where did the old branch's work go after switching a tab to another branch?** Nowhere: it stays in that branch's
  folder (the main folder or its thin copy), uncommitted work included; opening that branch again finds it there.
- **"The branch is not pushed yet — push first."** Push from "Branch", then create the pull request.
- **"Nothing to commit: stage files first."** Stage files in "Changes" first.
- **"Write a commit message."** The commit field is empty (Claude can fill it: "prepare a commit message").
- **An asset is missing in a thin copy.** Normal: assets are checked out when Claude reads or edits them; to have the
  whole branch in a full folder, use Jump.
- **The map is empty.** It fills when Claude edits files or there is uncommitted work; ask Claude to show code, a commit
  or git changes on the map. A new task may have started a new sheet.
- **find_links says the index is not ready.** Indexing is still running; wait and ask again.
- **Language did not change.** Press "Restart" in Settings → General.
- **Closing a tab asked about keeping the copy.** The branch has uncommitted changes or unpushed commits in its thin copy;
  "Keep the copy" leaves it on disk for next time.
- **"index.lock: File exists" / the jump says git is busy.** Another program holds git's lock file of the project.
  Focus waits about 10 s for it. If the file is old and no git process works on the folder, Focus asks "Looks like a
  stale git lock file was left behind. Remove it and try again?" (Yes / No) - it never removes it silently. At start
  Focus also checks the projects: a lock file older than a minute with no git working on it - the same question.
  Focus's own background git reads take no lock (GIT_OPTIONAL_LOCKS=0) and pause while Focus writes (jump, commit,
  stage, revert).
- **A jump failed after it started.** Every step is undone, both tabs come back with the same Claude conversations;
  the window says it in one sentence, git's own words are under "Details".
- **Claude said it would jump, but the tab is still in its thin copy.** The jump waits for a working Claude in this tab
  or in the main folder's tab: the bar above the terminal says for whom, and it starts as soon as that answer ends
  (Cancel on the bar stops it). A jump that could not happen showed a window with the reason.
- **Unity (or another editor) cannot read assets of the main folder; the files are ~130 bytes starting with
  "version https://git-lfs.github.com/spec/v1".** They are Git LFS pointers instead of content (`git status` shows them
  clean). In the main folder run `git lfs checkout`, then `git lfs pull` if some stay pointers. Focus does this itself
  after a jump and when a tab first opens the main folder.
- **Where did "Set aside" changes go?** Into `git stash` of the project, labeled "lens: set aside before jumping to …";
  the notice after the jump has "Take into this tab" and "Discard" for them.
- **"Focus server failed: …" in the terminal.** The C# helper server did not start for that folder; the map and code
  tools will not work in that tab until it starts (restart the tab or Focus).
- **Claude cannot use Focus tools.** Only Claude sessions started inside Focus tabs have them.
- **How do I tell the Focus developers about a problem?** Ask Claude in any tab: "report a Focus problem". It asks what
  happened; the report waits in the tab (a bug badge and a pill in the corner) - click it to see what goes; it is sent
  only on "Send". "The report did not go: too many reports…" - the limit for one computer per day is reached.

## Mouse and keys summary

- Tabs: click — switch; double-click title — rename; middle click or `×` — close after a 5 s red wave (click the tab to keep it); drag along the bar — another place. Jump — the button in the git panel head.
- Input box: Enter — send; Shift+Enter — new line; Up/Down — history; `@` — file; `/` — command; Tab/Enter in a
  suggestion list — insert; Esc — close the list. "Stop" — interrupt Claude; "⇧Tab" — Claude's mode.
- Git panel: click a part — enlarge it; Esc or its header again — back; click a file — show it on the map.
- Change map: drag empty space — move; drag a card — place it (double-click its header — put back); wheel — zoom
  (scroll over open code); click card — open; Ctrl+click — open one more; click empty — close all; double-click empty —
  show all; click asset — diff window; click a group plate — expand, "−" by a group title — collapse; "?" on a card —
  ask Claude about it.
- Canvas 3D: drag — rotate; right button or Shift — pan; wheel — zoom.
- Dividers: drag between git panel and terminal, terminal and view, terminal and input box. `⇄` swaps sides.
