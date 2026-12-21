using System.Security.Cryptography;
using System.Text;

namespace Focus.Server;

/// <summary>Where Focus keeps its data: %APPDATA%/Focus, never inside the project.</summary>
public static class FocusPaths
{
    public static string Root => Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData), "Focus");

    /// <summary>%APPDATA%/Focus/projects/&lt;folder name&gt;-&lt;8 hex of SHA1(lower-case full path)&gt;</summary>
    public static string ProjectDataDir(string project)
    {
        var full = Path.GetFullPath(project).TrimEnd(Path.DirectorySeparatorChar, Path.AltDirectorySeparatorChar);
        var hash = Convert.ToHexString(SHA1.HashData(Encoding.UTF8.GetBytes(full.ToLowerInvariant())))[..8].ToLowerInvariant();
        return Path.Combine(Root, "projects", $"{Path.GetFileName(full)}-{hash}");
    }
}

/// <summary>
/// Code index on disk: the whole graph with per-file ownership plus a stamp (size, write time, text hash) of every
/// indexed file. On start the graph is served from here at once; changed files are re-indexed in background.
/// </summary>
internal static class IndexCache
{
    private const string Magic = "FOCUSIDX";
    private const int Version = 1; // bump when the graph or this layout changes: an old cache is then ignored

    public sealed record Data(GraphStore Store, string Source, List<string> Warnings, Dictionary<string, (long Size, long Mtime)> Stamps);

    private static readonly object WriteLock = new();

    public static string PathFor(string project) => Path.Combine(FocusPaths.ProjectDataDir(project), "index.bin");

    /// <summary>Serialize in memory (caller holds the index lock: the store must not change meanwhile).</summary>
    public static byte[] Serialize(string project, GraphStore store, string source, IReadOnlyList<string> warnings)
    {
        using var ms = new MemoryStream();
        using (var w = new BinaryWriter(ms, Encoding.UTF8, leaveOpen: true))
        {
            w.Write(Magic); w.Write(Version);
            w.Write(Path.GetFullPath(project).ToLowerInvariant());
            w.Write(source);
            w.Write(warnings.Count); foreach (var x in warnings) w.Write(x);
            store.Write(w, rel =>
            {
                try
                {
                    var fi = new FileInfo(Path.Combine(project, rel));
                    return fi.Exists ? (fi.Length, fi.LastWriteTimeUtc.Ticks) : (-1, -1);
                }
                catch { return (-1, -1); }
            });
        }
        return ms.ToArray();
    }

    public static void Write(string project, byte[] bytes)
    {
        var path = PathFor(project);
        Directory.CreateDirectory(Path.GetDirectoryName(path)!);
        lock (WriteLock)
        {
            var tmp = path + ".tmp";
            File.WriteAllBytes(tmp, bytes);
            File.Move(tmp, path, overwrite: true);
        }
    }

    public static Data? TryLoad(string project, out string? why)
    {
        why = null;
        var path = PathFor(project);
        var owner = project;
        // A new thin copy of a branch starts from the main folder's cache (seed.txt = that folder):
        // files the window marked identical keep their stamps, only the differences are re-indexed.
        var seed = Path.Combine(FocusPaths.ProjectDataDir(project), "seed.txt");
        if (!File.Exists(path) && File.Exists(seed))
        {
            owner = File.ReadAllText(seed).Trim();
            path = PathFor(owner);
        }
        if (!File.Exists(path)) { why = "no cache"; return null; }
        try
        {
            using var fs = new FileStream(path, FileMode.Open, FileAccess.Read, FileShare.Read, 1 << 20);
            using var r = new BinaryReader(fs, Encoding.UTF8);
            if (r.ReadString() != Magic || r.ReadInt32() != Version) { why = "cache format changed"; return null; }
            if (r.ReadString() != Path.GetFullPath(owner).ToLowerInvariant()) { why = "cache of another folder"; return null; }
            var source = r.ReadString();
            var warnings = new List<string>();
            for (int n = r.ReadInt32(); n > 0; n--) warnings.Add(r.ReadString());
            var store = GraphStore.Read(r, out var stamps);
            return new Data(store, source, warnings, stamps);
        }
        catch (Exception ex) { why = "cache unreadable: " + ex.Message; return null; }
    }

    public static void Delete(string project)
    {
        try { File.Delete(PathFor(project)); } catch { }
    }
}
