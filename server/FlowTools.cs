using System.ComponentModel;
using System.Text.Json.Nodes;
using ModelContextProtocol.Protocol;
using ModelContextProtocol.Server;

namespace Focus.Server;

/// <summary>One remark on the work, or what is said of one that is there.</summary>
public sealed record FlowRemark(
    [property: Description("The number of a remark that is there already (the call lists them). Without it: a new one.")] int? Id = null,
    [property: Description("A new one: what is wrong, one thing.")] string? What = null,
    [property: Description("A new one: where exactly.")] string? Where = null,
    [property: Description("Of a series: which thing it is about, by its name.")] string? Item = null,
    [property: Description("Of one that is there. Who made the work: fixed or disputed. Who looks at it: fixed, nofault, open, or allowed when the user let it be.")] string? State = null,
    [property: Description("Why: needed for disputed and nofault.")] string? Why = null,
    [property: Description("With allowed: the number of what the user said that lets it be (#n in the call).")] int? Word = null)
{
    public static JsonArray List(FlowRemark[]? points)
    {
        var list = new JsonArray();
        foreach (var p in points ?? [])
            list.Add(new JsonObject { ["id"] = p.Id, ["what"] = p.What, ["where"] = p.Where, ["item"] = p.Item, ["state"] = p.State, ["why"] = p.Why, ["word"] = p.Word });
        return list;
    }
}

/// <summary>One answer of a script for workflow_try.</summary>
public sealed record FlowStep(
    [property: Description("Who answers: the square's words, or its participant's name (user for the user).")] string At,
    [property: Description("The parcel's name; a gate chooses it itself by its points.")] string? Parcel = null,
    [property: Description("Its text.")] string? Text = null,
    [property: Description("Its files; a name that is no file of the tab becomes a stand-in of that kind.")] string[]? Files = null,
    [property: Description("The numbers picked, from 1.")] int[]? Pick = null,
    [property: Description("Remarks on the work: of an AI or the user, or what a program found.")] FlowRemark[]? Points = null,
    [property: Description("refused: this answer is a wrong one, the checks are to turn it down.")] string? Expect = null,
    [property: Description("Of a program that checks: [] when it could look at nothing. Without it it looked at everything.")] string[]? Checked = null);

/// <summary>Workflows: a scheme in the tab's folder by which AIs and the user hand parcels to each other. An AI of the chat
/// writes schemes and leads their runs; a participant of a run has workflow_give and workflow_say, and the precise tools. Focus itself keeps it all.</summary>
[McpServerToolType]
public sealed class FlowTools(TabContext ctx)
{
    public const string Give = "workflow_give", Say = "workflow_say";
    /// <summary>A given parcel may be checked by the scheme's own code first, a build takes seconds.</summary>
    static readonly TimeSpan Longest = TimeSpan.FromSeconds(55);

    static JsonArray List<T>(T[]? items)
    {
        var a = new JsonArray();
        foreach (var x in items ?? []) a.Add(JsonValue.Create(x));
        return a;
    }
    async Task<string> Ask(string action, JsonObject? args = null)
    {
        var o = args ?? [];
        o["action"] = action;
        o["agent"] = ctx.Agent;
        o["helper"] = ctx.Helper;
        return await ctx.ChatAsync(o, Longest) ?? TabContext.NoChat;
    }

    [McpServerTool(Name = "workflow_open"), Description(
        "Open a workflow in the tab: a scheme in which AIs and the user hand parcels to each other, a file <name>.ts. It is looked " +
        "for in the tab's folder (workflow/), then in the user's folder of workflows, then among those that come with Focus, anew at each call. Focus builds the file, draws the scheme in the Workflow frame for the user and " +
        "answers with the scheme in words or with every error and its line. Call it after each edit of the file. " +
        "Without a name: which workflows there are, the three folders, which AIs are installed and " +
        "where the help is (read it before you write a scheme).")]
    public Task<string> Open([Description("The workflow's name, without folder and extension.")] string? name = null) =>
        Ask("workflow_open", new JsonObject { ["name"] = name });

    [McpServerTool(Name = "workflow_try"), Description(
        "Play a workflow through without any AI: who is called, in what order, what the valves do. Spends nobody's limits. Do it " +
        "before the first real run of a scheme you wrote or changed. The scheme's own code is run on stand-in parcels, its programs are not. With steps: your script " +
        "of answers is played through the very checks of a run, to see that a wrong parcel is turned down and that the work goes where you mean it to.")]
    public Task<string> Try(
        [Description("The workflow's name; the open one without it.")] string? name = null,
        [Description("Optional: a script, one answer after another.")] FlowStep[]? steps = null,
        [Description("With steps: the task's text.")] string? text = null,
        [Description("With steps: the task's files; a name that is no file of the tab becomes a stand-in.")] string[]? files = null,
        [Description("true: also the first call of every AI, word for word as it will read it.")] bool show_calls = false)
    {
        var list = new JsonArray();
        foreach (var s in steps ?? [])
            list.Add(new JsonObject { ["at"] = s.At, ["parcel"] = s.Parcel, ["text"] = s.Text, ["files"] = List(s.Files), ["pick"] = List(s.Pick), ["points"] = FlowRemark.List(s.Points), ["expect"] = s.Expect, ["checked"] = s.Checked is null ? null : List(s.Checked) });
        return Ask("workflow_try", new JsonObject { ["name"] = name, ["steps"] = list, ["text"] = text, ["files"] = List(files), ["show_calls"] = show_calls });
    }

    [McpServerTool(Name = "workflow_start"), Description(
        "Start a run of a workflow; you lead it. Its AIs work under the user's subscriptions, so start only when the user asked " +
        "for this work or said yes, and only with everything the scheme's input asks for: ask for what is missing, never make it " +
        "up. Several tasks for one scheme: one start for each, they all begin and go on side by side as copies of it; how many AIs work at the same time " +
        "workflow_places says. You are woken when one ends, is stopped or a square is stuck.")]
    public Task<string> Start(
        [Description("The workflow's name; the open one without it.")] string? name = null,
        [Description("The task for the participants, in the user's language: what is to be made and what matters, the user's own words where they gave them. They do not see the board: a reference in this text, " +
            "[board: picture «hero.png» #i7] (the id from board_get), brings them that very item as a file, as it is now: a picture, a text or table as text, a frame.")] string? text = null,
        [Description("Optional files of the task: full paths, or relative to the tab's folder (images of the chat too).")] string[]? files = null,
        [Description("true: the last run's task once more; text and files, when given, replace the old ones, an empty list of files takes them away.")] bool again = false,
        [Description("Optional: at most so many calls of its AIs; then it stands, and you hear of it. For a long run whose price is not known.")] int? max_calls = null,
        [Description("What this run is about in one to three words, in the user's language: it stands on its tab above the scheme (Boots).")] string? title = null) =>
        Ask("workflow_start", new JsonObject { ["name"] = name, ["text"] = text, ["files"] = files is null ? null : List(files), ["again"] = again, ["max_calls"] = max_calls, ["title"] = title });

    [McpServerTool(Name = "workflow_places"), Description(
        "How many AIs of each program work at the same time in this tab, over all runs of the open workflow; without numbers: how it is now, and the least " +
        "one run needs at its peak. A step takes its AIs' places only while they work, what waits for the user takes none; who finds no place free waits and " +
        "goes on by itself. When the user wants N tasks at work in parallel: the peak of one run times N, for every program, is what you set. If that is " +
        "a lot for their computer or their limits (each AI is a program of its own and spends a subscription), tell them the numbers and ask before you " +
        "set them. Fewer than the peak of one run is refused, for a run could never go on: the answer says why, explain it to the user in plain words.")]
    public Task<string> Places(
        [Description("ChatGPT, at most so many at once.")] int? chatgpt = null,
        [Description("Claude, at most so many at once.")] int? claude = null,
        [Description("Gemini, at most so many at once.")] int? gemini = null,
        [Description("Grok, at most so many at once.")] int? grok = null,
        [Description("Programs the scheme's own squares run (a render, a build), at most so many at once.")] int? programs = null) =>
        Ask("workflow_places", new JsonObject { ["chatgpt"] = chatgpt, ["claude"] = claude, ["gemini"] = gemini, ["grok"] = grok, ["programs"] = programs });

    [McpServerTool(Name = "workflow_resume"), Description(
        "Go on with a run of the open workflow that is interrupted (workflow_state says so): what was given stays, the calls that were under way are taken " +
        "up again. That may cost a second time what they had begun, so only at the user's word. After a restart of Focus runs go on by themselves, this is not needed for them.")]
    public Task<string> Resume([Description("The number of the run, when several were interrupted.")] int? run = null) =>
        Ask("workflow_resume", new JsonObject { ["run"] = run });

    [McpServerTool(Name = "workflow_state"), Description(
        "Where the tab's run stands: its calls, every parcel given so far with its files, the valves, what is stuck and why. Of several runs: each in a line, " +
        "and whole the one that waits for somebody.")]
    public Task<string> State([Description("The number of the run that is to be told whole.")] int? run = null) => Ask("workflow_state", new JsonObject { ["run"] = run });

    [McpServerTool(Name = "workflow_stop"), Description(
        "Stop a run of the tab: its AIs end, what is made stays in its folder. At the user's word, or when it cannot come to anything.")]
    public Task<string> Stop([Description("The number of the run, when there are several.")] int? run = null) => Ask("workflow_stop", new JsonObject { ["run"] = run });

    [McpServerTool(Name = "workflow_close"), Description(
        "Take runs that are over off the row above the scheme, several at once: those whose results the user has taken or does not need. Their files stay in the tab's " +
        "folder. Only the ones the user named, by title or number; which they have taken you do not know unless they told you.")]
    public Task<string> Close([Description("The numbers of the runs (workflow_state).")] int[] runs) => Ask("workflow_close", new JsonObject { ["runs"] = List(runs) });

    [McpServerTool(Name = "workflow_answer"), Description(
        "Answer an open call of the run. A user's square: pass on the decision the user has told in the chat - message = the " +
        "number of that message of theirs, parcel = the one that button gives, pick / text / files = what it holds. Only their " +
        "own clear decision about what lies there now; when in doubt ask, never decide for them. A participant that is stuck: " +
        "call and text alone, text = what it needs to go on; a call that failed before it was made is made again with it.")]
    public Task<string> Answer(
        [Description("The call's number (workflow_state).")] int call,
        [Description("A user's square: the number (#n) of the user's chat message with the decision.")] int? message = null,
        [Description("A user's square: the parcel's name.")] string? parcel = null,
        [Description("The parcel's text, or the words for the stuck participant.")] string? text = null,
        [Description("The numbers picked, from 1, in the order the files are listed.")] int[]? pick = null,
        [Description("Files of the parcel, when it holds files; for one of words alone those the user put beside them.")] string[]? files = null,
        [Description("A call done by several AIs together that stands because some of them cannot work now or say nothing: their names. It goes on without them. At the user's word, or when waiting makes no sense.")] string[]? without = null) =>
        Ask("workflow_answer", new JsonObject { ["call"] = call, ["message"] = message, ["parcel"] = parcel, ["text"] = text, ["pick"] = List(pick), ["files"] = List(files), ["without"] = List(without) });

    [McpServerTool(Name = "workflow_tell"), Description(
        "Tell runs something while they go on: what the user says in the chat about the work reaches this way every participant, those at work now at once, the others with their " +
        "next call, and it stays with the run to its end. Use it whenever the user changes or adds something and no square of theirs waits for it. quote: the user's own words, exactly as they " +
        "wrote them: they weigh as much as the task, and only they may allow what a check or another participant objects to. text: your own words beside them (what it means for this run), or alone: " +
        "then they guide, but allow nothing. Do not turn a soft wish into a number.")]
    public Task<string> Tell(
        [Description("The numbers of the runs; none: all that are not over.")] int[]? runs = null,
        [Description("The user's own words, word for word from a message of theirs in this chat (a part of it will do).")] string? quote = null,
        [Description("Your words: what is meant, for whom. A reference [board: picture #i7] brings along that item of the board.")] string? text = null,
        [Description("Optional files that go with it: full paths, or relative to the tab's folder (images of the chat too).")] string[]? files = null,
        [Description("Of a part that goes through several things one by one: the name of the only thing it is about.")] string? item = null,
        [Description("With quote and one run: the numbers of the remarks (workflow_state lists them) that the user lets be with these words. It is you who understands the words, Focus only looks whether they are " +
            "in the chat: name a remark only when they mean it. The user sees which ones you named, beside their words.")] int[]? allow = null) =>
        Ask("workflow_tell", new JsonObject { ["runs"] = List(runs), ["quote"] = quote, ["text"] = text, ["files"] = List(files), ["item"] = item, ["allow"] = List(allow) });

    [McpServerTool(Name = "workflow_back"), Description(
        "Send a run back to an earlier part of its work: from there on everything is made once more, and whoever makes a part again hears first what was wrong with it. Only at the user's word: message = the number of their chat message that says so " +
        "(not needed when Focus told you that the user does not know where the mistake is and leaves it to you to find the part). Take the earliest part where it really went wrong, not the one where it is seen.")]
    public Task<string> Back(
        [Description("The part of the work: a stage by its name or number; workflow_state lists those that are behind.")] string to,
        [Description("The number (#n) of the user's chat message that says so.")] int? message = null,
        [Description("What exactly is to be mended there, as you understood the user: whoever makes it again reads this beside the user's own words.")] string? text = null,
        [Description("The numbers of remarks of those who look on (workflow_state) that have to be mended too; the others go along for information.")] int[]? must = null,
        [Description("true, when the user wants that: what was made, said and remarked in that part and after it is forgotten, and its AIs begin with a clean memory.")] bool forget = false,
        [Description("The number of the run, when there are several.")] int? run = null) =>
        Ask("workflow_back", new JsonObject { ["to"] = to, ["message"] = message, ["text"] = text, ["must"] = List(must), ["forget"] = forget, ["run"] = run });

    [McpServerTool(Name = "workflow_suggest"), Description(
        "Your opinion at a square of the user, when Focus asks you for it: what you would take there, and why. The user reads it beside their field; if nobody comes for so long as the scheme says, it goes in their place. " +
        "Judge as they would, by the task and what they said before; look at the pictures themselves first.")]
    public Task<string> Suggest(
        [Description("The call's number.")] int call,
        [Description("The parcel you would give, one of those Focus named.")] string parcel,
        [Description("Why, in a sentence, in the user's language; of a parcel with a text: that text.")] string? text = null,
        [Description("The numbers picked, from 1.")] int[]? pick = null) =>
        Ask("workflow_suggest", new JsonObject { ["call"] = call, ["parcel"] = parcel, ["text"] = text, ["pick"] = List(pick) });

    [McpServerTool(Name = Give), McpMeta(ChatTools.AlwaysLoad, true), Description(
        "For a participant of a workflow: give the parcel of a call, the whole result at once. That closes the call; end your turn " +
        "after it. When something is missing or unclear give cannot instead of a parcel, your question to the one who leads: the call stays open and the answer comes.")]
    public Task<string> GiveParcel(
        [Description("The number of the call, as its text says.")] int call,
        [Description("The name of the parcel, one of those the call allows.")] string? parcel = null,
        [Description("The parcel's text, when it holds one.")] string? text = null,
        [Description("The parcel's files: full paths, in order.")] string[]? files = null,
        [Description("For a parcel that picks: the numbers of the chosen files, from 1.")] int[]? pick = null,
        [Description("Instead of a parcel: what you need, do not understand or cannot do, and what is ready.")] string? cannot = null,
        [Description("Remarks on the work, each by itself, with whichever parcel you give; and what you say of those the call lists.")] FlowRemark[]? points = null) =>
        Ask(Give, new JsonObject { ["call"] = call, ["parcel"] = parcel, ["text"] = text, ["files"] = List(files), ["pick"] = List(pick), ["cannot"] = cannot, ["points"] = FlowRemark.List(points) });

    [McpServerTool(Name = Say), McpMeta(ChatTools.AlwaysLoad, true), Description(
        "For a participant of a workflow: speak in the chat of the square whose call you do. The user sees it on the scheme and may write there; in a call " +
        "done by several AIs together it is where they talk it over. Without a text: the chat as it stands.")]
    public Task<string> SayInChat(
        [Description("The number of the call, as its text says.")] int call,
        [Description("Your words, to the point. Files by their full paths.")] string? text = null,
        [Description("true, in a call done together: you agree with what is going to be given.")] bool agree = false) =>
        Ask(Say, new JsonObject { ["call"] = call, ["text"] = text, ["agree"] = agree });

    /// <summary>A participant of a run sees and may call those two tools; the AIs of the chat all the others; the precise tools are for everybody. asks: a participant that may ask experts has their tools too.</summary>
    public static bool Allowed(string? tool, bool worker, bool asks) => tool is ToolTools.Help or ToolTools.Run || (worker && asks && ExpertTools.Has(tool)) || worker == (tool is Give or Say);
    public static readonly CallToolResult Refused = new() { IsError = true, Content = [new TextContentBlock { Text =
        "This tool is not for you here: a participant of a workflow has workflow_give, workflow_say, tool_help and tool_run alone, with the tools of the experts when its scheme lets it ask them, and the first two are for the participants of a run only." }] };
}
