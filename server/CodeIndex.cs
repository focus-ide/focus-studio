using System.Collections.Concurrent;
using System.Diagnostics;
using System.Runtime;
using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Text;
using Microsoft.CodeAnalysis;
using Microsoft.CodeAnalysis.CSharp;
using Microsoft.CodeAnalysis.CSharp.Syntax;
using Microsoft.CodeAnalysis.MSBuild;
using Microsoft.CodeAnalysis.Text;

namespace Focus.Server;

public sealed record CodeSymbol(string Id, string Label, string Kind, string? File, int? Line, string? Container, string FullName);

public sealed record CodeEdge(string From, string To, string Kind);

/// <summary>Immutable snapshot of the code graph. A new snapshot is published after every update.</summary>
public sealed class CodeGraph
{
    public required string Source { get; init; }            // "msbuild: X.sln" or "adhoc: N files"
    public required IReadOnlyList<string> Warnings { get; init; }
    public required Dictionary<string, CodeSymbol> Symbols { get; init; }
    public required Dictionary<string, List<CodeEdge>> Out { get; init; }
    public required Dictionary<string, List<CodeEdge>> In { get; init; }
    public required Dictionary<string, List<string>> Members { get; init; } // type id -> member ids
    public int LinksPercent { get; init; } = 100;            // < 100: links (calls, reads, writes) still being indexed
    public IEnumerable<CodeEdge> Edges => Out.Values.SelectMany(l => l);
}

/// <summary>
/// Roslyn index of the project folder. The project is loaded once (MSBuildWorkspace, fallback AdhocWorkspace) and kept
/// in memory; then only changed .cs files are re-read (Solution.WithDocumentText) and re-walked. A .csproj that only names
/// other files than before (Unity, at every new or deleted .cs) is applied to the open workspace. A full reload happens only when
/// something else in a .csproj, or the list of projects in a .sln/.slnx, actually changes. The old workspace is let go before the new
/// one is read, two of a large project would not fit into memory; the graph goes on answering meanwhile.
/// Changes come from a FileSystemWatcher and from the Claude Code edit hook.
/// </summary>
public sealed class CodeIndex : IDisposable
{
    private static readonly string[] SkipDirs =
        { "bin", "obj", ".godot", ".git", "node_modules", "Library", "Temp", "Logs", ".vs", ".idea", "Build", "Builds" };

    private readonly ServerOptions _opts;
    private readonly ILogger _log;
    private readonly bool _readOnly; // self-test: no watcher, MSBuild outputs redirected out of the project

    private readonly SemaphoreSlim _gate = new(1, 1);
    private readonly object _startLock = new();
    private Task? _initial;
    private volatile CodeGraph? _graph;

    // Loaded state: only under _gate.
    private Loaded? _cur;
    private Task? _reload;
    private readonly HashSet<string> _projectsChanged = new(StringComparer.OrdinalIgnoreCase); // project files to be looked at
    private Timer? _quiet;                                                                      // until they are written no more

    private readonly ConcurrentDictionary<string, byte> _pending = new(StringComparer.OrdinalIgnoreCase);
    private FileSystemWatcher? _watcher;
    private Timer? _debounce;
    private DateTime _loadStartUtc;
    private double _loadSec; // how long the last full load took
    private volatile string _status = "not started";
    private volatile int _percent;

    private Task? _verify;              // cache start: background workspace load + re-index of files changed since the cache
    private Task? _links;               // first start: phase 2 (links) in background
    private readonly CancellationTokenSource _linksStop = new(); // a reload makes them needless
    private Timer? _saveTimer;
    private Task? _lastWrite;
    private string _startKind = "";     // "cache" or "full" (self-test output)

    private sealed class Loaded
    {
        public required Workspace? Ws;  // null while the workspace is not open: served from the cache at a start, or a reload is on
        public required Solution? Sol;
        public required GraphStore Store;
        public required Dictionary<string, ProjectId> WalkProject;  // rel path -> project whose compilation walks it
        public required Dictionary<string, ProjectStamp> ProjectStamps; // abs path of .sln/.csproj -> what the load went by (StampOf)
        public readonly HashSet<string> Edited = new(StringComparer.OrdinalIgnoreCase); // files walked since the projects last named theirs
        public required string Source;
        public required List<string> Warnings;
        public List<(Compilation Comp, SyntaxTree Tree)>? LinkItems; // phase 2 work (first start without cache)
        public HashSet<string>? LinksPending;                     // files whose links are not merged yet
        public int LinksPercent = 100;
    }

    public CodeIndex(ServerOptions opts, ILogger<CodeIndex> log) : this(opts, log, false) { }

    private CodeIndex(ServerOptions opts, ILogger log, bool readOnly)
    {
        _opts = opts; _log = log; _readOnly = readOnly;
    }

    public string Status => $"{_percent}% ({_status})";

    /// <summary>For an answer that lacks what only the workspace knows (SolutionAsync was null).</summary>
    public string OpeningNote
    {
        get
        {
            static string Time(double sec) => sec < 90 ? $"{sec:0} s" : $"{sec / 60:0} min";
            return $"the project is being read for {Time((DateTime.UtcNow - _loadStartUtc).TotalSeconds)}" +
                (_loadSec > 0 ? $" (the last time it took {Time(_loadSec)})" : "") + "; the rest of this answer is from the code graph, which is there";
        }
    }

    private DateTime _nextStart; // a failed first load is tried again no sooner

    /// <summary>Start the background load (idempotent; one that failed starts again a while later).</summary>
    public void Start()
    {
        lock (_startLock)
        {
            if (_initial is { IsFaulted: false } || DateTime.UtcNow < _nextStart) return;
            if (!_readOnly && _watcher == null) StartWatcher();
            _nextStart = DateTime.UtcNow.AddSeconds(30);
            _initial = Task.Run(InitialLoadAsync);
        }
    }

    /// <summary>Wait for the index and apply pending file changes.</summary>
    public async Task<CodeGraph> EnsureLoadedAsync()
    {
        Start();
        await _initial!;
        if (!_pending.IsEmpty) await FlushAsync();
        return _graph!;
    }

    /// <summary>For tools: the graph, or a "still loading, N%" message if the first load is not done in time.</summary>
    public async Task<(CodeGraph? Graph, string? Wait)> TryGetAsync(int waitMs = 10000)
    {
        Start();
        var load = _initial!;
        if (!load.IsCompleted) await Task.WhenAny(load, Task.Delay(waitMs));
        if (!load.IsCompleted)
            return (null, $"Code index is loading: {Status}. Try again a bit later.");
        if (load.IsFaulted)
            return (null, $"Code index did not load: {load.Exception!.InnerException?.Message} It is tried again: ask in half a minute.");
        return (await EnsureLoadedAsync(), null);
    }

    /// <summary>
    /// The current Roslyn solution for questions the graph cannot answer (a symbol under the cursor, call sites,
    /// implementations). Pending edits are applied first. Null while the first load or the workspace is not ready in time.
    /// </summary>
    public async Task<Solution?> SolutionAsync(int waitMs = 15000)
    {
        Start();
        var until = DateTime.UtcNow.AddMilliseconds(waitMs);
        if (!_initial!.IsCompleted) await Task.WhenAny(_initial, Task.Delay(waitMs));
        if (!_initial.IsCompleted) return null;
        if (_cur?.Sol == null && (_reload ?? _verify) is { } opening)
        {
            var left = until - DateTime.UtcNow;
            if (left > TimeSpan.Zero) await Task.WhenAny(opening, Task.Delay(left));
        }
        if (!_pending.IsEmpty) await FlushSafeAsync();
        await _gate.WaitAsync();
        try { return _cur?.Sol; }
        finally { _gate.Release(); }
    }

    /// <summary>Explicit signal (Claude Code edit hook): this file was just written.</summary>
    public void NotifyFileChanged(string path)
    {
        string abs;
        try { abs = Path.GetFullPath(path); } catch { return; }
        if (!IsWatched(abs) || IsSkipped(abs)) return;
        _pending[abs] = 0;
        if (_initial is { IsCompleted: true }) _ = FlushSafeAsync();
    }

    public void Dispose()
    {
        _watcher?.Dispose();
        _debounce?.Dispose();
        _quiet?.Dispose();
        _saveTimer?.Dispose();
        try { _lastWrite?.Wait(15000); } catch { } // let a running cache write finish
        _cur?.Ws?.Dispose();
    }

    // ---------- loading ----------

    private async Task InitialLoadAsync()
    {
        var sw = Stopwatch.StartNew();
        SetProgress(0, "reading cache");
        var cached = IndexCache.TryLoad(_opts.Project, out var why);
        if (cached != null)
        {
            await _gate.WaitAsync();
            try
            {
                _cur = new Loaded
                {
                    Ws = null, Sol = null, Store = cached.Store, Source = cached.Source + " (cache)", Warnings = cached.Warnings,
                    WalkProject = new(StringComparer.OrdinalIgnoreCase), ProjectStamps = new(StringComparer.OrdinalIgnoreCase),
                };
                Publish();
            }
            finally { _gate.Release(); }
            _startKind = "cache";
            _loadStartUtc = DateTime.UtcNow;
            SetProgress(100, "ready (cache), checking files");
            _log.LogWarning("Code index: from cache in {Sec:0.0} s: {Symbols} symbols, {Edges} edges",
                sw.Elapsed.TotalSeconds, cached.Store.Symbols.Count, cached.Store.EdgeCount);
            _verify = Task.Run(() => VerifyCacheAsync(cached.Stamps));
            return;
        }

        _log.LogWarning("Code index: full load ({Why})", why);
        _startKind = "full";
        var st = await LoadAllAsync(linksInBackground: true);
        await _gate.WaitAsync();
        try { _cur = st; Publish(); }
        finally { _gate.Release(); }
        _links = Task.Run(async () =>
        {
            try { await LinksAsync(st); }
            catch (Exception ex) { _log.LogWarning("Code index: links failed: {Msg}", ex.Message); }
        });
        await FlushSafeAsync(); // edits that arrived while loading
    }

    /// <summary>Graph is served from the cache: open the workspace, then re-index what changed since the cache was written.
    /// Until it succeeds the graph stays as the cache has it, so a failure is tried again, more and more rarely.</summary>
    private async Task VerifyCacheAsync(Dictionary<string, (long Size, long Mtime)> stamps)
    {
        for (var wait = 30; !await TryVerifyCacheAsync(stamps); wait = Math.Min(wait * 2, 600))
            await Task.Delay(TimeSpan.FromSeconds(wait));
    }

    private async Task<bool> TryVerifyCacheAsync(Dictionary<string, (long Size, long Mtime)> stamps)
    {
        try
        {
            var sw = Stopwatch.StartNew();
            var warnings = new List<string>();
            var projectStamps = StampProjects();
            var (ws, sol, source) = await OpenWorkspaceAsync(warnings);
            StampProjects(projectStamps, sol);
            var walk = WalkMap(sol);

            int changed = 0;
            foreach (var rel in walk.Keys)
            {
                var abs = Path.GetFullPath(Path.Combine(_opts.Project, rel));
                if (GraphBuilder.IsGenerated(abs) || IsSkipped(abs)) continue;
                var fi = new FileInfo(abs);
                if (stamps.TryGetValue(rel, out var s) && fi.Exists && fi.Length == s.Size && fi.LastWriteTimeUtc.Ticks == s.Mtime) continue;
                _pending[abs] = 0; changed++;
            }
            foreach (var rel in stamps.Keys)
                if (!walk.ContainsKey(rel)) { _pending[Path.GetFullPath(Path.Combine(_opts.Project, rel))] = 0; changed++; }

            await _gate.WaitAsync();
            try
            {
                var cur = _cur!;
                cur.Ws = ws; cur.Sol = sol; cur.WalkProject = walk; cur.ProjectStamps = projectStamps;
                cur.Source = source; cur.Warnings = warnings;
                Publish();
            }
            finally { _gate.Release(); }
            _log.LogWarning("Code index: workspace opened in {Sec:0.0} s, {N} file(s) changed since the cache", sw.Elapsed.TotalSeconds, changed);
            VerifyChanged = changed;
            await FlushSafeAsync();
            SetProgress(100, "ready");
            if (changed > 0) { await _gate.WaitAsync(); try { SaveCacheLocked(); } finally { _gate.Release(); } }
            GiveMemoryBack();
            return true;
        }
        catch (Exception ex) { _log.LogWarning("Code index: cache check failed: {Msg}", ex.Message); return false; }
    }

    private int VerifyChanged;

    /// <summary>rel path -> project that walks it (first project wins when a file is in several).</summary>
    private Dictionary<string, ProjectId> WalkMap(Solution sol)
    {
        var map = new Dictionary<string, ProjectId>(StringComparer.OrdinalIgnoreCase);
        foreach (var p in sol.Projects)
            foreach (var d in p.Documents)
                if (d.FilePath is { Length: > 0 } fp) map.TryAdd(GraphBuilder.Rel(_opts.Project, fp), p.Id);
        return map;
    }

    private void SaveCacheLocked()
    {
        if (_cur?.LinksPending != null) return; // links still being indexed: only a complete graph is cached
        if (_cur?.Sol == null) return; // edits wait for the workspace, and the cache would take their files for indexed; it is written after the load
        try
        {
            var sw = Stopwatch.StartNew();
            var bytes = IndexCache.Serialize(_opts.Project, _cur!.Store, _cur.Source.Replace(" (cache)", ""), _cur.Warnings);
            _lastWrite = Task.Run(() =>
            {
                try { IndexCache.Write(_opts.Project, bytes); }
                catch (Exception ex) { _log.LogWarning("Code index: cache write failed: {Msg}", ex.Message); }
            });
            _log.LogWarning("Code index: cache saved, {MB} MB, {Ms} ms", bytes.Length / 1048576, sw.ElapsedMilliseconds);
        }
        catch (Exception ex) { _log.LogWarning("Code index: cache save failed: {Msg}", ex.Message); }
    }

    private const int SaveAfterMs = 10 * 60_000;
    private bool _saveDue;

    /// <summary>After incremental updates: write the cache, once for all the edits of the next minutes (it is written whole;
    /// what it misses is re-indexed at the next start). Caller holds _gate.</summary>
    private void ScheduleSave()
    {
        if (_readOnly || _saveDue) return; // self-test changes files in memory only: such a graph must not be cached
        _saveDue = true;
        _saveTimer ??= new Timer(_ => _ = Task.Run(async () =>
        {
            await _gate.WaitAsync();
            try { _saveDue = false; if (_cur != null) SaveCacheLocked(); } finally { _gate.Release(); }
        }), null, Timeout.Infinite, Timeout.Infinite);
        _saveTimer.Change(SaveAfterMs, Timeout.Infinite);
    }

    private async Task<Loaded> LoadAllAsync(bool linksInBackground = false)
    {
        var sw = Stopwatch.StartNew();
        _loadStartUtc = DateTime.UtcNow;
        var warnings = new List<string>();
        SetProgress(0, "opening projects");

        var projectStamps = StampProjects();
        var (ws, sol, source) = await OpenWorkspaceAsync(warnings);
        StampProjects(projectStamps, sol);

        var projects = sol.Projects.Where(p => p.Language == LanguageNames.CSharp && p.DocumentIds.Count > 0).ToList();
        int compiled = 0;
        SetProgress(30, $"compiling projects 0/{projects.Count}");
        var comps = await Task.WhenAll(projects.Select(p => Task.Run(async () =>
        {
            var c = await p.GetCompilationAsync();
            var n = Interlocked.Increment(ref compiled);
            SetProgress(30 + 20 * n / projects.Count, $"compiling projects {n}/{projects.Count}");
            return (p, c);
        })));

        // Same file may be in several projects (e.g. tests linking sources): the first project walks it.
        var items = new List<(Compilation Comp, SyntaxTree Tree)>();
        var walkProject = new Dictionary<string, ProjectId>(StringComparer.OrdinalIgnoreCase);
        foreach (var (p, c) in comps)
        {
            if (c == null) continue;
            foreach (var t in c.SyntaxTrees)
            {
                if (t.FilePath is { Length: > 0 } fp && walkProject.ContainsKey(GraphBuilder.Rel(_opts.Project, fp))) continue;
                if (t.FilePath is { Length: > 0 }) walkProject[GraphBuilder.Rel(_opts.Project, t.FilePath)] = p.Id;
                if (GraphBuilder.IsGenerated(t.FilePath) || (t.FilePath is { Length: > 0 } && IsSkipped(t.FilePath))) continue;
                items.Add((c, t));
            }
        }

        // Phase 1: declarations only (types, members, nesting, inheritance, field types) - no method bodies are bound.
        var par = new ParallelOptions { MaxDegreeOfParallelism = Math.Max(2, Environment.ProcessorCount / 2) };
        var results = new FileResult?[items.Count];
        int walked = 0;
        Parallel.For(0, items.Count, par, i =>
        {
            try { results[i] = GraphBuilder.WalkFile(items[i].Comp, items[i].Tree, _opts.Project, decls: true, refs: !linksInBackground); }
            catch (Exception ex) { lock (warnings) if (warnings.Count < 20) warnings.Add($"{items[i].Tree.FilePath}: {ex.Message}"); }
            var n = Interlocked.Increment(ref walked);
            if (n % 50 == 0) SetProgress(50 + 50 * n / items.Count, $"{(linksInBackground ? "declarations" : "indexing files")} {n}/{items.Count}");
        });

        var store = new GraphStore();
        foreach (var r in results) if (r != null) store.Merge(r);

        _loadSec = sw.Elapsed.TotalSeconds;
        SetProgress(100, linksInBackground ? "ready, links 0%" : "ready");
        _log.LogWarning("Code index: {Source}: {Files} files, {Symbols} symbols, {Edges} edges, {What} in {Sec:0.0} s",
            source, items.Count, store.Symbols.Count, store.EdgeCount, linksInBackground ? "declarations" : "loaded", sw.Elapsed.TotalSeconds);
        return new Loaded
        {
            Ws = ws, Sol = sol, Store = store, WalkProject = walkProject, ProjectStamps = projectStamps,
            Source = source, Warnings = warnings,
            LinkItems = linksInBackground ? items : null,
            LinksPending = linksInBackground ? items.Select(it => GraphBuilder.Rel(_opts.Project, it.Tree.FilePath)).ToHashSet(StringComparer.OrdinalIgnoreCase) : null,
        };
    }

    /// <summary>
    /// Phase 2 of a first start: links (calls, creations, reads/writes) walked in background and merged in batches;
    /// tools answer from the part that is ready. Files re-indexed by an edit meanwhile are skipped (already complete).
    /// </summary>
    private async Task LinksAsync(Loaded st)
    {
        var sw = Stopwatch.StartNew();
        var items = st.LinkItems!;
        var queue = new ConcurrentQueue<FileResult>();
        int walked = 0;
        var producer = Task.Run(() => Parallel.For(0, items.Count,
            new ParallelOptions { MaxDegreeOfParallelism = Math.Max(2, Environment.ProcessorCount / 2), CancellationToken = _linksStop.Token }, i =>
            {
                try { queue.Enqueue(GraphBuilder.WalkFile(items[i].Comp, items[i].Tree, _opts.Project, decls: false, refs: true)); }
                catch (Exception ex) { lock (st.Warnings) if (st.Warnings.Count < 20) st.Warnings.Add($"{items[i].Tree.FilePath}: {ex.Message}"); }
                Interlocked.Increment(ref walked);
            }));

        async Task MergeAsync()
        {
            if (queue.IsEmpty) return;
            await _gate.WaitAsync();
            try
            {
                if (!ReferenceEquals(_cur, st)) return; // replaced by a full reload
                st.Store.BeginEdit();
                while (queue.TryDequeue(out var r))
                {
                    if (!st.LinksPending!.Remove(r.File)) continue;                      // already re-indexed by an edit
                    if (st.Store.HashOf(r.File) is not { } h || !h.AsSpan().SequenceEqual(r.Hash)) continue;
                    st.Store.Merge(r);
                }
                st.LinksPercent = items.Count == 0 ? 100 : Math.Min(99, 100 * walked / items.Count);
                SetProgress(100, $"ready, links {st.LinksPercent}%");
                Publish();
            }
            finally { _gate.Release(); }
        }

        while (!producer.IsCompleted)
        {
            await Task.WhenAny(producer, Task.Delay(3000));
            await MergeAsync();
        }
        try { await producer; }
        catch (OperationCanceledException) { return; } // a reload began: it reads the links too
        await MergeAsync();

        await _gate.WaitAsync();
        try
        {
            if (!ReferenceEquals(_cur, st)) return;
            st.LinkItems = null;
            st.LinksPending = null;
            st.LinksPercent = 100;
            Publish();
            SaveCacheLocked();
        }
        finally { _gate.Release(); }
        SetProgress(100, "ready");
        _log.LogWarning("Code index: links done in {Sec:0.0} s: {Symbols} symbols, {Edges} edges",
            sw.Elapsed.TotalSeconds, st.Store.Symbols.Count, st.Store.EdgeCount);
        GiveMemoryBack();
    }

    /// <summary>
    /// Unity: own csproj reader (no MSBuild; one project per asmdef with Unity DLL references).
    /// Others: MSBuildWorkspace; if it fails, the same csproj reader; last resort, all .cs as one project.
    /// </summary>
    private async Task<(Workspace, Solution, string)> OpenWorkspaceAsync(List<string> warnings)
    {
        var root = _opts.Project;
        if (CsprojLoader.IsUnityProject(root))
        {
            try
            {
                var u = CsprojLoader.Load(root, Directory.EnumerateFiles(root, "*.csproj").ToList(), true, IsSkipped, warnings);
                if (u != null) return u.Value;
            }
            catch (Exception ex) { warnings.Add("Unity csproj reader failed: " + ex.Message); }
            return OpenAdhoc();
        }

        if (await TryMsBuildAsync(warnings) is { } ms) return ms;
        try
        {
            var sln = Directory.EnumerateFiles(root, "*.sln").Concat(Directory.EnumerateFiles(root, "*.slnx")).FirstOrDefault();
            var files = sln != null ? CsprojLoader.ProjectsOfSolution(sln) : Directory.EnumerateFiles(root, "*.csproj").ToList();
            var x = CsprojLoader.Load(root, files, false, IsSkipped, warnings);
            if (x != null) return x.Value;
        }
        catch (Exception ex) { warnings.Add("csproj reader failed: " + ex.Message); }
        return OpenAdhoc();
    }

    private async Task<(Workspace, Solution, string)?> TryMsBuildAsync(List<string> warnings)
    {
        // Solution at the root wins; otherwise project files at the root.
        string? sln = Directory.EnumerateFiles(_opts.Project, "*.sln").Concat(Directory.EnumerateFiles(_opts.Project, "*.slnx")).FirstOrDefault();
        var projects = sln == null ? Directory.EnumerateFiles(_opts.Project, "*.csproj").ToList() : new List<string>();
        if (sln == null && projects.Count == 0) return null;

        int total = sln != null ? Math.Max(1, CountProjectsInSolution(sln)) : projects.Count, resolved = 0;
        var progress = new LoadProgress(e =>
        {
            if (e.Operation != ProjectLoadOperation.Resolve) return;
            var n = Interlocked.Increment(ref resolved);
            SetProgress(Math.Min(30, 30 * n / total), $"opening projects {n}/{total}");
        });

        MSBuildWorkspace? ws = null;
        try
        {
            ws = MSBuildWorkspace.Create(MsBuildProperties());
            ws.WorkspaceFailed += (_, e) => { lock (warnings) if (warnings.Count < 20) warnings.Add(e.Diagnostic.Message); };
            Solution sol;
            if (sln != null) sol = await ws.OpenSolutionAsync(sln, progress: progress);
            else
            {
                foreach (var p in projects) await ws.OpenProjectAsync(p, progress: progress);
                sol = ws.CurrentSolution;
            }
            int n = sol.Projects.Count(p => p.Language == LanguageNames.CSharp && p.DocumentIds.Count > 0);
            if (n == 0) { ws.Dispose(); return null; }
            return (ws, sol, $"msbuild: {Path.GetFileName(sln ?? projects[0])}, {n} projects");
        }
        catch (Exception ex)
        {
            warnings.Add("MSBuildWorkspace failed: " + ex.Message);
            ws?.Dispose();
            return null;
        }
    }

    private Dictionary<string, string> MsBuildProperties()
    {
        // The index only reads the project: keep the design-time build from writing caches/attribute files.
        var d = new Dictionary<string, string>
        {
            ["GenerateTargetFrameworkAttribute"] = "false",
            ["DisableRarCache"] = "true",
        };
        if (_readOnly)
        {
            // Read-only self-test: nothing may appear inside the project (old-style csproj create obj/, Temp/bin/).
            var tmp = Path.Combine(Path.GetTempPath(), "focus-msbuild", Convert.ToHexString(SHA256.HashData(
                Encoding.UTF8.GetBytes(_opts.Project.ToLowerInvariant())))[..12]) + Path.DirectorySeparatorChar;
            d["BaseIntermediateOutputPath"] = tmp + "obj" + Path.DirectorySeparatorChar;
            d["IntermediateOutputPath"] = tmp + "obj" + Path.DirectorySeparatorChar;
            d["OutputPath"] = tmp + "bin" + Path.DirectorySeparatorChar;
            d["OutDir"] = tmp + "bin" + Path.DirectorySeparatorChar;
        }
        return d;
    }

    private (Workspace, Solution, string) OpenAdhoc()
    {
        var ws = new AdhocWorkspace();
        var pid = ProjectId.CreateNewId("FocusAdhoc");
        var docs = SourceFiles().Select(f => DocumentInfo.Create(
            DocumentId.CreateNewId(pid, f), Path.GetFileName(f),
            loader: new FileTextLoader(f, Encoding.UTF8), filePath: f)).ToList();

        // Framework references from the running runtime; project-specific DLLs are unknown here.
        var tpa = ((string?)AppContext.GetData("TRUSTED_PLATFORM_ASSEMBLIES"))?.Split(Path.PathSeparator) ?? Array.Empty<string>();
        var refs = tpa.Where(p => Path.GetFileName(p).StartsWith("System") || Path.GetFileName(p) is "mscorlib.dll" or "netstandard.dll")
                      .Select(p => (MetadataReference)MetadataReference.CreateFromFile(p)).ToList();

        var info = ProjectInfo.Create(pid, VersionStamp.Create(), "FocusAdhoc", "FocusAdhoc", LanguageNames.CSharp,
            compilationOptions: new CSharpCompilationOptions(OutputKind.DynamicallyLinkedLibrary, allowUnsafe: true),
            parseOptions: new CSharpParseOptions(LanguageVersion.Preview),
            documents: docs, metadataReferences: refs);
        var sol = ws.AddProject(info).Solution;
        return (ws, sol, $"adhoc: {docs.Count} .cs files");
    }

    // ---------- incremental updates ----------

    private async Task FlushSafeAsync()
    {
        try { await FlushAsync(); }
        catch (Exception ex) { _log.LogWarning("Code index update failed: {Msg}", ex.Message); }
    }

    private async Task FlushAsync()
    {
        await _gate.WaitAsync();
        try
        {
            if (_cur?.Sol == null || _pending.IsEmpty) return; // the workspace is not open (cache start, reload): keep pending
            var paths = new List<string>();
            foreach (var k in _pending.Keys) if (_pending.TryRemove(k, out _)) paths.Add(k);

            var sources = new List<(string Abs, SourceText? Text)>();
            foreach (var p in paths)
            {
                if (IsProjectFile(p))
                {
                    if (ProjectChangedLocked(p)) AskReloadLocked(p);
                    continue;
                }
                var (exists, text) = ReadText(p);
                if (exists && text == null) { _log.LogWarning("Code index: cannot read {File}", p); continue; }
                sources.Add((p, text));
            }
            if (sources.Count > 0) await ApplyLockedAsync(sources);
        }
        finally { _gate.Release(); }
    }

    /// <summary>Apply new texts (null = file deleted) to the solution and re-walk only those files; with evenSame also when the text is the
    /// one indexed (what is around it changed). Caller holds _gate.</summary>
    private async Task<int> ApplyLockedAsync(IReadOnlyList<(string Abs, SourceText? Text)> changes, bool evenSame = false)
    {
        var cur = _cur!;
        var sw = Stopwatch.StartNew();
        var sol = cur.Sol!;
        var dirty = new List<(string Rel, DocumentId? Doc)>();

        foreach (var (abs, text) in changes)
        {
            var rel = GraphBuilder.Rel(_opts.Project, abs);
            var ids = sol.GetDocumentIdsWithFilePath(abs);
            if (text == null)
            {
                // Not in the solution but still in the graph: deleted while Focus was closed (cache start).
                if (ids.IsEmpty) { if (cur.Store.HashOf(rel) != null) dirty.Add((rel, null)); continue; }
                sol = sol.RemoveDocuments(ids);
                dirty.Add((rel, null));
            }
            else if (!ids.IsEmpty)
            {
                if (!evenSame && cur.Store.HashOf(rel) is { } h && h.AsSpan().SequenceEqual(Hash(text))) continue; // already indexed
                foreach (var id in ids) sol = sol.WithDocumentText(id, text, PreservationMode.PreserveIdentity);
                var walkId = cur.WalkProject.TryGetValue(rel, out var wp) ? ids.FirstOrDefault(i => i.ProjectId == wp) ?? ids[0] : ids[0];
                dirty.Add((rel, walkId));
                cur.Edited.Add(abs);
            }
            else
            {
                var pid = NamedBy(cur, sol, abs).FirstOrDefault() ?? PickProject(sol, abs);
                if (pid == null) { _log.LogWarning("Code index: {File} is not in any project, skipped", rel); continue; }
                var id = DocumentId.CreateNewId(pid, abs);
                sol = sol.AddDocument(DocumentInfo.Create(id, Path.GetFileName(abs),
                    loader: TextLoader.From(TextAndVersion.Create(text, VersionStamp.Create(), abs)), filePath: abs));
                cur.WalkProject[rel] = pid;
                dirty.Add((rel, id));
                cur.Edited.Add(abs);
            }
        }
        if (dirty.Count == 0) return 0;
        cur.Sol = sol;

        var store = cur.Store;
        store.BeginEdit();
        int before = store.Symbols.Count;
        var removed = new HashSet<string>();
        foreach (var (rel, _) in dirty) removed.UnionWith(store.RemoveFile(rel));
        foreach (var (rel, _) in dirty) cur.LinksPending?.Remove(rel); // now complete: phase 2 skips them

        var comps = new Dictionary<ProjectId, Compilation>();
        foreach (var (rel, docId) in dirty)
        {
            if (docId == null) { cur.WalkProject.Remove(rel); continue; }
            var doc = sol.GetDocument(docId);
            if (doc == null) continue;
            if (!comps.TryGetValue(docId.ProjectId, out var comp))
            {
                comp = await doc.Project.GetCompilationAsync();
                if (comp == null) continue;
                comps[docId.ProjectId] = comp;
            }
            var tree = await doc.GetSyntaxTreeAsync();
            if (tree == null || GraphBuilder.IsGenerated(tree.FilePath)) continue;
            store.Merge(GraphBuilder.WalkFile(comp, tree, _opts.Project));
        }

        // Symbols of these files that no declaration walk re-creates (implicit constructors, record properties...),
        // but that other files referenced: look them up by id in the new compilation.
        foreach (var id in removed)
        {
            if (store.Symbols.ContainsKey(id)) continue;
            foreach (var comp in comps.Values)
            {
                var s = DocumentationCommentId.GetFirstSymbolForDeclarationId(id, comp);
                if (s == null) continue;
                var col = new SymbolCollector(_opts.Project);
                if (col.Add(s) != null) { store.AddSymbols(col.List); break; }
            }
        }
        // Really gone (renamed/deleted): drop links of other files that point to them.
        var gone = removed.Where(id => !store.Symbols.ContainsKey(id)).ToList();
        store.DropDangling(gone);
        Publish();
        ScheduleSave();

        _log.LogWarning("Code index: updated {N} file(s) [{Files}] in {Ms} ms: symbols {Before} -> {After}, {Gone} removed",
            dirty.Count, string.Join(", ", dirty.Take(5).Select(d => d.Rel)), sw.ElapsedMilliseconds,
            before, store.Symbols.Count, gone.Count);
        return dirty.Count;
    }

    /// <summary>Whether a project file is another one than the workspace goes by. One that no loaded project comes from counts only
    /// at the root, where projects are looked for.</summary>
    private bool ProjectChangedLocked(string path)
    {
        path = Path.GetFullPath(path);
        if (!_cur!.ProjectStamps.TryGetValue(path, out var old))
        {
            if (!string.Equals(Path.GetDirectoryName(path), Path.TrimEndingDirectorySeparator(Path.GetFullPath(_opts.Project)), StringComparison.OrdinalIgnoreCase)) return false;
            old = ProjectStamp.None;
        }
        return !StampOf(path).Same(old);
    }

    /// <summary>The projects whose .csproj names this file.</summary>
    private static IEnumerable<ProjectId> NamedBy(Loaded cur, Solution sol, string abs) =>
        sol.Projects.Where(p => ListOf(cur, p)?.Contains(abs) == true).Select(p => p.Id);

    private static HashSet<string>? ListOf(Loaded cur, Project? p) =>
        p?.FilePath is { } f && cur.ProjectStamps.TryGetValue(Path.GetFullPath(f), out var s) ? s.Compile : null;

    /// <summary>Above this a reload: the files are walked here one by one with _gate held, a load walks them on many cores while
    /// the graph answers. So many are a switch of branches, and that seldom leaves the rest of the projects as it was.</summary>
    private const int MaxFilesInPlace = 500;

    /// <summary>Project files that only name other files than before: put these into the projects that name them now, out of those
    /// that do not (a new file was in a guessed one, see PickProject), and walk them. False: a reload is needed.
    /// Caller holds _gate.</summary>
    private async Task<bool> ApplyListsLockedAsync(List<string> projectFiles)
    {
        var cur = _cur!;
        var files = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        foreach (var path in projectFiles.Select(Path.GetFullPath))
        {
            var now = StampOf(path);
            if (!cur.ProjectStamps.TryGetValue(path, out var old) || old.Rest != now.Rest || old.Compile == null || now.Compile == null) return false;
            if (!cur.Sol!.Projects.Any(p => p.FilePath != null && string.Equals(Path.GetFullPath(p.FilePath), path, StringComparison.OrdinalIgnoreCase))) return false; // taken as a DLL
            files.UnionWith(old.Compile.Except(now.Compile, StringComparer.OrdinalIgnoreCase));
            files.UnionWith(now.Compile.Except(old.Compile, StringComparer.OrdinalIgnoreCase));
            cur.ProjectStamps[path] = now;
        }
        if (files.Count + cur.Edited.Count > MaxFilesInPlace) return false;

        var sol = cur.Sol!;
        var walk = new List<(string Abs, SourceText? Text)>();
        var came = false;
        foreach (var f in files)
        {
            var rel = GraphBuilder.Rel(_opts.Project, f);
            var named = File.Exists(f) ? NamedBy(cur, sol, f).ToList() : new();
            foreach (var id in sol.GetDocumentIdsWithFilePath(f))
                if (!named.Remove(id.ProjectId) && ListOf(cur, sol.GetProject(id.ProjectId)) != null) sol = sol.RemoveDocument(id);
            foreach (var pid in named) // those that did not have it
                sol = sol.AddDocument(DocumentInfo.Create(DocumentId.CreateNewId(pid, f), Path.GetFileName(f),
                    loader: new FileTextLoader(f, Encoding.UTF8), filePath: f));

            var ids = sol.GetDocumentIdsWithFilePath(f);
            if (cur.WalkProject.TryGetValue(rel, out var by) && ids.Any(i => i.ProjectId == by)) continue; // walked in a project that still has it
            if (ids.IsEmpty) cur.WalkProject.Remove(rel); else cur.WalkProject[rel] = ids[0].ProjectId;
            if (IsSkipped(f)) continue;
            var (exists, text) = ids.IsEmpty ? (false, null) : ReadText(f);
            if (exists && text == null) return false;
            walk.Add((f, text));
            came |= text != null;
        }
        cur.Sol = sol;
        if (came) // files edited meanwhile may use the new ones, and did not find them in the guessed project
        {
            foreach (var f in cur.Edited.Except(walk.Select(w => w.Abs), StringComparer.OrdinalIgnoreCase))
                if (ReadText(f) is var (exists, text) && (text != null || !exists)) walk.Add((f, text));
        }
        var n = await ApplyLockedAsync(walk, evenSame: true);
        if (came) cur.Edited.Clear();
        _log.LogWarning("Code index: {Projects} name(s) other files, no reload: {Files} of them, {N} walked",
            string.Join(", ", projectFiles.Take(5).Select(p => Path.GetFileName(p))), files.Count, n);
        return true;
    }

    private const int QuietMs = 4000;

    /// <summary>A project file changed: look at them all once they are quiet (Unity writes them one after another).
    /// Until then edits go into the workspace that is there. Caller holds _gate.</summary>
    private void AskReloadLocked(string why)
    {
        _projectsChanged.Add(why);
        _quiet ??= new Timer(_ => _ = StartReloadAsync(), null, Timeout.Infinite, Timeout.Infinite);
        _quiet.Change(QuietMs, Timeout.Infinite);
    }

    private async Task StartReloadAsync()
    {
        await _gate.WaitAsync();
        try
        {
            if (_cur?.Sol == null) return; // one is on: what changes meanwhile is looked at after it
            var changed = _projectsChanged.Where(ProjectChangedLocked).ToList(); // (one caught half written, or changed back, is none)
            _projectsChanged.Clear();
            if (changed.Count == 0) return;
            var done = false;
            try { done = await ApplyListsLockedAsync(changed); }
            catch (Exception ex) { _log.LogWarning("Code index: the files of a project not applied: {Msg}", ex.Message); }
            if (!done) BeginReloadLocked(GraphBuilder.Rel(_opts.Project, changed[0]));
        }
        finally { _gate.Release(); }
    }

    /// <summary>Let the workspace go and read a new one in background. The graph goes on answering; edits wait in _pending, as at
    /// a start from the cache. Caller holds _gate.</summary>
    private void BeginReloadLocked(string why)
    {
        _log.LogWarning("Code index: {File} changed, full reload in background", why);
        var cur = _cur!;
        cur.Ws?.Dispose();
        cur.Ws = null; cur.Sol = null; cur.LinkItems = null;
        _linksStop.Cancel();
        _reload = Task.Run(ReloadAsync);
    }

    /// <summary>A failed load is tried again, more and more rarely; till then the graph stays as it was and edits wait.</summary>
    private async Task ReloadAsync()
    {
        if (_links != null) { await _links; _links = null; } // it holds the old compilations till its last file
        GiveMemoryBack();
        for (var wait = 30; ; wait = Math.Min(wait * 2, 600))
        {
            try
            {
                var st = await LoadAllAsync();
                await _gate.WaitAsync();
                try { _cur = st; Publish(); } finally { _gate.Release(); }
                break;
            }
            catch (Exception ex) { _log.LogWarning("Code index reload failed, tried again in {Sec} s: {Msg}", wait, ex.Message); }
            await Task.Delay(TimeSpan.FromSeconds(wait));
        }
        await FlushSafeAsync(); // edits seen during the reload (unchanged files are skipped by hash)
        await _gate.WaitAsync();
        try { SaveCacheLocked(); } finally { _gate.Release(); }
        GiveMemoryBack();
    }

    /// <summary>After a load, and before the next one: the system gets back what is free, the garbage collector would keep it.</summary>
    private static void GiveMemoryBack()
    {
        GCSettings.LargeObjectHeapCompactionMode = GCLargeObjectHeapCompactionMode.CompactOnce;
        GC.Collect(GC.MaxGeneration, GCCollectionMode.Aggressive, blocking: true, compacting: true);
    }

    private void Publish() => _graph = _cur!.Store.Snapshot(_cur.Source, _cur.Warnings, _cur.LinksPercent);

    private static ProjectId? PickProject(Solution sol, string abs)
    {
        var cs = sol.Projects.Where(p => p.Language == LanguageNames.CSharp).ToList();
        if (cs.Count == 1 && cs[0].FilePath == null) return cs[0].Id; // adhoc
        // Deepest project folder that contains the file; among equals (Unity: all .csproj at the root) the biggest.
        return cs.Where(p => p.FilePath != null && abs.StartsWith(Path.GetDirectoryName(p.FilePath)! + Path.DirectorySeparatorChar, StringComparison.OrdinalIgnoreCase))
                 .OrderByDescending(p => Path.GetDirectoryName(p.FilePath)!.Length)
                 .ThenByDescending(p => p.DocumentIds.Count)
                 .FirstOrDefault()?.Id;
    }

    // ---------- file watching ----------

    private void StartWatcher()
    {
        try
        {
            _debounce = new Timer(_ => _ = FlushSafeAsync(), null, Timeout.Infinite, Timeout.Infinite);
            var w = new FileSystemWatcher(_opts.Project)
            {
                IncludeSubdirectories = true,
                InternalBufferSize = 64 * 1024,
                NotifyFilter = NotifyFilters.FileName | NotifyFilters.LastWrite | NotifyFilters.Size,
            };
            foreach (var f in new[] { "*.cs", "*.csproj", "*.sln", "*.slnx" }) w.Filters.Add(f);
            w.Changed += (_, e) => OnFsEvent(e.FullPath);
            w.Created += (_, e) => OnFsEvent(e.FullPath);
            w.Deleted += (_, e) => OnFsEvent(e.FullPath);
            w.Renamed += (_, e) => { OnFsEvent(e.OldFullPath); OnFsEvent(e.FullPath); };
            w.Error += (_, _) => OnFsOverflow();
            w.EnableRaisingEvents = true;
            _watcher = w;
        }
        catch (Exception ex) { _log.LogWarning("Code index: file watcher failed: {Msg}", ex.Message); }
    }

    private void OnFsEvent(string path)
    {
        if (!IsWatched(path) || IsSkipped(path)) return;
        _pending[path] = 0;
        _debounce?.Change(300, Timeout.Infinite); // coalesce a burst of events
    }

    private int _rescan; // 0 = none, 1 = one runs, 2 = one runs and the files are to be looked at once more

    /// <summary>Watcher buffer overflowed: re-check every source file written since the load (unchanged ones are skipped by
    /// hash). Overflows come in bursts: one scan at a time, for all that came meanwhile.</summary>
    private void OnFsOverflow()
    {
        if (Interlocked.Exchange(ref _rescan, 2) != 0) return;
        _ = Task.Run(async () =>
        {
            do
            {
                await Task.Delay(1000);
                Volatile.Write(ref _rescan, 1);
                try
                {
                    var since = _loadStartUtc.AddSeconds(-2);
                    foreach (var f in SourceFiles())
                        if (File.GetLastWriteTimeUtc(f) > since) _pending[f] = 0;
                }
                catch (Exception ex) { _log.LogWarning("Code index: file scan failed: {Msg}", ex.Message); }
                _debounce?.Change(300, Timeout.Infinite);
            }
            while (Interlocked.CompareExchange(ref _rescan, 0, 1) != 1);
        });
    }

    // ---------- helpers ----------

    private void SetProgress(int percent, string status) { _percent = Math.Clamp(percent, 0, 100); _status = status; }

    private static bool IsProjectFile(string p) =>
        p.EndsWith(".csproj", StringComparison.OrdinalIgnoreCase) || p.EndsWith(".sln", StringComparison.OrdinalIgnoreCase)
        || p.EndsWith(".slnx", StringComparison.OrdinalIgnoreCase);

    private static bool IsWatched(string p) => p.EndsWith(".cs", StringComparison.OrdinalIgnoreCase) || IsProjectFile(p);

    private bool IsSkipped(string abs)
    {
        var rel = Path.GetRelativePath(_opts.Project, abs);
        if (rel.StartsWith("..") || Path.IsPathRooted(rel)) return true;
        var parts = rel.Split(Path.DirectorySeparatorChar, Path.AltDirectorySeparatorChar);
        for (int i = 0; i < parts.Length - 1; i++)
            if (parts[i].StartsWith('.') || SkipDirs.Contains(parts[i], StringComparer.OrdinalIgnoreCase)) return true;
        return false;
    }

    /// <summary>The project files at the root and those a root solution lists, with their stamps. Taken before they are read: one
    /// that is written meanwhile differs afterwards.</summary>
    private Dictionary<string, ProjectStamp> StampProjects()
    {
        var stamps = new Dictionary<string, ProjectStamp>(StringComparer.OrdinalIgnoreCase);
        var solutions = new[] { "*.sln", "*.slnx" }.SelectMany(x => Directory.EnumerateFiles(_opts.Project, x)).ToList();
        foreach (var f in solutions.Concat(Directory.EnumerateFiles(_opts.Project, "*.csproj")))
            stamps[Path.GetFullPath(f)] = StampOf(f);
        foreach (var sln in solutions)
        {
            try { foreach (var f in CsprojLoader.ListedIn(sln)) if (!stamps.ContainsKey(f)) stamps[f] = StampOf(f); }
            catch (IOException) { } // being written: it differs afterwards
        }
        return stamps;
    }

    /// <summary>... and those that were loaded besides (referenced by the others).</summary>
    private static void StampProjects(Dictionary<string, ProjectStamp> stamps, Solution sol)
    {
        foreach (var f in sol.Projects.Select(p => p.FilePath).Append(sol.FilePath).OfType<string>())
            if (!stamps.ContainsKey(Path.GetFullPath(f))) stamps[Path.GetFullPath(f)] = StampOf(f);
    }

    /// <summary>What of a project file the index goes by: of a .sln/.slnx the list of its projects in any order (Unity and IDEs write it
    /// anew with the same ones), of a .csproj see CsprojLoader.Stamp.</summary>
    private static ProjectStamp StampOf(string path)
    {
        try
        {
            return path.EndsWith(".csproj", StringComparison.OrdinalIgnoreCase) ? CsprojLoader.Stamp(path)
                : new ProjectStamp("projects\n" + string.Join('\n', CsprojLoader.ListedIn(path).Order(StringComparer.OrdinalIgnoreCase)), null);
        }
        catch { return ProjectStamp.None; }
    }

    private static int CountProjectsInSolution(string sln)
    {
        try
        {
            var text = File.ReadAllText(sln);
            int n = 0, i = 0;
            while ((i = text.IndexOf(".csproj\"", i, StringComparison.OrdinalIgnoreCase)) >= 0) { n++; i++; }
            return n;
        }
        catch { return 1; }
    }

    private static (bool Exists, SourceText? Text) ReadText(string abs)
    {
        for (int attempt = 0; attempt < 6; attempt++)
        {
            try
            {
                if (!File.Exists(abs)) return (false, null);
                return (true, SourceText.From(File.ReadAllText(abs)));
            }
            catch (FileNotFoundException) { return (false, null); }
            catch (DirectoryNotFoundException) { return (false, null); }
            catch (IOException) { Thread.Sleep(50); } // still being written
            catch (UnauthorizedAccessException) { Thread.Sleep(50); }
        }
        return (true, null);
    }

    internal static byte[] Hash(SourceText text)
    {
        using var h = IncrementalHash.CreateHash(HashAlgorithmName.SHA256);
        var buf = new char[8192];
        for (int pos = 0; pos < text.Length; pos += buf.Length)
        {
            int n = Math.Min(buf.Length, text.Length - pos);
            text.CopyTo(pos, buf, 0, n);
            h.AppendData(MemoryMarshal.AsBytes(buf.AsSpan(0, n)));
        }
        return h.GetHashAndReset();
    }

    private IEnumerable<string> SourceFiles() => EnumerateFiles(_opts.Project, "*.cs");

    private static IEnumerable<string> EnumerateFiles(string root, string pattern)
    {
        var stack = new Stack<string>();
        stack.Push(root);
        while (stack.Count > 0)
        {
            var dir = stack.Pop();
            IEnumerable<string> files, dirs;
            try { files = Directory.EnumerateFiles(dir, pattern); dirs = Directory.EnumerateDirectories(dir); }
            catch { continue; }
            foreach (var f in files) yield return f;
            foreach (var d in dirs)
            {
                var name = Path.GetFileName(d);
                if (name.StartsWith('.') || SkipDirs.Contains(name, StringComparer.OrdinalIgnoreCase)) continue;
                stack.Push(d);
            }
        }
    }

    private sealed class LoadProgress(Action<ProjectLoadProgress> on) : IProgress<ProjectLoadProgress>
    {
        public void Report(ProjectLoadProgress value) => on(value);
    }

    // ---------- self-test (read-only): --project <dir> --index-selftest <file to modify in memory> [--fresh] [--reload] ----------

    public static async Task<int> SelfTestAsync(string[] args)
    {
        string project = Directory.GetCurrentDirectory(), probe = "", inactive = "";
        bool fresh = args.Contains("--fresh");
        for (int i = 0; i < args.Length - 1; i++)
        {
            if (args[i] == "--project") project = Path.GetFullPath(args[++i]);
            else if (args[i] == "--index-selftest") probe = args[++i];
            else if (args[i] == "--inactive") inactive = args[++i];
        }
        using var lf = LoggerFactory.Create(b => b.AddSimpleConsole(o => o.SingleLine = true).SetMinimumLevel(LogLevel.Information));
        using var index = new CodeIndex(new ServerOptions { Project = project }, lf.CreateLogger<CodeIndex>(), readOnly: true);
        Console.WriteLine($"selftest: pid={Environment.ProcessId} project={project} cache={IndexCache.PathFor(project)}");
        if (fresh) IndexCache.Delete(project);

        var sw = Stopwatch.StartNew();
        index.Start();
        async Task<bool> Wait(Task? t, string what)
        {
            if (t == null) return true;
            var limit = Task.Delay(TimeSpan.FromMinutes(5));
            while (!t.IsCompleted && !limit.IsCompleted)
            {
                await Task.WhenAny(t, limit, Task.Delay(15000));
                if (!t.IsCompleted) Console.WriteLine($"selftest: {sw.Elapsed.TotalSeconds:0}s {index.Status}");
            }
            if (t.IsCompleted) { await t; return true; }
            Console.WriteLine($"selftest: {what} NOT done in 5 min, stopped at {index.Status}, memory {MemoryLine()}");
            return false;
        }
        if (!await Wait(index._initial, "first load")) return 2;
        var g = index._graph!;
        Console.WriteLine($"selftest: ready ({index._startKind}) in {sw.Elapsed.TotalSeconds:0.0} s, {g.Source}, {g.Symbols.Count} symbols, {g.Out.Values.Sum(l => l.Count)} edges");
        Console.WriteLine($"selftest: memory when ready {MemoryLine()}");
        if (index._verify != null)
        {
            if (!await Wait(index._verify, "cache check")) return 2;
            Console.WriteLine($"selftest: cache checked in {sw.Elapsed.TotalSeconds:0.0} s total, {index.VerifyChanged} file(s) re-indexed, source {index._graph!.Source}");
        }
        if (index._links != null)
        {
            if (!await Wait(index._links, "links")) return 2;
            var gl = index._graph!;
            Console.WriteLine($"selftest: links done in {sw.Elapsed.TotalSeconds:0.0} s total, {gl.Symbols.Count} symbols, {gl.Out.Values.Sum(l => l.Count)} edges, links {gl.LinksPercent}%");
        }
        g = index._graph!;
        Console.WriteLine($"selftest: calls {GraphBuilder.CallsTotal}, bound {GraphBuilder.CallsResolved}, into UnityEngine.* {GraphBuilder.CallsUnity}");
        Console.WriteLine($"selftest: memory after load {MemoryLine()}");
        foreach (var w in g.Warnings.Take(5)) Console.WriteLine("selftest: warning: " + w);

        if (args.Contains("--reload")) // as after a change of a project file: how much is held meanwhile
        {
            using var me = Process.GetCurrentProcess();
            long Private() { me.Refresh(); return me.PrivateMemorySize64 / 1048576; }
            long before = Private(), least = before, most = 0;
            sw.Restart();
            await index._gate.WaitAsync();
            try { index.BeginReloadLocked("--reload"); } finally { index._gate.Release(); }
            while (!index._reload!.IsCompleted)
            {
                await Task.Delay(50);
                var now = Private();
                if (most == 0 && now <= least) least = now; else most = Math.Max(most, now);
            }
            Console.WriteLine($"selftest: reloaded in {sw.Elapsed.TotalSeconds:0.0} s, private memory {before} MB before, {least} MB with the old workspace gone, {most} MB at most, {Private()} MB after; " +
                $"{index._graph!.Symbols.Count} symbols, {index._graph.Out.Values.Sum(l => l.Count)} edges");
        }

        // Change one file in memory only: add a method that calls an existing parameterless method of the first class.
        var abs = Path.GetFullPath(Path.Combine(project, probe));
        var text = await File.ReadAllTextAsync(abs);
        var root = CSharpSyntaxTree.ParseText(text).GetRoot();
        var cls = root.DescendantNodes().OfType<TypeDeclarationSyntax>().FirstOrDefault(t => t is ClassDeclarationSyntax or StructDeclarationSyntax);
        if (cls == null) { Console.WriteLine("selftest: no class in " + probe); return 3; }
        var callee = cls.Members.OfType<MethodDeclarationSyntax>()
            .FirstOrDefault(m => m.ParameterList.Parameters.Count == 0 && m.TypeParameterList == null);
        var call = callee != null ? $"{callee.Identifier.Text}();" : "";
        var newText = text.Insert(cls.CloseBraceToken.SpanStart, $"    public void FocusProbeMethod() {{ {call} }}\n");

        sw.Restart();
        await index._gate.WaitAsync();
        try { await index.ApplyLockedAsync(new[] { (abs, (SourceText?)SourceText.From(newText)) }); }
        finally { index._gate.Release(); }
        var updMs = sw.ElapsedMilliseconds;
        var g2 = index._graph!;
        var probeSym = g2.Symbols.Values.FirstOrDefault(s => s.Label.EndsWith(".FocusProbeMethod()"));
        var probeEdges = probeSym != null && g2.Out.TryGetValue(probeSym.Id, out var pe) ? string.Join(", ", pe.Select(e => $"{e.Kind} {g2.Symbols[e.To].Label}")) : "";
        Console.WriteLine($"selftest: in-memory update of {probe}: {updMs} ms; probe symbol {(probeSym != null ? "found" : "MISSING")} ({probeSym?.Id}); links: {probeEdges}");
        Console.WriteLine($"selftest: memory after update {MemoryLine()}");
        if (inactive.Length > 0)
        {
            sw.Restart();
            var hits = await InactiveCode.FindAsync(index, project, inactive);
            Console.WriteLine($"selftest: '{inactive}' in inactive #if code: {sw.ElapsedMilliseconds} ms, {hits?.Hits.ToJsonString() ?? "workspace not ready"}");
        }
        return probeSym != null ? 0 : 1;
    }

    private static string MemoryLine()
    {
        GC.Collect(); GC.WaitForPendingFinalizers(); GC.Collect();
        using var p = Process.GetCurrentProcess();
        return $"working set {p.WorkingSet64 / 1048576} MB, private {p.PrivateMemorySize64 / 1048576} MB, managed heap {GC.GetTotalMemory(false) / 1048576} MB";
    }
}

/// <summary>Result of walking one file: symbols it declares or references, and the links it produces.</summary>
internal sealed class FileResult
{
    public required string File;               // project-relative path
    public required byte[] Hash;               // text hash (skip re-index of unchanged text)
    public required List<CodeSymbol> Symbols;  // owner of each symbol = its own File
    public required List<CodeEdge> Edges;      // owner = this file
}

/// <summary>
/// Mutable graph with per-file ownership. Symbols (and their "contains" edge) belong to the file they are declared in;
/// other edges belong to the file whose walk produced them (ref-counted: partial types may produce one edge twice).
/// Published snapshots share dictionaries/lists; BeginEdit makes copy-on-write copies so readers never see a change.
/// </summary>
internal sealed class GraphStore
{
    public Dictionary<string, CodeSymbol> Symbols = new();
    public Dictionary<string, List<CodeEdge>> Out = new(), In = new();
    public Dictionary<string, List<string>> Members = new();

    private sealed class FileContrib
    {
        public readonly List<string> Symbols = new();
        public readonly List<CodeEdge> Edges = new();
        public byte[]? Hash;
    }

    private readonly Dictionary<CodeEdge, int> _refs = new();
    private readonly Dictionary<string, FileContrib> _files = new(StringComparer.OrdinalIgnoreCase);
    private HashSet<object>? _owned;  // lists already copied in this edit; null = fresh build, everything is ours
    private bool _frozen;

    public int EdgeCount => _refs.Count;

    public void BeginEdit()
    {
        Symbols = new(Symbols); Out = new(Out); In = new(In); Members = new(Members);
        _owned = new HashSet<object>(ReferenceEqualityComparer.Instance);
        _frozen = false;
    }

    public CodeGraph Snapshot(string source, IReadOnlyList<string> warnings, int linksPercent = 100)
    {
        _frozen = true;
        return new CodeGraph { Source = source, Warnings = warnings, Symbols = Symbols, Out = Out, In = In, Members = Members, LinksPercent = linksPercent };
    }

    public byte[]? HashOf(string rel) => _files.TryGetValue(rel, out var c) ? c.Hash : null;

    public void Merge(FileResult r)
    {
        AddSymbols(r.Symbols);
        foreach (var e in r.Edges) AddEdge(e, r.File);
        Contrib(r.File).Hash = r.Hash;
    }

    public void AddSymbols(IEnumerable<CodeSymbol> list)
    {
        foreach (var s in list)
        {
            if (Symbols.ContainsKey(s.Id)) continue;
            CheckWritable();
            Symbols[s.Id] = s;
            var owner = s.File ?? "";
            Contrib(owner).Symbols.Add(s.Id);
            if (s.Container != null) AddEdge(new CodeEdge(s.Container, s.Id, "contains"), owner);
        }
    }

    /// <summary>Forget everything the file owns; returns ids of its symbols.</summary>
    public List<string> RemoveFile(string rel)
    {
        if (!_files.Remove(rel, out var c)) return new();
        foreach (var e in c.Edges) RemoveEdge(e);
        foreach (var id in c.Symbols) Symbols.Remove(id);
        return c.Symbols;
    }

    /// <summary>Remove all links to/from symbols that no longer exist.</summary>
    public void DropDangling(IEnumerable<string> ids)
    {
        foreach (var id in ids)
        {
            if (Symbols.ContainsKey(id)) continue;
            var list = new List<CodeEdge>();
            if (In.TryGetValue(id, out var i)) list.AddRange(i);
            if (Out.TryGetValue(id, out var o)) list.AddRange(o);
            foreach (var e in list)
            {
                if (!_refs.Remove(e)) continue;
                Unlink(e);
                // Member declared in another file (partial type) whose container is gone.
                if (e.Kind == "contains" && Symbols.TryGetValue(e.To, out var m) && m.Container == id)
                    Symbols[e.To] = m with { Container = null };
            }
        }
    }

    // ---------- cache (IndexCache): string table + symbols + per-file contributions with stamps ----------

    public void Write(BinaryWriter w, Func<string, (long Size, long Mtime)> stamp)
    {
        var table = new Dictionary<string, int>(StringComparer.Ordinal);
        var list = new List<string>();
        int S(string? s)
        {
            if (s == null) return -1;
            if (!table.TryGetValue(s, out var i)) { i = list.Count; table[s] = i; list.Add(s); }
            return i;
        }

        using var body = new MemoryStream();
        using (var b = new BinaryWriter(body, Encoding.UTF8, leaveOpen: true))
        {
            b.Write(Symbols.Count);
            foreach (var s in Symbols.Values)
            {
                b.Write(S(s.Id)); b.Write(S(s.Label)); b.Write(S(s.Kind)); b.Write(S(s.File));
                b.Write(s.Line ?? -1); b.Write(S(s.Container)); b.Write(S(s.FullName));
            }
            b.Write(_files.Count);
            foreach (var (rel, c) in _files)
            {
                b.Write(S(rel));
                if (c.Hash == null) b.Write(-1); else { b.Write(c.Hash.Length); b.Write(c.Hash); }
                var (size, mtime) = c.Hash != null && rel.Length > 0 ? stamp(rel) : (-1L, -1L);
                b.Write(size); b.Write(mtime);
                b.Write(c.Symbols.Count); foreach (var id in c.Symbols) b.Write(S(id));
                b.Write(c.Edges.Count); foreach (var e in c.Edges) { b.Write(S(e.From)); b.Write(S(e.To)); b.Write(S(e.Kind)); }
            }
        }
        w.Write(list.Count);
        foreach (var s in list) w.Write(s);
        body.Position = 0;
        w.Flush();
        body.CopyTo(w.BaseStream);
    }

    public static GraphStore Read(BinaryReader r, out Dictionary<string, (long Size, long Mtime)> stamps)
    {
        var strings = new string[r.ReadInt32()];
        for (int i = 0; i < strings.Length; i++) strings[i] = r.ReadString();
        string? S() { var i = r.ReadInt32(); return i < 0 ? null : strings[i]; }

        var g = new GraphStore();
        int n = r.ReadInt32();
        g.Symbols = new Dictionary<string, CodeSymbol>(n);
        for (int i = 0; i < n; i++)
        {
            var id = S()!; var label = S()!; var kind = S()!; var file = S();
            var line = r.ReadInt32(); var container = S(); var full = S()!;
            g.Symbols[id] = new CodeSymbol(id, label, kind, file, line < 0 ? null : line, container, full);
        }
        stamps = new Dictionary<string, (long, long)>(StringComparer.OrdinalIgnoreCase);
        for (int f = r.ReadInt32(); f > 0; f--)
        {
            var rel = S()!;
            var hl = r.ReadInt32();
            var hash = hl < 0 ? null : r.ReadBytes(hl);
            long size = r.ReadInt64(), mtime = r.ReadInt64();
            if (hash != null && size >= 0) stamps[rel] = (size, mtime);
            var c = g.Contrib(rel);
            c.Hash = hash;
            for (int k = r.ReadInt32(); k > 0; k--) c.Symbols.Add(S()!);
            for (int k = r.ReadInt32(); k > 0; k--) g.AddEdge(new CodeEdge(S()!, S()!, S()!), rel);
        }
        return g;
    }

    private FileContrib Contrib(string rel)
    {
        if (!_files.TryGetValue(rel, out var c)) _files[rel] = c = new FileContrib();
        return c;
    }

    private void AddEdge(CodeEdge e, string owner)
    {
        Contrib(owner).Edges.Add(e);
        _refs.TryGetValue(e, out var n);
        _refs[e] = n + 1;
        if (n > 0) return;
        Mut(Out, e.From).Add(e);
        Mut(In, e.To).Add(e);
        if (e.Kind == "contains") Mut(Members, e.From).Add(e.To);
    }

    private void RemoveEdge(CodeEdge e)
    {
        if (!_refs.TryGetValue(e, out var n)) return;
        if (n > 1) { _refs[e] = n - 1; return; }
        _refs.Remove(e);
        Unlink(e);
    }

    private void Unlink(CodeEdge e)
    {
        var o = Mut(Out, e.From); o.Remove(e); if (o.Count == 0) Out.Remove(e.From);
        var i = Mut(In, e.To); i.Remove(e); if (i.Count == 0) In.Remove(e.To);
        if (e.Kind == "contains") { var m = Mut(Members, e.From); m.Remove(e.To); if (m.Count == 0) Members.Remove(e.From); }
    }

    private List<T> Mut<T>(Dictionary<string, List<T>> map, string key)
    {
        CheckWritable();
        if (!map.TryGetValue(key, out var l)) { l = new List<T>(); map[key] = l; _owned?.Add(l); return l; }
        if (_owned == null || _owned.Contains(l)) return l;
        l = new List<T>(l);
        map[key] = l;
        _owned.Add(l);
        return l;
    }

    private void CheckWritable()
    {
        if (_frozen) throw new InvalidOperationException("GraphStore: BeginEdit() before changing a published graph.");
    }
}

/// <summary>Turns Roslyn symbols into graph symbols (with their containers).</summary>
internal sealed class SymbolCollector(string root)
{
    private readonly Dictionary<string, CodeSymbol> _map = new();
    public readonly List<CodeSymbol> List = new();

    public string? Add(ISymbol? s)
    {
        s = GraphBuilder.Normalize(s);
        if (s == null || !s.Locations.Any(l => l.IsInSource)) return null;
        // Tuple elements and anonymous type members are not real declarations.
        if (s is INamedTypeSymbol { IsTupleType: true } or INamedTypeSymbol { IsAnonymousType: true }
            || s.ContainingType is { IsTupleType: true } or { IsAnonymousType: true }) return null;
        var id = s.GetDocumentationCommentId();
        if (id == null) return null;
        if (_map.ContainsKey(id)) return id;

        var loc = s.Locations.First(l => l.IsInSource);
        var span = loc.GetLineSpan();
        string? file = string.IsNullOrEmpty(span.Path) ? null : GraphBuilder.Rel(root, span.Path);
        var container = s.ContainingType;
        var label = s is INamedTypeSymbol ? s.Name
            : container != null ? $"{container.Name}.{(s is IMethodSymbol { MethodKind: MethodKind.Constructor } ? container.Name : s.Name)}"
            : s.Name;
        if (s is IMethodSymbol) label += "()";
        var cid = container == null ? null : Add(container);
        var sym = new CodeSymbol(id, label, GraphBuilder.KindOf(s), file, span.StartLinePosition.Line + 1, cid, s.ToDisplayString());
        _map[id] = sym;
        List.Add(sym);
        return id;
    }
}

/// <summary>Walks one syntax tree and collects symbols and edges.</summary>
internal static class GraphBuilder
{
    public static string Rel(string root, string path) => Path.GetRelativePath(root, path).Replace('\\', '/');

    // Diagnostics for the self-test: method calls seen / bound to a symbol / bound into UnityEngine.* assemblies.
    public static long CallsTotal, CallsResolved, CallsUnity;

    public static FileResult WalkFile(Compilation comp, SyntaxTree tree, string root, bool decls = true, bool refs = true)
    {
        var col = new SymbolCollector(root);
        var edges = new HashSet<CodeEdge>();
        string? Add(ISymbol? s) => col.Add(s);

        void Edge(string? from, ISymbol? to, string kind)
        {
            if (from == null) return;
            var tid = Add(to);
            if (tid != null && tid != from) edges.Add(new CodeEdge(from, tid, kind));
        }

        var model = comp.GetSemanticModel(tree);
        var rootNode = tree.GetRoot();

        // Declarations: types, members, inheritance, field/property types.
        foreach (var decl in decls ? rootNode.DescendantNodes() : Enumerable.Empty<SyntaxNode>())
        {
            switch (decl)
            {
                case BaseTypeDeclarationSyntax or DelegateDeclarationSyntax:
                {
                    if (model.GetDeclaredSymbol(decl) is not INamedTypeSymbol t) break;
                    var id = Add(t);
                    if (t.BaseType is { SpecialType: SpecialType.None } bt) Edge(id, bt, "inherits");
                    foreach (var i in t.Interfaces) Edge(id, i, "implements");
                    break;
                }
                case MethodDeclarationSyntax or ConstructorDeclarationSyntax or PropertyDeclarationSyntax
                    or EventDeclarationSyntax or IndexerDeclarationSyntax or OperatorDeclarationSyntax
                    or DestructorDeclarationSyntax or ConversionOperatorDeclarationSyntax:
                {
                    var m = model.GetDeclaredSymbol(decl);
                    var id = Add(m);
                    if (m is IPropertySymbol p) Edge(id, ElementType(p.Type), "holds");
                    if (m is IMethodSymbol { OverriddenMethod: { } om }) Edge(id, om, "overrides");
                    break;
                }
                case VariableDeclaratorSyntax v when v.Parent?.Parent is BaseFieldDeclarationSyntax:
                {
                    var f = model.GetDeclaredSymbol(v);
                    var id = Add(f);
                    if (f is IFieldSymbol fs) Edge(id, ElementType(fs.Type), "holds");
                    if (f is IEventSymbol es) Edge(id, ElementType(es.Type), "holds");
                    break;
                }
            }
        }

        // References: calls, creations, reads/writes of fields and properties.
        foreach (var node in refs ? rootNode.DescendantNodes() : Enumerable.Empty<SyntaxNode>())
        {
            switch (node)
            {
                case InvocationExpressionSyntax inv:
                {
                    var info = model.GetSymbolInfo(inv);
                    var target = info.Symbol ?? info.CandidateSymbols.FirstOrDefault();
                    Interlocked.Increment(ref CallsTotal);
                    if (target != null)
                    {
                        Interlocked.Increment(ref CallsResolved);
                        if (target.ContainingAssembly?.Name.StartsWith("UnityEngine", StringComparison.Ordinal) == true)
                            Interlocked.Increment(ref CallsUnity);
                    }
                    Edge(Add(Enclosing(model, inv)), target, "calls");
                    break;
                }
                case BaseObjectCreationExpressionSyntax oc:
                {
                    var ctor = model.GetSymbolInfo(oc).Symbol as IMethodSymbol;
                    var from = Add(Enclosing(model, oc));
                    if (ctor != null && ctor.Locations.Any(l => l.IsInSource)) Edge(from, ctor, "calls");
                    else Edge(from, ctor?.ContainingType ?? model.GetTypeInfo(oc).Type, "creates");
                    break;
                }
                case IdentifierNameSyntax id:
                {
                    var s = model.GetSymbolInfo(id).Symbol;
                    if (s is not (IFieldSymbol or IPropertySymbol or IEventSymbol)) break;
                    if (s.ContainingType?.TypeKind == TypeKind.Enum) break; // enum values are noise
                    var enc = Enclosing(model, id);
                    if (enc == null || SymbolEqualityComparer.Default.Equals(Normalize(enc), Normalize(s))) break;
                    Edge(Add(enc), s, IsWrite(id) ? "writes" : "reads");
                    break;
                }
            }
        }

        return new FileResult
        {
            File = tree.FilePath is { Length: > 0 } fp ? Rel(root, fp) : "",
            Hash = CodeIndex.Hash(tree.GetText()),
            Symbols = col.List,
            Edges = edges.ToList(),
        };
    }

    internal static bool IsGenerated(string? path) =>
        path != null && (path.EndsWith(".g.cs", StringComparison.OrdinalIgnoreCase)
                         || path.EndsWith(".designer.cs", StringComparison.OrdinalIgnoreCase));

    /// <summary>Unwrap generics/reduced extensions and accessors to the declared symbol.</summary>
    internal static ISymbol? Normalize(ISymbol? s)
    {
        switch (s)
        {
            case IMethodSymbol m:
                if (m.ReducedFrom != null) m = m.ReducedFrom;
                if (m.AssociatedSymbol is IPropertySymbol or IEventSymbol) return Normalize(m.AssociatedSymbol);
                if (m.MethodKind is MethodKind.LambdaMethod or MethodKind.LocalFunction or MethodKind.AnonymousFunction)
                    return Normalize(m.ContainingSymbol);
                return m.OriginalDefinition;
            case INamedTypeSymbol t:
                return t.OriginalDefinition;
            case null:
                return null;
            default:
                return s.OriginalDefinition;
        }
    }

    private static ITypeSymbol? ElementType(ITypeSymbol t)
    {
        // List<Foo>, Foo[], Foo? -> Foo (first source type argument)
        if (t is IArrayTypeSymbol a) return ElementType(a.ElementType);
        if (t is INamedTypeSymbol n && n.IsGenericType)
        {
            if (n.Locations.Any(l => l.IsInSource)) return n;
            foreach (var arg in n.TypeArguments)
                if (ElementType(arg) is { } e && e.Locations.Any(l => l.IsInSource)) return e;
        }
        return t;
    }

    private static ISymbol? Enclosing(SemanticModel model, SyntaxNode node)
    {
        // Field initializers etc: GetEnclosingSymbol returns the field/type.
        var s = model.GetEnclosingSymbol(node.SpanStart);
        return Normalize(s);
    }

    private static bool IsWrite(ExpressionSyntax id)
    {
        SyntaxNode n = id;
        if (n.Parent is MemberAccessExpressionSyntax ma && ma.Name == n) n = ma;
        if (n.Parent is ConditionalAccessExpressionSyntax) return false;
        return n.Parent switch
        {
            AssignmentExpressionSyntax asg => asg.Left == n,
            PrefixUnaryExpressionSyntax { RawKind: (int)SyntaxKind.PreIncrementExpression or (int)SyntaxKind.PreDecrementExpression } => true,
            PostfixUnaryExpressionSyntax { RawKind: (int)SyntaxKind.PostIncrementExpression or (int)SyntaxKind.PostDecrementExpression } => true,
            ArgumentSyntax arg => !arg.RefKindKeyword.IsKind(SyntaxKind.None) && !arg.RefKindKeyword.IsKind(SyntaxKind.InKeyword),
            _ => false,
        };
    }

    internal static string KindOf(ISymbol s) => s switch
    {
        INamedTypeSymbol { TypeKind: TypeKind.Interface } => "interface",
        INamedTypeSymbol { TypeKind: TypeKind.Struct } => "struct",
        INamedTypeSymbol { TypeKind: TypeKind.Enum } => "enum",
        INamedTypeSymbol { TypeKind: TypeKind.Delegate } => "delegate",
        INamedTypeSymbol { IsRecord: true } => "record",
        INamedTypeSymbol => "class",
        IMethodSymbol { MethodKind: MethodKind.Constructor } => "constructor",
        IMethodSymbol => "method",
        IPropertySymbol => "property",
        IFieldSymbol { IsConst: true } => "const",
        IFieldSymbol => "field",
        IEventSymbol => "event",
        _ => s.Kind.ToString().ToLowerInvariant(),
    };
}
