using System.ComponentModel;
using System.Text.Json.Nodes;
using ModelContextProtocol.Protocol;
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

    [McpServerTool(Name = "chat_media"), Description(
        "Focus Duo: the audio or video clip of chat message #n (shown in the chat as '[audio ...]' or '[video ...]'). " +
        "A video comes as its frames (about one per second, in order) and, to an agent that can hear, its sound; audio " +
        "comes as sound. An agent that cannot hear gets the frames and a note instead; long videos come a page of " +
        "frames at a time (start = the first frame of the next page, as the answer says).")]
    public async Task<CallToolResult> ChatMedia(UiHub hub,
        [Description("The message number (#n).")] int n,
        [Description("Optional: the first frame to return (0-based), for the next page of a long video.")] int start = 0)
    {
        var result = new CallToolResult { Content = [] };
        void Say(string text) => result.Content.Add(new TextContentBlock { Text = text });
        var answer = await hub.RequestAsync(ctx.Tab, new JsonObject
        {
            ["action"] = "chat_media", ["agent"] = ctx.Agent, ["n"] = n, ["start"] = start,
        }, TimeSpan.FromSeconds(30));
        if (answer == null) { Say(hub.NoAnswer(ctx.Tab)); return result; }
        JsonObject? o = null;
        try { o = JsonNode.Parse(answer) as JsonObject; } catch (System.Text.Json.JsonException) { /* a plain answer */ }
        if (o == null) { Say(answer); return result; }
        Say(o["text"]?.GetValue<string>() ?? "");
        var missing = 0;
        foreach (var f in o["frames"] as JsonArray ?? [])
        {
            try
            {
                var p = f!.GetValue<string>();
                var mime = p.EndsWith(".png", StringComparison.OrdinalIgnoreCase) ? "image/png" : "image/jpeg";
                result.Content.Add(ImageContentBlock.FromBytes(await File.ReadAllBytesAsync(p), mime));
            }
            catch (Exception e) when (e is IOException or UnauthorizedAccessException or InvalidOperationException) { missing++; }
        }
        foreach (var a in o["audio"] as JsonArray ?? [])
        {
            try { result.Content.Add(AudioContentBlock.FromBytes(await File.ReadAllBytesAsync(a!.GetValue<string>()), "audio/wav")); }
            catch (Exception e) when (e is IOException or UnauthorizedAccessException or InvalidOperationException) { missing++; }
        }
        if (missing > 0) Say($"{missing} file(s) of the clip could not be read (deleted?).");
        return result;
    }

    [McpServerTool(Name = "duo_title"), Description(
        "Focus Duo: name the task (a few words in the user's language). The Duo's tab shows it, and the user finds the " +
        "Duo by it to continue it later.")]
    public async Task<string> DuoTitle(UiHub hub,
        [Description("The task's name, a few words.")] string text)
    {
        var answer = await hub.RequestAsync(ctx.Tab, new JsonObject { ["action"] = "duo_title", ["text"] = text },
            TimeSpan.FromSeconds(20));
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
