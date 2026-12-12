using System.ComponentModel;
using System.Text.Json.Nodes;
using ModelContextProtocol.Server;

namespace Focus.Server;

/// <summary>Focus Duo: the shared chat of the two agents (Claude and ChatGPT) and the user. Focus keeps the chat; a
/// message is shown in the tab and typed into the other agent's terminal when it is free.</summary>
[McpServerToolType]
public sealed class DuoTools(TabContext ctx)
{
    [McpServerTool(Name = "chat_post"), Description(
        "Focus Duo: post a message to the shared chat (the user and your partner see it; it reaches the partner when its " +
        "turn is over). The ONLY way to talk to your partner. Keep it short; reply_to answers a specific message by its " +
        "number; images attaches image files (a frame, a screenshot, a sketch, a reference) shown in the chat. Returns the " +
        "new message's number.")]
    public async Task<string> ChatPost(UiHub hub,
        [Description("The message text (may be empty when images are attached).")] string text,
        [Description("Optional number of the message this answers (#n).")] int? reply_to = null,
        [Description("Optional image file paths (png, jpg, gif, webp; absolute or relative to the Duo folder), up to 6.")] string[]? images = null)
    {
        var list = new JsonArray();
        foreach (var p in images ?? []) list.Add(p);
        var answer = await hub.RequestAsync(ctx.Tab, new JsonObject
        {
            ["action"] = "chat_post", ["agent"] = ctx.Agent, ["text"] = text, ["reply_to"] = reply_to, ["images"] = list,
        }, TimeSpan.FromSeconds(30));
        return answer ?? hub.NoAnswer(ctx.Tab);
    }

    [McpServerTool(Name = "chat_history"), Description(
        "Focus Duo: the last messages of the shared chat (number, author, reply target, the user's likes/dislikes).")]
    public async Task<string> ChatHistory(UiHub hub,
        [Description("How many of the latest messages (default 30).")] int last = 30)
    {
        var answer = await hub.RequestAsync(ctx.Tab, new JsonObject
        {
            ["action"] = "chat_history", ["agent"] = ctx.Agent, ["last"] = last,
        }, TimeSpan.FromSeconds(20));
        return answer ?? hub.NoAnswer(ctx.Tab);
    }
}
