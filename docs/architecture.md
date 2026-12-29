# How Focus is built

A page for someone new to the code: the processes, the folders, where to look, what lies on the user's disk.
A TypeScript file begins with a comment saying what it is for.

## The processes

```
  Focus (Electron)
 +-------------------------------------------------------------+
 |  window                   IPC                  main         |
 |  app/src/window  <--- window.focusApi --->  app/src/main    |
 +--------^-----------------------------------------^----------+
          |                                         |
          | WebSocket                               | a console for each AI: typed in, read back;
          | /ws?tab=...                             | HTTP from the AI: hooks, calls of tools
          v                                         v
     C# server  <--- calls of tools, --------  the AIs' programs
     server/         passed on by main         Claude Code, Codex
```

- **main** (`app/src/main.ts`, `app/src/main/`): owns the tabs, their chats, git, the accounts, all the files on disk, and
  starts the other programs.
- **window** (`app/src/renderer.ts`, `app/src/window/`): what the person sees. It has no access to the disk; everything goes
  through `window.focusApi`. `app/src/preload.ts` names its calls, `app/src/bridge.ts` holds their types, and each subject of
  main registers its own handlers (`app/src/main/ipc.ts` lists them).
- **C# server** (`server/`): one process per project folder, shared by the tabs that look at that folder. It holds the code
  index (Roslyn), the change map and the folder's git state, and it is the MCP server `focus` whose tools the AIs call.
- **the AIs' programs**: Claude Code and Codex as the user has installed them, each in a terminal of its own that Focus keeps
  (`app/src/main/members/`). Focus types messages into the terminal and reads the screen, Claude's hooks and Codex's session
  files to know what the AI is doing.

They talk inside this computer only (`127.0.0.1`). An AI is started once, with one fixed address
(`main/servers/toolAddress.ts`); main passes its calls on to the server of the folder the tab looks at now, so a tab can move between branches and projects while
its AIs work on. A tool that concerns the tab itself (the board, the result, a branch) goes from the server to the window
(`server/UiHub.cs`, `window/tabRequests.ts`), from there to main, and the answer comes back the same way. The chat needs no
window: the server asks main for it (`main/chat/chatCalls.ts`).

## The folders

| folder | what is in it |
|---|---|
| `app/src/main/` | the main process, a folder per subject: `tabs`, `chat`, `members` (the AIs), `result` (the task's page), `board`, `git`, `projects` (with accounts), `servers`, `reports`, `window`, `core` (settings, files, log, updates), `selftest` |
| `app/src/window/` | the window: the tab's page, the chat, the frames, the dialogs |
| `app/static/` | the page, the style sheets (`styles/`, one per subject), the pictures behind the drums of an alarm (`sky/`, one per hour), the board (`board/`, Excalidraw in a frame) |
| `app/i18n/` | the interface's texts in English and Russian |
| `app/skins/` | the built-in skins; `SKINS.md` says how to make one |
| `app/resources-guide/` | the guide to Focus that the AIs read |
| `app/test/` | tests (`npm test`) |
| `server/` | the C# server; a file `...Tools.cs` holds tools of the AIs |
| `views/`, `app/views/` | the views of the map frame: change map, diagrams, canvas; `views/VIEWS.md` is their contract |
| `tools/` | the release script, the download page, a page to try a view without Focus (`view-harness/`) |

## Where to look

| for | see |
|---|---|
| opening and closing a tab | `main/tabs/openTab.ts`, `closeTab.ts`; in the window `tabs.ts`, `tabPage.ts` |
| a message of the chat and whom it wakes | `main/chat/chatMessages.ts`, `chatAddressing.ts`, `chatDelivery.ts`; `window/chatPane.ts` |
| starting an AI, what it is told | `main/members/startClaude.ts`, `startCodex.ts`, `agentRules.ts` |
| an AI's question shown as a card | `window/cliPrompt.ts` (reads the screen), `window/asks.ts` |
| a question of the chat that waits for an answer, and its bar above the input | `window/askBar.ts`, drawn by `window/chatPane.ts` |
| the pause near the end of the usage limits | `main/members/autopause.ts` |
| voice input: the models, the process that recognizes | `main/voice/`; in the window `voiceInput.ts`, `voiceGhost.ts` (the grey words while the person speaks: a layer over the input, whose own text stays as it was), `voiceModels.ts`, `mic.ts` |
| the alarms of a tab | `main/chat/alarms.ts`; in the window `alarms.ts`, `alarmRow.ts`, `drum.ts` |
| a tool of the AIs | `server/*Tools.cs`, then `window/tabRequests.ts`, then main |
| branches, copies, Jump | `main/git/openBranch.ts`, `branchCopies.ts`, `jump.ts`, `mainMove.ts` (the move itself), `workState.ts` (uncommitted work), `submodules.ts`, `lfsHeal.ts` (Git LFS content), `cutMoves.ts` (a move the computer cut short), `repoLock.ts` (one move at a time, the notes of moves), `atWork.ts` (who holds a move up) |
| "a branch is being switched" | `main/git/branchWay.ts` (what is told to the tabs and to an AI that asks meanwhile), `atWork.ts` (who writes in the main folder now), `moveWaits.ts` (a move waits for him, shown with a way out), `holdWrites.ts` (an AI's edit or command waits for the end of it, from a tab in a copy too when it goes to the main folder, and is refused once if the AI has not heard of it yet; what a GPT runs is read from its session file, `codexSessions.ts`); `window/wayBar.ts` draws it over the chat and in the git panel's head |
| running git | `main/git/git.ts`; `gitExe.ts` starts the real program instead of its launcher (on Windows each start costs), `gitFiles.ts` reads what git keeps in plain files without starting it |
| the change map | `server/ChangeMap*.cs`, `views/change-map-3d/` (its camera, dragging and the viewer of models are in `views/shared/`), `window/mapFrame.ts` |
| a new setting | `main/core/settings.ts`, `window/settings.ts` |
| a text of the interface | `app/i18n/README.md` |
| the website | `site/`, `docs/release.md` |
| releases and updates | `docs/release.md`, `main/core/updater.ts` (finds, downloads), `updates.ts` (installs), `updateCard.ts` and `installer/updateWindow.nsh` (the small window) |

## On the user's disk

**Focus's data**, `%APPDATA%\Focus` (macOS: `~/Library/Application Support/Focus`):
`settings.json`; `state.json`, the open tabs; `projects.json`; `accounts.json`; `limits.json`; `duo-projects.json`, the tabs'
folders moved elsewhere; `teams.json`, the AIs that worked together in the last tabs; `skins/`, the user's own skins; `voice/`, the downloaded voice models; `projects/`, the code index of each project (macOS: `~/.config/Focus/projects`); `focus.log`. Such files
are written whole or not at all (`main/core/safeFile.ts`).

**The work folder** (Settings → Projects; `main/projects/workFolder.ts`): `duo/<date-time>/` is a tab's own folder. Its AIs start
in it and stay in it, the copies of branches appear inside it, and it stays when the tab is closed. Its subfolder `.duo` is
Focus's:

| in `.duo` | |
|---|---|
| `state.json` | the chat, the AIs, the picks, the alarms, the layout |
| `chat/` | the pictures and clips of the messages |
| `board.excalidraw`, `board/` | the board and its pictures |
| `summary.md` | the AIs' summary of the task |
| `cover.jpg` | the tab's picture in the list of earlier tabs |
| `versions/` | an old version of the folder while it is looked at |
| `tmp/` | shots, kept for 30 minutes |

Why **duo**: a tab began as a chat with two AIs. In the code such things are called by what they are (tab, chat, board,
result), but the name stays where users already have it: these folders, `duo-projects.json`, some keys of `settings.json`,
the marks inside exported `.zip` files, and the tools `duo_title`, `duo_summary` and `duo_version`. Do not rename those.
