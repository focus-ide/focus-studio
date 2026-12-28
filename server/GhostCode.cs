using System.Runtime.CompilerServices;
using System.Text.Json.Nodes;
using Microsoft.CodeAnalysis;
using Microsoft.CodeAnalysis.CSharp;
using Microsoft.CodeAnalysis.CSharp.Syntax;
using Microsoft.CodeAnalysis.FindSymbols;
using Microsoft.CodeAnalysis.Text;

namespace Focus.Server;

/// <summary>
/// Ghost cards of the change map (C#, Roslyn). A click on a name in a code card asks what it is:
/// GET /code/at?file&amp;line&amp;col&amp;text&amp;word - a call (callee in the same class or another, one definition or several
/// implementations, with their source) or the method's own declaration;
/// GET /code/callers?...&amp;skip&amp;take - the call sites of that method, a page at a time.
/// file is relative to the project; line is 1-based, col is the 0-based offset in the line; text is the line as the card
/// shows it (the card may show another revision: the line is looked up nearby), word is the clicked name.
/// </summary>
public static class GhostCode
{
    private const int MaxDefLines = 60, MaxImpls = 24, MaxTake = 20;

    public static void Map(WebApplication app)
    {
        app.MapGet("/code/at", (HttpContext ctx, CodeIndex index, ServerOptions opts) => Answer(() => AtAsync(index, opts, Query.Of(ctx))));
        app.MapGet("/code/callers", (HttpContext ctx, CodeIndex index, ServerOptions opts) => Answer(() => CallersAsync(index, opts, Query.Of(ctx))));
    }

    private static async Task<IResult> Answer(Func<Task<JsonObject>> f)
    {
        JsonObject o;
        try { o = await f(); }
        catch (Exception ex) { o = None(ex.Message); }
        return Results.Text(o.ToJsonString(), "application/json");
    }

    private sealed record Query(string File, int Line, int Col, string? Text, string? Word, int Skip, int Take)
    {
        public static Query Of(HttpContext ctx)
        {
            var q = ctx.Request.Query;
            int I(string k, int d) => int.TryParse(q[k].ToString(), out var v) ? v : d;
            string? S(string k) => q.TryGetValue(k, out var v) && v.Count > 0 ? v.ToString() : null;
            return new Query(S("file") ?? "", I("line", 1), I("col", 0), S("text"), S("word"), Math.Max(0, I("skip", 0)), Math.Clamp(I("take", 4), 1, MaxTake));
        }
    }

    private static JsonObject None(string? why) => new() { ["kind"] = "none", ["reason"] = why ?? "" };

    private sealed record Spot(Solution Sol, Document Doc, SemanticModel Model, SyntaxToken Token, int Line);

    private static async Task<(Spot? Spot, string? Why)> LocateAsync(CodeIndex index, ServerOptions opts, Query q)
    {
        if (!q.File.EndsWith(".cs", StringComparison.OrdinalIgnoreCase)) return (null, "not C#");
        var sol = await index.SolutionAsync();
        if (sol == null) return (null, "loading");
        var doc = FindDocument(sol, opts.Project, q.File);
        if (doc == null) return (null, "not in the C# projects");
        var text = await doc.GetTextAsync();
        int line = FixLine(text, q.Line, q.Text);
        if (line < 1) return (null, "line not found");
        var tl = text.Lines[line - 1];
        var str = tl.ToString();
        int col = string.IsNullOrEmpty(q.Word) ? q.Col : FixCol(str, q.Col, q.Word);
        var root = await doc.GetSyntaxRootAsync();
        if (root == null || tl.Span.Length == 0) return (null, "not a name");
        var pos = tl.Start + Math.Clamp(col, 0, tl.Span.Length - 1);
        var tok = root.FindToken(pos);
        if (!tok.IsKind(SyntaxKind.IdentifierToken) && pos > tl.Start && root.FindToken(pos - 1) is var t2 && t2.IsKind(SyntaxKind.IdentifierToken)) tok = t2;
        if (!tok.IsKind(SyntaxKind.IdentifierToken)) return (null, "not a name");
        var model = await doc.GetSemanticModelAsync();
        return model == null ? (null, "no semantic model") : (new Spot(sol, doc, model, tok, line), null);
    }

    private static Document? FindDocument(Solution sol, string root, string file)
    {
        string abs;
        try { abs = Path.GetFullPath(Path.IsPathRooted(file) ? file : Path.Combine(root, file)); } catch { return null; }
        var id = sol.GetDocumentIdsWithFilePath(abs).FirstOrDefault();
        if (id != null) return sol.GetDocument(id);
        var tail = "/" + file.Replace('\\', '/').TrimStart('/');
        foreach (var p in sol.Projects)
            foreach (var d in p.Documents)
                if (d.FilePath != null && d.FilePath.Replace('\\', '/').EndsWith(tail, StringComparison.OrdinalIgnoreCase)) return d;
        return null;
    }

    /// <summary>The card's line in the indexed text: the same number if the text matches, else the nearest equal line.</summary>
    private static int FixLine(SourceText text, int line, string? shown)
    {
        int n = text.Lines.Count;
        if (string.IsNullOrWhiteSpace(shown)) return line >= 1 && line <= n ? line : -1;
        var want = shown.Trim();
        bool Eq(int l) => l >= 1 && l <= n && text.Lines[l - 1].ToString().Trim() == want;
        if (Eq(line)) return line;
        for (int d = 1; d <= 400; d++)
        {
            if (Eq(line - d)) return line - d;
            if (Eq(line + d)) return line + d;
        }
        return line >= 1 && line <= n ? line : -1;
    }

    /// <summary>Column of the clicked word: the given one if the word starts there, else its nearest whole-word occurrence.</summary>
    private static int FixCol(string line, int col, string word)
    {
        bool At(int i) => i >= 0 && i + word.Length <= line.Length && string.CompareOrdinal(line, i, word, 0, word.Length) == 0
            && (i == 0 || !IsId(line[i - 1])) && (i + word.Length == line.Length || !IsId(line[i + word.Length]));
        if (At(col)) return col;
        int best = -1;
        for (int i = line.IndexOf(word, StringComparison.Ordinal); i >= 0; i = line.IndexOf(word, i + 1, StringComparison.Ordinal))
            if (At(i) && (best < 0 || Math.Abs(i - col) < Math.Abs(best - col))) best = i;
        return best >= 0 ? best : col;
    }

    private static bool IsId(char c) => char.IsLetterOrDigit(c) || c == '_';

    private static readonly SymbolDisplayFormat SigFormat = new(
        typeQualificationStyle: SymbolDisplayTypeQualificationStyle.NameOnly,
        genericsOptions: SymbolDisplayGenericsOptions.IncludeTypeParameters,
        memberOptions: SymbolDisplayMemberOptions.IncludeParameters | SymbolDisplayMemberOptions.IncludeType,
        parameterOptions: SymbolDisplayParameterOptions.IncludeType | SymbolDisplayParameterOptions.IncludeName | SymbolDisplayParameterOptions.IncludeParamsRefOut,
        miscellaneousOptions: SymbolDisplayMiscellaneousOptions.UseSpecialTypes | SymbolDisplayMiscellaneousOptions.EscapeKeywordIdentifiers);

    private static string Sig(IMethodSymbol m) => m.ToDisplayString(SigFormat);

    private static IMethodSymbol Norm(IMethodSymbol m)
    {
        if (m.ReducedFrom != null) m = m.ReducedFrom;
        m = m.OriginalDefinition;
        return m.PartialImplementationPart ?? m;
    }

    private static bool InSource(ISymbol s) => s.Locations.Any(l => l.IsInSource);

    /// <summary>The method under the click: declared there (own name) or called there.</summary>
    private static (IMethodSymbol? M, bool Decl) MethodAt(Spot s)
    {
        var node = s.Token.Parent;
        if (node is MethodDeclarationSyntax md && md.Identifier == s.Token
            || node is ConstructorDeclarationSyntax cd && cd.Identifier == s.Token
            || node is LocalFunctionStatementSyntax lf && lf.Identifier == s.Token)
            return (s.Model.GetDeclaredSymbol(node) is IMethodSymbol dm ? Norm(dm) : null, true);
        if (node == null) return (null, false);
        // "new Foo(...)": the type name binds to the type - ask the creation expression for its constructor
        for (SyntaxNode? n = node; n is NameSyntax; n = n.Parent)
            if (n.Parent is ObjectCreationExpressionSyntax oc && oc.Type == n) { node = oc; break; }
        var info = s.Model.GetSymbolInfo(node);
        return ((info.Symbol ?? info.CandidateSymbols.FirstOrDefault()) is IMethodSymbol cm ? Norm(cm) : null, false);
    }

    private static async Task<JsonObject> AtAsync(CodeIndex index, ServerOptions opts, Query q)
    {
        var (spot, why) = await LocateAsync(index, opts, q);
        if (spot == null) return None(why);
        var (m, decl) = MethodAt(spot);
        if (m == null) return None("not a method");
        var res = new JsonObject
        {
            ["kind"] = decl ? "decl" : "call", ["name"] = m.MethodKind == MethodKind.Constructor ? m.ContainingType?.Name : m.Name,
            ["sig"] = Sig(m), ["type"] = m.ContainingType?.Name, ["line"] = spot.Line,
        };
        if (decl) return res;
        var here = spot.Model.GetEnclosingSymbol(spot.Token.SpanStart);
        var hereType = here as INamedTypeSymbol ?? here?.ContainingType;
        res["same"] = hereType != null && m.ContainingType != null
            && SymbolEqualityComparer.Default.Equals(hereType.OriginalDefinition, m.ContainingType.OriginalDefinition);
        var (targets, poly) = await TargetsAsync(spot.Sol, m);
        if (poly)
        {
            res["poly"] = true;
            res["iface"] = m.ContainingType?.Name;
            res["ifaceKind"] = m.ContainingType == null ? null : GraphBuilder.KindOf(m.ContainingType);
        }
        var defs = new JsonArray();
        foreach (var t in targets.Take(MaxImpls))
            if (await DefAsync(t, opts.Project) is { } d) defs.Add(d);
        res["defs"] = defs;
        if (defs.Count == 0) res["reason"] = "external";
        return res;
    }

    /// <summary>What a call can land in: an interface member - its implementations; a virtual one - it and its overrides.</summary>
    private static async Task<(List<IMethodSymbol> List, bool Poly)> TargetsAsync(Solution sol, IMethodSymbol m)
    {
        var list = new List<IMethodSymbol>();
        void Add(ISymbol s) { if (s is IMethodSymbol x && InSource(x) && !list.Any(y => SymbolEqualityComparer.Default.Equals(y, Norm(x)))) list.Add(Norm(x)); }
        if (m.ContainingType?.TypeKind == TypeKind.Interface)
        {
            foreach (var s in await SymbolFinder.FindImplementationsAsync(m, sol)) Add(s);
            if (list.Count == 0 && !m.IsAbstract) Add(m); // default interface method
        }
        else if (m.IsAbstract || m.IsVirtual || m.IsOverride)
        {
            if (!m.IsAbstract) Add(m);
            foreach (var s in await SymbolFinder.FindOverridesAsync(m, sol)) Add(s);
        }
        else Add(m);
        return (list, list.Count > 1);
    }

    private static async Task<JsonObject?> DefAsync(IMethodSymbol m, string root)
    {
        var sr = m.DeclaringSyntaxReferences.FirstOrDefault(r => r.SyntaxTree.FilePath is { Length: > 0 });
        if (sr == null) return null;
        var node = await sr.GetSyntaxAsync();
        var tree = sr.SyntaxTree;
        var text = await tree.GetTextAsync();
        var ls = tree.GetLineSpan(node.Span);
        int a = ls.StartLinePosition.Line, end = ls.EndLinePosition.Line, b = Math.Min(end, a + MaxDefLines - 1);
        var lines = new List<string>();
        for (int i = a; i <= b; i++) lines.Add(text.Lines[i].ToString());
        var nameLoc = m.Locations.FirstOrDefault(l => l.IsInSource && l.SourceTree == tree) ?? m.Locations.First(l => l.IsInSource);
        var type = m.ContainingType;
        return new JsonObject
        {
            ["type"] = type?.Name, ["typeKind"] = type == null ? null : GraphBuilder.KindOf(type),
            ["member"] = m.MethodKind == MethodKind.Constructor ? type?.Name : m.Name, ["sig"] = Sig(m),
            ["file"] = GraphBuilder.Rel(root, tree.FilePath), ["line"] = a + 1, ["endLine"] = end + 1,
            ["nameLine"] = nameLoc.GetLineSpan().StartLinePosition.Line + 1,
            ["code"] = string.Join("\n", Dedent(lines, out _)), ["cut"] = end > b,
        };
    }

    private static List<string> Dedent(List<string> lines, out int cut)
    {
        int min = int.MaxValue;
        foreach (var l in lines)
        {
            if (l.Trim().Length == 0) continue;
            int i = 0;
            while (i < l.Length && (l[i] == ' ' || l[i] == '\t')) i++;
            min = Math.Min(min, i);
        }
        cut = min == int.MaxValue ? 0 : min;
        var k = cut;
        return lines.Select(l => l.Length >= k ? l[k..] : l.TrimStart()).ToList();
    }

    // ---------- callers ----------

    private sealed record Site(string Path, int Start, int Length, ISymbol Caller, SyntaxTree Tree);

    // The last callers list (pages of one method follow each other): method id and sorted call sites, by the solution, which
    // it does not keep in memory when the index has let it go.
    private static readonly ConditionalWeakTable<Solution, Callers> LastCallers = new();
    private sealed record Callers(string Key, List<Site> Sites);

    private static async Task<JsonObject> CallersAsync(CodeIndex index, ServerOptions opts, Query q)
    {
        var (spot, why) = await LocateAsync(index, opts, q);
        if (spot == null) return None(why);
        var (m, _) = MethodAt(spot);
        if (m == null) return None("not a method");
        var key = m.GetDocumentationCommentId() ?? m.ToDisplayString();
        List<Site> sites;
        if (LastCallers.TryGetValue(spot.Sol, out var hit) && hit.Key == key) sites = hit.Sites;
        else
        {
            sites = await SitesAsync(spot.Sol, m);
            LastCallers.Clear();
            LastCallers.AddOrUpdate(spot.Sol, new Callers(key, sites));
        }
        var items = new JsonArray();
        foreach (var s in sites.Skip(q.Skip).Take(q.Take)) items.Add(Snippet(s, opts.Project));
        return new JsonObject { ["kind"] = "callers", ["name"] = m.Name, ["total"] = sites.Count, ["skip"] = q.Skip, ["items"] = items };
    }

    /// <summary>Call sites of the method, of the interface members it implements and of the methods it overrides.</summary>
    private static async Task<List<Site>> SitesAsync(Solution sol, IMethodSymbol m)
    {
        var targets = new List<ISymbol> { m };
        if (m.ContainingType is { } t)
            foreach (var i in t.AllInterfaces)
                foreach (var im in i.GetMembers(m.Name).OfType<IMethodSymbol>())
                    if (SymbolEqualityComparer.Default.Equals(t.FindImplementationForInterfaceMember(im)?.OriginalDefinition, m)) targets.Add(im.OriginalDefinition);
        for (var o = m.OverriddenMethod; o != null; o = o.OverriddenMethod) if (InSource(o)) targets.Add(o.OriginalDefinition);
        var seen = new HashSet<(string, int)>();
        var list = new List<Site>();
        foreach (var target in targets)
            foreach (var c in await SymbolFinder.FindCallersAsync(target, sol))
                foreach (var loc in c.Locations)
                {
                    if (!loc.IsInSource || loc.SourceTree is not { } tree) continue;
                    if (!seen.Add((tree.FilePath, loc.SourceSpan.Start))) continue;
                    list.Add(new Site(tree.FilePath, loc.SourceSpan.Start, loc.SourceSpan.Length, GraphBuilder.Normalize(c.CallingSymbol) ?? c.CallingSymbol, tree));
                }
        list.Sort((x, y) => { int c = string.Compare(x.Path, y.Path, StringComparison.OrdinalIgnoreCase); return c != 0 ? c : x.Start.CompareTo(y.Start); });
        return list;
    }

    /// <summary>2-3 lines around a call: the line before (if it says something), the call line, its continuation.</summary>
    private static JsonObject Snippet(Site s, string root)
    {
        var text = s.Tree.GetText();
        var at = text.Lines.GetLinePosition(s.Start);
        int li = at.Line;
        var rows = new List<(int N, string T)>();
        if (li > 0 && text.Lines[li - 1].ToString().Trim().Length > 1) rows.Add((li, text.Lines[li - 1].ToString()));
        int callRow = rows.Count;
        var cur = text.Lines[li].ToString();
        rows.Add((li + 1, cur));
        var tail = cur.TrimEnd();
        if (li + 1 < text.Lines.Count && !(tail.EndsWith(';') || tail.EndsWith('{') || tail.EndsWith('}')))
            rows.Add((li + 2, text.Lines[li + 1].ToString()));
        var ded = Dedent(rows.Select(r => r.T).ToList(), out var cut);
        var arr = new JsonArray();
        for (int i = 0; i < rows.Count; i++) arr.Add(new JsonObject { ["n"] = rows[i].N, ["text"] = ded[i] });
        var caller = s.Caller;
        var type = caller as INamedTypeSymbol ?? caller.ContainingType;
        return new JsonObject
        {
            ["type"] = type?.Name ?? caller.Name, ["typeKind"] = type == null ? null : GraphBuilder.KindOf(type),
            ["member"] = caller is IMethodSymbol { MethodKind: MethodKind.Constructor } ? type?.Name : caller.Name,
            ["file"] = GraphBuilder.Rel(root, s.Path), ["line"] = li + 1,
            ["lines"] = arr, ["hl"] = new JsonObject { ["row"] = callRow, ["from"] = Math.Max(0, at.Character - cut), ["len"] = s.Length },
        };
    }
}
