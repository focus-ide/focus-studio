// Bug fix: Anna mends, a program runs the tests and sends a failure straight back to her, Vera reads the change, the user decides. Put in your own command for the tests.
export default (flow) => {
  const block = flow.block("Bug fix");

  const bug = block.input("Bug", { text: true, files: [0, 10] });
  const patch = block.parcel("Patch", { text: true, files: [1, 30], kind: "code" });
  const red = block.review("Tests fail", { of: patch });
  const green = block.review("Test report", { of: patch });
  const remarks = block.review("Remarks", { of: patch });
  const fine = block.parcel("Looks right", { text: true });
  const more = block.parcel("Not yet", { text: true });
  const accepted = block.parcel("Accepted");

  const anna = block.ai("claude", { name: "Anna", allow: ["npm test"], prompt: `
You mend the bug of [Bug] in the tab's project. Find the cause first, then remove it with the smallest change; edit the files where they are.
Give [Patch]: what the cause was, what you changed and why; the changed files.
When [Tests fail], [Remarks] or [Not yet] come, mend exactly what they name and give [Patch] again. If a test itself is wrong or out of date, do not bend the code to it: dispute that remark and say why.` });

  const vera = block.ai("codex", { name: "Vera", prompt: `
You read [Patch] as the one who will live with this code. Hold it against [Bug]: is it the cause that was found and not a symptom; is nothing beside it broken; is nothing there that need not be.
All is right: give [Looks right] in one line. Something is wrong: give [Remarks], each thing a remark of its own: what is wrong, in which file and line. A matter of taste is no reason to return it.
If Anna disputes a failing test, look at the test: she is wrong - say so in [Remarks]; she is right - give [Looks right] and tell the user which test fails and why that is right.
[Tests fail] comes to you: Anna is out of attempts and the tests still fail. Find what is in the way and give [Remarks]; [Looks right] will do only when it is the test that is wrong.` });

  const fixes = anna.does("mends", { shows: [bug, patch] });
  const tests = block.code.gate("runs the tests", { command: ["npm", "test"], in: "project", timeout: 900, back: red, on: green });
  const reviews = vera.does("reads the change", { shows: [bug, patch] });
  const decides = block.person.does("Accept the change", { shows: [patch, green, red] });

  block.arrow(block.start, fixes, bug);
  block.arrow(fixes, tests, patch);
  block.arrow(tests, fixes, red, { rounds: 4, then: reviews });
  block.arrow(tests, reviews, green);
  block.arrow(reviews, fixes, remarks, { rounds: 3, then: decides });
  block.arrow(reviews, decides, fine);
  block.arrow(decides, block.end, accepted, { button: "Accept" });
  block.arrow(decides, fixes, more, { button: "Not yet" });
};
