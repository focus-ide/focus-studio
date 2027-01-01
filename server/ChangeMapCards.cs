using System.Diagnostics;
using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;
using System.Text.RegularExpressions;

namespace Focus.Server;

/// <summary>Cards Claude puts on the map on its own (code, proposals, git diffs) and the sheet persistence per tab.</summary>
public sealed partial class ChangeMap
{
    private readonly List<Change> _extra = new();
    private int _saveGen, _shown;
    private readonly object _saveLock = new();

    // ---------- map_show_code / map_show_proposed ----------

    public string ShowCode(string file, int start, int end, string? title, string? why, string[]? marks)
    {
        var (rel, text, err) = ReadProjectFile(file);
        if (rel == null) return err!;
        var lines = SplitLines(text!);
        (start, end) = ClampRange(start, end, lines.Count);
        var c = Locate(rel, text!, start, "code:", $"{start}-{end}");
        c.Status = "code";
        c.Range = new[] { start, end };
        c.Line = start;
        c.Title = title;
        AddExtra(c, why, marks);
        return $"Shown {c.Label} lines {start}-{end} on the map.";
    }

    public string ShowProposed(string file, int start, int end, string newText, string? title, string? why, string[]? marks)
    {
        var (rel, text, err) = ReadProjectFile(file);
        if (rel == null) return err!;
        var lines = SplitLines(text!);
        (start, end) = ClampRange(start, end, lines.Count);
        var added = SplitLines(newText.Replace("\r\n", "\n"));
        if (newText.Length > 0 && added.Count == 0) added.Add("");

        // Snippet "as is -> as proposed" with some context; numbers are lines of the proposed file.
        const int ctx = 6;
        var rows = new JsonArray();
        for (int i = Math.Max(1, start - ctx); i < start; i++) rows.Add(Row(i, " ", lines[i - 1]));
        for (int i = start; i <= end; i++) rows.Add(Row(null, "-", lines[i - 1]));
        for (int i = 0; i < added.Count; i++) rows.Add(Row(start + i, "+", added[i]));
        int shift = added.Count - (end - start + 1);
        for (int i = end + 1; i <= Math.Min(lines.Count, end + ctx); i++) rows.Add(Row(i + shift, " ", lines[i - 1]));

        var c = Locate(rel, text!, start, "prop:", $"{start}-{end}");
        c.Status = "proposed";
        c.Snippet = rows;
        c.Line = start;
        c.Title = title;
        AddExtra(c, why, marks);
        return $"Proposal for {c.Label} (lines {start}-{end}) shown on the map. The file was not changed.";

        static JsonObject Row(int? n, string op, string t)
        {
            var o = new JsonObject { ["op"] = op, ["text"] = t };
            if (n != null) o["n"] = n;
            return o;
        }
    }

    // ---------- map_show_git ----------

    public string ShowGit(string range)
    {
        range = string.IsNullOrWhiteSpace(range) ? "uncommitted" : range.Trim();
        if (range.StartsWith('-') || range.Contains("..-")) return $"'{range}' is not a commit or a range."; // git would take it for an option
        string[] diffArgs;
        string? textRev, nodeRev, status;
        if (range is "uncommitted" or "working")
        {
            diffArgs = new[] { "diff", "HEAD" }; textRev = null; nodeRev = null; status = null;
        }
        else if (range == "staged")
        {
            diffArgs = new[] { "diff", "--cached" }; textRev = ":"; nodeRev = ":"; status = null;
        }
        else if (range.Contains(".."))
        {
            var parts = range.Split("..", 2);
            var b = parts[1].Length > 0 ? parts[1] : "HEAD";
            diffArgs = new[] { "diff", parts[0], b }; textRev = b; nodeRev = Short(b); status = "past";
        }
        else
        {
            diffArgs = new[] { "show", "--format=", range }; textRev = range; nodeRev = Short(range); status = "past";
        }
        var (code, output) = Git(diffArgs.Concat(new[] { "--relative", "--no-color", "--no-ext-diff", "-U0" }).ToArray());
        if (code != 0) return $"git failed for '{range}': {output.Trim()}";

        var perFile = ParseUnifiedDiff(output);
        // only C# is divided by its text into members; the rest is one card a file
        var texts = textRev == null ? null : GitTexts(textRev, perFile.Where(f => !f.gone && IsCs(f.rel)).Select(f => f.rel).ToList());
        int cards = 0;
        foreach (var (rel, hunks, gone) in perFile)
        {
            var abs = Path.Combine(opts.Project, rel);
            var after = gone || !IsCs(rel) ? "" : texts != null ? texts.GetValueOrDefault(rel) ?? "" : File.Exists(abs) ? ReadText(abs) : "";
            foreach (var c in gone ? new() { DeletedCard(rel, hunks, $"git:{range}:") } : GroupHunks(rel, after, hunks, $"git:{range}:"))
            {
                c.Status = status;
                c.Rev = nodeRev;
                AddExtra(c, null, null, push: false);
                cards++;
            }
        }
        _ = PushAsync();
        _ = Task.Run(RefreshEdgesAsync);
        return cards == 0 ? $"No changes in '{range}'." : $"Shown {cards} cards from {perFile.Count} files ({range}).";
    }

    public string Clear()
    {
        lock (_lock)
        {
            _baseline.Clear(); _byFile.Clear(); _notes.Clear(); _order.Clear(); _extra.Clear(); _groups.Clear(); ClearStoryLocked(); _edges = new();
        }
        _ = PushAsync();
        return "The map is cleared.";
    }

    private static readonly Regex HunkHeader = new(@"^@@ -\d+(?:,\d+)? \+(\d+)(?:,(\d+))? @@", RegexOptions.Compiled);

    private static bool IsCs(string rel) => rel.EndsWith(".cs", StringComparison.OrdinalIgnoreCase);

    /// <summary>Files of a -U0 diff with their hunks; gone = the diff deletes the file (rel is its old path).</summary>
    private static List<(string rel, List<Hunk> hunks, bool gone)> ParseUnifiedDiff(string diff)
    {
        var result = new List<(string, List<Hunk>, bool)>();
        List<Hunk>? cur = null;
        Hunk? h = null;
        var old = "";
        static string Name(string s) { s = s[4..].Trim().Trim('"'); return s.StartsWith("a/") || s.StartsWith("b/") ? s[2..] : s; }
        foreach (var raw in diff.Replace("\r\n", "\n").Split('\n'))
        {
            if (raw.StartsWith("diff ")) { cur = null; h = null; continue; }
            // the two name lines stand before the first hunk; later such a line is a removed "-- x" or an added "++ x"
            if (h == null && raw.StartsWith("--- ")) { old = Name(raw); continue; }
            if (h == null && raw.StartsWith("+++ "))
            {
                var p = Name(raw);
                var gone = p == "/dev/null";
                cur = new List<Hunk>();
                result.Add((gone ? old : p, cur, gone));
                continue;
            }
            if (cur == null) continue;
            var m = HunkHeader.Match(raw);
            if (m.Success)
            {
                int c = int.Parse(m.Groups[1].Value);
                int d = m.Groups[2].Success ? int.Parse(m.Groups[2].Value) : 1;
                h = new Hunk(d == 0 ? c + 1 : c, d, new List<string>());
                cur.Add(h);
            }
            else if (h != null && raw.StartsWith("-")) h.Del.Add(raw[1..]);
        }
        return result.Where(r => r.Item2.Count > 0).ToList();
    }

    private string? Short(string rev)
    {
        var (code, o) = Git(new[] { "rev-parse", "--short", rev });
        return code == 0 ? o.Trim() : rev;
    }

    /// <summary>A git command in the folder. File names come as they are and diffs with a/ and b/, whatever the user's git
    /// settings say; the program a repository may name to watch its files is not started.</summary>
    internal static ProcessStartInfo GitCommand(string dir, params string[] args)
    {
        var psi = new ProcessStartInfo("git")
        {
            WorkingDirectory = dir, RedirectStandardOutput = true, RedirectStandardError = true, UseShellExecute = false,
            StandardOutputEncoding = Encoding.UTF8, StandardErrorEncoding = Encoding.UTF8,
        };
        foreach (var o in new[] { "core.quotePath=false", "diff.mnemonicPrefix=false", "diff.noprefix=false", "core.fsmonitor=false" })
        {
            psi.ArgumentList.Add("-c");
            psi.ArgumentList.Add(o);
        }
        foreach (var a in args) psi.ArgumentList.Add(a);
        return psi;
    }

    private (int code, string output) Git(string[] args)
    {
        try
        {
            using var p = Process.Start(GitCommand(opts.Project, args))!;
            var stdout = p.StandardOutput.ReadToEndAsync();
            var stderr = p.StandardError.ReadToEndAsync();
            if (!p.WaitForExit(30_000))
            {
                try { p.Kill(entireProcessTree: true); } catch { }
                return (-1, $"git {string.Join(' ', args)}: no answer in 30 s");
            }
            return (p.ExitCode, p.ExitCode == 0 ? stdout.Result : stderr.Result + stdout.Result);
        }
        catch (Exception ex) { return (-1, ex.Message); }
    }

    /// <summary>
    /// Texts of many files at one revision (":" = the index) through one `git cat-file --batch` (a process per file costs
    /// ~80 ms). Paths are relative to the project folder. A missing file or a binary one (a NUL inside) is null.
    /// </summary>
    private Dictionary<string, string?> GitTexts(string rev, IReadOnlyList<string> rels)
    {
        var result = new Dictionary<string, string?>(StringComparer.OrdinalIgnoreCase);
        if (rels.Count == 0) return result;
        Process? p = null;
        try
        {
            var psi = GitCommand(opts.Project, "cat-file", "--batch");
            psi.RedirectStandardInput = true;
            p = Process.Start(psi)!;
            _ = p.StandardError.ReadToEndAsync();
            var proc = p;
            // Questions go from another task: git answers while they are still written (both pipes would fill up).
            _ = Task.Run(() =>
            {
                try
                {
                    using var w = new StreamWriter(proc.StandardInput.BaseStream, new UTF8Encoding(false)) { NewLine = "\n" };
                    foreach (var rel in rels) w.WriteLine($"{(rev == ":" ? "" : rev)}:./{rel}");
                }
                catch { } // git gone: the reader stops too
            });
            var o = p.StandardOutput.BaseStream;
            var utf8 = new UTF8Encoding(false);
            foreach (var rel in rels)
            {
                // "<oid> blob <size>\n<content>\n", or "<name> missing\n"
                var head = ReadLine(o);
                if (head == null) break;
                var parts = head.Split(' ');
                if (parts.Length != 3 || !long.TryParse(parts[2], out var size)) { result[rel] = null; continue; }
                var data = new byte[size];
                o.ReadExactly(data);
                o.ReadByte(); // the newline after the content
                var skip = size >= 3 && data[0] == 0xEF && data[1] == 0xBB && data[2] == 0xBF ? 3 : 0; // BOM, as File.ReadAllText
                result[rel] = Array.IndexOf(data, (byte)0) >= 0 ? null : utf8.GetString(data, skip, data.Length - skip);
            }
        }
        catch (Exception ex) { log.LogWarning("git cat-file failed: {Msg}", ex.Message); }
        finally
        {
            if (p != null)
            {
                try { if (!p.WaitForExit(5_000)) p.Kill(entireProcessTree: true); } catch { }
                p.Dispose();
            }
        }
        return result;
    }

    /// <summary>One "\n"-ended ASCII line from a stream (no newline); null at the end.</summary>
    private static string? ReadLine(Stream s)
    {
        var sb = new StringBuilder();
        while (true)
        {
            var b = s.ReadByte();
            if (b < 0) return sb.Length > 0 ? sb.ToString() : null;
            if (b == '\n') return sb.ToString();
            sb.Append((char)b);
        }
    }

    // ---------- helpers ----------

    private (string? rel, string? text, string? error) ReadProjectFile(string file)
    {
        var abs = Path.IsPathRooted(file) ? file : Path.Combine(opts.Project, file);
        var rel = Rel(abs);
        if (rel == null) return (null, null, "File is outside the project.");
        if (!File.Exists(abs)) return (null, null, $"File not found: {rel}");
        return (rel, ReadText(abs), null);
    }

    private static (int, int) ClampRange(int start, int end, int count)
    {
        count = Math.Max(1, count);
        start = Math.Clamp(start, 1, count);
        end = Math.Clamp(end < start ? start : end, start, count);
        return (start, end);
    }

    /// <summary>A card placed at the member (class/method) that contains the line.</summary>
    private static Change Locate(string rel, string text, int line, string prefix, string suffix)
    {
        var c = GroupHunks(rel, text, new List<Hunk> { new(line, 0, new List<string>()) }, prefix)[0];
        return new Change
        {
            Id = c.Id + "@" + suffix, File = c.File, Module = c.Module, ClassKey = c.ClassKey, ClassLabel = c.ClassLabel,
            Label = c.Label, Line = line, SymbolLine = c.SymbolLine,
        };
    }

    private void AddExtra(Change c, string? why, string[]? marks, bool push = true)
    {
        lock (_lock)
        {
            _extra.RemoveAll(x => x.Id == c.Id);
            _extra.Add(c);
            if (why != null || marks != null)
            {
                var note = new Annotation { Why = string.IsNullOrWhiteSpace(why) ? null : why.Trim() };
                if (marks != null) note.Marks = marks.Where(m => !string.IsNullOrWhiteSpace(m)).Distinct().ToList();
                _notes[c.Id] = note;
            }
        }
        if (push)
        {
            _ = PushAsync();
            _ = Task.Run(RefreshEdgesAsync);
        }
    }

    // ---------- persistence: the tab's sheet survives restarts ----------

    private sealed class SavedSheet
    {
        public Dictionary<string, string> Baseline { get; set; } = new();
        public Dictionary<string, List<Change>> ByFile { get; set; } = new();
        public Dictionary<string, Annotation> Notes { get; set; } = new();
        public List<string> Order { get; set; } = new();
        public List<Change> Extra { get; set; } = new();
        public List<MapGroupData> Groups { get; set; } = new();
        public List<StoryChapter> Chapters { get; set; } = new();
        public List<StoryLink> Links { get; set; } = new();
        public List<StoryNote> StoryNotes { get; set; } = new();
        public long StorySeq { get; set; }
        public string Title { get; set; } = "";
        public DateTimeOffset Started { get; set; }
    }

    private string StateFile =>
        Path.Combine(UserProjectDir, "tabs", Regex.Replace(tab, @"[^A-Za-z0-9_-]", "_") + ".json");

    /// <summary>The tab's saved sheet; the registry loads it right after creating the map.</summary>
    public void Load()
    {
        lock (_lock)
        {
            try
            {
                if (File.Exists(StateFile) && JsonSerializer.Deserialize<SavedSheet>(File.ReadAllText(StateFile), UiHub.Json) is { } s)
                {
                    foreach (var kv in s.Baseline) _baseline[kv.Key] = kv.Value;
                    foreach (var kv in s.ByFile) _byFile[kv.Key] = kv.Value;
                    foreach (var kv in s.Notes) _notes[kv.Key] = kv.Value;
                    _order.AddRange(s.Order.Distinct(StringComparer.OrdinalIgnoreCase));
                    _extra.AddRange(s.Extra);
                    if (s.Groups != null) _groups.AddRange(s.Groups);
                    if (s.Chapters != null) _chapters.AddRange(s.Chapters.OrderBy(c => c.Step));
                    if (s.Links != null) _links.AddRange(s.Links);
                    if (s.StoryNotes != null) _storyNotes.AddRange(s.StoryNotes);
                    _storySeq = s.StorySeq;
                    _sheetTitle = s.Title;
                    _sheetStarted = s.Started;
                }
            }
            catch (Exception ex) { log.LogWarning("tab sheet restore failed: {Msg}", ex.Message); }
        }
    }

    /// <summary>A window connected: the first one gets the loaded sheet at once, and git is looked at without waiting for
    /// the next tick.</summary>
    public async Task ShowAsync()
    {
        if (Interlocked.Exchange(ref _shown, 1) == 0)
        {
            await SendGraphAsync();
            _ = Task.Run(RefreshEdgesAsync);
        }
        _ = SyncGitAsync();
    }

    private void ScheduleSave()
    {
        int gen = Interlocked.Increment(ref _saveGen);
        _ = Task.Run(async () =>
        {
            await Task.Delay(500);
            if (gen == _saveGen) SaveNow();
        });
    }

    /// <summary>The sheet to its file, if it changed since it was loaded: written aside and then put in place, so the file
    /// is whole even if the process is stopped meanwhile.</summary>
    public void SaveNow()
    {
        if (_saveGen == 0) return;
        lock (_saveLock)
        {
            try
            {
                string json;
                lock (_lock)
                {
                    json = JsonSerializer.Serialize(new SavedSheet
                    {
                        Baseline = new(_baseline), ByFile = new(_byFile), Notes = new(_notes), Order = new(_order),
                        Extra = new(_extra), Groups = _groups.ToList(),
                        Chapters = _chapters.ToList(), Links = _links.ToList(), StoryNotes = _storyNotes.ToList(), StorySeq = _storySeq, Title = _sheetTitle, Started = _sheetStarted,
                    }, UiHub.Json);
                }
                Directory.CreateDirectory(Path.GetDirectoryName(StateFile)!);
                var tmp = StateFile + ".tmp";
                File.WriteAllText(tmp, json);
                File.Move(tmp, StateFile, overwrite: true);
            }
            catch (Exception ex) { log.LogWarning("tab sheet save failed: {Msg}", ex.Message); }
        }
    }
}
