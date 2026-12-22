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
        "Focus change map, layers: put a bubble on the back plane behind the cards it describes, with a clear title. " + LayerRule + " " +
        "kind: gameobject | prefab | scene (a concrete object/asset of the game), area | namespace (a separate part of the code). " +
        "members: files or cards as on the map - 'path/File.cs' (all its cards), 'File.cs#Method' (one method), a card id, " +
        "a folder ('src/Data' or 'src/Data/': every card under it) or a glob ('*', '**', '?': 'src/**/*.json', '*.png'). " +
        "Members that are not on the map yet join the bubble when their cards appear. A card can be in two groups only if one is " +
        "inside the other: pass parent (the id of an area) to put a GameObject bubble inside it. The only nesting is " +
        "area/namespace around gameobject/prefab/scene, one level deep. Calling again with the same " +
        "title and kind updates the group. Returns the group id and how many cards each member matched.")]
    public string MapGroup(
        [Description("Title shown on the bubble: the GameObject name, the area name...")] string title,
        [Description("gameobject | prefab | scene | area | namespace")] string kind,
        [Description("Files, folders, globs or card ids: 'path/File.cs', 'File.cs#Method', 'src/Data/', 'src/**/*.json', or a card id.")] string[] members,
        [Description("Optional id of the outer group (an area around this GameObject).")] string? parent = null,
        [Description("Optional short note under the title.")] string? note = null)
        => maps.Get(ctx.Tab).Group(title, kind, members, parent, note);

    [McpServerTool(Name = "map_ungroup"), Description("Focus change map, layers: remove a group bubble (by id or title). Its cards stay; inner groups move one level up.")]
    public string MapUngroup([Description("Group id from map_group / map_groups (or its title).")] string id)
        => maps.Get(ctx.Tab).Ungroup(id);

    [McpServerTool(Name = "map_groups"), Description("Focus change map, layers: list the group bubbles: id, kind, title, outer group, cards on the map, members.")]
    public string MapGroups() => maps.Get(ctx.Tab).Groups();

    // ---------- the story on the map ----------

    private const string StoryIntro =
        "Focus change map, story: tell the work as a story the reader follows on the map without any 'next' button - " +
        "chapters in reading order (map_chapter), links that explain how fragments relate (map_link), notes on the few " +
        "lines a reader must not miss (map_note). Text in the user's language, laconic: the map is read at a glance, " +
        "details belong in the chat report. ";

    [McpServerTool(Name = "map_chapter"), Description(StoryIntro +
        "Put a chapter on the map: a numbered step with a title, a one-line caption and the cards it is about. Title: " +
        "2-3 words, at most 24 characters ('Симптом', 'Причина: память', 'Фикс загрузчика'); caption: one short phrase, " +
        "at most 70 characters, or none. Longer text is refused. Use 3-7 " +
        "chapters in reading order, e.g. what was wrong -> the cause -> the fix -> the checks -> the risks. " +
        "members: cards on the map, as for map_group - 'path/File.cs' (all its cards), 'File.cs#Method', a card id, a " +
        "folder or glob ('src/Data/', 'src/**/*.json'), or 'File.cs:120' / 'File.cs:120-140' (the card whose text holds " +
        "those lines). For a big file give line ranges ('File.cs:120-140') of the key places, not the whole file: a " +
        "chapter of more than 12 cards is applied but the answer asks to narrow it. " +
        "A card is in at most one chapter: naming it here moves it out of any other. Calling again with the same step " +
        "replaces that chapter. next: why this chapter leads to the next one, 1-3 words (the label of the arrow between " +
        "them); omit on the last. Returns how many cards each member matched (or that it matched none). For a whole " +
        "story at once use map_story_set.")]
    public string MapChapter(
        [Description("Chapter number in reading order, from 1.")] int step,
        [Description("Chapter title: 2-3 words, at most 24 characters.")] string title,
        [Description("Cards of the chapter: 'path/File.cs', 'File.cs#Method', a card id, a folder or glob, or 'File.cs:120-140'.")] string[] members,
        [Description("Optional caption: one short phrase, at most 70 characters.")] string? caption = null,
        [Description("Optional label of the arrow to the next chapter, 1-3 words (at most 22 characters): why it leads there.")] string? next = null)
        => maps.Get(ctx.Tab).Chapter(step, title, members, caption, next);

    [McpServerTool(Name = "map_link"), Description(StoryIntro +
        "Draw a labelled arrow from a code fragment on one card to a fragment on another (or the same file). Only links " +
        "that explain: calls, fixes, because of, replaces, checks, breaks, feeds... - not every call; at most about 12 per " +
        "story. label: a verb phrase of 1-3 words in the user's language. *_file: the file ('path/File.cs'), " +
        "'File.cs#Method' or a card id; *_lines: 'a-b' or one line, the file's own line numbers in the text the card shows " +
        "(the branch tip in a review, the revision of a past card, the current file otherwise) - not positions in a diff " +
        "output; they pick the card whose text holds them. *_anchor: the code of the first of those lines, copied as is " +
        "(a distinctive part is enough): numbers that slipped are moved to where it is. The anchor alone, without " +
        "*_lines, is enough: the line is found by its code in the file (the branch tip in a review, the current file " +
        "otherwise); *_count = how many lines from it (default 1); if the code is on several lines the answer lists " +
        "them - give the number or a longer anchor. Empty to_lines and to_anchor = the whole target card. Both sides " +
        "must already be on the map. Returns the link id and what the lines start with - check it.")]
    public string MapLink(
        [Description("Source file, 'File.cs#Method' or card id.")] string from_file,
        [Description("Source lines: 'a-b' or one line; empty when from_anchor finds the line.")] string from_lines,
        [Description("Target file, 'File.cs#Method' or card id.")] string to_file,
        [Description("Target lines: 'a-b' or one line; empty when to_anchor finds the line; both empty = the whole card.")] string to_lines,
        [Description("Arrow label: 1-3 words (at most 22 characters), a verb phrase in the user's language.")] string label,
        [Description("Code of the first source line, as is (a distinctive part is enough).")] string from_anchor = "",
        [Description("Code of the first target line, as is; empty with empty to_lines = the whole card.")] string to_anchor = "",
        [Description("Only with from_anchor and no from_lines: how many lines from the anchor line (default 1).")] int from_count = 0,
        [Description("Only with to_anchor and no to_lines: how many lines from the anchor line (default 1).")] int to_count = 0)
        => maps.Get(ctx.Tab).Link(from_file, from_lines, to_file, to_lines, label, from_anchor, to_anchor, from_count, to_count);

    [McpServerTool(Name = "map_note"), Description(StoryIntro +
        "Pin a short note to key lines of a card: only the few lines a reader must not miss (the actual bug, the line " +
        "that fixes it, a hidden risk). lines: 'a-b' or one line, as in map_link. anchor: the code of the first of those " +
        "lines, as in map_link; the anchor alone (no lines) finds the line by its code, count = how many lines from it. " +
        "No lines and no anchor = the card as a whole. Returns the note id and what the lines start with - check it. " +
        "kind 'issue' (wrong, should be fixed) or 'doubt' (not sure, worth checking) makes it a REVIEW REMARK: the " +
        "bubble takes the kind's colour and label, and the card gets that review mark (counted in the review like any " +
        "review note; the text stays in the bubble only). A review remark is ONE map_note with kind - never also " +
        "annotate_change on the same place. Removing the note removes the mark it brought.")]
    public string MapNote(
        [Description("File, 'File.cs#Method' or card id.")] string file,
        [Description("Lines: 'a-b' or one line; empty when anchor finds the line; both empty = the whole card.")] string lines,
        [Description("The note: one short sentence in the user's language, at most 90 characters.")] string text,
        [Description("Code of the first of the lines, as is (a distinctive part is enough).")] string anchor = "",
        [Description("Only with anchor and no lines: how many lines from the anchor line (default 1).")] int count = 0,
        [Description("Review remark kind: 'issue' or 'doubt'; omit for a plain note.")] string? kind = null)
        => maps.Get(ctx.Tab).Note(file, lines, text, anchor, count, kind);

    [McpServerTool(Name = "map_story_set"), Description(StoryIntro +
        "The whole story (or a part of it) in ONE call, shown on the map at once instead of piece by piece: chapters, " +
        "links and notes with the same fields and rules as map_chapter, map_link and map_note (anchors without line " +
        "numbers included). Items are applied in order: chapters, then links, then notes; a refused item does not stop " +
        "the others. Returns one short line per item: what was resolved or why it was refused.")]
    public string MapStorySet(
        [Description("Chapters: {step, title, members, caption?, next?} as in map_chapter.")] StoryChapterIn[]? chapters = null,
        [Description("Links: {from_file, from_lines?, from_anchor?, from_count?, to_file, to_lines?, to_anchor?, to_count?, label} as in map_link.")] StoryLinkIn[]? links = null,
        [Description("Notes: {file, lines?, anchor?, count?, text, kind?} as in map_note (kind 'issue'/'doubt' = a review remark).")] StoryNoteIn[]? notes = null)
        => maps.Get(ctx.Tab).StorySet(chapters, links, notes);

    [McpServerTool(Name = "map_story_remove"), Description(
        "Focus change map, story: remove one chapter ('s:<step>'), link ('l:<n>') or note ('n:<n>') by id, or 'all' to clear " +
        "the whole story. The cards stay.")]
    public string MapStoryRemove([Description("Id from map_story ('s:2', 'l:5', 'n:3') or 'all'.")] string id)
        => maps.Get(ctx.Tab).StoryRemove(id);

    [McpServerTool(Name = "map_story"), Description("Focus change map, story: list the chapters, links and notes on the map with their ids.")]
    public string MapStory() => maps.Get(ctx.Tab).Story();

    [McpServerTool(Name = "unity_where_used"), Description(
        "Unity: on which GameObjects in which prefabs/scenes (and ScriptableObject assets) a MonoBehaviour script is attached " +
        "(by the script guid from its .meta). Ask it ONLY when it matters for the change which object the script is on - " +
        "not for every script. If the script sits in dozens of places, draw no GameObject bubble for it: show the script itself. " +
        "A prefab placed in scenes is listed once, in the prefab itself. " +
        "The first call indexes the project's YAML assets (cached afterwards).")]
    public async Task<string> UnityWhereUsed([Description("The script: path to the .cs file (relative or absolute) or its file name.")] string script)
    {
        var (root, note) = await AssetsRootAsync();
        string Rel(string abs) => Path.GetRelativePath(root, abs).Replace('\\', '/');
        var cs = FindFile(root, script, ".cs");
        if (cs == null) return note + WithReview($"Script '{script}' not found in the project.", script, notFound: true);
        var meta = cs + ".meta";
        if (!File.Exists(meta)) return note + $"No {Rel(meta)}: is this a Unity project?";
        var m = Regex.Match(File.ReadAllText(meta), @"^guid:\s*([0-9a-fA-F]{32})", RegexOptions.Multiline);
        if (!m.Success) return note + $"No guid in {Rel(meta)}.";
        var guid = m.Groups[1].Value.ToLowerInvariant();
        var places = await WhereUsedIndex.For(root, "unity").FindAsync(guid);
        static int Order(string f) => f.EndsWith(".prefab", StringComparison.OrdinalIgnoreCase) ? 0 : f.EndsWith(".unity", StringComparison.OrdinalIgnoreCase) ? 1 : 2;
        return note + WithReview(Report(Rel(cs), places.OrderBy(p => Order(p.File)).ThenBy(p => p.File, StringComparer.OrdinalIgnoreCase).ToList()), script, notFound: false);
    }

    [McpServerTool(Name = "godot_where_used"), Description(
        "Godot: on which nodes of which scenes (.tscn) a script is attached (script = ExtResource of its res:// path). " +
        "Ask it ONLY when it matters for the change which object the script is on. If it sits in dozens of places, draw no " +
        "object bubble: show the script itself.")]
    public async Task<string> GodotWhereUsed([Description("The script: path to the .gd/.cs file (relative or absolute) or its file name.")] string script)
    {
        var (root, note) = await AssetsRootAsync();
        string Rel(string abs) => Path.GetRelativePath(root, abs).Replace('\\', '/');
        var file = FindFile(root, script, ".gd") ?? FindFile(root, script, ".cs");
        if (file == null) return note + WithReview($"Script '{script}' not found in the project.", script, notFound: true);
        // Godot root: the nearest folder with project.godot above the script.
        var dir = Path.GetDirectoryName(file);
        while (dir != null && !File.Exists(Path.Combine(dir, "project.godot"))) dir = Path.GetDirectoryName(dir);
        if (dir == null) return note + $"No project.godot above {Rel(file)}: is this a Godot project?";
        var res = "res://" + Path.GetRelativePath(dir, file).Replace('\\', '/');
        var places = await WhereUsedIndex.For(dir, "godot").FindAsync(res);
        return note + WithReview(Report(Rel(file), places.OrderBy(p => p.File, StringComparer.OrdinalIgnoreCase).ToList()), script, notFound: false);
    }

    /// <summary>Where the scenes and prefabs are: the tab's folder, or for a branch's copy (it has only the code) the project's
    /// main folder, with a line for the answer that says so.</summary>
    private async Task<(string Root, string Note)> AssetsRootAsync() =>
        await ThinCopy.MainFolderAsync(opts.Project) is { } main
            ? (main, "Searched the project's main folder: this tab's folder is a branch's copy without scenes and prefabs, so what " +
                     $"only the branch changes in them or adds is not seen here ({main}).\n")
            : (opts.Project, "");

    /// <summary>Review tab: these lookups read the working folder, not the reviewed branch - one line on top says so.</summary>
    private string WithReview(string answer, string script, bool notFound)
    {
        var name = Path.GetFileNameWithoutExtension(script.Trim().Trim('"'));
        return maps.Find(ctx.Tab)?.LookupNote(name, notFound) is { } note ? note + "\n" + answer : answer;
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

    /// <summary>A path (relative or absolute), or just a file name / class name searched in the folder.</summary>
    private string? FindFile(string root, string script, string ext)
    {
        script = script.Trim().Trim('"');
        if (script.Length == 0) return null;
        var abs = Path.GetFullPath(Path.Combine(opts.Project, script));
        var rel = Path.GetRelativePath(opts.Project, abs);
        if (!rel.StartsWith("..") && !Path.IsPathRooted(rel)) abs = Path.Combine(root, rel); // the same place in the folder that is searched
        if (File.Exists(abs)) return Path.GetFullPath(abs);
        var name = Path.GetFileName(script);
        if (!name.EndsWith(ext, StringComparison.OrdinalIgnoreCase)) name += ext;
        var skip = new HashSet<string>(StringComparer.OrdinalIgnoreCase) { "Library", "Temp", "Logs", "obj", "bin", ".git", ".godot", "node_modules", "Packages" };
        var stack = new Stack<string>();
        stack.Push(root);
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
