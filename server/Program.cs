using System.Diagnostics;
using System.Net.WebSockets;
using Focus.Server;

// Args: --port <n> --project <dir> [--parent-pid <pid>]
// Read-only index check: --project <dir> --index-selftest <file> (loads, changes the file in memory, prints timings).
if (args.Contains("--index-selftest")) return await CodeIndex.SelfTestAsync(args);

var opts = ServerOptions.Parse(args);
// Reading git (status, diff) must not take .git/index.lock: it would collide with Focus's writes (jump, commit).
Environment.SetEnvironmentVariable("GIT_OPTIONAL_LOCKS", "0");

var builder = WebApplication.CreateBuilder(new WebApplicationOptions { Args = Array.Empty<string>() });
builder.Logging.ClearProviders();
builder.Logging.AddSimpleConsole(o => o.SingleLine = true);
builder.Logging.SetMinimumLevel(LogLevel.Warning);
builder.WebHost.UseUrls($"http://127.0.0.1:{opts.Port}");

builder.Services.AddSingleton(opts);
builder.Services.AddSingleton<UiHub>();
builder.Services.AddSingleton<CodeIndex>();
builder.Services.AddSingleton<ChangeMaps>();
builder.Services.AddHttpContextAccessor();
builder.Services.AddScoped<TabContext>();
builder.Services
    .AddMcpServer(o => o.ServerInfo = new() { Name = "focus", Version = "0.1.0" })
    .WithHttpTransport(o => o.Stateless = true)
    .WithTools<GraphTools>()
    .WithTools<CodeTools>()
    .WithTools<CanvasTools>()
    .WithTools<ChangeTools>()
    .WithTools<LayerTools>()
    .WithTools<ChatTools>()
    .WithTools<ResultTools>()
    .WithTools<PanelTools>()
    .WithTools<FlowTools>()
    .WithTools<TemplateTools>()
    .WithTools<ToolTools>()
    .WithTools<ExpertTools>()
    // A participant of a workflow has two tools of its own (with those of the experts where its scheme lets it ask them), the AIs of the chat have the rest.
    // A tab whose branch folder was switched to another branch outside Focus: every tool answer ends with the warning
    // (open_branch, use_project and jump_here are the ways out, their answers say what happens).
    .WithRequestFilters(f => f.AddListToolsFilter(next => async (request, ct) =>
    {
        var result = await next(request, ct);
        var (worker, asks) = WhoAsks(request.Services);
        result.Tools = [.. result.Tools.Where(t => FlowTools.Allowed(t.Name, worker, asks))];
        return result;
    }).AddCallToolFilter(next => async (request, ct) =>
    {
        var (worker, asks) = WhoAsks(request.Services);
        if (!FlowTools.Allowed(request.Params?.Name, worker, asks)) return FlowTools.Refused;
        var result = await next(request, ct);
        if (request.Params?.Name is "open_branch" or "use_project" or "jump_here" || request.Services is not { } sp) return result;
        var tab = sp.GetService<IHttpContextAccessor>() is { } http ? new TabContext(http).Tab : null;
        if (tab != null && sp.GetService<ChangeMaps>()?.Find(tab)?.FolderNote() is { } note)
            result.Content.Add(new ModelContextProtocol.Protocol.TextContentBlock { Text = note });
        return result;
    }));

static (bool Worker, bool Asks) WhoAsks(IServiceProvider? sp) => sp?.GetService<IHttpContextAccessor>() is { } http && new TabContext(http) is { Worker: true } c ? (true, c.WorkerAsks) : (false, false);

var app = builder.Build();
// Only programs of this computer get in. A web page in a browser reaches 127.0.0.1 too, but it is told by its Origin (the
// Focus window's page is a file; the AIs and Focus itself send none) or, under a name of its own that points here, by Host.
app.Use(async (ctx, next) =>
{
    var host = ctx.Request.Host;
    if (host.Host is not ("127.0.0.1" or "localhost") || host.Port != opts.Port || ctx.Request.Headers.Origin.ToString() is not ("" or "file://"))
    {
        ctx.Response.StatusCode = StatusCodes.Status403Forbidden;
        return;
    }
    await next(ctx);
});
app.UseWebSockets();

app.MapGet("/health", () => Results.Ok(new { ok = true, project = opts.Project }));
app.MapMcp("/mcp");
GhostCode.Map(app); // change map ghost cards: what a click on C# code points at, callers (GET /code/at, /code/callers)

// Claude Code hooks (PreToolUse / PostToolUse on Edit|Write|MultiEdit) come here with their stdin JSON; tab = whose edit.
app.MapPost("/hook/{phase}", async (string phase, HttpContext ctx, ChangeMaps maps) =>
{
    try
    {
        var body = await System.Text.Json.Nodes.JsonNode.ParseAsync(ctx.Request.Body);
        var file = (string?)body?["tool_input"]?["file_path"];
        if (string.IsNullOrEmpty(file)) return Results.NoContent();
        var map = maps.Get(ctx.Request.Query["tab"].ToString() is { Length: > 0 } tab ? tab : UiHub.DefaultTab);
        if (!Path.IsPathRooted(file)) file = Path.Combine((string?)body?["cwd"] ?? opts.Project, file);
        if (phase == "pre")
        {
            await ThinCopy.MaterializeAsync(opts.Project, file); // thin copy: bring the asset in before the tool runs
            if ((string?)body?["tool_name"] != "Read") map.OnPreEdit(file);
        }
        else if (phase == "post") await map.OnPostEditAsync(file);
    }
    catch (Exception ex) { Console.Error.WriteLine($"hook {phase}: {ex.Message}"); }
    return Results.NoContent();
});

// Focus pauses the background git status while it writes to the repository (jump, commit); answers once a running
// git command has finished. ms=0 = go on; the pause also ends by itself.
app.MapPost("/git-pause", async (int ms, ChangeMaps maps) => { await maps.PauseGitAsync(ms); return Results.Ok(); });

// Focus is about to stop this server (the folder's last tab closes, the quit): the maps go to their files first.
app.MapPost("/save", (ChangeMaps maps) => { maps.SaveAll(); return Results.Ok(); });

app.Map("/ws", async (HttpContext ctx, UiHub hub, ChangeMaps maps) =>
{
    if (!ctx.WebSockets.IsWebSocketRequest) { ctx.Response.StatusCode = 400; return; }
    using WebSocket ws = await ctx.WebSockets.AcceptWebSocketAsync();
    var tab = ctx.Request.Query["tab"].ToString();
    if (string.IsNullOrWhiteSpace(tab)) tab = UiHub.DefaultTab;
    maps.ListenToWindow();
    var map = maps.Get(tab);
    // review tab: only the reviewed branch's commits. The tab's own connection (it always names the branch, maybe empty)
    // sets the mode, so a review tab turned into a branch tab (open_branch) is one no more; a view's short connection
    // (tab only) leaves it.
    var review = ctx.Request.Query["review"].ToString() == "1";
    if (review || ctx.Request.Query.ContainsKey("branch"))
    {
        map.Review = review;
        map.ReadsMain = ctx.Request.Query["main"].ToString() == "1"; // talk or branch search tab: no work of its own
    }
    if (ctx.Request.Query["doubt"].ToString() is { Length: > 0 } dm) map.DoubtMark = dm; // review mark names, user's language
    if (ctx.Request.Query["issue"].ToString() is { Length: > 0 } im) map.IssueMark = im;
    var parent = ctx.Request.Query["parent"].ToString();
    if (!string.IsNullOrWhiteSpace(parent)) maps.Get(tab).Parent = parent; // branch parent for the "branch" diffs
    var branch = ctx.Request.Query["branch"].ToString();
    if (!string.IsNullOrWhiteSpace(branch)) maps.Get(tab).Branch = branch; // the folder may be switched to another branch
    // the window is registered at once (requests from Claude reach it), then the tab's sheet comes
    var run = hub.RunClientAsync(ws, tab, review || ctx.Request.Query.ContainsKey("branch"), ctx.RequestAborted);
    // the tab's own connection: whether its folder is on its branch is told on the next git tick
    if (review || ctx.Request.Query.ContainsKey("branch")) map.TellFolderAgain();
    await map.ShowAsync();
    await run;
});

void SaveMaps() => app.Services.GetRequiredService<ChangeMaps>().SaveAll();
app.Lifetime.ApplicationStopping.Register(SaveMaps);

// Exit together with the window process (no orphaned servers).
if (opts.ParentPid is int ppid)
{
    _ = Task.Run(async () =>
    {
        while (true)
        {
            await Task.Delay(1000);
            try { using var p = Process.GetProcessById(ppid); if (p.HasExited) break; }
            catch { break; }
        }
        SaveMaps();
        Environment.Exit(0);
    });
}

// Warm up the code index in background so the first query is fast.
_ = Task.Run(async () =>
{
    try { await app.Services.GetRequiredService<CodeIndex>().EnsureLoadedAsync(); }
    catch (Exception ex) { Console.Error.WriteLine("Code index failed: " + ex.Message); }
});

Console.WriteLine($"FOCUS_READY port={opts.Port}");
app.Run();
return 0;

public sealed class ServerOptions
{
    public int Port { get; init; } = 47800;
    public string Project { get; init; } = Directory.GetCurrentDirectory();
    public int? ParentPid { get; init; }

    public static ServerOptions Parse(string[] args)
    {
        int port = 47800; string project = Directory.GetCurrentDirectory(); int? parent = null;
        for (int i = 0; i < args.Length - 1; i++)
        {
            switch (args[i])
            {
                case "--port": port = int.Parse(args[++i]); break;
                case "--project": project = Path.GetFullPath(args[++i]); break;
                case "--parent-pid": parent = int.Parse(args[++i]); break;
            }
        }
        return new ServerOptions { Port = port, Project = project, ParentPid = parent };
    }
}
