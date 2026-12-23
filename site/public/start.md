# Focus: the first steps

Installing Focus and starting it for the first time. Everything after that is in the [full guide](https://focusstudio.dev/guide.md). If you are an AI helping with this page: find out which step the person is on, answer in their language, one step at a time.

## Before the installer

Focus has no AI of its own. It runs AI command-line programs installed on the computer, under your own subscription. One of these is enough, installed and signed in:

- Claude Code. Check: `claude` in a terminal starts and does not ask to sign in.
- Codex: the Codex app, or `npm i -g @openai/codex`. Check: `codex` in a terminal, the same.
- Gemini: Google's Antigravity CLI. In PowerShell: `irm https://antigravity.google/cli/install.ps1 | iex`. Check: `agy` in a new terminal, the same.

The others can be added at any time.

Git is optional. With [Git](https://git-scm.com/download/win) installed, Focus also has branches and versions.

## The installer

Download: https://focusstudio.dev/download (`Focus-Setup.exe`, about 160 MB, Windows 10 and 11).

- **"Windows protected your PC".** Focus is not signed with a paid certificate yet, so Windows does not know it. "More info", then "Run anyway". The installer is built by GitHub from the public source code: https://github.com/focus-ide/focus-studio/releases
- No administrator rights are needed: Focus installs for the current user only.
- **"Branch work copies folder"**: where Focus keeps the folders of its tabs and its copies of branches. It can be changed later in Settings.
- The same page has the link to this guide for your AI. Then "Install" and "Finish".

## The first start

Focus opens with one tab and Claude in it: the chat on the right, the work on the left, empty at first. The empty chat has a button that copies the link to this guide for your AI.

1. If Claude Code is not installed: press **`+`** in the tab bar and choose **GPT** or **Gemini**. A second tab opens; the first can be closed.
2. A card may ask **"Do you trust this folder?"**. It is the AI's own safety question about the tab's folder. A new tab's folder is empty. "Yes, and in all Focus tabs" stops the question from coming back in every tab.
3. Write the task in the box at the bottom of the chat, in any language. For example: "make a page with a clock that shows the time in Tokyo and Lima". The AI works in the tab's own folder and shows the result beside the chat.

To work on an existing project instead: `+`, then **A project or a branch…**, and add its folder.

To bring in a second AI: the small `+` after the AI's name above the chat. They share the chat and the folder.

## If something is wrong

- **"Claude did not start: the Claude Code program is not found on this computer"**, or the same about ChatGPT and Codex, Gemini and the Antigravity CLI. The program is not installed, or was installed after Focus started. Install it, check it in a terminal, close Focus and start it again.
- **The AI does not answer.** It may be waiting for a sign-in. Right click on its name above the chat, "Open the console": what it asks is there.
- **"Git is not installed".** Install Git and restart Focus. The chat works without it; branches and versions do not.
- **The interface is in the wrong language.** The gear in the top corner, General, Language, then Restart.
- Anything else: the section "Typical questions and problems" of the [full guide](https://focusstudio.dev/guide.md), or https://github.com/focus-ide/focus-studio/issues
