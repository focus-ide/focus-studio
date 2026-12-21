// Focus · вид «Карта правок 3D» — точка входа по контракту плагинов.
// render(el, graph, studio) рисует карту в el и возвращает { update, reveal, openDiff, closeDiff, state, destroy } (см. FORMAT.md).
// Реализация — в view-impl.js (классический скрипт);
// подсветка C# — локальная копия Prism в vendor/.
import './vendor/prism-csharp.js';
import './view-impl.js';

// Папка вида: отсюда view-impl.js догружает mesh-pair.js (превью FBX) по первому мешу.
globalThis.FocusChangeMap3D.base = new URL('./', import.meta.url).href;

export function render(el, graph, studio) {
  return globalThis.FocusChangeMap3D.render(el, graph, studio);
}
