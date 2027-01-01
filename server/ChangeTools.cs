using System.ComponentModel;
using System.Text.Json.Serialization;
using ModelContextProtocol.Server;

namespace Focus.Server;

[McpServerToolType]
public sealed class ChangeTools(ChangeMaps maps, TabContext ctx)
{
    [McpServerTool(Name = "annotate_change"), Description(
        "Focus change map: after EVERY code edit, call this once for the edited place with a short 'why' " +
        "(one phrase, in the user's language) and marks. Available marks are listed by the Focus marks file " +
        "(default: Network, CPU, GPU) - add a mark ONLY if the change really affects it, otherwise pass none. " +
        "The edit itself is recorded automatically; this only adds the explanation to its card. " +
        "In a review, put a remark as ONE map_note with kind 'issue'/'doubt' (lines + text): the bubble on the lines " +
        "and the review mark on the card come together - never both annotate_change and map_note on the same place. " +
        "annotate_change with kind 'doubt' (not sure it is right) or 'issue' (it is wrong) is only for a remark about a " +
        "card as a whole, with no lines to point at; line is the line in the file at the branch tip.")]
    public async Task<string> AnnotateChange(
        [Description("Edited file (path relative to the project or absolute).")] string file,
        [Description("A line inside the edited place (1-based).")] int line,
        [Description("Why: one short phrase (a review note: what is wrong or doubtful and why, in plain words).")] string why,
        [Description("Mark names, e.g. [\"Network\"]; empty if none apply.")] string[]? marks = null,
        [Description("Review note kind: 'doubt' or 'issue' (different colors on the map); omit for a plain note.")] string? kind = null)
    {
        var map = maps.Get(ctx.Tab);
        // review: the branch's cards may still be building (a big branch); the note waits for them, within limits
        if (map.Review && !await map.WaitGitIdleAsync(TimeSpan.FromSeconds(20)))
            return "The map is still being built (a big branch): call annotate_change again in a minute.";
        return map.Annotate(file, line, why, marks, kind);
    }

    [McpServerTool(Name = "review_branch"), Description(
        "Review a git branch in THIS tab: its map shows the branch's commits against a base, as cards per changed " +
        "member (like 'git diff base...branch'). The working folder is not touched: the branch may be local or only " +
        "on origin (Focus fetches origin if it is not found). base defaults to the merge-base with the project's main " +
        "branch (origin/master, main or develop). The tab must be in a project (use_project first if it is not). " +
        "Returns the resolved ref, base and merge-base commit, the number of changed files and a summary (code / " +
        "asset / .meta / other files, the top 5 folders by changed files) to plan the review by, and the steps of a " +
        "review; then read the changes with git (git diff <merge-base> <ref>, git show <ref>:<file>) and put each " +
        "doubt and issue on the map as ONE map_note with kind 'doubt'/'issue' (lines + text); then tell the story of " +
        "the PR on the map (map_story_set, or map_chapter, map_link, map_note); finish with review_verdict. A new " +
        "branch clears the previous verdict card.")]
    public async Task<string> ReviewBranch(UiHub hub,
        [Description("Branch name or ref, e.g. feature/login-form or origin/feature/login-form.")] string branch,
        [Description("Optional base branch or commit to compare with (default: the project's main branch).")] string? @base = null)
    {
        var answer = await hub.RequestAsync(ctx.Tab, new System.Text.Json.Nodes.JsonObject
        {
            ["action"] = "review_branch", ["agent"] = ctx.Agent, ["branch"] = branch, ["base"] = @base,
        }, TimeSpan.FromSeconds(180));
        if (answer == null) return hub.NoAnswer(ctx.Tab);
        var map = maps.Get(ctx.Tab);
        if (!map.Review || string.IsNullOrEmpty(map.Branch)) return answer;
        var summary = map.BranchSummaryAsync(); // from git name-status alone, alongside the cards
        // The cards exist when this returns; a big branch's map may take longer: then it goes on building and
        // annotate_change waits for it (the call must not outlive the client's patience).
        var built = await map.SyncNowAsync(TimeSpan.FromSeconds(20));
        if (await summary is { } s) answer = answer.TrimEnd() + "\n" + s;
        if (!built) answer += "\nThe map is still being built (a big branch): go on reading the diff; annotate_change waits for the cards.";
        return answer;
    }

    public sealed class ReviewImpact
    {
        [JsonPropertyName("name"), Description("Row name in 1-3 words, in the user's language (taken from the project's review instructions).")]
        public string Name { get; set; } = "";
        [JsonPropertyName("effect"), Description("'worse', 'better' or 'none'.")]
        public string Effect { get; set; } = "none";
        [JsonPropertyName("confidence"), Description("How sure you are, 0-100.")]
        public int Confidence { get; set; }
    }

    public sealed class ReviewRecommendation
    {
        [JsonPropertyName("problem"), Description("The problem: one short sentence, in the user's language.")]
        public string Problem { get; set; } = "";
        [JsonPropertyName("fix"), Description("The fix: one short sentence, in the user's language.")]
        public string Fix { get; set; } = "";
    }

    [McpServerTool(Name = "review_verdict"), Description(
        "After review_branch only: the verdict of the review, shown as a card at the top of the tab's git panel and " +
        "kept with the tab. Call it ONCE, at the very end of the review, after all the notes and the story on the map " +
        "(map_chapter, map_link, map_note) (calling again replaces the card). merge: can the branch be merged as it " +
        "is; merge_confidence: how sure you are, 0-100. impacts: one row per area the project's review instructions " +
        "ask to assess, none if they ask for nothing; name each row in 1-3 words, in the user's language; effect " +
        "'worse', 'better' or 'none'; confidence 0-100. recommendations: what the PR author should fix, each a " +
        "problem and its fix, one short sentence each, in the user's language; only what is worth fixing. Then post " +
        "the same verdict to the chat as three or more short plain lines: merge yes/no with the percent, one line per " +
        "impact row, the main recommendations.")]
    public async Task<string> ReviewVerdict(UiHub hub,
        [Description("Can the branch be merged as it is.")] bool merge,
        [Description("Confidence in the merge answer, 0-100.")] int merge_confidence,
        [Description("Impact rows asked by the project's review instructions; empty if none.")] ReviewImpact[]? impacts = null,
        [Description("Problem + fix pairs for the PR author; empty if nothing to fix.")] ReviewRecommendation[]? recommendations = null)
    {
        static int Pct(int v) => Math.Clamp(v, 0, 100);
        static string Short(string? s, int max) { s = (s ?? "").Trim(); return s.Length > max ? s[..max] : s; }
        var rows = new System.Text.Json.Nodes.JsonArray();
        foreach (var i in impacts ?? [])
        {
            var name = Short(i.Name, 60);
            if (name.Length == 0) continue;
            var effect = i.Effect?.Trim().ToLowerInvariant() switch { "worse" => "worse", "better" => "better", _ => "none" };
            rows.Add(new System.Text.Json.Nodes.JsonObject { ["name"] = name, ["effect"] = effect, ["confidence"] = Pct(i.Confidence) });
        }
        var recs = new System.Text.Json.Nodes.JsonArray();
        foreach (var r in recommendations ?? [])
        {
            var problem = Short(r.Problem, 400);
            var fix = Short(r.Fix, 400);
            if (problem.Length == 0 && fix.Length == 0) continue;
            recs.Add(new System.Text.Json.Nodes.JsonObject { ["problem"] = problem, ["fix"] = fix });
        }
        var answer = await hub.RequestAsync(ctx.Tab, new System.Text.Json.Nodes.JsonObject
        {
            ["action"] = "review_verdict", ["agent"] = ctx.Agent,
            ["verdict"] = new System.Text.Json.Nodes.JsonObject
            {
                ["merge"] = merge, ["confidence"] = Pct(merge_confidence), ["impacts"] = rows, ["recommendations"] = recs,
            },
        }, TimeSpan.FromSeconds(10));
        return answer ?? hub.NoAnswer(ctx.Tab);
    }

    [McpServerTool(Name = "new_sheet"), Description(
        "Focus change map: start a new sheet for a new task. The current sheet is saved to the Focus app data (not into the project) " +
        "and the map is cleared. Call it when the user starts a clearly different task.")]
    public string NewSheet([Description("Short title of the new task.")] string? title = null)
        => maps.Get(ctx.Tab).NewSheet(title);

    private const string MapIntro =
        "Focus 3D map (the tab's map panel) is your main way to SHOW code to the user. " +
        "Cards accumulate on the current sheet; several calls in a row are fine. ";

    [McpServerTool(Name = "map_show_code"), Description(MapIntro +
        "Show a piece of code as a card (no diff): the card scrolls to the range and highlights it. " +
        "Use it to show where something is called from, what a method does, the context of a change.")]
    public string MapShowCode(
        [Description("File (relative to the project or absolute).")] string file,
        [Description("First line of the range (1-based).")] int startLine,
        [Description("Last line of the range (inclusive).")] int endLine,
        [Description("Optional card title (default: Class.Method).")] string? title = null,
        [Description("Optional short phrase: why this code matters.")] string? why = null,
        [Description("Optional mark names (Network, CPU, GPU...).")] string[]? marks = null)
        => maps.Get(ctx.Tab).ShowCode(file, startLine, endLine, title, why, marks);

    [McpServerTool(Name = "map_show_proposed"), Description(MapIntro +
        "Show a PROPOSED change before making it: diff 'as is -> as proposed' for lines startLine..endLine replaced by newText. " +
        "The file on disk is NOT changed. Use it to suggest edits for the user to review.")]
    public string MapShowProposed(
        [Description("File (relative to the project or absolute).")] string file,
        [Description("First line to replace (1-based).")] int startLine,
        [Description("Last line to replace (inclusive).")] int endLine,
        [Description("Replacement text (may be several lines; empty to delete).")] string newText,
        [Description("Optional card title.")] string? title = null,
        [Description("Short phrase: what the proposal does and why.")] string? why = null,
        [Description("Optional mark names (Network, CPU, GPU...).")] string[]? marks = null)
        => maps.Get(ctx.Tab).ShowProposed(file, startLine, endLine, newText, title, why, marks);

    [McpServerTool(Name = "map_show_git"), Description(MapIntro +
        "Show changes from git as cards grouped by folder, class and method, with links between them. " +
        "range: 'uncommitted' (working tree vs HEAD, staged included), 'staged', '<commit>' (that commit), '<a>..<b>'. " +
        "Past commits are shown on the file text of that revision.")]
    public string MapShowGit([Description("uncommitted | staged | <commit> | <a>..<b>")] string range = "uncommitted")
        => maps.Get(ctx.Tab).ShowGit(range);

    [McpServerTool(Name = "set_commit_message"), Description(
        "Put a commit message into the commit field of the tab's git panel for the user to review and press Commit. " +
        "Use it when the user asks to prepare a commit message.")]
    public async Task<string> SetCommitMessage(UiHub hub, [Description("Commit message.")] string text)
    {
        int n = await hub.SendToTabAsync(ctx.Tab, new System.Text.Json.Nodes.JsonObject { ["type"] = "commit-message", ["text"] = text, ["agent"] = ctx.Agent });
        return n > 0 ? "The commit message is in the field (words the user has typed there themself stay instead of it)." : "The Focus window is not connected.";
    }

    [McpServerTool(Name = "create_pr"), Description(
        "Open the page for a new pull request of this tab's branch into its parent on the project's hosting (GitHub, " +
        "Bitbucket, GitLab - by origin URL), prefilled, in the user's browser. The USER looks it over and creates the PR " +
        "there; nothing is created by this call. The branch must be pushed. Returns the page link. GitHub takes the title " +
        "and description into the page; elsewhere give them in your reply for the user to paste.")]
    public async Task<string> CreatePr(UiHub hub,
        [Description("PR title (optional).")] string? title = null,
        [Description("PR description (optional).")] string? description = null)
    {
        var answer = await hub.RequestAsync(ctx.Tab, new System.Text.Json.Nodes.JsonObject
        {
            ["action"] = "create_pr", ["agent"] = ctx.Agent, ["title"] = title, ["description"] = description,
        }, TimeSpan.FromSeconds(90));
        return answer ?? hub.NoAnswer(ctx.Tab);
    }

    [McpServerTool(Name = "open_branch"), Description(
        "Take a git branch of a project into THIS tab: an existing one, the project's main branch, or a NEW one " +
        "(create=true). The branch's own copy of the project appears at once in a folder of its own and the answer " +
        "gives that folder: go on in the same answer and work there - nobody restarts, all the AIs of the tab are " +
        "told. Call it after the user's clear yes to your question: \"open branch X?\", or for a new branch \"create " +
        "branch Y from Z?\" naming the new branch and its base. A branch that is only on origin gets a local branch " +
        "first; a new branch grows from base, by default from the project's main branch. A branch taken before keeps " +
        "its folder and its uncommitted work exactly as they are: nothing is carried over or discarded. jump=true " +
        "(the user wants the branch in the project's main folder: \"jump onto it\", run it in the IDE): the main folder " +
        "switches to it, as jump_here does. The tab's own branch again puts the tab back on it when its folder was " +
        "switched to another branch outside Focus. If another tab already holds that branch, Focus shows that tab to " +
        "the user and says so. Never switch branches with git for this. Returns the result or the error as text.")]
    public async Task<string> OpenBranch(UiHub hub,
        [Description("Branch name, e.g. feature/login-form (an 'origin/' prefix is fine for an existing one).")] string branch,
        [Description("true: create this NEW branch (it must not exist yet) from base.")] bool create = false,
        [Description("Only with create: the branch or commit the new branch starts from (default: the project's main branch, e.g. origin/master).")] string? @base = null,
        [Description("true: put the branch in the project's main folder (the user asked to jump onto it).")] bool jump = false)
    {
        var answer = await hub.RequestAsync(ctx.Tab, new System.Text.Json.Nodes.JsonObject
        {
            ["action"] = "open_branch", ["agent"] = ctx.Agent, ["branch"] = branch, ["create"] = create, ["base"] = @base, ["jump"] = jump,
        }, TimeSpan.FromSeconds(300));
        return answer ?? hub.NoAnswer(ctx.Tab);
    }

    [McpServerTool(Name = "focus_projects"), Description(
        "The projects Focus knows: name, folder, main branch, the tabs open in each (this tab marked; a tab whose " +
        "branch folder was switched to another branch outside Focus says which). Use it to find the project the user " +
        "names before use_project, or to see which branches are open in the tabs.")]
    public async Task<string> FocusProjects(UiHub hub)
    {
        var answer = await hub.RequestAsync(ctx.Tab, new System.Text.Json.Nodes.JsonObject { ["action"] = "focus_projects", ["agent"] = ctx.Agent },
            TimeSpan.FromSeconds(30));
        return answer ?? hub.NoAnswer(ctx.Tab);
    }

    [McpServerTool(Name = "use_project"), Description(
        "Take a Focus project into THIS tab: read its code in its main folder, look at its git, open its branches. It " +
        "acts at once and the answer gives the folder: go on in the same answer - nobody restarts. A tab can have " +
        "several projects, one after another; the git panel and the map show the last one taken. With branch it also " +
        "opens that branch exactly as open_branch does (create=true + base for a new branch - only after the user's " +
        "clear yes). The first edit of a project's code goes to a branch of its own: propose one first. Returns the " +
        "result or why not as text.")]
    public async Task<string> UseProject(UiHub hub,
        [Description("The project: its name or folder from focus_projects.")] string project,
        [Description("Optional branch to open in it, e.g. feature/login-form.")] string? branch = null,
        [Description("true: create this NEW branch from base (only after the user's yes).")] bool create = false,
        [Description("Only with create: the branch or commit the new branch starts from (default: the project's main branch).")] string? @base = null)
    {
        var answer = await hub.RequestAsync(ctx.Tab, new System.Text.Json.Nodes.JsonObject
        {
            ["action"] = "use_project", ["agent"] = ctx.Agent, ["project"] = project, ["branch"] = branch, ["create"] = create, ["base"] = @base,
        }, TimeSpan.FromSeconds(300));
        return answer ?? hub.NoAnswer(ctx.Tab);
    }

    [McpServerTool(Name = "add_project"), Description(
        "Only when the user asks: add a git repository on disk to Focus's projects (as 'Add from disk' in " +
        "Settings -> Projects); its account is found by origin. To clone, clone with git into a folder the user agrees to, " +
        "then add it. Then use_project takes it into this tab.")]
    public async Task<string> AddProject(UiHub hub,
        [Description("Full path of the repository folder.")] string path)
    {
        var answer = await hub.RequestAsync(ctx.Tab, new System.Text.Json.Nodes.JsonObject { ["action"] = "add_project", ["agent"] = ctx.Agent, ["path"] = path },
            TimeSpan.FromSeconds(60));
        return answer ?? hub.NoAnswer(ctx.Tab);
    }

    [McpServerTool(Name = "jump_here"), Description(
        "Move THIS tab's branch into the project's main folder (Focus 'Jump'). Call it when the user asks to jump / " +
        "switch to this branch in the main folder, e.g. to run or debug it in an IDE. When it is done the " +
        "answer says where the branch is now: go on in the same answer, in that folder - nobody restarts. The main " +
        "folder checks out this branch with this tab's uncommitted work; the tab whose branch was there gets it in a " +
        "copy of its own with its work; changes of the main folder that belong to no tab are set aside in git stash. " +
        "While somebody writes in the main folder (a build, an edit, a turn of a GPT) the jump waits: the answer says so at once " +
        "and names what it waits for. Nothing has moved then: the jump goes on by itself later and a line in the chat tells of it. " +
        "Tell the user, do not ask again. If the jump cannot happen, " +
        "the answer says why and nothing has moved. NEVER do it yourself " +
        "with git (checkout or switch in the main folder, detach or switch branches in Focus's copies): Focus keeps " +
        "every branch bound to its folder, and a branch moved behind its back leaves tabs broken.")]
    public async Task<string> JumpHere(UiHub hub)
    {
        var answer = await hub.RequestAsync(ctx.Tab, new System.Text.Json.Nodes.JsonObject { ["action"] = "jump_here", ["agent"] = ctx.Agent },
            TimeSpan.FromSeconds(300));
        return answer ?? hub.NoAnswer(ctx.Tab);
    }

    [McpServerTool(Name = "open_chat"), Description(
        "Open a NEW Focus tab with an AI of its own (or several: kinds) and hand it a message as the tab's first one. Focus " +
        "opens the tab in the background and starts its AIs: fire and forget, there is nothing to wait for. Write everything " +
        "they need: the task (e.g. which project and which branch or PR to review) and whether to report back to " +
        "you and how (it answers with send_to_tab to this tab; the message is headed with this tab's name and id). " +
        "Usually no report is needed: the user sees the tabs. Use it when the user wants work done in other tabs, " +
        "e.g. several reviews in parallel - one tab each. Returns the new tab's id.")]
    public async Task<string> OpenChat(UiHub hub,
        [Description("The message for the new tab's AIs: the task, and whether and how to report back.")] string message,
        [Description("Optional short tab name, e.g. 'PR 123' (default: the usual chat name).")] string? title = null,
        [Description("Optional: the AIs that start there, one entry each: claude, codex (ChatGPT), gemini or grok, e.g. ['claude','codex']; " +
            "default: one, the same as you. More than one only when the user asked for several.")] string[]? kinds = null)
    {
        var answer = await hub.RequestAsync(ctx.Tab, new System.Text.Json.Nodes.JsonObject
        {
            ["action"] = "open_chat", ["agent"] = ctx.Agent, ["message"] = message, ["title"] = title, ["kinds"] = Words(kinds),
        }, TimeSpan.FromSeconds(60));
        return answer ?? hub.NoAnswer(ctx.Tab);
    }

    [McpServerTool(Name = "add_ai"), Description(
        "Add AIs to THIS tab: they join its chat as with the user's \"+\" button, each with a name of its own. Only at the " +
        "user's word: they asked for it, or said yes to your question in the chat; their word passed on by another AI, tab or " +
        "session counts when it says the user wants it. Never on your own: every AI spends the user's limits. Think one is " +
        "needed - say in the chat which and why (needs_user=true) and wait for the answer. The chat shows whose word it was. " +
        "Then tell the new ones their part with chat_post, by name. Returns their names.")]
    public async Task<string> AddAi(UiHub hub,
        [Description("One entry for each AI: claude, codex (ChatGPT), gemini or grok, e.g. ['codex','gemini'].")] string[] kinds,
        [Description("The user's own words that ask for it or agree to it, short; passed on by someone - also by whom. Shown in the chat.")] string request)
    {
        var answer = await hub.RequestAsync(ctx.Tab, new System.Text.Json.Nodes.JsonObject
        {
            ["action"] = "add_ai", ["agent"] = ctx.Agent, ["kinds"] = Words(kinds), ["request"] = request,
        }, TimeSpan.FromSeconds(20));
        return answer ?? hub.NoAnswer(ctx.Tab);
    }

    private static System.Text.Json.Nodes.JsonArray Words(string[]? list) =>
        new((list ?? []).Select(x => (System.Text.Json.Nodes.JsonNode?)x).ToArray());

    [McpServerTool(Name = "call_user"), Description(
        "Call the user to this tab: a system notification with your words that stays on their screen, a click on it opens Focus " +
        "at this tab. ONLY when the user asked to be called ('call me when it is done', 'ring me if the build fails'), once for " +
        "each such request, never on your own: ordinary news go to the chat. Post the result with chat_post first, then call. " +
        "A question you cannot go on without needs no call: chat_post with needs_user=true already rings. Returns whether the " +
        "user was called.")]
    public async Task<string> CallUser(UiHub hub,
        [Description("One line the user reads in the notification: what is ready or what happened, in their language.")] string text,
        [Description("The user's own words that ask for the call, short.")] string request)
    {
        var answer = await hub.RequestAsync(ctx.Tab, new System.Text.Json.Nodes.JsonObject
        {
            ["action"] = "call_user", ["agent"] = ctx.Agent, ["text"] = text, ["request"] = request,
        }, TimeSpan.FromSeconds(20));
        return answer ?? hub.NoAnswer(ctx.Tab);
    }

    [McpServerTool(Name = "send_to_tab"), Description(
        "Send a message to another Focus tab: it goes into that tab's chat and to its AIs. If they are working or " +
        "still starting, it waits and goes in when their turn is over - it never interrupts. The message arrives " +
        "headed with this tab's name and id, so they can answer with send_to_tab. Returns whether it was delivered or " +
        "queued; an unknown tab gets the list of open tabs.")]
    public async Task<string> SendToTab(UiHub hub,
        [Description("The tab: its id (from a message header or open_chat's answer) or its name.")] string tab,
        [Description("The message.")] string message)
    {
        var answer = await hub.RequestAsync(ctx.Tab, new System.Text.Json.Nodes.JsonObject
        {
            ["action"] = "send_to_tab", ["agent"] = ctx.Agent, ["tab"] = tab, ["message"] = message,
        }, TimeSpan.FromSeconds(20));
        return answer ?? hub.NoAnswer(ctx.Tab);
    }

    [McpServerTool(Name = "report_focus_problem"), Description(
        "Report a problem of Focus itself (this app: its tools, tabs, panels, map, updates) to the Focus developers. Focus " +
        "removes names it knows and leaves the report in this tab (a bug badge; it never pops up) with your summary, the exact " +
        "text (and screenshots); it is sent only when the person clicks Send, whenever they get to it. The answer comes at " +
        "once: do not wait for the person's decision and do not offer the same report again. When the person asked for the " +
        "report, tell them it is not sent yet and goes when they click the bug badge and press Send; one of your own needs no word. " +
        "Always fill summary: one plain sentence for the person, in the language " +
        "you speak with them. The text must describe Focus's behaviour ALONE: what was done in Focus, what Focus did, " +
        "what was expected, the error text with names cut out. NEVER anything about the project, its code, files, paths, " +
        "branches, tasks, company, people or content - not even a hint; write '<file>', '<branch>' instead. Problems of the " +
        "project or of Claude Code are not reported.")]
    public async Task<string> ReportFocusProblem(UiHub hub,
        [Description("The report in plain English: where in Focus, the steps, what happened, what was expected. No project details.")] string text,
        [Description("ONE short plain sentence for the person about what went wrong in Focus, in the language you speak with " +
            "them (e.g. Russian if they write in Russian), no jargon, no names or paths. Shown at the top of the report's " +
            "view; not sent.")] string summary = "",
        [Description("'auto' - you noticed it yourself; 'user' - the person asked you to report it.")] string kind = "auto",
        [Description("How many of the latest images the person sent in this tab (you see them as [Image #N]) to attach, up to 3; 0 - none.")] int pasted_images = 0,
        [Description("Optional full paths of other screenshot files the person agreed to attach (up to 3 in all).")] string[]? images = null)
    {
        var list = new System.Text.Json.Nodes.JsonArray();
        foreach (var p in images ?? []) list.Add(p);
        var answer = await hub.RequestAsync(ctx.Tab, new System.Text.Json.Nodes.JsonObject
        {
            ["action"] = "report_problem", ["agent"] = ctx.Agent, ["text"] = text, ["summary"] = summary, ["kind"] = kind, ["pasted"] = pasted_images, ["images"] = list,
        }, TimeSpan.FromSeconds(60)); // Focus only cleans it and leaves it in the tab; the person decides later
        return answer ?? hub.NoAnswer(ctx.Tab);
    }

    [McpServerTool(Name = "set_tab_topic"), Description(
        "Name in ONE word, in the user's language, what the work in THIS Focus tab is about: the meaning of the code, " +
        "task or pull request (e.g. 'login', 'parser', 'export'). Focus shows it on the tab after its name, so the " +
        "user tells tabs apart at a glance. NOT at the start of a conversation: call it once you have understood what " +
        "this tab is doing - after reading the code or the PR, or during the first real work; if another AI of the " +
        "tab has done it, leave it. Call it again only if the meaning really changed. An empty word clears it.")]
    public async Task<string> SetTabTopic(UiHub hub,
        [Description("One word (a short noun), in the user's language.")] string word)
    {
        var answer = await hub.RequestAsync(ctx.Tab, new System.Text.Json.Nodes.JsonObject { ["action"] = "set_topic", ["agent"] = ctx.Agent, ["word"] = word },
            TimeSpan.FromSeconds(10));
        return answer ?? hub.NoAnswer(ctx.Tab);
    }

    [McpServerTool(Name = "map_clear"), Description("Focus 3D map: remove all cards from the current sheet (nothing is saved).")]
    public string MapClear() => maps.Get(ctx.Tab).Clear();
}
