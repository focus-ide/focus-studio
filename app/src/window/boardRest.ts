// Boards nobody has looked at for a while go from memory, one at a time, the heaviest first (BoardFrame.rest). Each comes
// back when it is looked at or an AI calls it.
import { pages } from "./tabs.js";

const MINUTE = 60_000, AFTER = 30 * MINUTE, APART = 10 * MINUTE;
let last = 0;

export function startBoardRest() {
  setInterval(() => {
    if (Date.now() - last < APART) return;
    const [board] = [...pages.values()].map((p) => p.board).filter((b) => b.idle() >= AFTER).sort((a, b) => b.weight - a.weight);
    if (!board) return;
    last = Date.now();
    void board.rest();
  }, MINUTE);
}
