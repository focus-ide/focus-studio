using System.ComponentModel;
using System.Text.Json.Nodes;
using ModelContextProtocol.Server;

namespace Focus.Server;

/// <summary>The AIs' half of the tab: which panels stand there and where (map, git, YouTube, board, result). The AIs open
/// and close them; the user only looks and changes the sizes.</summary>
[McpServerToolType]
public sealed class PanelTools(TabContext ctx)
{
    async Task<string> Ask(UiHub hub, string action, JsonObject args)
    {
        args["action"] = action;
        args["agent"] = ctx.Agent;
        return await DuoNews.Append(hub, ctx, await hub.RequestAsync(ctx.Tab, args, TimeSpan.FromSeconds(20)));
    }

    [McpServerTool(Name = "panel_open"), Description(
        "Open a panel in the AIs' half of the tab (the other half is the chat), or move and resize one that is open. Panels: " +
        "map (the change map, diagrams, drawings), git (the project's files, changes, commits), youtube, board (the shared " +
        "whiteboard), result (the task's page). The user can move them but not open or close: you decide what is useful to see now and " +
        "close what is not. A panel docks to a side of the free space and takes size percent of it; the first one takes " +
        "all of it. git is always a column of the whole height, left or right, that keeps its width; with nothing else open the map " +
        "stands beside it. Tools that show something open their panel " +
        "themselves (map_show_code, board_add, result_open, open_branch); call this to put it where it fits. The panels are " +
        "common to all the AIs of the tab: the answer lists what is open, where and by whom - do not close another AI's " +
        "panel while it is in use.")]
    public Task<string> PanelOpen(UiHub hub,
        [Description("map, git, youtube, board or result.")] string panel,
        [Description("Optional side to dock it to: left, right, top or bottom (git: left or right). Default: a side that fits, or where it stands now.")] string? side = null,
        [Description("Optional size in percent of the AIs' half: the width for left/right, the height for top/bottom (10-90).")] int? size = null) =>
        Ask(hub, "panel", new JsonObject
        {
            ["op"] = "open", ["panel"] = Kind(panel), ["side"] = side?.Trim().ToLowerInvariant(),
            ["size"] = size is { } s ? Math.Clamp(s, 10, 90) : null,
        });

    [McpServerTool(Name = "panel_close"), Description(
        "Close a panel of the AIs' half (map, git, youtube, board, result) that is not needed any more; its content is kept " +
        "and comes back when it is opened again. With no panel open the chat takes the whole tab. Returns what is still open.")]
    public Task<string> PanelClose(UiHub hub, [Description("map, git, youtube, board or result.")] string panel) =>
        Ask(hub, "panel", new JsonObject { ["op"] = "close", ["panel"] = Kind(panel) });

    [McpServerTool(Name = "panel_list"), Description(
        "Which panels are open in the AIs' half of the tab: where each stands and who opened it.")]
    public Task<string> PanelList(UiHub hub) => Ask(hub, "panel", new JsonObject { ["op"] = "list" });

    [McpServerTool(Name = "youtube_open"), Description(
        "Open YouTube for the user in the tab's YouTube panel. Do it when everything is discussed and a long piece of work " +
        "begins, so that the user can watch while you work; not while you still have questions, and not again if they have " +
        "declined. It pauses by itself when an AI needs the user (chat_post with needs_user). Without url the panel opens " +
        "with the user's last video or the search field.")]
    public Task<string> YoutubeOpen(UiHub hub,
        [Description("Optional link to a video or a playlist (youtube.com, youtu.be).")] string? url = null) =>
        Ask(hub, "youtube", new JsonObject { ["op"] = "open", ["url"] = url });

    [McpServerTool(Name = "youtube_pause"), Description("Pause the video in the tab's YouTube panel. Returns what is in the player.")]
    public Task<string> YoutubePause(UiHub hub) => Ask(hub, "youtube", new JsonObject { ["op"] = "pause" });

    [McpServerTool(Name = "youtube_play"), Description(
        "Go on with the paused video in the tab's YouTube panel, e.g. when the user has answered. Returns what is in the player.")]
    public Task<string> YoutubePlay(UiHub hub) => Ask(hub, "youtube", new JsonObject { ["op"] = "play" });

    static string Kind(string panel) => (panel ?? "").Trim().ToLowerInvariant();
}
