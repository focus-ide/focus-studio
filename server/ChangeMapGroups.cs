using System.Text.Json.Nodes;

namespace Focus.Server;

/// <summary>A bubble on the map's back plane, drawn by Claude: a GameObject, prefab, scene, area or namespace the cards belong to.</summary>
public sealed class MapGroupData
{
    public string Id { get; set; } = "";
    public string Title { get; set; } = "";
    public string Kind { get; set; } = "area";          // gameobject | prefab | scene | area | namespace
    public List<string> Members { get; set; } = new();  // file, file#Member or a card id; resolved on every build
    public string? Parent { get; set; }                 // id of the outer group
    public string? Note { get; set; }
}

/// <summary>Layers of the change map: groups Claude puts behind the cards (map_group / map_ungroup / map_groups).</summary>
public sealed partial class ChangeMap
{
    public static readonly string[] GroupKinds = { "gameobject", "prefab", "scene", "area", "namespace" };

    private readonly List<MapGroupData> _groups = new();

    private static string GroupId(string kind, string title) => $"g:{kind}:{title.Trim()}";
    private static bool IsAreaKind(string kind) => kind is "area" or "namespace";

    public string Group(string title, string kind, string[] members, string? parent, string? note)
    {
        title = (title ?? "").Trim();
        kind = (kind ?? "").Trim().ToLowerInvariant();
        if (title.Length == 0) return "Give the group a title.";
        if (!GroupKinds.Contains(kind)) return $"Unknown kind '{kind}'. Use one of: {string.Join(", ", GroupKinds)}.";
        var specs = (members ?? Array.Empty<string>()).Where(m => !string.IsNullOrWhiteSpace(m)).Select(NormalizeMember).Distinct().ToList();
        var id = GroupId(kind, title);
        string report;
        lock (_lock)
        {
            var outer = string.IsNullOrWhiteSpace(parent) ? null : FindGroupLocked(parent);
            if (!string.IsNullOrWhiteSpace(parent) && outer == null)
                return $"No group '{parent}'. Call map_groups to see the ids.";
            var parentId = outer?.Id;
            if (parentId == id) return "A group cannot be its own parent.";
            // the only nesting: an area (or namespace) around a GameObject / prefab / scene
            if (outer != null && !IsAreaKind(outer.Kind))
                return $"'{outer.Title}' is a {outer.Kind}; only an area or namespace can hold another group.";
            if (outer != null && IsAreaKind(kind))
                return $"An {kind} cannot be inside another group; only a gameobject, prefab or scene goes inside an area.";            // no cycles: the parent must not be inside this group
            for (var p = parentId; p != null; p = _groups.FirstOrDefault(x => x.Id == p)?.Parent)
                if (p == id) return $"'{parent}' is inside this group already; it cannot be its parent.";

            var g = _groups.FirstOrDefault(x => x.Id == id);
            if (g == null) _groups.Add(g = new MapGroupData { Id = id, Title = title, Kind = kind });
            g.Members = specs;
            g.Parent = parentId;
            g.Note = string.IsNullOrWhiteSpace(note) ? null : note.Trim();

            var cards = AllCardsLocked();
            var (_, dropped) = ResolveGroupsLocked(cards);
            var mine = specs.ToDictionary(s => s, s => cards.Where(c => MemberMatches(s, c)).Select(c => c.Id).ToList());
            int n = mine.Values.SelectMany(x => x).Distinct().Count(x => !dropped.Contains((id, x)));
            var missing = mine.Where(kv => kv.Value.Count == 0).Select(kv => kv.Key).ToList();
            var lost = dropped.Where(d => d.group == id).Select(d => cards.First(c => c.Id == d.card).Label).Distinct().ToList();
            report = $"Group {id}: {n} card(s) on the map now. Members: {MemberCounts(mine)}.";
            if (missing.Count > 0) report += $" Not on the map yet (they join when they appear): {string.Join(", ", missing)}.";
            if (lost.Count > 0)
                report += $" Left out, already in another group that is not nested with this one: {string.Join(", ", lost)}." +
                          " A card may be in two groups only if one is inside the other (pass parent).";
        }
        _ = PushAsync();
        return report;
    }

    public string Ungroup(string idOrTitle)
    {
        lock (_lock)
        {
            var g = FindGroupLocked(idOrTitle);
            if (g == null) return $"No group '{idOrTitle}'. Call map_groups to see the ids.";
            _groups.Remove(g);
            foreach (var x in _groups.Where(x => x.Parent == g.Id)) x.Parent = g.Parent; // inner groups move one level up
        }
        _ = PushAsync();
        return $"Group {idOrTitle} removed; its cards stay on the map.";
    }

    public string Groups()
    {
        lock (_lock)
        {
            if (_groups.Count == 0) return "No groups on the map.";
            var cards = AllCardsLocked();
            var (members, _) = ResolveGroupsLocked(cards);
            return string.Join("\n", _groups.Select(g =>
                $"{g.Id} | {g.Kind} | '{g.Title}'" + (g.Parent != null ? $" | inside {g.Parent}" : "") +
                $" | {members[g.Id].Count} card(s) | members: {string.Join(", ", g.Members)}" + (g.Note != null ? $" | note: {g.Note}" : "")));
        }
    }

    // ---------- resolve and build ----------

    private MapGroupData? FindGroupLocked(string idOrTitle)
    {
        var s = idOrTitle.Trim();
        return _groups.FirstOrDefault(g => g.Id == s)
               ?? _groups.FirstOrDefault(g => string.Equals(g.Id, s, StringComparison.OrdinalIgnoreCase))
               ?? _groups.FirstOrDefault(g => string.Equals(g.Title, s, StringComparison.OrdinalIgnoreCase));
    }

    private List<Change> AllCardsLocked() =>
        _order.SelectMany(rel => _byFile.TryGetValue(rel, out var l) ? l : new List<Change>()).Concat(_extra).ToList();

    /// <summary>Member specs as given: absolute paths become project-relative, '\' becomes '/'.</summary>
    private string NormalizeMember(string spec)
    {
        spec = spec.Trim();
        var hash = spec.IndexOf('#');
        var file = hash < 0 ? spec : spec[..hash];
        var rest = hash < 0 ? "" : spec[hash..];
        if (file.Length > 0 && Path.IsPathRooted(file) && Rel(file) is { } rel) file = rel;
        file = file.Replace('\\', '/');
        if (file.StartsWith("./")) file = file[2..];
        return file + rest;
    }

    private static string StripCall(string s) => s.EndsWith("()") ? s[..^2] : s;

    /// <summary>Does a member spec (card id, file, file tail, or file#Member) name this card?</summary>
    private static bool MemberMatches(string spec, Change c)
    {
        if (string.Equals(spec, c.Id, StringComparison.Ordinal)) return true;
        var hash = spec.IndexOf('#');
        var file = hash < 0 ? spec : spec[..hash];
        var member = hash < 0 ? null : spec[(hash + 1)..].Trim();
        if (file.Length > 0)
        {
            var same = string.Equals(c.File, file, StringComparison.OrdinalIgnoreCase)
                       || c.File.EndsWith("/" + file, StringComparison.OrdinalIgnoreCase)
                       || InFolderOrGlob(file, c.File);
            if (!same) return false;
        }
        else if (string.IsNullOrEmpty(member)) return false;
        if (string.IsNullOrEmpty(member)) return true;
        // "Method", "Class.Method", "Method()": compare with the card label Class.Method()
        var m = StripCall(member);
        var label = StripCall(c.Label);
        return string.Equals(label, m, StringComparison.OrdinalIgnoreCase)
               || label.EndsWith("." + m, StringComparison.OrdinalIgnoreCase)
               || string.Equals(c.ClassLabel, m, StringComparison.OrdinalIgnoreCase);
    }

    private static readonly System.Collections.Concurrent.ConcurrentDictionary<string, System.Text.RegularExpressions.Regex> GlobCache = new();

    /// <summary>A folder ('Assets/Data', 'Data/' — everything under it, also as a path tail) or a glob ('*', '**', '?':
    /// 'Assets/**/*.asset', '*.prefab'; a glob may also name a folder) that holds this file.</summary>
    private static bool InFolderOrGlob(string spec, string file)
    {
        if (spec.IndexOfAny(new[] { '*', '?' }) < 0)
        {
            var dir = spec.TrimEnd('/');
            if (dir.Length == 0) return false;
            return file.StartsWith(dir + "/", StringComparison.OrdinalIgnoreCase)
                   || file.Contains("/" + dir + "/", StringComparison.OrdinalIgnoreCase);
        }
        var rx = GlobCache.GetOrAdd(spec, s =>
        {
            var p = s.TrimEnd('/');
            var sb = new System.Text.StringBuilder(p.StartsWith('/') ? "^" : "^(?:.*/)?");
            p = p.TrimStart('/');
            for (int i = 0; i < p.Length; i++)
            {
                var ch = p[i];
                if (ch == '*' && i + 1 < p.Length && p[i + 1] == '*')
                {
                    var slash = i + 2 < p.Length && p[i + 2] == '/';
                    sb.Append(slash ? "(?:.*/)?" : ".*");
                    i += slash ? 2 : 1;
                }
                else if (ch == '*') sb.Append("[^/]*");
                else if (ch == '?') sb.Append("[^/]");
                else sb.Append(System.Text.RegularExpressions.Regex.Escape(ch.ToString()));
            }
            sb.Append("(?:/.*)?$"); // a glob of a folder takes everything under it
            return new System.Text.RegularExpressions.Regex(sb.ToString(),
                System.Text.RegularExpressions.RegexOptions.IgnoreCase | System.Text.RegularExpressions.RegexOptions.CultureInvariant);
        });
        return rx.IsMatch(file);
    }

    /// <summary>"spec -> N card(s)" per member, "matched none" for the empty ones (map_group / map_chapter answers).</summary>
    private static string MemberCounts(Dictionary<string, List<string>> mine) =>
        string.Join("; ", mine.Select(kv => kv.Value.Count == 0 ? $"{kv.Key} -> matched none" : $"{kv.Key} -> {kv.Value.Count} card(s)"));

    private bool IsInside(string inner, string outer)
    {
        for (var p = _groups.FirstOrDefault(x => x.Id == inner)?.Parent; p != null; p = _groups.FirstOrDefault(x => x.Id == p)?.Parent)
            if (p == outer) return true;
        return false;
    }

    /// <summary>
    /// Group id -> card ids. A card stays in several groups only along one chain of nesting (area ⊃ GameObject);
    /// in an unrelated later group it is left out (reported as dropped).
    /// </summary>
    private (Dictionary<string, List<string>> members, HashSet<(string group, string card)> dropped) ResolveGroupsLocked(List<Change> cards)
    {
        var members = _groups.ToDictionary(g => g.Id, _ => new List<string>());
        var dropped = new HashSet<(string, string)>();
        var taken = new Dictionary<string, List<string>>(); // card -> groups it is in
        foreach (var g in _groups)
            foreach (var c in cards.Where(c => g.Members.Any(s => MemberMatches(s, c))))
            {
                if (!taken.TryGetValue(c.Id, out var gs)) taken[c.Id] = gs = new List<string>();
                if (gs.Contains(g.Id)) continue;
                if (gs.Any(o => !IsInside(o, g.Id) && !IsInside(g.Id, o))) { dropped.Add((g.Id, c.Id)); continue; }
                gs.Add(g.Id);
                members[g.Id].Add(c.Id);
            }
        return (members, dropped);
    }

    /// <summary>Group nodes of the graph (kind "group"), see FORMAT.md.</summary>
    private IEnumerable<JsonObject> GroupNodesLocked(List<Change> cards)
    {
        if (_groups.Count == 0) yield break;
        var (members, _) = ResolveGroupsLocked(cards);
        foreach (var g in _groups)
        {
            var n = new JsonObject
            {
                ["id"] = g.Id, ["kind"] = "group", ["type"] = g.Kind, ["label"] = g.Title,
                ["children"] = new JsonArray(members[g.Id].Select(x => (JsonNode)x).ToArray()),
            };
            if (g.Parent != null) n["parent"] = g.Parent;
            if (g.Note != null) n["note"] = g.Note;
            yield return n;
        }
    }
}
