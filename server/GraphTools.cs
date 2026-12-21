using System.ComponentModel;
using System.Text.Json;
using System.Text.Json.Nodes;
using ModelContextProtocol.Server;

namespace Focus.Server;

[McpServerToolType]
public sealed class GraphTools(UiHub hub, TabContext ctx)
{
    [McpServerTool(Name = "show_graph"), Description(
        "Show a diagram (nodes and edges) in the tab's map panel (it opens by itself). " +
        "Use it to explain structure: classes, calls, data flow, module links. Replaces the previous diagram. " +
        "Node: { id (unique), label, kind (class, method, field, file, module...), file, line } plus any extra fields. " +
        "Edge: { from, to, kind (calls, inherits, uses, reads, writes...), label } plus any extra fields. " +
        "Everything is passed to the view as is.")]
    public async Task<string> ShowGraph(
        [Description("Nodes: objects with at least id; label, kind, file, line recommended; extra fields allowed.")]
        JsonElement[] nodes,
        [Description("Edges: objects with from and to (node ids); kind, label recommended; extra fields allowed.")]
        JsonElement[] edges,
        [Description("Optional diagram title.")]
        string? title = null,
        [Description("Optional extra top-level fields for the view (any JSON object).")]
        JsonElement? meta = null)
    {
        var graph = new JsonObject();
        if (meta is { ValueKind: JsonValueKind.Object } m)
            foreach (var p in m.EnumerateObject())
                graph[p.Name] = JsonNode.Parse(p.Value.GetRawText());
        if (title != null) graph["title"] = title;
        graph["nodes"] = new JsonArray(nodes.Select(n => JsonNode.Parse(n.GetRawText())).ToArray());
        graph["edges"] = new JsonArray(edges.Select(e => JsonNode.Parse(e.GetRawText())).ToArray());

        // Soft check only: nothing is dropped.
        var ids = nodes.Select(n => n.ValueKind == JsonValueKind.Object && n.TryGetProperty("id", out var v) ? v.ToString() : null)
                       .Where(s => s != null).ToHashSet();
        int unknown = edges.Count(e => e.ValueKind != JsonValueKind.Object
            || !e.TryGetProperty("from", out var f) || !ids.Contains(f.ToString())
            || !e.TryGetProperty("to", out var t) || !ids.Contains(t.ToString()));

        int sent = await hub.ShowGraphAsync(ctx.Tab, graph);
        var note = sent == 0 ? " Warning: the panel is not connected yet; it will get the diagram on connect." : "";
        var warn = unknown > 0 ? $" Note: {unknown} edges reference unknown node ids." : "";
        return $"Shown {nodes.Length} nodes, {edges.Length} edges.{warn}{note}";
    }

    [McpServerTool(Name = "get_selection", ReadOnly = true), Description(
        "Return the nodes the user has currently selected (clicked) in the Focus panel, with all their fields. " +
        "Call it when the user says 'this', 'selected', 'here' about the diagram.")]
    public string GetSelection()
    {
        var (nodes, at) = hub.CurrentSelection(ctx.Tab);
        if (nodes.Count == 0)
            return "Nothing is selected in the panel.";
        return new JsonObject { ["selected"] = nodes, ["at"] = at.ToString("O") }.ToJsonString();
    }
}
