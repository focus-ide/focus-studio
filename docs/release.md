# Releasing a version, and updates (Windows)

Focus for Windows is installed by an NSIS installer with steps (for the current user only, no admin rights, into
`%LOCALAPPDATA%\Programs\Focus`, shortcuts on the desktop and in the Start menu) and updates itself from an update server
(an open folder without a password; its address is built in from the variable `FOCUS_UPDATE_URL`). The data is in
`%APPDATA%\Focus`; the installer and the updates do not touch it. On a Mac it does not update itself (that does not work
without an Apple signature): the build there is `dir`.

## Release a version

First an entry about the new version in `app/release-notes.json` (at the top, the newest version first):
`{ "version": "0.1.2", "ru": ["…"], "en": ["…"] }`. The points are short and to the matter, about what the user will
notice ("Better display of diagrams", not a list of small fixes). Without an entry for the version being released the
script does not start. The whole file goes into `latest.yml` (`build.releaseInfo.releaseNotesFile`); the program shows
in Settings → Updates ("What's new") the entries of all versions between the installed one and the offered one.

```
cd app
npm run release                  # patch: 0.1.0 -> 0.1.1
npm run release -- -Bump minor   # or major; none: release the current version as it is
```

Variables it needs: `FOCUS_RELEASE_HOST`, the ssh host of the update server (an alias from `~/.ssh/config` will do),
`FOCUS_RELEASE_DIR`, the folder of the updates on it, `FOCUS_UPDATE_URL`, that folder's address from outside (with `/` at
the end); `npm` in `PATH` or the variable `NODE_HOME`, the folder of Node.js.

The script `tools/release.ps1` raises the version in `app/package.json`, builds the server (`publish-server-win`) and the
installer (`build/Focus-Setup-<version>.exe`, `.blockmap`, `latest.yml`), uploads them, the installer first, then
`latest.yml` (under another name and then renamed, so that no client sees the version before the file), and deletes from
the server everything older than the last two versions. With them it puts the download page
(`tools/download-page/index.html`, at the address of the updates folder): the page takes the newest version from
`latest.yml` itself, so its address does not change; `Focus-Setup.exe` beside it is a link to the last installer. After a
release commit `app/package.json` and `app/package-lock.json`.

## The GitHub release and the website

The tag `v<version>` on the commit of that version starts `.github/workflows/release.yml`: GitHub builds the installer
from that commit, runs the tests and publishes a release with `Focus-Setup-<version>.exe`, its `.blockmap`,
`latest.yml` and `Focus-Setup.exe` (the same name in every release). The `.blockmap` files of earlier versions stay
beside them, so that an update downloads only what has changed.

```
git tag v0.1.87
git push origin v0.1.87
```

The website is https://focusstudio.dev: the finished files are in `site/public`, and Cloudflare (Workers Builds, the Worker
`focus-site`, root directory `site`) puts them out on every push to `master` that changes `site/`. With a new version the
page's list of versions and `guide.md`, `guide.html` change too. Two of its addresses lead to the latest release:
`/download` to `Focus-Setup.exe`, `/updates/...` to the files of the updates. `https://focusstudio.dev/updates/` is the
`FOCUS_UPDATE_URL` of a release. The former update server gets every version by the same `npm run release`: old
installations ask it until they update.

## How the program updates itself

- `app/src/main/core/updater.ts` (electron-updater, `publish: generic`): a check about 10 s after the start and every 6
  hours (turned off in Settings → General → "Check for updates automatically"; "Check now" and the current version are
  there too).
- Found: a strip in the tab bar, "Version X is available", with the button "Download and install"; nothing is downloaded
  before the click. The click checks the server once more: another version there only changes the words; the same one is
  downloaded with its percent, then the state of the tabs is saved as at an ordinary close, the installer installs
  silently and starts Focus, the tabs and the talks come back.
- "What's new" in Settings → Updates is the entries of `app/release-notes.json` from `latest.yml` after the installed
  version up to the offered one.
- There is no code signature: the downloaded installer is checked by the sha512 in `latest.yml` (`app-update.yml` has no
  `publisherName`, so no signature is checked).
- A `dir` build (`build/win-unpacked`) and a run from the sources do not update themselves; the settings say so. To turn
  the updates off: the variable `FOCUS_NO_UPDATE=1`.

## Going back

An old version cannot be put out "over" a newer one (a client updates only upwards): release a new patch version from the
commit you need. To take a release down, delete `latest.yml` on the server (the clients stop seeing updates).

## The installer, the data and the working copies

- The installer with steps (`app/installer/focus.nsh`, included by `nsis.include`): always "only for me", with a page of
  its own, "Branch work copies folder": by default `D:\FocusWork` (without a drive D: `%LOCALAPPDATA%\Focus\work`), the
  choice is written to `HKCU\Software\Focus\WorkDir`. Silent updates (/S) do not show the page and leave the value alone.
- The folder of the working copies: Settings → General (for new copies only) → else the installer's choice → else the
  default. Never beside the exe: a build cleans `build/win-unpacked`, the installer and an update clean the program's folder.
- The data is in `%APPDATA%\Focus`.
