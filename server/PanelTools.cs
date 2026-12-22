using System.ComponentModel;
using System.Text.Json.Nodes;
using ModelContextProtocol.Server;

namespace Focus.Server;

/// <summary>The AIs' half of the tab: which set of frames stands there (git, the map, the board, the result), and YouTube.</summary>
[McpServerToolType]
public sealed class PanelTools(TabContext ctx)
{
    async Task<string> Ask(UiHub hub, string action, JsonObject args)
    {
        args["action"] = action;
        args["agent"] = ctx.Agent;
        return await ChatNews.Append(hub, ctx, await hub.RequestAsync(ctx.Tab, args, TimeSpan.FromSeconds(20)));
    }

    [McpServerTool(Name = "frames_set"), Description(
        "Choose what the user sees beside the chat: one of the ready sets of frames. Sets: git (a narrow column: the branch, its " +
        "changes and commits), code (git and the change map), code_result (git, the map and the task's page), result (the page " +
        "alone, large), board (the shared whiteboard, large), board_result (the board and the page), map_board (the map and the " +
        "board: to explain how code works), none (nothing). The user sets the sizes; a frame that leaves keeps its content. " +
        "Tools that show something switch to a set with its frame by themselves (result_open, board_add, open_branch, a " +
        "diagram). The set is common to all the AIs of the tab. A set the user has chosen themself is not changed: propose " +
        "another in the chat first. Returns what is on the page now.")]
    public Task<string> FramesSet(UiHub hub,
        [Description("none, git, code, code_result, result, board, board_result or map_board.")] string set,
        [Description("True only when the user has just said yes to this set: it then replaces their own choice.")] bool user_agreed = false) =>
        Ask(hub, "frames", new JsonObject { ["op"] = "set", ["set"] = Id(set), ["agreed"] = user_agreed });

    [McpServerTool(Name = "frames_get"), Description(
        "Which set of frames is on the user's page beside the chat, and who chose it.")]
    public Task<string> FramesGet(UiHub hub) => Ask(hub, "frames", new JsonObject { ["op"] = "get" });

    [McpServerTool(Name = "youtube_open"), Description(
        "Open YouTube for the user in the tab's YouTube frame. Do it when everything is discussed and a long piece of work " +
        "begins, so that the user can watch while you work; not while you still have questions, and not again if they have " +
        "declined. It pauses by itself when an AI needs the user (chat_post with needs_user). Without url the frame opens " +
        "with the user's last video or the search field.")]
    public Task<string> YoutubeOpen(UiHub hub,
        [Description("Optional link to a video or a playlist (youtube.com, youtu.be).")] string? url = null) =>
        Ask(hub, "youtube", new JsonObject { ["op"] = "open", ["url"] = url });

    [McpServerTool(Name = "youtube_pause"), Description("Pause the video in the tab's YouTube frame. Returns what is in the player.")]
    public Task<string> YoutubePause(UiHub hub) => Ask(hub, "youtube", new JsonObject { ["op"] = "pause" });

    [McpServerTool(Name = "youtube_play"), Description(
        "Go on with the paused video in the tab's YouTube frame, e.g. when the user has answered. Returns what is in the player.")]
    public Task<string> YoutubePlay(UiHub hub) => Ask(hub, "youtube", new JsonObject { ["op"] = "play" });

    [McpServerTool(Name = "youtube_fold"), Description(
        "Fold the YouTube frame into its thin bar when the user asks for it (the sound goes on: youtube_pause stops it).")]
    public Task<string> YoutubeFold(UiHub hub) => Ask(hub, "youtube", new JsonObject { ["op"] = "fold" });

    static string Id(string set) => (set ?? "").Trim().ToLowerInvariant();
}
