// Long text: a plan, the chapters are written two at a time, each with a check of its own; the user returns single chapters.
export default (flow) => {
  const block = flow.block("Long text");

  const task = block.input("Task", { text: true, files: [0, 30] });
  const plan = block.parcel("Plan", { text: true });
  const replan = block.parcel("Another plan", { text: true });
  const go = block.parcel("Plan agreed");
  const text = block.parcel("Chapter text", { text: true, files: 1, kind: "code" });
  const wrong = block.review("Mistakes", { of: text });
  const fine = block.parcel("All true");

  const lead = block.ai("claude", { name: "Anna", prompt: `
You are an editor. From [Task] you make the plan of the text and give it in [Plan]: one chapter in a line, its title and after a dash what it is about and what does not belong in it. Nothing but these lines in [Plan].
When [Another plan] comes, mend what it names and give [Plan] again.` });
  const writer = block.ai("claude", { name: "Leo", copies: 2, memory: "item", prompt: `
You write one chapter, [Chapter], of the text of [Task]; [Plan] shows what the others will say, do not repeat them. Take facts from the attached material only, do not claim what is not there.
Give [Chapter text]: an .md file with the chapter, in the parcel's text one sentence about it. When [Mistakes] or the user's words come, mend exactly what is named.` });
  const checker = block.ai("gemini", { name: "Eve", copies: 2, memory: "item", prompt: `
You hold [Chapter text] against the material of [Task]: every name, number, date and claim. All is borne out: give [All true]. Not all: give [Mistakes], each a remark of its own: the quote and what is wrong, and where the material shows it.
Say nothing of the style.` });

  const plans = lead.does("makes the plan");
  const agrees = block.person.does("The plan");
  const chapters = block.each("Chapters", { of: plan, item: "Chapter", atOnce: 2 }, (one) => {
    const writes = writer.does("writes the chapter", { shows: [task, plan] });
    const checks = checker.does("checks the facts", { shows: [task] });
    one.arrow(one.start, writes, one.item);
    one.arrow(writes, checks, text);
    one.arrow(checks, writes, wrong, { rounds: 3, then: one.end });
    one.arrow(checks, one.end, fine);
  });
  const joins = block.code.does("joins the chapters", {
    run: (call) => {
      const fs = require("fs"), parts = call.last(chapters.all).parts;
      return { parcel: whole, text: parts.map((p) => p.key).join(", "), files: [{ name: "text.md", text: parts.map((p) => p.files.map((f) => fs.readFileSync(f.path, "utf8")).join("\n")).join("\n\n") }] };
    },
  });
  const whole = block.parcel("Whole text", { text: true, files: 1, kind: "code" });
  const redo = block.parcel("Write again", { revise: chapters.all, text: true });
  const accepted = block.parcel("Accepted");
  const reads = block.person.does("Read and accept", { shows: [chapters.all] });

  block.arrow(block.start, plans, task);
  block.arrow(plans, agrees, plan);
  block.arrow(agrees, plans, replan, { button: "Another plan" });
  block.arrow(agrees, chapters, go, { button: "Write" });
  block.arrow(chapters, joins, chapters.all);
  block.arrow(joins, reads, whole);
  block.arrow(reads, chapters, redo, { button: "Write the marked ones again" });
  block.arrow(reads, block.end, accepted, { button: "Accept" });
};
