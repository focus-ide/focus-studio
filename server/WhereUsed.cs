using System.Collections.Concurrent;
using System.Text;
using System.Text.RegularExpressions;

namespace Focus.Server;

/// <summary>
/// "Where is this script attached": Unity (MonoBehaviour guid in .prefab/.unity/.asset YAML -> GameObject name) and
/// Godot (.tscn: ext_resource script path -> node path). Built lazily on the first question; per-file results are cached
/// in the Focus data folder with file size and write time, so later questions re-read only changed files.
/// Files are read line by line, nothing big is kept in memory.
/// </summary>
public sealed class WhereUsedIndex
{
    public sealed record Place(string File, string Owner);

    private sealed class FileEntry
    {
        public long Size;
        public long Mtime;
        public List<(string Key, string Owner)> Items = new();
    }

    private static readonly ConcurrentDictionary<string, WhereUsedIndex> All = new(StringComparer.OrdinalIgnoreCase);

    public static WhereUsedIndex For(string root, string kind) =>
        All.GetOrAdd(kind + "|" + Path.GetFullPath(root), _ => new WhereUsedIndex(root, kind));

    private readonly string _root;   // folder whose files are scanned (Unity project or Godot project root)
    private readonly string _kind;   // "unity" | "godot"
    private readonly SemaphoreSlim _gate = new(1, 1);
    private Dictionary<string, FileEntry>? _files;  // rel path -> entry

    private WhereUsedIndex(string root, string kind) { _root = root; _kind = kind; }

    private string CacheFile =>
        Path.Combine(FocusPaths.ProjectDataDir(_root), _kind == "unity" ? "where-used-unity.bin" : "where-used-godot.bin");

    private static readonly string[] UnityExt = { ".prefab", ".unity", ".asset" };
    private static readonly HashSet<string> SkipDirs = new(StringComparer.OrdinalIgnoreCase)
        { "Library", "Temp", "Logs", "obj", "Build", "Builds", "UserSettings", ".git", ".godot", ".import", "node_modules", ".vs", ".idea" };

    /// <summary>All places of a key (Unity: script guid; Godot: res:// path of the script).</summary>
    public async Task<List<Place>> FindAsync(string key, CancellationToken ct = default)
    {
        await _gate.WaitAsync(ct);
        try
        {
            Refresh();
            var result = new List<Place>();
            foreach (var (rel, e) in _files!)
                foreach (var (k, owner) in e.Items)
                    if (string.Equals(k, key, StringComparison.OrdinalIgnoreCase)) result.Add(new Place(rel, owner));
            return result;
        }
        finally { _gate.Release(); }
    }

    private void Refresh()
    {
        _files ??= LoadCache();
        var seen = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        var todo = new List<(string rel, string abs, long size, long mtime)>();
        foreach (var abs in Enumerate())
        {
            var rel = Path.GetRelativePath(_root, abs).Replace('\\', '/');
            seen.Add(rel);
            FileInfo fi;
            try { fi = new FileInfo(abs); } catch { continue; }
            if (_files.TryGetValue(rel, out var old) && old.Size == fi.Length && old.Mtime == fi.LastWriteTimeUtc.Ticks) continue;
            todo.Add((rel, abs, fi.Length, fi.LastWriteTimeUtc.Ticks));
        }
        bool changed = false;
        foreach (var gone in _files.Keys.Where(k => !seen.Contains(k)).ToList()) { _files.Remove(gone); changed = true; }
        if (todo.Count > 0)
        {
            var parsed = new ConcurrentBag<(string rel, FileEntry e)>();
            Parallel.ForEach(todo, new ParallelOptions { MaxDegreeOfParallelism = Math.Max(1, Environment.ProcessorCount / 2) }, t =>
            {
                var e = new FileEntry { Size = t.size, Mtime = t.mtime };
                try { e.Items = _kind == "unity" ? ParseUnity(t.abs) : ParseGodot(t.abs); }
                catch { /* locked or unreadable: try again next time (stamp stays stale) */ e.Mtime = -1; }
                parsed.Add((t.rel, e));
            });
            foreach (var (rel, e) in parsed) _files[rel] = e;
            changed = true;
        }
        if (changed) SaveCache();
    }

    private IEnumerable<string> Enumerate()
    {
        // Unity: Assets (and local Packages); Godot: the whole project folder.
        var roots = new List<string>();
        if (_kind == "unity")
        {
            foreach (var d in new[] { "Assets", "Packages" })
                if (Directory.Exists(Path.Combine(_root, d))) roots.Add(Path.Combine(_root, d));
            if (roots.Count == 0) roots.Add(_root);
        }
        else roots.Add(_root);

        var stack = new Stack<string>(roots);
        while (stack.Count > 0)
        {
            var dir = stack.Pop();
            IEnumerable<string> files, dirs;
            try { files = Directory.EnumerateFiles(dir); dirs = Directory.EnumerateDirectories(dir); }
            catch { continue; }
            foreach (var f in files)
            {
                var ext = Path.GetExtension(f);
                if (_kind == "unity" ? UnityExt.Contains(ext, StringComparer.OrdinalIgnoreCase) : ext.Equals(".tscn", StringComparison.OrdinalIgnoreCase))
                    yield return f;
            }
            foreach (var d in dirs)
                if (!SkipDirs.Contains(Path.GetFileName(d))) stack.Push(d);
        }
    }

    // ---------- Unity YAML ----------

    private static readonly Regex UnityDoc = new(@"^--- !u!(\d+) &(-?\d+)", RegexOptions.Compiled);
    private static readonly Regex FileIdRx = new(@"fileID: (-?\d+)", RegexOptions.Compiled);
    private static readonly Regex GuidRx = new(@"guid: ([0-9a-fA-F]{32})", RegexOptions.Compiled);

    /// <summary>MonoBehaviours of one YAML file: (script guid, GameObject name). ScriptableObject assets give the asset name.</summary>
    private static List<(string, string)> ParseUnity(string path)
    {
        var result = new List<(string, string)>();
        using var r = new StreamReader(path, Encoding.UTF8, true, 1 << 16);
        var first = r.ReadLine();
        if (first == null || !first.StartsWith("%YAML")) return result; // binary serialization: not readable as text

        var goNames = new Dictionary<string, string>();
        var behaviours = new List<(string guid, string go, string? ownName)>();
        string? cls = null, self = null, go = null, guid = null, name = null;
        void Close()
        {
            if (cls == "1" && self != null && name != null) goNames[self] = name;
            else if (cls == "114" && guid != null) behaviours.Add((guid, go ?? "0", name));
        }
        string? line;
        while ((line = r.ReadLine()) != null)
        {
            if (line.StartsWith("--- !u!"))
            {
                Close();
                var m = UnityDoc.Match(line);
                cls = m.Success ? m.Groups[1].Value : null;
                self = m.Success ? m.Groups[2].Value : null;
                go = guid = name = null;
                if (line.EndsWith(" stripped")) cls = null; // part of a nested prefab: its own file lists it
                continue;
            }
            if (cls != "1" && cls != "114") continue;
            if (line.StartsWith("  m_Name: ")) name = line[10..].Trim().Trim('"', '\'');
            else if (cls == "114" && line.StartsWith("  m_GameObject: ")) { var m = FileIdRx.Match(line); if (m.Success) go = m.Groups[1].Value; }
            else if (cls == "114" && line.StartsWith("  m_Script: ")) { var m = GuidRx.Match(line); if (m.Success) guid = m.Groups[1].Value.ToLowerInvariant(); }
        }
        Close();
        foreach (var (g, goId, own) in behaviours)
        {
            var owner = goId != "0" && goNames.TryGetValue(goId, out var n) ? n
                : goId == "0" ? (string.IsNullOrEmpty(own) ? Path.GetFileNameWithoutExtension(path) : own) + " (asset)"
                : "(added to an object of a prefab instance)";
            result.Add((g, owner));
        }
        return result;
    }

    // ---------- Godot .tscn ----------

    private static readonly Regex ExtRes = new(@"^\[ext_resource\b(.*)\]", RegexOptions.Compiled);
    private static readonly Regex Attr = new(@"(\w+)=(""[^""]*""|[^\s\]]+)", RegexOptions.Compiled);
    private static readonly Regex NodeHead = new(@"^\[node\b(.*)\]", RegexOptions.Compiled);
    private static readonly Regex ScriptLine = new(@"^script\s*=\s*ExtResource\(\s*""?([^"")\s]+)""?\s*\)", RegexOptions.Compiled);

    private static Dictionary<string, string> Attrs(string s)
    {
        var d = new Dictionary<string, string>();
        foreach (Match m in Attr.Matches(s)) d[m.Groups[1].Value] = m.Groups[2].Value.Trim('"');
        return d;
    }

    /// <summary>Nodes of one scene with a script: (res:// path of the script, node path in the scene).</summary>
    private static List<(string, string)> ParseGodot(string path)
    {
        var result = new List<(string, string)>();
        var scripts = new Dictionary<string, string>(); // ext_resource id -> res path
        string? node = null;
        using var r = new StreamReader(path, Encoding.UTF8, true, 1 << 16);
        string? line;
        while ((line = r.ReadLine()) != null)
        {
            if (line.StartsWith("[ext_resource"))
            {
                var m = ExtRes.Match(line);
                if (!m.Success) continue;
                var a = Attrs(m.Groups[1].Value);
                if (a.TryGetValue("id", out var id) && a.TryGetValue("path", out var p)) scripts[id] = p;
                continue;
            }
            if (line.StartsWith("["))
            {
                node = null;
                var m = NodeHead.Match(line);
                if (!m.Success) continue;
                var a = Attrs(m.Groups[1].Value);
                var name = a.GetValueOrDefault("name", "?");
                node = !a.TryGetValue("parent", out var parent) ? name : parent == "." ? name : parent + "/" + name;
                if (a.TryGetValue("type", out var type)) node += $" ({type})";
                continue;
            }
            if (node != null && line.StartsWith("script"))
            {
                var m = ScriptLine.Match(line);
                if (m.Success && scripts.TryGetValue(m.Groups[1].Value, out var res)) result.Add((res, node));
            }
        }
        return result;
    }

    // ---------- cache on disk ----------

    private const string Magic = "FOCUSWU";
    private const int Version = 1;

    private Dictionary<string, FileEntry> LoadCache()
    {
        var files = new Dictionary<string, FileEntry>(StringComparer.OrdinalIgnoreCase);
        try
        {
            if (!File.Exists(CacheFile)) return files;
            using var fs = new FileStream(CacheFile, FileMode.Open, FileAccess.Read, FileShare.Read, 1 << 16);
            using var r = new BinaryReader(fs, Encoding.UTF8);
            if (r.ReadString() != Magic || r.ReadInt32() != Version) return files;
            for (int n = r.ReadInt32(); n > 0; n--)
            {
                var rel = r.ReadString();
                var e = new FileEntry { Size = r.ReadInt64(), Mtime = r.ReadInt64() };
                for (int k = r.ReadInt32(); k > 0; k--) e.Items.Add((r.ReadString(), r.ReadString()));
                files[rel] = e;
            }
        }
        catch { files.Clear(); }
        return files;
    }

    private void SaveCache()
    {
        try
        {
            Directory.CreateDirectory(Path.GetDirectoryName(CacheFile)!);
            var tmp = CacheFile + ".tmp";
            using (var fs = new FileStream(tmp, FileMode.Create, FileAccess.Write, FileShare.None, 1 << 16))
            using (var w = new BinaryWriter(fs, Encoding.UTF8))
            {
                w.Write(Magic); w.Write(Version);
                w.Write(_files!.Count);
                foreach (var (rel, e) in _files)
                {
                    w.Write(rel); w.Write(e.Size); w.Write(e.Mtime);
                    w.Write(e.Items.Count);
                    foreach (var (k, o) in e.Items) { w.Write(k); w.Write(o); }
                }
            }
            File.Move(tmp, CacheFile, overwrite: true);
        }
        catch { /* no writable app data: the index stays in memory */ }
    }
}
