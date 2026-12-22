# Contributing to Focus

Pull requests are welcome: bug fixes, improvements and new ideas alike. For larger changes, please open an issue first so we can agree on the approach before you spend time on it.

## License

Focus is distributed under the [Functional Source License, Version 1.1, ALv2 Future License](LICENSE.md) (FSL-1.1-ALv2).

## Contributor Assignment Agreement (CLA)

Before a pull request can be merged, every contributor to it must sign the [Contributor Assignment Agreement](CLA.md). Please read it carefully: by signing it you **assign the copyright in your contributions to the project owner**, who may then license them under any license, including commercial ones. You keep a broad license back to your own contribution (see Section 2.1(d) of the agreement).

How to sign:

1. Open your pull request. The CLA Assistant bot will post a comment and mark the CLA check as failed until you sign.
2. Post the following text as a comment in the pull request, exactly as written:

   ```
   I have read the CLA Document and I hereby sign the CLA
   ```

3. The bot records your signature (GitHub username, user ID, date and a link to your comment) in `signatures/cla.json` in this repository. You only need to sign once; it covers your later pull requests too.

If the check does not update, comment `recheck`.

### If you do not own all of the code you submit

Only submit work that you wrote yourself and whose copyright you own. If any part of your pull request was written by someone else, or is copied from a third-party project, do not submit it as your Contribution: either leave it out, or clearly mark it in the pull request description as "Not a Contribution", naming its author, its source and its license, so the owner can decide whether it can be included. If you wrote the code as part of your job, make sure your employer has approved the agreement before you sign.

## Tests

In `app/`, with Node.js 22 or newer: `npm run build`, then `npm test` - some seconds, nothing starts but Node itself.
`npm run i18n-check` looks over the interface texts; what the parts of the program are: [docs/architecture.md](docs/architecture.md).

## Review and merging

All pull requests are reviewed by the project owner. A pull request is merged only after the owner's review and approval and a signed CLA from every contributor. The owner may ask for changes or decline a contribution.
