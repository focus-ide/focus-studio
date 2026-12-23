using System.Diagnostics;

namespace Focus.Server;

/// <summary>One change map (sheet) per tab. It lives while the tab is in use here and comes back from its file later.</summary>
public sealed class ChangeMaps(ServerOptions opts, UiHub hub, CodeIndex index, ILoggerFactory logs)
{
    /// <summary>How long a map stays in memory with no window connected and no tool asking for it.</summary>
    private static readonly TimeSpan Keep = TimeSpan.FromMinutes(10);

    private readonly object _lock = new();
    private readonly Dictionary<string, ChangeMap> _maps = new();

    /// <summary>The tab's map if it exists (lookups ask without creating one).</summary>
    public ChangeMap? Find(string tab) { lock (_lock) return _maps.GetValueOrDefault(tab); }

    public ChangeMap Get(string tab)
    {
        lock (_lock)
        {
            if (!_maps.TryGetValue(tab, out var m))
            {
                _maps[tab] = m = new ChangeMap(opts, hub, index, logs.CreateLogger<ChangeMap>(), tab);
                m.Load(); // before anyone can change it: a save never loses the sheet on disk
                _ = Task.Run(() => FollowAsync(tab, m));
            }
            m.UsedAt = DateTime.UtcNow;
            return m;
        }
    }

    /// <summary>
    /// Follow git status while the tab's window is connected: a check every few seconds, rarer where git is slow, a rebuild
    /// only when something changed. A map nobody uses is saved and leaves the memory.
    /// </summary>
    private async Task FollowAsync(string tab, ChangeMap m)
    {
        const int Rest = 3000;
        var rest = Rest;
        while (true)
        {
            await Task.Delay(rest);
            if (hub.HasClient(tab))
            {
                var sw = Stopwatch.StartNew();
                await m.SyncGitAsync();
                rest = (int)Math.Clamp(sw.ElapsedMilliseconds * 5, Rest, 60_000);
                m.UsedAt = DateTime.UtcNow;
                continue;
            }
            rest = Rest;
            lock (_lock)
            {
                if (DateTime.UtcNow - m.UsedAt < Keep) continue;
                m.SaveNow();
                _maps.Remove(tab);
                hub.Forget(tab);
                return;
            }
        }
    }

    /// <summary>Every map to its file now (Focus stops this server): what the half-second's rest before a save still holds.</summary>
    public void SaveAll()
    {
        List<ChangeMap> all;
        lock (_lock) all = _maps.Values.ToList();
        foreach (var m in all) m.SaveNow();
    }

    private bool _hooked;

    /// <summary>Review tab: the window names the reviewed branch ref and its base; a new branch starts a new sheet.</summary>
    public void ListenToWindow()
    {
        lock (_lock)
        {
            if (_hooked) return;
            _hooked = true;
        }
        hub.ClientMessage += (tab, msg) =>
        {
            if ((string?)msg["type"] != "review") return;
            var m = Get(tab);
            var branch = (string?)msg["branch"];
            if (string.IsNullOrWhiteSpace(branch)) return;
            if (branch != m.Branch) m.NewSheet((string?)msg["title"]);
            m.Review = true;
            m.Branch = branch;
            m.Parent = string.IsNullOrWhiteSpace((string?)msg["parent"]) ? null : (string?)msg["parent"];
        };
    }

    /// <summary>Until when the background git status sleeps (Focus writes to the repository).</summary>
    public static DateTime GitPausedUntil { get; private set; }
    public static bool GitPaused => DateTime.UtcNow < GitPausedUntil;

    public async Task PauseGitAsync(int ms)
    {
        GitPausedUntil = ms > 0 ? DateTime.UtcNow.AddMilliseconds(Math.Min(ms, 300_000)) : DateTime.MinValue;
        if (ms <= 0) return;
        List<ChangeMap> all;
        lock (_lock) all = _maps.Values.ToList();
        foreach (var m in all) await m.WaitGitIdleAsync();
    }
}
