using System.Collections.Concurrent;
using System.Net.WebSockets;
using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;
using System.Text.Json.Serialization;

namespace Focus.Server;

/// <summary>
/// Bridge between MCP tools and window panels (WebSocket clients), separated by tab id.
/// Graphs and selections are passed through as raw JSON: the view owns the format.
/// </summary>
public sealed class UiHub
{
    public const string DefaultTab = "default";

    public static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web)
    {
        DefaultIgnoreCondition = JsonIgnoreCondition.WhenWritingNull,
    };

    /// <summary>Window: the tab's page itself, which does the requests; else a view's own short connection.</summary>
    private sealed record Client(WebSocket Ws, SemaphoreSlim Send, string Tab, bool Window)
    {
        public long ChangesNo; // number of the last change map sent to it (only under Send)
    }

    private sealed class TabState
    {
        public JsonObject? LastGraph;
        public JsonObject? LastChanges;
        public long ChangesNo;
        public JsonArray Selection = new();
        public DateTimeOffset SelectionAt = DateTimeOffset.MinValue;
    }

    private readonly ConcurrentDictionary<Guid, Client> _clients = new();
    private readonly Dictionary<string, TabState> _tabs = new();
    private readonly object _lock = new();

    private TabState State(string tab)
    {
        if (!_tabs.TryGetValue(tab, out var s)) _tabs[tab] = s = new TabState();
        return s;
    }

    /// <summary>Is a window (or a view of it) connected for the tab now?</summary>
    public bool HasClient(string tab) => _clients.Values.Any(c => c.Tab == tab && c.Ws.State == WebSocketState.Open);

    /// <summary>The tab is gone for long: its last diagram, map and selection go too.</summary>
    public void Forget(string tab)
    {
        lock (_lock) _tabs.Remove(tab);
        _miss.TryRemove(tab, out _);
    }

    public (JsonArray Nodes, DateTimeOffset At) CurrentSelection(string tab)
    {
        lock (_lock) { var s = State(tab); return ((JsonArray)s.Selection.DeepClone(), s.SelectionAt); }
    }

    /// <summary>Diagram for "graph" views (show_graph, find_links, path_between).</summary>
    public async Task<int> ShowGraphAsync(string tab, JsonObject graph)
    {
        string msg;
        lock (_lock)
        {
            var s = State(tab);
            s.LastGraph = graph;
            s.Selection = new();
            s.SelectionAt = DateTimeOffset.UtcNow;
            msg = new JsonObject { ["type"] = "graph", ["graph"] = graph.DeepClone() }.ToJsonString();
        }
        return await BroadcastAsync(tab, msg);
    }

    /// <summary>Change map for "changes" views. no grows with every map built: one that comes after a newer one is dropped.</summary>
    public async Task<int> ShowChangesAsync(string tab, JsonObject graph, long no)
    {
        string msg;
        lock (_lock)
        {
            var s = State(tab);
            if (no <= s.ChangesNo) return 0;
            s.ChangesNo = no;
            s.LastChanges = graph;
            msg = new JsonObject { ["type"] = "changes", ["graph"] = graph.DeepClone() }.ToJsonString();
        }
        return await BroadcastAsync(tab, msg, no);
    }

    private sealed record Pending(string Tab, string Text, TaskCompletionSource<string> Answer);
    private readonly ConcurrentDictionary<string, Pending> _pending = new();

    /// <summary>Ask the tab's window to do something (e.g. create a PR with stored credentials) and wait for its answer. A window
    /// that connects anew meanwhile (another folder, a lost connection) gets the request once more: what was on its way by the
    /// old connection may not have come. The window does each request once and gives its answer to both.</summary>
    public async Task<string?> RequestAsync(string tab, JsonObject msg, TimeSpan timeout)
    {
        var id = Guid.NewGuid().ToString("N");
        var tcs = new TaskCompletionSource<string>(TaskCreationOptions.RunContinuationsAsynchronously);
        msg["type"] = "request";
        msg["id"] = id;
        var text = msg.ToJsonString();
        _pending[id] = new(tab, text, tcs);
        try
        {
            // The tab's window may be starting or reconnecting (it reconnects every second): wait for it a little.
            var until = DateTime.UtcNow + WindowWait;
            while (await BroadcastAsync(tab, text, windowOnly: true) == 0)
            {
                if (DateTime.UtcNow >= until) { _miss[tab] = NoWindow; return null; }
                await Task.Delay(300);
            }
            var done = await Task.WhenAny(tcs.Task, Task.Delay(timeout));
            if (done == tcs.Task) return tcs.Task.Result;
            _miss[tab] = $"The Focus window did not answer in {timeout.TotalSeconds:0} s.";
            return null;
        }
        finally { _pending.TryRemove(id, out _); }
    }

    private static readonly TimeSpan WindowWait = TimeSpan.FromSeconds(15);
    private const string NoWindow = "No Focus window is connected to this tab right now (it may still be starting). " +
        "Wait a few seconds and call again; if it repeats, tell the user to close and reopen the tab.";
    private readonly ConcurrentDictionary<string, string> _miss = new();

    /// <summary>Why the last request to the tab's window got no answer (for the tool's reply to Claude).</summary>
    public string NoAnswer(string tab) => _miss.TryGetValue(tab, out var m) ? m : "The Focus window did not answer.";

    /// <summary>Any message for the tab's window (e.g. a commit message to put into the field).</summary>
    public Task<int> SendToTabAsync(string tab, JsonObject msg) => BroadcastAsync(tab, msg.ToJsonString());

    private async Task<int> BroadcastAsync(string tab, string text, long changesNo = 0, bool windowOnly = false)
    {
        var bytes = Encoding.UTF8.GetBytes(text);
        int sent = 0;
        foreach (var (id, c) in _clients)
        {
            if (c.Tab != tab || (windowOnly && !c.Window)) continue;
            if (c.Ws.State != WebSocketState.Open) { _clients.TryRemove(id, out _); continue; }
            try { await SendAsync(c, bytes, CancellationToken.None, changesNo); sent++; }
            catch
            {
                // a broken socket is dropped for good: close it, so the window sees it and reconnects (else it stays deaf)
                _clients.TryRemove(id, out _);
                try { c.Ws.Abort(); } catch { /* already gone */ }
            }
        }
        return sent;
    }

    // One send at a time per socket; a change map older than the one it has is not sent.
    private static async Task SendAsync(Client c, byte[] bytes, CancellationToken ct, long changesNo = 0)
    {
        await c.Send.WaitAsync(ct);
        try
        {
            if (changesNo > 0 && changesNo <= c.ChangesNo) return;
            if (changesNo > 0) c.ChangesNo = changesNo;
            await c.Ws.SendAsync(bytes, WebSocketMessageType.Text, true, ct);
        }
        finally { c.Send.Release(); }
    }

    public async Task RunClientAsync(WebSocket ws, string tab, bool window, CancellationToken ct)
    {
        var id = Guid.NewGuid();
        var client = new Client(ws, new SemaphoreSlim(1, 1), tab, window);
        _clients[id] = client;
        try
        {
            if (window)
                foreach (var p in _pending.Values.Where(p => p.Tab == tab))
                    await SendAsync(client, Encoding.UTF8.GetBytes(p.Text), ct);
            // Replay the tab's last data to a freshly connected panel.
            var replay = new List<(string Text, long ChangesNo)>();
            lock (_lock)
            {
                var s = State(tab);
                if (s.LastChanges != null)
                    replay.Add((new JsonObject { ["type"] = "changes", ["graph"] = s.LastChanges.DeepClone() }.ToJsonString(), s.ChangesNo));
                if (s.LastGraph != null)
                    replay.Add((new JsonObject { ["type"] = "graph", ["graph"] = s.LastGraph.DeepClone(), ["replay"] = true }.ToJsonString(), 0));
            }
            foreach (var (text, no) in replay)
                await SendAsync(client, Encoding.UTF8.GetBytes(text), ct, no);

            var buf = new byte[64 * 1024];
            using var ms = new MemoryStream();
            while (ws.State == WebSocketState.Open && !ct.IsCancellationRequested)
            {
                var r = await ws.ReceiveAsync(buf, ct);
                if (r.MessageType == WebSocketMessageType.Close) break;
                ms.Write(buf, 0, r.Count);
                if (!r.EndOfMessage) continue;
                HandleClientMessage(tab, Encoding.UTF8.GetString(ms.ToArray()));
                ms.SetLength(0);
            }
        }
        catch (OperationCanceledException) { }
        catch (WebSocketException) { }
        finally { _clients.TryRemove(id, out _); }
    }

    /// <summary>Window messages for other services (review: the reviewed branch of a review tab, for its change map).</summary>
    public event Action<string, JsonObject>? ClientMessage;

    private void HandleClientMessage(string tab, string text)
    {
        try
        {
            if (JsonNode.Parse(text) is not JsonObject msg) return;
            if ((string?)msg["type"] == "response" && (string?)msg["id"] is { } rid && _pending.TryGetValue(rid, out var waiter))
                waiter.Answer.TrySetResult((string?)msg["text"] ?? "");
            if ((string?)msg["type"] is "review") ClientMessage?.Invoke(tab, msg);
            if ((string?)msg["type"] == "select")
            {
                var nodes = msg["nodes"] as JsonArray ?? new JsonArray();
                lock (_lock) { var s = State(tab); s.Selection = (JsonArray)nodes.DeepClone(); s.SelectionAt = DateTimeOffset.UtcNow; }
            }
        }
        catch (JsonException) { /* ignore malformed */ }
    }
}

/// <summary>Tab id of the current MCP request (header X-Focus-Tab set in the tab's MCP config) and which of the tab's AIs
/// calls (header X-Focus-Agent: its id in the tab).</summary>
public sealed class TabContext(IHttpContextAccessor http)
{
    public string Tab
    {
        get
        {
            var h = http.HttpContext?.Request.Headers["X-Focus-Tab"].ToString();
            return string.IsNullOrWhiteSpace(h) ? UiHub.DefaultTab : h;
        }
    }

    /// <summary>Where the tab's window writes the pictures it makes for the AIs: .duo/tmp of the tab's own folder (header
    /// X-Focus-Home, set by Focus on the way); null when the call did not come through Focus.</summary>
    public string? Shots
    {
        get
        {
            var h = http.HttpContext?.Request.Headers["X-Focus-Home"].ToString();
            return string.IsNullOrWhiteSpace(h) ? null : Path.GetFullPath(Path.Combine(Uri.UnescapeDataString(h), ".duo", "tmp"));
        }
    }

    public const string NoChat = "Focus did not answer. Call again.";
    private static readonly HttpClient Focus = new(new SocketsHttpHandler { UseProxy = false }) { Timeout = Timeout.InfiniteTimeSpan };

    /// <summary>A call of the chat (post, history, media, news) or of the workflow: asked of Focus itself (its address is in the header
    /// X-Focus-Chat, set by Focus on the way), not of the window, which may be starting or busy. null = no answer.</summary>
    public async Task<string?> ChatAsync(System.Text.Json.Nodes.JsonObject msg, TimeSpan? longest = null)
    {
        var to = http.HttpContext?.Request.Headers["X-Focus-Chat"].ToString();
        if (string.IsNullOrWhiteSpace(to)) return null;
        try
        {
            using var body = new StringContent(msg.ToJsonString(), Encoding.UTF8, "application/json");
            using var end = new CancellationTokenSource(longest ?? TimeSpan.FromSeconds(30));
            using var r = await Focus.PostAsync(to, body, end.Token);
            return r.IsSuccessStatusCode ? await r.Content.ReadAsStringAsync() : null;
        }
        catch (Exception e) when (e is HttpRequestException or TaskCanceledException) { return null; }
    }

    /// <summary>The call is of a helper (subagent) of that AI (header X-Focus-Helper, set by Focus on the way).</summary>
    public bool Helper => http.HttpContext?.Request.Headers.ContainsKey("X-Focus-Helper") == true;

    /// <summary>The call is of a participant of the tab's workflow (header X-Focus-Worker, set by Focus on the way): the chat is not its.</summary>
    public bool Worker => http.HttpContext?.Request.Headers.ContainsKey("X-Focus-Worker") == true;
    /// <summary>... and somewhere in its scheme it may ask experts.</summary>
    public bool WorkerAsks => http.HttpContext?.Request.Headers["X-Focus-Worker"].ToString() == "experts";

    public string Agent
    {
        get
        {
            var h = http.HttpContext?.Request.Headers["X-Focus-Agent"].ToString();
            return string.IsNullOrWhiteSpace(h) ? "claude" : h;
        }
    }
}
