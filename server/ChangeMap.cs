using System.Text.Json;
using System.Text.Json.Nodes;
using DiffPlex;
using Microsoft.CodeAnalysis;
using Microsoft.CodeAnalysis.CSharp;
using Microsoft.CodeAnalysis.CSharp.Syntax;

namespace Focus.Server;

public sealed record Hunk(int At, int Add, List<string> Del);

/// <summary>One card: all hunks of a file that fall into one member (or the file itself for non-C#).</summary>
public sealed class Change
{
    public required string Id { get; init; }
    public required string File { get; init; }            // project-relative, '/'
    public required string Module { get; init; }          // folder, "" for root
    public required string ClassKey { get; init; }        // stable class id part
    public required string ClassLabel { get; init; }
    public required string Label { get; init; }           // Class.Method
    public int Line { get; set; }
    public int? SymbolLine { get; init; }                 // identifier line, for Roslyn lookup
    public List<Hunk> Hunks { get; init; } = new();
    // Cards Claude puts on the map itself (map_show_*): status code|proposed|past|changed, revision, highlighted range.
    public string? Status { get; set; }
    public string? Rev { get; set; }
    public int[]? Range { get; set; }
    public JsonArray? Snippet { get; set; }
    public string? Title { get; set; }
    /// <summary>"deleted" for a file that is gone; else the state comes from git status.</summary>
    public string? FileState { get; set; }
}

public sealed class Annotation
{
    public string? Why { get; set; }
    public List<string> Marks { get; set; } = new();
    /// <summary>Review note: "doubt" or "issue" (shown as the first mark, in its own color); null for a plain note.</summary>
    public string? Kind { get; set; }
}

/// <summary>
/// The current "change map" sheet: baselines of edited files, diff -> cards grouped by member,
/// model annotations (why/marks) and links between cards from the Roslyn index.
/// </summary>
public sealed partial class ChangeMap(ServerOptions opts, UiHub hub, CodeIndex index, ILogger log, string tab)
{
    private static readonly JsonArray DefaultMarks = new()
    {
        new JsonObject { ["name"] = "Network", ["color"] = "#ff5a72", ["title"] = "network, RPC, traffic" },
        new JsonObject { ["name"] = "CPU", ["color"] = "#4ea8ff", ["title"] = "CPU time, allocations" },
        new JsonObject { ["name"] = "GPU", ["color"] = "#36d97f", ["title"] = "rendering, shaders, draw calls" },
    };

    private readonly object _lock = new();
    private readonly Dictionary<string, string> _baseline = new(StringComparer.OrdinalIgnoreCase); // rel file -> text
    private readonly Dictionary<string, List<Change>> _byFile = new(StringComparer.OrdinalIgnoreCase);
    private readonly Dictionary<string, Annotation> _notes = new();                                 // change id -> note
    private readonly List<string> _order = new();                                                    // file order of first edit
    private List<JsonObject> _edges = new();
    private string _sheetTitle = "";
    private DateTimeOffset _sheetStarted = DateTimeOffset.UtcNow;
    private int _edgeGen;

    /// <summary>When a window or a tool last had to do with the map (the registry's: an unused one leaves the memory).</summary>
    public DateTime UsedAt { get; set; }

    // Nothing is written into the project: a shared team marks list may live in <project>/.focus/marks.json (read-only for us),
    // everything else goes to the user's app data, so repositories stay clean.
    private string ProjectFocusDir => Path.Combine(opts.Project, ".focus");
    private static string UserFocusRoot => FocusPaths.Root;
    private string UserProjectDir => FocusPaths.ProjectDataDir(opts.Project);

    // ---------- hook input ----------

    /// <summary>PreToolUse: remember the file before its first edit in this sheet.</summary>
    public void OnPreEdit(string absPath)
    {
        var rel = Rel(absPath);
        if (rel == null) return;
        lock (_lock)
        {
            if (_baseline.ContainsKey(rel)) return;
            _baseline[rel] = File.Exists(absPath) ? ReadText(absPath) : "";
        }
    }

    /// <summary>PostToolUse: recompute cards of the file and push the map to the window.</summary>
    public async Task OnPostEditAsync(string absPath)
    {
        index.NotifyFileChanged(absPath); // update the code index for this file right away (watcher is only a backup)
        var rel = Rel(absPath);
        if (rel == null) return;
        string current = File.Exists(absPath) ? ReadText(absPath) : "";
        lock (_lock)
        {
            if (!_baseline.ContainsKey(rel))
                _baseline[rel] = GitHeadText(rel) ?? ""; // no pre-hook: compare with git HEAD (or treat as new)
            if (!_order.Contains(rel, StringComparer.OrdinalIgnoreCase)) _order.Add(rel);
            _byFile[rel] = BuildChanges(rel, _baseline[rel], current);
        }
        EnsureMarksFile();
        await PushAsync();
        _ = Task.Run(RefreshEdgesAsync); // links need the Roslyn index; send a second update when ready
        if (hub.HasClient(tab)) _ = SyncGitAsync(); // in a git folder the map follows git status (vs HEAD)
    }

    // ---------- model input ----------

    /// <summary>Names of the review marks in the user's language (set by the window); colors are fixed.</summary>
    public string DoubtMark { get; set; } = "Doubt";
    public string IssueMark { get; set; } = "Issue";

    private string? KindMark(string? kind) => kind switch { "doubt" => DoubtMark, "issue" => IssueMark, _ => null };

    public string Annotate(string file, int line, string? why, string[]? marks, string? kind = null)
    {
        kind = kind?.Trim().ToLowerInvariant() switch { "doubt" => "doubt", "issue" => "issue", _ => null };
        var rel = Rel(Path.IsPathRooted(file) ? file : Path.Combine(opts.Project, file));
        if (rel == null) return "File is outside the project.";
        Change? target;
        lock (_lock)
        {
            if (!_byFile.TryGetValue(rel, out var list) || list.Count == 0)
                return Review
                    ? $"The reviewed branch does not change {rel} (or review_branch was not called yet)."
                    : $"No recorded change in {rel} yet. Edit the file first, then annotate.";
            target = list.FirstOrDefault(c => c.Hunks.Any(h => line >= h.At - 1 && line <= h.At + Math.Max(h.Add, 1)))
                     ?? list.OrderBy(c => c.Hunks.Min(h => Math.Abs(h.At - line))).First();
            if (!_notes.TryGetValue(target.Id, out var note)) _notes[target.Id] = note = new Annotation();
            if (!string.IsNullOrWhiteSpace(why)) note.Why = why.Trim();
            if (marks != null) note.Marks = marks.Where(m => !string.IsNullOrWhiteSpace(m)).Distinct().ToList();
            if (kind != null) note.Kind = kind;
        }
        _ = PushAsync();
        return $"Annotated {target.Label} ({rel}).";
    }

    public string NewSheet(string? title)
    {
        string saved;
        lock (_lock)
        {
            saved = SaveSheetLocked();
            _baseline.Clear(); _byFile.Clear(); _notes.Clear(); _order.Clear(); _extra.Clear(); _groups.Clear(); ClearStoryLocked(); _edges = new();
            _sheetTitle = title ?? "";
            _sheetStarted = DateTimeOffset.UtcNow;
        }
        _ = PushAsync();
        return saved.Length > 0 ? $"New sheet started. Previous one saved to {saved}." : "New sheet started.";
    }

    // ---------- graph ----------

    public JsonObject BuildGraph()
    {
        lock (_lock)
        {
            var nodes = new JsonArray();
            var seen = new HashSet<string>();
            void Node(JsonObject o) { if (seen.Add((string)o["id"]!)) nodes.Add(o); }

            var cards = _order.SelectMany(rel => _byFile.TryGetValue(rel, out var l) ? l : new List<Change>()).Concat(_extra);
            var noteKinds = NoteKindsLocked(AllCardsLocked());
            {
                foreach (var c in cards)
                {
                    var mid = "m:" + c.Module;
                    Node(new JsonObject { ["id"] = mid, ["kind"] = "module", ["label"] = (c.Module.Length == 0 ? "." : c.Module) + "/" });
                    var cid = "c:" + c.ClassKey;
                    Node(new JsonObject { ["id"] = cid, ["kind"] = "class", ["label"] = c.ClassLabel, ["parent"] = mid, ["file"] = c.File });
                    var n = new JsonObject
                    {
                        ["id"] = c.Id, ["kind"] = "change", ["label"] = c.Title ?? c.Label, ["parent"] = cid,
                        ["file"] = c.File, ["line"] = c.Line,
                    };
                    if (c.Hunks.Count > 0) n["hunks"] = JsonSerializer.SerializeToNode(c.Hunks, UiHub.Json);
                    if (c.Status != null) n["status"] = c.Status;
                    if (c.Rev != null) n["rev"] = c.Rev;
                    if (c.Range != null) n["range"] = new JsonArray(c.Range[0], c.Range[1]);
                    if (c.Snippet != null) n["snippet"] = c.Snippet.DeepClone();
                    if (c.Status == null) AddGitFields(n, c.File); // state of the file, diffs by git section for the files panel
                    if (c.FileState != null) n["fileState"] = c.FileState;
                    _notes.TryGetValue(c.Id, out var note);
                    if (note?.Why != null) n["why"] = note.Why;
                    // review marks: the card's own review note and the review notes pinned to its lines (map_note kind)
                    var kinds = new List<string>();
                    if (note?.Kind != null) kinds.Add(note.Kind);
                    if (noteKinds.TryGetValue(c.Id, out var nk)) kinds.AddRange(nk);
                    var names = kinds.Distinct().Select(k => KindMark(k)!).Concat(note?.Marks ?? new List<string>()).Distinct().ToList();
                    if (names.Count > 0) n["marks"] = new JsonArray(names.Select(m => (JsonNode)m).ToArray());
                    Node(n);
                }
            }
            foreach (var g in GroupNodesLocked(AllCardsLocked())) Node(g); // bubbles of the back plane
            var edges = new JsonArray(_edges.Where(e => seen.Contains((string)e["from"]!) && seen.Contains((string)e["to"]!))
                                            .Select(e => (JsonNode)e.DeepClone()).ToArray());
            var graph = new JsonObject
            {
                ["subtitle"] = _sheetTitle,
                ["started"] = _sheetStarted.ToString("O"),
                ["marks"] = MarksForGraphLocked(),
                ["nodes"] = nodes,
                ["edges"] = edges,
            };
            AddStoryLocked(graph, AllCardsLocked()); // chapters, links and notes Claude told the work with
            return graph;
        }
    }

    private Task<int> PushAsync()
    {
        ScheduleSave();
        return SendGraphAsync();
    }

    private static long _graphNo;

    /// <summary>The map as it is now to the window; the number tells the newest of maps built at the same time.</summary>
    private Task<int> SendGraphAsync()
    {
        JsonObject graph;
        long no;
        lock (_lock) { graph = BuildGraph(); no = Interlocked.Increment(ref _graphNo); }
        return hub.ShowChangesAsync(tab, graph, no);
    }

    /// <summary>Links between cards: direct calls and shared fields/events (from the Roslyn index).</summary>
    private async Task RefreshEdgesAsync()
    {
        int gen = Interlocked.Increment(ref _edgeGen);
        await Task.Delay(400); // coalesce bursts of edits
        if (gen != _edgeGen) return;
        try
        {
            var g = await index.EnsureLoadedAsync();
            List<Change> all, past;
            string? branchRev;
            HashSet<string> gone;
            lock (_lock)
            {
                var cards = _byFile.Values.SelectMany(x => x).Concat(_extra).ToList();
                all = cards.Where(c => c.Rev == null).ToList();
                past = cards.Where(c => c.Rev != null).ToList(); // review cards and past commits: other text than the index
                branchRev = _branchRev;
                gone = new HashSet<string>(_branchGone, StringComparer.OrdinalIgnoreCase);
            }

            var edges = new List<JsonObject>();
            var keys = new HashSet<string>();
            void Add(string from, string to, string kind, string? label, string? via = null)
            {
                if (from == to || !keys.Add($"{from}|{to}|{kind}")) return;
                var e = new JsonObject { ["from"] = from, ["to"] = to, ["kind"] = kind };
                if (label != null) e["label"] = label;
                if (via != null) e["via"] = via;
                edges.Add(e);
            }

            LinkCards(all, g, Add);
            // Each past revision on its own text (a Roslyn fork of the folder's solution): links between its cards.
            foreach (var rev in past.GroupBy(c => c.Rev!))
            {
                if (gen != _edgeGen) return; // a newer refresh runs
                var rg = await RevisionGraphAsync(rev.Key, rev.ToList(), rev.Key == branchRev ? gone : null);
                if (rg != null) LinkCards(rev.ToList(), rg, Add);
            }
            if (gen != _edgeGen) return;
            lock (_lock) _edges = edges;
            await PushAsync();
        }
        catch (Exception ex) { log.LogWarning("change links failed: {Msg}", ex.Message); }
    }

    /// <summary>Calls and shared fields/events between the cards, from a graph of the text the cards' lines refer to.</summary>
    private static void LinkCards(List<Change> cards, CodeGraph g, Action<string, string, string, string?, string?> add)
    {
        // change id -> Roslyn symbol id (match by file + identifier line)
        var bySym = new Dictionary<string, string>();
        var symOf = new Dictionary<string, string>();
        foreach (var c in cards)
        {
            if (c.SymbolLine is not int sl) continue;
            var s = g.Symbols.Values.FirstOrDefault(x => x.File != null && x.Line == sl
                    && string.Equals(x.File, c.File, StringComparison.OrdinalIgnoreCase) && x.Container != null);
            if (s == null) continue;
            symOf[c.Id] = s.Id;
            bySym.TryAdd(s.Id, c.Id);
        }

        foreach (var (cid, sid) in symOf)
        {
            if (!g.Out.TryGetValue(sid, out var outs)) continue;
            foreach (var e in outs)
            {
                if (e.Kind == "calls" && bySym.TryGetValue(e.To, out var other))
                    add(cid, other, "calls", null, null);
                if (e.Kind is "reads" or "writes")
                {
                    var target = g.Symbols[e.To];
                    var kind = target.Kind == "event" ? "event" : "field";
                    // the field itself was edited
                    if (bySym.TryGetValue(e.To, out var fieldChange)) add(cid, fieldChange, kind, $"{target.Label}", null);
                    // another edited member touches the same field; writer -> reader
                    if (e.Kind == "writes" && g.In.TryGetValue(e.To, out var users))
                        foreach (var u in users)
                            if (u.Kind == "reads" && bySym.TryGetValue(u.From, out var reader))
                                add(cid, reader, kind, null, target.Label);
                }
            }
        }
    }

    // ---------- diff and structure ----------

    private static List<Change> BuildChanges(string rel, string before, string after)
    {
        var a = SplitLines(before);
        var b = SplitLines(after);
        var diff = Differ.Instance.CreateLineDiffs(string.Join("\n", a), string.Join("\n", b), false);
        var hunks = new List<Hunk>();
        foreach (var blk in diff.DiffBlocks)
        {
            var del = a.Skip(blk.DeleteStartA).Take(blk.DeleteCountA).ToList();
            hunks.Add(new Hunk(blk.InsertStartB + 1, blk.InsertCountB, del));
        }
        return GroupHunks(rel, after, hunks, "ch:");
    }

    /// <summary>Hunks of one file (lines in <paramref name="after"/>) -> one card per member (class, method...).</summary>
    internal static List<Change> GroupHunks(string rel, string after, List<Hunk> hunks, string idPrefix)
    {
        if (hunks.Count == 0) return new();

        var module = Path.GetDirectoryName(rel)?.Replace('\\', '/') ?? "";
        var fileName = Path.GetFileName(rel);
        var result = new Dictionary<string, Change>();

        SyntaxNode? root = rel.EndsWith(".cs", StringComparison.OrdinalIgnoreCase)
            ? CSharpSyntaxTree.ParseText(after).GetRoot() : null;
        var lineStarts = root?.SyntaxTree.GetText().Lines;
        // The same text parsed with the symbols of its #if directives defined, on first need: code under an inactive
        // #if is disabled text in the plain parse and would stick to the next active member.
        List<SyntaxNode>? variants = null;

        foreach (var h in hunks)
        {
            string classKey = rel, classLabel = fileName, label = fileName, key = rel;
            int? symLine = null;
            if (root != null && lineStarts != null && lineStarts.Count > 0)
            {
                int li = ContentLine(h, lineStarts);
                // first non-blank position of the hunk line
                var line = lineStarts[li];
                var text = line.ToString();
                int pos = line.Start + Math.Max(0, text.Length - text.TrimStart().Length);
                pos = Math.Min(pos, Math.Max(0, root.FullSpan.End - 1));
                var r = root;
                if (IsDisabled(root, pos))
                {
                    variants ??= ParseVariants(after);
                    r = variants.FirstOrDefault(v => !IsDisabled(v, pos)) ?? root;
                }
                var tok = r.FindToken(pos);
                var node = tok.Parent;
                var member = node?.AncestorsAndSelf().OfType<MemberDeclarationSyntax>()
                    .FirstOrDefault(m => m is not BaseTypeDeclarationSyntax and not BaseNamespaceDeclarationSyntax);
                var type = (member ?? node)?.AncestorsAndSelf().OfType<BaseTypeDeclarationSyntax>().FirstOrDefault();
                if (type != null)
                {
                    var ns = type.Ancestors().OfType<BaseNamespaceDeclarationSyntax>().Select(n => n.Name.ToString()).Reverse();
                    var nested = type.AncestorsAndSelf().OfType<BaseTypeDeclarationSyntax>().Select(t => t.Identifier.Text).Reverse();
                    classKey = string.Join(".", ns.Concat(nested));
                    classLabel = type.Identifier.Text;
                    label = classLabel;
                    key = classKey;
                    symLine = type.Identifier.GetLocation().GetLineSpan().StartLinePosition.Line + 1;
                }
                if (member != null)
                {
                    var (name, ident) = MemberName(member);
                    label = $"{classLabel}.{name}";
                    key = $"{classKey}.{name}@{ident}";
                    symLine = ident;
                }
            }
            var id = idPrefix + rel + "#" + key;
            if (!result.TryGetValue(id, out var ch))
                result[id] = ch = new Change
                {
                    Id = id, File = rel, Module = module, ClassKey = classKey, ClassLabel = classLabel,
                    Label = label, Line = h.At, SymbolLine = symLine,
                };
            ch.Hunks.Add(h);
            ch.Line = Math.Min(ch.Line, h.At);
        }
        return result.Values.ToList();
    }

    /// <summary>The hunk line that names its member: the first added line with real content. Blank lines, directives,
    /// lines of braces only and lines whose only change is trailing punctuation (`A` -> `A,` before a new enum value)
    /// are skipped; with nothing else left, the first non-blank line, then the hunk start.</summary>
    private static int ContentLine(Hunk h, Microsoft.CodeAnalysis.Text.TextLineCollection lines)
    {
        int first = Math.Clamp(h.At - 1, 0, lines.Count - 1);
        if (h.Add <= 0) return first;
        static string Bare(string s) => s.Trim().TrimEnd(',', ';').TrimEnd();
        var del = new HashSet<string>(h.Del.Select(Bare), StringComparer.Ordinal);
        int? fallback = null;
        for (int i = first, end = Math.Min(lines.Count, h.At - 1 + h.Add); i < end; i++)
        {
            var t = lines[i].ToString().Trim();
            if (t.Length == 0 || t[0] == '#') continue;
            fallback ??= i;
            if (!t.Any(char.IsLetterOrDigit) || del.Contains(Bare(t))) continue;
            return i;
        }
        return fallback ?? first;
    }

    private static bool IsDisabled(SyntaxNode root, int pos) => root.FindTrivia(pos).IsKind(SyntaxKind.DisabledTextTrivia);

    private static readonly System.Text.RegularExpressions.Regex IfDirective =
        new(@"^[ \t]*#[ \t]*(?:if|elif)\b(.*)$", System.Text.RegularExpressions.RegexOptions.Multiline);
    private static readonly System.Text.RegularExpressions.Regex Word = new(@"[A-Za-z_]\w*");

    /// <summary>Parses of <paramref name="text"/> with each symbol of its #if/#elif conditions defined alone, then all
    /// at once: each branch of `#if X ... #else ... #endif` is active code in the plain parse or in one of these.</summary>
    private static List<SyntaxNode> ParseVariants(string text)
    {
        var syms = new SortedSet<string>(StringComparer.Ordinal);
        foreach (System.Text.RegularExpressions.Match m in IfDirective.Matches(text))
            foreach (System.Text.RegularExpressions.Match w in Word.Matches(m.Groups[1].Value))
                if (w.Value is not "true" and not "false") syms.Add(w.Value);
        var list = new List<SyntaxNode>();
        foreach (var s in syms.Take(32))
            list.Add(CSharpSyntaxTree.ParseText(text, CSharpParseOptions.Default.WithPreprocessorSymbols(s)).GetRoot());
        if (syms.Count > 1)
            list.Add(CSharpSyntaxTree.ParseText(text, CSharpParseOptions.Default.WithPreprocessorSymbols(syms)).GetRoot());
        return list;
    }

    private static (string name, int identLine) MemberName(MemberDeclarationSyntax m)
    {
        SyntaxToken id = m switch
        {
            MethodDeclarationSyntax x => x.Identifier,
            ConstructorDeclarationSyntax x => x.Identifier,
            DestructorDeclarationSyntax x => x.Identifier,
            PropertyDeclarationSyntax x => x.Identifier,
            EventDeclarationSyntax x => x.Identifier,
            BaseFieldDeclarationSyntax x => x.Declaration.Variables.First().Identifier,
            IndexerDeclarationSyntax x => x.ThisKeyword,
            OperatorDeclarationSyntax x => x.OperatorToken,
            ConversionOperatorDeclarationSyntax x => x.Type.GetFirstToken(),
            EnumMemberDeclarationSyntax x => x.Identifier,
            DelegateDeclarationSyntax x => x.Identifier,
            _ => m.GetFirstToken(),
        };
        var name = id.Text;
        if (m is MethodDeclarationSyntax or ConstructorDeclarationSyntax) name += "()";
        return (name, id.GetLocation().GetLineSpan().StartLinePosition.Line + 1);
    }

    private static List<string> SplitLines(string s)
    {
        if (s.Length == 0) return new();
        var lines = s.Replace("\r\n", "\n").Split('\n').ToList();
        if (lines.Count > 0 && lines[^1].Length == 0) lines.RemoveAt(lines.Count - 1);
        return lines;
    }

    // ---------- files ----------

    private string? Rel(string absPath)
    {
        try
        {
            var full = Path.GetFullPath(absPath);
            var root = Path.GetFullPath(opts.Project).TrimEnd(Path.DirectorySeparatorChar, Path.AltDirectorySeparatorChar) + Path.DirectorySeparatorChar;
            var cmp = OperatingSystem.IsWindows() || OperatingSystem.IsMacOS() ? StringComparison.OrdinalIgnoreCase : StringComparison.Ordinal;
            if (!full.StartsWith(root, cmp)) return null;
            var rel = full[root.Length..].Replace('\\', '/');
            return rel.StartsWith(".focus/") ? null : rel;
        }
        catch { return null; }
    }

    private static string ReadText(string path)
    {
        for (int i = 0; i < 3; i++)
        {
            try { return File.ReadAllText(path); }
            catch (IOException) { Thread.Sleep(50); }
        }
        return "";
    }

    private string? GitHeadText(string rel)
    {
        var (code, text) = Git(new[] { "show", $"HEAD:./{rel}" });
        return code == 0 ? text : null;
    }

    /// <summary>The marks list plus the two review marks (doubt, issue) in a review tab or once a review note exists.</summary>
    private JsonArray MarksForGraphLocked()
    {
        var arr = LoadMarks();
        if (Review || _notes.Values.Any(n => n.Kind != null) || _storyNotes.Any(n => n.Kind != null))
        {
            arr.Add(new JsonObject { ["name"] = DoubtMark, ["color"] = "#ffa53a", ["title"] = "review: doubt" });
            arr.Add(new JsonObject { ["name"] = IssueMark, ["color"] = "#ff3b3b", ["title"] = "review: issue" });
        }
        return arr;
    }

    private JsonArray LoadMarks()
    {
        foreach (var f in new[] { Path.Combine(ProjectFocusDir, "marks.json"), Path.Combine(UserFocusRoot, "marks.json") })
        {
            try
            {
                if (File.Exists(f) && JsonNode.Parse(File.ReadAllText(f)) is JsonArray arr) return arr;
            }
            catch (Exception ex) { log.LogWarning("bad marks file {File}: {Msg}", f, ex.Message); }
        }
        return (JsonArray)DefaultMarks.DeepClone();
    }

    public IEnumerable<string> MarkNames() => LoadMarks().Select(m => (string?)m?["name"]).Where(n => n != null)!;

    private void EnsureMarksFile()
    {
        try
        {
            // The user-level list is created once so it can be edited; a project list, if any, still wins when loading.
            var f = Path.Combine(UserFocusRoot, "marks.json");
            if (File.Exists(f)) return;
            Directory.CreateDirectory(UserFocusRoot);
            File.WriteAllText(f, DefaultMarks.ToJsonString(new JsonSerializerOptions { WriteIndented = true, Encoder = System.Text.Encodings.Web.JavaScriptEncoder.UnsafeRelaxedJsonEscaping }));
        }
        catch { /* no writable app data: defaults stay in memory */ }
    }

    private string SaveSheetLocked()
    {
        if (_byFile.Count == 0) return "";
        try
        {
            var dir = Path.Combine(UserProjectDir, "sheets");
            Directory.CreateDirectory(dir);
            var slug = new string((_sheetTitle.Length > 0 ? _sheetTitle : "sheet").Select(ch => char.IsLetterOrDigit(ch) ? ch : '-').ToArray()).Trim('-');
            if (slug.Length > 40) slug = slug[..40];
            var file = Path.Combine(dir, $"{_sheetStarted:yyyyMMdd-HHmmss}-{slug}.json");
            var graph = BuildGraph(); // lock is reentrant
            File.WriteAllText(file, graph.ToJsonString(new JsonSerializerOptions { WriteIndented = true, Encoder = System.Text.Encodings.Web.JavaScriptEncoder.UnsafeRelaxedJsonEscaping }));
            return file.Replace('\\', '/');
        }
        catch (Exception ex) { log.LogWarning("save sheet failed: {Msg}", ex.Message); return ""; }
    }
}
