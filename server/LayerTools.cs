using System.ComponentModel;
using System.Text;
using System.Text.RegularExpressions;
using ModelContextProtocol.Server;

namespace Focus.Server;

/// <summary>Layers of the change map (bubbles behind the cards) and "where is this script attached" for Unity and Godot.</summary>
[McpServerToolType]
public sealed class LayerTools(ChangeMaps maps, TabContext ctx, ServerOptions opts)
{
    private const string LayerRule =
        "YOU decide the groups by the meaning of the change - never by searching the project for every possible link. " +
        "If the change is about a concrete game object, the GameObject/prefab that was " +
        "edited by meaning is what matters: group the scripts of that object under it. A script that sits on many objects " +
        "is shown as a plain card with no object bubble. Edits in two unrelated ends of the project = two areas.";

    [McpServerTool(Name = "map_group"), Description(
        "Lens change map, layers: put a bubble on the back plane behind the cards it describes, with a clear title. " + LayerRule + " " +
        "kind: gameobject | prefab | scene (a concrete object/asset of the game), area | namespace (a separate part of the code). " +
        "members: files or cards as on the map - 'path/File.cs' (all its cards), 'File.cs#Method' (one method), or a card id. " +
        "Members that are not on the map yet join the bubble when their cards appear. A card can be in two groups only if one is " +
        "inside the other: pass parent (the id of an area) to put a GameObject bubble inside it. The only nesting is " +
        "area/namespace around gameobject/prefab/scene, one level deep. Calling again with the same " +
        "title and kind updates the group. Returns the group id.")]
    public string MapGroup(
        [Description("Title shown on the bubble: the GameObject name, the area name...")] string title,
        [Description("gameobject | prefab | scene | area | namespace")] string kind,
        [Description("Files or card ids: 'path/File.cs', 'File.cs#Method', or a card id.")] string[] members,
        [Description("Optional id of the outer group (an area around this GameObject).")] string? parent = null,
        [Description("Optional short note under the title.")] string? note = null)
        => maps.Get(ctx.Tab).Group(title, kind, members, parent, note);

    [McpServerTool(Name = "map_ungroup"), Description("Lens change map, layers: remove a group bubble (by id or title). Its cards stay; inner groups move one level up.")]
    public string MapUngroup([Description("Group id from map_group / map_groups (or its title).")] string id)
        => maps.Get(ctx.Tab).Ungroup(id);

    [McpServerTool(Name = "map_groups"), Description("Lens change map, layers: list the group bubbles: id, kind, title, outer group, cards on the map, members.")]
    public string MapGroups() => maps.Get(ctx.Tab).Groups();

    [McpServerTool(Name = "unity_where_used"), Description(
        "Unity: on which GameObjects in which prefabs/scenes (and ScriptableObject assets) a MonoBehaviour script is attached " +
        "(by the script guid from its .meta). Ask it ONLY when it matters for the change which object the script is on - " +
        "not for every script. If the script sits in dozens of places, draw no GameObject bubble for it: show the script itself. " +
        "A prefab placed in scenes is listed once, in the prefab itself. " +
        "The first call indexes the project's YAML assets (cached afterwards).")]
    public async Task<string> UnityWhereUsed([Description("The script: path to the .cs file (relative or absolute) or its file name.")] string script)
    {
        var cs = FindFile(script, ".cs");
        if (cs == null) return $"Script '{script}' not found in the project.";
        var meta = cs + ".meta";
        if (!File.Exists(meta)) return $"No {Rel(meta)}: is this a Unity project?";
        var m = Regex.Match(File.ReadAllText(meta), @"^guid:\s*([0-9a-fA-F]{32})", RegexOptions.Multiline);
        if (!m.Success) return $"No guid in {Rel(meta)}.";
        var guid = m.Groups[1].Value.ToLowerInvariant();
        var places = await WhereUsedIndex.For(opts.Project, "unity").FindAsync(guid);
        static int Order(string f) => f.EndsWith(".prefab", StringComparison.OrdinalIgnoreCase) ? 0 : f.EndsWith(".unity", StringComparison.OrdinalIgnoreCase) ? 1 : 2;
        return Report(Rel(cs), places.OrderBy(p => Order(p.File)).ThenBy(p => p.File, StringComparer.OrdinalIgnoreCase).ToList());
    }

    [McpServerTool(Name = "godot_where_used"), Description(
        "Godot: on which nodes of which scenes (.tscn) a script is attached (script = ExtResource of its res:// path). " +
        "Ask it ONLY when it matters for the change which object the script is on. If it sits in dozens of places, draw no " +
        "object bubble: show the script itself.")]
    public async Task<string> GodotWhereUsed([Description("The script: path to the .gd/.cs file (relative or absolute) or its file name.")] string script)
    {
        var file = FindFile(script, ".gd") ?? FindFile(script, ".cs");
        if (file == null) return $"Script '{script}' not found in the project.";
        // Godot root: the nearest folder with project.godot above the script.
        var dir = Path.GetDirectoryName(file);
        while (dir != null && !File.Exists(Path.Combine(dir, "project.godot"))) dir = Path.GetDirectoryName(dir);
        if (dir == null) return $"No project.godot above {Rel(file)}: is this a Godot project?";
        var res = "res://" + Path.GetRelativePath(dir, file).Replace('\\', '/');
        var places = await WhereUsedIndex.For(dir, "godot").FindAsync(res);
        return Report(Rel(file), places.OrderBy(p => p.File, StringComparer.OrdinalIgnoreCase).ToList());
    }

    private static string Report(string script, List<WhereUsedIndex.Place> places)
    {
        if (places.Count == 0) return $"{script} is not attached anywhere in scenes/prefabs (it may be added from code).";
        var files = places.Select(p => p.File).Distinct(StringComparer.OrdinalIgnoreCase).Count();
        var sb = new StringBuilder($"{script}: {places.Count} place(s) in {files} file(s).");
        if (places.Count > 12) sb.Append(" Many places: do not draw a GameObject bubble for it, show the script itself.");
        sb.Append('\n');
        foreach (var p in places.Take(20)) sb.Append(p.File).Append(" -> ").Append(p.Owner).Append('\n');
        if (places.Count > 20) sb.Append($"... and {places.Count - 20} more.");
        return sb.ToString().TrimEnd();
    }

    private string Rel(string abs) => Path.GetRelativePath(opts.Project, abs).Replace('\\', '/');

    /// <summary>A path (relative or absolute), or just a file name / class name searched in the project.</summary>
    private string? FindFile(string script, string ext)
    {
        script = script.Trim().Trim('"');
        if (script.Length == 0) return null;
        var abs = Path.IsPathRooted(script) ? script : Path.Combine(opts.Project, script);
        if (File.Exists(abs)) return Path.GetFullPath(abs);
        var name = Path.GetFileName(script);
        if (!name.EndsWith(ext, StringComparison.OrdinalIgnoreCase)) name += ext;
        var skip = new HashSet<string>(StringComparer.OrdinalIgnoreCase) { "Library", "Temp", "Logs", "obj", "bin", ".git", ".godot", "node_modules", "Packages" };
        var stack = new Stack<string>();
        stack.Push(opts.Project);
        while (stack.Count > 0)
        {
            var d = stack.Pop();
            try
            {
                var hit = Path.Combine(d, name);
                if (File.Exists(hit)) return hit;
                foreach (var sub in Directory.EnumerateDirectories(d))
                    if (!skip.Contains(Path.GetFileName(sub))) stack.Push(sub);
            }
            catch { /* no access */ }
        }
        return null;
    }
}
