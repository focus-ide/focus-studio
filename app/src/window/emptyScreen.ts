// The start screen, shown while no tab is open: a picture, the AIs a new tab can start with, the guide for the person's AI.
import { api } from "./boot.js";
import { firstSteps } from "./firstSteps.js";
import { h } from "./helpers.js";
import { itemButton, type MenuItem } from "./members.js";
import { startChoices } from "./pickAi.js";
import { newTabItems } from "./plusMenu.js";
import { allSubs } from "./subs.js";
import { pages } from "./tabs.js";

let drawn = "";      // the choices as they are on the screen
let opening = false; // a tab is on its way: a second click opens no other

export async function showEmpty() {
  const box = document.getElementById("empty")!;
  if (!pages.size) {
    const c = await startChoices(api), key = JSON.stringify([c, allSubs()]);
    if (key !== drawn) {
      drawn = key;
      const { teams, ais } = newTabItems(c);
      document.getElementById("start-ais")!.replaceChildren(...[teams, ais].filter((x) => x.length).map(buttons));
    }
  }
  box.hidden = pages.size > 0; // as it is after the wait
}

/** The same rows as in the "+" menu, as buttons side by side. */
function buttons(items: MenuItem[]): HTMLElement {
  const row = h("div", "start-row");
  row.append(...items.map((it) => {
    const b = itemButton(it);
    b.addEventListener("click", () => {
      if (opening) return;
      opening = true;
      void Promise.resolve(it.run?.()).finally(() => { opening = false; });
    });
    return b;
  }));
  return row;
}

export function wireEmptyScreen() {
  const box = document.getElementById("empty")!;
  box.append(firstSteps(api));
  // back from the browser or a console: a program may have been installed meanwhile
  window.addEventListener("focus", () => { if (!box.hidden) void showEmpty(); });
}
