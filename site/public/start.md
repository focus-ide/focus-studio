# Focus: the first steps

For a person who has just downloaded Focus and does not know what to answer or press, and for the AI they ask. If you are the AI: find out which step the person is on, answer in their language, one step at a time. What comes after these steps is in the [full guide](https://focusstudio.dev/guide.md).

## Before the installer

Focus does not bring an AI of its own. It runs AI command-line programs the person already has, under their own subscription. Needed on the computer:

1. Windows 10 or 11.
2. Git: https://git-scm.com/download/win. The answers its installer suggests are fine.
3. At least one of these, installed and signed in:
   - Claude Code. Check: open a terminal, type `claude`, it must start and not ask to sign in.
   - Codex: the Codex app, or `npm i -g @openai/codex`. Check: type `codex`, the same.

One is enough. The other can be added at any time.

## The installer

Download: https://focusstudio.dev/download (`Focus-Setup.exe`, about 160 MB).

- **"Windows protected your PC".** Focus is not signed with a paid certificate yet, so Windows does not know it. "More info", then "Run anyway". The installer is built by GitHub from the public source code: https://github.com/focus-ide/focus-studio/releases
- No administrator rights are needed: Focus installs for the current user only.
- **"Branch work copies folder"**: where Focus keeps the folders of its tabs and its copies of branches. The suggested one is fine. Pick another only if that disk is short of space. It can be changed later in Settings.
- On the same page there is a line to copy for an AI, in case anything is unclear. Then "Install", and "Finish" at the end.

## The first start

Focus opens with one tab and Claude in it: a chat on the right, nothing on the left. That is normal, the left half fills as the work goes on. Under the words in the empty chat is a button, "Copy a line for your AI", for anyone who would rather be led.

1. Claude is not installed, and Codex is? Press **`+`** in the tab bar and choose **GPT**. A second tab opens; the first can be closed.
2. A card may ask **"Do you trust this folder?"**. It is the AI's own safety question about the tab's folder. For a new, empty tab the answer is yes. "Yes, and in all Focus tabs" stops it from coming back in every tab.
3. Write in the box at the bottom of the chat what you want, in your own words and your own language. For example: "make a page with a clock that shows the time in Tokyo and Lima". That is all: the AI works in the tab's own folder and shows the result beside the chat.

To work on an existing project instead: `+`, then **A project or a branch…**, and add its folder.

To bring in a second AI: the small `+` after the AI's name above the chat. They share the chat and the folder.

## If something is wrong

- **"Claude did not start: the Claude Code program is not found on this computer"**, or the same about ChatGPT and Codex. The program is not installed, or was installed after Focus started. Install it, check it in a terminal, close Focus and start it again.
- **The AI does not answer.** It may be waiting for a sign-in. Right click on its name above the chat, "Open the console": what it asks is there.
- **"Git is not installed".** Install Git and restart Focus. The chat works without it; branches and versions do not.
- **The interface is in the wrong language.** The gear in the top corner, General, Language, then Restart.
- Anything else: the section "Typical questions and problems" of the [full guide](https://focusstudio.dev/guide.md), or https://github.com/focus-ide/focus-studio/issues
