// Bug fix: Anna mends, a program runs the tests, Vera reads the change, the user decides. Put in your own command for the tests.
export default (flow) => {
  const block = flow.block("Bug fix");

  const bug = block.input("Bug", { text: true, files: [0, 10] });
  const patch = block.parcel("Patch", { text: true, files: [1, 30], kind: "code" });
  const red = block.parcel("Tests fail", { text: true });
  const green = block.parcel("Tests pass", { text: true });
  const remarks = block.parcel("Remarks", { text: true });
  const fine = block.parcel("Looks right", { text: true });
  const more = block.parcel("Not yet", { text: true });
  const accepted = block.parcel("Accepted");

  const anna = block.ai("claude", { name: "Anna", allow: ["npm test"], prompt: `
You mend the bug of [Bug] in the tab's project. Find the cause first, then remove it with the smallest change; edit the files where they are.
Give [Patch]: what the cause was, what you changed and why; the changed files.
When [Tests fail], [Remarks] or [Not yet] come, mend exactly what they name and give [Patch] again.` });

  const vera = block.ai("codex", { name: "Vera", prompt: `
You read [Patch] as the one who will live with this code. Hold it against [Bug]: is it the cause that was found and not a symptom; is nothing beside it broken; is nothing there that need not be.
All is right: give [Looks right] in one line. Something is wrong: give [Remarks] point by point: file, line, what is wrong. A matter of taste is no reason to return it.` });

  const fixes = anna.does("mends", { shows: [bug, patch] });
  const tests = block.code.does("runs the tests", {
    command: ["npm", "test"], in: "project", timeout: 900,
    exit: (call, ran) => (ran.ok ? { parcel: green, text: ran.text.slice(-600) } : { parcel: red, text: ran.timedOut ? "The tests did not end in time." : ran.text }),
  });
  const reviews = vera.does("reads the change", { shows: [bug, patch] });
  const decides = block.person.does("Accept the change", { shows: [patch, green] });

  block.arrow(block.start, fixes, bug);
  block.arrow(fixes, tests, patch);
  block.arrow(tests, fixes, red, { rounds: 4, then: decides });
  block.arrow(tests, reviews, green);
  block.arrow(reviews, fixes, remarks, { rounds: 3, then: decides });
  block.arrow(reviews, decides, fine);
  block.arrow(decides, block.end, accepted, { button: "Accept" });
  block.arrow(decides, fixes, more, { button: "Not yet" });
  block.arrow(decides, reviews, more, { context: true });
};
