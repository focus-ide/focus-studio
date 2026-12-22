// The empty screen: no tabs - a picture, a button to open a project and the recent folders.
import { api } from "./boot.js";
import { firstSteps } from "./firstSteps.js";
import { h } from "./helpers.js";
import { t } from "./i18n.js";
import { projectTab } from "./plusMenu.js";
import { openTab, pages } from "./tabs.js";

export async function showEmpty() {
  const box = document.getElementById("empty")!;
  const none = pages.size === 0;
  box.hidden = !none;
  if (!none) return;
  const list = document.getElementById("recent")!;
  list.innerHTML = "";
  const recent = await api.getRecent();
  for (const p of recent) {
    const b = h("button", "", p);
    b.title = t("empty.openFolder", { path: p });
    b.addEventListener("click", () => void openTab({ project: p }));
    list.appendChild(b);
  }
  document.getElementById("recent-title")!.hidden = recent.length === 0;
}

export function wireEmptyScreen() {
  document.getElementById("empty")!.append(firstSteps(api));
  document.getElementById("open-project")!.addEventListener("click", () => void projectTab());
}
