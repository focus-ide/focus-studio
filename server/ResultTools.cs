using System.ComponentModel;
using System.Text.Json.Nodes;
using System.Text.Json.Serialization;
using ModelContextProtocol.Protocol;
using ModelContextProtocol.Server;

namespace Focus.Server;

/// <summary>The Result - the task's page (a game, a 3D scene, a site) shown to the user in the tab's result panel.
/// Each AI looks and acts on its own hidden copy of it (the user's view and the other AIs' copies are never touched);
/// result_open opens the page for everyone.</summary>
[McpServerToolType]
public sealed class ResultTools(TabContext ctx)
{
    const string Devices = "phone (390x844), phone-landscape (844x390) or desktop (1280x800)";
    const string ShotArg = "Optional id of the shot the points come from (s7): the action is refused when that shot's size " +
        "is not your copy's size now. Without it your latest shot's size is checked.";

    /// <summary>Focus's answer with the "new in chat" line after it (a busy agent sees the user's word mid-turn).</summary>
    async Task<string> Ask(UiHub hub, string op, JsonObject args, int seconds = 60) =>
        await ChatNews.Append(hub, ctx, await Raw(hub, op, args, seconds));

    Task<string?> Raw(UiHub hub, string op, JsonObject args, int seconds)
    {
        args["action"] = "result";
        args["op"] = op;
        args["agent"] = ctx.Agent;
        return hub.RequestAsync(ctx.Tab, args, TimeSpan.FromSeconds(seconds));
    }

    /// <summary>An answer with pictures: Focus answers {"text", "images": [files]}; the pictures come as images.</summary>
    async Task<CallToolResult> AskImages(UiHub hub, string op, JsonObject args, int seconds)
    {
        var result = new CallToolResult { Content = [] };
        void Say(string text) => result.Content.Add(new TextContentBlock { Text = text });
        var answer = await Raw(hub, op, args, seconds);
        if (answer == null) { Say(hub.NoAnswer(ctx.Tab)); return result; }
        await AddImages(answer, result, Say);
        await ChatNews.Append(ctx, result);
        return result;
    }

    static async Task AddImages(string answer, CallToolResult result, Action<string> Say)
    {
        JsonObject? o = null;
        if (answer.StartsWith('{'))
            try { o = JsonNode.Parse(answer) as JsonObject; } catch (System.Text.Json.JsonException) { /* a plain answer */ }
        if (o == null) { Say(answer); return; }
        Say(o["text"]?.GetValue<string>() ?? "");
        foreach (var f in o["images"] as JsonArray ?? [])
        {
            var p = f?.GetValue<string>();
            if (string.IsNullOrEmpty(p)) continue;
            var mime = p.EndsWith(".png", StringComparison.OrdinalIgnoreCase) ? "image/png" : "image/jpeg";
            try { result.Content.Add(ImageContentBlock.FromBytes(await File.ReadAllBytesAsync(p), mime)); }
            catch (Exception e) when (e is IOException or UnauthorizedAccessException) { Say($"The picture could not be read: {p}"); }
        }
    }

    [McpServerTool(Name = "result_open"), Description(
        "Open the task's page in the tab's result panel - for the user and in every AI's own " +
        "copy. An .html file (or its folder: index.html), absolute or relative to the tab's folder; its task folder is " +
        "served over http on this computer (modules and fetch work). When a file the page loaded changes, the page " +
        "reloads (a burst of writes is one reload); other files and dot-folders such as .drafts/ and .tmp/ never reload it. " +
        "A local dev server address (http://127.0.0.1:<port>/) works too. Pointer lock: in the user's pane a click " +
        "may take the real mouse (Esc gives it back); your hidden copy cannot hold a real mouse, so there it is played - " +
        "requestPointerLock() makes document.pointerLockElement that element and fires pointerlockchange (never " +
        "pointerlockerror); exitPointerLock() or Escape (result_key) clears it.")]
    public Task<string> ResultOpen(UiHub hub,
        [Description("The page: path to an .html file or its folder, or http://127.0.0.1:<port>/...")] string path,
        [Description("Optional size the page is made for, for everyone (the user's pane too): " + Devices +
            ". For your own copy only use result_device.")] string? device = null,
        [Description("Optional: your copy starts with empty storage (localStorage, IndexedDB) of its own; the user's " +
            "and the other AIs' saves stay.")] bool clean = false) =>
        Ask(hub, "open", new JsonObject { ["path"] = path, ["device"] = device, ["clean"] = clean }, 40);

    [McpServerTool(Name = "result_windows"), Description(
        "Show 1 to 9 pages or files side by side in the result panel, for the user and in every AI's own copy: stages of one model, a scene " +
        "before and after, versions of a picture, a video, a sound, a text or a table. The mouse, the wheel and the keys go to all windows at once: models turn " +
        "together, scenes are flown through together (W A S D), pictures are scaled at one place; two windows can also lie under a curtain. Do not write a page for " +
        "comparing: this is it. Files: .html pages (your own viewer of a scene too), glb gltf fbx obj stl, pictures, videos, sounds, md csv json and code. Pages must be of one kind to move " +
        "alike; for exactness a page may say where its camera is: window.focusView = { get: () => ({...}), set: (state) => {...} } with plain data; the page under the user's hand is asked each " +
        "frame, the others are put there.")]
    public Task<string> ResultWindows(UiHub hub,
        [Description("The files, absolute or relative to the tab's folder, or local addresses http://127.0.0.1:<port>/..., in the order of the windows.")] string[] files,
        [Description("Optional: the words over the windows, in the same order, in the user's language: \"before\", \"after\"; without them the files' names.")] string[]? labels = null) =>
        Ask(hub, "windows", new JsonObject { ["files"] = new JsonArray([.. files.Select(f => (JsonNode?)f)]), ["labels"] = new JsonArray([.. (labels ?? []).Select(f => (JsonNode?)f)]) }, 40);

    [McpServerTool(Name = "result_device"), Description(
        "The size of YOUR copy, kept until you change it: shots, frames and taps all use it. The user's pane " +
        "and the other AIs' copies keep theirs.")]
    public Task<string> ResultDevice(UiHub hub,
        [Description(Devices + ", or shared (follow the user's pane again).")] string device) =>
        Ask(hub, "device", new JsonObject { ["device"] = device }, 40);

    [McpServerTool(Name = "result_pin"), Description(
        "Pin YOUR copy - edits of the page's files no longer reload it (a long check is not cut short); " +
        "the answers of the result_* tools then say that a new version exists. on=false follows the edits again " +
        "(and loads the new version at once).")]
    public Task<string> ResultPin(UiHub hub,
        [Description("true pins, false unpins.")] bool on = true) =>
        Ask(hub, "pin", new JsonObject { ["on"] = on }, 40);

    [McpServerTool(Name = "result_shot"), Description(
        "A screenshot of YOUR copy - returned as the image, with its id (s7), size and a short path relative " +
        "to the tab's folder (attach it to chat_post images to show it). Its pixels are the page's points for " +
        "result_tap / result_swipe / result_touch at that size.")]
    public Task<CallToolResult> ResultShot(UiHub hub,
        [Description("Optional size for this one shot: " + Devices + " (default: your copy's size). Taps after a shot " +
            "of another size are refused - change your copy's size with result_device instead.")] string? device = null,
        [Description("Optional: save as PNG (default JPEG).")] bool png = false) =>
        AskImages(hub, "shot", new JsonObject { ["device"] = device, ["png"] = png }, 60);

    [McpServerTool(Name = "result_frames"), Description(
        "A series of screenshots of YOUR copy, one every interval_ms - judge anything that moves frame by " +
        "frame. Returns one contact sheet with each frame's number and time (the frames stay on disk one by one).")]
    public Task<CallToolResult> ResultFrames(UiHub hub,
        [Description("How many frames (2..40, default 8).")] int count = 8,
        [Description("Milliseconds between frames (30..5000, default 100).")] int interval_ms = 100,
        [Description("Optional size for this series: " + Devices + ".")] string? device = null,
        [Description("Optional: save the frames as PNG (default JPEG).")] bool png = false) =>
        AskImages(hub, "frames", new JsonObject { ["count"] = count, ["interval_ms"] = interval_ms, ["device"] = device, ["png"] = png },
            Math.Clamp(count, 2, 40) * Math.Clamp(interval_ms, 30, 5000) / 1000 + 60);

    [McpServerTool(Name = "result_tap"), Description(
        "Tap (touch on phones, a mouse click on desktop) YOUR copy at a point in the page's pixels - the " +
        "pixels of result_shot at your copy's size. hold_ms holds it (a long press).")]
    public Task<string> ResultTap(UiHub hub,
        [Description("X in page pixels.")] int x,
        [Description("Y in page pixels.")] int y,
        [Description("Optional hold in ms (default 60).")] int? hold_ms = null,
        [Description(ShotArg)] string? shot = null) =>
        Ask(hub, "tap", new JsonObject { ["x"] = x, ["y"] = y, ["hold_ms"] = hold_ms, ["shot"] = shot });

    [McpServerTool(Name = "result_swipe"), Description(
        "A swipe or drag on YOUR copy from (x, y) to (x2, y2) in page pixels, over duration_ms - the whole " +
        "gesture at once (to look while the finger is held use result_touch).")]
    public Task<string> ResultSwipe(UiHub hub,
        [Description("Start X.")] int x, [Description("Start Y.")] int y,
        [Description("End X.")] int x2, [Description("End Y.")] int y2,
        [Description("Optional duration in ms (default 300).")] int? duration_ms = null,
        [Description(ShotArg)] string? shot = null) =>
        Ask(hub, "swipe", new JsonObject { ["x"] = x, ["y"] = y, ["x2"] = x2, ["y2"] = y2, ["duration_ms"] = duration_ms, ["shot"] = shot });

    [McpServerTool(Name = "result_touch"), Description(
        "One phase of a touch on YOUR copy - down (press), move (drag, over duration_ms), up (release) or " +
        "cancel. Take result_shot / result_frames between the phases to see the page while the finger is held (an aim, " +
        "a drag). id tells fingers apart (two fingers: id 0 and 1). On desktop it is the mouse button (one finger).")]
    public Task<string> ResultTouch(UiHub hub,
        [Description("down, move, up or cancel.")] string phase,
        [Description("X in page pixels (down, move; optional for up).")] int? x = null,
        [Description("Y in page pixels.")] int? y = null,
        [Description("Optional finger id 0..9 (default 0).")] int id = 0,
        [Description("Optional: a move glides there over this many ms (default at once).")] int? duration_ms = null,
        [Description(ShotArg)] string? shot = null) =>
        Ask(hub, "touch", new JsonObject
        {
            ["phase"] = phase, ["x"] = x, ["y"] = y, ["finger"] = id, ["duration_ms"] = duration_ms, ["shot"] = shot,
        });

    [McpServerTool(Name = "result_pinch"), Description(
        "A two-finger pinch on YOUR copy around (x, y): the fingers go from `from` px apart to `to` px apart " +
        "(to > from zooms in). On desktop it is Ctrl + mouse wheel at that point.")]
    public Task<string> ResultPinch(UiHub hub,
        [Description("Center X.")] int x, [Description("Center Y.")] int y,
        [Description("Distance between the fingers at the start, px.")] int from,
        [Description("Distance at the end, px.")] int to,
        [Description("Optional duration in ms (default 400).")] int? duration_ms = null,
        [Description(ShotArg)] string? shot = null) =>
        Ask(hub, "pinch", new JsonObject
        {
            ["x"] = x, ["y"] = y, ["from"] = from, ["to"] = to, ["duration_ms"] = duration_ms, ["shot"] = shot,
        });

    [McpServerTool(Name = "result_wheel"), Description(
        "The mouse wheel on YOUR copy at (x, y): dy > 0 scrolls down (or zooms out in many 3D views), " +
        "about 100 per notch; ctrl holds Ctrl (the page's zoom).")]
    public Task<string> ResultWheel(UiHub hub,
        [Description("X in page pixels.")] int x, [Description("Y in page pixels.")] int y,
        [Description("Vertical amount (100 = one notch down, -100 up).")] int dy,
        [Description("Optional horizontal amount.")] int dx = 0,
        [Description("Optional: with Ctrl held.")] bool ctrl = false,
        [Description(ShotArg)] string? shot = null) =>
        Ask(hub, "wheel", new JsonObject { ["x"] = x, ["y"] = y, ["dy"] = dy, ["dx"] = dx, ["ctrl"] = ctrl, ["shot"] = shot });

    [McpServerTool(Name = "result_key"), Description(
        "Press a key in YOUR copy: ArrowLeft/Right/Up/Down, Space, Enter, Escape, Tab, Backspace, Shift, " +
        "a letter or digit, F1..F12. hold_ms holds it (to move in a game).")]
    public Task<string> ResultKey(UiHub hub,
        [Description("The key.")] string key,
        [Description("Optional hold in ms (default 50).")] int? hold_ms = null) =>
        Ask(hub, "key", new JsonObject { ["key"] = key, ["hold_ms"] = hold_ms });

    [McpServerTool(Name = "result_script"), Description(
        "A whole check in one call on YOUR copy - the steps run in order with no pause between them " +
        "(frames start right after the step that sets things moving). Returns one contact sheet of all its shots and " +
        "frames, each with its time from the script's start, the steps' times and the new console lines. A failed step " +
        "stops the script and lifts every finger still held.")]
    public Task<CallToolResult> ResultScript(UiHub hub,
        [Description("The steps, in order.")] ResultStep[] steps,
        [Description(ShotArg)] string? shot = null,
        [Description("Optional: save the shots and frames as PNG (default JPEG).")] bool png = false)
    {
        var list = new JsonArray();
        var ms = 0L;
        foreach (var s in steps ?? [])
        {
            list.Add(new JsonObject
            {
                ["do"] = s.Do, ["x"] = s.X, ["y"] = s.Y, ["x2"] = s.X2, ["y2"] = s.Y2, ["id"] = s.Id, ["ms"] = s.Ms,
                ["key"] = s.Key, ["text"] = s.Text, ["selector"] = s.Selector, ["timeout_ms"] = s.TimeoutMs,
                ["count"] = s.Count, ["interval_ms"] = s.IntervalMs, ["from"] = s.From, ["to"] = s.To,
                ["dx"] = s.Dx, ["dy"] = s.Dy, ["ctrl"] = s.Ctrl,
            });
            ms += Math.Clamp(s.Ms ?? 0, 0, 30_000) + Math.Clamp(s.TimeoutMs ?? 0, 0, 30_000) +
                (long)Math.Clamp(s.Count ?? 0, 0, 40) * Math.Clamp(s.IntervalMs ?? 100, 30, 5000) + 300;
        }
        return AskImages(hub, "script", new JsonObject { ["steps"] = list, ["shot"] = shot, ["png"] = png },
            (int)Math.Min(240, ms / 1000 + 60));
    }

    [McpServerTool(Name = "result_eval"), Description(
        "Run JavaScript in YOUR copy of the page only (never the user's pane or another AI's copy) and get " +
        "the value as JSON, or the error. An expression or statements (the last value counts); with await write a " +
        "function body that returns the value. For checks the screen cannot show: state, numbers, many frames of logic.")]
    public Task<string> ResultEval(UiHub hub,
        [Description("The JavaScript.")] string js,
        [Description("Optional limit in ms (default 10000, up to 60000).")] int? timeout_ms = null) =>
        Ask(hub, "eval", new JsonObject { ["js"] = js, ["timeout_ms"] = timeout_ms },
            Math.Clamp(timeout_ms ?? 10_000, 500, 60_000) / 1000 + 30);

    [McpServerTool(Name = "result_console"), Description(
        "The console of YOUR copy since the last call - errors (uncaught exceptions, files not found), " +
        "warnings and logs, and its reloads with the files that caused them. Check it after every change.")]
    public Task<string> ResultConsole(UiHub hub) => Ask(hub, "console", new JsonObject(), 40);

    [McpServerTool(Name = "result_reload"), Description(
        "Reload YOUR copy of the page (start it anew; a pinned copy gets the new version). Edits of the " +
        "page's files reload unpinned copies by themselves.")]
    public Task<string> ResultReload(UiHub hub,
        [Description("Optional: start with empty storage of its own (the others' saves stay).")] bool clean = false) =>
        Ask(hub, "reload", new JsonObject { ["clean"] = clean }, 40);
}

/// <summary>One step of result_script.</summary>
public sealed class ResultStep
{
    [JsonPropertyName("do"), Description("tap, swipe, down, move, up, cancel (a finger by id), pinch, wheel, key, wait, " +
        "wait_for, shot or frames.")]
    public string? Do { get; set; }
    [JsonPropertyName("x"), Description("X in page pixels (tap, swipe start, down, move, up, pinch center, wheel).")]
    public int? X { get; set; }
    [JsonPropertyName("y"), Description("Y in page pixels.")]
    public int? Y { get; set; }
    [JsonPropertyName("x2"), Description("swipe: end X.")]
    public int? X2 { get; set; }
    [JsonPropertyName("y2"), Description("swipe: end Y.")]
    public int? Y2 { get; set; }
    [JsonPropertyName("id"), Description("down/move/up/cancel: the finger 0..9 (default 0).")]
    public int? Id { get; set; }
    [JsonPropertyName("ms"), Description("wait: how long; tap/key: the hold; swipe, move, pinch: the duration.")]
    public int? Ms { get; set; }
    [JsonPropertyName("key"), Description("key: the key (ArrowLeft, Space, Enter, a letter...).")]
    public string? Key { get; set; }
    [JsonPropertyName("text"), Description("wait_for: a console line containing this text, logged after the script started.")]
    public string? Text { get; set; }
    [JsonPropertyName("selector"), Description("wait_for: a CSS selector that matches a visible element.")]
    public string? Selector { get; set; }
    [JsonPropertyName("timeout_ms"), Description("wait_for: give up after this (default 5000, up to 30000) - the script stops.")]
    public int? TimeoutMs { get; set; }
    [JsonPropertyName("count"), Description("frames: how many (1..40, default 8).")]
    public int? Count { get; set; }
    [JsonPropertyName("interval_ms"), Description("frames: ms between frames (30..5000, default 100).")]
    public int? IntervalMs { get; set; }
    [JsonPropertyName("from"), Description("pinch: the fingers' distance at the start, px.")]
    public int? From { get; set; }
    [JsonPropertyName("to"), Description("pinch: the distance at the end, px.")]
    public int? To { get; set; }
    [JsonPropertyName("dx"), Description("wheel: horizontal amount.")]
    public int? Dx { get; set; }
    [JsonPropertyName("dy"), Description("wheel: vertical amount (100 = one notch down).")]
    public int? Dy { get; set; }
    [JsonPropertyName("ctrl"), Description("wheel: with Ctrl held.")]
    public bool? Ctrl { get; set; }
}
