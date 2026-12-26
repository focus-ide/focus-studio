# Releasing a version, and updates

Focus for Windows is installed by an NSIS installer with steps (for the current user only, no admin rights, into
`%LOCALAPPDATA%\Programs\Focus`, shortcuts on the desktop and in the Start menu) and updates itself from
https://focusstudio.dev/updates/ (the address is built in from the variable `FOCUS_UPDATE_URL`). The data is in
`%APPDATA%\Focus`; the installer and the updates do not touch it. On a Mac it does not update itself (that does not work
without an Apple signature); its disk images are made and put out apart, see [The Mac](#the-mac).

There are two kinds of builds:

| | Release | Trial build |
|---|---|---|
| Version | `0.1.93` | `0.1.93-dev.1`, `0.1.93-dev.2`, … |
| Who builds it | GitHub, from a tag | your computer, `npm run release-dev` |
| Where it lies | the releases on GitHub | a folder of its own on a server |
| Update file | `latest.yml` | `dev.yml` |
| Who is offered it | everyone | the copies whose settings name that folder |

## A release

First an entry about the new version in `app/release-notes.json` (at the top, the newest version first):
`{ "version": "0.1.2", "ru": ["…"], "en": ["…"] }`. The points are short and to the matter, about what the user will
notice ("Better display of diagrams", not a list of small fixes). Without an entry for the version nothing is published.
The whole file goes into `latest.yml` (`build.releaseInfo.releaseNotesFile`); the program shows in Settings → General
("What's new") the entries of all versions between the installed one and the offered one.

Then the version in `app/package.json` and `app/package-lock.json`, a commit, a push, and the tag `v<version>` on that commit:

```
git tag v0.1.93
git push origin v0.1.93
```

The tag starts `.github/workflows/release.yml`: GitHub builds the installer from that commit, runs the tests and publishes a
release with `Focus-Setup-<version>.exe`, its `.blockmap`, `latest.yml` and `Focus-Setup.exe` (the same name in every
release). The `.blockmap` files of earlier versions stay beside them, so that an update downloads only what has changed. A
tag with a suffix (`v0.1.93-dev.1`) is refused.

The website is https://focusstudio.dev: the finished files are in `site/public`, and Cloudflare (Workers Builds, the Worker
`focus-site`, root directory `site`) puts them out on every push to `master` that changes `site/`. With a new version the
page's list of versions and `guide.md`, `guide.html` change too. Two of its addresses lead to the latest release:
`/download` to `Focus-Setup.exe`, `/updates/...` to the files of the updates; `/voice/...` leads to [the voice models](#the-voice-models).

## A trial build

```
cd app
npm run release-dev
```

Variables it needs: `FOCUS_TRIAL_HOST`, the ssh host of the server (an alias from `~/.ssh/config` will do),
`FOCUS_TRIAL_DIR`, the folder of the trial builds on it (made beforehand), `FOCUS_TRIAL_URL`, that folder's https address
(with `/` at the end), `FOCUS_UPDATE_URL`, the address of the releases' updates; `npm` in `PATH` or the variable
`NODE_HOME`, the folder of Node.js.

The script `tools/release-dev.ps1` takes the version after the one in `app/package.json` and the number after the last one in
the folder, builds the server and the installer into `build/trial`, uploads the installer, then `dev.yml` (under another name
and then renamed, so that no client sees the version before the file). The last three installers stay in the folder.
`app/package.json` is not touched, there is nothing to commit. A folder with `latest.yml` in it (the usual updates) is
refused.

A copy of Focus is offered trial builds when its `%APPDATA%\Focus\settings.json` has the folder's address:

```
"trialUpdates": "https://example.com/trial/"
```

It then asks both places at every check and offers the newer version: 0.1.92 < 0.1.93-dev.1 < 0.1.93-dev.2 < 0.1.93 <
0.1.94-dev.1, so the release follows its trial builds by itself. Only an https address counts. Without the line a copy sees
releases only; a trial build installed there is followed by the next release.

## The voice models

The program downloads them itself, file by file: `<place>/<model>/<file>.zst`, each packed with zstd (`main/voice/voiceCatalog.ts` has the
names, the sizes and the checksums). The place is the folder `voice/` beside `updates/` (`https://focusstudio.dev/voice/`); a trial build
looks first in `voice/` inside the folder of the trial builds. A program run from the sources needs the variable `FOCUS_VOICE_URL`, the
place's address with `/` at the end. The server should give parts of a file (`Range`): a broken download then goes on from where it was.

`https://focusstudio.dev/voice/<model>/<file>.zst` leads to the file `<model>.<file>.zst` of a release of its own on GitHub, a
pre-release, so that the latest one stays that of the program (`site/public/_redirects`). A tag makes it:

```
git tag speech-models-1
git push origin speech-models-1
```

`.github/workflows/speech-models.yml` takes the models from the releases of sherpa-onnx, packs them with
`tools/pack-speech-models.mjs` and publishes them only if every byte is what the catalog says. Another version of a model gets
an id of its own in the catalog, the next number of the tag and a line of its own in `_redirects`; what installed copies
download stays where it is.

## The Mac

The version for the Mac lives in the branch `mac`: `master` merged into it, and what the Mac needs on top. A push there starts
`.github/workflows/mac.yml`: disk images (`.dmg`) for Intel and for Apple silicon, each opened and tried on a Mac of its kind;
the images and the pictures of the program running are kept with the run. The version is the one in `app/package.json` with
`-mac.<number of the run>`.

The tag `mac-<version>-<n>` on that commit starts `mac-release.yml`: it puts out the images of the run for this very commit, and
only when the program was seen working on both kinds:

```
git tag mac-0.1.94-3 mac
git push origin mac-0.1.94-3
```

They come out as a pre-release of their own (`Focus-mac-arm64.dmg`, `Focus-mac-intel.dmg`), so the latest release stays the one
for Windows; the website's buttons for the Mac name the tag. The images are not signed: how to open the program the first time is at
https://focusstudio.dev/start#on-a-mac.

## How the program updates itself

- `app/src/main/core/updater.ts` (electron-updater, `publish: generic`; `updatePlaces.ts` for the two places) finds and
  downloads: a check about 10 s after the start and every 6 hours.
- Settings → General → "Update automatically" (on by default): a found version is downloaded quietly and written down in
  `userData/update.json` (`waitingUpdate.ts`: the installer, its sum, what's new, how many times it was tried). Off:
  the strip in the tab bar offers "Download and install", nothing is downloaded before the click, and the click checks the
  server once more: another version there only changes the words.
- `updates.ts` installs: at the start of Focus, before its window (`installAtStart`), or by the button "Update", which asks
  first if AIs are working, saves the state of the tabs as at an ordinary close and ends their programs. The sum of
  the installer is checked again each time. Not at a start: while another Focus with the same data runs, and after two tries.
- The small window (`updateCard.ts`, `static/update.html`): Focus shows it, then starts the installer with `--updated
  --window=<file>`. The file holds a picture of this window, its place on the screen and the place of the progress bar;
  the installer (`installer/updateWindow.nsh`) puts its own window with the picture in the same place; the bar in it is moved
  by a second copy of the installer without a window, since the first stands still during the long steps.
  When it has written `shown=1` into the file, Focus ends, and its folder can be replaced. The new Focus deletes the file as soon as
  its window is on the screen, and the installer goes. So the window's look belongs to the version that is being
  replaced: a change of it is seen one update later.
- The installer asks nothing in this mode. It could not remove the old version (five tries, some 20 s): it starts it again
  with `--update-failed`, and that start installs nothing.
- "What's new" in Settings → General is the entries of `app/release-notes.json` from `latest.yml` after the installed
  version up to the offered one.
- There is no code signature: the downloaded installer is checked by the sha512 in `latest.yml` (`app-update.yml` has no
  `publisherName`, so no signature is checked).
- A `dir` build (`build/win-unpacked`) and a run from the sources do not update themselves; the settings say so. To turn
  the updates off: the variable `FOCUS_NO_UPDATE=1`.

## Going back

An old version cannot be put out "over" a newer one (a client updates only upwards), and a published release does not
change: release a new patch version from the commit you need.

## The installer, the data and the working copies

- The installer with steps (`app/installer/focus.nsh`, included by `nsis.include`): always "only for me", with a page of
  its own, "Branch work copies folder": by default `D:\FocusWork` (without a drive D: `%LOCALAPPDATA%\Focus\work`), the
  choice is written to `HKCU\Software\Focus\WorkDir`. Updates do not show the page and leave the value alone.
- The folder of the working copies: Settings → Projects (for new copies only) → else the installer's choice → else the
  default. Never beside the exe: a build cleans `build/win-unpacked`, the installer and an update clean the program's folder.
- The data is in `%APPDATA%\Focus`.
