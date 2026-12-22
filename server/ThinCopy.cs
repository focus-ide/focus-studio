using System.Diagnostics;

namespace Focus.Server;

/// <summary>Thin branch copies (sparse worktrees): check out an asset when Claude reads or edits it.</summary>
public static class ThinCopy
{
    private static readonly SemaphoreSlim Gate = new(1, 1);
    private static bool? _sparse;

    private static async Task<bool> IsSparseAsync(string project) =>
        _sparse ??= (await Git(project, "config", "--get", "core.sparseCheckout")).output.Trim() == "true";

    /// <summary>For a thin copy the project's main folder: all its assets are there. Null when the folder is a whole one.</summary>
    public static async Task<string?> MainFolderAsync(string project)
    {
        if (!await IsSparseAsync(project)) return null;
        var (code, output) = await Git(project, "rev-parse", "--git-common-dir");
        var git = Path.GetFullPath(Path.Combine(project, output.Trim()));
        var main = code == 0 && Path.GetFileName(git) == ".git" ? Path.GetDirectoryName(git) : null;
        return string.Equals(main, Path.GetFullPath(project).TrimEnd('\\', '/'), StringComparison.OrdinalIgnoreCase) ? null : main;
    }

    public static async Task MaterializeAsync(string project, string absPath)
    {
        try
        {
            if (File.Exists(absPath) || Directory.Exists(absPath)) return;
            var root = Path.GetFullPath(project).TrimEnd('\\', '/') + Path.DirectorySeparatorChar;
            var full = Path.GetFullPath(absPath);
            if (!full.StartsWith(root, StringComparison.OrdinalIgnoreCase)) return;
            if (!await IsSparseAsync(project)) return;
            var rel = full[root.Length..].Replace('\\', '/');
            await Gate.WaitAsync();
            try
            {
                if (File.Exists(full)) return;
                if ((await Git(project, "cat-file", "-e", $"HEAD:{rel}")).code != 0) return; // not in the branch
                string Pat(string p) => "/" + System.Text.RegularExpressions.Regex.Replace(p, @"([*?\[\]!#\\])", @"\$1");
                // Unity assets come with their .meta.
                var hasMeta = (await Git(project, "cat-file", "-e", $"HEAD:{rel}.meta")).code == 0;
                var r = hasMeta
                    ? await Git(project, "sparse-checkout", "add", Pat(rel), Pat(rel + ".meta"))
                    : await Git(project, "sparse-checkout", "add", Pat(rel));
                Console.Error.WriteLine(r.code == 0 ? $"thin copy: checked out {rel}" : $"thin copy: {r.output.Trim()}");
            }
            finally { Gate.Release(); }
        }
        catch (Exception ex) { Console.Error.WriteLine("thin copy: " + ex.Message); }
    }

    private static async Task<(int code, string output)> Git(string cwd, params string[] args)
    {
        var psi = ChangeMap.GitCommand(cwd, args);
        psi.Environment["GIT_LFS_SKIP_SMUDGE"] = "1";
        using var p = Process.Start(psi)!;
        var o = p.StandardOutput.ReadToEndAsync();
        var e = p.StandardError.ReadToEndAsync();
        await p.WaitForExitAsync();
        return (p.ExitCode, await o + await e);
    }
}
