// Focus · вид «Холст» — точка входа по контракту плагинов: render(el, graph, studio) → { update, destroy }.
// Реализация — canvas-view.js (классический скрипт); код Claude — в sandbox.html.
import './vendor/prism-src.js';
import './sandbox.js';
import './canvas-view.js';

const BASE = new URL('.', import.meta.url).href;

export function render(el, graph, studio) {
  return globalThis.FocusCanvas.render(el, graph, studio, BASE);
}
