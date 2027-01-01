# The website

https://focusstudio.dev, as it is served. Everything here is built, `public/` holds the finished files: the page in nine
languages (`index.html`), the first steps and the guide for people (`start.html`, `guide.html`) and for AIs (`start.md`,
`guide.md`, `llms.txt`), the pictures, and `_redirects`: `/download` and `/updates/...` lead to the latest GitHub release,
`/voice/...` to the voice models Focus downloads.
`worker.js` passes `/report`, the problem reports Focus sends, on to their receiver.

A push to `master` that changes this folder puts it out by itself (`wrangler.jsonc`, a Cloudflare Worker).
`guide.md` is a copy of `app/resources-guide/FOCUS_GUIDE.md`.

A mistake in a text or a translation? Open an issue and name the page, there is no need to edit the built file.
