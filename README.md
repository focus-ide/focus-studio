# Focus

Focus is a desktop studio for working with [Claude Code](https://claude.com/claude-code).

- **A tab is a chat with any number of AIs** - Claude Code and ChatGPT (Codex), each with a name. They open a branch, the
  change map, git, a board as the talk goes and are never restarted for it. A tab's branch lives in its own thin copy
  (sparse worktree: all code, assets on demand); "Jump" moves it into the main folder.
- **Change map.** Every edit Claude makes appears as a card (one per changed member) with its diff and a short "why".
  Claude can also put code, proposals and git diffs on the map, and group cards into bubbles (scene objects, code areas).
- **Code index.** A C# server (Roslyn) indexes the project and serves MCP tools: links around a symbol, the path between
  two symbols, where a Unity / Godot script is attached.
- **Branch files.** Pushed / committed / staged / changed files of the branch with stage, revert, commit, push and pull
  requests (GitHub, Bitbucket).
- **Canvas.** Claude can draw 2D schemes or 3D scenes with JavaScript in a sandboxed panel.
- Skins per project, English and Russian UI, auto-update of the Windows installer.

## Requirements

- Windows 10/11 (a macOS `dir` build is possible but not updated automatically)
- [Node.js](https://nodejs.org/) with npm
- [.NET 9 SDK](https://dotnet.microsoft.com/download)
- git and Claude Code (`claude`) in `PATH`

## Build

```
cd app
npm i
npm run publish-server-win   # C# server -> server/publish/win
npm run dist                 # installer -> build/Focus-Setup-<version>.exe
```

Run from sources: `npm start` in `app` (the C# server is taken from `server/bin` after `dotnet build server`,
or started with `dotnet run`).

Checks: `npm run i18n-check` (UI strings live in `app/i18n/en.json` and `ru.json`).

## License

Functional Source License 1.1, ALv2 future license (FSL-1.1-ALv2) — see [LICENSE.md](LICENSE.md).
Each version becomes available under Apache 2.0 two years after its release.

## Contributing

Pull requests are welcome. Before a pull request can be merged, its author signs the
[Contributor Assignment Agreement](CLA.md) by a comment in the pull request — see [CONTRIBUTING.md](CONTRIBUTING.md).
