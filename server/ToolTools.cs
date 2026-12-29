using System.ComponentModel;
using System.Text.Json.Nodes;
using ModelContextProtocol.Server;

namespace Focus.Server;

/// <summary>The precise tools: each measures or makes one thing by numbers, the same way every time. For the AIs of the chat and the participants of
/// a workflow. Focus itself runs them.</summary>
[McpServerToolType]
public sealed class ToolTools(TabContext ctx)
{
    public const string Help = "tool_help", Run = "tool_run", Microskill = "microskill_help";
    /// <summary>Focus answers a call within 45 seconds: with the answer, or with the number of the job.</summary>
    static readonly TimeSpan Longest = TimeSpan.FromSeconds(55);

    async Task<string> Ask(string action, JsonObject args)
    {
        args["action"] = action;
        args["agent"] = ctx.Agent;
        return await ctx.ChatAsync(args, Longest) ?? TabContext.NoChat;
    }

    [McpServerTool(Name = Help), Description(
        "Focus's precise tools: they measure what no eye sees surely and make what has to come out the same every time (checks of models, pictures, texts). Without a " +
        "name: which there are. With one: when to take it, which files it wants, every check that can be turned on, off and set. Look here before you write a check of your own.")]
    public Task<string> HelpFor([Description("The tool's name.")] string? name = null) => Ask(Help, new JsonObject { ["name"] = name });

    [McpServerTool(Name = Microskill), Description(
        "Focus's microskills: short instructions in a craft. Without a name: which there are, a line each - first those for the one who leads a work, then those for the makers and checkers " +
        "of a workflow. With one: its text. Look here when you get a task, before you write a scheme; those of the participants you hand over in it, .does(\"...\", { microskills: [\"name\"] }).")]
    public Task<string> MicroskillHelp([Description("The microskill's name.")] string? name = null) => Ask(Microskill, new JsonObject { ["name"] = name });

    [McpServerTool(Name = Run), Description(
        "Run one of Focus's precise tools. The answer: faults, what somebody has to look at, what could not be checked, or clean, each thing with its place, number, limit " +
        "and picture. Turn off the checks that do not matter for this thing. What needs long answers with the number of its job: call again with job alone to wait for it. " +
        "Heavy programs (Blender) Focus starts once and keeps for the next calls, never start one of your own for each step.")]
    public Task<string> RunTool(
        [Description("The tool's name (tool_help).")] string? name = null,
        [Description("The files: full paths, or relative to the tab's folder; \"role=path\" where the tool takes several sorts of files.")] string[]? files = null,
        [Description("What is different from usual, a JSON object as tool_help tells it, e.g. {\"only\": [\"holes\"]} or {\"stretch\": {\"most\": 2}}.")] string? set = null,
        [Description("Optional: the folder for its files, inside the tab's folder or the project's; without it a temporary one.")] string? @out = null,
        [Description("Instead of all the others: the number of a job that is at work.")] int? job = null)
    {
        var list = new JsonArray();
        foreach (var f in files ?? []) list.Add(JsonValue.Create(f));
        return Ask(Run, new JsonObject { ["name"] = name, ["files"] = list, ["set"] = set, ["out"] = @out, ["job"] = job });
    }
}
