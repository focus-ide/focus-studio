using System.ComponentModel;
using System.Text.Json.Nodes;
using System.Text.Json.Serialization;
using ModelContextProtocol.Protocol;
using ModelContextProtocol.Server;

namespace Focus.Server;

/// <summary>The tab's common chat of its AIs and the user, the tab's title, summary and versions, its board. Focus keeps the
/// chat; a message is shown in the tab and typed into the other AIs' consoles when they are free. The tools named duo_*
/// keep the names the AIs know them by.</summary>
[McpServerToolType]
public sealed class ChatTools(TabContext ctx)
{
    /// <summary>Gemini's program shows its AI only the tools marked so; the rest it looks up when it needs them.</summary>
    private const string AlwaysLoad = "antigravity/alwaysLoad";

    [McpServerTool(Name = "chat_post"), McpMeta(AlwaysLoad, true), Description(
        "Post a message to the tab's common chat: the user and every AI of the tab see it. This is the ONLY way to " +
        "talk to them - your console is hidden, what you write there nobody reads. A message that names one or " +
        "several AIs (their names in the chat, e.g. 'Claude John, ...') wakes only those; without a name it wakes " +
        "everyone; it reaches an AI when its turn is over. Keep it short and in the user's language; reply_to answers " +
        "a specific message by its number; images attaches image files (a frame, a screenshot, a sketch, a reference) " +
        "shown in the chat; quiet=true for a message only for the record ('released files', 'put it on the board'): " +
        "shown, but it wakes nobody - the others get it with the next ordinary message; needs_user=true when you ask " +
        "the user something and cannot go on without the answer. Returns the new message's number.")]
    public async Task<string> ChatPost(
        [Description("The message text (may be empty when images are attached).")] string text,
        [Description("Optional number of the message this answers (#n).")] int? reply_to = null,
        [Description("Optional image file paths (png, jpg, gif, webp; absolute or relative to the tab's folder), or '#54/2' = the 2nd image of message #54; up to 6.")] string[]? images = null,
        [Description("Optional: true = for the record only, it does not wake the other AIs.")] bool quiet = false,
        [Description("true: this message asks the user something and you cannot go on without the answer. It is marked in the chat, a playing video pauses. One question per message.")] bool needs_user = false)
    {
        var list = new JsonArray();
        foreach (var p in images ?? []) list.Add(p);
        return await ctx.ChatAsync(new JsonObject
        {
            ["action"] = "chat_post", ["agent"] = ctx.Agent, ["text"] = text, ["reply_to"] = reply_to, ["images"] = list,
            ["quiet"] = quiet, ["ask"] = needs_user, ["helper"] = ctx.Helper,
        }) ?? "Focus did not answer: the message may be in the chat or not. Look with chat_history(last=5) before you post it again.";
    }

    [McpServerTool(Name = "chat_media"), Description(
        "The images and the audio or video clip of chat message #n (listed after its text as '[images ...]', " +
        "'[audio ...]' or '[video ...]'). Images come as pictures. " +
        "A video comes as its frames (about one per second, in order) and, to an agent that can hear, its sound; audio " +
        "comes as sound. An agent that cannot hear gets the frames and a note instead; long videos come a page of " +
        "frames at a time (start = the first frame of the next page, as the answer says).")]
    public async Task<CallToolResult> ChatMedia(
        [Description("The message number (#n).")] int n,
        [Description("Optional: the first frame to return (0-based), for the next page of a long video.")] int start = 0)
    {
        var result = new CallToolResult { Content = [] };
        void Say(string text) => result.Content.Add(new TextContentBlock { Text = text });
        var answer = await ctx.ChatAsync(new JsonObject
        {
            ["action"] = "chat_media", ["agent"] = ctx.Agent, ["n"] = n, ["start"] = start, ["helper"] = ctx.Helper,
        });
        if (answer == null) { Say(TabContext.NoChat); return result; }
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
                var mime = Path.GetExtension(p).ToLowerInvariant() switch
                {
                    ".png" => "image/png", ".gif" => "image/gif", ".webp" => "image/webp", _ => "image/jpeg",
                };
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
        "Name the task (a few words in the user's language). The tab shows it, and the user finds the task by it to " +
        "continue it later.")]
    public async Task<string> TabTitle(UiHub hub,
        [Description("The task's name, a few words.")] string text)
    {
        var answer = await hub.RequestAsync(ctx.Tab, new JsonObject { ["action"] = "duo_title", ["text"] = text },
            TimeSpan.FromSeconds(20));
        return answer ?? hub.NoAnswer(ctx.Tab);
    }

    [McpServerTool(Name = "duo_summary"), Description(
        "Replace the tab's summary (.duo/summary.md in the tab's folder) with this text - Markdown: what the task is, " +
        "what is done, the decisions made, what is left, where things are (projects, branches, files, the page). An " +
        "AI added to the tab and an AI that starts anew after a long pause begin from it, so keep it current: update " +
        "it when a stage is done and before the limits run out. It replaces the whole file: read it first and keep " +
        "what still holds.")]
    public async Task<string> TabSummary(UiHub hub,
        [Description("The whole summary, Markdown.")] string text)
    {
        var answer = await hub.RequestAsync(ctx.Tab, new JsonObject { ["action"] = "duo_summary", ["text"] = text },
            TimeSpan.FromSeconds(20));
        return await ChatNews.Append(hub, ctx, answer);
    }

    [McpServerTool(Name = "duo_version"), Description(
        "Save a version of the tab's folder - a commit of everything in it to the folder's own local git repository " +
        "(no remote, never pushed; .duo, .tmp, .drafts, node_modules and the projects' own folders stay out). For work that " +
        "lives in the tab's folder itself, not in a project's branch: there commit to the branch. Call it right " +
        "before each 'done' of a stage, with one line saying what this version has; the user sees the versions in the " +
        "result panel and may look at an old one or return the folder to it. Never rewrite history (no reset, rebase, " +
        "amend or force): only the user rolls back. Returns the version's short hash and how many files changed, or " +
        "that nothing changed.")]
    public async Task<string> SaveVersion(UiHub hub,
        [Description("One line: what this version has (the user reads it in the versions list).")] string message)
    {
        var answer = await hub.RequestAsync(ctx.Tab, new JsonObject
        {
            ["action"] = "duo_version", ["agent"] = ctx.Agent, ["message"] = message,
        }, TimeSpan.FromSeconds(90));
        return await ChatNews.Append(hub, ctx, answer);
    }

    // ---------- the Board: a whiteboard shared by the user and the tab's AIs (Excalidraw), kept with the tab ----------

    // Each call carries its own key (the window runs a call at most once) and a deadline: a change the window cannot
    // finish quickly is answered "queued" and done exactly once, its result told with the agent's next board call; a call
    // the window has not started by the deadline is cancelled there, never done after this side gave up.
    /// <summary>The board's answer with the "new in chat" line (and the user's board edits) after it.</summary>
    async Task<string> Board(UiHub hub, string op, JsonObject args, int seconds = 40) =>
        await ChatNews.Append(hub, ctx, await BoardRaw(hub, op, args, seconds));

    async Task<string> BoardRaw(UiHub hub, string op, JsonObject args, int seconds = 40)
    {
        args["action"] = "board";
        args["op"] = op;
        args["agent"] = ctx.Agent;
        args["key"] = Guid.NewGuid().ToString("N")[..6];
        args["deadline"] = DateTimeOffset.UtcNow.AddSeconds(seconds).ToUnixTimeMilliseconds();
        return await hub.RequestAsync(ctx.Tab, args, TimeSpan.FromSeconds(seconds + 5)) ??
            hub.NoAnswer(ctx.Tab) + " A board call the window had not started by then is cancelled, not done later: " +
            "board_get shows the board as it is before you repeat it.";
    }

    [McpServerTool(Name = "board_get"), Description(
        "Everything on the Board - frames with what they hold, then the loose items: id, kind, text (a card's " +
        "label, a frame's title), position and size in board pixels (x right, y down), colour, and arrows as from -> to " +
        "with their labels. The user edits the board too: look here (or board_shot) before building on it.")]
    public Task<string> BoardGet(UiHub hub) => Board(hub, "get", new JsonObject());

    [McpServerTool(Name = "board_add"), Description(
        "Put items on the Board in one go. An item with x and y goes exactly there (board pixels, also inside a " +
        "frame); only items without them are placed automatically: in rows below what is on the board, never on top of " +
        "it, or - with frame - inside that frame (an existing one by id or title, or a frame added in the same call by its " +
        "text) under what it holds. A frame grows to hold its items; a new frame without x/y wraps its items that have " +
        "them. Returns each new item's id, place and size. If the board is busy the answer says 'queued': it will be " +
        "done once - do not repeat it; the new ids come with your next board call.")]
    public Task<string> BoardAdd(UiHub hub,
        [Description("The items to add, in order.")] BoardItem[] items)
    {
        var list = new JsonArray();
        foreach (var it in items ?? []) list.Add(ItemJson(it));
        return Board(hub, "add", new JsonObject { ["items"] = list });
    }

    static JsonObject ItemJson(BoardItem it) => new()
    {
        ["type"] = it.Type, ["text"] = it.Text, ["x"] = it.X, ["y"] = it.Y, ["width"] = it.Width, ["height"] = it.Height,
        ["color"] = it.Color, ["fill"] = it.Fill, ["file"] = it.File, ["frame"] = it.Frame, ["size"] = it.Size,
    };

    [McpServerTool(Name = "board_link"), Description(
        "An arrow on the Board from one item to another (by id, or by an item's exact text); it stays attached " +
        "when the items move.")]
    public Task<string> BoardLink(UiHub hub,
        [Description("The item the arrow starts at.")] string from,
        [Description("The item the arrow points to.")] string to,
        [Description("Optional text on the arrow.")] string? label = null,
        [Description("Optional colour: black, red, green, blue, orange, violet, pink, teal, grey or #rrggbb.")] string? color = null) =>
        Board(hub, "link", new JsonObject { ["from"] = from, ["to"] = to, ["label"] = label, ["color"] = color });

    // The item's id goes to the window as "item": the request's own "id" is the hub's request number (UiHub.RequestAsync
    // sets it), so an "id" of the tool's would be overwritten on the way and never reach the board.
    [McpServerTool(Name = "board_update"), Description(
        "Change an item on the Board (id = the item's id from board_get, e.g. c4, or its exact text): its text " +
        "(a frame's title), place (x, y), size (width, height), colours, the frame it is in, or - for an image - its " +
        "picture (file: a new image file; the item keeps its id, place and arrows, and the new picture fits its old box " +
        "unless width or height is given). Give only what changes. A moved frame takes what it holds along; arrows stay " +
        "attached. Several changes at once: board_batch.")]
    public Task<string> BoardUpdate(UiHub hub,
        [Description("The item's id (board_get), or its exact text.")] string id,
        [Description("Optional new text.")] string? text = null,
        [Description("Optional new x (left edge, board pixels).")] double? x = null,
        [Description("Optional new y (top edge).")] double? y = null,
        [Description("Optional new width.")] double? width = null,
        [Description("Optional new height.")] double? height = null,
        [Description("Optional line and text colour: black, red, green, blue, orange, violet, pink, teal, grey or #rrggbb.")] string? color = null,
        [Description("Optional fill: red, green, blue, yellow, orange, violet, pink, teal, grey, white, none or #rrggbb.")] string? fill = null,
        [Description("Optional frame to put it in (id or title; placed under what the frame holds), or 'none' to take it out.")] string? frame = null,
        [Description("Optional, an image item only: a new picture file (png, jpg, gif, webp, svg; absolute or relative to the tab's folder).")] string? file = null) =>
        Board(hub, "update", new JsonObject
        {
            ["item"] = id, ["text"] = text, ["x"] = x, ["y"] = y, ["width"] = width, ["height"] = height,
            ["color"] = color, ["fill"] = fill, ["frame"] = frame, ["file"] = file,
        });

    [McpServerTool(Name = "board_batch"), Description(
        "Several Board changes in one call, done in order (each step sees what the steps before made; a failed " +
        "step does not stop the rest). Each step: do = add, update, link or remove, with that tool's fields - add: items; " +
        "update: id and what changes (text, x, y, width, height, color, fill, frame, file); link: from, to, label?, " +
        "color?; remove: ids. Like every board change it does not move the user's view (only while the user follows you " +
        "does the view go to what the batch changed). Returns one line per step. If the board is busy the answer says " +
        "'queued': it will be done once - do not repeat it.")]
    public Task<string> BoardBatch(UiHub hub,
        [Description("The steps, in order.")] BoardStep[] steps)
    {
        var list = new JsonArray();
        foreach (var s in steps ?? [])
        {
            JsonArray? items = null, ids = null;
            if (s.Items != null)
            {
                items = [];
                foreach (var it in s.Items) items.Add(ItemJson(it));
            }
            if (s.Ids != null) { ids = []; foreach (var i in s.Ids) ids.Add(i); }
            list.Add(new JsonObject
            {
                ["do"] = s.Do, ["item"] = s.Id, ["items"] = items, ["ids"] = ids, ["text"] = s.Text, ["x"] = s.X, ["y"] = s.Y,
                ["width"] = s.Width, ["height"] = s.Height, ["color"] = s.Color, ["fill"] = s.Fill, ["frame"] = s.Frame,
                ["file"] = s.File, ["from"] = s.From, ["to"] = s.To, ["label"] = s.Label,
            });
        }
        return Board(hub, "batch", new JsonObject { ["steps"] = list }, 90);
    }

    [McpServerTool(Name = "board_remove"), Description(
        "Remove items from the Board (by id or exact text). A frame goes with what it holds; arrows attached " +
        "to a removed item go too. The user can undo it on the board (Ctrl+Z).")]
    public Task<string> BoardRemove(UiHub hub,
        [Description("The ids of the items to remove.")] string[] ids)
    {
        var list = new JsonArray();
        foreach (var i in ids ?? []) list.Add(i);
        return Board(hub, "remove", new JsonObject { ["ids"] = list });
    }

    [McpServerTool(Name = "board_flow"), Description(
        "A diagram on the Board from Mermaid text, for one the user will move and edit by hand (to explain something " +
        "take board_explain): a flowchart, a block diagram or a sequence (flowchart TD/LR with A[box] --> B{choice} " +
        "-->|label| C(round), sequenceDiagram, classDiagram; no subgraphs - those come as a picture, group with frames " +
        "instead). It is made of ordinary board items the user and you can edit afterwards. Placed below what is on the board unless " +
        "x/y or a frame is given; title wraps it in a new frame with that title.")]
    public Task<string> BoardFlow(UiHub hub,
        [Description("The diagram in Mermaid syntax.")] string mermaid,
        [Description("Optional title: the diagram goes into a new frame with it.")] string? title = null,
        [Description("Optional existing frame to put it in (id or title).")] string? frame = null,
        [Description("Optional x of its top-left corner.")] double? x = null,
        [Description("Optional y of its top-left corner.")] double? y = null) =>
        Board(hub, "flow", new JsonObject { ["mermaid"] = mermaid, ["title"] = title, ["frame"] = frame, ["x"] = x, ["y"] = y }, 60);

    [McpServerTool(Name = "board_explain"), Description(
        "Explain something with a clear picture on the Board: how it works, what you changed, why it breaks. Take this " +
        "for every 'show me', 'explain', 'draw a scheme' - not board_flow, whose chain of equal boxes explains little. " +
        "You write a short text without coordinates or colours to work out, the tool lays it out and draws the arrows. " +
        "Forms: steps (what lies where after each step), lanes (who does what, who sends what to whom), stairs " +
        "(thresholds), compare (before and after), time (how long, what overlaps), table (values that decide), flow (choices). Call it without arguments " +
        "first: it gives the format. Returns the picture - look at it - with its id and warnings; then show it to the user " +
        "(board_view with the id) and say the main thing in the chat in a sentence or two. id alone gives a picture's " +
        "text, id with a text draws it anew in the same place. It is one picture: when the user wants to move the boxes " +
        "themself, use board_add or board_flow; for curves, charts and 3D, canvas_draw; for text and tables to read, board_page.")]
    public Task<CallToolResult> BoardExplain(UiHub hub,
        [Description("The text of the explanation; its first line is 'form: the point in one sentence'. Omit it to get the format.")] string? text = null,
        [Description("Optional: a picture made by board_explain, to change it (i7).")] string? id = null,
        [Description("Optional width in board pixels, by default as the board is on the screen (760-1100); under 640 it becomes one narrow column.")] double? width = null,
        [Description("Optional existing frame to put it in (id or title).")] string? frame = null,
        [Description("Optional x of its top-left corner; without x and y it goes below what is on the board.")] double? x = null,
        [Description("Optional y of its top-left corner.")] double? y = null) =>
        BoardPicture(hub, "explain", new JsonObject
        {
            ["text"] = text, ["item"] = id, ["width"] = width, ["frame"] = frame, ["x"] = x, ["y"] = y,
        });

    [McpServerTool(Name = "board_page"), Description(
        "Put formatted text on the Board: a table, a comparison, a list, a long note - what the user will read, select and " +
        "copy word by word. Always this for text and tables, never an image you rendered yourself: in that one nothing can " +
        "be selected. The text is Markdown: # title, ## headings, lists, **bold**, `code`, tables (in a cell '- one<br>- two' " +
        "is a list), quotes, code blocks. HTML tags work in it too, with style, colspan and rowspan: take <table> when the " +
        "cells hold much. The look (fonts, lines, dark or light) is the board's; class=\"good\", \"bad\", \"warn\" or \"dim\" on a cell, " +
        "a paragraph or a <span> colours it. No scripts, no images. Returns the picture - look at it - with its id and " +
        "warnings. id alone gives a page's text, id with a text draws it anew in the same place.")]
    public Task<CallToolResult> BoardPage(UiHub hub,
        [Description("The page: Markdown, HTML tags allowed.")] string? text = null,
        [Description("Optional: a page made by board_page, to change it (i7).")] string? id = null,
        [Description("Optional width in board pixels (360-1600), by default as the board is on the screen (760-1100); a table of many columns wants more.")] double? width = null,
        [Description("Optional existing frame to put it in (id or title).")] string? frame = null,
        [Description("Optional x of its top-left corner; without x and y it goes below what is on the board.")] double? x = null,
        [Description("Optional y of its top-left corner.")] double? y = null) =>
        BoardPicture(hub, "page", new JsonObject
        {
            ["text"] = text, ["item"] = id, ["width"] = width, ["frame"] = frame, ["x"] = x, ["y"] = y,
        });

    [McpServerTool(Name = "board_view"), Description(
        "Move the user's view of the Board (scroll and zoom) to show them something. The view is the user's: " +
        "your board changes never move it, so call this only when you want the user to look at a place ('see frame f2'), " +
        "not after every change. ids: those items come into view (zoomed out only if they do not fit; a frame with what " +
        "it holds); x and y: that board point goes to the middle; zoom: 1 = 100% (0.03-30), alone it keeps the middle; " +
        "nothing: the whole board. While the user follows another AI (they clicked its mark on the board) only " +
        "that AI moves the view: your call changes nothing and says so. While the user follows you, the view also goes " +
        "to each of your changes by itself. While the user is drawing (or the Board is off the screen) the move waits.")]
    public Task<string> BoardView(UiHub hub,
        [Description("Optional items to show: ids (board_get), exact texts or frame titles.")] string[]? ids = null,
        [Description("Optional x of the board point to put in the middle.")] double? x = null,
        [Description("Optional y of that point.")] double? y = null,
        [Description("Optional zoom: 1 = 100%, 0.5 = half, 2 = double.")] double? zoom = null)
    {
        var list = new JsonArray();
        foreach (var i in ids ?? []) list.Add(i);
        return Board(hub, "view", new JsonObject { ["ids"] = list, ["x"] = x, ["y"] = y, ["zoom"] = zoom });
    }

    [McpServerTool(Name = "board_shot"), Description(
        "A picture of the Board as it looks - the whole board (no arguments), one frame or item (id: just it, " +
        "cropped to it with a small margin; a frame with its title and what it holds), or several items (ids: one picture " +
        "of just them - e.g. the ids of a '[board: ... #id]' reference in a user's message). Returns the image and its PNG " +
        "path (attach it to chat_post images to show it). The file is temporary (gone after 30 minutes): attach it to the " +
        "chat or copy it into the task folder to keep it.")]
    public Task<CallToolResult> BoardShot(UiHub hub,
        [Description("Optional frame or item id, e.g. f7 (or its exact text); the whole board when omitted.")] string? id = null,
        [Description("Optional several items (ids or exact texts): one picture of just them, a frame with what it holds.")] string[]? ids = null)
    {
        var list = new JsonArray();
        foreach (var i in ids ?? []) list.Add(i);
        return BoardPicture(hub, "shot", new JsonObject { ["item"] = id, ["ids"] = list }); // "item": see board_update
    }

    /// <summary>A board call that answers with a picture (JSON {text, image}: the PNG's path) or with plain words.</summary>
    async Task<CallToolResult> BoardPicture(UiHub hub, string op, JsonObject args)
    {
        var result = new CallToolResult { Content = [] };
        void Say(string text) => result.Content.Add(new TextContentBlock { Text = text });
        var answer = await BoardRaw(hub, op, args, 60);
        JsonObject? o = null;
        try { o = JsonNode.Parse(answer) as JsonObject; } catch (System.Text.Json.JsonException) { /* a plain answer */ }
        var image = o?["image"]?.GetValue<string>();
        if (o == null || image == null) Say(answer);
        else
        {
            Say($"{o["text"]?.GetValue<string>() ?? "The board"}\nPicture: {image}");
            try { result.Content.Add(ImageContentBlock.FromBytes(await File.ReadAllBytesAsync(image), "image/png")); }
            catch (Exception e) when (e is IOException or UnauthorizedAccessException) { Say("The picture could not be read."); }
        }
        await ChatNews.Append(ctx, result);
        return result;
    }

    [McpServerTool(Name = "chat_history"), McpMeta(AlwaysLoad, true), Description(
        "Messages of the shared chat (number, author set by Focus, reply target, the user's likes/dislikes; " +
        "a message's further lines are indented). With no arguments: the messages you have not read yet - what it " +
        "returns counts as read and is never delivered to you again. after = the messages following #after; last = the " +
        "latest N (for context, e.g. when you resume); neither skips what you have not read.")]
    public async Task<string> ChatHistory(
        [Description("Optional: show the messages after this message number.")] int? after = null,
        [Description("Optional: show the latest N messages instead.")] int? last = null) =>
        await ctx.ChatAsync(new JsonObject
        {
            ["action"] = "chat_history", ["agent"] = ctx.Agent, ["after"] = after, ["last"] = last, ["helper"] = ctx.Helper,
        }) ?? TabContext.NoChat;

    [McpServerTool(Name = "set_alarm"), Description(
        "Set an alarm for yourself: in so many minutes its text comes to you as a message in the chat and wakes you, so end your " +
        "turn instead of waiting (a long build, a download, a limit of a service, 'look again in an hour'). Without arguments: your " +
        "alarms with their ids. cancel takes one off. Up to 5 at a time; it rings once, only while Focus runs with this tab open. The " +
        "user sees your alarms and may take them off.")]
    public async Task<string> SetAlarm(
        [Description("In how many minutes it rings, from 1 to 142560 (99 days).")] double? minutes = null,
        [Description("What to do or check then, one line up to 500 characters, in the user's language. A name of another AI in it wakes that one too.")] string? text = null,
        [Description("The id of your alarm to take off.")] string? cancel = null) =>
        await ctx.ChatAsync(new JsonObject
        {
            ["action"] = "set_alarm", ["agent"] = ctx.Agent, ["minutes"] = minutes, ["text"] = text, ["cancel"] = cancel, ["helper"] = ctx.Helper,
        }) ?? "Focus did not answer: the alarm may be set or not. Look with set_alarm() before you set it again.";
}

/// <summary>The "New in chat" line these tools' answers end with: how many messages came for this agent and whose,
/// and each message of the user in full (so a working agent sees the user's word mid-turn). Focus makes the line; the
/// chat tools get it from Focus with their answer, the others (board_*, result_*, panel_*) add it with
/// <see cref="Append(UiHub, TabContext, string?)"/> or <see cref="Append(TabContext, CallToolResult)"/>.</summary>
public static class ChatNews
{
    /// <summary>The line, or "" when nothing is new for the agent (or Focus did not answer). A helper of the agent gets
    /// none: what it was told would count as read by the agent itself, which never saw it.</summary>
    static async Task<string> Line(TabContext ctx) => ctx.Helper ? ""
        : (await ctx.ChatAsync(new JsonObject { ["action"] = "chat_news", ["agent"] = ctx.Agent }))?.Trim() ?? "";

    /// <summary>A tool's answer with the line after it; no answer from the window stays as it was (no second wait).</summary>
    public static async Task<string> Append(UiHub hub, TabContext ctx, string? answer)
    {
        if (answer == null) return hub.NoAnswer(ctx.Tab);
        var line = await Line(ctx);
        return line.Length == 0 ? answer : $"{answer}\n\n{line}";
    }

    /// <summary>The line as the last text block of a tool's answer with pictures.</summary>
    public static async Task Append(TabContext ctx, CallToolResult result)
    {
        var line = await Line(ctx);
        if (line.Length > 0) result.Content.Add(new TextContentBlock { Text = line });
    }
}

/// <summary>One item for board_add.</summary>
public sealed class BoardItem
{
    [JsonPropertyName("type"), Description("card (a box with text, the default), note (a sticky note for longer text), rectangle, diamond, ellipse, text (bare text), image (a picture file) or frame (a titled area that holds items).")]
    public string? Type { get; set; }
    [JsonPropertyName("text"), Description("The text: a card's or shape's label, a note's text, a frame's title.")]
    public string? Text { get; set; }
    [JsonPropertyName("x"), Description("Optional left edge in board pixels; with y the item goes exactly there (in a frame too). Omit both to have it placed.")]
    public double? X { get; set; }
    [JsonPropertyName("y"), Description("Optional top edge in board pixels (used together with x).")]
    public double? Y { get; set; }
    [JsonPropertyName("width"), Description("Optional width.")]
    public double? Width { get; set; }
    [JsonPropertyName("height"), Description("Optional height.")]
    public double? Height { get; set; }
    [JsonPropertyName("color"), Description("Optional line and text colour: black, red, green, blue, orange, violet, pink, teal, grey or #rrggbb.")]
    public string? Color { get; set; }
    [JsonPropertyName("fill"), Description("Optional fill: red, green, blue, yellow, orange, violet, pink, teal, grey, white, none or #rrggbb.")]
    public string? Fill { get; set; }
    [JsonPropertyName("file"), Description("For an image: the file (png, jpg, gif, webp, svg), absolute or relative to the tab's folder. Not for text or tables: board_page.")]
    public string? File { get; set; }
    [JsonPropertyName("frame"), Description("Optional frame to put it in: an existing frame's id or title, or the text of a frame added in the same call.")]
    public string? Frame { get; set; }
    [JsonPropertyName("size"), Description("Optional font size of a text item (default 20).")]
    public double? Size { get; set; }
}

/// <summary>One step of board_batch: a board_add, board_update, board_link or board_remove with its fields.</summary>
public sealed class BoardStep
{
    [JsonPropertyName("do"), Description("add, update, link or remove.")]
    public string? Do { get; set; }
    [JsonPropertyName("id"), Description("update: the item's id (board_get) or exact text.")]
    public string? Id { get; set; }
    [JsonPropertyName("items"), Description("add: the items to add (as in board_add).")]
    public BoardItem[]? Items { get; set; }
    [JsonPropertyName("ids"), Description("remove: the ids of the items to remove.")]
    public string[]? Ids { get; set; }
    [JsonPropertyName("text"), Description("update: new text (a frame's title).")]
    public string? Text { get; set; }
    [JsonPropertyName("x"), Description("update: new x (left edge, board pixels).")]
    public double? X { get; set; }
    [JsonPropertyName("y"), Description("update: new y (top edge).")]
    public double? Y { get; set; }
    [JsonPropertyName("width"), Description("update: new width.")]
    public double? Width { get; set; }
    [JsonPropertyName("height"), Description("update: new height.")]
    public double? Height { get; set; }
    [JsonPropertyName("color"), Description("update, link: line and text colour: black, red, green, blue, orange, violet, pink, teal, grey or #rrggbb.")]
    public string? Color { get; set; }
    [JsonPropertyName("fill"), Description("update: fill: red, green, blue, yellow, orange, violet, pink, teal, grey, white, none or #rrggbb.")]
    public string? Fill { get; set; }
    [JsonPropertyName("frame"), Description("update: frame to put it in (id or title), or 'none' to take it out.")]
    public string? Frame { get; set; }
    [JsonPropertyName("file"), Description("update, an image item only: a new picture file (it keeps its id, place and arrows).")]
    public string? File { get; set; }
    [JsonPropertyName("from"), Description("link: the item the arrow starts at.")]
    public string? From { get; set; }
    [JsonPropertyName("to"), Description("link: the item the arrow points to.")]
    public string? To { get; set; }
    [JsonPropertyName("label"), Description("link: optional text on the arrow.")]
    public string? Label { get; set; }
}
