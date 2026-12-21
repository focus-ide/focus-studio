// Focus built-in view "graph": plain Cytoscape drawing of show_graph / find_links / path_between results.
// Contract: render(el, graph, studio) -> { update(graph), destroy() }. Needs global `cytoscape` (index.html).

const kindColor = {
  class: "#4e8cd4", interface: "#57a773", struct: "#3aa6a6", enum: "#a77fd1", record: "#4e8cd4",
  delegate: "#a77fd1", method: "#d4a24e", constructor: "#b8893d", property: "#c9785c",
  field: "#c45c7a", const: "#c45c7a", event: "#c45c7a", file: "#888", module: "#888",
};

const style = [
  {
    selector: "node",
    style: {
      label: "data(label)", color: "#eee", "font-size": 11, "text-valign": "center", "text-halign": "center",
      "background-color": "data(color)", shape: "round-rectangle", width: "label", height: 22, padding: "6px",
    },
  },
  {
    selector: ":parent",
    style: {
      "background-color": "#2f3540", "background-opacity": 0.9, "border-width": 1, "border-color": "data(color)",
      "text-valign": "top", "text-halign": "center", "font-size": 12, color: "#9ab", padding: "12px",
    },
  },
  { selector: "node.focus", style: { "border-width": 2, "border-color": "#ffd24a" } },
  { selector: "node:selected", style: { "border-width": 3, "border-color": "#fff" } },
  {
    selector: "edge",
    style: {
      width: 1.5, "line-color": "#777", "target-arrow-color": "#777", "target-arrow-shape": "triangle",
      "curve-style": "bezier", label: "data(label)", "font-size": 9, color: "#aaa", "text-rotation": "autorotate",
    },
  },
];

export function render(el, graph, studio) {
  const T = studio && typeof studio.t === "function" ? studio.t : (k) => k; // UI strings (app/i18n)
  const box = document.createElement("div");
  box.style.cssText = "position:absolute;inset:0;background:#252526";
  const title = document.createElement("div");
  title.style.cssText = "position:absolute;left:10px;top:6px;color:#bbb;font:13px system-ui;z-index:1;pointer-events:none";
  el.appendChild(box);
  el.appendChild(title);

  const cy = cytoscape({ container: box, wheelSensitivity: 0.3, style });
  cy.on("tap", "node", (e) => studio.select(e.target.id()));

  function draw(g) {
    g = g || { nodes: [], edges: [] };
    title.textContent = g.title || T(g.nodes?.length ? "graph.title" : "graph.none");
    cy.elements().remove();
    const nodes = (g.nodes || []).filter((n) => n && n.id != null);
    const ids = new Set(nodes.map((n) => String(n.id)));
    // `parent` inside this graph -> compound box; its "contains" edge is implied.
    const parentOf = (n) => (n.parent != null && ids.has(String(n.parent)) ? String(n.parent) : undefined);
    const nested = new Set(nodes.filter(parentOf).map((n) => `${parentOf(n)}>${n.id}`));
    cy.add(nodes.map((n) => ({
      group: "nodes",
      data: { id: String(n.id), parent: parentOf(n), label: n.label || String(n.id), color: kindColor[n.kind] || "#666" },
      classes: n.focus ? "focus" : "",
    })));
    cy.add((g.edges || [])
      .filter((e) => e && ids.has(String(e.from)) && ids.has(String(e.to)))
      .filter((e) => !(e.kind === "contains" && nested.has(`${e.from}>${e.to}`)))
      .map((e, i) => ({ group: "edges", data: { id: `e${i}`, source: String(e.from), target: String(e.to), label: e.label || e.kind || "" } })));
    const layout = nested.size === 0 && nodes.length <= 25
      ? { name: "breadthfirst", directed: true, spacingFactor: 1.2, animate: false }
      : { name: "cose", animate: false, nodeRepulsion: 9000, idealEdgeLength: 90, nestingFactor: 0.8 };
    cy.layout(layout).run();
    cy.fit(undefined, 30);
  }

  draw(graph);
  const ro = new ResizeObserver(() => cy.resize());
  ro.observe(el);

  return {
    update: draw,
    select(id) { cy.$("node").unselect(); cy.$id(id).select(); },
    destroy() { ro.disconnect(); cy.destroy(); el.innerHTML = ""; },
  };
}
