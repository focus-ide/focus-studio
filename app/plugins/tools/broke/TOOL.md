# broke

Use it after an edit, to learn what the edit itself broke: which tests passed before and fail now, as opposed to tests that
failed already or change from run to run. It can also run one command on the same data in the old and the new version and
cut the data down to a short example where their outputs part. Do not use it to learn whether the tests pass at all: run them.

**What to give.** `project=` the project folder (it must be in git), `set.test` the command that runs the tests, as typed in a
terminal there. `{node}` in a command is the Node that runs Focus's tools, for projects that need no installed Node.
- `set.base`: what to compare with. Empty: the last commit when there are changes not committed, else the commit before it.
- `set.prepare`: install or build, run once in each copy before the tests. Without it a project with dependencies will not run.
- `set.share`: folders too large to copy (`node_modules`, `.venv`). Both copies use the project's own folder and may write to it.
- `set.junit`: where the test command writes a JUnit XML report. Without it the tool reads what the command prints: TAP
  (node --test, tape, prove), pytest -v or -rA, go test -v, cargo test, dotnet test (normal verbosity), jest and vitest verbose.
- For the same data: `set.command` with `{data}` where the files go, `data=` files, `set.outputs` files it writes,
  `set.ignore` patterns of output that may differ (times, ids). The paths of the copies are taken out by themselves.
  Output and `set.outputs` are compared as text: line ends and spaces at the ends of lines do not count. Each run gets a
  fresh copy of the data, so a program that writes into its input does not change what the next run reads.

**How it works.** Both versions are git clones in a temporary folder; the new one gets the changes not committed. The working
folder is not written to (shared folders aside). The tests run in the old copy, then in the new one. Where they disagree,
both run `set.again` more times in turns. A test is *broken* only when it passed in every old run and failed in every new one;
one that flips inside a version is *flaky*, one failing in both is a fact, not a finding.

**Reading the answer.** `broken` and `run` (the command fails, hangs or stops loading, with no test to say why) are what the
edit did: mend them. `failing`, `gone`, `flaky` are to look at; preset `strict` makes them faults. On `differs` the first
parting line is shown, and `example-<file>` holds the data cut down by delta debugging within `set.shrink` seconds.

**Cost.** Two clones and at least two runs of the tests; four more when results differ (`again: 2`). For a long suite set
`again: 0` or `1`. Every command has `set.seconds`; the whole tool has an hour.

**What it does not see.** Files git ignores are in neither copy (a local `.env`, built files): give them by `set.prepare`.
Submodules, sparse checkout and Git LFS contents are not copied; the answer says so. Tests are matched by name: a renamed test
is one gone and one new. Flaky tests are only looked for where the versions disagree. Stderr is not compared on `differs`.
