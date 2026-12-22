using System.Text.Json;
using System.Text.Json.Nodes;

namespace Focus.Server;

/// <summary>
/// The map always holds the branch's uncommitted work from git (not only edits caught by hooks):
/// cards per member for working tree vs HEAD, plus a node per changed file with its diffs by section.
/// </summary>
public sealed partial class ChangeMap
{
    private sealed record FileDiffs(string Status, bool Binary, List<Hunk>? Unstaged, List<Hunk>? Staged, List<Hunk>? Branch);

    private Dictionary<string, FileDiffs> _gitFiles = new(StringComparer.OrdinalIgnoreCase);
    private string _gitStamp = "";
    private bool? _isRepo;
    private string _prefix = "", _indexFile = ""; // the project's folder in its repository ("" = the root); the index of its worktree
    private readonly SemaphoreSlim _syncGate = new(1, 1);

    /// <summary>Branch parent for the "branch" section (set by the window: origin/master...).</summary>
    public string? Parent { get; set; }

    /// <summary>
    /// The tab's branch (set by the window). If the folder is on another branch (switched outside Focus), its uncommitted
    /// work belongs to that branch and is not shown; the "branch" section is read from this branch's ref.
    /// </summary>
    public string? Branch { get; set; }

    /// <summary>
    /// Review tab (set by the window): the map shows only the committed changes of <see cref="Branch"/> against
    /// <see cref="Parent"/>, never the folder's own uncommitted work; empty until a branch is chosen (review_branch).
    /// </summary>
    public bool Review { get; set; }

    /// <summary>
    /// Talk or branch search tab (set by the window): claude sits in the main folder, but the folder's work is not this
    /// tab's: the map stays empty until the tab becomes a review (review_branch) or a branch tab (open_branch).
    /// </summary>
    public bool ReadsMain { get; set; }

    /// <summary>Commit of the branch tip where the folder is not on it, and in a review of its merge-base: the revisions
    /// the view reads file text at.</summary>
    private string? _branchRev, _baseRev;

    /// <summary>Files the reviewed branch deletes or renames away (old paths): gone from its tip.</summary>
    private HashSet<string> _branchGone = new(StringComparer.OrdinalIgnoreCase);

    /// <summary>Waits until a running git status has finished (Focus then writes safely).</summary>
    public async Task WaitGitIdleAsync() { await _syncGate.WaitAsync(); _syncGate.Release(); }

    /// <summary>Waits for a running git rebuild, at most <paramref name="max"/>; false if it still runs.</summary>
    public async Task<bool> WaitGitIdleAsync(TimeSpan max)
    {
        if (!await _syncGate.WaitAsync(max)) return false;
        _syncGate.Release();
        return true;
    }

    /// <summary>
    /// Bring the map up to date with git (review_branch: notes go on the new cards right away). A rebuild already running
    /// for the same branch tip is waited for, not repeated. Waits at most <paramref name="max"/>; false = the rebuild goes
    /// on in the background (a big branch).
    /// </summary>
    public async Task<bool> SyncNowAsync(TimeSpan max)
    {
        var run = Task.Run(async () =>
        {
            await WaitGitIdleAsync();
            await SyncGitAsync(); // nothing to do if the finished rebuild was for this branch tip already
            await WaitGitIdleAsync();
        });
        return await Task.WhenAny(run, Task.Delay(max)) == run;
    }

    private string? _folderBranch, _reviewRef;

    /// <summary>
    /// A branch tab whose folder is not on the tab's branch (switched outside Focus), as the git tick last saw it: the
    /// branch the folder is on, "HEAD" when detached. Null when the folder is on the tab's branch, before the first tick,
    /// and for review, talk and branch search tabs.
    /// </summary>
    public string? FolderElsewhere =>
        Review || ReadsMain || string.IsNullOrEmpty(Branch) || _folderBranch == null || _folderBranch == Branch ? null
        : _folderBranch.Length == 0 ? "HEAD" : _folderBranch;

    /// <summary>The folder state last told to the window ("" = on the tab's branch); null = tell it on the next tick.</summary>
    private string? _folderSaid;

    /// <summary>The tab's window connected anew: the next git tick tells it the folder state again.</summary>
    public void TellFolderAgain() => _folderSaid = null;

    /// <summary>The window marks a branch tab whose folder is on another branch (message "folder": own, branch or null).</summary>
    private async Task TellFolderAsync()
    {
        var now = FolderElsewhere ?? "";
        if (now == _folderSaid) return;
        var n = await hub.SendToTabAsync(tab, new JsonObject { ["type"] = "folder", ["own"] = Branch, ["branch"] = now.Length == 0 ? null : now });
        if (n > 0) _folderSaid = now; // no window yet: told on a later tick
    }

    /// <summary>
    /// The warning every Focus tool answer of a branch tab ends with while its folder is on another branch (Program.cs,
    /// the call-tool filter); null when all is in order.
    /// </summary>
    public string? FolderNote()
    {
        if (FolderElsewhere is not { } at) return null;
        var own = Branch;
        return at == "HEAD"
            ? $"FOCUS WARNING: this tab is branch '{own}', but its folder ({opts.Project}) is detached from it (detached HEAD): " +
              $"it was switched outside Focus. Do not edit, commit or run git for '{own}' here. Tell the user and ask what to do: " +
              $"if '{own}' is checked out in the project's main folder now, jump_here moves this tab there; otherwise, on the " +
              $"user's yes, open_branch('{own}') puts this tab back on '{own}'."
            : $"FOCUS WARNING: this tab is branch '{own}', but its folder ({opts.Project}) is now on branch '{at}': it was " +
              $"switched outside Focus. Files, git status and commands here are branch '{at}''s, not '{own}''s: do not edit, " +
              $"commit or run git for '{own}' here. Tell the user and ask what to do; on the user's yes, open_branch('{own}') " +
              $"puts this tab back on '{own}' (the folder stays on '{at}'), open_branch('{at}') makes it the tab of '{at}'.";
    }

    private static string ShortRef(string r) =>
        r.StartsWith("refs/heads/", StringComparison.Ordinal) ? r["refs/heads/".Length..]
        : r.StartsWith("refs/remotes/", StringComparison.Ordinal) ? r["refs/remotes/".Length..] : r;

    /// <summary>
    /// Review tab: one line for code-index / asset lookups, which read the working folder, not the reviewed branch.
    /// Null outside a review (or before a branch is chosen). <paramref name="notFound"/> adds how to read the branch.
    /// </summary>
    public string? LookupNote(string? name, bool notFound)
    {
        if (!Review || string.IsNullOrEmpty(Branch)) return null;
        var rev = _reviewRef ?? Branch;
        var folder = string.IsNullOrEmpty(_folderBranch) ? "its current commit" : $"branch '{_folderBranch}'";
        var note = $"Review tab: searched the working folder at {folder}, not the reviewed branch '{rev}'";
        if (!notFound) return note + $"; code changed in '{rev}' may differ (read it with `git show {rev}:<path>`).";
        var grep = string.IsNullOrWhiteSpace(name) ? "<name>" : name.Trim();
        return note + $"; if it exists only there, read it with `git show {rev}:<path>` / `git grep -n {grep} {rev}`.";
    }

    private static readonly HashSet<string> CodeExts = new(StringComparer.OrdinalIgnoreCase)
    {
        ".cs", ".ts", ".tsx", ".js", ".jsx", ".mjs", ".py", ".gd", ".c", ".cc", ".cpp", ".h", ".hpp", ".java", ".kt", ".go",
        ".rs", ".swift", ".m", ".mm", ".lua", ".shader", ".hlsl", ".cginc", ".compute", ".glsl", ".gdshader", ".sql", ".sh",
        ".ps1", ".css", ".scss", ".html", ".vue", ".php", ".rb", ".fs", ".vb",
    };

    private static readonly HashSet<string> AssetExts = new(StringComparer.OrdinalIgnoreCase)
    {
        ".asset", ".prefab", ".unity", ".mat", ".anim", ".controller", ".overrideController", ".physicMaterial", ".mask",
        ".playable", ".signal", ".spriteatlas", ".terrainlayer", ".lighting", ".mixer", ".renderTexture", ".cubemap",
        ".flare", ".guiskin", ".fontsettings", ".shadergraph", ".shadersubgraph", ".vfx", ".tscn", ".tres", ".scn", ".res",
        ".png", ".jpg", ".jpeg", ".tga", ".psd", ".exr", ".hdr", ".gif", ".bmp", ".svg", ".fbx", ".obj", ".blend", ".gltf",
        ".glb", ".wav", ".mp3", ".ogg", ".ttf", ".otf", ".uasset", ".umap",
    };

    /// <summary>review_branch: the reviewed branch's changed files by kind (code / asset / .meta / other) and the top 5
    /// folders, from git diff --name-status merge-base..tip (cheap, does not wait for the cards).</summary>
    public async Task<string?> BranchSummaryAsync()
    {
        if (!Review || string.IsNullOrEmpty(Branch)) return null;
        var tip = await BranchRefAsync(Branch);
        var mb = await GitAsync(new[] { "merge-base", Parent ?? "origin/master", tip });
        if (mb.code != 0) return null;
        var diff = await GitAsync(new[] { "diff", "--name-status", "--relative", "--no-renames", mb.output.Trim(), tip });
        if (diff.code != 0) return null;
        int code = 0, asset = 0, meta = 0, other = 0;
        var folders = new Dictionary<string, int>(StringComparer.OrdinalIgnoreCase);
        foreach (var l in diff.output.Split('\n', StringSplitOptions.RemoveEmptyEntries))
        {
            var p = l.TrimEnd('\r').Split('\t');
            if (p.Length < 2) continue;
            var rel = p[^1].Trim('"');
            var ext = Path.GetExtension(rel);
            if (ext.Equals(".meta", StringComparison.OrdinalIgnoreCase)) meta++;
            else if (CodeExts.Contains(ext)) code++;
            else if (AssetExts.Contains(ext)) asset++;
            else other++;
            // a folder at most 3 levels deep, so a thousand files spread over sub-folders still add up
            var dir = string.Join('/', rel.Split('/').SkipLast(1).Take(3));
            if (dir.Length == 0) dir = "(root)";
            folders[dir] = folders.GetValueOrDefault(dir) + 1;
        }
        var total = code + asset + meta + other;
        var top = folders.OrderByDescending(kv => kv.Value).ThenBy(kv => kv.Key, StringComparer.OrdinalIgnoreCase).Take(5)
            .Select(kv => $"{kv.Key} ({kv.Value})");
        return $"Summary: {total} changed file(s): {code} code, {asset} asset, {meta} .meta, {other} other. " +
               $"Top folders: {string.Join(", ", top)}.";
    }

    /// <summary>Ref of a branch that is not checked out: a full ref as is, else the local branch, else origin's.</summary>
    private async Task<string> BranchRefAsync(string name)
    {
        if (name.StartsWith("refs/", StringComparison.Ordinal)) return name;
        foreach (var r in new[] { "refs/heads/" + name, "refs/remotes/origin/" + name, "refs/remotes/" + name })
            if ((await GitAsync(new[] { "rev-parse", "--verify", "--quiet", r })).code == 0) return r;
        return "refs/heads/" + name;
    }

    private const string EmptyTree = "4b825dc642cb6eb9a060e54bf8d69288fbee4904"; // every git knows it: what a first commit is compared with

    /// <summary>A git command whose answer the map is built from: a failed one ends the rebuild, the map stays as it is.</summary>
    private async Task<string> GitOkAsync(params string[] args)
    {
        var (code, output) = await GitAsync(args);
        return code == 0 ? output : throw new InvalidOperationException(output.Trim().Split('\n')[0]);
    }

    /// <summary>A git question with yes (0) and no (1, null) for an answer; anything else ends the rebuild too.</summary>
    private async Task<string?> GitAskAsync(params string[] args)
    {
        var (code, output) = await GitAsync(args);
        return code == 0 ? output.Trim() : code == 1 ? null : throw new InvalidOperationException(output.Trim().Split('\n')[0]);
    }

    /// <summary>`git status --porcelain` lines: XY and the path in the project folder (of a renamed file the new one).</summary>
    private List<(string Xy, string Rel)> ParseStatus(string output)
    {
        var list = new List<(string, string)>();
        foreach (var raw in output.Split('\n', StringSplitOptions.RemoveEmptyEntries))
        {
            var l = raw.TrimEnd('\r');
            if (l.Length < 4) continue;
            var rel = l[3..];
            var arrow = rel.IndexOf(" -> ", StringComparison.Ordinal);
            if (arrow >= 0) rel = rel[(arrow + 4)..];
            rel = rel.Trim('"');
            if (!rel.StartsWith(_prefix, StringComparison.OrdinalIgnoreCase)) continue; // git names files from the repository's root
            list.Add((l[..2], rel[_prefix.Length..]));
        }
        return list;
    }

    /// <summary>Size and time of the listed files (and of the index when a file is changed in it and on disk): the status
    /// letters stay the same when a changed file is edited again.</summary>
    private string FileStamps(List<(string Xy, string Rel)> list)
    {
        var sb = new System.Text.StringBuilder();
        void Add(string path)
        {
            var fi = new FileInfo(path);
            if (fi.Exists) sb.Append(fi.Length).Append(':').Append(fi.LastWriteTimeUtc.Ticks);
            sb.Append('|');
        }
        foreach (var (_, rel) in list) Add(Path.Combine(opts.Project, rel));
        if (list.Any(x => x.Xy[0] is not (' ' or '?') && x.Xy[1] != ' ')) Add(_indexFile);
        return sb.ToString();
    }

    private const long MaxNewText = 4 << 20; // a bigger new file is shown without its text

    /// <summary>A new file the map does not read: big, or binary (as git tells it: a NUL in its first 8000 bytes).</summary>
    private static bool NotText(string abs)
    {
        try
        {
            using var f = new FileStream(abs, FileMode.Open, FileAccess.Read, FileShare.ReadWrite | FileShare.Delete);
            if (f.Length > MaxNewText) return true;
            var buf = new byte[8000];
            return Array.IndexOf(buf, (byte)0, 0, f.ReadAtLeast(buf, buf.Length, throwOnEndOfStream: false)) >= 0;
        }
        catch (Exception e) when (e is IOException or UnauthorizedAccessException) { return true; }
    }

    public async Task SyncGitAsync()
    {
        if (ChangeMaps.GitPaused) return; // Focus is writing to the repository
        if (!await _syncGate.WaitAsync(0)) return; // one sync at a time; the next tick catches up
        try
        {
            if (_isRepo == null)
            {
                var (code, output) = await GitAsync(new[] { "rev-parse", "--is-inside-work-tree", "--show-prefix", "--git-path", "index" });
                if (code < 0) return; // git did not answer: asked again at the next tick
                var at = output.Split('\n');
                _isRepo = code == 0 && at[0].Trim() == "true" && at.Length > 2;
                if (_isRepo == true) { _prefix = at[1].Trim(); _indexFile = Path.Combine(opts.Project, at[2].Trim()); }
            }
            if (_isRepo != true) return;
            var current = await GitAskAsync("symbolic-ref", "--quiet", "--short", "HEAD") ?? "";
            _folderBranch = current;
            await TellFolderAsync();
            // review tab before review_branch, talk or branch search tab: nothing to show
            var idle = (Review || ReadsMain) && string.IsNullOrEmpty(Branch);
            var onBranch = !idle && !Review && (string.IsNullOrEmpty(Branch) || current == Branch);
            var tip = onBranch ? "HEAD" : idle ? "HEAD" : await BranchRefAsync(Branch!);
            var status = !onBranch ? "" : _prefix.Length == 0 ? await GitOkAsync("status", "--porcelain", "--untracked-files=all")
                : await GitOkAsync("status", "--porcelain", "--untracked-files=all", "--", ".");
            var listed = ParseStatus(status);
            if (Review && !idle) _reviewRef = ShortRef(tip);
            var tipSha = await GitAskAsync("rev-parse", "--verify", "--quiet", tip);
            var stamp = current + "|" + tip + "|" + tipSha + "|" + Parent + "|" + status + "|" + FileStamps(listed) + "|" + Review + "|" + idle;
            if (stamp == _gitStamp) return;
            _gitStamp = stamp;
            string? baseRev = null;

            async Task<Dictionary<string, List<Hunk>>> DiffAsync(params string[] what) => ToMap(ParseUnifiedDiff(
                await GitOkAsync(new[] { "diff" }.Concat(what).Concat(new[] { "--relative", "--no-color", "--no-ext-diff", "-U0" }).ToArray())));
            var none = new Dictionary<string, List<Hunk>>(StringComparer.OrdinalIgnoreCase);
            var vsHead = onBranch ? await DiffAsync(tipSha != null ? "HEAD" : EmptyTree) : none;
            var unstaged = onBranch ? await DiffAsync() : none;
            var staged = onBranch ? await DiffAsync("--cached") : none;
            var branch = new Dictionary<string, List<Hunk>>(StringComparer.OrdinalIgnoreCase);
            var branchNames = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
            var branchGone = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
            var parent = Parent ?? "origin/master";
            var mb = idle ? (code: 1, output: "") : await GitAsync(new[] { "merge-base", parent, tip });
            if (mb.code < 0) throw new InvalidOperationException(mb.output);
            if (mb.code == 0)
            {
                var b = mb.output.Trim();
                if (Review) baseRev = b;
                branch = await DiffAsync(b, tip);
                foreach (var l in (await GitOkAsync("diff", "--name-status", "--relative", b, tip)).Split('\n', StringSplitOptions.RemoveEmptyEntries))
                {
                    var p = l.TrimEnd('\r').Split('\t');
                    if (p.Length >= 2) branchNames[p[^1]] = p[0][..1];
                    if (p.Length >= 2 && (p[0].StartsWith('D') || p[0].StartsWith('R') && p.Length >= 3)) branchGone.Add(p[1]);
                }
            }

            // Status per file from porcelain (untracked "??"); a file added to the index and gone from the disk is no change.
            var files = new Dictionary<string, FileDiffs>(StringComparer.OrdinalIgnoreCase);
            foreach (var (xy, rel) in listed)
            {
                if (xy == "AD") continue;
                var st = xy == "??" ? "?" : (xy[0] != ' ' && xy[1] != 'D' ? xy[0] : xy[1]).ToString();
                files[rel] = new FileDiffs(st, false, unstaged.GetValueOrDefault(rel), staged.GetValueOrDefault(rel), branch.GetValueOrDefault(rel));
            }
            var gone = files.Where(f => f.Value.Status == "D").Select(f => f.Key).ToHashSet(StringComparer.OrdinalIgnoreCase);
            foreach (var (rel, st) in branchNames)
                if (!files.ContainsKey(rel)) files[rel] = new FileDiffs(st, false, null, null, branch.GetValueOrDefault(rel));

            // Review: the texts at the branch tip in one git process (a process per file costs ~80 ms: minutes on a big
            // branch). A file without text hunks (binary asset, pure rename) is not read at all.
            var tipTexts = Review && tipSha != null
                ? await Task.Run(() => GitTexts(tipSha, files.Where(f => f.Value.Status != "D" && f.Value.Branch != null).Select(f => f.Key).ToList()))
                : null;

            // Cards: working tree vs HEAD, grouped by member (same ids as hook cards, so notes stay).
            var cards = new Dictionary<string, List<Change>>(StringComparer.OrdinalIgnoreCase);
            foreach (var (rel, fd) in files.ToList())
            {
                if (Review)
                {
                    // Review: cards from the branch's committed changes, on the file text at the branch tip.
                    var hunks = fd.Branch;
                    if (fd.Status == "D")
                    {
                        (cards[rel], files[rel]) = Deleted(rel, fd, hunks);
                        continue;
                    }
                    var text = hunks == null ? null : tipTexts?.GetValueOrDefault(rel);
                    if (hunks == null || text == null)
                    {
                        files[rel] = fd with { Binary = true };
                        cards[rel] = new() { BinaryCard(rel) };
                        continue;
                    }
                    var list = GroupHunks(rel, text, hunks, "ch:");
                    foreach (var c in list) c.Rev = tipSha;
                    cards[rel] = list;
                }
                else if (gone.Contains(rel)) (cards[rel], files[rel]) = Deleted(rel, fd, vsHead.GetValueOrDefault(rel));
                else if (fd.Status == "?" || vsHead.ContainsKey(rel))
                {
                    var abs = Path.Combine(opts.Project, rel);
                    if (!File.Exists(abs)) continue;
                    if (fd.Status == "?" && NotText(abs)) { files[rel] = fd with { Binary = true }; cards[rel] = new() { BinaryCard(rel) }; continue; }
                    // a changed file's text is only needed to find the members of C#
                    var text = fd.Status == "?" || IsCs(rel) ? ReadText(abs) : "";
                    var hunks = fd.Status == "?" ? new List<Hunk> { new(1, SplitLines(text).Count, new List<string>()) } : vsHead[rel]; // untracked: all new
                    if (fd.Status == "?") files[rel] = fd with { Unstaged = hunks };
                    cards[rel] = GroupHunks(rel, text, hunks, "ch:");
                }
                else if (fd.Unstaged == null && fd.Staged == null && fd.Branch == null && fd.Status != "D")
                {
                    files[rel] = fd with { Binary = true }; // changed but no text diff: binary asset
                    cards[rel] = new() { BinaryCard(rel) };
                }
            }

            lock (_lock)
            {
                _gitFiles = files;
                _branchRev = onBranch ? null : tipSha;
                _baseRev = baseRev;
                _branchGone = branchGone;
                // a file that is clean again (committed, reverted) starts from its new text at its next edit
                foreach (var rel in _baseline.Keys.Where(k => !cards.ContainsKey(k)).ToList()) _baseline.Remove(rel);
                foreach (var rel in _byFile.Keys.ToList())
                    if (!cards.ContainsKey(rel)) { _byFile.Remove(rel); _order.Remove(rel); }
                foreach (var (rel, list) in cards)
                {
                    _byFile[rel] = list;
                    if (!_order.Contains(rel, StringComparer.OrdinalIgnoreCase)) _order.Add(rel);
                }
            }
            await PushAsync();
            _ = Task.Run(RefreshEdgesAsync);
        }
        catch (Exception ex)
        {
            _gitStamp = ""; // a broken rebuild is not "up to date": the next tick tries again
            log.LogWarning("git sync failed: {Msg}", ex.Message);
        }
        finally { _syncGate.Release(); }
    }

    /// <summary>A deleted file for the map. A long one goes without its lines: the view then reads its last text itself.</summary>
    private static (List<Change> Cards, FileDiffs Diffs) Deleted(string rel, FileDiffs fd, List<Hunk>? hunks) =>
        hunks?.Sum(h => h.Del.Count) > 2000
            ? (new() { DeletedCard(rel, null) }, fd with { Unstaged = null, Staged = null, Branch = null })
            : (new() { DeletedCard(rel, hunks) }, fd with { Binary = hunks == null });

    /// <summary>Card of a deleted file: the view shows its removed lines.</summary>
    private static Change DeletedCard(string rel, List<Hunk>? hunks, string idPrefix = "ch:") => new()
    {
        Id = idPrefix + rel + "#" + rel, File = rel, Module = Path.GetDirectoryName(rel)?.Replace('\\', '/') ?? "",
        ClassKey = rel, ClassLabel = Path.GetFileName(rel), Label = Path.GetFileName(rel), Line = 1, Hunks = hunks ?? new(),
        FileState = "deleted",
    };

    private Task<(int code, string output)> GitAsync(string[] args) => Task.Run(() => Git(args));

    private static Dictionary<string, List<Hunk>> ToMap(List<(string rel, List<Hunk> hunks, bool gone)> list)
    {
        var d = new Dictionary<string, List<Hunk>>(StringComparer.OrdinalIgnoreCase);
        foreach (var (rel, h, _) in list) d[rel] = h;
        return d;
    }

    /// <summary>Card for a changed file without a text diff (binary asset): the view shows it in the assets pile.</summary>
    private static Change BinaryCard(string rel) => new()
    {
        Id = "ch:" + rel + "#" + rel, File = rel, Module = Path.GetDirectoryName(rel)?.Replace('\\', '/') ?? "",
        ClassKey = rel, ClassLabel = Path.GetFileName(rel), Label = Path.GetFileName(rel), Line = 1,
    };

    /// <summary>
    /// The file's state (FORMAT.md "fileState") and its diffs by git section ("diffs") for change nodes: unstaged (working
    /// text), staged (index text, rev ":"), branch (from the branch parent to HEAD, rev "HEAD").
    /// </summary>
    private void AddGitFields(JsonObject n, string rel)
    {
        if (!_gitFiles.TryGetValue(rel, out var fd)) return;
        JsonObject? Sec(List<Hunk>? h, string? rev)
        {
            if (h == null) return null;
            var o = new JsonObject { ["hunks"] = JsonSerializer.SerializeToNode(h, UiHub.Json) };
            if (rev != null) o["rev"] = rev;
            return o;
        }
        var diffs = new JsonObject();
        if (Sec(fd.Unstaged, null) is { } u) diffs["unstaged"] = u;
        if (Sec(fd.Staged, ":") is { } s) diffs["staged"] = s;
        if (Sec(fd.Branch, _branchRev ?? "HEAD") is { } b) diffs["branch"] = b;
        if (diffs.Count > 0) n["diffs"] = diffs;
        if (_baseRev != null) n["baseRev"] = _baseRev; // review: a deleted file's text is read at the merge-base
        n["fileState"] = fd.Status switch { "?" => "untracked", "A" or "C" => "added", "D" => "deleted", _ => "modified" };
        if (fd.Binary) n["binary"] = true;
    }
}