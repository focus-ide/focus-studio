using System.ComponentModel;
using System.Text.Json.Nodes;
using System.Text.Json.Serialization;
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

    // ---------- the Board: a whiteboard shared by the user and both agents (Excalidraw), kept with the Duo ----------

    async Task<string> Board(UiHub hub, string op, JsonObject args, int seconds = 40)
    {
        args["action"] = "board";
        args["op"] = op;
        args["agent"] = ctx.Agent;
        return await hub.RequestAsync(ctx.Tab, args, TimeSpan.FromSeconds(seconds)) ?? hub.NoAnswer(ctx.Tab);
    }

    [McpServerTool(Name = "board_get"), Description(
        "Focus Duo: everything on the Board - frames with what they hold, then the loose items: id, kind, text (a card's " +
        "label, a frame's title), position and size in board pixels (x right, y down), colour, and arrows as from -> to " +
        "with their labels. The user edits the board too: look here (or board_shot) before building on it.")]
    public Task<string> BoardGet(UiHub hub) => Board(hub, "get", new JsonObject());

    [McpServerTool(Name = "board_add"), Description(
        "Focus Duo: put items on the Board in one go. Items without x/y are laid out in rows below what is on the board, " +
        "never on top of it; items with frame go inside that frame (an existing one by id or title, or a frame added in " +
        "the same call by its text) - the frame grows to hold them. Returns each new item's id, place and size.")]
    public Task<string> BoardAdd(UiHub hub,
        [Description("The items to add, in order.")] BoardItem[] items)
    {
        var list = new JsonArray();
        foreach (var it in items ?? [])
            list.Add(new JsonObject
            {
                ["type"] = it.Type, ["text"] = it.Text, ["x"] = it.X, ["y"] = it.Y, ["width"] = it.Width, ["height"] = it.Height,
                ["color"] = it.Color, ["fill"] = it.Fill, ["file"] = it.File, ["frame"] = it.Frame, ["size"] = it.Size,
            });
        return Board(hub, "add", new JsonObject { ["items"] = list });
    }

    [McpServerTool(Name = "board_link"), Description(
        "Focus Duo: an arrow on the Board from one item to another (by id, or by an item's exact text); it stays attached " +
        "when the items move.")]
    public Task<string> BoardLink(UiHub hub,
        [Description("The item the arrow starts at.")] string from,
        [Description("The item the arrow points to.")] string to,
        [Description("Optional text on the arrow.")] string? label = null,
        [Description("Optional colour: black, red, green, blue, orange, violet, pink, teal, grey or #rrggbb.")] string? color = null) =>
        Board(hub, "link", new JsonObject { ["from"] = from, ["to"] = to, ["label"] = label, ["color"] = color });

    [McpServerTool(Name = "board_update"), Description(
        "Focus Duo: change an item on the Board: its text (a frame's title), place, size, colours, or the frame it is in. " +
        "A moved frame takes what it holds along; arrows stay attached.")]
    public Task<string> BoardUpdate(UiHub hub,
        [Description("The item's id (board_get), or its exact text.")] string id,
        [Description("Optional new text.")] string? text = null,
        [Description("Optional new x (left edge, board pixels).")] double? x = null,
        [Description("Optional new y (top edge).")] double? y = null,
        [Description("Optional new width.")] double? width = null,
        [Description("Optional new height.")] double? height = null,
        [Description("Optional line and text colour: black, red, green, blue, orange, violet, pink, teal, grey or #rrggbb.")] string? color = null,
        [Description("Optional fill: red, green, blue, yellow, orange, violet, pink, teal, grey, white, none or #rrggbb.")] string? fill = null,
        [Description("Optional frame to put it in (id or title; placed under what the frame holds), or 'none' to take it out.")] string? frame = null) =>
        Board(hub, "update", new JsonObject
        {
            ["id"] = id, ["text"] = text, ["x"] = x, ["y"] = y, ["width"] = width, ["height"] = height,
            ["color"] = color, ["fill"] = fill, ["frame"] = frame,
        });

    [McpServerTool(Name = "board_remove"), Description(
        "Focus Duo: remove items from the Board (by id or exact text). A frame goes with what it holds; arrows attached " +
        "to a removed item go too. The user can undo it on the board (Ctrl+Z).")]
    public Task<string> BoardRemove(UiHub hub,
        [Description("The ids of the items to remove.")] string[] ids)
    {
        var list = new JsonArray();
        foreach (var i in ids ?? []) list.Add(i);
        return Board(hub, "remove", new JsonObject { ["ids"] = list });
    }

    [McpServerTool(Name = "board_flow"), Description(
        "Focus Duo: a diagram on the Board from Mermaid text - the quick way to a flowchart, a block diagram or a " +
        "sequence (flowchart TD/LR with A[box] --> B{choice} -->|label| C(round), sequenceDiagram, classDiagram; no " +
        "subgraphs - those come as a picture, group with frames instead). It is " +
        "made of ordinary board items the user and you can edit afterwards. Placed below what is on the board unless " +
        "x/y or a frame is given; title wraps it in a new frame with that title.")]
    public Task<string> BoardFlow(UiHub hub,
        [Description("The diagram in Mermaid syntax.")] string mermaid,
        [Description("Optional title: the diagram goes into a new frame with it.")] string? title = null,
        [Description("Optional existing frame to put it in (id or title).")] string? frame = null,
        [Description("Optional x of its top-left corner.")] double? x = null,
        [Description("Optional y of its top-left corner.")] double? y = null) =>
        Board(hub, "flow", new JsonObject { ["mermaid"] = mermaid, ["title"] = title, ["frame"] = frame, ["x"] = x, ["y"] = y }, 60);

    [McpServerTool(Name = "board_shot"), Description(
        "Focus Duo: a picture of the Board as it looks - the whole board, or one frame or item. Returns the image and its " +
        "PNG path (attach it to chat_post images to show it).")]
    public async Task<CallToolResult> BoardShot(UiHub hub,
        [Description("Optional frame or item id (or its exact text); the whole board when omitted.")] string? id = null)
    {
        var result = new CallToolResult { Content = [] };
        void Say(string text) => result.Content.Add(new TextContentBlock { Text = text });
        var answer = await Board(hub, "shot", new JsonObject { ["id"] = id }, 60);
        JsonObject? o = null;
        try { o = JsonNode.Parse(answer) as JsonObject; } catch (System.Text.Json.JsonException) { /* a plain answer */ }
        var image = o?["image"]?.GetValue<string>();
        if (o == null || image == null) { Say(answer); return result; }
        Say($"{o["text"]?.GetValue<string>() ?? "The board"}: {image}");
        try { result.Content.Add(ImageContentBlock.FromBytes(await File.ReadAllBytesAsync(image), "image/png")); }
        catch (Exception e) when (e is IOException or UnauthorizedAccessException) { Say("The picture could not be read."); }
        return result;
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

/// <summary>One item for board_add.</summary>
public sealed class BoardItem
{
    [JsonPropertyName("type"), Description("card (a box with text, the default), note (a sticky note for longer text), rectangle, diamond, ellipse, text (bare text), image (a picture file) or frame (a titled area that holds items).")]
    public string? Type { get; set; }
    [JsonPropertyName("text"), Description("The text: a card's or shape's label, a note's text, a frame's title.")]
    public string? Text { get; set; }
    [JsonPropertyName("x"), Description("Optional left edge in board pixels; omit to have it placed.")]
    public double? X { get; set; }
    [JsonPropertyName("y"), Description("Optional top edge in board pixels.")]
    public double? Y { get; set; }
    [JsonPropertyName("width"), Description("Optional width.")]
    public double? Width { get; set; }
    [JsonPropertyName("height"), Description("Optional height.")]
    public double? Height { get; set; }
    [JsonPropertyName("color"), Description("Optional line and text colour: black, red, green, blue, orange, violet, pink, teal, grey or #rrggbb.")]
    public string? Color { get; set; }
    [JsonPropertyName("fill"), Description("Optional fill: red, green, blue, yellow, orange, violet, pink, teal, grey, white, none or #rrggbb.")]
    public string? Fill { get; set; }
    [JsonPropertyName("file"), Description("For an image: the file (png, jpg, gif, webp, svg), absolute or relative to the Duo folder.")]
    public string? File { get; set; }
    [JsonPropertyName("frame"), Description("Optional frame to put it in: an existing frame's id or title, or the text of a frame added in the same call.")]
    public string? Frame { get; set; }
    [JsonPropertyName("size"), Description("Optional font size of a text item (default 20).")]
    public double? Size { get; set; }
}
