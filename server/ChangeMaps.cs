using System.Collections.Concurrent;

namespace Focus.Server;

/// <summary>One change map (sheet) per tab; hooks are routed by tab id, with claude's session_id as fallback.</summary>
public sealed class ChangeMaps(ServerOptions opts, UiHub hub, CodeIndex index, ILoggerFactory logs)
{
    private readonly ConcurrentDictionary<string, ChangeMap> _maps = new();

    /// <summary>The tab's map if it exists (lookups ask without creating one).</summary>
    public ChangeMap? Find(string tab) => _maps.TryGetValue(tab, out var m) ? m : null;
    private readonly ConcurrentDictionary<string, string> _sessionTab = new();

    public ChangeMap Get(string tab) =>
        _maps.GetOrAdd(tab, t =>
        {
            var m = new ChangeMap(opts, hub, index, logs.CreateLogger<ChangeMap>(), t);
            // Follow git status: cheap check every few seconds, a rebuild only when it changed.
            _ = Task.Run(async () =>
            {
                while (true)
                {
                    await Task.Delay(3000);
                    await m.SyncGitAsync();
                }
            });
            return m;
        });

    private readonly ConcurrentDictionary<string, string> _tabSession = new();

    private bool _hooked;

    /// <summary>Review tab: the window names the reviewed branch ref and its base; a new branch starts a new sheet.</summary>
    public void ListenToWindow()
    {
        if (_hooked) return;
        _hooked = true;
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
        if (ms > 0) foreach (var m in _maps.Values) await m.WaitGitIdleAsync();
    }

    public void SetSession(string? tab, string? sessionId)
    {
        if (string.IsNullOrWhiteSpace(tab) || string.IsNullOrWhiteSpace(sessionId)) return;
        _tabSession[tab] = sessionId;
        _sessionTab[sessionId] = tab;
    }

    public string? SessionOf(string tab) => _tabSession.TryGetValue(tab, out var s) ? s : null;

    public ChangeMap ForHook(string? tab, string? sessionId)
    {
        if (!string.IsNullOrWhiteSpace(tab))
        {
            if (!string.IsNullOrWhiteSpace(sessionId)) { _sessionTab[sessionId] = tab; _tabSession[tab] = sessionId; }
            return Get(tab);
        }
        if (!string.IsNullOrWhiteSpace(sessionId) && _sessionTab.TryGetValue(sessionId, out var known)) return Get(known);
        return Get(string.IsNullOrWhiteSpace(sessionId) ? UiHub.DefaultTab : "session:" + sessionId);
    }
}
