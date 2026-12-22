using System.ComponentModel;
using System.Text.Json.Nodes;
using System.Text.Json.Serialization;
using System.Text.RegularExpressions;

namespace Focus.Server;

/// <summary>A chapter of the story on the map: a step in reading order and the cards it is about.</summary>
public sealed class StoryChapter
{
    public int Step { get; set; }
    public string Title { get; set; } = "";
    public string? Caption { get; set; }
    public string? Next { get; set; }                   // label of the arrow to the next chapter
    public List<string> Members { get; set; } = new();  // file, file#Member, card id or file:line; resolved on every build
    public long Seq { get; set; }                       // a card claimed by several chapters stays in the latest one
}

/// <summary>One end of a story link or the place of a note: a card and, optionally, lines in the text it shows.</summary>
public sealed class StoryPlace
{
    public string Card { get; set; } = "";              // card id resolved when the link/note was made
    public string File { get; set; } = "";              // to find the card again if its id changes
    public int[]? Lines { get; set; }
}

public sealed class StoryLink
{
    public string Id { get; set; } = "";
    public StoryPlace From { get; set; } = new();
    public StoryPlace To { get; set; } = new();
    public string Label { get; set; } = "";
}

public sealed class StoryNote
{
    public string Id { get; set; } = "";
    public StoryPlace At { get; set; } = new();
    public string Text { get; set; } = "";
    /// <summary>Review remark: "doubt" or "issue" (the bubble in its colour, the card gets that review mark); null for a plain note.</summary>
    public string? Kind { get; set; }
}

/// <summary>A chapter in map_story_set: the fields of map_chapter.</summary>
public sealed class StoryChapterIn
{
    [JsonPropertyName("step"), Description("Chapter number in reading order, from 1.")] public int Step { get; set; }
    [JsonPropertyName("title"), Description("Chapter title: 2-3 words, at most 24 characters.")] public string Title { get; set; } = "";
    [JsonPropertyName("members"), Description("Cards of the chapter, as in map_chapter.")] public string[]? Members { get; set; }
    [JsonPropertyName("caption"), Description("Optional caption: one short phrase, at most 70 characters.")] public string? Caption { get; set; }
    [JsonPropertyName("next"), Description("Optional label of the arrow to the next chapter, 1-3 words.")] public string? Next { get; set; }
}

/// <summary>A link in map_story_set: the fields of map_link.</summary>
public sealed class StoryLinkIn
{
    [JsonPropertyName("from_file"), Description("Source file, 'File.cs#Method' or card id.")] public string FromFile { get; set; } = "";
    [JsonPropertyName("from_lines"), Description("Source lines 'a-b' or one line; omit when from_anchor finds the line.")] public string? FromLines { get; set; }
    [JsonPropertyName("from_anchor"), Description("Code of the first source line, as is.")] public string? FromAnchor { get; set; }
    [JsonPropertyName("from_count"), Description("With from_anchor and no from_lines: how many lines from the anchor line (default 1).")] public int FromCount { get; set; }
    [JsonPropertyName("to_file"), Description("Target file, 'File.cs#Method' or card id.")] public string ToFile { get; set; } = "";
    [JsonPropertyName("to_lines"), Description("Target lines; omit together with to_anchor for the whole card.")] public string? ToLines { get; set; }
    [JsonPropertyName("to_anchor"), Description("Code of the first target line, as is.")] public string? ToAnchor { get; set; }
    [JsonPropertyName("to_count"), Description("With to_anchor and no to_lines: how many lines from the anchor line (default 1).")] public int ToCount { get; set; }
    [JsonPropertyName("label"), Description("Arrow label: 1-3 words, at most 22 characters.")] public string Label { get; set; } = "";
}

/// <summary>A note in map_story_set: the fields of map_note.</summary>
public sealed class StoryNoteIn
{
    [JsonPropertyName("file"), Description("File, 'File.cs#Method' or card id.")] public string File { get; set; } = "";
    [JsonPropertyName("lines"), Description("Lines 'a-b' or one line; omit when anchor finds the line, or for the whole card.")] public string? Lines { get; set; }
    [JsonPropertyName("anchor"), Description("Code of the first of the lines, as is.")] public string? Anchor { get; set; }
    [JsonPropertyName("count"), Description("With anchor and no lines: how many lines from the anchor line (default 1).")] public int Count { get; set; }
    [JsonPropertyName("text"), Description("The note: one short sentence, at most 90 characters.")] public string Text { get; set; } = "";
    [JsonPropertyName("kind"), Description("Review remark kind: 'issue' or 'doubt'; omit for a plain note.")] public string? Kind { get; set; }
}

/// <summary>The story of the work on the change map: chapters, links between fragments and notes on lines (map_chapter ...).</summary>
public sealed partial class ChangeMap
{
    private readonly List<StoryChapter> _chapters = new();
    private readonly List<StoryLink> _links = new();
    private readonly List<StoryNote> _storyNotes = new();
    private long _storySeq;

    private void ClearStoryLocked() { _chapters.Clear(); _links.Clear(); _storyNotes.Clear(); }

    private static readonly Regex FileLine = new(@"^(.+?):(\d+)(?:\s*-\s*(\d+))?$", RegexOptions.Compiled);

    // ---------- tools ----------

    public string Chapter(int step, string title, string[] members, string? caption, string? next)
    {
        var report = ChapterCore(step, title, members, caption, next);
        _ = PushAsync();
        return report;
    }

    /// <summary>Cards a chapter may hold before the answer suggests narrowing it to line ranges.</summary>
    public const int ChapterCardsHint = 12;

    private string ChapterCore(int step, string title, string[] members, string? caption, string? next)
    {
        title = (title ?? "").Trim();
        if (step < 1) return "step starts at 1.";
        if (title.Length == 0) return "Give the chapter a title.";
        // a chapter's head on the map is one line over its cloud: a long one does not fit and covers its neighbours
        var tooLong = TooLong("title", title, MaxTitle) ?? TooLong("caption", caption, MaxCaption) ?? TooLong("next", next, MaxLabel);
        if (tooLong != null) return tooLong;
        var specs = (members ?? Array.Empty<string>()).Where(m => !string.IsNullOrWhiteSpace(m)).Select(NormalizeStorySpec).Distinct().ToList();
        string report;
        lock (_lock)
        {
            var ch = _chapters.FirstOrDefault(x => x.Step == step);
            if (ch == null) _chapters.Add(ch = new StoryChapter { Step = step });
            ch.Title = title;
            ch.Caption = Trimmed(caption);
            ch.Next = Trimmed(next);
            ch.Members = specs;
            ch.Seq = ++_storySeq;
            _chapters.Sort((a, b) => a.Step.CompareTo(b.Step));

            var cards = AllCardsLocked();
            var mine = specs.ToDictionary(s => s, s => cards.Where(c => StoryMatches(s, c, cards)).Select(c => c.Label).Distinct().ToList());
            static string Few(List<string> l) => string.Join(", ", l.Take(5)) + (l.Count > 5 ? $" +{l.Count - 5} more" : "");
            var resolved = mine.Where(kv => kv.Value.Count > 0).Select(kv => $"{kv.Key} -> {kv.Value.Count}: {Few(kv.Value)}").ToList();
            var missing = mine.Where(kv => kv.Value.Count == 0).Select(kv => kv.Key).ToList();
            var count = ChapterCardsLocked(cards)[step].Count;
            report = $"Chapter s:{step} '{title}': {count} card(s).";
            if (resolved.Count > 0) report += $" Resolved: {string.Join("; ", resolved)}.";
            if (missing.Count > 0) report += $" Matched none (they join when their cards appear): {string.Join(", ", missing)}.";
            if (count > ChapterCardsHint)
                report += $" Applied, but {count} cards is a lot for one chapter: narrow it to the key places - line ranges " +
                          "('File.cs:120-140'), 'File.cs#Method', or fewer files.";
        }
        return report;
    }

    public string Link(string fromFile, string? fromLines, string toFile, string? toLines, string label,
        string? fromAnchor = null, string? toAnchor = null, int fromCount = 0, int toCount = 0)
    {
        var report = LinkCore(fromFile, fromLines, toFile, toLines, label, fromAnchor, toAnchor, fromCount, toCount);
        if (report.StartsWith("Link ", StringComparison.Ordinal)) _ = PushAsync();
        return report;
    }

    private string LinkCore(string fromFile, string? fromLines, string toFile, string? toLines, string label,
        string? fromAnchor, string? toAnchor, int fromCount, int toCount)
    {
        label = (label ?? "").Trim();
        if (label.Length == 0) return "Give the link a short label (1-3 words).";
        if (TooLong("label", label, MaxLabel) is { } tl) return tl;
        string id, info;
        lock (_lock)
        {
            var cards = AllCardsLocked();
            var (from, e1, i1) = PlaceLocked(cards, fromFile, fromLines, fromAnchor, fromCount);
            if (from == null) return "from: " + e1;
            var (to, e2, i2) = PlaceLocked(cards, toFile, toLines, toAnchor, toCount);
            if (to == null) return "to: " + e2;
            id = "l:" + (++_storySeq);
            _links.Add(new StoryLink { Id = id, From = from, To = to, Label = label });
            info = (i1 != null ? " From " + i1 : "") + (i2 != null ? " To " + i2 : "");
        }
        return $"Link {id} added.{info}";
    }

    public string Note(string file, string? lines, string text, string? anchor = null, int count = 0, string? kind = null)
    {
        var report = NoteCore(file, lines, text, anchor, count, kind);
        if (report.StartsWith("Note ", StringComparison.Ordinal)) _ = PushAsync();
        return report;
    }

    private string NoteCore(string file, string? lines, string text, string? anchor, int count, string? kind)
    {
        text = (text ?? "").Trim();
        if (text.Length == 0) return "Give the note a text.";
        if (TooLong("text", text, MaxNote) is { } tn) return tn;
        kind = Trimmed(kind)?.ToLowerInvariant();
        if (kind != null && kind is not ("issue" or "doubt")) return $"Nothing saved: kind '{kind}' is unknown; use 'issue', 'doubt' or none.";
        string id;
        string? info;
        lock (_lock)
        {
            var (at, err, i) = PlaceLocked(AllCardsLocked(), file, lines, anchor, count);
            if (at == null) return err!;
            id = "n:" + (++_storySeq);
            _storyNotes.Add(new StoryNote { Id = id, At = at, Text = text, Kind = kind });
            info = i;
        }
        return $"Note {id}{(kind != null ? $" ({kind})" : "")} added." + (info != null ? " " + info : "");
    }

    /// <summary>map_story_set: chapters, links and notes applied under one lock and sent to the window in ONE push,
    /// so the story does not appear piece by piece. One line per item: what was resolved or why it was refused.</summary>
    public string StorySet(IList<StoryChapterIn>? chapters, IList<StoryLinkIn>? links, IList<StoryNoteIn>? notes)
    {
        var lines = new List<string>();
        lock (_lock)
        {
            foreach (var c in chapters ?? Array.Empty<StoryChapterIn>())
                lines.Add($"chapter {c.Step}: " + ChapterCore(c.Step, c.Title, c.Members ?? Array.Empty<string>(), c.Caption, c.Next));
            int n = 0;
            foreach (var l in links ?? Array.Empty<StoryLinkIn>())
                lines.Add($"link {++n}: " + LinkCore(l.FromFile, l.FromLines, l.ToFile, l.ToLines, l.Label, l.FromAnchor, l.ToAnchor, l.FromCount, l.ToCount));
            n = 0;
            foreach (var x in notes ?? Array.Empty<StoryNoteIn>())
                lines.Add($"note {++n}: " + NoteCore(x.File, x.Lines, x.Text, x.Anchor, x.Count, x.Kind));
        }
        if (lines.Count == 0) return "Nothing given: pass chapters, links and/or notes.";
        _ = PushAsync();
        return string.Join("\n", lines);
    }

    public string StoryRemove(string id)
    {
        id = (id ?? "").Trim();
        lock (_lock)
        {
            if (id.Equals("all", StringComparison.OrdinalIgnoreCase)) ClearStoryLocked();
            else
            {
                int n = 0;
                if (id.StartsWith("s:") && int.TryParse(id[2..], out var step)) n = _chapters.RemoveAll(c => c.Step == step);
                else if (id.StartsWith("l:")) n = _links.RemoveAll(l => l.Id == id);
                else if (id.StartsWith("n:")) n = _storyNotes.RemoveAll(x => x.Id == id);
                if (n == 0) return $"Nothing with id '{id}'. Call map_story to see the ids.";
            }
        }
        _ = PushAsync();
        return id.Equals("all", StringComparison.OrdinalIgnoreCase) ? "The story is cleared; the cards stay." : $"Removed {id}.";
    }

    public string Story()
    {
        lock (_lock)
        {
            if (_chapters.Count == 0 && _links.Count == 0 && _storyNotes.Count == 0) return "No story on the map.";
            var cards = AllCardsLocked();
            var byId = cards.ToDictionary(c => c.Id, c => c);
            var chapterCards = ChapterCardsLocked(cards);
            string Lbl(string cid) => byId.TryGetValue(cid, out var c) ? c.Label : cid;
            string Where(StoryPlace p) => (FindCardLocked(cards, p) is { } c ? $"{c.Label} ({c.File})" : $"{p.File} (not on the map)") +
                                          (p.Lines != null ? $" lines {p.Lines[0]}-{p.Lines[1]}" : "");
            var lines = new List<string>();
            foreach (var ch in _chapters)
                lines.Add($"s:{ch.Step} | '{ch.Title}'" + (ch.Caption != null ? $" | caption: {ch.Caption}" : "") +
                          (ch.Next != null ? $" | next: {ch.Next}" : "") +
                          $" | cards: {string.Join(", ", chapterCards[ch.Step].Select(Lbl))}" +
                          $" | members: {string.Join(", ", ch.Members)}");
            foreach (var l in _links) lines.Add($"{l.Id} | {Where(l.From)} -> {Where(l.To)} | '{l.Label}'");
            foreach (var n in _storyNotes) lines.Add($"{n.Id} | {Where(n.At)} | {(n.Kind != null ? n.Kind + ": " : "")}{n.Text}");
            return string.Join("\n", lines);
        }
    }

    // ---------- resolve ----------

    private static string? Trimmed(string? s) => string.IsNullOrWhiteSpace(s) ? null : s.Trim();

    // Limits of the story's texts (characters): on the map a head, a caption, an arrow and a note are seen whole, with no ellipsis.
    public const int MaxTitle = 24, MaxCaption = 70, MaxLabel = 22, MaxNote = 90;

    private static string? TooLong(string what, string? s, int max)
    {
        var n = (s ?? "").Trim().Length;
        return n <= max ? null
            : $"Nothing saved: {what} is {n} characters, the map shows at most {max}. Say it shorter: the gist in a few plain words, details go to the chat report.";
    }

    /// <summary>A member spec as given; "file:line" keeps its line part, the file part is normalized like map_group.</summary>
    private string NormalizeStorySpec(string spec)
    {
        spec = spec.Trim();
        var m = FileLine.Match(spec);
        if (m.Success && !m.Groups[1].Value.Contains('#'))
            return NormalizeMember(m.Groups[1].Value) + spec[m.Groups[1].Length..].Replace(" ", "");
        return NormalizeMember(spec);
    }

    /// <summary>Does a chapter member (card id, file, file#Member or file:line) name this card?</summary>
    private static bool StoryMatches(string spec, Change c, List<Change> cards)
    {
        if (string.Equals(spec, c.Id, StringComparison.Ordinal)) return true;
        var m = FileLine.Match(spec);
        if (m.Success && !m.Groups[1].Value.Contains('#'))
        {
            var file = m.Groups[1].Value;
            if (!SameFile(file, c.File)) return false;
            int a = int.Parse(m.Groups[2].Value), b = m.Groups[3].Success ? int.Parse(m.Groups[3].Value) : a;
            var cands = cards.Where(x => SameFile(file, x.File)).ToList();
            return ByLines(cands, Math.Min(a, b), Math.Max(a, b))?.Id == c.Id;
        }
        return MemberMatches(spec, c);
    }

    private static bool SameFile(string spec, string file) =>
        string.Equals(file, spec, StringComparison.OrdinalIgnoreCase) || file.EndsWith("/" + spec, StringComparison.OrdinalIgnoreCase);

    /// <summary>Line spans of the text a card shows: hunks, the highlighted range, or the numbered lines of a proposal.</summary>
    private static List<(int a, int b)> Spans(Change c)
    {
        var s = new List<(int, int)>();
        if (c.Range != null) s.Add((c.Range[0], c.Range[1]));
        foreach (var h in c.Hunks) s.Add((h.At, h.At + Math.Max(h.Add, 1) - 1));
        if (c.Snippet != null)
        {
            var ns = c.Snippet.Select(r => (int?)r?["n"]).Where(n => n != null).Select(n => n!.Value).ToList();
            if (ns.Count > 0) s.Add((ns.Min(), ns.Max()));
        }
        if (s.Count == 0) s.Add((c.Line, c.Line));
        return s;
    }

    /// <summary>The card of one file whose text holds lines a..b (or is nearest to them).</summary>
    private static Change? ByLines(List<Change> cands, int a, int b)
    {
        static int Dist((int a, int b) s, int a, int b) => b < s.a ? s.a - b : a > s.b ? a - s.b : 0;
        return cands.OrderBy(c => Spans(c).Min(s => Dist(s, a, b))).FirstOrDefault();
    }

    private static int[]? ParseLines(string? lines, out string? error)
    {
        error = null;
        lines = (lines ?? "").Trim();
        if (lines.Length == 0) return null;
        var m = Regex.Match(lines, @"^(\d+)(?:\s*-\s*(\d+))?$");
        if (!m.Success) { error = $"Lines '{lines}': use 'a-b' or one line number."; return null; }
        int a = int.Parse(m.Groups[1].Value), b = m.Groups[2].Success ? int.Parse(m.Groups[2].Value) : a;
        return new[] { Math.Min(a, b), Math.Max(a, b) };
    }

    /// <summary>A place on the map: file (or file#Member, or a card id) plus optional lines, resolved to one card.
    /// anchor — the code of the first line as Claude sees it: line numbers that slipped (counted in a diff, not in the
    /// file) are moved to where that code really is, nearest first. info — what the lines now start with, so Claude
    /// can see the place is right.</summary>
    private (StoryPlace? place, string? error, string? info) PlaceLocked(List<Change> cards, string file, string? lines, string? anchor = null, int count = 0)
    {
        var spec = NormalizeMember((file ?? "").Trim());
        if (spec.Length == 0) return (null, "Name a file.", null);
        var range = ParseLines(lines, out var err);
        if (err != null) return (null, err, null);
        var cands = cards.Where(c => c.Id == spec).ToList();
        if (cands.Count == 0) cands = cards.Where(c => MemberMatches(spec, c)).ToList();
        if (cands.Count == 0)
            return (null, $"'{file}' is not on the map. Put it there first (map_show_code, map_show_git) or check the path with map_story / map_groups.", null);
        string? found = null;
        if (range == null && Squash(anchor).Length > 0)
        {
            // only the anchor: find its line in the file (the reviewed branch tip in a review, else the card's text)
            var key = Squash(anchor);
            var whole = AnchorLines(cands[0]);
            if (whole == null) return (null, $"Cannot read the text of '{file}' to look for the anchor: give line numbers.", null);
            var hits = Enumerable.Range(1, whole.Length).Where(i => LineHas(whole, i, key)).ToList();
            if (hits.Count == 0)
                return (null, $"The anchor `{Clip(anchor)}` is not in {cands[0].File}: copy the line's code as is, or give line numbers.", null);
            var inCards = hits.Where(h => cands.Any(c => Spans(c).Any(s => h >= s.a && h <= s.b))).ToList();
            if (hits.Count > 1 && inCards.Count == 1)
            {
                found = $"the anchor is also on lines {string.Join(", ", hits.Where(h => h != inCards[0]).Take(10))} outside the cards; took {inCards[0]};";
                hits = inCards;
            }
            if (hits.Count > 1)
                return (null, $"The anchor `{Clip(anchor)}` is on several lines of {cands[0].File}: {string.Join(", ", hits.Take(20))}" +
                              (hits.Count > 20 ? $" (+{hits.Count - 20} more)" : "") + ". Give the line number or a longer anchor.", null);
            range = new[] { hits[0], hits[0] + Math.Max(count, 1) - 1 };
            anchor = null; // the line holds the anchor: nothing to move below
        }
        var card = range != null ? ByLines(cands, range[0], range[1])! : cands[0];
        string? info = found;
        if (range != null && CardLines(card) is { } text)
        {
            var key = Squash(anchor);
            if (key.Length > 0 && !LineHas(text, range[0], key))
            {
                int shift = 0;
                for (int d = 1; d <= AnchorReach && shift == 0; d++)
                    if (LineHas(text, range[0] - d, key)) shift = -d; else if (LineHas(text, range[0] + d, key)) shift = d;
                if (shift != 0)
                {
                    info = $"lines {range[0]}-{range[1]} moved to {range[0] + shift}-{range[1] + shift}, where the anchor is;";
                    range = new[] { range[0] + shift, range[1] + shift };
                    card = ByLines(cands, range[0], range[1])!;
                }
                else info = $"the anchor is not within {AnchorReach} lines of {range[0]}: check the numbers (the file's own, not a diff's);";
            }
            var first = range[0] >= 1 && range[0] <= text.Length ? text[range[0] - 1].Trim() : "";
            if (first.Length > 60) first = first[..60] + "…";
            info = (info != null ? info + " " : "") + $"lines {range[0]}-{range[1]}; line {range[0]} reads: `{first}`.";
        }
        return (new StoryPlace { Card = card.Id, File = card.File, Lines = range }, null, info);
    }

    private static string Clip(string? s) { s = (s ?? "").Trim(); return s.Length > 60 ? s[..60] + "…" : s; }

    /// <summary>The text an anchor is looked up in: the reviewed branch tip in a review tab, else the text the card shows.</summary>
    private string[]? AnchorLines(Change c)
    {
        if (!Review || _branchRev == null || c.FileState == "deleted") return CardLines(c);
        var (code, output) = Git(new[] { "show", $"{_branchRev}:./{c.File}" });
        return code != 0 || output.Contains('\0') ? null : output.Replace("\r\n", "\n").Split('\n');
    }

    private const int AnchorReach = 40;
    private static string Squash(string? s) => Regex.Replace(s ?? "", @"\s+", "");
    private static bool LineHas(string[] text, int line, string key) =>
        line >= 1 && line <= text.Length && Squash(text[line - 1]).Contains(key, StringComparison.Ordinal);

    /// <summary>Lines of the text a card shows: the file at the card's revision (branch tip in a review, the index for
    /// ':'), the last text of a deleted file, or the working file.</summary>
    private string[]? CardLines(Change c)
    {
        string? text;
        var rev = c.Rev ?? (c.FileState == "deleted" ? _baseRev ?? "HEAD" : null);
        if (rev == null)
        {
            var abs = Path.Combine(opts.Project, c.File);
            text = File.Exists(abs) ? ReadText(abs) : null;
        }
        else
        {
            var (code, output) = Git(new[] { "show", $"{(rev == ":" ? "" : rev)}:./{c.File}" });
            text = code == 0 ? output : null;
        }
        return text == null || text.Contains('\0') ? null : text.Replace("\r\n", "\n").Split('\n');
    }

    /// <summary>The card of a place: by its id, else again by its file and lines (cards are rebuilt from git).</summary>
    private static Change? FindCardLocked(List<Change> cards, StoryPlace p)
    {
        var c = cards.FirstOrDefault(x => x.Id == p.Card);
        if (c != null) return c;
        var same = cards.Where(x => string.Equals(x.File, p.File, StringComparison.OrdinalIgnoreCase)).ToList();
        if (same.Count == 0) return null;
        return p.Lines != null ? ByLines(same, p.Lines[0], p.Lines[1]) : same[0];
    }

    /// <summary>Step -> card ids; a card claimed by several chapters stays in the one set last.</summary>
    private Dictionary<int, List<string>> ChapterCardsLocked(List<Change> cards)
    {
        var result = _chapters.ToDictionary(c => c.Step, _ => new List<string>());
        foreach (var c in cards)
        {
            var owner = _chapters.Where(ch => ch.Members.Any(s => StoryMatches(s, c, cards))).OrderByDescending(ch => ch.Seq).FirstOrDefault();
            if (owner != null && !result[owner.Step].Contains(c.Id)) result[owner.Step].Add(c.Id);
        }
        return result;
    }

    /// <summary>story / links / notes of the graph (see the change map FORMAT.md); nothing when there is no story.</summary>
    private void AddStoryLocked(JsonObject graph, List<Change> cards)
    {
        static JsonNode? Lines(int[]? l) => l == null ? null : new JsonArray(l[0], l[1]);
        if (_chapters.Count > 0)
        {
            var chapterCards = ChapterCardsLocked(cards);
            graph["story"] = new JsonArray(_chapters.Select(ch => (JsonNode)new JsonObject
            {
                ["id"] = $"s:{ch.Step}", ["step"] = ch.Step, ["title"] = ch.Title, ["caption"] = ch.Caption, ["next"] = ch.Next,
                ["cards"] = new JsonArray(chapterCards[ch.Step].Select(x => (JsonNode)x).ToArray()),
            }).ToArray());
        }
        var links = new JsonArray();
        foreach (var l in _links)
        {
            var a = FindCardLocked(cards, l.From);
            var b = FindCardLocked(cards, l.To);
            if (a == null || b == null) continue;
            links.Add(new JsonObject
            {
                ["id"] = l.Id,
                ["from"] = new JsonObject { ["id"] = a.Id, ["lines"] = Lines(l.From.Lines) },
                ["to"] = new JsonObject { ["id"] = b.Id, ["lines"] = Lines(l.To.Lines) },
                ["label"] = l.Label,
            });
        }
        if (links.Count > 0) graph["links"] = links;
        var notes = new JsonArray();
        foreach (var n in _storyNotes)
        {
            var c = FindCardLocked(cards, n.At);
            if (c == null) continue;
            var o = new JsonObject { ["id"] = n.Id, ["card"] = c.Id, ["lines"] = Lines(n.At.Lines), ["text"] = n.Text };
            if (n.Kind != null) { o["kind"] = n.Kind; o["mark"] = KindMark(n.Kind); } // mark: its name in graph.marks (colour, label)
            notes.Add(o);
        }
        if (notes.Count > 0) graph["notes"] = notes;
    }

    /// <summary>Card id -> kinds ("issue", "doubt") of the review notes pinned to its lines: the card shows those review
    /// marks while the notes are there (the text stays in the bubble, not in the card's "why").</summary>
    private Dictionary<string, List<string>> NoteKindsLocked(List<Change> cards)
    {
        var result = new Dictionary<string, List<string>>();
        foreach (var n in _storyNotes)
        {
            if (n.Kind == null || FindCardLocked(cards, n.At) is not { } c) continue;
            if (!result.TryGetValue(c.Id, out var l)) result[c.Id] = l = new List<string>();
            if (!l.Contains(n.Kind)) l.Add(n.Kind);
        }
        return result;
    }
}
