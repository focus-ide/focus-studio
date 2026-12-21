using System.ComponentModel;
using System.Text.Json;
using System.Text.Json.Nodes;
using ModelContextProtocol.Server;

namespace Focus.Server;

[McpServerToolType]
public sealed class CodeTools(CodeIndex index, UiHub hub, TabContext ctx, ChangeMaps maps, ServerOptions opts)
{
    private const int MaxMatches = 5;

    [McpServerTool(Name = "find_links", ReadOnly = true), Description(
        "C# code map (Roslyn) of the open project: links around a symbol for N steps - who calls/reads/writes it, " +
        "what it calls/reads/writes, inheritance, overrides, field types. For a class, its members are included. " +
        "Symbol: 'Type', 'Type.Member', 'Namespace.Type.Member' or a simple member name. " +
        "Code under #if blocks inactive in the project configuration is not compiled, so not indexed: its name matches " +
        "come separately as 'possibleInInactiveCode'. " +
        "Returns nodes/edges JSON; by default also draws it in the Focus panel.")]
    public async Task<string> FindLinks(
        [Description("Symbol name: 'Type', 'Type.Member', 'Namespace.Type.Member' or a simple member name.")] string symbol,
        [Description("Steps to follow (1-4).")] int depth = 1,
        [Description("'out' (what it uses), 'in' (who uses it) or 'both'.")] string direction = "both",
        [Description("Draw the result in the Focus panel.")] bool show = true,
        [Description("Node limit.")] int maxNodes = 120)
    {
        var (g, wait) = await index.TryGetAsync();
        if (g == null) return wait!;
        var matches = Resolve(g, symbol);
        if (matches.Count == 0) return await NotFoundAsync(g, symbol);

        depth = Math.Clamp(depth, 1, 4);
        bool goOut = direction is "out" or "both", goIn = direction is "in" or "both";

        var nodes = new HashSet<string>();
        var edges = new HashSet<CodeEdge>();
        var level = new Dictionary<string, int>();
        var queue = new Queue<string>();
        bool truncated = false;

        void Seed(string id) { if (nodes.Add(id)) { level[id] = 0; queue.Enqueue(id); } }
        foreach (var m in matches.Take(MaxMatches))
        {
            Seed(m);
            if (g.Members.TryGetValue(m, out var ms))
                foreach (var x in ms) { Seed(x); edges.Add(new CodeEdge(m, x, "contains")); }
        }

        while (queue.Count > 0)
        {
            var cur = queue.Dequeue();
            if (level[cur] >= depth) continue;
            var next = new List<(CodeEdge e, string other)>();
            if (goOut && g.Out.TryGetValue(cur, out var outs)) next.AddRange(outs.Where(e => e.Kind != "contains").Select(e => (e, e.To)));
            if (goIn && g.In.TryGetValue(cur, out var ins)) next.AddRange(ins.Where(e => e.Kind != "contains").Select(e => (e, e.From)));
            foreach (var (e, other) in next)
            {
                if (!nodes.Contains(other))
                {
                    if (nodes.Count >= maxNodes) { truncated = true; continue; }
                    nodes.Add(other);
                    level[other] = level[cur] + 1;
                    queue.Enqueue(other);
                }
                edges.Add(e);
            }
        }

        AddContainers(g, nodes, edges);
        var focus = matches.Take(MaxMatches).ToHashSet();
        var graph = ToJson(g, nodes, edges, focus, $"Links: {symbol}");
        graph["source"] = g.Source;
        AddLinksNote(g, graph);
        graph["matched"] = new JsonArray(matches.Take(MaxMatches).Select(m => (JsonNode)m).ToArray());
        if (matches.Count > MaxMatches) graph["moreMatches"] = matches.Count - MaxMatches;
        if (truncated) graph["truncated"] = true;
        if (goIn) await InactiveCode.AddToAsync(graph, index, opts.Project, symbol);
        AddReviewNote(graph, symbol, notFound: false);

        if (show) await hub.ShowGraphAsync(ctx.Tab, (JsonObject)graph.DeepClone());
        return graph.ToJsonString();
    }

    [McpServerTool(Name = "path_between", ReadOnly = true), Description(
        "C# code map (Roslyn): shortest chain of links between two symbols, passing through classes " +
        "(calls, field/property reads and writes, inheritance, field types, class membership). " +
        "Tries the direction of use first (from -> to), then any direction. " +
        "Returns the path steps and nodes/edges JSON; by default also draws it in the Focus panel.")]
    public async Task<string> PathBetween(
        [Description("Start symbol ('Type' or 'Type.Member').")] string from,
        [Description("Target symbol ('Type' or 'Type.Member').")] string to,
        [Description("Maximum steps.")] int maxSteps = 12,
        [Description("Draw the result in the Focus panel.")] bool show = true)
    {
        var (g, wait) = await index.TryGetAsync();
        if (g == null) return wait!;
        var a = Resolve(g, from);
        if (a.Count == 0) return await NotFoundAsync(g, from);
        var b = Resolve(g, to);
        if (b.Count == 0) return await NotFoundAsync(g, to);

        string mode = "directed";
        var path = Bfs(g, a, b.ToHashSet(), maxSteps, directed: true);
        if (path == null) { mode = "undirected"; path = Bfs(g, a, b.ToHashSet(), maxSteps, directed: false); }
        if (path == null)
        {
            var none = JsonSerializer.SerializeToNode(new { found = false, from = a, to = b, maxSteps, source = g.Source, links = LinksNote(g) }, UiHub.Json)!.AsObject();
            AddReviewNote(none, null, notFound: false);
            return none.ToJsonString();
        }

        var nodes = new HashSet<string>(path.SelectMany(s => new[] { s.Edge.From, s.Edge.To }));
        var edges = path.Select(s => s.Edge).ToHashSet();
        var focus = new HashSet<string> { path[0].Start, path[^1].End };
        AddContainers(g, nodes, edges);

        var graph = ToJson(g, nodes, edges, focus, $"Path: {from} -> {to}");
        graph["found"] = true;
        graph["mode"] = mode;
        graph["source"] = g.Source;
        AddLinksNote(g, graph);
        // Steps in walk order; each edge is written in its real direction, "against" marks walking it backwards.
        graph["steps"] = new JsonArray(path.Select(s => (JsonNode)new JsonObject
        {
            ["from"] = g.Symbols[s.Edge.From].Label,
            ["kind"] = s.Edge.Kind,
            ["to"] = g.Symbols[s.Edge.To].Label,
            ["against"] = s.Reversed ? true : null,
        }).ToArray());
        AddReviewNote(graph, null, notFound: false);
        graph["classes"] = new JsonArray(path.SelectMany(s => new[] { s.Start, s.End })
            .Select(id => TypeOf(g, id)).Where(t => t != null).Distinct()
            .Select(t => (JsonNode)g.Symbols[t!].Label).ToArray());

        if (show) await hub.ShowGraphAsync(ctx.Tab, (JsonObject)graph.DeepClone());
        return graph.ToJsonString();
    }

    // ---------- helpers ----------

    /// <summary>First start without cache: links are indexed in background; say how much is ready.</summary>
    private static string? LinksNote(CodeGraph g) => g.LinksPercent >= 100 ? null
        : $"links (calls, reads, writes, creations) are still being indexed: {g.LinksPercent}% done; this answer uses the ready part, ask again later for the full picture";

    private static void AddLinksNote(CodeGraph g, JsonObject graph)
    {
        if (LinksNote(g) is { } note) { graph["linksPercent"] = g.LinksPercent; graph["links"] = note; }
    }

    private sealed record Step(CodeEdge Edge, string Start, string End, bool Reversed);

    private static List<Step>? Bfs(CodeGraph g, List<string> starts, HashSet<string> targets, int maxSteps, bool directed)
    {
        var prev = new Dictionary<string, Step?>();
        var depth = new Dictionary<string, int>();
        var q = new Queue<string>();
        foreach (var s in starts) { prev[s] = null; depth[s] = 0; q.Enqueue(s); }

        while (q.Count > 0)
        {
            var cur = q.Dequeue();
            if (targets.Contains(cur))
            {
                var path = new List<Step>();
                for (var st = prev[cur]; st != null; st = prev[st.Start]) path.Add(st);
                path.Reverse();
                return path.Count > 0 ? path : null;
            }
            if (depth[cur] >= maxSteps) continue;

            IEnumerable<Step> next = Enumerable.Empty<Step>();
            if (g.Out.TryGetValue(cur, out var outs))
                next = next.Concat(outs.Select(e => new Step(e, cur, e.To, false)));
            if (g.In.TryGetValue(cur, out var ins))
                // Membership is walkable both ways (member -> its class); other edges only when undirected.
                next = next.Concat(ins.Where(e => !directed || e.Kind == "contains").Select(e => new Step(e, cur, e.From, true)));

            foreach (var st in next)
            {
                if (prev.ContainsKey(st.End)) continue;
                prev[st.End] = st;
                depth[st.End] = depth[cur] + 1;
                q.Enqueue(st.End);
            }
        }
        return null;
    }

    private static string? TypeOf(CodeGraph g, string id)
    {
        var s = g.Symbols[id];
        return s.Container ?? (s.Kind is "class" or "struct" or "interface" or "record" or "enum" or "delegate" ? id : null);
    }

    /// <summary>Add owning classes of member nodes, so the view can group them.</summary>
    private static void AddContainers(CodeGraph g, HashSet<string> nodes, HashSet<CodeEdge> edges)
    {
        foreach (var id in nodes.ToList())
        {
            var c = g.Symbols[id].Container;
            if (c == null) continue;
            nodes.Add(c);
            edges.Add(new CodeEdge(c, id, "contains"));
        }
    }

    private static JsonObject ToJson(CodeGraph g, HashSet<string> nodes, HashSet<CodeEdge> edges, HashSet<string> focus, string title)
    {
        var jn = new JsonArray();
        foreach (var id in nodes)
        {
            var s = g.Symbols[id];
            var o = new JsonObject
            {
                ["id"] = s.Id, ["label"] = s.Label, ["kind"] = s.Kind, ["file"] = s.File, ["line"] = s.Line,
                ["parent"] = s.Container, ["fullName"] = s.FullName,
            };
            if (focus.Contains(id)) o["focus"] = true;
            jn.Add(o);
        }
        var je = new JsonArray();
        foreach (var e in edges)
            je.Add(new JsonObject { ["from"] = e.From, ["to"] = e.To, ["kind"] = e.Kind });
        return new JsonObject { ["title"] = title, ["nodes"] = jn, ["edges"] = je };
    }

    /// <summary>Review tab: the index reads the working folder, not the reviewed branch - say so in the answer.</summary>
    private void AddReviewNote(JsonObject answer, string? name, bool notFound)
    {
        if (maps.Find(ctx.Tab)?.LookupNote(name, notFound) is { } note) answer["review"] = note;
    }

    private async Task<string> NotFoundAsync(CodeGraph g, string q)
    {
        var tail = q.Split('.').Last();
        var similar = g.Symbols.Values
            .Where(s => s.Label.Contains(tail, StringComparison.OrdinalIgnoreCase))
            .Take(15).Select(s => s.Label).ToList();
        var answer = JsonSerializer.SerializeToNode(new
        {
            found = false, query = q, source = g.Source, symbols = g.Symbols.Count, similar,
            warnings = g.Warnings.Take(5),
        }, UiHub.Json)!.AsObject();
        // A symbol declared only under an inactive #if is not in the index: its text there is the answer.
        await InactiveCode.AddToAsync(answer, index, opts.Project, q);
        AddReviewNote(answer, q.Split('.').Last(), notFound: true);
        return answer.ToJsonString(UiHub.Json);
    }

    /// <summary>Match by id, full name, 'Type.Member', simple name; then case-insensitive.</summary>
    private static List<string> Resolve(CodeGraph g, string query)
    {
        var q = query.Trim().TrimEnd(')').TrimEnd('(');
        if (g.Symbols.ContainsKey(q)) return new() { q };

        static string NoParams(string s) { var i = s.IndexOf('('); return i < 0 ? s : s[..i]; }
        foreach (var cmp in new[] { StringComparison.Ordinal, StringComparison.OrdinalIgnoreCase })
        {
            var exact = g.Symbols.Values.Where(s =>
                    string.Equals(NoParams(s.FullName), q, cmp) || string.Equals(NoParams(s.Label), q, cmp))
                .Select(s => s.Id).ToList();
            if (exact.Count > 0) return Rank(g, exact);

            var suffix = g.Symbols.Values.Where(s =>
                    NoParams(s.FullName).EndsWith("." + q, cmp) || string.Equals(NoParams(s.Label).Split('.').Last(), q, cmp))
                .Select(s => s.Id).ToList();
            if (suffix.Count > 0) return Rank(g, suffix);
        }
        return new();
    }

    // Types first, then members; stable by name.
    private static List<string> Rank(CodeGraph g, List<string> ids) =>
        ids.OrderBy(id => g.Symbols[id].Container == null ? 0 : 1).ThenBy(id => id, StringComparer.Ordinal).ToList();
}
