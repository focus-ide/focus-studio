using System.ComponentModel;
using System.Text.Json.Nodes;
using ModelContextProtocol.Server;

namespace Focus.Server;

/// <summary>Focus Duo: the Result - the task's page (a playable, a 3D scene, a site) shown to the user next to the chat.
/// Each agent looks and acts on its own hidden copy of it (the user's view and the partner's copy are never touched);
/// result_open opens the page for everyone.</summary>
[McpServerToolType]
public sealed class ResultTools(TabContext ctx)
{
    const string Devices = "phone (390x844), phone-landscape (844x390) or desktop (1280x800)";

    Task<string> Ask(UiHub hub, string op, JsonObject args, int seconds = 60)
    {
        args["action"] = "result";
        args["op"] = op;
        args["agent"] = ctx.Agent;
        return Send(hub, args, seconds);
    }

    async Task<string> Send(UiHub hub, JsonObject args, int seconds) =>
        await hub.RequestAsync(ctx.Tab, args, TimeSpan.FromSeconds(seconds)) ?? hub.NoAnswer(ctx.Tab);

    [McpServerTool(Name = "result_open"), Description(
        "Focus Duo: open the task's page in the Result pane next to the chat - for the user and in both agents' own " +
        "copies. An .html file (or its folder: index.html), absolute or relative to the Duo folder; its task folder is " +
        "served over http on this computer (modules and fetch work) and the page reloads by itself when files there " +
        "change. A local dev server address (http://127.0.0.1:<port>/) works too.")]
    public Task<string> ResultOpen(UiHub hub,
        [Description("The page: path to an .html file or its folder, or http://127.0.0.1:<port>/...")] string path,
        [Description("Optional device for everyone: " + Devices + ".")] string? device = null) =>
        Ask(hub, "open", new JsonObject { ["path"] = path, ["device"] = device }, 40);

    [McpServerTool(Name = "result_shot"), Description(
        "Focus Duo: a screenshot of YOUR copy of the result page. Returns the PNG path (attach it to chat_post images to " +
        "show it). The shot's pixels are the page's coordinates for result_tap.")]
    public Task<string> ResultShot(UiHub hub,
        [Description("Optional device for your copy: " + Devices + " (default: the one everyone looks at).")] string? device = null) =>
        Ask(hub, "shot", new JsonObject { ["device"] = device });

    [McpServerTool(Name = "result_frames"), Description(
        "Focus Duo: a series of screenshots of YOUR copy, one every interval_ms - judge anything that moves frame by " +
        "frame. Returns the PNG paths with their times.")]
    public Task<string> ResultFrames(UiHub hub,
        [Description("How many frames (2..40, default 8).")] int count = 8,
        [Description("Milliseconds between frames (30..5000, default 100).")] int interval_ms = 100,
        [Description("Optional device for your copy: " + Devices + ".")] string? device = null) =>
        Ask(hub, "frames", new JsonObject { ["count"] = count, ["interval_ms"] = interval_ms, ["device"] = device },
            Math.Clamp(count, 2, 40) * Math.Clamp(interval_ms, 30, 5000) / 1000 + 60);

    [McpServerTool(Name = "result_tap"), Description(
        "Focus Duo: tap (touch on phones, a mouse click on desktop) YOUR copy at a point in the page's pixels - the " +
        "pixels of result_shot. hold_ms holds it (a long press).")]
    public Task<string> ResultTap(UiHub hub,
        [Description("X in page pixels.")] int x,
        [Description("Y in page pixels.")] int y,
        [Description("Optional hold in ms (default 60).")] int? hold_ms = null) =>
        Ask(hub, "tap", new JsonObject { ["x"] = x, ["y"] = y, ["hold_ms"] = hold_ms });

    [McpServerTool(Name = "result_swipe"), Description(
        "Focus Duo: a swipe or drag on YOUR copy from (x, y) to (x2, y2) in page pixels, over duration_ms.")]
    public Task<string> ResultSwipe(UiHub hub,
        [Description("Start X.")] int x, [Description("Start Y.")] int y,
        [Description("End X.")] int x2, [Description("End Y.")] int y2,
        [Description("Optional duration in ms (default 300).")] int? duration_ms = null) =>
        Ask(hub, "swipe", new JsonObject { ["x"] = x, ["y"] = y, ["x2"] = x2, ["y2"] = y2, ["duration_ms"] = duration_ms });

    [McpServerTool(Name = "result_key"), Description(
        "Focus Duo: press a key in YOUR copy: ArrowLeft/Right/Up/Down, Space, Enter, Escape, Tab, Backspace, Shift, " +
        "a letter or digit, F1..F12. hold_ms holds it (to move in a game).")]
    public Task<string> ResultKey(UiHub hub,
        [Description("The key.")] string key,
        [Description("Optional hold in ms (default 50).")] int? hold_ms = null) =>
        Ask(hub, "key", new JsonObject { ["key"] = key, ["hold_ms"] = hold_ms });

    [McpServerTool(Name = "result_console"), Description(
        "Focus Duo: the console of YOUR copy since the last call - errors (uncaught exceptions, files not found), " +
        "warnings and logs, and its reloads. Check it after every change.")]
    public Task<string> ResultConsole(UiHub hub) => Ask(hub, "console", new JsonObject(), 40);

    [McpServerTool(Name = "result_reload"), Description(
        "Focus Duo: reload YOUR copy of the page (start it anew). Edits in the task folder reload every copy by themselves.")]
    public Task<string> ResultReload(UiHub hub) => Ask(hub, "reload", new JsonObject(), 40);
}
