using System.Collections.Concurrent;
using System.Text.Json.Nodes;
using System.Text.RegularExpressions;
using Microsoft.CodeAnalysis;
using Microsoft.CodeAnalysis.CSharp;
using Microsoft.CodeAnalysis.CSharp.Syntax;
using Microsoft.CodeAnalysis.Text;

namespace Focus.Server;

/// <summary>
/// Code under an inactive <c>#if</c> (a symbol the project configuration does not define) is not compiled, so the index
/// has no symbols or links from it. For name lookups this finds the name textually in those regions, to list as
/// "possible" places. Cheap: a file is read from disk only if it holds a <c>#if</c> (remembered per file stamp), and
/// only files that also contain the name are parsed - with their project's parse options, one at a time, nothing kept.
/// </summary>
public static class InactiveCode
{
    private const int MaxHits = 20, MaxMs = 3000;

    // abs path -> (size, mtime, has "#if"): files without conditional code are not read again until they change.
    private static readonly ConcurrentDictionary<string, (long Size, long Mtime, bool HasIf)> Stamps = new(StringComparer.OrdinalIgnoreCase);

    private sealed record Stop(string Name, string At);
    private static volatile Stop? _stop; // a search the time ran out for: the same question goes on from that file

    /// <summary>Hits of the identifier (last part of a dotted name) in disabled code, Partly when the time ran out before the
    /// last file; null while the workspace is not ready.</summary>
    public static async Task<(JsonArray Hits, bool Partly)?> FindAsync(CodeIndex index, string root, string query)
    {
        var name = Identifier(query);
        if (name == null) return (new JsonArray(), false);
        var sol = await index.SolutionAsync(waitMs: 3000);
        if (sol == null) return null;

        // Each file once, with the parse options (defines) of the first project that has it.
        var files = new Dictionary<string, CSharpParseOptions>(StringComparer.OrdinalIgnoreCase);
        foreach (var p in sol.Projects)
        {
            if (p.ParseOptions is not CSharpParseOptions po) continue;
            foreach (var d in p.Documents)
                if (d.FilePath is { Length: > 0 } fp && fp.EndsWith(".cs", StringComparison.OrdinalIgnoreCase)) files.TryAdd(fp, po);
        }

        return await Task.Run<(JsonArray, bool)?>(() =>
        {
            var until = Environment.TickCount64 + MaxMs;
            var partly = false;
            var from = _stop is { } was && was.Name == name ? was.At : "";
            _stop = null;
            var word = new Regex(@"(?<![\w@])" + Regex.Escape(name) + @"(?!\w)", RegexOptions.CultureInvariant);
            var hits = new List<(string File, int Line, string Under, string Text)>();
            foreach (var (path, po) in files.OrderBy(f => f.Key, StringComparer.OrdinalIgnoreCase))
            {
                if (hits.Count >= MaxHits) break;
                if (string.Compare(path, from, StringComparison.OrdinalIgnoreCase) < 0) continue;
                if (Environment.TickCount64 > until) { partly = true; _stop = new Stop(name, path); break; }
                string text;
                try
                {
                    var fi = new FileInfo(path);
                    if (!fi.Exists) continue;
                    long size = fi.Length, mtime = fi.LastWriteTimeUtc.Ticks;
                    if (Stamps.TryGetValue(path, out var s) && s.Size == size && s.Mtime == mtime && !s.HasIf) continue;
                    text = File.ReadAllText(path);
                    var hasIf = text.Contains("#if", StringComparison.Ordinal);
                    Stamps[path] = (size, mtime, hasIf);
                    if (!hasIf || !word.IsMatch(text)) continue;
                }
                catch { continue; }

                var tree = CSharpSyntaxTree.ParseText(text, po, path);
                var rootNode = tree.GetRoot();
                var lines = tree.GetText().Lines;
                var seenLines = new HashSet<int>();
                foreach (var tr in rootNode.DescendantTrivia(descendIntoTrivia: true))
                {
                    if (!tr.IsKind(SyntaxKind.DisabledTextTrivia)) continue;
                    foreach (Match m in word.Matches(tr.ToString()))
                    {
                        var pos = tr.SpanStart + m.Index;
                        var line = lines.GetLineFromPosition(pos).LineNumber;
                        if (!seenLines.Add(line)) continue;
                        var lineText = lines[line].ToString().Trim();
                        if (lineText.StartsWith("//", StringComparison.Ordinal)) continue;
                        if (lineText.Length > 140) lineText = lineText[..140] + "...";
                        hits.Add((GraphBuilder.Rel(root, path), line + 1, Condition(rootNode, pos), lineText));
                        if (hits.Count >= MaxHits) break;
                    }
                    if (hits.Count >= MaxHits) break;
                }
            }
            var arr = new JsonArray();
            foreach (var h in hits)
                arr.Add(new JsonObject { ["file"] = h.File, ["line"] = h.Line, ["under"] = h.Under, ["text"] = h.Text });
            return (arr, partly);
        });
    }

    /// <summary>Adds "possibleInInactiveCode" and a one-line explanation to a lookup answer when there are hits.</summary>
    public static async Task AddToAsync(JsonObject answer, CodeIndex index, string root, string query)
    {
        (JsonArray, bool)? found;
        try { found = await FindAsync(index, root, query); }
        catch { return; } // a hint only: never fail the lookup itself
        if (found is not var (hits, partly))
        {
            answer["inactiveCode"] = "code under inactive #if blocks was not checked: the workspace is still loading";
            return;
        }
        const string Partly = "only a part of the files was checked for it in the time given: ask again to go on";
        if (hits.Count == 0)
        {
            if (partly) answer["inactiveCode"] = "code under inactive #if blocks: " + Partly;
            return;
        }
        answer["possibleInInactiveCode"] = hits;
        answer["inactiveCode"] = $"'{Identifier(query)}' also appears in code under #if blocks inactive in this project " +
            "configuration (not compiled, so absent from the index above): possible callers/uses, matched by name only" +
            (hits.Count >= MaxHits ? $"; first {MaxHits} shown" : partly ? "; " + Partly : "");
    }

    private static string? Identifier(string query)
    {
        var q = query.Trim();
        var cut = q.IndexOfAny(new[] { '(', '<' });
        if (cut >= 0) q = q[..cut];
        q = q.Split('.', StringSplitOptions.RemoveEmptyEntries).LastOrDefault() ?? "";
        return Regex.IsMatch(q, @"^[A-Za-z_]\w*$") ? q : null;
    }

    /// <summary>"#if X" / "#elif X" / "#else of #if X": the innermost branch that holds the position.</summary>
    private static string Condition(SyntaxNode root, int pos)
    {
        var open = new Stack<DirectiveTriviaSyntax>(); // per nesting level: its current branch directive
        for (var d = root.GetFirstDirective(); d != null && d.SpanStart < pos; d = d.GetNextDirective())
        {
            switch (d)
            {
                case IfDirectiveTriviaSyntax: open.Push(d); break;
                case ElifDirectiveTriviaSyntax or ElseDirectiveTriviaSyntax when open.Count > 0: open.Pop(); open.Push(d); break;
                case EndIfDirectiveTriviaSyntax when open.Count > 0: open.Pop(); break;
            }
        }
        if (open.Count == 0) return "#if";
        return open.Peek() switch
        {
            IfDirectiveTriviaSyntax i => $"#if {i.Condition}",
            ElifDirectiveTriviaSyntax e => $"#elif {e.Condition}",
            ElseDirectiveTriviaSyntax els when els.GetRelatedDirectives().FirstOrDefault() is IfDirectiveTriviaSyntax first
                => $"#else of #if {first.Condition}",
            _ => "#else",
        };
    }
}
