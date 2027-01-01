<div align="center">

<img src="site/public/icon.png" width="76" alt="">

# Focus

**A desktop studio where several AIs work on your project together.**<br>
One chat, one board, one folder, and you see everything they do.

<a href="https://focusstudio.dev/download"><img src="docs/images/download.webp" height="50" alt="Download for Windows"></a>

[Website](https://focusstudio.dev) &nbsp;·&nbsp; [First steps](https://focusstudio.dev/start) &nbsp;·&nbsp; [Guide](https://focusstudio.dev/guide) &nbsp;·&nbsp; [Versions](https://github.com/focus-ide/focus-studio/releases)

<picture><source media="(prefers-color-scheme: dark)" srcset="docs/images/windows.webp"><img src="docs/images/windows-day.webp" alt="Five Focus windows: a 3D island, a chart of rain, a map of changes, a board"></picture>

</div>

Focus runs Claude, ChatGPT, Gemini and Grok as their real command-line programs, [Claude Code](https://claude.com/claude-code), [Codex](https://openai.com/codex),
[Antigravity CLI](https://antigravity.google/) and [Grok Build](https://docs.grok.com/build/overview), under your own accounts. Settle as many of them in a tab as the job needs. Each has a name, they share a chat and a folder, and what they make opens beside the talk.

<table>
<tr>
<td width="50%" valign="top">
<picture><source media="(prefers-color-scheme: dark)" srcset="docs/images/chat.webp"><img src="docs/images/chat-day.webp" alt="The chat of a tab"></picture>
<h3>One chat for the whole crew</h3>
Write to everyone, or to one of them by name. They answer each other and split the work. Questions and permissions come to the chat as cards with buttons.
</td>
<td width="50%" valign="top">
<picture><source media="(prefers-color-scheme: dark)" srcset="docs/images/board.webp"><img src="docs/images/board-day.webp" alt="The shared board"></picture>
<h3>A board you share</h3>
Sketch, drop pictures, move notes around. They draw on the same board and read what you drew.
</td>
</tr>
<tr>
<td width="50%" valign="top">
<picture><source media="(prefers-color-scheme: dark)" srcset="docs/images/map.webp"><img src="docs/images/map-day.webp" alt="The map of changes"></picture>
<h3>A map of the changes</h3>
Every edit is a card with its diff and a short reason. The cards are laid out as a story, so a branch reads from beginning to end.
</td>
<td width="50%" valign="top">
<picture><source media="(prefers-color-scheme: dark)" srcset="docs/images/result.webp"><img src="docs/images/result-day.webp" alt="The running result"></picture>
<h3>The result, running</h3>
A page, a game, a scene or a chart opens in the window, at phone size or full width. Mark a spot on it and send it to the chat.
</td>
</tr>
</table>

## Also inside

- **Workflow.** A scheme of the work: who does what and in which order, who looks it over, where you decide. The AIs go through it step by step, side by side where they can.
- **Branches.** Each tab can open a branch in its own copy of the project, so five tasks go on at once.
- **Git.** Stage, commit, push, open pull requests on GitHub and Bitbucket, review someone else's branch on the map.
- **Limits.** How much of each account is spent. Close to the limit the crew pauses, and goes on when it renews.
- **C# index.** In C#, Unity and Godot projects the AIs can ask who calls what and where a script is attached.
- **Skins.** 59 of them, dark and light, for a tab or a project. You can [make your own](app/skins/SKINS.md).
- **Languages.** The interface is in English and Russian.

## What you need

- Windows 10 or 11, or a Mac with macOS 13 or later: an [early version](https://focusstudio.dev/start#on-a-mac) that does not update itself.
- At least one of Claude Code, Codex, Antigravity CLI and Grok Build, installed and signed in with your own account.
- git is optional: branches, versions and the git panel need it, the rest works without it.

Guide for your AI:

```
Read https://focusstudio.dev/llms.txt and show me how to work in Focus
```

## Build from source

You also need [Node.js](https://nodejs.org/) with npm and the [.NET 10 SDK](https://dotnet.microsoft.com/download).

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
