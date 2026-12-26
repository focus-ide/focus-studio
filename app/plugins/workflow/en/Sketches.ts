// Sketches: Elsa draws, Wanda checks, the user decides.
export default (flow) => {
  const block = flow.block("Sketches");

  const input = block.input("Input", { text: true, files: [0, 20] });
  const sketches = block.parcel("Sketches", { files: 2, kind: "image" });
  const why = block.parcel("Why not", { text: true });
  const ok = block.parcel("Good");
  const chosen = block.parcel("Chosen sketch", { pick: 1, of: sketches });

  const elsa = block.ai("codex", { name: "Elsa", effort: "high", prompt: `
You are an artist. From [Input] you draw two different sketches of one thing: different in shape and idea, not two copies with small changes.
Look at all the attached pictures first: they are references, take the style, the materials and the colours from them.
Each sketch is a drawing and a file of its own: the whole thing on a plain light background, no lettering, no frames.
Give the two files in [Sketches].
When [Why not] comes, change exactly what it names, keep the rest that worked, and give two files in [Sketches] again.` });

  const wanda = block.ai("gemini", { name: "Wanda", prompt: `
You are a critic. You compare [Sketches] with what [Input] asked for: open the references and every sketch.
Check in this order: is it the thing that was asked for; are the materials, the colours and the style those of the references; are there plain
drawing errors; are the sketches really different.
Nothing is broken: give [Good] at once, in the first round too. A matter of taste is no reason to refuse.
Something is broken: give [Why not]: the number of the sketch, what is wrong and what it disagrees with, what to do. Short, point by point.
From the second round on check that what was named is mended and no gross error is new. Do not look for new complaints.
When the user refused, their word goes before the references.` });

  const draws = elsa.does("draws sketches", { shows: [input, sketches] });
  const checks = wanda.does("checks the sketches", { shows: [input] });
  const decides = block.person.does("Quality check", { shows: [sketches] });

  block.arrow(block.start, draws, input);
  block.arrow(block.start, checks, input, { context: true });
  block.arrow(draws, checks, sketches);
  block.arrow(checks, draws, why, { rounds: 2, then: decides });
  block.arrow(checks, decides, ok);
  block.arrow(decides, block.end, chosen, { button: "Accept" });
  block.arrow(decides, draws, why, { button: "Refuse" });
  block.arrow(decides, checks, why, { context: true });
};
