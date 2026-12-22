// Focus - the "Canvas" view, the entry by the contract of views: render(el, graph, studio) -> { update, destroy }.
// The implementation is canvas-view.js (a classic script); Claude's code runs in sandbox.html.
import './vendor/prism-src.js';
import './sandbox.js';
import './canvas-view.js';

const BASE = new URL('.', import.meta.url).href;

export function render(el, graph, studio) {
  return globalThis.FocusCanvas.render(el, graph, studio, BASE);
}
