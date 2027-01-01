# speed

Use it to learn whether an edit made something faster or slower, and whether that can be told at all on this machine. It
answers with a range ("slower by 12%, from 9 to 15%", "no difference seen, within ±5%", "cannot be told"), never one number.
Do not use it for a single timing of one version: there is nothing to compare with.

**What to give.** `project=` the project folder (in git) and `set.command`, the command to time, as typed in a terminal there.
`{node}` is the Node of Focus, `{data}` the `data=` files (each run gets a fresh copy of them, made before the clock starts).
- `set.base`: what to compare with. Empty: the last commit when there are changes not committed, else the commit before it.
- `set.metric`: a regular expression for a number the command prints about itself (`took (\d+) ms`), with `set.unit`. Better
  than the command's own time whenever the work is short: the start of a process is noise. `set.better: "more"` for numbers
  where more is better (frames or items a second).
- `set.prepare` (install, build) runs once in each copy, not timed. `set.share` lends both copies a large folder of the project.

**How it works.** Both versions are git clones in a temporary folder. `warmup` runs of each are thrown away; then `runs`
pairs, in turns (old-new, new-old, ...), so that a machine that warms up or slows down weighs on both alike. Each pair gives
one ratio; the answer is a sign-test interval for their median at `set.confidence`. Its ends decide: above `slower.least` is
slower, below minus it is faster, inside ±least is no difference, anything else cannot be told. The whole of warm-up and timing
fits in `set.seconds`; a pair cut short by it is dropped. Fewer than 6 pairs give no range at 95%.

**Reading the answer.** `slower` is to mend or to accept knowingly. `unclear`: more runs (preset `careful`), a longer piece
of work, or a quieter machine. `drift`: the machine changed speed between the first and the second half (heat, power saving,
another program); the comparison still holds as the runs alternate, but numbers from another day will differ. `busy`: other
programs used the machine in the pauses (`set.pause`) after the runs.

**What it does not see.** Memory, and the cost of a first run (warm-up hides it: set `warmup: 0` and look at the times).
How busy the machine is during a run itself, only in the pauses. Ignored files of git are in neither copy.
