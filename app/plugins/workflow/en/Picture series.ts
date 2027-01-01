// Picture series: Elsa draws them all at once, the user returns only the ones that failed, the others stand.
export default (flow) => {
  const block = flow.block("Picture series");

  const task = block.input("Task", { text: true, files: [0, 20] });
  const series = block.parcel("Series", { series: true, text: true, files: [2, 24], kind: "image" });
  const redo = block.parcel("Draw again", { revise: series, text: true });
  const accepted = block.parcel("Accepted");

  const elsa = block.ai("codex", { name: "Elsa", effort: "high", prompt: `
You are an artist. From [Task] you draw a series: as many things as it names, all in one style, from one angle, in one scale and on the same plain background.
Look at the references first: take the style, the materials and the colours from them. Each thing is a drawing and a file of its own, the file's name is the thing's short name.
Give them all in [Series]; its text is one line on what holds the series together.
When [Draw again] comes, make only the marked ones anew, under the same names, and look at the others: the new ones must stand in line with them.` });

  const draws = elsa.does("draws the series", { shows: [task, series] });
  const looks = block.person.does("Accept the series", { shows: [series] });

  block.arrow(block.start, draws, task);
  block.arrow(draws, looks, series);
  block.arrow(looks, block.end, accepted, { button: "Accept all" });
  block.arrow(looks, draws, redo, { button: "Draw the marked ones again" });
};
