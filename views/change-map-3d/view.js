// Focus - the "Change map" view, the entry by the contract of views.
// render(el, graph, studio) draws the map in el and returns { update, reveal, openDiff, closeDiff, state, destroy } (see FORMAT.md).
// The implementation is in view-impl.js; C# highlighting is a local copy of Prism in vendor/.
import './vendor/prism-csharp.js';
import './clouds.js';
import './view-impl.js';

export function render(el, graph, studio) {
  return globalThis.FocusChangeMap3D.render(el, graph, studio);
}
