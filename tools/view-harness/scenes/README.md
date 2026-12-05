# Scenes for view shots

`scene=<name>` in the harness query runs `<name>.js` here after render (and after `update=1`):

```js
export async function run({ el, view, graph, studio, q, act }) {
  act.click('.my-row:nth-child(3)');   // a selector inside the mount, an element or {x, y}
  await act.wait(300);
  act.hover({ x: 400, y: 300 });
}
```

Name scenes `<view>-<what>.js` (e.g. `columns-risk.js`). Extra parameters come through `q` (the page query).
This folder is never shipped: debug code for shots lives here, not in `views/`.
