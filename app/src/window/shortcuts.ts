// Window-wide keys: the next and the previous tab.
import { activate, barOrder, current } from "./tabs.js";

// Ctrl+Tab / Ctrl+Shift+Tab and Ctrl+PageDown / Ctrl+PageUp: the next / previous tab in the bar's order, round.
// Caught before the consoles and text fields; Ctrl+arrows stay theirs (a word left / right in the text being typed).
function stepTab(dir: 1 | -1) {
  const order = barOrder();
  if (order.length < 2) return;
  const i = current ? order.indexOf(current) : -1;
  activate(order[(i + dir + order.length) % order.length]);
}

export function wireShortcuts() {
  window.addEventListener("keydown", (e) => {
    if (!e.ctrlKey || e.altKey || e.metaKey) return;
    const dir = e.key === "Tab" ? (e.shiftKey ? -1 : 1)
      : !e.shiftKey && e.key === "PageDown" ? 1 : !e.shiftKey && e.key === "PageUp" ? -1 : 0;
    if (!dir) return;
    e.preventDefault();
    e.stopPropagation();
    stepTab(dir);
  }, true);
}
