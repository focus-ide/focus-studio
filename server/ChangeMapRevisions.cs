using System.Collections.Immutable;
using System.Text;
using Microsoft.CodeAnalysis;
using Microsoft.CodeAnalysis.Text;

namespace Focus.Server;

/// <summary>
/// Links of cards on a past revision (review tab, past commits): their lines refer to that revision's text, not to the
/// folder's code the index holds. The folder's solution is forked with the revision's text of the changed files only
/// (new files join the project of their neighbours), and only those trees are walked; the index itself is not touched.
/// </summary>
public sealed partial class ChangeMap
{
    private const int MaxRevGraphs = 8;
    private readonly Dictionary<string, CodeGraph> _revGraphs = new(); // rev | files -> graph (immutable revisions only)

    /// <summary>Symbols and edges of the files the cards are in, as of <paramref name="rev"/>; null if C# is not loaded.</summary>
    private async Task<CodeGraph?> RevisionGraphAsync(string rev, List<Change> cards, HashSet<string>? gone)
    {
        var files = cards.Select(c => c.File).Where(f => f.EndsWith(".cs", StringComparison.OrdinalIgnoreCase))
            .Distinct(StringComparer.OrdinalIgnoreCase).OrderBy(f => f, StringComparer.OrdinalIgnoreCase).ToList();
        if (files.Count == 0 || !cards.Any(c => c.SymbolLine != null)) return null;
        var goneCs = gone?.Where(f => f.EndsWith(".cs", StringComparison.OrdinalIgnoreCase)).OrderBy(f => f, StringComparer.OrdinalIgnoreCase).ToList() ?? new();
        var key = rev + "|" + string.Join("|", files) + "|-" + string.Join("|", goneCs);
        bool fixedRev = rev.Length >= 7 && rev.All(Uri.IsHexDigit); // a commit; ":" (the index) changes
        lock (_revGraphs) if (fixedRev && _revGraphs.TryGetValue(key, out var hit)) return hit;

        var sol = await index.SolutionAsync();
        if (sol == null) return null;

        var walk = new List<DocumentId>();
        foreach (var rel in files)
        {
            var (code, text) = Git(new[] { "show", $"{(rev == ":" ? "" : rev)}:./{rel}" });
            if (code != 0 || text.Contains('\0')) continue;
            var abs = Path.GetFullPath(Path.Combine(opts.Project, rel));
            var src = SourceText.From(text, Encoding.UTF8);
            var ids = DocumentIds(sol, abs, rel);
            if (ids.Count > 0)
            {
                foreach (var id in ids) sol = sol.WithDocumentText(id, src); // a linked file: every project that has it
                walk.Add(ids[0]);
            }
            else if (NeighbourProject(sol, abs) is { } pid)
            {
                var id = DocumentId.CreateNewId(pid, abs);
                sol = sol.AddDocument(id, Path.GetFileName(abs), src, filePath: abs);
                walk.Add(id);
            }
        }
        foreach (var rel in goneCs) // deleted or renamed away at the revision: its types would clash with the new place
        {
            var ids = DocumentIds(sol, Path.GetFullPath(Path.Combine(opts.Project, rel)), rel);
            if (ids.Count > 0) sol = sol.RemoveDocuments(ids.ToImmutableArray());
        }
        if (walk.Count == 0) return null;

        var symbols = new Dictionary<string, CodeSymbol>();
        var outs = new Dictionary<string, List<CodeEdge>>();
        var ins = new Dictionary<string, List<CodeEdge>>();
        var comps = new Dictionary<ProjectId, Compilation>();
        foreach (var id in walk)
        {
            var doc = sol.GetDocument(id);
            if (doc == null) continue;
            if (!comps.TryGetValue(id.ProjectId, out var comp))
            {
                var built = await doc.Project.GetCompilationAsync();
                if (built == null) continue;
                comps[id.ProjectId] = comp = built;
            }
            var tree = await doc.GetSyntaxTreeAsync();
            if (tree == null) continue;
            var r = GraphBuilder.WalkFile(comp, tree, opts.Project);
            foreach (var s in r.Symbols) symbols.TryAdd(s.Id, s);
            foreach (var e in r.Edges)
            {
                if (!outs.TryGetValue(e.From, out var o)) outs[e.From] = o = new();
                if (!ins.TryGetValue(e.To, out var i)) ins[e.To] = i = new();
                o.Add(e);
                i.Add(e);
            }
        }
        var g = new CodeGraph
        {
            Source = "rev " + rev, Warnings = Array.Empty<string>(), Symbols = symbols, Out = outs, In = ins, Members = new(),
        };
        if (fixedRev)
            lock (_revGraphs)
            {
                if (_revGraphs.Count >= MaxRevGraphs) _revGraphs.Clear();
                _revGraphs[key] = g;
            }
        return g;
    }

    /// <summary>Documents of the file in the loaded solution (by full path, else by the path's tail).</summary>
    private static List<DocumentId> DocumentIds(Solution sol, string abs, string rel)
    {
        var ids = sol.GetDocumentIdsWithFilePath(abs);
        if (ids.Length > 0) return ids.ToList();
        var tail = "/" + rel.Replace('\\', '/').TrimStart('/');
        var list = new List<DocumentId>();
        foreach (var p in sol.Projects)
            foreach (var d in p.Documents)
                if (d.FilePath != null && d.FilePath.Replace('\\', '/').EndsWith(tail, StringComparison.OrdinalIgnoreCase)) list.Add(d.Id);
        return list;
    }

    /// <summary>Project for a file the folder lacks: the C# project with documents nearest to its folder.</summary>
    private static ProjectId? NeighbourProject(Solution sol, string abs)
    {
        var dir = Split(Path.GetDirectoryName(abs));
        ProjectId? best = null;
        int bestLen = 0;
        foreach (var p in sol.Projects)
        {
            if (p.Language != LanguageNames.CSharp) continue;
            foreach (var d in p.Documents)
            {
                var dd = Split(Path.GetDirectoryName(d.FilePath));
                int n = 0;
                while (n < dir.Length && n < dd.Length && string.Equals(dir[n], dd[n], StringComparison.OrdinalIgnoreCase)) n++;
                if (n > bestLen) { bestLen = n; best = p.Id; }
            }
        }
        return best;

        static string[] Split(string? path) => (path ?? "").Split('\\', '/');
    }
}
