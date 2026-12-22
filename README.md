# Focus

Focus is a Windows desktop app in which one person works with several AI assistants at once: any number of Claudes
(Claude Code) and ChatGPTs (Codex) in one shared chat. It is for people who already use these programs to write code, make
small games or build pages, and want to see what the AIs do and steer them from one window.

Focus does not replace Claude Code or Codex. Behind each AI is its real command-line program, running under your own account.

## What you can do with it

**Talk to several AIs in one place.** A tab is a chat. Each AI in it has a name (Claude John, GPT Colin); write to one by its
name or to all of them. They see the same chat and work in the same folder. When a program asks for a permission or an answer,
the question comes to the chat as a card with buttons.

**See the work beside the chat.** The AIs open the frames that fit the work, or you pick them:

- **Git**: the branch's commits and changed files; stage, revert, commit, push, open a pull request (GitHub, Bitbucket).
- **Map of changes**: every changed file is a card with its diff and, from the AI, a short "why". Cards can be grouped, linked and laid
  out as a story. The same changes can be shown in other views, and there is a canvas for 2D and 3D drawings.
- **Board**: a whiteboard (Excalidraw) that you and the AIs draw on together.
- **Result**: the page being made, such as a game, a 3D scene, an animation or a site, at phone or desktop size. Each AI tests
  its own hidden copy of the page.
- **Versions**: if turned on in the settings, the AIs save versions of the tab's folder; you can look at an old one and return
  to it.

**Work on branches.** Each branch can be opened in its own copy of the project (a git worktree), so several tabs work on one
repository without getting in each other's way. "Jump" moves a branch into the project's main folder. An AI can also review a
branch and put its remarks on the map.

**Ask about C# code.** For C# projects, Unity and Godot included, a local server indexes the code, so the AIs can find who
calls what and where a script is attached.

**Keep an eye on helpers and limits.** You see what each AI is doing and how many helpers (subagents) it has at work, and how
much of the accounts' usage limits is spent. Close to a limit the autopause stops the AIs of that account and lets them go on
when the limit renews.

**Change the look.** Skins can be chosen per tab and per project, and you can [make your own](app/skins/SKINS.md). The interface is in English
and Russian.

The full guide is [app/resources-guide/FOCUS_GUIDE.md](app/resources-guide/FOCUS_GUIDE.md). It is written for the AIs, so that
they can answer questions about Focus, and reads well for people too.

## What you need

- Windows 10 or 11. A macOS build can be made from the sources, but it does not update itself.
- Claude Code (`claude` in `PATH`), Codex (`codex` in `PATH`, or the Codex app), or both, installed and signed in with your
  own account.
- git is optional: branches, versions and the git panel need it, the rest works without it.

## Build from source

You also need [Node.js](https://nodejs.org/) with npm and the [.NET 9 SDK](https://dotnet.microsoft.com/download).

Run it from the sources:

```
dotnet build server
cd app
npm install
npm start
```

Build the installer (in PowerShell, from the `app` folder):

```
npm run publish-server-win                      # the C# server -> server/publish/win
$env:FOCUS_UPDATE_URL = "https://example.com/"  # where the built app looks for updates; must be set
npm run dist                                    # -> build/Focus-Setup-<version>.exe
```

Set `FOCUS_NO_UPDATE=1` when you run the app to turn its update check off. Releases are described in
[docs/release.md](docs/release.md).

After changing texts of the interface (`app/i18n/en.json` and `ru.json`) run `npm run i18n-check` in `app`.

## Where things are

- `app/src/main` - the main process of the Electron app: tabs, the AIs and their consoles, the chat, git, accounts
- `app/src/window` - the window: the chat, the tab bar, the frames, the settings
- `app/skins`, `app/i18n` - the skins and the texts of the interface in both languages
- `server` - the C# server: the change map, the code index (Roslyn) and the MCP tools the AIs call
- `views` - the change map, the canvas and the other views; [views/VIEWS.md](views/VIEWS.md) tells how to write one
- `tools` - the release script and a harness that takes pictures of views

[docs/architecture.md](docs/architecture.md) explains how the parts work together.

## Licence and contributing

The licence is the Functional Source License 1.1 (FSL-1.1-ALv2), see [LICENSE.md](LICENSE.md); each version becomes Apache 2.0 two years after its release.
Pull requests are welcome; the first one asks you to sign the [contributor agreement](CLA.md), see [CONTRIBUTING.md](CONTRIBUTING.md).
