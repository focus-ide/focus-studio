// The guide for the person's AI: a line to copy (it leads to the guide on the website, written for AIs), and a link to the
// first steps.
import type { ChatMsg, FocusApi } from "../bridge.js";
import { copyText, h } from "./helpers.js";
import { t } from "./i18n.js";

const STEPS = "https://focusstudio.dev/start";

/** missing: the AI's program is not on the computer, and the line says so. */
export function firstSteps(api: FocusApi, missing?: ChatMsg["help"]): HTMLElement {
  const box = h("div", "first-steps"), row = h("div", "first-row");
  const copy = h("button", "first-copy", t("help.copy")), steps = h("button", "first-link", t("help.steps"));
  copy.title = line(missing);
  copy.addEventListener("click", () => void copyText(line(missing)).then((ok) => {
    if (!ok) return;
    copy.textContent = t("help.copied");
    setTimeout(() => { copy.textContent = t("help.copy"); }, 4000);
  }));
  steps.addEventListener("click", () => void api.openExternal(STEPS));
  row.append(copy, steps);
  box.append(h("div", "first-text", t("help.stuck")), row);
  return box;
}

const line = (missing?: ChatMsg["help"]) =>
  t(missing === "claude" ? "help.lineClaude" : missing === "codex" ? "help.lineCodex" : missing === "gemini" ? "help.lineGemini" : missing === "grok" ? "help.lineGrok" : "help.line");
