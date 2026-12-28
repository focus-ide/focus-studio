using System.Collections.Concurrent;
using System.Security.Cryptography;
using System.Text;
using System.Text.RegularExpressions;
using System.Xml.Linq;
using Microsoft.CodeAnalysis;
using Microsoft.CodeAnalysis.CSharp;

namespace Focus.Server;

/// <summary>What the index goes by of a .sln/.slnx/.csproj; Compile: the files a .csproj names, null when it does not name them.</summary>
internal sealed record ProjectStamp(string Rest, HashSet<string>? Compile)
{
    public static readonly ProjectStamp None = new("", null); // not there, or not to be read now

    public bool Same(ProjectStamp o) => Rest == o.Rest && (Compile == null ? o.Compile == null : o.Compile != null && Compile.SetEquals(o.Compile));
}

/// <summary>
/// Opens .csproj files without MSBuild: reads the XML itself (Compile items, DLL references, project references,
/// defines, language version) and builds an AdhocWorkspace with one project per .csproj. This is what Unity-generated
/// projects need (old-style csproj that MSBuildWorkspace cannot open), and the fallback for any project
/// MSBuildWorkspace fails on.
/// </summary>
internal static class CsprojLoader
{
    // One MetadataReference per DLL for the whole process (key: path + size + write time, so a rebuilt DLL is re-read).
    private static readonly ConcurrentDictionary<string, MetadataReference?> RefCache = new(StringComparer.OrdinalIgnoreCase);

    private sealed class Proj
    {
        public required string Path;
        public required string Dir;
        public string Name = "";
        public bool Sdk;
        public string? SdkName;
        public List<string> Compile = new();
        public List<string> CompileRemove = new();
        public bool HasCompileItems;
        public List<string> Refs = new();
        public List<(string Id, string? Version)> Packages = new();
        public List<string> ProjectRefs = new();
        public List<string> Defines = new();
        public string? LangVersion, Nullable, TargetFramework;
        public bool Unsafe;
    }

    public static bool IsUnityProject(string root) =>
        Directory.Exists(Path.Combine(root, "Assets")) && Directory.Exists(Path.Combine(root, "ProjectSettings"))
        && Directory.EnumerateFiles(root, "*.csproj").Any();

    /// <summary>.csproj paths listed in a .sln/.slnx (both formats quote the path), also of those that are not there.</summary>
    public static List<string> ListedIn(string sln)
    {
        var dir = Path.GetDirectoryName(sln)!;
        return Regex.Matches(File.ReadAllText(sln), "\"([^\"]+\\.csproj)\"", RegexOptions.IgnoreCase)
            .Select(m => Path.GetFullPath(Path.Combine(dir, m.Groups[1].Value.Replace('\\', Path.DirectorySeparatorChar))))
            .Distinct(StringComparer.OrdinalIgnoreCase).ToList();
    }

    /// <summary>A .csproj as the index goes by it, in two parts: the files it names, and a hash of the rest (without what is no code:
    /// Unity names shaders and texts there too). Null files, and the hash is of the whole, when they are not simply named: SDK style,
    /// patterns, variables.</summary>
    public static ProjectStamp Stamp(string path)
    {
        var bytes = File.ReadAllBytes(path);
        using var stream = new MemoryStream(bytes);
        var root = XDocument.Load(stream).Root!;
        var compile = root.Descendants().Where(e => e.Name.LocalName == "Compile").ToList();
        if (root.Attribute("Sdk") != null || root.Elements().Any(e => e.Name.LocalName == "Sdk") || compile.Count == 0
            || compile.Any(e => (string?)e.Attribute("Include") is not { } inc || inc.Contains('*') || inc.Contains("$(")))
            return new ProjectStamp(Convert.ToHexString(SHA256.HashData(bytes)), null);

        var dir = Path.GetDirectoryName(Path.GetFullPath(path))!;
        var files = compile.SelectMany(e => ((string)e.Attribute("Include")!).Split(';', StringSplitOptions.TrimEntries | StringSplitOptions.RemoveEmptyEntries))
            .Select(f => Full(dir, f)).ToHashSet(StringComparer.OrdinalIgnoreCase);
        root.Descendants().Where(e => e.Name.LocalName is "Compile" or "None" or "Content" or "Folder").ToList().ForEach(e => e.Remove());
        root.Descendants().Where(e => e.Name.LocalName == "ItemGroup" && !e.HasElements && !e.HasAttributes).ToList().ForEach(e => e.Remove());
        return new ProjectStamp(Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(root.ToString(SaveOptions.DisableFormatting)))), files);
    }

    public static List<string> ProjectsOfSolution(string sln) => ListedIn(sln).Where(File.Exists).ToList();

    /// <param name="skipped">Files the index does not walk (Library/, bin/...). In Unity, a project made only of such
    /// files (a package from Library/PackageCache) is replaced by its compiled DLL from Library/ScriptAssemblies.</param>
    public static (Workspace Ws, Solution Sol, string Source)? Load(string root, IReadOnlyList<string> csprojFiles, bool unity,
        Func<string, bool> skipped, List<string> warnings)
    {
        if (csprojFiles.Count == 0) return null;
        var parsed = new Proj?[csprojFiles.Count];
        Parallel.For(0, csprojFiles.Count, i =>
        {
            try { parsed[i] = Parse(csprojFiles[i]); }
            catch (Exception ex) { lock (warnings) if (warnings.Count < 20) warnings.Add($"{Path.GetFileName(csprojFiles[i])}: {ex.Message}"); }
        });
        var projs = parsed.Where(p => p != null).Select(p => p!).ToList();
        foreach (var p in projs) if (!p.HasCompileItems) p.Compile = DefaultCompileGlob(p, skipped);

        // Unity packages compiled from Library/: use the DLL Unity already built instead of compiling their sources.
        var asDll = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase); // csproj -> dll
        if (unity)
        {
            var sa = Path.Combine(root, "Library", "ScriptAssemblies");
            foreach (var p in projs)
            {
                if (p.Compile.Count == 0 || !p.Compile.All(skipped)) continue;
                var dll = Path.Combine(sa, p.Name + ".dll");
                if (File.Exists(dll)) asDll[p.Path] = dll;
            }
        }

        var frameworkRefs = unity ? new List<MetadataReference>() : FrameworkRefs();
        var ws = new AdhocWorkspace();
        var ids = projs.Where(p => !asDll.ContainsKey(p.Path)).ToDictionary(p => p.Path, p => ProjectId.CreateNewId(p.Name), StringComparer.OrdinalIgnoreCase);
        var infos = new List<ProjectInfo>();
        int missing = 0;
        foreach (var p in projs)
        {
            if (!ids.TryGetValue(p.Path, out var pid)) continue;
            var refs = new List<MetadataReference>(frameworkRefs);
            foreach (var r in p.Refs.Concat(ResolvePackages(p)))
            {
                var m = Reference(r);
                if (m != null) refs.Add(m); else missing++;
            }
            var projRefs = new List<ProjectReference>();
            foreach (var pr in p.ProjectRefs)
            {
                if (ids.TryGetValue(pr, out var other)) projRefs.Add(new ProjectReference(other));
                else if (asDll.TryGetValue(pr, out var dll) && Reference(dll) is { } m) refs.Add(m);
            }

            var lang = LanguageVersion.Preview;
            if (p.LangVersion != null && LanguageVersionFacts.TryParse(p.LangVersion, out var lv)) lang = lv;
            var nullable = p.Nullable?.ToLowerInvariant() switch
            {
                "enable" => NullableContextOptions.Enable,
                "warnings" => NullableContextOptions.Warnings,
                "annotations" => NullableContextOptions.Annotations,
                _ => NullableContextOptions.Disable,
            };
            var docs = p.Compile.Where(File.Exists).Distinct(StringComparer.OrdinalIgnoreCase).Select(f => DocumentInfo.Create(
                DocumentId.CreateNewId(pid, f), Path.GetFileName(f),
                loader: new FileTextLoader(f, Encoding.UTF8), filePath: f)).ToList();

            infos.Add(ProjectInfo.Create(pid, VersionStamp.Create(), p.Name, p.Name, LanguageNames.CSharp,
                filePath: p.Path,
                compilationOptions: new CSharpCompilationOptions(OutputKind.DynamicallyLinkedLibrary,
                    allowUnsafe: p.Unsafe, nullableContextOptions: nullable),
                parseOptions: new CSharpParseOptions(lang, DocumentationMode.None, preprocessorSymbols: p.Defines.Distinct()),
                documents: docs, projectReferences: projRefs, metadataReferences: refs.Distinct()));
        }
        if (infos.Count == 0 || infos.All(i => i.Documents.Count == 0)) { ws.Dispose(); return null; }
        ws.AddSolution(SolutionInfo.Create(SolutionId.CreateNewId(), VersionStamp.Create(), projects: infos));
        if (missing > 0) warnings.Add($"{missing} referenced DLL(s) not found");
        var label = unity ? "unity csproj" : "csproj xml";
        var extra = asDll.Count > 0 ? $", {asDll.Count} packages as DLL" : "";
        return (ws, ws.CurrentSolution, $"{label}: {infos.Count} projects{extra}");
    }

    private static Proj Parse(string path)
    {
        var x = XDocument.Load(path);
        var root = x.Root!;
        var p = new Proj { Path = Path.GetFullPath(path), Dir = Path.GetDirectoryName(Path.GetFullPath(path))! };
        var sdk = (string?)root.Attribute("Sdk");
        p.Sdk = sdk != null || root.Elements().Any(e => e.Name.LocalName == "Sdk");
        p.SdkName = sdk;
        p.Name = Path.GetFileNameWithoutExtension(path);

        foreach (var e in root.Descendants())
        {
            switch (e.Name.LocalName)
            {
                case "AssemblyName" when !e.Value.Contains("$("): p.Name = e.Value.Trim(); break;
                case "LangVersion": p.LangVersion = e.Value.Trim(); break;
                case "Nullable": p.Nullable = e.Value.Trim(); break;
                case "TargetFramework": p.TargetFramework = e.Value.Trim(); break;
                case "TargetFrameworks": p.TargetFramework ??= e.Value.Split(';')[0].Trim(); break;
                case "AllowUnsafeBlocks": p.Unsafe = e.Value.Trim().Equals("true", StringComparison.OrdinalIgnoreCase); break;
                case "DefineConstants":
                    p.Defines.AddRange(e.Value.Split(';', ',').Select(s => s.Trim()).Where(s => s.Length > 0 && !s.Contains("$(")));
                    break;
                case "Compile":
                {
                    if ((string?)e.Attribute("Remove") is { } rm) { p.CompileRemove.Add(rm); break; }
                    if ((string?)e.Attribute("Include") is not { } inc) break;
                    p.HasCompileItems = true;
                    foreach (var part in inc.Split(';'))
                    {
                        var s = part.Trim();
                        if (s.Length == 0 || s.Contains("$(")) continue;
                        if (s.Contains('*')) p.Compile.AddRange(Glob(p.Dir, s));
                        else p.Compile.Add(Full(p.Dir, s));
                    }
                    break;
                }
                case "Reference":
                {
                    var hint = e.Elements().FirstOrDefault(c => c.Name.LocalName == "HintPath")?.Value.Trim();
                    if (hint is { Length: > 0 } && !hint.Contains("$(")) p.Refs.Add(Full(p.Dir, hint));
                    break;
                }
                case "PackageReference":
                {
                    var id = (string?)e.Attribute("Include");
                    var ver = (string?)e.Attribute("Version") ?? e.Elements().FirstOrDefault(c => c.Name.LocalName == "Version")?.Value;
                    if (id != null) p.Packages.Add((id, ver));
                    break;
                }
                case "ProjectReference":
                    if ((string?)e.Attribute("Include") is { } pr && !pr.Contains("$(")) p.ProjectRefs.Add(Full(p.Dir, pr));
                    break;
            }
        }
        if (p.Sdk)
        {
            p.Defines.AddRange(new[] { "DEBUG", "TRACE" });
            if (p.TargetFramework is { } tf && Regex.Match(tf, @"^net(\d+)\.(\d+)") is { Success: true } m)
            {
                int major = int.Parse(m.Groups[1].Value), minor = int.Parse(m.Groups[2].Value);
                p.Defines.Add("NET"); p.Defines.Add($"NET{major}_{minor}");
                for (int v = 5; v <= major; v++) p.Defines.Add($"NET{v}_0_OR_GREATER");
                p.Defines.Add("NETCOREAPP");
            }
            if (sdk?.StartsWith("Godot.NET.Sdk", StringComparison.OrdinalIgnoreCase) == true)
            {
                p.Defines.AddRange(new[] { "GODOT", "GODOT4", "TOOLS" });
                var ver = sdk.Contains('/') ? sdk[(sdk.IndexOf('/') + 1)..] : null;
                p.Packages.Add(("GodotSharp", ver));
            }
        }
        return p;
    }

    private static string Full(string dir, string rel) =>
        Path.GetFullPath(Path.Combine(dir, rel.Replace('\\', Path.DirectorySeparatorChar)));

    /// <summary>SDK-style default: every .cs under the project folder except bin/obj and skipped folders, minus Compile Remove.</summary>
    private static List<string> DefaultCompileGlob(Proj p, Func<string, bool> skipped)
    {
        if (!p.Sdk) return new();
        var removed = p.CompileRemove.SelectMany(r => r.Split(';')).Select(r => r.Trim()).Where(r => r.Length > 0).ToList();
        return Glob(p.Dir, "**/*.cs").Where(f => !skipped(f) && !removed.Any(r => Matches(p.Dir, f, r))).ToList();
    }

    private static IEnumerable<string> Glob(string dir, string pattern)
    {
        pattern = pattern.Replace('\\', '/');
        int star = pattern.IndexOf('*');
        var baseRel = pattern[..star];
        var slash = baseRel.LastIndexOf('/');
        var baseDir = Full(dir, slash < 0 ? "." : baseRel[..(slash + 1)]);
        var rest = pattern[(slash + 1)..];
        if (!Directory.Exists(baseDir)) return Enumerable.Empty<string>();
        var recursive = rest.Contains("**");
        var filePat = rest.Split('/').Last();
        try
        {
            return Directory.EnumerateFiles(baseDir, filePat, recursive ? SearchOption.AllDirectories : SearchOption.TopDirectoryOnly)
                .Where(f => !InBinObj(baseDir, f));
        }
        catch { return Enumerable.Empty<string>(); }
    }

    private static bool InBinObj(string baseDir, string f)
    {
        var rel = Path.GetRelativePath(baseDir, f).Replace('\\', '/');
        return rel.StartsWith("bin/") || rel.StartsWith("obj/") || rel.Contains("/bin/") || rel.Contains("/obj/");
    }

    /// <summary>Simple Remove patterns: "dir/**", "dir/**/*.cs", "file.cs".</summary>
    private static bool Matches(string dir, string file, string pattern)
    {
        var rel = Path.GetRelativePath(dir, file).Replace('\\', '/');
        pattern = pattern.Replace('\\', '/');
        int star = pattern.IndexOf('*');
        if (star < 0) return string.Equals(rel, pattern, StringComparison.OrdinalIgnoreCase);
        return rel.StartsWith(pattern[..star], StringComparison.OrdinalIgnoreCase);
    }

    private static MetadataReference? Reference(string path)
    {
        try
        {
            var fi = new FileInfo(path);
            if (!fi.Exists) return null;
            var key = $"{fi.FullName}|{fi.Length}|{fi.LastWriteTimeUtc.Ticks}";
            return RefCache.GetOrAdd(key, _ =>
            {
                try { return MetadataReference.CreateFromFile(fi.FullName); }
                catch { return null; }
            });
        }
        catch { return null; }
    }

    private static List<MetadataReference> FrameworkRefs()
    {
        var tpa = ((string?)AppContext.GetData("TRUSTED_PLATFORM_ASSEMBLIES"))?.Split(Path.PathSeparator) ?? Array.Empty<string>();
        return tpa.Where(p => Path.GetFileName(p).StartsWith("System") || Path.GetFileName(p) is "mscorlib.dll" or "netstandard.dll")
                  .Select(Reference).Where(r => r != null).Select(r => r!).ToList();
    }

    private static readonly string[] TfmOrder =
        { "net10.0", "net9.0", "net8.0", "net7.0", "net6.0", "net5.0", "netcoreapp3.1", "netstandard2.1", "netstandard2.0", "netstandard1.6" };

    /// <summary>DLLs of PackageReferences from the local NuGet cache (direct packages only; no restore).</summary>
    private static IEnumerable<string> ResolvePackages(Proj p)
    {
        if (p.Packages.Count == 0) yield break;
        var cache = Environment.GetEnvironmentVariable("NUGET_PACKAGES")
                    ?? Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.UserProfile), ".nuget", "packages");
        foreach (var (id, ver) in p.Packages)
        {
            var dir = Path.Combine(cache, id.ToLowerInvariant());
            if (!Directory.Exists(dir)) continue;
            string? vdir = ver != null && Directory.Exists(Path.Combine(dir, ver.ToLowerInvariant())) ? Path.Combine(dir, ver.ToLowerInvariant()) : null;
            vdir ??= Directory.EnumerateDirectories(dir).OrderByDescending(d => Version.TryParse(Path.GetFileName(d).Split('-')[0], out var v) ? v : new Version()).FirstOrDefault();
            if (vdir == null) continue;
            var lib = Path.Combine(vdir, "lib");
            if (!Directory.Exists(lib)) continue;
            var tfm = TfmOrder.Select(t => Path.Combine(lib, t)).FirstOrDefault(Directory.Exists)
                      ?? Directory.EnumerateDirectories(lib).FirstOrDefault();
            if (tfm == null) continue;
            foreach (var dll in Directory.EnumerateFiles(tfm, "*.dll")) yield return dll;
        }
    }
}
