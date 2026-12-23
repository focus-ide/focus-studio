using System.ComponentModel;
using System.Text.Json.Nodes;
using ModelContextProtocol.Protocol;
using ModelContextProtocol.Server;

namespace Focus.Server;

/// <summary>
/// canvas_draw: JavaScript for the "Canvas" view. Sent over the same channel as show_graph (graph.canvas),
/// the view runs it in a sandboxed iframe and answers with a service selection
/// { id: "__canvas_result", req, ok, error, line, image } through its own short WebSocket to /ws?tab=...
/// </summary>
[McpServerToolType]
public sealed class CanvasTools(UiHub hub, TabContext ctx, ServerOptions opts)
{
    private const string ResultId = "__canvas_result";

    [McpServerTool(Name = "canvas_draw"), Description(
        "Draw anything in the tab's map panel (it opens by itself) with JavaScript: schemes, blocks, arrows, pixels, pseudographics, " +
        "charts, or a 3D scene. The canvas is for one-off explanatory drawings; the change map is for code and edits. " +
        "The code runs in a sandbox (no files, no network) and may use await. Returns a picture of what came out - look " +
        "at it before you show it - or the JS error with the line number in your code: fix it and call again. Each call starts from a clean canvas. " +
        "2D (mode \"2d\"): canvas, ctx (2D context, screen px), svg, W, H, color(c, alpha); " +
        "box(x, y, w, h, {label, sub, color, id}) -> {x, y, w, h, cx, cy}; arrow(a, b, {label, color, dashed, curve}) where a/b are boxes or [x, y]; " +
        "text(x, y, str, {size, color, bold, mono}); codeCard(file, start, end, {x, y, w, title, highlight: [from, to]}) shows project code; readFile(file). " +
        "3D (mode \"3d\"): THREE (r159), scene, world, camera, renderer with lights, floor grid and mouse orbit ready; " +
        "plate(x, z, w, d, {label, color}); card3d(x, y, z, {title, text, badge, color, w}); link3d(a, b, {label, color}); " +
        "lamp(x, y, z, {color, intensity}); label3d(x, y, z, str); animate(fn); keepCamera(). Y is up; the camera fits the drawing. " +
        "Colors: violet, blue, cyan, green, yellow, orange, red, pink, gray, white or any CSS color. " +
        "Any helper accepts {id}: clicking that object selects it (see get_selection). " +
        "Full helper reference: views/canvas/HELPERS.md in the Focus folder.")]
    public async Task<CallToolResult> CanvasDraw(
        [Description("JavaScript to run on the canvas (helpers are in scope as plain names).")]
        string code,
        [Description("\"2d\" (default) or \"3d\".")]
        string mode = "2d",
        [Description("Optional title shown above the canvas.")]
        string? title = null)
    {
        mode = string.Equals(mode?.Trim(), "3d", StringComparison.OrdinalIgnoreCase) ? "3d" : "2d";
        string tab = ctx.Tab, shots = ctx.Shots ?? "";
        var req = Guid.NewGuid().ToString("N")[..12];
        var graph = new JsonObject
        {
            ["title"] = title ?? "", // empty: the view shows its own word, in the user's language
            ["nodes"] = new JsonArray(),
            ["edges"] = new JsonArray(),
            ["canvas"] = new JsonObject
            {
                ["req"] = req,
                ["mode"] = mode,
                ["code"] = code,
                ["title"] = title,
                ["port"] = opts.Port,
                ["tab"] = tab,
                ["sentAt"] = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds(),
            },
        };

        int sent = await hub.ShowGraphAsync(tab, graph);
        if (sent == 0)
            return Text("The Focus panel is not connected yet; the drawing will be shown when it connects (errors will not be reported back).");

        var until = DateTime.UtcNow.AddSeconds(10);
        while (DateTime.UtcNow < until)
        {
            await Task.Delay(40);
            var (nodes, _) = hub.CurrentSelection(tab);
            foreach (var n in nodes)
            {
                if (n is not JsonObject o || Str(o["id"]) != ResultId || Str(o["req"]) != req) continue;
                // The code ran, but the user does not see it (view not mounted, 0x0, another view on top, clipped).
                if (Str(o["hidden"]) is { Length: > 0 } hidden)
                    return Text($"Not shown: the code ran, but the drawing is not visible in the Focus panel - {hidden}. Do not tell the user it is drawn.");
                if (o["ok"] is JsonValue okv && okv.TryGetValue<bool>(out var ok) && ok)
                {
                    var drawn = Text($"Drawn and visible ({(Str(o["info"]) is { Length: > 0 } info ? (info.StartsWith(mode) ? info : mode + ", " + info) : mode)}).");
                    if (Str(o["image"]) is { Length: > 0 } image && IsShot(image, shots))
                        try { drawn.Content.Add(ImageContentBlock.FromBytes(await File.ReadAllBytesAsync(image), "image/png")); }
                        catch (Exception e) when (e is IOException or UnauthorizedAccessException) { /* the words are enough */ }
                    return drawn;
                }
                var line = o["line"] is JsonValue lv && lv.TryGetValue<int>(out var l) ? $" at line {l}" : "";
                return Text($"JavaScript error{line}: {Str(o["error"]) ?? "unknown error"}. Fix the code and call canvas_draw again.");
            }
        }
        return Text("No answer from the canvas within 10 s: the panel may show another view, or the code is still running (endless loop?).");
    }

    /// <summary>A picture the window itself has just written (canvas-*.png right in the tab's temp folder): the answer comes
    /// from a page, a path to anything else is not opened.</summary>
    private static bool IsShot(string file, string shots)
    {
        try
        {
            var full = Path.GetFullPath(file);
            return shots.Length > 0 && string.Equals(Path.GetDirectoryName(full), shots, OperatingSystem.IsLinux() ? StringComparison.Ordinal : StringComparison.OrdinalIgnoreCase)
                && Path.GetFileName(full) is var name && name.StartsWith("canvas-", StringComparison.Ordinal) && name.EndsWith(".png", StringComparison.Ordinal);
        }
        catch (Exception e) when (e is ArgumentException or IOException or NotSupportedException) { return false; }
    }

    private static CallToolResult Text(string text) => new() { Content = [new TextContentBlock { Text = text }] };

    private static string? Str(JsonNode? n) =>
        n is JsonValue v && v.TryGetValue<string>(out var s) ? s : null;
}
