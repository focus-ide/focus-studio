using System.ComponentModel;
using System.Text.Json.Nodes;
using ModelContextProtocol.Server;

namespace Focus.Server;

/// <summary>The experts: strong AIs, one or a team, that an AI of the chat, or a participant of a workflow at a step that says so, asks for advice. Focus itself starts them and carries their words.</summary>
[McpServerToolType]
public sealed class ExpertTools(TabContext ctx)
{
    /// <summary>The first look at the models the programs offer takes its time.</summary>
    static readonly TimeSpan Longest = TimeSpan.FromSeconds(55);

    public static bool Has(string? tool) => tool is "expert_help" or "ask_expert" or "expert_answer" or "release_expert";

    async Task<string> Ask(string action, JsonObject args)
    {
        args["action"] = action;
        args["agent"] = ctx.Agent;
        return await ctx.ChatAsync(args, Longest) ?? TabContext.NoChat;
    }

    [McpServerTool(Name = "expert_help"), Description(
        "The experts you can ask for advice now, and who of them cannot come and why. With a name: all about one - who thinks in it, its instructions.")]
    public Task<string> Help([Description("The expert's id.")] string? name = null) => Ask("expert_help", new JsonObject { ["name"] = name });

    [McpServerTool(Name = "ask_expert"), Description(
        "Ask an expert for advice at a fork that matters: strong AIs read, think alone, talk it over and give you one answer. They change nothing. Not for trifles: it takes minutes and the user's limits. " +
        "Answers at once with the number of the question; end your turn then, a line in your terminal wakes you when the answer is there (expert_answer). It remembers what you asked it before.")]
    public Task<string> AskExpert(
        [Description("The expert's id (expert_help).")] string expert,
        [Description("The whole question: they see neither the chat nor your work. What is to be decided, what the user has already decided, what you lean to and why.")] string question,
        [Description("Files and folders to look at: full paths, or relative to the tab's folder. The experts see your tab's folder, its project and the folders of what is named here, nothing else: name what matters elsewhere.")] string[]? files = null,
        [Description("In how many minutes you need the answer, 2 to 25. Up to 5 they do not discuss: the first thoughts, then the answer. Whoever is late is left out. Without it 25 at most.")] double? minutes = null)
    {
        var list = new JsonArray();
        foreach (var f in files ?? []) list.Add(JsonValue.Create(f));
        return Ask("expert_ask", new JsonObject { ["name"] = expert, ["question"] = question, ["files"] = list, ["minutes"] = minutes });
    }

    [McpServerTool(Name = "expert_answer"), Description("The answer to a question you put with ask_expert. Only the one who asked gets it.")]
    public Task<string> Answer([Description("The number of the question.")] int number) => Ask("expert_answer", new JsonObject { ["number"] = number });

    [McpServerTool(Name = "release_expert"), Description("Let an expert go once the subject is closed: it forgets what you asked. A question it is still thinking about is stopped.")]
    public Task<string> Release([Description("The expert's id.")] string expert) => Ask("expert_release", new JsonObject { ["name"] = expert });
}
