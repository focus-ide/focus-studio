using System.ComponentModel;
using System.Text.Json.Nodes;
using ModelContextProtocol.Server;

namespace Focus.Server;

/// <summary>Templates: what a tab begins with - its frames, workflow, AIs and the words to them. Focus itself keeps them.</summary>
[McpServerToolType]
public sealed class TemplateTools(TabContext ctx)
{
    [McpServerTool(Name = "template_save"), Description(
        "Keep this tab as a template of the user's own: which frames stand where and at which side the chat, the open workflow with its file, the AIs of the " +
        "chat with their models, and your words for the AIs that will work in it. The user opens it with \"+\" -> \"Templates\". Only when the user asked to save it. " +
        "The name of a template of theirs saves over it. The project, the chat and the files of the work do not go into it.")]
    public async Task<string> Save(
        [Description("The template's name, in the user's language.")] string name,
        [Description("One line for the menu: what it is for.")] string? about = null,
        [Description("For the AIs of a tab opened from it: what is made there, how you lead it, what to ask the user first. Without it: as it was.")] string? words = null) =>
        await ctx.ChatAsync(new JsonObject { ["action"] = "template_save", ["agent"] = ctx.Agent, ["name"] = name, ["about"] = about, ["words"] = words }, TimeSpan.FromSeconds(20)) ?? TabContext.NoChat;
}
